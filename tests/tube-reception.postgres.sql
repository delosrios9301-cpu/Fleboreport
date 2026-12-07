-- Run in a fresh isolated PostgreSQL database (never production).
\set ON_ERROR_STOP on
do $roles$
begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end;
$roles$;
create schema auth;
create schema private;
create schema storage;
create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text);
create function auth.uid() returns uuid language sql stable set search_path='' as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text);
create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
grant usage on schema auth,public,private to authenticated;
\i supabase/migrations/20261101195511_20261101000000_initial_schema.sql
\i supabase/migrations/20261101195515_20261102000000_home_visits.sql
\i supabase/migrations/20261101195538_20261103000000_home_visits_security_snapshots.sql
\i supabase/migrations/20261102105830_scope_home_visit_visibility_to_current_assignee.sql
\i supabase/migrations/20261102110816_fix_home_visit_assignments_rls_recursion.sql
\i supabase/migrations/20261104232828_restrict_home_visit_assignee_helper_to_current_user.sql
\i supabase/migrations/20261102132546_domicilios_catalog_and_documents.sql
\i supabase/migrations/20261102154422_fleboreport_configuration_security.sql
\i supabase/migrations/20261102154606_granular_permission_enforcement.sql
\i supabase/migrations/20261103062909_clinical_workflow_integrity_and_state_machine.sql
\i supabase/migrations/20261103063252_clinical_sample_registration_rpc.sql
\i supabase/migrations/20261103064408_clinical_records_rpc_only_writes.sql
\i supabase/migrations/20261103064713_clinical_protocol_requirements_validation.sql
\i supabase/migrations/20261103184435_clinical_sample_soft_delete_with_audit.sql
\i supabase/migrations/20261104152352_require_aliquot_counts_at_processing_start.sql
\i supabase/migrations/20261104154830_track_authenticated_clinical_sample_reception.sql
\i supabase/migrations/20261114113000_archive_terminal_home_visits_by_permission.sql
\i supabase/migrations/20261207120000_tube_reception_trace.sql
\i tests/tube-reception-cases.sql
\echo 'OK: isolated validation of tube reception and aliquots'
\i supabase/migrations/20261207143000_clinical_criovial_measurements.sql
\i tests/clinical-cryovial-measurements-cases.sql
\echo 'OK: study cryovials preserve decimals, custody and workspace boundaries'
-- The restricted CI fixture does not run real scheduled jobs.
create schema cron;
create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
\i supabase/migrations/20261106160049_workflow_sla_alert_engine.sql
\i supabase/migrations/20261207170000_study_review_duplicate_warnings.sql
\i tests/study-review-duplicates-cases.sql
\echo 'OK: study paper comparison and nonblocking duplicate warnings'
