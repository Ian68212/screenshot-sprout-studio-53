import { Router } from "express";
import https from "node:https";
import { q, transaction } from "./db.js";
import { blingServiceOrders } from "./bling-oauth.js";
import { isBlingId } from "./bling-finance.js";
import { sections, backupFiles, readBackup } from "./erp-backup.js";
import { ensureHistory, saveBackup, attachRecoveredPhotos, orderProgress } from "./erp-historico-db.js";

const router = Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
router.use((req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  if (!req.usuario) return res.sendStatus(401);
  if (req.usuario.perfil!=="admin" || !req.usuario.ativo || req.usuario.senha_provisoria) return res.sendStatus(403);
  if (req.method==="POST" && (!req.is("application/json")||req.get("origin")!=="https://rodrinoxpro.com.br")) return res.sendStatus(403);
  return next();
},wrap(async(_req,_res,next)=>{await ensureHistory();next();}));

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
    await attachRecoveredPhotos();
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
  const rows=await q("SELECT id,numero,lista,ficha IS NOT NULL completa FROM rp_hist_os"+(search?" WHERE numero=?":"")+" ORDER BY numero DESC LIMIT 41 OFFSET "+((n-1)*40),search?[search]:[]);
  res.json({mais:rows.length>40,ordens:rows.slice(0,40).map(r=>({id:r.id,numero:r.numero,cliente:JSON.parse(r.lista).contato?.nome,completa:!!r.completa}))});
}));
router.get("/ordens/:id",wrap(async(req,res)=>{
  if(!isBlingId(req.params.id))return res.sendStatus(400);
  const [row]=await q("SELECT lista,ficha FROM rp_hist_os WHERE id=?",[req.params.id]);
  if(!row)return res.sendStatus(404);
  const anexos=await q("SELECT id,nome,OCTET_LENGTH(arquivo) tamanho FROM rp_os_anexos WHERE ordem_id=? ORDER BY id",[req.params.id]);
  res.json({ficha:JSON.parse(row.ficha||row.lista),anexos,completa:!!row.ficha});
}));

const statusUrl="https://homologacao.nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx";
const ns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4";
router.post("/fiscal/status",wrap(async(_req,res)=>{
  if(!process.env.SEFAZ_PFX_BASE64||!process.env.SEFAZ_PFX_PASSWORD)
    return res.status(409).json({erro:"Certificado A1 e senha ainda não configurados no servidor."});
  const envelope='<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDadosMsg xmlns="'+ns+'"><consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>2</tpAmb><cUF>35</cUF><xServ>STATUS</xServ></consStatServ></nfeDadosMsg></soap:Body></soap:Envelope>';
  try {
    const result=await new Promise((resolve,reject)=>{
      const request=https.request(statusUrl,{method:"POST",pfx:Buffer.from(process.env.SEFAZ_PFX_BASE64,"base64"),
        passphrase:process.env.SEFAZ_PFX_PASSWORD,signal:AbortSignal.timeout(15000),
        headers:{"Content-Type":'application/soap+xml; charset=utf-8; action="'+ns+'/nfeStatusServicoNF"'}},response=>{
        if(response.statusCode!==200){response.resume();reject(Error());return;}
        let body="";response.setEncoding("utf8");response.on("error",reject).on("data",chunk=>{
          body+=chunk;if(body.length>131072)response.destroy(Error());
        }).on("end",()=>resolve(body));
      });request.on("error",reject);request.end(envelope);
    });
    const value=name=>result.match(new RegExp("<(?:[\\w.-]+:)?"+name+">([^<]+)</"))?.[1];
    if(!result.includes("retConsStatServ")||value("tpAmb")!=="2"||value("cUF")!=="35"||!/^\d{3}$/.test(value("cStat")||""))throw Error();
    res.json({ambiente:"Homologação SP",codigo:value("cStat"),mensagem:value("xMotivo")});
  }catch{return res.status(502).json({erro:"A consulta de homologação não foi confirmada. Confira o certificado e a conexão à SEFAZ-SP."});}
}));
export default router;
