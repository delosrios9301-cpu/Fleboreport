/* TALCSYS: recepción con confirmación explícita y trazabilidad de rótulos. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const make=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const btn=(text,fn,primary=false)=>{const n=make('button',text,'mesa-button'+(primary?' mesa-primary':''));n.type='button';n.onclick=fn;return n;};
 const field=(type,limit)=>{const f=make('input','','mesa-input');f.type=type;if(limit)f.maxLength=limit;return f;};
 const label=(title,f)=>{const n=make('label',title,'tube-field');f.setAttribute('aria-label',title);n.append(f);return n;};
 const select=options=>{const f=make('select','','mesa-input');for(const [val,text] of options){const o=make('option',text);o.value=val;f.append(o);}return f;};
 const allow=(m,a='view')=>!!window.fleboCan?.(m,a);
 const owner=()=>{const a=window.FleboAuth;return a?.accessVerified===true&&a.membership?.active===true&&a.user?.id&&a.membership.workspace_id&&a.client?a:null;};
 const authKey=()=>{const a=owner();return a?[a.user.id,a.membership.workspace_id,a.membership.role,...['studies','reception','processing','domicilios'].flatMap(m=>[allow(m),allow(m,'edit')])].join('|'):'';};
 const access=()=>!!owner()&&(allow('studies')||allow('processing')||allow('domicilios'));
 const inputCode=v=>String(v??'').trim().toUpperCase();
 const valid=v=>/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(v);
 const fmt=new Intl.DateTimeFormat('es-PA',{day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Panama'});
 const day=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Panama'});
 const time=v=>v&&Number.isFinite(Date.parse(v))?fmt.format(new Date(v)):'';
 const pending=['REGISTRADO','EN_REVISION'];
 const states={pending:'Pendiente de recepción',received:'Por procesar',processing:'En procesamiento',temporary:'Almacenamiento temporal',definitive:'Almacenamiento definitivo'};
 const clinical={PENDIENTE_PROCESO:'Por procesar',PROCESANDO:'En procesamiento',ALMACENAMIENTO_TEMPORAL:'Almacenamiento temporal',CONGELADOR_DEFINITIVO:'Almacenamiento definitivo'};
 const events={linked:'Etiqueta vinculada',received:'Recepción confirmada',processing:'Procesamiento iniciado',definitive:'Almacenamiento definitivo confirmado',aliquot_added:'Alícuota registrada',aliquot_move:'Ubicación actualizada'};
 let generation=0,currentStream=null,activeVideo=null;
 function stopCamera(){
  currentStream?.getTracks().forEach(t=>t.stop());currentStream=null;
  if(activeVideo){activeVideo.srcObject=null;activeVideo.remove();activeVideo=null;}
 }
 function open(title){
  let d=$('tubeTraceDialog');
  if(!d){
   d=make('dialog','','mesa-dialog tube-dialog');d.id='tubeTraceDialog';d.setAttribute('aria-labelledby','tubeTraceTitle');
   document.body.append(d);
   d.addEventListener('close',()=>{if(!d.open){generation++;stopCamera();d.replaceChildren();}});
  }
  stopCamera();
  const token=++generation,key=authKey(),h=make('h2',title);h.id='tubeTraceTitle';
  const head=make('header','','mesa-panelhead');head.append(h,btn('Cerrar',()=>d.close()));
  const body=make('div','','mesa-dialog-body tube-body');d.replaceChildren(head,body);
  if(!d.open)d.showModal();
  const status=make('p','','tube-status');status.setAttribute('role','status');body.append(status);
  return {d,body,status,live:()=>d.open&&token===generation&&key!==''&&key===authKey()};
 }
 async function rpc(action,args){
  const a=owner();if(!a||navigator.onLine===false)throw new Error('Conéctate para verificar el registro. No se guardó nada en el dispositivo.');
  const r=await a.client.rpc('talcsys_tube_custody',{p_workspace:a.membership.workspace_id,p_action:action,p_args:args});
  if(r.error){
   if(r.error.code==='PGRST202'||r.error.code==='42883')throw new Error('La recepción por escaneo aún no está habilitada en este entorno.');
   if(['22023','42501','23505'].includes(r.error.code)&&!String(r.error.message).includes('duplicate key'))throw new Error(r.error.message);
   throw new Error('No se pudo verificar el cambio. Actualiza la ficha o escanea de nuevo antes de reintentar.');
  }
  return r.data;
 }
 async function act(ui,action,args,then){
  if(!ui.live()||ui.busy)return;
  ui.busy=true;
  const inputs=[...ui.body.querySelectorAll('input,select,button')].filter(n=>!n.disabled);
  inputs.forEach(n=>n.disabled=true);ui.status.textContent='Verificando…';
  try{const d=await rpc(action,args);if(ui.live()){ui.status.textContent='';then(d);}}
  catch(e){if(ui.live())ui.status.textContent=e.message;}
  finally{ui.busy=false;if(ui.live())inputs.forEach(n=>n.disabled=false);}
 }
 function link(target,code){
  if(!target.live())return;
  const ui=open('Vincular etiqueta '+code);
  const canStudies=allow('studies')&&allow('reception','edit');
  const sources=[...(canStudies?[['clinical','Estudios']]:[]),...(allow('domicilios')?[['home','Domicilios']]:[])];
  if(!sources.length){ui.status.textContent='No tienes un módulo habilitado para vincular este código.';return;}
  const source=select(sources),q=field('search',64),date=field('date'),results=make('div','','tube-results');
  date.value=day.format(new Date());
  const ql=label('Código del sujeto',q),dl=label('Fecha programada del domicilio',date);
  const changed=()=>{const home=source.value==='home';ql.hidden=home;dl.hidden=!home;results.replaceChildren();};
  const find=()=>{
   const kind=source.value;
   if(kind==='clinical'&&q.value.trim().length<2){ui.status.textContent='Escribe al menos dos caracteres del código del sujeto.';return;}
   act(ui,'candidates',{source:kind,query:q.value.trim(),date:date.value},rows=>{
    results.replaceChildren();
    if(!rows?.length){results.append(make('p','No encontré registros elegibles con esos datos.'));return;}
    const controls=(id,tests)=>act(ui,'bind',{code,source:kind,id,tests},r=>{
     if(r)card(r,'Etiqueta vinculada. Aún falta confirmar recepción.');else ui.status.textContent='No se pudo vincular esa etiqueta.';
    });
    if(kind==='clinical')for(const row of rows){
     const info=[row.subject_code,row.study,row.visit,row.sample_type,time(row.collection_at)].filter(Boolean).join(' · ');
     results.append(btn('Vincular a '+info,()=>controls(row.id,[])));
    }else{
     for(const [id,items] of Object.entries(Object.groupBy?Object.groupBy(rows,x=>x.id):rows.reduce((a,x)=>{(a[x.id]??=[]).push(x);return a;},Object.create(null)))){
      const visit=make('fieldset','','tube-fieldset');visit.append(make('legend',[items[0].patient, time(items[0].scheduled_at),'Ref. '+id.slice(-6)].filter(Boolean).join(' · ')));
      for(const r of items){const input=field('checkbox');input.value=r.test_id;const check=make('label',r.test_name,'tube-check');check.prepend(input);visit.append(check);}
      visit.append(btn('Vincular las pruebas marcadas',()=>{
       const tests=[...visit.querySelectorAll('input:checked')].map(n=>n.value);
       if(!tests.length){ui.status.textContent='Marca solo las pruebas que corresponden a este tubo.';return;}
       controls(id,tests);
      }));results.append(visit);
     }
    }
   });
  };
  source.onchange=changed;date.onchange=()=>results.replaceChildren();q.oninput=()=>results.replaceChildren();
  q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find();}};
  ui.body.append(make('p','Elige un registro existente. No se crea otro paciente, estudio ni domicilio.'),label('Procedencia',source),ql,dl,btn('Buscar registro',find,true),results,btn('Volver al escáner',scan));changed();
 }
 function openClinical(id){
  if(!id||!allow('processing'))return;
  $('tubeTraceDialog')?.close();
  const k=authKey();
  Promise.resolve(window.navigate?.('clinical-processing')).then(()=>{
   if(k===authKey()&&allow('processing'))window.FleboMesaClinicalOpen?.(id,'clinical-processing');
  }).catch(()=>{});
 }
 function card(row,message=''){
  const code=row.code,ui=open('Tubo '+code),section=make('section','','tube-detail');
  const s=row.workflow&&clinical[row.workflow]||(row.source==='clinical'&&row.received_at?'Tubo recibido':states[row.stage])||row.stage;
  section.append(make('strong',s,'tube-stage'));
  const a=[row.source==='clinical'?'Estudios':'Domicilios',row.study,row.subject?'Sujeto '+row.subject:'',row.visit].filter(Boolean);
  section.append(make('p',a.join(' · ')));
  if(row.collection_at)section.append(make('p','Toma: '+time(row.collection_at)));
  if(row.tests?.length)section.append(make('p','Pruebas: '+row.tests.join(', ')));
  if(row.received_at)section.append(make('p','Recepción: '+time(row.received_at)+(row.received_by?' · '+row.received_by:'')));
  if(row.expected>1&&pending.includes(row.workflow))section.append(make('p',row.received_count+' de '+row.expected+' tubos recibidos. La muestra pasa a procesamiento cuando se confirme el último.'));
  ui.body.append(section);
  if(message)ui.status.textContent=message;
  if(row.can_receive){
   const confirm=btn('Confirmar recepción',()=>act(ui,'receive',{code},d=>{
    if(!d){ui.status.textContent='La etiqueta ya no está disponible. Escanéala de nuevo.';return;}
    if(d.source==='clinical'&&d.workflow==='PENDIENTE_PROCESO'&&window.FleboClinicalCloud?.ready)
     void window.FleboClinicalCloud.refreshSamples().catch(()=>{});
    card(d,d.already?'Ya recibido. No se creó ningún duplicado.':pending.includes(d.workflow)?'Tubo recibido. Aún quedan tubos del mismo registro.':'Recepción confirmada. Ya aparece en «Por procesar».');
   }),true);
   ui.body.append(confirm);
  }
  if(row.source==='home'&&row.can_process&&row.stage==='received')
   ui.body.append(btn('Iniciar procesamiento',()=>act(ui,'start',{code},d=>{if(d)card(d,'Procesamiento iniciado.');}),true));
  if(row.source==='clinical'&&clinical[row.workflow]&&allow('processing'))
   ui.body.append(btn('Abrir ficha en Procesamiento',()=>openClinical(row.legacy_id||'cloud-sm-'+row.sample_id)));
  const list=make('ul','','tube-list');
  for(const x of row.aliquots||[]){
   const li=make('li');
   li.append(make('strong',(x.kind==='primary'?'Principal':'Respaldo')+' · '+x.code),
    make('span',x.stage==='aliquoted'?'Registrada en Estudios · Sin ubicación':states[x.stage]+' · '+x.location));list.append(li);
  }
  if(list.childElementCount){ui.body.append(make('h3','Alícuotas de este tubo'),list);}
  const canVial=row.can_process&&row.received_at&&
   (row.source==='home'?['processing','temporary','definitive'].includes(row.stage):
    ['PROCESANDO','ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO'].includes(row.workflow));
  if(canVial){
   const form=make('form','','tube-vial-form'),which=select([['','Registrar un código'],...(row.aliquots||[]).map(x=>[x.code,'Actualizar '+x.code])]),
    vial=field('text',64),kind=select([['primary','Principal'],['backup','Respaldo']]),
    stage=select([['temporary','Temporal'],['definitive','Definitivo']]),loc=field('text',120);
   vial.required=true;loc.required=true;
   which.onchange=()=>{
    const found=(row.aliquots||[]).find(x=>x.code===which.value);
    vial.value=found?.code||'';vial.readOnly=!!found;
    kind.value=found?.kind||'primary';stage.value=found?.stage==='definitive'?'definitive':'temporary';loc.value=found?.location||'';
   };
   const save=btn('Guardar ubicación de alícuota',()=>form.requestSubmit(),true);
   form.onsubmit=e=>{e.preventDefault();const v=inputCode(vial.value);if(!valid(v)){ui.status.textContent='Revisa el código de la alícuota.';return;}
    act(ui,'aliquot',{code,vial:v,kind:kind.value,stage:stage.value,location:loc.value.trim()},d=>{if(d)card(d,'Alícuota guardada.');});
   };
   const fold=make('details');fold.append(make('summary','Registrar o mover una alícuota'));
   form.append(make('p','Registra las alícuotas temporalmente antes de pasarlas a definitivo.'),label('Alícuota',which),label('Código',vial),
    label('Tipo',kind),label('Estado',stage),label('Ubicación',loc),save);
   fold.append(form);ui.body.append(fold);
  }
  if(row.source==='home'&&row.can_process&&row.stage==='temporary'&&row.aliquots?.length&&row.aliquots.every(a=>a.stage==='definitive'))
   ui.body.append(btn('Confirmar almacenamiento definitivo',()=>act(ui,'finish',{code},d=>{if(d)card(d,'Almacenamiento definitivo confirmado.');}),true));
  if(row.events?.length){
   const fold=make('details'),log=make('ol','','tube-list');fold.append(make('summary','Ver historial del tubo'));
   for(const ev of row.events){const li=make('li');li.append(make('strong',events[ev.action]||ev.action),
    make('span',[time(ev.event_at),ev.actor,ev.details?.code,ev.details?.to].filter(Boolean).join(' · ')));log.append(li);}
   fold.append(log);ui.body.append(fold);
  }
  ui.body.append(btn('Escanear otro tubo',scan));
 }
 function queue(){
  if(!owner()||!allow('processing'))return;
  const ui=open('Por procesar'),list=make('div','','tube-results');ui.body.append(list);
  act(ui,'queue',{},r=>{
   const home=r?.home||[],homeRow=x=>btn(x.code+' · '+states[x.stage],()=>act(ui,'lookup',{code:x.code},d=>{if(d)card(d);else ui.status.textContent='El tubo ya no está disponible.';}));
   const groups=[['Estudios pendientes de proceso',r?.clinical||[],x=>btn([x.subject_code,x.sample_type].filter(Boolean).join(' · ')||'Abrir muestra',()=>openClinical(x.legacy_id||'cloud-sm-'+x.id))],
    ['Domicilios pendientes de proceso',home.filter(x=>x.stage==='received'),homeRow],
    ['Domicilios en proceso o almacenamiento temporal',home.filter(x=>x.stage!=='received'),homeRow]];
   if(home.length===100)list.append(make('p','Mostrando los 100 tubos de Domicilios más recientes.'));
   for(const [title,rows,render] of groups){
    list.append(make('h3',title));if(!rows.length)list.append(make('p','No hay registros pendientes con tus permisos.'));
    else for(const x of rows)list.append(render(x));
    if(rows.length===100)list.append(make('p','Se muestran hasta 100 registros, empezando por los más recientes.'));
   }
  });
 }
 function scan(){
  if(!access())return;
  const ui=open('Escanear tubo'),input=field('text',64),result=make('div','','tube-results');
  input.autocomplete='off';input.spellcheck=false;input.autocapitalize='characters';
  const find=()=>{
   const code=inputCode(input.value);if(!valid(code)){ui.status.textContent='Usa el código de la etiqueta, sin espacios (hasta 64 caracteres).';return;}
   result.replaceChildren();act(ui,'lookup',{code},d=>{
    if(d){card(d,d.received_at?'Ya recibido. No se creó ningún duplicado.':'');return;}
    ui.status.textContent='No encontré una etiqueta accesible con ese código.';
    if((allow('reception','edit')&&allow('studies'))||(allow('domicilios')&&allow('domicilios','edit')))result.append(btn('Vincular a un registro existente',()=>link(ui,code)));
   });
  };
  async function camera(){
   if(!ui.live()||ui.busy||ui.camera)return;ui.camera=true;
   try{
    const native=window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.Plugins?.FleboIdScanner;
    if(native?.scanTube){
     const r=await native.scanTube();if(ui.live()&&!r?.cancelled&&r?.qr){input.value=inputCode(r.qr);find();}return;
    }
    if(!window.BarcodeDetector||!navigator.mediaDevices?.getUserMedia)throw Error('Este navegador no tiene lector de cámara compatible. Escribe el código o usa un lector USB.');
    const formats=await window.BarcodeDetector.getSupportedFormats();
    if(!ui.live())return;
    const supported=formats.filter(v=>['qr_code','code_128','code_39','data_matrix','ean_13','ean_8','itf','upc_a','upc_e','codabar'].includes(v));
    if(!supported.length)throw Error('No hay formatos de cámara compatibles. Usa el campo de código.');
    const detector=new window.BarcodeDetector({formats:supported});
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(!ui.live()){stream.getTracks().forEach(t=>t.stop());return;}
    currentStream=stream;
    const video=make('video','','tube-camera');activeVideo=video;video.muted=true;video.setAttribute('playsinline','');video.srcObject=stream;ui.body.append(video);
    await video.play();const end=Date.now()+30000;
    while(ui.live()&&activeVideo===video&&Date.now()<end){
     if(video.readyState>=2){
      const codes=await detector.detect(video);
      if(!ui.live()||activeVideo!==video)return;
      if(codes.length===1&&codes[0].rawValue){stopCamera();input.value=inputCode(codes[0].rawValue);find();return;}
     }
     await new Promise(r=>setTimeout(r,220));
    }
    if(ui.live())ui.status.textContent='No se leyó una etiqueta única. Prueba otra vez o escribe el código.';
   }catch(e){if(ui.live())ui.status.textContent=e.name==='NotAllowedError'?'No se concedió acceso a la cámara. Puedes escribir el código.':e.message;}
   finally{if(ui.live())stopCamera();ui.camera=false;}
  }
  const actions=make('div','','tube-actions');actions.append(btn('Buscar código',find,true),btn('Abrir cámara',camera));
  ui.body.append(label('Código de la etiqueta',input),actions,result);
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find();}};
  input.focus();
 }
 window.FleboTubeReception={actions(){
  if(!access())return null;
  const n=make('div','','tube-actions');
  const b=btn('Escanear tubo',scan,true);b.dataset.mesaFocus='tube-scan';n.append(b);
  if(allow('processing')){const q=btn('Por procesar',queue);q.dataset.mesaFocus='tube-queue';n.append(q);}
  return n;
 }};
 window.addEventListener('flebo:auth-changed',()=>{$('tubeTraceDialog')?.close();stopCamera();generation++;});
})();
