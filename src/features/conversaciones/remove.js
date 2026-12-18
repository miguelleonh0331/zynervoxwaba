'use strict';
function register(ctx){
 const {api,db,requireAdmin,resolveEmpresaId,io}=ctx;
 const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
 api.delete('/contacts/:id',requireAdmin,async(req,res)=>{
  const id=Number(req.params.id),company=Number(resolveEmpresaId(req));
  if(!company||!Number.isSafeInteger(id)||id<1||!req.is('application/json')||req.body?.confirm!==id||!Number.isSafeInteger(req.body.last))
   return res.status(400).json({error:'Falta confirmar el contacto.'});
  try{
   await db.transaction(async tx=>{
    const get=(q,...a)=>tx.prepare(q).get(...a),run=(q,...a)=>tx.prepare(q).run(...a);
    const c=await get("SELECT c.id FROM contacts c JOIN `lines` l ON l.id=c.line_id WHERE c.id=? AND l.empresa_id=? FOR UPDATE",id,company);
    if(!c)fail(404,'El contacto ya no está disponible.');
    const m=await get('SELECT id FROM messages WHERE contact_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE',id);
    if(Number(m?.id||0)!==req.body.last)fail(409,'Hay cambios en la conversación. Revísala antes de eliminarla.');
    if(await get("SELECT id FROM inv_reservas WHERE empresa_id=? AND contact_id=? AND estado='pendiente' LIMIT 1 FOR UPDATE",company,id))
     fail(409,'Hay una reserva pendiente. Confirma su pago o cancélala en Inventario antes de eliminar el contacto.');
    await run('UPDATE inv_reservas SET contact_id=NULL,message_id=NULL WHERE empresa_id=? AND contact_id=?',company,id);
    // Cascades remove messages, notes, tasks, opportunities and AI history.
    const result=await run('DELETE FROM contacts WHERE id=? AND line_id IN (SELECT id FROM `lines` WHERE empresa_id=?)',id,company);
    if(result.changes!==1)fail(409,'No se pudo eliminar el contacto.');
   });
   res.json({ok:true});
  }catch(e){return res.status(e.status||500).json({error:e.status?e.message:'No se pudo eliminar el contacto.'})}
  io.to('empresa:'+company).emit('contacts:refresh');
 });
}
module.exports={register};
