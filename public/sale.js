window.sell=async function(send,contact,ticket,mode="sale"){
 const data=await send({contact,ticket});
 const confirmAction=async(message,extra={})=>{
  if(!confirm(message))return false;
  await send({contact,ticket,confirmed:true,mid:data.mid,demo:data.demo,...extra});
  return true;
 };
 if(mode==='lost')return confirmAction('¿Cerrar como no interesado? Se conservará el historial.');
 if(mode==='cancel_sale'){
  if(!data.rows.length)throw Error('Este contacto no tiene reservas activas vinculadas.');
  const describe=r=>'#'+r.id+' · '+r.paquete+' · '+r.fecha+' · '+r.pasajeros+' pasajeros · S/ '+r.importe_final+' · '+r.estado;
  const r=data.rows.length===1?data.rows[0]:null;
  let picked=r;
  if(!picked){
   const code=prompt('Indica el número de la reserva que deseas cancelar\n'+data.rows.map(describe).join('\n'));
   if(!code)return false;
   picked=data.rows.find(x=>x.id===Number(code));
   if(!picked)throw Error('Reserva inválida');
  }
  return confirmAction('¿Cancelar y devolver los cupos?\n'+describe(picked)+'\nLa devolución del dinero se gestiona por separado.',{rid:picked.id,estado:picked.estado});
 }
 if(data.held){
  const r=data.held;
  return confirmAction((data.demo?'Simulación · ':'')+'¿Confirmas que recibiste el pago de S/ '+r.importe_final+'?\n#'+r.id+' · '+r.nombre+' · '+r.paquete+' · '+r.fecha+' · '+r.pasajeros+' pasajeros. Los cupos ya están apartados.',{pending:r.id,sid:r.salida_id,pax:r.pasajeros,name:r.nombre,point:r.punto_id,amount:r.importe_final});
 }
 if(!data.salidas.length)throw Error('No hay salidas disponibles. Revisa Inventario → Salidas.');
 const box=document.createElement('dialog');
 box.style.cssText='width:min(440px,92vw);padding:24px;border:0;border-radius:16px;box-shadow:0 12px 70px #1126;color:#193046;max-height:90vh;margin:auto';
 box.innerHTML=`<form style="display:grid;gap:12px">
 <strong style="font-size:20px">Cerrar venta</strong><small></small>
 <label>Cliente<input name="customer" required maxlength="160"></label>
 <label>Paquete, fecha y cupos disponibles<select name="trip" required><option value="">Selecciona la salida</option></select></label>
 <label>Punto de recojo<select name="point"></select></label>
 <label>Pasajeros<input name="pax" required type="number" step="1" min="1"></label>
 <label>Importe final en soles<input name="amount" required type="number" step=".01" min=".01" max="10000000"></label>
 <output aria-live="polite"></output><div style="display:flex;gap:12px"><button type="button">Volver</button><button type="submit" style="background:#086859;color:white;flex:1">Confirmar venta</button></div></form>`;
 const form=box.querySelector('form'),{customer,trip,point,pax,amount}=form.elements,out=box.querySelector('output'),submit=box.querySelector('[type=submit]');
 for(const e of box.querySelectorAll('input,select'))e.style.cssText='display:block;width:100%;padding:9px;margin-top:4px;box-sizing:border-box;border:1px solid #bdcbd3;border-radius:8px';
 for(const e of box.querySelectorAll('label'))e.style.minWidth='0';
 box.querySelector('small').textContent=data.demo?'Simulación · Solo afecta cupos de prueba. Sin ingresos ni aviso comercial.':'Esta acción confirma la reserva y cierra la conversación.';
 if(data.demo)submit.textContent='Confirmar simulación';
 if(mode==='quote'||mode==='hold'){
  const hold=mode==='hold';
  box.querySelector('strong').textContent=hold?'Reserva pendiente de pago':'Registrar cotización';
  box.querySelector('small').textContent=(data.demo?'Simulación · ':'')+(hold?'Se apartarán los cupos por '+data.minutes+' minutos. Sin ingreso hasta confirmar el pago.':'No aparta cupos ni registra ingresos.');
  submit.textContent=hold?'Apartar cupos':'Guardar cotización';
 }else if(!data.demo)submit.textContent='Confirmar pago recibido';
 customer.value=data.name;pax.value=parseInt(data.passengers)||1;
 for(const s of data.salidas)trip.add(new Option([s.nombre,s.fecha,s.horario,s.pendiente?'Apartados: '+s.pax:s.libres+' libres','S/ '+s.precio].filter(Boolean).join(' · '),s.id));
 let s;
 pax.oninput=()=>{
  if(!s)return;
  amount.value=Number(data.quote?.sid==s.id&&data.quote.pax==pax.value?data.quote.amount:pax.value*s.precio).toFixed(2);
  out.textContent=mode==='quote'?'Disponibles: '+s.libres:s.pendiente?'Se confirmará la reserva #'+s.pendiente+' sin descontar más cupos.':pax.value>s.libres?'Cupos insuficientes':'Quedarán '+(s.libres-pax.value)+' cupos.';
 };
 trip.onchange=()=>{
  s=data.salidas.find(x=>x.id==trip.value);
  point.replaceChildren(new Option('Sin especificar',''));
  if(!s){out.textContent='';amount.value='';return}
  for(const p of data.puntos.filter(p=>p.paquete==s.paquete))point.add(new Option(p.nombre,p.id,false,s.point?p.id==s.point:p.nombre===data.point));
  pax.readOnly=!!s.pendiente;pax.max=s.pax||s.libres;pax.value=s.pax||parseInt(data.passengers)||1;pax.oninput();
 };
 const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const date=String(data.date||'').trim();
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date());
 const parts=date.match(/^(\d{1,2})(?:[/-](\d{1,2})(?:[/-](\d{4}))?)?$/);
 const target=parts?(parts[3]||today.slice(0,4))+'-'+(parts[2]||today.slice(5,7)).padStart(2,'0')+'-'+parts[1].padStart(2,'0'):date;
 const matches=data.salidas.filter(x=>x.fecha===target&&[x.nombre,x.destino].some(v=>normalize(v)&&normalize(v)===normalize(data.package)));
 if(matches.length===1){
  trip.value=matches[0].id;
  trip.onchange();
  const stops=Array.from(point.options).filter(o=>o.value&&normalize(o.text)===normalize(data.point));
  if(!s.point&&stops.length===1)point.value=stops[0].value;
  if(customer.value.trim()&&Number(data.passengers)===+pax.value&&point.value&&(!data.point||normalize(point.selectedOptions[0].text)===normalize(data.point))&&form.checkValidity()){
   const summary=document.createElement('section'),edit=document.createElement('button');
   summary.style.cssText='padding:16px;background:#eff7f4;border-radius:12px;line-height:1.55;white-space:pre-line';
   summary.textContent=[customer.value,s.nombre,[s.fecha.split('-').reverse().join('/'),s.horario].filter(Boolean).join(' · '),'Recojo en '+point.selectedOptions[0].text,pax.value+' pasajero(s)','Total S/ '+amount.value].join('\n');
   edit.type='button';edit.textContent='Editar datos';
   const labels=form.querySelectorAll('label');
   labels.forEach(l=>l.style.display='none');
   edit.onclick=()=>{labels.forEach(l=>l.style.display='');summary.remove();edit.remove()};
   out.before(summary,edit);
  }
 }else{
  out.textContent='Selecciona la salida para verificar la fecha y el importe.';
 }
 return new Promise(resolve=>{
  let busy=false;
  box.oncancel=e=>{if(busy)e.preventDefault()};
  box.onclose=()=>{box.remove();resolve(box.returnValue==='ok')};
  submit.previousElementSibling.onclick=()=>{if(!busy)box.close()};
  form.onsubmit=async e=>{
   e.preventDefault();if(busy||!s)return;
   busy=true;submit.disabled=true;
   try{
    await send({contact,ticket,confirmed:true,mid:data.mid,demo:data.demo,name:customer.value.trim(),pax:+pax.value,sid:s.id,point:point.value,amount:amount.value,pending:s.pendiente});
    box.close('ok');
   }catch(err){out.textContent=err.message;busy=false;submit.disabled=false}
  };
  document.body.append(box);box.showModal();
 });
};
