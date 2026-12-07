/* Mesa de trabajo: proyecciones de lectura y navegación a flujos existentes. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt)n.textContent=txt;return n;};
 const MODULES={home:['dashboard','Mesa de trabajo'],domicilios:['domicilios','Domicilios'],journey:['journeys','Jornada'],patients:['patients','Pacientes'],
  'clinical-studies':['studies','Estudios y recepción'],'clinical-processing':['processing','Procesamiento'],catalog:['catalog','Catálogo'],
  reports:['reports','Reportes'],audit:['audit','Historial y auditoría'],settings:['settings','Configuración']};
 const GROUPS=[['op','Operación',['domicilios','journey','patients']],['lab','Laboratorio',['clinical-studies','clinical-processing','catalog']],
  ['more','Más',['reports','audit','settings']]];
 const glyphs={home:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 0v11"/>',op:'<path d="M4 9h16l-2 11H6zM8 9V6a4 4 0 0 1 8 0v3"/>',lab:'<path d="M8 3h8m-6 0v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3m-6 12h8"/>',more:'<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/>',search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4.5 4.5"/>'};
 const icon=k=>{const n=el('span','mesa-icon');n.setAttribute('aria-hidden','true');n.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+glyphs[k]+'</svg>';return n;};
 const scope=()=>{const a=window.FleboAuth;return a?.accessVerified===true&&a.user?.id&&a.membership?.active===true&&a.membership?.workspace_id?a:null;};
 const allow=k=>!!(MODULES[k]&&scope()&&window.fleboCan?.(MODULES[k][0],'view')&&(k!=='settings'||scope().membership.role==='admin'));
 const current=()=>document.querySelector('main.content>.view.active')?.id?.slice(5);
 function verifiedState(){const a=scope(),sync=window.FleboCloudSync?.status;return a&&document.body.classList.contains('flebo-cloud-ready')&&sync?.ready===true&&sync.workspaceId===a.membership.workspace_id&&sync.role===a.membership.role?window.FleboAppState?.get():null;}
 function clinicalState(state){const a=scope();return a&&state&&state._clinicalCloudSyncUser===a.user.id&&state._clinicalCloudSyncWorkspace===a.membership.workspace_id&&state._clinicalCloudSyncRole===a.membership.role;}
 const dateFmt=new Intl.DateTimeFormat('es-PA',{timeZone:'America/Panama',weekday:'long',day:'numeric',month:'long'});
 const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'});
 const dateKey=()=>dayFmt.format(Date.now());
 const pane=()=>$('mesaWork');
 const statusMap={
  REGISTRADO:['clinical-studies','Revisar recepción','review','Abrir revisión'],
  EN_REVISION:['clinical-studies','En revisión','review','Abrir revisión'],
  PENDIENTE_PROCESO:['clinical-processing','Por iniciar','todo','Abrir ficha'],
  PROCESANDO:['clinical-processing','Procesando','todo','Abrir ficha'],
  ALMACENAMIENTO_TEMPORAL:['clinical-processing','Almacenamiento temporal','todo','Abrir ficha'],
  CONGELADOR_DEFINITIVO:['clinical-processing','Definitivo','done','Abrir ficha']
 };
 function parseTask(s){const w=typeof window.workflowStatusOf==='function'?window.workflowStatusOf(s):s.workflowStatus;return s.cloudId&&statusMap[w];}
 function rows(){
  const state=verifiedState(),data=[],sources=[];let loading=false;
  if(allow('domicilios')){
   sources.push('Domicilios');
   const visits=window.FleboHomeMesaSnapshot?.();if(!Array.isArray(visits))loading=true;
   else for(const x of visits)data.push({...x,key:'d:'+x.id,module:'domicilios',meta:[x.time,'Domicilios'].filter(Boolean).join(' · '),detail:x.count===null?'Los datos se muestran después de aceptar la asignación.':x.count?'Pruebas en la solicitud: '+x.count+'.':'Abre el seguimiento para consultar la visita.'});
  }
  const clinical=allow('clinical-studies')||allow('clinical-processing');
  const seen=new Map();
  if(clinical){sources.push('Laboratorio');if(!clinicalState(state))loading=true;else for(const s of state.clinicalSamples||[]){
   const stage=parseTask(s);if(!stage||!allow(stage[0]))continue;
   const [module,status,bucket,next]=stage;
   const stored=Date.parse(s.storedAt);
   if(bucket==='done'&&(!Number.isFinite(stored)||dayFmt.format(stored)!==dateKey()))continue;
   const group=module+bucket,amount=seen.get(group)||0;if(amount>=60)continue;seen.set(group,amount+1);
   data.push({id:s.id,key:'s:'+s.id,module,status,bucket,next,title:'Sujeto '+(s.subjectCode||'sin código'),meta:[s.sampleType,s.visit,MODULES[module][1]].filter(Boolean).join(' · '),detail:status});
  }}
  if(allow('journey')){
   sources.push('Jornada');if(!state)loading=true;else if(state.journey?.date===dateKey()){
    const count=(state.journeyEntries||[]).filter(e=>!e.removedAt&&e.journeyId===state.journey.id).length;
    data.push({id:'today',key:'j:today',module:'journey',status:'Captura abierta',bucket:'todo',next:window.fleboCan?.('journeys','create')?'Registrar paciente':'Abrir Jornada',title:'Jornada del día',meta:count+' paciente(s) registrados',detail:'Continúa el registro de la jornada desde la ficha.'});
   }
  }
  return {data,sources,loading};
 }
 const button=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
 function go(module,afterReady){
  if(!allow(module))return false;
  const a=scope(),actor=a.user.id+'|'+a.membership.workspace_id+'|'+a.membership.role;
  const navigation=window.navigate?.(module);
  if(current()!==module)return false;
  if(afterReady)Promise.resolve(navigation).then(()=>{
   const live=scope();
   if(live&&current()===module&&allow(module)&&actor===live.user.id+'|'+live.membership.workspace_id+'|'+live.membership.role)afterReady();
  }).catch(()=>{});
  return true;
 }
 function open(record){
  if(!record||!allow(record.module))return;
  const live=rows().data.find(x=>x.module===record.module&&x.key===record.key);
  if(!live)return;
  closeDialog();
  if(live.module.startsWith('clinical-')){
   go(live.module,()=>window.FleboMesaClinicalOpen?.(live.id,live.module));
   return;
  }
  if(!go(live.module))return;
  if(live.module==='domicilios')void window.FleboHomeMesaOpen?.(live.id);
  else if(live.module==='journey'&&live.next==='Registrar paciente'){
   const source=document.querySelector('#view-journey .jp-register');if(source&&!source.hidden&&!source.disabled)source.click();
  }
 }
 let tab='todo',selected='',lastKey='',queued=0,lastDialogTrigger=null,context='';
 function dialog(title){let d=$('mesaDialog');if(!d){d=el('dialog','mesa-dialog');d.id='mesaDialog';d.setAttribute('aria-labelledby','mesaDialogTitle');document.body.append(d);
   d.addEventListener('close',()=>{d.replaceChildren();if(lastDialogTrigger?.isConnected)lastDialogTrigger.focus();lastDialogTrigger=null;});
  }
  if(!d.open)lastDialogTrigger=document.activeElement;
  const head=el('header','mesa-panelhead'),h=el('h2','',title);h.id='mesaDialogTitle';
  head.append(h,button('Cerrar',closeDialog,'mesa-button'));
  const body=el('div','mesa-dialog-body');d.replaceChildren(head,body);if(!d.open)d.showModal();return body;
 }
 function closeDialog(){const d=$('mesaDialog');if(d?.open)d.close();}
 function details(row,target){
  target.replaceChildren();
  if(!row){target.append(el('p','mesa-empty','Selecciona un registro para ver su siguiente paso.'));return;}
  const body=el('div','mesa-detail-body');
  body.append(el('span','mesa-label',MODULES[row.module][1]),el('h3','',row.title),el('p','mesa-muted',row.meta),
   el('span','mesa-badge'+(row.urgent?' mesa-attention':''),row.status),el('p','mesa-muted',row.detail));
  if(row.current&&row.current!==row.status)body.append(el('p','mesa-muted','Último estado confirmado: '+row.current));
  const action=button(row.next,()=>open(row),'mesa-button mesa-primary');body.append(action);target.append(body);
 }
 function paint(force=false){
  const root=pane(),a=scope();
  if(!root)return;
  root.hidden=!a||!allow('home');root.closest('#view-home')?.classList.toggle('mesa-ready',!root.hidden);
  if(root.hidden){root.replaceChildren();lastKey='';return;}
  if(current()!=='home')return;
  const {data,sources,loading}=rows(),scopeKey=a.user.id+'|'+a.membership.workspace_id+'|'+a.membership.role;
  const key=JSON.stringify([scopeKey,tab,selected,loading,data,sources,allow('clinical-studies'),allow('clinical-processing'),allow('domicilios')]);
  if(!force&&key===lastKey)return;
  lastKey=key;
  const focus=document.activeElement;const focusedKey=root.contains(focus)?focus?.dataset.mesaFocus:null;
  const header=el('header','mesa-title'),heading=el('div');
  heading.append(el('span','mesa-label','Turno de hoy'),el('h1','','Mesa de trabajo'),el('p','mesa-muted','Lo que sigue en tu turno. Selecciona una tarea y continúa desde ahí.'));
  const controls=el('div','tube-header-actions');
  controls.append(el('time','mesa-day',dateFmt.format(Date.now())));
  const scanActions=window.FleboTubeReception?.actions();if(scanActions)controls.append(scanActions);
  header.append(heading,controls);
  const work=el('div','mesa-grid'),board=el('section','mesa-panel'),listHead=el('header','mesa-panelhead'),tabs=el('nav','mesa-tabs');
  tabs.setAttribute('aria-label','Filtrar bandeja del turno');
  listHead.append(el('h2','','Bandeja del turno'));
  const filterRows=data.filter(r=>r.bucket===tab),visible=filterRows.slice(0,30);
  const pick=visible.find(x=>x.key===selected)||visible[0];
  for(const [id,label] of [['todo','Por hacer'],['review','Revisar'],['done','Finalizados']]){
   const b=button(label+' · '+data.filter(x=>x.bucket===id).length,()=>{tab=id;selected='';paint(true);},'mesa-button');
   b.setAttribute('aria-pressed',String(tab===id));b.dataset.mesaFocus='tab:'+id;tabs.append(b);
  }
  const list=el('div','mesa-rows');
  for(const row of visible){
   const b=button('',()=>{selected=row.key;
    if(matchMedia('(max-width:760px)').matches){const body=dialog('Ficha de trabajo');details(row,body);}
    else paint(true);
   },'mesa-row');
   b.setAttribute('aria-pressed',String(row.key===pick?.key));b.dataset.mesaFocus=row.key;
   const copy=el('span','mesa-row-copy');copy.append(el('strong','',row.title),el('small','',row.meta));
   b.append(copy,el('span','mesa-badge'+(row.urgent?' mesa-attention':''),row.status));list.append(b);
  }
  if(!visible.length)list.append(el('p','mesa-empty',loading?'Cargando los registros de tus módulos…':sources.length?'No hay registros en esta sección.':'No tienes módulos operativos asignados.'));
  board.append(listHead,tabs,list);
  if(loading&&visible.length)board.append(el('p','mesa-empty','Algunos módulos se siguen sincronizando.'));
  if(filterRows.length>visible.length)board.append(el('p','mesa-empty','Se muestran los primeros 30. El listado completo sigue en cada módulo.'));
  const side=el('aside','mesa-panel mesa-detail'),sh=el('header','mesa-panelhead'),dh=el('div');
  sh.append(el('h2','','Ficha de trabajo'));side.append(sh,dh);details(pick,dh);
  work.append(board,side);root.replaceChildren(header,work);
  if(focusedKey)[...root.querySelectorAll('[data-mesa-focus]')].find(x=>x.dataset.mesaFocus===focusedKey)?.focus({preventScroll:true});
 }
 function norm(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}
 function search(){
  if(!scope())return;
  const body=dialog('Buscar en TALCSYS Lab'),box=el('input','mesa-input'),label=el('label','mesa-label','Buscar por nombre, sujeto, código o prueba'),host=el('div','mesa-search-results');
  box.id='mesaSearchBox';box.type='search';box.autocomplete='off';label.htmlFor=box.id;host.setAttribute('aria-live','polite');body.append(label,box,host);
  function fill(){
   host.replaceChildren();const q=norm(box.value);
   if(q.length<2){host.append(el('p','mesa-empty','Escribe al menos dos caracteres.'));return;}
   let n=0;
   for(const row of rows().data.filter(x=>norm(x.title+' '+x.id+' '+x.meta).includes(q)).slice(0,8)){
    host.append(button(row.title+' · '+MODULES[row.module][1],()=>open(row),'mesa-button'));n++;
   }
   for(const [module,id] of [['patients','patientSearch'],['catalog','catalogSearch'],['domicilios','hvSearch']]){
    if(!allow(module))continue;
    host.append(button('Buscar en '+MODULES[module][1],()=>{
     const term=box.value.trim();closeDialog();if(!go(module))return;
     const field=$(id);
     if(field){field.value=term;field.dispatchEvent(new Event('input',{bubbles:true}));}
    },'mesa-button'));n++;
   }
   if(!n)host.append(el('p','mesa-empty','No hay coincidencias en los módulos disponibles.'));
  }
  box.addEventListener('input',fill);fill();box.focus();
 }
 function mount(){
  const home=$('view-home');
  if(home){
   const flow=home.querySelector('.hp-dashboard-flow')||home;
   let root=pane();if(!root){root=el('section','mesa-work');root.id='mesaWork';root.hidden=true;}
   if(root.parentElement!==flow)flow.prepend(root);
  }
  const allowed=!!scope(),a=scope(),key=a?[a.user.id,a.membership.workspace_id,a.membership.role].join('|'):'';
  if(context!==key){context=key;selected='';tab='todo';lastKey='';closeDialog();}
  const top=document.querySelector('.fr2-topbar-right');
  if(top&&!$('mesaSearch')){const b=button('Buscar',search,'mesa-button mesa-search-button');b.prepend(icon('search'));b.id='mesaSearch';top.prepend(b);}
  if($('mesaSearch'))$('mesaSearch').hidden=!allowed;
  let dock=$('mesaDock');
  if(!dock){dock=el('nav','mesa-dock no-print');dock.id='mesaDock';dock.setAttribute('aria-label','Navegación principal móvil');document.body.append(dock);}
  dock.hidden=!allowed;
  const k=current(),navKey=JSON.stringify([k,allowed,...Object.keys(MODULES).map(allow)]);
  if(dock.dataset.mesaKey!==navKey){
   dock.dataset.mesaKey=navKey;dock.replaceChildren();
   const b=button('Mesa',()=>go('home'));b.prepend(icon('home'));if(k==='home')b.setAttribute('aria-current','page');if(allow('home'))dock.append(b);
   for(const [id,label,items] of GROUPS){
    const visible=items.filter(allow);if(!visible.length&&id!=='more')continue;
    const g=button(label,()=>{const body=dialog(label);for(const mod of items.filter(allow))body.append(button(MODULES[mod][1],()=>{closeDialog();go(mod);},'mesa-button'));
     if(id==='more'&&$('fleboGlobalSignOut'))body.append(button('Cerrar sesión',()=>{closeDialog();$('fleboGlobalSignOut')?.click();},'mesa-button'));
    });
    g.prepend(icon(id));if(visible.includes(k))g.setAttribute('aria-current','page');dock.append(g);
   }
  }
  document.body.classList.toggle('mesa-ui',allowed);
  const opts=document.querySelector('#view-reports .cc-report-options'),preview=$('rhrReportPreview');
  if(opts&&preview&&!preview.contains(opts)){const card=$('reportCard');if(card?.parentElement===preview)preview.insertBefore(opts,card);else preview.append(opts);}
  const studyNav=document.querySelector('#sidebar [data-nav="clinical-studies"] .nav-copy');
  if(studyNav&&studyNav.textContent!==MODULES['clinical-studies'][1])studyNav.textContent=MODULES['clinical-studies'][1];
  const homeNav=document.querySelector('#sidebar [data-nav="home"] .nav-copy');
  if(homeNav&&homeNav.textContent!==MODULES.home[1])homeNav.textContent=MODULES.home[1];
  paint();
 }
 function schedule(){if(!queued)queued=requestAnimationFrame(()=>{queued=0;mount();});}
 function start(){
  schedule();
  const content=document.querySelector('main.content');if(content)new MutationObserver(changes=>{
   if(changes.some(c=>c.target.classList.contains('view')))schedule();
  }).observe(content,{subtree:true,attributes:true,attributeFilter:['class','hidden']});
 }
 for(const e of ['flebo:auth-changed','flebo:cloud-sync-ready','flebo:cloud-state-applied','flebo:local-state-saved','flebo:home-history-changed','flebo:clinical-data-updated','flebo:clinical-operation-idle','flebo:domicilios-mounted'])window.addEventListener(e,()=>{
  if(e==='flebo:auth-changed'){closeDialog();const root=pane();if(root){root.hidden=true;root.replaceChildren();lastKey='';}}
  schedule();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
