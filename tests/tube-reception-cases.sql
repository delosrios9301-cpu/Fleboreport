-- Synthetic reception and storage cases. Requires the normal workspace/clinical/home schema.
insert into auth.users(id,raw_user_meta_data) values
 ('60000000-0000-4000-8000-000000000001','{"name":"Operador de prueba"}'),
 ('60000000-0000-4000-8000-000000000002','{"name":"Técnico de prueba"}'),
 ('60000000-0000-4000-8000-000000000003','{"name":"Otro espacio"}');
insert into public.workspaces(id,name,owner_user_id) values
 ('60000000-0000-4000-8000-000000000010','Entorno ficticio','60000000-0000-4000-8000-000000000001'),
 ('60000000-0000-4000-8000-000000000011','Espacio ficticio aislado','60000000-0000-4000-8000-000000000003');
insert into public.workspace_members(workspace_id,user_id,role) values
 ('60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000001','admin'),
 ('60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000002','technician'),
 ('60000000-0000-4000-8000-000000000011','60000000-0000-4000-8000-000000000003','admin');
insert into public.clinical_studies(id,workspace_id,protocol_code,name) values
 ('60000000-0000-4000-8000-000000000020','60000000-0000-4000-8000-000000000010','QA','Estudio ficticio');
insert into public.clinical_visits(id,workspace_id,study_id,code,name) values
 ('60000000-0000-4000-8000-000000000021','60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000020','V1','Visita ficticia 1');
insert into public.clinical_sample_types(id,workspace_id,study_id,code,name) values
 ('60000000-0000-4000-8000-000000000022','60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000020','QA','Muestra de prueba');
insert into public.home_visits(id,workspace_id,scheduled_at,address,status,created_by) values
 ('60000000-0000-4000-8000-000000000030','60000000-0000-4000-8000-000000000010',now(),'Dirección ficticia no visible','samples_taken','60000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',false);
insert into public.home_visit_tests(id,workspace_id,home_visit_id,test_name,status,added_by) values
 ('60000000-0000-4000-8000-000000000031','60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000030','Prueba tomada','collected','60000000-0000-4000-8000-000000000001'),
 ('60000000-0000-4000-8000-000000000032','60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000030','Prueba no tomada','not_collected','60000000-0000-4000-8000-000000000001');
insert into public.home_visit_assignments(workspace_id,home_visit_id,assigned_user_id,status) values
 ('60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000030','60000000-0000-4000-8000-000000000002','invited');

set role authenticated;
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',false);
do $test$
declare
 w uuid:='60000000-0000-4000-8000-000000000010';
 other uuid:='60000000-0000-4000-8000-000000000011';
 s uuid; r jsonb; first_time text;
 visit uuid:='60000000-0000-4000-8000-000000000030';
 test_id uuid:='60000000-0000-4000-8000-000000000031';
