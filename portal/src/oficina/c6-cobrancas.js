import { q, transaction, auditar } from '../db.js';
import { ensureBankSchema } from '../contas-bancarias.js';
import { createSandboxClient, sandboxSettings, sandboxPayload, localDay, taxId, c6Error } from './c6-client.js';

const client=createSandboxClient();
const fail=(status,message)=>{throw c6Error(status,message)};
const id=v=>{const n=Number(v);if(!/^[1-9]\d*$/.test(String(v))||!Number.isSafeInteger(n))fail(422,'Identificador inválido.');return n;};
const ref=v=>{if(typeof v!=='string'||!/^[A-Z0-9]{26}$/.test(v))fail(422,'Referência inválida.');return v;};
const statusText={PENDING:'Emissão em conferência',CREATED:'Emitido no sandbox',PAID:'Liquidado no sandbox',CANCELED:'Cancelado no sandbox',WAITING_CONFIRMATION:'Aguardando liquidação no sandbox',UNKNOWN:'Resposta pendente de conferência'};
export function c6Permission(req){if(!req.usuario?.ativo||req.usuario.senha_provisoria||!req.of?.['contas-receber']||req.usuario.perfil!=='admin')fail(403,'Integração C6 reservada aos administradores do Contas a Receber.');}
export function validBank(a){return !!a?.ativa&&/(?:\bc6\b|\b336\b|\bc6bank\b)/i.test(a.banco);}
export function draftCheck(x,today=localDay()){
 if(!x?.aberta||x.revisar||!['manual','os','industrial'].includes(x.origem)||!Number.isSafeInteger(x.saldo)||x.saldo<=0||x.saldo>500000000)fail(409,'Selecione um título em aberto, com saldo válido e vínculo único.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(x.vencimento||'')||x.vencimento<today)fail(422,'O vencimento do título está no passado. Ajuste pelo fluxo financeiro antes de preparar a cobrança.');
 if(!taxId(x.documento))fail(422,'CPF/CNPJ numérico válido do pagador é obrigatório. Confira a ficha do cliente.');
 return {valor:x.saldo,vencimento:x.vencimento,versao:x.versao};
}
let ready;
export function ensureC6Schema(){return ready??=(async()=>{
 await ensureBankSchema();
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_config (id TINYINT UNSIGNED PRIMARY KEY,conta_id BIGINT UNSIGNED NOT NULL,autor BIGINT UNSIGNED NOT NULL,atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_rascunho (titulo_id BIGINT UNSIGNED PRIMARY KEY,titulo_versao BIGINT UNSIGNED NOT NULL,conta_id BIGINT UNSIGNED NOT NULL,valor BIGINT UNSIGNED NOT NULL,vencimento DATE NOT NULL,autor BIGINT UNSIGNED NOT NULL,atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_sandbox (referencia CHAR(26) PRIMARY KEY,ativo TINYINT UNSIGNED NULL UNIQUE,status VARCHAR(30) NOT NULL,vencimento DATE NOT NULL,banco_id VARCHAR(100) NULL,linha VARCHAR(80) NOT NULL DEFAULT '',pix TEXT NULL,nosso_numero VARCHAR(50) NOT NULL DEFAULT '',autor BIGINT UNSIGNED NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
})().catch(e=>{ready=null;throw e});}
async function bankConfig(run=q,lock=false){const [a]=await run('SELECT c.conta_id,b.nome,b.banco,b.ativa FROM rp_c6_config c LEFT JOIN rp_fin_conta b ON b.id=c.conta_id WHERE c.id=1'+(lock?' FOR UPDATE':''));return a&&validBank(a)?{id:String(a.conta_id),label:a.nome+' [CB-'+a.conta_id+']'}:null;}
async function drafts(run,titulo){const [r]=await run("SELECT titulo_id,titulo_versao,conta_id,valor,DATE_FORMAT(vencimento,'%Y-%m-%d') vencimento,atualizado_em FROM rp_c6_rascunho WHERE titulo_id=?",[titulo]);return r?{titulo:String(r.titulo_id),versao:Number(r.titulo_versao),conta:String(r.conta_id),valor:Number(r.valor),vencimento:r.vencimento,atualizado:r.atualizado_em}:null;}
function publicTest(r){return {referencia:r.referencia,status:r.status,label:statusText[r.status]||'Conferir',valor:123,vencimento:r.vencimento,bancoId:r.banco_id||'',linha:r.linha||'',pix:r.pix||'',nossoNumero:r.nosso_numero||'',ativo:!!r.ativo,atualizado:r.atualizado_em};}
const testCols="referencia,ativo,status,DATE_FORMAT(vencimento,'%Y-%m-%d') vencimento,banco_id,linha,pix,nosso_numero,atualizado_em";
async function getTest(referencia,run=q,lock=false){const [r]=await run('SELECT '+testCols+' FROM rp_c6_sandbox WHERE referencia=?'+(lock?' FOR UPDATE':''),[referencia]);if(!r)fail(404,'Cobrança de homologação não localizada.');return r;}
async function storeResult(req,referencia,result){await transaction(async run=>{
 const old=await getTest(referencia,run,true);
 // A confirmação terminal não pode regredir por consulta concorrente atrasada.
 if(['PAID','CANCELED'].includes(old.status))return;
 if(old.banco_id&&old.banco_id!==result.id)fail(409,'Identidade bancária divergente. Confira manualmente.');
 await run('UPDATE rp_c6_sandbox SET status=?,ativo=?,banco_id=?,linha=?,pix=?,nosso_numero=? WHERE referencia=?',[result.status,['PAID','CANCELED'].includes(result.status)?null:1,result.id,result.linha,result.pix,result.nossoNumero,referencia]);
 await auditar(req.usuario.id,'c6_sandbox_consulta',JSON.stringify({referencia,status:result.status}),req.ip,run);
 });return publicTest(await getTest(referencia));}
async function markUnknown(req,referencia){await transaction(async run=>{
 const old=await getTest(referencia,run,true);if(old.status==='PENDING')await run("UPDATE rp_c6_sandbox SET status='UNKNOWN' WHERE referencia=?",[referencia]);
 await auditar(req.usuario.id,'c6_sandbox_emissao_incerta',referencia,req.ip,run);
 });}

// O lookup de títulos é fornecido pelo módulo de Contas a Receber, com as mesmas validações e locks do ERP.
export function mountC6(router,root,{loadTitle}){
 const wrap=fn=>(req,res,next)=>Promise.resolve().then(async()=>{c6Permission(req);res.set('Cache-Control','private, no-store');await ensureC6Schema();await fn(req,res)}).catch(next);
 router.get(root,wrap(async(req,res)=>{
  const accounts=(await q('SELECT id,nome,banco,ativa FROM rp_fin_conta WHERE ativa=1 ORDER BY nome,id')).filter(validBank).map(a=>({id:String(a.id),label:a.nome+' [CB-'+a.id+']'}));
  const tests=await q('SELECT '+testCols+' FROM rp_c6_sandbox ORDER BY criado_em DESC,referencia DESC LIMIT 10');
  const [active]=await q('SELECT '+testCols+' FROM rp_c6_sandbox WHERE ativo=1');
  res.json({ambiente:'homologacao',producaoLiberada:false,config:sandboxSettings(),conta:await bankConfig(),contas:accounts,testes:tests.map(publicTest),testeAtivo:active?publicTest(active):null});
 }));
 router.post(root+'/conta',wrap(async(req,res)=>{
  const conta=id(req.body?.conta);
  await transaction(async run=>{const [a]=await run('SELECT id,nome,banco,ativa FROM rp_fin_conta WHERE id=? FOR UPDATE',[conta]);if(!validBank(a))fail(422,'Selecione uma conta ativa cadastrada como Banco C6 (336).');
   await run('INSERT INTO rp_c6_config(id,conta_id,autor) VALUES(1,?,?) ON DUPLICATE KEY UPDATE conta_id=VALUES(conta_id),autor=VALUES(autor)',[conta,req.usuario.id]);
   await auditar(req.usuario.id,'c6_configurar_conta',String(conta),req.ip,run);
  });res.json({ok:true});
 }));
 router.get(root+'/titulo/:id',wrap(async(req,res)=>{
  const titulo=id(req.params.id),x=await loadTitle(req,titulo,q,false),rascunho=await drafts(q,titulo),conta=await bankConfig();
  let impedimento='';try{draftCheck(x);if(!conta)fail(409,'Vincule a conta C6 antes de preparar o título.');}catch(e){impedimento=e.message;}
  res.json({rascunho,impedimento,atual:!!rascunho&&rascunho.versao===x.versao&&rascunho.conta===conta?.id&&!impedimento});
 }));
 router.post(root+'/preparar',wrap(async(req,res)=>{
  const titulo=id(req.body?.id),versao=id(req.body?.versao);
  await transaction(async run=>{
   const x=await loadTitle(req,titulo,run,true);if(x.versao!==versao)fail(409,'O título foi alterado. Atualize a lista.');
   const snapshot=draftCheck(x),conta=await bankConfig(run,true);if(!conta)fail(409,'Vincule uma conta C6 ativa.');
   await run('INSERT INTO rp_c6_rascunho(titulo_id,titulo_versao,conta_id,valor,vencimento,autor) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE titulo_versao=VALUES(titulo_versao),conta_id=VALUES(conta_id),valor=VALUES(valor),vencimento=VALUES(vencimento),autor=VALUES(autor)',[titulo,snapshot.versao,conta.id,snapshot.valor,snapshot.vencimento,req.usuario.id]);
   await auditar(req.usuario.id,'c6_preparar_titulo',JSON.stringify({titulo,valor:snapshot.valor,conta:conta.id,versao}),req.ip,run);
  });res.json({ok:true,rascunho:await drafts(q,titulo)});
 }));
 router.post(root+'/testar',wrap(async(req,res)=>{await client.testar();await auditar(req.usuario.id,'c6_sandbox_autenticacao','Autenticação confirmada',req.ip);res.json({ok:true})}));
 router.post(root+'/sandbox/emitir',wrap(async(req,res)=>{
  if(req.body?.confirmado!==true)fail(422,'Confirme que deseja emitir apenas uma cobrança fictícia do sandbox.');
  // Rascunhos e títulos reais nunca fornecem dados ao sandbox.
  const referencia=ref(req.body?.referencia),payload=sandboxPayload(process.env,referencia);
  const [existing]=await q('SELECT '+testCols+' FROM rp_c6_sandbox WHERE referencia=?',[referencia]);
  if(existing)return res.json(publicTest(existing));
  try{await transaction(async run=>{await run("INSERT INTO rp_c6_sandbox(referencia,ativo,status,vencimento,autor) VALUES(?,1,'PENDING',?,?)",[referencia,payload.due_date,req.usuario.id]);await auditar(req.usuario.id,'c6_sandbox_reservar',referencia,req.ip,run);});}
  catch(e){if(e.code==='ER_DUP_ENTRY')fail(409,'Já há uma cobrança de teste em conferência. Consulte-a antes de criar outra.');throw e;}
  try{res.json(await storeResult(req,referencia,await client.emitir(referencia)));}catch(e){await markUnknown(req,referencia);throw e;}
 }));
 router.post(root+'/sandbox/consultar',wrap(async(req,res)=>{const referencia=ref(req.body?.referencia);await getTest(referencia);res.json(await storeResult(req,referencia,await client.consultar(referencia)));}));
 router.post(root+'/sandbox/cancelar',wrap(async(req,res)=>{
  const referencia=ref(req.body?.referencia);if(req.body?.confirmado!==true)fail(422,'Confirme o cancelamento do boleto fictício.');await getTest(referencia);
  const status=await storeResult(req,referencia,await client.consultar(referencia));if(status.status==='CANCELED')return res.json(status);if(status.status!=='CREATED')fail(409,'A cobrança de homologação não está disponível para cancelamento.');
  await client.cancelar(referencia);await auditar(req.usuario.id,'c6_sandbox_cancelar',referencia,req.ip);
  res.json(await storeResult(req,referencia,await client.consultar(referencia)));
 }));
 router.get(root+'/sandbox/:referencia/pdf',wrap(async(req,res)=>{
  const referencia=ref(req.params.referencia),r=await getTest(referencia);if(r.status!=='CREATED')fail(409,'PDF de teste disponível apenas para cobrança emitida e ativa.');
  const current=await storeResult(req,referencia,await client.consultar(referencia));if(current.status!=='CREATED')fail(409,'A cobrança de teste já não está em aberto.');
  const bytes=await client.pdf(referencia);res.attachment('HOMOLOGACAO-NAO-PAGAR-C6-'+referencia+'.pdf').type('application/pdf').send(bytes);
 }));
}
