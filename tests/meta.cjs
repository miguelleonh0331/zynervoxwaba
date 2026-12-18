const test=require('node:test'),assert=require('node:assert/strict'),{connect}=require('../src/features/empresas/meta');
process.env.ZYNER_PUBLIC_ORIGIN='https://panel.example.org';
function setup(){
 const req={params:{id:'3'},user:{id:5},body:{phone:'123456',waba:'234567',secret:'a'.repeat(32),token:'z'.repeat(48)}};
 const f={posts:[],writes:[],dest:'https://old.example.org/webhook',active:false};
 const db={prepare:sql=>({get:async()=>sql.includes('FROM empresas WHERE')?{id:3}:sql.includes('SELECT *')?f.line:null,run:async(...a)=>f.writes.push(a)}),transaction:async fn=>fn(db)};
 const ctx={config:{BASE:'/panel'},db,empresaAudit:async()=>{},encryptSecret:v=>({enc:'encrypted',iv:'iv',tag:'tag',hint:'hint'})};
 async function send(u,opt){
  assert.equal(u.origin,'https://graph.facebook.com');assert(!u.href.includes(req.body.token));
  const key=u.pathname.split('/').pop();
  let j;
  if(opt.method==='POST'){
   f.posts.push(key);assert.equal(f.writes.length,2);
   if(key==='subscribed_apps') f.active=true;
   else if(!f.ignore) f.dest=JSON.parse(opt.body).webhook_configuration.override_callback_uri;
   j={success:true};
  }else if(key==='phone_numbers') j={data:[{id:f.mismatch?'000000':'123456'}]};
  else if(key==='app') j={id:'12345'};
  else if(key==='subscribed_apps') j={data:f.active?[{whatsapp_business_api_data:{id:'12345'}}]:[]};
  else j={status:'CONNECTED',webhook_configuration:{phone_number:f.dest}};
  return {ok:true,json:async()=>j};
 }
 f.run=()=>connect(ctx,req,send);
 f.preview=async()=>{const p=await f.run();req.body.confirm=p.stamp;assert.equal(p.from,'old.example.org');assert.equal(f.posts.length+f.writes.length,0)};
 return f;
}
test('vista previa y activación en orden',async()=>{const f=setup();await f.preview();assert.equal((await f.run()).ok,true);assert.deepEqual(f.posts,['subscribed_apps','123456']);assert.equal(f.dest,'https://panel.example.org/panel/webhook/meta');assert(!JSON.stringify(f.writes).includes('zzzzz'))});
test('respeta suscripción previa',async()=>{const f=setup();f.active=true;await f.preview();await f.run();assert.deepEqual(f.posts,['123456'])});
test('WABA equivocada',async()=>{const f=setup();f.mismatch=true;await assert.rejects(f.run(),/pertenezca/)});
test('línea de otra empresa',async()=>{const f=setup();f.line={empresa_id:8};await assert.rejects(f.run(),/Conflicto/)});
test('destino cambiado',async()=>{const f=setup();await f.preview();f.dest='https://otro.example.org';await assert.rejects(f.run(),/estado cambió/);assert.equal(f.posts.length,0)});
test('Meta no confirma cambio',async()=>{const f=setup();await f.preview();f.ignore=true;await assert.rejects(f.run(),/pendiente de confirmación/)});

