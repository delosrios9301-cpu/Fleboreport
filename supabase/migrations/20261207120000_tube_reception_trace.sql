begin;

-- Parallel custody records; no backfill, destructive changes or patient details copied.
create table private.tube_custody(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 code text not null check(code ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
 sample_id uuid,
 visit_id uuid,
 stage text not null default 'pending' check(stage in ('pending','received','processing','temporary','definitive')),
 linked_at timestamptz not null default now(),
 linked_by uuid not null,
 received_by uuid,
 received_at timestamptz,
 unique(workspace_id,code),
 check (num_nonnulls(sample_id,visit_id)=1)
);
create index tube_custody_samples on private.tube_custody(workspace_id,sample_id);
create index tube_custody_queue on private.tube_custody(workspace_id,stage,received_at desc,id);
create table private.tube_home_tests(
 tube_id uuid not null references private.tube_custody(id),
 test_id uuid primary key
);
create table private.tube_aliquots(
 id uuid primary key default gen_random_uuid(),
 tube_id uuid not null references private.tube_custody(id),
 workspace_id uuid not null,
 code text not null check(code ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
 kind text not null check(kind in ('primary','backup')),
 stage text not null check(stage in ('temporary','definitive')),
 location text not null check(length(btrim(location)) between 1 and 120),
 updated_at timestamptz not null default now(),
 unique(workspace_id,code)
);
create index tube_aliquots_tube on private.tube_aliquots(tube_id);
create table private.tube_events(
 id bigint generated always as identity primary key,
 tube_id uuid not null references private.tube_custody(id),
 actor uuid not null,
 action text not null,
 event_at timestamptz not null default now(),
 details jsonb not null default '{}'
);
create index tube_events_recent on private.tube_events(tube_id,event_at desc,id desc);
alter table private.tube_custody enable row level security;
alter table private.tube_home_tests enable row level security;
alter table private.tube_aliquots enable row level security;
alter table private.tube_events enable row level security;
revoke all on private.tube_custody,private.tube_home_tests,private.tube_aliquots,private.tube_events from public,anon,authenticated;

create function private.tube_scope(w uuid,s uuid,v uuid) returns boolean
language sql stable security invoker set search_path=''
as $$
 select (
  s is not null and (
   private.has_workspace_permission(w,'studies','view')
   or private.has_workspace_permission(w,'processing','view')
  ) and exists(select 1 from public.clinical_samples c where c.workspace_id=w and c.id=s and c.deleted_at is null)
 ) or (
  v is not null and private.has_workspace_permission(w,'domicilios','view')
  and (private.has_workspace_permission(w,'domicilios','manage')
       or public.is_current_home_visit_assignee(w,v,auth.uid(),array['accepted']::text[]))
  and exists(select 1 from public.home_visits h where h.workspace_id=w and h.id=v and h.archived_at is null and h.status in ('samples_taken','completed'))
 );
$$;
revoke all on function private.tube_scope(uuid,uuid,uuid) from public,anon,authenticated;

create function public.talcsys_tube_custody(p_workspace uuid,p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 w alias for p_workspace;
 actor uuid:=auth.uid();
 lab boolean;
 can_receive boolean;
 can_process boolean;
 code_in text:=upper(btrim(p_args->>'code'));
 source_kind text:=p_args->>'source';
 source_id uuid;
 vial_kind text:=p_args->>'kind';
 vial_stage text:=p_args->>'stage';
 loc text:=btrim(p_args->>'location');
 vial private.tube_aliquots%rowtype;
 tube private.tube_custody%rowtype;
 sample public.clinical_samples%rowtype;
 matches uuid[];
 chosen uuid[];
 legacy_codes text[];
 receipt_again boolean:=false;
 data_out jsonb;
 test_count int;
 tube_count int;
 received_count int;
 received_ts timestamptz;
begin
 if actor is null or w is null or not public.has_workspace_role(w,array['admin','clinician','technician','reception']) then
  raise exception using errcode='42501',message='No tienes acceso a recepción de tubos.';
 end if;
 lab:=private.has_workspace_permission(w,'studies','view') or private.has_workspace_permission(w,'processing','view');
 if not lab and not private.has_workspace_permission(w,'domicilios','view') then
  raise exception using errcode='42501',message='No tienes acceso a recepción de tubos.';
 end if;
 can_receive:=public.has_workspace_role(w,array['admin','clinician','reception'])
  and private.has_workspace_permission(w,'studies','view') and private.has_workspace_permission(w,'reception','edit');
 can_process:=public.has_workspace_role(w,array['admin','technician'])
  and private.has_workspace_permission(w,'processing','view') and private.has_workspace_permission(w,'processing','edit');

 if p_action='queue' then
  if not private.has_workspace_permission(w,'processing','view') then raise exception using errcode='42501',message='No tienes permiso para abrir la cola.'; end if;
  return jsonb_build_object('home',coalesce((
   select jsonb_agg(to_jsonb(q)) from (
    select t.code,t.stage,t.received_at from private.tube_custody t
    where t.workspace_id=w and t.visit_id is not null and t.stage in ('received','processing','temporary') and private.tube_scope(w,null,t.visit_id)
    order by t.received_at desc,t.id limit 100
   ) q
  ),'[]'::jsonb),'clinical',coalesce((
   select jsonb_agg(to_jsonb(q)) from (
    select c.legacy_id,c.id,c.subject_code,typ.name sample_type from public.clinical_samples c
    left join public.clinical_sample_types typ on typ.workspace_id=c.workspace_id and typ.id=c.sample_type_id
    where c.workspace_id=w and c.workflow_status='PENDIENTE_PROCESO' and c.deleted_at is null
    order by c.received_at desc,c.id limit 100
   ) q
  ),'[]'::jsonb));
 end if;

 if p_action='candidates' then
  if source_kind='clinical' and not can_receive then raise exception using errcode='42501',message='No puedes etiquetar muestras de Estudios.'; end if;
  if source_kind='home' and not private.has_workspace_permission(w,'domicilios','view') then raise exception using errcode='42501',message='No tienes acceso a Domicilios.'; end if;
  if source_kind='clinical' then
   return coalesce((select jsonb_agg(to_jsonb(q)) from (
    select c.id,c.subject_code,st.name study,vis.name visit,typ.name sample_type,c.collection_at
    from public.clinical_samples c
    left join public.clinical_studies st on st.workspace_id=c.workspace_id and st.id=c.study_id
    left join public.clinical_visits vis on vis.workspace_id=c.workspace_id and vis.id=c.visit_id
    left join public.clinical_sample_types typ on typ.workspace_id=c.workspace_id and typ.id=c.sample_type_id
    where c.workspace_id=w and c.deleted_at is null and c.workflow_status in ('REGISTRADO','EN_REVISION')
     and (length(btrim(coalesce(p_args->>'query',''))) between 2 and 64)
     and position(lower(btrim(p_args->>'query')) in lower(c.subject_code))>0
    order by c.collection_at desc,c.id limit 30
   ) q),'[]'::jsonb);
  elsif source_kind='home' then
   return coalesce((select jsonb_agg(to_jsonb(q)) from (
    select h.id,t.id test_id,t.test_name,h.scheduled_at,concat_ws(' ',p.first_name,p.last_name) patient
    from public.home_visits h join public.home_visit_tests t on t.workspace_id=h.workspace_id and t.home_visit_id=h.id
    left join public.patients p on p.workspace_id=h.workspace_id and p.id=h.patient_id and private.has_workspace_permission(w,'patients','view')
    where h.workspace_id=w and (h.scheduled_at at time zone 'America/Panama')::date =
      coalesce(nullif(p_args->>'date','')::date,(now() at time zone 'America/Panama')::date)
     and t.status='collected' and private.tube_scope(w,null,h.id)
     and not exists(select 1 from private.tube_home_tests x where x.test_id=t.id)
    order by h.scheduled_at,t.id limit 100
   ) q),'[]'::jsonb);
  end if;
  raise exception using errcode='22023',message='Origen no válido.';
 end if;
 if code_in is null or code_in !~ '^[A-Z0-9][A-Z0-9._-]{0,63}$' then
  raise exception using errcode='22023',message='Usa un código de hasta 64 caracteres: letras, números, punto, guion o guion bajo.';
 end if;
 if p_action not in ('lookup','bind','receive','start','aliquot','finish') or p_action is null then
  raise exception using errcode='22023',message='Acción de tubos no válida.';
 end if;

 -- Serializes labeling and custody commands within a workspace; no lock on reads.
 if p_action<>'lookup' then perform pg_advisory_xact_lock(hashtextextended('talcsys:tube:'||w::text,0)); end if;
 select * into tube from private.tube_custody t where t.workspace_id=w and t.code=code_in;
 if found and not private.tube_scope(w,tube.sample_id,tube.visit_id) then
  return null;
 end if;
 if tube.id is null and lab then
  select array_agg(distinct m.id) into matches from (
   select c.id from public.clinical_samples c
    where c.workspace_id=w and c.deleted_at is null and upper(btrim(c.tube_barcode))=code_in
   union
   select c.id from public.clinical_sample_containers k join public.clinical_samples c on c.workspace_id=k.workspace_id and c.id=k.sample_id
    where k.workspace_id=w and c.deleted_at is null and upper(btrim(k.barcode))=code_in
  ) m;
  if cardinality(matches)>1 then raise exception using errcode='22023',message='La etiqueta histórica coincide con más de una muestra. Revisa el registro original.'; end if;
 end if;

 if p_action='bind' then
  if tube.id is not null then raise exception using errcode='23505',message='Ese código ya está vinculado.'; end if;
  if exists(select 1 from private.tube_aliquots a where a.workspace_id=w and a.code=code_in)
    or exists(select 1 from public.clinical_cryovials a where a.workspace_id=w and upper(btrim(a.barcode))=code_in) then raise exception using errcode='23505',message='Ese código ya está en uso.'; end if;
  source_id:=(p_args->>'id')::uuid;
  if source_kind='clinical' then
   if not can_receive or not private.tube_scope(w,source_id,null) then raise exception using errcode='42501',message='No puedes vincular este registro.'; end if;
   select * into sample from public.clinical_samples c where c.workspace_id=w and c.id=source_id and c.deleted_at is null for update;
   if not found or sample.workflow_status not in ('REGISTRADO','EN_REVISION') then raise exception using errcode='22023',message='Vincula los tubos antes de aprobar la muestra.'; end if;
   if cardinality(matches)=1 and matches[1]<>source_id then raise exception using errcode='23505',message='Ese código ya está en uso.'; end if;
   select array_agg(distinct x.c) into legacy_codes from (
     select upper(btrim(k.barcode)) c from public.clinical_sample_containers k where k.workspace_id=w and k.sample_id=source_id
     union select upper(btrim(sample.tube_barcode)) where nullif(btrim(sample.tube_barcode),'') is not null
   ) x;
   select count(*) into tube_count from (
    select unnest(coalesce(legacy_codes,array[]::text[]))
    union select t.code from private.tube_custody t where t.workspace_id=w and t.sample_id=source_id
    union select code_in
   ) x;
   if tube_count>sample.container_count then raise exception using errcode='22023',message='Este registro ya tiene todos sus tubos identificados.'; end if;
   insert into private.tube_custody(workspace_id,code,sample_id,linked_by) values(w,code_in,source_id,actor) returning * into tube;
  elsif source_kind='home' then
   if not private.tube_scope(w,null,source_id) or not (can_receive or
      (private.has_workspace_permission(w,'domicilios','edit') and public.is_current_home_visit_assignee(w,source_id,actor,array['accepted']::text[]))) then
    raise exception using errcode='42501',message='No puedes vincular este domicilio.';
   end if;
   if cardinality(matches)>0 or exists(select 1 from public.clinical_sample_containers k where k.workspace_id=w and upper(btrim(k.barcode))=code_in)
      or exists(select 1 from public.clinical_samples c where c.workspace_id=w and upper(btrim(c.tube_barcode))=code_in) then
    raise exception using errcode='23505',message='Ese código ya está en uso.';
   end if;
   select array_agg(distinct value::uuid) into chosen from jsonb_array_elements_text(p_args->'tests');
   if chosen is null or cardinality(chosen) not between 1 and 100 then raise exception using errcode='22023',message='Selecciona al menos una prueba tomada.'; end if;
   perform h.id from public.home_visits h where h.workspace_id=w and h.id=source_id and h.archived_at is null and h.status in ('samples_taken','completed') for update;
   if not found then raise exception using errcode='22023',message='El domicilio cambió. Vuelve a buscarlo.'; end if;
   perform t.id from public.home_visit_tests t where t.workspace_id=w and t.home_visit_id=source_id and t.id=any(chosen) order by t.id for update;
   select count(*) into test_count from public.home_visit_tests t
    where t.workspace_id=w and t.home_visit_id=source_id and t.id=any(chosen) and t.status='collected'
     and not exists(select 1 from private.tube_home_tests x where x.test_id=t.id);
   if test_count<>cardinality(chosen) then raise exception using errcode='22023',message='Alguna prueba dejó de estar disponible o ya está vinculada a otro tubo.'; end if;
   insert into private.tube_custody(workspace_id,code,visit_id,linked_by) values(w,code_in,source_id,actor) returning * into tube;
   insert into private.tube_home_tests(tube_id,test_id) select tube.id,unnest(chosen);
  else
   raise exception using errcode='22023',message='Selecciona el origen del tubo.';
  end if;
  insert into private.tube_events(tube_id,actor,action) values(tube.id,actor,'linked');

 elsif tube.id is null then
  if cardinality(matches) is distinct from 1 then return null; end if;
  select * into sample from public.clinical_samples c where c.workspace_id=w and c.id=matches[1] and c.deleted_at is null;
  if not found or not private.tube_scope(w,sample.id,null) then return null; end if;
  if p_action='receive' then
   if not can_receive then raise exception using errcode='42501',message='No tienes permiso de recepción.'; end if;
   if sample.workflow_status not in ('REGISTRADO','EN_REVISION') then
    receipt_again:=true;
   else
    insert into private.tube_custody(workspace_id,code,sample_id,linked_by) values(w,code_in,sample.id,actor) returning * into tube;
    insert into private.tube_events(tube_id,actor,action) values(tube.id,actor,'linked');
   end if;
  elsif p_action<>'lookup' then
   raise exception using errcode='22023',message='Ese tubo no está habilitado para esta operación.';
  end if;
 end if;

 if tube.sample_id is not null then
  if p_action='receive' then
   select * into sample from public.clinical_samples c where c.workspace_id=w and c.id=tube.sample_id and c.deleted_at is null for update;
  else
   select * into sample from public.clinical_samples c where c.workspace_id=w and c.id=tube.sample_id and c.deleted_at is null;
  end if;
  if not found then return null; end if;
 end if;
 if p_action='receive' and tube.id is not null then
  if not can_receive then raise exception using errcode='42501',message='No tienes permiso de recepción.'; end if;
  if tube.received_at is not null or (sample.id is not null and sample.workflow_status not in ('REGISTRADO','EN_REVISION')) then
   receipt_again:=true;
  else
   if tube.visit_id is not null then
    perform h.id from public.home_visits h where h.workspace_id=w and h.id=tube.visit_id and h.archived_at is null and h.status in ('samples_taken','completed') for update;
    if not found or not private.tube_scope(w,null,tube.visit_id) then return null; end if;
    perform t.id from public.home_visit_tests t join private.tube_home_tests x on x.test_id=t.id
      where x.tube_id=tube.id and t.workspace_id=w and t.home_visit_id=tube.visit_id order by t.id for update of t;
    if not exists(select 1 from private.tube_home_tests x where x.tube_id=tube.id) or exists(
     select 1 from private.tube_home_tests x where x.tube_id=tube.id and not exists(
      select 1 from public.home_visit_tests t where t.workspace_id=w and t.id=x.test_id and t.home_visit_id=tube.visit_id and t.status='collected'))
    then raise exception using errcode='22023',message='Cambió el resultado de toma de alguna prueba. Revisa el domicilio antes de recibir el tubo.'; end if;
   end if;
   received_ts:=clock_timestamp();
   update private.tube_custody set stage='received',received_by=actor,received_at=received_ts where id=tube.id returning * into tube;
   insert into private.tube_events(tube_id,actor,action) values(tube.id,actor,'received');
   if sample.id is not null then
    select count(*) into received_count from private.tube_custody t where t.workspace_id=w and t.sample_id=sample.id and t.received_at is not null;
    if received_count=sample.container_count then
     if sample.workflow_status='REGISTRADO' then
      perform public.transition_clinical_sample(sample.id,'EN_REVISION');
     end if;
     perform public.transition_clinical_sample(sample.id,'PENDIENTE_PROCESO');
     select * into sample from public.clinical_samples c where c.workspace_id=w and c.id=tube.sample_id;
    end if;
   end if;
  end if;
 elsif p_action='start' then
  if not can_process or tube.visit_id is null or tube.stage not in ('received','processing') then raise exception using errcode='42501',message='Este tubo no está listo para iniciar procesamiento.'; end if;
  if tube.stage='received' then
   update private.tube_custody set stage='processing' where id=tube.id returning * into tube;
   insert into private.tube_events(tube_id,actor,action) values(tube.id,actor,'processing');
  end if;
 elsif p_action='finish' then
  if not can_process or tube.visit_id is null or tube.stage not in ('temporary','definitive') then
   raise exception using errcode='42501',message='No puedes cerrar el almacenamiento de este tubo.';
  end if;
  if tube.stage='temporary' then
   if not exists(select 1 from private.tube_aliquots a where a.tube_id=tube.id)
      or exists(select 1 from private.tube_aliquots a where a.tube_id=tube.id and a.stage<>'definitive') then
    raise exception using errcode='22023',message='Todas las alícuotas registradas deben tener ubicación definitiva.';
   end if;
   update private.tube_custody set stage='definitive' where id=tube.id returning * into tube;
   insert into private.tube_events(tube_id,actor,action) values(tube.id,actor,'definitive');
  end if;
 elsif p_action='aliquot' then
  if not can_process or tube.received_at is null or (tube.visit_id is not null and tube.stage not in ('processing','temporary','definitive'))
    or (tube.sample_id is not null and sample.workflow_status not in ('PROCESANDO','ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO')) then
   raise exception using errcode='42501',message='Inicia el procesamiento antes de registrar alícuotas.';
  end if;
  if vial_kind is null or vial_kind not in ('primary','backup') or vial_stage is null or vial_stage not in ('temporary','definitive')
    or loc is null or length(loc) not between 1 and 120 or coalesce(upper(btrim(p_args->>'vial')),'') !~ '^[A-Z0-9][A-Z0-9._-]{0,63}$' then
   raise exception using errcode='22023',message='Completa código, tipo, etapa y ubicación de la alícuota.';
  end if;
  select * into vial from private.tube_aliquots a where a.workspace_id=w and a.code=upper(btrim(p_args->>'vial'));
  if found then
   if vial.tube_id<>tube.id or vial.kind<>vial_kind then raise exception using errcode='23505',message='La alícuota ya está vinculada.'; end if;
   if vial.stage='definitive' and vial_stage='temporary' then raise exception using errcode='22023',message='Una alícuota definitiva no puede volver a temporal.'; end if;
   if (vial.stage,vial.location) is distinct from (vial_stage,loc) then
    update private.tube_aliquots set stage=vial_stage,location=loc,updated_at=clock_timestamp() where id=vial.id;
    insert into private.tube_events(tube_id,actor,action,details) values(tube.id,actor,'aliquot_move',jsonb_build_object('code',vial.code,'from',vial.location,'to',loc,'stage',vial_stage));
   end if;
  else
   if tube.stage='definitive' or vial_stage<>'temporary' then raise exception using errcode='22023',message='Registra la alícuota en temporal antes de moverla a definitivo.'; end if;
   if exists(select 1 from private.tube_custody t where t.workspace_id=w and t.code=upper(btrim(p_args->>'vial')))
    or exists(select 1 from public.clinical_sample_containers k where k.workspace_id=w and upper(btrim(k.barcode))=upper(btrim(p_args->>'vial')))
    or exists(select 1 from public.clinical_samples c where c.workspace_id=w and upper(btrim(c.tube_barcode))=upper(btrim(p_args->>'vial')))
    or exists(select 1 from public.clinical_cryovials cv where cv.workspace_id=w and upper(btrim(cv.barcode))=upper(btrim(p_args->>'vial'))) then
    raise exception using errcode='23505',message='Ese código ya está en uso.';
   end if;
   if tube.sample_id is not null and (select count(*) from private.tube_aliquots a join private.tube_custody t on t.id=a.tube_id where t.workspace_id=w and t.sample_id=sample.id and a.kind=vial_kind)
     >=coalesce(case vial_kind when 'primary' then sample.primary_aliquots else sample.backup_aliquots end,0) then
    raise exception using errcode='22023',message='El registro alcanzó la cantidad aprobada para este tipo de alícuota.';
   end if;
   insert into private.tube_aliquots(tube_id,workspace_id,code,kind,stage,location) values(tube.id,w,upper(btrim(p_args->>'vial')),vial_kind,vial_stage,loc) returning * into vial;
   insert into private.tube_events(tube_id,actor,action,details) values(tube.id,actor,'aliquot_added',jsonb_build_object('code',vial.code,'stage',vial_stage,'to',loc));
  end if;
  if tube.visit_id is not null and tube.stage='processing' then
   update private.tube_custody set stage='temporary' where id=tube.id returning * into tube;
  end if;
 end if;

 if sample.id is not null then
  select count(*) into received_count from private.tube_custody t where t.workspace_id=w and t.sample_id=sample.id and t.received_at is not null;
 end if;
 data_out:=jsonb_build_object('code',code_in,'source',case when sample.id is not null then 'clinical' else 'home' end,
  'stage',coalesce(tube.stage,'pending'),'workflow',sample.workflow_status,'legacy_id',sample.legacy_id,'sample_id',sample.id,
   'subject',sample.subject_code,'collection_at',coalesce(sample.collection_at,(
   select max(e.occurred_at) from public.home_visit_events e where e.workspace_id=w and e.home_visit_id=tube.visit_id and e.to_status='Muestras registradas'
  )),'expected',sample.container_count,'received_count',received_count,
  'received_at',coalesce(tube.received_at,case when sample.workflow_status not in ('REGISTRADO','EN_REVISION') then sample.received_at end),
  'received_by',(select pr.display_name from public.profiles pr where pr.user_id=coalesce(tube.received_by,case when sample.workflow_status not in ('REGISTRADO','EN_REVISION') then sample.received_by end)),
  'already',receipt_again,
  'can_receive',can_receive and coalesce(tube.stage,'pending')='pending' and (sample.id is null or sample.workflow_status in ('REGISTRADO','EN_REVISION')),
  'can_process',can_process,
  'study',(select s.name from public.clinical_studies s where s.workspace_id=w and s.id=sample.study_id),
  'visit',(select v.name from public.clinical_visits v where v.workspace_id=w and v.id=sample.visit_id),
  'tests',coalesce((select jsonb_agg(t.test_name order by t.test_name) from private.tube_home_tests x join public.home_visit_tests t on t.id=x.test_id and t.workspace_id=w where x.tube_id=tube.id),'[]'::jsonb),
  'aliquots',coalesce((select jsonb_agg(jsonb_build_object('code',a.code,'kind',a.kind,'stage',a.stage,'location',a.location) order by a.kind,a.code) from private.tube_aliquots a where a.tube_id=tube.id),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(to_jsonb(q)) from (select e.action,e.event_at,pr.display_name actor,e.details from private.tube_events e left join public.profiles pr on pr.user_id=e.actor where e.tube_id=tube.id order by e.event_at desc,e.id desc limit 30) q),'[]'::jsonb));
 return data_out;
end;
$$;
revoke all on function public.talcsys_tube_custody(uuid,text,jsonb) from public,anon;
grant execute on function public.talcsys_tube_custody(uuid,text,jsonb) to authenticated;
commit;
