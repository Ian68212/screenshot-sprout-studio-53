// C6 Developers: Autenticação v1.1.3 e Bolepix v1.2.0.
// Esta versão só se comunica com o sandbox. Não há URL configurável nem fallback para produção.
import https from 'node:https';
import { randomBytes } from 'node:crypto';
import { normalizeCpf, normalizeCnpj, brazilianStates } from '../bling-catalog.js';

const HOST='baas-api-sandbox.c6bank.info';
const REF=/^[A-Z0-9]{26}$/;
export const c6Error=(status,message)=>Object.assign(new Error(message),{status,oficina:true});
export const reference=()=>randomBytes(13).toString('hex').toUpperCase();
export const localDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
const text=(value,max)=>typeof value==='string'&&value.trim()&&value.trim().length<=max&&!/[\x00-\x1f]/.test(value)?value.trim():null;
export const taxId=v=>normalizeCpf(v)||(/^\d{14}$/.test(String(v||'').replace(/[.\/\- ]/g,''))&&normalizeCnpj(v))||null;
export function sandboxSettings(env=process.env){
 const enabled=env.C6_SANDBOX_ENABLED==='1';
 const keys={client:env.C6_SANDBOX_CLIENT_ID,secret:env.C6_SANDBOX_CLIENT_SECRET,pfx:env.C6_SANDBOX_PFX_BASE64,payer:env.C6_SANDBOX_PAYER_JSON,pix:env.C6_SANDBOX_PIX_EVP};
 // Nunca retornar os valores, certificados, ou chaves ao navegador.
 const missing=Object.keys(keys).filter(k=>!keys[k]);
 return {enabled,ready:enabled&&!missing.length,missing};
}
export function sandboxPayload(env,ref,now=localDay()){
 if(!REF.test(ref))throw c6Error(422,'Referência de teste inválida.');
 if(!sandboxSettings(env).ready)throw c6Error(409,'Configure as credenciais e o pagador fictício do sandbox no servidor.');
 let p;try{p=JSON.parse(env.C6_SANDBOX_PAYER_JSON)}catch{throw c6Error(422,'Pagador fictício do sandbox inválido.');}
 const a=p?.address, name=text(p?.name,40),document=taxId(p?.tax_id),address=text(a?.address,40),city=text(a?.city,40),neighborhood=text(a?.neighborhood,40),state=text(a?.state,2)?.toUpperCase(),zip=String(a?.zip_code||'').replace(/-/g,'');
 const pix=String(env.C6_SANDBOX_PIX_EVP||'');
 if(!name||!document||!address||!city||!neighborhood||!brazilianStates.includes(state)||!/^\d{8}$/.test(zip)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pix))throw c6Error(422,'Confira o pagador fictício e a chave Pix aleatória do sandbox.');
 const due=new Date(now+'T12:00:00Z');due.setUTCDate(due.getUTCDate()+7);
 return {external_reference_id:ref,amount:1.23,due_date:due.toISOString().slice(0,10),description:'TESTE DE HOMOLOGACAO RODRINOX - SEM VALOR REAL',days_after_due_date:1,payer:{name,tax_id:document,address:{address,city,neighborhood,state,zip_code:zip}},payment_method:{bank_slip:{billing_scheme:'21'},pix:{key:pix,type:'EVP'}},origin:'ERP'};
}
export function safeResult(raw,ref,emission=false){
 if(!raw||raw.external_reference_id!==ref||typeof raw.id!=='string'||!raw.id||raw.id.length>100)throw c6Error(502,'Resposta bancária não confere com a referência do teste. Consulte antes de repetir.');
 const status=raw.status||(emission?'CREATED':''),bank=raw.payment_method?.bank_slip,pix=raw.payment_method?.pix;
 if(!['CREATED','PAID','CANCELED','WAITING_CONFIRMATION'].includes(status)||bank?.billing_scheme!=='21'||Math.round(Number(raw.amount)*100)!==123)throw c6Error(502,'Resposta bancária incompatível com a carteira ou valor de teste.');
 return {id:raw.id,status,linha:typeof bank.digitable_line==='string'&&bank.digitable_line.length<=80?bank.digitable_line:'',pix:typeof pix?.qr_code==='string'&&pix.qr_code.length<=3000?pix.qr_code:'',nossoNumero:typeof bank.our_number==='string'?bank.our_number.slice(0,50):''};
}
// HTTPS mTLS com validação padrão do servidor, limite de resposta e timeout. Sem redirects.
function transport({method,path,headers,body,pfx,passphrase}){return new Promise((resolve,reject)=>{
 const req=https.request({hostname:HOST,port:443,path,method,headers,pfx,passphrase,rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:15000},res=>{
  const parts=[];let length=0;res.on('data',chunk=>{length+=chunk.length;if(length>8*1024*1024){req.destroy(new Error('Resposta grande'));return;}parts.push(chunk)});
  res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));
 });req.on('error',reject);req.on('timeout',()=>req.destroy(new Error('Tempo de resposta esgotado')));req.end(body);
 });}
