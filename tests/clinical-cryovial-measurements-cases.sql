set role authenticated;
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',false);
do $test$
declare
 w uuid:='60000000-0000-4000-8000-000000000010';
 s uuid;
 d jsonb;
 revision text;
 inputs jsonb:='[{"kind":"primary","code":"M-CR01","amount":"0.50","unit":"mL"},{"kind":"backup","code":"M-CR02","amount":"1.125","unit":"g"}]';
 changed jsonb;
 old_study uuid;
begin
 -- Reception fixture already contains a legacy clinical vial and two domicile vials.
 old_study:=(public.talcsys_tube_custody(w,'lookup','{"code":"TL-A"}')->>'sample_id')::uuid;
 d:=public.clinical_criovial_measurements(w,old_study,'read','{}');
 if d->'vials'->0->>'code'<>'ES-P' or d->'vials'->0->>'amount' is not null then raise exception 'Legacy study measurements were fabricated or lost';end if;
 if jsonb_array_length(public.talcsys_tube_custody(w,'lookup','{"code":"HOME-A"}')->'aliquots')<>2 then raise exception 'Domicile storage changed';end if;

 s:=(public.register_clinical_sample(w,'QA-MEDICION','60000000-0000-4000-8000-000000000020',null,'QA-M34','60000000-0000-4000-8000-000000000021','60000000-0000-4000-8000-000000000022',now()-interval '1 hour',now(),1,array[]::text[])->>'sample_id')::uuid;
 perform public.talcsys_tube_custody(w,'bind',jsonb_build_object('code','M-TUBE','source','clinical','id',s));
 perform public.talcsys_tube_custody(w,'receive','{"code":"M-TUBE"}');
 d:=public.clinical_criovial_measurements(w,s,'read','{}');
 revision:=d->>'revision';
 if d->>'status'<>'PENDIENTE_PROCESO' then raise exception 'Sample not ready for test';end if;
 begin
  perform public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',jsonb_set(inputs,'{1,unit}','"L"')));
  raise exception 'Accepted an unsupported unit';
 exception when sqlstate '22023' then null;end;
 begin
  perform public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',jsonb_set(inputs,'{1,code}','"m-cr01"')));
  raise exception 'Accepted a repeated code';
 exception when unique_violation then null;end;
 begin
  perform public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',jsonb_set(inputs,'{1,code}','"VIAL-P"')));
  raise exception 'Reused a domicile cryovial';
 exception when unique_violation then null;end;
 d:=public.clinical_criovial_measurements(w,s,'read','{}');
 if d->>'status'<>'PENDIENTE_PROCESO' or jsonb_array_length(d->'vials')<>0 then raise exception 'Failed transaction left writes';end if;
 d:=public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',inputs,'observation','Ficticia'));
 if d->>'status'<>'PROCESANDO' or d->>'primary'<>'1' or d->>'backup'<>'1' then raise exception 'Start did not keep measured counts';end if;
 revision:=d->>'revision';
 d:=public.clinical_criovial_measurements(w,s,'read','{}');
 if d->'vials'->0->>'amount'<>'0.50' or d->'vials'->0->>'unit'<>'mL' or d->'vials'->1->>'amount'<>'1.125' or d->'vials'->1->>'unit'<>'g' then raise exception 'Wrong amount or units: %',d;end if;
 if jsonb_array_length(public.talcsys_tube_custody(w,'lookup','{"code":"M-TUBE"}')->'aliquots')<>2 then raise exception 'Study tube no longer sees the linked cryovials';end if;
 d:=public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',jsonb_set(inputs,'{1,amount}','"1.25"')));
 if d->>'previous_status'<>'PROCESANDO' then raise exception 'Editing restarted processing';end if;
 changed:=public.clinical_criovial_measurements(w,s,'read','{}');
 if changed->'vials'->1->>'amount'<>'1.25' then raise exception 'Correction was not saved';end if;
 begin
  perform public.clinical_criovial_measurements(w,s,'save',jsonb_build_object('revision',revision,'vials',inputs));
  raise exception 'Accepted an outdated revision';
 exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',false);
 begin
  perform public.clinical_criovial_measurements(w,s,'read','{}');
  raise exception 'Cross-workspace read';
 exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
