import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const js=load('domicilios.js'),db=load('supabase/migrations/20261207045217_register_home_visit_samples_atomically.sql'),storage=load('home-visit-sample-draft.js');
const from=js.indexOf('function serializeHomeSampleResults'),to=js.indexOf('async function openSamplesReview',from);
const actor={userId:'a',workspaceId:'w',role:'technician'};
function fixture(options={}){
 const calls=[],notify=[];
 const ctl={result:options.result||{data:[{visit_status:'samples_taken',visit_updated_at:'2026-12-07T05:00:00Z'}]},actor};
 const ctx={window:{},setTimeout,clearTimeout,AbortController,navigator:{onLine:options.online!==false},cloud:{workspaceId:'w',client:{rpc:async(name,params)=>{calls.push([name,params]);if(options.switchActor)ctl.actor=null;return ctl.result;}}},
  homeActorKey:JSON.stringify,verifiedHomeVisitActor:()=>ctl.actor,invokeDomicileNotifications:async x=>notify.push(x),asUuid:x=>x||null,
  testToDb:{Pendiente:'pending',Tomada:'collected','No tomada':'not_collected'},testFromDb:{pending:'Pendiente',collected:'Tomada',not_collected:'No tomada'}};
 const f=vm.runInNewContext(js.slice(from,to)+';({serializeHomeSampleResults,mergeHomeSampleDraft,sendHomeSampleDraft})',ctx);
 return {...f,calls,notify,ctl};
}
const draft={operationId:'o',visitRevision:'v',testRevisions:[],results:[],target:'samples'};
test('Registro offline no envía ni confirma; el reintento envía la misma operación con todas las revisiones',async()=>{
 const offline=fixture({online:false});
 assert.equal((await offline.sendHomeSampleDraft('v',actor,draft)).pending,true);
 assert.equal(offline.calls.length,0);
 const f=fixture();
 const r=await f.sendHomeSampleDraft('v',actor,draft);
 assert.equal(r.visit_status,'samples_taken');
 assert.equal(f.calls[0][0],'register_home_visit_samples');
 assert.equal(f.calls[0][1].p_operation_id,'o');
 assert.equal(f.notify.length,1);
});
test('Una respuesta perdida, conflicto o cambio de cuenta no se anuncia como éxito',async()=>{
 const err=fixture({result:{error:new Error('Sin respuesta')}});
 await assert.rejects(()=>err.sendHomeSampleDraft('v',actor,draft),/Sin respuesta/);
 const changed=fixture({switchActor:true});
 await assert.rejects(()=>changed.sendHomeSampleDraft('v',actor,draft),/sesión cambió/);
 assert.equal(changed.notify.length,0);
 const replay=fixture({result:{data:[{visit_status:'completed',visit_updated_at:'v2',already_applied:true}]}});
 assert.equal((await replay.sendHomeSampleDraft('v',actor,draft)).already_applied,true);
 assert.equal(replay.notify.length,0);
});
test('Pendiente, No tomada y retirada se restauran sin convertirlas a Tomada ni alterar notas',()=>{
 const f=fixture();
 const rs=f.serializeHomeSampleResults([{id:'1',status:'Pendiente'},{id:'2',status:'No tomada',notes:'Nota ficticia'},{id:'3',status:'No tomada',notes:'[CORRECCION: RETIRADA]'}]);
 assert.deepEqual(Array.from(rs,r=>r.status),['pending','not_collected','not_collected']);
 assert.equal(rs[2].retired,true);
 const restored=f.mergeHomeSampleDraft([],{results:rs,labels:{'2':'Ejemplo'}});
 assert.deepEqual(Array.from(restored,r=>r.status),['Pendiente','No tomada','No tomada']);
 assert.equal(restored[1].notes,'Nota ficticia');assert.equal(restored[1].name,'Ejemplo');
});
test('El borrador queda cifrado y la función de servidor conserva RLS y verifica la revisión',()=>{
 assert.match(storage,/AES-GCM/);assert.match(storage,/generateKey\(\{name:'AES-GCM',length:256\},false/);
 assert.doesNotMatch(storage,/localStorage/);
 assert.match(storage,/await done;\s*if\(busy\)/);
 assert.match(db,/security invoker/i);
 assert.match(db,/for update/i);
 assert.match(db,/x\.updated_at is distinct from t\.updated_at/i);
 assert.match(db,/revoke all.*from public,anon/i);
 assert.match(js,/await window\.FleboHomeSampleDraft\.save\(owner,id,next\)/);
 assert.match(js,/const receipt=await commitReview\('samples'\);if\(receipt\)\{\s*overlay.remove/);
});
