(function(){
'use strict';
const KEY='fleboreport.homeVisits.v1', $=id=>document.getElementById(id);
let hvSwipeGesture=null,hvOpenedSwipe=null,hvIgnoreCardClickUntil=0;
let referenceQuickStatus='',activeTab='agenda',detailOpen=false,visits=[],selected='',dismissedInvitationId='',calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1),calendarSelectedDate='',newTestSelection=[],moreTestSelection=[],selectedProfessional=null,professionalSearchTimer=null,professionalSearchSeq=0,remoteCatalog=[],catalogLoading=false,catalogRefreshPending=false,createBusy=false,serviceSearchTimer=null,serviceSearchSeq=0,additionalFormOpenFor='';
const cloud={client:null,user:null,workspaceId:null,role:null,ready:false,loading:false,channel:null};
let cloudReconnectPending=false,cloudDataVerified=false;
const persistedEventIds=new Set();
let homeVisitSyncCursor=null,homeVisitCacheActive=false;
let historyRefreshPromise=null,archivedHistoryVisits=[],archivedHistoryLoaded=false,archiveHistoryError='';
let historyCloudVisits=[],historyCloudVerified=false,historyCloudError='';
let pushRegistrationPromise=null;
const statusToDb={'Pendiente de asignación':'pending_assignment','Pendiente de aceptación':'pending_acceptance','Aceptado':'accepted','En camino':'en_route','En domicilio':'at_home','Muestras tomadas':'samples_taken','Finalizado':'completed','Rechazado':'rejected','Cancelado':'cancelled','Reprogramado':'rescheduled','No realizado':'not_performed','Paciente ausente':'patient_absent','Paciente rechazó la toma':'patient_refused'};
const statusFromDb=Object.fromEntries(Object.entries(statusToDb).map(([a,b])=>[b,a]));
const testToDb={'Pendiente':'pending','Tomada':'collected','No tomada':'not_collected'};
const testFromDb=Object.fromEntries(Object.entries(testToDb).map(([a,b])=>[b,a]));
const makeId=()=>crypto.randomUUID();
// Canoniza instantáneas anteriores: algunos navegadores devolvían mm/dd/yyyy.
function canonicalHomeVisitDate(value){
 const s=String(value||'').trim();
 if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
 const us=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
 if(us)return us[3]+'-'+us[1].padStart(2,'0')+'-'+us[2].padStart(2,'0');
 return s;
}
// Formato estable independientemente de locale/navegador (Android, iPad y PC).
function isFutureHomeVisitDay(date){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 return canonicalHomeVisitDate(date)>[parts.year,parts.month,parts.day].join('-');
}
function canonicalHomeVisitTime(value){
 const s=String(value||'').trim();
 const match=s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(.*)$/);
 if(!match)return s;
 let hour=Number(match[1]),minute=Number(match[2]);
 const suffix=match[3].toLowerCase().replace(/[.\s]/g,'');
 if(hour>24||minute>59)return s;
 if(suffix==='pm'&&hour<12)hour+=12;
 if(suffix==='am'&&hour===12)hour=0;
 if(hour===24&&minute===0)hour=0;
 return String(hour).padStart(2,'0')+':'+match[2];
}

async function fetchAllPages(query,pageSize=500){const rows=[];for(let from=0;;from+=pageSize){const result=await query.range(from,from+pageSize-1);if(result.error)throw result.error;const page=result.data||[];rows.push(...page);if(page.length<pageSize)break;}return rows;}
const priorityLabel=value=>({urgent:'Urgente',high:'Prioritario',normal:'Normal'}[value]||'Normal');
const priorityRank=value=>({urgent:0,high:1,normal:2}[value]??2);
const priorityDb=value=>value==='priority'?'high':(['urgent','high','normal'].includes(value)?value:'normal');
const asUuid=value=>{const v=String(value||'').trim();return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)?v:null};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say=m=>window.toast?window.toast(m):alert(m),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());calendarSelectedDate=today();
const appState=()=>{try{return typeof state!=='undefined'?state:(window.state||{})}catch(e){return window.state||{}}};
const localCatalog=()=>Array.isArray(appState().catalog)?appState().catalog:[];
const catalog=()=>remoteCatalog;
const people=()=>Array.isArray(appState().patients)?appState().patients:[];
const actor=()=>window.state&&state.auditOperator||'Usuario local';
function cloudNotice(message,error){const n=$('hvConnectionNotice');if(!n)return;n.textContent=message;n.style.display='block';n.style.background=error?'#fff1f0':'#eef6ff';n.style.borderColor=error?'#f2c6c2':'#cfe0f2';n.style.color=error?'#9b2c22':'#24547a'}
function b64urlToBytes(s){const p="=".repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,"+").replace(/_/g,"/"));return Uint8Array.from(b,x=>x.charCodeAt(0))}
async function syncPushActivationUI(){
 const button=$('hvActivatePush'),status=$('hvPushStatus');
 if(!button||!status)return;
 if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)){
  button.disabled=false;button.textContent='Activar notificaciones';button.classList.add('primary');
  status.textContent='Este navegador no admite notificaciones Push en este contexto.';
  return;
 }
 if(Notification.permission!=='granted'){
  button.disabled=false;button.textContent='Activar notificaciones';button.classList.add('primary');
  status.textContent=Notification.permission==='denied'?'El permiso está bloqueado en el navegador. Habilita las notificaciones del sitio para poder recibir avisos.':'Concede el permiso de notificaciones para registrar este dispositivo.';
  return;
 }
 try{
  const reg=await navigator.serviceWorker.ready;
  const sub=await reg.pushManager.getSubscription();
  if(!sub){
   button.disabled=false;button.textContent='Completar activación';button.classList.add('primary');
   status.textContent='El permiso está concedido, pero este navegador todavía no tiene una suscripción Push.';
   return;
  }
  const server=await invokeDomicileNotifications({action:'subscription-status',endpoint:sub.endpoint});
  if(server?.active){
   button.disabled=true;button.textContent='Notificaciones activadas';button.classList.remove('primary');
   status.textContent='Este navegador tiene una suscripción activa en el servidor.';
  }else{
   button.disabled=false;button.textContent='Reactivar notificaciones';button.classList.add('primary');
   status.textContent='El navegador conserva una suscripción, pero el servidor la marcó inactiva. Pulsa Reactivar notificaciones para renovarla.';
  }
 }catch(e){
  button.disabled=false;button.textContent='Verificar activación';button.classList.add('primary');
  status.textContent='No se pudo verificar la suscripción con el servidor. Puedes reintentar la activación.';
 }
}
window.hvRefreshPushStatus=syncPushActivationUI;
async function registerPushIfPermitted(){
 if(pushRegistrationPromise)return pushRegistrationPromise;
 pushRegistrationPromise=(async()=>{
  window.hvPushLastError="";
  try{
   if(!cloud.ready||!cloud.client)throw new Error("La sesión con Supabase no está lista.");
   if(!("serviceWorker"in navigator)||!("PushManager"in window)||!window.isSecureContext||!("Notification"in window))throw new Error("El navegador no admite Push en este contexto.");
   if(Notification.permission!=="granted")throw new Error("El permiso de notificaciones no está concedido.");
   const reg=await navigator.serviceWorker.ready;
   const data=await invokeDomicileNotifications({action:"vapid-public"});
   if(!data?.configured||!data.publicKey){const d=data?.diagnostic||{};const details=(d.missing||[]).join(" ");throw new Error("Configuración VAPID incompleta. Pública: "+(d.publicKeyPresent?"detectada ("+d.publicKeyLength+" caracteres)":"no detectada")+". Privada: "+(d.privateKeyPresent?"detectada ("+d.privateKeyLength+" caracteres)":"no detectada")+". "+details+" Revisa los nombres y valores de los secretos en Supabase.");}
   let sub=await reg.pushManager.getSubscription();
   if(sub){
    const server=await invokeDomicileNotifications({action:"subscription-status",endpoint:sub.endpoint});
    if(!server?.active){
     await sub.unsubscribe().catch(()=>false);
     sub=null;
    }
   }
   if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64urlToBytes(data.publicKey)});
   const saved=await invokeDomicileNotifications({action:"subscribe",subscription:sub.toJSON(),user_agent:navigator.userAgent});
   if(!saved.ok)throw new Error(saved.error||"El servidor no confirmó la suscripción.");
   await syncPushActivationUI();
   return true;
  }catch(e){window.hvPushLastError=e?.message||String(e);console.warn("Registro de Push:",window.hvPushLastError);return false;}
 })();
 try{return await pushRegistrationPromise}
 finally{pushRegistrationPromise=null}
}
async function invokeDomicileNotifications(body){
 if(!cloud.client)throw new Error('La conexión con Supabase no está disponible.');
 const current=await cloud.client.auth.getSession();
 if(current.error)throw current.error;
 let session=current.data?.session;
 if(!session?.access_token)throw new Error('La sesión expiró. Vuelve a iniciar sesión para emitir notificaciones.');
 const call=token=>cloud.client.functions.invoke('domicilios-notifications',{body,headers:{Authorization:'Bearer '+token}});
 let result=await call(session.access_token);
 const status=Number(result.error?.context?.status||result.error?.status||0);
 if(result.error&&(status===401||/401|unauthorized/i.test(result.error.message||''))){
  const refreshed=await cloud.client.auth.refreshSession();
  if(refreshed.error||!refreshed.data?.session?.access_token)throw new Error('La sesión expiró y no pudo renovarse. Vuelve a iniciar sesión.');
  session=refreshed.data.session;
  result=await call(session.access_token);
 }
 if(result.error)throw new Error(result.error.message||'No se pudo completar la notificación.');
 if(result.data?.error)throw new Error(result.data.error);
 return result.data||{};
}
function decodeMeta(value){try{const x=JSON.parse(value||'{}');return x&&x.flebo_meta===true?x:{}}catch(_){return{}}}
window.FleboHomePatientHistory={get:()=>visits};
window.FleboHomeTodaySummary=()=>{
 const actor=verifiedHomeVisitActor();
 if(!actor||actor.userId!==cloud.user?.id||actor.workspaceId!==cloud.workspaceId||actor.role!==cloud.role)return null;
 const label=today();const active=visits.filter(v=>v.scheduledDate===label&&['Pendiente de asignación','Pendiente de aceptación','Aceptado','En camino','En domicilio','Muestras tomadas','Reprogramado'].includes(v.status))
  .slice().sort((a,b)=>a.scheduledTime.localeCompare(b.scheduledTime));
 return {verified:cloudDataVerified,total:active.length,rows:active.slice(0,2).map(v=>({
  id:v.id,time:v.scheduledTime,status:homeVisitDisplayStatus(v.status),
  name:actor.role==='technician'&&v.assignmentStatus==='invited'?'Visita por confirmar':v.patientName||'Domicilio programado'
 }))};
};
// Proyección de lectura para la Mesa. No devuelve dirección, cédula, teléfono ni notas.
window.FleboHomeMesaSnapshot=()=>{
 const actor=verifiedHomeVisitActor();
 if(!actor||!cloudDataVerified||actor.userId!==cloud.user?.id||actor.workspaceId!==cloud.workspaceId||actor.role!==cloud.role)return null;
 const date=today(),closed=new Set(['Finalizado','Cancelado','Rechazado','No realizado','Paciente ausente','Paciente rechazó la toma']);
 return visits.filter(v=>!v.archivedAt&&v.scheduledDate===date&&
  (actor.role!=='technician'||isMyAssignedDomicile(v))).map(v=>{
   const restricted=actor.role==='technician'&&v.assignmentStatus!=='accepted';
   const draft=!closed.has(v.status)&&isMyAssignedDomicile(v)?homeFieldDraft(actor,v.id):null;
   const finished=closed.has(v.status),attention=!!draft||['Pendiente de asignación','Pendiente de aceptación'].includes(v.status);
   const current=homeVisitDisplayStatus(v.status);
   return {id:v.id,title:restricted?'Visita por confirmar':(v.patientName||'Domicilio'),time:v.scheduledTime,
    status:draft?'Cambio local · sin confirmar':current,current,bucket:finished?'done':attention?'review':'todo',
    count:restricted?null:(Array.isArray(v.tests)?v.tests.length:0),urgent:!finished&&priorityDb(v.priority)!=='normal',
    next:restricted?'Revisar invitación':(v.status==='En domicilio'&&isMyAssignedDomicile(v)?'Registrar muestras':'Abrir seguimiento')};
  }).sort((a,b)=>Number(b.urgent)-Number(a.urgent)||String(a.time).localeCompare(String(b.time)));
};
window.FleboHomeMesaOpen=async id=>{
 const row=window.FleboHomeMesaSnapshot()?.find(x=>x.id===id);
 if(!row||!document.getElementById('view-domicilios')?.classList.contains('active'))return;
 const actorKey=homeActorKey(verifiedHomeVisitActor());
 await window.hvSelect(id);
 if(actorKey!==homeActorKey(verifiedHomeVisitActor()))return;
 const live=window.FleboHomeMesaSnapshot()?.find(x=>x.id===id);
 if(live?.next==='Registrar muestras'&&!live.status.includes('sin confirmar'))await openSamplesReview(id);
};
function dbVisit(row){
 const meta=decodeMeta(row.notes),assignment=(row.home_visit_assignments||[]).slice().sort((a,b)=>new Date(b.assigned_at||0)-new Date(a.assigned_at||0))[0]||{},professional=assignment.professionals||{},tests=(row.home_visit_tests||[]).map(t=>{const z=t.catalog_snapshot||{};return{id:t.id,testId:t.service_id||'',serviceId:t.service_id||null,quantity:t.quantity||1,addedById:t.added_by||null,addedAt:t.added_at||null,catalogSnapshot:t.catalog_snapshot||{},name:t.test_name,sample:z.sample||'',vessel:t.vessel||z.vessel||'',colorName:z.colorName||'',fasting:z.fasting||'',conditions:z.conditions||'',instructions:z.instructions||'',volume:z.volume||'',method:z.method||'',color:z.color||'',shape:z.shape||'tube',status:testFromDb[t.status]||'Pendiente',source:t.source==='additional'?'adicional':'original',notes:t.notes||'',addedBy:'Equipo'}}),dt=new Date(row.scheduled_at);
 // formatToParts evita fechas dependientes del navegador (p. ej. 11/15/2026 en lugar de 2026-11-15).
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(dt).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 const scheduledDay=parts.year+'-'+parts.month+'-'+parts.day,scheduledHour=parts.hour+':'+parts.minute;
 return{id:row.id,archivedAt:row.archived_at||null,patientId:row.patient_id||null,latitude:row.latitude,longitude:row.longitude,priority:row.priority||'normal',createdById:row.created_by||null,createdAtDb:row.created_at||null,cloudUpdatedAt:row.updated_at||null,cloudStatus:row.status||null,completedAt:row.completed_at||null,patientName:meta.patientName||'Paciente',document:meta.document||'',phone:row.patient_phone||'',address:row.address,scheduledDate:scheduledDay,scheduledTime:scheduledHour,assignedTo:meta.assignedTo||professional.name||'',assignedPhone:meta.assignedPhone||'',status:(assignment.status==='accepted'&&row.status==='pending_acceptance'?'Aceptado':assignment.status==='rejected'&&row.status==='pending_acceptance'?'Rechazado':statusFromDb[row.status]||'Pendiente de asignación'),reason:row.cancellation_reason||'',tests,documents:(row.home_visit_documents||[]),additionalPatients:(row.home_visit_additional_patients||[]),events:(row.home_visit_events||[]).map(e=>({id:e.id,at:e.occurred_at,by:'Equipo',action:e.event_type,detail:e.description||''})).sort((a,b)=>new Date(b.at)-new Date(a.at)),createdAt:row.created_at,createdBy:'Equipo',assignmentId:assignment.id||null,assignmentStatus:assignment.status||null,assignedProfessionalId:assignment.professional_id||professional.id||null,assignedUserId:assignment.assigned_user_id||meta.assignedUserId||null,autoAssigned:assignment.response_note==='assigned_schedule_future'};
}
async function ensureVisitAssignment(v){
 if(!v||!v.assignedTo||!['admin','clinician','reception'].includes(cloud.role))return;
 const c=cloud.client,w=cloud.workspaceId,u=cloud.user?.id;
 let prof=null;
 if(v.assignedProfessionalId){
  const r=await c.from('professionals').select('id,user_id,name').eq('workspace_id',w).eq('id',v.assignedProfessionalId).eq('active',true).maybeSingle();
  if(r.error)throw r.error;prof=r.data;
 }
 if(!prof){
  const r=await c.from('professionals').select('id,user_id,name').eq('workspace_id',w).eq('name',v.assignedTo).eq('active',true).maybeSingle();
  if(r.error)throw r.error;prof=r.data;
 }
 const dispatchNotice=async assignmentId=>{
  try{
   const notice=await invokeDomicileNotifications({action:'dispatch',assignment_id:assignmentId});
   if(!notice){
    v.notificationStatus='Domicilio guardado y asignado. El aviso quedó pendiente de emitirse; el sistema no canceló la visita.';
    console.warn('[Domicilios] El servidor no devolvió confirmación para emitir la notificación.');
    return;
   }
   if(notice.in_app_saved&&notice.push_status==='sent'){
    v.notificationStatus='Domicilio guardado y asignado. Se envió el aviso al dispositivo del flebotomista.';
   }else if(notice.in_app_saved){
    v.notificationStatus='Domicilio guardado y asignado. El aviso está en el centro de notificaciones; el flebotomista debe activar Push en su dispositivo para recibirlo en la pantalla de bloqueo.';
   }else{
    v.notificationStatus='Domicilio guardado y asignado. La notificación está pendiente de confirmación del servidor.';
   }
  }catch(e){
   v.notificationStatus='Domicilio guardado y asignado. La notificación está pendiente de conexión; no se perdió la visita.';
   console.warn('[Domicilios] Error no bloqueante al notificar:',e?.message||e);
  }
 };
 // El administrador y cualquier miembro activo se asignan con RPC,
 // sin requerir un perfil manual de flebotomista.
 if((v.assignedUserId||prof?.user_id)&&(!v.assignmentId||['rejected','withdrawn'].includes(v.assignmentStatus))){
  const assignedUserId=v.assignedUserId||prof.user_id;
  const result=await c.rpc('assign_home_visit_member',{
   p_home_visit_id:v.id,p_user_id:assignedUserId
  });
  if(result.error)throw result.error;
  if(!result.data)throw new Error('El servidor no confirmó la asignación.');
  // La regla definitiva se aplica en la transacción de la base de datos.
  // La vista se actualiza inmediatamente y luego se reconcilia con la nube.
  const plannedSchedule=isFutureHomeVisitDay(v.scheduledDate);
  v.assignedUserId=assignedUserId;v.assignmentId=result.data;
  v.assignmentStatus=plannedSchedule?'accepted':'invited';
  v.autoAssigned=plannedSchedule;
  if(plannedSchedule)v.status='Aceptado';
  await dispatchNotice(result.data);
  return;
 }
 if(!prof||!prof.user_id){v.notificationStatus='El domicilio quedó guardado, pero el flebotomista no tiene una cuenta activa vinculada para recibir la asignación.';cloudNotice(v.notificationStatus,true);return;}
 const latest=await c.from('home_visit_assignments').select('id,status,professional_id,assigned_user_id').eq('workspace_id',w).eq('home_visit_id',v.id).order('assigned_at',{ascending:false}).limit(1).maybeSingle();
 if(latest.error)throw latest.error;
 const assignment=latest.data||null;
 if(assignment&&assignment.assigned_user_id===prof.user_id&&assignment.professional_id===prof.id){
  v.assignmentId=assignment.id;v.assignmentStatus=assignment.status;v.assignedProfessionalId=prof.id;
  if(assignment.status==='invited'){v.notificationStatus='La invitación está registrada. Verificando entrega al dispositivo…';await dispatchNotice(assignment.id);}
  else if(assignment.status==='rejected')v.notificationStatus='El flebotomista rechazó esta asignación. Selecciona otra persona para continuar.';
  return;
 }
 const assignmentId=makeId();
 const ins=await c.from('home_visit_assignments').insert({id:assignmentId,workspace_id:w,home_visit_id:v.id,professional_id:prof.id,assigned_user_id:prof.user_id,status:'invited',created_by:u});
 if(ins.error){
  if(ins.error.code==='23505'){
   const concurrent=await c.from('home_visit_assignments').select('id,status,professional_id,assigned_user_id').eq('workspace_id',w).eq('home_visit_id',v.id).order('assigned_at',{ascending:false}).limit(1).maybeSingle();
   if(concurrent.error)throw concurrent.error;
   if(concurrent.data&&concurrent.data.assigned_user_id===prof.user_id&&concurrent.data.professional_id===prof.id){
    v.assignmentId=concurrent.data.id;v.assignmentStatus=concurrent.data.status;v.assignedProfessionalId=prof.id;
    if(concurrent.data.status==='invited')await dispatchNotice(concurrent.data.id);
    return;
   }
   throw new Error('Este domicilio ya tiene una asignación activa. Actualiza la agenda antes de asignarlo nuevamente.');
  }
  throw ins.error;
 }
 v.assignmentId=assignmentId;v.assignmentStatus='invited';v.assignedProfessionalId=prof.id;v.assignedTo=prof.name||v.assignedTo;
 await dispatchNotice(assignmentId);
}
function serviceFields(item){const f=item.fields&&typeof item.fields==='object'?item.fields:{};return{sample:item.sample||f.sample||'',vessel:item.vessel||f.vessel||'',colorName:item.colorName||f.colorName||'',fasting:item.fasting||f.fasting||'',conditions:item.conditions||f.conditions||'',instructions:item.instructions||f.instructions||'',volume:item.volume||f.volume||'',method:item.method||f.method||'',color:item.color||f.color||'',shape:item.shape||f.shape||''}}
// Keep this key aligned with services_workspace_code_or_name_uidx. A non-blank
// code is the identity even if the display name differs. Without a code the
// database uses the name. The index also reserves keys of inactive rows.
function serviceCatalogKey(row){
 const trim=value=>String(value??'').replace(/^ +| +$/g,'');
 const compact=value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
 const name=trim(row.name),code=trim(row.code);
 return !name?null:code?'code:'+compact(code):'name:'+compact(name);
}
function serviceCatalogKeyConflict(error){
 return error?.code==='23505'&&[error.constraint,error.message,error.details]
  .some(value=>String(value||'').includes('services_workspace_code_or_name_uidx'));
}
async function loadServiceCatalog(){
 if(!cloud.client||!cloud.workspaceId)return false;
 if(catalogLoading){catalogRefreshPending=true;return false;}
 catalogLoading=true;
 try{
  const client=cloud.client,workspaceId=cloud.workspaceId;
  let fullySynced=true;
  const selectColumns='id,catalog_source_id,code,name,category,description,fields,active';
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').replace(/[^a-z0-9]/g,'');
  if(cloud.role==='admin'){
   let existingRows=await fetchAllPages(client.from('services').select(selectColumns).eq('workspace_id',workspaceId).order('name').order('id'));
   if(cloud.client!==client||cloud.workspaceId!==workspaceId||cloud.role!=='admin')return false;
   const reserved=new Map();
   for(const row of existingRows){const key=serviceCatalogKey(row);if(key!==null)reserved.set(key,String(row.id));}
   // Conserva el servicio canónico y sus referencias. El catálogo local no
   // puede reclamar un código ocupado por otro servicio ni reactivar uno archivado.
   // El catálogo del administrador es la fuente maestra. Los elementos archivados se sincronizan como inactivos de forma explícita.
   const masterCatalog=localCatalog().filter(x=>x&&x.id&&x.name);
   const uniqueMasterCatalog=Array.from(new Map(masterCatalog.map(x=>[String(x.id),x])).values());
   const claimedServices=new Set(),unlinkedServices=new Set(),pendingUpdates=[];
   const matchesMaster=(row,item)=>{
    const sourceId=String(item.id),code=normalize(item.code||item.codigo||''),name=normalize(item.name);
    if(row.catalog_source_id)return String(row.catalog_source_id)===sourceId;
    if(row.active===false&&item.active!==false)return false;
    return serviceCatalogKey(row)===serviceCatalogKey({code:item.code||item.codigo,name:item.name})
     &&(code?normalize(row.code)===code&&normalize(row.name)===name:normalize(row.name)===name);
   };
   for(const item of uniqueMasterCatalog){
    const matched=existingRows.find(x=>!claimedServices.has(x.id)&&String(x.catalog_source_id||'')===String(item.id))||existingRows.find(x=>!claimedServices.has(x.id)&&!x.catalog_source_id&&matchesMaster(x,item)),fields=serviceFields(item);
    if(matched){claimedServices.add(matched.id);if(!matched.catalog_source_id)unlinkedServices.add(matched.id);}
    const payload={
     catalog_source_id:String(item.id),
     code:item.code||item.codigo||(matched&&matched.code)||null,
     name:String(item.name),
     category:item.category||(matched&&matched.category)||null,
     description:item.description||item.desc||(matched&&matched.description)||null,
     fields,
     active:item.active!==false
    };
    const key=serviceCatalogKey(payload);
    const owner=key===null?null:reserved.get(key);
    if(owner&&(!matched||owner!==String(matched.id))){fullySynced=false;continue;}
    if(matched){
     // Do not assume this write will succeed: leave the old key reserved too.
     if(key!==null)reserved.set(key,String(matched.id));
     const changed=String(matched.name||'')!==payload.name
      ||String(matched.catalog_source_id||'')!==payload.catalog_source_id
      ||String(matched.code||'')!==String(payload.code||'')
      ||String(matched.category||'')!==String(payload.category||'')
      ||String(matched.description||'')!==String(payload.description||'')
      ||matched.active!==payload.active
      ||Object.keys(fields).some(k=>(matched.fields?.[k]||'')!==fields[k]);
     if(changed)pendingUpdates.push({id:matched.id,payload});
     continue;
    }
    // No crear servicios desde elementos archivados.
    if(!payload.active)continue;
    if(cloud.client!==client||cloud.workspaceId!==workspaceId||cloud.role!=='admin')return false;
    const row={id:crypto.randomUUID(),workspace_id:workspaceId,...payload,price:Number(item.price)||0};
    const saved=await client.from('services').insert(row).select(selectColumns).maybeSingle();
    if(saved.error){
     if(saved.error.code==='23505'){
      if(serviceCatalogKeyConflict(saved.error)){
       fullySynced=false;
       // Another device owns the key now. Read its canonical active row
       // with the regular select below; don't reassign or edit it here.
       if(key!==null)reserved.set(key,String(row.id));
       continue;
      }
      const existing=await client.from('services').select(selectColumns).eq('workspace_id',workspaceId).eq('catalog_source_id',String(item.id)).maybeSingle();
      if(existing.error)throw existing.error;
      if(!existing.data)throw saved.error;
      if(!existingRows.some(x=>x.id===existing.data.id))existingRows.push(existing.data);
      claimedServices.add(existing.data.id);
      const concurrentKey=serviceCatalogKey(existing.data);
      if(concurrentKey!==null)reserved.set(concurrentKey,String(existing.data.id));
      continue;
     }
     throw saved.error;
    }
    if(saved.data){existingRows.push(saved.data);if(key!==null)reserved.set(key,String(saved.data.id));}
   }
   // Los catálogos grandes pueden requerir cientos de cambios de recipientes.
   // Actualizarlos de uno en uno bloqueaba la sincronización durante minutos.
   // Se limita la concurrencia sin usar claves privilegiadas ni sobrescribir
   // precios, auditorías o campos no incluidos en la actualización.
   if(pendingUpdates.length){
    let cursor=0,firstError=null;
    const worker=async()=>{
     while(!firstError&&cursor<pendingUpdates.length){
      const item=pendingUpdates[cursor++];
      try{
       if(cloud.client!==client||cloud.workspaceId!==workspaceId||cloud.role!=='admin')return;
       let update=client.from('services').update(item.payload)
        .eq('workspace_id',workspaceId).eq('id',item.id);
       update=unlinkedServices.has(item.id)?update.is('catalog_source_id',null):update.eq('catalog_source_id',item.payload.catalog_source_id);
       const result=await update.select(selectColumns).maybeSingle();
       if(serviceCatalogKeyConflict(result.error)){fullySynced=false;continue;}
       if(result.error)throw result.error;
       if(!result.data)fullySynced=false;
      }catch(error){firstError=error;}
     }
    };
    await Promise.all(Array.from({length:Math.min(6,pendingUpdates.length)},()=>worker()));
    if(firstError)throw firstError;
   }
  }
  if(cloud.client!==client||cloud.workspaceId!==workspaceId)return false;
  const activeRows=await fetchAllPages(client.from('services').select(selectColumns).eq('workspace_id',workspaceId).eq('active',true).order('name').order('id'));
  if(cloud.client!==client||cloud.workspaceId!==workspaceId)return false;
  remoteCatalog=activeRows.filter(x=>asUuid(x.id)).map(x=>{
   const f=x.fields&&typeof x.fields==='object'?x.fields:{};
   return{id:x.id,sourceCatalogId:x.catalog_source_id||null,code:x.code||'',abbreviations:f.abbreviations||f.siglas||'',aliases:f.aliases||f.sinonimos||'',name:x.name,sample:f.sample||'',vessel:f.vessel||'',colorName:f.vessel?f.colorName||'':'',fasting:f.fasting||'',conditions:f.conditions||'',instructions:f.instructions||'',volume:f.volume||'',method:f.method||'',color:f.vessel?f.color||'':'',shape:f.vessel?f.shape||'':'',category:x.category||'',description:x.description||''};
  });
  if($('hvTestsSearch'))drawTestPicker('hvTests',$('hvTestsSearch').value||'');
  if($('hvMoreTestsSearch'))drawTestPicker('hvMoreTests',$('hvMoreTestsSearch').value||'');
  const extraSearch=$('hvExtraTestsSearch');
  if(extraSearch)drawTestPicker('hvExtraTests',extraSearch.value,document.activeElement===extraSearch);
  return fullySynced;
 }catch(e){
  console.error('[Domicilios] Catálogo compartido:',e);
  cloudNotice('No se pudo cargar el catálogo central de pruebas: '+(e.message||'Error desconocido'),true);
  return false;
 }finally{
  catalogLoading=false;
  // Reintentar una vez si una edición del catálogo se confirmó mientras otra
  // sincronización estaba ocupada. Evita que Domicilios quede desactualizado.
  if(catalogRefreshPending){
   catalogRefreshPending=false;
   setTimeout(()=>{void loadServiceCatalog()},0);
  }
 }
}
// La importación desde Catálogo reutiliza el mismo catálogo de servicios,
// con UUID reales, sin generar identidades incompatibles con home_visit_tests.
window.FleboHomeCatalogRefresh=async function(){
 if(!cloud.ready||cloud.role!=='admin')return false;
 return loadServiceCatalog();
};
function isMyAssignedDomicile(v){
 return !!(v&&cloud.user?.id&&v.assignedUserId===cloud.user.id
  &&['invited','accepted'].includes(v.assignmentStatus));
}
function canCacheHomeVisitSnapshot(){return cloud.role==='admin'||!!(window.fleboCan&&window.fleboCan('domicilios','view')&&window.fleboCan('domicilios','manage'))}
function restoreHomeVisitCache(){
 if(!canCacheHomeVisitSnapshot()||!cloud.user?.id)return false;
 try{
  const cached=JSON.parse(localStorage.getItem(KEY)||'null');
  if(cached?.agendaVersion!==2||cached.workspaceId!==cloud.workspaceId||cached.userId!==cloud.user.id||cached.role!==cloud.role||!Array.isArray(cached.visits)||!Number.isFinite(Number(cached.cursor)))return false;
  if(Date.now()-Number(cached.cachedAt||0)>5*60*1000)return false;
  visits=cached.visits.map(v=>({...v,scheduledDate:canonicalHomeVisitDate(v.scheduledDate),scheduledTime:canonicalHomeVisitTime(v.scheduledTime)}));homeVisitSyncCursor=Number(cached.cursor);homeVisitCacheActive=true;
  if($('hvRows'))render();
  return true;
 }catch(error){console.warn('[Domicilios] No se pudo restaurar la caché de agenda:',error);return false;}
}
function saveHomeVisitCache(){
 if(!canCacheHomeVisitSnapshot()||!cloud.user?.id||homeVisitSyncCursor===null){if(homeVisitCacheActive){try{localStorage.removeItem(KEY)}catch(_){}homeVisitCacheActive=false;}return;}
 try{localStorage.setItem(KEY,JSON.stringify({agendaVersion:2,workspaceId:cloud.workspaceId,userId:cloud.user.id,role:cloud.role,cursor:homeVisitSyncCursor,cachedAt:Date.now(),visits}));homeVisitCacheActive=true;}
 catch(error){console.warn('[Domicilios] No se pudo actualizar la caché de agenda:',error);}
}
async function latestHomeVisitPrunedFloor(){
 const result=await cloud.client.from('sync_change_log_retention').select('pruned_through_seq').eq('workspace_id',cloud.workspaceId).eq('entity','domiciles').maybeSingle();
 if(result.error)throw result.error;
 return result.data?Number(result.data.pruned_through_seq)||0:0;
}
async function latestHomeVisitSyncCursor(){
 const [result,floor]=await Promise.all([
  cloud.client.from('sync_change_log').select('seq').eq('workspace_id',cloud.workspaceId).eq('entity','domiciles').order('seq',{ascending:false}).limit(1).maybeSingle(),
  latestHomeVisitPrunedFloor()
 ]);
 if(result.error)throw result.error;
 return Math.max(result.data?Number(result.data.seq)||0:0,floor);
}
async function ensureHomeVisitCursorFresh(){
 if(homeVisitSyncCursor===null)return true;
 const floor=await latestHomeVisitPrunedFloor();
 if(Number(homeVisitSyncCursor)>=floor)return true;
 // El cursor caducado exige lectura completa, pero los datos verificados
 // permanecen visibles hasta confirmar una instantánea nueva.
 homeVisitSyncCursor=null;homeVisitCacheActive=false;
 try{localStorage.removeItem(KEY)}catch(_){}
 return false;
}
// Vista inicial de solo lectura. Nunca modifica visitas, cursores ni permisos.
let homeTodayPreviewRequest=null,homeTodayPreviewScope='',homeTodayPreviewRows=[],homeTodayPreviewDone=false;
function verifiedHomeVisitActor(){
 const auth=window.FleboAuth;
 if(auth?.accessVerified!==true||!auth.user?.id||auth.membership?.active!==true||!auth.membership.workspace_id
  ||typeof window.fleboCan!=='function'||!window.fleboCan('domicilios','view'))return null;
 return {userId:auth.user.id,workspaceId:auth.membership.workspace_id,role:auth.membership.role};
}
function homeActorKey(a){return a?JSON.stringify([a.workspaceId,a.userId,a.role]):''}
function homeTodayBounds(date){
 const iso=canonicalHomeVisitDate(date),start=new Date(iso+'T00:00:00-05:00');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||!Number.isFinite(start.getTime()))return null;
 return [start.toISOString(),new Date(start.getTime()+86400000).toISOString()];
}
function paintHomeTodayPreview(){
 const startup=!document.body.classList.contains('flebo-cloud-ready');
 const agenda=$('hvAgendaPanel');
 const parent=startup?document.body:(activeTab==='agenda'&&$('view-domicilios')?.classList.contains('active')?agenda:null);
 const actor=verifiedHomeVisitActor(),scope=homeActorKey(actor)+'|'+today();
 let panel=$('hvTodayPriority');
 if(!parent||!actor||!homeTodayPreviewRows.length||scope!==homeTodayPreviewScope||(!startup&&cloudDataVerified)){
  panel?.remove();return;
 }
 if(!panel){panel=document.createElement('aside');panel.id='hvTodayPriority';panel.setAttribute('aria-label','Vista previa de domicilios de hoy');}
 panel.classList.toggle('hv-today-startup',startup);
 // Nombres solo para filas devueltas por la consulta autorizada. Nunca se guardan en otra copia.
 const key=scope+'|'+(startup?'startup':'agenda');
 if(panel.dataset.previewKey!==key){panel.dataset.previewKey=key;
 panel.innerHTML='<h2>Domicilios de hoy</h2><p>Vista previa · La agenda completa se está actualizando.</p>'
  +homeTodayPreviewRows.map(row=>'<div class="hv-today-preview-row"><strong>'+esc(row.time)+'</strong><span>'+esc(row.name)+'</span><small>'+esc(row.status)+'</small></div>').join('');}
 if(panel.parentNode!==parent)parent.prepend(panel);
}
function refreshHomeTodayPreview(){
 const actor=verifiedHomeVisitActor();
 const bounds=homeTodayBounds(today()),scope=homeActorKey(actor)+'|'+today(),client=window.FleboAuth?.client;
 if(!actor||!bounds||!client){homeTodayPreviewScope='';homeTodayPreviewRows=[];$('hvTodayPriority')?.remove();return}
 if(homeTodayPreviewScope===scope&&(homeTodayPreviewRequest||homeTodayPreviewDone))return;
 if(cloudDataVerified&&cloud.workspaceId===actor.workspaceId&&cloud.user?.id===actor.userId)return;
 homeTodayPreviewScope=scope;homeTodayPreviewRows=[];homeTodayPreviewDone=false;
 const started=performance.now();
 const req=(async()=>{
  const result=await client.from('home_visits').select('id,scheduled_at,status,notes')
   .eq('workspace_id',actor.workspaceId).is('archived_at',null)
   .in('status',['pending_assignment','pending_acceptance','accepted','en_route','at_home','samples_taken','rescheduled'])
   .gte('scheduled_at',bounds[0]).lt('scheduled_at',bounds[1]).order('scheduled_at').order('id').limit(6);
  if(result.error)throw result.error;
  if(homeTodayPreviewScope!==scope||homeActorKey(verifiedHomeVisitActor())+'|'+today()!==scope)return;
  const fmt=new Intl.DateTimeFormat('es-PA',{timeZone:'America/Panama',hour:'2-digit',minute:'2-digit'});
  homeTodayPreviewRows=(result.data||[]).filter(r=>asUuid(r.id)&&Date.parse(r.scheduled_at)>=Date.parse(bounds[0])&&Date.parse(r.scheduled_at)<Date.parse(bounds[1])).map(row=>({
   time:fmt.format(new Date(row.scheduled_at)),name:actor.role==='technician'&&['pending_assignment','pending_acceptance'].includes(row.status)?'Visita por confirmar':decodeMeta(row.notes).patientName||'Domicilio programado',status:homeVisitDisplayStatus(statusFromDb[row.status]||'Programado')
  }));
  homeTodayPreviewDone=true;
  window.FleboEngine?.record('domicilios.first-today-preview',performance.now()-started,true);
  paintHomeTodayPreview();
 })().catch(error=>{if(homeTodayPreviewScope===scope)homeTodayPreviewScope='';console.warn('[Domicilios] Vista inicial no disponible; continúa la carga normal.',error?.message||error)});
 homeTodayPreviewRequest=req;
 void req.finally(()=>{if(homeTodayPreviewRequest===req)homeTodayPreviewRequest=null});
}
async function fetchHomeVisitRows(ids){
 const select='*,home_visit_tests(*),home_visit_events(*),home_visit_documents(*),home_visit_additional_patients(*),home_visit_assignments(*,professionals(id,name,user_id))';
 const rows=[];
 if(!ids)return fetchAllPages(cloud.client.from('home_visits').select(select).eq('workspace_id',cloud.workspaceId).is('archived_at',null).order('scheduled_at',{ascending:true}).order('id',{ascending:true}));
 for(let i=0;i<ids.length;i+=200){
  const page=await fetchAllPages(cloud.client.from('home_visits').select(select).eq('workspace_id',cloud.workspaceId).in('id',ids.slice(i,i+200)).is('archived_at',null).order('scheduled_at',{ascending:true}).order('id',{ascending:true}));
  rows.push(...page);
 }
 return rows;
}
async function fetchInvitationPreviewRows(){
 if(cloud.role!=='technician')return [];
 const response=await cloud.client.rpc('list_home_visit_invitation_previews',{p_workspace_id:cloud.workspaceId});
 if(response.error)throw response.error;
 // La respuesta del servidor es una lista blanca: NO incluye paciente,
 // teléfono, dirección, pruebas, coordenadas ni notas de la visita.
 return (response.data||[]).map(x=>({
  id:x.visit_id,workspace_id:x.workspace_id,scheduled_at:x.scheduled_at,
  priority:x.priority,status:'pending_acceptance',
  patient_id:null,patient_phone:null,address:'',latitude:null,longitude:null,notes:null,
  home_visit_assignments:[{
   id:x.assignment_id,professional_id:x.professional_id||null,
   assigned_user_id:x.assigned_user_id,status:'invited',assigned_at:x.assigned_at
  }],
  home_visit_tests:[],home_visit_events:[],home_visit_documents:[],
  home_visit_additional_patients:[]
 }));
}
async function loadCloudVisits(options={}){
 const forceFull=options.forceFull===true;
 if(forceFull){homeVisitSyncCursor=null;homeVisitCacheActive=false;}
 if(homeVisitCacheActive&&!canCacheHomeVisitSnapshot()){homeVisitCacheActive=false;homeVisitSyncCursor=null;visits=[];try{localStorage.removeItem(KEY)}catch(_){}}
 if(homeVisitSyncCursor===null&&!forceFull)restoreHomeVisitCache();
 if(homeVisitSyncCursor!==null)await ensureHomeVisitCursorFresh();
 const fullSnapshot=homeVisitSyncCursor===null;
 const cursorBefore=fullSnapshot?await latestHomeVisitSyncCursor():homeVisitSyncCursor;
 const changes=fullSnapshot?[]:await fetchAllPages(cloud.client.from('sync_change_log').select('seq,record_id,operation').eq('workspace_id',cloud.workspaceId).eq('entity','domiciles').gt('seq',homeVisitSyncCursor).order('seq',{ascending:true}));
 const invitationRows=await fetchInvitationPreviewRows();
 const requestedVisit=asUuid(new URLSearchParams(location.search).get('visit'));
 const previewRole=cloud.role==='technician';
 const currentInvitations=visits.filter(v=>v.assignmentStatus==='invited').map(v=>String(v.id)).sort().join('|');
 const nextInvitations=invitationRows.map(v=>String(v.id)).sort().join('|');
 if(!fullSnapshot&&!changes.length&&!requestedVisit&&(!previewRole||currentInvitations===nextInvitations)){
  cloudDataVerified=true;paintHomeTodayPreview();saveHomeVisitCache();return false;
 }
 const changedIds=Array.from(new Set(changes.map(x=>String(x.record_id))));
 if(requestedVisit&&!changedIds.includes(requestedVisit))changedIds.push(requestedVisit);
 const data=await fetchHomeVisitRows(fullSnapshot?null:changedIds);
 const detailedIds=new Set(data.map(v=>String(v.id)));
 const pendingMapped=invitationRows.filter(row=>!detailedIds.has(String(row.id))).map(dbVisit);
 const mapped=data.map(dbVisit).concat(pendingMapped);
 if(fullSnapshot){
  visits=mapped;
  persistedEventIds.clear();
 }else{
  const changedSet=new Set(changedIds);
  // El cambio de una invitación o su rechazo debe eliminar información anterior
  // del dispositivo sin conservar datos que ya no son visibles por RLS.
  if(previewRole){
   for(const v of visits)if(v.assignmentStatus==='invited')changedSet.add(String(v.id));
  }
  for(const v of pendingMapped)changedSet.add(String(v.id));
  visits=visits.filter(v=>!changedSet.has(String(v.id))).concat(mapped);
 }
 if(cloud.role==='technician')visits=visits.filter(v=>v.assignedUserId===cloud.user?.id);
 visits.sort((a,b)=>String(a.scheduledDate+a.scheduledTime).localeCompare(String(b.scheduledDate+b.scheduledTime)));
 for(const v of (fullSnapshot?visits:mapped)){
  (v.events||[]).forEach(e=>persistedEventIds.add(e.id));
  if(!v.assignmentId&&v.status==='Pendiente de aceptación'&&v.assignedTo){
   try{await ensureVisitAssignment(v)}
   catch(e){cloudNotice('No se pudo completar la asignación de '+v.assignedTo+': '+(e.message||'error desconocido'),true);}
  }
 }
 if(requestedVisit&&new URLSearchParams(location.search).get('visit')===requestedVisit){
  const target=visits.find(v=>v.id===requestedVisit);
  const url=new URL(location.href);
  url.searchParams.delete('visit');
  history.replaceState(history.state,'',url);
  if(target){
   selected=target.id;activeTab='agenda';detailOpen=true;
   referenceQuickStatus='';dismissedInvitationId='';
  }else{
   say('No se encontró este domicilio entre los disponibles para tu cuenta.');
  }
 }
 if(!visits.some(v=>v.id===selected))selected='';
 cloudDataVerified=true;paintHomeTodayPreview();
 if($('hvRows')){
  render();
  if(requestedVisit){setTimeout(()=>document.getElementById('hvDetail')?.scrollIntoView({behavior:'smooth',block:'start'}),120)}
 }
 if(fullSnapshot){
  homeVisitSyncCursor=cursorBefore;
  saveHomeVisitCache();
  // Recupera las modificaciones que pudieron ocurrir mientras se cargaba la instantánea.
  return await loadCloudVisits();
 }
 if(changes.length)homeVisitSyncCursor=Number(changes[changes.length-1].seq);
 saveHomeVisitCache();
 return true;
}
async function persistVisit(v,options={}){
 const c=cloud.client,w=cloud.workspaceId,u=cloud.user.id;
 const technician=cloud.role==='technician'||isMyAssignedDomicile(v);
 const staffReassignment=!technician&&!!v.assignmentId&&v.assignmentStatus==='rejected';
 const technicianResponse=technician&&v.assignmentId&&['Aceptado','Rechazado'].includes(v.status)&&v.assignmentStatus!=='accepted'&&v.assignmentStatus!=='rejected';
 const notes=JSON.stringify({flebo_meta:true,patientName:v.patientName,document:v.document||'',assignedTo:v.assignedTo||'',assignedUserId:v.assignedUserId||null,assignedPhone:v.assignedPhone||''});
 let dbStatus=statusToDb[v.status]||'pending_assignment';
 if(technicianResponse)dbStatus='pending_acceptance';
 const scheduleDate=canonicalHomeVisitDate(v.scheduledDate),scheduleTime=canonicalHomeVisitTime(v.scheduledTime);
 const scheduledStamp=new Date(scheduleDate+'T'+scheduleTime+':00-05:00');
 if(!Number.isFinite(scheduledStamp.getTime()))throw new Error('La fecha de la visita no pudo interpretarse. Actualiza la agenda; el domicilio sigue guardado.');
 const row={id:v.id,workspace_id:w,patient_id:asUuid(v.patientId),scheduled_at:scheduledStamp.toISOString(),address:v.address,latitude:v.latitude??null,longitude:v.longitude??null,patient_phone:v.phone||null,status:dbStatus,priority:priorityDb(v.priority),notes,cancellation_reason:v.reason||null,created_by:v.createdById||u,created_at:v.createdAtDb||v.createdAt||new Date().toISOString(),completed_at:v.completedAt||null};
 /* Los técnicos actualizan el registro existente; nunca usan UPSERT/INSERT en home_visits. */
 /* La aceptación/rechazo se confirma primero en la asignación. En ese paso NO se toca home_visits:
    el trigger de seguridad solo permite editar la visita después de que la asignación esté accepted. */
 if(v.status==='Cancelado'&&cloud.role!=='technician'){
  const cancelled=await c.rpc('cancel_home_visit',{p_home_visit_id:v.id,p_reason:v.reason||''});
  if(cancelled.error)throw cancelled.error;
  try{
   const notice=await invokeDomicileNotifications({action:'cancelled',visit_id:v.id,reason:v.reason||''});
   if(!notice?.ok)cloudNotice('El domicilio se canceló, pero no se confirmó el aviso a los responsables. Revisa el centro de notificaciones.',true);
   else if(notice.notified===0)cloudNotice('El domicilio se canceló. No había otros responsables vinculados para notificar.',false);
   else cloudNotice('Domicilio cancelado. Aviso registrado para '+notice.notified+' responsable(s); Push enviado a '+(notice.push_sent||0)+' dispositivo(s).',false);
  }catch(noticeError){console.error('[Domicilios] La cancelación se guardó, pero falló el aviso:',noticeError);cloudNotice('El domicilio se canceló, pero falló el aviso a los responsables. Revisa el centro de notificaciones.',true)}
  await loadCloudVisits();
  return;
 }
 if(technicianResponse){
  const response=await c.from('home_visit_assignments').update({status:v.status==='Aceptado'?'accepted':'rejected',responded_at:new Date().toISOString(),response_note:v.reason||null}).eq('id',v.assignmentId).eq('workspace_id',w).eq('assigned_user_id',u).eq('status','invited').select('id,status').maybeSingle();
  if(response.error)throw response.error;
  if(!response.data)throw new Error('No se confirmó la respuesta. Esta invitación ya fue respondida o no pertenece a tu cuenta.');
  v.assignmentStatus=response.data.status;
  if(technicianResponse){
   if(response.data.status==='accepted'){
    v.status='Aceptado';
    const acceptanceEvent=(v.events||[])[0];
    if(acceptanceEvent){
     const eventId=asUuid(acceptanceEvent.id)||crypto.randomUUID();
     try{
      const eventResult=await c.from('home_visit_events').insert({id:eventId,workspace_id:w,home_visit_id:v.id,event_type:'Domicilio aceptado',from_status:'pending_acceptance',to_status:'accepted',description:'El flebotomista confirmó que realizará el domicilio.',actor_user_id:u,metadata:{by:actor()}});
      if(eventResult.error)console.warn('[Domicilios] La aceptación se guardó, pero no se pudo registrar el evento:',eventResult.error.message||eventResult.error);else persistedEventIds.add(eventId);
     }catch(eventError){console.warn('[Domicilios] La aceptación se guardó; falló el registro secundario del evento:',eventError?.message||eventError)}
    }
   }
   // Una invitación rechazada queda registrada en home_visit_assignments.
   // No debe intentar insertar un evento de aceptación para una asignación rechazada.
   // La asignación ahora permite o impide leer la fila clínica completa.
   // Rehacer la fotografía tras responder, sin depender del outbox.
   homeVisitSyncCursor=null;
   try{await loadCloudVisits()}catch(refreshError){console.warn('[Domicilios] La respuesta quedó guardada; no se pudo refrescar la agenda:',refreshError?.message||refreshError)}
   return;
  }
 }
 let remoteVisitStatus=null;
 if(options.testsFirst||options.reopen){
  const before=await c.from('home_visits').select('status').eq('id',v.id).eq('workspace_id',w).maybeSingle();
  if(before.error)throw before.error;if(!before.data)throw new Error('No se encontró el domicilio asignado en la nube.');
  remoteVisitStatus=before.data.status;
  const allowed=options.reopen&&dbStatus==='at_home'?['completed','at_home']:dbStatus==='samples_taken'?['at_home','samples_taken']:dbStatus==='completed'?['samples_taken','completed']:[dbStatus];
  if(!allowed.includes(remoteVisitStatus))throw new Error('El estado del domicilio cambió en la nube. Actualiza la agenda antes de continuar.');
 }
 const writeVisit=async()=>{
 if(technician&&options.expectedFieldStatus){
  const nextStatus=statusToDb[v.status],expected=v.cloudStatus||statusToDb[options.expectedFieldStatus];
  const accepted=expected==='accepted'||(expected==='pending_acceptance'&&v.assignmentStatus==='accepted');
  if(!((accepted&&nextStatus==='en_route')||(expected==='en_route'&&nextStatus==='at_home')))throw new Error('El cambio no coincide con el paso de campo esperado.');
  let patch=c.from('home_visits').update({status:nextStatus}).eq('id',v.id).eq('workspace_id',w).eq('status',expected).is('archived_at',null);
  if(v.cloudUpdatedAt)patch=patch.eq('updated_at',v.cloudUpdatedAt);
  const changed=await patch.select('id,status,updated_at').maybeSingle();
  if(changed.error)throw changed.error;
  if(changed.data?.status!==nextStatus){const conflict=new Error('El domicilio cambió en otro dispositivo o ya no está asignado a tu cuenta. Actualiza la agenda antes de volver a intentar.');conflict.code='TALCSYS_VISIT_CONFLICT';throw conflict;}
  v.cloudStatus=changed.data.status;v.cloudUpdatedAt=changed.data.updated_at||null;
  return;
 }
const saved=(technicianResponse||staffReassignment)?{data:{id:v.id},error:null}:technician?await ((options.testsFirst||options.reopen)?c.from('home_visits').update({status:dbStatus,...(options.reopen?{completed_at:null}:dbStatus==='completed'?{completed_at:v.completedAt}: {})}).eq('id',v.id).eq('workspace_id',w).eq('status',remoteVisitStatus).select('id,status').maybeSingle():c.from('home_visits').update(row).eq('id',v.id).eq('workspace_id',w).select('id').maybeSingle()):await c.from('home_visits').upsert(row,{onConflict:'id'});
 if(saved.error)throw saved.error;
 if(technician&&!saved.data)throw new Error('No se pudo actualizar el domicilio. Verifica que siga asignado a tu cuenta y que tengas permiso para este paso.');
 if(options.testsFirst||options.reopen){const verified=await c.from('home_visits').select('status').eq('id',v.id).eq('workspace_id',w).maybeSingle();if(verified.error)throw verified.error;if(verified.data?.status!==dbStatus)throw new Error('El servidor no confirmó el nuevo estado del domicilio.');}
 };
 if(!options.testsFirst)await writeVisit();
 // Los cambios puros de estado NO reenvían todas las pruebas. Sus estados
 // y catálogo solo se guardan al editar pruebas o confirmar «Muestras tomadas».
 if(!technicianResponse&&!staffReassignment&&!options.skipTests){
  const testRows=[];
  for(const t of (v.tests||[])){
   const normalizedTestId=asUuid(t.id)||crypto.randomUUID();t.id=normalizedTestId;
   let serviceId=asUuid(t.serviceId||t.testId)||null;
   if(t.source==='adicional'){
    let service=null;
    if(serviceId){const match=await c.from('services').select('id,name').eq('workspace_id',w).eq('id',serviceId).eq('active',true).maybeSingle();if(match.error)throw match.error;service=match.data;}
    if(!service){
     const byName=await c.from('services').select('id,name').eq('workspace_id',w).eq('name',t.name).eq('active',true).limit(1).maybeSingle();
     if(byName.error)throw byName.error;
     service=byName.data;
    }
    serviceId=asUuid(service?.id)||null;
    if(!serviceId)throw new Error('La prueba adicional '+t.name+' no existe activa en el catálogo maestro. Selecciona una prueba de la lista de coincidencias.');
   }
   testRows.push({id:t.id,workspace_id:w,home_visit_id:v.id,service_id:serviceId,test_name:t.name,vessel:t.vessel||null,quantity:t.quantity||1,status:testToDb[t.status]||'pending',source:t.source==='adicional'?'additional':'original',notes:t.notes||null,added_by:asUuid(t.addedById)||u,added_at:t.addedAt||undefined,catalog_snapshot:t.catalogSnapshot||serviceFields(t)});
  }
  if(testRows.length){if(technician){let previousTests=new Map();if(options.testsFirst){const beforeTests=await c.from('home_visit_tests').select('id,status,notes').eq('workspace_id',w).eq('home_visit_id',v.id);if(beforeTests.error)throw beforeTests.error;previousTests=new Map((beforeTests.data||[]).map(t=>[t.id,t]));}for(const tr of testRows){const previous=previousTests.get(tr.id);if(previous&&previous.status===tr.status&&(previous.notes||'')===(tr.notes||''))continue;const upd=await c.from('home_visit_tests').update({status:tr.status,notes:tr.notes}).eq('id',tr.id).eq('workspace_id',w).eq('home_visit_id',v.id).select('id').maybeSingle();if(upd.error)throw upd.error;if(!upd.data&&tr.source==='additional'){const ins=await c.from('home_visit_tests').insert(tr);if(ins.error)throw ins.error}else if(!upd.data)throw new Error('No se pudo actualizar la prueba '+tr.test_name+'.')}}else{const tr=await c.from('home_visit_tests').upsert(testRows,{onConflict:'id'});if(tr.error)throw tr.error}}
 }
 if(options.testsFirst){
 const check=await c.from('home_visit_tests').select('id,status,notes').eq('workspace_id',w).eq('home_visit_id',v.id);
 if(check.error)throw check.error;
 const remote=new Map((check.data||[]).map(t=>[t.id,t]));
 if((v.tests||[]).some(t=>!remote.has(t.id)||remote.get(t.id).status!==(testToDb[t.status]||'pending')||(remote.get(t.id).notes||'')!==(t.notes||'')))throw new Error('No se pudo verificar el guardado de todas las pruebas. Reintenta sin cerrar la revisión.');
 // Los resultados pendientes son válidos; se conserva la verificación exacta del guardado anterior.
 await writeVisit();
 }
 const eventRows=(staffReassignment?[]:(v.events||[])).filter(e=>e.id&&!persistedEventIds.has(e.id)).map(e=>{
  const transition=(e.detail||'').match(/([^→]+)→\s*([^·]+)/);
  const eventId=asUuid(e.id)||crypto.randomUUID();e.id=eventId;
  return{id:eventId,workspace_id:w,home_visit_id:v.id,event_type:e.action||'Actualización',from_status:transition?.[1]?.trim()||null,to_status:transition?.[2]?.trim()||null,description:e.detail||null,actor_user_id:u,metadata:{by:e.by||''}};
 });
 if(eventRows.length){
  // La agenda puede refrescarse mientras se guarda. Nunca reinsertar eventos ya persistidos.
  const readExisting=async()=>{const result=await c.from('home_visit_events').select('id').eq('workspace_id',w).eq('home_visit_id',v.id).in('id',eventRows.map(e=>e.id));if(result.error)throw result.error;return new Set((result.data||[]).map(e=>e.id))};
  let existing=await readExisting();let remaining=eventRows.filter(e=>!existing.has(e.id));
  if(remaining.length){let er=await c.from('home_visit_events').insert(remaining);if(er.error?.code==='23505'){existing=await readExisting();remaining=eventRows.filter(e=>!existing.has(e.id));if(remaining.length)er=await c.from('home_visit_events').insert(remaining);else er={error:null};}if(er.error)throw er.error;}
  existing=await readExisting();if(eventRows.some(e=>!existing.has(e.id)))throw new Error('No se confirmó el registro de auditoría del domicilio. Reintenta.');eventRows.forEach(e=>persistedEventIds.add(e.id));
 }
 const latestEvent=(v.events||[])[0];
 if(latestEvent&&eventRows.length){
  // La notificación es secundaria: no debe convertir un cambio ya guardado en un falso error.
  invokeDomicileNotifications({action:'status-update',visit_id:v.id,event_type:latestEvent.action,description:latestEvent.detail||'',status:v.status})
   .then(result=>{if(!result?.ok)console.warn('[Domicilios] El cambio se guardó, pero el aviso no fue confirmado:',result)})
   .catch(error=>console.warn('[Domicilios] El cambio se guardó; falló el aviso:',error?.message||error));
 }
 if(v.status!=='Cancelado'&&v.assignedTo&&['admin','clinician','reception'].includes(cloud.role)&&(!v.assignmentId||staffReassignment))await ensureVisitAssignment(v);
}
async function save(v,options={}){
 save.lastError='';save.lastErrorCode='';
 if(!cloud.ready||!cloud.client){say('No se guardó: inicia sesión y conecta el laboratorio a Supabase.');return false}
 try{await persistVisit(v,options);const n=$('hvConnectionNotice');if(n)n.style.display='none';return true}
 catch(e){save.lastError=e.message||'Error desconocido';save.lastErrorCode=e.code||'';cloudNotice('Error al guardar en Supabase: '+(e.message||'Error desconocido')+'. El cambio no se confirmó.',true);say('No se pudo guardar el cambio: '+(e.message||'Error desconocido'));return false}
}
let cloudRefreshTimer=null,cloudRefreshRunning=false,cloudRefreshAgain=false;
function scheduleCloudVisitsRefresh(){
 if(!cloud.ready||!navigator.onLine)return;
 if(cloudRefreshTimer)clearTimeout(cloudRefreshTimer);
 cloudRefreshTimer=setTimeout(async()=>{
  cloudRefreshTimer=null;
  if(cloudRefreshRunning){cloudRefreshAgain=true;return;}
  cloudRefreshRunning=true;
  try{await loadCloudVisits()}catch(error){cloudNotice(error?.message||'No se pudo actualizar la agenda.',true)}
  finally{cloudRefreshRunning=false;if(cloudRefreshAgain){cloudRefreshAgain=false;scheduleCloudVisitsRefresh()}}
 },250);
}
// Deltas only: the normal interval checks the outbox cursor and does not
// fetch all patient addresses or tests again when nothing has changed.
setInterval(()=>{
 if(cloud.ready&&document.visibilityState==='visible'&&navigator.onLine)
  scheduleCloudVisitsRefresh();
},60000);
async function connectCloud(){
 // La sesión puede terminar de verificar permisos mientras otra conexión sigue activa.
 // No perder el evento de autenticación final: reintentar cuando termine.
 if(cloud.loading){cloudReconnectPending=true;return}cloud.loading=true;
 try{
  if(!window.FleboAuth)throw new Error('El módulo de acceso no está disponible.');
  const c=await window.FleboAuth.init();cloud.client=c;const {data:{session},error}=await c.auth.getSession();if(error)throw error;
  if(!session?.user){cloud.ready=false;cloudNotice('Inicia sesión para cargar y guardar la agenda compartida en la nube.',false);return}
  const membership=window.FleboAuth.membership;
  if(!membership?.workspace_id){cloud.ready=false;cloudNotice('La cuenta está autenticada, pero aún no tiene un laboratorio asignado. Crea el espacio de trabajo desde el panel de acceso.',true);return}
  const nextWorkspace=membership.workspace_id,nextRole=membership.role;
  if(cloud.user?.id!==session.user.id||cloud.workspaceId!==nextWorkspace||cloud.role!==nextRole){homeVisitSyncCursor=null;homeVisitCacheActive=false;cloudDataVerified=false;visits=[];selected='';historyCloudVisits=[];historyCloudVerified=false;historyCloudError='';archivedHistoryVisits=[];archivedHistoryLoaded=false;archiveHistoryError='';}
  cloud.user=session.user;cloud.workspaceId=nextWorkspace;cloud.role=nextRole;
  // Mostrar acciones autorizadas tan pronto se confirma el rol, sin esperar
  // al catálogo o a la consulta de domicilios (que pueden fallar por red).
  if($('hvRows'))render();
  // Priorizar la agenda; conservar lectura directa al abrir Historial.
  cloud.ready=true;
  const agendaLoad=loadCloudVisits().catch(error=>{cloudNotice('La agenda no se pudo actualizar: '+(error.message||'Error de red'),true);return false});
  if(activeTab==='history')void refreshHomeVisitHistory();
  await agendaLoad;
  const n=$('hvConnectionNotice');if(n&&cloudDataVerified)n.style.display='none';
  syncPushActivationUI();registerPushIfPermitted();
  // La agenda y el historial no dependen del catálogo de pruebas.
  if(activeTab==='create')void loadServiceCatalog();
  if(cloud.channel)c.removeChannel(cloud.channel);
  cloud.channel=c.channel('fleboreport-home-'+cloud.workspaceId)
   .on('postgres_changes',{event:'*',schema:'public',table:'home_visits',filter:'workspace_id=eq.'+cloud.workspaceId},()=>scheduleCloudVisitsRefresh())
   .on('postgres_changes',{event:'*',schema:'public',table:'home_visit_tests',filter:'workspace_id=eq.'+cloud.workspaceId},()=>scheduleCloudVisitsRefresh())
   .on('postgres_changes',{event:'*',schema:'public',table:'home_visit_assignments',filter:'workspace_id=eq.'+cloud.workspaceId},()=>scheduleCloudVisitsRefresh())
   .on('postgres_changes',{event:'*',schema:'public',table:'home_visit_events',filter:'workspace_id=eq.'+cloud.workspaceId},()=>scheduleCloudVisitsRefresh())
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'sync_change_log',filter:'workspace_id=eq.'+cloud.workspaceId},()=>scheduleCloudVisitsRefresh()).subscribe();
 }catch(e){cloud.ready=false;cloudNotice('No se pudo conectar con Supabase: '+(e.message||'Error de conexión'),true)}
 finally{cloud.loading=false;if(cloudReconnectPending){cloudReconnectPending=false;queueMicrotask(connectCloud)}}
}
/* Actualización segura: consulta completa sin confiar en la caché incremental.
   El archivo de auditoría solo está disponible al administrador, solo lectura. */
