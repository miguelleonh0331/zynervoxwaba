'use strict';
// Manual integration test. Only connection-local temporary tables are written.
const assert=require('node:assert/strict');
const pool=require('mysql2/promise').createPool({socketPath:process.env.TEST_SOCKET,user:'root',database:'zynerwaba'});
if(!process.env.TEST_SOCKET)throw Error('Indica TEST_SOCKET para MariaDB de laboratorio');
async function smoke(){
 const conn=await pool.getConnection();
 try{
 const sql=async(q,a=[])=>(await conn.execute(q,a))[0];
 const db={prepare:q=>({get:async(...a)=>(await sql(q,a))[0],all:(...a)=>sql(q,a),run:async(...a)=>{const r=await sql(q,a);return {changes:r.affectedRows,lastInsertRowid:r.insertId}}}),transaction:async f=>{await conn.beginTransaction();try{const r=await f(db);await conn.commit();return r}catch(e){await conn.rollback();throw e}}};
 for(const t of ['folders','inv_plazos','conversation_events','inv_reservas','contacts','messages','zyner_ai_sessions','zyner_ai_cases','tasks','opportunities','crm_stages','broadcast_optouts','ai_settings','inv_salidas']){
  const ddl=(await conn.query('SHOW CREATE TABLE '+t))[0][0]['Create Table'];
  const temp=ddl.replace(/^CREATE TABLE/,'CREATE TEMPORARY TABLE').split('\n').filter(l=>!l.trim().startsWith('CONSTRAINT ')).join('\n').replace(/,\n\)/g,'\n)');
  assert.ok(temp.startsWith('CREATE TEMPORARY TABLE'));
  await conn.query(temp);
 }

 const cid=(await sql("INSERT INTO contacts(line_id,phone,wa_id,owner_user_id) VALUES(1,'00000000001','00000000001',7)")).insertId;
 const routes={},api={};
 for(const meth of ['get','post','patch','delete'])api[meth]=(path,guard,fn)=>routes[meth+path]=fn;
 require('../../src/features/conversaciones/folders').register({db,api,resolveEmpresaId:()=>1,canAccess:(u,c)=>u.id===c.owner_user_id,emitContactRefresh:async()=>{}});
 async function call(path,body={},id=cid,user=7,expected=200){
  const res={code:200,status(n){this.code=n;return this},json(x){this.data=x}};
  await routes[path]({params:{id},body,user:{id:user}},res);
  assert.equal(res.code,expected,JSON.stringify(res.data));return res.data;
 }
 const a=await call('post/folders',{name:'Grupo A'});
 const b=await call('post/folders',{name:'Grupo B'});
 const external=(await sql("INSERT INTO folders(empresa_id,name) VALUES(2,'Fuera')")).insertId;
 assert.equal((await call('get/classifications')).folders.length,2);
 const move='patch/contacts/:id/folder';
 await call(move,{folder_id:a.id},cid,9,403);
 await call(move,{folder_id:external},cid,7,404);
 for(const folder_id of [a.id,b.id,null,b.id]){
  await call(move,{folder_id});
  assert.equal((await sql('SELECT folder_id FROM contacts WHERE id=?',[cid]))[0].folder_id,folder_id);
 }
 await call('patch/folders/:id',{name:'Actualizado'},b.id);
 await call('delete/folders/:id',{},b.id);
 assert.equal((await sql('SELECT folder_id FROM contacts WHERE id=?',[cid]))[0].folder_id,null);
 console.log('OK carpetas, movimientos, permisos, edición y borrado sin perder contactos');
 }finally{conn.destroy();await pool.end()}
}
smoke().catch(e=>{console.error(e.message);process.exitCode=1});
