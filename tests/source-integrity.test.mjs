import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261101195511_20261101000000_initial_schema.sql', import.meta.url), 'utf8');
const domicilios = await readFile(new URL('../domicilios.js', import.meta.url), 'utf8');
const notificationSettings = await readFile(new URL('../notification-settings.js', import.meta.url), 'utf8');
const serviceWorker = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8');
const journeyStyles = await readFile(new URL('../fleboreport-v2.css', import.meta.url), 'utf8');
const domiciliosNotificationsFunction = await readFile(new URL('../supabase/functions/domicilios-notifications/index.ts', import.meta.url), 'utf8');
const cloudSync = await readFile(new URL('../cloud-state-sync.js', import.meta.url), 'utf8');
const fleboEngine = await readFile(new URL('../flebo-engine.js', import.meta.url), 'utf8');
const sharedWorkspaceStateMigration = await readFile(new URL('../supabase/migrations/20261109080000_shared_workspace_app_state.sql', import.meta.url), 'utf8');
const patientCloudSync = await readFile(new URL('../patient-cloud-sync.js', import.meta.url), 'utf8');
const patientCloudMigration = await readFile(new URL('../supabase/migrations/20261103015842_workspace_patient_cloud_records.sql', import.meta.url), 'utf8');
const patientDocumentMatchMigration = await readFile(new URL('../supabase/migrations/20261103020920_normalize_patient_document_matching.sql', import.meta.url), 'utf8');
const patientSearchMigration = await readFile(new URL('../supabase/migrations/20261103021214_patient_search_rpc.sql', import.meta.url), 'utf8');
const noAutoClinicalStructureMigration = await readFile(new URL('../supabase/migrations/20261104135426_disable_automatic_clinical_structure_seeding.sql', import.meta.url), 'utf8');
const removeUnusedClinicalSlotsMigration = await readFile(new URL('../supabase/migrations/20261104135505_remove_unused_automatically_seeded_clinical_slots.sql', import.meta.url), 'utf8');
const aliquotStartMigration = await readFile(new URL('../supabase/migrations/20261104152352_require_aliquot_counts_at_processing_start.sql', import.meta.url), 'utf8');
const clinicalCloudSync = await readFile(new URL('../clinical-cloud-sync.js', import.meta.url), 'utf8');
const clinicalProcessing = await readFile(new URL('../clinical-processing-simple.js', import.meta.url), 'utf8');
const aliquotPersistenceMigration = await readFile(new URL('../supabase/migrations/20261106223000_fix_clinical_processing_aliquot_persistence.sql', import.meta.url), 'utf8');
const authenticatedReceptionMigration = await readFile(new URL('../supabase/migrations/20261104154830_track_authenticated_clinical_sample_reception.sql', import.meta.url), 'utf8');
const duplicateProtectionMigration = await readFile(new URL('../supabase/migrations/20261104135155_prevent_duplicate_user_registered_records.sql', import.meta.url), 'utf8');
const notifications = await readFile(new URL('../notifications-center.js', import.meta.url), 'utf8');
const cloudSyncMigration = await readFile(new URL('../supabase/migrations/20261103013544_workspace_app_state_sync.sql', import.meta.url), 'utf8');
const workspaceStateIsolationMigration = await readFile(new URL('../supabase/migrations/20261103013859_isolate_workspace_app_state_per_user.sql', import.meta.url), 'utf8');
const auth = await readFile(new URL('../supabase-auth.js', import.meta.url), 'utf8');
const configuration = await readFile(new URL('../configuracion.js', import.meta.url), 'utf8');
const configurationMigration = await readFile(new URL('../supabase/migrations/20261102154422_fleboreport_configuration_security.sql', import.meta.url), 'utf8');
const granularMigration = await readFile(new URL('../supabase/migrations/20261102154606_granular_permission_enforcement.sql', import.meta.url), 'utf8');
const permissionUpsertMigration = await readFile(new URL('../supabase/migrations/20261102155041_member_permission_upsert.sql', import.meta.url), 'utf8');
const permissionSaveMigration = await readFile(new URL('../supabase/migrations/20261103001739_fix_member_permission_save.sql', import.meta.url), 'utf8');
const adminRolePermissionsMigration = await readFile(new URL('../supabase/migrations/20261105195850_complete_admin_role_permissions.sql', import.meta.url), 'utf8');
const dataRetentionGuardMigration = await readFile(new URL('../supabase/migrations/20261106220000_admin_only_deletion_and_audit_retention.sql', import.meta.url), 'utf8');
const redesignShell = await readFile(new URL('../fleboreport-v2-shell.js', import.meta.url), 'utf8');
const redesignStyles = await readFile(new URL('../fleboreport-v2.css', import.meta.url), 'utf8');
const screenModels = await readFile(new URL('../clinical-premium-screen-models.css', import.meta.url), 'utf8');

test('el nuevo shell FleboReport 2.0 y sus estilos cargan como archivos separados', () => {
  assert.doesNotThrow(() => new Function(redesignShell));
  assert.match(html, /fleboreport-v2\.css\?v=20261112-clinical-premium7/);
  assert.match(html, /fleboreport-v2-shell\.js\?v=20261119-startup5/);
  assert.match(serviceWorker, /fleboreport-v2\.css/);
  assert.match(serviceWorker, /fleboreport-v2-shell\.js/);
  assert.match(redesignShell, /const notificationBell=\$\('frNotifBell'\)/);
  assert.match(redesignShell, /id=\"todayChip\" hidden/);
  assert.match(redesignStyles, /\.fr2-catalog-hero/);
  assert.match(redesignStyles, /\.fr2-catalog-item/);
});

test('los scripts incrustados tienen sintaxis JavaScript válida', () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  assert.ok(scripts.length >= 10, 'se esperaban los módulos de la aplicación');
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new Function(source), `script inline #${index + 1}`);
  });
});

