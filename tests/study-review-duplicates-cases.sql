insert into public.clinical_sample_types(id,workspace_id,study_id,code,name)
 values('60000000-0000-4000-8000-000000000023','60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000020','QA-OTHER','Otra muestra ficticia');
set role authenticated;
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',false);
do $test$
declare
 w uuid:='60000000-0000-4000-8000-000000000010';
 st uuid:='60000000-0000-4000-8000-000000000020';
 vs uuid:='60000000-0000-4000-8000-000000000021';
 kind uuid:='60000000-0000-4000-8000-000000000022';
 base uuid; later uuid; other uuid;
 d jsonb;
begin
 d:=public.clinical_study_review(w,'search',jsonb_build_object('study',st,'subject',' QA-M34 '));
 if jsonb_array_length(d)<>1 then raise exception 'Subject lookup failed';end if;
 base:=(d->0->>'id')::uuid;
 d:=public.clinical_study_review(w,'read',jsonb_build_object('sample',base));
 if d->'vials'->0->>'code'<>'M-CR01' or d->'vials'->0->>'unit'<>'mL'
  or d->'vials'->1->>'code'<>'M-CR02' or d->'vials'->1->>'unit'<>'g' then raise exception 'Measured cryovials absent during review: %',d;end if;
 d:=public.clinical_study_review(w,'check',jsonb_build_object('sample',base,'result','match','token',d->>'token'));
 if d->'paper_checks'->0->>'result'<>'match' or d->'paper_checks'->0->>'actor'<>'Operador de prueba' then raise exception 'Paper comparison not saved';end if;
 later:=(public.register_clinical_sample(w,'QA-DUP-2',st,null,'qa-m34',vs,kind,now()+interval '14 days',now()+interval '14 days 2 hours',1,array[]::text[])->>'sample_id')::uuid;
 if later=base then raise exception 'A repeat replaced the previous record';end if;
 d:=public.clinical_study_review(w,'read',jsonb_build_object('sample',later));
 if d->>'workflow_status'<>'REGISTRADO' or d->>'recorded_count'<>'1' or d->'matches'->0->>'id'<>base::text
  or jsonb_array_length(d->'vials')<>0 then raise exception 'Duplicate should be warned, not merged: %',d;end if;
 other:=(public.register_clinical_sample(w,'QA-DUP-OTHER-TYPE',st,null,'QA-M34',vs,'60000000-0000-4000-8000-000000000023',now(),now(),1,array[]::text[])->>'sample_id')::uuid;
 if jsonb_array_length(public.clinical_study_review(w,'read',jsonb_build_object('sample',other))->'matches')<>0 then raise exception 'Other sample type flagged';end if;
 perform public.transition_clinical_sample(later,'EN_REVISION');
 perform public.transition_clinical_sample(later,'PENDIENTE_PROCESO');
 perform public.transition_clinical_sample(later,'PROCESANDO',null,1,0);
 if public.clinical_study_review(w,'read',jsonb_build_object('sample',later))->>'workflow_status'<>'PROCESANDO' then raise exception 'Possible duplicate blocked processing';end if;
 perform public.register_clinical_sample(w,'QA-DUP-2',st,null,'qa-m34',vs,kind,now()+interval '14 days',now()+interval '14 days 2 hours',1,array[]::text[]);
 d:=public.clinical_study_review(w,'read',jsonb_build_object('sample',later));
 if d->>'recorded_count'<>'1' then raise exception 'Idempotent registration produced another warning';end if;
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',false);
 begin
  perform public.clinical_study_review(w,'read',jsonb_build_object('sample',later));
  raise exception 'Cross-workspace access allowed';
 exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
do $verify$
begin
 if (select count(*) from private.study_duplicate_warnings)<>1 then raise exception 'Unexpected duplicate warnings';end if;
 if (select count(*) from public.workflow_sla_alerts where alert_code='sample_possible_duplicate')<>1 then raise exception 'Duplicate missing from bell';end if;
 if (select count(*) from public.audit_logs where action='possible_study_sample_duplicate')<>1 then raise exception 'Duplicate not in audit';end if;
 if (select count(*) from public.audit_logs where action='study_paper_crosscheck')<>1 then raise exception 'Paper comparison not in audit';end if;
end;
$verify$;
