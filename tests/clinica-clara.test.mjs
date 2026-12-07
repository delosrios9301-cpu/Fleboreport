import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compactScreenStyles} from '../scripts/compact-screen-styles.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Ajustes Push vuelve a compilar y solo consulta el diagnóstico de administrador',()=>{
 const s=read('notification-settings.js');
 assert.doesNotThrow(()=>new vm.Script(s));
 assert.match(s,/a\.membership\.role!=='admin'/);
 assert.match(s,/if\(admin&&\$\('settings-notifications-admin'\)&&!/);
});
test('El nuevo Inicio no pide el tablero pesado hasta mostrar indicadores',()=>{
 const d=read('dashboard-live-cloud.js'),clara=read('clinica-clara.js');
 assert.match(d,/if\(!\$\('ccIndicators'\)\?\.open\|\|/);
 assert.match(d,/indicator\.addEventListener\('toggle'/);
 assert.match(clara,/window\.FleboHomeTodaySummary/);
 assert.match(clara,/accessVerified===true/);
});
test('Paquetes CSS solo combinan hojas consecutivas y no cruzan scripts o impresión',async()=>{
 const link=n=>'<link rel="stylesheet" href="./'+n+'.css" media="screen">';
 const source=link('a')+'\n'+link('b')+'\n'+link('c')+'\n<script src="x"></script>\n'+link('d');
 const r=await compactScreenStyles(source,async f=>'.'+f.slice(0,1)+'{}',async x=>x);
 assert.equal(r.bundles.length,1);
 assert.equal(r.bundles[0].css,'.a{}\n.b{}\n.c{}');
 assert.match(r.html,/screen-\w+\.css.*\n<script src="x"><\/script>\n.*\/d\.css/);
 const skipped=await compactScreenStyles(link('a')+link('b')+link('c'),async f=>f==='b.css'?'@import "local.css";':'.x{}',async x=>x);
 assert.equal(skipped.bundles.length,0);
});
test('Recursos Clara se incluyen en shell PWA y la etiqueta de borrador de muestras se conserva',()=>{
 assert.match(read('service-worker.js'),/clinica-clara\.css\?v=1/);
 assert.match(read('index.html'),/clinica-clara\.js\?v=1/);
 assert.match(read('domicilios.js'),/register_home_visit_samples/);
});
