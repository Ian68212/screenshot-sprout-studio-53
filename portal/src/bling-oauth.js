import multer from "multer";
import { request as sefazHttpsRequest } from "node:https";
import { Router } from "express";
import crypto from "node:crypto";
import { q, pool, transaction, auditar } from "./db.js";
import { exigir } from "./auth.js";
import { resolverAcessoBling } from "./menu-permissoes.js";
import { blingResourcePermission } from "./bling-access.js";
import { createBlingClient } from "./bling-client.js";
import { cents, compareFinanceRows, isBlingId, financeCsv, financeDueDateQuery, financeOpenTotals, isBlingDate, isFinancePeriod, isFinanceResource, isOpenFinance, reuseClosedFinanceDetails } from "./bling-finance.js";
import { mountBlingFinance } from "./bling-finance-routes.js";
import { mountBlingOrders } from "./bling-order-routes.js";
import { mountServiceOrders, serviceOrderFilters } from "./bling-service-order-routes.js";
import { mountServiceOperations } from "./service-order-operations.js";
import { mountBlingPhotos } from "./bling-photo-routes.js";
import { archivedOrder, ensureHistory } from "./erp-historico-db.js";
import { mountServiceOrderDocuments } from "./service-order-documents.js";
import { mountBlingRegistry } from "./bling-registry.js";
import { parseContactForm, mountContactExtras, saveExtra } from "./bling-contact-extra.js";
import { fullContactPayload, cepAddress, contactPayload, normalizeCnpj, normalizeCpf, productPayload } from "./bling-catalog.js";
import { catalogProduct, mountProductView } from "./bling-product-view.js";
import { createProductSync } from "./bling-product-sync.js";
import { mountBlingOutgoingNfe } from "./bling-nfe-routes.js";
import { readBlingFiscalDocument } from "./bling-fiscal.js";
import { salesPeriods, summarizeCashMovements, summarizeSales } from "./bling-reports.js";
export const blingRouter = Router();
const admin=exigir("admin.usuarios");
blingRouter.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.usuario?.senha_provisoria) return res.status(403).json({ erro: "Atualize sua senha para acessar a integração." });
  next();
});
function guardBling(...required) {
  return async (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ erro: "Não autenticado." });
    if (!req.usuario.ativo) return res.sendStatus(403);
    try {
      const access = await resolverAcessoBling(req.usuario);
      if (!required.every(key => access.permissions[key] === true)) {
        return res.status(403).json({ erro: "Você não tem permissão para esta operação do ERP." });
      }
      req.blingAccess = access;
      next();
    } catch {
      res.status(503).json({ erro: "Não foi possível validar as permissões do ERP." });
    }
  };
}

function guardBlingResource(req, res, next) {
  const permission = blingResourcePermission(req.params.resource);
  if (!permission) return res.sendStatus(404);
  return guardBling(permission)(req, res, next);
}

blingRouter.get("/acessos", guardBling(), (req, res) => res.json(req.blingAccess));