function enhanceHistoryRecoveryPanel(){
 const panel=$('hvHistoryPanel');
 if(!panel||$('hvHistoryActions'))return;
 const tools=document.createElement('div');tools.id='hvHistoryActions';tools.className='hv-history-recovery-tools';
 tools.innerHTML='<button id="hvHistoryRefresh" type="button" class="btn">Actualizar historial</button><button id="hvHistoryResetFilters" type="button" class="btn">Limpiar filtros</button><p id="hvHistoryStatus" role="status" aria-live="polite">Consulta de historial disponible.</p>';
 const filters=panel.querySelector('.hv-history-filters');
 if(filters)filters.insertAdjacentElement('afterend',tools);else panel.appendChild(tools);
 $('hvHistoryRefresh').addEventListener('click',()=>{void refreshHomeVisitHistory()});
 $('hvHistoryResetFilters').addEventListener('click',()=>{
  if($('hvHistorySearch'))$('hvHistorySearch').value='';
  if($('hvHistoryDate'))$('hvHistoryDate').value='';
  render();
 });
 const audit=document.createElement('details');audit.id='hvArchivedAudit';audit.className='hv-archived-audit';
 audit.hidden=cloud.role!=='admin';
 audit.innerHTML='<summary><span>Archivo de auditoría (solo lectura)</span><b id="hvArchivedAuditCount">—</b></summary><p>Estos domicilios permanecen archivados. Consultarlos no los reactiva, elimina ni modifica.</p><div id="hvArchivedRows" class="hv-archived-rows"></div>';
 panel.appendChild(audit);
}
async function refreshHomeVisitHistory(){
 if(historyRefreshPromise)return historyRefreshPromise;
 const status=$('hvHistoryStatus'),button=$('hvHistoryRefresh');
 if(!cloud.client||!cloud.workspaceId||!cloud.user?.id){
  if(status)status.textContent='No se pudo consultar el historial: falta conexión con el laboratorio.';
  return false;
 }
 const workspace=cloud.workspaceId,user=cloud.user.id;
 if(status)status.textContent='Verificando el historial directamente en la nube…';
 if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
 historyRefreshPromise=(async()=>{
  // Lectura directa: independiente del catálogo, del cursor de la agenda y de sus filtros.
  // Nunca escribe ni borra registros.
  const historyDbStatuses=['Finalizado','Rechazado','Cancelado','No realizado','Paciente ausente','Paciente rechazó la toma'].map(state=>statusToDb[state]);
  const historyBase=()=>cloud.client.from('home_visits')
   .eq('workspace_id',workspace)
   .is('archived_at',null)
   .in('status',historyDbStatuses)
   .order('scheduled_at',{ascending:false});
  let completedRows=[];
  try{
   const fullQuery=cloud.client.from('home_visits')
    .select('*,home_visit_tests(*),home_visit_events(*),home_visit_documents(*),home_visit_additional_patients(*),home_visit_assignments(*,professionals(id,name,user_id))')
    .eq('workspace_id',workspace).is('archived_at',null)
    .in('status',historyDbStatuses).order('scheduled_at',{ascending:false});
   completedRows=await fetchAllPages(fullQuery);
  }catch(primaryError){
   // Si falla la unión de detalles, mostrar la existencia del domicilio sin inventar pruebas.
   console.warn('[Domicilios] La consulta detallada de historial falló; se mostrará el resumen:',primaryError);
   const briefQuery=cloud.client.from('home_visits')
    .select('id,workspace_id,scheduled_at,status,archived_at,notes,created_at,completed_at,address,priority')
    .eq('workspace_id',workspace).is('archived_at',null)
    .in('status',historyDbStatuses).order('scheduled_at',{ascending:false});
   completedRows=(await fetchAllPages(briefQuery)).map(row=>({...row,historyDetailsLimited:true}));
  }
  if(workspace!==cloud.workspaceId||user!==cloud.user?.id)return false;
  historyCloudVisits=completedRows.map(row=>{
   const visit=dbVisit(row);
   if(row.historyDetailsLimited)visit.historySummaryOnly=true;
   return visit;
  });
  historyCloudVerified=true;historyCloudError='';
  if(cloud.role==='admin'){
   try{
    const archived=await fetchAllPages(cloud.client.from('home_visits')
     .select('id,workspace_id,scheduled_at,status,archived_at,notes,created_at')
     .eq('workspace_id',cloud.workspaceId)
     .not('archived_at','is',null)
     .order('archived_at',{ascending:false}));
    if(workspace!==cloud.workspaceId||user!==cloud.user?.id)return false;
    archivedHistoryVisits=archived.map(dbVisit);
    archivedHistoryLoaded=true;
    archiveHistoryError='';
   }catch(error){
    archiveHistoryError=error?.message||'Fallo de lectura';
    console.warn('[Domicilios] Error al consultar archivo de auditoría:',error);
   }
  }
  render();
  const done=historyCloudVisits.length;
  if(status)status.textContent='Historial actualizado: '+done+' domicilio(s) cerrados sin archivar.'+
   (cloud.role==='admin'&&archivedHistoryLoaded?' '+archivedHistoryVisits.length+' registro(s) archivados en auditoría.':'');
  return true;
 })().catch(error=>{
  historyCloudError=error?.message||'Error de conexión';
  console.error('[Domicilios] No se pudo actualizar el historial:',error);
  if(status)status.textContent='La consulta al servidor falló: '+historyCloudError+'. Se conserva la información anterior. No se modificaron registros.';
  render();
  return false;
 }).finally(()=>{
  if(button){button.disabled=false;button.removeAttribute('aria-busy');}
  historyRefreshPromise=null;
 });
 return historyRefreshPromise;
}
function log(v,action,detail){v.events.unshift({id:makeId(),at:new Date().toISOString(),by:actor(),action,detail:detail||''});v.updatedAt=new Date().toISOString()}
function dateLabel(s){let d=new Date(s+'T12:00:00');return isNaN(d)?s:d.toLocaleDateString('es-PA',{day:'2-digit',month:'short',year:'numeric'})}
function homeVisitResultSummary(tests){
 const active=(tests||[]).filter(t=>!String(t.notes||'').includes('[CORRECCION: RETIRADA]'));
 return {taken:active.filter(t=>t.status==='Tomada').length,notTaken:active.filter(t=>t.status==='No tomada').length,pending:active.filter(t=>!['Tomada','No tomada'].includes(t.status)).length};
}
function homeVisitDisplayStatus(s){return s==='Muestras tomadas'?'Muestras registradas':s;}
function setReviewTestResult(t,next){
 if(!t||!['Pendiente','Tomada','No tomada'].includes(next)||String(t.notes||'').includes('[CORRECCION: RETIRADA]'))return false;
 if(next==='Tomada'&&t.status==='No tomada')t.notes='';
 t.status=next;return true;
}
function markPendingReviewTests(tests){
 (tests||[]).filter(t=>!t.status||t.status==='Pendiente').forEach(t=>setReviewTestResult(t,'Tomada'));
}
function statusBadge(s){let c=s==='Finalizado'?'done':['Cancelado','Rechazado','No realizado','Paciente ausente','Paciente rechazó la toma'].includes(s)?'bad':['Aceptado','En camino','En domicilio','Muestras tomadas'].includes(s)?'active':'pending';return '<span class="hv-status '+c+'">'+esc(homeVisitDisplayStatus(s))+'</span>'}
let extraTestSelection=[];
function selectionForPicker(prefix){
 if(prefix==='hvExtraTests')return extraTestSelection;
 return prefix==='hvTests'?newTestSelection:moreTestSelection;
}
function testPicker(prefix){return '<div class="hv-test-picker"><input id="'+prefix+'Search" type="search" autocomplete="off" placeholder="Escribe el nombre o código de la prueba…" aria-label="Buscar prueba por nombre o código" aria-expanded="false" aria-controls="'+prefix+'Choices"><div class="hv-test-dropdown" id="'+prefix+'Dropdown" hidden><div id="'+prefix+'Choices" class="hv-test-choices" role="listbox" aria-label="Coincidencias de pruebas"></div></div><div id="'+prefix+'Selected" class="hv-selected-tests" aria-live="polite"></div></div>'}
const HOME_TEST_PAGE=32,homeTestPages=new Map(),homeTestSearchCache=new WeakMap();
const normalizeHomeTestQuery=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es');
const homeTestCode=t=>t.code||t.codigo||t.testCode||t.serviceCode||'';
function homeTestSearchFields(t){
 const input=[t.name,homeTestCode(t),t.abbreviations,t.aliases,t.category,t.description].map(v=>String(v||''));
 const cached=homeTestSearchCache.get(t);
 if(cached&&input.every((value,index)=>value===cached.input[index]))return cached.fields;
 const fields=input.map(normalizeHomeTestQuery);
 homeTestSearchCache.set(t,{input,fields});
 return fields;
}
function drawTestPicker(prefix,filter,show){
 const host=$(prefix+'Choices'),selectedHost=$(prefix+'Selected'),dropdown=$(prefix+'Dropdown'),input=$(prefix+'Search');
 if(!host||!selectedHost)return;
 const q=normalizeHomeTestQuery(filter),previous=homeTestPages.get(prefix);
 const limit=previous?.query===q?previous.limit:HOME_TEST_PAGE;
 homeTestPages.set(prefix,{query:q,limit});
 const complete=catalog(),ids=selectionForPicker(prefix);
 // Nunca pintar coincidencias en un desplegable cerrado.
 const items=q&&show?complete.filter(t=>homeTestSearchFields(t).some(value=>value.includes(q))):[];
 host.innerHTML=items.length?items.slice(0,limit).map(t=>'<button type="button" class="hv-test-result" data-add-test="'+esc(t.id)+'" data-prefix="'+prefix+'" role="option"><b>'+esc(t.name)+'</b>'+(homeTestCode(t)?'<small>Código: '+esc(homeTestCode(t))+'</small>':'')+'</button>').join(''):q&&show?'<div class="hv-empty">No se encontró ninguna prueba con ese nombre o código.</div>':'';
 if(items.length>limit){
  const more=document.createElement('button');
  more.type='button';more.className='btn';more.textContent='Mostrar más ('+limit+' de '+items.length+')';
  more.addEventListener('click',()=>{homeTestPages.set(prefix,{query:q,limit:limit+HOME_TEST_PAGE});drawTestPicker(prefix,input?.value||'',true);});
  (dropdown||host).querySelector('[data-home-tests-more]')?.remove();
  more.dataset.homeTestsMore='1';(dropdown||host).append(more);
 }else (dropdown||host).querySelector('[data-home-tests-more]')?.remove();
 if(dropdown){dropdown.hidden=!q||!show;if(input)input.setAttribute('aria-expanded',String(!dropdown.hidden))}
 const selected=new Map();
 if(ids.length){const wanted=new Set(ids);for(const t of complete)if(wanted.has(t.id)&&!selected.has(t.id))selected.set(t.id,t);}
 selectedHost.innerHTML=ids.map(id=>{const t=selected.get(id);return t?'<span class="hv-test-chip">'+esc(t.name)+' <button type="button" data-remove-test="'+esc(id)+'" data-prefix="'+prefix+'" aria-label="Quitar '+esc(t.name)+'">×</button></span>':''}).join('');
}
function toggleTest(prefix,id){let ids=selectionForPicker(prefix),at=ids.indexOf(id);if(at>=0)ids.splice(at,1);else ids.push(id);let input=$(prefix+'Search');if(input)input.value='';drawTestPicker(prefix,'',false)}

