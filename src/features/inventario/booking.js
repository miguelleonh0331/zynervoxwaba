'use strict';
const catalog = `SELECT s.id,p.id paquete,p.nombre,p.precio,p.costo,d.nombre destino,
 DATE_FORMAT(s.fecha,'%Y-%m-%d') fecha,h.etiqueta horario,s.cupos_total-s.cupos_tomados libres
 FROM inv_salidas s JOIN inv_paquetes p ON p.id=s.paquete_id AND p.empresa_id=s.empresa_id
 JOIN inv_destinos d ON d.id=p.destino_id AND d.empresa_id=p.empresa_id
 LEFT JOIN inv_horarios h ON h.id=s.horario_id AND h.empresa_id=s.empresa_id
 WHERE s.empresa_id=? AND s.fecha>=DATE(UTC_TIMESTAMP()-INTERVAL 5 HOUR)
 AND IF(?,p.interno=1,p.interno=0 AND s.carga_crm IS NULL AND s.activo AND p.activo AND d.activo)`;
const points='SELECT pp.paquete_id paquete,t.id,t.nombre FROM inv_paquete_puntos pp JOIN inv_puntos_recojo t ON t.id=pp.punto_id WHERE t.empresa_id=? AND t.activo=1';
async function options(tx,id,demo,phone){
 const rows=await tx.prepare(catalog+' ORDER BY s.fecha,p.nombre').all(id,+demo);
 const existing=await tx.prepare("SELECT salida_id,estado,pasajeros,punto_id,id FROM inv_reservas WHERE empresa_id=? AND telefono=? AND estado!='cancelada'").all(id,phone);
 const salidas=rows.filter(s=>{
  const r=existing.find(r=>r.salida_id==s.id);
  if(r)Object.assign(s,{pendiente:r.id,pax:r.pasajeros,point:r.punto_id});
  return r?r.estado==='pendiente':s.libres>0;
 });
 return {salidas,puntos:await tx.prepare(points).all(id)};
}
function fail(message){throw Object.assign(Error(message),{status:409})}
async function book(tx,id,b){
 const sid=Number(b.salida_id),n=Number(b.pasajeros),phone=String(b.telefono||'').replace(/\D/g,''),name=String(b.nombre||'').trim();
 if(!name||name.length>160||!Number.isSafeInteger(n)||n<1||!sid)fail('validation');
 const one=(q,...a)=>tx.prepare(q).get(...a),run=(q,...a)=>tx.prepare(q).run(...a);
 const s=await one(catalog+' AND s.id=? FOR UPDATE',id,+!!b.demo,sid);
 if(!s)fail('capacity');
 const pt=b.punto_id?await one(points+' AND pp.paquete_id=? AND t.id=?',id,s.paquete,b.punto_id):null;
 if(b.punto_id&&!pt)fail('validation');
 const old=phone&&await one("SELECT *,vence_utc<=UTC_TIMESTAMP() vencida_pago FROM inv_reservas WHERE empresa_id=? AND salida_id=? AND telefono=? AND estado!='cancelada' FOR UPDATE",id,sid,phone);
 const amount=b.contact?b.amount:(n*s.precio).toFixed(2),cost=(n*s.costo).toFixed(2);
 if(b.quote){
  if(old||s.libres<n)fail('capacity');
  return {...s,punto:pt?.nombre||''};
 }
 if(old){
  if(old.vencida_pago)fail('expired');
  if(!b.contact||old.estado!=='pendiente'||old.id!=b.pending||old.pasajeros!=n||b.hold||(old.contact_id&&old.contact_id!=b.contact))fail('duplicate');
  await run("UPDATE inv_reservas SET estado='confirmada',nombre=?,punto_id=COALESCE(?,punto_id),importe_final=?,costo_total=COALESCE(costo_total,?),contact_id=?,message_id=?,es_prueba=? WHERE empresa_id=? AND id=?",name,pt?.id||null,amount,cost,b.contact,b.mid,+!!b.demo,id,old.id);
 }else{
  if(b.pending)fail('stale');
  if(!(await run('UPDATE inv_salidas SET cupos_tomados=cupos_tomados+? WHERE empresa_id=? AND id=? AND cupos_tomados+?<=cupos_total',n,id,sid,n)).changes)fail('capacity');
  const confirmed=(b.contact&&!b.hold)||b.estado==='confirmada';
  const ins=await run('INSERT INTO inv_reservas(empresa_id,salida_id,punto_id,nombre,telefono,pasajeros,estado,origen,notas,contact_id,message_id,es_prueba,importe_final,costo_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,sid,pt?.id||null,name,phone,n,confirmed?'confirmada':'pendiente',b.origen||'chat_web',b.notas||null,b.contact||null,b.mid||null,+!!b.demo,confirmed||b.hold?amount:null,confirmed||b.hold?cost:null);
  s.reserva=ins.lastInsertRowid;
  if(!confirmed)await require('./holds').schedule(tx,id,s.reserva);
 }
 return {...s,reserva:old?.id||s.reserva,punto:pt?.nombre||''};
}
async function change(tx,id,rid,status){
 const run=(q,...a)=>tx.prepare(q).run(...a);
 const r=await tx.prepare('SELECT r.*,p.precio,p.costo FROM inv_reservas r JOIN inv_salidas s ON s.id=r.salida_id JOIN inv_paquetes p ON p.id=s.paquete_id WHERE r.empresa_id=? AND r.id=? FOR UPDATE').get(id,rid);
 if(!r)fail('Reserva inexistente');
 if(r.estado===status)return;
 if(status==='confirmada'&&r.vence_utc&&(await tx.prepare('SELECT vence_utc<=UTC_TIMESTAMP() due FROM inv_reservas WHERE id=?').get(rid)).due)fail('Reserva vencida');
 if(status==='pendiente'&&r.contact_id)fail('No se puede reabrir esta reserva');
 if(r.estado==='cancelada'||(r.contact_id&&status==='pendiente'))fail('No se puede reabrir esta reserva');
 if(status==='cancelada'){
  if(!(await run('UPDATE inv_salidas SET cupos_tomados=cupos_tomados-? WHERE id=? AND empresa_id=? AND cupos_tomados>=?',r.pasajeros,r.salida_id,id,r.pasajeros)).changes)fail('Revisar cupos');
  if(r.contact_id){
   await run("UPDATE conversation_events SET event_type='sale_cancelled' WHERE empresa_id=? AND contact_id=? AND event_type='sale' AND from_value=?",id,r.contact_id,String(r.message_id));
   if(!r.es_prueba&&r.estado==='confirmada'){
    const last=await tx.prepare("SELECT importe_final FROM inv_reservas WHERE empresa_id=? AND contact_id=? AND id<>? AND es_prueba=0 AND estado='confirmada' ORDER BY message_id DESC LIMIT 1").get(id,r.contact_id,rid);
    await run("UPDATE opportunities o JOIN crm_stages g ON g.id=o.stage_id SET o.value=?,o.archived=?,o.stage_id=IF(?,o.stage_id,NULL) WHERE o.empresa_id=? AND o.contact_id=? AND g.is_won=1",last?.importe_final||0,+!last,!!last,id,r.contact_id);
   }
  }
 }
 await run("UPDATE inv_reservas SET estado=?,importe_final=COALESCE(importe_final,?),costo_total=COALESCE(costo_total,?) WHERE empresa_id=? AND id=?",status,r.precio*r.pasajeros,r.costo*r.pasajeros,id,rid);
 if(status==="pendiente")await require("./holds").schedule(tx,id,rid);
}
module.exports={options,book,change};