const configured=()=>!!(process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET && process.env.BLING_REDIRECT_URI && process.env.BLING_TOKEN_KEY);
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const key=()=>crypto.createHash("sha256").update(process.env.BLING_TOKEN_KEY).digest();
function encrypt(value){const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv);return Buffer.concat([iv,Buffer.concat([c.update(JSON.stringify(value)),c.final()]),c.getAuthTag()]).toString("base64")}
let ready;
function schema(){return ready ||= (async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_bling_write_audit (id BIGINT AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,resource VARCHAR(32) NOT NULL,record_id VARCHAR(32) NOT NULL,operation VARCHAR(16) NOT NULL,fields VARCHAR(255) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_bling_finance_schedule (resource VARCHAR(12) NOT NULL,date_from CHAR(10) NOT NULL,date_to CHAR(10) NOT NULL,last_requested DATETIME NOT NULL,PRIMARY KEY(resource,date_from,date_to)) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_bling_read_cache (cache_key CHAR(64) PRIMARY KEY,payload MEDIUMTEXT NOT NULL,expires_at DATETIME NOT NULL) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_bling_state (state_hash CHAR(64) PRIMARY KEY,user_id INT NOT NULL,expires_at DATETIME NOT NULL) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_bling_tokens (id INT PRIMARY KEY,token_enc TEXT NOT NULL,connected_by INT NOT NULL,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB");
})().catch(e=>{ready=null;throw e})}
const wrap = fn => async (req, res) => {
  try {
    await schema();
    await fn(req, res);
  } catch {
    if (!res.headersSent) res.status(500).json({ erro: "Falha interna na integração Bling." });
  }
};
blingRouter.get("/status",admin,wrap(async(req,res)=>{
 const [row]=await q("SELECT updated_at FROM rp_bling_tokens WHERE id=1");
 res.json({configured:configured(),authorized:!!row,updatedAt:row?.updated_at||null,mode:"erp-api-v3"});
}));
blingRouter.get("/oauth/start",admin,wrap(async(req,res)=>{
 if(!configured())return res.status(503).json({erro:"Configuração Bling incompleta."});
 const state=crypto.randomBytes(32).toString("hex");
 await q("DELETE FROM rp_bling_state WHERE expires_at<=UTC_TIMESTAMP()");
 await q("INSERT INTO rp_bling_state VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))",[hash(state),req.usuario.id]);
 const url=new URL("https://www.bling.com.br/Api/v3/oauth/authorize");
 url.search=new URLSearchParams({response_type:"code",client_id:process.env.BLING_CLIENT_ID,state}).toString();
 res.redirect(url.toString());
}));
blingRouter.get("/callback",admin,wrap(async(req,res)=>{
 if(!configured())return res.sendStatus(503);
 const {state,code}=req.query;
 if(typeof state!=="string"||!/^[a-f0-9]{64}$/.test(state)||typeof code!=="string"||!code)return res.sendStatus(400);
 const result=await q("DELETE FROM rp_bling_state WHERE state_hash=? AND user_id=? AND expires_at>UTC_TIMESTAMP()",[hash(state),req.usuario.id]);
 if(result.affectedRows!==1)return res.sendStatus(403);
 const response=await fetch("https://www.bling.com.br/Api/v3/oauth/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(process.env.BLING_CLIENT_ID+":"+process.env.BLING_CLIENT_SECRET).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code}),signal:AbortSignal.timeout(15000)});
 const data=await response.json();
 if(!response.ok||!data.access_token||!data.refresh_token)return res.status(502).json({erro:"Autorização Bling não concluída."});
 await q("INSERT INTO rp_bling_tokens(id,token_enc,connected_by) VALUES(1,?,?) ON DUPLICATE KEY UPDATE token_enc=VALUES(token_enc),connected_by=VALUES(connected_by)",[encrypt({...data,received_at:Date.now()}),req.usuario.id]);
 await Promise.all([invalidateBlingCache(), productSync.invalidate()]);
 await q("DELETE FROM rp_bling_finance_schedule");
 res.type("text/plain").send("Autorização Bling armazenada. A integração está disponível no módulo Gestão Empresarial.");
}));

function decrypt(value){
 const b=Buffer.from(value,"base64"), d=crypto.createDecipheriv("aes-256-gcm",key(),b.subarray(0,12));
 d.setAuthTag(b.subarray(-16));
 return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString("utf8"));
}
async function accessToken(rejectedToken){
 const conn=await pool.getConnection();
 try{
 await conn.beginTransaction();
 const [rows]=await conn.execute("SELECT token_enc FROM rp_bling_tokens WHERE id=1 FOR UPDATE");
 if(!rows.length)throw new Error("not_authorized");
 let t=decrypt(rows[0].token_enc);
 if(t.access_token === rejectedToken || Date.now()+60000 >= t.received_at+Number(t.expires_in||0)*1000){
 const response=await fetch("https://www.bling.com.br/Api/v3/oauth/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(process.env.BLING_CLIENT_ID+":"+process.env.BLING_CLIENT_SECRET).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"refresh_token",refresh_token:t.refresh_token}),signal:AbortSignal.timeout(15000)});
 const data=await response.json();
 if(!response.ok||!data.access_token||!data.refresh_token)throw new Error("refresh_failed");
 t={...data,received_at:Date.now()};
 await conn.execute("UPDATE rp_bling_tokens SET token_enc=? WHERE id=1",[encrypt(t)]);
 }
 await conn.commit();
 return t.access_token;
 }catch(e){await conn.rollback();throw e}finally{conn.release()}
}
const blingRequest = createBlingClient({ accessToken: async rejectedToken => {
  if (!configured()) throw new Error("not_configured");
  return accessToken(rejectedToken);
} });

let stockCompany;
export async function stockCompanyId() {
  if (process.env.BLING_COMPANY_ID) return process.env.BLING_COMPANY_ID;
  if (stockCompany && stockCompany.until > Date.now()) return stockCompany.id;
  const response = await blingRequest("empresas/me/dados-basicos");
  if (!response.ok) { await response.body?.cancel(); throw Error("Empresa Bling indisponível"); }
  const {data} = await response.json();
  const id = String(data?.id ?? data?.idEmpresa ?? "");
  if (!/^[1-9]\d*$/.test(id)) throw Error("Identificador da empresa indisponível");
  stockCompany = { id, until: Date.now() + 300000 };
  return id;
}

async function readStored(k){
 const [row]=await q("SELECT payload FROM rp_bling_read_cache WHERE cache_key=? AND expires_at>UTC_TIMESTAMP()",[hash(k)]);
 return row?decrypt(row.payload):null;
}
async function saveStored(k,value,seconds){
 await q("INSERT INTO rp_bling_read_cache(cache_key,payload,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),expires_at=VALUES(expires_at)",[hash(k),encrypt(value),seconds]);
}
const productCacheKey = name => "p:" + hash(name).slice(2);
const placeholders = items => items.map(() => "?").join(",");
const productSync = createProductSync({
  request: blingRequest,
  catalogProduct,
  async readSnapshots(names) {
    const keys = names.map(productCacheKey);
    const rows = await q("SELECT cache_key,payload FROM rp_bling_read_cache WHERE cache_key IN (" + placeholders(keys) + ") AND expires_at>UTC_TIMESTAMP()", keys);
    const saved = new Map(rows.map(row => [row.cache_key, row.payload]));
    return Object.fromEntries(names.filter((name, index) => saved.has(keys[index]))
      .map(name => [name, decrypt(saved.get(productCacheKey(name)))]));
  },
  async writeSnapshot(name, value, seconds) {
    await q("INSERT INTO rp_bling_read_cache(cache_key,payload,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND)) ON DUPLICATE KEY UPDATE payload=VALUES(payload),expires_at=VALUES(expires_at)",
      [productCacheKey(name), encrypt(value), seconds]);
  },
  async removeSnapshots(names) {
    if (names) await q("DELETE FROM rp_bling_read_cache WHERE cache_key IN (" + placeholders(names) + ")", names.map(productCacheKey));
    else await q("DELETE FROM rp_bling_read_cache WHERE cache_key LIKE 'p:%'");
  },
});
const resources = Object.freeze({
  fornecedores: "contatos", vendedores: "vendedores", depositos: "depositos",
  categoriasProdutos: "categorias/produtos", ordensProducao: "ordens-producao",
  ordensServico: "ordens/servico", anuncios: "anuncios", propostas: "propostas-comerciais",
  notasEntrada: "nfe", nfce: "nfce", nfse: "nfse", caixas: "caixas",
  contratos: "contratos", logisticas: "logisticas", formas: "formas-pagamentos",
  categorias: "categorias/receitas-despesas", portadores: "contas-contabeis",
  contatos: "contatos", produtos: "produtos", estoques: "estoques/saldos",
  notas: "nfe", vendas: "pedidos/vendas", compras: "pedidos/compras",
  receber: "contas/receber", pagar: "contas/pagar",
});
// Live read-only authentication probe; never exposes credentials or business records.
blingRouter.get("/diagnostico",admin,wrap(async(req,res)=>{
 if(!configured())return res.status(503).json({configured:false,connected:false});
 const started=Date.now();
 let response;
 try { response = await blingRequest("contatos?pagina=1&limite=1"); }
 catch { return res.status(503).json({configured:true,connected:false,stage:"oauth_or_api"}); }
 await response.body?.cancel();
 res.status(response.ok?200:502).json({configured:true,connected:response.ok,stage:"api",statusBling:response.status,elapsedMs:Date.now()-started,mode:"read-only"});
}));
async function listPayload(path, res) {
  const response = await blingRequest(path);
  if (!response.ok) {
    await response.body?.cancel();
    res.status([403, 404, 429].includes(response.status) ? response.status : 502)
      .json({ erro: "Consulta Bling não concluída.", statusBling: response.status });
    return null;
  }
  const payload = await response.json();
  if (Array.isArray(payload.data)) return payload.data;
  res.status(502).json({ erro: "Formato da consulta inesperado." });
  return null;
}

blingRouter.get("/consulta/funcionarios", guardBling("bling.colaboradores.ver"), async (req, res) => {
  const page = Number(req.query.pagina ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) return res.sendStatus(400);
  try {
    const rows = await q(`SELECT u.id, u.nome, u.email, s.nome AS setor, c.nome AS cargo,
      CASE WHEN u.ativo = 1 THEN 'Ativo' ELSE 'Inativo' END AS situacao
      FROM usuarios u LEFT JOIN setores s ON s.id = u.setor_id LEFT JOIN cargos c ON c.id = u.cargo_id
      ORDER BY u.nome, u.id LIMIT 21 OFFSET ?`, [(page - 1) * 20]);
    res.json({ data: rows.slice(0, 20), pagina: page, limite: 20, hasMore: rows.length > 20 });
  } catch {
    res.status(500).json({ erro: "Não foi possível consultar o cadastro de colaboradores." });
  }
});

blingRouter.get("/fiscal/nfe/:key/:format", guardBling("bling.fiscal.exportar"), wrap(async (req, res) => {
  const { key, format } = req.params;
  if (!/^\d{44}$/.test(key) || !["pdf", "xml"].includes(format)) return res.sendStatus(400);
  if (!configured()) return res.sendStatus(503);
  const upstream = await blingRequest("nfe/documento/" + key + "?formato=" + format);
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return res.status([403, 404, 429].includes(upstream.status) ? upstream.status : 502)
      .json({ erro: "Documento fiscal indisponível no Bling.", statusBling: upstream.status });
  }
  let contents;
  try {
    contents = await readBlingFiscalDocument(upstream, format);
  } catch {
    return res.status(502).json({ erro: "O Bling não retornou um documento fiscal válido." });
  }
  res.attachment("nfe-" + key + "." + format).type(format === "pdf" ? "application/pdf" : "application/xml").send(contents);
}));

async function reportRows(path, params, from, to, res, pageSize) {
  const rows = new Map();
  for (let page = 1; page <= 50; page++) {
    params.set("pagina", page);
    const data = await listPayload(path + "?" + params, res);
    if (!data) return null;
    for (const row of data) {
      if (row.id && isBlingDate(row.data) && row.data >= from && row.data <= to) rows.set(String(row.id), row);
    }
    if (!data.length || (pageSize && data.length < pageSize)) return [...rows.values()];
  }
  res.status(422).json({ erro: "O período excedeu 50 páginas. Consulte um intervalo menor." });
  return null;
}

blingRouter.get("/relatorios/pedidos", guardBling("bling.relatorios.ver"), wrap(async (req, res) => {
  const { from, to, agrupar } = req.query;
  if (!["mes", "dia", "canal"].includes(agrupar)) return res.sendStatus(400);
  const periods = salesPeriods(from, to, agrupar === "canal" ? 2 : 1);
  if (!periods) return res.status(400).json({ erro: "Informe um período válido para este relatório." });
  const key = "sales:date:" + from + ":" + to + ":" + agrupar;
  const cached = await readStored(key);
  if (cached) return res.json(cached);
  if (!configured()) return res.sendStatus(503);
  const rows = new Map();
  for (const [start, end] of periods) {
    const params = new URLSearchParams({ limite: "100", dataInicial: start, dataFinal: end });
    const page = await reportRows("pedidos/vendas", params, start, end, res, 100);
    if (!page) return;
    for (const row of page) rows.set(String(row.id), row);
  }
  const result = { data: summarizeSales(rows.values(), agrupar), updatedAt: Date.now() };
  await saveStored(key, result, 300);
  res.json(result);
}));

blingRouter.get("/relatorios/caixas", guardBling("bling.relatorios.ver", "bling.financeiro.ver"), wrap(async (req, res) => {
  const { from, to } = req.query;
  if (!isFinancePeriod(from, to)) return res.status(400).json({ erro: "Informe um período válido de até um ano." });
  if (!configured()) return res.sendStatus(503);
  const key = "cash:date:" + from + ":" + to;
  const stored = await readStored(key);
  if (stored) return res.json(stored);
  const params = new URLSearchParams({ dataInicial: from, dataFinal: to, situacao: "R", situacaoConciliacao: "3" });
  const rows = await reportRows("caixas", params, from, to, res);
  if (!rows) return;
  const result = { data: summarizeCashMovements(rows), updatedAt: Date.now() };
  await saveStored(key, result, 120);
  res.json(result);
}));

async function blingSupplierType(res) {
  const key = "lookup:contact-type:supplier";
  const cached = await readStored(key);
  if (cached) return cached.id;
  const types = await listPayload("contatos/tipos", res);
  if (!types) return null;
  const matches = types.filter(type => String(type.descricao).trim().toLocaleLowerCase("pt-BR") === "fornecedor");
  if (matches.length !== 1 || !isBlingId(matches[0].id)) {
    res.status(409).json({ erro: "Não foi possível identificar o tipo de contato Fornecedor no Bling." });
    return null;
  }
  const id = matches[0].id;
  await saveStored(key, { id }, 3600);
  return id;
}

blingRouter.get("/monitoramento/producao",guardBlingResourceForProduction,wrap(async(req,res)=>{
 if(!configured())return res.sendStatus(503);
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 const {resolve}=await import("./menu-permissoes.js");
 if(!resolve(req.usuario,rules).monitoramento)return res.sendStatus(403);
 const key="monitoramento:producao:v2";
 const cached=await readStored(key);if(cached)return res.json(cached);
 const ids=new Set(), dias={}; let semData=0;
 const mes=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit"}).format(new Date());
 for(let page=1;page<=50;page++){
  const rows=await listPayload("ordens-producao?"+new URLSearchParams({pagina:String(page),limite:"100"}),res);
  if(!rows)return;
  for(const row of rows){if(row.id==null)return res.status(502).json({erro:"Ordem sem identificador"});if(ids.has(String(row.id)))continue;ids.add(String(row.id));const data=String(row.data??row.dataCriacao??row.dataEmissao??"").slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(data))semData++;else if(data.startsWith(mes+"-"))dias[data]=(dias[data]||0)+1;}
  if(rows.length<100){const result={total:ids.size,mes,ordensPorDia:semData?null:dias,ordensSemData:semData,consultadoEm:new Date().toISOString()};await saveStored(key,result,120);res.set("Cache-Control","no-store");return res.json(result);}
 }
 return res.status(422).json({erro:"Consulta incompleta: limite de paginas"});
}));
function guardBlingResourceForProduction(req,res,next){
 const permission=blingResourcePermission("ordensProducao");
 if(!permission)return res.sendStatus(403);
 return guardBling(permission)(req,res,next);
}
blingRouter.get("/monitoramento/estoque",(req,res,next)=>guardBling(blingResourcePermission("estoques"))(req,res,next),wrap(async(req,res)=>{
 const {resolve}=await import("./menu-permissoes.js");
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolve(req.usuario,rules).monitoramento)return res.sendStatus(403);
 if(!configured())return res.sendStatus(503);
 const key="monitoramento:estoque:v4";const stored=await readStored(key);if(stored)return res.json(stored);
 const seen=new Set();let positivos=0,conhecidos=0,zerados=0,negativos=0;const categorias=new Map();
 for(let page=1;page<=20;page++){
 const products=await listPayload("produtos?"+new URLSearchParams({pagina:String(page),limite:"100"}),res);if(!products)return;
 const ids=products.map(p=>String(p.id)).filter(id=>/^\d{1,18}$/.test(id));
 if(ids.length!==products.length)return res.sendStatus(502);
 const productById=new Map(products.map(p=>[String(p.id),p]));
 if(ids.length){const params=new URLSearchParams();ids.forEach(id=>params.append("idsProdutos[]",id));const balances=await listPayload("estoques/saldos?"+params,res);if(!balances)return;
 for(const row of balances){const id=String(row.produto?.id);if(!ids.includes(id)||seen.has(id))continue;seen.add(id);const raw=row.saldoFisicoTotal;if(raw==null||raw==="")continue;const n=Number(raw);if(!Number.isFinite(n))continue;conhecidos++;if(n>0)positivos++;else if(n===0)zerados++;else negativos++;const category=productById.get(id)?.categoria;const categoryId=String(category?.id??"");const key=/^\d+$/.test(categoryId)&&categoryId!=="0"?categoryId:"sem_categoria_informada";const group=categorias.get(key)||{id:key,conhecidos:0,positivos:0,zerados:0,negativos:0};group.conhecidos++;group[n>0?"positivos":n===0?"zerados":"negativos"]++;categorias.set(key,group);}}
 if(products.length<100){
 const names=new Map();
 if([...categorias.keys()].some(id=>id!=="sem_categoria_informada")){
 try{for(let page=1;page<=20;page++){const response=await blingRequest("categorias/produtos?"+new URLSearchParams({pagina:String(page),limite:"100"}));if(!response.ok){await response.body?.cancel();break;}const payload=await response.json();if(!Array.isArray(payload.data))break;for(const item of payload.data){if(item.id!=null&&typeof item.descricao==="string"&&item.descricao.trim())names.set(String(item.id),item.descricao.trim());}if(payload.data.length<100)break;}}catch{}
 }
 const result={positivos,conhecidos,zerados,negativos,categorias:[...categorias.values()].map(g=>({...g,nome:g.id==="sem_categoria_informada"?"Categoria não informada":names.get(g.id)||null})),percentual:conhecidos?Math.round(100*positivos/conhecidos):null};await saveStored(key,result,300);return res.json(result);}
 }
 return res.status(422).json({erro:"Consulta de estoque incompleta"});
}));
blingRouter.get("/monitoramento/pedidos",(req,res,next)=>{const p=blingResourcePermission("vendas");return p?guardBling(p)(req,res,next):res.sendStatus(403)},wrap(async(req,res)=>{
 const {resolve}=await import("./menu-permissoes.js");
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolve(req.usuario,rules).monitoramento)return res.sendStatus(403);
 if(!configured())return res.sendStatus(503);
 const key="monitoramento:pedidos:situacoes:v5";const cached=await readStored(key);if(cached)return res.json(cached);
 const seen=new Set(),situacoes={},nomesSituacoes={},previsoesPorSituacao={};
 const hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const limite=new Date(hoje+"T00:00:00Z");limite.setUTCDate(limite.getUTCDate()+7);
 const ate=limite.toISOString().slice(0,10),previsoes={hoje:0,proximos7:0,anteriores:0,posteriores:0,semData:0};

 for(let page=1;page<=50;page++){
 const rows=await listPayload("pedidos/vendas?"+new URLSearchParams({pagina:String(page),limite:"100"}),res);if(!rows)return;
 for(const row of rows){const id=String(row.id??""),status=String(row.situacao?.id??row.situacao??"");if(!/^\d+$/.test(id)||!/^\d+$/.test(status))return res.status(502).json({erro:"Situação de pedido não identificada"});if(seen.has(id))continue;seen.add(id);situacoes[status]=(situacoes[status]||0)+1;const nome=row.situacao?.nome??row.situacao?.descricao;if(typeof nome==='string'&&nome.trim())nomesSituacoes[status]=nome.trim().slice(0,120);
 const data=String(row.dataPrevista??"").slice(0,10);const parsed=new Date(data+"T00:00:00Z");
 const bucket=!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==data||data.startsWith("0000")?"semData":data===hoje?"hoje":data<hoje?"anteriores":data<=ate?"proximos7":"posteriores";
 previsoes[bucket]++;
 const group=previsoesPorSituacao[status]??={hoje:0,proximos7:0,anteriores:0,posteriores:0,semData:0};group[bucket]++;

 }
 if(rows.length<100){const configuredIds=String(process.env.BLING_MONITORAMENTO_SITUACOES_ATIVAS||"").split(",").map(x=>x.trim()).filter(Boolean);
 const valid=configuredIds.length>0&&configuredIds.every(x=>/^\d+$/.test(x));
 const activeIds=new Set(configuredIds);
 const prioridades=valid?{ativos:0,atrasados:0,hoje:0,proximos7:0,semData:0}:null;
 if(prioridades)for(const [id,g] of Object.entries(previsoesPorSituacao)){if(!activeIds.has(id))continue;prioridades.ativos+=situacoes[id];prioridades.atrasados+=g.anteriores;prioridades.hoje+=g.hoje;prioridades.proximos7+=g.proximos7;prioridades.semData+=g.semData;}
 const result={total:seen.size,situacoes,nomesSituacoes,previsoesPorSituacao,prioridades,previsoes:{...previsoes,dataReferencia:hoje,escopo:"todas_as_situacoes"},consultadoEm:new Date().toISOString()};await saveStored(key,result,300);return res.json(result);}
 }
 return res.status(422).json({erro:"Consulta de pedidos incompleta"});
}));
blingRouter.get("/consulta/:resource",guardBlingResource,wrap(async(req,res)=>{
 if(!configured())return res.status(503).json({erro:"Configuração incompleta."});
 if(!Object.hasOwn(resources,req.params.resource))return res.sendStatus(404);
 const page=Number(req.query.pagina??1),limit=Number(req.query.limite??20);
 if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(limit)||limit<1||limit>100)return res.sendStatus(400);
 const url=new URL("https://api.bling.com.br/Api/v3/"+resources[req.params.resource]);
 let stockProducts = null;
 if(req.params.resource==="estoques"){
 if (!req.query.ids) {
   stockProducts = await listPayload("produtos?" + new URLSearchParams({ pagina: page, limite: limit }), res);
   if (!stockProducts) return;
   if (!stockProducts.length) return res.json({ data: [], pagina: page, limite: limit, hasMore: false });
 }
 const ids=stockProducts ? stockProducts.map(row => String(row.id)) : String(req.query.ids).split(",");
 if(ids.length>100||ids.some(id=>!/^\d{1,18}$/.test(id)))return res.status(400).json({erro:"Informe ids de produtos separados por vírgula."});
 for(const id of ids)url.searchParams.append("idsProdutos[]",id);
 }else{url.searchParams.set("pagina",String(page));url.searchParams.set("limite",String(limit))}
 if (req.params.resource === "ordensServico") {
   const filters = serviceOrderFilters(req.query);
   if (!filters) return res.status(400).json({ erro: "Revise os filtros da ordem de serviço." });
   for (const [key,value] of filters) url.searchParams.append(key,value);
 }
 if (req.params.resource === "fornecedores") {
   const supplier = await blingSupplierType(res);
   if (!supplier) return;
   url.searchParams.set("idTipoContato", String(supplier));
 }
 if (["vendas","compras"].includes(req.params.resource)) {
   const { from, to } = req.query;
   if ((from !== undefined || to !== undefined) && !isFinancePeriod(from, to)) {
     return res.status(400).json({ erro: "Informe um período válido de até um ano." });
   }
   if (from && to) {
     url.searchParams.set("dataInicial", from);
     url.searchParams.set("dataFinal", to);
   }
 }
 if (["contatos","fornecedores"].includes(req.params.resource)) url.searchParams.set("criterio","1");
 if (["contatos","fornecedores"].includes(req.params.resource) && typeof req.query.pesquisa === "string") {
   const term = req.query.pesquisa.trim();
   if (term.length > 160) return res.sendStatus(400);
   if (term) url.searchParams.set("pesquisa", term);
 }
 if (["notas", "notasEntrada", "nfce", "nfse"].includes(req.params.resource)) {
   const { from, to } = req.query;
   if ((from || to) && !isFinancePeriod(from, to)) return res.status(400).json({ erro: "Informe um período válido de até um ano." });
   if (from && to) {
     url.searchParams.set("dataEmissaoInicial", from);
     url.searchParams.set("dataEmissaoFinal", to);
   }
 }
 if (["notas", "notasEntrada"].includes(req.params.resource)) {
   url.searchParams.set("tipo", req.params.resource === "notas" ? "1" : "0");
 }
 if (req.params.resource === "produtos" && typeof req.query.pesquisa === "string") {
   const term = req.query.pesquisa.trim();
   if (term.length > 120) return res.sendStatus(400);
   if (term) url.searchParams.set("nome", term);
 }
 if (req.params.resource === "caixas") url.searchParams.delete("limite");
 const listKey="list:v2:"+req.params.resource+":"+page+":"+url.toString();
 const forceOrderRead = ["vendas", "compras", "ordensServico"].includes(req.params.resource) && req.query.atualizar === "1";
 const stored=forceOrderRead ? null : await readStored(listKey);if(stored)return res.json({...stored,cached:true});
 let response;
 try { response = await blingRequest(url); }
 catch { return res.status(503).json({erro:"Não foi possível consultar o Bling. Confira a conexão e a autorização."}); }
 if(!response.ok){const body=await response.json().catch(()=>null);const type=body?.error?.type;return res.status([403,404,429].includes(response.status)?response.status:502).json({erro:"Consulta Bling não concluída.",statusBling:response.status,tipoBling:typeof type==="string"&&/^[a-zA-Z_]{1,80}$/.test(type)?type:null});}
 const data=await response.json();
 if (req.params.resource === "vendedores" && data.data?.id && !Array.isArray(data.data)) data.data = [data.data];
 if (!Array.isArray(data.data)) return res.status(502).json({ erro: "Formato da consulta inesperado." });
 const resource=req.params.resource;
 const raw = data.data;
 let rows = raw;
 if (stockProducts) {
   const balances = new Map(raw.map(row => [String(row.produto?.id), row]));
   rows = stockProducts.map(product => ({
     ...balances.get(String(product.id)),
     produto: { id: product.id, nome: product.nome, codigo: product.codigo },
   }));
 }
 const result={data:rows,pagina:page,limite:limit,hasMore:stockProducts
   ? stockProducts.length === limit : resource !== "estoques" && raw.length >= (resource === "caixas" ? 100 : limit)};
 await saveStored(listKey,result,60);
 res.json(result);
}));

