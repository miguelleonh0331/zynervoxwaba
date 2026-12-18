'use strict';
const booking=require('./booking');
async function minutes(db,id){
 return Number((await db.prepare('SELECT minutos FROM inv_plazos WHERE empresa_id=?').get(id))?.minutos||1440);
}
async function schedule(tx,id,rid){
 await tx.prepare("UPDATE inv_reservas SET vence_utc=DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? MINUTE) WHERE empresa_id=? AND id=? AND estado='pendiente'").run(await minutes(tx,id),id,rid);
}
async function release(db,id,rid,actor,expired=false){
 return db.transaction(async tx=>{
  const r=await tx.prepare("SELECT *,vence_utc<=UTC_TIMESTAMP() vencida FROM inv_reservas WHERE empresa_id=? AND id=? FOR UPDATE").get(id,rid);
  if(!r||expired&&(!r.vencida||r.estado!=='pendiente')||r.estado==='cancelada')return;
  await booking.change(tx,id,rid,'cancelada');
  if(expired)await tx.prepare('UPDATE inv_reservas SET vencida=1 WHERE id=? AND empresa_id=?').run(rid,id);
  if(r.contact_id){
   const m=await tx.prepare('SELECT MAX(id) mid FROM messages WHERE contact_id=?').get(r.contact_id);
   if(m.mid){
    await tx.prepare("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'workflow',?,?,?)").run(id,r.contact_id,actor||null,String(r.estado==='pendiente'?m.mid:r.message_id),expired?'expired':'cancel_sale',JSON.stringify({reserva:rid}));
   }
  }
  return r.contact_id;
 });
}
async function sweep(db){
 const rows=await db.prepare("SELECT empresa_id,id FROM inv_reservas WHERE estado='pendiente' AND vence_utc<=UTC_TIMESTAMP() ORDER BY vence_utc LIMIT 100").all();
 for(const r of rows)await release(db,r.empresa_id,r.id,null,true);
}
function register(ctx){
 const {api,db,requireSupervisor,resolveEmpresaId}=ctx;
 api.get('/inventario-plazo',requireSupervisor,async(req,res)=>{
  try{res.json({minutes:await minutes(db,resolveEmpresaId(req))})}catch{res.sendStatus(500)}
 });
 api.post('/inventario-plazo',requireSupervisor,async(req,res)=>{
  const n=Number(req.body?.minutes),id=resolveEmpresaId(req);
  if(!id||!Number.isInteger(n)||n<1||n>43200)return res.status(400).json({error:'Indica entre 1 y 43200 minutos.'});
  try{await db.prepare('INSERT INTO inv_plazos(empresa_id,minutos) VALUES(?,?) ON DUPLICATE KEY UPDATE minutos=VALUES(minutos)').run(id,n);res.json({ok:true})}catch{res.sendStatus(500)}
 });
 if(!ctx.emitContactRefresh)return;
 let running=false;
 const tick=async()=>{if(running)return;running=true;try{await sweep(db)}catch(e){console.error('Vencimientos',e.code)}finally{running=false}};
 setInterval(tick,30000).unref();tick();
}
module.exports={schedule,release,sweep,register,minutes};
