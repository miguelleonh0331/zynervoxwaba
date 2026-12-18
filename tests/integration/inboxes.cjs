const assert=require('node:assert/strict');
async function run(){
 const c=await require('mysql2/promise').createConnection({database:'zyner_inbox_test_8421',socketPath:process.env.TEST_SOCKET,user:'root'});
 try{
 const sql=async(q,a=[])=>(await c.execute(q,a))[0];
 const db={prepare:q=>({get:async(...a)=>(await sql(q,a))[0],all:(...a)=>sql(q,a),run:(...a)=>sql(q,a)}),transaction:async f=>{await c.beginTransaction();try{const r=await f(db);await c.commit();return r}catch(e){await c.rollback();throw e}}};
 await sql("INSERT INTO empresas(id,nombre,slug) VALUES(1,'Test','test')");
 await sql("INSERT INTO `lines`(id,empresa_id,name,phone_number_id) VALUES(1,1,'test','test')");
 await sql("INSERT INTO contacts(id,line_id,wa_id,phone) VALUES(1,1,'test','00000000001')");
 await sql("INSERT INTO messages(contact_id,direction,type,body,created_at) VALUES(1,'in','text','test',UTC_TIMESTAMP())");
 const api={},routes={};
 for(const m of ['post','patch','delete'])api[m]=(path,guard,fn)=>routes[m+path]=fn;
 const mod=require('../../src/features/conversaciones/inboxes');
 mod.register({api,db,resolveEmpresaId:()=>1,canAccess:u=>u.access,emitContactRefresh:async()=>{},io:{to:()=>({emit(){}})}});
 async function call(method,body,params={},expected=200,access=true){
  const res={code:200,status(n){this.code=n;return this},json(x){this.data=x}};
  await routes[method]({params,body,user:{id:null,access}},res);
  assert.equal(res.code,expected,JSON.stringify(res.data));return res.data;
 }
 const current=async()=> (await sql('SELECT inbox FROM commercial_current WHERE contact_id=1'))[0].inbox;
 const move=async(code,n=200,ok=true)=>call('patch/contacts/:id/inbox',{code,previous:await current()},{id:1},n,ok);
 assert.equal(await current(),'new');
 await move('interested',403,false);
 await move('sale',400);
 const custom=await call('post/inboxes',{name:'Seguimiento'});
 await call('patch/inboxes/:code',{name:'Grupos'},custom);
 for(const code of ['interested','scheduled','no_reply',custom.code]){
  await move(code);
  assert.deepEqual((await sql('SELECT inbox FROM inv_conversaciones')).map(r=>r.inbox),[code]);
 }
 await call('delete/inboxes/:code',{},custom);
 assert.equal(await current(),'new');
 await sql("INSERT INTO inv_reservas(empresa_id,contact_id,salida_id,estado) VALUES(1,1,1,'pendiente')");
 assert.equal(await current(),'hold');await move('interested',409);
 console.log('OK movimientos, CRM, permisos, bandejas personalizadas y bloqueo de pago');
 }finally{await c.end()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