const detailCache=new Map();
const detailPending=new Map();
async function cachedDetail(resource,id){
 const cacheKey=resource+"/"+id, cached=detailCache.get(cacheKey);
 if(cached&&cached.until>Date.now())return cached.data;
 if(detailPending.has(cacheKey))return detailPending.get(cacheKey);
 const stored=await readStored("detail:"+cacheKey);if(stored){detailCache.set(cacheKey,{data:stored,until:Date.now()+60000});if(detailCache.size>2000)detailCache.delete(detailCache.keys().next().value);return stored;}
 if(detailPending.has(cacheKey))return detailPending.get(cacheKey);
 const generation = cacheGeneration;
 const task=(async()=>{
  const response=await blingRequest(resources[resource]+"/"+id);
  if(!response.ok){await response.body?.cancel();return {status:response.status,retryAfter:response.headers.get("Retry-After")};}
  const payload=await response.json();const data={data:payload.data??null};
  if(generation !== cacheGeneration) return data;
  if(data.data)await saveStored("detail:"+cacheKey,data,["contatos","formas"].includes(resource)?3600:90);
  if(data.data && generation === cacheGeneration){detailCache.set(cacheKey,{data,until:Date.now()+(["contatos","formas"].includes(resource)?300000:60000)});if(detailCache.size>2000)detailCache.delete(detailCache.keys().next().value)}
  return data;
 })();
 detailPending.set(cacheKey,task);
 try{return await task}finally{if (detailPending.get(cacheKey) === task) detailPending.delete(cacheKey)}
}
blingRouter.get("/consulta/:resource/:id",guardBlingResource,wrap(async(req,res)=>{
 const {resource,id}=req.params;
 if(!Object.hasOwn(resources,resource)||resource==="estoques"||!/^\d{1,18}$/.test(id))return res.sendStatus(400);
 if(!configured())return res.sendStatus(503);
 if (["vendas", "compras"].includes(resource)) {
   const response = await blingRequest(resources[resource] + "/" + id);
   if (!response.ok) {
     await response.body?.cancel().catch(() => {});
     return res.status([403, 404, 429].includes(response.status) ? response.status : 502)
       .json({ erro: "Não foi possível abrir o pedido no Bling.", statusBling: response.status });
   }
   return res.json(await response.json());
 }
 const result=await cachedDetail(resource,id);
 if(result.status) {
   if (result.status === 429 && result.retryAfter) res.set("Retry-After", result.retryAfter);
   if (resource !== "ordensServico") return res.status(result.status===429?429:502).json({erro:"Detalhe indisponível",statusBling:result.status});
   return res.status([403,404,429].includes(result.status) ? result.status : 502)
     .json({erro: result.status === 429 ? "O ERP pediu uma pausa entre consultas." : "Não foi possível abrir a ficha.",
       statusBling: result.status});
 }
 res.json(result);
}));

