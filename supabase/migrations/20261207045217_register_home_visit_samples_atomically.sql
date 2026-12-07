-- Un envío de muestras es una sola transacción y su evento es un recibo idempotente.
-- SECURITY INVOKER conserva RLS, permisos de campo y triggers de cada tabla.
create or replace function public.register_home_visit_samples(
 p_workspace_id uuid, p_visit_id uuid, p_operation_id uuid, p_expected_visit timestamptz,
 p_expected_tests jsonb, p_results jsonb, p_target text
)
returns table(visit_status text, visit_updated_at timestamptz, already_applied boolean)
language plpgsql security invoker set search_path = '' set timezone = 'UTC'
as $$
declare
 v_actor uuid := auth.uid();
 v_visit public.home_visits%rowtype;
 v_receipt public.home_visit_events%rowtype;
 v_test public.home_visit_tests%rowtype;
 v_service public.services%rowtype;
 v_result record;
 v_active integer;
 v_touched integer;
 v_fingerprint text;
 v_target_status text;
 v_from_status text;
 v_notes text;
begin
 if v_actor is null or p_visit_id is null or p_workspace_id is null or p_operation_id is null or p_expected_visit is null
    or p_target is null or p_target not in ('samples','corrections') then
  raise exception using errcode='22023',message='Solicitud incompleta para registrar muestras.';
 end if;
 if jsonb_typeof(p_expected_tests) is distinct from 'array' or jsonb_typeof(p_results) is distinct from 'array' then
  raise exception using errcode='22023',message='Formato de muestras inválido.';
 end if;
 if jsonb_array_length(p_expected_tests)>250 or jsonb_array_length(p_results) not between 1 and 250
    or octet_length(p_results::text)>500000 then
  raise exception using errcode='22023',message='La revisión supera el tamaño permitido.';
 end if;
 select * into v_visit from public.home_visits v
 where v.id=p_visit_id and v.workspace_id=p_workspace_id and v.archived_at is null for update;
 if not found or not exists (
  select 1 from public.home_visit_assignments a where a.home_visit_id=p_visit_id
   and a.workspace_id=p_workspace_id and a.assigned_user_id=v_actor and a.status='accepted'
   and a.id=(select latest.id from public.home_visit_assignments latest where latest.home_visit_id=p_visit_id and latest.workspace_id=p_workspace_id order by latest.assigned_at desc,latest.id desc limit 1)
 ) then raise exception using errcode='42501',message='Necesitas una asignación aceptada para registrar muestras.'; end if;

 v_fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_target,p_expected_visit,p_expected_tests,p_results)::text,'UTF8')),'hex');
 select * into v_receipt from public.home_visit_events e
 where e.id=p_operation_id and e.workspace_id=p_workspace_id and e.home_visit_id=p_visit_id;
 if found then
  if v_receipt.actor_user_id is distinct from v_actor
     or v_receipt.metadata->>'samples_request_sha256' is distinct from v_fingerprint then
   raise exception using errcode='40001',message='Ese intento no coincide con el registro guardado. Actualiza la ficha.';
  end if;
  return query select v_visit.status,v_visit.updated_at,true;
  return;
 end if;

 if v_visit.updated_at is distinct from p_expected_visit or
    (p_target='samples' and v_visit.status not in ('at_home','samples_taken')) or
    (p_target='corrections' and v_visit.status<>'at_home') then
  raise exception using errcode='40001',message='El domicilio cambió en otro dispositivo. No se guardó ninguna prueba.';
 end if;
 -- El conjunto y la revisión de cada prueba deben coincidir con lo que el operador abrió.
 perform t.id from public.home_visit_tests t where t.workspace_id=p_workspace_id and t.home_visit_id=p_visit_id order by t.id for update;
 if exists (
  select 1 from
   (select t.id,t.updated_at from public.home_visit_tests t where t.workspace_id=p_workspace_id and t.home_visit_id=p_visit_id) t
   full join jsonb_to_recordset(p_expected_tests) as x(id uuid, updated_at timestamptz) on x.id=t.id
   where t.id is null or x.id is null or x.updated_at is distinct from t.updated_at
 ) or (
  select count(*)<>count(distinct x.id) from jsonb_to_recordset(p_expected_tests) as x(id uuid)
 ) then
  raise exception using errcode='40001',message='Las pruebas cambiaron en otro dispositivo. No se sobrescribieron.';
 end if;
 if (select count(*)<>count(distinct x.id) from jsonb_to_recordset(p_results) as x(id uuid))
  or exists (
   select 1 from jsonb_to_recordset(p_expected_tests) as x(id uuid)
   where not exists(select 1 from jsonb_to_recordset(p_results) as r(id uuid) where r.id=x.id)
  ) then raise exception using errcode='22023',message='Faltan pruebas originales o hay pruebas repetidas.'; end if;
 if exists (
  select 1 from jsonb_to_recordset(p_results) as x(id uuid, status text, notes text, retired boolean)
  where x.status is null or x.status not in ('pending','collected','not_collected') or x.retired is null
   or length(coalesce(x.notes,''))>2000 or position('[CORRECCION: RETIRADA]' in coalesce(x.notes,''))>0
   or (x.retired and x.status<>'not_collected')
 ) then raise exception using errcode='22023',message='Hay un resultado, un retiro o una observación inválidos.'; end if;
 select count(*) into v_active from jsonb_to_recordset(p_results) as x(retired boolean) where not x.retired;
 if v_active=0 then raise exception using errcode='22023',message='Debe quedar al menos una prueba activa.'; end if;

 -- Modificar primero las pruebas existentes; las identidades y los snapshots se conservan.
 for v_result in select * from jsonb_to_recordset(p_results) as r(id uuid,status text,notes text,retired boolean,service_id uuid)
 loop
  select * into v_test from public.home_visit_tests t where t.id=v_result.id and t.workspace_id=p_workspace_id and t.home_visit_id=p_visit_id;
  if not found then continue; end if;
  if position('[CORRECCION: RETIRADA]' in coalesce(v_test.notes,''))>0 then
   if not v_result.retired then raise exception using errcode='22023',message='No se puede reactivar una prueba retirada.'; end if;
   continue;
  end if;
  if v_result.retired and v_test.status='collected' then
   raise exception using errcode='22023',message='No se puede retirar una prueba que ya fue tomada.';
  end if;
  v_notes:=case when v_result.retired then concat_ws(' | ',nullif(v_test.notes,''),'[CORRECCION: RETIRADA] '||now()::text)
                when v_result.status='not_collected' then nullif(v_result.notes,'') else null end;
  if v_test.status is distinct from v_result.status or nullif(v_test.notes,'') is distinct from v_notes then
   update public.home_visit_tests t set status=v_result.status,notes=v_notes
   where t.id=v_test.id and t.workspace_id=p_workspace_id and t.home_visit_id=p_visit_id;
   get diagnostics v_touched=row_count;
   if v_touched<>1 then raise exception using errcode='42501',message='No tienes permiso para guardar esa prueba.'; end if;
  end if;
 end loop;
 for v_result in
  select * from jsonb_to_recordset(p_results) as r(id uuid,status text,notes text,retired boolean,service_id uuid)
  where not exists(select 1 from jsonb_to_recordset(p_expected_tests) as x(id uuid) where x.id=r.id)
 loop
  if v_result.retired then continue; end if; -- una prueba nueva retirada antes de enviar nunca existió en el servidor
  select * into v_service from public.services s where s.id=v_result.service_id and s.workspace_id=p_workspace_id and s.active;
  if not found then raise exception using errcode='22023',message='La prueba adicional ya no está activa en el catálogo.'; end if;
  if exists(select 1 from public.home_visit_tests t where t.workspace_id=p_workspace_id and t.home_visit_id=p_visit_id
   and t.service_id=v_service.id and position('[CORRECCION: RETIRADA]' in coalesce(t.notes,''))=0) then
   raise exception using errcode='40001',message='La prueba adicional ya está incluida. Actualiza la ficha.';
  end if;
  insert into public.home_visit_tests(id,workspace_id,home_visit_id,service_id,test_name,vessel,quantity,status,source,notes,added_by,catalog_snapshot)
  values(v_result.id,p_workspace_id,p_visit_id,v_service.id,v_service.name,v_service.fields->>'vessel',1,
   v_result.status,'additional',case when v_result.status='not_collected' then nullif(v_result.notes,'') end,v_actor,coalesce(v_service.fields,'{}'::jsonb));
 end loop;

 v_from_status:=case when v_visit.status='samples_taken' then 'Muestras registradas' else 'En domicilio' end;
 v_target_status:=case when p_target='samples' then 'samples_taken' else v_visit.status end;
 update public.home_visits v set status=v_target_status,updated_at=clock_timestamp()
 where v.id=p_visit_id and v.workspace_id=p_workspace_id and v.updated_at=p_expected_visit
 returning v.* into v_visit;
 if not found then raise exception using errcode='40001',message='Cambió el domicilio antes de confirmar.'; end if;
 insert into public.home_visit_events(id,workspace_id,home_visit_id,event_type,from_status,to_status,description,actor_user_id,metadata)
 values(p_operation_id,p_workspace_id,p_visit_id,case when p_target='samples' then 'Estado actualizado' else 'Pruebas corregidas' end,
  v_from_status,
  case when p_target='samples' then 'Muestras registradas' else 'En domicilio' end,
  case when p_target='samples' then 'Se registraron las muestras. El domicilio no ha sido finalizado.' else 'Correcciones de pruebas guardadas; la toma no se confirmó.' end,
  v_actor,jsonb_build_object('samples_request_sha256',v_fingerprint,'active_tests',v_active,'target',p_target));
 return query select v_visit.status,v_visit.updated_at,false;
end;
$$;
revoke all on function public.register_home_visit_samples(uuid,uuid,uuid,timestamptz,jsonb,jsonb,text) from public,anon;
grant execute on function public.register_home_visit_samples(uuid,uuid,uuid,timestamptz,jsonb,jsonb,text) to authenticated;
