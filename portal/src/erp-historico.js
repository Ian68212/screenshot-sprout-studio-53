import { montarVendaRapida } from "./venda-rapida.js";
import { prepararOficina } from "./oficina/base.js";
import { podeAcessarMenu } from "./menu-permissoes.js";
import { moduleActions } from "./module-actions.js";
import { Router } from "express";
import { mountLocal } from "./erp-local.js";
import { mountProducao } from "./erp-producao-routes.js";
import { mountFiscalTests } from "./erp-homologacao-routes.js";
import { mountFiscalCentral } from "./erp-fiscal-central.js";
import { mountEventosNfe } from "./nfe-eventos-central.js";
import { mountNfseAvulsa } from "./erp-nfse-avulsa.js";
import { q, transaction } from "./db.js";
import { blingServiceOrders } from "./bling-oauth.js";
import { isBlingId } from "./bling-finance.js";
import { sections, backupFiles, readBackup } from "./erp-backup.js";
import { ensureHistory, saveBackup, attachRecoveredPhotos, orderProgress } from "./erp-historico-db.js";

// Delegação fiscal por módulo, sem acesso ao backup, ERP histórico ou credenciais.
export function rotaFiscalDelegada(method,path,emitir){
 if (method==="GET" || method==="HEAD") return [
  /^\/fiscal\/acesso$/,
  /^\/fiscal\/central\/nfse-oficial\/[1-9]\d{0,14}\/(?:xml|pdf|recibo)$/,
  /^\/fiscal\/central\/(?:preparacoes|oficina|arquivo|arquivo\/[1-9]\d{0,15}\/xml|configuracoes|informacoes-empresa|catalogo-produtos|produto-fiscal|item-produto|item-historico|cep-ibge|vendas|nfse-avulsa(?:\/[1-9]\d{0,15}\/xml)?|danfe\/(?:arquivo|archive|prod|test)\/[1-9]\d{0,43})$/,
  /^\/fiscal\/central\/naturezas(?:\/(?:modelo|padroes|[1-9]\d{0,15}))?$/,
  /^\/fiscal\/central\/consultas\/[a-z-]+(?:\/[a-z-]+\/[1-9]\d{0,15}(?:\/xml)?)?$/,
  /^\/fiscal\/producao(?:\/envio\/contexto|\/notas\/\d{44}(?:\/xml)?)?$/,
  /^\/fiscal\/(?:testes(?:\/\d{44}\/xml)?|rascunhos(?:\/[1-9]\d{0,15}\/xml)?|nfse-teste(?:\/xml)?)$/,
 ].some(r=>r.test(path));
 if(method!=="POST"||!emitir)return false;
 return [
  /^\/fiscal\/central\/(?:preparacoes|naturezas\/aplicar|venda-teste\/(?:modelo|gerar)|vendas\/[1-9]\d{0,15}\/preparar|nfse-avulsa(?:\/[1-9]\d{0,15}\/operar)?|nfse-lote\/(?:sugestoes|contexto|testar|consultar|emitir))$/,
  /^\/fiscal\/producao\/(?:modelo|rascunhos|operar\/(?:status|consultar|autorizar)|preparacoes\/[1-9]\d{0,15}\/(?:validar|gerar|renumerar)|notas\/\d{44}\/revisar-ficha)$/,
  /^\/fiscal\/(?:rascunho|testar\/(?:status|autorizar|nfse-(?:conexao|enviar|consultar)))$/,
 ].some(r=>r.test(path));
}
const router = Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
router.use(wrap(async(req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  if (!req.usuario) return res.sendStatus(401);
  if (!req.usuario.ativo || req.usuario.senha_provisoria) return res.sendStatus(403);
  const administrar=req.usuario.perfil==="admin";
  if(administrar) req.fiscalAccess={acesso:true,emitir:true,administrar:true};
  else {
    if(!req.path.startsWith("/fiscal/") || !await podeAcessarMenu(req.usuario,"emissao-notas"))
      return res.sendStatus(403);
    const {emitir}=await moduleActions(req.usuario,"emissao-notas");
    if(!rotaFiscalDelegada(req.method,req.path,emitir))
      return res.status(403).json({erro:"Ação fiscal não autorizada para este perfil."});
    req.fiscalAccess={acesso:true,emitir:!!emitir,administrar:false};
  }
  if (req.method==="POST" && (!(req.is("application/json") || (/^\/fiscal\/(?:testar\/(?:status|autorizar|nfse-(?:conexao|enviar|consultar))|producao\/(?:rascunhos|operar\/(?:status|consultar|autorizar))|central\/eventos\/[1-9]\d{0,15}\/enviar|central\/nfse-avulsa\/[1-9]\d{0,15}\/operar|central\/certificado-digital)$/.test(req.path) && req.is("multipart/form-data")))||req.get("origin")!=="https://rodrinoxpro.com.br")) return res.sendStatus(403);
  return next();
}),wrap(async(_req,_res,next)=>{await ensureHistory();next();}));
router.get("/fiscal/acesso",(req,res)=>res.json(req.fiscalAccess));