const payFileRoute="/financeiro/pagar/:id/arquivos";
const payFileUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:0}}).single("arquivo");
async function preparePayFiles(req,res,next){
 if(!/^\d{1,18}$/.test(req.params.id))return res.sendStatus(400);
 try{
 const account=await cachedDetail("pagar",req.params.id);
 if(account.status||String(account.data?.id)!==req.params.id)return res.status(503).json({erro:"Não foi possível confirmar o lançamento."});
 await q("CREATE TABLE IF NOT EXISTS rp_conta_pagar_arquivo (id CHAR(36) PRIMARY KEY, conta VARCHAR(18) NOT NULL, nome VARCHAR(255) NOT NULL, conteudo MEDIUMBLOB NOT NULL, INDEX(conta))");next();
 }catch{res.status(503).json({erro:"Arquivos da conta indisponíveis."})}
}
blingRouter.get(payFileRoute,guardBling("bling.financeiro.ver"),preparePayFiles,wrap(async(req,res)=>res.json({data:await q("SELECT id,nome FROM rp_conta_pagar_arquivo WHERE conta=? ORDER BY nome",[req.params.id])})));
blingRouter.post(payFileRoute,guardBling("bling.financeiro.ver","bling.financeiro.editar"),preparePayFiles,(req,res,next)=>payFileUpload(req,res,e=>e?res.status(400).json({erro:"Envie um arquivo de até 5 MB."}):next()),wrap(async(req,res)=>{
 if(!req.file?.size)return res.status(400).json({erro:"Arquivo vazio."});
 const id=crypto.randomUUID(),nome=req.file.originalname.slice(0,255);
 await q("INSERT INTO rp_conta_pagar_arquivo(id,conta,nome,conteudo) VALUES(?,?,?,?)",[id,req.params.id,nome,req.file.buffer]);res.json({id,nome});
}));
blingRouter.get(payFileRoute+"/:file",guardBling("bling.financeiro.ver"),preparePayFiles,wrap(async(req,res)=>{
 const [file]=await q("SELECT nome,conteudo FROM rp_conta_pagar_arquivo WHERE conta=? AND id=?",[req.params.id,req.params.file]);
 if(!file)return res.sendStatus(404);res.attachment(file.nome).type("application/octet-stream").send(file.conteudo);
}));
blingRouter.delete(payFileRoute+"/:file",guardBling("bling.financeiro.ver","bling.financeiro.editar","bling.financeiro.excluir"),preparePayFiles,wrap(async(req,res)=>{
 await q("DELETE FROM rp_conta_pagar_arquivo WHERE conta=? AND id=?",[req.params.id,req.params.file]);res.json({ok:true});
}));
blingRouter.get("/contatos/referencias/tipos", guardBling("bling.cadastros.criar"), wrap(async(_req, res) => {
  if (!configured()) return res.sendStatus(503);
  const data = await listPayload("contatos/tipos", res);
  if (!data) return;
  res.json({ data: data.filter(item => isBlingId(item.id) && typeof item.descricao === "string")
    .map(({ id, descricao }) => ({ id: String(id), descricao })) });
}));

const cadastroSefaz = {
  "BA": [
    "https://nfe.sefaz.ba.gov.br/webservices/CadConsultaCadastro4/CadConsultaCadastro4.asmx",
    "consultaCadastro"
  ],
  "GO": [
    "https://nfe.sefaz.go.gov.br/nfe/services/CadConsultaCadastro4",
    "consultaCadastro"
  ],
  "MG": [
    "https://nfe.fazenda.mg.gov.br/nfe2/services/CadConsultaCadastro4",
    "consultaCadastro4"
  ],
  "MS": [
    "https://nfe.sefaz.ms.gov.br/ws/CadConsultaCadastro4",
    "consultaCadastro"
  ],
  "MT": [
    "https://nfe.sefaz.mt.gov.br/nfews/v2/services/CadConsultaCadastro4",
    "consultaCadastro"
  ],
  "PE": [
    "https://nfe.sefaz.pe.gov.br/nfe-service/services/CadConsultaCadastro4",
    "consultaCadastro4"
  ],
  "PR": [
    "https://nfe.sefa.pr.gov.br/nfe/CadConsultaCadastro4",
    "consultaCadastro4"
  ],
  "RS": [
    "https://cad.svrs.rs.gov.br/ws/cadconsultacadastro/cadconsultacadastro4.asmx",
    "consultaCadastro4"
  ],
  "SP": [
    "https://nfe.fazenda.sp.gov.br/ws/cadconsultacadastro4.asmx",
    "consultaCadastro"
  ]
};
blingRouter.get("/contatos/referencias/sefaz", guardBling("bling.cadastros.ver"), async (req,res)=>{
  const permissions=req.blingAccess.permissions;
  if (!permissions["bling.cadastros.editar"] && !permissions["bling.cadastros.criar"]) return res.sendStatus(403);
  const cnpj=normalizeCnpj(req.query.cnpj), uf=String(req.query.uf||"").toUpperCase();
  if (!cnpj || !/^[A-Z]{2}$/.test(uf)) return res.status(400).json({erro:"Informe um CNPJ válido e a UF."});
  if (!Object.hasOwn(cadastroSefaz,uf)) return res.status(422).json({erro:"Consulta cadastral indisponível para esta UF no portal."});
  if (!process.env.SEFAZ_PFX_BASE64) return res.status(503).json({erro:"Configure o certificado digital da empresa no servidor para consultar a SEFAZ."});
  const [url,method]=cadastroSefaz[uf], ns="http://www.portalfiscal.inf.br/nfe/wsdl/CadConsultaCadastro4";
  const body='<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><nfeDadosMsg xmlns="'+ns+'"><consCad xmlns="http://www.portalfiscal.inf.br/nfe" versao="2.00"><infCons><xServ>CONS-CAD</xServ><UF>'+uf+'</UF><CNPJ>'+cnpj+'</CNPJ></infCons></consCad></nfeDadosMsg></s:Body></s:Envelope>';
  try {
    const xml=await new Promise((resolve,reject)=>{
      const call=sefazHttpsRequest(url,{method:"POST",pfx:Buffer.from(process.env.SEFAZ_PFX_BASE64,"base64"),passphrase:process.env.SEFAZ_PFX_PASSWORD,signal:AbortSignal.timeout(15000),headers:{"Content-Type":'application/soap+xml; charset=utf-8; action="'+ns+'/'+method+'"'}},reply=>{
        if(reply.statusCode!==200){reply.resume();reject(new Error("HTTP"));return}
        const chunks=[];let bytes=0;
        reply.on("error",reject).on("data",chunk=>{bytes+=chunk.length;if(bytes>524288)reply.destroy(new Error("Limite de resposta"));else chunks.push(chunk)}).on("end",()=>resolve(Buffer.concat(chunks).toString("utf8")));
      });
      call.on("error",reject);call.end(body);
    });
    res.json({data:{xml}});
  } catch {res.status(502).json({erro:"A SEFAZ não concluiu a consulta. Verifique o certificado e tente novamente."})}
});
blingRouter.get("/contatos/referencias/cep/:cep", guardBling("bling.cadastros.criar"), async (req, res) => {
  const { cep } = req.params;
  if (!/^\d{8}$/.test(cep)) return res.status(400).json({ erro: "Informe os oito dígitos do CEP." });
  try {
    const data = await cepAddress(cep);
    if (!data) return res.status(404).json({ erro: "CEP não encontrado. Você pode preencher o endereço manualmente." });
    res.json({ data });
  } catch {
    res.status(502).json({ erro: "Consulta de CEP indisponível. Você pode preencher o endereço manualmente." });
  }
});

const catalogWrites = {
  contatos: {
    validate: contactPayload,
    identity: body => body.numeroDocumento,
    duplicates: body => new URLSearchParams({ numeroDocumento: body.numeroDocumento, pagina: 1, limite: 100 }),
    matches: (row, document) => (normalizeCpf(row.numeroDocumento) ?? normalizeCnpj(row.numeroDocumento)) === document,
  },
  produtos: {
    validate: productPayload,
    identity: body => body.codigo.toUpperCase(),
    duplicates: body => new URLSearchParams({ "codigos[]": body.codigo, pagina: 1, limite: 100 }),
    matches: (row, code) => String(row.codigo ?? "").trim().toUpperCase() === code,
  },
};

async function writeCatalog(req, res, path, method, payload, existingId) {
  let response;
  try {
    response = await blingRequest(path, { method, body: payload });
  } catch {
    return res.status(502).json({ erro: "Resultado incerto. Confira o cadastro no Bling antes de repetir." });
  }
  if (!response.ok) {
    await response.body?.cancel();
    return res.status([403, 404, 429].includes(response.status) ? response.status : 502)
      .json({ erro: response.status >= 500 ? "Resultado incerto. Confira o cadastro no Bling antes de repetir."
        : "O Bling recusou a alteração. Confira os campos e os escopos da integração.", statusBling: response.status });
  }
  const data = (await response.json().catch(() => null))?.data;
  const id = String(existingId ?? data?.id ?? "");
  const outcomes = await Promise.allSettled([
    invalidateBlingCache(),
    ...(path.split("/")[0] === "produtos" && isBlingId(id) ? [productSync.invalidate(id, payload)] : []),
    auditBlingWrite(req.usuario.id, path.split("/")[0], id || "indisponivel", method, Object.keys(payload)),
  ]);
  let warning = outcomes.some(outcome => outcome.status === "rejected")
    ? "Operação confirmada pelo Bling. Atualização local ou auditoria pendente." : null;
  if(req.contactExtra && isBlingId(id)){try{await saveExtra(id,req.contactExtra)}catch{warning="Cadastro "+id+" confirmado no ERP. Os dados complementares e arquivos não foram gravados no portal."}}
  if (!id) warning = "O Bling confirmou a inclusão sem informar o ID. Atualize a consulta antes de repetir.";
  res.status(method === "POST" ? 201 : 200).json({ ok: true, id, warning });
}

