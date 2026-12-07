import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../domicilios.js',import.meta.url),'utf8');
const between=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const id='12345678-1234-4123-8123-123456789abc';
const stamp='2026-12-07T08:00:00+00:00';
test('Vista temprana consulta solo el día de Panamá y nunca cambia agenda, cursor ni permisos',async()=>{
 const calls=[],paint=[];
 let allowed=true;
 const chain={then(f){return Promise.resolve({data:[{id,scheduled_at:'2026-12-07T10:00:00+00:00',status:'accepted',notes:'{}'},{id,scheduled_at:'2026-12-08T05:00:00Z',status:'accepted',notes:'{}'}]}).then(f)}};
 for(const method of ['select','eq','is','in','gte','lt','order','limit'])chain[method]=(...args)=>{calls.push([method,...args]);return chain;};
 const ctx={window:{FleboAuth:{accessVerified:true,user:{id:'u'},membership:{active:true,role:'admin',workspace_id:'w'},client:{from:x=>{calls.push(['table',x]);return chain;}}},fleboCan:()=>allowed},Intl,Date,performance,cloudDataVerified:false,cloud:{},$:()=>null,asUuid:x=>x,canonicalHomeVisitDate:x=>x,today:()=>'2026-12-07',decodeMeta:()=>({}),homeVisitDisplayStatus:x=>x,statusFromDb:{accepted:'Aceptado'},paint,console};
 const section=between('let homeTodayPreviewRequest','async function fetchHomeVisitRows(ids){').replace(/function paintHomeTodayPreview\(\)\{[\s\S]*?(?=function refreshHomeTodayPreview)/,'function paintHomeTodayPreview(){paint.push(homeTodayPreviewRows)}\n');
 vm.runInNewContext(section+';refreshHomeTodayPreview()',ctx);
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls.find(x=>x[0]==='select'),['select','id,scheduled_at,status,notes']);
 assert.deepEqual(calls.find(x=>x[0]==='gte'),['gte','scheduled_at','2026-12-07T05:00:00.000Z']);
 assert.deepEqual(calls.find(x=>x[0]==='lt'),['lt','scheduled_at','2026-12-08T05:00:00.000Z']);
 assert.deepEqual(calls.find(x=>x[0]==='limit'),['limit',6]);
 assert.equal(paint[0].length,1);
 const count=calls.length;allowed=false;vm.runInNewContext('refreshHomeTodayPreview()',ctx);
 assert.equal(calls.length,count);
 assert.doesNotMatch(section,/visits\s*=|homeVisitSyncCursor\s*=/);
});
test('Borrador persiste por cuenta, sin datos clínicos, y no reenvía si la revisión cambió',async()=>{
 const data=new Map(),steps=[],notices=[];
 const actor={userId:'u',workspaceId:'w',role:'technician'};
 let version=stamp;
 const ctx={Date,localStorage:{getItem:key=>data.get(key),setItem:(key,v)=>data.set(key,v),removeItem:key=>data.delete(key)},
  asUuid:x=>x===id?x:null,makeId:()=>id,homeActorKey:JSON.stringify,verifiedHomeVisitActor:()=>actor,cloud:{ready:true},
  pendingVisitTransitions:new Set(),visits:[{id}],say:m=>notices.push(m),render(){},scheduleCloudVisitsRefresh(){},
  fetchHomeVisitRows:async()=>[{id,status:'Aceptado',cloudUpdatedAt:version}],dbVisit:x=>x,isMyAssignedDomicile:()=>true,
  changeStatus:async(...a)=>{steps.push(a);return true;}};
 const f=vm.runInNewContext(between('const homeFieldDraftTTL','const pendingVisitTransitions')+';({homeFieldDraft,saveHomeFieldDraft,retryHomeFieldDraft})',ctx);
 assert.equal(f.saveHomeFieldDraft(actor,id,'Aceptado','En camino',stamp).eventId,id);
 assert.match([...data.values()][0],/En camino/);
 assert.doesNotMatch([...data.values()][0],/paciente|dirección|nombre/i);
 assert.equal(f.homeFieldDraft({...actor,userId:'otro'},id),null);
 version='2026-12-07T09:00:00+00:00';
 assert.equal(await f.retryHomeFieldDraft(id),false);
 assert.equal(steps.length,0);
 assert.match(notices.at(-1),/No se sobrescribió/);
 version=stamp;
 assert.equal(await f.retryHomeFieldDraft(id),true);
 assert.deepEqual(steps,[[id,'En camino']]);
});
test('Pasos de campo usan CAS de estado y revisión y no reescriben otras columnas',()=>{
 const write=between('const writeVisit=async()=>{','if(!options.testsFirst)await writeVisit();');
 assert.match(write,/update\(\{status:nextStatus\}\).*eq\('status',expected\)/);
 assert.match(write,/patch\.eq\('updated_at',v\.cloudUpdatedAt\)/);
 assert.match(write,/TALCSYS_VISIT_CONFLICT/);
 assert.match(write,/v\.cloudUpdatedAt=changed\.data\.updated_at/);
});
