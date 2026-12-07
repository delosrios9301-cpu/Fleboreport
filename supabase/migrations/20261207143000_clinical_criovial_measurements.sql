begin;
-- Reuse the workspace-wide codes already reserved by tube traceability.
-- Older domicile rows and aliquots remain unchanged and need no measurements.
alter table private.tube_aliquots
 alter column tube_id drop not null,
 alter column location drop not null,
 add column clinical_sample_id uuid,
 add column measured_amount numeric,
 add column measured_unit text,
 drop constraint tube_aliquots_stage_check,
 add constraint tube_aliquots_stage_check check (
  (stage='aliquoted' and clinical_sample_id is not null and location is null)
  or (stage in ('temporary','definitive') and tube_id is not null and location is not null)
 ),
 add constraint tube_aliquots_measurement_check check (
  (measured_amount is null and measured_unit is null)
  or (clinical_sample_id is not null and measured_amount is not null and measured_amount>0
      and measured_amount<=999999 and scale(measured_amount)<=6
      and measured_unit is not null and measured_unit in ('mL','g'))
 );
create index tube_aliquots_clinical_sample_idx
 on private.tube_aliquots(workspace_id,clinical_sample_id) where clinical_sample_id is not null;

create function private.clinical_measured_vials(w uuid,s uuid) returns jsonb
language sql stable set search_path=''
as $$
 select coalesce(jsonb_agg(jsonb_build_object('code',v.code,'kind',v.kind,'amount',v.measured_amount::text,'unit',v.measured_unit)
   order by v.kind desc,v.code),'[]'::jsonb)
 from private.tube_aliquots v
 left join private.tube_custody t on t.id=v.tube_id and t.workspace_id=v.workspace_id
 where v.workspace_id=w and (v.clinical_sample_id=s or t.sample_id=s)
$$;
revoke all on function private.clinical_measured_vials(uuid,uuid) from public,anon,authenticated;