mountContactExtras(blingRouter,guardBling,wrap);
blingRouter.put("/contatos/:id/ficha",guardBling("bling.cadastros.editar"),parseContactForm,wrap(async(req,res)=>{
  const {id}=req.params;
  if(!req.contactExtra||!isBlingId(id))return res.sendStatus(400);
  const fields=fullContactPayload(req.body);if(!fields)return res.status(400).json({erro:"Confira os campos do cadastro."});
  return lockBlingRecord("contatos/"+id,async()=>{
    const read=await blingRequest("contatos/"+id);
    if(!read.ok){await read.body?.cancel();return res.status(502).json({erro:"Não foi possível carregar a ficha atual."})}
    const {data}=await read.json();if(String(data?.id)!==id)return res.sendStatus(502);
    const changed={...data,...fields};
    for(const key of ["codigo","fantasia","rg","ie","orgaoEmissor","inscricaoMunicipal","telefone","celular","email","emailNotaFiscal"])changed[key]=fields[key]??"";
    changed.endereco=fields.endereco??{};changed.dadosAdicionais=fields.dadosAdicionais??{};
    changed.financeiro=fields.financeiro??{};changed.vendedor=fields.vendedor??{id:0};
    return writeCatalog(req,res,"contatos/"+id,"PUT",changed,id);
  },res);
}));
for (const [resource, config] of Object.entries(catalogWrites)) {
  blingRouter.post("/" + resource, guardBling("bling.cadastros.criar"), ...(resource==="contatos"?[parseContactForm]:[]), wrap(async (req, res) => {
    if (req.get("origin") !== "https://rodrinoxpro.com.br" || (!req.is("application/json") && !req.contactExtra)) return res.sendStatus(403);
    if (!configured()) return res.sendStatus(503);
    if (resource === "produtos" && req.body?.estoque && !req.blingAccess.permissions["bling.estoque.ver"]) return res.sendStatus(403);
    const payload = req.contactExtra ? fullContactPayload(req.body) : config.validate(req.body, true);
    if (!payload) return res.status(400).json({ erro: "Preencha os dados obrigatórios e confira o documento ou código." });
    const identity = config.identity(payload) || String(payload.nome).trim().toLowerCase();
    return lockBlingRecord(catalogRecordKey(resource, identity), async () => {
      if (resource === "contatos" && payload.email) {
        const [internal] = await q("SELECT id FROM usuarios WHERE email=? LIMIT 1", [payload.email]);
        if (internal) return res.status(409).json({ erro: "Este e-mail pertence a um colaborador. Confira o vínculo na Central de Cadastros Oficiais." });
      }
      if(resource==="contatos" && !payload.numeroDocumento) return writeCatalog(req,res,resource,"POST",payload);
      const query = config.duplicates(payload);
      const records = await listPayload(resource + "?" + query, res);
      if (!records) return;
      const existing = records.filter(record => config.matches(record, identity));
      if (existing.length || records.length >= 100) {
        return res.status(409).json({ erro: existing.length === 1
          ? "Já existe um cadastro com este identificador no Bling. ID " + String(existing[0].id) + "."
          : "Há registros ou resultados demais para confirmar um cadastro único. Confira a listagem no Bling." });
      }
      return writeCatalog(req, res, resource, "POST", payload);
    }, res);
  }));

  blingRouter.patch("/" + resource + "/:id", guardBling("bling.cadastros.editar"), wrap(async (req, res) => {
    const { id } = req.params;
    if (req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
    if (!configured()) return res.sendStatus(503);
    if (resource === "produtos" && req.body?.estoque && !req.blingAccess.permissions["bling.estoque.ver"]) return res.sendStatus(403);
    const payload = config.validate(req.body);
    if (!isBlingId(id) || !payload) return res.status(400).json({ erro: "Cadastro ou campos inválidos." });
    return lockBlingRecord(resource + "/" + id, () => writeCatalog(req, res, resource + "/" + id, "PATCH", payload, id), res);
  }));
}

for (const [action,permission] of [["excluir","excluir"],["vendedor","editar"]]) {
  blingRouter.post("/cadastro/contatos/:id/"+action,guardBling("bling.cadastros."+permission),wrap(async(req,res)=>{
    const id=req.params.id;
    if(req.get("origin")!=="https://rodrinoxpro.com.br" || !req.is("application/json"))return res.sendStatus(403);
    if(!isBlingId(id) || (action==="vendedor" && !isBlingId(req.body?.idVendedor)))return res.sendStatus(400);
    return lockBlingRecord("contatos/"+id,async()=>{
      if(action==="excluir")return writeCatalog(req,res,"contatos/"+id,"DELETE",{},id);
      const response=await blingRequest("contatos/"+id);
      if(!response.ok){await response.body?.cancel();return res.status([403,404,429].includes(response.status)?response.status:502).json({erro:"Falha ao consultar o contato."})}
      const {data}=await response.json();
      if(!data || String(data.id)!==id)return res.status(502).json({erro:"Contato não confirmado pelo ERP."});
      return writeCatalog(req,res,"contatos/"+id,"PUT",{...data,vendedor:{id:Number(req.body.idVendedor)}},id);
    },res);
  }));
}

let cacheGeneration = 0;
async function invalidateBlingCache() {
  cacheGeneration++;
  detailCache.clear();
  detailPending.clear();
  snapshotFailures.clear();
  snapshotProgress.clear();
  reconciliationJobs.clear();
  await q("DELETE FROM rp_bling_read_cache WHERE cache_key NOT LIKE 'p:%'");
}

function catalogRecordKey(resource, identity) {
  return resource + "/" + hash(identity).slice(0, 28);
}

async function withBlingRecordLock(record, action, busy) {
  const connection = await pool.getConnection();
  const records = Array.isArray(record) ? [...new Set(record)].sort() : [record];
  const acquiredKeys = [];
  let usable = true;
  try {
    for (const item of records) {
      const key = "rp_bling:" + item;
      const [[{ acquired }]] = await connection.execute("SELECT GET_LOCK(?, 0) AS acquired", [key]);
      if (Number(acquired) !== 1) return busy();
      acquiredKeys.push(key);
    }
    return await action();
  } finally {
    try {
      for (const key of acquiredKeys.reverse()) await connection.execute("SELECT RELEASE_LOCK(?)", [key]);
    } catch (error) {
      usable = false;
      connection.destroy();
      throw error;
    } finally {
      if (usable) connection.release();
    }
  }
}

function lockBlingRecord(record, action, res) {
  return withBlingRecordLock(record, action, () => res.status(409).json({ erro: "Outra operação está em andamento neste registro." }));
}

export const blingServiceOrders = {
  archiveFiscalLock: (key,action,busy) => withBlingRecordLock("hml/"+key,action,busy),
  archiveLock: (action,busy) => withBlingRecordLock("historico-os",action,busy),
  configured,
  ready: schema,
  request: blingRequest,
  refresh: invalidateBlingCache,
  lockContact(document, action, busy) {
    return withBlingRecordLock(catalogRecordKey("contatos", document), action, busy);
  },
  async confirmWrite(user, resource, id, payload) {
    const outcomes = await Promise.allSettled([
      invalidateBlingCache(), auditBlingWrite(user, resource, id, "POST", Object.keys(payload))
    ]);
    if (outcomes.some(result => result.status === "rejected")) console.error("[bling] Falha no registro de gravação", resource);
  },
};

function auditBlingWrite(user, resource, id, operation, fields) {
  return q("INSERT INTO rp_bling_write_audit(user_id,resource,record_id,operation,fields) VALUES(?,?,?,?,?)",
    [user, resource, id, operation, fields.join(",")]);
}

for (const [mode, permission] of [["inclusao","bling.cadastros.criar"],["edicao","bling.cadastros.editar"]]) {
  blingRouter.put("/catalogo/produtos/:id/fornecedor/:supplier/"+mode, guardBling(permission,"bling.estoque.ver"), wrap(async (req,res) => {
    if (req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
    const { id, supplier } = req.params;
    if (![id,supplier].every(value => isBlingId(value) && Number.isSafeInteger(Number(value)))) return res.sendStatus(400);
    if (mode === "inclusao") {
      const [audit] = await q("SELECT id FROM rp_bling_write_audit WHERE resource='produtos' AND record_id=? AND user_id=? AND operation='POST' LIMIT 1",[id,req.usuario.id]);
      if (!audit) return res.sendStatus(403);
    }
    const {codigo,precoCusto,precoCompra} = req.body ?? {};
    if (typeof codigo !== "string" || codigo.length > 100 || [precoCusto,precoCompra].some(v=>v!==undefined && (!Number.isFinite(v) || v<0 || v>999999999))) return res.sendStatus(400);
    return lockBlingRecord("produto-fornecedor/"+id+"/"+supplier,async () => {
      const links = await listPayload("produtos/fornecedores?"+new URLSearchParams({idProduto:id,idFornecedor:supplier,limite:"100"}),res);
      if (!links) return;
      const link = links.find(row=>String(row.fornecedor?.id)===supplier && String(row.produto?.id)===id);
      if (!link && links.length===100) return res.status(409).json({erro:"Confira o vínculo na lista de fornecedores."});
      const fields = { ...(codigo && {codigo}), ...(precoCusto!==undefined && {precoCusto}), ...(precoCompra!==undefined && {precoCompra}) };
      if (link && !Object.keys(fields).length) return res.json({ok:true});
      const path = "produtos/fornecedores"+(link?"/"+link.id:"");
      const payload = link ? fields : {...fields, produto:{id:Number(id)}, fornecedor:{id:Number(supplier)}};
      const response = await blingRequest(path,{method:link?"PATCH":"POST",body:payload});
      await response.body?.cancel();
      if (!response.ok) return res.status(response.status >=500 ? 502 : response.status).json({erro:"O ERP não confirmou o vínculo do fornecedor. Confira os campos e o acesso do aplicativo."});
      await Promise.allSettled([productSync.invalidate(id,{}),invalidateBlingCache(),auditBlingWrite(req.usuario.id,"produtos/fornecedores",id,link?"PATCH":"POST",Object.keys(payload))]);
      res.json({ok:true});
    },res);
  }));
}
blingRouter.put("/catalogo/produtos/:id/lojas/:loja", guardBling("bling.cadastros.editar"), wrap(async (req, res) => {
  if (req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
  if (!configured()) return res.sendStatus(503);
  const { id, loja } = req.params;
  const { vinculo, anterior, codigo, preco, precoPromocional } = req.body ?? {};
  const validPrice = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 999999999;
  if (![id, loja].every(value => isBlingId(value) && Number.isSafeInteger(Number(value))) ||
      (vinculo !== null && !isBlingId(vinculo)) || typeof codigo !== "string" || !codigo.trim() || codigo.length > 100 ||
      !validPrice(preco) || !validPrice(precoPromocional)) return res.sendStatus(400);
  return lockBlingRecord("produto-loja/" + id + "/" + loja, async () => {
    const params = new URLSearchParams({ idProduto: id, idLoja: loja, pagina: "1", limite: "2" });
    const links = await listPayload("produtos/lojas?" + params, res);
    if (!links) return;
    const existing = links[0];
    if (links.length > 1 || (existing && (String(existing.produto?.id) !== id || String(existing.loja?.id) !== loja)) ||
        (existing ? String(existing.id) : null) !== vinculo) {
      return res.status(409).json({ erro: "Os vínculos mudaram. Reabra o carrinho antes de salvar." });
    }
    const path = "produtos/lojas" + (existing ? "/" + existing.id : "");
    let payload = { produto: { id: Number(id) }, loja: { id: Number(loja) } };
    if (existing) {
      const current = await blingRequest(path);
      if (!current.ok) { await current.body?.cancel(); return res.status(502).json({ erro: "Falha ao consultar o vínculo atual." }); }
      const { data } = await current.json();
      if (String(data?.produto?.id) !== id || String(data?.loja?.id) !== loja || !anterior ||
          (data.codigo ?? "") !== anterior.codigo || (data.preco ?? null) !== anterior.preco ||
          (data.precoPromocional ?? null) !== anterior.precoPromocional) {
        return res.status(409).json({ erro: "O vínculo foi alterado. Reabra o carrinho para atualizar." });
      }
      for (const key of ["fornecedorLoja", "marcaLoja", "categoriasProdutos"]) {
        if (data[key] != null) payload[key] = data[key];
      }
    }
    Object.assign(payload, { codigo: codigo.trim(), preco, precoPromocional });
    const method = existing ? "PUT" : "POST";
    const result = await blingRequest(path, { method, body: payload });
    await result.body?.cancel();
    if (!result.ok) return res.status([400, 403, 404, 409, 429].includes(result.status) ? result.status : 502)
      .json({ erro: "O Bling não confirmou a gravação. Consulte o vínculo antes de repetir.", statusBling: result.status });
    const logged = await auditBlingWrite(req.usuario.id, "produtos/lojas", id, method, ["codigo", "preco", "precoPromocional"]).then(() => true, () => false);
    return res.json({ ok: true, mensagem: logged ? "Vínculo salvo no Bling." : "Vínculo salvo no Bling. Auditoria local pendente." });
  }, res);
}));

mountProductView(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  request: blingRequest, cachedDetail, readStored, saveStored, configured, generation: () => cacheGeneration,
  sync: productSync, q,
});

mountBlingOutgoingNfe(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  request: blingRequest, cachedDetail, readStored, saveStored, q,
  lock: lockBlingRecord, audit: auditBlingWrite, configured,
});

mountBlingOrders(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  request: blingRequest,
  q,
  lock: lockBlingRecord,
  audit: auditBlingWrite,
  configured,
  supplierType: blingSupplierType,
});

