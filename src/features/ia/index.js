'use strict';
const {answer,endpoint,defaults,models}=require('./provider');
const {transfer}=require('./travel');
const {agent,peruDay}=require('./agent');
const {randomUUID}=require('node:crypto');
const handoff=/\b(humano|persona real|asesor|agente|operador|ejecutivo|representante)\b/i;
const stop=/^(stop|baja|cancelar|no me escribas|no mas mensajes|no más mensajes)[.! ]*$/i;
const errors={access:'Toma la conversación antes de gestionar la venta.',expired:'El plazo venció. Actualiza antes de volver a reservar.',hold:'Hay una reserva pendiente. Confirma su pago o cancélala primero.',capacity:'Salida inactiva, vencida o sin cupos suficientes.',duplicate:'Esta conversación ya registra una venta.',stale:'Cambió la conversación. Vuelve a revisar la venta.',empty:'Esta conversación no tiene mensajes.',contact:'Este contacto no admite ventas.',demo:'El paquete es de simulación.',stage:'Falta configurar la etapa de venta ganada.',validation:'Revisa el paquete y el importe final.','DeepSeek 401':'Clave de DeepSeek inválida.','DeepSeek 402':'Saldo insuficiente en DeepSeek.',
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
  const tickets=require('./cases').cases(ctx,settings);

  route('post','/sale',(id,b,user)=>tickets.manual(id,b,user.id,user));
  ctx.payHold=async(id,r,user)=>{
    const preview=await tickets.manual(id,{contact:r.contact_id},user.id,user);
    return tickets.manual(id,{contact:r.contact_id,mid:preview.mid,demo:preview.demo,confirmed:true,pending:r.id,sid:r.salida_id,pax:r.pasajeros,name:r.nombre,point:r.punto_id,amount:r.importe_final},user.id,user);
  };
  route('post','/retry',async(id,b)=>{
    await run("UPDATE zyner_ai_cases SET attempts=0,state='pending',retry_at=NOW() WHERE empresa_id=? AND id=? AND state IN ('failed','waiting','unknown')",id,Number(b.ticket));
    await tickets.flush(id);return {ok:true};
  });
  async function offers(id,demo=false,day){
    const rows=await all(`SELECT p.id,IF(p.interno=1,1,0) demo,d.nombre,d.descripcion,d.duracion,p.nombre paquete,p.precio precioReferencial,
            (SELECT GROUP_CONCAT(DISTINCT h.etiqueta,' ',h.hora_salida SEPARATOR ', ') FROM inv_paquete_horarios ph JOIN inv_horarios h ON h.id=ph.horario_id AND h.empresa_id=d.empresa_id WHERE ph.paquete_id=p.id AND h.activo=1) horarios,
            (SELECT GROUP_CONCAT(DISTINCT r.nombre SEPARATOR ', ') FROM inv_paquete_puntos pp JOIN inv_puntos_recojo r ON r.id=pp.punto_id AND r.empresa_id=d.empresa_id WHERE pp.paquete_id=p.id AND r.activo=1) puntos,
            DATE_FORMAT(s.fecha,'%Y-%m-%d') fecha,h.etiqueta horario,s.cupos_total-s.cupos_tomados cupos
            FROM inv_destinos d JOIN inv_paquetes p ON p.destino_id=d.id AND p.empresa_id=d.empresa_id
            JOIN inv_salidas s ON s.paquete_id=p.id AND s.empresa_id=p.empresa_id
            LEFT JOIN inv_horarios h ON h.id=s.horario_id AND h.empresa_id=s.empresa_id
            WHERE d.empresa_id=? AND s.fecha>? AND s.fecha<=LAST_DAY(?) AND s.cupos_total>s.cupos_tomados
            AND ((d.activo=1 AND p.activo=1 AND s.activo=1 AND p.interno=0 AND s.carga_crm IS NULL)
              OR (?=1 AND p.interno=1 AND s.fecha BETWEEN '2026-12-01' AND '2026-12-31'))
            ORDER BY s.fecha,d.orden,d.id,p.orden,s.id`,id,day,day,Number(demo));
    const byId=new Map();
    for(const {fecha,horario,cupos,...o} of rows){
      if(!byId.has(o.id))byId.set(o.id,{...o,salidas:[]});
      byId.get(o.id).salidas.push({paquete_id:o.id,fecha,horario,cupos:Number(cupos)});
    }
    return [...byId.values()];
  }
  function keyOf(cfg){return cfg.box && crypto.decryptSecret(JSON.parse(cfg.box))}
  async function respond(id,input){
    const {cfg}=input;
    if(cfg.inventory&&cfg.catalog&&!cfg.offers.length)return {reply:'No quedan salidas con cupos desde mañana hasta fin de mes. ¿Quieres que te comunique con un asesor?',details:input.details||{},handoff:false,tools:['consultar_calendario']};
    if(!cfg.inventory||!cfg.catalog||cfg.agent===false)return answer(input);
    const departures=async(pid,date)=>cfg.offers.find(o=>Number(o.id)===pid)?.salidas.filter(s=>!date||s.fecha===date)||[];
    const calendar=async()=>cfg.offers.flatMap(o=>o.salidas);
    const trace=[];
    try{
      const result=await agent({...input,departures,calendar,trace:name=>trace.push(name)});
      if(result.sale&&cfg.offers.some(o=>o.demo&&o.paquete===result.details.Paquete)){
        return {reply:'Simulación completada. La cotización de prueba fue aceptada. No se generó una reserva ni una venta real. ¿Qué otro destino quieres probar?',details:{Nombre:result.details.Nombre},handoff:false,tools:trace};
      }
      return {...result,tools:trace};
    }catch(err){
      console.warn('[IA] Agente',/^(DeepSeek \d+|limit|format|config)$/.test(err.message)?err.message:err.name,trace.join(','));
      const result=await answer(input,async()=>{throw err});
      if(result.sale)throw err;
      return {...result,tools:trace,fallback:true};
    }
  }
  function route(method,path,fn) {
    api[method]('/ia'+path,path==='/sale'?ctx.requireUser:requireAdmin,async(req,res)=>{
      res.set('Cache-Control','no-store');
      const id=resolveEmpresaId(req);
      if(!id)return res.status(400).json({error:'Seleccione la empresa.'});
      if(method==='post'&&(!process.env.ZYNER_PUBLIC_ORIGIN||req.get('origin')!==process.env.ZYNER_PUBLIC_ORIGIN||!req.is('application/json')))return res.sendStatus(403);
      try {
        if(!await get("SELECT id FROM empresas WHERE id=? AND estado='activa'",id))return res.sendStatus(403);
        if(method==='post'&&busy.has(id))return res.status(409).json({error:'Espere a que termine la operación anterior.'});
        if(method==='post')busy.add(id);
        try { res.json(await fn(id,req.body||{},req.user)) }
        finally { if(method==='post')busy.delete(id) }
      } catch(e) {res.status(400).json({error:errors[e.message]||'No se completó la operación. Revise la clave, el modelo y los datos.'})}
    });
  }
  route('get','',async id=>{
    const {box,version,verified,since,...cfg}=await settings(id);
    const pending=await all("SELECT s.contact_id,s.reason,s.details,c.name FROM zyner_ai_sessions s JOIN contacts c ON c.id=s.contact_id JOIN `lines` l ON l.id=c.line_id AND l.empresa_id=s.empresa_id WHERE s.empresa_id=? AND s.paused=1 ORDER BY s.updated_at DESC LIMIT 100",id);
    const cases=await all("SELECT id,contact_id,summary,kind,state,resolved_at FROM zyner_ai_cases WHERE empresa_id=? ORDER BY id DESC LIMIT 100",id);
    return {cfg,hasKey:!!box,verified:!!verified,available:await linesFor(id),pending,cases};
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
    return save(id,{model:b.model,lines:b.lines,prompt:b.prompt,fields:b.fields,knowledge:b.knowledge,catalog:b.catalog===true,notify:old.notify,demoContact:old.demoContact,inventory:old.inventory===true,agent:b.agent!==false,box,enabled:false,verified:false});
  });
  route('post','/test',async(id,b)=>{
    const cfg=await settings(id);
    if(typeof b.text!=='string'||!b.text.trim()||b.text.length>1200)throw Error('text');
    const day=peruDay();
    const result=await respond(id,{day,cfg:cfg.catalog && cfg.inventory ? {...cfg,offers:await offers(id,true,day)} : cfg,key:keyOf(cfg),text:b.text});
    if(result.fallback)throw Error('provider');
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
    if(cfg.notify && String(contact.phone)===cfg.notify){
      await tickets.wake(id);return;
    }
    if(contact.status==='closed'&&!stop.test(body.trim())){
      await db.transaction(async tx=>{
        const reopen=await tx.prepare("UPDATE contacts SET status='open',owner_user_id=NULL,assigned_at=NULL,assigned_by_user_id=NULL WHERE id=? AND line_id=? AND status='closed' AND NOT EXISTS(SELECT 1 FROM broadcast_optouts WHERE empresa_id=? AND phone=?) AND NOT EXISTS(SELECT 1 FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=? AND reason LIKE 'Solicitó%')").run(cid,line.id,id,contact.phone,id,cid);
        if(reopen.changes)await tx.prepare("UPDATE zyner_ai_sessions SET paused=0,reason='' WHERE empresa_id=? AND contact_id=?").run(id,cid);
      });
    }
    const eligible=()=>get("SELECT c.id,c.phone FROM contacts c JOIN `lines` l ON l.id=c.line_id JOIN empresas e ON e.id=l.empresa_id WHERE c.id=? AND l.id=? AND e.id=? AND e.estado='activa' AND l.active=1 AND c.status='open' AND c.owner_user_id IS NULL AND NOT EXISTS(SELECT 1 FROM broadcast_optouts o WHERE o.empresa_id=e.id AND o.phone=c.phone) AND (SELECT MAX(id) FROM messages WHERE contact_id=c.id)=?",cid,line.id,id,mid);
    const session=await get('SELECT details,paused FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=?',id,cid);
    if(session?.paused||!await eligible())return;
    const details=JSON.parse(session?.details||'{}');
    if(stop.test(body.trim()))return record(id,cid,details,'Solicitó atención humana o pausa');
    let stage='Revisar ventana de WhatsApp';
    try{
      await ctx.assertSendable(contact);
      stage='Revisar historial';
      const rows=await all("SELECT direction,body,user_id,TIMESTAMPDIFF(SECOND,created_at,UTC_TIMESTAMP()) AS age FROM messages WHERE contact_id=? AND id<? AND type='text' ORDER BY id DESC LIMIT 16",cid,mid);
      const recent=[];
      while(rows[0]?.direction==='in' && rows[0].age>=0 && rows[0].age<=60 && recent.length<5){
        recent.unshift(rows.shift().body);
      }
      if(recent.length&&!body.startsWith('[archivo:')&&contact.status!=='closed')body=[...new Set([...recent,body])].join(' ').slice(-2000);
      const history=rows.reverse().map(x=>({role:x.direction==='in'?'user':'assistant',content:String(x.body).slice(0,1500)}));
      stage='Revisar respuesta de IA o catálogo';
      let result;
      try{
        if((handoff.test(body)&&(!cfg.inventory||cfg.agent===false||/^(?:quiero |necesito |hablar con |quiero hablar con )?(?:un )?(?:asesor|agente|humano|operador)$/i.test(body.trim())))||body.startsWith('[archivo:')) result=transfer(details,body.startsWith('[archivo:')?'Necesito ayuda para revisar el archivo.':'Claro.');
        else {
        if(cfg.catalog && cfg.inventory){
          stage='Revisar inventario de viajes';
          cfg.offers=await offers(id,Number(cfg.demoContact)===Number(cid),peruDay(timestampMs));
          stage='Revisar respuesta de IA o catálogo';
        }
        result=await respond(id,{day:peruDay(timestampMs),cfg,key:keyOf(cfg),history,details,text:body.slice(0,2000)});
        if(result.handoff&&!result.sale)result=transfer(result.details,'No tengo suficiente información para confirmarlo.');
        }
      }catch(err){
        const reason=errors[err.message]||stage;
        result=transfer(details,'No pude verificar esa información en este momento.');
        const code=/^(DeepSeek \d{3}|format|length|config|catalog)$/.test(err.message)?err.message:err.name;
        console.warn('[IA]',reason,code);
      }
      stage='Revisar estado de sesión';
      const now=await settings(id);
      if(!now.enabled||cfg.version!==now.version||!await eligible())return;
      if(await get('SELECT 1 FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=? AND paused=1',id,cid))return;
      stage='Revisar ventana de WhatsApp';
      await ctx.assertSendable(contact);
      stage='Revisar envío a Meta';
      const meta=await ctx.sendMeta({line,payload:{messaging_product:'whatsapp',to:contact.phone,type:'text',text:{body:result.reply}}});
      const wa=meta.messages?.[0]?.id;
      if(!wa)throw Error('delivery');
      stage='Revisar registro tras envío';
      await run("INSERT INTO messages (contact_id,direction,type,body,wa_message_id,status,is_auto_response) VALUES (?,'out','text',?,?,'sent',1)",cid,result.reply,wa);
      if(result.handoff){
        stage='Revisar registro en CRM';
        const kind=result.sale?'Venta pendiente':'Duda';
        await db.transaction(async tx=>{
          await tickets.create({id,cid,mid,details:result.details,body,kind},tx);
          await tx.prepare('INSERT INTO zyner_ai_sessions (empresa_id,contact_id,details,paused,reason) VALUES (?,?,?,1,?) ON DUPLICATE KEY UPDATE details=VALUES(details),paused=1,reason=VALUES(reason)').run(id,cid,JSON.stringify(result.details),kind);
        });
        await ctx.emitContactRefresh(cid,{aiPaused:true});
        await tickets.flush(id).catch(()=>console.warn('[IA] aviso pendiente'));
      }else await record(id,cid,result.details,'');
      ctx.io.to('empresa:'+id+':admins').emit('message:new',{contact_id:cid,message:{direction:'out'}});
    }catch(e){
      console.warn('[IA]',stage,e.code||e.name);
      const reason=errors[e.message]||stage;
      await db.transaction(tx=>tickets.create({id,cid,mid,details,body:reason+' · '+body,kind:'Duda técnica'},tx));
      await tickets.flush(id);
    }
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