function reset(){['hvName','hvDoc','hvPhone','hvEmail','hvAddress','hvAssignee','hvAssigneePhone','hvPatientLookup'].forEach(id=>{if($(id))$(id).value=''});['hvPatientId','hvBirthDate'].forEach(id=>{if($(id))$(id).value=''});if($('hvSex'))$('hvSex').value='';if($('hvPatientLookupStatus'))$('hvPatientLookupStatus').textContent='Busca el expediente antes de registrar un paciente nuevo.';selectedProfessional=null;if($('hvProfessionalResults'))$('hvProfessionalResults').innerHTML='';$('hvDate').value=today();$('hvTime').value='08:00';if($('hvPriority'))$('hvPriority').value='normal';newTestSelection=[];if($('hvTestsSearch'))$('hvTestsSearch').value='';drawTestPicker('hvTests','');window.FleboHomeVisitPDF?.reset?.()}
async function create(){
 const button=document.querySelector('#hvCreatePanel .form-actions button[onclick="hvCreate()"]');
 if(createBusy)return;
 createBusy=true;
 const originalLabel=button?.textContent||'Guardar domicilio';
 if(button){button.disabled=true;button.textContent='Guardando domicilio…'}
 try{
  if(!cloud.ready||!cloud.client){say('No se pudo crear el domicilio: la conexión con el laboratorio todavía no está lista.');return}
  if(!['admin','clinician','reception'].includes(cloud.role)){say('Tu perfil no tiene permiso para crear domicilios principales.');return}
  if(window.FleboHomeVisitPDF?.isAnalyzing?.()){say('La orden PDF aún se está leyendo. Espera a que aparezcan las pruebas reconocidas, o pulsa Detener lectura y agrégalas manualmente antes de guardar.');return}
  const name=$('hvName').value.trim(),documentNumber=$('hvDoc').value.trim(),date=$('hvDate').value,time=$('hvTime').value,address=$('hvAddress').value.trim(),priority=priorityDb($('hvPriority')?.value||'normal'),ids=newTestSelection.slice(),assignee=$('hvAssignee').value.trim();
  if(!name||!date||!time||!address||!ids.length||!['urgent','high','normal'].includes(priority)){say('Completa paciente, fecha, hora, prioridad, dirección y pruebas.');return}
  // El adjunto es opcional: jamás impedir registrar una visita por no adjuntar PDF
  // ni por seleccionar una orden más grande que el límite del almacenamiento.
  const pendingOrder=window.FleboHomeVisitPDF?.pendingFile?.()||null;
  const oversizedOrder=!!(pendingOrder&&pendingOrder.size>50*1024*1024);
  if(assignee&&(!selectedProfessional||selectedProfessional.name.toLocaleLowerCase('es')!==assignee.toLocaleLowerCase('es'))){say('Selecciona un flebotomista de la lista de usuarios registrados.');return}
  if(selectedProfessional&&!selectedProfessional.user_id){say('Este flebotomista no tiene una cuenta de usuario vinculada y no podrá recibir la asignación.');return}
  const selectedTests=ids.map(id=>remoteCatalog.find(x=>x.id===id));
  const invalidTest=selectedTests.findIndex((item,i)=>!item||!asUuid(ids[i]));
  if(invalidTest>=0){say('Una de las pruebas seleccionadas ya no pertenece al catálogo central o no tiene un identificador válido. Vuelve a buscarla y selecciónala nuevamente.');return}
  let patientId=asUuid($('hvPatientId').value);
  if(!patientId){
   const parts=name.split(/\s+/),firstName=parts.shift()||name,lastName=parts.join(' ')||' ';
   if(documentNumber){
    const existing=await cloud.client.from('patients').select('id').eq('workspace_id',cloud.workspaceId).eq('document_number',documentNumber).maybeSingle();
    if(existing.error)throw existing.error;
    if(existing.data){say('Ya existe un paciente con esa cédula. Búscalo y selecciónalo antes de continuar.');return}
   }
   const created=await cloud.client.from('patients').insert({workspace_id:cloud.workspaceId,document_number:documentNumber||null,first_name:firstName,last_name:lastName,birth_date:$('hvBirthDate').value||null,sex:$('hvSex').value||null,phone:$('hvPhone').value.trim()||null,email:$('hvEmail').value.trim()||null,address,created_by:cloud.user.id}).select('id').single();
   if(created.error)throw created.error;
   patientId=created.data.id;$('hvPatientId').value=patientId;
  }
  const v={
   id:makeId(),patientId,patientName:name,document:documentNumber,phone:$('hvPhone').value.trim(),address,
   scheduledDate:date,scheduledTime:time,priority,assignedTo:selectedProfessional?.name||'',
   assignedProfessionalId:asUuid(selectedProfessional?.id)||null,assignedUserId:selectedProfessional?.user_id||null,assignedPhone:$('hvAssigneePhone').value.trim(),
   status:selectedProfessional?'Pendiente de aceptación':'Pendiente de asignación',
   tests:ids.map((id,i)=>{
    const t=selectedTests[i];
    return{id:crypto.randomUUID(),testId:id,serviceId:t.id,name:t.name,sample:t.sample||'',vessel:t.vessel||'',colorName:t.colorName||'',fasting:t.fasting||'',conditions:t.conditions||'',instructions:t.instructions||'',volume:t.volume||'',method:t.method||'',color:t.color||'',shape:t.shape||'tube',catalogSnapshot:serviceFields(t),status:'Pendiente',source:'original',addedBy:actor()};
   }),
   events:[],createdAt:new Date().toISOString(),createdBy:actor()
  };
  log(v,'Domicilio creado',date+' '+time);visits.unshift(v);
  if(!await save(v)){visits=visits.filter(x=>x.id!==v.id);return}
  // Tras crear la visita (ya tiene UUID), adjuntar la orden al bucket PRIVADO.
  // Un fallo de carga NO elimina el domicilio ni afirma que el PDF fue adjuntado.
  const orderPdf=oversizedOrder?null:pendingOrder;
  let documentSaved=true;
  if(orderPdf)documentSaved=await uploadVisitDocument(v.id,orderPdf,{quiet:true,onProgress:(uploaded,total)=>{
   if(button&&total>0)button.textContent='Adjuntando PDF… '+Math.min(100,Math.round(uploaded/total*100))+'%';
  }});
  if(orderPdf&&documentSaved){
   try{await loadCloudVisits()}catch(e){console.warn('[Domicilios] La orden fue adjuntada, falta refrescar la ficha:',e)}
  }
  selected=v.id;activeTab='agenda';reset();render();
  if(oversizedOrder){
   cloudNotice('Domicilio guardado sin orden adjunta. El PDF seleccionado supera los 50 MB; podrás adjuntar una versión más pequeña después, desde Documentos adjuntos.',true);
   say('Domicilio creado correctamente sin PDF. La orden seleccionada supera el límite de almacenamiento y no se adjuntó. Puedes añadirla después.');
  }else if(orderPdf&&!documentSaved){
   cloudNotice('El domicilio se creó, pero NO se pudo adjuntar el PDF. Abre el domicilio y vuelve a cargarlo en Documentos adjuntos.',true);
   say('Domicilio guardado, pero el PDF NO se adjuntó. Reintenta desde Documentos adjuntos.');
  }else{
   cloudNotice(v.notificationStatus||'Domicilio creado y guardado correctamente.',false);
   say(orderPdf?'Domicilio y orden PDF adjuntados correctamente.':'Domicilio creado y guardado correctamente.');
  }
 }catch(e){
  const message=e?.message||'Error desconocido al guardar';
  console.error('[Domicilios] No se pudo crear el domicilio:',e);
  cloudNotice('No se pudo completar el domicilio. '+message,true);
  say('No se pudo guardar el domicilio: '+message);
 }finally{
  createBusy=false;
  if(button){button.disabled=false;button.textContent=originalLabel}
 }
}
function serializeHomeSampleResults(tests){
 return tests.map(t=>{
  const retired=String(t.notes||'').includes('[CORRECCION: RETIRADA]');
  return {id:t.id,status:testToDb[t.status]||'pending',notes:retired?'':String(t.notes||''),retired,service_id:asUuid(t.serviceId||t.testId)};
 });
}
function mergeHomeSampleDraft(tests,draft){
 const map=new Map(tests.map(t=>[t.id,t]));
 return draft.results.map(r=>({...map.get(r.id),id:r.id,name:map.get(r.id)?.name||draft.labels?.[r.id]||'Prueba de la revisión',
  serviceId:r.service_id,testId:r.service_id,quantity:map.get(r.id)?.quantity||1,status:testFromDb[r.status]||'Pendiente',
  notes:r.retired?'[CORRECCION: RETIRADA] '+(map.get(r.id)?.notes||''):r.notes}));
}
async function sendHomeSampleDraft(id,owner,draft){
 if(!owner||homeActorKey(verifiedHomeVisitActor())!==homeActorKey(owner)||!cloud.client||cloud.workspaceId!==owner.workspaceId)
  throw new Error('Verifica la sesión de la cuenta que creó el borrador.');
 if(navigator.onLine===false)return {pending:true};
 const params={p_workspace_id:owner.workspaceId,p_visit_id:id,p_operation_id:draft.operationId,p_expected_visit:draft.visitRevision,
  p_expected_tests:draft.testRevisions,p_results:draft.results,p_target:draft.target};
 const client=cloud.client,abort=typeof AbortController==='function'?new AbortController():null;
 const request=client.rpc('register_home_visit_samples',params);
 let deadline,result;
 try{
  const work=abort&&typeof request.abortSignal==='function'?request.abortSignal(abort.signal):request;
  result=await Promise.race([
   work,new Promise((_,reject)=>{deadline=setTimeout(()=>{abort?.abort();reject(new Error('El servidor todavía no confirmó el envío. Reintenta el mismo borrador.'));},12000);})
  ]);
 }finally{clearTimeout(deadline);}
 if(result.error)throw result.error;
 const receipt=Array.isArray(result.data)?result.data[0]:result.data;
 if(!receipt?.visit_status||!receipt?.visit_updated_at)throw new Error('El servidor no confirmó el registro.');
 if(homeActorKey(verifiedHomeVisitActor())!==homeActorKey(owner))throw new Error('La sesión cambió; vuelve a abrir la ficha para verificar el envío.');
 if(draft.target==='samples'&&receipt.visit_status==='samples_taken'&&!receipt.already_applied){
  void invokeDomicileNotifications({action:'status-update',visit_id:id,event_type:'Estado actualizado',description:'Se registraron las muestras.',status:'Muestras tomadas'}).catch(()=>{});
 }
 return receipt;
}
async function openSamplesReview(id,closedReason=null){
 if(document.getElementById('hvSamplesReview'))return;
 let v=visits.find(x=>x.id===id);if(!v)return;
 if(closedReason&&!canCorrectClosedVisit(v))return;
 v={...v,tests:(v.tests||[]).map(t=>({...t}))};
 if(!cloud.ready||!cloud.client){say('Conecta la agenda con Supabase antes de revisar las pruebas.');return}
 if(!Array.isArray(v.tests))v.tests=[];
 const loadReviewCatalog=!remoteCatalog.length&&navigator.onLine?loadServiceCatalog():null;
 const owner=closedReason?null:verifiedHomeVisitActor();
 if(!closedReason&&(!owner||!isMyAssignedDomicile(v))){say('Verifica tu sesión y confirma que el domicilio está asignado a tu cuenta.');return;}
 let savedDraft=null,visitRevision=null,testRevisions=[],readNotice='';
 if(owner){try{savedDraft=await window.FleboHomeSampleDraft.read(owner,id);}catch(error){readNotice='No se pudo abrir el almacenamiento privado en este dispositivo.';}}
 try{
  const [result,visitResult]=await Promise.all([
   cloud.client.from('home_visit_tests').select('*').eq('workspace_id',cloud.workspaceId).eq('home_visit_id',id),
   closedReason?Promise.resolve(null):cloud.client.from('home_visits').select('updated_at,status').eq('workspace_id',cloud.workspaceId).eq('id',id).is('archived_at',null).maybeSingle()
  ]);
  if(visitResult){if(visitResult.error)throw visitResult.error;if(!visitResult.data?.updated_at)throw new Error('No se encontró una revisión del domicilio.');
   visitRevision=visitResult.data.updated_at;}
  if(!closedReason&&homeActorKey(verifiedHomeVisitActor())!==homeActorKey(owner))return;
  testRevisions=(result.data||[]).map(t=>({id:t.id,updated_at:t.updated_at}));
  if(result.error)throw result.error;
  const cloudTests=(result.data||[]).map(t=>{
   const z=t.catalog_snapshot&&typeof t.catalog_snapshot==='object'?t.catalog_snapshot:{};
   return{id:t.id,testId:t.service_id||'',serviceId:t.service_id||null,quantity:t.quantity||1,addedById:t.added_by||null,addedAt:t.added_at||null,catalogSnapshot:z,name:t.test_name||t.name||z.name||'Prueba sin nombre',sample:z.sample||'',vessel:t.vessel||z.vessel||'',colorName:z.colorName||'',fasting:z.fasting||'',conditions:z.conditions||'',instructions:z.instructions||'',volume:z.volume||'',method:z.method||'',color:z.color||'',shape:z.shape||'tube',status:testFromDb[t.status]||'Pendiente',source:t.source==='additional'?'adicional':'original',notes:t.notes||'',addedBy:'Equipo'};
  });
  if(cloudTests.length||!v.tests.length)v.tests=cloudTests;
 }catch(error){
  if(!savedDraft){
   console.error('[Domicilios] No se pudieron recuperar las pruebas de la visita:',error);
   say('No se pudieron cargar las pruebas. No se confirmó ninguna muestra.');return;
  }
 }
 if(!closedReason&&homeActorKey(verifiedHomeVisitActor())!==homeActorKey(owner))return;
 const originalTests=v.tests.map(t=>({...t}));
 if(savedDraft)v.tests=mergeHomeSampleDraft(v.tests,savedDraft);const correctionEventId=closedReason?makeId():null;
 const overlay=document.createElement('div');overlay.className='hv-review-overlay';overlay.id='hvSamplesReview';
 overlay.dataset.sampleSession=homeActorKey(verifiedHomeVisitActor());
 let reviewSaving=false;
 const isRemoved=t=>String(t.notes||'').includes('[CORRECCION: RETIRADA]');
 const total=()=>v.tests.filter(t=>!isRemoved(t)).reduce((n,t)=>n+Number(t.quantity||1),0);
 const counts=()=>homeVisitResultSummary(v.tests);
 let vessels={};
 const renderTests=()=>v.tests.length?v.tests.map((t,i)=>{
  const removed=isRemoved(t);
  return '<article class="hv-review-test" data-test-row="'+i+'" style="'+(removed?'opacity:.72;border-style:dashed':'')+'"><div class="hv-review-test-head"><b>'+ (i+1)+'. '+esc(t.name)+'</b>'+(removed?'<span class="hv-status bad">Retirada de la solicitud</span>':'<label class="hv-review-choice"><span>Estado de la prueba</span><select data-test-status="'+i+'"><option value="Pendiente" '+(t.status==='Pendiente'||!t.status?'selected':'')+'>Pendiente</option><option value="Tomada" '+(t.status==='Tomada'?'selected':'')+'>Tomada</option><option value="No tomada" '+(t.status==='No tomada'?'selected':'')+'>No tomada</option></select></label>')+'</div>'+(!removed&&t.status==='No tomada'?'<label class="hv-review-choice" style="display:block;margin:8px 0"><span>Indica por qué no se pudo tomar esta prueba (opcional)</span><textarea maxlength="2000" data-review-note="'+i+'" rows="2" style="width:100%">'+esc(t.notes||'')+'</textarea></label>':'')+'<div class="hv-review-meta"><span><small>Muestra</small><b>'+esc(t.sample||'No configurada')+'</b></span><span><small>Recipiente</small><b>'+esc(t.vessel||'No configurado')+'</b></span><span><small>Cantidad</small><b>'+esc(t.quantity||1)+'</b></span>'+(t.colorName?'<span><small>Color</small><b>'+esc(t.colorName)+'</b></span>':'')+(t.volume?'<span><small>Volumen</small><b>'+esc(t.volume)+'</b></span>':'')+(t.fasting?'<span class="wide"><small>Ayuno / preparación</small><b>'+esc(t.fasting)+'</b></span>':'')+(t.conditions?'<span class="wide"><small>Condiciones de toma</small><b>'+esc(t.conditions)+'</b></span>':'')+(t.instructions?'<span class="wide"><small>Indicaciones</small><b>'+esc(t.instructions)+'</b></span>':'')+'</div>'+(removed?'<p class="hv-help">Se conserva en el historial como prueba retirada. No se contará como muestra tomada.</p>':'<button type="button" class="btn" data-remove-requested-test="'+i+'" style="margin-top:8px">Retirar prueba incorrecta</button>')+'</article>';
 }).join(''):'<div class="hv-empty">Este domicilio no tiene pruebas registradas en la solicitud. No es posible confirmar muestras hasta recuperar o registrar las pruebas correctas.</div>';
 const renderCatalogResults=q=>{
  const host=overlay.querySelector('[data-correction-results]');if(!host)return;
  const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
  const query=norm(q);
  const matches=query?catalog().filter(t=>norm(t.name).includes(query)||norm(t.code||t.codigo||t.testCode||t.serviceCode||'').includes(query)).slice(0,12):[];
  host.innerHTML=matches.map(t=>'<button type="button" class="hv-test-result" data-correction-add="'+esc(t.id)+'"><b>'+esc(t.name)+'</b><small>'+(t.code||t.codigo||t.testCode||t.serviceCode?'Código: '+esc(t.code||t.codigo||t.testCode||t.serviceCode):'Catálogo central')+'</small></button>').join('')||(query?'<div class="hv-empty">No se encontraron pruebas activas con ese nombre o código.</div>':'<div class="hv-help">Escribe el nombre o código de la prueba que corresponde.</div>');
 };
 const refresh=()=>{
  vessels={};
  v.tests.filter(t=>!isRemoved(t)).forEach(t=>{const k=t.vessel||'Sin recipiente';vessels[k]=(vessels[k]||0)+Number(t.quantity||1)});
  const list=overlay.querySelector('[data-review-tests]');if(list){list.innerHTML=renderTests();if(closedReason)list.querySelectorAll('[data-remove-requested-test]').forEach(b=>b.remove());}
  const summary=overlay.querySelector('[data-review-vessels]');if(summary)summary.innerHTML=Object.entries(vessels).map(([name,count])=>'<span class="hv-review-chip">'+esc(name)+': <b>'+count+'</b></span>').join('');
  const heading=overlay.querySelector('[data-review-total]');if(heading)heading.textContent=total()+' unidad(es) · '+v.tests.filter(t=>!isRemoved(t)).length+' prueba(s) activas';
  const c=counts(),counter=overlay.querySelector('[data-review-count]');if(counter)counter.textContent='Tomadas: '+c.taken+' · No tomadas: '+c.notTaken+' · Pendientes: '+c.pending;
  const confirm=overlay.querySelector('[data-review-confirm]');if(confirm)confirm.disabled=reviewSaving||c.taken+c.notTaken+c.pending===0;
 };
 overlay.innerHTML='<section class="hv-review-modal" role="dialog" aria-modal="true" aria-labelledby="hvReviewTitle"><header class="hv-review-header"><div><span class="eyebrow">VERIFICACIÓN PREVIA A LA TOMA</span><h2 id="hvReviewTitle">Revisión del paciente y las muestras</h2><p>Verifica que las pruebas correspondan a la solicitud antes de confirmar la toma.</p></div><button type="button" class="hv-review-close" data-review-close aria-label="Cerrar">×</button></header><div class="hv-review-body"><h3>Datos del paciente</h3><div class="hv-review-grid"><div><small>Nombre completo</small><b>'+esc(v.patientName||'—')+'</b></div><div><small>Documento</small><b>'+esc(v.document||'—')+'</b></div><div><small>Teléfono</small><b>'+esc(v.phone||'—')+'</b></div><div><small>Responsable</small><b>'+esc(v.assignedTo||'—')+'</b></div><div><small>Fecha y hora</small><b>'+dateLabel(v.scheduledDate)+' · '+esc(v.scheduledTime)+'</b></div><div class="wide"><small>Dirección</small><b>'+esc(v.address||'—')+'</b></div></div><div class="hv-review-section-title"><h3>Pruebas solicitadas</h3><strong data-review-total></strong></div><div class="hv-review-bulk"><button type="button" class="btn primary" data-mark-all-taken>✓ Marcar pendientes como tomadas</button><span data-review-count></span></div><div data-review-tests></div><section class="hv-review-correction" style="margin-top:18px;padding:14px;border:1px solid var(--border-color,#d7e0e8);border-radius:14px"><h3>¿La solicitud tiene pruebas incorrectas?</h3><p class="hv-help">Retira las pruebas equivocadas y agrega las correctas desde el catálogo central. Las retiradas quedarán registradas en el historial; no se borrarán silenciosamente.</p><label for="hvCorrectionSearch"><b>Buscar prueba correcta por nombre o código</b></label><input id="hvCorrectionSearch" type="search" autocomplete="off" placeholder="Escribe nombre o código de la prueba" style="width:100%;margin:8px 0"><div data-correction-results class="hv-test-choices" role="listbox"></div></section><h3>Resumen de recipientes</h3><div class="hv-review-chips" data-review-vessels></div><p class="hv-review-warning">Puedes confirmar pruebas tomadas, no tomadas o pendientes; las pendientes no cuentan como recolectadas. Las pruebas retiradas se conservan para auditoría y no se consideran muestras tomadas.</p></div><footer class="hv-review-footer"><p data-review-feedback role="status" aria-live="polite" style="margin:0;color:#a33e47"></p><button type="button" class="btn" data-review-close>Volver a revisar</button><button type="button" class="btn" data-save-corrections>Guardar correcciones</button><button type="button" class="btn primary" data-review-confirm>Confirmar y guardar</button></footer></section>';
 const feedback=overlay.querySelector('[data-review-feedback]');
 if(feedback){feedback.setAttribute('role','status');feedback.setAttribute('aria-atomic','true');}
 function reportSync(state,text){
  if(feedback){feedback.dataset.pulsoSync=state;feedback.textContent=text;}
 }
 function reportError(error,fallback){
  const conflict=error?.code==='40001';
  const prefix=conflict?'Conflicto: ':savedDraft?'Sin confirmar en la nube. Se conservó el borrador. ':fallback;
  reportSync('unconfirmed',prefix+(error?.message||'No se confirmó el guardado.'));
 }
 const discard=document.createElement('button');discard.type='button';discard.className='btn';discard.textContent='Descartar borrador local';
 discard.hidden=!savedDraft;
 overlay.querySelector('.hv-review-footer')?.insertBefore(discard,overlay.querySelector('[data-review-confirm]'));
 function describeDraft(){
  reportSync(savedDraft?'pending':'info',savedDraft?'Borrador guardado en este dispositivo. '+(savedDraft.target==='samples'?'Pulsa Confirmar y guardar':'Pulsa Guardar correcciones')+' para reintentar sin duplicar el envío.':readNotice);
  discard.hidden=!savedDraft;
 }
 discard.addEventListener('click',async()=>{
  if(reviewSaving||!savedDraft||!confirm('¿Descartar la copia de este dispositivo? Esto no revierte cambios ya confirmados en la nube.'))return;
  try{await window.FleboHomeSampleDraft.remove(owner,id,savedDraft.operationId);overlay.remove();void openSamplesReview(id);}
  catch(error){if(feedback)feedback.textContent=error.message;}
 });
 async function commitReview(target){
  const results=serializeHomeSampleResults(v.tests);
  if(savedDraft&&(savedDraft.target!==target||JSON.stringify(savedDraft.results)!==JSON.stringify(results))){
   throw new Error('Hay un envío anterior pendiente. Reintenta ese borrador sin modificarlo o descártalo y vuelve a revisar la ficha.');
  }
  if(!savedDraft){
   if(!visitRevision||testRevisions.some(t=>!t.updated_at))throw new Error('No se verificó la revisión de las pruebas. Vuelve a abrir la ficha.');
   const next={operationId:makeId(),visitRevision,testRevisions,results,target,labels:Object.fromEntries(v.tests.map(t=>[t.id,t.name]))};
   await window.FleboHomeSampleDraft.save(owner,id,next);
   savedDraft=next;
  }
  reportSync('pending','Guardado en este dispositivo · Pendiente de sincronizar');
  discard.hidden=false;
  const receipt=await sendHomeSampleDraft(id,owner,savedDraft);
  if(receipt.pending)return false;
  await window.FleboHomeSampleDraft.remove(owner,id,savedDraft.operationId).catch(()=>{});
  savedDraft=null;
  const current=visits.find(x=>x.id===id);
  if(current&&!receipt.already_applied&&current.cloudUpdatedAt===visitRevision){
   current.cloudUpdatedAt=receipt.visit_updated_at;current.cloudStatus=receipt.visit_status;
   current.status=statusFromDb[receipt.visit_status]||current.status;
   current.tests=v.tests.map(t=>({...t}));
  }
  if(target==='samples'){
   selected=id;detailOpen=true;const dialog=document.querySelector('body > .hv-detail-backdrop .hv-detail-dialog');
   if(dialog)delete dialog.dataset.hvTrackingSignature;
  }
  scheduleCloudVisitsRefresh();render();
  return receipt;
 }
 describeDraft();
 const updateCount=()=>refresh();
 overlay.addEventListener('change',e=>{if(reviewSaving)return;const sel=e.target.closest('[data-test-status]');if(!sel)return;const t=v.tests[Number(sel.dataset.testStatus)];if(t)setReviewTestResult(t,sel.value);updateCount()});
 overlay.addEventListener('input',e=>{if(reviewSaving)return;const field=e.target.closest('[data-review-note]');if(field){const t=v.tests[Number(field.dataset.reviewNote)];if(t&&t.status==='No tomada')t.notes=field.value;}});
 overlay.addEventListener('click',async e=>{
 if(reviewSaving)return;
  if(e.target===overlay||e.target.closest('[data-review-close]')){overlay.remove();return}
  const remove=e.target.closest('[data-remove-requested-test]');
  if(remove){if(closedReason)return;const t=v.tests[Number(remove.dataset.removeRequestedTest)];if(!t)return;if(t.status==='Tomada'){say('Esta prueba ya está marcada como tomada. No se puede retirar después de registrar su toma.');return}const reason='[CORRECCION: RETIRADA] '+actor()+' · '+new Date().toISOString();t.status='No tomada';t.notes=(t.notes? t.notes+' | ':'')+reason;refresh();return}
  const add=e.target.closest('[data-correction-add]');
  if(add){
   if(closedReason)return;
   const item=catalog().find(x=>String(x.id)===String(add.dataset.correctionAdd));if(!item){say('La prueba ya no está disponible en el catálogo. Búscala nuevamente.');return}
   if(v.tests.some(t=>!isRemoved(t)&&(t.serviceId===item.id||t.testId===item.id||String(t.name).toLowerCase()===String(item.name).toLowerCase()))){say('Esa prueba ya está incluida en la solicitud.');return}
   v.tests.push({id:crypto.randomUUID(),testId:item.id,serviceId:item.id,name:item.name,sample:item.sample||'',vessel:item.vessel||'',colorName:item.colorName||'',fasting:item.fasting||'',conditions:item.conditions||'',instructions:item.instructions||'',volume:item.volume||'',method:item.method||'',color:item.color||'',shape:item.shape||'tube',catalogSnapshot:serviceFields(item),status:'Pendiente',source:'adicional',addedBy:actor(),addedAt:new Date().toISOString()});
   const input=overlay.querySelector('#hvCorrectionSearch');if(input)input.value='';renderCatalogResults('');refresh();return;
  }
  if(e.target.closest('[data-mark-all-taken]')){if(closedReason)return;markPendingReviewTests(v.tests);refresh();return}
  if(e.target.closest('[data-save-corrections]')){
   if(closedReason)return;
   const button=overlay.querySelector('[data-save-corrections]');
   reviewSaving=true;button.disabled=true;const label=button.textContent;button.textContent='Guardando…';
   try{if(await commitReview('corrections')){overlay.remove();say('Correcciones guardadas. Todavía no se registraron las muestras.');void openSamplesReview(id);}}
   catch(error){reportError(error,'No se confirmó en la nube. ');}
   finally{reviewSaving=false;button.disabled=false;button.textContent=label}
   return;
  }
  if(e.target.closest('[data-review-confirm]')){
   const feedback=overlay.querySelector('[data-review-feedback]');if(feedback)feedback.textContent='';const c=counts();if(!c.taken&&!c.notTaken&&!c.pending){say('No hay pruebas activas para confirmar.');return}
   reviewSaving=true;const button=overlay.querySelector('[data-review-confirm]');const controls=[...overlay.querySelectorAll('button,input,select,textarea')].map(el=>[el,el.disabled]);controls.forEach(([el])=>el.disabled=true);button.textContent='Guardando…';button.setAttribute('aria-busy','true');
 try{if(closedReason){await saveClosedSampleReview(id,originalTests,v.tests,closedReason,correctionEventId);overlay.remove();say('Resultados corregidos. Se conserva el domicilio finalizado.');return;}const receipt=await commitReview('samples');if(receipt){
  overlay.remove();
  const detail=document.querySelector('body > .hv-detail-backdrop');const trigger=detail?.querySelector('[data-hv-track-action-trigger]');const menu=detail?.querySelector('.hv-track-action-list');if(menu&&trigger){menu.hidden=false;trigger.setAttribute('aria-expanded','true');}
  const finalButton=Array.from(detail?.querySelectorAll('button')||[]).find(b=>b.textContent.trim()==='Finalizar domicilio');if(finalButton)finalButton.scrollIntoView({block:'nearest'});
  say(receipt.visit_status==='samples_taken'?'Muestras guardadas. Ya puedes finalizar el domicilio.':'El envío ya estaba confirmado; la agenda mostrará el estado actual.');
 }}
 catch(error){reportError(error,'No se pudo guardar el borrador; conserva esta ventana. ');}
 finally{reviewSaving=false;controls.forEach(([el,disabled])=>el.disabled=disabled);button.textContent='Confirmar y guardar';button.removeAttribute('aria-busy');if(overlay.isConnected)refresh()}
  }
 });
 const search=overlay.querySelector('#hvCorrectionSearch');search.addEventListener('input',()=>renderCatalogResults(search.value));
 if(closedReason){overlay.querySelector('#hvReviewTitle').textContent='Corregir expediente finalizado';overlay.querySelector('.hv-review-header p').textContent='Corrige exclusivamente los resultados. Se conservará el cierre original y la auditoría.';overlay.querySelector('.hv-review-correction').hidden=true;overlay.querySelector('[data-save-corrections]').hidden=true;overlay.querySelector('[data-mark-all-taken]').hidden=true;}
 document.body.appendChild(overlay);renderCatalogResults('');refresh();
 if(loadReviewCatalog)void loadReviewCatalog.then(()=>{if(overlay.isConnected)renderCatalogResults(search.value);});
}
// Borrador mínimo por cuenta: guarda solo UUID y paso solicitado; nunca datos
// clínicos ni una copia de la ficha. No reenvía acciones automáticamente.
const homeFieldDraftTTL=24*60*60*1000;
function homeFieldDraftKey(actor,id){return 'talcsys.field-step.v1:'+homeActorKey(actor)+':'+id}
function homeFieldDraft(actor,id){
 if(!actor||!asUuid(id))return null;
 try{
  const key=homeFieldDraftKey(actor,id),d=JSON.parse(localStorage.getItem(key)||'null');
  if(!d||!((d.from==='Aceptado'&&d.next==='En camino')||(d.from==='En camino'&&d.next==='En domicilio'))||!d.cloudUpdatedAt)return null;
  if(!Number.isFinite(d.savedAt)||Date.now()-d.savedAt>homeFieldDraftTTL){localStorage.removeItem(key);return null;}
  return d;
 }catch(_){return null}
}
function saveHomeFieldDraft(actor,id,from,next,cloudUpdatedAt){
 if(!actor||!asUuid(id)||!cloudUpdatedAt)return null;
 try{
  const old=homeFieldDraft(actor,id);
  const eventId=old?.from===from&&old.next===next&&old.cloudUpdatedAt===cloudUpdatedAt&&asUuid(old.eventId)?old.eventId:makeId();
  const draft={from,next,cloudUpdatedAt,eventId,savedAt:Date.now()};
  localStorage.setItem(homeFieldDraftKey(actor,id),JSON.stringify(draft));return draft;
 }catch(_){return null}
}
function clearHomeFieldDraft(actor,id){try{if(actor)localStorage.removeItem(homeFieldDraftKey(actor,id));}catch(_){}}
async function retryHomeFieldDraft(id){
 if(pendingVisitTransitions.has(id))return false;
 const actor=verifiedHomeVisitActor(),draft=homeFieldDraft(actor,id);
 if(!draft||!cloud.ready)return false;
 const owner=homeActorKey(actor);
 try{
  const rows=await fetchHomeVisitRows([id]);
  if(homeActorKey(verifiedHomeVisitActor())!==owner||pendingVisitTransitions.has(id))return false;
  if(!rows.length){say('Ya no tienes acceso a este domicilio. No se reenvió el cambio.');return false;}
  const fresh=dbVisit(rows[0]);
  if(fresh.status===draft.next){
   if(!asUuid(draft.eventId)){say('El estado aparece en el servidor, pero no se confirmó esta operación. No se reenvió.');return false;}
   const audit=await cloud.client.from('home_visit_events').select('id').eq('workspace_id',actor.workspaceId).eq('home_visit_id',id).eq('id',draft.eventId).eq('actor_user_id',actor.userId).maybeSingle();
   if(homeActorKey(verifiedHomeVisitActor())!==owner)return false;
   if(audit.error||audit.data?.id!==draft.eventId){say('El estado aparece en el servidor, pero no se confirmó esta operación en el historial. No se reenvió.');return false;}
   clearHomeFieldDraft(actor,id);scheduleCloudVisitsRefresh();render();say('El cambio y su historial ya están confirmados en el servidor.');return true;
  }
  if(fresh.status!==draft.from||fresh.cloudUpdatedAt!==draft.cloudUpdatedAt||!isMyAssignedDomicile(fresh)){say('El domicilio cambió en otro dispositivo. No se sobrescribió el registro.');scheduleCloudVisitsRefresh();return false;}
  const at=visits.findIndex(v=>v.id===id);
  if(at<0)return false;
  visits[at]=fresh;
  return await changeStatus(id,draft.next);
 }catch(error){say('No se pudo verificar el domicilio. Se conservó el cambio en este teléfono.');return false;}
}
const pendingVisitTransitions=new Set();
// La ficha informa al instante el siguiente paso sin afirmar que ya se
// confirmó en Supabase. No reconstruye el modal ni pierde el scroll.
function markVisitTransitionPending(id,next,durable=false){
 const elements=[];
 document.querySelectorAll('.hv-ref-visit').forEach(card=>{
  const trigger=card.querySelector('[data-hv-ref-details]');
  if(trigger?.dataset.hvRefDetails!==String(id))return;
  const badge=card.querySelector('.hv-ref-state');
  if(!badge)return;
  elements.push([badge,badge.innerHTML,false]);
  badge.textContent=homeVisitDisplayStatus(next)+(durable?' · Pendiente de sincronizar':' · Guardando…');
  badge.setAttribute('aria-live','polite');
 });
 document.querySelectorAll('body > .hv-detail-backdrop .hv-field-action,body > .hv-detail-backdrop .hv-track-action-list button').forEach(button=>{
  elements.push([button,button.disabled,true]);
  button.disabled=true;
  button.setAttribute('aria-busy','true');
 });
 return ()=>{
  for(const [element,old,button] of elements){
   if(!element.isConnected)continue;
   if(button){element.disabled=old;element.removeAttribute('aria-busy');}
   else{element.innerHTML=old;element.removeAttribute('aria-live');}
  }
 };
}
async function changeStatus(id,next,confirmed=false,reviewTests=null){if(pendingVisitTransitions.has(id))return;if(next==='Muestras tomadas'&&!confirmed){openSamplesReview(id);return}if(!cloud.ready){say('Conecta la agenda con Supabase antes de actualizar estados.');return}let v=visits.find(x=>x.id===id);if(!v)return;const staff=['admin','clinician','reception'].includes(cloud.role)&&!isMyAssignedDomicile(v);if(staff&&next!=='Cancelado'){say('Agenda no acepta ni rechaza domicilios ni actualiza el progreso de campo. Esa respuesta corresponde al flebotomista asignado.');return}if(staff&&next==='Cancelado'&&!['Pendiente de asignación','Pendiente de aceptación','Aceptado','Reprogramado'].includes(v.status)){say('Este domicilio ya inició su ejecución o está cerrado y no puede cancelarse desde Agenda.');return}let flow={'Pendiente de asignación':['Cancelado'],'Pendiente de aceptación':['Aceptado','Rechazado','Cancelado'],'Aceptado':['En camino','Cancelado','Reprogramado'],'En camino':['En domicilio','Paciente ausente','Paciente rechazó la toma','No realizado'],'En domicilio':['Muestras tomadas','Paciente ausente','Paciente rechazó la toma','No realizado'],'Muestras tomadas':['Finalizado'],'Reprogramado':['Pendiente de aceptación','Cancelado'],'No realizado':['Reprogramado','Cancelado'],'Paciente ausente':['Reprogramado','Cancelado'],'Paciente rechazó la toma':['Reprogramado','Cancelado']};if(!(flow[v.status]||[]).includes(next)&&!(confirmed&&next==='Muestras tomadas'&&v.status===next)){say('Cambio de estado no permitido.');return}if(['Muestras tomadas','Finalizado'].includes(next)){const activeTests=(reviewTests||v.tests||[]).filter(t=>!String(t.notes||'').includes('[CORRECCION: RETIRADA]'));if(!activeTests.length||activeTests.some(t=>!['Pendiente','Tomada','No tomada'].includes(t.status))){say('Registra un estado válido para cada prueba activa antes de continuar.');return false}}if(['Rechazado','Cancelado','No realizado','Paciente ausente','Paciente rechazó la toma'].includes(next)){let reason=next==='Rechazado'?'El flebotomista no puede realizar el domicilio.':prompt(next==='Cancelado'&&['admin','clinician','reception'].includes(cloud.role)?'Indica por qué el paciente solicitó cancelar el domicilio:':'Indica el motivo u observación:');if(next!=='Rechazado'&&(!reason||!reason.trim()))return;v.reason=(reason||'').trim()}const actionMessage=$('hvFieldActionMessage');if(actionMessage){actionMessage.textContent='Guardando cambio a '+next+'…';actionMessage.style.color='';}
 const fieldMove=(v.status==='Aceptado'&&next==='En camino')||(v.status==='En camino'&&next==='En domicilio');
 const draftActor=fieldMove?verifiedHomeVisitActor():null;
 const durable=fieldMove&&saveHomeFieldDraft(draftActor,id,v.status,next,v.cloudUpdatedAt);
 if(actionMessage&&durable)actionMessage.textContent=homeVisitDisplayStatus(next)+' · Pendiente de sincronizar';
 pendingVisitTransitions.add(id);
 const restorePending=markVisitTransitionPending(id,next,durable);
 try{
 let prev=v.status,prevReason=v.reason,prevCompleted=v.completedAt,prevTests=v.tests;if(reviewTests&&next==='Muestras tomadas')v.tests=reviewTests.map(t=>({...t}));v.status=next;if(next==='Finalizado')v.completedAt=new Date().toISOString();log(v,'Estado actualizado',homeVisitDisplayStatus(prev)+' → '+homeVisitDisplayStatus(next)+(next==='Muestras tomadas'?' · Tomadas: '+v.tests.filter(t=>t.status==='Tomada').length+' · No tomadas: '+v.tests.filter(t=>t.status==='No tomada'&&!String(t.notes||'').includes('[CORRECCION: RETIRADA]')).length:'')+(reviewTests&&next==='Muestras tomadas'?' · '+reviewTests.map(t=>{const old=(prevTests||[]).find(x=>x.id===t.id);return old&&old.status!==t.status?(t.name||'Prueba')+': '+old.status+' a '+t.status:''}).filter(Boolean).join('; '):'')+(v.reason?' · '+v.reason:''));const startedAt=performance.now();
 if(durable?.eventId&&v.events[0])v.events[0].id=durable.eventId;
 const saved=await save(v,{skipTests:next!=='Muestras tomadas',testsFirst:['Muestras tomadas','Finalizado'].includes(next),...(fieldMove?{expectedFieldStatus:prev}:{})});
 if(saved&&durable)clearHomeFieldDraft(draftActor,id);
 window.FleboEngine?.record('domicilios.status-save',performance.now()-startedAt,saved);
 if(saved){if(next==='Muestras tomadas'){const current=visits.find(x=>x.id===id);if(current&&current!==v){current.status=next;current.tests=v.tests;current.events=v.events;}selected=id;detailOpen=true;const dialog=document.querySelector('body > .hv-detail-backdrop .hv-detail-dialog');if(dialog)delete dialog.dataset.hvTrackingSignature;}if(next==='Aceptado'||next==='Rechazado'){closeAssignmentOverlays();dismissedInvitationId=id;const current=visits.find(x=>x.id===id)||v;current.status=next;current.assignmentStatus=next==='Aceptado'?'accepted':'rejected';if(current!==v){v.status=current.status;v.assignmentStatus=current.assignmentStatus;}selected=id;}if(next==='Finalizado'){selected='';detailOpen=false;setTab('history')}else render()}else{v.status=prev;v.reason=prevReason;v.completedAt=prevCompleted;v.tests=prevTests;v.events.shift();render();
 const failed=$('hvFieldActionMessage');if(failed){failed.textContent=durable?(save.lastErrorCode==='TALCSYS_VISIT_CONFLICT'?'Conflicto: el domicilio cambió en el servidor. Se conservó el borrador, sin sobrescribir.':'Cambio conservado en este teléfono. Abre la ficha para reintentar la sincronización.'):'No se confirmó el cambio de estado. Revisa el mensaje de error de la agenda.';failed.style.color='#a33e47';}
 
 }
 return saved;
 }finally{restorePending();pendingVisitTransitions.delete(id)}
}async function addTests(id){
 if(!cloud.ready){say('Conecta la agenda con Supabase antes de agregar pruebas.');return}
 let v=visits.find(x=>x.id===id);if(!v)return;
 let ids=moreTestSelection.slice();if(!ids.length){say('Selecciona pruebas del catálogo central.');return}
 const restoringOriginal=(v.tests||[]).length===0;
 const selected=ids.map(testId=>catalog().find(x=>x.id===testId));
 if(selected.some((t,i)=>!t||!asUuid(ids[i]))){say('Una de las pruebas ya no está disponible en el catálogo central. Búscala nuevamente y selecciónala.');return}
 selected.forEach((t,i)=>v.tests.push({id:crypto.randomUUID(),testId:ids[i],serviceId:ids[i],name:t.name,sample:t.sample||'',vessel:t.vessel||'',colorName:t.colorName||'',fasting:t.fasting||'',conditions:t.conditions||'',instructions:t.instructions||'',volume:t.volume||'',method:t.method||'',color:t.color||'',shape:t.shape||'tube',catalogSnapshot:serviceFields(t),status:'Pendiente',source:restoringOriginal?'original':'adicional',addedBy:actor()}));
 log(v,restoringOriginal?'Pruebas solicitadas restauradas desde el catálogo':'Pruebas adicionales agregadas',ids.length+' prueba(s)');
 moreTestSelection=[];if(await save(v))render();
}
async function testStatus(id,tid,next){if(!cloud.ready){say('Conecta la agenda con Supabase antes de actualizar pruebas.');return}let v=visits.find(x=>x.id===id),t=v&&v.tests.find(x=>x.id===tid);if(!t)return;let note=t.notes||'';if(next==='No tomada'){const entered=prompt('Indica por qué no se pudo tomar esta prueba (opcional):',note);note=entered===null?note:String(entered).trim()}t.status=next;t.notes=next==='No tomada'?note:'';t.statusAt=new Date().toISOString();t.statusBy=actor();log(v,'Estado de prueba',t.name+' · '+next+(t.notes?' · '+t.notes:''));if(await save(v))render()}
function technicianFieldScreen(v){
 const id=v.id,canWork=['Aceptado','En camino','En domicilio','Muestras tomadas'].includes(v.status);
 const plannedNotice=v.autoAssigned?'<p class="hv-help">Agenda programada: este domicilio ya está asignado y no requiere aceptación manual.</p>':'';
 const action=(next,label,cls='primary')=>'<button class="btn '+cls+' hv-field-action" type="button" onclick="hvStatus(\''+id+'\',\''+next+'\')">'+label+'</button>';
 const tests=(v.tests||[]).map(t=>'<article class="hv-field-test"><div class="hv-field-test-top"><div><b>'+esc(t.name)+'</b><small>'+esc(t.sample||'Muestra no especificada')+' · '+esc(t.vessel||'Recipiente no especificado')+'</small></div><span class="hv-field-test-state '+(t.status==='Tomada'?'ok':t.status==='No tomada'?'bad':'wait')+'">'+esc(t.status||'Pendiente')+'</span></div>'+(t.colorName?'<small>Color: '+esc(t.colorName)+'</small>':'')+(t.volume?'<small>Volumen: '+esc(t.volume)+'</small>':'')+(t.fasting?'<small>Preparación: '+esc(t.fasting)+'</small>':'')+(t.conditions?'<small>Condiciones: '+esc(t.conditions)+'</small>':'')+(t.instructions?'<small>Indicaciones: '+esc(t.instructions)+'</small>':'')+(t.notes?'<small class="hv-field-note">Observación: '+esc(t.notes)+'</small>':'')+(canWork&&['En domicilio','En camino'].includes(v.status)?'<label class="hv-field-select">Resultado de esta prueba<select onchange="hvTestStatus(\''+id+'\',\''+t.id+'\',this.value)"><option '+(t.status==='Pendiente'?'selected':'')+'>Pendiente</option><option '+(t.status==='Tomada'?'selected':'')+'>Tomada</option><option '+(t.status==='No tomada'?'selected':'')+'>No tomada</option></select></label>':'')+'</article>').join('');
 const resultCounts=homeVisitResultSummary(v.tests);const totals={};(v.tests||[]).forEach(t=>{const k=t.vessel||'Sin recipiente';totals[k]=(totals[k]||0)+Number(t.quantity||1)});
 const summary=Object.entries(totals).map(([name,n])=>'<span class="hv-field-vessel"><b>'+n+'</b><small>'+esc(name)+'</small></span>').join('');
 let actions='';
 if(v.status==='Pendiente de aceptación'&&v.assignmentStatus==='invited')actions=action('Aceptado','Aceptar domicilio y ver datos')+action('Rechazado','Rechazar asignación','danger');
 else if(v.status==='Aceptado')actions=action('En camino','Iniciar desplazamiento');
 else if(v.status==='En camino')actions=action('En domicilio','Confirmar llegada')+action('Paciente ausente','Paciente ausente','')+action('Paciente rechazó la toma','Paciente rechazó','danger')+action('No realizado','No se pudo realizar','danger');
 else if(v.status==='En domicilio')actions=action('Muestras tomadas','Revisar y confirmar muestras')+action('Paciente ausente','Paciente ausente','')+action('Paciente rechazó la toma','Paciente rechazó','danger')+action('No realizado','No se pudo realizar','danger');
 else if(v.status==='Muestras tomadas')actions=action('Muestras tomadas','Corregir muestras')+action('Finalizado','Finalizar domicilio');
 else if(canReopenHomeVisit(v))actions='<button class="btn hv-field-action" type="button" onclick="hvReopenHomeVisit(\''+id+'\')">Reabrir operativamente</button>';
 if(canRestorePreviousClosure(v))actions='<button class="btn hv-field-action primary" type="button" onclick="hvRestorePreviousClosure(\''+id+'\')">Restaurar cierre anterior</button>'+actions;
 const locked=v.status==='Pendiente de aceptación'&&v.assignmentStatus!=='accepted';
 if(v.assignmentStatus==='rejected'||v.status==='Rechazado')return '<div class="hv-field-screen"><div class="hv-field-banner"><span>ASIGNACIÓN RECHAZADA</span><h2>Has rechazado este domicilio</h2><p>La información del paciente permanece protegida. Coordinación puede asignarte otra visita.</p></div></div>';
 if(locked){
  if(dismissedInvitationId===id)return '<div class="hv-field-screen"><div class="hv-field-banner"><span>ASIGNACIÓN PENDIENTE</span><h2>Tienes un domicilio por confirmar</h2><p>'+dateLabel(v.scheduledDate)+' · '+esc(v.scheduledTime)+'</p></div><p class="hv-help">Los datos del paciente y la dirección permanecen protegidos hasta que aceptes.</p><button type="button" class="btn primary" onclick="hvReopenInvitation(\''+id+'\')">Revisar invitación</button></div>';
  return '<div class="hv-field-screen"><div class="hv-assignment-overlay" role="presentation"><section class="hv-assignment-modal" role="dialog" aria-modal="true" aria-labelledby="hvAssignmentTitle"><div class="hv-assignment-icon">⌂</div><span class="eyebrow">NUEVA ASIGNACIÓN</span><h2 id="hvAssignmentTitle">Domicilio pendiente de aprobación</h2><p>Se te ha asignado un domicilio y necesitamos que confirmes si puedes realizarlo.</p><div class="hv-assignment-time"><small>Fecha y hora programadas</small><b>'+dateLabel(v.scheduledDate)+' · '+esc(v.scheduledTime)+'</b><small class="hv-priority-label hv-priority-'+priorityDb(v.priority)+'">Prioridad: '+priorityLabel(v.priority)+'</small></div><p class="hv-assignment-privacy">Por privacidad, el nombre del paciente, la dirección y las pruebas se mostrarán después de aceptar.</p><div class="hv-assignment-actions"><button type="button" class="btn primary" onclick="hvStatus(\''+id+'\',\'Aceptado\')">✓ Aceptar domicilio</button><button type="button" class="btn danger" onclick="hvStatus(\''+id+'\',\'Rechazado\')">Rechazar domicilio</button></div><button type="button" class="hv-assignment-later" onclick="hvDismissInvitation(\''+id+'\')">Responder más tarde</button></section></div></div>';
 }
 const documents=(v.documents||[]).map(d=>'<div class="hv-doc-row"><span>📎 <b>'+esc(d.file_name||'Orden médica')+'</b><small>Documento privado adjunto</small></span><button class="btn small" type="button" onclick="hvOpenDocument(\''+id+'\',\''+d.id+'\')">Ver orden original</button></div>').join('');
 const events=(v.events||[]).slice(0,8).map(e=>'<div class="hv-event"><b>'+esc(e.action)+'</b><small>'+esc(new Date(e.at).toLocaleString('es-PA'))+'</small><span>'+esc(e.detail||'')+'</span></div>').join('');
 return '<div class="hv-field-screen">'+plannedNotice+'<div class="hv-field-banner"><span>MI VISITA · '+esc(v.id.slice(0,8).toUpperCase())+'</span><h2>'+esc(v.patientName||'Paciente')+'</h2><p>'+dateLabel(v.scheduledDate)+' · '+esc(v.scheduledTime)+'</p><div class="hv-field-current">'+statusBadge(v.status)+' <span class="hv-priority-label hv-priority-'+priorityDb(v.priority)+'">Prioridad: '+priorityLabel(v.priority)+'</span></div></div><section class="hv-field-card"><h3>Paciente y ubicación</h3><div class="hv-field-info"><div><small>Documento</small><b>'+esc(v.document||'No registrado')+'</b></div><div><small>Teléfono</small><b>'+(v.phone?'<a href="tel:'+esc(v.phone)+'">'+esc(v.phone)+'</a>':'No registrado')+'</b></div><div class="wide"><small>Dirección completa</small><b>'+esc(v.address||'Sin dirección')+'</b></div></div><a class="btn hv-field-map" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(v.address||'')+'">Abrir ubicación en Google Maps</a></section><section class="hv-field-card"><div class="hv-field-section-head"><h3>Pruebas y recipientes</h3><span>'+(v.tests||[]).length+' pruebas</span></div><p class="hv-help">Tomadas: '+resultCounts.taken+' · No tomadas: '+resultCounts.notTaken+' · Pendientes: '+resultCounts.pending+'</p><div class="hv-field-vessels">'+(summary||'<small>Sin recipientes registrados</small>')+'</div><div class="hv-field-tests">'+(tests||'<div class="hv-empty">No hay pruebas asociadas a esta visita.</div>')+'</div></section><section class="hv-field-card"><h3>Documento original</h3><p class="hv-help">Verifica las pruebas solicitadas contra el documento adjunto antes de la toma.</p><div class="hv-doc-list">'+(documents||'<div class="hv-empty">Este domicilio no tiene una orden adjunta.</div>')+'</div></section><section class="hv-field-card"><h3>Observaciones de campo</h3><textarea id="hvFieldObservation" rows="3" placeholder="Incidencias, condiciones de acceso u observaciones de la toma…"></textarea><button class="btn" type="button" onclick="hvSaveFieldObservation(\''+id+'\')">Guardar observación</button></section><section class="hv-field-card"><h3>Acciones de la visita</h3><div class="hv-field-actions">'+actions+'</div><p id="hvFieldActionMessage" role="status" aria-live="polite" class="hv-help"></p></section><section class="hv-field-card"><h3>Actividad reciente</h3><div class="hv-timeline">'+(events||'Sin actividad registrada')+'</div></section></div>';
}
async function saveFieldObservation(id){if(!cloud.ready){say('Necesitas conexión para guardar la observación.');return}const v=visits.find(x=>x.id===id),input=$('hvFieldObservation'),note=input?.value.trim();if(!v||!note){say('Escribe una observación antes de guardar.');return}log(v,'Observación de campo',note);if(await save(v)){render();say('Observación registrada en el historial del domicilio.')}}
function detail(v){if(!v)return'<div class="hv-empty">Selecciona un domicilio.</div>';if(cloud.role==='technician'||isMyAssignedDomicile(v))return technicianFieldScreen(v);const awaitingTechnicianDecision=cloud.role==='technician'&&v.assignmentStatus==='invited'&&v.status==='Pendiente de aceptación';if(awaitingTechnicianDecision){return '<div class="hv-detail-head"><div><div class="eyebrow">NUEVA ASIGNACIÓN</div><h2>Domicilio pendiente de tu respuesta</h2><small>Fecha: '+dateLabel(v.scheduledDate)+' · Hora: '+esc(v.scheduledTime)+'</small></div>'+statusBadge(v.status)+'</div><p class="hv-help">Revisa la fecha y la hora y confirma si puedes realizar este servicio. Por privacidad, los datos del paciente, la dirección y las pruebas se mostrarán únicamente después de aceptar.</p><div class="hv-actions"><button class="btn primary" onclick="hvStatus(\''+v.id+'\',\'Aceptado\')">Aceptar domicilio y ver detalles</button><button class="btn danger" onclick="hvStatus(\''+v.id+'\',\'Rechazado\')">Rechazar domicilio</button></div></div>';}let buttons='';
const canAgendaCancel=['Pendiente de asignación','Pendiente de aceptación','Aceptado','Reprogramado'].includes(v.status);
if(canCorrectClosedVisit(v))buttons='<button class="btn primary" type="button" onclick="hvCorrectClosedVisit(\''+v.id+'\')">Reabrir expediente · Corregir muestras</button>';
if(canAssignUnassignedVisit(v))buttons+='<button class="btn primary" type="button" data-hv-assign="'+esc(v.id)+'" onclick="hvOpenHomeVisitAssignment(this.dataset.hvAssign)">Asignar responsable</button>';
if(canAgendaCancel)buttons+='<button class="btn danger" onclick="hvStatus(\''+v.id+'\',\'Cancelado\')">Cancelar por solicitud del paciente</button>';
;let tests=v.tests.map(t=>'<div class="hv-test"><span><b>'+esc(t.name)+'</b><small>'+'Muestra: '+esc(t.sample||'No configurada')+' · Recipiente: '+esc(t.vessel||'No configurado')+(t.colorName?' · Color: '+esc(t.colorName):'')+'</small>'+(t.fasting?'<small>Ayuno / preparación: '+esc(t.fasting)+'</small>':'')+(t.conditions?'<small>Condiciones de toma: '+esc(t.conditions)+'</small>':'')+(t.instructions?'<small>Indicaciones: '+esc(t.instructions)+'</small>':'')+(t.notes?'<small>Observación de no toma: '+esc(t.notes)+'</small>':'')+(t.volume?'<small>Volumen: '+esc(t.volume)+'</small>':'')+'<small>'+(t.source==='adicional'?'Adicional':'Original')+'</small></span><select onchange="hvTestStatus(\''+v.id+'\',\''+t.id+'\',this.value)"><option '+(t.status==='Pendiente'?'selected':'')+'>Pendiente</option><option '+(t.status==='Tomada'?'selected':'')+'>Tomada</option><option '+(t.status==='No tomada'?'selected':'')+'>No tomada</option></select></div>').join('');let totals={};v.tests.forEach(t=>totals[t.vessel||'Sin recipiente']=(totals[t.vessel||'Sin recipiente']||0)+1);let chips=Object.keys(totals).map(k=>'<span class="hv-chip">'+esc(k)+': <b>'+totals[k]+'</b></span>').join('');let events=v.events.map(e=>'<div class="hv-event"><b>'+esc(e.action)+'</b><small>'+esc(new Date(e.at).toLocaleString('es-PA'))+' · '+esc(e.by)+'</small><span>'+esc(e.detail)+'</span></div>').join('');return '<div class="hv-detail-head"><div><div class="eyebrow">DETALLE DEL SERVICIO</div><h2>'+esc(v.patientName)+'</h2><small>'+esc(v.id)+' · '+dateLabel(v.scheduledDate)+' · '+esc(v.scheduledTime)+'</small><div class="hv-priority-label hv-priority-'+priorityDb(v.priority)+'">Prioridad: '+priorityLabel(v.priority)+'</div></div>'+statusBadge(v.status)+'</div><div class="hv-info"><div><small>Teléfono</small><b>'+esc(v.phone||'—')+'</b></div><div><small>Responsable</small><b>'+esc(v.assignedTo||'Sin asignar')+'</b></div><div class="wide"><small>Dirección</small><b>'+esc(v.address)+'</b></div></div><div class="hv-actions">'+buttons+'</div><h3>Pruebas y recipientes</h3><div>'+(tests||'<div class="hv-empty">Este domicilio no tiene pruebas guardadas. Añádelas desde el catálogo compartido.</div>')+'</div><div class="hv-chips">'+chips+'</div><div class="hv-more"><label>Agregar pruebas adicionales</label>'+testPicker('hvMoreTests')+'<button class="btn" onclick="hvAddTests(\''+v.id+'\')">＋ Agregar pruebas</button></div><h3>Documentos adjuntos</h3><div class="hv-doc-list">'+((v.documents||[]).map(d=>'<div class="hv-doc-row"><span>📎 <b>'+esc(d.file_name)+'</b><small>'+(Number(d.file_size||0)/1024).toFixed(0)+' KB</small></span><button class="btn small" type="button" onclick="hvOpenDocument(\''+v.id+'\',\''+d.id+'\')">Abrir</button></div>').join('')||'<div class="hv-empty">No hay documentos adjuntos.</div>')+'</div><div class="hv-doc-upload"><input type="file" id="hvDocumentFile" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.xlsm,.csv,.txt"><button class="btn" type="button" onclick="hvUploadDocument(\''+v.id+'\')">＋ Adjuntar documento</button><small>PDF, fotos, Word, Excel, CSV o TXT · hasta 50 MB · archivo privado</small></div><h3>Historial de actividad</h3><div class="hv-timeline">'+(events||'Sin movimientos')+'</div>'}
function additionalPatientsPanel(v){
 const rows=v.additionalPatients||[];
 const manager=['admin','clinician','reception'].includes(cloud.role);
 const list=rows.length?rows.map(p=>'<article class="hv-additional-row"><div><b>'+esc([p.first_name,p.last_name].filter(Boolean).join(' '))+'</b><small>'+esc(p.document_number||'Sin identificación')+' · '+esc(p.phone||'Sin teléfono')+'</small><small>Estado: '+(p.status==='pending_review'?'Pendiente de revisión':p.status==='approved'?'Aprobado':'Rechazado')+'</small>'+(p.requested_tests?.length?'<small>Pruebas: '+esc(p.requested_tests.map(t=>t.name||t).join(', '))+'</small>':'')+(p.review_note?'<small>Observación: '+esc(p.review_note)+'</small>':'')+'</div>'+(manager&&p.status==='pending_review'?'<div class="hv-additional-actions"><button class="btn primary small" onclick="hvReviewAdditionalPatient(\''+p.id+'\',\'approved\')">Aprobar</button><button class="btn danger small" onclick="hvReviewAdditionalPatient(\''+p.id+'\',\'rejected\')">Rechazar</button></div>':'')+'</article>').join(''):'<div class="hv-empty">Todavía no hay pacientes adicionales registrados.</div>';
 const canAdd=cloud.role==='technician'||manager,formOpen=additionalFormOpenFor===v.id;
 return '<section class="hv-additional-panel"><div class="hv-additional-heading"><div><h3>Pacientes adicionales de esta visita</h3><p class="hv-help">Los pacientes registrados por Campo quedan pendientes de revisión. Oficina debe aprobarlos antes de incorporarlos al proceso administrativo y de facturación.</p></div>'+(canAdd?'<button class="btn primary hv-additional-toggle" type="button" aria-expanded="'+String(formOpen)+'" onclick="hvToggleAdditionalPatientForm(\''+v.id+'\')">'+(formOpen?'Cerrar formulario':'＋ Añadir paciente')+'</button>':'')+'</div>'+list+(canAdd?'<div class="hv-additional-form" '+(formOpen?'':'hidden')+'><h4>Registrar paciente adicional</h4><div class="fields"><div class="field"><label>Nombre *</label><input id="hvExtraFirst" autocomplete="given-name"></div><div class="field"><label>Apellido *</label><input id="hvExtraLast" autocomplete="family-name"></div><div class="field"><label>Cédula / documento</label><input id="hvExtraDoc"></div><div class="field"><label>Fecha de nacimiento</label><input id="hvExtraBirth" type="date"></div><div class="field"><label>Teléfono</label><input id="hvExtraPhone" type="tel"></div><div class="field"><label>Correo</label><input id="hvExtraEmail" type="email"></div><div class="field"><label>Dirección</label><input id="hvExtraAddress" autocomplete="street-address"></div><div class="field wide"><label for="hvExtraTestsSearch">Pruebas solicitadas</label>'+testPicker('hvExtraTests')+'</div></div><button class="btn primary" onclick="hvAddAdditionalPatient(\''+v.id+'\')">Enviar paciente para revisión</button></div>':'')+'</section>';
}
function bindExtraTestPicker(){
 const prefix='hvExtraTests',input=$(prefix+'Search');
 if(!input||input.dataset.bound)return;
 const wrap=input.closest('.hv-test-picker');
 input.dataset.bound='1';
 const refresh=()=>drawTestPicker(prefix,input.value,true);
 input.addEventListener('input',refresh);
 input.addEventListener('focus',refresh);
 input.addEventListener('keydown',event=>{
  if(event.key==='Escape')drawTestPicker(prefix,input.value,false);
 });
 wrap.addEventListener('click',event=>{
  const button=event.target.closest('[data-add-test],[data-remove-test]');
  if(!button)return;
  event.stopPropagation();
  toggleTest(prefix,button.dataset.addTest||button.dataset.removeTest);
  input.focus();
 });
 wrap.addEventListener('focusout',event=>{
  if(event.relatedTarget&&!wrap.contains(event.relatedTarget))drawTestPicker(prefix,input.value,false);
 });
 drawTestPicker(prefix,input.value,false);
}
function toggleAdditionalPatientForm(visitId){extraTestSelection=[];additionalFormOpenFor=additionalFormOpenFor===visitId?'':visitId;render();if(additionalFormOpenFor){const input=$('hvExtraFirst');if(input)input.focus()}}
window.hvToggleAdditionalPatientForm=toggleAdditionalPatientForm;
const savingAdditionalPatients=new Set();
async function addAdditionalPatient(visitId){
 if(savingAdditionalPatients.has(visitId))return;
 if(!cloud.ready||!cloud.client){say('Conecta la agenda antes de registrar pacientes adicionales.');return}
 const v=visits.find(x=>x.id===visitId);if(!v)return;
 const first=$('hvExtraFirst')?.value.trim(),last=$('hvExtraLast')?.value.trim();
 if(!first||!last){say('Completa el nombre y apellido del paciente.');return}
 savingAdditionalPatients.add(visitId);
 try{
  const requestedTests=extraTestSelection.map(id=>{
   const service=catalog().find(test=>test.id===id);
   if(!service)throw new Error('Una prueba seleccionada ya no está en el catálogo. Vuelve a seleccionarla.');
   return {service_id:id,name:service.name,code:service.code||''};
  });
  const row={workspace_id:cloud.workspaceId,home_visit_id:visitId,document_number:$('hvExtraDoc').value.trim()||null,first_name:first,last_name:last,birth_date:$('hvExtraBirth').value||null,phone:$('hvExtraPhone').value.trim()||null,email:$('hvExtraEmail').value.trim()||null,address:$('hvExtraAddress').value.trim()||null,requested_tests:requestedTests,created_by:cloud.user.id,status:'pending_review'};
  const result=await cloud.client.from('home_visit_additional_patients').insert(row).select('id').single();
  if(result.error)throw result.error;
  log(v,'Paciente adicional enviado a revisión',first+' '+last);
  extraTestSelection=[];additionalFormOpenFor='';
  render();
  try{await loadCloudVisits();}catch(error){
   cloudNotice('Paciente adicional guardado. No se pudo actualizar la lista: '+error.message,true);
  }
  say('Paciente adicional registrado. Quedó pendiente de revisión por Oficina.');
 }catch(e){say('No se pudo registrar el paciente adicional: '+(e.message||'error'));cloudNotice('Error al registrar paciente adicional: '+(e.message||'error'),true)}
 finally{savingAdditionalPatients.delete(visitId);}
}
async function reviewAdditionalPatient(id,status){
 if(!['admin','clinician','reception'].includes(cloud.role)){say('Solo Oficina puede revisar pacientes adicionales.');return}
 if(!['approved','rejected'].includes(status)){say('Estado de revisión no válido.');return}
 const note=status==='rejected'?prompt('Indica el motivo del rechazo:'):null;
 if(status==='rejected'&&(!note||!note.trim()))return;
 try{
  const result=await cloud.client.rpc('review_home_visit_additional_patient',{p_additional_patient_id:id,p_status:status,p_review_note:note?note.trim():null});
  if(result.error)throw result.error;
  const v=visits.find(x=>(x.additionalPatients||[]).some(p=>p.id===id));
  if(v)log(v,status==='approved'?'Paciente adicional aprobado y vinculado al expediente':'Paciente adicional rechazado',id);
  await loadCloudVisits();render();
  say(status==='approved'?'Paciente aprobado y vinculado al expediente central.':'Paciente adicional rechazado.');
 }catch(e){say('No se pudo guardar la revisión: '+(e.message||'error'));cloudNotice('Error al revisar paciente adicional: '+(e.message||'error'),true)}
}

/* Variante C referencia: estado real, privacidad y acciones clínicas originales. */
const hvReferenceStatusGroups={
 pending:['Pendiente de asignación','Pendiente de aceptación'],
 accepted:['Aceptado'],
 route:['En camino','En domicilio','Muestras tomadas']
};
function hvReferenceSetQuick(value){
 if(!Object.hasOwn(hvReferenceStatusGroups,value))return;
 referenceQuickStatus=referenceQuickStatus===value?'':value;
 activeTab='agenda';
 render();
}
function hvReferenceRoute(id){
 const v=visits.find(x=>x.id===id);if(!v)return;
 if(cloud.role==='technician'&&v.assignmentStatus!=='accepted'){
  say('La ruta estará disponible después de aceptar este domicilio.');return;
 }
 if(!v.address){say('Esta visita todavía no tiene dirección confirmada.');return;}
 window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(v.address),
  '_blank','noopener,noreferrer');
}
function hvReferenceStatus(s){
 if(['Pendiente de aceptación','Pendiente de asignación'].includes(s))return ['Pendiente','pending'];
 if(s==='Aceptado')return ['Aceptado','accepted'];
 if(s==='En camino')return ['En camino','route'];
 if(s==='En domicilio')return ['En domicilio','arrived'];
 if(s==='Muestras tomadas')return [homeVisitDisplayStatus(s),'arrived'];
 if(s==='Finalizado')return [homeVisitDisplayStatus(s),'done'];
 return [s||'Sin estado','other'];
}
function hvReferenceHour(time){
 const m=/^(\d{1,2}):(\d{2})/.exec(String(time||''));
 if(!m)return String(time||'Hora pendiente');
 const hour=Number(m[1]);if(hour>23)return String(time);
 return String(hour%12||12).padStart(2,'0')+':'+m[2]+(hour>=12?' p. m.':' a. m.');
}