mountServiceOrders(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  request: blingRequest, lock: lockBlingRecord, audit: auditBlingWrite,
  invalidate: invalidateBlingCache, configured, readStored, saveStored, q
});

mountServiceOperations(blingRouter, {
  guard: (permissions, handler) => [guardBling(...permissions), wrap(handler)],
  request: blingRequest, lock: lockBlingRecord, audit: auditBlingWrite,
  invalidate: invalidateBlingCache, configured, q,
});

const queueServiceOrderPhoto = mountBlingPhotos(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  request: blingRequest, lock: lockBlingRecord, q, audit: auditBlingWrite,
});

blingRouter.get("/arquivo/ordens", guardBling("bling.vendas.ver"), wrap(async (req,res) => {
  const page = Number(req.query.pagina || 1), number = req.query.numero;
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || (number && !isBlingId(number))) return res.sendStatus(400);
  await ensureHistory();
  const rows = await q("SELECT lista FROM rp_hist_os" + (number ? " WHERE numero=?" : "") + " ORDER BY numero DESC LIMIT 21 OFFSET " + ((page-1)*20),number?[number]:[]);
  res.json({data: rows.slice(0,20).map(row=>JSON.parse(row.lista)), hasMore: rows.length>20});
}));
blingRouter.get("/arquivo/ordens/:id",guardBling("bling.vendas.ver"),wrap(async(req,res)=>{
  if (!isBlingId(req.params.id)) return res.sendStatus(400);
  const data=await archivedOrder(req.params.id);
  if (!data) return res.status(404).json({erro:"Ficha ainda não importada."});
  res.json({data});
}));

mountServiceOrderDocuments(blingRouter, {
  guard: (permission, handler) => [guardBling(permission), wrap(handler)],
  archiveDetail: archivedOrder, queuePhoto: queueServiceOrderPhoto, q, cachedDetail, lock: lockBlingRecord, runLocked: withBlingRecordLock, audit: auditBlingWrite
});

mountBlingFinance(blingRouter, {
  guard: (handler, action) => [guardBling("bling.financeiro." + action), wrap(handler)],
  request: blingRequest,
  lock: lockBlingRecord,
  invalidate: invalidateBlingCache,
  audit: auditBlingWrite,
});

mountBlingRegistry(blingRouter, {
  guard: handler => [admin, wrap(handler)],
  request: blingRequest,
  q, transaction, auditar,
});

const snapshotJobs=new Map();
const snapshotFailures=new Map();
const snapshotProgress=new Map();
const reconciliationJobs = new Map();

blingRouter.get("/integracao/resumo", admin, wrap(async (_req, res) => {
  const [tokens, schedule, entries, registryTables] = await Promise.all([
    q("SELECT updated_at, token_enc FROM rp_bling_tokens WHERE id=1"),
    q(`SELECT resource, date_from, date_to FROM rp_bling_finance_schedule
       ORDER BY last_requested DESC LIMIT 12`),
    q(`SELECT user_id, resource, record_id, operation, fields, created_at
       FROM rp_bling_write_audit ORDER BY id DESC LIMIT 30`),
    q(`SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_bling_contact_links'`),
  ]);
  const periods = await Promise.all(schedule.map(async ({ resource, date_from: from, date_to: to }) => {
    const key = snapshotKey(resource, from, to);
    const stored = await readStored(key) ?? await readStored(legacySnapshotKey(resource, from, to));
    return {
      resource, from, to, updatedAt: stored?.updatedAt ?? null, records: stored?.data?.length ?? null,
      durationMs: stored?.durationMs ?? null, detailQueries: stored?.detailQueries ?? null,
      refreshing: snapshotJobs.has(key), statusBling: snapshotFailures.get(key)?.status ?? null,
    };
  }));
  let scope = null;
  if (configured() && tokens[0]?.token_enc) {
    const raw = decrypt(tokens[0].token_enc).scope;
    if (typeof raw === "string" && raw.length <= 2000 && /^[\w.,: -]+$/.test(raw)) scope = raw;
  }
  const registry = registryTables.length
    ? (await q("SELECT COUNT(*) AS linked FROM rp_bling_contact_links"))[0].linked : null;
  res.json({
    configured: configured(), authorized: Boolean(tokens[0]), authorizedAt: tokens[0]?.updated_at ?? null,
    scope, periods, registry, entries,
  });
}));

function sortFinanceRows(rows) {
  return [...rows].sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)) ||
    String(a.id).localeCompare(String(b.id), "pt-BR", { numeric: true }));
}

async function fetchFinanceDueRows(resource, from, to) {
  const rows = new Map();
  for (let page = 1; page <= 50; page++) {
    const response = await blingRequest(resources[resource] + "?" + financeDueDateQuery(resource, from, to, page));
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("bling:" + response.status);
    }
    const { data } = await response.json();
    if (!Array.isArray(data)) throw new Error("invalid_list");
    for (const row of data) {
      if (row.id && row.vencimento >= from && row.vencimento <= to) rows.set(String(row.id), row);
    }
    if (data.length < 100) break;
    if (page === 50) throw new Error("page_limit");
  }

  return sortFinanceRows(rows.values());
}

async function buildFinanceSnapshot(resource, from, to, key) {
  const generation = cacheGeneration;
  const startedAt = Date.now();
  const previous = await readStored(key) ?? await readStored(legacySnapshotKey(resource, from, to));
  const ordered = await fetchFinanceDueRows(resource, from, to);
  const progress = { data: ordered, done: 0 };
  if (generation !== cacheGeneration) return;
  snapshotProgress.set(key, progress);
  const refs = new Map();
  const previousById = new Map(previous?.data.map(row => [String(row.id), row]));
  let detailQueries = 0;

  for (const row of ordered) {
    if (isOpenFinance(row)) continue;
    reuseClosedFinanceDetails(row, previousById.get(String(row.id)));
    if (resource !== "pagar" || row.contato?.nome || row.contato?.id) progress.done++;
  }

  for (const row of ordered.filter(row => isOpenFinance(row) || (resource === "pagar" && !row.contato?.nome && !row.contato?.id))) {
    if (generation !== cacheGeneration) return;
    detailQueries++;
    const detail = await cachedDetail(resource, String(row.id));
    if (detail.status === 429) throw new Error("bling:429");
    if (!detail.data && detail.status !== 404) throw new Error("bling:" + (detail.status ?? 502));
    // A record removed during pagination cannot contribute to complete totals.
    if (!detail.data) { row._geRemoved = true; progress.done++; continue; }
    const listValues = { situacao: row.situacao, vencimento: row.vencimento, valor: row.valor };
    const detailStatus = detail.data.situacao?.id ?? detail.data.situacao;
    const listStatus = row.situacao?.id ?? row.situacao;
    Object.assign(row, detail.data, listValues);
    if (Number(detailStatus) !== Number(listStatus) || cents(detail.data.valor) !== cents(listValues.valor)) {
      row.saldo = null;
    }

    for (const [field, type] of [["contato", "contatos"], ["formaPagamento", "formas"]]) {
      const current = row[field];
      const id = String(current?.id ?? current ?? "");
      if (!/^[1-9]\d{0,17}$/.test(id) || current?.nome || current?.descricao) continue;
      const refKey = type + "/" + id;
      if (!refs.has(refKey)) {
        const result = await cachedDetail(type, id);
        if (result.status === 429) throw new Error("bling:429");
        refs.set(refKey, result.data ?? null);
      }
      const ref = refs.get(refKey);
      if (ref) row[field] = { id, nome: ref.nome ?? ref.descricao };
    }
    row._geDone = true;
    progress.done++;
  }

  if (generation !== cacheGeneration) return;
  const data = sortFinanceRows(ordered.filter(row => !row._geRemoved));
  await saveStored(key, {
    data, updatedAt: Date.now(), durationMs: Date.now() - startedAt, detailQueries,
  }, 604800);
}

function snapshotKey(resource, from, to) {
  return "finance:v3:" + resource + ":" + from + ":" + to;
}

function legacySnapshotKey(resource, from, to) {
  return "finance:v2:" + resource + ":" + from + ":" + to;
}

function startSnapshot(resource, from, to, key) {
  const generation = cacheGeneration;
  const job = buildFinanceSnapshot(resource, from, to, key)
    .then(() => snapshotFailures.delete(key))
    .catch(error => {
      if (generation !== cacheGeneration) return;
      const status = /^bling:(\d{3})$/.exec(error.message)?.[1];
      snapshotFailures.set(key, { at: Date.now(), status: status ? Number(status) : null });
      console.warn("[bling] Sincronização financeira incompleta", { resource, status: status ?? "indisponivel" });
      if (snapshotFailures.size > 100) snapshotFailures.delete(snapshotFailures.keys().next().value);
    })
    .finally(() => {
      snapshotJobs.delete(key);
      if (!snapshotFailures.has(key)) snapshotProgress.delete(key);
      else if (snapshotProgress.size > 12) snapshotProgress.delete(snapshotProgress.keys().next().value);
    });
  snapshotJobs.set(key, job);
  return job;
}
blingRouter.get("/financeiro/pagar/sugestoes", guardBling("bling.financeiro.ver"), wrap(async(req,res)=>{
  const pesquisa=String(req.query.pesquisa??"").trim(), pagina=Number(req.query.pagina??1);
  if (!pesquisa || pesquisa.length>160 || !Number.isSafeInteger(pagina) || pagina<1) return res.status(400).json({erro:"Informe um termo de pesquisa válido."});
  const rows=await listPayload("contatos?"+new URLSearchParams({pesquisa,criterio:"1",pagina:String(pagina),limite:"20"}),res);
  if (!rows) return;
  res.json({data:rows.map(({id,nome,numeroDocumento,situacao})=>({id,nome,numeroDocumento,situacao})),hasMore:rows.length===20});
}));

