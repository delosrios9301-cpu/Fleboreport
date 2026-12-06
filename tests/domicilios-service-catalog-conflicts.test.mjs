import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../domicilios.js', import.meta.url), 'utf8');
const begin = source.indexOf('function serviceFields(');
const end = source.indexOf('// La importación desde Catálogo', begin);
const uniqueError = { code: '23505', message: 'duplicate key value violates unique constraint "services_workspace_code_or_name_uidx"' };
const w = 'workspace-ficticio';
const uuid = n => '12345678-1234-4234-8234-' + String(n).padStart(12, '0');
const row = (n, props) => ({ id:uuid(n), workspace_id:w, catalog_source_id:null, code:null, name:'Prueba', fields:{}, active:true, ...props });

function harness({ existing=[], local=[], beforeWrite=()=>null, role='admin' }={}) {
  const rows = structuredClone(existing), notices=[], writes=[];
  let id=100;
  function key(r) {
    // Same constraints as the test migration: SQL btrim + lower + ASCII regex.
    const c=String(r.code??'').replace(/^ +| +$/g,'');
    const n=String(r.name??'').replace(/^ +| +$/g,'');
    return !n ? null : (c?'code:':'name:')+(c||n).toLowerCase().replace(/[^a-z0-9]/g,'');
  }
  const client={from(table){
    assert.equal(table,'services');
    let mode='read', values, conditions=[];
    const query={
      select(){return query;},order(){return query;},
      eq(field,value){conditions.push(r=>r[field]===value);return query;},
      is(field,value){return query.eq(field,value);},
      insert(x){mode='insert';values=x;return query;},
      update(x){mode='update';values=x;return query;},
      async maybeSingle(){
        const found=rows.find(r=>conditions.every(c=>c(r)));
        if(mode==='read')return {data:found?structuredClone(found):null};
        writes.push([mode,structuredClone(values)]);
        const forced=beforeWrite(mode,values,rows);
        if(forced)return {error:forced};
        if(mode==='update'&&!found)return {data:null};
        const record={...found,...values};
        if(rows.some(r=>r.id!==record.id&&r.workspace_id===record.workspace_id&&key(r)!==null&&key(r)===key(record)))return {error:uniqueError};
        if(mode==='update')Object.assign(found,values);else rows.push(record);
        return {data:structuredClone(record)};
      },
      read(){return structuredClone(rows.filter(r=>conditions.every(c=>c(r))));}
    };
    return query;
  }};
  const ctx=vm.createContext({
    cloud:{client,workspaceId:w,role}, localCatalog:()=>local,
    fetchAllPages:async q=>q.read(), crypto:{randomUUID:()=>uuid(id++)},
    asUuid:s=>/^[\da-f-]{36}$/.test(s), $:()=>null,
    cloudNotice:(s,d)=>notices.push([s,d]), console:{error(){}},
    catalogLoading:false,catalogRefreshPending:false,remoteCatalog:[],
  });
  vm.runInContext(source.slice(begin,end),ctx);
  return {ctx,rows,notices,writes,run:()=>ctx.loadServiceCatalog(), visible:()=>Array.from(ctx.remoteCatalog,x=>x.id)};
}

test('códigos y nombres ya ocupados no bloquean el selector ni cambian los UUID existentes',async()=>{
  const existing=[
    row(1,{code:' CBC-01 ',name:'Hemograma registrado',catalog_source_id:'otro-origen',price:14}),
    row(2,{name:'Prueba sin-código',catalog_source_id:'otra-sin-codigo'}),
    row(3,{code:'OLD',name:'Prueba archivada',active:false}),
    row(4,{workspace_id:'otro-espacio',code:'NEW',name:'Otra prueba'}),
  ];
  const h=harness({existing,local:[
    {id:'duplicado-por-codigo',code:'cbc01',name:'Nombre diferente'},
    {id:'duplicado-por-nombre',name:'  prueba sin código  '},
    {id:'no-reactivar',code:'old',name:'Otra descripción'},
    {id:'nuevo',code:'NEW',name:'Prueba nueva del espacio'},
  ]});
  assert.equal(await h.run(),false); // Import is partial, but the catalog was loaded.
  assert.deepEqual(h.notices,[]);
  assert.deepEqual(h.visible(),[uuid(1),uuid(2),uuid(100)]);
  assert.deepEqual(h.rows.slice(0,4),existing);
  assert.deepEqual(h.writes.map(([mode])=>mode),['insert']);
  assert.equal(await h.run(),false);
  assert.equal(h.writes.length,1);
});

test('colisión simultánea al insertar: se lee la fila ganadora y se sincronizan las demás',async()=>{
  const h=harness({local:[{id:'nuevo',code:'CBC 01',name:'Nombre de otro dispositivo'},{id:'adicional',code:'EE',name:'Electrolitos'}],beforeWrite(mode,values,rows){
    if(values.catalog_source_id!=='nuevo')return null;
    rows.push(row(1,{code:'CBC-01',name:'Nombre canónico',catalog_source_id:'otra-sesion'}));
    return uniqueError;
  }});
  assert.equal(await h.run(),false);
  assert.deepEqual(h.notices,[]);
  assert.deepEqual(h.visible(),[uuid(1),uuid(101)]);
  assert.equal(h.rows[0].catalog_source_id,'otra-sesion');
});

test('colisión al cambiar código desde una fila vinculada no cancela otras actualizaciones',async()=>{
  const h=harness({existing:[
    row(1,{code:'ANTES',catalog_source_id:'uno'}),
    row(2,{code:'LIBRE',catalog_source_id:'otro'}),
  ],local:[
    {id:'uno',code:'Después',name:'Primera prueba'},
    {id:'otro',code:'LIBRE',name:'Otra actualizada'},
  ],beforeWrite(mode,values,rows){
    if(values.catalog_source_id!=='uno')return null;
    rows.push(row(3,{code:'Después',name:'Ganadora'}));
    return uniqueError;
  }});
  assert.equal(await h.run(),false);
  assert.deepEqual(h.visible(),[uuid(1),uuid(2),uuid(3)]);
  assert.equal(h.rows[0].code,'ANTES');
  assert.equal(h.rows[1].name,'Otra actualizada');
  assert.deepEqual(h.notices,[]);
});

test('un operador usa el catálogo central sin ejecutar escrituras',async()=>{
  const h=harness({role:'technician',existing:[row(1,{code:'03'}),row(2,{code:'04',active:false})],local:[{id:'pendiente',name:'No publicar'}]});
  assert.equal(await h.run(),true);
  assert.deepEqual(h.visible(),[uuid(1)]);
  assert.deepEqual(h.writes,[]);
});

test('las restricciones no relacionadas con el índice y la seguridad se siguen reportando',async()=>{
  for(const error of [{code:'23505',message:'otro índice'}, {code:'42501',message:'Acceso denegado'}]){
    const h=harness({local:[{id:'nuevo',code:'X',name:'Nueva'}],beforeWrite:()=>error});
    assert.equal(await h.run(),false);
    assert.equal(h.notices.length,1);
    assert.match(h.notices[0][0],/No se pudo cargar/);
  }
});
