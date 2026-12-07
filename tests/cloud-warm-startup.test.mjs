import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../cloud-state-sync.js',import.meta.url),'utf8');
const metaKey='fleboReport.cloudSync.v1';
const metaRPC='get_workspace_shared_app_state_meta',fullRPC='get_workspace_modular_snapshot';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const state=()=>({catalog:[{id:'ficticia',name:'Prueba local'}],patients:[],journeyEntries:[]});
function fixture(opts={}){
 let local=state(),authoritative=state(),rev=4,epoch=null,failFull=false;
 const calls=[],events=[],storage=new Map(),handlers={},log=[];
 const auth={user:{id:'m1'},membership:{workspace_id:'w1',role:opts.role||'admin',active:opts.active!==false},accessVerified:opts.verified!==false,
  init:async()=>client};
 const remember={cacheRole:'admin',workspaceId:'w1',userId:'m1',revision:4,hash:sha(local),resetEpoch:null,...opts.meta};
 storage.set(metaKey,JSON.stringify(remember));
 if(opts.localEdit)local.catalog[0].name='Cambio no sincronizado';
 if(opts.remote){rev=opts.remote.revision;epoch=opts.remote.reset_epoch;authoritative.catalog[0].name='Prueba oficial';}
 const client={rpc:async(name,args)=>{
  calls.push([name,args]);
  if(name===metaRPC){
   if(opts.errorMeta)return {error:new Error('Red temporal')};
   if(opts.onMeta)opts.onMeta(auth,local,handlers);
   return {data:[{revision:rev,reset_epoch:epoch}]};
  }
  if(name===fullRPC||name==='get_workspace_shared_app_state'){
   if(failFull)return {error:new Error('Red temporal')};
   return {data:[{state:structuredClone(authoritative),revision:rev,reset_epoch:epoch,module_revisions:{catalog:rev}}]};
  }
  if(name==='save_workspace_module_state')return {data:[{saved:true,revision:++rev,module_revision:rev}]};
  if(name==='save_workspace_shared_app_state_patch')return {data:[{saved:true,revision:++rev}]};
  throw new Error('RPC inesperado: '+name);
 }};
 const timer=(fn,ms)=>{const h=setTimeout(fn,ms);if(ms>15000)h.unref();return h;};
 const window={FleboAuth:auth,FleboAppState:{get:()=>local,empty:()=>({}),replace:x=>{local=x;}},fleboCan:()=>true,
  FleboEngine:{measure:(_,fn)=>fn(),schedule:()=>{},nextPollDelay:()=>60000},crypto:webcrypto,TextEncoder,
  addEventListener:(name,f)=>{handlers[name]=f;},dispatchEvent:e=>events.push(e.type)};
 const doc={readyState:'loading',body:{classList:{add(){},remove(){}}},getElementById:()=>null,addEventListener(){}};
 const context={window,document:doc,navigator:{onLine:true},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},crypto:webcrypto,TextEncoder,Event,CustomEvent:Event,setTimeout:timer,clearTimeout,queueMicrotask,
 console:{warn:(...x)=>log.push(x),error:(...x)=>log.push(x)}};
 vm.runInNewContext(source,context);
 return {api:window.FleboCloudSync,calls,events,handlers,storage,local:()=>local,setFail:()=>{failFull=true;}};
}
test('Administrador verificado abre con una respuesta ligera y no descarga ni escribe al iniciar',async()=>{
 const f=fixture();
 await f.api.connect();
 assert.equal(f.api.status.ready,true);
 assert.equal(f.api.status.revision,4);
 assert.deepEqual(f.calls.map(x=>x[0]),[metaRPC]);
 assert.ok(f.events.includes('flebo:cloud-sync-ready'));
});
test('Sin marca válida, otro rol o verificación incompleta usan carga completa; desactivado no consulta',async()=>{
 for(const opts of [{meta:{cacheRole:undefined}},{meta:{userId:'otra-cuenta'}},{role:'viewer'},{verified:false}]){
  const f=fixture(opts);await f.api.connect();
  assert.equal(f.calls[0]?.[0],fullRPC,JSON.stringify(opts));
 }
 const disabled=fixture({active:false});await disabled.api.connect();
 assert.equal(disabled.api.status.ready,false);
 assert.equal(disabled.calls.length,0);
});
test('Versión nueva, reset, edición local y error de metadatos recuperan la base oficial',async()=>{
 for(const opts of [{remote:{revision:5}},{remote:{revision:4,reset_epoch:'reset-a'}},{localEdit:true},{errorMeta:true}]){
  const f=fixture(opts);await f.api.connect();
  assert.deepEqual(f.calls.map(x=>x[0]).slice(0,2),[metaRPC,fullRPC],JSON.stringify(opts));
  if(opts.remote)assert.equal(f.local().catalog[0].name,'Prueba oficial');
 }
});
test('Cambio de cuenta durante la consulta no desbloquea datos ni escribe',async()=>{
 const f=fixture({onMeta(a){a.user={id:'otra'};a.membership.active=false;}});
 await f.api.connect();
 assert.equal(f.api.status.ready,false);
 assert.deepEqual(f.calls.map(x=>x[0]),[metaRPC]);
 assert.ok(!f.events.includes('flebo:cloud-sync-ready'));
});
test('Primera edición recupera la base oficial y conserva el mecanismo de escritura por revisión',async()=>{
 const f=fixture();await f.api.connect();f.local().catalog[0].name='Editada';
 assert.equal(await f.api.syncNow(),true);
 assert.deepEqual(f.calls.map(([name])=>name),[metaRPC,fullRPC,'save_workspace_shared_app_state_patch']);
 assert.equal(f.calls.at(-1)[1].p_expected_revision,4);
});
test('Si falla la lectura de base no se hace un guardado completo ni se pierden cambios',async()=>{
 const f=fixture();await f.api.connect();f.setFail();f.local().catalog[0].name='Editada';
 assert.equal(await f.api.syncNow(),false);
 assert.deepEqual(f.calls.map(([name])=>name),[metaRPC,fullRPC,'get_workspace_shared_app_state']);
 assert.equal(f.local().catalog[0].name,'Editada');
});

test('Una notificación local idéntica no demora el arranque; una edición durante la lectura sí conserva su ruta de guardado',async()=>{
 const n=fixture();n.handlers['flebo:local-state-saved']();await n.api.connect();
 assert.deepEqual(n.calls.map(x=>x[0]),[metaRPC]);
 const f=fixture({onMeta(_auth,local,handlers){local.catalog[0].name='Edición durante apertura';local.catalog[0].updatedAt='2026-12-07T04:00:00Z';handlers['flebo:local-state-saved']();}});
 await f.api.connect();
 assert.equal(f.calls[1]?.[0],fullRPC);
 assert.equal(f.local().catalog[0].name,'Edición durante apertura');
});
