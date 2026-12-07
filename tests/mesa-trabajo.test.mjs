import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Mesa y CSS se versionan en el HTML y caché y no se imprimen',()=>{
 for(const f of ['mesa-trabajo.css?v=2','mesa-trabajo.js?v=2']){
  assert.ok(read('index.html').includes('./'+f));assert.ok(read('service-worker.js').includes('./'+f));
 }
 assert.match(read('mesa-trabajo.css'),/@media print[^\n]*\.mesa-work/);
 assert.doesNotThrow(()=>new vm.Script(read('mesa-trabajo.js')));
});
test('Mesa solo reenvía a flujos activos y no crea escrituras ni almacenamiento de pacientes',()=>{
 const s=read('mesa-trabajo.js');
 assert.match(s,/if\(!go\(live.module\)\)return/);
 assert.match(s,/state\._clinicalCloudSyncUser===a\.user\.id/);
 assert.match(s,/state\._clinicalCloudSyncWorkspace===a\.membership\.workspace_id/);
 assert.doesNotMatch(s,/\.rpc\(|localStorage|indexedDB|\.insert\(/);
});
test('La proyección de Domicilios respeta el actor, la fecha y la privacidad de invitaciones',()=>{
 const source=read('domicilios.js');
 const s=source.slice(source.indexOf('window.FleboHomeMesaSnapshot='),source.indexOf('window.FleboHomeMesaOpen='));
 const actor={role:'technician',userId:'U1',workspaceId:'W1'};
 const ctx={window:{},cloudDataVerified:true,cloud:{role:'technician',user:{id:'U1'},workspaceId:'W1'},today:()=> '2026-12-07',
  verifiedHomeVisitActor:()=>actor,homeVisitDisplayStatus:x=>x,homeFieldDraft:()=>null,priorityDb:x=>x||'normal',
  isMyAssignedDomicile:v=>v.owner==='U1',visits:[
   {id:'a',scheduledDate:'2026-12-07',scheduledTime:'08:10',status:'Pendiente de aceptación',assignmentStatus:'invited',patientName:'Privado',address:'Dirección',tests:[1],owner:'U1'},
   {id:'b',scheduledDate:'2026-12-07',status:'En domicilio',patientName:'Otro usuario',owner:'U2'},
   {id:'c',scheduledDate:'2026-12-06',status:'Finalizado',patientName:'Fecha distinta',owner:'U1'},
   {id:'d',scheduledDate:'2026-12-07',status:'Finalizado',archivedAt:'2026-12-07',owner:'U1'}
  ]};
 vm.runInNewContext(s,ctx);
 const snap=JSON.parse(JSON.stringify(ctx.window.FleboHomeMesaSnapshot()));
 assert.equal(snap.length,1);
 assert.equal(snap[0].title,'Visita por confirmar');assert.equal(snap[0].count,null);
 assert.doesNotMatch(JSON.stringify(snap),/Privado|Dirección|Otro usuario/);
 ctx.cloud.workspaceId='W2';assert.equal(ctx.window.FleboHomeMesaSnapshot(),null);
});