router.get("/", wrap(async(_req,res)=>{
  const lotes=await q("SELECT hash,nome,resumo,criado_em FROM rp_hist_lote ORDER BY criado_em DESC");
  res.json({arquivos:(await backupFiles()).map(f=>f.name),lotes:lotes.map(b=>({...b,resumo:JSON.parse(b.resumo)})),
    modulos:sections,ordens:await orderProgress(),
    certificado:!!(process.env.SEFAZ_PFX_BASE64 && process.env.SEFAZ_PFX_PASSWORD)});
}));
router.post("/importar",wrap(async(req,res)=>{
  let data;
  try {data=await readBackup(req.body?.nome);} catch(error) {
    console.error("[histórico] Leitura do backup:",error.code||error.name);
    return res.status(422).json({erro:"O ZIP selecionado não pôde ser lido como um backup válido da pasta privada."});
  }
  res.json(await saveBackup(data,req.body.nome,req.usuario.id,req.ip));
}));
function page(req) {
  const n=Number(req.query.pagina||1);
  return Number.isSafeInteger(n)&&n>=1&&n<=100000 ? n : null;
}
router.get("/lotes/:hash/:modulo",wrap(async(req,res)=>{
  const {hash,modulo}=req.params, n=page(req);
  if (!/^[a-f0-9]{64}$/.test(hash)||!Object.hasOwn(sections,modulo)||!n) return res.sendStatus(400);
  const term=String(req.query.busca||"").trim().slice(0,160);
  const binds=[hash,modulo];
  const docs=["nfe","guiasPagamento"].includes(modulo);
  const table=docs?"rp_hist_documento":"rp_hist_linha";
  const where=" WHERE lote=? AND modulo=?"+(term?" AND LOCATE(?, "+(docs?"nome":"dados")+")>0":"");
  if(term) binds.push(term);
  const order=docs?"id":"linha";
  const rows=await q("SELECT "+(docs?"id,nome,OCTET_LENGTH(arquivo) tamanho":"linha,dados")+" FROM "+table+where+" ORDER BY "+order+" LIMIT 41 OFFSET "+((n-1)*40),binds);
  res.json({mais:rows.length>40,linhas:rows.slice(0,40).map(r=>docs?r:JSON.parse(r.dados))});
}));
router.get("/documentos/:id",wrap(async(req,res)=>{
  if(!isBlingId(req.params.id)) return res.sendStatus(400);
  const [file]=await q("SELECT nome,arquivo FROM rp_hist_documento WHERE id=?",[req.params.id]);
  if (!file) return res.sendStatus(404);
  res.set({"X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"});
  res.attachment(file.nome.split("/").pop()).type("application/octet-stream").send(file.arquivo);
}));

