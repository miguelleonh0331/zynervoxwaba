const test=require('node:test');
const assert=require('node:assert/strict');
const {answer,defaults,endpoint}=require('../src/features/ia/provider');
const {register}=require('../src/features/ia');
const ok=data=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(data)}}]})});
test('simulación: contexto acotado y extracción de campos autorizados',async()=>{
 const r=await answer({cfg:defaults,key:'demo',history:Array(12).fill({role:'user',content:'hola'}),text:'viaje'},async(url,o)=>{
  assert.equal(url,endpoint);assert.equal(JSON.parse(o.body).messages.length,10);
  return ok({respuesta:'Hola',derivar:true,datos:{Destino:'Lima',extra:'x'}});
 });
 assert.equal(r.handoff,true);assert.deepEqual(Object.keys(r.details),['Destino']);
});
test('catálogo sin credenciales y fallo seguro',async()=>{
 await assert.rejects(answer({cfg:{...defaults,catalog:true},key:'demo',text:'Hola'},async(url,o)=>{
  assert.equal(o.headers,undefined);return {ok:false};
 }),/catalog/);
});
test('el proveedor no puede filtrar su respuesta de error',async()=>{
 await assert.rejects(answer({cfg:defaults,key:'demo',text:'Hola'},async()=>({ok:false,status:401})),/^Error: DeepSeek 401$/);
});
function fixture(){
 const state={enabled:true,assigned:false,posts:0,events:[],calls:0};
 const db={prepare:sql=>({
  get:async()=>{
   if(sql.includes('ai_settings'))return {enabled:state.enabled,provider:'deepseek',api_key_enc:'{}',system_prompt:JSON.stringify({...defaults,lines:[8],since:1,version:'v'})};
   if(sql.includes('owner_user_id'))return state.assigned?null:{id:5};
   if(sql.includes('SELECT details'))return state.paused?{paused:1}:null;
  },all:async()=>[],run:async(...params)=>{state.events.push(params)}
 })};
 const ctx={api:{post(){},get(){}},db,crypto:{decryptSecret:()=> 'demo'},io:{to:()=>({emit(){}})},emitContactRefresh:async()=>{},assertSendable:async()=>{},
 sendMeta:async()=>{state.posts++;return {messages:[{id:'sample'}]}}};
 register(ctx);
 state.run=(body='Hola',id=8)=>ctx.queueAI({line:{id,empresa_id:2},contact:{id:5,phone:'demo'},mid:7,body,timestampMs:Date.now()});
 return state;
}
test('bot apagado, otra línea, asignación y pausa impiden el envío',async()=>{
 const f=fixture();f.enabled=false;await f.run();f.enabled=true;await f.run('Hola',9);
 f.assigned=true;await f.run();f.assigned=false;f.paused=true;await f.run();
 assert.equal(f.events.length,0);assert.equal(f.posts,0);
});
test('solicitar asesor deriva sin llamada a DeepSeek',async()=>{
 const f=fixture();await f.run('Quiero un asesor');assert.equal(f.posts,0);assert.match(f.events[0][4],/humana/);
});
test('se comprueba de nuevo la asignación antes de enviar',async t=>{
 const f=fixture();
 t.mock.method(global,'fetch',async()=>{f.assigned=true;return ok({respuesta:'Hola',derivar:false})});
 await f.run();assert.equal(f.posts,0);
});
test('una respuesta y pausa al derivar',async t=>{
 const f=fixture();
 t.mock.method(global,'fetch',async()=>ok({respuesta:'Un asesor te atenderá',derivar:true}));
 await f.run();assert.equal(f.posts,1);assert.equal(f.events[1][3],1);
});