const HV_ARCHIVE_STATES=new Set(['Pendiente de asignación','Pendiente de aceptación','Cancelado','Rechazado','No realizado','Paciente ausente','Paciente rechazó la toma','Muestras tomadas','Finalizado']);
function canArchiveVisit(v){
 return !!(v&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&HV_ARCHIVE_STATES.has(v.status)&&
  (cloud.role==='admin'||(typeof window.fleboCan==='function'&&window.fleboCan('domicilios','delete'))));
}
function canReopenHomeVisit(v){
 return !!(v&&cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&!v.historySummaryOnly&&v.status==='Finalizado'&&v.assignmentStatus==='accepted'&&isMyAssignedDomicile(v));
}
async function reopenHomeVisit(id){
 if(pendingVisitTransitions.has(id))return false;
 let v=visits.find(x=>x.id===id);
 if(!v){try{await loadCloudVisits({forceFull:true});v=visits.find(x=>x.id===id)}catch(error){say('No se pudo consultar el domicilio en la nube.');return false}}
 if(!canReopenHomeVisit(v)){say('Solo el responsable de la asignación vigente puede reabrir un domicilio finalizado.');return false}
 const reason=prompt('Motivo de reapertura del domicilio (obligatorio):','');
 if(!reason||!reason.trim())return false;
 if(!window.confirm('¿Reabrir operativamente este domicilio? Dejará de estar finalizado y deberá cerrarse nuevamente.'))return false;
 pendingVisitTransitions.add(id);
 const restore=markVisitTransitionPending(id,'En domicilio');
 try{
  const draft={...v,status:'En domicilio',completedAt:null,events:(v.events||[]).map(e=>({...e}))};
  log(draft,'Domicilio reabierto','Finalizado → En domicilio · Motivo: '+reason.trim()+(v.completedAt?' · Cierre anterior: '+v.completedAt:''));
  if(!await save(draft,{skipTests:true,reopen:true}))return false;
  const current=visits.find(x=>x.id===id);
  if(current){current.status=draft.status;current.completedAt=null;current.events=draft.events;}
  historyCloudVisits=historyCloudVisits.filter(x=>x.id!==id);
  activeTab='agenda';referenceQuickStatus='';selected=id;detailOpen=true;
  render();say('Domicilio reabierto. Corrige los resultados y vuelve a finalizarlo.');
  await openSamplesReview(id);
  return true;
 }finally{restore();pendingVisitTransitions.delete(id)}
}
window.hvReopenHomeVisit=reopenHomeVisit;
function canCorrectClosedVisit(v){
 return !!(v&&cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&!v.historySummaryOnly&&v.status==='Finalizado'&&(cloud.role==='admin'||(typeof window.fleboCan==='function'&&window.fleboCan('domicilios','edit')&&window.fleboCan('domicilios','manage'))));
}
async function loadVisitForHistoryAction(id){
 const w=cloud.workspaceId,u=cloud.user?.id;
 if(!cloud.ready||!w||!u)return null;
 const rows=await fetchHomeVisitRows([id]);
 if(w!==cloud.workspaceId||u!==cloud.user?.id)return null;
 const row=rows.find(x=>String(x.id)===String(id));if(!row)return null;
 const fresh=dbVisit(row);
 (fresh.events||[]).forEach(e=>persistedEventIds.add(e.id));
 visits=visits.filter(x=>x.id!==fresh.id).concat(fresh);
 return fresh;
}
async function openClosedVisitCorrection(id){
 try{
  const v=await loadVisitForHistoryAction(id);
  if(!canCorrectClosedVisit(v)){say('No tienes permiso para corregir este expediente finalizado.');return;}
  const reason=prompt('Motivo de corrección del expediente (obligatorio):','Corregir resultado de toma');
  if(!reason||!reason.trim())return;
  selected=id;detailOpen=true;render();
  await openSamplesReview(id,reason.trim());
 }catch(error){say('No se pudo abrir el expediente: '+(error?.message||'Error de conexión'))}
}
async function saveClosedSampleReview(id,original,draft,reason,eventId){
 const v=visits.find(x=>x.id===id);
 if(!canCorrectClosedVisit(v)||!reason.trim())throw new Error('No tienes permiso para corregir este expediente.');
 const c=cloud.client,w=cloud.workspaceId,u=cloud.user.id;
 const visit=await c.from('home_visits').select('id,status,archived_at').eq('workspace_id',w).eq('id',id).maybeSingle();
 if(visit.error)throw visit.error;
 if(visit.data?.status!=='completed'||visit.data?.archived_at)throw new Error('El domicilio ya no está finalizado o fue archivado.');
 const read=async()=>{const r=await c.from('home_visit_tests').select('id,status,notes').eq('workspace_id',w).eq('home_visit_id',id);if(r.error)throw r.error;return new Map((r.data||[]).map(t=>[t.id,t]));};
 const before=await read(),changes=[];
 if(original.length!==draft.length||before.size!==original.length)throw new Error('La solicitud cambió; vuelve a abrirla.');
 for(const old of original){
  const next=draft.find(t=>t.id===old.id),remote=before.get(old.id);
  if(!next||!remote)throw new Error('La solicitud cambió; vuelve a abrirla.');
  const retired=String(old.notes||'').includes('[CORRECCION: RETIRADA]');
  if(retired){if(next.status!==old.status||(next.notes||'')!==(old.notes||''))throw new Error('Una prueba retirada es de solo lectura.');continue;}
  if(!['Pendiente','Tomada','No tomada'].includes(next.status))throw new Error('Confirma un estado válido para cada resultado activo.');
  if(next.status===old.status&&(next.notes||'')===(old.notes||''))continue;
  const desired=testToDb[next.status],notes=next.notes||null;
  if(remote.status!==desired||(remote.notes||'')!==(notes||'')){
   if(remote.status!==testToDb[old.status]||(remote.notes||'')!==(old.notes||''))throw new Error('Otra persona modificó una prueba. Vuelve a abrir el expediente.');
   let query=c.from('home_visit_tests').update({status:desired,notes}).eq('id',old.id).eq('workspace_id',w).eq('home_visit_id',id).eq('status',remote.status);
   query=remote.notes===null?query.is('notes',null):query.eq('notes',remote.notes);
   const saved=await query.select('id,status,notes').maybeSingle();if(saved.error)throw saved.error;if(saved.data?.status!==desired||(saved.data?.notes||'')!==(notes||''))throw new Error('No se confirmó la corrección de una prueba.');
  }
  changes.push((old.name||'Prueba')+': '+old.status+' → '+next.status+((old.notes||'')!==(next.notes||'')?' (observación modificada)':''));
 }
 const after=await read();
 if(draft.some(t=>!after.has(t.id)||after.get(t.id).status!==testToDb[t.status]||(after.get(t.id).notes||'')!==(t.notes||'')))throw new Error('No se confirmó el resultado completo.');
 if(changes.length){
  const description='Motivo: '+reason+' · '+changes.join('; ');
  const existing=await c.from('home_visit_events').select('id').eq('workspace_id',w).eq('home_visit_id',id).eq('id',eventId).maybeSingle();if(existing.error)throw existing.error;
  if(!existing.data){const event=await c.from('home_visit_events').insert({id:eventId,workspace_id:w,home_visit_id:id,event_type:'Corrección de expediente finalizado',from_status:'completed',to_status:'completed',description,actor_user_id:u,metadata:{by:actor()}});if(event.error)throw event.error;}
  persistedEventIds.add(eventId);
 }
 const fresh=await loadVisitForHistoryAction(id);
 if(!fresh)throw new Error('Guardado confirmado; no se pudo actualizar la ficha. Consulta el historial.');
 historyCloudVisits=historyCloudVisits.map(x=>x.id===id?fresh:x);render();
 return true;
}
window.hvCorrectClosedVisit=openClosedVisitCorrection;