async function getOrigin(resource) {
  const response=await blingServiceOrders.request(resource);
  if(!response.ok) {
    await response.body?.cancel();
    const err=new Error("Consulta de ordens recusada.");
    err.status=response.status;err.retry=response.headers.get("retry-after");throw err;
  }
  return (await response.json()).data;
}
async function orderBatch() {
  await blingServiceOrders.ready();
  const initial=await orderProgress();
  if(!initial.enumerada) {
    const rows=await getOrigin("ordens/servico?pagina="+initial.pagina+"&limite=100");
    if(!Array.isArray(rows)||rows.length>100||rows.some(r=>!isBlingId(r.id)||!isBlingId(r.numero))) throw Error("Lista inválida.");
    await transaction(async run=>{
      let added=0;
      for(const r of rows) {
        const result=await run("INSERT INTO rp_hist_os (id,numero,lista) VALUES (?,?,?) ON DUPLICATE KEY UPDATE numero=VALUES(numero),lista=VALUES(lista)",[String(r.id),String(r.numero),JSON.stringify(r)]);
        if (result.affectedRows===1) added++;
      }
      if(rows.length===100 && initial.pagina>1 && !added) throw Error("Paginação repetida.");
      await run("INSERT INTO rp_hist_os_carga (id,pagina,enumerada) VALUES (1,?,?) ON DUPLICATE KEY UPDATE pagina=VALUES(pagina),enumerada=VALUES(enumerada)",[initial.pagina+1,rows.length<100?1:0]);
    });
  } else {
    const pending=await q("SELECT id,numero FROM rp_hist_os WHERE ficha IS NULL ORDER BY numero DESC LIMIT 6");
    for(const item of pending) {
      const detail=await getOrigin("ordens/servico/"+item.id);
      if(String(detail?.id)!==item.id||String(detail.numero)!==String(item.numero)) throw Error("Identidade da ordem divergente.");
      await q("UPDATE rp_hist_os SET ficha=? WHERE id=?",[JSON.stringify(detail),item.id]);
    }
    if(pending.length<6 || initial.completas+pending.length>=initial.listadas) await attachRecoveredPhotos();
  }
  return orderProgress();
}
router.post("/ordens/importar",wrap(async(req,res)=>{
  if (!blingServiceOrders.configured()) return res.status(503).json({erro:"Conexão da origem indisponível."});
  await blingServiceOrders.archiveLock(async()=>{
    try {res.json(await orderBatch());}
    catch(error) {
      if(error.retry && /^\d{1,5}$/.test(error.retry))res.set("Retry-After",error.retry);
      console.error("[histórico] Consulta de OS",error.status||error.code||error.name);
      res.status(error.status===429?429:502).json({erro:error.status===429?"A origem solicitou uma pausa. A importação pode ser retomada.":"Não foi possível concluir este lote de ordens. O progresso anterior foi preservado."});
    }
  },()=>res.status(409).json({erro:"Uma importação de ordens está em andamento."}));
}));
router.get("/ordens",wrap(async(req,res)=>{
  const n=page(req),search=String(req.query.numero||"").trim();
  if(!n || (search&&!isBlingId(search)))return res.sendStatus(400);
  await prepararOficina();
  const rows=await q("SELECT o.id,o.numero,o.lista,o.ficha IS NOT NULL completa,c.criado_em cancelada_em FROM rp_hist_os o LEFT JOIN of_historico_cancelamento c ON c.os_id=o.id"+(search?" WHERE o.numero=?":"")+" ORDER BY o.numero DESC LIMIT 41 OFFSET "+((n-1)*40),search?[search]:[]);
  res.json({mais:rows.length>40,ordens:rows.slice(0,40).map(r=>({id:r.id,numero:r.numero,cliente:JSON.parse(r.lista).contato?.nome,completa:!!r.completa,cancelada_em:r.cancelada_em}))});
}));
router.get("/ordens/:id",wrap(async(req,res)=>{
  if(!isBlingId(req.params.id))return res.sendStatus(400);
  await prepararOficina();
  const [row]=await q("SELECT o.lista,o.ficha,c.criado_em cancelada_em,c.motivo FROM rp_hist_os o LEFT JOIN of_historico_cancelamento c ON c.os_id=o.id WHERE o.id=?",[req.params.id]);
  if(!row)return res.sendStatus(404);
  const anexos=await q("SELECT id,nome,OCTET_LENGTH(arquivo) tamanho FROM rp_os_anexos WHERE ordem_id=? ORDER BY id",[req.params.id]);
  const ficha=JSON.parse(row.ficha||row.lista);
  if(row.cancelada_em){ficha.situacaoOriginal=ficha.situacao;ficha.situacao={nome:"Cancelada no portal"};}
  res.json({ficha,anexos,completa:!!row.ficha,cancelada_em:row.cancelada_em,cancelamento_motivo:row.motivo});
}));

mountLocal(router,wrap);
mountProducao(router,wrap);
mountFiscalTests(router,wrap);
mountFiscalCentral(router,wrap);
mountEventosNfe(router,wrap);
mountNfseAvulsa(router,wrap);
montarVendaRapida(router,wrap);
export default router;

