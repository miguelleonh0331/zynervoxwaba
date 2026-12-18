'use strict';
const {fields,clean}=require('./travel');
const table='zyner_ai_cases';
const detailText=d=>fields.filter(k=>d[k]).map(k=>k+': '+clean(d[k])).join('\n');
function cases(ctx,settings){
 const {db}=ctx;
 const run=(s,...a)=>db.prepare(s).run(...a);
 const all=(s,...a)=>db.prepare(s).all(...a);
 async function commercialStage(tx,id,won){
  const read=()=>tx.prepare('SELECT id FROM crm_stages WHERE empresa_id=? AND is_won=? AND is_lost=0 ORDER BY position,id LIMIT 1').get(id,+won);
  const existing=await read();
  if(existing)return existing;
  const name=won?'Venta ganada':'Por confirmar';
  await tx.prepare('INSERT INTO crm_stages(empresa_id,name,position,is_won,is_lost) VALUES(?,?,?,?,0) ON DUPLICATE KEY UPDATE id=id').run(id,name,won?2:1,+won);
  const stage=await read();
  if(!stage)throw Error('stage');
  return stage;
 }
 async function create({id,cid,mid,details,body,kind},tx=db){
  const one=(s,...a)=>tx.prepare(s).get(...a), write=(s,...a)=>tx.prepare(s).run(...a);
  const c=await one('SELECT c.phone,c.name FROM contacts c JOIN '+ '\x60lines\x60' +' l ON l.id=c.line_id WHERE c.id=? AND l.empresa_id=? FOR UPDATE',cid,id);
  if(!c)throw Error('contact');
  const summary=[kind+' · WhatsApp '+c.phone,detailText(details),'Consulta: '+clean(body).replace(/\b\d{8,}\b/g,'[dato privado]')].filter(Boolean).join('\n');
  const ticket=await write('INSERT INTO zyner_ai_cases (empresa_id,contact_id,message_id,kind,summary) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id',id,cid,mid,kind,summary);
  if(!ticket.lastInsertRowid)return;
  let opp=null;
  if(kind==='Venta pendiente'){
   const title='Solicitud · '+clean(details.Paquete||details.Destino);
   const stage=await commercialStage(tx,id,false);
   await write("INSERT INTO opportunities(empresa_id,contact_id,title,source,next_action,stage_id) VALUES (?,?,?,'WhatsApp IA',?,?) ON DUPLICATE KEY UPDATE archived=0,next_action=VALUES(next_action)",id,cid,title,summary,stage?.id||null);
   opp=(await one('SELECT id FROM opportunities WHERE empresa_id=? AND contact_id=?',id,cid)).id;
  }
  const task=await write("INSERT INTO tasks(empresa_id,contact_id,opportunity_id,title,description,due_at,status) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP,'pending')",id,cid,opp,kind+' · '+clean(details.Destino||c.name||c.phone),summary);
  await write('UPDATE zyner_ai_cases SET task_id=? WHERE id=?',task.lastInsertRowid,ticket.lastInsertRowid);
 }
 async function manual(id,b,actor,user){
  const cid=Number(b.contact);
  if(!Number.isSafeInteger(cid)||!cid)throw Error('contact');
  const cfg=await settings(id);
  const result=await db.transaction(async tx=>{
   const one=(s,...a)=>tx.prepare(s).get(...a), write=(s,...a)=>tx.prepare(s).run(...a);
   const c=await one("SELECT c.id,c.phone,c.status,c.owner_user_id,l.empresa_id FROM contacts c JOIN \x60lines\x60 l ON l.id=c.line_id WHERE c.id=? AND l.empresa_id=? FOR UPDATE",cid,id);
   if(!c||c.phone===cfg.notify)throw Error('contact');
   if(user&&!ctx.canAccess(user,c,id))throw Error('access');
   const mode=b.mode||'sale';
   if(!['sale','quote','hold','lost','cancel_sale'].includes(mode))throw Error('validation');
   const m=await one("SELECT id FROM messages WHERE contact_id=? ORDER BY id DESC LIMIT 1",cid);
   if(!m)throw Error('empty');
   const holds=require('../inventario/holds');
   const rows=await tx.prepare("SELECT r.id,r.nombre,r.salida_id,r.punto_id,r.pasajeros,r.importe_final,r.estado,r.es_prueba,r.vence_utc<=UTC_TIMESTAMP() due,p.nombre paquete,DATE_FORMAT(s.fecha,'%d/%m/%Y') fecha FROM inv_reservas r JOIN inv_salidas s ON s.id=r.salida_id JOIN inv_paquetes p ON p.id=s.paquete_id WHERE r.empresa_id=? AND r.contact_id=? AND r.estado!='cancelada' ORDER BY r.id DESC FOR UPDATE").all(id,cid);
   const held=rows.find(x=>x.estado==='pendiente');
   if(mode==='cancel_sale'){
    if(!b.confirmed)return {rows,mid:m.id};
    const r=rows.find(x=>x.id==b.rid);
    if(!r||b.confirmed!==true||b.mid!=m.id||r.estado!==b.estado)throw Error('stale');
    await require('../inventario/booking').change(tx,id,r.id,'cancelada');

    await write("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'workflow',?,'cancel_sale',?)",id,cid,actor,String(m.id),JSON.stringify({reserva:r.id}));
    await write("UPDATE contacts SET status='closed' WHERE id=?",cid);
    return {ok:true,workflow:'cancel_sale',status:'closed'};
   }
   if(held&&mode!=='sale')throw Error('hold');
   if(held?.due)throw Error('expired');
   if(held&&b.confirmed&&(held.id!=b.pending||held.salida_id!=b.sid||Number(held.importe_final)!==Number(b.amount)))throw Error('stale');
   const prior=await one("SELECT id FROM conversation_events WHERE contact_id=? AND empresa_id=? AND event_type='sale' AND from_value=? LIMIT 1",cid,id,String(m.id));
   if(prior)throw Error('duplicate');
   const session=await one("SELECT details FROM zyner_ai_sessions WHERE empresa_id=? AND contact_id=?",id,cid);
   const d=JSON.parse(session?.details||'{}');
   const demo=Number(cfg.demoContact)===cid;
   if(b.ticket&&!await one("SELECT a.id FROM zyner_ai_cases a JOIN messages m ON m.id=a.message_id AND m.contact_id=a.contact_id WHERE a.id=? AND a.empresa_id=? AND a.contact_id=? AND a.resolved_at IS NULL AND a.kind IN ('Duda','Venta pendiente')",b.ticket,id,cid))throw Error('stale');
   const booking=require('../inventario/booking');
   if(mode==='lost'){
    if(!b.confirmed)return {mid:m.id};
    if(b.confirmed!==true||b.mid!=m.id)throw Error('stale');
    await write("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'workflow',?,'lost','{}')",id,cid,actor,String(m.id));
    await write("UPDATE contacts SET status='closed' WHERE id=?",cid);
    await write("UPDATE opportunities o LEFT JOIN crm_stages g ON g.id=o.stage_id SET o.archived=1,o.next_action=NULL WHERE o.empresa_id=? AND o.contact_id=? AND COALESCE(g.is_won,0)=0",id,cid);
    await write("UPDATE tasks t JOIN zyner_ai_cases a ON a.task_id=t.id SET t.status='completed',t.completed_at=NOW(),a.resolved_at=NOW() WHERE a.empresa_id=? AND a.contact_id=? AND a.resolved_at IS NULL",id,cid);
    return {ok:true,status:'closed',workflow:'lost'};
   }
   if(!b.confirmed)return {held,quote:await one("SELECT JSON_VALUE(detail,'$.importe') amount,JSON_VALUE(detail,'$.sid') sid,JSON_VALUE(detail,'$.Pasajeros') pax FROM conversation_events WHERE empresa_id=? AND contact_id=? AND event_type='workflow' AND to_value='quote' AND CAST(from_value AS UNSIGNED)=? ORDER BY id DESC LIMIT 1",id,cid,m.id),minutes:mode==='hold'?await holds.minutes(tx,id):null,...await booking.options(tx,id,demo,c.phone),point:d['Punto de recojo'],date:d['Fecha de viaje'],demo,mid:m.id,package:d.Paquete||d.Destino||'',passengers:d.Pasajeros||'',name:d.Nombre||''};
   if(b.confirmed!==true||Number(b.mid)!==Number(m.id)||demo!==b.demo)throw Error('stale');
   const amount=Number(b.amount);
   if(!/^\d+(\.\d{1,2})?$/.test(String(b.amount))||amount<=0||amount>10000000)throw Error('validation');
   if(mode!=='quote')await write("UPDATE inv_reservas SET message_id=NULL WHERE empresa_id=? AND contact_id=? AND message_id=? AND estado='cancelada'",id,cid,m.id);
   const sale=await booking.book(tx,id,{hold:mode==='hold',quote:mode==='quote',contact:cid,mid:m.id,telefono:c.phone,demo,amount,nombre:b.name,pasajeros:b.pax,salida_id:b.sid,punto_id:b.point,pending:b.pending,origen:demo?'Simulación':'WhatsApp'});
   const pkg=sale.nombre;
   Object.assign(d,{Paquete:pkg,Destino:sale.destino,Nombre:b.name,Pasajeros:b.pax,'Fecha de viaje':sale.fecha,'Punto de recojo':sale.punto});
   if(mode==='quote'||mode==='hold'){
    const detail={...d,sid:sale.id,importe:amount,reserva:sale.reserva};
    await write("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'workflow',?,?,?)",id,cid,actor,String(m.id),mode,JSON.stringify(detail));
    await write("UPDATE contacts SET status='open' WHERE id=?",cid);
    await write("INSERT INTO zyner_ai_sessions(empresa_id,contact_id,details,paused,reason) VALUES(?,?,?,1,?) ON DUPLICATE KEY UPDATE details=VALUES(details),paused=1,reason=IF(reason LIKE 'Solicitó%',reason,VALUES(reason))",id,cid,JSON.stringify(d),mode==='hold'?'Pago pendiente':'Cotización del asesor');
    return {ok:true,status:'open',workflow:mode};
   }
   if(!demo){
    const stage=await commercialStage(tx,id,true);
    if(!stage)throw Error('stage');
    await write("INSERT INTO opportunities(empresa_id,contact_id,title,stage_id,value,currency,source) VALUES(?,?,?,?,?,'PEN','WhatsApp') ON DUPLICATE KEY UPDATE stage_id=VALUES(stage_id),value=VALUES(value),currency='PEN',title=VALUES(title),next_action=NULL,archived=0",id,cid,'Venta · '+pkg,stage.id,amount);
    await create({id,cid,mid:m.id,kind:'Venta cerrada',body:'Importe confirmado S/ '+amount.toFixed(2),details:d},tx);
   }
   await write("UPDATE tasks t JOIN zyner_ai_cases a ON a.task_id=t.id AND a.empresa_id=t.empresa_id JOIN messages m ON m.id=a.message_id AND m.contact_id=a.contact_id SET t.status='completed',t.completed_at=NOW(),a.resolved_at=NOW() WHERE a.empresa_id=? AND a.contact_id=? AND a.resolved_at IS NULL AND a.kind IN ('Venta pendiente','Duda','Venta cerrada')",id,cid);
   await write("INSERT INTO conversation_events(empresa_id,contact_id,actor_user_id,event_type,from_value,to_value,detail) VALUES(?,?,?,'sale',?,?,?)",id,cid,actor,String(m.id),demo?'simulada':'vendida',JSON.stringify({reserva:sale.reserva,package:pkg,amount,currency:'PEN'}));
   await write("UPDATE contacts SET status='closed' WHERE id=? AND line_id IN (SELECT id FROM \x60lines\x60 WHERE empresa_id=?)",cid,id);
   await write("UPDATE zyner_ai_sessions SET paused=0,reason='',details=? WHERE empresa_id=? AND contact_id=?",JSON.stringify({Nombre:d.Nombre}),id,cid);
   return {ok:true,demo,status:'closed',workflow:'sale'};
  });
  if(result.ok){
   await ctx.emitContactRefresh(cid,{status:result.status,workflow_status:result.workflow}).catch(()=>{});
   if(result.workflow==='sale'&&!result.demo)await flush(id).catch(()=>console.warn('[IA] aviso de venta pendiente'));
  }
  return result;
 }
 async function flush(id){
  const rows=await all("SELECT a.*,c.line_id FROM zyner_ai_cases a JOIN contacts c ON c.id=a.contact_id WHERE a.state IN ('pending','waiting') AND a.retry_at<=NOW() AND (?=0 OR a.empresa_id=?) ORDER BY a.id LIMIT 30",id,id);
  for(const a of rows){
   const cfg=await settings(a.empresa_id);
   if(!cfg.enabled||!cfg.lines.includes(Number(a.line_id))||!/^519\d{8}$/.test(cfg.notify||''))continue;
   const line=await db.prepare("SELECT * FROM \x60lines\x60 WHERE id=? AND empresa_id=? AND active=1").get(a.line_id,a.empresa_id);
   if(!line)continue;
   const window=await db.prepare("SELECT c.id FROM contacts c JOIN messages m ON m.contact_id=c.id WHERE c.phone=? AND c.line_id=? AND m.direction='in' AND m.created_at>UTC_TIMESTAMP()-INTERVAL 1435 MINUTE AND NOT EXISTS(SELECT 1 FROM broadcast_optouts WHERE empresa_id=? AND phone=c.phone) LIMIT 1").get(cfg.notify,line.id,a.empresa_id);
   if(!window){await run("UPDATE zyner_ai_cases SET state='waiting',retry_at=NOW()+INTERVAL 2 MINUTE WHERE id=? AND state IN ('pending','waiting')",a.id);continue}
   const lock=await run("UPDATE zyner_ai_cases SET state='sending',attempts=attempts+1,retry_at=NOW()+INTERVAL 5 MINUTE WHERE id=? AND state IN ('pending','waiting')",a.id);
   if(!lock.changes)continue;
   let wa;
   try{
    const response=await ctx.sendMeta({line,payload:{messaging_product:'whatsapp',to:cfg.notify,type:'text',text:{body:'Atención #'+a.id+'\n'+a.summary}}});
    wa=response.messages?.[0]?.id;
   }catch(e){console.warn('[IA] Aviso a responsable',Number(e.graph?.code)||'network')}
   if(wa)await run("UPDATE zyner_ai_cases SET state='sent',wa_id=? WHERE id=?",wa,a.id);
   else await run("UPDATE zyner_ai_cases SET state=IF(attempts>=4,'failed','pending'),retry_at=NOW()+INTERVAL 3 MINUTE WHERE id=?",a.id);
  }
 }
 async function wake(id){
  await run("UPDATE zyner_ai_cases SET retry_at=NOW() WHERE empresa_id=? AND state='waiting'",id);
  await flush(id);
 }
 ctx.aiReceipt=async(wa,status)=>{
  if(['delivered','read','failed'].includes(status))await run("UPDATE zyner_ai_cases SET state=? WHERE wa_id=? AND state IN ('sent','delivered')",status,wa);
 };
 if(ctx.app)setInterval(async()=>{
  try{
   await run("UPDATE zyner_ai_cases SET state='unknown' WHERE state='sending' AND retry_at<NOW()");
   await flush(0);
  }catch{console.warn('[IA] revisar cola de avisos')}
 },60000).unref();
 return {create,flush,wake,manual};
}
module.exports={cases};