function json(r){try{return JSON.parse(r.body.toString('utf8'))}catch{throw c6Error(502,'O C6 não retornou JSON válido.');}}
export function createSandboxClient(env=process.env,send=transport){
 let cache,authPending;
 const check=()=>{if(!sandboxSettings(env).ready)throw c6Error(409,'Integração de homologação ainda não configurada.');};
 async function call(method,path,headers={},body){
  check();let r;try{r=await send({method,path,headers:{...headers,'partner-software-name':'Rodrinox Pro','partner-software-version':'1.0.0',...(body?{'Content-Length':Buffer.byteLength(body)}:{})},body,pfx:Buffer.from(env.C6_SANDBOX_PFX_BASE64,'base64'),passphrase:env.C6_SANDBOX_PFX_PASSWORD||undefined})}catch{throw c6Error(502,'Conexão com o sandbox C6 indisponível. Consulte a referência antes de solicitar nova emissão.');}
  if(!r||!Number.isInteger(r.status))throw c6Error(502,'Resposta inválida do C6.');
  if(r.status===401)cache=null;
  if(r.status<200||r.status>=300)throw c6Error(r.status===404?404:502,'Sandbox C6 retornou HTTP '+r.status+'. Confira credenciais, horário do ambiente ou referência.');
  return r;
 }
 async function token(){
  check();if(cache&&cache.until>Date.now())return cache.token;
  if(!authPending)authPending=(async()=>{
   const body=new URLSearchParams({client_id:env.C6_SANDBOX_CLIENT_ID,client_secret:env.C6_SANDBOX_CLIENT_SECRET,grant_type:'client_credentials'}).toString();
   const r=json(await call('POST','/v1/auth/',{'Content-Type':'application/x-www-form-urlencoded'},body));
   if(typeof r.access_token!=='string'||!r.access_token||/[\r\n]/.test(r.access_token)||!Number.isFinite(r.expires_in)||r.expires_in<=0)throw c6Error(502,'O C6 não retornou um token de sessão válido.');
   cache={token:r.access_token,until:Date.now()+Math.max(0,Math.min(r.expires_in-30,540))*1000};return cache.token;
  })().finally(()=>{authPending=null});
  return authPending;
 }
 const path=ref=>{if(!REF.test(ref))throw c6Error(422,'Referência inválida.');return '/v2/bank_slips/'+ref;};
 async function api(method,p,body){return call(method,p,{Authorization:'Bearer '+await token(),...(body?{'Content-Type':'application/json'}:{})},body?JSON.stringify(body):undefined);}
 return {
  testar:async()=>{await token();return {ok:true};},
  emitir:async ref=>safeResult(json(await api('POST','/v2/bank_slips',sandboxPayload(env,ref))),ref,true),
  consultar:async ref=>safeResult(json(await api('GET',path(ref))),ref),
  cancelar:async ref=>{await api('PUT',path(ref)+'/cancel');},
  pdf:async ref=>{const r=await api('GET',path(ref)+'/pdf');let bytes=r.body;
   if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw c6Error(502,'O C6 não retornou um PDF válido.');return bytes;}
 };
}
