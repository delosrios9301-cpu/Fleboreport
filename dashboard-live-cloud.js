/* FleboReport · Dashboard sincronizado por módulo (solo lectura, respetando RLS).
   Los contadores de Inicio usan únicamente consultas autorizadas de la nube. */
(function(root,factory){
 'use strict';
 const core=factory();
 if(typeof module==='object'&&module.exports)module.exports=core;
 if(root)root.FleboLiveDashboardCore=core;
})(typeof window!=='undefined'?window:null,function(){
 'use strict';
 const LABELS={pending_assignment:'Sin asignar',at_home:'En domicilio',rescheduled:'Reprogramado',pending_acceptance:'Pendiente',accepted:'Aceptado',en_route:'En camino',on_site:'En domicilio',samples_taken:'Muestras tomadas',completed:'Finalizado',cancelled:'Cancelado',rejected:'Rechazado',not_performed:'No realizado'};
 function day(value){
  const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
 }
 function metric(rows){return Array.isArray(rows)?rows.length:null;}
 function legacyFromState(state){
  if(!state||typeof state!=='object')return null;
  const companies=Array.isArray(state.companies)?state.companies.filter(c=>c&&c.active!==false).length:0;
  const reports=Array.isArray(state.reportHistory)?state.reportHistory.filter(r=>r&&r.snapshot).length:0;
  const snapshotSessions=new Set((state.reportHistory||[]).filter(r=>r&&r.snapshot).map(r=>{
   const x=r.snapshot;
   return [x.journeyDate||'',x.start||'',x.end||'',x.clientName||x.companyName||''].join('|');
  }));
  const entries=Array.isArray(state.journeyEntries)?state.journeyEntries.filter(e=>e&&!e.removedAt):[];
  const distinctJourneys=new Set(entries.map(e=>String(e.journeyId||'')).filter(Boolean));
  return {companies,reports,journeys:Math.max(snapshotSessions.size,distinctJourneys.size),
   participations:entries.length};
 }
 function cloudCount(tableCount,legacyCount){
  const t=Number.isFinite(tableCount)?tableCount:null;
  const l=Number.isFinite(legacyCount)?legacyCount:null;
  if(t===null&&l===null)return null;
  if(t===null)return l;
  if(l===null)return t>0?t:null; // Un cero relacional no prueba que el estado compartido esté vacío.
  return Math.max(t,l); // El mismo registro puede existir en ambas estructuras; no sumarlos.
 }
 function calculate(data,now=new Date()){
  const home=data.home,patients=data.patients,homeTests=data.homeTests,
   attentions=data.attentions,attentionTests=data.attentionTests,samples=data.samples,
   studies=data.studies,journeys=data.journeys,reports=data.reports,
   invoices=data.invoices,companies=data.companies,legacy=data.sharedLegacy;
  const currentDay=day(now),currentMonth=currentDay.slice(0,7);
  const visits=Array.isArray(home)?home:null;
  const completed=visits?visits.filter(v=>v.status==='completed'):null;
  const completeDay=v=>day(v.completed_at||v.updated_at||v.scheduled_at);
  const countBy={};
  for(const v of visits||[])countBy[v.status]=(countBy[v.status]||0)+1;
  const active=visits?visits.filter(v=>!v.archived_at&&['pending_assignment','pending_acceptance','accepted','en_route','on_site','at_home','samples_taken','rescheduled'].includes(v.status)).length:null;
  const patientIds=patients?new Set(patients.map(p=>p.id)) :null;
  const attendedSet=new Set();
  if(completed)for(const v of completed)if(v.patient_id)attendedSet.add(v.patient_id);
  if(attentions)for(const a of attentions)if(a.patient_id)attendedSet.add(a.patient_id);
  const attended=(visits&&attentions)?attendedSet.size:null;
  const collected=homeTests?homeTests.filter(t=>t.status==='collected').reduce((n,t)=>n+Math.max(1,Number(t.quantity)||1),0):null;
  const additionalTaken=attentionTests?attentionTests.filter(t=>t.status==='completed'||t.status==='performed').length:null;
  const testsTaken=(collected!==null&&additionalTaken!==null)?collected+additionalTaken:null;
  const stateIs=(s,...states)=>states.includes(String(s.workflow_status||'').toUpperCase());
  const processed=samples?samples.filter(s=>!!s.processed_at||['Procesada','Almacenada','Almacenamiento temporal'].includes(s.status)||stateIs(s,'ALMACENAMIENTO_TEMPORAL','CONGELADOR_DEFINITIVO')).length:null;
  const review=samples?samples.filter(s=>stateIs(s,'REGISTRADO','EN_REVISION')||(!s.workflow_status&&['Recibida','En revisión'].includes(s.status))).length:null;
  const waiting=samples?samples.filter(s=>stateIs(s,'PENDIENTE_PROCESO')||(!s.workflow_status&&s.status==='Pendiente de procesamiento')).length:null;
  const underway=samples?samples.filter(s=>stateIs(s,'PROCESANDO')||(!s.workflow_status&&s.status==='Procesando')).length:null;
  const temporary=samples?samples.filter(s=>stateIs(s,'ALMACENAMIENTO_TEMPORAL')||(!s.workflow_status&&s.status==='Almacenamiento temporal')).length:null;
  const definitive=samples?samples.filter(s=>s.status==='Almacenada'||/definitiv|congelador/i.test(s.workflow_status||'')).length:null;
  const invoiceRows=Array.isArray(invoices)?invoices.filter(x=>day(x.issued_at).slice(0,7)===currentMonth):null;
  const currencies=invoiceRows?[...new Set(invoiceRows.map(x=>x.currency||'USD'))]:[];
  const revenue=invoiceRows&&currencies.length<=1?invoiceRows.reduce((sum,r)=>sum+(Number(r.total)||0),0):null;
  const byTests={};for(const t of homeTests||[])if(t.status==='collected'){const label=String(t.test_name||'Prueba sin nombre');byTests[label]=(byTests[label]||0)+Math.max(1,Number(t.quantity)||1);}
  const dates=[];for(let i=6;i>=0;i--){const date=day(new Date(now.getTime()-i*86400000));dates.push({key:date,name:date.slice(8),count:completed?completed.filter(v=>completeDay(v)===date).length:0});}
  const statuses=[];if(samples)for(const sample of samples){const status=String(sample.status||sample.workflow_status||'Sin estado');let row=statuses.find(x=>x.name===status);if(!row){row={name:status,count:0};statuses.push(row);}row.count++;}
  return {patients:metric(patients),attended,homeTotal:metric(visits),homeCompleted:completed?.length??null,
   homeMonth:completed?completed.filter(v=>completeDay(v).slice(0,7)===currentMonth).length:null,
   homeToday:completed?completed.filter(v=>completeDay(v)===currentDay).length:null,
   homeActive:active,homeStatuses:visits?countBy:null,homeDates:completed?dates:null,
   homeArchived:visits?visits.filter(v=>!!v.archived_at).length:null,
   testsTaken,homeTestsCollected:collected,homeTestsPending:homeTests?homeTests.filter(t=>t.status==='pending').length:null,
   studies:studies??null,samples:metric(samples),processed,definitive,review,waiting,underway,temporary,
   catalog:data.catalog??null,pushUnread:data.pushUnread??null,slaUnread:data.slaUnread??null,
   audits:data.audits??null,sites:data.sites??null,users:data.users??null,
   journeys:cloudCount(Number.isFinite(journeys)?journeys:metric(journeys),legacy?.journeys),reports:cloudCount(reports,legacy?.reports),
   companies:cloudCount(companies,legacy?.companies),participations:legacy?.participations??null,
   revenue,revenueCurrency:currencies.length===1?currencies[0]:'USD',
   invoiceCount:metric(invoiceRows),attentionCount:metric(attentions),
   testKinds:homeTests?Object.entries(byTests).map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count).slice(0,8):null,
   clinicalStatuses:samples?statuses:null,patientTimeline:patients?patients.map(p=>day(p.created_at)).filter(Boolean):null,
   currentDay};
 }
 return {calculate,legacyFromState,cloudCount,day,LABELS};
});
(function(){
 'use strict';
 if(typeof window==='undefined'||typeof document==='undefined')return;
 const core=window.FleboLiveDashboardCore;if(!core)return;
 const $=id=>document.getElementById(id);
 let data=null,verifiedWorkspace='',verifiedActor='',inflight=null,lastFetch=0,seq=0,timer=0,lastError='',installed=false,refreshAfterInflight=false;
 let legacyMemo={workspace:'',revision:null,counts:null};
 const attr=(el,key,val)=>el.setAttribute(key,val);
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
 function onHome(){return !!$('view-home')?.classList.contains('active');}
 const MODULES=['dashboard','domicilios','patients','studies','processing','journeys','catalog','companies','reports','audit','settings'];
 function auth(){
  const a=window.FleboAuth,m=a?.membership,can=window.fleboCan;
  if(a?.accessVerified!==true||!a.client||!a.user?.id||!m?.workspace_id||m.active!==true||typeof can!=='function')return null;
  const grants=Object.fromEntries(MODULES.map(k=>[k,Boolean(can(k,'view'))]));
  if(!grants.dashboard)return null;
  grants.settings=grants.settings&&m.role==='admin';
  // No hay un módulo de finanzas independiente en este espacio; no inferir permiso a partir de ver Reportes.
  grants.finance=m.role==='admin';
  const user=a.user.id,workspace=m.workspace_id;
  return {client:a.client,user,workspace,grants,key:JSON.stringify([user,workspace,m.role,grants])};
 }
 function currentData(){
  const a=auth();return a&&a.key===verifiedActor?data:null;
 }
 let dashboardView='overview';
 function selectDashboardView(mode){
  if(!['overview','home','clinical'].includes(mode))return;
  dashboardView=mode;
  const shell=$('dlLiveDashboard');if(!shell)return;
  for(const button of shell.querySelectorAll('[data-dl-tab]')){
   const active=button.dataset.dlTab===mode;
   button.setAttribute('aria-selected',active?'true':'false');
   button.tabIndex=active?0:-1;
   button.classList.toggle('is-active',active);
  }
  for(const panel of shell.querySelectorAll('[data-dl-panel]')){
   panel.hidden=panel.dataset.dlPanel!==mode;
  }
 }
 function chartBox(title,id){
  const box=el('section','dl-live-chart'),heading=el('h3','',title);
  const body=el('div','dl-live-chart-body');body.id=id;
  box.append(heading,body);return box;
 }
 function ensurePanel(){
  const home=$('view-home');if(!home)return null;
  // Las tarjetas y gráficas heredadas se calculaban con datos locales.
  // Conservar nodos y contratos de módulos, pero no presentar sus cifras.
  home.classList.add('dl-cloud-dashboard');
  let p=$('dlLiveDashboard');
  if(!p){
   p=el('section','dl-live-dashboard');p.id='dlLiveDashboard';
   const head=el('div','dl-live-head'),copy=el('div','dl-live-head-copy');
   copy.append(el('h2','','Actividad del laboratorio'),
    el('p','','Resumen verificado desde Supabase'));
   const refreshButton=el('button','btn','Actualizar');refreshButton.id='dlLiveRefresh';refreshButton.type='button';
   refreshButton.setAttribute('aria-label','Actualizar indicadores desde Supabase');
   refreshButton.addEventListener('click',()=>{void refresh(true);});
   head.append(copy,refreshButton);p.append(head);
   const status=el('p','dl-live-status','Verificando registros de la nube…');
   status.id='dlLiveStatus';attr(status,'role','status');attr(status,'aria-live','polite');p.append(status);
   const quick=el('div','dl-live-highlights');quick.id='dlLiveHighlights';
   for(const [id,name] of [
    ['dlQuickPatients','Pacientes'],['dlQuickHomes','Domicilios atendidos'],
    ['dlQuickTests','Pruebas tomadas'],['dlQuickProcessed','Muestras procesadas']
   ]){
    const item=el('div','dl-live-highlight');
    const value=el('strong','','—');value.id=id;
    item.append(value,el('small','',name));quick.append(item);
   }
   p.append(quick);
   const tabs=el('div','dl-live-tabs');tabs.id='dlLiveTabs';attr(tabs,'role','tablist');
   attr(tabs,'aria-label','Gráficos por área');
   for(const [id,name] of [['overview','Resumen'],['home','Domicilios'],['clinical','Clínico']]){
    const button=el('button','dl-live-tab',name);button.type='button';
    button.dataset.dlTab=id;attr(button,'role','tab');attr(button,'aria-controls','dlView-'+id);
    button.addEventListener('click',()=>selectDashboardView(id));
    button.addEventListener('keydown',event=>{
     if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
     event.preventDefault();
     const order=[...tabs.querySelectorAll('[data-dl-tab]:not([hidden])')].map(b=>b.dataset.dlTab),index=order.indexOf(id);
     if(!order.length)return;
     const next=event.key==='Home'?order[0]:event.key==='End'?order[2]
      :order[(index+(event.key==='ArrowRight'?1:order.length-1))%order.length];
     selectDashboardView(next);
     tabs.querySelector('[data-dl-tab="'+next+'"]')?.focus();
    });
    tabs.append(button);
   }
   p.append(tabs);
   const panels=el('div','dl-live-panels');
   function panel(id){
    const section=el('div','dl-live-tab-panel');section.id='dlView-'+id;section.dataset.dlPanel=id;
    attr(section,'role','tabpanel');attr(section,'aria-label',id==='overview'?'Resumen':id==='home'?'Domicilios':'Clínico');
    panels.append(section);return section;
   }
   const overview=panel('overview'),homes=panel('home'),clinical=panel('clinical');
   const overviewCharts=el('div','dl-live-charts');
   overviewCharts.append(
    chartBox('Estado de los domicilios','dlLiveStatuses'),
    chartBox('Actividad por módulo','dlLiveModules'));
   overview.append(overviewCharts);
   const visitSummary=el('p','dl-live-visit-summary');visitSummary.id='dlLiveVisitSummary';homes.append(visitSummary);
   const homeCharts=el('div','dl-live-charts');
   homeCharts.append(
    chartBox('Domicilios finalizados · últimos 7 días','dlLiveDays'),
    chartBox('Pruebas tomadas en domicilios','dlLiveTests'));
   homes.append(homeCharts);
   const clinicalCharts=el('div','dl-live-charts');
   clinicalCharts.append(
    chartBox('Estado de muestras clínicas','dlLiveClinical'),
    chartBox('Procesamiento y almacenamiento','dlLiveClinicalBars'));
   clinical.append(clinicalCharts);
   p.append(panels);
   const details=el('details','dl-live-more');details.id='dlLiveDetails';
   const summary=el('summary','','Ver todos los indicadores');
   summary.setAttribute('aria-label','Mostrar u ocultar los indicadores detallados');
   const rows=el('div','dl-live-metrics');rows.id='dlLiveCards';
   details.append(summary,rows);
   // Primero las cifras; debajo, las gráficas navegables sin duplicar el resumen.
   p.insertBefore(details,quick);
   selectDashboardView(dashboardView);
  }
  const flow=home.querySelector('.hp-dashboard-flow');
  const heading=flow?.querySelector('.hp-home-heading');
  let indicator=$('ccIndicators');
  if(!indicator){
   indicator=el('details','cc-indicators');indicator.id='ccIndicators';
   indicator.append(el('summary','','Actividad e indicadores del laboratorio'));
   indicator.addEventListener('toggle',()=>{if(indicator.open&&onHome())void refresh();});
   const today=$('ccToday');
   if(today?.parentElement===flow)today.after(indicator);
   else if(heading)heading.after(indicator);
   else (flow||home).prepend(indicator);
  }
  if(p.parentElement!==indicator)indicator.append(p);
  if(home.querySelector('#mesaWork')){
   indicator.open=true;
   const details=$('dlLiveDetails');if(details)details.open=true;
  }
  const launch=flow?.querySelector('.cm-launchpad');
  if(launch&&!launch.closest('.dl-live-access-details')){
   const access=el('details','dl-live-access-details');
   // En móviles, los accesos grandes no desplazan los gráficos.
   // En PC queda visible la navegación rápida aprovechando el ancho.
   access.open=typeof window.matchMedia==='function'
    &&window.matchMedia('(min-width:1050px)').matches;
   access.append(el('summary','','Accesos rápidos a módulos'));
   launch.insertAdjacentElement('beforebegin',access);
   access.append(launch);
  }
  selectDashboardView(dashboardView);
  return p;
 }
 function setStatus(s){const host=$('dlLiveStatus');if(host)host.textContent=s;}
 function setKpi(idx,label,value,subtitle){
  const roots=[$('operationalKpis'),...document.querySelectorAll('[data-shared-kpis]')];
  for(const root of roots){const item=root?.querySelectorAll('.op-kpi')[idx];if(!item)continue;
   const valueEl=item.querySelector('.op-kpi-value'),labelEl=item.querySelector('.op-kpi-label'),desc=item.querySelector('.op-kpi-trend');
   if(labelEl&&labelEl.textContent!==label)labelEl.textContent=label;
   const str=value==null?'—':String(value);
   if(valueEl&&valueEl.textContent!==str)valueEl.textContent=str;
   if(desc&&desc.textContent!==subtitle)desc.textContent=subtitle;
  }
 }
 function currency(n,c){if(n==null)return null;try{return new Intl.NumberFormat('es-PA',{style:'currency',currency:c||'USD',maximumFractionDigits:2}).format(n)}catch(_){return String(n)}}
 function paintKpis(){
  const d=currentData();
  setKpi(0,'Pacientes totales',d?.patients??null,'Expedientes activos en nube');
  setKpi(1,'Pacientes atendidos',d?.attended??null,'Pacientes únicos atendidos');
  setKpi(2,'Empresas registradas',d?.companies??null,'Registros en nube');
  setKpi(3,'Jornadas registradas',d?.journeys??null,'Jornadas guardadas en nube');
  setKpi(4,'Pruebas tomadas',d?.testsTaken??null,'Muestras tomadas en domicilios y atenciones');
  setKpi(5,'Ingresos del mes',currency(d?.revenue??null,d?.revenueCurrency),'Facturas del mes en nube');
  setKpi(6,'Atenciones domiciliarias',d?.homeCompleted??null,'Finalizados históricos, incluidos archivados');
 }
 function chartRows(host,records){
  if(!host)return;
  host.replaceChildren();
  if(!records||!records.length){host.append(el('p','dl-live-empty','Sin datos verificados para este gráfico.'));return;}
  const max=Math.max(1,...records.map(x=>x.count));
  for(const item of records){
   const row=el('div','dl-live-row'),name=el('span','',item.name),track=el('div','dl-live-track'),fill=el('i','dl-live-fill');
   fill.style.width=Math.round(item.count/max*100)+'%';track.append(fill);
   row.append(name,track,el('b','',item.count));host.append(row);
  }
 }
 function readable(value){
  return value===null||value===undefined?'—':String(value);
 }
 function paintHighlights(){
  const d=currentData();
  for(const [id,value] of [
   ['dlQuickPatients',d?.patients],['dlQuickHomes',d?.homeCompleted],
   ['dlQuickTests',d?.testsTaken],['dlQuickProcessed',auth()?.grants.processing?d?.processed:null]
  ]){
   const node=$(id);if(node&&node.textContent!==readable(value))node.textContent=readable(value);
  }
 }
 function paintDetails(){
  const host=$('dlLiveCards');if(!host)return;
  const a=auth(),d=currentData(),g=a?.grants||{};
  const groups=[
   ['domicilios','Domicilios','azul',[
    ['Registrados','homeTotal'],['Activos','homeActive'],['Finalizados hoy','homeToday'],
    ['Finalizados este mes','homeMonth'],['Finalizados históricos','homeCompleted'],['Archivados','homeArchived'],
    ['Pruebas tomadas','homeTestsCollected'],['Pruebas pendientes','homeTestsPending']]],
   ['patients','Pacientes y atenciones','azul',[
    ['Expedientes activos','patients'],['Pacientes atendidos','attended','domicilios'],['Atenciones individuales','attentionCount'],['Pruebas tomadas en total','testsTaken','domicilios']]],
   ['journeys','Jornada','violeta',[
    ['Jornadas registradas','journeys'],['Participaciones','participations']]],
   ['studies','Estudios y recepción','violeta',[
    ['Estudios clínicos','studies'],['Muestras por revisar','review']]],
   ['processing','Procesamiento y almacenamiento','violeta',[
    ['Muestras clínicas','samples'],['Por iniciar','waiting'],['Procesando','underway'],
    ['Procesadas','processed'],['En temporal','temporary'],['En definitivo','definitive']]],
   ['catalog','Catálogo','azul',[['Pruebas activas del catálogo central','catalog']]],
   ['companies','Empresas','azul',[['Empresas registradas','companies']]],
   ['reports','Reportes','violeta',[['Reportes guardados','reports']]],
   ['finance','Facturación','azul',[['Ingresos del mes','revenue'],['Facturas del mes','invoiceCount']]],
   ['audit','Historial y auditoría','violeta',[['Eventos registrados','audits']]],
   ['settings','Configuración','azul',[['Usuarios activos','users'],['Sedes activas','sites']]],
   ['dashboard','Mis avisos','violeta',[['Notificaciones sin leer','pushUnread'],['Alertas pendientes','slaUnread']]]
  ];
  const allowed=groups.filter(([key])=>g[key]);
  const signature=JSON.stringify([a?.key,allowed.map(([key,label,tone,items])=>[key,items.map(([,value])=>d?.[value])]),d?.revenueCurrency]);
  if(host.dataset.indicatorSignature===signature)return;
  host.dataset.indicatorSignature=signature;
  const next=document.createDocumentFragment();
  for(const [key,name,tone,metrics] of allowed){
   const panel=el('section','dl-metric-group');panel.dataset.mesaTone=tone;
   panel.append(el('h3','',name));
   for(const [label,field,also] of metrics){
    if(also&&!g[also])continue;
    const row=el('div','dl-live-metric'),copy=el('div','dl-live-metric-copy');
    let value=d?.[field];if(field==='revenue')value=currency(value??null,d?.revenueCurrency);
    copy.append(el('span','',label));
    row.append(copy,el('strong','',readable(value)));panel.append(row);
   }
   next.append(panel);
  }
  if(!allowed.length)next.append(el('p','dl-live-empty','Verifica tu sesión para ver los indicadores autorizados.'));
  host.replaceChildren(next);
 }
 function donutChart(host,records,centerLabel){
  if(!host)return;host.replaceChildren();
  if(!records){host.append(el('p','dl-live-empty','Sin datos verificados para este gráfico.'));return;}
  const valid=records.filter(x=>x&&Number(x.count)>0);
  if(!valid.length){host.append(el('p','dl-live-empty','Sin actividad registrada en este período.'));return;}
  const colors=['#245584','#76509d','#9a5e10','#84a5c9','#967aba','#974a5c','#5d79ab','#b27a63','#677687'];
  const total=valid.reduce((n,x)=>n+Number(x.count),0);
  const layout=el('div','dl-live-donut-layout');
  const ring=el('div','dl-live-donut');
  const stops=[];let offset=0;
  for(let i=0;i<valid.length;i++){
   const end=offset+Number(valid[i].count)/total*100;
   stops.push(colors[i%colors.length]+' '+offset.toFixed(3)+'% '+end.toFixed(3)+'%');
   offset=end;
  }
  ring.style.background='conic-gradient('+stops.join(',')+')';
  ring.setAttribute('role','img');
  ring.setAttribute('aria-label',centerLabel+': '+total+'. '+valid.map(x=>x.name+' '+x.count).join(', '));
  const middle=el('div','dl-live-donut-middle');
  middle.append(el('strong','',total),el('small','',centerLabel));
  ring.append(middle);layout.append(ring);
  const legend=el('div','dl-live-legend');
  for(let i=0;i<valid.length;i++){
   const item=el('div','dl-live-legend-item'),swatch=el('i','dl-live-swatch');
   swatch.style.backgroundColor=colors[i%colors.length];
   item.append(swatch,el('span','',valid[i].name),el('b','',valid[i].count));legend.append(item);
  }
  layout.append(legend);host.append(layout);
 }
 function paintDailyChart(host,days){
  if(!host)return;host.replaceChildren();
  if(!days){host.append(el('p','dl-live-empty','Datos todavía no verificados.'));return;}
  const max=Math.max(1,...days.map(x=>x.count));
  const series=el('div','dl-live-days');
  for(const day of days){
   const col=el('div','dl-live-day'),track=el('div','dl-live-day-stick'),fill=el('i','dl-live-day-fill');
   fill.style.height=(day.count?Math.max(8,Math.round(day.count/max*100)):0)+'%';
   track.append(fill);
   col.append(el('b','',day.count),track,el('small','',day.name));
   col.setAttribute('aria-label',day.key+': '+day.count+' domicilios finalizados');
   series.append(col);
  }
  host.append(series);
 }
 function paint(){
  ensurePanel();if(!$('ccIndicators')?.open)return;paintKpis();paintHighlights();paintDetails();
  const d=currentData(),g=auth()?.grants||{};
  const tabs=$('dlLiveTabs');
  for(const [id,allowed] of [['home',g.domicilios],['clinical',g.studies||g.processing]]){
   const b=tabs?.querySelector('[data-dl-tab="'+id+'"]');if(b)b.hidden=!allowed;
   if(!allowed&&dashboardView===id)selectDashboardView('overview');
  }
  $('dlLiveStatuses')?.closest('.dl-live-chart')?.toggleAttribute('hidden',!g.domicilios);
  const status=$('dlLiveVisitSummary');
  if(status)status.textContent=d
   ?'Finalizados: '+readable(d.homeCompleted)+' · Hoy: '+readable(d.homeToday)
    +' · Activos: '+readable(d.homeActive)+' · Archivados: '+readable(d.homeArchived)
   :'Domicilios pendientes de verificación.';
  if(!d){
   for(const id of ['dlLiveStatuses','dlLiveModules','dlLiveDays','dlLiveTests','dlLiveClinical','dlLiveClinicalBars']){
    const node=$(id);if(node)node.replaceChildren(el('p','dl-live-empty','Verificando datos de Supabase…'));
   }
   return;
  }
  const homeStatus=d.homeStatuses
   ?Object.keys(core.LABELS).filter(k=>d.homeStatuses[k]>0).map(k=>({name:core.LABELS[k],count:d.homeStatuses[k]}))
   :null;
  donutChart($('dlLiveStatuses'),homeStatus,'domicilios');
  const modules=[
   ['Pacientes',d.patients],['Domicilios finalizados',d.homeCompleted],
   ['Pruebas tomadas',d.testsTaken],['Jornadas',d.journeys],
   ['Muestras clínicas',g.processing?d.samples:null],['Reportes',d.reports]
  ];
  chartRows($('dlLiveModules'),modules.filter(([_,value])=>value!==null&&value!==undefined)
   .map(([name,count])=>({name,count})));
  paintDailyChart($('dlLiveDays'),d.homeDates);
  chartRows($('dlLiveTests'),d.testKinds);
  donutChart($('dlLiveClinical'),g.processing?d.clinicalStatuses:null,'muestras');
  const clinicalMetrics=[
   ['Por revisar',g.studies?d.review:null],['Procesadas',g.processing?d.processed:null],
   ['Almacenadas definitivamente',g.processing?d.definitive:null],['Estudios clínicos',d.studies]
  ];
  chartRows($('dlLiveClinicalBars'),clinicalMetrics.filter(([_,count])=>count!==null&&count!==undefined)
   .map(([name,count])=>({name,count})));
  const home=$('view-home');if(home)home.classList.add('dl-cloud-verified');
 }
 async function rows(client,ws,table,fields,extra){
  const acc=[];
  for(let offset=0;offset<10000;offset+=500){
   let q=client.from(table).select(fields).eq('workspace_id',ws);
   if(extra)q=extra(q);
   const res=await q.order('id',{ascending:true}).range(offset,offset+499);
   if(res.error)throw new Error(table+': '+res.error.message);
   const chunk=res.data||[];acc.push(...chunk);
   if(chunk.length<500)return acc;
  }
  throw new Error('La consulta de '+table+' supera 10000 registros; no usar resultados parciales.');
 }
 async function count(client,ws,table,extra,key='id'){
  let q=client.from(table).select(key,{count:'exact',head:true}).eq('workspace_id',ws);
  if(extra)q=extra(q);
  const res=await q;if(res.error)throw new Error(table+': '+res.error.message);
  return res.count;
 }
 // Fuentes relacionales + estado modular del servidor. La caché de revisión
 // evita bajar el catálogo completo cada vez que se consultan los indicadores.
 async function legacyCloudCounts(client,ws,actor){
  const meta=await client.rpc('get_workspace_shared_app_state_meta',{p_workspace_id:ws});
  if(meta.error)throw new Error('No se pudo verificar el estado compartido: '+meta.error.message);
  const metaRow=Array.isArray(meta.data)?meta.data[0]:meta.data;
  const rev=metaRow?.revision??0;
  if(legacyMemo.workspace===actor&&legacyMemo.revision===rev&&legacyMemo.counts)return legacyMemo.counts;
  let response=await client.rpc('get_workspace_modular_snapshot',{p_workspace_id:ws});
  if(response.error)response=await client.rpc('get_workspace_shared_app_state',{p_workspace_id:ws});
  if(response.error)throw new Error('No se pudo leer el estado modular: '+response.error.message);
  const row=Array.isArray(response.data)?response.data[0]:response.data;
  const counts=core.legacyFromState(row?.state||{});
  if(auth()?.key===actor)legacyMemo={workspace:actor,revision:rev,counts};
  return counts;
 }
 async function auditCount(client,ws){
  const r=await client.rpc('search_audit_logs',{p_workspace_id:ws,p_search:null,p_module:null,p_action:null,p_actor:null,p_site_id:null,p_from:null,p_to:null,p_limit:1,p_offset:0});
  if(r.error)throw r.error;
  return Number(r.data?.[0]?.total_count||0);
 }
 function maskLegacy(legacy,g){
  if(!legacy)return null;
  return {companies:g.companies?legacy.companies:null,reports:g.reports?legacy.reports:null,
   journeys:g.journeys?legacy.journeys:null,participations:g.journeys?legacy.participations:null};
 }
 async function refresh(force=false){
  ensurePanel();if(!$('ccIndicators')?.open||(!onHome()&&!force))return false;
  const session=auth();
  if(!session){
   data=null;verifiedWorkspace='';verifiedActor='';lastFetch=0;paint();
   setStatus('Esperando autenticación y permisos. Los datos locales no se usan como indicadores.');
   return false;
  }
  if(verifiedActor!==session.key){verifiedWorkspace=session.workspace;verifiedActor=session.key;legacyMemo={workspace:'',revision:null,counts:null};data=null;lastFetch=0;seq++;paint();}
  if(inflight){if(!lastFetch)refreshAfterInflight=true;return inflight;}
  if(!force&&Date.now()-lastFetch<30000)return true;
  const ws=session.workspace,client=session.client,stamp=++seq,btn=$('dlLiveRefresh');
  if(btn)btn.disabled=true;
  setStatus('Consultando los registros reales de Supabase…');
  const {grants:g,key:actor,user}=session;
  const calls={};
  if(g.domicilios){
   calls.home=rows(client,ws,'home_visits','id,status,patient_id,scheduled_at,completed_at,updated_at,archived_at');
   calls.homeTests=rows(client,ws,'home_visit_tests','id,home_visit_id,test_name,status,quantity');
  }
  if(g.patients){
   calls.patients=rows(client,ws,'patients','id,created_at',q=>q.is('archived_at',null));
   calls.attentions=rows(client,ws,'attentions','id,patient_id,attention_date');
   calls.attentionTests=rows(client,ws,'attention_tests','id,status');
  }
  if(g.studies||g.processing)calls.samples=rows(client,ws,'clinical_samples','id,status,workflow_status,processed_at',q=>q.is('deleted_at',null));
  if(g.studies)calls.studies=count(client,ws,'clinical_studies');
  if(g.journeys)calls.journeys=count(client,ws,'journeys');
  if(g.reports)calls.reports=count(client,ws,'reports');
  if(g.companies)calls.companies=count(client,ws,'companies');
  if(g.finance)calls.invoices=rows(client,ws,'invoices','id,total,issued_at,currency');
  if(g.catalog)calls.catalog=count(client,ws,'services',q=>q.eq('active',true));
  if(g.audit)calls.audits=auditCount(client,ws);
  if(g.settings){
   calls.users=count(client,ws,'workspace_members',q=>q.eq('active',true),'user_id');
   calls.sites=count(client,ws,'sedes',q=>q.eq('active',true));
  }
  calls.pushUnread=count(client,ws,'home_visit_notifications',q=>q.eq('recipient_user_id',user).eq('channel','in_app').neq('status','read'));
  calls.slaUnread=count(client,ws,'workflow_sla_alerts',q=>q.eq('recipient_user_id',user).is('acknowledged_at',null).is('resolved_at',null));
  if(g.journeys||g.companies||g.reports)calls.sharedLegacy=legacyCloudCounts(client,ws,actor).then(v=>maskLegacy(v,g));
  const keys=Object.keys(calls);
  const coldStart=!data;
  inflight=(async()=>{
   // Mostrar cifras verificadas conforme regresen las tablas rápidas. La
   // consulta del estado modular puede tardar más de un segundo: no bloquear
   // los pacientes, domicilios y otras métricas ya confirmadas por Supabase.
   const partial={},pending=keys.map(key=>Promise.resolve(calls[key]).then(value=>{
    if(coldStart&&stamp===seq&&ws===verifiedWorkspace&&actor===auth()?.key){
     partial[key]=value;
     if(!partialTimer){
      partialTimer=setTimeout(()=>{
       partialTimer=0;
       if(!finalized&&stamp===seq&&ws===verifiedWorkspace&&actor===auth()?.key){
        data=core.calculate(partial);
        paintKpis();paintDetails();
       }
      },110);
     }
    }
    return value;
   }));
   let partialTimer=0,finalized=false;
   const results=await Promise.allSettled(pending);
   finalized=true;
   if(partialTimer){clearTimeout(partialTimer);partialTimer=0;}
   if(stamp!==seq||ws!==verifiedWorkspace||actor!==auth()?.key)return false;
   const values={},issues=[];
   for(let i=0;i<results.length;i++){
    if(results[i].status==='fulfilled')values[keys[i]]=results[i].value;
    else {values[keys[i]]=null;issues.push(keys[i]);}
   }
   if(issues.length===keys.length)throw new Error('Ninguna tabla pudo verificarse. Revisa conexión y permisos.');
   data=core.calculate(values);lastFetch=Date.now();paint();
   const time=new Intl.DateTimeFormat('es-PA',{timeZone:'America/Panama',hour:'2-digit',minute:'2-digit'}).format(new Date());
   setStatus(issues.length?
    'Última lectura · '+time+'. Algunos indicadores no pudieron verificarse; «—» no significa cero.'
    :'Datos reales de Supabase · '+time+'. Se reconcilian tablas y estado modular compartido sin duplicar ni modificar registros.');
   return true;
  })().catch(error=>{
   if(stamp===seq){lastError=error?.message||'Error de lectura';paint();setStatus('Error de sincronización del panel: '+lastError+'. No se sustituyeron las cifras por datos locales.');}
   return false;
  }).finally(()=>{if(btn)btn.disabled=false;inflight=null;if(refreshAfterInflight){refreshAfterInflight=false;schedule(false);}});
  return inflight;
 }
 function schedule(force=false){
  if(timer)clearTimeout(timer);
  timer=setTimeout(()=>{timer=0;if(onHome())void refresh(force);},force?900:120);
 }
 function install(){
  if(installed)return;installed=true;
  ensurePanel();
  const old=window.refreshDashboard;
  if(typeof old==='function'){
   window.refreshDashboard=function(){const result=old.apply(this,arguments);if(onHome()){paint();schedule();}return result;};
  }
  const kpis=$('operationalKpis');
  if(kpis&&typeof MutationObserver!=='undefined'){
   const observer=new MutationObserver(()=>{if(onHome()&&data)paintKpis();});
   observer.observe(kpis,{childList:true,subtree:true});
  }
  window.addEventListener('flebo:auth-changed',()=>{seq++;data=null;verifiedActor='';lastFetch=0;paint();schedule();});
  window.addEventListener('flebo:home-history-changed',()=>schedule());
  window.addEventListener('flebo:cloud-save-confirmed',()=>schedule());
  window.addEventListener('flebo:cloud-sync-ready',()=>schedule());
  window.addEventListener('flebo:local-state-saved',()=>schedule());
  window.addEventListener('focus',()=>schedule());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  setInterval(()=>{if(onHome()&&!document.hidden)void refresh();},45000);
  schedule(true);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
 window.FleboLiveDashboard={refresh,metrics:()=>{const d=currentData(),g=auth()?.grants;if(!d||!g)return null;return g.processing?d:{...d,samples:null,processed:null,definitive:null,waiting:null,underway:null,temporary:null,clinicalStatuses:null};}};
})();