function canRestorePreviousClosure(v){
 return !!(v&&cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&!v.historySummaryOnly&&v.status==='En domicilio'&&!v.completedAt&&v.assignmentStatus==='accepted'&&isMyAssignedDomicile(v)&&v.events?.[0]?.action==='Domicilio reabierto'&&String(v.events[0].detail||'').includes('Cierre anterior:'));
}
async function restorePreviousClosure(id){
 if(pendingVisitTransitions.has(id))return false;
 pendingVisitTransitions.add(id);
 try{
  const v=await loadVisitForHistoryAction(id);
  if(!canRestorePreviousClosure(v)){say('No se puede restaurar el cierre anterior de este domicilio. Revisa el historial.');return false;}
  if(!window.confirm('¿Deshacer la reapertura y restaurar la fecha de cierre original? Las muestras no se modificarán.'))return false;
  const result=await cloud.client.rpc('restore_home_visit_previous_closure',{p_home_visit_id:id});
  if(result.error)throw result.error;
  const fresh=await loadVisitForHistoryAction(id);
  if(!fresh||fresh.status!=='Finalizado'||Date.parse(fresh.completedAt)!==Date.parse(result.data))throw new Error('El servidor no confirmó el cierre restaurado. Actualiza el historial.');
  selected='';detailOpen=false;setTab('history');
  say('Cierre original restaurado. Se conservaron las muestras y la auditoría.');
  return true;
 }catch(error){say('No se pudo restaurar el cierre: '+(error?.message||'Error de conexión'));return false;}
 finally{pendingVisitTransitions.delete(id)}
}
window.hvRestorePreviousClosure=restorePreviousClosure;
function canOpenVisitEditor(v){
 if(!v||!cloud.ready||!cloud.user?.id||!cloud.workspaceId||v.archivedAt||v.historySummaryOnly)return false;
 if(v.status==='Finalizado')return canReopenHomeVisit(v)||canCorrectClosedVisit(v);
 return canEditVisit(v)||(v.assignmentStatus==='accepted'&&isMyAssignedDomicile(v)&&['Aceptado','En camino','En domicilio','Muestras tomadas'].includes(v.status));
}
async function openVisitEditor(id){
 try{
  const v=await loadVisitForHistoryAction(id);
  if(!canOpenVisitEditor(v)){say('No tienes permiso para reabrir este expediente.');return;}
  // Abrir el expediente nunca modifica el estado ni inicia una reapertura operativa.
  selected=id;detailOpen=true;moreTestSelection=[];render();
  if(v.status==='Finalizado'){const modal=document.querySelector('body > .hv-detail-backdrop');const trigger=modal?.querySelector('[data-hv-track-action-trigger]');const menu=modal?.querySelector('.hv-track-action-list');if(trigger&&menu){menu.hidden=false;trigger.setAttribute('aria-expanded','true');}}
  return true;
 }catch(error){say('No se pudo abrir el expediente: '+(error?.message||'Error de conexión'))}
}
function canEditVisit(v){
 if(v?.status==='Finalizado')return !!(cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&!v.historySummaryOnly&&(cloud.role==='admin'||(typeof window.fleboCan==='function'&&window.fleboCan('domicilios','edit')&&window.fleboCan('domicilios','manage'))));
 return !!(v&&cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt&&
  !['Finalizado','Cancelado','Rechazado','Muestras tomadas'].includes(v.status)&&
  (cloud.role==='admin'||(typeof window.fleboCan==='function'&&(window.fleboCan('domicilios','edit')||window.fleboCan('domicilios','manage')))));
}

/* La asignación administrativa posterior no depende del día de la visita.
   La RPC realiza las validaciones de rol, destinatario y concurrencia. */
function canAssignUnassignedVisit(v){
 return !!(v&&cloud.ready&&cloud.user?.id&&cloud.workspaceId&&!v.archivedAt
  &&['Pendiente de asignación','Pendiente de aceptación','Rechazado'].includes(v.status)
  &&(!v.assignmentStatus||['rejected','withdrawn'].includes(v.assignmentStatus))
  &&(cloud.role==='admin'||(typeof window.fleboCan==='function'&&window.fleboCan('domicilios','assign'))));
}
window.hvOpenHomeVisitAssignment=openHomeVisitAssignment;
function openHomeVisitAssignment(id){
 const visit=visits.find(v=>String(v.id)===String(id));
 if(!canAssignUnassignedVisit(visit)){
  say('No tienes permiso o el domicilio ya tiene un responsable activo.');return;
 }
 document.getElementById('hvAssignExistingDialog')?.remove();
 const overlay=document.createElement('div');overlay.id='hvAssignExistingDialog';
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483100;background:#102b3a99;display:grid;place-items:center;padding:16px';
 const form=document.createElement('form');form.setAttribute('role','dialog');form.setAttribute('aria-modal','true');
 form.setAttribute('aria-label','Asignar responsable al domicilio');
 form.style.cssText='width:min(100%,470px);max-height:90dvh;overflow:auto;padding:20px;background:#fff;color:#173b4b;border-radius:18px;display:grid;gap:12px;box-shadow:0 15px 45px #0003';
 const heading=document.createElement('h3');heading.textContent='Asignar responsable · '+(visit.patientName||'Domicilio');
 heading.style.margin='0';form.append(heading);
 const plannedSchedule=isFutureHomeVisitDay(visit.scheduledDate);
 const note=document.createElement('p');note.textContent='Cita programada: '+dateLabel(visit.scheduledDate)+' · '+hvReferenceHour(visit.scheduledTime)+'. '+(plannedSchedule?'Se incorporará directamente a la agenda, sin solicitar aceptación.':'Se enviará como domicilio adicional, pendiente de aceptación del responsable.');
 note.style.cssText='font-size:12px;line-height:1.5;margin:0;color:#536c7b';form.append(note);
 const label=document.createElement('label');label.textContent='Buscar usuario autorizado';label.style.cssText='font-weight:700;font-size:13px;display:grid;gap:6px';
 const search=document.createElement('input');search.type='search';search.autocomplete='off';search.required=true;
 search.placeholder='Escribe un nombre';search.style.cssText='padding:11px;min-height:44px;border:1px solid #a8c4ce;border-radius:9px;width:100%;box-sizing:border-box';
 label.append(search);form.append(label);
 const options=document.createElement('div');options.style.cssText='display:grid;gap:5px;max-height:210px;overflow:auto';form.append(options);
 const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.style.cssText='font-size:12px;color:#536c7b;margin:0';
 feedback.textContent='Consultando usuarios activos…';form.append(feedback);
 const actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;flex-wrap:wrap;gap:10px';
 const cancel=document.createElement('button');cancel.type='button';cancel.className='btn';cancel.textContent='Cancelar';
 const submit=document.createElement('button');submit.type='submit';submit.className='btn primary';submit.textContent=plannedSchedule?'Incluir en agenda':'Enviar asignación';submit.disabled=true;
 actions.append(cancel,submit);form.append(actions);overlay.append(form);document.body.append(overlay);
 const close=()=>overlay.remove();cancel.onclick=close;overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
 form.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close()}});
 const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
 let directory=[],chosen='',loaded=false,saving=false;
 function list(){
  options.replaceChildren();
  if(!loaded)return;
  const searchText=normalize(search.value);
  if(!searchText){feedback.textContent='Busca y pulsa un nombre para seleccionarlo.';return}
  const matches=directory.filter(m=>normalize(m.display_name).includes(searchText)).slice(0,12);
  for(const member of matches){
   const option=document.createElement('button');option.type='button';option.textContent=member.display_name;
   option.style.cssText='text-align:left;padding:10px;background:#f0f8f9;border:1px solid #b9d7de;border-radius:9px;color:#173b4b;min-height:42px';
   option.onclick=()=>{chosen=member.user_id;search.value=member.display_name;options.replaceChildren();submit.disabled=false;feedback.textContent=(plannedSchedule?'Se incorporará directamente a la agenda de ':'Se enviará una invitación a ')+member.display_name+'.'};
   options.append(option);
  }
  if(!matches.length)feedback.textContent='No se encontraron usuarios activos con ese nombre.';
 }
 search.oninput=()=>{chosen='';submit.disabled=true;list()};
 (async()=>{
  try{
   const {data,error}=await cloud.client.rpc('list_domicile_assignable_members',{p_workspace_id:cloud.workspaceId});
   if(error)throw error;
   if(!overlay.isConnected)return;
   directory=(data||[]).filter(m=>m.user_id&&m.display_name);
   loaded=true;list();
  }catch(error){feedback.textContent='No se pudo cargar el directorio: '+(error?.message||'Error de conexión');feedback.style.color='#a52828'}
 })();
 form.onsubmit=async e=>{
  e.preventDefault();if(saving)return;
  if(!chosen||!directory.some(x=>x.user_id===chosen)){feedback.textContent='Selecciona un usuario del directorio.';return}
  if(!canAssignUnassignedVisit(visit)){feedback.textContent='Este domicilio ya no admite asignación.';return}
  if(!navigator.onLine){feedback.textContent='Conéctate a Internet para asignar.';return}
  saving=true;submit.disabled=true;cancel.disabled=true;search.disabled=true;submit.textContent='Guardando…';
  try{
   const {data,error}=await cloud.client.rpc('assign_home_visit_member',{p_home_visit_id:visit.id,p_user_id:chosen});
   if(error)throw error;
   if(!data)throw new Error('La base de datos no confirmó la asignación.');
   close();
   let notification=false;
   try{
    const result=await invokeDomicileNotifications({action:'dispatch',assignment_id:data});
    notification=!!result?.in_app_saved;
   }catch(error){console.warn('[Domicilios] Aviso pendiente:',error?.message||error)}
   try{await loadCloudVisits({forceFull:true});render()}
   catch(error){console.warn('[Domicilios] Refresco pendiente:',error?.message||error)}
   void window.FleboHomeVolunteer?.refresh?.();
   say(plannedSchedule?(notification?'Domicilio incluido en la agenda del responsable sin aceptación manual.':'Domicilio incluido en la agenda; aviso pendiente de confirmación.'):(notification?'Domicilio adicional asignado. Se envió una invitación para aceptar o rechazar.':'Domicilio adicional asignado; el aviso está pendiente de confirmación.'));
  }catch(error){
   feedback.style.color='#a52828';feedback.textContent='No se pudo asignar: '+(error?.message||'Error del servidor');
  }finally{
   saving=false;
   if(overlay.isConnected){search.disabled=false;cancel.disabled=false;submit.disabled=!chosen;submit.textContent='Enviar asignación'}
  }
 };
 search.focus();
}
async function openHomeVisitEdit(id){
 let v=visits.find(x=>String(x.id)===String(id));
 if(!v||v.status==='Finalizado'){try{v=await loadVisitForHistoryAction(id);}catch(error){say('No se pudo consultar el domicilio: '+(error?.message||'Error de conexión'));return;}}
 if(!canEditVisit(v)){say('No tienes permiso para corregir este domicilio.');return}
 document.getElementById('hvSwipeEditDialog')?.remove();
 const overlay=document.createElement('div');overlay.id='hvSwipeEditDialog';
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#102b3a99;display:grid;place-items:center;padding:16px';
 const form=document.createElement('form');form.style.cssText='width:min(100%,480px);max-height:90dvh;overflow:auto;background:white;color:#173b4b;border-radius:18px;padding:20px 20px calc(20px + env(safe-area-inset-bottom));box-shadow:0 15px 45px #0003;display:grid;gap:12px';
 const title=document.createElement('h3');title.textContent='Corregir domicilio · '+(v.patientName||'Paciente');title.style.margin='0';
 form.append(title);
 const field=(label,type,value)=>{const wrap=document.createElement('label');wrap.style.cssText='display:grid;gap:5px;font-size:13px;font-weight:600';wrap.textContent=label;const input=document.createElement('input');input.type=type;input.value=value||'';input.required=true;input.style.cssText='padding:11px;border:1px solid #a8c4ce;border-radius:9px;width:100%;box-sizing:border-box';wrap.append(input);form.append(wrap);return input};
 const date=field('Fecha programada','date',canonicalHomeVisitDate(v.scheduledDate)),time=field('Hora programada','time',canonicalHomeVisitTime(v.scheduledTime)),address=field('Dirección','text',v.address);
 const closed=v.status==='Finalizado';if(closed){address.readOnly=true;address.required=false;}
 const actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;position:sticky;bottom:0;padding:10px 0;background:white';
 const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';cancel.className='btn';cancel.style.cssText='min-height:44px;padding:10px 16px;border:1px solid #aac3c8;border-radius:11px;background:#f4f8f9;color:#244657;font-weight:700';
 const save=document.createElement('button');save.type='submit';save.textContent='Guardar cambios';save.className='btn primary';save.style.cssText='min-height:44px;padding:10px 16px;border:0;border-radius:11px;background:#087f85;color:white;font-weight:800';
 if(canAssignUnassignedVisit(v)){
  const assign=document.createElement('button');assign.type='button';assign.className='btn';
  assign.textContent='Asignar responsable';
  assign.style.cssText='min-height:44px;padding:10px 14px;background:#e9f8f4;color:#0b6666;border:1px solid #72b8b4;border-radius:11px;font-weight:800';
  assign.onclick=()=>{overlay.remove();openHomeVisitAssignment(v.id)};
  actions.append(assign);
 }
 actions.append(cancel,save);form.append(actions);overlay.append(form);document.body.append(overlay);
 cancel.onclick=()=>overlay.remove();
 overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!canEditVisit(v)){say('Ya no tienes permiso para modificar esta visita.');return}
  const d=canonicalHomeVisitDate(date.value),t=canonicalHomeVisitTime(time.value),a=closed?(v.address||''):address.value.trim();
  const invalidDate=!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d+'T12:00:00Z'));
  const invalidTime=!/^\d{2}:\d{2}$/.test(t)||Number(t.slice(0,2))>23||Number(t.slice(3,5))>59;
  if(invalidDate||invalidTime||(!closed&&!a)){
   const problem=invalidDate?'Selecciona una fecha válida.':invalidTime?'Selecciona una hora válida.':'La dirección no puede quedar vacía.';
   window.alert(problem+' Fecha: '+(date.value||'(vacía)')+' · Hora: '+(time.value||'(vacía)'));
   return;
  }
  if(d===canonicalHomeVisitDate(v.scheduledDate)&&t===canonicalHomeVisitTime(v.scheduledTime)&&a===v.address){overlay.remove();return}
  save.disabled=true;save.textContent='Guardando…';
  let errorText=form.querySelector('[data-hv-edit-error]');
  if(!errorText){errorText=document.createElement('p');errorText.dataset.hvEditError='1';errorText.style.cssText='color:#a52828;font-size:13px;margin:0;white-space:pre-wrap';actions.before(errorText)}
  errorText.textContent='';
  try{
   if(!cloud.ready||!cloud.client||!navigator.onLine)throw new Error('Conéctate a Internet para guardar el cambio.');
   const scheduledAt=new Date(d+'T'+t+':00-05:00').toISOString();
   if(!Number.isFinite(Date.parse(scheduledAt)))throw new Error('Fecha u hora inválida.');
   // El backend confirma la escritura antes de actualizar la ficha local.
   const changes={};
   if(d!==canonicalHomeVisitDate(v.scheduledDate)||t!==canonicalHomeVisitTime(v.scheduledTime))changes.scheduled_at=scheduledAt;
   if(!closed&&a!==v.address)changes.address=a;
   let request=cloud.client.from('home_visits')
    .update(changes)
    .eq('id',v.id).eq('workspace_id',cloud.workspaceId);
   if(closed)request=request.eq('status','completed');
   const result=await request.select('id,scheduled_at,address,status,completed_at').maybeSingle();
   if(result.error)throw result.error;
   if(!result.data)throw new Error('La base de datos no autorizó la modificación. Comprueba los permisos de edición.');
   if(closed&&(result.data.status!=='completed'||Date.parse(result.data.completed_at)!==Date.parse(v.completedAt)))throw new Error('El cierre del domicilio cambió. Actualiza el historial.');
   const savedAt=new Date(result.data.scheduled_at).getTime();
   if(Math.abs(savedAt-Date.parse(scheduledAt))>60000||String(result.data.address||'')!==a)
    throw new Error('El servidor no devolvió los valores solicitados.');
   // Recargar el registro completo: evita que un cursor de sincronización antiguo restaure la fecha anterior.
   const verified=await cloud.client.from('home_visits')
    .select('id,scheduled_at,address').eq('id',v.id).eq('workspace_id',cloud.workspaceId).maybeSingle();
   if(verified.error)throw verified.error;
   if(!verified.data||Math.abs(new Date(verified.data.scheduled_at).getTime()-savedAt)>60000||String(verified.data.address||'')!==a)
    throw new Error('El cambio se envió, pero no pudo verificarse. Actualiza la agenda antes de reintentarlo.');
   v.scheduledDate=d;v.scheduledTime=t;v.address=a;
   historyCloudVisits=historyCloudVisits.map(x=>x.id===v.id?{...x,scheduledDate:d,scheduledTime:t,address:a}:x);
   saveHomeVisitCache();
   overlay.remove();
   render();
   // Refresco completo tras una corrección de agenda para evitar sobrescrituras por deltas obsoletos.
   loadCloudVisits({forceFull:true}).catch(err=>console.warn('[Domicilios] Falló refresco completo tras edición:',err));
   say('Fecha y dirección guardadas y verificadas.');
  }catch(error){
   const message=error?.message||'Error de conexión';
   const details=[message,error?.details,error?.hint,error?.code&&'Código: '+error.code].filter(Boolean).join(' · ');
   errorText.textContent='No se pudo guardar la nueva fecha: '+details;
   console.error('[Domicilios] Falló la corrección de agenda:',error);
  }finally{save.disabled=false;save.textContent='Guardar cambios'}
 };
 date.focus();
}
function isTouchSwipeMode(){
 const n=window.navigator||{},ua=n.userAgent||'';
 const nativeMobile=window.Capacitor?.isNativePlatform?.()&&['android','ios'].includes(window.Capacitor?.getPlatform?.());
 return !!(nativeMobile||/Android|iPhone|iPad|iPod|Mobile/i.test(ua)||(n.platform==='MacIntel'&&n.maxTouchPoints>1)||window.matchMedia?.('(pointer:coarse)')?.matches||window.matchMedia?.('(max-width: 900px)')?.matches);
}
function setHomeVisitSwipe(row,opened,direction='left'){
 if(!row)return;
 const left=opened&&direction==='left'&&!!row.querySelector('.hv-archive-action');
 const right=opened&&direction==='right'&&!!row.querySelector('.hv-swipe-edit-rail');
 row.classList.remove('is-dragging','is-dragging-left','is-dragging-right');
 row.classList.toggle('is-open',left);row.classList.toggle('is-edit-open',right);
 const content=row.querySelector('.hv-swipe-content'),button=row.querySelector('.hv-archive-action');
 if(content)content.style.removeProperty('transform');
 if(button){button.tabIndex=left?0:-1;button.setAttribute('aria-hidden',String(!left));}
 row.querySelectorAll('.hv-edit-action').forEach(b=>{b.tabIndex=right?0:-1;b.setAttribute('aria-hidden',String(!right));});
 if(left||right)hvOpenedSwipe=row;else if(hvOpenedSwipe===row)hvOpenedSwipe=null;
}
async function archiveVisitFromCard(id){
 const visit=visits.find(v=>String(v.id)===String(id));
 if(!canArchiveVisit(visit)){say('No tienes permiso para eliminar este domicilio o su estado no lo permite.');return}
 if(!cloud.ready||!cloud.client||!navigator.onLine){say('Conecta el laboratorio a Internet antes de eliminar un domicilio.');return}
 const hasSamples=visit.status==='Muestras tomadas'||visit.status==='Finalizado';
 const pendingVisit=visit.status==='Pendiente de asignación'||visit.status==='Pendiente de aceptación';
 const confirmation='¿Retirar el domicilio de '+(visit.patientName||'este paciente')+' ('+visit.status+') de la agenda y del historial visible?\n\n'
  +(pendingVisit?'La solicitud dejará de aparecer en la agenda y las invitaciones. La visita y su auditoría se conservarán.':hasSamples?'Se conservarán todas las muestras tomadas, las pruebas, los resultados, los documentos y la trazabilidad clínica.':'Se conservarán la visita, los datos del paciente y la auditoría.');
 if(!window.confirm(confirmation)){
  if(hvOpenedSwipe)setHomeVisitSwipe(hvOpenedSwipe,false);
  return;
 }
 const buttons=[...document.querySelectorAll('#hvWorkspace button[data-hv-archive]')].filter(b=>b.dataset.hvArchive===String(id));
 buttons.forEach(button=>{button.disabled=true;button.setAttribute('aria-busy','true')});
 try{
  const {data,error}=await cloud.client.rpc('archive_home_visit',{p_home_visit_id:String(id)});
  if(error)throw error;
  if(data!==true)throw new Error('El servidor no confirmó la eliminación del domicilio.');
  visits=visits.filter(v=>String(v.id)!==String(id));
  historyCloudVisits=historyCloudVisits.filter(v=>String(v.id)!==String(id));
  if(selected===id){selected='';detailOpen=false}
  hvOpenedSwipe=null;hvSwipeGesture=null;
  saveHomeVisitCache();render();scheduleCloudVisitsRefresh();
  say('Domicilio retirado de los listados. Registros y auditoría conservados.');
 }catch(error){
  console.error('[Domicilios] No se pudo archivar la visita:',error);
  say('No se pudo eliminar el domicilio: '+(error?.message||'Error de conexión'));
  if(hvOpenedSwipe)setHomeVisitSwipe(hvOpenedSwipe,false);
 }finally{buttons.forEach(button=>{button.disabled=false;button.removeAttribute('aria-busy')})}
}
function setupHomeVisitSwipe(workspace){
 if(!workspace||workspace.dataset.hvArchiveSwipeReady==='1')return;
 workspace.dataset.hvArchiveSwipeReady='1';
 workspace.addEventListener('pointerdown',event=>{
  if(!isTouchSwipeMode()||!['touch','pen','mouse'].includes(event.pointerType))return;
  if(!(event.target instanceof Element)||event.target.closest('.hv-archive-action,.hv-edit-action,.hv-ref-manage,input,select,textarea'))return;
  const row=event.target.closest('.hv-swipe-row');
  if(!row||!workspace.contains(row))return;
  if(hvOpenedSwipe&&hvOpenedSwipe!==row)setHomeVisitSwipe(hvOpenedSwipe,false);
  hvSwipeGesture={row,id:event.pointerId,startX:event.clientX,startY:event.clientY,
   startedOpen:row.classList.contains('is-open'),startedRight:row.classList.contains('is-edit-open'),horizontal:false,vertical:false};
 },{passive:true});
 workspace.addEventListener('pointermove',event=>{
  const g=hvSwipeGesture;
  if(!g||g.id!==event.pointerId||g.vertical)return;
  const dx=event.clientX-g.startX,dy=event.clientY-g.startY;
  if(!g.horizontal){
   if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>9){g.vertical=true;return}
   if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.2)return;
   g.horizontal=true;
   g.row.classList.add('is-dragging');
  }
  if(event.cancelable)event.preventDefault();
  const rightWidth=g.row.querySelector('.hv-swipe-edit-rail')?132:0,leftWidth=g.row.querySelector('.hv-archive-action')?92:0;
  const distance=Math.max(-leftWidth,Math.min(rightWidth,dx+(g.startedOpen?-leftWidth:g.startedRight?rightWidth:0)));
  g.row.classList.toggle('is-dragging-left',distance<0);g.row.classList.toggle('is-dragging-right',distance>0);
  g.row.querySelector('.hv-swipe-content')?.style.setProperty('transform','translate3d('+distance+'px,0,0)','important');
 },{passive:false});
 workspace.addEventListener('pointerup',event=>{
  const g=hvSwipeGesture;if(!g||g.id!==event.pointerId)return;
  hvSwipeGesture=null;
  if(!g.horizontal){g.row.classList.remove('is-dragging');return}
  hvIgnoreCardClickUntil=Date.now()+350;
  const dx=event.clientX-g.startX;
  if(g.startedRight){setHomeVisitSwipe(g.row,dx>=-42,'right');return;}
  if(g.startedOpen){setHomeVisitSwipe(g.row,dx<42,'left');return;}
  if(dx>52){setHomeVisitSwipe(g.row,true,'right');return;}
  setHomeVisitSwipe(g.row,dx<-43,'left');
 });
 workspace.addEventListener('pointercancel',event=>{
  const g=hvSwipeGesture;if(!g||g.id!==event.pointerId)return;
  hvSwipeGesture=null;setHomeVisitSwipe(g.row,g.startedOpen||g.startedRight,g.startedRight?'right':'left');
 });
 workspace.addEventListener('click',event=>{
  const button=event.target instanceof Element?event.target.closest('[data-hv-edit]'):null;
  if(button&&workspace.contains(button)){event.preventDefault();event.stopPropagation();if(hvOpenedSwipe)setHomeVisitSwipe(hvOpenedSwipe,false);openHomeVisitEdit(button.dataset.hvEdit)}
 });
 workspace.addEventListener('click',event=>{
  if(Date.now()<hvIgnoreCardClickUntil&&event.target instanceof Element&&event.target.closest('.hv-swipe-row')){
   event.preventDefault();event.stopImmediatePropagation();
  }
 },true);
}

