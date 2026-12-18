'use strict';
const defaults={new:'Nuevos',interested:'Interesado',scheduled:'Agendado',no_reply:'No responde',lost:'No interesado',quote:'Cotizado',hold:'Pendiente de pago',sale:'Venta realizada',cancel_sale:'Venta cancelada'};
const protectedKeys=['hold','quote','lost','sale','cancel_sale'];
async function list(db,company){
 const rows=await db.prepare("SELECT code,name FROM commercial_inboxes WHERE empresa_id=? ORDER BY id").all(company);
 const labels={...defaults};
 for(const r of rows)labels[r.code]=r.name;
 return Object.entries(labels).map(([code,name])=>({code,name,custom:!Object.hasOwn(defaults,code)}));
}
function register(ctx){
 const {db,api,requireAdmin,requireUser,canAccess,resolveEmpresaId,io}=ctx;
 const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
 function route(method,path,guard,fn){
  api[method](path,guard,async(req,res)=>{
   const id=Number(resolveEmpresaId(req));
   if(!id)return res.status(400).json({error:'Selecciona una empresa.'});
   try{
    const cid=Number(req.params.id);
    const result=await db.transaction(async tx=>fn(tx,id,req,cid));
    res.json(result);
    if(cid)await ctx.emitContactRefresh(cid,{inbox:result.code}).catch(()=>{});
    else io.to('empresa:'+id).emit('classifications:refresh');
   }catch(e){if(!res.headersSent)res.status(e.status||500).json({error:e.status?e.message:'No se pudo actualizar la bandeja.'})}
  });
 }
 for(const method of ['post','patch','delete']){
  route(method,method==='post'?'/inboxes':'/inboxes/:code',requireAdmin,async(tx,id,req)=>{
   await tx.prepare('SELECT id FROM empresas WHERE id=? FOR UPDATE').get(id);
   const items=await list(tx,id);
   const code=method==='post'?'box_'+require('node:crypto').randomBytes(8).toString('hex'):req.params.code;
   const item=items.find(x=>x.code===code);
   if(method!=='post'&&!item)fail(404,'Bandeja inexistente.');
   if(method==='delete'){
    if(!item.custom)fail(400,'Esta bandeja está vinculada al sistema.');
    await tx.prepare('DELETE FROM commercial_inboxes WHERE empresa_id=? AND code=?').run(id,code);
   }else{
    const name=String(req.body?.name||'').trim().replace(/\s+/g,' ');
    if(!name||name.length>40)fail(400,'Indica un nombre de hasta 40 caracteres.');
    if(['todos','todas',...items.filter(x=>x.code!==code).map(x=>x.name.toLowerCase())].includes(name.toLowerCase()))fail(409,'Ese nombre ya está en uso.');
    await tx.prepare('INSERT INTO commercial_inboxes(empresa_id,code,name) VALUES(?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name)').run(id,code,name);
   }
   return {code};
  });
 }
 route('patch','/contacts/:id/inbox',requireUser,async(tx,id,req,cid)=>{
  const code=req.body?.code;
  const c=await tx.prepare("SELECT c.id,c.owner_user_id,l.empresa_id FROM contacts c JOIN `lines` l ON l.id=c.line_id WHERE c.id=? AND l.empresa_id=? FOR UPDATE").get(cid,id);
  if(!c||!canAccess(req.user,c,id))fail(403,'Sin acceso al contacto.');
  if(protectedKeys.includes(code)||!(await list(tx,id)).some(x=>x.code===code))fail(400,'Usa la gestión comercial correspondiente.');
  const current=await tx.prepare("SELECT inbox FROM commercial_current WHERE contact_id=? AND empresa_id=?").get(cid,id);
  if(current.inbox==='hold')fail(409,'Confirma el pago o cancela la reserva pendiente antes de mover el contacto.');
  if(req.body.previous!==current.inbox)fail(409,'La bandeja cambió. Actualiza y vuelve a intentarlo.');
  await tx.prepare("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'inbox',?,?,'{}')").run(id,cid,req.user.id,current.inbox,code);
  return {code};
 });
}
module.exports={register,list};
