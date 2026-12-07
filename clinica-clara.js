/* Presentación Clínica Clara. Solo llama a rutas y acciones existentes. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls||'';if(text)n.textContent=text;return n;};
 const allowed=(mod)=>window.FleboAuth?.accessVerified===true&&window.FleboAuth?.membership?.active===true&&typeof window.fleboCan==='function'&&window.fleboCan(mod,'view');
 function panamaToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
 function button(text,fn,primary=false){const b=make('button','cc-button'+(primary?' cc-primary':''),text);b.type='button';b.addEventListener('click',fn);return b;}
 let previousTodayKey='';
 function today(){
  const host=$('ccToday');
  if(!host||!$('view-home')?.classList.contains('active')||!allowed('domicilios')){if(host){host.hidden=true;host.querySelector('.cc-today-list')?.replaceChildren();}previousTodayKey='';return;}
  host.hidden=false;
  const list=host.querySelector('.cc-today-list'),p=host.querySelector('p');
  const summary=window.FleboHomeTodaySummary?.();
  const a=window.FleboAuth;
  const scope=String(a.user?.id)+'|'+String(a.membership?.workspace_id);
  const rows=summary?.rows||[];
  const key=JSON.stringify([scope,summary?.verified===true,rows]);
  if(key===previousTodayKey)return;
  previousTodayKey=key;
  p.textContent=summary?.verified?((summary.total||0)+' domicilio(s) activo(s) de hoy'):'La agenda se está actualizando.';
  list.replaceChildren(...rows.map(r=>{
   const row=make('div','cc-today-row'), copy=make('span','cc-today-copy');
   copy.append(make('strong','',r.time+' · '+r.name),make('small','',r.status));
   row.append(copy,button('Seguimiento',()=>{if(allowed('domicilios')){window.navigate('domicilios');void window.hvSelect?.(r.id);}},false));
   return row;
  }));
 }
 function mountToday(){
  const home=$('view-home'),root=home?.querySelector('.hp-dashboard-flow')||home;
  if(!root)return;
  let panel=$('ccToday');
  if(!panel){
  panel=make('section','cc-today');panel.id='ccToday';panel.hidden=true;
  panel.append(make('h2','','Hoy'),make('p','','La agenda se está actualizando.'),make('div','cc-today-list'),button('Abrir agenda de hoy',()=>{
   if(!allowed('domicilios'))return;
   window.navigate('domicilios');
   const date=$('hvFilterDate');if(date){date.value=panamaToday();date.dispatchEvent(new Event('input',{bubbles:true}));}
  },true));
  }
  if(panel.parentElement===root)return;
  const indicators=$('ccIndicators'),heading=root.querySelector('.hp-home-heading');
  if(indicators?.parentElement===root)indicators.before(panel);
  else if(heading?.parentElement===root)heading.after(panel);
  else root.prepend(panel);
 }
 function mountDateButtons(){
  const date=$('hvFilterDate'),list=$('hvRows');
  if(!date||!list||$('ccDates'))return;
  const n=make('div','cc-agenda-scope');n.id='ccDates';n.setAttribute('aria-label','Atajos de fechas');
  function sync(){for(const b of n.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.today==='1'?date.value===panamaToday():!date.value));}
  const select=day=>{date.value=day;date.dispatchEvent(new Event('input',{bubbles:true}));sync();};
  const first=button('Hoy',()=>select(panamaToday()));first.dataset.today='1';
  n.append(first,button('Todas las fechas',()=>select('')));
  list.before(n);date.addEventListener('input',sync);date.addEventListener('change',sync);sync();
 }
 function mountSettingsSearch(){
  const home=$('srSettingsHome'),cards=home?.querySelector('.sr-settings-cards');if(!cards||$('ccSettingsSearch'))return;
  const host=make('div','field cc-settings-search'),label=make('label','','Buscar en Configuración'),input=make('input','');
  input.id='ccSettingsSearch';input.type='search';input.placeholder='Ej. notificaciones, catálogo o respaldo';label.htmlFor=input.id;
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  input.addEventListener('input',()=>{const q=normalize(input.value.trim());for(const item of cards.children){const mismatch=!!q&&!normalize(item.textContent||'').includes(q);item.classList.toggle('cc-not-match',mismatch);if(mismatch)item.style.setProperty('display','none','important');else item.style.removeProperty('display');}});
  host.append(label,input);cards.before(host);
 }
 function mount(){mountToday();mountDateButtons();mountSettingsSearch();today();}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
 window.addEventListener('flebo:domicilios-mounted',mount);
 window.addEventListener('flebo:home-history-changed',()=>{mountToday();today();});
 window.addEventListener('flebo:auth-changed',mount);
 window.addEventListener('flebo:cloud-sync-ready',mount);
 const navigate=window.navigate;
 if(typeof navigate==='function')window.navigate=function(){const r=navigate.apply(this,arguments);if(arguments[0]==='home')mount();return r;};
})();
