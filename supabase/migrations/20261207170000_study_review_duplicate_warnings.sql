begin;
-- The repeated-visit key is indexed, not unique. A real repeat remains processable.
create index clinical_study_repeat_lookup_idx
 on public.clinical_samples(workspace_id,study_id,lower(btrim(subject_code)),visit_id,sample_type_id,received_at desc)
 where deleted_at is null;
create table private.study_duplicate_warnings(
 workspace_id uuid not null,
 sample_id uuid not null,
 matched_sample_id uuid not null,
 detected_at timestamptz not null default clock_timestamp(),
 detected_by uuid,
 primary key(workspace_id,sample_id,matched_sample_id),
 check(sample_id<>matched_sample_id)
);
create index study_duplicate_matched_idx on private.study_duplicate_warnings(workspace_id,matched_sample_id);
create table private.study_paper_checks(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 sample_id uuid not null,
 actor uuid not null,
 result text not null check(result in ('match','difference')),
 note text check(length(note)<=1000),
 occurred_at timestamptz not null default clock_timestamp(),
 snapshot jsonb not null
);
create index study_paper_checks_recent_idx on private.study_paper_checks(workspace_id,sample_id,occurred_at desc,id);
alter table private.study_duplicate_warnings enable row level security;
alter table private.study_paper_checks enable row level security;
revoke all on private.study_duplicate_warnings,private.study_paper_checks from public,anon,authenticated;

create function private.flag_study_repeat_sample() returns trigger
language plpgsql security definer set search_path=''
as $$
declare
 k text:=lower(btrim(new.subject_code));
 num integer;
 actor uuid:=auth.uid();
begin
 if new.deleted_at is not null or k='' or new.study_id is null or new.visit_id is null or new.sample_type_id is null then return new; end if;
 if tg_op='UPDATE' and (old.study_id,lower(btrim(old.subject_code)),old.visit_id,old.sample_type_id)
       is not distinct from (new.study_id,k,new.visit_id,new.sample_type_id) then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','study_repeat',new.workspace_id,new.study_id,k,new.visit_id,new.sample_type_id),0));
 insert into private.study_duplicate_warnings(workspace_id,sample_id,matched_sample_id,detected_by)
 select new.workspace_id,new.id,c.id,actor from public.clinical_samples c
 where c.workspace_id=new.workspace_id and c.study_id=new.study_id and lower(btrim(c.subject_code))=k
   and c.visit_id=new.visit_id and c.sample_type_id=new.sample_type_id and c.deleted_at is null and c.id<>new.id
   and not exists(select 1 from private.study_duplicate_warnings d where d.workspace_id=new.workspace_id and d.sample_id=c.id and d.matched_sample_id=new.id)
 on conflict do nothing;
 get diagnostics num=row_count;
 if num>0 then
  insert into public.audit_logs(workspace_id,actor_id,actor_name,entity_table,entity_id,action,changed_fields,occurred_at,details)
  values(new.workspace_id,actor,coalesce((select p.display_name from public.profiles p where p.user_id=actor),''),
   'clinical_samples',new.id,'possible_study_sample_duplicate',array['subject_code','visit_id','sample_type_id'],
   clock_timestamp(),jsonb_build_object('matches_detected',num,'decision','warn_only'));
  insert into public.workflow_sla_alerts(workspace_id,entity,record_id,recipient_user_id,alert_code,severity,due_at,metadata)
  select new.workspace_id,'clinical_sample',new.id,m.user_id,'sample_possible_duplicate','warning',clock_timestamp(),
   jsonb_build_object('source','study_duplicate_review')
  from public.workspace_members m
  where m.workspace_id=new.workspace_id and m.active and (m.user_id=actor or m.role='admin')
  on conflict on constraint workflow_sla_alerts_once do nothing;
 end if;
 return new;
end;
$$;
revoke all on function private.flag_study_repeat_sample() from public,anon,authenticated;
create trigger trg_clinical_study_repeat_warning
 after insert or update of study_id,subject_code,visit_id,sample_type_id on public.clinical_samples
 for each row execute function private.flag_study_repeat_sample();

create function private.study_review_criovials(w uuid,s uuid) returns jsonb language sql stable set search_path=''
as $$
 select coalesce(jsonb_agg(to_jsonb(v) order by v.kind desc,v.code),'[]'::jsonb) from (
  select a.code,a.kind,a.measured_amount::text amount,a.measured_unit unit,a.stage,a.location
  from private.tube_aliquots a
  left join private.tube_custody t on t.id=a.tube_id and t.workspace_id=a.workspace_id
  where a.workspace_id=w and (a.clinical_sample_id=s or t.sample_id=s)
  union all
  select upper(btrim(c.barcode)),case c.kind when 'principal' then 'primary' else 'backup' end,null,null,
   case c.status when 'Almacenamiento temporal' then 'temporary' when 'Almacenamiento definitivo' then 'definitive' else 'discarded' end,
   nullif(concat_ws(' · ',b.box_code,case when c.position_no is not null then 'Posición '||c.position_no end),'')
  from public.clinical_cryovials c
  left join public.clinical_boxes b on b.workspace_id=c.workspace_id and b.id=c.box_id
  where c.workspace_id=w and c.sample_id=s and not exists(
   select 1 from private.tube_aliquots a where a.workspace_id=w and a.code=upper(btrim(c.barcode)))
 ) v
$$;
revoke all on function private.study_review_criovials(uuid,uuid) from public,anon,authenticated;

