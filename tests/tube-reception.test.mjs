import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const ui=read('tube-reception.js');
const migration=read('supabase/migrations/20261207120000_tube_reception_trace.sql');
test('Escaneo pide confirmación explícita y no persiste datos clínicos en el navegador',()=>{
 assert.match(ui,/btn\('Confirmar recepción',\(\)=>act\(ui,'receive'/);
 assert.match(ui,/act\(ui,'lookup',\{code\}/);
 assert.match(ui,/key===authKey\(\)/);
 assert.match(ui,/getTracks\(\)\.forEach\(t=>t\.stop\(\)\)/);
 assert.doesNotMatch(ui,/localStorage|indexedDB|console\./);
});
test('Compatibilidad de etiquetas nativas y preservación de QR de cédula',()=>{
 const activity=read('native/android/FleboQrCameraActivity.java');
 assert.match(read('native/android/FleboIdScannerPlugin.java'),/scanTube\(PluginCall call\)/);
 assert.match(activity,/if \(tubeMode\) \{[\s\S]+FORMAT_CODE_128/);
 assert.match(activity,/else \{\s+scanOptions\.setBarcodeFormats\(Barcode\.FORMAT_QR_CODE\)/);
 assert.match(ui,/navigator\.mediaDevices\?\.getUserMedia/);
});
test('Recepción valida rol, sede lógica, estado, alcance de asignación e idempotencia',()=>{
 assert.match(migration,/auth\.uid\(\)/);
 assert.match(migration,/is_current_home_visit_assignee\(w,v,auth\.uid\(\),array\['accepted'\]/);
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/if tube\.received_at is not null/);
 assert.match(migration,/received_count=sample\.container_count/);
 assert.match(migration,/and t\.status='collected'/);
 assert.match(migration,/revoke all .* from public,anon,authenticated/);
});
