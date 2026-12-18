'use strict';
const normalize=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[¿?¡!,.;:]/g,' ').replace(/\s+/g,' ').trim();
const fields=['Nombre','Destino','Paquete','Fecha de viaje','Pasajeros','Punto de recojo'];
const clean=v=>String(v||'').replace(/[\r\n\t]+/g,' ').trim().slice(0,120);
const has=(q,k)=>(' '+q+' ').includes(' '+normalize(k)+' ');
const notice='Voy a derivar tu consulta a un asesor. Te responderá por este chat.';
function transfer(details,reason,sale=false){
  return {details,reply:sale?'Pasaré tu solicitud a un asesor para confirmar disponibilidad y precio. La reserva aún no está confirmada.':reason+' '+notice,handoff:true,sale};
}
function travel({text,details={},offers=[],history=[]}){
 const q=normalize(text);
 let d={...details};
 const ask=reply=>({reply,details:d,handoff:false});
 if(/\b(nuevo viaje|otro viaje|otra reserva|empezar de nuevo)\b/.test(q))d=d.Nombre?{Nombre:d.Nombre}:{};
 const last=history.at(-1)?.content||'';
 const prefix=/^(?:(?:que sea |sería |seria |ponlo |ponla )?a nombre de|mi nombre es|me llamo|soy|nombre:?)\s+/iu;
 const explicit=prefix.test(text.trim());
 const waiting=/cómo te llamas|a nombre de quién/i.test(last);
 const candidate=text.trim().replace(prefix,'').replace(/[,!. ]+$/u,'').replace(/,?\s+por favor$/i,'').trim();
 const name=(explicit||waiting)&&/^[\p{L}][\p{L}'’-]{0,29}(?: +[\p{L}][\p{L}'’-]{0,29}){0,6}$/u.test(candidate)
   &&candidate.length>=2&&!/[?¿]/.test(text)&&! /\b(cliente|pasajero|que|como|donde|cuando|quiero|precio|vale|cuanto|si|no|ok|gracias|disponible|hay|incluye|hola|somos|viajar|necesito|confirmo|consulta|reserva|cupos|tengo|mi|para|por|duda|puedo|puedes|aceptan|horario|domingo|sabado)\b/.test(normalize(candidate));
 if(name&&explicit)d.Nombre=clean(candidate);
 const choices=[...new Set(offers.map(o=>o.nombre))];
 const matches=choices.filter(n=>has(q,n)||normalize(n).split(' ').some(k=>k.length>=3&&!['banos','termales','bosque','piedras','selva','central','canon','camping','los','del'].includes(k)&&has(q,k)));
 if(matches.length>1)return ask('¿Cuál quieres cotizar primero, '+matches.join(' o ')+'?');
 if(matches.length&&matches[0]!==d.Destino){d.Destino=matches[0];delete d.Paquete;delete d['Punto de recojo'];delete d.Confirmación}
 const group=offers.filter(o=>o.nombre===d.Destino);
 const people=q.match(/\b(\d{1,2}) (?:personas|pasajeros|adultos|viajeros)\b/)||q.match(/\b(?:somos|viajamos) (\d{1,2})\b/)||q.match(/\bpara (\d{1,2})$/)||(/cuántas personas/i.test(last)&&q.match(/^(\d{1,2})$/));
 if(people&&+people[1]>0)d.Pasajeros=people[1];
 const date=q.match(/\b(?:pasado manana|manana|hoy|(?:este |proximo )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2} (?:de )?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: (?:de )?\d{4})?)\b/);
 if(date)d['Fecha de viaje']=date[0];
 const buying=/\b(reservar|comprar|separar|cotizar|cotizacion|quiero viajar|quiero ir|me interesa)\b/.test(q);
 if(/\b(no quiero|no deseo|ya no|cancelar)\b/.test(q))return transfer(d,'Necesito que el equipo revise tu solicitud de cambio o cancelación.');
 if(/\b(mis reservas|mi reserva|mi pago|ya pague|reembolso|problema|reclamo|factura|devolucion|mi boleto)\b/.test(q))return transfer(d,'Necesito que el equipo revise tu caso.');
 if(/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hola buenas)$/.test(q))return ask('¡Hola'+(d.Nombre?', '+d.Nombre:'')+'! '+(d.Destino?'¿Seguimos con '+d.Destino+' o buscas otro viaje?':'¿Qué destino te interesa? También puedo mostrarte la lista de viajes.'));
 if(!group.length){
  if(buying||people||date||name)return ask('¿A qué destino quieres viajar? Puedo mostrarte los destinos disponibles.');
  return null;
 }
 const opt=q.match(/\b(?:opcion |paquete )?([1-9])$/);
 const choice=group.find(o=>has(q,o.paquete)||new RegExp('\\b'+normalize(o.paquete).match(/\b(\d+)d/)?.[1]+' (?:dias|d)\\b').test(q))||
   (opt&&(/elige una opción/i.test(last)||/opcion |paquete /.test(q))?group[Number(opt[1])-1]:null);
 const o=choice||group.find(x=>x.paquete===d.Paquete)||(group.length===1?group[0]:null);
 if(!o)return ask(group.map((v,i)=>(i+1)+'. '+v.paquete+' · S/ '+v.precioReferencial+' referenciales').join('\n')+'\nElige una opción por número.');
 d.Paquete=o.paquete;
 const points=String(o.puntos||'').split(',').map(p=>p.trim()).filter(Boolean);
 const point=points.find(p=>has(q,p));
 if(point)d['Punto de recojo']=point;
 if(!points.includes(d['Punto de recojo']))delete d['Punto de recojo'];
 const answerName=name&&!matches.length&&!point&&!date&&!people;
 if(answerName)d.Nombre=clean(candidate).replace(/(^|[ -])\p{L}/gu,x=>x.toLocaleUpperCase('es'));
 const confirmed=/^(si|confirmo|si confirmo|de acuerdo|si por favor|correcto|adelante|ok|si quiero reservar|si esta bien|si envi[aá]lo)$/.test(q)&&/envío tu solicitud/i.test(last);
 const availability=/\b(disponibles?|disponibilidad|cupos?|vacantes?|espacios?)\b/.test(q);
 const info=/\b(precio|precios|cuanto|cuesta|costo|vale|recojo|embarque|puntos)\b/.test(q);
 if(/\b(horario|hora|itinerario|incluye|duracion|mascotas|descuento|hotel|alimentacion|ninos|seguro|equipaje|politica|cuotas|clima|transporte)\b/.test(q))return null;
 if(!matches.length&&!people&&!date&&!point&&!choice&&!name&&!answerName&&!buying&&!info&&!availability&&!confirmed&&!/^(si|continuar|sigamos)$/.test(q))return null;
 if(!points.length)return transfer(d,'No tengo puntos de recojo confirmados.');
 const lead=(availability?(o.salidas?'Un asesor debe verificar los cupos para esa fecha. ':'No tengo salidas registradas para ese viaje. Un asesor debe confirmar la disponibilidad. '):'')+
 (matches.length||info||choice?o.paquete+' · Precio referencial por persona S/ '+o.precioReferencial+'. ':'')+
 (info&&/recojo|embarque|puntos/.test(q)?'Puntos de recojo: '+points.join(', ')+'. ':'');
 if(!d['Fecha de viaje'])return ask(lead+'¿Para qué fecha te gustaría viajar?');
 if(!/^[1-9]\d?$/.test(d.Pasajeros||''))return ask(lead+'¿Cuántas personas viajarían?');
 if(!d['Punto de recojo'])return ask(lead+'¿En qué punto desean subir? '+points.join(', ')+'.');
 if(!d.Nombre)return ask(lead+'¿A nombre de quién hacemos la solicitud?');
 if(confirmed)return transfer(d,'',true);
 const total=(Number(o.precioReferencial)*Number(d.Pasajeros)).toFixed(2);
 return ask(lead+d.Nombre+', '+d.Paquete+', '+d['Fecha de viaje']+', '+d.Pasajeros+' persona(s), recojo en '+d['Punto de recojo']+'. Total referencial S/ '+total+'. ¿Envío tu solicitud a un asesor para validar precio y cupos?');
}
module.exports={travel,transfer,fields,clean,normalize};