create function public.clinical_study_review(p_workspace uuid,p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 w alias for p_workspace;
 actor uuid:=auth.uid();
 s public.clinical_samples%rowtype;
 sid uuid;
 subject text;
 vials jsonb;
 matches jsonb;
 checks jsonb;
 recorded_count integer;
 decision text:=p_args->>'result';
 note_text text:=nullif(btrim(p_args->>'note'),'');
 may_check boolean;
 review_token text;
begin
 if actor is null or w is null or not public.has_workspace_role(w,array['admin','clinician','technician','reception'])
  or not (private.has_workspace_permission(w,'studies','view') or private.has_workspace_permission(w,'processing','view')) then
  raise exception using errcode='42501',message='No tienes acceso a la revisión de Estudios.';
 end if;
 if p_action='search' then
  if not private.has_workspace_permission(w,'studies','view') then raise exception using errcode='42501',message='No tienes acceso a Estudios.';end if;
  sid:=(p_args->>'study')::uuid;
  subject:=lower(btrim(p_args->>'subject'));
  if sid is null or subject is null or length(subject) not between 1 and 80 then raise exception using errcode='22023',message='Selecciona el estudio y escribe el código completo del sujeto.';end if;
  return coalesce((select jsonb_agg(to_jsonb(q)) from (
   select c.id,c.subject_code,vs.name visit,vs.scheduled_day as "day",ty.name sample_type,c.received_at,c.workflow_status
   from public.clinical_samples c join public.clinical_visits vs on vs.workspace_id=w and vs.id=c.visit_id
    join public.clinical_sample_types ty on ty.workspace_id=w and ty.id=c.sample_type_id
   where c.workspace_id=w and c.study_id=sid and lower(btrim(c.subject_code))=subject and c.deleted_at is null
   order by c.received_at desc,c.id desc limit 100
  ) q),'[]'::jsonb);
 end if;
 if p_action is null or p_action not in ('read','check') then raise exception using errcode='22023',message='Acción de revisión no válida.';end if;
 sid:=(p_args->>'sample')::uuid;
 select * into s from public.clinical_samples c where c.workspace_id=w and c.id=sid and c.deleted_at is null;
 if not found then raise exception using errcode='42501',message='No se encontró una muestra de Estudios accesible.';end if;
 vials:=private.study_review_criovials(w,s.id);
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into matches from (
  select c.id,c.collection_at,c.received_at,c.workflow_status
  from public.clinical_samples c where c.workspace_id=w and c.study_id=s.study_id and c.id<>s.id
    and lower(btrim(c.subject_code))=lower(btrim(s.subject_code)) and c.visit_id=s.visit_id
    and c.sample_type_id=s.sample_type_id and c.deleted_at is null
  order by c.received_at desc,c.id desc limit 25
 ) q;
 select count(*) into recorded_count from private.study_duplicate_warnings d
 where d.workspace_id=w and (d.sample_id=s.id or d.matched_sample_id=s.id);
 may_check:=public.has_workspace_role(w,array['admin','clinician','reception'])
  and private.has_workspace_permission(w,'studies','view') and private.has_workspace_permission(w,'reception','edit');
 review_token:=encode(sha256(convert_to(jsonb_build_array(s.updated_at,vials,matches)::text,'UTF8')),'hex');
 if p_action='check' then
  if not may_check then raise exception using errcode='42501',message='No tienes permiso para registrar el cotejo.';end if;
  if (p_args->>'token') is distinct from review_token then raise exception using errcode='40001',message='La ficha cambió. Vuelve a abrirla antes de registrar el cotejo.';end if;
  if decision is null or decision not in ('match','difference') or length(coalesce(note_text,''))>1000
     or (decision='difference' and note_text is null) or (decision='match' and jsonb_array_length(vials)=0) then
   raise exception using errcode='22023',message='No se puede confirmar coincidencia sin crioviales. Si hay diferencias, indica cuáles.';end if;
  insert into private.study_paper_checks(workspace_id,sample_id,actor,result,note,snapshot)
   values(w,s.id,actor,decision,note_text,jsonb_build_object('subject',s.subject_code,'visit_id',s.visit_id,'sample_type_id',s.sample_type_id,'vials',vials));
  insert into public.audit_logs(workspace_id,actor_id,actor_name,entity_table,entity_id,action,changed_fields,occurred_at,details)
   values(w,actor,coalesce((select p.display_name from public.profiles p where p.user_id=actor),''),'clinical_samples',s.id,
    'study_paper_crosscheck',array['paper_crosscheck'],clock_timestamp(),jsonb_build_object('result',decision,'vials',jsonb_array_length(vials)));
 end if;
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into checks from (
  select pc.result,pc.note,pc.occurred_at,p.display_name actor
  from private.study_paper_checks pc left join public.profiles p on p.user_id=pc.actor
  where pc.workspace_id=w and pc.sample_id=s.id order by pc.occurred_at desc,pc.id desc limit 10
 ) q;
 return jsonb_build_object('id',s.id,'subject',s.subject_code,
  'study',(select st.name from public.clinical_studies st where st.workspace_id=w and st.id=s.study_id),
  'visit',(select vs.name from public.clinical_visits vs where vs.workspace_id=w and vs.id=s.visit_id),
  'day',(select vs.scheduled_day from public.clinical_visits vs where vs.workspace_id=w and vs.id=s.visit_id),
  'sample_type',(select ty.name from public.clinical_sample_types ty where ty.workspace_id=w and ty.id=s.sample_type_id),
  'collection_at',s.collection_at,'received_at',s.received_at,'workflow_status',s.workflow_status,
  'primary',s.primary_aliquots,'backup',s.backup_aliquots,'vials',vials,'matches',matches,'recorded_count',recorded_count,
  'paper_checks',checks,'may_check',may_check,'token',review_token);
end;
$$;
revoke all on function public.clinical_study_review(uuid,text,jsonb) from public,anon;
grant execute on function public.clinical_study_review(uuid,text,jsonb) to authenticated;
commit;
