import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.slice(html.indexOf('const CATALOG_VESSEL_SHAPES='),html.indexOf('function updateCompanyPreview(){'));
const choices=html.slice(html.indexOf('function catalogVesselChoices('),html.indexOf('function refreshCatalogVesselOptions('));
const normalizer=html.match(/function normalizeCatalogSearch\(text\)\{[^\n]+\}/)[0];
const {specimenVesselShape,vesselSvg,catalogVesselChoices}=vm.runInNewContext(
 normalizer+'\n'+script+'\n'+choices+';({specimenVesselShape,vesselSvg,catalogVesselChoices})',{esc:String}
);

test('Nombres en español producen nueve siluetas distinguibles sin definir colores clínicos',()=>{
 const cases={'Microtubo graduado':'tube','Frasco estéril':'jar','Botella de 24 horas':'bottle','Vaso recolector':'cup',
  'Hisopo estéril':'swab','Bolsa recolectora':'bag','Lámina portaobjetos':'slide','Placa de Petri':'plate','Criovial':'vial'};
 const icons=Object.entries(cases).map(([vessel,shape])=>{
  const data={vessel,color:'#e63946'};
  assert.equal(specimenVesselShape(data),shape);
  const svg=vesselSvg(data);
  assert.doesNotMatch(svg,/#e63946/i);
  return svg.replace(/aria-label="[^"]+"/,'');
 });
 assert.equal(new Set(icons).size,Object.keys(cases).length);
});
test('Elección explícita prevalece sin volver a interpretar datos heredados como manuales',()=>{
 assert.equal(specimenVesselShape({vessel:'Frasco para Hisopo',shape:'tube'}),'jar');
 assert.equal(specimenVesselShape({vessel:'Frasco para Hisopo',shape:'tube',vesselShapeManual:true}),'tube');
 assert.equal(specimenVesselShape({vessel:'Recipiente tipo bolsa'}),'bag');
 assert.equal(specimenVesselShape({vessel:'Tubo para hisopo'}),'tube');
 assert.equal(specimenVesselShape({vessel:'Dispositivo XYZ',shape:'constructor',vesselShapeManual:true}),'generic');
 assert.match(vesselSvg({vessel:'Dispositivo XYZ'}),/forma por confirmar/);
 assert.equal(specimenVesselShape({vessel:'',shape:'tube',vesselShapeManual:true}),'');
});
test('Menú reutiliza los nombres y las formas del catálogo sin colores, duplicados ni cambios al original',()=>{
 const rows=[{vessel:'Frásco estéril',colorName:'Rojo'},{vessel:' frasco   estéril ',active:false},
  {vessel:'Frasco estéril',shape:'bottle',vesselShapeManual:true},
  {vessel:'Bolsa recolectora',active:false},{vessel:'  '}];
 const before=JSON.stringify(rows),found=Array.from(catalogVesselChoices(rows));
 assert.deepEqual(found.map(x=>x.shape),['bag','bottle','jar']);
 assert.ok(found.every(x=>!('colorName' in x)));
 assert.equal(JSON.stringify(rows),before);
});
