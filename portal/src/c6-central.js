// Central interna de preparação. Nenhuma rota envia ordens ao banco ou grava baixas.
import {Router} from "express";
import {createHash} from "node:crypto";
import {q,transaction,auditar} from "./db.js";
import {baseLocal} from "./erp-local.js";
import {moduleActions} from "./module-actions.js";
import {podeAcessarMenu} from "./menu-permissoes.js";
import {normalizePayable} from "./oficina/contas-pagar.js";
import {sandboxSettings} from "./oficina/c6-client.js";
const fail=(status,message)=>{throw Object.assign(new Error(message),{status,oficina:true})};
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const clean=(v,n,required=false)=>{if(typeof v!=="string"||v.length>n||/[\x00-\x1f\x7f]/.test(v)||required&&!v.trim())fail(422,"Confira os dados informados.");return v.trim()};
const id=v=>{const n=Number(v);if(!/^[1-9]\d*$/.test(String(v))||!Number.isSafeInteger(n))fail(422,"Identificador inválido.");return n};
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T12:00:00Z").toJSON()?.slice(0,10)===v;
const sha=v=>createHash("sha256").update(v).digest("hex");
const max=999999999999;
const cents=v=>{if(!Number.isSafeInteger(v)||v<=0||v>max)fail(422,"Valor inválido; confira o valor em centavos.");return v};
export function normalizeStatementRow(raw,now=today()){
 const reference=clean(raw?.reference,128,true),day=raw?.date,kind=raw?.type,amount=cents(raw?.amount),description=clean(raw?.description??"",500);
 if(!date(day)||day>now||!["C","D"].includes(kind))fail(422,"Data ou tipo de movimento inválido.");
 return {reference,date:day,type:kind,amount,description,identity:sha(reference)};
}
export function matchStatement(statement,movement){
 return String(statement.conta_id)===String(movement.accountId)&&statement.tipo===movement.type&&Number(statement.valor)===movement.value&&statement.data===movement.date;
}
export function validatePaymentTitle(t,version,amount=null){
 if(!t||Number(t.version)!==Number(version)||!["open","partial"].includes(t.status)||!Number.isSafeInteger(t.balance)||t.balance<=0||t.balance>max||amount!==null&&t.balance!==Number(amount))fail(409,"O título foi alterado, está liquidado ou precisa de conferência. Atualize a solicitação.");
 return t;
}
export function validateApproval(payment,userId){
 if(payment.situacao!=="pendente")fail(409,"A solicitação não está pendente.");
 if(String(payment.solicitante)===String(userId))fail(403,"A aprovação exige outro usuário autorizado. Não é uma ordem bancária.");
}
let ready;
function schema(){return ready??=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_central_agenda (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,titulo_id BIGINT UNSIGNED NOT NULL UNIQUE,titulo_versao INT UNSIGNED NOT NULL,conta_id BIGINT UNSIGNED NOT NULL,fornecedor VARCHAR(240) NOT NULL,valor BIGINT UNSIGNED NOT NULL,vencimento DATE NOT NULL,data_programada DATE NOT NULL,meio VARCHAR(24) NOT NULL,situacao VARCHAR(24) NOT NULL,nota VARCHAR(500) NOT NULL,solicitante BIGINT UNSIGNED NOT NULL,aprovador BIGINT UNSIGNED NULL,revisao INT UNSIGNED NOT NULL DEFAULT 1,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,atualizado TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,INDEX(situacao,data_programada)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_central_extrato (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,conta_id BIGINT UNSIGNED NOT NULL,identidade CHAR(64) CHARACTER SET ascii NOT NULL,referencia VARCHAR(128) NOT NULL,data DATE NOT NULL,tipo CHAR(1) NOT NULL,valor BIGINT UNSIGNED NOT NULL,descricao VARCHAR(500) NOT NULL,origem VARCHAR(24) NOT NULL DEFAULT 'importacao_manual',autor BIGINT UNSIGNED NOT NULL,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY uk_ref(conta_id,identidade),INDEX(conta_id,data)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_central_conciliacao (
 extrato_id BIGINT UNSIGNED PRIMARY KEY,caixa_id BIGINT UNSIGNED NOT NULL UNIQUE,autor BIGINT UNSIGNED NOT NULL,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_c6_central_evento (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,tipo VARCHAR(30) NOT NULL,origem_id BIGINT UNSIGNED NOT NULL,usuario BIGINT UNSIGNED NOT NULL,acao VARCHAR(40) NOT NULL,detalhe TEXT,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(tipo,origem_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
})().catch(e=>{ready=null;throw e});}
const event=(run,req,tipo,origem,acao,detail)=>run("INSERT INTO rp_c6_central_evento(tipo,origem_id,usuario,acao,detalhe) VALUES(?,?,?,?,?)",[tipo,origem,req.usuario.id,acao,JSON.stringify(detail??{})]);
async function config(run=q,lock=false){
 const [a]=await run("SELECT b.id,b.nome,b.banco,b.ativa,DATE_FORMAT(b.data_inicial,'%Y-%m-%d') data_inicial FROM rp_c6_config c JOIN rp_fin_conta b ON b.id=c.conta_id WHERE c.id=1"+(lock?" FOR UPDATE":""));
 return a?.ativa&&/(?:\bc6\b|\b336\b|\bc6bank\b)/i.test(a.banco)?{...a,id:String(a.id)}:null;
}
async function financialPermission(req){
 return await podeAcessarMenu(req.usuario,"contas-pagar")&&(await moduleActions(req.usuario,"contas-pagar")).baixar;
}
async function payableCols(){const b=await baseLocal();if(!b?.resumo?.contas_pagar?.colunas)fail(409,"Base de Contas a Pagar indisponível.");return b.resumo.contas_pagar.colunas;}
async function title(run,n,cols,lock=false){
 const [r]=await run("SELECT r.id,r.versao,r.dados,r.linha_origem FROM rp_erp_registro r WHERE r.id=? AND r.modulo='contas_pagar'"+(lock?" FOR UPDATE":""),[n]);
 if(!r)fail(404,"Título não localizado.");
 return normalizePayable(r,cols);
}
const agendaSelect="SELECT a.*,DATE_FORMAT(a.vencimento,'%Y-%m-%d') vencimento,DATE_FORMAT(a.data_programada,'%Y-%m-%d') data_programada,u.nome solicitante_nome,p.nome aprovador_nome FROM rp_c6_central_agenda a LEFT JOIN usuarios u ON u.id=a.solicitante LEFT JOIN usuarios p ON p.id=a.aprovador";
const statementSelect="SELECT e.*,DATE_FORMAT(e.data,'%Y-%m-%d') data,c.caixa_id FROM rp_c6_central_extrato e LEFT JOIN rp_c6_central_conciliacao c ON c.extrato_id=e.id";
export function mountC6Central(router,{access,ensureBankSchema,columns,ledger}){
 const r=Router();router.use("/c6-central",r);
 r.use(wrap(async(req,res,next)=>{
  req.c6BankLevel=await access(req);await ensureBankSchema();
  const {ensureC6Schema}=await import("./oficina/c6-cobrancas.js");await ensureC6Schema();await schema();
  res.set("Cache-Control","no-store");next();
 }));
 const write=wrap(async(req,_res,next)=>{await access(req,true);next()});
 const pay=wrap(async(req,_res,next)=>{if(!await financialPermission(req))fail(403,"É necessário acesso a Contas a Pagar com autorização para pagamentos.");next()});
 r.get("/",wrap(async(req,res)=>{
  const account=await config(),canPay=await financialPermission(req);
  const [totals]=account?await q("SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN tipo='C' THEN valor ELSE 0 END),0) creditos,COALESCE(SUM(CASE WHEN tipo='D' THEN valor ELSE 0 END),0) debitos FROM rp_c6_central_extrato WHERE conta_id=?",[account.id]):[{}];
  const [reconciled]=account?await q("SELECT COUNT(*) total FROM rp_c6_central_conciliacao c JOIN rp_c6_central_extrato e ON e.id=c.extrato_id WHERE e.conta_id=?",[account.id]):[{}];
  const paymentCount=canPay?await q("SELECT situacao,COUNT(*) total FROM rp_c6_central_agenda GROUP BY situacao"):[];
  res.json({account:account?{id:account.id,nome:account.nome,dataInicial:account.data_inicial}:null,sandboxConfigurado:req.usuario.perfil==="admin"&&sandboxSettings().ready,producaoLiberada:false,capabilities:{extrato:"aguardando_api",pagamentos:"preparacao_interna",boletos:"homologacao",pix:"aguardando_api",checkout:"aguardando_api",conciliacao:"conferencia_manual"},canWrite:req.c6BankLevel==="admin",canPay:canPay&&req.c6BankLevel==="admin",canReadPay:canPay,summary:{total:Number(totals.total||0),creditos:Number(totals.creditos||0),debitos:Number(totals.debitos||0),conciliados:Number(reconciled.total||0)},paymentCount});
 }));
 r.get("/titulos",pay,wrap(async(req,res)=>{
  const term=clean(String(req.query.busca??""),150);if(term.length<2)return res.json([]);
  const cols=await payableCols(),raw=await q("SELECT id,versao,dados,linha_origem FROM rp_erp_registro WHERE modulo='contas_pagar' AND (LOCATE(?,dados)>0 OR CAST(id AS CHAR)=?) ORDER BY id DESC LIMIT 100",[term,term]);
  const rows=[];for(const x of raw){try{const t=normalizePayable(x,cols);if(["open","partial"].includes(t.status)&&t.balance>0)rows.push({id:t.id,version:t.version,supplier:t.supplier,balance:t.balance,due:t.due,document:t.document})}catch{/* títulos inválidos nunca entram como elegíveis */}}
  res.json(rows);
 }));
 r.get("/agenda",pay,wrap(async(req,res)=>{
  const cursor=String(req.query.cursor??"0")==="0"?0:id(req.query.cursor);
  const rows=await q(agendaSelect+" WHERE a.id>? ORDER BY a.id LIMIT 101",[cursor]);
  const page=rows.slice(0,100);res.json({rows:page,next:rows.length>100?String(page.at(-1).id):null});
 }));
 r.post("/agenda",write,pay,wrap(async(req,res)=>{
  const b=req.body??{},n=id(b.titulo),ver=id(b.versao),method=clean(b.meio,24,true),note=clean(b.nota??"",500);
  if(!["Boleto","Pix"].includes(method)||!date(b.data)||b.data<today())fail(422,"Escolha meio e data de programação a partir de hoje.");
  const cols=await payableCols();
  const result=await transaction(async run=>{
   const account=await config(run,true);if(!account)fail(409,"Vincule antes a conta C6 oficial na configuração.");
   const t=validatePaymentTitle(await title(run,n,cols,true),ver);
   const [existing]=await run("SELECT * FROM rp_c6_central_agenda WHERE titulo_id=? FOR UPDATE",[n]);
   if(existing&&existing.situacao!=="cancelada"&&Number(existing.titulo_versao)===t.version&&Number(existing.valor)===t.balance)fail(409,"Já existe solicitação para este título. Use a fila existente.");
   let pid;
   const values=[t.version,account.id,t.supplier.slice(0,240),t.balance,t.due,b.data,method,note,req.usuario.id];
   if(existing){pid=existing.id;await run("UPDATE rp_c6_central_agenda SET titulo_versao=?,conta_id=?,fornecedor=?,valor=?,vencimento=?,data_programada=?,meio=?,nota=?,solicitante=?,situacao='pendente',aprovador=NULL,revisao=revisao+1 WHERE id=?",[...values,pid]);}
   else{const created=await run("INSERT INTO rp_c6_central_agenda(titulo_id,titulo_versao,conta_id,fornecedor,valor,vencimento,data_programada,meio,nota,solicitante,situacao) VALUES(?,?,?,?,?,?,?,?,?,?,'pendente')",[n,...values]);pid=created.insertId}
   await event(run,req,"agenda",pid,"solicitada",{titulo:n,versao:t.version,valor:t.balance,conta:account.id,data:b.data,meio:method,nota:note});
   await auditar(req.usuario.id,"c6_preparar_pagamento",String(pid),req.ip,run);return String(pid)
  });
  res.json({id:result,transmitido:false});
 }));
 r.post("/agenda/:id/decidir",write,pay,wrap(async(req,res)=>{
  const n=id(req.params.id),revision=id(req.body?.revisao),action=req.body?.acao,note=clean(req.body?.nota??"",500,true);
  if(!["aprovar","cancelar"].includes(action)||req.body?.confirmado!==true)fail(422,"Confirme a decisão interna.");
  const cols=await payableCols();
  await transaction(async run=>{
   const [p]=await run("SELECT *,DATE_FORMAT(data_programada,'%Y-%m-%d') data_programada FROM rp_c6_central_agenda WHERE id=? FOR UPDATE",[n]);
   if(!p||Number(p.revisao)!==revision||p.situacao==="cancelada")fail(409,"Solicitação alterada. Atualize a fila.");
   if(action==="aprovar"){
    validateApproval(p,req.usuario.id);
    const account=await config(run,true);if(!account||account.id!==String(p.conta_id)||p.data_programada<today())fail(409,"Conta ou data de programação alterada. Prepare novamente.");
    validatePaymentTitle(await title(run,p.titulo_id,cols,true),p.titulo_versao,p.valor);
   }
   await run("UPDATE rp_c6_central_agenda SET situacao=?,aprovador=?,revisao=revisao+1 WHERE id=?",[action==="aprovar"?"aprovada":"cancelada",action==="aprovar"?req.usuario.id:null,n]);
   await event(run,req,"agenda",n,action==="aprovar"?"aprovada_internamente":"cancelada_internamente",{nota:note,transmitido:false});await auditar(req.usuario.id,"c6_decisao_interna",String(n),req.ip,run);
  });res.json({ok:true,transmitido:false});
 }));
 r.get("/agenda/:id/historico",pay,wrap(async(req,res)=>res.json(await q("SELECT e.acao,e.detalhe,e.criado,u.nome FROM rp_c6_central_evento e LEFT JOIN usuarios u ON u.id=e.usuario WHERE tipo='agenda' AND origem_id=? ORDER BY e.id DESC",[id(req.params.id)]))));
 r.get("/extrato",wrap(async(req,res)=>{
  const account=await config();if(!account)return res.json({rows:[],next:null});
  const cursor=String(req.query.cursor??"0")==="0"?0:id(req.query.cursor);
  const rows=await q(statementSelect+" WHERE e.conta_id=? AND e.id>? ORDER BY e.id LIMIT 101",[account.id,cursor]);const page=rows.slice(0,100);
  res.json({rows:page,next:rows.length>100?String(page.at(-1).id):null});
 }));
 r.post("/extrato/importar",write,wrap(async(req,res)=>{
  const raw=req.body?.rows;if(!Array.isArray(raw)||!raw.length||raw.length>100||req.body?.confirmado!==true)fail(422,"Confirme até 100 movimentos extraídos da conta.");
  const rows=raw.map(x=>normalizeStatementRow(x));if(new Set(rows.map(r=>r.identity)).size!==rows.length)fail(422,"O arquivo contém referências repetidas.");
  const out=await transaction(async run=>{
   const account=await config(run,true);if(!account)fail(409,"Vincule antes a conta C6 oficial.");
   let inserted=0,duplicates=0;
   for(const row of rows){
    if(row.date<account.data_inicial)fail(422,"Há movimento anterior à data de abertura do saldo cadastrado.");
    const [old]=await run("SELECT id,DATE_FORMAT(data,'%Y-%m-%d') data,tipo,valor,descricao FROM rp_c6_central_extrato WHERE conta_id=? AND identidade=? FOR UPDATE",[account.id,row.identity]);
    if(old){if(old.data!==row.date||old.tipo!==row.type||Number(old.valor)!==row.amount||old.descricao!==row.description)fail(409,"Referência já importada com dados divergentes.");duplicates++;continue}
    const result=await run("INSERT INTO rp_c6_central_extrato(conta_id,identidade,referencia,data,tipo,valor,descricao,autor) VALUES(?,?,?,?,?,?,?,?)",[account.id,row.identity,row.reference,row.date,row.type,row.amount,row.description,req.usuario.id]);
    await event(run,req,"extrato",result.insertId,"importado_manualmente",{referencia:row.reference});inserted++;
   }
   await auditar(req.usuario.id,"c6_importar_extrato_manual",JSON.stringify({inserted,duplicates}),req.ip,run);return {inserted,duplicates};
  });res.json(out);
 }));
 r.get("/extrato/:id/candidatos",wrap(async(req,res)=>{
  const account=await config();if(!account)fail(409,"Conta C6 não vinculada.");
  const [e]=await q(statementSelect+" WHERE e.id=? AND e.conta_id=?",[id(req.params.id),account.id]);if(!e)fail(404,"Movimento não encontrado.");
  if(e.caixa_id)return res.json([]);
  const c=await columns();const mov=await ledger(q,c),links=await q("SELECT caixa_id FROM rp_c6_central_conciliacao");const used=new Set(links.map(x=>String(x.caixa_id)));
  res.json(mov.filter(m=>matchStatement(e,m)&&!used.has(String(m.id))).slice(0,100));
 }));
 r.post("/extrato/:id/conciliar",write,wrap(async(req,res)=>{
  const n=id(req.params.id),cash=id(req.body?.caixa);if(req.body?.confirmado!==true)fail(422,"Confirme a correspondência com o movimento já contabilizado.");
  const c=await columns();
  await transaction(async run=>{
   const account=await config(run,true);if(!account)fail(409,"Conta C6 não vinculada.");
   const [e]=await run("SELECT id,conta_id,DATE_FORMAT(data,'%Y-%m-%d') data,tipo,valor FROM rp_c6_central_extrato WHERE id=? AND conta_id=? FOR UPDATE",[n,account.id]);if(!e)fail(404,"Movimento não encontrado.");
   const [linked]=await run("SELECT extrato_id FROM rp_c6_central_conciliacao WHERE extrato_id=? OR caixa_id=? FOR UPDATE",[n,cash]);if(linked)fail(409,"Uma das movimentações já foi conciliada.");
   const [erp]=await run("SELECT id FROM rp_erp_registro WHERE id=? AND modulo='caixa_bancos' FOR UPDATE",[cash]);if(!erp)fail(404,"Lançamento ERP não localizado.");
   const m=(await ledger(run,c)).find(x=>String(x.id)===String(cash));if(!m||!matchStatement(e,m))fail(409,"Conta, data, tipo ou valor divergente.");
   await run("INSERT INTO rp_c6_central_conciliacao(extrato_id,caixa_id,autor) VALUES(?,?,?)",[n,cash,req.usuario.id]);
   await event(run,req,"extrato",n,"conciliado_internamente",{caixa:cash});await auditar(req.usuario.id,"c6_conciliacao_manual",JSON.stringify({n,cash}),req.ip,run);
  });res.json({ok:true,baixaGerada:false});
 }));
 r.use((error,req,res,next)=>error?.status>=400&&error.status<500?res.status(error.status).json({erro:error.message}):next(error));
}
