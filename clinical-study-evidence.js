/* Revisión documental de muestras de Estudios, sin modificar el flujo de proceso. */
(()=>{
 'use strict';
 const n=(tag,text='',cls='')=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 const b=(text,fn,primary=false)=>{const el=n('button',text,'mesa-button'+(primary?' mesa-primary':''));el.type='button';el.onclick=fn;return el;};
 const time=new Intl.DateTimeFormat('es-PA',{day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Panama'});
 const date=x=>x&&Number.isFinite(Date.parse(x))?time.format(new Date(x)):'—';
 const allow=(m,a='view')=>!!window.fleboCan?.(m,a);
 function context(){
  const a=window.FleboAuth;
  return a?.accessVerified===true&&a.user?.id&&a.membership?.active===true&&a.membership.workspace_id&&a.client&&(allow('studies')||allow('processing'))?a:null;
 }
 const key=()=>{const a=context();return a?[a.user.id,a.membership.workspace_id,a.membership.role,allow('studies'),allow('processing'),allow('reception','edit')].join('|'):'';};
 const stage={REGISTRADO:'Registrada',EN_REVISION:'En revisión',PENDIENTE_PROCESO:'Por procesar',PROCESANDO:'Procesando',ALMACENAMIENTO_TEMPORAL:'Almacenamiento temporal',CONGELADOR_DEFINITIVO:'Almacenamiento definitivo'};
 const vStage={aliquoted:'Sin ubicación asignada',temporary:'Almacenamiento temporal',definitive:'Almacenamiento definitivo',discarded:'Descartado'};
 async function rpc(action,args){
  const a=context();if(!a)throw Error('No hay una sesión clínica verificada.');
  const {data,error}=await a.client.rpc('clinical_study_review',{p_workspace:a.membership.workspace_id,p_action:action,p_args:args});
  if(error)throw Error(['22023','42501','40001'].includes(error.code)?error.message:'No se pudo verificar el cotejo. Comprueba tu conexión e inténtalo de nuevo.');
  return data;
 }
 function h(label,value){const item=n('div','','crx-review-field');item.append(n('small',label),n('strong',value==null||value===''?'—':String(value)));return item;}
 function labeled(label,f){const l=n('label',label,'tube-field');f.setAttribute('aria-label',label);l.append(f);return l;}
 function section(title){const s=n('section','','study-evidence-section');s.append(n('h3',title));return s;}
 function panel(host,id,initial){
  if(!host||!id)return;
  const owner=key();
  const active=()=>host.isConnected&&owner!==''&&owner===key();
  const status=n('p','Consultando crioviales y coincidencias…','study-evidence-muted');status.setAttribute('role','status');
  host.classList.add('study-evidence');host.dataset.studyEvidence='true';host.replaceChildren(status);
  let latest=0;
  async function load(){const turn=++latest;try{const d=await rpc('read',{sample:id});if(active()&&turn===latest)paint(d);}catch(e){if(active()&&turn===latest){host.replaceChildren(n('p',e.message),b('Reintentar consulta',load));}}}
  function paint(d){
   if(!d?.id)return;
   const frag=document.createDocumentFragment();
   if(d.matches?.length||d.recorded_count){
    const dup=section('Posible duplicado');dup.classList.add('study-evidence-warning');
    dup.append(n('p',d.matches?.length?'Ya existe otra muestra del mismo estudio, sujeto, visita y tipo. Compara las fechas antes de continuar. Este aviso no bloquea el registro ni el procesamiento.':'Hay un aviso registrado de una coincidencia anterior. Los registros activos ya no coinciden.'));
    if(d.matches?.length){
     const list=n('ul');
     for(const x of d.matches)list.append(n('li','Toma: '+date(x.collection_at)+' · Recepción: '+date(x.received_at)+' · '+(stage[x.workflow_status]||x.workflow_status)));
     dup.append(list);
    }
    if(d.recorded_count)dup.append(n('small','La coincidencia quedó registrada en la auditoría.'));
    frag.append(dup);
   }
   const vials=section('Crioviales para cotejar con papel');
   const list=d.vials||[];
   if(!list.length)vials.append(n('p','No hay códigos registrados para esta muestra. Si aún no se ha alicuotado, aparecerán cuando se guarden en Procesamiento.'));
   for(const [k,label,c] of [['primary','Principales',d.primary],['backup','Respaldo',d.backup]]){
    const rows=list.filter(x=>x.kind===k);
    vials.append(n('h4',label+' · '+rows.length+' código(s)'+(c>rows.length?' de '+c+' alícuota(s)':'')));
    const ul=n('ul');
    for(const x of rows){const item=n('li');item.append(n('strong',x.code),n('span',[x.amount!=null&&x.unit?x.amount+' '+x.unit:'Cantidad no registrada',vStage[x.stage],x.location].filter(Boolean).join(' · ')));ul.append(item);}
    if(rows.length)vials.append(ul);
   }
   frag.append(vials);
   const paper=section('Cotejo con el documento en papel');
   const hist=d.paper_checks||[];
   if(!hist.length)paper.append(n('p','Todavía no se ha registrado un cotejo.'));
   for(const x of hist){const item=n('p');item.append(n('strong',x.result==='match'?'Coincide':'Hay diferencias'),n('span',' · '+date(x.occurred_at)+(x.actor?' · '+x.actor:'')));if(x.note)item.append(n('span',' · '+x.note));paper.append(item);}
   if(d.may_check){
    const note=n('textarea','','mesa-input');note.rows=2;note.maxLength=1000;note.placeholder='Si hay diferencias, anota cuáles';
    const feedback=n('p','','study-evidence-muted');feedback.setAttribute('role','status');
    const actions=n('div','','tube-actions');
    let saving=false;
    const save=async(result)=>{
     if(!active()||saving)return;
     if(result==='difference'&&!note.value.trim()){feedback.textContent='Describe la diferencia antes de registrarla.';note.focus();return;}
     saving=true;yes.disabled=no.disabled=true;feedback.textContent='Guardando cotejo…';
     const turn=++latest;
     try{const out=await rpc('check',{sample:id,result,note:note.value.trim(),token:d.token});if(active()&&turn===latest)paint(out);}
     catch(e){if(active()){feedback.textContent=e.message;yes.disabled=!list.length;no.disabled=false;}}
     finally{saving=false;}
    };
    const yes=b('Registrar que coincide',()=>save('match'),true),no=b('Registrar diferencia',()=>save('difference'));
    yes.disabled=!list.length;actions.append(yes,no);
    paper.append(labeled('Nota de cotejo',note),actions,feedback);
   }
   frag.append(paper);host.replaceChildren(frag);
  }
  if(initial)paint(initial);else void load();
 }
 function open(id){
  if(!context())return;
  document.getElementById('studyEvidenceDialog')?.remove();
  const dlg=n('dialog','','mesa-dialog study-evidence-dialog');dlg.id='studyEvidenceDialog';dlg.setAttribute('aria-label','Ficha de cotejo del sujeto');
  const head=n('header','','mesa-panelhead');head.append(n('h2','Ficha de cotejo'),b('Cerrar',()=>dlg.close()));
  const body=n('div','','mesa-dialog-body');dlg.append(head,body);document.body.append(dlg);
  dlg.addEventListener('close',()=>dlg.remove(),{once:true});dlg.showModal();
  const owner=key(),state=n('p','Consultando la muestra…');body.append(state);
  rpc('read',{sample:id}).then(d=>{
   if(!dlg.open||owner!==key()||!d?.id)return;
   const who=n('div','','crx-review-details');
   for(const [label,value] of [['Sujeto',d.subject],['Estudio',d.study],['Visita',[d.visit,d.day!=null?'Día '+d.day:''].filter(Boolean).join(' · ')],['Tipo de muestra',d.sample_type],['Toma',date(d.collection_at)],['Recepción',date(d.received_at)],['Estado',stage[d.workflow_status]||d.workflow_status]])who.append(h(label,value));
   const evidence=n('div');body.replaceChildren(who,evidence);panel(evidence,id,d);
  }).catch(e=>{if(dlg.open&&owner===key())state.textContent=e.message;});
 }
 function mountSearch(host,getStudies){
  if(!host||host.querySelector('#studyEvidenceSearch'))return;
  const form=n('form','','study-evidence-search');form.id='studyEvidenceSearch';form.dataset.studyEvidence='true';
  const header=n('h3','Buscar sujeto para cotejar');
  const study=n('select','','mesa-input'),subject=n('input','','mesa-input'),results=n('div','','study-evidence-search-results');
  subject.type='search';subject.maxLength=80;subject.required=true;subject.autocomplete='off';subject.placeholder='Código completo del sujeto';
  const run=b('Buscar muestras',()=>form.requestSubmit(),true);const state=n('p');state.setAttribute('role','status');
  function options(){
   const value=study.value;
   const studies=(getStudies?.()||[]).filter(x=>x.cloudId);
   const placeholder=n('option','Elige un estudio');placeholder.value='';study.replaceChildren(placeholder);
   for(const x of studies){const o=n('option',[x.protocol,x.name].filter(Boolean).join(' · '));o.value=x.cloudId;study.append(o);}
   if(studies.some(x=>x.cloudId===value))study.value=value;
   else if(studies.length===1)study.value=studies[0].cloudId;
  }
  let q=0;
  form.addEventListener('study-refresh',options);
  study.addEventListener('focus',options);subject.oninput=study.onchange=()=>{q++;results.replaceChildren();state.textContent='';run.disabled=false;};
  form.onsubmit=async e=>{
   e.preventDefault();const account=key();
   if(!account||!allow('studies'))return;
   if(!study.value||!subject.value.trim()){state.textContent='Selecciona el estudio e ingresa el código completo.';return;}
   const tick=++q;run.disabled=true;state.textContent='Buscando…';results.replaceChildren();
   try{const rows=await rpc('search',{study:study.value,subject:subject.value.trim()});
    if(account!==key()||tick!==q||!form.isConnected)return;
    state.textContent=rows?.length?'Selecciona la visita que quieres cotejar.':'No encontré muestras para ese código en el estudio.';
    for(const x of rows||[])results.append(b([x.visit,x.day!=null?'Día '+x.day:'',x.sample_type,date(x.received_at),stage[x.workflow_status]].filter(Boolean).join(' · '),()=>open(x.id)));
   }catch(e){if(account===key()&&tick===q)state.textContent=e.message;}
   finally{if(account===key()&&tick===q)run.disabled=false;}
  };
  options();form.append(header,labeled('Estudio para cotejo',study),labeled('Código del sujeto',subject),run,state,results);
  host.prepend(form);
  const reset=()=>{q++;subject.value='';results.replaceChildren();state.textContent='';run.disabled=false;options();};
  window.addEventListener('flebo:auth-changed',reset);
 }
 async function afterRegister(id){
  if(!id||!context())return;
  const owner=key();
  try{const d=await rpc('read',{sample:id});if(owner!==key()||!d?.matches?.length)return;
   const hint=n('div','','study-evidence-warning study-evidence-registration');hint.setAttribute('role','alert');
   hint.append(n('strong','Posible duplicado: la muestra se registró.'),n('p','Ya hay una muestra del mismo sujeto, visita y tipo en este estudio. El aviso quedó guardado.'),b('Ver coincidencias',()=>open(id)));
   const panel=document.getElementById('clinicalReviewPanel');
   document.querySelector('.study-evidence-registration')?.remove();
   panel?.prepend(hint);
   if(typeof window.toast==='function')window.toast('Muestra registrada. Posible duplicado del sujeto, visita y tipo.');
  }catch{/* El registro ya fue confirmado; el aviso queda en la campana y la auditoría. */}
 }
 window.addEventListener('flebo:auth-changed',()=>{
  document.getElementById('studyEvidenceDialog')?.remove();
  document.querySelectorAll('.study-evidence-registration').forEach(e=>e.remove());
  document.querySelectorAll('.study-evidence').forEach(e=>e.replaceChildren());
 });
 window.FleboStudyReviewEvidence={panel,open,mountSearch,afterRegister};
})();
