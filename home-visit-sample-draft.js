/* Borradores privados de muestras. No comparte datos con otros perfiles ni reenvía en segundo plano. */
(function(){
 'use strict';
 const DB='talcsys-private-sample-drafts-v1',STORE='records';
 let database,keyPromise;
 const finish=tx=>new Promise((resolve,reject)=>{
  tx.oncomplete=resolve;
  tx.onabort=tx.onerror=()=>reject(tx.error||new Error('No se pudo conservar el borrador.'));
 });
 const wait=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 function open(){
  if(!window.indexedDB||!window.crypto?.subtle)throw new Error('No hay almacenamiento privado disponible.');
  if(!database){
   const req=indexedDB.open(DB,1);
   req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
   database=wait(req).catch(error=>{database=null;throw error;});
  }
  return database;
 }
 function current(actor){
  const auth=window.FleboAuth;
  return !!(actor&&auth?.accessVerified===true&&auth.user?.id===actor.userId
   &&auth.membership?.active===true&&auth.membership?.workspace_id===actor.workspaceId&&auth.membership?.role===actor.role);
 }
 function scope(actor,id){
  if(!current(actor)||!/^[a-f0-9-]{36}$/i.test(id||''))throw new Error('La sesión cambió. No se abrió ningún borrador.');
  return JSON.stringify([actor.workspaceId,actor.userId,actor.role,id]);
 }
 async function key(){
  if(!keyPromise)keyPromise=(async()=>{
   const db=await open(),candidate=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   const tx=db.transaction(STORE,'readwrite'),done=finish(tx),store=tx.objectStore(STORE);
   // Elige una llave dentro de una sola transacción, incluso con dos pestañas abiertas.
   let k;
   const req=store.get('key');
   req.onsuccess=()=>{k=req.result||candidate;if(!req.result)store.add(k,'key');};
   await done;return k;
  })().catch(error=>{keyPromise=null;throw error;});
  return keyPromise;
 }
 async function read(actor,id){
  const ref=scope(actor,id),db=await open();
  const stored=await wait(db.transaction(STORE).objectStore(STORE).get(ref));
  if(!stored)return null;
  const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:stored.iv,additionalData:new TextEncoder().encode(ref)},await key(),stored.bytes);
  scope(actor,id);
  const draft=JSON.parse(new TextDecoder().decode(decoded));
  if(stored.op!==draft.operationId)throw new Error('No se pudo verificar el borrador.');
  return draft;
 }
 async function save(actor,id,draft){
  const ref=scope(actor,id),iv=crypto.getRandomValues(new Uint8Array(12)),db=await open();
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(ref)},await key(),new TextEncoder().encode(JSON.stringify(draft)));
  scope(actor,id);
  const tx=db.transaction(STORE,'readwrite'),done=finish(tx),store=tx.objectStore(STORE);
  let busy=false;
  const req=store.get(ref);
  req.onsuccess=()=>{
   if(req.result&&req.result.op!==draft.operationId){busy=true;return;}
   store.put({op:draft.operationId,iv,bytes},ref);
  };
  await done;
  if(busy)throw new Error('Ya hay otro envío pendiente para esta ficha. Revísalo antes de crear otro.');
 }
 async function remove(actor,id,operationId){
  const ref=scope(actor,id),db=await open(),tx=db.transaction(STORE,'readwrite'),done=finish(tx),store=tx.objectStore(STORE);
  const req=store.get(ref);
  req.onsuccess=()=>{if(req.result?.op===operationId)store.delete(ref);};
  await done;
 }
 window.FleboHomeSampleDraft={read,save,remove};
})();