blingRouter.get("/financeiro/pagar/pesquisa", guardBling("bling.financeiro.ver"), wrap(async (req,res) => {
  const {from,to} = req.query;
  const termo = String(req.query.termo || "").trim();
  if (!isFinancePeriod(from,to) || termo.length < 2 || termo.length > 160) return res.status(400).json({erro:"Revise o período e o termo de pesquisa."});
  const contatos = new Map();
  async function pages(path,params,visit) {
    for (let page=1; page<=50; page++) {
      const rows=await listPayload(path+"?"+new URLSearchParams({...params,pagina:String(page),limite:"100"}),res);
      if (!rows) return false;
      rows.forEach(visit);
      if (rows.length<100) return true;
    }
    res.status(422).json({erro:"Refine sua pesquisa para consultar todos os resultados."});
    return false;
  }
  const selected=req.query.idContato;
  if (selected!==undefined && !isBlingId(selected)) return res.status(400).json({erro:"Contato inválido."});
  const filter=selected?{"idsContatos[]":String(selected),criterio:"1"}:{pesquisa:termo,criterio:"1"};
  if (!await pages("contatos",filter,row=>{if(row.id && (!selected || String(row.id)===String(selected)))contatos.set(String(row.id),row.nome)})) return;
  const found=new Map();
  for (const [id,nome] of contatos) {
    const filters={idContato:id,dataVencimentoInicial:from,dataVencimentoFinal:to,situacao:"2"};
    if (!await pages("contas/pagar",filters,row=>{
      if (String(row.contato?.id??row.contato)!==id || Number(row.situacao?.id??row.situacao)!==2 || row.vencimento<from || row.vencimento>to) return;
      found.set(String(row.id),{...row,contato:{id,nome}});
    })) return;
  }
  const titles=[];
  for (const [id, summary] of found) {
    const detail=await cachedDetail("pagar",id);
    if (detail.status===404) continue;
    if (!detail.data) {
      return res.status([403,429].includes(detail.status)?detail.status:502)
        .json({erro:"Não foi possível carregar os detalhes das contas pagas.",statusBling:detail.status});
    }
    const title={...summary,...detail.data};
    const contactId=String(title.contato?.id??title.contato);
    if (!contatos.has(contactId) || Number(title.situacao?.id??title.situacao)!==2 ||
        title.vencimento<from || title.vencimento>to) continue;
    title.contato={...title.contato,id:contactId,nome:contatos.get(contactId)};
    titles.push(title);
  }
  res.json({data:sortFinanceRows(titles),contatos:[...contatos].map(([id,nome])=>({id,nome}))});
}));

blingRouter.get("/financeiro/:resource/snapshot", guardBling("bling.financeiro.ver"), wrap(async (req, res) => {
  const { resource } = req.params;
  const { from, to } = req.query;
  if (!isFinanceResource(resource) || !isFinancePeriod(from, to)) {
    return res.status(400).json({ erro: "Informe um período válido de até um ano." });
  }
  if (!configured()) return res.status(503).json({ erro: "Configuração Bling incompleta." });
  const key = snapshotKey(resource, from, to);
  const current = await readStored(key);
  const stored = current ?? await readStored(legacySnapshotKey(resource, from, to));
  let job = snapshotJobs.get(key);
  const failure = snapshotFailures.get(key);
  if ((!current || Date.now() - current.updatedAt > (req.query.refresh === "1" ? 15000 : 300000)) && !job && snapshotJobs.size < 1 &&
      (!failure || Date.now() - failure.at > 60000)) {
    await q(`INSERT INTO rp_bling_finance_schedule(resource,date_from,date_to,last_requested) VALUES(?,?,?,UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE last_requested=UTC_TIMESTAMP()`, [resource, from, to]);
    job = snapshotJobs.get(key);
    if (!job && !snapshotJobs.size) job = startSnapshot(resource, from, to, key);
  }
  const progress = snapshotProgress.get(key);
  res.json({
    data: stored?.data ?? null,
    updatedAt: stored?.updatedAt ?? null,
    durationMs: stored?.durationMs ?? null,
    detailQueries: stored?.detailQueries ?? null,
    partial: !stored && progress ? { ...progress, data: progress.data.filter(row => !row._geRemoved) } : null,
    refreshing: !!job,
    failed: !!failure && !job,
    statusBling: failure?.status ?? null,
  });
}));

