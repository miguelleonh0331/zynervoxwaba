'use strict';
const crypto = require('node:crypto');
const fail = msg => {throw Object.assign(new Error(msg),{safe:true})};
const version='v25.0';

async function connect(ctx, req, send=fetch) {
  const {db,config,encryptSecret,credentialsForLine,empresaAudit}=ctx;
  const id=Number(req.params.id);
  const {phone,waba,secret,token,confirm}=req.body;
  if(!Number.isSafeInteger(id)||id<1||![phone,waba].every(x=>typeof x==='string'&&/^\d{5,24}$/.test(x))||
    typeof secret!=='string'||!/^[a-f0-9]{32}$/i.test(secret)||typeof token!=='string'||!/^\S{20,4096}$/.test(token))
    fail('Revise los cuatro datos de Meta.');
  const origin=process.env.ZYNER_PUBLIC_ORIGIN;
  if(!origin||!origin.startsWith('https://')||new URL(origin).origin!==origin) fail('Configure ZYNER_PUBLIC_ORIGIN con el origen HTTPS sin barra final.');
  const url=origin+config.BASE+'/webhook/meta';
  const proof=crypto.createHmac('sha256',secret).update(token).digest('hex');
  async function graph(path,body) {
    const u=new URL('https://graph.facebook.com/'+version+'/'+path);
    u.searchParams.set('appsecret_proof',proof);
    const r=await send(u,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000),redirect:'error'});
    const j=await r.json();
    if(!r.ok||j.error||(body&&j.success!==true)) fail('Meta rechazó la operación. Código '+(Number(j.error?.code)||r.status)+'. Verifique permisos y vuelva a consultar el estado.');
    return j;
  }
  const company=await db.prepare("SELECT id FROM empresas WHERE id=? AND estado='activa'").get(id);
  if(!company) fail('Seleccione una empresa activa.');
  const line=await db.prepare('SELECT * FROM `lines` WHERE phone_number_id=?').get(phone);
  const old=await db.prepare('SELECT empresa_id FROM empresa_credenciales WHERE empresa_id=?').get(id);
  let verify;
  if(old||line) {
    if(!old||!line||Number(line.empresa_id)!==id||!line.active) fail('Conflicto de línea o credenciales. Use una empresa nueva sin líneas.');
    const saved=await credentialsForLine(line);
    if(String(saved.wabaId)!==waba||saved.accessToken!==token||saved.appSecret!==secret||!saved.verifyToken)
      fail('Las credenciales existentes difieren. No se modificarán.');
    verify=saved.verifyToken;
  }
  let after='',found=false;
  for(let i=0;i<20;i++) {
    const page=await graph(waba+'/phone_numbers?fields=id&limit=100'+after);
    if(page.data.some(n=>String(n.id)===phone)){found=true; break}
    if(!page.paging?.next||!page.paging.cursors?.after) break;
    after='&after='+encodeURIComponent(page.paging.cursors.after);
  }
  if(!found) fail('No se confirmó que la línea pertenezca a esa WABA.');
  const read=()=>graph(phone+'?fields=id,status,webhook_configuration');
  const current=await read();
  if(current.status!=='CONNECTED') fail('La línea debe estar conectada previamente en Meta.');
  const hooks=current.webhook_configuration||{};
  const previous=hooks.phone_number||hooks.override_callback_uri||hooks.whatsapp_business_account||hooks.application;
  const destination=new URL(url).hostname;
  const from=previous?new URL(previous).hostname:'sin destino informado';
  const app=await graph('app?fields=id');
  if(!/^\d+$/.test(app.id)) fail('No se pudo identificar la app.');
  async function subscribed(){
    const list=await graph(waba+'/subscribed_apps');
    if(list.data.some(x=>String(x.whatsapp_business_api_data?.id||x.id)===String(app.id))) return true;
    if(list.paging?.next) fail('Lista de aplicaciones incompleta. Revise en Meta.');
    return false;
  }
  const active=await subscribed();
  const stamp=crypto.createHmac('sha256',secret).update(JSON.stringify([id,phone,waba,proof,app.id,url,hooks,active])).digest('hex');
  if(!confirm) return {stamp,from,destination,active};
  if(confirm!==stamp) fail('El estado cambió. Repita la vista previa.');
  if(!verify) {
    verify=crypto.randomBytes(32).toString('hex');
    await db.transaction(async tx=>{
      const row=await tx.prepare("SELECT id FROM empresas WHERE id=? AND estado='activa' FOR UPDATE").get(id);
      if(!row||await tx.prepare('SELECT id FROM `lines` WHERE empresa_id=? LIMIT 1').get(id)) fail('La empresa ya contiene líneas o cambió de estado.');
      const fields={empresa_id:id,waba_id:waba,phone_number_id_default:phone,graph_version:version,app_id:app.id,updated_by_user_id:req.user.id};
      for(const [name,value] of Object.entries({access_token:token,app_secret:secret,verify_token:verify})){
        const box=encryptSecret(value);
        for(const k of ['enc','iv','tag']) fields[name+'_'+k]=box[k];
        if(name==='access_token') fields.access_token_hint=box.hint;
      }
      await tx.prepare('INSERT INTO empresa_credenciales ('+Object.keys(fields).join(',')+') VALUES ('+Object.keys(fields).map(()=>'?').join(',')+')').run(...Object.values(fields));
      await tx.prepare('INSERT INTO `lines` (name,phone_number_id,color,empresa_id,active) VALUES (?,?,?,?,1)').run('Meta '+phone.slice(-4),phone,'#25d366',id);
    });
  }
  await empresaAudit(id,req.user.id,'meta_inicio',{from,destination});
  if(!active) await graph(waba+'/subscribed_apps',{subscribed_fields:['messages']});
  if(!await subscribed()) fail('Suscripción pendiente. Revise antes de reintentar.');
  if((hooks.phone_number||hooks.override_callback_uri)!==url)
    await graph(phone,{webhook_configuration:{override_callback_uri:url,verify_token:verify}});
  const final=(await read()).webhook_configuration||{};
  if((final.phone_number||final.override_callback_uri)!==url) fail('Destino pendiente de confirmación. Consulte de nuevo.');
  await empresaAudit(id,req.user.id,'meta_confirmada',{destination});
  return {ok:true};
}
function register(sa,ctx){
  sa.post('/empresas/:id/meta-conectar',ctx.requireSuperadmin,async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.is('application/json')||req.get('origin')!==process.env.ZYNER_PUBLIC_ORIGIN) return res.sendStatus(403);
    try{res.json(await connect(ctx,req))}
    catch(e){res.status(409).json({error:e.safe?e.message:'No se confirmó el resultado. Revise la línea antes de reintentar.'})}
  });
}
module.exports={connect,register};
