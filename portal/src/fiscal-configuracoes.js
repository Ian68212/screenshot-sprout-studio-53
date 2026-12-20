import { q, transaction, auditar } from "./db.js";
import { randomBytes, createCipheriv } from "node:crypto";
import { emitenteProducao } from "./emitente-producao.js";

export const NATUREZA_TIPOS=Object.freeze(["Venda","Remessa","Retorno","Devolução","Complementar","Entrada"]);
const fretes=new Set(["","0","1","2","3","4","9"]),presencas=new Set(["","0","1","2","3","4","5","9"]),ambientes=new Set(["producao","homologacao"]);
const provedoresNfse=new Set(["","giss","nacional"]),regimesNfse=new Set(["","normal","presumido","real","simples","mei"]);
const grupos=["combustiveis","armamentos","veiculos","bebidas","transportadora"];
const ufs=new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const plain=(v,max,multiline=false)=>typeof v==="string"&&v.length<=max&&!(multiline?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(v);
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bool=v=>typeof v==="boolean";
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=100;
export const EMAIL_PADRAO=Object.freeze({assunto:"NF-e [NUMERO_NF]",cc:"",mensagem:"Olá, [NOME_DESTINATARIO]!\n\nSegue o XML da NF-e nº [NUMERO_NF], série [SERIE].\n\nAtenciosamente,\n[NOME_EMPRESA]"});
export function fiscalDefaults(){
 return {frete:"",presenca:"",naturezas:Object.fromEntries(NATUREZA_TIPOS.map(k=>[k,""])),
 nfe:{ambiente:"producao",exibirTotais:true,especie:"",abrirRetencoes:false,autorizados:[],impressao:{primeira:0,demais:0,canhoto:true},email:{...EMAIL_PADRAO}},
 nfce:{ambiente:"homologacao",grupos:Object.fromEntries(grupos.map(k=>[k,false])),autorizados:[]},
 nfse:{ambiente:"producao",provedor:"",regime:"",loteMaximo:100,inscricaoMunicipal:"",serieRps:"",proximoRps:"",itemListaServico:"14.05",codigoTributacaoMunicipio:"449",codigoNbs:"120029000",aliquotaIss:"4.00"}};
}
function contatos(value){
 if(!Array.isArray(value)||value.length>10)return null;
 const result=[],seen=new Set();
 for(const x of value){
  if(!exact(x,["nome","documento"])||!plain(x.nome,120)||!x.nome.trim()||!plain(x.documento,24)||!/^[0-9./ -]+$/.test(x.documento))return null;
  const documento=x.documento.replace(/\D/g,"");
  if(!/^(?:\d{11}|\d{14})$/.test(documento)||/^(\d)\1+$/.test(documento)||seen.has(documento))return null;
  seen.add(documento);result.push({nome:x.nome.trim(),documento});
 }
 return result;
}
export function validarConfiguracaoFiscal(input){
 if(!obj(input)||Object.keys(input).some(k=>!["frete","presenca","naturezas","nfe","nfce","nfse"].includes(k)))return null;
 if(!fretes.has(input.frete)||!presencas.has(input.presenca)||!exact(input.naturezas,NATUREZA_TIPOS))return null;
 const out=fiscalDefaults();out.frete=input.frete;out.presenca=input.presenca;
 for(const key of NATUREZA_TIPOS){
  const v=input.naturezas[key];if(!plain(v,60))return null;out.naturezas[key]=v.trim();
 }
 if(Object.hasOwn(input,"nfe")){
  const n=input.nfe;
  if(!exact(n,["ambiente","exibirTotais","especie","abrirRetencoes","autorizados","impressao","email"])||!ambientes.has(n.ambiente)||!bool(n.exibirTotais)||!bool(n.abrirRetencoes)||!plain(n.especie,60))return null;
  const a=contatos(n.autorizados),p=n.impressao,e=n.email;
  if(!a||!exact(p,["primeira","demais","canhoto"])||!count(p.primeira)||!count(p.demais)||!bool(p.canhoto))return null;
  if(!exact(e,["assunto","cc","mensagem"])||!plain(e.assunto,160)||!e.assunto.trim()||!plain(e.cc,254)||e.cc&&!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e.cc)||!plain(e.mensagem,5000,true)||!e.mensagem.trim())return null;
  out.nfe={ambiente:n.ambiente,exibirTotais:n.exibirTotais,especie:n.especie.trim(),abrirRetencoes:n.abrirRetencoes,autorizados:a,impressao:{primeira:p.primeira,demais:p.demais,canhoto:p.canhoto},email:{assunto:e.assunto.trim(),cc:e.cc.trim(),mensagem:e.mensagem.trim()}};
 }
 if(Object.hasOwn(input,"nfse")){
  const n=input.nfse;
  const keys=["ambiente","provedor","regime","loteMaximo","inscricaoMunicipal","serieRps","proximoRps","itemListaServico","codigoTributacaoMunicipio","codigoNbs","aliquotaIss"];
  if(!exact(n,keys)||!ambientes.has(n.ambiente)||!provedoresNfse.has(n.provedor)||!regimesNfse.has(n.regime)||!Number.isSafeInteger(n.loteMaximo)||n.loteMaximo<1||n.loteMaximo>100)return null;
  if(!plain(n.inscricaoMunicipal,30)||!plain(n.serieRps,5)||!plain(n.proximoRps,15)||!plain(n.itemListaServico,20)||!plain(n.codigoTributacaoMunicipio,30)||!plain(n.codigoNbs,20)||!plain(n.aliquotaIss,10))return null;
  if(n.serieRps&&!/^[A-Za-z0-9]{1,5}$/.test(n.serieRps))return null;
  if(n.proximoRps&&!/^[1-9]\d{0,14}$/.test(n.proximoRps))return null;
  if(n.itemListaServico&&!/^\d{2}\.\d{2}$/.test(n.itemListaServico))return null;
  if(n.codigoNbs&&!/^\d{9}$/.test(n.codigoNbs))return null;
  if(n.aliquotaIss&&!/^\d{1,2}(?:\.\d{1,4})?$/.test(n.aliquotaIss))return null;
  out.nfse={ambiente:n.ambiente,provedor:n.provedor,regime:n.regime,loteMaximo:n.loteMaximo,inscricaoMunicipal:n.inscricaoMunicipal.trim(),serieRps:n.serieRps.trim(),proximoRps:n.proximoRps.trim(),itemListaServico:n.itemListaServico.trim(),codigoTributacaoMunicipio:n.codigoTributacaoMunicipio.trim(),codigoNbs:n.codigoNbs.trim(),aliquotaIss:n.aliquotaIss.trim()};
 }
 if(Object.hasOwn(input,"nfce")){
  const n=input.nfce;
  if(!exact(n,["ambiente","grupos","autorizados"])||!ambientes.has(n.ambiente)||!exact(n.grupos,grupos)||!grupos.every(k=>bool(n.grupos[k])))return null;
  const a=contatos(n.autorizados);if(!a)return null;
  out.nfce={ambiente:n.ambiente,grupos:Object.fromEntries(grupos.map(k=>[k,n.grupos[k]])),autorizados:a};
 }
 return out;
}
let ready;
async function ensure(){
 if(!ready)ready=(async()=>{
  await q("CREATE TABLE IF NOT EXISTS rp_fiscal_configuracao (id TINYINT UNSIGNED PRIMARY KEY, dados LONGTEXT NOT NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_por BIGINT UNSIGNED NULL, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  await q("INSERT IGNORE INTO rp_fiscal_configuracao(id,dados) VALUES(1,?)",[JSON.stringify(fiscalDefaults())]);
 })().catch(e=>{ready=null;throw e;});
 return ready;
}
function decode(row){
 const v=validarConfiguracaoFiscal(JSON.parse(row.dados));
 if(!v||!Number.isSafeInteger(Number(row.versao)))throw Error("Configuração fiscal inválida na base. Confira o cadastro.");
 return {dados:v,versao:Number(row.versao)};
}
export async function lerConfiguracaoFiscal(){
 await ensure();
 const [row]=await q("SELECT dados,versao FROM rp_fiscal_configuracao WHERE id=1");
 const result=decode(row);
 try{
  if((await emitenteProducao())==="26764054000117"){
   const n=result.dados.nfse;
   if(!n.provedor)n.provedor="giss";
   if(!n.regime)n.regime="normal";
   if(!n.inscricaoMunicipal)n.inscricaoMunicipal="168294";
   if(!n.serieRps)n.serieRps="NFSe";
   if(!n.proximoRps)n.proximoRps="1";
   if(!n.itemListaServico||n.itemListaServico==="14.05.02")n.itemListaServico="14.05";
   if(!n.codigoTributacaoMunicipio)n.codigoTributacaoMunicipio="449";
   if(!n.codigoNbs||n.codigoNbs==="1.2002.90.00")n.codigoNbs="120029000";
   if(!n.aliquotaIss)n.aliquotaIss="4.00";
  }
 }catch{}
 return result;
}
function cscKey(){
 const raw=String(process.env.FISCAL_CSC_KEY||"").trim();
 return /^[a-fA-F0-9]{64}$/.test(raw)?Buffer.from(raw,"hex"):null;
}
let cscReady;
async function ensureCsc(){
 if(!cscReady)cscReady=q("CREATE TABLE IF NOT EXISTS rp_fiscal_nfce_csc (uf CHAR(2) NOT NULL, ambiente VARCHAR(15) NOT NULL, identificador VARCHAR(6) NOT NULL, cifra TEXT NOT NULL, iv CHAR(24) NOT NULL, tag CHAR(32) NOT NULL, atualizado_por BIGINT UNSIGNED NOT NULL, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY(uf,ambiente,identificador)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{cscReady=null;throw e;});
 return cscReady;
}
export function validarCsc(value,remove=false){
 if(!exact(value,remove?["uf","ambiente","identificador"]:["uf","ambiente","identificador","csc"])||!ufs.has(value.uf)||!ambientes.has(value.ambiente)||typeof value.identificador!=="string"||!/^\d{1,6}$/.test(value.identificador)||Number(value.identificador)<1)return null;
 if(!remove&&(!plain(value.csc,120)||value.csc.length<6||/\s/.test(value.csc)))return null;
 return {...value,identificador:String(Number(value.identificador))};
}
function encryptCsc(value,key){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
 cipher.setAAD(Buffer.from(["nfce65",value.uf,value.ambiente,value.identificador].join("|")));
 const cifra=Buffer.concat([cipher.update(value.csc,"utf8"),cipher.final()]);
 return [cifra.toString("base64"),iv.toString("hex"),cipher.getAuthTag().toString("hex")];
}
export function mountConfiguracoesFiscais(router,wrap){
 const url="/fiscal/central/configuracoes";
 const allowed=req=>req.usuario?.ativo&&req.usuario.perfil==="admin"&&!req.usuario.senha_provisoria;
 router.get(url,wrap(async(req,res)=>{
  if(!allowed(req) && !req.fiscalAccess?.acesso)return res.sendStatus(403);
  res.set("Cache-Control","private, no-store");res.json(await lerConfiguracaoFiscal());
 }));
 router.post(url,wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  const raw=req.body?.dados,data=validarConfiguracaoFiscal(raw),version=req.body?.versao;
  if(!data||!Number.isSafeInteger(version)||version<1)return res.status(422).json({erro:"Confira os campos, limites e opções das configurações fiscais."});
  await ensure();
  const saved=await transaction(async run=>{
   const [row]=await run("SELECT dados,versao FROM rp_fiscal_configuracao WHERE id=1 FOR UPDATE"),old=decode(row);
   if(old.versao!==version)return null;
   // Compatibilidade com clientes antigos e migração sem sobrescrever preferências.
   for(const k of ["nfe","nfce","nfse"])if(!Object.hasOwn(raw,k))data[k]=old.dados[k];
   await run("UPDATE rp_fiscal_configuracao SET dados=?,versao=versao+1,atualizado_por=? WHERE id=1",[JSON.stringify(data),req.usuario.id]);
   await auditar(req.usuario.id,"fiscal_configuracao_atualizada","Preferências NF-e/NFC-e",req.ip,run);
   return {dados:data,versao:version+1};
  });
  if(!saved)return res.status(409).json({erro:"Configurações alteradas em outra sessão. Reabra a janela e confira a versão atual."});
  res.json(saved);
 }));
 router.get(url+"/csc",wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  res.set("Cache-Control","private, no-store");
  const key=cscKey();const configured=!!key;key?.fill(0);
  await ensureCsc();
  const rows=await q("SELECT uf,ambiente,identificador,atualizado_em FROM rp_fiscal_nfce_csc ORDER BY uf,ambiente,identificador");
  res.json({configurado:configured,registros:rows});
 }));
 router.post(url+"/csc",wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  const value=validarCsc(req.body);if(!value)return res.status(422).json({erro:"Confira UF, ambiente, ID e CSC."});
  const key=cscKey();if(!key)return res.status(409).json({erro:"Configure a chave de criptografia fiscal no servidor antes de cadastrar o CSC."});
  try{
   const encrypted=encryptCsc(value,key);delete req.body.csc;
   await ensureCsc();
   await transaction(async run=>{
    await run("INSERT INTO rp_fiscal_nfce_csc(uf,ambiente,identificador,cifra,iv,tag,atualizado_por) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE cifra=VALUES(cifra),iv=VALUES(iv),tag=VALUES(tag),atualizado_por=VALUES(atualizado_por),atualizado_em=CURRENT_TIMESTAMP",[value.uf,value.ambiente,value.identificador,...encrypted,req.usuario.id]);
    await auditar(req.usuario.id,"fiscal_csc_configurado",value.uf+"/"+value.ambiente+"/"+value.identificador,req.ip,run);
   });
   res.json({ok:true});
  }finally{key.fill(0);delete value.csc;delete req.body.csc;}
 }));
 router.post(url+"/csc/remover",wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  const v=validarCsc(req.body,true);if(!v)return res.sendStatus(422);
  await ensureCsc();
  await transaction(async run=>{
   await run("DELETE FROM rp_fiscal_nfce_csc WHERE uf=? AND ambiente=? AND identificador=?",[v.uf,v.ambiente,v.identificador]);
   await auditar(req.usuario.id,"fiscal_csc_removido",v.uf+"/"+v.ambiente+"/"+v.identificador,req.ip,run);
  });res.json({ok:true});
 }));
}