blingRouter.post("/financeiro/:resource/exportar", guardBling("bling.financeiro.exportar"), wrap(async (req, res) => {
  if (req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
  const { resource } = req.params;
  const { from, to, kind, ids } = req.body ?? {};
  if (!isFinanceResource(resource) || !isFinancePeriod(from, to) || !["selecionados", "conciliacao"].includes(kind) ||
      (kind === "selecionados" && (!Array.isArray(ids) || !ids.length || ids.length > 5000 || ids.some(id => !isBlingId(id))))) {
    return res.sendStatus(400);
  }
  const stored = await readStored(snapshotKey(resource, from, to)) ?? await readStored(legacySnapshotKey(resource, from, to));
  if (!stored?.data) return res.status(409).json({ erro: "Aguarde a sincronização do período antes de exportar." });
  const selection = new Set(kind === "selecionados" ? ids.map(String) : []);
  const rows = kind === "conciliacao" ? stored.data : stored.data.filter(row => selection.has(String(row.id)));
  if (kind === "selecionados" && rows.length !== selection.size) {
    return res.status(409).json({ erro: "A lista mudou. Atualize e selecione os lançamentos novamente." });
  }
  await auditar(req.usuario.id, "bling.financeiro.exportar", resource + " · " + kind + " · " + rows.length + " títulos", req.ip);
  res.attachment(kind + "-" + resource + ".csv").type("text/csv; charset=utf-8").send(financeCsv(rows, kind));
}));

async function reconcileFinance(resource, from, to, stored, job) {
  const live = await fetchFinanceDueRows(resource, from, to);
  const open = live.filter(isOpenFinance);
  job.total = open.length;
  for (const row of open) {
    const response = await blingRequest(resources[resource] + "/" + row.id);
    if (response.status === 404) {
      await response.body?.cancel();
      row.removed = true;
    } else if (!response.ok) {
      await response.body?.cancel();
      throw new Error("bling:" + response.status);
    } else {
      const detail = (await response.json())?.data;
      if (!detail || String(detail.id) !== String(row.id)) throw new Error("invalid_account");
      Object.assign(row, {
        situacao: detail.situacao, saldo: detail.saldo, valor: detail.valor,
        vencimento: detail.vencimento,
      });
    }
    job.checked++;
  }
  const current = live.filter(row => !row.removed && row.vencimento >= from && row.vencimento <= to);
  const fields = row => row && ({ vencimento: row.vencimento, situacao: row.situacao?.id ?? row.situacao, valor: row.valor, saldo: row.saldo });
  return {
    savedAt: stored.updatedAt,
    currentAt: Date.now(),
    savedCount: stored.data.length,
    currentCount: current.length,
    savedOpen: financeOpenTotals(stored.data),
    currentOpen: financeOpenTotals(current),
    changes: compareFinanceRows(stored.data, current).map(item => ({
      id: item.id, tipo: item.tipo, anterior: fields(item.anterior), atual: fields(item.atual),
    })),
  };
}

blingRouter.get("/financeiro/:resource/conciliacao", guardBling("bling.financeiro.ver"), wrap(async (req, res) => {
  const { resource } = req.params;
  const { from, to } = req.query;
  if (!isFinanceResource(resource) || !isFinancePeriod(from, to)) return res.sendStatus(400);
  if (!configured()) return res.sendStatus(503);
  const key = snapshotKey(resource, from, to);
  const stored = await readStored(key) ?? await readStored(legacySnapshotKey(resource, from, to));
  if (!stored) return res.status(409).json({ erro: "Aguarde uma sincronização completa antes de conciliar." });

  for (const [otherKey, entry] of reconciliationJobs) {
    if (entry.finishedAt && Date.now() - entry.finishedAt > 120000) reconciliationJobs.delete(otherKey);
  }
  let job = reconciliationJobs.get(key);
  if (!job) {
    if ([...reconciliationJobs.values()].some(entry => !entry.finishedAt)) {
      return res.status(409).json({ erro: "Já existe uma conciliação em andamento. Tente novamente em instantes." });
    }
    job = { checked: 0, total: null };
    reconciliationJobs.set(key, job);
    reconcileFinance(resource, from, to, stored, job)
      .then(result => { job.result = result; })
      .catch(error => { job.error = Number(/^bling:(\d{3})$/.exec(error.message)?.[1]) || 502; })
      .finally(() => { job.finishedAt = Date.now(); });
  }
  if (job.error) return res.status([403, 429].includes(job.error) ? job.error : 502)
    .json({ erro: "Não foi possível concluir a comparação com o Bling.", statusBling: job.error });
  if (job.result) return res.json(job.result);
  res.status(202).json({ pending: true, checked: job.checked, total: job.total });
}));

async function refreshScheduledFinance() {
  if (!configured() || snapshotJobs.size) return;
  await schema();
  const [authorized] = await q("SELECT id FROM rp_bling_tokens WHERE id=1");
  if (!authorized) return;
  const schedules = await q(`SELECT resource,date_from,date_to FROM rp_bling_finance_schedule
    WHERE last_requested > DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY) ORDER BY last_requested DESC LIMIT 12`);
  for (const { resource, date_from: from, date_to: to } of schedules) {
    if (!isFinanceResource(resource) || !isFinancePeriod(from, to)) continue;
    const key = snapshotKey(resource, from, to);
    const stored = await readStored(key);
    if (snapshotJobs.size) return;
    if (stored && Date.now() - stored.updatedAt < 1800000) continue;
    const failure = snapshotFailures.get(key);
    if (failure && Date.now() - failure.at < 120000) continue;
    startSnapshot(resource, from, to, key);
    return;
  }
}
const financeTimer=setInterval(()=>refreshScheduledFinance().catch(()=>{}),60000);
financeTimer.unref();

async function warmProductCatalog() {
  if (!configured()) return;
  await schema();
  const [authorized] = await q("SELECT id FROM rp_bling_tokens WHERE id=1");
  if (authorized) await productSync.warm();
}
setTimeout(() => warmProductCatalog().catch(() => {}), 1000).unref();
setInterval(() => warmProductCatalog().catch(() => {}), productSync.tickMs).unref();





blingRouter.get("/estoque/reposicao", guardBling("bling.estoque.ver"), wrap(async (_req,res) => {
  const snapshot = await productSync.getCatalog();
  if (!snapshot) return res.status(503).json({erro:"O catálogo ainda está sincronizando."});
  const data = [];
  let incompletos = 0;
  for (let i=0; i<snapshot.products.length; i+=100) {
    const batch = snapshot.products.slice(i,i+100).filter(p=>p.situacao==="A" && p.tipo!=="S");
    const details = await productSync.readDetails(batch.map(p=>p.id));
    for (const p of batch) {
      const minimo = details[p.id]?.data?.estoque?.minimo;
      const saldo = snapshot.stock[p.id]?.saldoFisicoTotal;
      if (!Number.isFinite(saldo) || !Number.isFinite(minimo)) { incompletos++; continue; }
      if (saldo<minimo) data.push({nome:p.nome,codigo:p.codigo,minimo,saldo,comprar:minimo-saldo});
    }
  }
  res.json({data,incompletos,atualizado:snapshot.updatedAt});
}));

function stockWriteAllowed(req,res,next) {
  if (req.usuario?.perfil !== "admin" || req.get("origin") !== "https://rodrinoxpro.com.br" || !req.is("application/json")) return res.sendStatus(403);
  next();
}
blingRouter.post("/estoque/lancamentos",guardBling("bling.estoque.ver"),stockWriteAllowed,wrap(async(req,res)=>{
  const {chave,produto,deposito,operacao,quantidade,observacoes}=req.body||{};
  if (!/^[0-9a-f-]{36}$/.test(chave) || ![produto,deposito].every(v=>isBlingId(v)&&Number.isSafeInteger(Number(v))) ||
      !["E","S","B"].includes(operacao) || !Number.isFinite(quantidade) || quantidade<0 || (quantidade===0 && operacao!=="B") ||
      typeof observacoes!=="string" || observacoes.length>500) return res.sendStatus(400);
  await q("CREATE TABLE IF NOT EXISTS rp_stock_submissions (token CHAR(36) PRIMARY KEY,author BIGINT NOT NULL,state VARCHAR(16) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
  const inserted=await q("INSERT IGNORE INTO rp_stock_submissions(token,author,state) VALUES(?,?,'pendente')",[chave,req.usuario.id]);
  if (!inserted.affectedRows) {
    const [row]=await q("SELECT state FROM rp_stock_submissions WHERE token=? AND author=?",[chave,req.usuario.id]);
    return row?.state==="confirmado"?res.json({ok:true}):res.status(409).json({erro:"Lançamento pendente de conferência. Consulte o saldo antes de iniciar outro."});
  }
  const response=await blingRequest("estoques",{method:"POST",body:{produto:{id:Number(produto)},deposito:{id:Number(deposito)},operacao,quantidade,observacoes}});
  await response.body?.cancel();
  if (!response.ok) {
    if ([400,403,422,429].includes(response.status)) await q("DELETE FROM rp_stock_submissions WHERE token=?",[chave]);
    return res.status(response.status>=500?502:response.status).json({erro:"O ERP não confirmou o lançamento. Confira a permissão, os campos e o saldo."});
  }
  await q("UPDATE rp_stock_submissions SET state='confirmado' WHERE token=?",[chave]);
  await Promise.allSettled([productSync.invalidate(produto,{}),invalidateBlingCache()]);
  res.json({ok:true});
}));

blingRouter.post("/estoque/checkin/:id",guardBling("bling.estoque.ver",blingResourcePermission("notasEntrada")),stockWriteAllowed,wrap(async(req,res)=>{
  const {id}=req.params;
  const counts=req.body?.quantidades;
  if (!isBlingId(id)||!Array.isArray(counts)||!counts.length||counts.some(v=>!Number.isFinite(v)||v<0)) return res.sendStatus(400);
  const invoice=await cachedDetail("notasEntrada",id);
  if (!invoice.data || String(invoice.data.tipo)!=="0" || invoice.data.itens?.length!==counts.length) return res.status(409).json({erro:"Confira os itens e o tipo da nota de entrada."});
  const lines=invoice.data.itens.map((v,i)=>({codigo:v.codigo,descricao:v.descricao,esperado:v.quantidade,recebido:counts[i]}));
  await q("CREATE TABLE IF NOT EXISTS rp_stock_receipts (invoice VARCHAR(18) PRIMARY KEY,author BIGINT NOT NULL,items MEDIUMTEXT NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
  const result=await q("INSERT IGNORE INTO rp_stock_receipts(invoice,author,items) VALUES(?,?,?)",[id,req.usuario.id,JSON.stringify(lines)]);
  if(!result.affectedRows)return res.status(409).json({erro:"Esta nota já tem conferência registrada no portal."});
  res.json({ok:true});
}));


const productionRead = guardBling("bling.estoque.ver");
const productionWrite = guardBling("bling.estoque.ver","bling.estoque.gerirProducao");
blingRouter.get("/producao/situacoes",productionRead,wrap(async (_req,res)=>{
  const modules=await listPayload("situacoes/modulos",res);
  if (!modules) return;
  const mod=modules.find(m=>/produ[cç][aã]o/i.test([m.nome,m.descricao].join(" ")));
  if (!isBlingId(mod?.id)) return res.status(502).json({erro:"O ERP não retornou o módulo de produção."});
  const data=await listPayload("situacoes/modulos/"+mod.id,res);
  if(data) res.json({data});
}));
blingRouter.get("/producao/produtos",productionRead,wrap(async(req,res)=>{
  const nome=String(req.query.nome??"").trim();
  if(nome.length<2||nome.length>120)return res.sendStatus(400);
  const rows=await listPayload("produtos?"+new URLSearchParams({nome,tipo:"E",criterio:"2",limite:"100"}),res);
  if(rows)res.json({data:rows.map(({id,nome,codigo})=>({id,nome,codigo}))});
}));
blingRouter.post("/producao/operacoes",productionWrite,wrap(async(req,res)=>{
  if(req.get("origin")!=="https://rodrinoxpro.com.br"||!req.is("application/json"))return res.sendStatus(403);
  if(!configured())return res.sendStatus(503);
  const b=req.body??{},positive=n=>Number.isSafeInteger(n)&&n>0;
  if(!/^[a-f0-9-]{36}$/.test(b.ticket)||!["criar","situacao","excluir"].includes(b.acao))return res.sendStatus(400);
  const create=b.acao==="criar",remove=b.acao==="excluir";
  if((!create&&!positive(b.id))||(!remove&&!positive(b.situacao)))return res.sendStatus(400);
  let payload,method,path="ordens-producao";
  if(create){
    if(![b.numero,b.produto,b.origem,b.destino].every(positive)||!Number.isFinite(b.quantidade)||b.quantidade<=0||
      [b.inicio,b.fim].some(v=>v&&!isBlingDate(v))||(b.inicio&&b.fim&&b.fim<b.inicio))return res.sendStatus(400);
    method="POST";
    payload={numero:b.numero,deposito:{idOrigem:b.origem,idDestino:b.destino},situacao:{id:b.situacao},itens:[{produto:{id:b.produto},quantidade:b.quantidade}],
      ...(b.inicio&&{dataPrevisaoInicio:b.inicio}),...(b.fim&&{dataPrevisaoFinal:b.fim}),responsavel:String(b.responsavel??"").slice(0,120),observacoes:String(b.obs??"").slice(0,5000)};
  }else{
    path+="/"+b.id;
    if(remove)method="DELETE";
    else{
      if(b.quantidade!=null&&(!Number.isFinite(b.quantidade)||b.quantidade<=0))return res.sendStatus(400);
      method="PUT";path+="/situacoes";payload={idSituacao:b.situacao,observacoes:String(b.obs??"").slice(0,5000),...(b.quantidade!=null&&{quantidade:b.quantidade})};
    }
  }
  await q("CREATE TABLE IF NOT EXISTS rp_production_requests (ticket CHAR(36) PRIMARY KEY, author BIGINT NOT NULL, op_id VARCHAR(20), action_name VARCHAR(16), result_id VARCHAR(20), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
  const saved=await q("INSERT IGNORE INTO rp_production_requests(ticket,author,op_id,action_name) VALUES(?,?,?,?)",[b.ticket,req.usuario.id,b.id??null,b.acao]);
  if(!saved.affectedRows){
    const [old]=await q("SELECT result_id FROM rp_production_requests WHERE ticket=? AND author=?",[b.ticket,req.usuario.id]);
    return old?.result_id?res.json({ok:true,id:old.result_id}):res.status(409).json({erro:"Resultado pendente. Confira a listagem antes de repetir."});
  }
  const response=await blingRequest(path,{method,...(payload&&{body:payload})});
  if(!response.ok){
    const detail=await response.json().catch(()=>null);
    if([400,403,404,422,429].includes(response.status))await q("DELETE FROM rp_production_requests WHERE ticket=?",[b.ticket]);
    const fields=detail?.error?.fields;
    return res.status(response.status>=500?502:response.status).json({erro:Array.isArray(fields)&&fields.length?fields.map(f=>f.msg||f.message).filter(Boolean).join(" · "):"O ERP não confirmou a operação. Confira os campos e o escopo de ordens de produção."});
  }
  const data=(await response.json().catch(()=>null))?.data;
  const id=String(data?.id??b.id??"");
  await q("UPDATE rp_production_requests SET result_id=? WHERE ticket=?",[id||"confirmada",b.ticket]);
  await Promise.allSettled([invalidateBlingCache(),auditBlingWrite(req.usuario.id,"ordens-producao",id,method,Object.keys(payload??{}))]);
  res.json({ok:true,id});
}));
blingRouter.get("/producao/produtos/:id/foto",guardBling("bling.estoque.ver","bling.cadastros.ver"),wrap(async(req,res)=>{
  if(!isBlingId(req.params.id))return res.sendStatus(400);
  const response=await blingRequest("produtos/"+req.params.id);
  if(!response.ok){await response.body?.cancel();return res.sendStatus(response.status);}
  const {data}=await response.json(), imgs=data?.midia?.imagens??{};
  const urls=[...(imgs.internas??[]).flatMap(x=>[x.linkMiniatura,x.link]),...(imgs.externas??[]).map(x=>x.link),data?.imagemURL];
  res.json({urls:[...new Set(urls.filter(x=>typeof x==="string"&&x.startsWith("https://")))]});
}));
blingRouter.get("/producao/produtos/:id/composicao",guardBling("bling.estoque.ver","bling.cadastros.ver"),wrap(async(req,res)=>{
  if(!isBlingId(req.params.id))return res.sendStatus(400);
  const response=await blingRequest("produtos/estruturas/"+req.params.id);
  if(!response.ok){await response.body?.cancel();return res.sendStatus(response.status);}
  const {data}=await response.json();res.json({data:data?.componentes??data?.estrutura?.componentes??[]});
}));