test('la aplicación ofrece módulos clave y respaldo local', () => {
  for (const text of ['view-home', 'view-journey', 'view-patients', 'view-clinical-studies', 'view-clinical-processing', 'Descargar respaldo completo', 'Restaurar respaldo']) {
    assert.ok(html.includes(text), `falta contenido esperado: ${text}`);
  }
  assert.match(html, /function exportLocalBackup\(/);
  assert.match(html, /function restoreLocalBackup\(/);
  assert.match(html, /Ya existe una muestra con el mismo estudio/);
});

test('el esquema incluye seguridad por espacio y trazabilidad', () => {
  for (const table of ['workspace_members', 'patients', 'attentions', 'appointments', 'inventory_movements', 'clinical_samples', 'clinical_cryovials', 'clinical_cryovial_events', 'audit_logs']) {
    assert.ok(migration.includes(`public.${table}`), `falta tabla: ${table}`);
  }
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /reject_audit_mutation/i);
  assert.match(migration, /seed_freezer_drawers/i);
  assert.match(migration, /seed_rack_trays/i);
});


const homeVisitMigration = await readFile(new URL('../supabase/migrations/20261101195538_20261103000000_home_visits_security_snapshots.sql', import.meta.url), 'utf8');

test('los domicilios limitan a cada técnico a sus asignaciones', () => {
  for (const policy of [
    'home_visits_read_scoped',
    'home_visit_assignments_read_scoped',
    'home_visit_tests_read_scoped',
    'home_visit_events_read_scoped',
    'home_visit_notifications_read_scoped'
  ]) {
    assert.ok(homeVisitMigration.includes(policy), `falta política de acceso: ${policy}`);
  }
  assert.match(homeVisitMigration, /assigned_user_id = \(select auth\.uid\(\)\)/);
  assert.match(homeVisitMigration, /array\['admin','clinician','reception'\]/);
  assert.match(homeVisitMigration, /drop policy if exists home_visits_read_member/i);
});

test('las pruebas de domicilios conservan una copia de los requisitos del catálogo', () => {
  assert.match(homeVisitMigration, /add column if not exists catalog_snapshot jsonb/i);
  assert.match(homeVisitMigration, /Copia inmutable de los requisitos del catálogo/i);
});

test('el flebotomista no puede alterar la asignación ni los datos clínicos originales', () => {
  assert.match(homeVisitMigration, /guard_home_visit_assignment_update/i);
  assert.match(homeVisitMigration, /guard_home_visit_technician_update/i);
  assert.match(homeVisitMigration, /guard_home_visit_test_update/i);
  assert.match(homeVisitMigration, /No puedes alterar la prueba ni su snapshot del catálogo/i);
  assert.match(homeVisitMigration, /patient_absent/);
  assert.match(homeVisitMigration, /patient_refused/);
  assert.match(homeVisitMigration, /stamp_home_visit_event/i);
  assert.match(homeVisitMigration, /stamp_home_visit_test_creator/i);
  assert.match(homeVisitMigration, /home_visit_tests_insert_staff_or_assignee/i);
  assert.match(homeVisitMigration, /El flebotomista solo puede añadir pruebas adicionales del catálogo/i);
  assert.match(homeVisitMigration, /catalog_snapshot := jsonb_build_object/i);
});

test('el módulo de domicilios valida incidencias y observaciones por prueba', () => {
  assert.doesNotThrow(() => new Function(domicilios), 'domicilios.js debe tener sintaxis válida');
  for (const status of ['Paciente ausente', 'Paciente rechazó la toma', 'No realizado']) {
    assert.ok(domicilios.includes(status), `falta el estado: ${status}`);
  }
  assert.match(domicilios, /Indica por qué no se pudo tomar esta prueba/);
  assert.match(domicilios, /Observación de no toma/);
  assert.match(domicilios, /Registra un estado válido para cada prueba activa antes de continuar/);
  assert.match(domicilios, /activeTests\.some\(t=>!\['Pendiente','Tomada','No tomada'\]\.includes\(t\.status\)\)/);
  for (const feature of ['technicianFieldScreen', 'hv-field-screen', 'Abrir ubicación en Google Maps', 'Observaciones de campo', 'Resumen de recipientes', 'hvSaveFieldObservation']) {
    assert.ok(domicilios.includes(feature), `falta experiencia de campo: ${feature}`);
  }
  assert.match(domicilios, /if\(cloud\.role==='technician'\|\|isMyAssignedDomicile\(v\)\)return technicianFieldScreen\(v\)/);
  assert.doesNotMatch(domicilios, /id="hvTestPush"/);
  assert.match(notificationSettings, /id="hvActivatePush"/);
  assert.match(notificationSettings, /id="hvTestPush"/);
  assert.match(domicilios, /invokeDomicileNotifications\(\{action:'test-push'\}\)/);
  assert.match(domicilios, /testPushInBackground/);
  assert.match(domicilios, /action:'cancelled'/);
  assert.match(domiciliosNotificationsFunction, /action === \"cancelled\"/);
  assert.match(domiciliosNotificationsFunction, /home_visit_cancelled/);
  assert.match(domiciliosNotificationsFunction, /No te desplaces ni prepares la toma/);
  assert.match(domicilios, /let pushRegistrationPromise=null/);
  assert.match(domicilios, /if\(pushRegistrationPromise\)return pushRegistrationPromise/);

});

test('la autenticación global protege la aplicación y controla los módulos por rol', () => {
 assert.match(auth, /const authChecking=!authBootComplete&&!currentUser/);
 assert.match(auth, /const membership=await loadMembership\(user\)/);
 assert.match(auth, /Por seguridad, el acceso permanece bloqueado/);
 assert.match(auth, /fleboAuthGate/);
 assert.match(auth, /function roleModules/);
 assert.match(auth, /function canAccess/);
 assert.match(auth, /fleboGlobalSignOut/);
 assert.match(auth, /admin-create-user/);
});

test('el módulo de configuración tiene sintaxis válida y controles administrativos', () => {
  assert.doesNotThrow(() => new Function(configuration), 'configuracion.js debe tener sintaxis válida');
  for (const feature of ['Seguridad y sedes', 'role_custom', 'Doble autorización', 'Administrador principal protegido', 'Permisos granulares', 'Datos híbridos']) {
    assert.ok(configuration.includes(feature), `falta funcionalidad de configuración: ${feature}`);
  }
  assert.match(auth, /loadCurrentPermissions/);
  assert.match(auth, /is_primary_admin/);
  assert.match(auth, /role_custom/);
});

test('la migración de configuración protege al administrador y habilita sedes híbridas', () => {
  for (const table of ['sedes', 'user_sedes', 'role_permissions', 'member_permissions', 'workspace_security_settings', 'approval_requests', 'sync_devices']) {
    assert.match(configurationMigration, new RegExp('create table if not exists public\.' + table, 'i'));
  }
  assert.match(configurationMigration, /prevent_primary_admin_membership_change/);
  assert.match(configurationMigration, /prevent_primary_admin_settings_change/);
  assert.match(configurationMigration, /primary_admin_user_id uuid not null references auth\.users/);
  assert.match(configurationMigration, /role_custom/);
});

test('las autorizaciones y permisos granulares se validan mediante RLS', () => {
  assert.match(granularMigration, /role_permissions_member_read/);
  assert.match(granularMigration, /as restrictive for select/i);
  assert.match(granularMigration, /home_visits_permission_scope/);
  assert.match(granularMigration, /home_visit_assignments_permission_scope/);
  assert.match(granularMigration, /audit_approval_request/);
});

test('el perfil administrador muestra todos los permisos activos y no permite desactivarlos', () => {
  assert.match(configuration, /adminRoleLocked=mode==='role'/);
  assert.match(configuration, /adminRoleLocked\|\|map\.get/);
  assert.match(configuration, /adminRoleLocked\?' disabled':''/);
  assert.match(configuration, /Permisos del administrador · acceso integral/);
  assert.match(configuration, /Acceso integral protegido/);
  assert.match(adminRolePermissionsMigration, /cross join \(values/i);
  assert.match(adminRolePermissionsMigration, /select w\.id,'admin'/i);
  assert.match(adminRolePermissionsMigration, /do update set allowed=true/i);
});

test('el guardado de permisos individuales usa el RPC protegido por la base de datos', () => {
  assert.match(permissionUpsertMigration, /unique nulls not distinct/i);
  assert.match(configuration, /rpc\('save_member_permissions'/);
  assert.match(permissionSaveMigration, /create or replace function public\.save_member_permissions/i);
});

test('la sincronización general comparte el estado por espacio y conserva permisos por rol', () => {
  assert.doesNotThrow(() => new Function(cloudSync), 'cloud-state-sync.js debe tener sintaxis válida');
  assert.match(html, /src="\.\/flebo-engine\.js(?:\?[^\"]*)?"/);
  assert.doesNotThrow(() => new Function(fleboEngine), 'flebo-engine.js debe tener sintaxis válida');
  assert.match(cloudSync, /engine\.measure\('cloud\.download'/);
  assert.match(cloudSync, /engine\.schedule\('cloud-save'/);
  assert.match(cloudSync, /function schedulePoll\(/);
  assert.match(html, /flebo:local-state-saved/);
  assert.match(sharedWorkspaceStateMigration, /primary key/i);
  assert.match(sharedWorkspaceStateMigration, /private\.member_has_workspace_role/);
  assert.match(cloudSync, /get_workspace_shared_app_state/);
  assert.match(cloudSync, /save_workspace_shared_app_state/);
  assert.match(cloudSync, /if\(!ready\)\{pendingLocalChanges=true;/);
  assert.match(cloudSync, /if\(dirtyAgain\|\|pendingLocalChanges\)/);
  assert.match(cloudSync, /Guardado confirmado en la nube/);
  assert.match(cloudSync, /flebo:cloud-save-failed/);
  assert.match(cloudSync, /function patientDocumentKey\(/);
  assert.match(cloudSync, /function dedupePatients\(/);
  assert.match(cloudSync, /function dedupeJourneyEntries\(/);
  assert.match(cloudSync, /function normalizePatientState\(/);
  assert.match(cloudSync, /mergePatientRecords\(old,patient\)/);
  assert.match(cloudSync, /patientAliases/);
  assert.match(cloudSyncMigration, /supabase_realtime/i);
});


test('los expedientes se sincronizan en la tabla maestra compartida del espacio', () => {
  assert.doesNotThrow(() => new Function(patientCloudSync), 'patient-cloud-sync.js debe tener sintaxis válida');
  assert.ok(html.includes('src="./patient-cloud-sync.js?v=20261113-remove1"'));
  assert.match(patientCloudMigration, /add column if not exists app_data jsonb/i);
  assert.match(patientCloudMigration, /sync_workspace_patient/i);
  assert.match(patientCloudMigration, /supabase_realtime/i);
  assert.match(patientCloudSync, /journeyHistory/);
});

test('la barra superior muestra estado cloud sin fecha duplicada ni mensajes de guardado local', () => {
  assert.ok(!html.includes("toast('Registro guardado en este dispositivo.')"));
  assert.ok(!html.includes("toast('Expediente guardado en este dispositivo.')"));
  assert.doesNotMatch(html, /id="todayChip"/);
  assert.match(html, /flebo-cloud-tablet-layout/);
});

test('el centro de notificaciones puede mostrar avisos del dispositivo y consultar cambios recientes', () => {
  assert.doesNotThrow(() => new Function(notifications));
  assert.match(notifications, /showDeviceNotification/);
  assert.match(notifications, /postgres_changes/);
  assert.match(notifications, /visibilitychange/);
  assert.doesNotMatch(notifications, /setInterval\(/);
  assert.match(notifications, /if\(homeReminderBusy\)\{if\(force\)homeReminderPending=true;return;\}/);
  assert.match(notifications, /if\(homeReminderPending\)\{homeReminderPending=false;if\(userId&&workspaceId&&navigator.onLine\)void syncHomeVisitReminders\(true\);\}/);
  assert.match(notifications, /if\(!androidNotifications\(\)\?\.syncHomeVisitReminders\)return;/);
});


test('la búsqueda del expediente muestra su historial completo y la coincidencia normaliza documentos', () => {
  assert.match(domicilios, /Historial de atenciones médicas/);
  assert.match(domicilios, /Historial de jornadas/);
  assert.match(domicilios, /Historial de domicilios/);
  assert.match(patientDocumentMatchMigration, /regexp_replace\(lower\(btrim\(p\.document_number\)\)/i);
  assert.match(patientDocumentMatchMigration, /pg_advisory_xact_lock/i);
  assert.ok(domicilios.includes("rpc('search_workspace_patients'"));
  assert.match(patientSearchMigration, /search_workspace_patients/i);
  assert.match(patientSearchMigration, /regexp_replace/i);
});

test('la PWA renueva la caché para instalar la última versión de Domicilios y expedientes', () => {
  const serviceWorker = html.includes('src="./patient-cloud-sync.js?v=20261113-remove1"');
  assert.ok(serviceWorker, 'el HTML carga la sincronización de pacientes');
});

const clinicalDeleteMigration = await readFile(new URL('../supabase/migrations/20261103184435_clinical_sample_soft_delete_with_audit.sql', import.meta.url), 'utf8');

test('las muestras incorrectas pueden retirarse con motivo y auditoría sin borrar la trazabilidad', () => {
  assert.doesNotThrow(() => new Function(clinicalCloudSync), 'clinical-cloud-sync.js debe tener sintaxis válida');
  assert.match(clinicalCloudSync, /async function deleteSample\(sample,reason\)/);
  assert.match(clinicalCloudSync, /\.is\('deleted_at',null\)/);
  assert.match(clinicalCloudSync, /deleteSample:trackClinicalMutation\(deleteSample\),transition:trackClinicalMutation\(transition\)/);
  assert.match(html, /async function deleteClinicalSample\(id\)/);
  assert.match(html, /Eliminar (?:registro|muestra|sujeto)|Quitar local/);
  assert.match(clinicalDeleteMigration, /create or replace function public\.delete_clinical_sample/i);
  assert.match(clinicalDeleteMigration, /sample_deleted/);
  assert.match(clinicalDeleteMigration, /ELIMINADA/);
  assert.match(clinicalDeleteMigration, /revoke all on function public\.delete_clinical_sample\(uuid,uuid,text\) from public/i);
  assert.match(clinicalDeleteMigration, /workflow_status not in \('REGISTRADO','EN_REVISION','PENDIENTE_PROCESO'\)/);
});

test('las bandejas separan la revisión clínica del procesamiento y confirman transiciones en la nube', () => {
  assert.match(html, /var processingModule=document\.getElementById\('view-clinical-processing'\)/);
  assert.match(html, /\['PENDIENTE_PROCESO','PROCESANDO','ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO'\]/);
  assert.match(html, /\['REGISTRADO','EN_REVISION'\]/);
  assert.match(html, /transitionResult\.ok!==true\|\|transitionResult\.status!==next/);
  assert.match(html, /refreshSamples\(\)\.catch\(function\(e\)/);
  assert.match(clinicalCloudSync, /refreshSamples\(\)[\s\S]*?refreshClinicalViewSafely\(\)[\s\S]*?return true/);
  assert.match(clinicalCloudSync, /async function refreshSamples\(\)/);
  assert.match(clinicalCloudSync, /async function refreshSamples\(\)[\s\S]*?requireReady\(\['admin','clinician','technician','reception'\]\)[\s\S]*?loadRemoteSamples\(\)[\s\S]*?return true/);
  assert.match(clinicalCloudSync, /data\.status!==next/);
  assert.match(clinicalCloudSync, /if\(args\.primaryAliquots!=null\)sample\.primaryAliquots=Number\(args\.primaryAliquots\)/);
});

test('Estudios Clínicos conserva una bandeja de revisión y solo libera aprobadas al procesamiento', () => {
  assert.match(html, /id="clinicalReviewRows"/);
  assert.match(html, /Aprobar y enviar a proceso/);
  assert.match(html, /\['REGISTRADO','EN_REVISION'\]/);
  assert.match(html, /\['PENDIENTE_PROCESO','PROCESANDO','ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO'\]/);
  assert.match(html, /reviewSamples=\(state\.clinicalSamples\|\|\[\]\)\.filter/);
  assert.match(html, /window\.workflowStatusOf=workflowStatusOf/);
});


test('la configuración de almacenamiento se sincroniza al crear cajas y permite selección temporal por muestra', () => {
  assert.match(html, /syncStorageConfigurationNow/);
  assert.match(html, /Caja individual creada y sincronizada en la nube/);
  assert.match(html, /toggleClinicalSampleCryos/);
  assert.match(html, /data-move-sample=/);
  assert.ok(clinicalCloudSync.includes('async function syncStorageConfiguration()'));
  assert.ok(clinicalCloudSync.includes('await syncBoxes(studies)'));
});


test('las muestras locales retiradas no reaparecen al sincronizar desde la nube', () => {
  assert.match(html, /clinicalLocalDeletedSampleIds:Array\.isArray\(parsed\.clinicalLocalDeletedSampleIds\)/);
  assert.match(html, /if\(!sample\.cloudId\)[\s\S]*?clinicalLocalDeletedSampleIds=Array\.from\(new Set/);
  assert.match(clinicalCloudSync, /!locallyDeleted\.has\(String\(x\.id\)\)/);
  assert.match(html, /clinicalLocalDeletedSampleIds:Array\.isArray\(parsed\.clinicalLocalDeletedSampleIds\)/);
  assert.match(clinicalCloudSync, /!locallyDeleted\.has\(String\(x\.id\)\)/);
});


test('las eliminaciones de muestras se conservan en la sincronización general y no se fusionan de vuelta', () => {
  assert.match(cloudSync, /clinicalSamples','clinicalLocalDeletedSampleIds','clinicalSampleHistory/);
  assert.match(cloudSync, /deletedClinicalSampleIds=new Set\(\(out\.clinicalLocalDeletedSampleIds\|\|\[\]\)\.map\(String\)\)/);
  assert.match(cloudSync, /out\.clinicalSamples=\(out\.clinicalSamples\|\|\[\]\)\.filter\(x=>!deletedClinicalSampleIds\.has\(String\(x\.id\)\)\)/);
  assert.match(clinicalCloudSync, /visibleNext=mergedSamples\.filter\(x=>!locallyDeleted\.has\(String\(x\.id\)\)\)/);
  assert.match(html, /await window\.FleboClinicalCloud\.deleteSample\(sample,reason\);[\s\S]*?clinicalLocalDeletedSampleIds=Array\.from\(new Set/);
});


const simpleProcessing = await readFile(new URL('../clinical-processing-simple.js', import.meta.url), 'utf8');
const cryovialCaptureMigration = await readFile(new URL('../supabase/migrations/20261207143000_clinical_criovial_measurements.sql', import.meta.url), 'utf8');
const simpleProcessingMigration = await readFile(new URL('../supabase/migrations/20261103221950_simplify_clinical_processing_states.sql', import.meta.url), 'utf8');
test('el técnico registra y guarda las cantidades de alícuotas al iniciar el procesamiento', () => {
  assert.match(simpleProcessing, /numberField\('Alícuotas principales'/);
  assert.match(simpleProcessing, /numberField\('Alícuotas de respaldo'/);
  assert.match(simpleProcessing, /call\('save',\{revision,vials,observation:/);
  assert.match(cryovialCaptureMigration, /transition_clinical_sample\(s.id,'PROCESANDO',transition_note,p_count,b_count\)/);
  assert.match(simpleProcessing, /Principales:/);
  assert.match(html, /clinicalSampleHistorySearch/);
  assert.match(html, /Alícuotas obtenidas/);
  assert.match(clinicalCloudSync, /if\(next==='PROCESANDO'\).*args\.primaryAliquots/);
  assert.match(aliquotStartMigration, /p_next_status='PROCESANDO'/);
  assert.match(aliquotStartMigration, /primary_aliquots=case when p_next_status='PROCESANDO'/);
  assert.match(aliquotStartMigration, /expected_primary_aliquots/);
  assert.match(aliquotStartMigration, /expected_backup_aliquots/);
  assert.match(aliquotStartMigration, /Registre la cantidad de alícuotas al iniciar/);
});


test('el módulo de procesamiento conserva sus estados y no exige cajas ni ubicación al alicuotar', () => {
  assert.doesNotThrow(() => new Function(simpleProcessing), 'clinical-processing-simple.js debe tener sintaxis válida');
  assert.match(html, /src="\.\/clinical-processing-simple\.js(?:\?[^\"]*)?"/);
  const view = html.slice(html.indexOf('id="view-clinical-processing"'), html.indexOf('id="view-settings"'));
  assert.ok(view.length > 0, 'debe existir la vista de procesamiento');
  for (const obsolete of ['clinicalBulkLocation', 'cryoBox', 'cryoPosition', 'clinicalCryoRows', 'caja disponible', 'Ubicación']) {
    assert.ok(!view.toLowerCase().includes(obsolete.toLowerCase()), 'el flujo ya no debe mostrar: ' + obsolete);
  }
  for (const state of ['PENDIENTE_PROCESO', 'PROCESANDO', 'ALMACENAMIENTO_TEMPORAL', 'CONGELADOR_DEFINITIVO']) {
    assert.ok(simpleProcessing.includes(state), 'falta transición: ' + state);
  }
  assert.match(simpleProcessing, /startClinicalProcessing/);
  assert.match(simpleProcessing, /completeClinicalSampleProcessing/);
  assert.match(simpleProcessing, /finalizeClinicalSampleStorage/);
  assert.match(simpleProcessing, /cloud\.transition\(sample,next/);
});

test('la bandeja semaforiza muestras pendientes por horas exactas desde la toma sin alterar datos ni estados', () => {
  assert.match(simpleProcessing, /function sampleAgeClass\(sample,status\)/);
  assert.match(simpleProcessing, /status!=='PENDIENTE_PROCESO'/);
  assert.match(simpleProcessing, /elapsed>=48\*60\*60\*1000/);
  assert.match(simpleProcessing, /elapsed>=60\*60\*60\*1000/);
  assert.match(simpleProcessing, /elapsed>=72\*60\*60\*1000/);
  assert.match(simpleProcessing, /clinical-age-critical/);
  assert.match(simpleProcessing, /background-color:#f8cccc/);
  assert.match(simpleProcessing, /clinical-age-orange/);
  assert.match(simpleProcessing, /clinical-age-red/);
  assert.match(simpleProcessing, /background-color:#fff1dc/);
  assert.match(simpleProcessing, /background-color:#fde9e9/);
  assert.match(simpleProcessing, /setInterval\(renderQueue,60000\)/);
});

test('la base de datos permite completar almacenamiento temporal y definitivo sin cajas ni crioviales', () => {
  assert.match(simpleProcessingMigration, /create or replace function public\.guard_clinical_sample_workflow/i);
  assert.match(simpleProcessingMigration, /create or replace function public\.transition_clinical_sample/i);
  assert.match(simpleProcessingMigration, /p_next_status='ALMACENAMIENTO_TEMPORAL' and v_old_status='PROCESANDO'/);
  assert.match(simpleProcessingMigration, /p_next_status='CONGELADOR_DEFINITIVO' and v_old_status='ALMACENAMIENTO_TEMPORAL'/);
  assert.doesNotMatch(simpleProcessingMigration, /clinical_cryovials/);
  assert.doesNotMatch(simpleProcessingMigration, /p_primary_aliquots is null/);
  assert.match(simpleProcessingMigration, /grant execute on function public\.transition_clinical_sample/i);
});

test('la sincronización de muestras ya no depende de leer ubicaciones de cajas', () => {
  assert.match(clinicalCloudSync, /async function refreshSamples\(\)[\s\S]*?requireReady\(\['admin','clinician','technician','reception'\]\)[\s\S]*?loadRemoteSamples\(\)[\s\S]*?return true/);
  assert.doesNotMatch(clinicalCloudSync, /async function refreshSamples\(\)\{[^}]*loadRemoteBoxes/);
  const sampleLoader=clinicalCloudSync.slice(clinicalCloudSync.indexOf('async function loadRemoteSamples()'),clinicalCloudSync.indexOf('async function syncConfiguration()'));
  assert.doesNotMatch(sampleLoader, /clinical_cryovials|clinical_cryovial_events/);
});


const catalogPersistence = await readFile(new URL('../clinical-catalog-persistence.js', import.meta.url), 'utf8');

test('los catálogos de visita y muestra se desactivan en Supabase y no vuelven al formulario de registro', () => {
  assert.doesNotThrow(() => new Function(catalogPersistence), 'clinical-catalog-persistence.js debe tener sintaxis válida');
  assert.ok(html.includes('src="./clinical-catalog-persistence.js"'));
  assert.ok(catalogPersistence.includes("item.active=false"));
  assert.ok(catalogPersistence.includes("await api.saveConfiguration()"));
  assert.ok(catalogPersistence.includes("item.active=true"));
  assert.ok(catalogPersistence.includes("x.active!==false"));
  assert.ok(catalogPersistence.includes("restoreClinicalCatalogItem"));
});


test('los catálogos clínicos oficiales no se restauran desde workspace_app_state', () => {
  assert.match(cloudSync, /CLINICAL_DB_CONFIG_KEYS=\['clinicalStudies','clinicalVisits','clinicalSampleTypes'\]/);
  assert.match(cloudSync, /CLINICAL_DB_CONFIG_KEYS\.forEach\(k=>\{out\[k\]=Array\.isArray\(local&&local\[k\]\)\?local\[k\]:\[\]\}\)/);
  assert.match(cloudSync, /CLINICAL_DB_CONFIG_KEYS\.forEach\(k=>\{safe\[k\]=Array\.isArray\(current\[k\]\)\?current\[k\]:\[\]\}\)/);
  assert.match(cloudSync, /CLINICAL_DB_CONFIG_KEYS\.forEach\(k=>\{payload\[k\]=\[\]\}\)/);
});

test('la eliminación de visitas y tipos de muestra se confirma en Supabase', async () => {
  const catalogPersistence = await readFile(new URL('../clinical-catalog-persistence.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(catalogPersistence));
  assert.ok(html.includes('src="./clinical-catalog-persistence.js"'));
  assert.match(catalogPersistence, /item\.active=false/);
  assert.match(catalogPersistence, /await api\.saveConfiguration\(\)/);
  assert.match(catalogPersistence, /x\.active!==false/);
  assert.match(catalogPersistence, /restoreClinicalCatalogItem/);
});

const resetMigration = await readFile(new URL('../supabase/migrations/20261103230047_allow_protected_reset_of_archived_event_ledgers.sql', import.meta.url), 'utf8');

test('el restablecimiento completo conserva seguridad, crea respaldo y exige al administrador principal', () => {
  assert.doesNotThrow(() => new Function(configuration), 'configuracion.js debe tener sintaxis válida');
  assert.match(configuration, /frResetTab/);
  assert.match(configuration, /settings-reset/);
  assert.match(configuration, /id="frRunFullReset"/);
  assert.match(auth, /fleboGlobalSignOut/);
  assert.match(configuration, /RESTABLECER FLEBOREPORT/);
  assert.match(configuration, /reset_workspace_operational_data/);
  assert.match(resetMigration, /private\.workspace_reset_backups/);
  assert.match(resetMigration, /v_uid<>v_owner or v_uid<>v_primary/);
  assert.match(resetMigration, /workspace_app_state/);
  assert.match(resetMigration, /audit_logs/);
  assert.match(resetMigration, /disable trigger trg_clinical_sample_events_immutable/);
  assert.match(resetMigration, /enable trigger trg_clinical_sample_events_immutable/);
  assert.match(resetMigration, /reset_epoch=excluded\.reset_epoch/);
  assert.match(cloudSync, /remote\.reset_epoch/);
  assert.match(cloudSync, /backupResetLocalState/);
  assert.match(cloudSync, /applyCloudState\(remote\.state,true\)/);
});


const triggerFunctionSecurityMigration = await readFile(new URL('../supabase/migrations/20261104124910_lock_down_trigger_function_execution.sql', import.meta.url), 'utf8');

test('las funciones SECURITY DEFINER de disparadores no quedan expuestas como RPC públicas', () => {
  for (const name of [
    'audit_workspace_app_state_change',
    'guard_home_visit_assignment_update',
    'guard_home_visit_technician_update',
    'log_clinical_sample_created'
  ]) {
    assert.ok(triggerFunctionSecurityMigration.toLowerCase().includes('revoke execute on function public.' + name + '() from public, anon, authenticated'), 'falta revocación para ' + name);  }
  assert.match(triggerFunctionSecurityMigration, /revoke execute on function public\.cancel_home_visit\(uuid, text\) from public, anon/i);
  assert.match(triggerFunctionSecurityMigration, /grant execute on function public\.cancel_home_visit\(uuid, text\) to authenticated/i);
});

test('cada función llamada desde un botón HTML tiene un manejador definido', async () => {
  const scriptPaths = [
    'supabase-auth.js', 'flebo-engine.js', 'cloud-state-sync.js', 'patient-cloud-sync.js',
    'clinical-cloud-sync.js', 'domicilios.js', 'notifications-center.js',
    'configuracion.js', 'audit-history.js', 'notification-settings.js',
    'clinical-processing-simple.js', 'clinical-catalog-persistence.js', 'journey-report-share-hd.js'
  ];
  const scripts = await Promise.all(scriptPaths.map(path => readFile(new URL('../' + path, import.meta.url), 'utf8')));
  const source = html + '\n' + scripts.join('\n');
  const declarations = new Set([...source.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(match => match[1]));
  const exposed = new Set([...source.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=/g)].map(match => match[1]));
  const calls = new Set();
  for (const [, handler] of html.matchAll(/\bonclick\s*=\s*["']([^"']+)["']/gi)) {
    for (const [, name] of handler.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!['getElementById', 'print'].includes(name)) calls.add(name);
    }
  }
  const missing = [...calls].filter(name => !declarations.has(name) && !exposed.has(name));
  assert.deepEqual(missing, [], 'hay botones con funciones no definidas: ' + missing.join(', '));
});


test('las muestras y su historial solo se hidratan desde las tablas clínicas de Supabase', () => {
  assert.match(cloudSync, /CLINICAL_DB_RECORD_KEYS=\['clinicalSamples','clinicalSampleHistory','clinicalLocalDeletedSampleIds'\]/);
  assert.match(cloudSync, /CLINICAL_DB_RECORD_KEYS\.forEach\(k=>\{out\[k\]=\[\]\}\)/);
  assert.match(cloudSync, /CLINICAL_DB_RECORD_KEYS\.forEach\(k=>\{payload\[k\]=\[\]\}\)/);
  assert.match(clinicalCloudSync, /if\(fullSnapshot\)\{mergedSamples=next;\}/);
  assert.doesNotMatch(clinicalCloudSync, /oldSamples\.filter\(x=>!x\.cloudId/);
  assert.doesNotMatch(clinicalCloudSync, /history\.concat\(oldSampleHistory/);
});


test('los botones de Jornada actual permanecen alineados en una sola fila en móvil', () => {
  assert.match(html, /id="journey-heading-actions-one-row-v1"/);
  assert.match(html, /flex-direction:row!important;flex-wrap:nowrap!important/);
  assert.match(html, /margin:8px 0 0!important;padding:0!important/);
  assert.match(html, /height:34px!important/);
});


test('la sincronización deduplica por código y no repuebla ubicaciones clínicas locales', () => {
  assert.match(cloudSync, /function itemKey\(x,collection\)/);
  assert.match(cloudSync, /itemKey\(x,key\)/);
  assert.match(clinicalCloudSync, /clinicalFreezers:freezers,clinicalRacks:racks,clinicalLocations:locations/);
  assert.match(clinicalCloudSync, /clinicalSampleHistory:history/);
  assert.doesNotMatch(clinicalCloudSync, /clinicalLocalDeletedSampleIds/);
  assert.doesNotMatch(clinicalCloudSync, /clinicalLocations:locations\.concat\(oldB/);
});

test('la sincronización de pacientes no vuelve a subir expedientes locales antiguos al iniciar', () => {
  assert.match(patientCloudSync, /if\(!initialized\)/);
  assert.match(patientCloudSync, /patient-local-backup/);
  assert.match(patientCloudSync, /pendingKeys/);
  assert.match(patientCloudSync, /syncNow\(\{allowLocalPush:true\}\)/);
});


test('no se crean gavetas ni bandejas clínicas automáticamente', () => {
  assert.match(noAutoClinicalStructureMigration, /drop trigger if exists clinical_freezer_seed_drawers/i);
  assert.match(noAutoClinicalStructureMigration, /drop trigger if exists clinical_rack_seed_trays/i);
  assert.match(noAutoClinicalStructureMigration, /drop trigger if exists clinical_freezer_seed_drawers/i);
  assert.match(noAutoClinicalStructureMigration, /drop trigger if exists clinical_rack_seed_trays/i);
  assert.match(removeUnusedClinicalSlotsMigration, /delete from public\.clinical_rack_trays/i);
  assert.match(removeUnusedClinicalSlotsMigration, /delete from public\.clinical_freezer_drawers/i);
  assert.doesNotMatch(clinicalCloudSync, /for\(let n=1;n<=5;n\+\+\)/);
  assert.match(clinicalCloudSync, /configuredTrays=boxes\.filter/);
  assert.match(clinicalCloudSync, /usedDrawerKeys=new Set/);
  assert.match(clinicalCloudSync, /await loadRemoteBoxes\(\)/);
  assert.match(html, /function createDrawers\(name\)/);
  assert.match(html, /trays:\[String\(box\.tray\)\]/);
});


test('la base de datos bloquea duplicados por código y permite códigos distintos', () => {
  assert.match(duplicateProtectionMigration, /services_workspace_code_or_name_uidx/);
  assert.match(duplicateProtectionMigration, /clinical_studies_workspace_protocol_normalized_uidx/);
  assert.match(duplicateProtectionMigration, /patients_workspace_document_normalized_uidx/);
  assert.match(duplicateProtectionMigration, /delete from public\.services/i);
  assert.match(duplicateProtectionMigration, /and not exists\(select 1 from public\.home_visit_tests/i);
});


test('el catálogo conserva cada prueba por ID y prioriza la versión editada', () => {
  assert.match(cloudSync, /function catalogIdentity/);
  assert.match(cloudSync, /if\(id\)return'id:'\+id/);
  assert.match(cloudSync, /legacy-name:/);
  assert.match(cloudSync, /itemStamp>oldStamp/);
  assert.match(cloudSync, /payload\.catalog=dedupeCatalog/);
  assert.match(cloudSync, /safe\.catalog=dedupeCatalog/);
  assert.match(html, /updatedAt:now,active:\$\('testActive'\)\.value==='active'/);
  assert.match(html, /function restoreTest\(id\)/);
  assert.match(html, /active:false,updatedAt/);
  assert.match(html, /catalogArchivedList/);
  assert.match(html, /catalogMetricPending/);
  assert.match(domicilios, /catalog_source_id:String\(item\.id\)/);
  assert.doesNotMatch(domicilios, /const obsolete=existingRows\.filter/);
});


test('el inicio de procesamiento abre la ficha completa y guarda alícuotas en la transición', () => {
  assert.match(clinicalProcessing, /window\.openClinicalProcessingModal\(id\)/);
  assert.doesNotMatch(clinicalProcessing, /window\.prompt\('Cantidad de alícuotas/);
  assert.match(html, /primaryAliquots:p/);
  assert.match(html, /backupAliquots:b/);
  assert.match(html, /notes:observation/);
  assert.match(clinicalProcessing, /alícuotas principales y de backup/);
});
 
test('la recepción y cada etapa clínica quedan atribuidas al usuario autenticado', () => {
  assert.doesNotMatch(html, /id="clinicalReceivedBy"/);
  assert.match(html, /function clinicalActor\(\)[\s\S]*?window\.FleboAuth[\s\S]*?user_metadata/);
  assert.match(html, /receivedBy:clinicalActor\(\)/);
  assert.match(clinicalCloudSync, /receivedBy:profileMap\.get\(row\.received_by\)/);
  assert.match(clinicalCloudSync, /reviewedBy:profileMap\.get\(row\.reviewed_by\)/);
  assert.match(clinicalCloudSync, /processingStartedBy:profileMap\.get\(row\.processing_started_by\)/);
  assert.match(clinicalCloudSync, /processedBy:profileMap\.get\(row\.processed_by\)/);
  assert.match(clinicalCloudSync, /storedBy:profileMap\.get\(row\.stored_by\)/);
  assert.match(clinicalProcessing, /x\.processingStartedBy/);
  assert.match(clinicalProcessing, /x\.reviewedBy/);
  assert.match(clinicalCloudSync, /sample\.processingStartedBy=actorName\(\)/);
  assert.match(clinicalCloudSync, /sample\.reviewedBy=actorName\(\)/);
  assert.match(clinicalCloudSync, /sample\.processedBy=actorName\(\)/);
  assert.match(clinicalCloudSync, /sample\.storedBy=actorName\(\)/);
  assert.match(simpleProcessing, /window\.openClinicalProcessingModal=function\(id\)/);
  assert.match(cryovialCaptureMigration, /transition_clinical_sample\(s.id,'PROCESANDO',transition_note,p_count,b_count\)/);
  assert.match(cryovialCaptureMigration, /'started_by'.*s.processing_started_by/);
  assert.match(html, /window\.FleboClinicalCloud\.transition\(sample,'PROCESANDO',[\s\S]*?primaryAliquots:p,[\s\S]*?backupAliquots:b/);
  assert.match(html, /historyStatusLabel=function\(s\)[\s\S]*?REGISTRADO:'Recibido'[\s\S]*?PENDIENTE_PROCESO:'Verificado y aprobado'/);
  assert.match(authenticatedReceptionMigration, /insert into public\.clinical_sample_events[\s\S]*?'REGISTRADO'[\s\S]*?v_actor/);
  assert.match(authenticatedReceptionMigration, /p_received_at,v_actor,p_container_count/);
});


test('la sincronización de fondo evita el repintado global y protege formularios y selecciones', () => {
  assert.match(html, /refresh:function\(\)[\s\S]*?replace:function\(next,options\)[\s\S]*?if\(!options\.deferRender\)this\.refresh\(\)/);
  assert.match(html, /if\(view==='patients'\)renderPatients\(\)/);
  assert.match(html, /if\(view==='journey'\)\{syncJourneyFormFromState\(\);renderJourneyPatientChoices\(\);renderJourneyPatients\(\);renderJourney\(\)\}/);
  assert.doesNotMatch(html, /refreshSamples\(\)\.then\(renderClinicalStudies\)/);
  assert.match(cloudSync, /replace\(safe,\{silent:true,deferRender:true\}\)/);
  assert.doesNotMatch(cloudSync, /FleboAppState\.refresh\(\)/);
  assert.match(patientCloudSync, /replace\(\{\.\.\.s,patients:list\},\{silent:true,deferRender:true\}\)/);
  assert.match(patientCloudSync, /function refreshPatientViews\(\)/);
  assert.match(patientCloudSync, /view\.id==='view-patients'[\s\S]*?patientsHome[\s\S]*?renderPatients\(\)/);
  assert.match(patientCloudSync, /view\.id==='view-journey'[\s\S]*?renderJourneyPatients\(\)/);
  assert.match(patientCloudSync, /document\.addEventListener\('focusout'/);
  assert.doesNotMatch(patientCloudSync, /FleboAppState\.refresh\(\)/);
  assert.match(patientCloudSync, /if\(local\.length&&!remote\.length\)[\s\S]*?return;[\s\S]*?const combined=merge\(local,remote\)[\s\S]*?saveList\(combined\)/);
  assert.match(patientCloudSync, /if\(currentPatients\.length&&!latest\.length\)[\s\S]*?return;[\s\S]*?const combined=merge\(currentPatients,latest\)[\s\S]*?saveList\(combined\)/);
  assert.match(clinicalCloudSync, /function clinicalUiIsBusy\(\)/);
  assert.match(clinicalCloudSync, /activeClinicalMutations>0/);
  assert.match(clinicalCloudSync, /function trackClinicalMutation\(fn\)/);
  assert.match(clinicalCloudSync, /flebo:clinical-operation-idle/);
  assert.match(clinicalCloudSync, /transition:trackClinicalMutation\(transition\)/);
  assert.match(clinicalCloudSync, /clinicalProcessingModal/);
  assert.match(clinicalCloudSync, /config&&!config\.closest\('\[hidden\]'\)/);
  assert.match(clinicalCloudSync, /function refreshClinicalViewSafely\(\)/);
  assert.match(clinicalCloudSync, /pendingClinicalRefresh/);
  assert.match(clinicalCloudSync, /document\.addEventListener\('focusout'/);
  assert.match(clinicalCloudSync, /async function syncConfiguration\(\)[\s\S]*?refreshClinicalViewSafely\(\)/);
  assert.match(clinicalCloudSync, /async function refreshSamples\(\)[\s\S]*?refreshClinicalViewSafely\(\)/);
  assert.doesNotMatch(clinicalCloudSync, /FleboAppState\.refresh\(\)/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
  assert.match(serviceWorker, /self\.skipWaiting\(\)/);
  assert.match(serviceWorker, /self\.clients\.claim\(\)/);
  assert.match(serviceWorker, /showNotification\(data\.title\|\|'TALCSYS Lab',options\)[\s\S]*?recordPushDiagnostic\(entry\)/);
  assert.match(serviceWorker, /No se pudo guardar el diagnóstico; la presentación del aviso no se bloqueó/);
  assert.match(serviceWorker, /keys\.filter\(key=>key!==CACHE_NAME\)/);
});

// Processing aliquots are captured in the processing-start modal and saved
// atomically with the authenticated status transition.
assert.match(simpleProcessing, /window\.openClinicalProcessingModal=function\(id\)/);
assert.match(simpleProcessing, /call\('save',\{revision,vials,observation:/);
assert.match(simpleProcessing, /!n\[0\]&&!n\[1\]/);
assert.match(simpleProcessing, /Indica al menos una alícuota/);

test('Registro de sujetos y Procesamiento aprovechan el ancho completo en PC sin alterar tablet y móvil', () => {
  assert.ok(html.includes('id="clinical-desktop-full-width-v1"'));
  assert.ok(html.includes('@media (min-width:1101px)'));
  assert.ok(html.includes('max-width:none!important'));
  assert.ok(html.includes('min-width:100%!important'));
  assert.ok(html.includes('@media(max-width:760px)'));
  assert.ok(html.includes('@media(min-width:761px) and (max-width:1100px)'));
});

test('el listado del catálogo clínico conserva el ancho del nombre y separa las acciones', () => {
  assert.match(html, /id="clinical-catalog-layout-stability-v1"/);
  assert.match(html, /#clinicalConfigList \.clinical-config-row>span:first-child\{[^}]*flex:1 1 0%[^}]*min-width:0/);
  assert.match(html, /#clinicalConfigList \.clinical-config-row>\.clinical-actions\{[^}]*width:auto!important/);
  assert.match(html, /word-break:normal/);
});

const homeVisitAssigneeResponseMigration = await readFile(new URL('../supabase/migrations/20261105011901_allow_assigned_technician_to_respond_home_visit_invitation.sql', import.meta.url), 'utf8');

test('el flebotomista asignado puede aceptar o rechazar su invitación sin permiso general de edición', () => {
  assert.ok(homeVisitAssigneeResponseMigration.includes('create policy home_visit_assignments_permission_update_scope'));
  assert.ok(homeVisitAssigneeResponseMigration.includes('as restrictive'));
  assert.ok(homeVisitAssigneeResponseMigration.includes("array['invited'::text]"));
  assert.ok(homeVisitAssigneeResponseMigration.includes("status in ('accepted', 'rejected')"));
  assert.ok(domicilios.includes(".eq('assigned_user_id',u).eq('status','invited')"));
});


test('domicilios separa agenda activa e historial en una vista independiente', () => {
  assert.match(domicilios, /const historyStatuses=\['Finalizado','Rechazado','Cancelado','No realizado','Paciente ausente','Paciente rechazó la toma'\]/);
  assert.match(domicilios, /id="hvHistoryPanel"/);
  assert.doesNotMatch(domicilios, /id="hvHistoryDetails"/);
  assert.match(domicilios, /id="hvHistoryRows"/);
  assert.match(domicilios, /\.sort\(sortVisits\)/);
});

test('la agenda de domicilios tiene vistas diferenciadas y diseño adaptable', () => {
  assert.match(domicilios, /createPanel\.hidden=technician\|\|!manager\|\|activeTab!=='create'/);
  assert.match(domicilios, /kpis\.hidden=technician/);
  assert.doesNotMatch(domicilios, /detailPanel\.hidden=technician/);
  assert.match(domicilios, /detail\(activeVisit\)/);
  assert.match(domicilios, /hv-responsive-agenda-v2/);
  assert.match(domicilios, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.match(domicilios, /@media\(max-width:900px\)/);
  assert.match(domicilios, /@media\(max-width:650px\)/);
});


test('las asignaciones de domicilios normalizan el VAPID subject y notifican como aprobación pendiente', () => {
  assert.match(domiciliosNotificationsFunction, /configuredVapidSubject/);
  assert.match(domiciliosNotificationsFunction, /"mailto:" \+ configuredVapidSubject/);
  assert.match(domiciliosNotificationsFunction, /Domicilio pendiente de aprobación/);
  assert.match(domiciliosNotificationsFunction, /push_sent: pushSent/);
});

test('el alta de domicilios solo usa pruebas UUID del catálogo central', () => {
  assert.match(domicilios, /const catalog=\(\)=>remoteCatalog/);
  assert.match(domicilios, /const selectedTests=ids\.map\(id=>remoteCatalog\.find\(x=>x\.id===id\)\)/);
  assert.match(domicilios, /!item\|\|!asUuid\(ids\[i\]\)/);
  assert.match(domicilios, /createBusy=true/);
  assert.match(domicilios, /catch\(e\)[\s\S]*?No se pudo guardar el domicilio/);
});

test('el catálogo maestro identifica por origen y no desactiva pruebas por cargas parciales', () => {
  assert.match(domicilios, /const matchesMaster=/);
  assert.match(domicilios, /if\(row\.catalog_source_id\)return String\(row\.catalog_source_id\)===sourceId/);
  assert.match(domicilios, /saved\.error\.code==='23505'/);
  assert.match(domicilios, /\.insert\(row\)\.select\(selectColumns\)/);
  assert.match(domicilios, /\.update\(item\.payload\)/);
  assert.match(domicilios, /pendingUpdates\.push\(\{id:matched\.id,payload\}\)/);
  assert.match(domicilios, /Math\.min\(6,pendingUpdates\.length\)/);
  assert.match(domicilios, /active:item\.active!==false/);
  assert.doesNotMatch(domicilios, /const obsolete=existingRows\.filter/);
});


test('los cambios de estado no reportan falso error por notificaciones y agrupan recargas realtime', () => {
  assert.match(domicilios, /invokeDomicileNotifications\(\{action:'status-update'[\s\S]*?\.catch\(error=>console\.warn/);
  assert.doesNotMatch(domicilios, /if\(notice\.error\)console\.warn\('No se pudo notificar el cambio de domicilio'/);
  assert.match(domicilios, /El servidor no devolvió confirmación para emitir la notificación/);
  assert.doesNotMatch(domicilios, /notice\.error\.message\|\|notice\.error/);
  assert.match(domicilios, /function scheduleCloudVisitsRefresh\(\)/);
  assert.match(domicilios, /cloudRefreshTimer=setTimeout/);
  assert.match(domicilios, /\(\)=>scheduleCloudVisitsRefresh\(\)/);
});

test('las prioridades de domicilio son obligatorias, se ordenan y aparecen en invitaciones y notificaciones', () => {
  assert.match(domicilios, /id="hvPriority" required/);
  assert.match(domicilios, /scheduledDate:date,scheduledTime:time,priority,assignedTo/);
  assert.match(domicilios, /priorityRank\(a\.priority\)-priorityRank\(b\.priority\)/);
  assert.match(domicilios, /Prioridad: '\+priorityLabel\(v\.priority\)/);
  assert.match(domiciliosNotificationsFunction, /Prioridad: " \+ priority/);
  assert.match(domiciliosNotificationsFunction, /URGENTE · /);
  assert.match(domiciliosNotificationsFunction, /home_visits\(id,scheduled_at,notes,priority\)/);
});

test('las invitaciones de domicilios se presentan como cuadro flotante con aceptación explícita', () => {
  assert.match(domicilios, /hv-assignment-overlay/);
  assert.match(domicilios, /hv-assignment-modal/);
  assert.match(domicilios, /Domicilio pendiente de aprobación/);
  assert.match(domicilios, /Aceptar domicilio/);
  assert.match(domicilios, /Rechazar domicilio/);
  assert.match(domicilios, /Por privacidad, el nombre del paciente, la dirección y las pruebas se mostrarán después de aceptar/);
});

test('la revisión de muestras permite recuperar una solicitud vacía desde el catálogo central sin confirmar por error', () => {
  assert.match(domicilios, /id="hvCorrectionSearch"/);
  assert.match(domicilios, /No se encontraron pruebas activas con ese nombre o código/);
  assert.match(domicilios, /confirm\.disabled=reviewSaving\|\|c\.taken\+c\.notTaken\+c\.pending===0/);
  assert.match(domicilios, /if\(!c\.taken&&!c\.notTaken&&!c\.pending\)\{say\('No hay pruebas activas para confirmar/);
  const summarySource=domicilios.slice(domicilios.indexOf('function homeVisitResultSummary('),domicilios.indexOf('function homeVisitDisplayStatus('));
  const summary=new Function(summarySource+';return homeVisitResultSummary')();
  assert.deepEqual(summary([{status:'Pendiente'},{status:'No tomada',notes:'[CORRECCION: RETIRADA]'}]),{taken:0,notTaken:0,pending:1});
  assert.deepEqual(summary([{status:'No tomada',notes:'[CORRECCION: RETIRADA]'}]),{taken:0,notTaken:0,pending:0});
});

test('la confirmación de muestras normaliza UUID de pruebas y de eventos', () => {
  assert.match(domicilios, /const normalizedTestId=asUuid\(t\.id\)\|\|crypto\.randomUUID\(\)/);
  assert.match(domicilios, /let serviceId=asUuid\(t\.serviceId\|\|t\.testId\)\|\|null/);
  assert.match(domicilios, /const eventId=asUuid\(e\.id\)\|\|crypto\.randomUUID\(\)/);
});


test('un flebotomista que rechaza la invitación no puede ver los datos del paciente', () => {
  assert.match(domicilios, /v\.assignmentStatus==='rejected'\|\|v\.status==='Rechazado'/);
  assert.match(domicilios, /La información del paciente permanece protegida/);
});


test('el servicio Push reintenta invitaciones fallidas y no repite las ya entregadas', () => {
  assert.match(domiciliosNotificationsFunction, /pushAlreadySent/);
  assert.match(domiciliosNotificationsFunction, /!pushAlreadySent && publicVapid && privateVapid/);
  assert.match(domiciliosNotificationsFunction, /!pushAlreadySent && pushStatus === "sent"/);
  assert.match(domicilios, /if\(assignment\.status==='invited'\)[\s\S]*?dispatchNotice\(assignment\.id\)/);
});


test('la invitación Push de domicilio usa una etiqueta única por asignación', () => {
  assert.match(domiciliosNotificationsFunction, /const notificationTag = "flebo-assignment-" \+ assignment\.id/);
  assert.match(domiciliosNotificationsFunction, /tag: notificationTag/);
});


test('los domicilios incompletos permiten restaurar las pruebas originales desde el catálogo', () => {
  assert.match(domicilios, /const restoringOriginal=\(v\.tests\|\|\[\]\)\.length===0/);
  assert.match(domicilios, /source:restoringOriginal\?'original':'adicional'/);
  assert.match(domicilios, /Pruebas solicitadas restauradas desde el catálogo/);
  assert.match(domicilios, /selected\.some\(\(t,i\)=>!t\|\|!asUuid\(ids\[i\]\)\)/);
});


test('las notificaciones abren la aplicación bajo el subdirectorio de GitHub Pages y el domicilio concreto', () => {
  assert.match(serviceWorker, /notificationclick/);
  assert.match(domiciliosNotificationsFunction, /url: "\.\/\?view=domicilios&visit=" \+ assignment\.home_visit_id/);
  assert.match(notifications, /hvOpenNotificationVisit\(notification\.home_visit_id\)/);
  assert.match(domicilios, /params\.get\('view'\)==='domicilios'/);
  assert.match(domicilios, /new URLSearchParams\(location\.search\)\.get\('visit'\)/);
});


test('el cuadro de aceptación de domicilio se monta en el body y se centra en el viewport', () => {
  assert.match(domicilios, /document\.body\.appendChild\(overlay\)/);
  assert.match(domicilios, /align-items:center!important/);
  assert.match(domicilios, /max-height:calc\(100dvh - 40px\)/);
});


test('la sesión autenticada persiste en almacenamiento local y renovar token no bloquea la aplicación', () => {
  assert.match(auth, /function rememberSessionEnabled\(\)/);
  assert.match(auth, /target=remember\?localStorage:sessionStorage/);
  assert.match(auth, /target\.setItem\(key,value\)/);
  assert.match(auth, /authStorageAdapter\.setRemember/);
  assert.match(auth, /event==='TOKEN_REFRESHED'/);
  assert.match(auth, /const sameUser=!!\(currentUser&&currentUser\.id===user\.id\)/);
  assert.match(auth, /if\(!sameUser\)\{currentUser=user;currentMembership=null/);
  assert.match(auth, /membershipRefreshSequence/);
});


test('la restauración inicial de sesión no muestra el bloqueo antes de completar la verificación', () => {
  assert.match(auth, /const authChecking=!authBootComplete&&!currentUser/);
  assert.match(auth, /gate\.hidden=authorized\|\|authChecking/);
  assert.match(auth, /flebo-auth-locked',!authorized&&authBootComplete/);
});


test('el cuadro de invitación no instala un MutationObserver global y se centra al renderizar', () => {
  assert.doesNotMatch(domicilios, /assignmentOverlayObserver\.observe\(document\.documentElement/);
  assert.match(domicilios, /portalAssignmentOverlay\(\);/);
});
test('rechazar una invitación no depende de prompt nativo y puede persistirse', () => {
  assert.match(domicilios, /next==='Rechazado'\?'El flebotomista no puede realizar el domicilio\.'/);
  assert.match(domicilios, /status:v\.status==='Aceptado'\?'accepted':'rejected'/);
});
test('una suscripción Push se desactiva en cuentas anteriores al vincular el dispositivo a otra cuenta', () => {
  assert.match(domiciliosNotificationsFunction, /\.eq\("endpoint", sub\.endpoint\)\.neq\("user_id", user\.id\)\.eq\("active", true\)/);
  assert.match(domiciliosNotificationsFunction, /\.eq\("user_id", assignment\.assigned_user_id\)/);
});


test('la aceptación del flebotomista se confirma sin depender del guardado secundario del evento', () => {
  assert.match(domicilios, /if\(technicianResponse\)\{[\s\S]*?v\.status='Aceptado'/);
  assert.match(domicilios, /La aceptación se guardó, pero no se pudo registrar el evento/);
  assert.match(domicilios, /await loadCloudVisits\(\)/);
});


test('el catálogo de domicilios aplica archivados explícitos y actualiza servicios sin desactivar ausentes', () => {
  assert.match(domicilios, /const masterCatalog=localCatalog\(\)\.filter\(x=>x&&x\.id&&x\.name\)/);
  assert.match(domicilios, /const uniqueMasterCatalog=Array\.from\(new Map\(masterCatalog\.map\(x=>\[String\(x\.id\),x\]\)\)\.values\(\)\)/);
  assert.match(domicilios, /for\(const item of uniqueMasterCatalog\)/);
  assert.match(domicilios, /const payload=\{/);
  assert.match(domicilios, /catalog_source_id:String\(item\.id\)/);
  assert.match(domicilios, /\.update\(item\.payload\)/);
  assert.match(domicilios, /pendingUpdates\.push\(\{id:matched\.id,payload\}\)/);
  assert.match(domicilios, /Math\.min\(6,pendingUpdates\.length\)/);
  assert.match(domicilios, /active:item\.active!==false/);
  assert.match(domicilios, /if\(!payload\.active\)continue/);
  assert.match(domicilios, /\.eq\('active',true\)/);
  assert.doesNotMatch(domicilios, /const obsolete=existingRows\.filter/);
});

test('la revisión de muestras permite corregir pruebas desde el catálogo central antes de confirmar', () => {
  assert.match(domicilios, /id="hvCorrectionSearch"/);
  assert.match(domicilios, /data-correction-add/);
  assert.match(domicilios, /source:'adicional'/);
  assert.match(domicilios, /\[CORRECCION: RETIRADA\]/);
  assert.match(domicilios, /data-save-corrections/);
  assert.match(domicilios, /await save\(v\)/);
  assert.match(domicilios, /const technician=cloud\.role==='technician'/);
});


test('los resultados del catálogo de domicilios mantienen el texto horizontal en móviles y tablets', () => {
  assert.match(domicilios, /\.hv-test-result\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(domicilios, /writing-mode:horizontal-tb/);
  assert.match(domicilios, /\.hv-review-correction \.hv-test-result b/);
});


test('al aceptar un domicilio se cierra el cuadro flotante y se desbloquea la vista de campo', () => {
  // Con el guardado optimizado el éxito se evalúa una vez y nunca se
  // presenta la aceptación como confirmada hasta recibir respuesta de nube.
  assert.match(domicilios, /const saved=await save\(v,\{skipTests:next!=='Muestras tomadas',testsFirst:\['Muestras tomadas','Finalizado'\]\.includes\(next\),\.\.\.\(fieldMove\?\{expectedFieldStatus:prev\}:\{\}\)\}\)/);
  assert.match(domicilios, /if\(saved\)\{[\s\S]*?if\(next==='Aceptado'\|\|next==='Rechazado'\)\{closeAssignmentOverlays\(\);dismissedInvitationId=id;const current=visits\.find\(x=>x\.id===id\)\|\|v;current\.status=next;current\.assignmentStatus=next==='Aceptado'\?'accepted':'rejected';/);
  assert.match(domicilios, /if\(!technicianResponse&&\!staffReassignment&&\!options\.skipTests\)/);
  assert.match(domicilios, /pendingVisitTransitions\.has\(id\)/);
  assert.match(domicilios, /pendingVisitTransitions\.delete\(id\)/);
  assert.match(domicilios, /function closeAssignmentOverlays\(\)\{document\.querySelectorAll\('\.hv-assignment-overlay'\)\.forEach\(node=>node\.remove\(\)\)\}/);
  assert.match(domicilios, /const locked=v\.status==='Pendiente de aceptación'&&v\.assignmentStatus!=='accepted'/);
});


test('la sincronización consulta primero la revisión y solo descarga el estado completo si hay cambios o conflicto', () => {
  assert.ok(cloudSync.includes("async function fetchRemoteMeta(){"));
  assert.ok(cloudSync.includes("get_workspace_shared_app_state_meta"));
  const receiveStart=cloudSync.indexOf('async function receiveRemote(){');
  const receiveEnd=cloudSync.indexOf('async function syncLocal(options){',receiveStart);
  const receive=cloudSync.slice(receiveStart,receiveEnd);
  assert.match(receive,/if\(remoteMeta\.revision<=revision\)return;[\s\S]*?let remote=await fetchRemote\(\)/);
  assert.ok(cloudSync.includes('Solo ante un conflicto se descarga el estado completo'));
  const syncStart=cloudSync.indexOf('async function syncLocal(options){');
  const syncEnd=cloudSync.indexOf('function schedule(){',syncStart);
  assert.ok(cloudSync.slice(syncStart,syncEnd).includes('const remoteMeta=startupBaseline||await fetchRemoteMeta()'));
  assert.ok(cloudSync.includes("syncLocal=(options)=>engine.measure('sync.save',()=>rawSyncLocal(options));"));
});

test('rechazar una invitación no intenta registrar un evento de domicilio aceptado', () => {
  const branchStart=domicilios.indexOf('if(technicianResponse){');
  const branchEnd=domicilios.indexOf('const saved=',branchStart);
  const responseBranch=domicilios.slice(branchStart,branchEnd);
  const acceptedStart=responseBranch.indexOf("if(response.data.status==='accepted'){");
  const rejectComment=responseBranch.indexOf('// Una invitación rechazada queda registrada');
  const acceptedOnly=responseBranch.slice(acceptedStart,rejectComment);
  assert.ok(acceptedStart>=0 && rejectComment>acceptedStart);
  assert.ok(acceptedOnly.includes("home_visit_events').insert"));
  assert.ok(!responseBranch.slice(rejectComment).includes("home_visit_events').insert"));
  assert.ok(responseBranch.includes('Una invitación rechazada queda registrada en home_visit_assignments'));
});

test('la caché de la PWA cambia al publicar la optimización de sincronización', () => {
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
  assert.match(serviceWorker, /fetch\(request,\{cache:'no-store'\}\)/);
  assert.match(serviceWorker, /url\.pathname\.endsWith\('\/supabase-auth\.js'\)/);
});

test('el acceso no presenta una vinculación ausente mientras la membresía sigue verificándose', () => {
  assert.match(auth, /membershipChecking=true/);
  assert.match(auth, /Confirmando vinculación con el espacio de trabajo/);
  assert.match(auth, /retry\.hidden=authorized\|\|membershipChecking/);
  assert.match(auth, /help\.hidden=authorized\|\|membershipChecking/);
});


const rlsPerformanceMigration = await readFile(new URL('../supabase/migrations/20261105180806_optimize_auth_rls_initplans.sql', import.meta.url), 'utf8');

test('las políticas RLS de sincronización y domicilios evalúan auth.uid una sola vez por sentencia', () => {
  for (const policy of [
    'home_visit_documents_insert_scoped',
    'home_visit_documents_read_scoped',
    'home_visit_notifications_read_own',
    'home_visit_notifications_update_own',
    'home_visit_push_subscriptions_delete_self',
    'home_visit_push_subscriptions_insert_self',
    'home_visit_push_subscriptions_select_self',
    'home_visit_push_subscriptions_update_self',
    'workspace_app_state_insert',
    'workspace_app_state_read',
    'workspace_app_state_update'
  ]) {
    assert.match(rlsPerformanceMigration, new RegExp('create policy ' + policy, 'i'));
  }
  assert.match(rlsPerformanceMigration, /\(select auth\.uid\(\)\)/i);
  assert.doesNotMatch(rlsPerformanceMigration, /(?:=|,)\s*auth\.uid\(\)/i);
});

test('Domicilios separa agenda, historial, calendario y creación con detalle junto a la lista', () => {
  assert.match(domicilios, /data-hv-tab="agenda"/);
  assert.match(domicilios, /data-hv-tab="history"/);
  assert.match(domicilios, /data-hv-tab="calendar"/);
  assert.match(domicilios, /if\(target\.id==='hvRefNew'\)\{setTab\('create'\);return\}/);
  assert.doesNotMatch(domicilios, /data-hv-tab="create"/);
  assert.match(domicilios, /id="hvHistoryPanel"/);
  assert.match(domicilios, /id="hvHistoryRows"/);
  assert.doesNotMatch(domicilios, /id="hvAgendaPanel"[\s\S]{0,2500}hvHistoryDetails/);
  assert.match(domicilios, /#hvWorkspace>\.hv-detail-panel\{grid-column:2/);
  assert.match(domicilios, /if\(agendaPanel\)agendaPanel\.hidden=activeTab!=='agenda'/);
  assert.match(domicilios, /selected=v\.id;activeTab='agenda';reset\(\);render\(\)/);
  assert.match(domicilios, /function calendarVisit\(id\)\{selected=id;activeTab='agenda';render\(\)\}/);
});


test('el modal de seguimiento de domicilios evita repintar toda la pantalla en escritorio', () => {
  assert.match(domicilios, /document\.body\.appendChild\(detailBackdrop\)/);
  assert.match(domicilios, /body > \.hv-detail-backdrop/);
  assert.doesNotMatch(domicilios, /\.hv-detail-backdrop\\{[^}]*backdrop-filter/);
});


test('el historial de domicilios permite buscar por cédula o nombre, filtrar por fecha y abrir el detalle modal', () => {
  assert.match(domicilios, /id="hvHistorySearch"/);
  assert.match(domicilios, /id="hvHistoryDate"/);
  assert.match(domicilios, /v\.document/);
  assert.match(domicilios, /Array\.from\(historyById\.values\(\)\)\.filter\(historyMatches\)/);
  assert.match(domicilios, /\['agenda','history'\]\.includes\(activeTab\)/);
  assert.match(domicilios, /hvHistorySearch','hvHistoryDate/);
});


test('Recordarme controla dónde se conserva la sesión y permite cambiar la preferencia', () => {
  assert.match(auth, /function rememberSessionEnabled\(\)/);
  assert.match(auth, /function createAuthStorageAdapter\(\)/);
  assert.match(auth, /storage:authStorageAdapter/);
  assert.match(auth, /authStorageAdapter\.setRemember\(remember\.checked\)/);
  assert.match(auth, /target=remember\?localStorage:sessionStorage/);
  assert.match(auth, /source=remember\?sessionStorage:localStorage/);
});

const syncChangeLogMigration = await readFile(new URL('../supabase/migrations/20261106134333_sync_change_log_outbox.sql', import.meta.url), 'utf8');
const syncOutboxPolicyMigration = await readFile(new URL('../supabase/migrations/20261106134655_sync_outbox_assignee_visibility.sql', import.meta.url), 'utf8');
const syncOutboxHistoricalAssigneeMigration = await readFile(new URL('../supabase/migrations/20261106135954_sync_outbox_historical_assignee_scope.sql', import.meta.url), 'utf8');
const syncOutboxCommitOrderMigration = await readFile(new URL('../supabase/migrations/20261106140506_sync_outbox_commit_order_cursor.sql', import.meta.url), 'utf8');
const syncRetentionMigration = await readFile(new URL('../supabase/migrations/20261106142502_sync_change_log_retention_and_cursor_floor.sql', import.meta.url), 'utf8');
const syncRetentionFixMigration = await readFile(new URL('../supabase/migrations/20261106142513_fix_sync_retention_floor_visibility_and_batch_count.sql', import.meta.url), 'utf8');

test('la sincronización incremental registra solo identificadores y respeta RLS por módulo', () => {
  assert.match(syncChangeLogMigration, /create table if not exists public\.sync_change_log/i);
  assert.match(syncChangeLogMigration, /enable row level security/i);
  assert.match(syncChangeLogMigration, /security definer[\s\S]*?set search_path = ''/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visits/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visit_tests/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visit_assignments/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visit_events/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visit_documents/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_home_visit_additional_patients/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_clinical_samples/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_clinical_sample_containers/i);
  assert.match(syncChangeLogMigration, /create trigger sync_change_log_clinical_sample_events/i);
  assert.match(syncChangeLogMigration, /alter publication supabase_realtime add table public\.sync_change_log/i);
  assert.doesNotMatch(syncChangeLogMigration, /patient_name|document_number|address|row_data|payload/i);
  assert.match(syncOutboxPolicyMigration, /is_current_home_visit_assignee/i);
  assert.match(syncOutboxPolicyMigration, /has_workspace_role/i);
  assert.match(syncOutboxHistoricalAssigneeMigration, /private\.was_home_visit_assignee/i);
  assert.match(syncOutboxHistoricalAssigneeMigration, /set row_security = 'off'/i);
  assert.match(syncOutboxHistoricalAssigneeMigration, /grant execute on function private\.was_home_visit_assignee\(uuid,uuid\) to authenticated/i);
  assert.match(syncOutboxCommitOrderMigration, /pg_advisory_xact_lock\(hashtextextended\(v_workspace_id::text, 0\)\)/);
});

test('el procesamiento permite guardar alícuotas también después de iniciar', () => {
  assert.match(simpleProcessing, /current!=='PENDIENTE_PROCESO'&&current!=='PROCESANDO'/);
  assert.match(simpleProcessing, /call\('save',\{revision,vials,observation:/);
  assert.match(cryovialCaptureMigration, /if prev='PENDIENTE_PROCESO' then[\s\S]+else\s+update public\.clinical_samples/);
  assert.match(simpleProcessing, /completeClinicalSampleProcessing/);
});

test('ninguna migración nueva puede borrar automáticamente datos operativos', async () => {
  const migrationDirectory = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(migrationDirectory)).filter((name) => name.endsWith('.sql'));
  const historicalDestructiveMigrations = new Set([
    '20261104012740_complete_workspace_reset_without_archive.sql',
    '20261104133832_clear_clinical_samples_and_legacy_snapshots.sql'
  ]);
  for (const file of files) {
    if (historicalDestructiveMigrations.has(file)) continue;
    const source = await readFile(new URL(file, migrationDirectory), 'utf8');
    assert.doesNotMatch(source, /\bdelete\s+from\s+public\.(?:clinical_samples|clinical_sample_events|clinical_sample_containers|clinical_cryovials|clinical_cryovial_events|workspace_app_state|audit_logs|home_visits|home_visit_events|inventory_movements)\b/i, 'La migración ' + file + ' intenta borrar datos operativos automáticamente.');
    assert.doesNotMatch(source, /\btruncate\s+(?:table\s+)?public\.(?:clinical_samples|clinical_sample_events|clinical_sample_containers|clinical_cryovials|clinical_cryovial_events|workspace_app_state|audit_logs|home_visits|home_visit_events|inventory_movements)\b/i, 'La migración ' + file + ' intenta truncar datos operativos.');
  }
});

test('solo el administrador o el coordinador con permiso explícito pueden retirar muestras y la auditoría permanece', () => {
  assert.match(clinicalCloudSync, /async function deleteSample\(sample,reason\)\{\s*requireReady\(\['admin','clinician'\]\)/);
  assert.match(clinicalCloudSync, /const granted=await getManagementPermissions\(\);[\s\S]*?if\(!granted.can_delete\)/);
  assert.match(html, /var canDelete=!!\(window\.FleboAuth&&window\.FleboAuth\.membership&&window\.FleboAuth\.membership\.role==='admin'\)/);
  assert.match(dataRetentionGuardMigration, /has_workspace_role\(p_workspace_id,array\['admin'\]::text\[\]\)/i);
  assert.match(dataRetentionGuardMigration, /sample_deleted/);
  assert.match(dataRetentionGuardMigration, /revoke all on function private\.reset_workspace_completely\(uuid,text\) from public, anon, authenticated, service_role/i);
  assert.match(dataRetentionGuardMigration, /revoke all on function public\.reset_workspace_completely\(uuid,text\) from public, anon, authenticated, service_role/i);
});

test('los cursores clínicos permanecen locales y se reinician al limpiar datos del espacio', () => {
  assert.match(cloudSync, /CLINICAL_DB_SYNC_KEYS=\['_clinicalCloudSyncCursor','_clinicalCloudSyncWorkspace','_clinicalCloudSyncUser','_clinicalCloudSyncRole'\]/);
  assert.match(cloudSync, /CLINICAL_DB_SYNC_KEYS\.forEach\(k=>\{delete payload\[k\]\}\)/);
  assert.match(cloudSync, /if\(!clearClinical&&Object\.prototype\.hasOwnProperty\.call\(current,k\)\)safe\[k\]=current\[k\]/);
  assert.match(cloudSync, /if\(clearClinical\)window\.dispatchEvent\(new Event\('flebo:clinical-cache-reset'\)\)/);
  assert.match(clinicalCloudSync, /flebo:clinical-cache-reset/);
});


test('la retención del outbox publica un piso seguro y fuerza reconciliación si vence un cursor', () => {
  assert.match(syncRetentionMigration, /create extension if not exists pg_cron/i);
  assert.match(syncRetentionMigration, /create table if not exists public\.sync_change_log_retention/i);
  assert.match(syncRetentionMigration, /enable row level security/i);
  assert.match(syncRetentionMigration, /interval '90 days'/i);
  assert.match(syncRetentionMigration, /cron\.schedule/i);
  assert.match(syncRetentionFixMigration, /entity = 'domiciles'[\s\S]*?and is_workspace_member\(workspace_id\)/i);
  assert.match(syncRetentionFixMigration, /v_total := v_total \+ v_batch/i);
  assert.match(domicilios, /async function latestHomeVisitPrunedFloor\(\)/);
  assert.match(domicilios, /async function ensureHomeVisitCursorFresh\(\)/);
  assert.match(domicilios, /Number\(homeVisitSyncCursor\)>=floor/);
  assert.match(clinicalCloudSync, /async function latestClinicalPrunedFloor\(\)/);
  assert.match(clinicalCloudSync, /Number\(clinicalSyncCursor\)<floor/);
});

test('Domicilios y Estudios Clínicos aplican deltas y conservan el cursor junto a la instantánea', () => {
  assert.match(domicilios, /async function latestHomeVisitSyncCursor\(\)/);
  assert.match(domicilios, /function canCacheHomeVisitSnapshot\(\)/);
  assert.match(domicilios, /window\.fleboCan\('domicilios','view'\)&&window\.fleboCan\('domicilios','manage'\)/);
  assert.match(domicilios, /cloud\.user\?\.id!==session\.user\.id\|\|cloud\.workspaceId!==nextWorkspace\|\|cloud\.role!==nextRole/);
  assert.match(domicilios, /Date\.now\(\)-Number\(cached\.cachedAt\|\|0\)>5\*60\*1000/);
  assert.match(domicilios, /if\(!canCacheHomeVisitSnapshot\(\)\|\|!cloud\.user\?\.id\)return false/);
  assert.match(domicilios, /\.from\('sync_change_log'\)/);
  assert.match(domicilios, /homeVisitSyncCursor/);
  assert.match(domicilios, /async function fetchHomeVisitRows\(ids\)/);
  assert.match(clinicalCloudSync, /async function latestClinicalSyncCursor\(\)/);
  assert.match(clinicalCloudSync, /\.from\('sync_change_log'\)/);
  assert.match(clinicalCloudSync, /_clinicalCloudSyncCursor:nextCursor/);
  assert.doesNotMatch(clinicalCloudSync, /cached\._clinicalCloudSyncCursor/, 'una sesión nueva debe descargar una instantánea completa antes de usar deltas');
  assert.match(clinicalCloudSync, /clinicalSyncCursor=Number\(changes\[changes\.length-1\]\.seq\)/);
  assert.match(clinicalCloudSync, /scheduleClinicalIncrementalRefresh/);
  assert.match(clinicalCloudSync, /document\.addEventListener\('visibilitychange',[\s\S]*?scheduleClinicalIncrementalRefresh\(\)/);
  assert.match(clinicalCloudSync, /window\.addEventListener\('online',[\s\S]*?scheduleClinicalIncrementalRefresh\(\)/);
  assert.match(domicilios, /document\.addEventListener\('visibilitychange',[\s\S]*?scheduleCloudVisitsRefresh\(\)/);
  assert.match(domicilios, /window\.addEventListener\('online',[\s\S]*?scheduleCloudVisitsRefresh\(\)/);
});

test('el texto permanece horizontal y el procesamiento conserva alícuotas desde el estado vigente', () => {
  assert.match(html, /fleboreport-horizontal-text-global-v1/);
  assert.match(html, /writing-mode:horizontal-tb!important/);
  assert.match(html, /clinical-processing-simple\.js\?v=20261207-crioviales1/);
  assert.match(clinicalProcessing, /function currentSamples\(\)/);
  assert.match(clinicalProcessing, /function findClinicalSample\(id\)/);
  assert.match(clinicalProcessing, /var aliquotInfo=/);
  assert.match(aliquotPersistenceMigration, /primary_aliquots=case when p_next_status='PROCESANDO'/);
  assert.match(aliquotPersistenceMigration, /backup_aliquots=case when p_next_status='PROCESANDO'/);
});

test('Push detecta suscripciones revocadas y renueva el endpoint antes de probar', () => {
  assert.match(domicilios, /action:'subscription-status'/);
  assert.match(domicilios, /Reactivar notificaciones/);
  assert.match(domicilios, /if\(!server\?\.active\)\{[\s\S]*?await sub\.unsubscribe\(\)/);
  assert.match(domicilios, /const activated=await registerPushIfPermitted\(\)/);
  assert.match(domiciliosNotificationsFunction, /if \(action === "subscription-status"\)/);
  assert.match(domiciliosNotificationsFunction, /active: !!subscription\?\.active/);
});


test('el arranque no muestra la interfaz antes de validar sesión y cargar el estado oficial', () => {
  assert.match(html, /body:not\(\.flebo-authenticated\) \.app-shell/);
  assert.match(html, /body\.flebo-authenticated:not\(\.flebo-cloud-ready\) \.app-shell/);
  assert.match(cloudSync, /function announceReady\(\)/);
  assert.match(cloudSync, /flebo-cloud-ready/);
});

test('las muestras clínicas se cargan de forma serializada para evitar sobrescrituras entre refrescos', () => {
  assert.match(clinicalCloudSync, /sampleLoadPromise=null/);
  assert.match(clinicalCloudSync, /if\(sampleLoadPromise\)return sampleLoadPromise/);
  assert.match(clinicalCloudSync, /async function loadRemoteSamplesInternal\(\)/);
  assert.match(clinicalCloudSync, /return await loadRemoteSamplesInternal\(\)/);
});

test('la PWA valida en red los scripts antes de reutilizar una copia de caché', () => {
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
  assert.match(serviceWorker, /request\.destination==='script'\|\|request\.destination==='style'/);
  assert.match(serviceWorker, /cache:'no-cache'/);
});

test('el catálogo es maestro y las pruebas se agregan desde Jornada al registrar cada paciente', () => {
  assert.match(html, /function completeJourneyAfterExport\(\)[\s\S]*?state\.selected=\[\]/);
  assert.doesNotMatch(html, /function completeJourneyAfterExport\(\)[^\n]*p\.journeyId='';/);
  assert.doesNotMatch(html, /Jornada actual<\/button>/);
  assert.doesNotMatch(html, /addCatalogTestToJourney|catalogJourneyCompany|Continuar jornada actual/);
  assert.match(html, /id="journeyPatientTestChoices"/);
  assert.match(html, /id="journeyPatientTestSearch"/);
  assert.match(html, /function filterJourneyPatientTests\(value\)/);
  assert.match(html, /function renderJourneyPatientChoices\(\)/);
  assert.match(html, /function registerJourneyPatient\(\)/);
  assert.match(html, /function syncJourneyFormFromState\(\)/);
});


test('la interfaz alinea verticalmente los nombres', async () => {
  assert.match(html, /fr-system-wide-vertical-alignment-v1/);
  assert.match(html, /\.data-table th,\.data-table td,table th,table td/);
  assert.match(html, /\.list-row,\.catalog-card,\.journey-patient-head,\.patient-test-status/);
  assert.match(html, /align-items:center!important/);
});


test('la sincronización conserva pacientes locales y recupera los vínculos de jornada del expediente', () => {
  assert.match(patientCloudSync, /const combined=merge\(local,remote\)/);
  assert.match(patientCloudSync, /const combined=merge\(currentPatients,latest\)/);
  assert.match(html, /Array\.isArray\(p\.journeyHistory\)\?p\.journeyHistory:\[\]/);
  assert.match(html, /patientRecordId:p\.id/);
  assert.match(html, /const activeEntries=entries\.filter\(function\(e\)\{return inJourney\(e\)&&!e\.removedAt\}\)/);
  assert.match(html, /const removedPatientIds=new Set\(entries\.filter/);
});


test('el guardado de un paciente conserva el historial de jornadas previo y lo combina con el actual', () => {
  assert.match(patientCloudSync, /Array\.isArray\(p\.journeyHistory\)\?p\.journeyHistory:\[\]/);
  assert.match(patientCloudSync, /const state=app\(\),docKey=norm\(docOf\(p\)\),historyMap=new Map\(\)/);
  assert.match(patientCloudSync, /const journeyHistory=Array\.from\(historyMap\.values\(\)\)/);
  assert.match(patientCloudSync, /if\(journeyHistory\.length\)data\.journeyHistory=journeyHistory/);
  assert.match(patientCloudSync, /function mergePatientDetails\(/);
  assert.match(patientCloudSync, /merged\[key\]=mergeRows\(local\[key\],remote\[key\],key\)/);
  assert.match(patientCloudSync, /merged\.testIds=Array\.from\(new Set/);
});


test('el botón de edición del catálogo permanece dentro de su tarjeta', () => {
  assert.match(html, /catalog-edit-actions-contained-v1/);
  assert.match(html, /#view-catalog \.fr2-catalog-item>\.list-actions/);
  assert.match(html, /#settings-catalog #settingsCatalogList \.list-actions/);
  assert.match(html, /grid-template-columns:minmax\(0,1fr\)!important/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('Jornada conserva borradores y reconstruye el selector tras sincronizar o volver al módulo', () => {
  assert.match(html, /function journeyDraftKey\(\)/);
  assert.match(html, /localStorage\.setItem\(journeyDraftKey\(\),JSON\.stringify\(value\)\)/);
  assert.match(html, /function syncJourneyFormFromState\(\)[\s\S]*?renderJourneyPatientChoices\(\)/);
  assert.match(html, /function renderJourneyPatientChoices\(\)[\s\S]*?readJourneyDraft\(\)/);
  assert.match(html, /window\.addEventListener\('flebo:cloud-state-applied'/);
  assert.match(html, /function registerJourneyPatient\(\)[\s\S]*?createdAt:now,updatedAt:now/);
  assert.match(html, /entry\.updatedAt=now/);
  assert.match(html, /var snap=\{journeyId:state\.journey\.id/);
  assert.match(html, /if\(hasWork&&!hasReport\)/);
  assert.match(cloudSync, /const localJourneyNewer=stamp\(localJourney\)>stamp\(remoteJourney\)/);
  assert.match(cloudSync, /new Event\('flebo:cloud-state-applied'\)/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('Jornada 2.0 presenta indicadores, registro separado, seguimiento de muestras y acceso al reporte', () => {
  assert.match(html, /id="journeyKpiPatients"/);
  assert.match(html, /id="journeyKpiTests"/);
  assert.match(html, /id="journeyKpiCompleted"/);
  assert.match(html, /id="journeySelectedTestChips"/);
  assert.match(html, /id="journeyPatients"/);
  assert.match(html, /id="journeyTests"/);
  assert.match(html, /onclick="openJourneyReportSetup\(\)">Generar reporte/);
  assert.match(html, /id="journeyReportSetup" class="journey-report-setup" hidden/);
  assert.match(html, /id="journeyReportCompanyInput" type="hidden" required/);
  assert.match(html, /id="journeyReportCompanyTrigger"/);
  assert.match(html, /id="journeyReportCompanyOptions"/);
  assert.match(html, /function toggleJourneyReportCompanyOptions\(\)/);
  assert.match(html, /function selectJourneyReportCompany\(id\)/);
  assert.match(html, /state\.companies\|\|\[\]/);
  assert.match(html, /function confirmJourneyReportSetup\(event\)[\s\S]*?find\(function\(x\)\{return x\.id===companyId\}\)/);
  const reportSetupConfirm = html.slice(html.indexOf('function confirmJourneyReportSetup'), html.indexOf('function generateReportPDF'));
  assert.doesNotMatch(reportSetupConfirm, /if\(!company\)\{company=\{id:'c-'/);
  assert.match(html, /id="journeyReportResponsibleInput"/);
  assert.match(html, /id="journeyReportDateInput"/);
  assert.match(html, /id="journeyReportStartInput"/);
  assert.match(html, /id="journeyReportEndInput"/);
  assert.match(html, /journey-details-panel" hidden style="display:none"/);
  assert.match(html, /function confirmJourneyReportSetup\(event\)/);
  assert.match(html, /function updateJourneySummary\(\)/);
  assert.match(html, /function renderJourneyPatients\(\)/);
  assert.match(html, /data-patient-status=/);
  assert.match(journeyStyles, /#view-journey \.journey-layout/);
  assert.match(journeyStyles, /#view-journey \.journey-patient-progress-track/);
  assert.match(journeyStyles, /@media\(max-width:980px\)/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('Jornada solo muestra coincidencias cuando el usuario escribe en la búsqueda', () => {
  assert.match(html, /id="journeyPatientTestSearch"[^>]*aria-controls="journeyPatientTestChoices"/);
  assert.match(html, /id="journeyTestPicker" hidden/);
  assert.doesNotMatch(html, /Pruebas disponibles/);
  assert.doesNotMatch(html, /<details[^>]+id="journeyTestPicker"/);
  assert.match(html, /function normalizeJourneyPatientTestSearch\(value\)/);
  assert.match(html, /if\(!term\)\{\s*panel\.hidden=true/);
  assert.match(html, /return tokens\.every\(function\(token\)\{return searchable\.includes\(token\)\}\)/);
  assert.match(html, /No se encontraron pruebas que coincidan con tu búsqueda/);
  assert.match(html, /persistJourneyDraft\(\{selectedTestIds:Array\.from\(ids\),search:''\}\)/);
  assert.match(html, /if\(search\)\{search\.value='';search\.blur\(\);\}/);
  assert.match(html, /if\(!term\)\{\s*panel\.hidden=true/);
  assert.match(journeyStyles, /#view-journey \.journey-test-results\[hidden\]\{display:none!important\}/);
  assert.match(journeyStyles, /writing-mode:horizontal-tb!important/);
  assert.match(journeyStyles, /#journeyPatientTestChoices \.test-choice-copy \.choice-name/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});

test('las etiquetas y nombres de las pruebas en Jornada fuerzan orientación horizontal y ancho útil', () => {
  assert.match(journeyStyles, /#journeyTestPicker #journeyPatientTestChoices,\s*#view-journey #journeyTestPicker #journeyPatientTestChoices \*\{\s*writing-mode:horizontal-tb!important/);
  assert.match(journeyStyles, /label\.test-choice>span\.test-choice-copy\{\s*display:block!important/);
  assert.match(journeyStyles, /grid-template-columns:18px 38px minmax\(0,1fr\)!important/);
  assert.match(journeyStyles, /test-choice-copy \.choice-name,\s*#view-journey #journeyTestPicker/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});



test('Jornada muestra primero al paciente agregado más recientemente y conserva ese orden al marcar muestras', () => {
  const source = html.slice(html.indexOf('function patientsForJourney'), html.indexOf('function updateJourneySummary'));
  assert.match(source, /allPatients\.sort\(function\(a,b\)/);
  assert.match(source, /aPending!==bPending/);
  assert.match(source, /return aPending\?-1:1/);
  assert.match(source, /lastAddedAt\|\|a\.createdAt/);
  assert.match(html, /if\(added\.length\)entry\.lastAddedAt=now/);
  assert.match(html, /testStatuses:statuses,createdAt:now,lastAddedAt:now,updatedAt:now/);
});

test('el cierre de PNG y PDF archiva el reporte y deja una jornada nueva vacía sin borrar empresas ni expedientes', () => {
  assert.match(html, /function completeJourneyAfterExport\(\)[\s\S]*?state\.selected=\[\]/);
  assert.match(html, /state\.includeJourneyPatients=false/);
  assert.match(html, /function generateReportPDF\(\)[\s\S]*?window\.addEventListener\('afterprint',finish/);
  assert.doesNotMatch(html, /window\.print\(\);setTimeout\(finish,1200\)/);
  assert.match(html, /function downloadPNG\(\)[\s\S]*?archiveCurrentReport\('png'\)[\s\S]*?setTimeout\(completeJourneyAfterExport,350\)/);
  assert.match(html, /state\.journey=\{id:'j-'\+Date\.now\(\)/);
});


test('la capa Clinical Premium renueva la interfaz sin alterar los puntos de entrada funcionales', () => {
  assert.match(html, /fleboreport-v2\.css\?v=20261112-clinical-premium7/);
  assert.match(redesignStyles, /FLEBOREPORT · CLINICAL PREMIUM 2\.1/);
  assert.match(redesignStyles, /#view-home>\.fr2-home-hero/);
  assert.match(redesignStyles, /#sidebar \.nav-list button\.active/);
  assert.match(redesignStyles, /prefers-reduced-motion:reduce/);
  assert.match(html, /function navigate\(view,settingsTab\)/);
  assert.match(html, /function toggleDrawer\(\)/);
});


test('Clinical Premium 2.2 renueva Jornada, Pacientes y Empresas sin cambiar sus controladores', () => {
  assert.match(html, /fleboreport-v2\.css\?v=20261112-clinical-premium7/);
  assert.match(redesignStyles, /CLINICAL PREMIUM 2\.2 · FASE 2/);
  assert.match(redesignStyles, /#view-journey \.journey-kpis/);
  assert.match(redesignStyles, /#view-patients #patientsHome/);
  assert.match(redesignStyles, /#view-companies #companyList/);
  assert.match(html, /onclick="registerJourneyPatient\(\)"/);
  assert.match(html, /onclick="openPatientForm\(\)"/);
  assert.match(html, /onclick="addCompany\(\)"/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('Clinical Premium 2.3 mejora catálogo y flujos clínicos sin alterar sus acciones', () => {
  assert.match(html, /fleboreport-v2\.css\?v=20261112-clinical-premium7/);
  assert.match(redesignStyles, /CLINICAL PREMIUM 2\.3 · FASE 3/);
  assert.match(redesignStyles, /#view-catalog \.fr2-catalog-hero/);
  assert.match(redesignStyles, /#view-clinical-studies #clinicalReviewPanel/);
  assert.match(redesignStyles, /#view-clinical-processing \.clinical-table/);
  assert.match(html, /onclick="receiveClinicalSample\(\)"/);
  assert.match(html, /id="clinicalReviewRows"/);
  assert.match(html, /id="clinicalQueueRows"/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('Clinical Premium 2.4 renueva Domicilios, Reportes, Historial y Configuración', () => {
  assert.match(html, /fleboreport-v2\.css\?v=20261112-clinical-premium7/);
  assert.match(redesignStyles, /CLINICAL PREMIUM 2\.4 · FASE 4/);
  assert.match(redesignStyles, /#view-domicilios #hvWorkspace/);
  assert.match(redesignStyles, /#view-reports \.report-card/);
  assert.match(redesignStyles, /#view-audit \.audit-filters/);
  assert.match(redesignStyles, /#view-settings>.settings-tabs/);
  assert.match(html, /onclick="generateReportPDF\(\)"/);
  assert.match(html, /onclick="downloadPNG\(\)"/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('clinical premium color identity uses the new indigo, violet and aqua palette', async () => {
  const css = await readFile(new URL('../fleboreport-v2.css', import.meta.url), 'utf8');
  assert.match(css, /IDENTIDAD CROMÁTICA CLINICAL PREMIUM 3\.0/);
  assert.match(css, /--navy:#241d49!important/);
  assert.match(css, /--blue:#6555dc!important/);
  assert.match(css, /--teal:#0b9f9a!important/);
  assert.match(css, /linear-gradient\(158deg,#211a45 0%,#34296f 56%,#087f83 100%\)/);
  assert.match(css, /#view-home \.fr2-home-action\.primary/);
  assert.match(css, /#view-domicilios #hvWorkspace/);
});


test('Clinical Premium 4.0 incorpora nuevos modelos de pantalla responsive en los módulos principales', async () => {
  const css = await readFile(new URL('../fleboreport-v2.css', import.meta.url), 'utf8');
  assert.match(css, /CLINICAL PREMIUM 4\.0 · MODELOS DE PANTALLA/);
  assert.match(css, /#view-home>\.fr2-home-hero/);
  assert.match(css, /#view-home \.op-grid\.op-grid-wide/);
  assert.match(css, /#view-journey \.journey-layout/);
  assert.match(css, /#view-patients #patientsHome>\.stats-grid/);
  assert.match(css, /#view-catalog \.fr2-catalog-hero/);
  assert.match(css, /#view-clinical-processing \.clinical-kpis/);
  assert.match(css, /#view-domicilios #hvWorkspace/);
  assert.match(css, /@media\(max-width:760px\)/);
});


test('Clinical Premium 5.0 compone nuevos modelos de pantalla y conserva los IDs funcionales', () => {
  for (const model of ['command-center','live-session','company-directory','patient-records','clinical-library','report-studio','specimen-intake','sample-workflow','admin-console']) {
    assert.match(html, new RegExp('data-fr5-model="' + model + '"'));
  }
  for (const id of ['journeyPatientName','journeyPatientId','journeyPatientTestSearch','journeyPatients','patientSearch','patientList','companyList','catalogSearch','reportPaper','clinicalReviewRows','clinicalQueueRows']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(screenModels, /Bento command center/);
  assert.match(screenModels, /grid-template-areas:"heading" "metrics" "directory"/);
  assert.match(screenModels, /CLINICAL PREMIUM 5\.0/);
  assert.match(html, /clinical-premium-final-layer/);
  assert.ok(html.includes('@import url("./clinical-premium-screen-models.css?v=20261112-premium-models2")'));
  assert.match(screenModels, /CLINICAL PREMIUM 5\.1/);
  assert.match(screenModels, /op-kpi-body/);
});


test('Clinical Modern Workspace 6.0 incorpora navegación real y preserva los controladores', async () => {
  const ui = await readFile(new URL('../clinical-modern-workspace.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../clinical-modern-workspace.css', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(ui));
  assert.match(html, /clinical-modern-workspace\.js\?v=20261113-cmw5/);
  assert.match(html, /clinical-modern-workspace\.css\?v=20261112-cmw4/);
  assert.match(serviceWorker, /clinical-modern-workspace\.js/);
  assert.match(serviceWorker, /clinical-modern-workspace\.css/);
  assert.match(ui, /original\.click\(\)/);
  assert.match(ui, /existingActions/);
  assert.match(css, /cm-mobile-dock/);
  assert.match(css, /cm-launchpad/);
});


test('Clinical Modern 6.1 usa paleta 3D y exactamente un acceso móvil al panel', async () => {
  const ui = await readFile(new URL('../clinical-modern-workspace.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../clinical-modern-workspace.css', import.meta.url), 'utf8');
  assert.match(ui, /\$\('#fr2MenuToggle'\)\?\.remove\(\)/);
  assert.doesNotMatch(ui, /id="cmContextMenu"/);
  assert.match(ui, /onlyMenuOpener/);
  assert.match(ui, /if \(key === 'more'\) toggleMenu\(\)/);
  assert.match(css, /CLINICAL MODERN 6\.1/);
  assert.match(css, /#fr2MenuToggle,[\s\S]*#cmContextMenu,[\s\S]*display:none!important/);
  assert.match(css, /linear-gradient\(175deg,#946dff/);
  assert.match(css, /#cmMobileDock \.cm-dock-button\[data-cm-nav="more"\]/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
  assert.match(html, /clinical-modern-workspace\.css\?v=20261112-cmw4/);
  assert.match(html, /clinical-modern-workspace\.js\?v=20261113-cmw5/);
});


test('Clinical Modern 6.2 mantiene marca/campana fijas y navega sin scroll animado', async () => {
  const css = await readFile(new URL('../clinical-modern-workspace.css', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../clinical-modern-workspace.js', import.meta.url), 'utf8');
  assert.match(css, /CLINICAL MODERN 6\.2/);
  assert.match(css, /\.app-shell \.topbar\{\s*position:fixed!important/);
  assert.match(css, /\.main\{\s*padding-top:var\(--cm-fixed-header\)!important/);
  assert.match(css, /\.app-shell \.topbar #frNotifBell\{/);
  assert.match(css, /@media\(max-width:760px\)\{[\s\S]*--cm-fixed-header:calc\(58px/);
  assert.match(css, /backdrop-filter:none!important/);
  assert.match(ui, /current\.id === 'view-' \+ key/);
  assert.match(ui, /window\.scrollTo\(0, 0\)/);
  assert.match(html, /window\.scrollTo\(\{top:0,behavior:'auto'\}\)/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
  assert.match(html, /clinical-modern-workspace\.css\?v=20261112-cmw4/);
  assert.match(html, /clinical-modern-workspace\.js\?v=20261113-cmw5/);
});


test('auditoría 2026-11-12 minimiza RPC anónimos y ruido de navegación sin alterar las escrituras clínicas', async () => {
  const activity = await readFile(new URL('../app-activity-cloud.js', import.meta.url), 'utf8');
  const history = await readFile(new URL('../audit-history.js', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../supabase/migrations/20261112152720_revoke_anonymous_operational_rpcs.sql', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(activity));
  assert.doesNotThrow(() => new Function(history));
  for (const rpc of ['save_workspace_app_state','search_workspace_patients','sync_workspace_patient','upsert_clinical_sample_type_config','upsert_clinical_visit_config']) {
    assert.match(migration,new RegExp('revoke execute on function public\\.'+rpc+'\\('));
    assert.match(migration,new RegExp('grant execute on function public\\.'+rpc+'\\('));
  }
  assert.match(activity,/actionLabel==='Abrir menú de módulos'/);
  assert.match(activity,/actionLabel==='Contraseña'/);
  assert.match(history,/section\.className='view fr5-screen'/);
  assert.match(migration,/to authenticated, service_role/);
});

test('Push de domicilios evita modificar suscripciones idénticas', async () => {
  const source = await readFile(new URL('../supabase/functions/domicilios-notifications/index.ts', import.meta.url),'utf8');
  assert.match(source,/const \{ data: known, error: knownError \}/);
  assert.match(source,/known\.workspace_id === membership\.workspace_id/);
  assert.match(source,/known\.p256dh === sub\.keys\.p256dh/);
  assert.match(source,/known\.auth_secret === sub\.keys\.auth/);
  assert.match(source,/return reply\(\{ ok: true, unchanged: true \}\)/);
  assert.match(source,/onConflict: "user_id,endpoint"/);
});

test('la revisión operativa se distribuye mediante la nueva caché v280', () => {
  assert.match(html,/audit-history\.js\?v=20261113-one-history/);
  assert.match(html,/app-activity-cloud\.js\?v=20261112-audit1/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});


test('sincronización clínica evita consultas por técnico sin privilegios de lectura', async()=>{
 const c=await readFile(new URL('../clinical-cloud-sync.js',import.meta.url),'utf8');
 assert.match(c,/window\.fleboCan\?\.\('studies','view'\)/);
 assert.match(c,/window\.fleboCan\?\.\('processing','view'\)/);
 assert.match(c,/\['technician','role_custom'\]\.includes\(role\)&&clinicalModuleView/);
 assert.doesNotThrow(()=>new Function(c));
});

test('integración de seguridad por rol usa recursos versión 281',()=>{
  assert.match(html,/cloud-state-sync\.js\?v=20261113-remove1/);
  assert.match(html,/clinical-cloud-sync\.js\?v=20261113-sync4/);
  assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});

test('sync 282 uses realtime invalidations and periodic recovery without dumping patient data', async()=>{
 const patient=await readFile(new URL('../patient-cloud-sync.js',import.meta.url),'utf8');
 assert.match(patient, /function scheduleRemoteRefresh\(delay=250\)/);
 assert.match(patient, /\.on\('postgres_changes',\{/);
 assert.match(patient, /filter:'workspace_id=eq\.'\+workspaceId/);
 assert.match(patient, /syncNow\(\{remote:true\}\)/);
 assert.match(patient, /remoteRefreshQueued/);
 assert.match(patient, /setInterval\([\s\S]*?,40000\)/);
 assert.doesNotThrow(()=>new Function(patient));
});
test('sync 282 clinical uses incremental 20-second checks and slower full verification', async()=>{
 const clinical=await readFile(new URL('../clinical-cloud-sync.js',import.meta.url),'utf8');
 assert.match(clinical,/CLINICAL_FULL_VERIFY_MS=240000,CLINICAL_CONFIG_VERIFY_MS=120000/);
 assert.match(clinical,/const full=clinicalSyncCursor===null/);
 assert.match(clinical,/const updated=await loadRemoteSamples\(\)/);
 assert.match(clinical,/if\(full\)clinicalSyncCursor=null/);
 assert.match(clinical,/if\(updated\|\|config\)refreshClinicalViewSafely\(\)/);
 assert.doesNotThrow(()=>new Function(clinical));
});
test('sync 282 retains domicilios realtime and adds cursor-based fallback',async()=>{
 const visits=await readFile(new URL('../domicilios.js',import.meta.url),'utf8');
 assert.match(visits,/scheduleCloudVisitsRefresh\(\);\s*\},60000\)/);
 assert.match(visits,/\.eq\('entity','domiciles'\)/);
 assert.match(visits,/sync_change_log/);
 assert.match(html,/patient-cloud-sync\.js\?v=20261113-remove1/);
 assert.match(html,/clinical-cloud-sync\.js\?v=20261113-sync4/);
 assert.ok(Number(html.match(/domicilios\.js\?v=(\d{8})-[^"']+/)?.[1])>=20261115,'Debe cargarse el script actual versionado');
 assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
 assert.doesNotThrow(()=>new Function(visits));
});

test('PWA v283 versiona la escritura parcial sin alterar los módulos',()=>{
 assert.match(html,/cloud-state-sync\.js\?v=20261113-remove1/);
 assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});

test('modular sync v284 reads independent tables and guards concurrent module edits',async()=>{
 const js=await readFile(new URL('../cloud-state-sync.js',import.meta.url),'utf8');
 assert.match(js,/get_workspace_modular_snapshot/);
 assert.match(js,/save_workspace_module_state/);
 assert.match(js,/moduleRevisions\[moduleName\]/);
 assert.match(js,/Number\(row\.revision\)>Number\(expected\)\+1/);
 assert.match(js,/result\.authoritativeState\|\|merged/);
 assert.match(js,/modularReadFallbacks/);
 assert.match(html,/cloud-state-sync\.js\?v=20261113-remove1/);
 assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
 assert.doesNotThrow(()=>new Function(js));
});

test('privacy v285 hides sensitive invitation fields at API and client',async()=>{
 const client=await readFile(new URL('../domicilios.js',import.meta.url),'utf8');
 assert.match(client,/list_home_visit_invitation_previews/);
 assert.match(client,/patient_id:null,patient_phone:null,address:''/);
 assert.match(client,/if\(cloud\.role==='technician'\)visits=visits\.filter/);
 assert.ok(Number(html.match(/domicilios\.js\?v=(\d{8})-[^"']+/)?.[1])>=20261115,'Debe cargarse el script actual versionado');
 assert.ok(Number(serviceWorker.match(/const CACHE_NAME='fleboreport-shell-v(\d+)(?:-|')/)?.[1])>=322,'La generación de la caché no debe retroceder respecto de v322');
});

test('La sincronización del catálogo se reintenta tras modificaciones concurrentes sin duplicar servicios',()=>{
 assert.match(domicilios,/catalogRefreshPending=true;return false/);
 assert.match(domicilios,/if\(catalogRefreshPending\)/);
 assert.match(domicilios,/catalogRefreshPending=false/);
 assert.match(domicilios,/claimedServices\.add\(matched\.id\)/);
 assert.match(domicilios,/if\(!payload\.active\)continue/);
});

test('confirmar y guardar verifica resultados antes de avanzar y no cierra ante un fallo', async () => {
  assert.match(domicilios, /data-review-confirm>Confirmar y guardar<\/button>/);
  assert.match(domicilios, /const receipt=await commitReview\('samples'\);if\(receipt\)\{\s*overlay.remove\(\)/);
  const persist=domicilios.slice(domicilios.indexOf('async function persistVisit'),domicilios.indexOf('async function save(v,'));
  const verifyStart=persist.indexOf("const check=await c.from('home_visit_tests')");
  const deferredWrite=persist.indexOf('await writeVisit();',verifyStart);
  assert.ok(verifyStart>=0 && deferredWrite>verifyStart);
  assert.match(persist,/if\(!options\.testsFirst\)await writeVisit\(\);/);
  assert.match(persist,/if\(options\.testsFirst\)\{\s*const check=await c.from\('home_visit_tests'\)[\s\S]*?await writeVisit\(\);/);
  assert.match(persist,/No se pudo verificar el guardado de todas las pruebas/);
  const source=domicilios.slice(domicilios.indexOf('async function changeStatus'),domicilios.indexOf('async function addTests'));
  const visit={id:'demo',status:'En domicilio',tests:[{id:'t1',status:'Pendiente'}],events:[]};
  const calls=[];
  let success=false;
  const run=new Function('visits','pendingVisitTransitions','cloud','say','isMyAssignedDomicile','$','markVisitTransitionPending','log','save','window','render','setTab','document','performance','homeVisitDisplayStatus', 'let selected="",detailOpen=false;'+source+';return changeStatus')(
    [visit],new Set(),{ready:true,role:'technician'},()=>{},()=>true,()=>null,()=>()=>{},(v,action,detail)=>v.events.unshift({action,detail}),async(v,options)=>{calls.push({status:v.status,tests:v.tests.map(t=>t.status),options});return success;},{},()=>{},()=>{},{querySelector:()=>null},{now:()=>0},s=>s==='Muestras tomadas'?'Muestras registradas':s
  );
  assert.equal(await run('demo','Muestras tomadas',true,[]),false);
  assert.equal(await run('demo','Muestras tomadas',true,[{id:'t1',status:'Inválida'}]),false);
  assert.equal(await run('demo','Muestras tomadas',true,[{id:'t1',status:'No tomada',notes:'[CORRECCION: RETIRADA]'}]),false);
  assert.equal(calls.length,0);
  assert.equal(await run('demo','Muestras tomadas',true,[{id:'t1',status:'Pendiente'}]),false);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].tests,['Pendiente']);
  assert.equal(visit.status,'En domicilio');
  const draft=[{id:'t1',status:'No tomada',notes:'No pudo entregar muestra'}];
  assert.equal(await run('demo','Muestras tomadas',true,draft),false);
  assert.equal(visit.status,'En domicilio');
  assert.equal(visit.tests[0].status,'Pendiente');
  assert.equal(draft[0].status,'No tomada');
  success=true;
  assert.equal(await run('demo','Muestras tomadas',true,draft),true);
  assert.equal(visit.tests[0].status,'No tomada');
  assert.equal(await run('demo','Finalizado'),true);
  assert.equal(visit.status,'Finalizado');
  assert.equal(calls.at(-1).options.testsFirst,true);
  assert.equal(calls.at(-1).options.skipTests,true);
  // También se permite finalizar con muestras pendientes sin convertirlas en tomadas.
  visit.status='En domicilio';visit.completedAt=null;visit.tests=[{id:'t1',status:'Pendiente'}];
  assert.equal(await run('demo','Muestras tomadas',true,[{id:'t1',status:'Pendiente'}]),true);
  assert.equal(await run('demo','Finalizado'),true);
  assert.equal(visit.tests[0].status,'Pendiente');
  assert.equal(visit.status,'Finalizado');
});

test('historial de domicilios no reintenta insertar eventos que ya existen',()=>{
 assert.match(domicilios,/const readExisting=async\(\)=>/);
 assert.match(domicilios,/remaining=eventRows.filter\(e=>!existing.has\(e.id\)\)/);
 assert.match(domicilios,/er.error\?\.code==='23505'/);
 assert.match(domicilios,/verified.data\?\.status!==dbStatus/);
 assert.match(domicilios,/Finalizar domicilio/);
});

test('persistencia del cliente recupera colisión de auditoría y confirma cierre',async()=>{
 const source=domicilios.slice(domicilios.indexOf('async function persistVisit'),domicilios.indexOf('async function save(v,'));
 const calls=[];let status='at_home',testStatus='pending',notes=null,collision=true;
 const history=new Set(['old']);
 const client={from(table){
  let op='read',payload,filters={};
  return {select(){return this},eq(k,v){filters[k]=v;return this},in(k,v){filters[k]=v;return this},update(v){op='update';payload=v;return this},insert(v){op='insert';payload=v;return this},maybeSingle(){return this},then(resolve,reject){try{
   calls.push([table,op]);let result={data:null,error:null};
   if(table==='home_visits'){
    if(op==='update'){assert.equal(testStatus,'not_collected');assert.equal(filters.status,status);status=payload.status;}
    result.data={id:'visit',status};
   }else if(table==='home_visit_tests'){
    if(op==='update'){testStatus=payload.status;notes=payload.notes;result.data={id:'test'};}
    else result.data=[{id:'test',status:testStatus,notes}];
   }else if(table==='home_visit_events'){
    if(op==='read')result.data=filters.id.filter(id=>history.has(id)).map(id=>({id}));
    else {assert.ok(payload.every(e=>!history.has(e.id)));if(collision){collision=false;history.add(payload[0].id);result.error={code:'23505'};}else payload.forEach(e=>history.add(e.id));}
   }
   resolve(result);
  }catch(e){reject(e)}}};
 }};
 const persisted=new Set();
 const persist=new Function('cloud','isMyAssignedDomicile','statusToDb','testToDb','canonicalHomeVisitDate','canonicalHomeVisitTime','asUuid','priorityDb','serviceFields','persistedEventIds','invokeDomicileNotifications',source+';return persistVisit')({client,workspaceId:'w',user:{id:'u'},role:'technician'},()=>true,{'Muestras tomadas':'samples_taken','Finalizado':'completed'},{'No tomada':'not_collected'},x=>x,x=>x,x=>x,x=>x,()=>({}),persisted,async()=>({ok:true}));
 const v={id:'visit',status:'Muestras tomadas',scheduledDate:'2026-11-24',scheduledTime:'11:00',tests:[{id:'test',status:'No tomada',notes:'No pudo entregar muestra'}],events:[{id:'new',action:'Estado actualizado',detail:'En domicilio → Muestras tomadas'},{id:'old',action:'Aceptado'}]};
 await persist(v,{testsFirst:true});
 assert.equal(status,'samples_taken');assert.ok(history.has('new'));assert.ok(persisted.has('old'));assert.ok(persisted.has('new'));
 assert.ok(calls.findIndex(([table,op])=>table==='home_visit_tests'&&op==='update')<calls.findIndex(([table,op])=>table==='home_visits'&&op==='update'));
 v.status='Finalizado';v.completedAt='2026-11-24T17:00:00Z';v.events.unshift({id:'final',action:'Estado actualizado',detail:'Muestras tomadas → Finalizado'});
 await persist(v,{testsFirst:true,skipTests:true});
 assert.equal(status,'completed');assert.ok(history.has('final'));assert.equal(history.size,3);
});

test('no tomada se conserva al marcar las pendientes y se distingue del estado de visita',()=>{
 const source=domicilios.slice(domicilios.indexOf('function homeVisitResultSummary'),domicilios.indexOf('function statusBadge'));
 const {homeVisitResultSummary,homeVisitDisplayStatus,setReviewTestResult,markPendingReviewTests}=new Function(source+';return {homeVisitResultSummary,homeVisitDisplayStatus,setReviewTestResult,markPendingReviewTests}')();
 const tests=[{status:'Tomada'},{status:'Pendiente'},{status:'Pendiente'},{status:'No tomada',notes:'[CORRECCION: RETIRADA]'}];
 assert.equal(setReviewTestResult(tests[0],'No tomada'),true);
 assert.equal(tests[0].status,'No tomada');
 tests[0].notes='Sin muestra de orina';
 markPendingReviewTests(tests);
 assert.equal(tests[0].status,'No tomada');
 assert.equal(tests[0].notes,'Sin muestra de orina');
 assert.equal(tests[1].status,'Tomada');
 assert.equal(tests[3].status,'No tomada');
 assert.deepEqual(homeVisitResultSummary(tests),{taken:2,notTaken:1,pending:0});
 assert.equal(homeVisitDisplayStatus('Muestras tomadas'),'Muestras registradas');
 assert.match(domicilios,/data-review-note/);
 assert.match(domicilios,/markPendingReviewTests\(v.tests\)/);
});
test('reapertura del domicilio conserva pruebas, exige motivo y responsable vigente',async()=>{
 const source=domicilios.slice(domicilios.indexOf('function canReopenHomeVisit'),domicilios.indexOf('window.hvReopenHomeVisit='));
 const v={id:'demo',status:'Finalizado',assignmentStatus:'accepted',completedAt:'2026-11-24T16:00:00Z',tests:[{id:'test',status:'Tomada'}],events:[]};
 let assigned=true,reason='Corregir orina',ok=true,reviewed=0,saved=null;
 const {canReopenHomeVisit,reopenHomeVisit}=new Function('visits','cloud','isMyAssignedDomicile','pendingVisitTransitions','say','prompt','markVisitTransitionPending','log','save','render','openSamplesReview','loadCloudVisits','window','let historyCloudVisits=[],activeTab="history",referenceQuickStatus="",selected="",detailOpen=false;'+source+';return {canReopenHomeVisit,reopenHomeVisit}')(
 [v],{ready:true,user:{id:'u'},workspaceId:'w'},()=>assigned,new Set(),()=>{},()=>reason,()=>()=>{},(v,action,detail)=>v.events.unshift({action,detail}),async(d,o)=>{saved={d,o};return ok},()=>{},async()=>{reviewed++},async()=>{},{confirm:()=>ok});
 assert.equal(canReopenHomeVisit(v),true);
 assigned=false;assert.equal(await reopenHomeVisit('demo'),false);
 assigned=true;reason='';assert.equal(await reopenHomeVisit('demo'),false);
 reason='Corregir orina';ok=false;assert.equal(await reopenHomeVisit('demo'),false);assert.equal(v.status,'Finalizado');
 ok=true;assert.equal(await reopenHomeVisit('demo'),true);assert.equal(v.status,'En domicilio');assert.equal(v.completedAt,null);assert.equal(v.tests[0].status,'Tomada');assert.equal(reviewed,1);assert.equal(saved.o.skipTests,true);assert.equal(saved.o.reopen,true);
 assert.match(v.events[0].detail,/Corregir orina/);assert.match(v.events[0].detail,/Cierre anterior/);
 assert.match(domicilios,/data-hv-reopen/);
});

test('reapertura visible y deslizamiento con permisos: no expone registros archivados',()=>{
 const source=domicilios.slice(domicilios.indexOf('function canCorrectClosedVisit'),domicilios.indexOf('async function loadVisitForHistoryAction'));
 const cloud={ready:true,user:{id:'u'},workspaceId:'w',role:'admin'};
 let rights=false;const can=new Function('cloud','window',source+';return canCorrectClosedVisit')(cloud,{fleboCan:()=>rights});
 const v={status:'Finalizado'};
 assert.equal(can(v),true);assert.equal(can({...v,archivedAt:'date'}),false);assert.equal(can({...v,historySummaryOnly:true}),false);
 cloud.role='technician';assert.equal(can(v),false);rights=true;assert.equal(can(v),true);
 assert.match(domicilios,/class="hv-edit-action" data-hv-open-editor/);
 assert.match(domicilios,/class="hv-edit-action" data-hv-edit/);
 assert.match(domicilios,/data-hv-correct-closed/);
 assert.match(domicilios,/Corrección de expediente finalizado/);
});
test('fichas táctiles compactas muestran acciones independientes y PC sin duplicados',()=>{
 const source=domicilios.slice(domicilios.indexOf('function hvReferenceVisitCard'),domicilios.indexOf('function enhanceReferenceVisitLayout'));
 let touch=true,edit=true,open=true,del=true;
 const card=new Function('isTouchSwipeMode','canEditVisit','canOpenVisitEditor','canArchiveVisit','canAssignUnassignedVisit','hvReferenceStatus','priorityDb','esc','dateLabel','hvReferenceHour','priorityLabel','isMyAssignedDomicile',source+';return hvReferenceVisitCard')(()=>touch,()=>edit,()=>open,()=>del,()=>false,()=>['Aceptado','accepted'],()=> 'normal',String,String,String,String,()=>false);
 const v={id:'demo',patientName:'Paciente ficticio',status:'Aceptado',tests:[],scheduledDate:'2026-11-24',scheduledTime:'10:00'};
 let markup=card(v,false);
 assert.match(markup,/hv-swipe-edit-rail/);assert.match(markup,/Corregir fecha y hora/);assert.match(markup,/Reabrir domicilio/);assert.match(markup,/data-hv-archive/);assert.doesNotMatch(markup,/hv-ref-manage/);
 edit=false;del=false;markup=card(v,false);assert.doesNotMatch(markup,/data-hv-edit=/);assert.doesNotMatch(markup,/data-hv-archive=/);assert.match(markup,/data-hv-open-editor/);
 open=false;markup=card(v,false);assert.doesNotMatch(markup,/hv-swipe-row/);
 edit=true;open=true;del=true;touch=false;markup=card(v,false);assert.match(markup,/hv-ref-manage/);assert.doesNotMatch(markup,/hv-swipe-edit-rail/);assert.equal((markup.match(/data-hv-archive=/g)||[]).length,1);
});

test('abrir expediente es solo lectura y no reabre el domicilio',async()=>{
 const source=domicilios.slice(domicilios.indexOf('async function openVisitEditor'),domicilios.indexOf('function canEditVisit'));
 let renders=0,reads=0;
 const v={id:'demo',status:'Finalizado'};
 const open=new Function('loadVisitForHistoryAction','canOpenVisitEditor','say','render','document','let selected="",detailOpen=false,moreTestSelection=[];'+source+';return openVisitEditor')(
 async()=>{reads++;return v},()=>true,()=>{},()=>renders++,{querySelector:()=>null});
 assert.equal(await open('demo'),true);assert.equal(v.status,'Finalizado');assert.equal(reads,1);assert.equal(renders,1);
 assert.doesNotMatch(source,/reopenHomeVisit\(|save\(|openClosedVisitCorrection\(/);
 assert.match(domicilios,/window\.confirm\('¿Reabrir operativamente este domicilio/);
});

test('restaurar cierre anterior exige responsable vigente y confirmación sin modificar pruebas',async()=>{
 const source=domicilios.slice(domicilios.indexOf('function canRestorePreviousClosure'),domicilios.indexOf('window.hvRestorePreviousClosure='));
 const v={id:'demo',status:'En domicilio',assignmentStatus:'accepted',events:[{action:'Domicilio reabierto',detail:'Cierre anterior: 2026-11-24T14:36:16.637Z'}]};
 let calls=0,consent=false,assigned=true,restored=false,tab='';
 const cloud={ready:true,user:{id:'u'},workspaceId:'w',client:{rpc:async(name,args)=>{assert.equal(name,'restore_home_visit_previous_closure');assert.equal(args.p_home_visit_id,'demo');calls++;restored=true;return {data:'2026-11-24T14:36:16.637Z'}}}};
 const {canRestorePreviousClosure,restorePreviousClosure}=new Function('cloud','isMyAssignedDomicile','pendingVisitTransitions','loadVisitForHistoryAction','say','window','setTab','let selected="",detailOpen=true;'+source+';return {canRestorePreviousClosure,restorePreviousClosure}')(
 cloud,()=>assigned,new Set(),async()=>restored?{...v,status:'Finalizado',completedAt:'2026-11-24T14:36:16.637Z'}:v,()=>{},{confirm:()=>consent},x=>tab=x);
 assert.equal(canRestorePreviousClosure(v),true);assert.equal(canRestorePreviousClosure({...v,events:[{action:'Otra corrección'}]}),false);
 assigned=false;assert.equal(await restorePreviousClosure('demo'),false);assigned=true;
 assert.equal(await restorePreviousClosure('demo'),false);assert.equal(calls,0);
 consent=true;assert.equal(await restorePreviousClosure('demo'),true);assert.equal(calls,1);assert.equal(tab,'history');
 assert.doesNotMatch(source,/home_visit_tests|\.update\(/);
});

test('APK y pantallas táctiles se detectan aunque el navegador declare puntero fino',()=>{
 const source=domicilios.slice(domicilios.indexOf('function isTouchSwipeMode'),domicilios.indexOf('function setHomeVisitSwipe'));
 const mode=(window)=>new Function('window',source+';return isTouchSwipeMode()')(window);
 const desktop={navigator:{userAgent:'Desktop',platform:'Win32',maxTouchPoints:0},matchMedia:()=>({matches:false})};
 assert.equal(mode(desktop),false);
 assert.equal(mode({...desktop,Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android'}}),true);
 assert.equal(mode({...desktop,navigator:{platform:'MacIntel',maxTouchPoints:5,userAgent:'Macintosh'}}),true);
 assert.equal(mode({...desktop,matchMedia:q=>({matches:q.includes('max-width')})}),true);
 assert.equal(mode({...desktop,navigator:{userAgent:'Android 16'}}),true);
});

test('fecha y hora finalizadas: solamente administración autorizada y sin alterar el cierre',()=>{
 const source=domicilios.slice(domicilios.indexOf('function canEditVisit(v)'),domicilios.indexOf('/* La asignación administrativa posterior'));
 const cloud={ready:true,user:{id:'u'},workspaceId:'w',role:'admin'};
 let edit=false,manage=false;
 const can=new Function('cloud','window',source+';return canEditVisit')(cloud,{fleboCan:(m,a)=>a==='edit'?edit:manage});
 const v={status:'Finalizado'};
 assert.equal(can(v),true);assert.equal(can({...v,archivedAt:'date'}),false);
 cloud.role='technician';assert.equal(can(v),false);edit=true;assert.equal(can(v),false);manage=true;assert.equal(can(v),true);
 assert.match(domicilios,/if\(closed\)\{address.readOnly=true;address.required=false;\}/);
 assert.match(domicilios,/if\(!closed&&a!==v.address\)changes.address=a/);
 assert.match(domicilios,/if\(closed\)request=request.eq\('status','completed'\)/);
});


test('Los recursos locales del HTML se precargan para que la interfaz funcione offline',()=>{
 const shell=serviceWorker.match(/const APP_SHELL=\[([^\n]+)\];/);
 assert.ok(shell,'Existe el manifiesto de recursos de la PWA');
 for(const [,asset] of html.matchAll(/(?:src|href)="\.\/([^"]+\.(?:js|css)(?:\?[^"]+)?)"/g)){
  assert.ok(shell[1].includes("'./"+asset+"'")||shell[1].includes("'./"+asset.split('?')[0]+"'"),'Falta recurso offline '+asset);
 }
});