function hvReferenceVisitCard(v,technician){
 const privatePending=technician&&v.assignmentStatus==='invited'&&v.status==='Pendiente de aceptación';
 const name=privatePending?'Visita por confirmar':String(v.patientName||'Paciente');
 const subtitle=privatePending?'Asignación pendiente':String(v.tests?.[0]?.name||'Toma de muestra');
 const initial=privatePending?'✦':(name.trim().charAt(0)||'P').toUpperCase();
 const status=hvReferenceStatus(v.status);
 const address=privatePending?'':String(v.address||'').trim();
 const hasRoute=!privatePending&&!(technician&&v.assignmentStatus!=='accepted')&&Boolean(address);
 const highPriority=priorityDb(v.priority)!=='normal';
 const svg=paths=>'<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
 const icons={
  pending:'<rect x="5" y="5" width="14" height="17" rx="2"/><path d="M9 5V3h6v2M9 11h6M9 15h6M9 19h3"/>',
  accepted:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  route:'<path d="M3 7h11v10H3zM14 10h4l3 4v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  arrived:'<path d="m3 11 9-7 9 7v10H3zM9 21v-7h6v7"/>',
  done:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  other:'<circle cx="12" cy="12" r="9"/>'
 };
 const clock=svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>');
 const pin=svg('<path d="M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/>');
 const chat=svg('<path d="M4 4h16v12H9l-5 4V4Z"/><path d="M8 10h8"/>');
 const id=esc(v.id),key=status[1],touch=isTouchSwipeMode();
 const unsent=isMyAssignedDomicile(v)?homeFieldDraft(verifiedHomeVisitActor(),v.id):null;
 const draftLabel=unsent&&['En camino','En domicilio'].includes(unsent.next)?'<button class="btn hv-draft-retry" type="button" data-hv-retry-draft="'+id+'">'+esc(unsent.next)+' · Revisar cambio pendiente</button>':'';
 const card='<article class="hv-premium-visit hv-ref-visit" data-hv-reference-state="'+key+'">'
  +'<div class="hv-ref-top"><div class="hv-ref-avatar" aria-hidden="true">'+esc(initial)+'</div>'
  +'<div class="hv-ref-head"><strong>'+esc(name)+'</strong><span>'+esc(subtitle)+'</span><small>'+esc(dateLabel(v.scheduledDate))+'</small></div>'
  +'<span class="hv-ref-state hv-ref-state-'+key+'">'+svg(icons[key]||icons.other)+' '+esc(status[0])+'</span></div>'
  +'<div class="hv-ref-meta"><span>'+clock+' <strong>'+esc(hvReferenceHour(v.scheduledTime))+'</strong></span>'
  +'<i class="hv-ref-separator" aria-hidden="true"></i><span>'+pin+' <span class="hv-ref-location" title="'+esc(address)+'">'+(privatePending?'Ubicación tras aceptar':esc(address||'Ubicación por confirmar'))+'</span></span></div>'
  +(highPriority?'<span class="hv-ref-priority">'+esc(priorityLabel(v.priority))+'</span>':'')
  +'<div class="hv-ref-actions"><button class="hv-ref-route" type="button" data-hv-ref-route="'+id+'"'
  +(hasRoute?'':' disabled aria-disabled="true"')+'>'+pin+' Ver ruta</button>'
  +'<button class="hv-ref-respond" type="button" data-hv-ref-details="'+id+'">'+chat+' '+(privatePending?'Responder':'Ver seguimiento')+'</button></div>'
  +( (!touch&&(canEditVisit(v)||canArchiveVisit(v)||canAssignUnassignedVisit(v)||canOpenVisitEditor(v)))?'<div class="hv-ref-manage" aria-label="Acciones autorizadas de la visita">'
   +(canAssignUnassignedVisit(v)?'<button type="button" class="hv-ref-manage-assign" data-hv-assign="'+id+'">＋ Asignar responsable</button>':'')
   +(canEditVisit(v)?'<button type="button" class="hv-ref-manage-edit" data-hv-edit="'+id+'">✎ Corregir fecha y hora</button>':'')
   +(canOpenVisitEditor(v)?'<button type="button" class="hv-ref-manage-edit" data-hv-open-editor="'+id+'">↻ Reabrir expediente</button>':'')
   +(canArchiveVisit(v)?'<button type="button" class="hv-ref-manage-archive" data-hv-archive="'+id+'">Eliminar</button>':'')
   +'</div>':'')
  +draftLabel+'</article>';
 if(!touch)return card;
 const canDate=canEditVisit(v),canOpen=canOpenVisitEditor(v),canDelete=canArchiveVisit(v);
 if(!canDate&&!canOpen&&!canDelete)return card;
 const trash=svg('<path d="M4 7h16M9 4h6M7 7l1 14h8l1-14M10 11v6M14 11v6"/>');
 const pencil=svg('<path d="M12 20h9M16 4l4 4L9 19l-5 1 1-5L16 4Z"/>');
 return '<div class="hv-swipe-row hv-touch-swipe" data-hv-swipe-id="'+id+'">'
  +((canDate||canOpen)?'<div class="hv-swipe-edit-rail">'
   +(canDate?'<button type="button" class="hv-edit-action" data-hv-edit="'+id+'" tabindex="-1" aria-hidden="true"><span aria-hidden="true">'+pencil+'</span><span>Corregir fecha y hora</span></button>':'')
   +(canOpen?'<button type="button" class="hv-edit-action" data-hv-open-editor="'+id+'" tabindex="-1" aria-hidden="true"><span aria-hidden="true">↻</span><span>Reabrir domicilio</span></button>':'')
   +'</div>':'')
  +'<div class="hv-swipe-content">'+card+'</div>'
  +(canDelete?'<button type="button" class="hv-archive-action" data-hv-archive="'+id+'" tabindex="-1" aria-hidden="true" aria-label="'+esc('Eliminar domicilio '+name+' del listado')+'"><span class="hv-archive-icon" aria-hidden="true">'+trash+'</span><span>Eliminar</span></button>':'')
  +'</div>';
}
function enhanceReferenceVisitLayout(){
 const workspace=$('hvWorkspace');if(!workspace||workspace.dataset.referenceCards==='1')return;
 workspace.dataset.referenceCards='1';
 setupHomeVisitSwipe(workspace);
 let lastTouchMode=isTouchSwipeMode();
 window.addEventListener('resize',()=>{const next=isTouchSwipeMode();if(next!==lastTouchMode){lastTouchMode=next;render();}},{passive:true});
 const head=document.createElement('header');head.className='hv-ref-heading';
 head.innerHTML='<div class="hv-ref-heading-title"><span class="hv-ref-house" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15 16 5l13 10v13H3V15Z"/><path d="M11 28V17h10v11"/></svg></span><div><h1>Domicilios</h1><p>Visitas domiciliarias asignadas</p></div></div><button type="button" id="hvRefNew" class="hv-ref-new" hidden>＋ Nuevo domicilio</button>';
 workspace.prepend(head);
 const statusBar=document.createElement('nav');statusBar.id='hvRefQuick';statusBar.className='hv-ref-quick';statusBar.setAttribute('aria-label','Filtrar domicilios por estado');
 head.insertAdjacentElement('afterend',statusBar);
 const toolbar=document.createElement('div');toolbar.id='hvRefTools';toolbar.className='hv-ref-tools';
 toolbar.innerHTML='<button type="button" class="hv-ref-tools-toggle" id="hvRefToggleTools" aria-expanded="false" aria-controls="hvRefToolsPanel">Filtros y opciones</button><div class="hv-ref-tools-panel" id="hvRefToolsPanel"></div>';
 statusBar.insertAdjacentElement('afterend',toolbar);
 const tabs=workspace.querySelector('.hv-module-tabs');
 if(tabs)toolbar.querySelector('.hv-ref-tools-panel').appendChild(tabs);
 const actions=document.querySelector('#view-domicilios .hv-premium-hero-actions');
 if(actions)toolbar.querySelector('.hv-ref-tools-panel').appendChild(actions);
 workspace.addEventListener('click',event=>{
  const target=event.target.closest('button');
  if(!target)return;
  if(target.hasAttribute('data-hv-assign')){
   event.preventDefault();openHomeVisitAssignment(target.dataset.hvAssign);return;
  }
  if(target.hasAttribute('data-hv-open-editor')){event.preventDefault();if(hvOpenedSwipe)setHomeVisitSwipe(hvOpenedSwipe,false);void openVisitEditor(target.dataset.hvOpenEditor);return;}
  if(target.hasAttribute('data-hv-correct-closed')){event.preventDefault();void openClosedVisitCorrection(target.dataset.hvCorrectClosed);return;}
  if(target.hasAttribute('data-hv-reopen')){event.preventDefault();void reopenHomeVisit(target.dataset.hvReopen);return;}
  if(target.hasAttribute('data-hv-archive')){
   void archiveVisitFromCard(target.dataset.hvArchive);return;
  }
  if(hvOpenedSwipe&&hvOpenedSwipe.isConnected&&!target.closest('.hv-swipe-row.is-open')){
   setHomeVisitSwipe(hvOpenedSwipe,false);
  }
  if(target.id==='hvRefNew'){setTab('create');return}
  if(target.id==='hvRefToggleTools'){
   const expanded=workspace.classList.toggle('hv-ref-tools-open');
   target.setAttribute('aria-expanded',String(expanded));
   target.textContent=expanded?'Ocultar opciones':'Filtros y opciones';
   return;
  }
  if(target.hasAttribute('data-hv-ref-quick')){
   hvReferenceSetQuick(target.dataset.hvRefQuick);return;
  }
  if(target.hasAttribute('data-hv-ref-route')){
   hvReferenceRoute(target.dataset.hvRefRoute);return;
  }
  if(target.hasAttribute('data-hv-ref-details')){
   window.hvSelect(target.dataset.hvRefDetails);
  }
 });
}
function setTab(tab){if(!['agenda','history','calendar','create'].includes(tab))return;if(tab==='create'&&!['admin','clinician','reception'].includes(cloud.role))return;activeTab=tab;detailOpen=false;if(tab==='history')enhanceHistoryRecoveryPanel();render();if(tab==='history')void refreshHomeVisitHistory();if(tab==='create'&&!remoteCatalog.length&&typeof window.hvOrderEnsureCatalog==='function')void window.hvOrderEnsureCatalog().catch(error=>cloudNotice('No se pudo recuperar el catálogo para Nuevo domicilio: '+(error.message||'Error de conexión'),true));if(tab==='create'&&cloud.ready&&cloud.role==='admin')void loadServiceCatalog();}
window.hvSetTab=setTab;
const homeAgendaRowMarkup=new WeakMap();
function patchHomeAgendaRows(host,items,rowHtml,verified){
 if(!items.length){
  const label=verified?'No hay domicilios activos para estos filtros.':'Comprobando domicilios en el servidor. La lista aún no está verificada y no significa que se hayan eliminado registros.';
  if(host.firstElementChild?.classList.contains('hv-empty')&&host.firstElementChild.textContent===label)return;
  const empty=document.createElement('div');empty.className='hv-empty';empty.textContent=label;host.replaceChildren(empty);return;
 }
 const ids=new Set(items.map(v=>String(v.id)));
 const existing=new Map();
 for(const node of Array.from(host.children)){
  const id=node.dataset.hvAgendaId;
  if(!ids.has(id)||existing.has(id))node.remove();
  else existing.set(id,node);
 }
 let cursor=host.firstElementChild;
 for(const visit of items){
  const id=String(visit.id),markup=rowHtml(visit),old=existing.get(id);
  let node=old;
  if(!old||homeAgendaRowMarkup.get(old)!==markup){
   const tpl=document.createElement('template');tpl.innerHTML=markup;node=tpl.content.firstElementChild;
   node.dataset.hvAgendaId=id;homeAgendaRowMarkup.set(node,markup);
   if(old){if(cursor===old)cursor=node;old.replaceWith(node);}
  }
  if(node!==cursor)host.insertBefore(node,cursor);
  cursor=node.nextElementSibling;
 }
}
function render(){
 window.dispatchEvent(new Event('flebo:home-history-changed'));
  const technician=cloud.role==='technician';
  document.documentElement.classList.toggle('hv-compact-device',isTouchSwipeMode());
  if(technician&&!selected&&visits.length)selected=visits[0].id;
  const createPanel=$('hvCreatePanel'),kpis=$('hvKpis'),detailPanel=$('hvDetail'),calendarPanel=$('hvCalendar')?.closest('.hv-calendar-panel'),agendaPanel=$('hvAgendaPanel');
  const manager=['admin','clinician','reception'].includes(cloud.role);
  if(technician&&activeTab==='create')activeTab='agenda';
  const historyPanel=$('hvHistoryPanel');
  document.querySelectorAll('#hvWorkspace [data-hv-tab]').forEach(button=>{
    const tab=button.dataset.hvTab;
    button.hidden=tab==='create'&&(!manager||technician);
    button.classList.toggle('active',tab===activeTab);
    button.setAttribute('aria-selected',String(tab===activeTab));
  });
  if(createPanel)createPanel.hidden=technician||!manager||activeTab!=='create';
  if(agendaPanel)agendaPanel.hidden=activeTab!=='agenda';
  if(detailPanel)detailPanel.hidden=activeTab!=='agenda'||!detailOpen;
  if(historyPanel)historyPanel.hidden=activeTab!=='history';
  if(calendarPanel)calendarPanel.hidden=activeTab!=='calendar';
  if(kpis)kpis.hidden=technician;
  if(agendaPanel){const heading=agendaPanel.querySelector('h2');if(heading)heading.textContent=technician?'Mis domicilios':'Agenda y seguimiento';}
  if(calendarPanel){const heading=calendarPanel.querySelector('h2');if(heading)heading.textContent=technician?'Mi calendario':'Calendario de domicilios';}
  const searchValue=$('hvSearch').value||'',date=$('hvFilterDate').value||'',st=$('hvFilterStatus').value||'';
  const normalizeSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
  const q=normalizeSearch(searchValue);
  const matches=v=>(!q||normalizeSearch([v.patientName,v.document,v.id,v.address,v.assignedTo].join(' ')).includes(q))&&(!date||v.scheduledDate===date)&&(!st||v.status===st);
  const historyQuery=normalizeSearch($('hvHistorySearch')?.value||''),historyDate=$('hvHistoryDate')?.value||'';
  const historyMatches=v=>(!historyQuery||normalizeSearch([v.patientName,v.document,v.id,v.address,v.assignedTo].join(' ')).includes(historyQuery))&&(!historyDate||v.scheduledDate===historyDate);
  const historyStatuses=['Finalizado','Rechazado','Cancelado','No realizado','Paciente ausente','Paciente rechazó la toma'];
  const sortVisits=(a,b)=>priorityRank(a.priority)-priorityRank(b.priority)||a.scheduledDate.localeCompare(b.scheduledDate)||a.scheduledTime.localeCompare(b.scheduledTime)||String(b.createdAtDb||b.createdAt||'').localeCompare(String(a.createdAtDb||a.createdAt||''));
  const activeList=visits.filter(v=>!historyStatuses.includes(v.status)&&matches(v)&&(!referenceQuickStatus||hvReferenceStatusGroups[referenceQuickStatus].includes(v.status))).sort(sortVisits);
  const historyById=new Map(historyCloudVisits.filter(v=>historyStatuses.includes(v.status)).map(v=>[v.id,v]));
  visits.forEach(v=>{if(historyStatuses.includes(v.status))historyById.set(v.id,v);else historyById.delete(v.id)});
  const historyList=Array.from(historyById.values()).filter(historyMatches).sort((a,b)=>b.scheduledDate.localeCompare(a.scheduledDate)||b.scheduledTime.localeCompare(a.scheduledTime));
  const todayList=visits.filter(v=>v.scheduledDate===today());

  const quickBar=$('hvRefQuick');
  if(quickBar){
   if(activeTab==='agenda')quickBar.innerHTML=[['pending','Pendientes','☷'],['accepted','Aceptados','✓'],['route','En proceso','↗']].map(([key,label,glyph])=>{
    const n=visits.filter(v=>!historyStatuses.includes(v.status)&&hvReferenceStatusGroups[key].includes(v.status)).length;
    const active=referenceQuickStatus===key;
    return '<button type="button" data-hv-ref-quick="'+key+'" aria-pressed="'+active+'" class="hv-ref-pill hv-ref-pill-'+key+(active?' is-active':'')+'"><span aria-hidden="true" class="hv-ref-pill-icon">'+glyph+'</span>'+label+' ('+n+')</button>';
   }).join('');
   quickBar.hidden=activeTab!=='agenda';
  }
  const createRef=$('hvRefNew');if(createRef)createRef.hidden=!manager||technician;

  if(kpis&&activeTab!=='create')kpis.innerHTML=[['Hoy',todayList.length,'calendar'],['Pendientes',visits.filter(v=>['Pendiente de asignación','Pendiente de aceptación'].includes(v.status)).length,'waiting'],['En proceso',visits.filter(v=>['Aceptado','En camino','En domicilio'].includes(v.status)).length,'working'],['Finalizados',visits.filter(v=>v.status==='Finalizado').length,'done']].map(x=>'<div class="hv-kpi hv-premium-kpi hv-premium-kpi-'+x[2]+'"><span class="hv-premium-kpi-label">'+esc(x[0])+'</span><span class="hv-premium-kpi-bottom"><b>'+x[1]+'</b><span class="hv-premium-kpi-symbol" aria-hidden="true">'+({calendar:'◷',waiting:'◉',working:'↗',done:'✓'}[x[2]])+'</span></span></div>').join('');
  const rowHtml=v=>hvReferenceVisitCard(v,technician);
  if(activeTab==='agenda'&&$('hvRows')){
   patchHomeAgendaRows($('hvRows'),activeList,rowHtml,cloudDataVerified);
   if(hvOpenedSwipe&&!hvOpenedSwipe.isConnected){hvOpenedSwipe=null;hvSwipeGesture=null;}
  }
  paintHomeTodayPreview();
  const historyHost=$('hvHistoryRows');
  const historyRowHtml=v=>v.historySummaryOnly?'<article class="hv-archived-row"><div><strong>'+esc(v.patientName||'Paciente')+'</strong><small>'+esc(dateLabel(v.scheduledDate))+' · '+esc(v.status)+'</small></div><span class="hv-archived-mark">Detalles pendientes de conexión</span></article>':rowHtml(v);
  if(historyHost&&activeTab==='history')historyHost.innerHTML=historyList.length?historyList.map(historyRowHtml).join(''):
   '<div class="hv-empty">'+(historyQuery||historyDate?'No hay coincidencias con los filtros. Pulsa Limpiar filtros.':(historyCloudError?'No se pudo verificar el historial: '+esc(historyCloudError)+'. Se conservan los registros previos.':!historyCloudVerified?'Consultando el historial directamente en el servidor…': 'No hay visitas finalizadas con estos filtros.'))+'</div>';
  const auditPanel=$('hvArchivedAudit'),archiveHost=$('hvArchivedRows');
  if(auditPanel){
   auditPanel.hidden=cloud.role!=='admin';
   const count=$('hvArchivedAuditCount');
   if(count)count.textContent=archivedHistoryLoaded?String(archivedHistoryVisits.length):'—';
   if(archiveHost&&cloud.role==='admin'&&activeTab==='history'){
    const filtered=archivedHistoryVisits.filter(historyMatches);
    archiveHost.innerHTML=archiveHistoryError?'<p class="hv-archive-warning">No se pudo consultar el archivo. Pulsa Actualizar historial.</p>':
     !archivedHistoryLoaded?'<p class="hv-archive-empty">Abre Historial para cargar el archivo.</p>':
     filtered.length?filtered.map(v=>'<article class="hv-archived-row"><div><strong>'+esc(v.patientName||'Paciente')+'</strong><small>'+esc(dateLabel(v.scheduledDate))+' · '+esc(v.status)+'</small></div><span class="hv-archived-mark">Archivado · solo lectura</span></article>').join(''):
     '<p class="hv-archive-empty">No hay registros archivados que coincidan con los filtros.</p>';
   }
  }
  const historyCount=$('hvHistoryCount');if(historyCount)historyCount.textContent=String(historyList.length);
  const historyTabCount=$('hvHistoryTabCount');if(historyTabCount)historyTabCount.textContent=String(historyList.length);
  const exportButton=document.querySelector('#view-domicilios .heading-actions .hv-premium-export');if(exportButton)exportButton.hidden=technician;
  const agendaCount=$('hvAgendaCount');if(agendaCount)agendaCount.textContent=String(activeList.length);
  const headingSummary=$('hvPremiumSummary');if(headingSummary)headingSummary.textContent=technician?'Tus visitas asignadas, organizadas por prioridad.':'Seguimiento de asignaciones, muestras y estados del equipo.';
  const activeVisit=visits.find(v=>v.id===selected);
  const existingDetailModal=document.querySelector('body > .hv-detail-backdrop');
  if(activeVisit&&detailOpen&&['agenda','history'].includes(activeTab)){
    const existingDialog=existingDetailModal?.querySelector('.hv-detail-dialog');
    // El seguimiento abierto no se destruye al llegar una sincronización idéntica.
    // Conserva pestañas, foco y posición, evitando destellos y pulsaciones perdidas.
    const trackingMode=cloud.role==='technician'||isMyAssignedDomicile(activeVisit);
    const trackingSignature=trackingMode?JSON.stringify([activeVisit,cloud.role,additionalFormOpenFor,dismissedInvitationId]):'';
    const trackingUnchanged=!!(trackingSignature&&existingDialog?.dataset.hvTrackingSignature===trackingSignature
      &&(existingDialog.classList.contains('hv-tracking-dialog')||document.querySelector('body > .hv-assignment-overlay')));
    if(!trackingUnchanged){
      const previousScroll=existingDialog?.scrollTop||0;
      const previousActionsOpen=!!existingDialog?.querySelector('.hv-track-action-list:not([hidden])');
      const wasEditingObservation=existingDialog?.querySelector('#hvFieldObservation')===document.activeElement;
      const observationDraft=wasEditingObservation?document.activeElement.value:null;
      const dialogMarkup='<button type="button" class="hv-detail-close" onclick="hvCloseDetail()" aria-label="Cerrar detalles">×</button>'+detail(activeVisit)+additionalPatientsPanel(activeVisit);
      if(existingDialog){
        existingDialog.innerHTML=dialogMarkup;
      }else if(detailPanel){
        detailPanel.innerHTML='<div class="hv-detail-backdrop" onclick="hvCloseDetail(event)" role="presentation"><section class="hv-detail-dialog" role="dialog" aria-modal="true" aria-label="Detalle y seguimiento del domicilio" onclick="event.stopPropagation()">'+dialogMarkup+'</section></div>';
        const detailBackdrop=detailPanel.querySelector('.hv-detail-backdrop');
        if(detailBackdrop)document.body.appendChild(detailBackdrop);
      }
      const premiumDialog=document.querySelector('body > .hv-detail-backdrop .hv-detail-dialog');
      if(premiumDialog){
        enhanceHomeVisitDetail(premiumDialog);
        if(typeof window.FleboTrackEnhance==='function')window.FleboTrackEnhance(premiumDialog,activeVisit);
        if(trackingSignature)premiumDialog.dataset.hvTrackingSignature=trackingSignature;
        if(previousActionsOpen){
          const menu=premiumDialog.querySelector('.hv-track-action-list');
          const trigger=premiumDialog.querySelector('[data-hv-track-action-trigger]');
          if(menu&&trigger&&!trigger.hidden){menu.hidden=false;trigger.setAttribute('aria-expanded','true');}
        }
        if(observationDraft!==null){
          const field=premiumDialog.querySelector('#hvFieldObservation');
          if(field){field.value=observationDraft;field.focus({preventScroll:true});}
        }
        if(previousScroll)premiumDialog.scrollTop=previousScroll;
      }
    }
    if(detailPanel)detailPanel.hidden=true;
  }else{
    if(existingDetailModal)existingDetailModal.remove();
    if(detailPanel)detailPanel.innerHTML='';
  }
  portalAssignmentOverlay();
  bindExtraTestPicker();
  let moreSearch=$('hvMoreTestsSearch');if(moreSearch){if(!moreSearch.dataset.bound){moreSearch.addEventListener('input',()=>{drawTestPicker('hvMoreTests',moreSearch.value,true);clearTimeout(serviceSearchTimer);serviceSearchTimer=setTimeout(()=>refreshCentralCatalogForSearch('hvMoreTests',moreSearch.value),280)});moreSearch.addEventListener('focus',()=>refreshCentralCatalogForSearch('hvMoreTests',moreSearch.value));moreSearch.dataset.bound='1'}drawTestPicker('hvMoreTests',moreSearch.value)}
  if(activeTab==='calendar')renderCalendar();
}
async function uploadVisitDocument(id,providedFile=null,options={}){
 if(!cloud.ready||!cloud.client){if(!options.quiet)say('Conecta la agenda antes de adjuntar documentos.');return false}
 const v=visits.find(x=>x.id===id),input=$('hvDocumentFile'),file=providedFile||(input&&input.files&&input.files[0]);
 if(!v||!file){if(!options.quiet)say('Selecciona primero un documento.');return false}
 if(file.size>50*1024*1024){if(!options.quiet)say('El almacenamiento permite hasta 50 MB por documento. Reduce el archivo e inténtalo de nuevo.');return false}
 const ext=(file.name.split('.').pop()||'').toLowerCase();
 const mimeByExt={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',xlsm:'application/vnd.ms-excel.sheet.macroEnabled.12',csv:'text/csv',txt:'text/plain'};
 const mime=mimeByExt[ext];
 if(!mime||(file.type&&file.type!==mime&&!['application/octet-stream'].includes(file.type)&&!(ext==='pdf'&&file.type==='application/x-pdf')&&!(ext==='csv'&&file.type==='application/vnd.ms-excel'))){if(!options.quiet)say('Formato no permitido. Adjunta PDF, JPG, PNG, WEBP, Word, Excel, CSV o TXT.');return false}
 if(ext==='pdf'){
  const signature=new TextDecoder().decode(await file.slice(0,5).arrayBuffer());
  if(signature!=='%PDF-'){if(!options.quiet)say('El archivo seleccionado no tiene una cabecera PDF válida.');return false}
 }
 const safeName=file.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-100)||'documento';
 const path=cloud.workspaceId+'/'+v.id+'/'+crypto.randomUUID()+'_'+safeName;
 try{
  if(window.FleboHomeVisitUploader?.upload){
   await window.FleboHomeVisitUploader.upload(cloud.client,'home-visit-documents',path,file,mime,options.onProgress);
  }else{
   const up=await cloud.client.storage.from('home-visit-documents').upload(path,file,{contentType:mime,upsert:false});
   if(up.error)throw up.error;
  }
  const saved=await cloud.client.from('home_visit_documents').insert({
   workspace_id:cloud.workspaceId,home_visit_id:v.id,file_name:file.name,
   storage_path:path,mime_type:mime,file_size:file.size
  }).select('id').single();
  if(saved.error){
   await cloud.client.storage.from('home-visit-documents').remove([path]);
   throw saved.error;
  }
  if(input&&!providedFile)input.value='';
  if(!options.quiet){await loadCloudVisits();selected=id;render();say('Documento adjuntado correctamente.')}
  return true;
 }catch(error){
  if(!options.quiet){
   cloudNotice('No se pudo adjuntar el documento: '+(error.message||'Error desconocido'),true);
   say('No se pudo adjuntar el documento: '+(error.message||'Error desconocido'));
  }
  return false;
 }
}
async function openVisitDocument(visitId,documentId){const v=visits.find(x=>x.id===visitId),d=v&&(v.documents||[]).find(x=>x.id===documentId);if(!d)return;const popup=window.open('about:blank','_blank');try{const result=await cloud.client.storage.from('home-visit-documents').createSignedUrl(d.storage_path,90);if(result.error)throw result.error;if(popup)popup.location.href=result.data.signedUrl;else window.location.href=result.data.signedUrl}catch(e){if(popup)popup.close();say('No se pudo abrir el documento: '+(e.message||'Error desconocido'))}}
function exportCsv(){let rows=[['Código','Paciente','Documento','Teléfono','Fecha','Hora','Prioridad','Dirección','Responsable','Estado','Pruebas'],...visits.map(v=>[v.id,v.patientName,v.document,v.phone,v.scheduledDate,v.scheduledTime,priorityLabel(v.priority),v.address,v.assignedTo,v.status,v.tests.map(t=>t.name+' - '+t.status+(t.notes?' ('+t.notes+')':'' )).join('; ')] )],csv=rows.map(r=>r.map(x=>'"'+String(x??'').replace(/"/g,'""')+'"').join(',')).join('\r\n'),blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='FleboReport-domicilios-'+today()+'.csv';a.click();URL.revokeObjectURL(url)}

function calendarDateKey(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function calendarVisits(){const source=cloud.role==='technician'?visits.filter(v=>v.assignedUserId===cloud.user?.id):visits;return source}
function renderCalendar(){
 const host=$('hvCalendar');if(!host)return;
 const year=calendarMonth.getFullYear(),month=calendarMonth.getMonth();
 const monthTitle=new Intl.DateTimeFormat('es-PA',{month:'long',year:'numeric'}).format(calendarMonth);
 const first=new Date(year,month,1),offset=(first.getDay()+6)%7,start=new Date(year,month,1-offset);
 const all=calendarVisits(),days=[];
 for(let i=0;i<42;i++){const d=new Date(start.getFullYear(),start.getMonth(),start.getDate()+i),key=calendarDateKey(d),items=all.filter(v=>v.scheduledDate===key);days.push({d,key,items})}
 const weekdays=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
 const cells=days.map(x=>'<button type="button" class="hv-cal-day '+(x.d.getMonth()!==month?'outside ':'')+(x.key===calendarSelectedDate?'selected ':'')+(x.key===today()?'today':'')+'" onclick="hvCalendarSelect(\''+x.key+'\')"><span>'+x.d.getDate()+'</span>'+(x.items.length?'<small>'+x.items.length+' domicilio(s)</small>':'')+'</button>').join('');
 const selected=all.filter(v=>v.scheduledDate===calendarSelectedDate).sort((a,b)=>a.scheduledTime.localeCompare(b.scheduledTime));
 const agenda=selected.length?selected.map(v=>'<button type="button" class="hv-cal-event" onclick="hvCalendarVisit(\''+v.id+'\')"><span><b>'+esc(v.scheduledTime)+' · '+esc(v.patientName||'Paciente')+'</b><small class="hv-priority-label hv-priority-'+priorityDb(v.priority)+'">Prioridad: '+priorityLabel(v.priority)+'</small><small>'+esc(v.assignedTo||'Sin asignar')+' · '+esc(v.address||'')+'</small></span>'+statusBadge(v.status)+'</button>').join(''):'<div class="hv-empty">No hay domicilios programados para esta fecha.</div>';
 host.innerHTML='<div class="hv-cal-head"><div><h2>Calendario de domicilios</h2><p>'+(cloud.role==='technician'?'Tus domicilios asignados para realizar':'Programación de domicilios del equipo')+'</p></div><div class="hv-cal-nav"><button type="button" class="btn" onclick="hvCalendarMove(-1)" aria-label="Mes anterior">‹</button><b>'+esc(monthTitle)+'</b><button type="button" class="btn" onclick="hvCalendarMove(1)" aria-label="Mes siguiente">›</button><button type="button" class="btn" onclick="hvCalendarToday()">Hoy</button></div></div><div class="hv-cal-grid">'+weekdays.map(x=>'<div class="hv-cal-weekday">'+x+'</div>').join('')+cells+'</div><div class="hv-cal-agenda"><h3>'+esc(new Intl.DateTimeFormat('es-PA',{dateStyle:'full'}).format(new Date(calendarSelectedDate+'T12:00:00')))+' · '+selected.length+' domicilio(s)</h3>'+agenda+'</div>';
}
function calendarMove(delta){calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+delta,1);renderCalendar()}
function calendarSelect(date){calendarSelectedDate=date;const d=new Date(date+'T12:00:00');calendarMonth=new Date(d.getFullYear(),d.getMonth(),1);renderCalendar()}
function calendarToday(){calendarSelectedDate=today();calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);renderCalendar()}
function calendarVisit(id){selected=id;activeTab='agenda';render()}
window.hvCalendarMove=calendarMove;window.hvCalendarSelect=calendarSelect;window.hvCalendarToday=calendarToday;window.hvCalendarVisit=calendarVisit;
function enhanceHomeVisitComposition(){
 const workspace=$('hvWorkspace'),createPanel=$('hvCreatePanel'),agendaPanel=$('hvAgendaPanel');
 if(!workspace||workspace.dataset.premiumHierarchy==='1')return;
 workspace.dataset.premiumHierarchy='1';
 const nav=workspace.querySelector('.hv-module-tabs');
 if(nav)nav.setAttribute('aria-label','Navegación de Domicilios');
 const overview=document.createElement('div');
 overview.className='hv-premium-section-intro';
 overview.innerHTML='<div class="hv-premium-section-copy"><span class="hv-premium-section-eyebrow">PANEL OPERATIVO</span><h2>Resumen de visitas</h2><p id="hvPremiumSummary">Seguimiento de asignaciones, muestras y estados del equipo.</p></div>';
 const kpis=$('hvKpis');
 if(kpis)workspace.insertBefore(overview,kpis);
 if(agendaPanel){
  const title=agendaPanel.querySelector('h2');
  if(title){
   const head=document.createElement('div');
   head.className='hv-premium-panel-heading';
   title.parentNode.insertBefore(head,title);head.appendChild(title);
   const caption=document.createElement('span');caption.className='hv-premium-agenda-count';
   caption.innerHTML='<span id="hvAgendaCount">0</span> visitas';
   head.appendChild(caption);
  }
  const filters=agendaPanel.querySelector('.fields');
  if(filters)filters.classList.add('hv-premium-filters');
 }
 if(createPanel){
  const h2=createPanel.querySelector('h2');
  if(h2){
   const caption=document.createElement('p');caption.className='hv-premium-panel-subtitle';
   caption.textContent='Completa los datos por secciones. La información se guarda al pulsar Guardar domicilio.';
   h2.insertAdjacentElement('afterend',caption);
  }
  const fields=createPanel.querySelector(':scope > .fields');
  if(fields&&!fields.dataset.premiumGrouped){
   fields.dataset.premiumGrouped='1';
   fields.classList.add('hv-premium-create-groups');
   const specs=[
    {title:'Paciente',subtitle:'Identificación y datos de contacto',start:'hvPatientLookup'},
    {title:'Programación',subtitle:'Fecha, prioridad y ubicación de la visita',start:'hvDate'},
    {title:'Asignación y pruebas',subtitle:'Flebotomista autorizado y estudios solicitados',start:'hvAssignee'}
   ];
   const all=Array.from(fields.children).filter(el=>el.classList.contains('field'));
   let section=null,body=null;
   for(const field of all){
    const start=specs.find(x=>field.querySelector('#'+x.start));
    if(start||!section){
     const step=specs.indexOf(start)>=0?specs.indexOf(start)+1:1;
     section=document.createElement('fieldset');section.className='hv-premium-fieldset';
     const legend=document.createElement('legend');legend.className='hv-premium-fieldset-legend';
     legend.textContent=String(step).padStart(2,'0')+' · '+(start?.title||'Paciente');section.appendChild(legend);
     const hint=document.createElement('p');hint.className='hv-premium-fieldset-hint';
     hint.textContent=start?.subtitle||'Información del expediente';section.appendChild(hint);
     body=document.createElement('div');body.className='hv-premium-fields';section.appendChild(body);
     fields.appendChild(section);
    }
    body.appendChild(field);
   }
  }
 }
}
function enhanceHomeVisitDetail(dialog){
 if(!dialog)return;
 for(const h3 of Array.from(dialog.children).filter(el=>el.tagName==='H3')){
  const section=document.createElement('section');section.className='hv-premium-detail-section';
  h3.parentNode.insertBefore(section,h3);
  let next=h3;
  while(next&&next.tagName!=='SECTION'){
   const following=next.nextElementSibling;
   section.appendChild(next);
   if(!following||following.tagName==='H3'||following.classList.contains('hv-additional-panel'))break;
   next=following;
  }
 }
}
function mount(){let main=document.querySelector('main.content');if(!main)return;let view=document.createElement('section');view.id='view-domicilios';view.className='view';view.innerHTML='<div class="page-heading hv-premium-hero"><div class="hv-premium-hero-emblem" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15 16 5l13 10v13H3V15Z"/><path d="M12 28v-9h8v9M16 9v6m-3-3h6"/></svg></div><div class="hv-premium-hero-copy"><div class="eyebrow">ATENCIÓN EXTRAMUROS · FLEBOREPORT</div><h1>Domicilios</h1><p>Agenda, visitas y muestras en un mismo lugar.</p></div><div class="heading-actions hv-premium-hero-actions"><button type="button" class="btn hv-premium-export" onclick="hvExport()">Exportar CSV</button></div></div><div class="hv-notice" id="hvConnectionNotice">Conectando la agenda de domicilios con Supabase…</div><nav class="hv-module-tabs" aria-label="Secciones de domicilios"><button type="button" class="hv-module-tab active" data-hv-tab="agenda" aria-selected="true" onclick="hvSetTab(this.dataset.hvTab)">Agenda y seguimiento</button><button type="button" class="hv-module-tab" data-hv-tab="history" aria-selected="false" onclick="hvSetTab(this.dataset.hvTab)">Historial <span class="hv-history-count" id="hvHistoryTabCount">0</span></button><button type="button" class="hv-module-tab" data-hv-tab="calendar" aria-selected="false" onclick="hvSetTab(this.dataset.hvTab)">Calendario</button></nav><style>.hv-calendar-panel{margin:14px 0;padding:16px}.hv-cal-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}.hv-cal-head h2{margin:0;color:#183d56;font-size:17px}.hv-cal-head p{margin:4px 0 0;color:#718596;font-size:12px}.hv-cal-nav{display:flex;align-items:center;gap:8px}.hv-cal-nav>b{text-transform:capitalize;min-width:130px;text-align:center;color:#28495f}.hv-cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.hv-cal-weekday{text-align:center;color:#718596;font-size:11px;font-weight:800;padding:6px 0}.hv-cal-day{min-height:62px;border:1px solid #e0eaf0;border-radius:9px;background:#fff;padding:7px;text-align:left;color:#24445a;display:flex;flex-direction:column;gap:5px}.hv-cal-day.outside{opacity:.38}.hv-cal-day.today{border-color:#62b6aa;background:#f1faf8}.hv-cal-day.selected{border:2px solid #13877d;background:#eaf8f5}.hv-cal-day>span{font-weight:800;font-size:12px}.hv-cal-day small{font-size:9px;color:#087a70;font-weight:750}.hv-cal-agenda{margin-top:15px;border-top:1px solid #e6edf1;padding-top:12px}.hv-cal-agenda h3{font-size:13px;color:#28495f;text-transform:capitalize;margin:0 0 9px}.hv-cal-event{width:100%;display:flex;justify-content:space-between;align-items:center;gap:10px;text-align:left;padding:10px;border:1px solid #e0eaf0;border-radius:9px;background:#fbfdfe;margin:5px 0}.hv-cal-event>span{display:grid;gap:4px;min-width:0}.hv-cal-event small{color:#718596;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.hv-cal-event .hv-status{white-space:nowrap}@media(max-width:650px){.hv-calendar-panel{padding:10px}.hv-cal-grid{gap:3px}.hv-cal-day{min-height:50px;padding:5px 4px}.hv-cal-day small{font-size:8px}.hv-cal-nav{width:100%;justify-content:space-between}.hv-cal-nav>b{min-width:0}.hv-cal-event{align-items:flex-start;flex-direction:column}}</style><div id="hvKpis" class="hv-kpis"></div><section class="panel hv-calendar-panel"><div id="hvCalendar"></div></section><div class="hv-layout"><section class="panel form-panel" id="hvCreatePanel"><h2>Crear domicilio</h2><div class="fields"><div class="field full"><label for="hvPatientLookup">Buscar paciente por cédula o nombre</label><div class="hv-patient-lookup"><input id="hvPatientLookup" autocomplete="off" placeholder="Escribe cédula o nombre del paciente"><button type="button" class="btn" id="hvFindPatient">Buscar</button></div><small id="hvPatientLookupStatus" class="hv-professional-hint">Busca el expediente antes de registrar un paciente nuevo.</small><div id="hvPatientHistory" class="hv-patient-history" hidden></div><input type="hidden" id="hvPatientId"></div><div class="field"><label>Nombre del paciente *</label><input id="hvName" placeholder="Nombre completo"></div><div class="field"><label>Documento / cédula</label><input id="hvDoc" autocomplete="off" placeholder="Identificación"></div><div class="field"><label>Fecha de nacimiento</label><input id="hvBirthDate" type="date"></div><div class="field"><label>Sexo</label><select id="hvSex"><option value="">Sin especificar</option><option>Femenino</option><option>Masculino</option><option>Otro</option><option>Prefiere no indicar</option></select></div><div class="field"><label>Teléfono</label><input id="hvPhone" type="tel" placeholder="+507..."></div><div class="field"><label>Correo electrónico</label><input id="hvEmail" type="email" placeholder="correo@ejemplo.com"></div><div class="field"><label>Fecha *</label><input id="hvDate" type="date" value="'+today()+'"></div><div class="field"><label>Hora *</label><input id="hvTime" type="time" value="08:00"></div><div class="field"><label for="hvPriority">Prioridad del domicilio *</label><select id="hvPriority" required><option value="normal" selected>Normal</option><option value="high">Prioritario</option><option value="urgent">Urgente</option></select><small class="hv-professional-hint">Se mostrará al flebotomista antes de aceptar.</small></div><div class="field full"><label>Dirección completa *</label><textarea id="hvAddress" placeholder="Provincia, distrito, corregimiento, calle, casa y referencias"></textarea></div><div class="field"><label>Flebotomista asignado</label><div class="hv-professional-picker"><input id="hvAssignee" autocomplete="off" placeholder="Escribe el nombre del flebotomista"><div id="hvProfessionalResults" class="hv-professional-results" role="listbox" hidden></div></div><small id="hvProfessionalHint" class="hv-professional-hint">Escribe para buscar entre los flebotomistas registrados.</small></div><div class="field"><label>WhatsApp del flebotomista</label><input id="hvAssigneePhone" type="tel" placeholder="507XXXXXXXX"></div><div class="field full"><label>Pruebas solicitadas *</label>'+testPicker('hvTests')+'</div></div><div class="form-actions"><button class="btn primary" onclick="hvCreate()">Guardar domicilio</button><button class="btn" onclick="hvReset()">Limpiar</button></div><p class="hv-help">Las visitas para mañana o fechas posteriores se asignan directamente. Los domicilios adicionales del día requieren aceptación.</p></section><section class="panel form-panel" id="hvAgendaPanel"><h2>Agenda y seguimiento</h2><div class="fields"><div class="field"><label>Buscar</label><input id="hvSearch" placeholder="Paciente, código o dirección"></div><div class="field"><label>Fecha</label><input id="hvFilterDate" type="date" value=""></div><div class="field full"><label>Estado</label><select id="hvFilterStatus"><option value="">Todos los estados</option>'+['Pendiente de asignación','Pendiente de aceptación','Aceptado','En camino','En domicilio','Muestras tomadas','Finalizado','Rechazado','Cancelado','Reprogramado','No realizado','Paciente ausente','Paciente rechazó la toma'].map(x=>'<option>'+x+'</option>').join('')+'</select></div></div><div id="hvRows" class="hv-visit-list"></div></section></div><section class="panel form-panel hv-history-panel" id="hvHistoryPanel"><div class="hv-section-heading"><div><h2>Historial de domicilios</h2><p>Busca por cédula o nombre, o filtra por la fecha programada.</p></div><span class="hv-history-count" id="hvHistoryCount">0</span></div><div class="fields hv-history-filters"><div class="field"><label for="hvHistorySearch">Buscar paciente</label><input id="hvHistorySearch" type="search" autocomplete="off" placeholder="Cédula o nombre del paciente"></div><div class="field"><label for="hvHistoryDate">Fecha del domicilio</label><input id="hvHistoryDate" type="date"></div></div><div id="hvHistoryRows" class="hv-visit-list"></div></section><section class="panel form-panel hv-detail-panel" id="hvDetail"><div class="hv-empty">Selecciona un domicilio.</div></section>';const workspace=document.createElement('div');workspace.id='hvWorkspace';while(view.children.length>1)workspace.appendChild(view.children[1]);view.appendChild(workspace);
const hvLayout=workspace.querySelector('.hv-layout'),hvCreate=workspace.querySelector('#hvCreatePanel'),hvAgenda=workspace.querySelector('#hvAgendaPanel'),hvCalendar=workspace.querySelector('.hv-calendar-panel');
if(hvLayout)hvLayout.style.display='contents';
if(hvCreate&&hvCalendar)workspace.insertBefore(hvCreate,hvCalendar);
if(hvAgenda&&hvCalendar)workspace.insertBefore(hvAgenda,hvCalendar);
if(!document.getElementById('hv-responsive-agenda-v2')){
 const style=document.createElement('style');style.id='hv-responsive-agenda-v2';
 style.textContent='.hv-priority-label{display:inline-flex;align-items:center;gap:5px;width:max-content;max-width:100%;padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;line-height:1.3}.hv-priority-urgent{background:#fff0ed;color:#b42318;border:1px solid #f3b5ad}.hv-priority-high{background:#fff6df;color:#8a5700;border:1px solid #efd18a}.hv-priority-normal{background:#edf3f7;color:#476174;border:1px solid #d5e0e8}#hvWorkspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}#hvWorkspace>.hv-notice,#hvWorkspace>.hv-push-panel,#hvWorkspace>#hvKpis,#hvWorkspace>.hv-calendar-panel,#hvWorkspace>.hv-detail-panel{grid-column:1/-1}#hvWorkspace>#hvCreatePanel,#hvWorkspace>#hvAgendaPanel{min-width:0;margin:0}#hvWorkspace .hv-layout{display:contents!important}#hvWorkspace .hv-visit-list{display:grid;gap:8px}#hvWorkspace .hv-history-details{margin-top:14px;border-top:1px solid #e3ebf0;padding-top:12px}#hvWorkspace .hv-history-details>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;list-style:none;font-weight:800;color:#31536a;padding:8px 2px}#hvWorkspace .hv-history-details>summary::-webkit-details-marker{display:none}#hvWorkspace .hv-history-count{display:inline-flex;align-items:center;justify-content:center;min-width:25px;height:25px;border-radius:20px;background:#edf3f7;color:#35556b;font-size:12px;padding:0 7px}#hvWorkspace .hv-history-details[open] #hvHistoryRows{margin-top:10px}#hvWorkspace [hidden]{display:none!important}@media(max-width:900px){#hvWorkspace{grid-template-columns:minmax(0,1fr)}}@media(max-width:650px){#hvWorkspace{gap:10px}#hvWorkspace>#hvCreatePanel,#hvWorkspace>#hvAgendaPanel,#hvWorkspace>.hv-calendar-panel{padding:12px}#hvWorkspace .hv-visit{align-items:flex-start;gap:8px;padding:11px}#hvWorkspace .hv-visit>span{min-width:0;overflow-wrap:anywhere}#hvWorkspace .hv-history-details>summary{min-height:42px}}';
 style.textContent+='.hv-detail-backdrop{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(10,28,42,.66);}.hv-detail-dialog{position:relative;width:min(920px,96vw);max-height:min(90vh,900px);overflow:auto;padding:24px;border:1px solid #dce8ed;border-radius:18px;background:#fff;box-shadow:0 24px 80px #071b2b55;overscroll-behavior:contain}.hv-detail-close{position:sticky;top:0;float:right;z-index:2;display:flex;align-items:center;justify-content:center;width:40px;height:40px;margin:-10px -10px 8px 12px;border:1px solid #dce7ed;border-radius:50%;background:#fff;color:#25465c;font-size:27px;line-height:1;cursor:pointer}.hv-detail-close:hover{background:#edf5f7}.hv-detail-dialog .hv-detail-head{padding-right:38px}.hv-detail-dialog .hv-timeline{max-height:260px;overflow:auto}@media(max-width:700px){.hv-detail-backdrop{align-items:flex-end;padding:0}.hv-detail-dialog{width:100%;max-height:94dvh;max-height:94vh;border-radius:20px 20px 0 0;padding:18px 14px calc(20px + env(safe-area-inset-bottom));}.hv-detail-close{width:42px;height:42px;margin:-5px -3px 8px 10px}.hv-detail-dialog .hv-detail-head{padding-right:42px}.hv-detail-dialog .hv-info{grid-template-columns:1fr}.hv-detail-dialog .hv-info .wide{grid-column:auto}}';style.textContent+="#hvWorkspace>.hv-module-tabs{grid-column:1/-1;order:-2;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 2px;padding:5px;border:1px solid #e1eaf0;border-radius:14px;background:#f7fafc}#hvWorkspace>.hv-module-tabs .hv-module-tab{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:9px 14px;border:1px solid transparent;border-radius:10px;background:transparent;color:#456176;font-weight:750;cursor:pointer}#hvWorkspace>.hv-module-tabs .hv-module-tab.active{background:#fff;color:#126f69;border-color:#cfe4e0;box-shadow:0 1px 3px #17394a12}#hvWorkspace>#hvKpis{order:-1}#hvWorkspace>#hvAgendaPanel{grid-column:1;order:1}#hvWorkspace>.hv-detail-panel{grid-column:2;order:2;position:sticky;top:12px;max-height:calc(100vh - 28px);overflow:auto}#hvWorkspace>#hvCreatePanel{grid-column:1/-1;order:3}#hvWorkspace>.hv-history-panel{grid-column:1/-1;order:4}#hvWorkspace>.hv-calendar-panel{grid-column:1/-1;order:5}#hvWorkspace .hv-section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}#hvWorkspace .hv-section-heading h2{margin:0}#hvWorkspace .hv-section-heading p{margin:5px 0 0;color:#718596;font-size:13px}#hvWorkspace>#hvAgendaPanel[hidden],#hvWorkspace>.hv-detail-panel[hidden],#hvWorkspace>#hvCreatePanel[hidden],#hvWorkspace>.hv-history-panel[hidden],#hvWorkspace>.hv-calendar-panel[hidden]{display:none!important}#hvWorkspace .hv-detail-panel{min-width:0}#hvWorkspace .hv-detail-panel .hv-info{grid-template-columns:repeat(2,minmax(0,1fr))}#hvWorkspace .hv-detail-panel .hv-info .wide{grid-column:1/-1}@media(max-width:900px){#hvWorkspace>#hvAgendaPanel{grid-column:1/-1;order:1}#hvWorkspace>.hv-detail-panel{grid-column:1/-1;order:2;position:static;max-height:none;overflow:visible}#hvWorkspace>#hvCreatePanel,#hvWorkspace>.hv-history-panel,#hvWorkspace>.hv-calendar-panel{grid-column:1/-1}#hvWorkspace>.hv-module-tabs{overflow-x:auto;flex-wrap:nowrap}#hvWorkspace>.hv-module-tabs .hv-module-tab{white-space:nowrap}}";
 document.head.appendChild(style);
}
main.appendChild(view);enhanceHomeVisitComposition();enhanceReferenceVisitLayout();window.dispatchEvent(new Event('flebo:domicilios-mounted'));let p=document.querySelector('[data-nav="patients"]');if(p&&!document.querySelector('[data-nav="domicilios"]')){let n=document.createElement('button');n.type='button';n.dataset.nav='domicilios';n.innerHTML='<span>⌂</span>Domicilios';n.onclick=()=>window.navigate('domicilios');p.parentNode.insertBefore(n,p.nextSibling)}const lookupPatient=async()=>{const q=$('hvPatientLookup').value.trim()||$('hvDoc').value.trim();const status=$('hvPatientLookupStatus');if(!q){status.textContent='Escribe una cédula o nombre para buscar.';return}if(!cloud.ready||!cloud.client){status.textContent='La conexión con el laboratorio aún no está lista.';return}status.textContent='Buscando expediente…';try{const result=await cloud.client.rpc('search_workspace_patients',{p_workspace_id:cloud.workspaceId,p_query:q});if(result.error)throw result.error;const rows=result.data?(Array.isArray(result.data)?result.data:[result.data]):[];if(rows.length===1){const p=rows[0],data=p.app_data||{},attentions=Array.isArray(data.attentions)?data.attentions:[],journeys=Array.isArray(data.journeyHistory)?data.journeyHistory:[];$('hvPatientId').value=p.id;$('hvName').value=[p.first_name,p.last_name].filter(Boolean).join(' ');$('hvDoc').value=p.document_number||'';$('hvBirthDate').value=p.birth_date||'';$('hvSex').value=p.sex||'';$('hvPhone').value=p.phone||'';$('hvEmail').value=p.email||'';$('hvAddress').value=p.address||'';let homeRows=[];try{const resultVisits=await cloud.client.from('home_visits').select('id,scheduled_at,address,status').eq('workspace_id',cloud.workspaceId).eq('patient_id',p.id).order('scheduled_at',{ascending:false}).limit(20);if(resultVisits.error)throw resultVisits.error;homeRows=resultVisits.data||[]}catch(e){console.warn('No se pudo cargar el historial de domicilios:',e)}const dateLabel=v=>{if(!v)return'Fecha no registrada';try{return new Intl.DateTimeFormat('es-PA',{dateStyle:'medium',timeZone:'America/Panama'}).format(new Date(v))}catch(_){return String(v)}};const statusLabel=v=>({'pending_assignment':'Pendiente de asignación','pending_acceptance':'Pendiente de aceptación','accepted':'Aceptado','on_the_way':'En camino','arrived':'En domicilio','samples_collected':'Muestras tomadas','completed':'Finalizado','rejected':'Rechazado','cancelled':'Cancelado','rescheduled':'Reprogramado','not_done':'No realizado'}[v]||v||'Sin estado');const attentionHtml=attentions.length?attentions.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).map(a=>'<article class="hv-patient-history-item"><b>'+esc(a.type||'Atención médica')+' · '+esc(dateLabel(a.date))+'</b><small>Profesional: '+esc(a.professional||'No registrado')+'</small>'+(a.reason?'<p><b>Motivo:</b> '+esc(a.reason)+'</p>':'')+((a.tests||[]).length?'<div class="hv-patient-history-tests">'+a.tests.map(t=>'<span>'+esc(t.name||t.testName||'Prueba')+(t.result?' · Resultado: '+esc(t.result):'')+(t.status?' · '+esc(t.status):'')+'</span>').join('')+'</div>':'')+(a.notes?'<p><b>Observaciones:</b> '+esc(a.notes)+'</p>':'')+(a.conclusions?'<p><b>Conclusiones:</b> '+esc(a.conclusions)+'</p>':'')+'</article>').join(''):'<small>Sin atenciones médicas registradas en el expediente sincronizado.</small>';const journeyHtml=journeys.length?journeys.slice().sort((a,b)=>String(b.journeyDate||'').localeCompare(String(a.journeyDate||''))).map(j=>'<article class="hv-patient-history-item"><b>Jornada · '+esc(dateLabel(j.journeyDate||j.date))+'</b><small>'+(Array.isArray(j.testIds)?j.testIds.length:0)+' pruebas asociadas · '+esc(j.status||'Registro de jornada')+'</small></article>').join(''):'<small>Sin jornadas previas registradas en el expediente sincronizado.</small>';const homeHtml=homeRows.length?homeRows.map(v=>'<article class="hv-patient-history-item"><b>Domicilio · '+esc(dateLabel(v.scheduled_at))+'</b><small>'+esc(statusLabel(v.status))+'</small><p>'+esc(v.address||'Sin dirección registrada')+'</p></article>').join(''):'<small>Sin domicilios previos vinculados a este paciente.</small>';const history=$('hvPatientHistory');if(history){history.hidden=false;history.innerHTML='<div class="hv-patient-history-head"><b>Expediente central encontrado</b><span>Información sincronizada</span></div><div class="hv-patient-history-grid"><span><b>'+attentions.length+'</b><small>Atenciones médicas</small></span><span><b>'+journeys.length+'</b><small>Registros de jornada</small></span><span><b>'+homeRows.length+'</b><small>Domicilios recientes</small></span></div><div class="hv-patient-history-section"><b>Datos del expediente</b><p>'+esc([data.company?'Empresa: '+data.company:'',data.emergency?'Contacto de emergencia: '+data.emergency:'',data.emergencyPhone?'Teléfono de emergencia: '+data.emergencyPhone:''].filter(Boolean).join(' · ')||'Sin datos adicionales del expediente.')+'</p>'+(data.generalNotes||data.notes?'<p><b>Notas generales:</b> '+esc(data.generalNotes||data.notes)+'</p>':'')+'</div><details class="hv-patient-history-details" open><summary>Historial de atenciones médicas</summary>'+attentionHtml+'</details><details class="hv-patient-history-details"><summary>Historial de jornadas</summary>'+journeyHtml+'</details><details class="hv-patient-history-details"><summary>Historial de domicilios</summary>'+homeHtml+'</details><small>El domicilio actual quedará vinculado al mismo expediente central.</small>'}status.textContent='Expediente encontrado. Se vinculará al domicilio.'}else if(rows.length>1){status.textContent='Se encontraron varios resultados. Refina la búsqueda con la cédula completa.'}else{$('hvPatientId').value='';if(/^[0-9A-Za-z-]{4,}$/.test(q)&&!q.includes(' '))$('hvDoc').value=q;status.textContent='No existe un expediente con esos datos. Completa la información y se creará al guardar el domicilio.'}}catch(e){status.textContent='No se pudo buscar el paciente: '+(e.message||'Error');}};$('hvFindPatient').addEventListener('click',lookupPatient);$('hvPatientLookup').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();lookupPatient()}});$('hvDoc').addEventListener('change',()=>{if($('hvDoc').value.trim()){$('hvPatientLookup').value=$('hvDoc').value.trim();lookupPatient()}});bindProfessionalPicker();['hvSearch','hvFilterDate','hvFilterStatus','hvHistorySearch','hvHistoryDate'].forEach(id=>{$(id).oninput=render;$(id).onchange=render});$('hvDate').min=today();['hvTests','hvMoreTests'].forEach(prefix=>{let input=$(prefix+'Search'),host=$(prefix+'Choices'),dropdown=$(prefix+'Dropdown');if(input){input.addEventListener('focus',()=>drawTestPicker(prefix,input.value,true));input.addEventListener('input',()=>drawTestPicker(prefix,input.value,true));input.addEventListener('keydown',e=>{if(e.key==='Escape'&&dropdown){dropdown.hidden=true;input.setAttribute('aria-expanded','false')}})}if(host)host.dataset.bound='1'});document.addEventListener('click',e=>{let add=e.target.closest('[data-add-test]');if(add){toggleTest(add.dataset.prefix,add.dataset.addTest);return}let remove=e.target.closest('[data-remove-test]');if(remove){let prefix=remove.dataset.prefix,ids=selectionForPicker(prefix);let at=ids.indexOf(remove.dataset.removeTest);if(at>=0)ids.splice(at,1);drawTestPicker(prefix,$(prefix+'Search')?.value||'',false)}});document.addEventListener('click',e=>{['hvTests','hvMoreTests','hvExtraTests'].forEach(prefix=>{let wrap=document.querySelector('#'+prefix+'Search')?.closest('.hv-test-picker'),dropdown=$(prefix+'Dropdown'),input=$(prefix+'Search');if(wrap&&dropdown&&!wrap.contains(e.target)){dropdown.hidden=true;if(input)input.setAttribute('aria-expanded','false')}})});drawTestPicker('hvTests','');render();syncPushActivationUI();connectCloud()}
function bindProfessionalPicker(){
 const input=$('hvAssignee'),results=$('hvProfessionalResults'),hint=$('hvProfessionalHint');
 if(!input||!results||input.dataset.professionalBound==='1')return;
 input.dataset.professionalBound='1';
 const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
 if(!document.getElementById('hvProfessionalPickerStyles')){
  const style=document.createElement('style');style.id='hvProfessionalPickerStyles';
  style.textContent='.hv-professional-picker{position:relative}.hv-professional-results{position:absolute;z-index:9999;top:calc(100% + 5px);left:0;right:0;max-height:260px;overflow:auto;background:#fff;border:1px solid #cbd8e2;border-radius:12px;box-shadow:0 12px 28px #16324a26;padding:6px}.hv-professional-results[hidden]{display:none!important}.hv-professional-option{display:flex;flex-direction:column;gap:3px;width:100%;padding:11px 12px;border:0;border-radius:8px;background:#fff;color:#18344b;text-align:left;cursor:pointer}.hv-professional-option:hover,.hv-professional-option:focus{background:#edf6fb;outline:2px solid #9bcde2}.hv-professional-option small{font-size:11px;color:#60788a}.hv-professional-empty{padding:12px;color:#526b7e;font-size:13px}';
  document.head.appendChild(style);
 }
 let directory=null,directoryPromise=null;
 const loadDirectory=async()=>{
  if(directory)return directory;
  if(directoryPromise)return directoryPromise;
  directoryPromise=(async()=>{
   const {data,error}=await cloud.client.rpc('list_domicile_assignable_members',{p_workspace_id:cloud.workspaceId});
   if(error)throw error;
   directory=(data||[]).filter(row=>row.user_id).map(row=>({
    id:row.professional_id||'member-'+row.user_id,
    name:row.display_name||'Usuario del laboratorio',
    user_id:row.user_id,member_role:row.member_role||'',
    professional_id:row.professional_id||null
   }));
   window.__hvProfessionals=directory;
   return directory;
  })();
  try{return await directoryPromise}finally{directoryPromise=null}
 };
 input.addEventListener('input',()=>{
  selectedProfessional=null;
  const seq=++professionalSearchSeq;
  clearTimeout(professionalSearchTimer);
  const q=input.value.trim();
  if(q.length<2){results.hidden=true;results.innerHTML='';if(hint)hint.textContent='Escribe al menos 2 letras para buscar.';return}
  results.hidden=false;results.innerHTML='<div class="hv-professional-empty">Buscando flebotomistas…</div>';
  if(hint)hint.textContent='Consultando el directorio del laboratorio…';
  professionalSearchTimer=setTimeout(async()=>{
   try{
    if(!cloud.ready||!cloud.client||!cloud.workspaceId){results.innerHTML='<div class="hv-professional-empty">La agenda todavía se está conectando. Espera unos segundos e intenta nuevamente.</div>';if(hint)hint.textContent='Conectando con el laboratorio…';return}
    const all=await loadDirectory();if(seq!==professionalSearchSeq)return;
    const nq=normalize(q);
    const items=all.filter(p=>normalize(p.name).includes(nq)).slice(0,12);
    results.innerHTML=items.length?items.map(p=>'<button type="button" class="hv-professional-option" data-professional-id="'+esc(p.id)+'"><b>'+esc(p.name)+'</b><small>'+(p.member_role==='admin'?'Administrador · Recibirá notificación':'Cuenta activa · Recibirá notificación')+'</small></button>').join(''):'<div class="hv-professional-empty">No se encontraron flebotomistas activos que coincidan con «'+esc(q)+'».</div>';
    results.hidden=false;
    if(hint)hint.textContent=items.length?'Selecciona un nombre de la lista para asignarlo.':'Prueba con otra parte del nombre o verifica que el usuario esté activo.';
   }catch(e){
    if(seq!==professionalSearchSeq)return;
    results.innerHTML='<div class="hv-professional-empty">No se pudo consultar el directorio: '+esc(e.message||'Error de conexión')+'</div>';
    results.hidden=false;if(hint)hint.textContent=e.message||'Error al buscar.';
   }
  },180);
 });
 results.addEventListener('click',e=>{
  const btn=e.target.closest('[data-professional-id]');if(!btn)return;
  const p=(window.__hvProfessionals||[]).find(x=>x.id===btn.dataset.professionalId);if(!p)return;
  selectedProfessional=p;input.value=p.name;results.hidden=true;results.innerHTML='';
  if(hint)hint.textContent=p.user_id?'Flebotomista seleccionado. Se enviará una notificación al guardar.':'Este perfil no tiene cuenta vinculada y no puede recibir notificaciones.';
 });
 results.addEventListener('mousedown',e=>e.preventDefault());
 input.addEventListener('keydown',e=>{if(e.key==='Escape'){results.hidden=true;}});
}

