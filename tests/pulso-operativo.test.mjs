import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const page=read('index.html'),worker=read('service-worker.js'),css=read('pulso-operativo.css');
test('Pulso se aplica después de Clínica Clara y empaqueta los recursos versionados',()=>{
 assert.ok(page.indexOf('pulso-operativo.css?v=2')>page.indexOf('clinica-clara.css?v=1'));
 for(const f of ['pulso-operativo.css','clinical-modern-workspace.js','clinical-reference-panels.js','domicilios.js']){
  const asset=page.match(new RegExp('["]\\./'+f.replace('.','\\.')+'\\?[^"]*(?:pulso=1|v=2)"'))?.[0].slice(1,-1);
  assert.ok(asset,f);assert.ok(worker.includes(asset),asset);
 }
 assert.match(worker,/shell-v346-20261207-pulso-indigo/);
});
const lum=hex=>hex.match(/\w\w/g).map(s=>parseInt(s,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 .reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*v,0);
test('Los colores clave de Pulso permiten contraste de texto AA',()=>{
 const token=name=>css.match(new RegExp('--pulso-'+name+':#([0-9a-f]+);','i'))?.[1];
 for(const [ink,bg] of [['ffffff',token('nav')],['ffffff',token('violet')],[token('ink'),'ffffff'],
  [token('muted'),token('base')],[token('violet'),token('violet-light')],
  ['244f82','e3edfb'],['2d4b85','e6edfc'],['7a4108','f8e9cd'],['902d36','f8e2e5']]){
  assert.ok(ink&&bg,'La paleta CSS debe definir ambos tonos');
  const l=[lum(ink),lum(bg)].sort((a,b)=>b-a);
  assert.ok((l[0]+.05)/(l[1]+.05)>=4.5,ink+' / '+bg);
 }
});
test('La ficha de procesamiento usa el mismo contenido, limpia al cambiar módulo y no se imprime',()=>{
 const s=read('clinical-reference-panels.js');
 assert.match(s,/wideDetail\.matches&&pane&&get\('view-clinical-processing'\)\?\.classList\.contains\('active'\)/);
 assert.match(s,/classList\.contains\('active'\)\)clearProcessDetail\(\)/);
 assert.match(s,/modal\.setAttribute\('aria-modal','true'\)/);
 assert.match(css,/@media print\{[^\n]*\.pulso-process-detail\{display:none!important/);
});
test('Registrar muestras distingue copia local de rechazo y conserva el contrato atómico',()=>{
 const s=read('domicilios.js');
 assert.match(s,/setAttribute\('role','status'\)/);
 assert.match(s,/reportSync\('pending','Guardado en este dispositivo · Pendiente de sincronizar'\)/);
 assert.match(s,/error\?\.code==='40001'/);
 assert.match(s,/await window\.FleboHomeSampleDraft\.save[\s\S]+await sendHomeSampleDraft[\s\S]+await window\.FleboHomeSampleDraft\.remove/);
});

test('El cambio de marca solo tiñe el logotipo; no transforma colores de recipientes',()=>{
 const filters=css.split('\n').filter(line=>/\bfilter\s*:/.test(line));
 assert.equal(filters.filter(line=>line.includes('hue-rotate(')).length,1);
 assert.match(filters.find(line=>line.includes('hue-rotate(')),/\.talcsys-wordmark\{/);
 assert.match(css,/--talcsys-action:var\(--pulso-violet\)/);
 assert.match(css,/--talcsys-header:var\(--pulso-nav\)/);
});
