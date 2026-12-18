'use strict';
function register(ctx){
 const {api,db,requireUser,requireAdmin,resolveEmpresaId,canAccess,io}=ctx;
 const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
 function route(method,path,guard,fn){
  api[method](path,guard,async(req,res)=>{
   try{
    const id=Number(resolveEmpresaId(req));
    if(!id)fail(400,'Selecciona una empresa.');
    const data=await fn(id,req);
    res.json(data);
   }catch(e){res.status(e.status||500).json({error:e.status?e.message:'No se pudo actualizar la clasificación.'})}
  });
 }
 route('get','/classifications',requireUser,async id=>{
  const list=q=>db.prepare(q).all(id);
  const [folders,tags,lines]=await Promise.all([
   list('SELECT id,name,color FROM folders WHERE empresa_id=? ORDER BY name,id'),
   list('SELECT id,name,color FROM tags WHERE empresa_id=? ORDER BY name,id'),
   list('SELECT id,name,color,active FROM `lines` WHERE empresa_id=? AND active=1 ORDER BY id')
  ]);
  return {folders,tags,lines,inboxes:await require('./inboxes').list(db,id)};
 });
 for(const method of ['post','patch','delete']){
  route(method,method==='post'?'/folders':'/folders/:id',requireAdmin,async(id,req)=>{
   const fid=Number(req.params.id),name=String(req.body?.name||'').trim().replace(/\s+/g,' '),color=req.body?.color||'#087f72';
   const result=await db.transaction(async tx=>{
    const one=(q,...a)=>tx.prepare(q).get(...a),run=(q,...a)=>tx.prepare(q).run(...a);
    await one('SELECT id FROM empresas WHERE id=? FOR UPDATE',id);
    if(method!=='post'&&(!fid||!await one('SELECT id FROM folders WHERE id=? AND empresa_id=? FOR UPDATE',fid,id)))fail(404,'Carpeta no disponible.');
    if(method==='delete'){
     await run('UPDATE contacts c JOIN `lines` l ON l.id=c.line_id SET c.folder_id=NULL WHERE c.folder_id=? AND l.empresa_id=?',fid,id);
     await run('DELETE FROM folders WHERE id=? AND empresa_id=?',fid,id);
     return {ok:true};
    }
    if(!name||name.length>50||!/^#[0-9a-f]{6}$/i.test(color))fail(400,'Revisa el nombre y el color.');
    if(await one('SELECT id FROM folders WHERE empresa_id=? AND name=? AND id<>?',id,name,method==='post'?0:fid))fail(409,'Ya hay una carpeta con ese nombre.');
    if(method==='post')return {id:(await run('INSERT INTO folders(empresa_id,name,color) VALUES(?,?,?)',id,name,color)).lastInsertRowid,name,color};
    await run('UPDATE folders SET name=?,color=? WHERE id=? AND empresa_id=?',name,color,fid,id);
    return {id:fid,name,color};
   });
   io?.to('empresa:'+id).emit('classifications:refresh');
   return result;
  });
 }
 route('patch','/contacts/:id/folder',requireUser,async(id,req)=>{
  const cid=Number(req.params.id),v=req.body?.folder_id,fid=v===null?null:Number(v);
  if(!cid||fid!==null&&(!Number.isSafeInteger(fid)||fid<1))fail(400,'Carpeta inválida.');
  const result=await db.transaction(async tx=>{
   const f=fid&&await tx.prepare('SELECT id,name,color FROM folders WHERE empresa_id=? AND id=? FOR UPDATE').get(id,fid);
   if(fid&&!f)fail(404,'Carpeta no disponible.');
   const c=await tx.prepare('SELECT c.id,c.owner_user_id,c.folder_id,l.empresa_id FROM contacts c JOIN `lines` l ON l.id=c.line_id WHERE c.id=? AND l.empresa_id=? FOR UPDATE').get(cid,id);
   if(!c||!canAccess(req.user,c,id))fail(403,'Solo puedes mover contactos a los que tienes acceso.');
   if(c.folder_id!=fid){
    await tx.prepare('UPDATE contacts SET folder_id=? WHERE id=?').run(fid,cid);
    await tx.prepare("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'folder',?,?,?)").run(id,cid,req.user.id,String(c.folder_id||''),String(fid||''),f?.name||'Sin clasificar');
   }
   return {folder_id:fid,folder_name:f?.name||null,folder_color:f?.color||null};
  });
  await ctx.emitContactRefresh(cid,result).catch(()=>{});
  return result;
 });
}
module.exports={register};