function closeAssignmentOverlays(){document.querySelectorAll('.hv-assignment-overlay').forEach(node=>node.remove())}
function dismissInvitation(id){dismissedInvitationId=id;closeAssignmentOverlays();render()}function reopenInvitation(id){dismissedInvitationId='';selected=id;render()}window.hvDismissInvitation=dismissInvitation;window.hvReopenInvitation=reopenInvitation;
/* El lector PDF necesita el catálogo aunque la sincronización administrativa
   de servicios siga ejecutándose. Esta consulta es SOLO LECTURA y respeta RLS. */
let homeOrderCatalogReadPromise=null;
const canReadHomeOrderCatalog=()=>!!(cloud.client&&cloud.user?.id&&cloud.workspaceId&&
 ['admin','clinician','reception'].includes(cloud.role));
const visibleHomeOrderCatalog=()=>canReadHomeOrderCatalog()
 ?remoteCatalog.filter(t=>t&&asUuid(t.id)&&t.name).map(t=>({id:t.id,name:t.name,code:t.code||'',description:t.description||'',aliases:t.aliases||'',abbreviations:t.abbreviations||'',active:true}))
 :[];
window.hvOrderCatalog=visibleHomeOrderCatalog;
window.hvOrderEnsureCatalog=async function(){
 if(!canReadHomeOrderCatalog())throw new Error('Todavía no se ha establecido una sesión autorizada de Domicilios.');
 if(homeOrderCatalogReadPromise)return homeOrderCatalogReadPromise;
 const workspace=cloud.workspaceId,user=cloud.user.id;
 homeOrderCatalogReadPromise=(async()=>{
  // No esperar las escrituras de loadServiceCatalog(): las pruebas ya
  // guardadas en services deben estar disponibles inmediatamente.
  // Supabase limita cada respuesta de la API (habitualmente 1000 filas).
  // Una petición .limit(2000) puede devolver una lista incompleta sin error.
  // Paginar con orden estable de ID hasta obtener todas las pruebas activas.
  const PAGE_SIZE=400,MAX_CATALOG_ROWS=20000,allRows=[];
  for(let start=0;start<MAX_CATALOG_ROWS;start+=PAGE_SIZE){
   const result=await cloud.client.from('services')
    .select('id,catalog_source_id,code,name,category,description,fields,active')
    .eq('workspace_id',workspace)
    .eq('active',true)
    .order('id')
    .range(start,start+PAGE_SIZE-1);
   if(result.error)throw new Error('No se pudo leer el catálogo completo (bloque '+(Math.floor(start/PAGE_SIZE)+1)+'): '+(result.error.message||'Error de conexión o permisos.'));
   if(workspace!==cloud.workspaceId||user!==cloud.user?.id)
    throw new Error('La sesión cambió durante la lectura de las pruebas.');
   const batch=result.data||[];
   allRows.push(...batch);
   if(batch.length<PAGE_SIZE)break;
   if(allRows.length>=MAX_CATALOG_ROWS)throw new Error('El catálogo supera el límite de lectura segura; no se autoseleccionarán pruebas de una lista incompleta.');
  }
  const result={data:allRows};
  if(workspace!==cloud.workspaceId||user!==cloud.user?.id)
   throw new Error('La sesión cambió durante la consulta del catálogo. Vuelve a intentarlo.');
  const fresh=(result.data||[]).filter(x=>x&&asUuid(x.id)&&x.name).map(x=>{
   const fields=x.fields&&typeof x.fields==='object'?x.fields:{};
   return {id:x.id,sourceCatalogId:x.catalog_source_id||null,code:x.code||'',name:x.name,
    sample:fields.sample||'',vessel:fields.vessel||'',colorName:fields.vessel?fields.colorName||'':'',
    fasting:fields.fasting||'',conditions:fields.conditions||'',instructions:fields.instructions||'',
    volume:fields.volume||'',method:fields.method||'',color:fields.vessel?fields.color||'':'',shape:fields.vessel?fields.shape||'':'',
    category:x.category||'',description:x.description||'',
    abbreviations:fields.abbreviations||fields.abbreviation||fields.siglas||'',
    aliases:fields.aliases||fields.synonyms||fields.sinonimos||fields.alternateNames||''};
  });
  // Reemplazar solo si la lectura resultó satisfactoria. Ante un error,
  // conservar el catálogo anterior; no borrar ni archivar ninguna prueba.
  remoteCatalog=fresh;
  if($('hvTestsSearch'))drawTestPicker('hvTests',$('hvTestsSearch').value||'',false);
  if($('hvMoreTestsSearch'))drawTestPicker('hvMoreTests',$('hvMoreTestsSearch').value||'',false);
  return visibleHomeOrderCatalog();
 })().finally(()=>{homeOrderCatalogReadPromise=null});
 return homeOrderCatalogReadPromise;
};
window.hvOrderApplyTests=ids=>{
 if(!canReadHomeOrderCatalog())return 0;
 const unique=[...new Set(Array.isArray(ids)?ids:[])].filter(id=>asUuid(id)&&remoteCatalog.some(t=>t.id===id));
 const before=newTestSelection.length;
 unique.forEach(id=>{if(!newTestSelection.includes(id))newTestSelection.push(id)});
 drawTestPicker('hvTests','',false);
 return newTestSelection.length-before;
};
window.hvCreate=create;window.hvAddAdditionalPatient=addAdditionalPatient;window.hvReviewAdditionalPatient=reviewAdditionalPatient;window.hvReset=reset;window.hvStatus=changeStatus;window.hvAddTests=addTests;window.hvTestStatus=testStatus;window.hvToggleTest=toggleTest;window.hvSelect=async id=>{if(!visits.some(v=>v.id===id)){try{if(!await loadVisitForHistoryAction(id)){say('No se pudo consultar el domicilio.');return;}}catch(error){say('No se pudo consultar el expediente: '+(error?.message||'Error de conexión'));return;}}selected=id;detailOpen=true;moreTestSelection=[];render()};
window.hvRefreshVoluntary=async id=>{
 homeVisitSyncCursor=null;
 await loadCloudVisits();
 const found=visits.some(v=>String(v.id)===String(id));
 if(found){selected=String(id);detailOpen=true;activeTab='agenda';referenceQuickStatus='';dismissedInvitationId='';}
 render();
 return found;
};window.hvCloseDetail=event=>{
 if(event&&event.target!==event.currentTarget)return;
 detailOpen=false;
 // Cerrar el modal sin reconstruir la agenda: evita un destello temporal
 // de la acción roja de archivado y mantiene intactos los controles y filtros.
 document.querySelector('body > .hv-assignment-overlay')?.remove();
 const backdrop=document.querySelector('body > .hv-detail-backdrop');
 if(backdrop)backdrop.remove();
 const panel=$('hvDetail');
 if(panel){panel.hidden=true;panel.replaceChildren();}
};window.hvOpenNotificationVisit=async id=>{
 if(!asUuid(id))return;
 const url=new URL(location.href);
 url.searchParams.set('view','domicilios');url.searchParams.set('visit',id);
 history.replaceState(history.state,'',url);
 if(!cloud.ready){await connectCloud();return;}
 try{await loadCloudVisits();}
 catch(error){cloudNotice('No se pudo cargar el domicilio asignado: '+(error.message||'error de conexión'),true);}
};window.hvExport=exportCsv;window.hvUploadDocument=uploadVisitDocument;window.hvOpenDocument=openVisitDocument;window.hvSaveFieldObservation=saveFieldObservation;
async function activatePush(){
 const button=$('hvActivatePush'),status=$('hvPushStatus');
 const set=(message,error=false)=>{if(status){status.textContent=message;status.style.color=error?'#a33e47':'#557184'}};
 if(!cloud.ready||!cloud.client){set('Inicia sesión y espera a que la agenda conecte con el laboratorio.',true);return}
 const appleMobile=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installedWebApp=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;
 if(appleMobile&&!installedWebApp){set('Para instalar FleboReport en este iPad: abre esta página en Safari, toca Compartir → Añadir a pantalla de inicio, activa «Abrir como app» y pulsa Añadir. Después abre FleboReport desde el nuevo icono y vuelve a tocar Activar notificaciones.',true);return}
 if(appleMobile&&(!('PushManager'in window)||!('Notification'in window))){set('Las notificaciones web requieren iPadOS 16.4 o posterior. Actualiza el iPad desde Ajustes → General → Actualización de software y vuelve a intentarlo desde FleboReport instalada en la pantalla de inicio.',true);return}
 if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)||!window.isSecureContext){set('Este navegador o contexto no admite notificaciones Push. En iPad, abre FleboReport instalada desde la pantalla de inicio y utiliza iPadOS 16.4 o posterior.',true);return}
 if(button){button.disabled=true;button.textContent='Activando…'}
 try{
  let permission=Notification.permission;
  if(permission==='default')permission=await Notification.requestPermission();
  if(permission!=='granted'){set(permission==='denied'?'El permiso está bloqueado. Habilita Notificaciones en los ajustes del navegador para este sitio.':'No se concedió el permiso de notificaciones.',true);return}
  const ok=await registerPushIfPermitted();
  if(!ok){set(window.hvPushLastError||'No se pudo registrar el dispositivo. Revisa la configuración Push del servidor.',true);return}
  set('Notificaciones activadas en este dispositivo. Recibirás avisos de domicilios.');
  if(button){button.textContent='Notificaciones activadas';button.classList.remove('primary')}
 }catch(e){set('Error al activar: '+(e.message||'Push failed'),true)}
 finally{if(button&&button.textContent==='Activando…'){button.disabled=false;button.textContent='Reintentar activación'}}
}
window.hvActivatePush=activatePush;
async function testPushInBackground(){
 const button=$('hvTestPush'),status=$('hvPushStatus');
 const set=(message,error=false)=>{if(status){status.textContent=message;status.style.color=error?'#a33e47':'#557184'}};
 if(!cloud.ready||!cloud.client){set('Inicia sesión y espera a que la agenda conecte con el laboratorio.',true);return}
 if(!('Notification'in window)||Notification.permission!=='granted'){set('Primero activa y concede el permiso de notificaciones en este dispositivo.',true);return}
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!window.isSecureContext){set('Este navegador no admite notificaciones Push en segundo plano.',true);return}
 if(button){button.disabled=true;button.textContent='Enviando prueba…'}
 try{
  const activated=await registerPushIfPermitted();
  if(!activated)throw new Error(window.hvPushLastError||'No se pudo registrar o renovar este dispositivo para Push.');
  const registration=await navigator.serviceWorker.ready;
  const subscription=await registration.pushManager.getSubscription();
  if(!subscription)throw new Error('No existe una suscripción Push activa en este dispositivo. Pulsa Activar notificaciones y vuelve a probar.');
  const result=await invokeDomicileNotifications({action:'test-push'});
  if(!result?.ok||!result.sent)throw new Error(result?.error||'El servidor no confirmó el envío de la notificación de prueba.');
  set('Prueba enviada al proveedor Push ('+result.sent+' dispositivo(s)). Ahora vuelve a la pantalla de inicio sin cerrar FleboReport y espera hasta 30 segundos. Si no aparece, revisaremos el navegador, el permiso y el Service Worker.');
 }catch(e){set('No se pudo enviar la prueba: '+(e.message||'Error desconocido'),true)}
 finally{if(button){button.disabled=false;button.textContent='Probar notificación en segundo plano'}}
}
window.hvTestPush=testPushInBackground;
let style=document.createElement('style');style.textContent='.hv-field-screen{display:grid;gap:13px}.hv-field-banner{padding:20px;border-radius:17px;background:linear-gradient(135deg,#e8f7f5,#f3f8ff);border:1px solid #d6e9e8}.hv-field-banner>span{font-size:10px;font-weight:850;letter-spacing:1px;color:#087f76}.hv-field-banner h2{margin:7px 0;font-size:23px;color:#173d55}.hv-field-banner p{margin:0;color:#627b8b;font-size:13px}.hv-field-current{margin-top:12px}.hv-field-card{padding:16px;border:1px solid #dce8ed;border-radius:15px;background:#fff;box-shadow:0 6px 18px #163d5508}.hv-field-card h3{margin:0 0 12px;font-size:15px;color:#173d55}.hv-field-info{display:grid;grid-template-columns:1fr 1fr;gap:9px}.hv-field-info>div{display:grid;gap:5px;padding:11px;border-radius:10px;background:#f5f8fa;min-width:0}.hv-field-info .wide{grid-column:1/-1}.hv-field-info small,.hv-field-test small{font-size:11px;color:#657d8c}.hv-field-info b{font-size:13px;overflow-wrap:anywhere}.hv-field-map{display:flex;justify-content:center;margin-top:12px;text-decoration:none}.hv-field-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.hv-field-section-head span{font-size:11px;color:#678090}.hv-field-vessels{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.hv-field-vessel{display:grid;min-width:85px;gap:3px;padding:9px 12px;border-radius:10px;background:#eaf5f3;color:#176e65}.hv-field-vessel b{font-size:19px}.hv-field-vessel small{font-size:10px}.hv-field-tests{display:grid;gap:8px}.hv-field-test{display:grid;gap:7px;padding:12px;border:1px solid #e1eaf0;border-radius:12px}.hv-field-test-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.hv-field-test-top>div{display:grid;gap:4px}.hv-field-test-top b{font-size:13px;color:#183c54}.hv-field-test-state{padding:5px 8px;border-radius:20px;font-size:10px;font-weight:800;white-space:nowrap;background:#fff4db;color:#8b6417}.hv-field-test-state.ok{background:#e7f7f0;color:#13734f}.hv-field-test-state.bad{background:#fff0f0;color:#a33e47}.hv-field-select{display:grid;gap:5px;font-size:11px;color:#587184}.hv-field-select select{width:100%;min-height:42px;padding:8px;border:1px solid #d8e5eb;border-radius:9px;background:#fff}.hv-field-note{color:#9b4b38!important}.hv-field-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px}.hv-field-action{min-height:48px;white-space:normal}.hv-field-screen textarea{width:100%;padding:11px;border:1px solid #d8e5eb;border-radius:10px;resize:vertical;margin-bottom:9px}.hv-field-screen .hv-field-actions .btn:only-child{grid-column:1/-1}@media(max-width:560px){.hv-field-card{padding:13px}.hv-field-banner{padding:16px}.hv-field-banner h2{font-size:20px}.hv-field-info{grid-template-columns:1fr}.hv-field-info .wide{grid-column:auto}.hv-field-actions{grid-template-columns:1fr}.hv-field-action{width:100%;min-height:50px}.hv-field-vessel{flex:1 1 100px}}';style.textContent+='.hv-patient-history-section{margin:10px 0;padding:9px;border-radius:9px;background:#fff}.hv-patient-history-section>b{font-size:10px}.hv-patient-history-section p{margin:5px 0;font-size:10px;line-height:1.5}.hv-patient-history-details{margin:8px 0;border:1px solid #dce9ec;border-radius:9px;background:#fff;overflow:hidden}.hv-patient-history-details summary{padding:9px 10px;color:#27566b;font-size:10px;font-weight:800;cursor:pointer}.hv-patient-history-item{padding:9px 10px;border-top:1px solid #edf2f4}.hv-patient-history-item>b{display:block;color:#294e63;font-size:10px}.hv-patient-history-item small{display:block;margin-top:4px;color:#668393;font-size:9px}.hv-patient-history-item p{margin:5px 0;font-size:9px;line-height:1.5;white-space:pre-wrap}.hv-patient-history-tests{display:grid;gap:4px;margin-top:6px}.hv-patient-history-tests span{padding:5px 7px;border-radius:6px;background:#f3f8fa;color:#4b6d7e;font-size:9px}.hv-patient-history-details>small{display:block;padding:9px;color:#748b98}';style.textContent+='.hv-patient-history{margin-top:8px;padding:11px;border:1px solid #cfe5e4;border-radius:10px;background:linear-gradient(145deg,#f0faf8,#f8fcfd);color:#31576b}.hv-patient-history-head{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:11px}.hv-patient-history-head span,.hv-patient-history small{font-size:9px;color:#668393}.hv-patient-history-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:9px 0}.hv-patient-history-grid span{display:grid;gap:3px;padding:8px;border-radius:8px;background:#fff}.hv-patient-history-grid b{font-size:17px;color:#167c75}.hv-patient-history-grid small{font-size:9px;color:#617d8e}.hv-patient-history p{margin:5px 0;font-size:10px;white-space:pre-line}.hv-additional-panel{margin-top:20px;padding:16px;border:1px solid #dce8ed;border-radius:13px;background:#fbfdfe}.hv-additional-panel h3{margin:0 0 7px}.hv-additional-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.hv-additional-heading>div{min-width:0}.hv-additional-heading .hv-help{margin:5px 0 0}.hv-additional-toggle{flex:0 0 auto;min-height:42px;white-space:nowrap}.hv-additional-form[hidden]{display:none!important}.hv-additional-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px;margin:8px 0;border:1px solid #e1eaf0;border-radius:10px;background:#fff}.hv-additional-row>div:first-child{display:grid;gap:4px}.hv-additional-row small{font-size:11px;color:#647b8a}.hv-additional-actions{display:flex;gap:6px;flex-wrap:wrap}.hv-additional-form{margin-top:14px;padding-top:13px;border-top:1px solid #dce8ed}.hv-additional-form h4{margin:0 0 10px}.hv-additional-form .fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.hv-additional-form input{width:100%}@media(max-width:560px){.hv-additional-row{align-items:flex-start;flex-direction:column}.hv-additional-form .fields{grid-template-columns:1fr}}.hv-patient-lookup{display:flex;gap:7px}.hv-patient-lookup input{flex:1;min-width:0}.hv-patient-lookup button{white-space:nowrap}.hv-patient-lookup-status{display:block;margin-top:5px;font-size:11px;color:#587184}';style.textContent+='#hvWorkspace[hidden],#fleboAuthPanel[hidden]{display:none!important}.hv-test-picker{display:grid;gap:8px;position:relative}.hv-test-picker>input[type=search]{display:block;width:100%;min-height:46px;padding:12px 14px!important;font-size:14px!important;line-height:1.3;cursor:text;pointer-events:auto;touch-action:manipulation}.hv-test-picker>input[type=search]:focus{outline:3px solid #0c8b8330;border-color:#0c8b83}.hv-test-dropdown{position:relative;z-index:12;display:grid;gap:7px;padding:9px;border:1px solid #dce7ed;border-radius:11px;background:#fff;box-shadow:0 10px 28px #173b521c}.hv-test-dropdown[hidden]{display:none!important}.hv-test-picker input{width:100%;min-height:42px;border:1px solid #dce7ed;border-radius:9px;padding:10px 12px;background:#fff;color:#1b394e;font-size:12px}.hv-test-choices{display:grid;gap:5px;max-height:190px;overflow:auto;padding:2px}.hv-test-result{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;justify-content:stretch;gap:4px;width:100%;min-width:0;max-width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);text-align:left;cursor:pointer;white-space:normal;writing-mode:horizontal-tb;overflow-wrap:anywhere;word-break:normal;line-height:1.4}.hv-test-result b{display:block;width:100%;min-width:0;font-size:12px;white-space:normal;writing-mode:horizontal-tb;overflow-wrap:anywhere;word-break:normal;line-height:1.4}.hv-test-result small{display:block;width:100%;min-width:0;font-size:10px;color:var(--muted);white-space:normal;writing-mode:horizontal-tb;overflow-wrap:anywhere;word-break:normal;line-height:1.35}.hv-test-choices,.hv-review-correction,.hv-review-correction *{min-width:0;max-width:100%}.hv-review-correction .hv-test-result{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;text-align:left}.hv-review-correction .hv-test-result b,.hv-review-correction .hv-test-result small{width:100%;text-align:left;white-space:normal;writing-mode:horizontal-tb;overflow-wrap:anywhere;word-break:normal}.hv-test-result:active{background:#eef9f6;border-color:#0c8b83}.hv-selected-tests{display:flex;gap:6px;flex-wrap:wrap;padding:0;background:transparent;color:#176e65;font-size:10px}.hv-test-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 8px;border-radius:7px;background:#eaf5f3}.hv-test-chip button{border:0;background:transparent;color:#9b2c2c;font-weight:800;font-size:14px;line-height:1;cursor:pointer}.hv-professional-picker{position:relative}.hv-professional-results{position:absolute;z-index:30;top:100%;left:0;right:0;display:grid;gap:5px;max-height:220px;overflow:auto;padding:8px;background:#fff;border:1px solid #dce7ed;border-radius:10px;box-shadow:0 10px 28px #173b521c}.hv-professional-results[hidden]{display:none!important}.hv-professional-option{display:grid;gap:3px;width:100%;padding:10px;text-align:left;border:1px solid #e5edf1;border-radius:8px;background:#fff;color:#1b394e}.hv-professional-option small,.hv-professional-hint{font-size:10px;color:#667b8a}.hv-professional-empty{padding:10px;font-size:11px;color:#667b8a}.hv-push-panel{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:0 0 14px;padding:14px 16px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow)}.hv-push-panel b,.hv-push-panel small{display:block}.hv-push-panel b{font-size:12px;color:var(--navy)}.hv-push-panel small{margin-top:5px;color:var(--muted);font-size:10px;line-height:1.45}.hv-push-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}.hv-push-actions button{white-space:normal}.hv-push-panel button:disabled{opacity:.65;cursor:wait}@media(max-width:560px){.hv-push-panel{align-items:stretch;flex-direction:column}.hv-push-actions{display:grid;grid-template-columns:1fr}.hv-push-actions button{width:100%;min-height:44px}}.hv-notice{padding:12px 15px;border:1px solid #f0dfb8;background:#fff9eb;color:#76591b;border-radius:12px;font-size:11px;margin-bottom:14px}.hv-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}.hv-kpi{background:#fff;border:1px solid var(--line);border-radius:13px;padding:14px}.hv-kpi small{display:block;color:var(--muted)}.hv-kpi b{display:block;margin-top:5px;font-size:24px;color:var(--navy)}.hv-layout{display:grid;grid-template-columns:1fr 1fr;gap:14px}.hv-visit-list{display:grid;gap:7px;margin-top:12px;max-height:560px;overflow:auto}.hv-visit{display:flex;align-items:center;justify-content:space-between;gap:9px;text-align:left;padding:11px;border:1px solid var(--line);border-radius:11px;background:#fff;width:100%}.hv-visit.selected{border-color:#0c8b83;background:#f0faf8}.hv-visit b,.hv-visit small{display:block}.hv-visit small{font-size:9px;color:var(--muted);margin-top:3px}.hv-status{display:inline-flex;align-items:center;justify-content:center;min-height:28px;line-height:1.2;text-align:center;white-space:normal;border-radius:99px;padding:5px 10px;background:#fff3d9;color:#8b6417;font-size:9px;font-weight:800}.hv-status.done{background:#e7f7f0;color:#13734f}.hv-status.bad{background:#fff0f0;color:#a33e47}.hv-status.active{background:#eaf3ff;color:#2266a2}.hv-detail-panel{margin-top:14px}.hv-review-overlay{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:14px;background:#10233fb8;overflow:auto}.hv-review-modal{width:min(760px,100%);max-height:min(92vh,900px);display:flex;flex-direction:column;background:#fff;border-radius:18px;box-shadow:0 24px 80px #07162955;overflow:hidden;color:#18344b}.hv-review-header{display:flex;justify-content:space-between;gap:14px;padding:20px 22px;border-bottom:1px solid #e6edf2}.hv-review-header h2{margin:6px 0;font-size:21px}.hv-review-header p{margin:0;color:#60788a;font-size:12px;line-height:1.5}.hv-review-close{width:38px;height:38px;flex:0 0 38px;border:0;border-radius:50%;background:#eef3f6;color:#24445b;font-size:25px}.hv-review-body{padding:18px 22px;overflow:auto}.hv-review-body h3{margin:4px 0 12px;font-size:15px}.hv-review-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:20px}.hv-review-grid>div,.hv-review-meta>span{display:grid;gap:5px;padding:11px;border-radius:10px;background:#f4f8fa;min-width:0}.hv-review-grid small,.hv-review-meta small{font-size:10px;color:#6c8291}.hv-review-grid b,.hv-review-meta b{font-size:12px;overflow-wrap:anywhere}.hv-review-grid .wide,.hv-review-meta .wide{grid-column:1/-1}.hv-review-section-title{display:flex;justify-content:space-between;align-items:center;gap:8px}.hv-review-section-title strong{font-size:11px;color:#087f76}.hv-review-test{padding:12px;margin:8px 0;border:1px solid #e3ebef;border-radius:12px}.hv-review-bulk{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:12px 0;padding:12px;border:1px solid var(--line);border-radius:12px;background:#f5f9ff}.hv-review-bulk span{font-size:12px;font-weight:700;color:var(--muted)}.hv-review-choice{display:grid;gap:4px;min-width:130px;font-size:10px;color:var(--muted);font-weight:600}.hv-review-choice select{max-width:100%;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:#fff;color:#24364b;font-size:12px}.hv-review-test-head{display:flex;justify-content:space-between;gap:10px;align-items:center}.hv-review-test-head b{font-size:13px}.hv-review-state{padding:5px 8px;border-radius:20px;background:#eaf3ff;color:#245f95;font-size:10px;font-weight:700}.hv-review-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:10px}.hv-review-chips{display:flex;gap:7px;flex-wrap:wrap}.hv-review-chip{padding:7px 10px;background:#eaf5f6;border-radius:8px;font-size:11px}.hv-review-warning{margin:18px 0 0;padding:12px;border-radius:10px;background:#fff8e8;color:#795d20;font-size:11px;line-height:1.5}.hv-review-footer{display:flex;justify-content:flex-end;gap:9px;padding:14px 22px;border-top:1px solid #e6edf2;background:#fbfcfd}@media(max-width:560px){.hv-review-overlay{padding:7px;align-items:flex-end}.hv-review-modal{max-height:95vh;border-radius:17px 17px 10px 10px}.hv-review-header,.hv-review-body{padding:15px}.hv-review-grid{grid-template-columns:1fr}.hv-review-grid .wide{grid-column:auto}.hv-review-meta{grid-template-columns:1fr 1fr}.hv-review-meta .wide{grid-column:1/-1}.hv-review-footer{padding:12px 15px;flex-direction:column-reverse}.hv-review-footer button{width:100%}}.hv-detail-head{display:flex;justify-content:space-between;gap:10px}.hv-detail-head h2{margin:5px 0}.hv-detail-grid,.hv-info{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:15px 0}.hv-detail-grid>div,.hv-info>div{display:flex;flex-direction:column;justify-content:center;gap:5px;min-height:66px;background:#f6f9fb;border-radius:10px;padding:10px}.hv-info b,.hv-detail-grid b{display:block;margin:0;line-height:1.35;overflow-wrap:anywhere}.hv-info small,.hv-detail-grid small{margin:0;line-height:1.25}.hv-detail-grid .wide,.hv-info .wide{grid-column:1/-1}.hv-detail-grid small,.hv-info small{display:block;color:var(--muted);font-size:9px}.hv-actions{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0 18px}.hv-test{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px;background:#f8fafb;border-radius:9px;margin:6px 0}.hv-test b,.hv-test small{display:block;font-size:10px}.hv-test small{color:var(--muted);margin-top:3px;line-height:1.4}.hv-test select,.hv-more select{border:1px solid var(--line);border-radius:8px;padding:7px;background:white}.hv-chips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}.hv-chip{display:inline-flex;align-items:center;justify-content:center;min-height:28px;line-height:1.25;text-align:center;background:#eaf5f6;padding:6px 8px;border-radius:8px;font-size:9px}.hv-more{display:grid;gap:8px;padding:12px;background:#f6f9fb;border-radius:10px}.hv-more select{width:100%}.hv-timeline{display:grid;gap:8px;border-left:2px solid #dcece9;padding-left:12px}.hv-event{display:grid;gap:3px;font-size:10px}.hv-event small,.hv-event span{color:var(--muted);font-size:9px}.hv-doc-list{display:grid;gap:7px;margin:8px 0}.hv-doc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#fff}.hv-doc-row span{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}.hv-doc-row b{font-size:11px}.hv-doc-row small,.hv-doc-upload small{font-size:10px;color:var(--muted)}.hv-doc-upload{display:grid;gap:8px;margin:10px 0 18px;padding:12px;background:#f6f9fb;border-radius:10px}.hv-doc-upload input{max-width:100%;font-size:12px}.hv-empty{padding:18px;text-align:center;color:var(--muted)}.hv-help{color:var(--muted);font-size:10px}@media(max-width:900px){.hv-layout{grid-template-columns:1fr}}@media(max-width:600px){.hv-kpis{grid-template-columns:repeat(2,1fr)}.hv-visit{align-items:flex-start;flex-direction:column}.hv-detail-grid,.hv-info{grid-template-columns:1fr}.hv-detail-grid .wide,.hv-info .wide{grid-column:auto}}';style.textContent+='.hv-assignment-overlay{position:fixed;inset:0;z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,27,42,.58);backdrop-filter:blur(5px)}.hv-assignment-modal{width:min(440px,100%);padding:24px;border:1px solid #dce8ee;border-radius:21px;background:#fff;box-shadow:0 25px 80px #071b2b66;color:#183d55;text-align:center}.hv-assignment-icon{width:54px;height:54px;display:grid;place-items:center;margin:0 auto 12px;border-radius:17px;background:#fff3d9;color:#9a6814;font-size:26px}.hv-assignment-modal h2{margin:8px 0;font-size:22px}.hv-assignment-modal>p{color:#60798a;font-size:12px;line-height:1.55}.hv-assignment-time{display:grid;gap:5px;margin:16px 0;padding:13px;border-radius:12px;background:#f2f7fa}.hv-assignment-time small{color:#6d8492;font-size:10px}.hv-assignment-time b{font-size:14px;color:#244b62}.hv-assignment-privacy{padding:10px;border-radius:10px;background:#f7f9fa;font-size:10px!important}.hv-assignment-actions{display:grid;gap:9px;margin-top:17px}.hv-assignment-actions .btn{min-height:48px;width:100%}.hv-assignment-later{margin-top:14px;border:0;background:transparent;color:#6b8190;font-size:11px;text-decoration:underline;cursor:pointer}';
document.head.appendChild(style);
style.textContent+='.hv-assignment-overlay{position:fixed!important;inset:0!important;display:flex!important;align-items:center!important;justify-content:center!important;padding: max(20px,env(safe-area-inset-top)) 16px max(20px,env(safe-area-inset-bottom))!important;overflow-y:auto!important;box-sizing:border-box!important}.hv-assignment-overlay>.hv-assignment-modal{box-sizing:border-box!important;max-width:100%!important;min-height:0!important;margin:auto!important;max-height:calc(100vh - 40px)!important;max-height:calc(100dvh - 40px)!important;overflow-y:auto!important;flex:0 0 auto!important}';
const portalAssignmentOverlay=()=>{
 const existing=document.querySelector('body > .hv-assignment-overlay');
 const overlay=document.querySelector('body > .hv-detail-backdrop .hv-assignment-overlay');
 if(overlay){
  existing?.remove();
  document.body.appendChild(overlay);
 }else if(!detailOpen||!document.querySelector('body > .hv-detail-backdrop')||
   !visits.some(v=>v.id===selected&&isMyAssignedDomicile(v)&&v.assignmentStatus==='invited'&&v.status==='Pendiente de aceptación')||
   dismissedInvitationId===selected){
  existing?.remove();
 }
};
document.addEventListener('click',e=>{if(e.target&&e.target.id==='hvActivatePush')activatePush();if(e.target&&e.target.id==='hvTestPush')testPushInBackground()});
window.addEventListener('flebo:auth-changed',()=>{
 const review=$('hvSamplesReview');if(review&&review.dataset.sampleSession!==homeActorKey(verifiedHomeVisitActor()))review.remove();
 refreshHomeTodayPreview();connectCloud();
});
window.addEventListener('flebo:cloud-sync-ready',paintHomeTodayPreview);
document.addEventListener('click',event=>{
 const action=event.target.closest?.('[data-hv-retry-draft]');
 if(!action)return;
 event.preventDefault();event.stopPropagation();action.disabled=true;
 void retryHomeFieldDraft(action.dataset.hvRetryDraft).finally(()=>{action.disabled=false;});
},true);
window.addEventListener('online',()=>{if(!cloud.ready)connectCloud();else scheduleCloudVisitsRefresh()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&cloud.ready)scheduleCloudVisitsRefresh()});
function mountSafe(){
 try{mount();const params=new URLSearchParams(location.search);if(params.get('view')==='domicilios'&&window.navigate)window.navigate('domicilios')}
 catch(error){
  console.error('[Domicilios] Error al iniciar el módulo:',error);
  let view=document.getElementById('view-domicilios');
  const main=document.querySelector('main.content');
  if(!view&&main){view=document.createElement('section');view.id='view-domicilios';view.className='view';main.appendChild(view)}
  if(view){view.classList.add('active');view.hidden=false;view.innerHTML='<section class="panel form-panel" style="margin:18px;padding:22px"><h2>No se pudo iniciar Domicilios</h2><p>El módulo encontró un error al cargar. Recarga FleboReport. Si el problema continúa, comparte esta pantalla con soporte.</p><small style="color:#a33">'+esc(error&&error.message||'Error desconocido')+'</small></section>'}
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountSafe);else mountSafe();
})();
