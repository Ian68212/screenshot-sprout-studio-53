import express from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import {randomBytes,randomUUID} from "node:crypto";
import {fileTypeFromBuffer} from "file-type";
import {q,transaction,auditar} from "./db.js";
import {schema,materialize,project} from "./oficina/contas-receber.js";
import {clienteDoFinanceiro} from "./oficina/clientes.js";
import {falha,idValido,diaLocal,dataValida,lerJson,totalServicos,descricaoFiscal,confirmarRecebimentoProposta} from "./proposta-regras.js";

let ready;
export function ensurePropostaFinanceiro(){return ready??=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS rp_proposta_oficial (
 proposta_id BIGINT UNSIGNED PRIMARY KEY, numero VARCHAR(50) NOT NULL UNIQUE,
 cliente_id BIGINT UNSIGNED NOT NULL, titulo_id BIGINT UNSIGNED NULL UNIQUE,
 token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
 pix TEXT NULL, pix_saldo BIGINT UNSIGNED NULL, boleto_saldo BIGINT UNSIGNED NULL,
 enviada_em DATETIME NULL, enviado_por BIGINT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_proposta_pagamento_arquivo (
 proposta_id BIGINT UNSIGNED NOT NULL, tipo VARCHAR(18) NOT NULL,
 mime VARCHAR(80) NOT NULL, conteudo MEDIUMBLOB NOT NULL, autor BIGINT NULL,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(proposta_id,tipo)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_proposta_recebimento_financeiro (
 proposta_id BIGINT UNSIGNED PRIMARY KEY, titulo_id BIGINT UNSIGNED NOT NULL UNIQUE,
 recebido_por BIGINT UNSIGNED NOT NULL, recebido_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
})().catch(e=>{ready=null;throw e;});}
export const linkPagamento=token=>"/colaborador/pagamento-proposta.html#"+token;
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:8*1024*1024,fields:0,parts:2}}).single("arquivo");
const receberArquivo=(req,res,next)=>upload(req,res,e=>e?res.status(422).json({erro:"Envie um arquivo de até 8 MB."}):next());
async function arquivoValido(req,tipos){
 const bytes=req.file?.buffer;
 const mime=bytes&&(await fileTypeFromBuffer(bytes).catch(()=>null))?.mime;
 if(!mime||!tipos.includes(mime))falha(422,"Formato de arquivo não permitido.");
 return {bytes,mime};
}
export async function enviarProposta(req){
 await ensurePropostaFinanceiro();
 const id=idValido(req.params.id),sch=await schema(),vencimento=req.body?.vencimento;
 return transaction(async run=>{
  // O bloqueio da base segue a mesma ordem de criação dos títulos do ERP.
  await run("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
  const [p]=await run("SELECT * FROM propostas_comerciais WHERE id=? FOR UPDATE",[id]);
  if(!p||(String(p.usuario_id)!==String(req.usuario.id)&&req.usuario.perfil!=="admin"))falha(404,"Proposta não encontrada.");
  const [o]=await run("SELECT * FROM rp_proposta_oficial WHERE proposta_id=? FOR UPDATE",[id]);
  if(!o)falha(409,"Salve a proposta com um cliente cadastrado antes de encaminhar.");
  if(o.titulo_id){
   const [t]=await run("SELECT id FROM rp_erp_registro WHERE modulo='contas_receber' AND id=?",[o.titulo_id]);
   if(!t)falha(409,"O título vinculado foi removido; solicite revisão financeira.");
   return {id,tituloId:o.titulo_id,link:linkPagamento(o.token),existente:true};
  }
  if(p.status!=="finalizada")falha(409,"Finalize a proposta antes de encaminhar.");
  if(!dataValida(vencimento))falha(422,"Informe o vencimento da cobrança.");
  const c=await clienteDoFinanceiro(run,{},o.cliente_id);
  if(!c||!c.documento)falha(409,"O cliente não está ativo ou não possui documento no cadastro.");
  const original=lerJson(p.cliente_json);
  if(!original||String(original.documento).replace(/\W/g,"")!==String(c.documento).replace(/\W/g,"")||original.nome!==String(c.nome).trim().slice(0,190))falha(409,"O cadastro do cliente mudou. Abra e salve a proposta novamente antes de encaminhar.");
  const itens=lerJson(p.itens_json),valor=totalServicos(itens);
  const d=materialize({cliente:c.nome,fantasia:c.fantasia||"",documento:c.documento,numero:o.numero,
    historico:("Proposta "+o.numero+" · "+p.titulo).slice(0,220),categoria:"Serviços",
    tipoPagamento:"",emissao:diaLocal(),vencimento,valor,email:(c.email||"").slice(0,150),
    telefone:(c.telefone||"").slice(0,150),observacoes:descricaoFiscal(itens).slice(0,1000)},sch.cols,sch.map);
  const ins=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contas_receber',?,?)",[JSON.stringify(d),randomUUID()]);
  const token=randomBytes(32).toString("hex");
  await run("UPDATE rp_proposta_oficial SET titulo_id=?,token=?,enviada_em=NOW(),enviado_por=? WHERE proposta_id=?",[ins.insertId,token,req.usuario.id,id]);
  await auditar(req.usuario.id,"proposta_enviada_cr",o.numero+" · título "+ins.insertId,req.ip,run);
  return {id,tituloId:ins.insertId,link:linkPagamento(token)};
 });
}
function token(req){const t=/^Bearer ([a-f0-9]{64})$/.exec(req.get("Authorization")||"");if(!t)falha(404,"Protocolo não encontrado.");return t[1];}
async function porToken(t,run=q){const [o]=await run("SELECT proposta_id,titulo_id FROM rp_proposta_oficial WHERE token=? AND titulo_id IS NOT NULL",[t]);if(!o)falha(404,"Protocolo não encontrado.");return o;}
async function detalhes(run,titulo,sch,lock=false){
 const [r]=await run("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo='contas_receber' AND id=?"+(lock?" FOR UPDATE":""),[titulo]);
 if(!r)falha(404,"Cobrança indisponível.");
 const [o]=await run("SELECT o.*,p.titulo,p.itens_json FROM rp_proposta_oficial o JOIN propostas_comerciais p ON p.id=o.proposta_id WHERE o.titulo_id=?"+(lock?" FOR UPDATE":""),[titulo]);
 if(!o)falha(404,"Proposta não localizada.");
 const x=project(r,sch.cols,sch.map,{}, {type:"proposta",label:"Proposta "+o.numero});
 const a=await run("SELECT tipo,criado_em FROM rp_proposta_pagamento_arquivo WHERE proposta_id=?",[o.proposta_id]);
 return {o,x,comprovante:a.find(i=>i.tipo==="comprovante"),boleto:a.some(i=>i.tipo==="boleto")&&Number(o.boleto_saldo)===x.saldo};
}
function aberto(x){return !x.revisar&&x.aberta&&x.saldo>0;}
function publico(d){
 const {o,x,comprovante,boleto}=d;
 return {numero:o.numero,titulo:o.titulo,cliente:x.cliente,valor:x.valor,saldo:x.saldo,vencimento:x.vencimento,
  situacao:x.situacao,comprovante:!!comprovante,podeAnexar:aberto(x)&&!comprovante,
  boleto:aberto(x)&&boleto,pix:aberto(x)&&Number(o.pix_saldo)===x.saldo?o.pix||"":""};
}
function financeiro(d,recebidoFinanceiroEm){return {...publico(d),recebidoFinanceiro:!!recebidoFinanceiroEm,recebidoFinanceiroEm:recebidoFinanceiroEm||null,link:linkPagamento(d.o.token),descricao:descricaoFiscal(lerJson(d.o.itens_json)),comprovanteEm:d.comprovante?.criado_em||null};}
const extensao=m=>({"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg","image/webp":"webp"})[m];
async function download(run,res,id,tipo){
 const [f]=await run("SELECT mime,conteudo FROM rp_proposta_pagamento_arquivo WHERE proposta_id=? AND tipo=?",[id,tipo]);
 if(!f)falha(404,"Arquivo indisponível.");
 res.set("Cache-Control","no-store").attachment(tipo+"-"+id+"."+extensao(f.mime)).type(f.mime).send(f.conteudo);
}
export const propostaPagamentoPublico=express.Router();
propostaPagamentoPublico.use(rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false}),(_req,res,next)=>{res.set("Cache-Control","no-store").set("Referrer-Policy","no-referrer");next();});
propostaPagamentoPublico.get("/",wrap(async(req,res)=>{
 await ensurePropostaFinanceiro();const o=await porToken(token(req));
 res.json(publico(await detalhes(q,o.titulo_id,await schema())));
}));
propostaPagamentoPublico.get("/boleto",wrap(async(req,res)=>{
 await ensurePropostaFinanceiro();const o=await porToken(token(req)),sch=await schema();
 const d=await detalhes(q,o.titulo_id,sch);
 if(!aberto(d.x)||!d.boleto)falha(409,"Não há boleto válido disponibilizado para o saldo atual.");
 await download(q,res,o.proposta_id,"boleto");
}));
propostaPagamentoPublico.post("/comprovante",(req,res,next)=>{
 if(req.get("X-Portal")!=="1")return res.status(403).json({erro:"Requisição inválida."});try{token(req);next()}catch(e){next(e)}
},receberArquivo,wrap(async(req,res)=>{
 await ensurePropostaFinanceiro();
 const o=await porToken(token(req)),sch=await schema(),{bytes,mime}=await arquivoValido(req,["application/pdf","image/png","image/jpeg","image/webp"]);
 await transaction(async run=>{
  const d=await detalhes(run,o.titulo_id,sch,true);
  if(!aberto(d.x)||d.comprovante)falha(409,"Não é possível anexar novo comprovante a esta cobrança.");
  await run("INSERT INTO rp_proposta_pagamento_arquivo(proposta_id,tipo,mime,conteudo) VALUES(?,'comprovante',?,?)",[o.proposta_id,mime,bytes]);
  await auditar(null,"proposta_comprovante_cliente",d.o.numero,req.ip,run);
 });
 res.status(201).json({ok:true});
}));
propostaPagamentoPublico.use((e,_req,res,_next)=>res.status(e.status||500).json({erro:e.status?e.message:"Não foi possível consultar a cobrança."}));
export function mountPropostaFinanceiro(router,root){
 const perm=(req,write=false)=>{
  if(!req.usuario?.ativo||req.usuario.senha_provisoria||!req.of?.["contas-receber"]||(write&&req.usuario.perfil!=="admin"&&!req.of.receberValor))falha(403,"Operação financeira não autorizada.");
 };
 const setup=async(req,write)=>{perm(req,write);await ensurePropostaFinanceiro();return {id:idValido(req.params.id),sch:await schema()};};
 router.get(root+"/proposta/:id",wrap(async(req,res)=>{
  const {id,sch}=await setup(req,false),d=await detalhes(q,id,sch);
  const [rf]=await q("SELECT recebido_em FROM rp_proposta_recebimento_financeiro WHERE proposta_id=? AND titulo_id=?",[d.o.proposta_id,id]);
  res.set("Cache-Control","no-store").json(financeiro(d,rf?.recebido_em));
 }));
 router.post(root+"/proposta/:id/recebido",wrap(async(req,res)=>{
  perm(req,true);await ensurePropostaFinanceiro();
  const id=idValido(req.params.id);
  const r=await transaction(run=>confirmarRecebimentoProposta(run,id,req.usuario.id,req.ip,auditar));
  res.set("Cache-Control","no-store").json({ok:true,...r});
 }));
 router.post(root+"/proposta/:id/pix",wrap(async(req,res)=>{
  const {id,sch}=await setup(req,true),pix=String(req.body?.pix??"").trim();
  if(pix.length>1000)falha(422,"Informe instruções Pix de até 1.000 caracteres.");
  await transaction(async run=>{const d=await detalhes(run,id,sch,true);if(!aberto(d.x))falha(409,"Título não está em aberto.");
   await run("UPDATE rp_proposta_oficial SET pix=?,pix_saldo=? WHERE proposta_id=?",[pix,d.x.saldo,d.o.proposta_id]);await auditar(req.usuario.id,"proposta_pix_atualizado",d.o.numero,req.ip,run);
  });res.json({ok:true});
 }));
 router.post(root+"/proposta/:id/boleto",wrap(async(req,_res,next)=>{perm(req,true);next()}),receberArquivo,wrap(async(req,res)=>{
  const {id,sch}=await setup(req,true),{bytes,mime}=await arquivoValido(req,["application/pdf"]);
  await transaction(async run=>{const d=await detalhes(run,id,sch,true);if(!aberto(d.x))falha(409,"Título não está em aberto.");
   await run("INSERT INTO rp_proposta_pagamento_arquivo(proposta_id,tipo,mime,conteudo,autor) VALUES(?,'boleto',?,?,?) ON DUPLICATE KEY UPDATE mime=VALUES(mime),conteudo=VALUES(conteudo),autor=VALUES(autor),criado_em=CURRENT_TIMESTAMP",[d.o.proposta_id,mime,bytes,req.usuario.id]);
   await run("UPDATE rp_proposta_oficial SET boleto_saldo=? WHERE proposta_id=?",[d.x.saldo,d.o.proposta_id]);await auditar(req.usuario.id,"proposta_boleto_anexado",d.o.numero,req.ip,run);
  });res.json({ok:true});
 }));
 router.get(root+"/proposta/:id/comprovante",wrap(async(req,res)=>{
  const {id,sch}=await setup(req,false),d=await detalhes(q,id,sch);await download(q,res,d.o.proposta_id,"comprovante");
 }));
}