create function public.clinical_criovial_measurements(
 p_workspace uuid,p_sample uuid,p_action text,p_payload jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 w alias for p_workspace;
 actor uuid:=auth.uid();
 s public.clinical_samples%rowtype;
 sample_type public.clinical_sample_types%rowtype;
 v_row record;
 v_existing private.tube_aliquots%rowtype;
 p_count int;
 b_count int;
 existing jsonb;
 input_rows jsonb:=p_payload->'vials';
 observation text:=nullif(btrim(p_payload->>'observation'),'');
 parent uuid;
 tube_codes uuid[];
 actual_parent uuid;
 transition_note text;
 saved_at timestamptz;
 prev text;
begin
 if actor is null or w is null or p_sample is null
    or not public.has_workspace_role(w,array['admin','clinician','technician','reception'])
    or not private.has_workspace_permission(w,'processing','view') then
  raise exception using errcode='42501',message='No tienes acceso al procesamiento clínico.';
 end if;
 if p_action is null or p_action not in ('read','save') then
  raise exception using errcode='22023',message='Acción de crioviales no válida.';
 end if;
 if p_action='save' then
  if not public.has_workspace_role(w,array['admin','technician']) or not private.has_workspace_permission(w,'processing','edit') then
   raise exception using errcode='42501',message='No tienes permiso para alicuotar muestras de Estudios.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talcsys:tube:'||w::text,0));
  select * into s from public.clinical_samples c where c.workspace_id=w and c.id=p_sample
   and c.deleted_at is null and c.study_id is not null for update;
 else
  select * into s from public.clinical_samples c where c.workspace_id=w and c.id=p_sample
   and c.deleted_at is null and c.study_id is not null;
 end if;
 if not found then raise exception using errcode='42501',message='No se encontró una muestra de Estudios accesible.'; end if;
 if s.workflow_status not in ('PENDIENTE_PROCESO','PROCESANDO','ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO') then
  raise exception using errcode='22023',message='La muestra debe estar aprobada para consultar crioviales.';
 end if;
 existing:=private.clinical_measured_vials(w,s.id);
 if p_action='read' then
  return jsonb_build_object('ok',true,'status',s.workflow_status,'revision',s.updated_at,
   'primary',s.primary_aliquots,'backup',s.backup_aliquots,'vials',existing,
   'editable',s.workflow_status in ('PENDIENTE_PROCESO','PROCESANDO') and public.has_workspace_role(w,array['admin','technician'])
    and private.has_workspace_permission(w,'processing','edit'));
 end if;
 if s.workflow_status not in ('PENDIENTE_PROCESO','PROCESANDO') then
  raise exception using errcode='22023',message='Solo se puede editar la medición antes de pasar a almacenamiento.';
 end if;
 if ((p_payload->>'revision')::timestamptz) is distinct from s.updated_at then
  raise exception using errcode='40001',message='La ficha cambió en otro dispositivo. Ciérrala y vuelve a abrirla.';
 end if;
 if input_rows is null or jsonb_typeof(input_rows)<>'array' or octet_length(p_payload::text)>50000
    or length(coalesce(observation,''))>2000 then
  raise exception using errcode='22023',message='El registro de crioviales no es válido.';
 end if;
 if jsonb_array_length(input_rows) not between 1 and 100 then
  raise exception using errcode='22023',message='Registra entre 1 y 100 crioviales.';
 end if;
 if exists(select 1 from jsonb_to_recordset(input_rows) x(code text,kind text,amount text,unit text)
  where coalesce(upper(btrim(x.code)),'') !~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'
    or x.kind is null or x.kind not in ('primary','backup') or x.unit is null or x.unit not in ('mL','g')
    or case when coalesce(x.amount,'') ~ '^[0-9]{1,6}(\.[0-9]{1,6})?$' then x.amount::numeric<=0 or x.amount::numeric>999999 else true end)
 then raise exception using errcode='22023',message='Cada criovial requiere un código válido y una cantidad positiva en mL o g.'; end if;
 if (select count(*)<>count(distinct upper(btrim(code))) from jsonb_to_recordset(input_rows) x(code text)) then
  raise exception using errcode='23505',message='Hay códigos de criovial repetidos en esta ficha.';
 end if;
 if exists(select 1 from jsonb_to_recordset(existing) y(code text,kind text) where not exists(
  select 1 from jsonb_to_recordset(input_rows) x(code text,kind text) where upper(btrim(x.code))=y.code and x.kind=y.kind)) then
  raise exception using errcode='22023',message='No se puede retirar ni cambiar el código o tipo de un criovial ya vinculado.';
 end if;
 select count(*) filter(where x.kind='primary'),count(*) filter(where x.kind='backup') into p_count,b_count
 from jsonb_to_recordset(input_rows) x(kind text);
 select * into sample_type from public.clinical_sample_types p where p.workspace_id=w and p.study_id=s.study_id and p.id=s.sample_type_id;
 if not found then raise exception using errcode='22023',message='No se encontró el protocolo de la muestra.'; end if;
 if sample_type.expected_primary_aliquots is not null and p_count<>sample_type.expected_primary_aliquots then
  raise exception using errcode='22023',message='El protocolo exige '||sample_type.expected_primary_aliquots||' alícuotas principales.';
 end if;
 if sample_type.expected_backup_aliquots is not null and b_count<>sample_type.expected_backup_aliquots then
  raise exception using errcode='22023',message='El protocolo exige '||sample_type.expected_backup_aliquots||' alícuotas de respaldo.';
 end if;

 -- Only infer the parent tube if the study expected one and that tube is known.
 if s.container_count=1 then
  select array_agg(t.id) into tube_codes from private.tube_custody t
   where t.workspace_id=w and t.sample_id=s.id and t.received_at is not null;
  if cardinality(tube_codes)=1 then parent:=tube_codes[1];end if;
 end if;
 prev:=s.workflow_status;
 saved_at:=clock_timestamp();
 for v_row in select upper(btrim(code)) code,kind,amount::numeric amount,unit
  from jsonb_to_recordset(input_rows) x(code text,kind text,amount text,unit text)
 loop
  if exists(select 1 from private.tube_custody t where t.workspace_id=w and t.code=v_row.code)
    or exists(select 1 from public.clinical_sample_containers t where t.workspace_id=w and upper(btrim(t.barcode))=v_row.code)
    or exists(select 1 from public.clinical_samples c where c.workspace_id=w and upper(btrim(c.tube_barcode))=v_row.code)
    or exists(select 1 from public.clinical_cryovials v where v.workspace_id=w and upper(btrim(v.barcode))=v_row.code
        and (v.sample_id<>s.id or v.kind<>case v_row.kind when 'primary' then 'principal' else 'backup' end))
  then raise exception using errcode='23505',message='El código '||v_row.code||' ya está en uso.'; end if;
  select * into v_existing from private.tube_aliquots a where a.workspace_id=w and a.code=v_row.code for update;
  if found then
   actual_parent:=v_existing.clinical_sample_id;
   if actual_parent is null then
    select t.sample_id into actual_parent from private.tube_custody t where t.workspace_id=w and t.id=v_existing.tube_id;
   end if;
   if actual_parent is distinct from s.id or v_existing.kind<>v_row.kind then
    raise exception using errcode='23505',message='El código '||v_row.code||' ya está en uso.';
   end if;
   update private.tube_aliquots a set clinical_sample_id=s.id,tube_id=coalesce(a.tube_id,parent),
     measured_amount=v_row.amount,measured_unit=v_row.unit,updated_at=saved_at where a.id=v_existing.id;
  else
   insert into private.tube_aliquots(workspace_id,tube_id,clinical_sample_id,code,kind,stage,measured_amount,measured_unit,updated_at)
   values(w,parent,s.id,v_row.code,v_row.kind,'aliquoted',v_row.amount,v_row.unit,saved_at);
  end if;
 end loop;
 if prev='PENDIENTE_PROCESO' then
  transition_note:=coalesce(observation,'Inicio de procesamiento técnico');
  perform public.transition_clinical_sample(s.id,'PROCESANDO',transition_note,p_count,b_count);
 else
  update public.clinical_samples c set primary_aliquots=p_count,backup_aliquots=b_count,updated_at=saved_at,
    notes=case when observation is null then c.notes else concat_ws(E'\n',nullif(c.notes,''),observation) end
   where c.workspace_id=w and c.id=s.id;
 end if;
 insert into public.audit_logs(workspace_id,actor_id,actor_name,entity_table,entity_id,action,changed_fields,occurred_at,details)
 values(w,actor,coalesce((select p.display_name from public.profiles p where p.user_id=actor),''),'clinical_samples',s.id,
  'aliquot_measurements_saved',array['primary_aliquots','backup_aliquots','criovial_measurements'],saved_at,
  jsonb_build_object('primary',p_count,'backup',b_count));
 select * into s from public.clinical_samples c where c.workspace_id=w and c.id=p_sample;
 return jsonb_build_object('ok',true,'status',s.workflow_status,'previous_status',prev,'revision',s.updated_at,
  'primary',s.primary_aliquots,'backup',s.backup_aliquots,'started_at',s.processing_started_at,
  'started_by',(select p.display_name from public.profiles p where p.user_id=s.processing_started_by));
end;
$$;
revoke all on function public.clinical_criovial_measurements(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.clinical_criovial_measurements(uuid,uuid,text,jsonb) to authenticated;
commit;
