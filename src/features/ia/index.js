'use strict';
const {answer,endpoint,defaults,models}=require('./provider');
const {randomUUID}=require('node:crypto');
const handoff=/\b(humano|persona real|asesor|agente|operador|ejecutivo|representante)\b/i;
const stop=/^(stop|baja|cancelar|no me escribas|no mas mensajes|no más mensajes)[.! ]*$/i;
const errors={'DeepSeek 401':'Clave de DeepSeek inválida.','DeepSeek 402':'Saldo insuficiente en DeepSeek.',
  'DeepSeek 429':'DeepSeek alcanzó el límite de solicitudes.',catalog:'No se pudo consultar el catálogo.'};
function register(ctx) {
  const {db,api,requireAdmin,resolveEmpresaId,crypto}=ctx;
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const queues=new Map(), busy=new Set();
  const linesFor=id=>all('SELECT id,name FROM `lines` WHERE empresa_id=? AND active=1',id);
  async function settings(id) {
    const row=await get('SELECT * FROM ai_settings WHERE empresa_id=?',id);
    if(!row)return {...defaults,enabled:false};
    if(row.provider!=='deepseek') throw Error('provider');
    return {...defaults,...JSON.parse(row.system_prompt),enabled:!!row.enabled,box:row.api_key_enc};
  }
  function keyOf(cfg){return cfg.box && crypto.decryptSecret(JSON.parse(cfg.box))}
  function route(method,path,fn) {
    api[method]('/ia'+path,requireAdmin,async(req,res)=>{
      res.set('Cache-Control','no-store');
      const id=resolveEmpresaId(req);
      if(!id)return res.status(400).json({error:'Seleccione la empresa.'});
      if(method==='post'&&(!process.env.ZYNER_PUBLIC_ORIGIN||req.get('origin')!==process.env.ZYNER_PUBLIC_ORIGIN||!req.is('application/json')))return res.sendStatus(403);
      try {
        if(!await get("SELECT id FROM empresas WHERE id=? AND estado='activa'",id))return res.sendStatus(403);
        if(method==='post'&&busy.has(id))return res.status(409).json({error:'Espere a que termine la operación anterior.'});
        if(method==='post')busy.add(id);
        try { res.json(await fn(id,req.body||{})) }
        finally { if(method==='post')busy.delete(id) }
      } catch(e) {res.status(400).json({error:errors[e.message]||'No se completó la operación. Revise la clave, el modelo y los datos.'})}
    });
  }
  route('get','',async id=>{
    const {box,version,verified,since,...cfg}=await settings(id);
    const pending=await all("SELECT s.contact_id,s.reason,s.details,c.name FROM zyner_ai_sessions s JOIN contacts c ON c.id=s.contact_id JOIN `lines` l ON l.id=c.line_id AND l.empresa_id=s.empresa_id WHERE s.empresa_id=? AND s.paused=1 ORDER BY s.updated_at DESC LIMIT 100",id);
    return {cfg,hasKey:!!box,verified:!!verified,available:await linesFor(id),pending};
  });
  async function save(id,cfg) {
    const {box,enabled,...data}=cfg;
    await run("INSERT INTO ai_settings (empresa_id,provider,endpoint,model,api_key_enc,system_prompt,enabled) VALUES (?,'deepseek',?,?,?,?,?) ON DUPLICATE KEY UPDATE model=VALUES(model),api_key_enc=VALUES(api_key_enc),system_prompt=VALUES(system_prompt),enabled=VALUES(enabled)",
      id,endpoint,cfg.model,box||null,JSON.stringify({...data,version:randomUUID()}),enabled?1:0);
    return {ok:true};
  }
  route('post','/config',async(id,b)=>{
    const old=await settings(id);
    const available=(await linesFor(id)).map(x=>Number(x.id));
    if(!models.includes(b.model)||!Array.isArray(b.lines)||!b.lines.every(x=>available.includes(x))||
      typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>3000||typeof b.knowledge!=='string'||b.knowledge.length>12000||
      typeof b.fields!=='string'||b.fields.length>600)throw Error('config');
    let box=old.box;
    if(b.key){
      if(typeof b.key!=='string'||!/^sk-[A-Za-z0-9_-]{16,190}$/.test(b.key))throw Error('key');
      box=JSON.stringify(crypto.encryptSecret(b.key));
    }
    return save(id,{model:b.model,lines:b.lines,prompt:b.prompt,fields:b.fields,knowledge:b.knowledge,catalog:b.catalog===true,box,enabled:false,verified:false});
  });
  route('post','/test',async(id,b)=>{
    const cfg=await settings(id);
    if(typeof b.text!=='string'||!b.text.trim()||b.text.length>1200)throw Error('text');
    const result=await answer({cfg,key:keyOf(cfg),text:b.text});
    await save(id,{...cfg,verified:true});
    return result;
  });
  route('post','/power',async(id,b)=>{
    const cfg=await settings(id);
    if(b.on===true&&(!cfg.verified||!cfg.lines.length||!keyOf(cfg)))throw Error('test');
    return save(id,{...cfg,enabled:b.on===true,since:Date.now()});
  });
  route('post','/remove',async id=>save(id,{...await settings(id),enabled:false,verified:false,box:null}));
  route('post','/resume',async(id,b)=>{
    await run("UPDATE zyner_ai_sessions SET paused=0,reason='' WHERE empresa_id=? AND contact_id=?",id,Number(b.contact));
    return {ok:true};
  });
  async function record(id,cid,details,reason){
    await run('INSERT INTO zyner_ai_sessions (empresa_id,contact_id,details,paused,reason) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE details=VALUES(details),paused=VALUES(paused),reason=VALUES(reason)',id,cid,JSON.stringify(details),reason?1:0,reason);
    await ctx.emitContactRefresh(cid,{aiPaused:!!reason});
  }
  async function processText({line,contact,body,mid,timestampMs}) {
    const id=line.empresa_id, cid=contact.id;
    const cfg=await settings(id);
    if(!cfg.enabled||!cfg.lines.includes(Number(line.id))||!timestampMs||timestampMs<cfg.since)return;
    if(!body.trim()||timestampMs>Date.now()+60000)return;
    const eligible=()=>get("SELECT c.id,c.phone FROM contacts c JOIN `lines` l ON l.id=c.line_id JOIN empresas e ON e.id=l.empresa_id WHERE c.id=? AND l.id=? AND e.id=? AND e.estado='activa' AND l.active=1 AND c.status='open' AND c.owner_user_id IS NULL AND NOT EXISTS(SELECT 1 FROM broadcast_optouts o WHERE o.empresa_id=e.id AND o.phone=c.phone) AND (SELECT MAX(id) FROM messages WHERE contact_id=c.id)=?",cid,line.id,id,mid);
    const session=await get('SELECT details,paused FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=?',id,cid);
    if(session?.paused||!await eligible())return;
    const details=JSON.parse(session?.details||'{}');
    if(handoff.test(body)||stop.test(body.trim()))return record(id,cid,details,'Solicitó atención humana o pausa');
    try{
      await ctx.assertSendable(contact);
      const rows=await all("SELECT direction,body,user_id FROM messages WHERE contact_id=? AND id<? AND type='text' AND created_at>=? ORDER BY id DESC LIMIT 8",cid,mid,new Date(cfg.since).toISOString().slice(0,19).replace('T',' '));
      if(!session && rows.some(x=>x.direction==='out'&&x.user_id))return record(id,cid,details,'Intervino un agente');
      const history=rows.filter(x=>!x.user_id).reverse().map(x=>({role:x.direction==='in'?'user':'assistant',content:String(x.body).slice(0,1500)}));
      const result=await answer({cfg,key:keyOf(cfg),history,details,text:body.slice(0,2000)});
      const now=await settings(id);
      if(!now.enabled||cfg.version!==now.version||!await eligible())return;
      if(await get('SELECT 1 FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=? AND paused=1',id,cid))return;
      await ctx.assertSendable(contact);
      const meta=await ctx.sendMeta({line,payload:{messaging_product:'whatsapp',to:contact.phone,type:'text',text:{body:result.reply}}});
      const wa=meta.messages?.[0]?.id;
      if(!wa)throw Error('delivery');
      await run("INSERT INTO messages (contact_id,direction,type,body,wa_message_id,status,is_auto_response) VALUES (?,'out','text',?,?,'sent',1)",cid,result.reply,wa);
      await record(id,cid,result.details,result.handoff?'Requiere asesor':'');
      ctx.io.to('empresa:'+id+':admins').emit('message:new',{contact_id:cid,message:{direction:'out'}});
    }catch(e){await record(id,cid,details,errors[e.message]||'Revisar ventana, proveedor o envío')}
  }
  ctx.aiActive=async line=>{
    const cfg=await settings(line.empresa_id);
    return cfg.enabled && cfg.lines.includes(Number(line.id));
  };
  ctx.pauseAI=async contact=>{
    const id=contact.empresa_id;
    if(!await ctx.aiActive({empresa_id:id,id:contact.line_id}))return;
    const prev=await get('SELECT details FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=?',id,contact.id);
    await record(id,contact.id,JSON.parse(prev?.details||'{}'),'Intervino un agente');
  };
  ctx.queueAI=input=>{
    const k=input.contact.id;
    const task=(queues.get(k)||Promise.resolve()).then(()=>processText(input)).catch(()=>console.error('[IA] No se completó la atención')).finally(()=>{if(queues.get(k)===task)queues.delete(k)});
    queues.set(k,task);return task;
  };
}
module.exports={register,stop,handoff};
