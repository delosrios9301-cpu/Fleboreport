import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const picker=html.slice(html.indexOf('function normalizeJourneyPatientTestSearch(value){'),
 html.indexOf('function renderJourneyPatients(){',html.indexOf('function normalizeJourneyPatientTestSearch(value){')));
test('Jornada limita DOM, permite ver todas las coincidencias y reinicia al refinar la búsqueda',()=>{
 const catalog=Array.from({length:1500},(_,i)=>({id:'t'+i,name:'Prueba '+i}));
 const host={innerHTML:'',insertAdjacentHTML(_,s){this.innerHTML+=s;},querySelectorAll:()=>[]};
 const elems={journeyPatientTestChoices:host,journeyTestPicker:{hidden:true},journeyPatientTestSearch:{value:'prueba'}};
 const ctx=vm.createContext({$:id=>elems[id],state:{catalog},readJourneyDraft:()=>({selectedTestIds:[]}),esc:String,vesselSvg:()=>'<svg/>'});
 vm.runInContext(picker+'\nrenderJourneyPatientChoices()',ctx);
 const count=()=>[...host.innerHTML.matchAll(/type="checkbox"/g)].length;
 assert.equal(count(),32);
 assert.match(host.innerHTML,/32 de 1500/);
 vm.runInContext('showMoreJourneyTests()',ctx);
 assert.equal(count(),64);
 vm.runInContext("filterJourneyPatientTests('prueba 1499')",ctx);
 assert.equal(count(),1);
 assert.match(host.innerHTML,/Prueba 1499/);
 catalog[1499].name='Prueba corregida';
 vm.runInContext("filterJourneyPatientTests('corregida')",ctx);
 assert.equal(count(),1,'La caché no oculta una ficha modificada sin sustituir el objeto.');
 vm.runInContext("filterJourneyPatientTests('prueba')",ctx);
 assert.equal(count(),32);
});
test('Inicio tolera el indicador opcional y solo pinta expedientes al abrir Pacientes',()=>{
 assert.doesNotMatch(html,/\$\('todayChip'\)\.textContent/);
 assert.match(html,/const today=\$\('todayChip'\);if\(today\)/);
 assert.match(html,/if\(\$\('view-patients'\)\?\.classList\.contains\('active'\)\)renderPatients\(\)/);
});

test('Domicilios pagina resultados sin tocar selecciones y no dibuja el buscador cerrado',()=>{
 const source=readFileSync(new URL('../domicilios.js',import.meta.url),'utf8');
 const picker=source.slice(source.indexOf('const HOME_TEST_PAGE='),source.indexOf('function toggleTest('));
 const catalog=Array.from({length:1500},(_,i)=>({id:'t'+i,name:'Prueba '+i,code:'PX'+i}));
 const selection=['t1499'];
 const host={innerHTML:''},selected={innerHTML:''},input={value:'prueba',setAttribute(){}};
 const dropdown={hidden:false,more:null,querySelector(){return this.more},append(more){this.more=more;more.remove=()=>{this.more=null;}}};
 const elems={hvTestsChoices:host,hvTestsSelected:selected,hvTestsDropdown:dropdown,hvTestsSearch:input};
 const ctx=vm.createContext({$:id=>elems[id],catalog:()=>catalog,selectionForPicker:()=>selection,esc:String,
 document:{createElement:()=>({dataset:{},addEventListener(_,fn){this.click=fn;}})}});
 vm.runInContext(picker+"\ndrawTestPicker('hvTests','prueba',true)",ctx);
 const count=()=>[...host.innerHTML.matchAll(/data-add-test/g)].length;
 assert.equal(count(),32);
 dropdown.more.click();
 assert.equal(count(),64);
 vm.runInContext("drawTestPicker('hvTests','PX1499',true)",ctx);
 assert.equal(count(),1);
 assert.match(selected.innerHTML,/Prueba 1499/);
 assert.equal(dropdown.more,null);
 vm.runInContext("drawTestPicker('hvTests','prueba',false)",ctx);
 assert.equal(count(),0);
 assert.equal(dropdown.hidden,true);
 assert.deepEqual(selection,['t1499']);
});
test('La apertura de Agenda no adelanta la consulta grande de Historial',()=>{
 const source=readFileSync(new URL('../domicilios.js',import.meta.url),'utf8');
 const connect=source.slice(source.indexOf('async function connectCloud(){'),source.indexOf('function enhanceHistoryRecoveryPanel'));
 assert.match(connect,/if\(activeTab==='history'\)void refreshHomeVisitHistory\(\)/);
 assert.match(source,/function setTab\(tab\)[^\n]+if\(tab==='history'\)void refreshHomeVisitHistory\(\)/);
});
