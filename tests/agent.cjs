'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {agent,quote}=require('../src/features/ia/agent');
const o={id:7,nombre:'Ica',paquete:'Ica full day',precioReferencial:150,puntos:'San Borja'};
const cfg={model:'deepseek-v4-flash',offers:[o]};
const details={Nombre:'Ana',Destino:'Ica',Paquete:o.paquete,Pasajeros:'3','Fecha de viaje':'domingo','Punto de recojo':'San Borja'};
const call=(name,args)=>({id:'c',function:{name,arguments:JSON.stringify(args)}});
function mock(...calls){return async(url,opt)=>{
 assert.equal(url,'https://api.deepseek.com/chat/completions');
 const c=calls.shift();assert.ok(c);
 return {ok:true,json:async()=>({choices:[{message:{tool_calls:[c]}}]})};
}}
test('rechaza solicitudes sin aceptación o con tarifa cambiada',async()=>{
 for(const prior of ['',quote(details,{...o,precioReferencial:120})]){
 const r=await agent({cfg,key:'test',text:'si',history:[{role:'assistant',content:prior}],details},mock(call('registrar_solicitud',{})));
 assert.ok(!r.sale);assert.match(r.reply,/450.00/);
 }
});
test('un identificador externo no consulta cupos ni registra ventas',async()=>{
 let called=false;
 const r=await agent({cfg,key:'test',text:'busco viaje',departures:()=>{called=true}},mock(call('consultar_disponibilidad',{paquete:23}),call('registrar_solicitud',{empresa_id:2}),call('responder',{texto:'¿Dónde?' })));
 assert.equal(called,false);assert.ok(!r.sale);
});
test('acepta datos fuera de orden y rechaza precios inventados',async()=>{
 const r=await agent({cfg,key:'test',text:'somos cuatro para domingo'},mock(call('guardar_datos',{pasajeros:4,fecha:'domingo'}),call('consultar_destinos',{}),call('responder',{texto:'S/ 19'}),call('responder',{texto:'¿Te interesa Ica?'})));
 assert.equal(r.details.Pasajeros,'4');assert.equal(r.reply,'¿Te interesa Ica?');
});
test('cambio de paquete elimina un recojo incompatible',async()=>{
 const r=await agent({key:'test',cfg:{...cfg,offers:[o,{...o,id:8,nombre:'Churín',paquete:'Churín',puntos:'Plaza Norte'}]},details,text:'mejor Churín'},mock(call('guardar_datos',{paquete:8}),call('responder',{texto:'¿Plaza Norte?'})));
 assert.equal(r.details.Destino,'Churín');assert.ok(!r.details['Punto de recojo']);
});
test('confirmaciones naturales y errores de espacio solo tras resumen válido',async()=>{
 for(const text of ['sipor favor','te dije que si','sí, por favor','ya te dije que sí']){
  const r=await agent({cfg,key:'test',text,details,history:[{role:'assistant',content:quote(details,o)}]},mock());
  assert.equal(r.sale,true);
 }
});
test('a nombre mi no genera una venta ni guarda Mi',async()=>{
 for(const text of ['a nombre mi','te dije que si']){
 const r=await agent({cfg,key:'test',text,details:{...details,Nombre:'Mi'},history:[{role:'assistant',content:quote(details,o)}]},mock());
 assert.equal(r.details.Nombre,undefined);assert.match(r.reply,/apellido/);assert.ok(!r.sale);
 }
});
test('consulta del mes recupera todas las fechas sin ofrecer paquetes ajenos',async()=>{
 const base={cfg,key:'test',text:'que destinos tienes para este mes? dame las fechas',calendar:async()=>[{paquete_id:7,fecha:'2026-12-20',cupos:8},{paquete_id:7,fecha:'2026-12-26',cupos:2},{paquete_id:17,fecha:'2026-12-27',cupos:12}]};
 const r=await agent(base,mock());
 assert.match(r.reply,/Ica full day/);assert.match(r.reply,/20\/12.*26\/12/);assert.doesNotMatch(r.reply,/27\/12/);assert.equal(r.handoff,false);
 const empty=await agent({...base,calendar:async()=>[]},mock());assert.match(empty.reply,/No tengo salidas/);
});
