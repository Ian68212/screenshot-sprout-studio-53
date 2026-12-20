import { prepararEventosNfe } from "./nfe-eventos-central.js";
import { createHash, randomUUID } from "node:crypto";
import { operarRps, situacaoRps, xmlRps } from "./erp-nfse-teste.js";
import { testarGiss } from "./nfse-giss-homologacao.js";
import multer from "multer";
import {credencialProducaoPersistida} from "./nfe-certificado-producao.js";
import { exampleDraft } from "./nfe-teste-rascunho.js";
import { q, transaction } from "./db.js";
import { blingServiceOrders } from "./bling-oauth.js";
import { abrirA1, ErroHomologacao } from "./nfe-a1.js";
import { parseXml, testInvoice, signInvoice, exchange, statusResult, statusXml, sendTest, transportError } from "./nfe-homologacao.js";

const upload=multer({storage:multer.memoryStorage(),limits:{files:2,fileSize:900000,fields:3,fieldSize:512,parts:6}})
  .fields([{name:"certificado",maxCount:1},{name:"nota",maxCount:1}]);
let ready;
function prepareTable(){
  return ready??=q("CREATE TABLE IF NOT EXISTS rp_nfe_teste (chave CHAR(44) CHARACTER SET ascii PRIMARY KEY, origem CHAR(64) CHARACTER SET ascii NOT NULL, assinada MEDIUMTEXT NOT NULL, autorizada MEDIUMTEXT NULL, protocolo VARCHAR(20) NULL, codigo VARCHAR(4), motivo VARCHAR(250), autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").then(async()=>{const [column]=await q("SHOW COLUMNS FROM rp_nfe_teste LIKE 'codigo'");if(String(column?.Type).toLowerCase()==="varchar(3)")await q("ALTER TABLE rp_nfe_teste MODIFY codigo VARCHAR(4) NULL");}).catch(e=>{ready=undefined;throw e;});
}
async function issuer(){
  if(/^\d{14}$/.test(process.env.SEFAZ_CNPJ||""))return process.env.SEFAZ_CNPJ;
  const [sample]=await q("SELECT arquivo FROM rp_hist_documento WHERE modulo='nfe' AND LOWER(nome) LIKE '%.xml' AND LOCATE('<protNFe',arquivo)>0 AND LOCATE('<cStat>100</cStat>',arquivo)>0 ORDER BY id LIMIT 1");
  if(!sample)return null;
  const doc=parseXml(sample.arquivo.toString("utf8"));
  return doc.getElementsByTagNameNS("http://www.portalfiscal.inf.br/nfe","emit")[0]?.getElementsByTagNameNS("http://www.portalfiscal.inf.br/nfe","CNPJ")[0]?.textContent;
}
export function mountFiscalTests(router,wrap){
  const draftSchema=()=>q("CREATE TABLE IF NOT EXISTS rp_nfe_teste_rascunho (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, xml MEDIUMTEXT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  router.post("/fiscal/rascunho",wrap(async(req,res)=>{
    await draftSchema();
    const draft=await transaction(async run=>{
      const row=await run("INSERT INTO rp_nfe_teste_rascunho (autor) VALUES (?)",[req.usuario.id]);
      let lastId=Number.MAX_SAFE_INTEGER;
      for(;;){
        const batch=await run("SELECT id,arquivo FROM rp_hist_documento WHERE modulo='nfe' AND id<? ORDER BY id DESC LIMIT 16",[lastId]);
        for(const file of batch){
          lastId=file.id;
          if(!file.arquivo.includes(Buffer.from("<infNFe")) || !file.arquivo.includes(Buffer.from("<protNFe")))continue;
          const draft=exampleDraft(file.arquivo.toString("utf8"),row.insertId);
          if(!draft)continue;
          await run("UPDATE rp_nfe_teste_rascunho SET xml=? WHERE id=?",[draft.xml,row.insertId]);
          return {id:row.insertId,numero:draft.numero,valor:draft.valor};
        }
        if(batch.length<16)throw Error("SEM_MODELO");
      }
    }).catch(e=>{if(e.message==="SEM_MODELO")return null;throw e;});
    if(!draft)return res.status(422).json({erro:"O histórico não contém uma venda interna de um item compatível. Selecione um XML próprio de homologação."});
    res.json(draft);
  }));
  router.get("/fiscal/rascunhos",wrap(async(_req,res)=>{
    await draftSchema();
    res.json(await q("SELECT id FROM rp_nfe_teste_rascunho WHERE xml IS NOT NULL ORDER BY id DESC LIMIT 100"));
  }));
  router.get("/fiscal/rascunhos/:id/xml",wrap(async(req,res)=>{
    if(!/^[1-9]\d{0,8}$/.test(req.params.id))return res.sendStatus(400);
    await draftSchema();
    const [r]=await q("SELECT xml FROM rp_nfe_teste_rascunho WHERE id=?",[req.params.id]);
    if(!r?.xml)return res.sendStatus(404);
    res.attachment("rascunho-homologacao-"+req.params.id+".xml").type("application/octet-stream").send(r.xml);
  }));
  router.get("/fiscal/nfse-teste",wrap(async(_req,res)=>{
    res.json(await situacaoRps(await issuer()));
  }));
  router.get("/fiscal/nfse-teste/xml",wrap(async(_req,res)=>{
    const xml=await xmlRps(await issuer());
    if(!xml)return res.sendStatus(404);
    res.attachment("NFS-e-homologacao.xml").type("application/xml").send(xml);
  }));
  router.post("/fiscal/testar/:op",wrap(async(req,res)=>{
    const op=req.params.op;
    if(!["status","autorizar","nfse-conexao","nfse-enviar","nfse-consultar"].includes(op)||!req.is("multipart/form-data"))return res.sendStatus(400);
    const err=await new Promise(resolve=>upload(req,res,resolve));
    if(err)return res.status(400).json({erro:"Confira os arquivos selecionados. O limite por arquivo é 900 KB."});
    const provided=req.files?.certificado?.[0]?.buffer;
    let credential;
    try{credential=await credencialProducaoPersistida(provided,req.body);}catch(e){return res.status(e.status||422).json({erro:e.message});}
    const pfx=credential.pfx;
    const pass=credential.senha;
    let identity;
    let stage="Leitura do A1";
    let pediuAutorizacao=false;
    const serviceCall=async (operation,xml)=>{
      stage={status:"Consulta ao serviço",consulta:"Consulta do protocolo",autorizar:"Envio para autorização"}[operation];
      if(operation==="autorizar") pediuAutorizacao=true;
      try { return await exchange(operation,xml,identity); }
      catch(error){ throw transportError(error); }
    };
    try{
      if(!pfx.length || typeof pass!=="string" || !pass.length)return res.status(409).json({erro:"Selecione o A1 da empresa e informe a senha no portal."});
      identity=abrirA1(pfx,pass);
      if(op==="nfse-conexao"){
        stage="Consulta ao GissOnline em homologação";
        return res.json(await testarGiss(identity));
      }
      if(op==="nfse-enviar" || op==="nfse-consultar"){
        stage="Lote de serviços em homologação";
        return res.json(await operarRps({cnpj:await issuer(),im:req.body.im,anterior:req.body.anterior,op,autor:req.usuario.id,identidade:identity}));
      }
      if(op==="status"){
        const status=statusResult(await serviceCall("status",statusXml));
        if(status.uf!=="35")throw new ErroHomologacao("UF_DIVERGENTE","A resposta de homologação não identifica São Paulo.",502);
        return res.json({ambiente:"Homologação SP",...status});
      }
      stage="Cadastro do emitente";
      const company=await issuer();
      if(!company)return res.status(409).json({erro:"Configure o CNPJ emitente no servidor ou importe o histórico fiscal da empresa."});
      let invoice,signed;
      try{
        let xml=req.files?.nota?.[0]?.buffer?.toString("utf8");
        if(!xml && /^[1-9]\d{0,8}$/.test(req.body?.rascunho||"")){
          await draftSchema();
          const [r]=await q("SELECT xml FROM rp_nfe_teste_rascunho WHERE id=?",[req.body.rascunho]);xml=r?.xml;
        }
        invoice=testInvoice(xml,company);
      }
      catch(e){if(!e.code)return res.status(422).json({erro:"Confira o XML selecionado. Ele deve pertencer ao emitente e ao ambiente de homologação de SP."});throw e;}
      stage="Assinatura do XML";
      try{signed=signInvoice(invoice,identity);}
      catch{throw new ErroHomologacao("ASSINATURA","O A1 abriu, mas a assinatura do XML não passou na validação local.");}
      stage="Registro da tentativa no portal";
      await prepareTable();
      const hash=createHash("sha256").update(invoice.xml).digest("hex");
      await blingServiceOrders.archiveFiscalLock(invoice.key,async()=>{
        const [previous]=await q("SELECT origem,assinada,protocolo,codigo,motivo FROM rp_nfe_teste WHERE chave=?",[invoice.key]);
        if(previous?.origem && previous.origem!==hash)return res.status(409).json({erro:"Esta chave já pertence a outro XML de teste. Use a mesma versão ou uma chave nova."});
        if(previous?.protocolo)return res.json({chave:invoice.key,autorizada:true,protocolo:previous.protocolo,codigo:previous.codigo,mensagem:previous.motivo});
        if(!previous)await q("INSERT INTO rp_nfe_teste (chave,origem,assinada,autor) VALUES (?,?,?,?)",[invoice.key,hash,signed,req.usuario.id]);
        const result=await sendTest(previous?.assinada||signed,invoice.key,identity,serviceCall);
        stage="Gravação da resposta no portal";
        await q("UPDATE rp_nfe_teste SET autorizada=?,protocolo=?,codigo=?,motivo=? WHERE chave=?",[result.xml||null,result.protocolo||null,result.codigo,(result.mensagem||"").slice(0,250),invoice.key]);
        const {xml,...summary}=result;res.json({chave:invoice.key,...summary});
      },()=>res.status(409).json({erro:"Esta chave está sendo consultada em outra janela."}));
    } catch(error) {
      const ref=randomUUID().slice(0,8);
      const known=error instanceof ErroHomologacao;
      const code=known?error.codigo:"PORTAL";
      console.warn("[fiscal-homologacao]",{ref,op,etapa:stage,codigo:code});
      const detail=known?error.message:"O portal não conseguiu concluir esta etapa.";
      const next=pediuAutorizacao || stage==="Gravação da resposta no portal" ? " Use o mesmo rascunho para consultar o protocolo antes de reenviar." : "";
      return res.status(known?error.status:500).json({erro:stage+" — "+detail+next,codigo:code,referencia:ref});
    } finally {
      identity?.key.fill(0);
      pfx.fill(0);
      if(req.body)delete req.body.senha;
    }
  }));
  router.get("/fiscal/testes",wrap(async(_req,res)=>{
    await prepareTable();
    await prepararEventosNfe();
    res.json(await q(`SELECT t.chave,t.protocolo,t.codigo,t.motivo,t.criado_em,
      (SELECT e.protocolo FROM rp_fiscal_evento_nfe e
       WHERE e.chave=t.chave AND e.ambiente='2' AND e.tipo='110111'
       AND e.estado='registrado' AND e.codigo IN ('135','155') AND e.protocolo IS NOT NULL
       ORDER BY e.id DESC LIMIT 1) AS protocoloCancelamento
      FROM rp_nfe_teste t ORDER BY t.criado_em DESC LIMIT 100`));
  }));
  router.get("/fiscal/testes/:chave/xml",wrap(async(req,res)=>{
    if(!/^\d{44}$/.test(req.params.chave))return res.sendStatus(400);
    await prepareTable();
    const [item]=await q("SELECT autorizada FROM rp_nfe_teste WHERE chave=? AND protocolo IS NOT NULL",[req.params.chave]);
    if(!item)return res.sendStatus(404);
    res.attachment(req.params.chave+"-homologacao.xml").type("application/octet-stream").send(item.autorizada);
  }));
}
