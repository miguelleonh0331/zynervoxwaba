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

 const admin=()=>{};
 let handler;
 require('../../src/features/conversaciones/remove').register({db,resolveEmpresaId:r=>r.company,requireAdmin:admin,io:{to:()=>({emit(){}})},api:{delete(path,guard,fn){assert.equal(guard,admin);handler=fn}}});
 async function call(status,body,company=1){
  const res={code:200,status(n){this.code=n;return this},json(x){this.data=x}};
  await handler({company,params:{id:cid},is:()=>true,body},res);
  assert.equal(res.code,status,JSON.stringify(res.data));
 }
 const mid=(await sql("INSERT INTO messages(contact_id,direction,type,body,created_at) VALUES(?,'in','text','test',UTC_TIMESTAMP())",[cid])).insertId;
 const ok={confirm:cid,last:mid};
 await call(400,{});await call(404,ok,2);await call(409,{confirm:cid,last:0});
 await sql("INSERT INTO inv_reservas(empresa_id,contact_id,salida_id,estado) VALUES(1,?,1,'pendiente')",[cid]);
 await call(409,ok);
 assert.equal((await sql('SELECT COUNT(*) n FROM contacts'))[0].n,1);
 await sql("UPDATE inv_reservas SET estado='confirmada'");
 await call(200,ok);
 assert.equal((await sql('SELECT COUNT(*) n FROM contacts'))[0].n,0);
 assert.equal((await sql("SELECT COUNT(*) n FROM inv_reservas WHERE estado='confirmada' AND contact_id IS NULL"))[0].n,1);
 await call(404,ok);
 console.log('OK admin, tenant, stale, pending, delete, preserve reservation');
 }finally{conn.destroy();await pool.end()}
}
smoke().catch(e=>{console.error(e.message);process.exitCode=1});