begin
 s:=(public.register_clinical_sample(w,'QA-MUESTRA','60000000-0000-4000-8000-000000000020',null,'QA-S12','60000000-0000-4000-8000-000000000021','60000000-0000-4000-8000-000000000022',now()-interval '1 hour',now(),2,array[]::text[])->>'sample_id')::uuid;
 r:=public.talcsys_tube_custody(w,'candidates','{"source":"clinical","query":"qa-s12"}');
 if jsonb_array_length(r)<>1 or r->0->>'study'<>'Estudio ficticio' then raise exception 'No hubo candidato de estudio'; end if;
 if public.talcsys_tube_custody(w,'lookup','{"code":"TL-A"}') is not null then raise exception 'El código no vinculado aparece'; end if;
 perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','tl-a','source','clinical','id',s));
 r:=public.talcsys_tube_custody(w,'receive','{"code":"TL-A"}');
 if r->>'workflow'<>'REGISTRADO' or r->>'received_count'<>'1' or r->>'received_by'<>'Operador de prueba' then raise exception 'La primera etiqueta debió dejar el estudio pendiente: %',r; end if;
 first_time:=r->>'received_at';
 r:=public.talcsys_tube_custody(w,'receive','{"code":"tl-a"}');
 if r->>'already'<>'true' or r->>'received_at'<>first_time or jsonb_array_length(r->'events')<>2 then raise exception 'Recepción repetida'; end if;
 perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','TL-B','source','clinical','id',s));
 begin
  perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','TL-C','source','clinical','id',s));
  raise exception 'Aceptó un tubo extra';
 exception when sqlstate '22023' then null;end;
 r:=public.talcsys_tube_custody(w,'receive','{"code":"TL-B"}');
 if r->>'workflow'<>'PENDIENTE_PROCESO' or r->>'received_count'<>'2' then raise exception 'No pasó a Procesamiento: %',r; end if;
 if jsonb_array_length(public.talcsys_tube_custody(w,'queue')->'clinical')<>1 then raise exception 'Duplicó la muestra en cola'; end if;
 begin
  perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','HOME-A','source','home','id',visit,'tests',jsonb_build_array('60000000-0000-4000-8000-000000000032')));
  raise exception 'Aceptó prueba no tomada';
 exception when sqlstate '22023' then null;end;
 r:=public.talcsys_tube_custody(w,'candidates','{"source":"home"}');
 if jsonb_array_length(r)<>1 or r->0 ? 'address' then raise exception 'Candidato domiciliario incorrecto: %',r; end if;
 perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','HOME-A','source','home','id',visit,'tests',jsonb_build_array(test_id)));
 r:=public.talcsys_tube_custody(w,'receive','{"code":"HOME-A"}');
 if r->>'stage'<>'received' or r->'tests'->>0<>'Prueba tomada' then raise exception 'No se recibió Domicilios: %',r; end if;
 if jsonb_array_length(public.talcsys_tube_custody(w,'queue')->'home')<>1 then raise exception 'No aparece tubo domiciliario'; end if;
 perform public.talcsys_tube_custody(w,'start','{"code":"HOME-A"}');
 perform public.talcsys_tube_custody(w,'aliquot','{"code":"HOME-A","vial":"VIAL-P","kind":"primary","stage":"temporary","location":"Temporal A"}');
 perform public.talcsys_tube_custody(w,'aliquot','{"code":"HOME-A","vial":"VIAL-R","kind":"backup","stage":"temporary","location":"Temporal B"}');
 begin
  perform public.talcsys_tube_custody(w,'finish','{"code":"HOME-A"}');
  raise exception 'Cerró con alícuotas aún temporales';
 exception when sqlstate '22023' then null;end;
 perform public.talcsys_tube_custody(w,'aliquot','{"code":"HOME-A","vial":"VIAL-P","kind":"primary","stage":"definitive","location":"Congelador A"}');
 perform public.talcsys_tube_custody(w,'aliquot','{"code":"HOME-A","vial":"VIAL-R","kind":"backup","stage":"definitive","location":"Congelador B"}');
 r:=public.talcsys_tube_custody(w,'finish','{"code":"HOME-A"}');
 if r->>'stage'<>'definitive' or jsonb_array_length(r->'aliquots')<>2 or r->'events'->0->>'actor'<>'Operador de prueba' then raise exception 'Custodia incompleta: %',r; end if;
 if jsonb_array_length(public.talcsys_tube_custody(w,'queue')->'home')<>0 then raise exception 'El definitivo siguió en pendientes'; end if;
 perform public.transition_clinical_sample(s,'PROCESANDO',null,1,1);
 r:=public.talcsys_tube_custody(w,'aliquot','{"code":"TL-A","vial":"ES-P","kind":"primary","stage":"temporary","location":"Temporal de estudios"}');
 if r->>'workflow'<>'PROCESANDO' or jsonb_array_length(r->'aliquots')<>1 then raise exception 'No vinculó alícuota de Estudios'; end if;
 begin
  perform public.talcsys_tube_custody(w,'aliquot','{"code":"TL-B","vial":"ES-P-2","kind":"primary","stage":"temporary","location":"Temporal de estudios"}');
  raise exception 'No respetó el conteo de alícuotas aprobado';
 exception when sqlstate '22023' then null;end;
 begin
  perform public.talcsys_tube_custody(other,'lookup','{"code":"HOME-A"}');
  raise exception 'Acceso cruzado';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',false);
 if public.talcsys_tube_custody(other,'lookup','{"code":"HOME-A"}') is not null then raise exception 'Fuga entre espacios'; end if;
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000002',false);
 begin
  r:=public.talcsys_tube_custody(w,'lookup','{"code":"HOME-A"}');
  if r is not null then raise exception 'La invitación sin aceptar accedió al tubo'; end if;
 exception when insufficient_privilege then null;end;
 begin
  perform 1 from private.tube_custody;
  raise exception 'Tabla privada legible directamente';
 exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
