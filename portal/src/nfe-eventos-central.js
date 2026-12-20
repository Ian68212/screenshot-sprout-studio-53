import { createHash, randomInt, X509Certificate } from "node:crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { parseXml, exchange, exchangeProduction, transportError } from "./nfe-homologacao.js";
import { credencialProducaoPersistida } from "./nfe-certificado-producao.js";
import { cancelamentoConsultado } from "./nfe-producao.js";
import { prepararReservaManual } from "./erp-producao-routes.js";
import { abrirA1 } from "./nfe-a1.js";
import { lerDanfe } from "./nfe-danfe.js";
import { emitenteProducao } from "./emitente-producao.js";
import { q, transaction, auditar } from "./db.js";
import multer from "multer";
const ns="http://www.portalfiscal.inf.br/nfe",ds="http://www.w3.org/2000/09/xmldsig#",c14n="http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const child=(p,t)=>Array.from(p?.childNodes||[]).find(n=>n.namespaceURI===ns&&n.localName===t);
const v=(p,t)=>child(p,t)?.textContent||"";
const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const tag=(n,s)=>"<"+n+">"+esc(s)+"</"+n+">";
const condition="A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.";
const need=(x,m)=>{if(!x)throw Error(m);};
export function eventoXml({chave,cnpj,ambiente,tipo,sequencia,protocolo,justificativa},date=new Date()){
 need(/^\d{44}$/.test(chave)&&chave.slice(0,2)==="35"&&chave.slice(6,20)===cnpj&&chave.slice(20,22)==="55","Chave de NF-e inválida.");
 need(["1","2"].includes(ambiente)&&["110111","110110"].includes(tipo),"Tipo ou ambiente inválido.");
 need(Number.isInteger(sequencia)&&sequencia>=1&&sequencia<=20&&(tipo!=="110111"||sequencia===1),"Sequência de evento inválida.");
 const msg=String(justificativa||"").trim();need(msg.length>=15&&msg.length<=(tipo==="110111"?255:1000),tipo==="110111"?"Informe uma justificativa de 15 a 255 caracteres.":"Informe uma correção de 15 a 1000 caracteres.");
 need(!/[\u0000-\u001f]/.test(msg),"Texto do evento inválido.");
 if(tipo==="110111")need(/^\d{15}(?:\d{2})?$/.test(protocolo),"Informe o protocolo de autorização.");
 const dateText=new Date(date.getTime()-10800000).toISOString().slice(0,19)+"-03:00";
 const id="ID"+tipo+chave+String(sequencia).padStart(2,"0");
 const det=tipo==="110111"?tag("descEvento","Cancelamento")+tag("nProt",protocolo)+tag("xJust",msg):tag("descEvento","Carta de Correcao")+tag("xCorrecao",msg)+tag("xCondUso",condition);
 const xml='<evento xmlns="'+ns+'" versao="1.00"><infEvento Id="'+id+'">'+Object.entries({cOrgao:"35",tpAmb:ambiente,CNPJ:cnpj,chNFe:chave,dhEvento:dateText,tpEvento:tipo,nSeqEvento:sequencia,verEvento:"1.00"}).map(([k,x])=>tag(k,x)).join("")+'<detEvento versao="1.00">'+det+'</detEvento></infEvento></evento>';
 parseXml(xml);return {id,xml};
}
export function assinarEvento(xml,identity){
 const signature=new SignedXml({privateKey:identity.key,publicCert:identity.leaf,signatureAlgorithm:ds+"rsa-sha1",canonicalizationAlgorithm:c14n});
 signature.addReference({xpath:"/*[local-name()='evento']/*[local-name()='infEvento']",transforms:[ds+"enveloped-signature",c14n],digestAlgorithm:ds+"sha1"});
 signature.computeSignature(xml,{location:{reference:"/*[local-name()='evento']/*[local-name()='infEvento']",action:"after"}});
 const signed=signature.getSignedXml(),doc=parseXml(signed),sig=doc.getElementsByTagNameNS(ds,"Signature")[0],verifier=new SignedXml({publicCert:new X509Certificate(identity.leaf).toString(),getCertFromKeyInfo:()=>null});
 verifier.loadSignature(sig);need(verifier.checkSignature(signed),"Assinatura do evento não validada.");
 return signed;
}
export function retornoCancelamentoConfirmado(root, expected) {
 const response=respostaEvento(root,expected);
 return { ...response,registrado:response.aceito&&expected.tipo==="110111" };
}
function administrador(req) { return req.usuario?.ativo && req.usuario.perfil==="admin" && !req.usuario.senha_provisoria; }
function consultaXml(ambiente,chave){return '<consSitNFe xmlns="'+ns+'" versao="4.00"><tpAmb>'+ambiente+'</tpAmb><xServ>CONSULTAR</xServ><chNFe>'+chave+'</chNFe></consSitNFe>';}
async function registrarCancelamento(run, e, result, eventXml, actor, ip){
 const [note]=await run("SELECT estado,protocolo FROM rp_nfe_producao WHERE chave=? AND cnpj=? FOR UPDATE",[e.chave,e.chave.slice(6,20)]);
 if(!note?.protocolo || !["autorizada","cancelada"].includes(note.estado))throw Error("O documento fiscal não está autorizado ou precisa ter sua situação conciliada.");
 await run("INSERT INTO rp_nfe_cancelamento(chave,protocolo,evento) VALUES(?,?,?) ON DUPLICATE KEY UPDATE protocolo=VALUES(protocolo),evento=VALUES(evento)",[e.chave,result.protocolo,eventXml]);
 await run("UPDATE rp_nfe_producao SET estado='cancelada',codigo=?,motivo=? WHERE chave=? AND cnpj=? AND protocolo IS NOT NULL",[result.codigo,result.mensagem.slice(0,250),e.chave,e.chave.slice(6,20)]);
 await run("UPDATE rp_fiscal_evento_nfe SET retorno=?,estado='registrado',codigo=?,protocolo=?,mensagem=? WHERE id=?",[eventXml,result.codigo,result.protocolo,result.mensagem.slice(0,250),e.id]);
 await auditar(actor,"nfe_cancelamento_sefaz_confirmado",e.chave+"/"+result.protocolo,ip,run);
}
export function respostaEvento(root,expected){
 const r=child(child(root,"retEvento"),"infEvento");
 if(!r||v(r,"chNFe")!==expected.chave||v(r,"tpAmb")!==expected.ambiente||v(r,"tpEvento")!==expected.tipo||Number(v(r,"nSeqEvento"))!==expected.sequencia)throw Error("Resposta não vinculada ao evento. Consulte antes de reenviar.");
 need(v(root,"cStat")==="128","O lote do evento não foi processado pela SEFAZ. Consulte a nota antes de repetir.");
 const codigo=v(r,"cStat"),protocolo=v(r,"nProt");
 const aceito=(codigo==="135"||(expected.tipo==="110111"&&codigo==="155"))&&/^\d{15}(?:\d{2})?$/.test(protocolo);
 return {codigo,protocolo:aceito?protocolo:null,mensagem:v(r,"xMotivo"),aceito};
}
export { prepare as prepararEventosNfe };
let ready;
const prepare=()=>ready??=q("CREATE TABLE IF NOT EXISTS rp_fiscal_evento_nfe (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(44) NOT NULL, ambiente CHAR(1) NOT NULL, tipo CHAR(6) NOT NULL, sequencia INT NOT NULL, justificativa TEXT NOT NULL, xml MEDIUMTEXT NOT NULL, assinada MEDIUMTEXT NULL, retorno MEDIUMTEXT NULL, estado VARCHAR(24) NOT NULL, codigo VARCHAR(4), protocolo VARCHAR(20), mensagem VARCHAR(250), autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY evento(chave,ambiente,tipo,sequencia)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").then(async()=>{const [column]=await q("SHOW COLUMNS FROM rp_fiscal_evento_nfe LIKE 'codigo'");if(String(column?.Type).toLowerCase()==="varchar(3)")await q("ALTER TABLE rp_fiscal_evento_nfe MODIFY codigo VARCHAR(4) NULL");}).catch(e=>{ready=null;throw e;});
// O cancelamento em produção envia 3 confirmações mesmo sem anexar A1.
// Permitir os campos de confirmação sem exigir o reenvio do certificado armazenado.
export const uploadEventoFiscal=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:900000,fields:5,fieldSize:512,parts:6}}).single("certificado");
async function nota(chave,ambiente,company){
 need(/^\d{44}$/.test(chave)&&chave.slice(6,20)===company,"Chave inválida.");
 const [row]=await q(ambiente==="2"?"SELECT autorizada FROM rp_nfe_teste WHERE chave=? AND protocolo IS NOT NULL":"SELECT autorizada,estado FROM rp_nfe_producao WHERE chave=? AND cnpj=? AND protocolo IS NOT NULL",ambiente==="2"?[chave]:[chave,company]);
 need(row?.autorizada&&row.estado!=="cancelada","NF-e autorizada e ativa não encontrada no emissor.");
 const d=lerDanfe(row.autorizada.toString("utf8"),company);
 need(d.amb===ambiente,"Ambiente divergente.");
 return d;
}
export function mountEventosNfe(router,wrap){
 const exigirAdmin=(req,res)=>{if(!administrador(req)){res.sendStatus(403);return false;}return true;};
 const root="/fiscal/central/eventos";
 // Consulta exclusiva dos registros locais de CC-e; não solicita novo evento à SEFAZ.
 router.get(root+"/correcoes",wrap(async(req,res)=>{
  if(!req.usuario?.ativo||req.usuario.perfil!=="admin"||req.usuario.senha_provisoria)return res.sendStatus(403);
  const amb=String(req.query.ambiente||"1"),key=String(req.query.chave||"").trim(),cursor=String(req.query.cursor||"");
  if(!["1","2"].includes(amb)||key&&!/^\d{44}$/.test(key)||cursor&&!/^[1-9]\d{0,15}$/.test(cursor))return res.status(422).json({erro:"Confira ambiente, chave de acesso e paginação."});
  const company=await emitenteProducao();if(key&&key.slice(6,20)!==company)return res.status(422).json({erro:"A chave não pertence ao emitente configurado."});
  await prepare();res.set("Cache-Control","private, no-store");
  const args=[company,amb,...(key?[key]:[]),...(cursor?[cursor]:[])];
  const rows=await q("SELECT id,chave,ambiente,sequencia,estado,codigo,protocolo,mensagem,criado_em FROM rp_fiscal_evento_nfe WHERE SUBSTRING(chave,7,14)=? AND ambiente=? AND tipo='110110'"+(key?" AND chave=?":"")+(cursor?" AND id<?":"")+" ORDER BY id DESC LIMIT 51",args);
  const page=rows.slice(0,50);res.json({registros:page,proximo:rows.length>50?String(page.at(-1).id):null});
 }));
 router.get(root,wrap(async(req,res)=>{
  if(!exigirAdmin(req,res))return;
  await prepare();const company=await emitenteProducao(),chave=String(req.query.chave||"");
  if(!/^\d{44}$/.test(chave)||chave.slice(6,20)!==company)return res.sendStatus(400);
  res.json(await q("SELECT id,chave,ambiente,tipo,sequencia,estado,codigo,protocolo,mensagem,criado_em FROM rp_fiscal_evento_nfe WHERE chave=? ORDER BY id DESC",[chave]));
 }));
 router.post(root,wrap(async(req,res)=>{
  if(!exigirAdmin(req,res))return;
  try{
   const {chave,ambiente,tipo,justificativa,confirmar}=req.body||{};need(confirmar===true,"Confirme as condições do evento.");
   need(["1","2"].includes(ambiente),"Ambiente inválido.");
   const company=await emitenteProducao(),d=await nota(chave,ambiente,company);await prepare();
   const result=await transaction(async db=>{
    const rows=await db("SELECT id,tipo,sequencia,estado FROM rp_fiscal_evento_nfe WHERE chave=? AND ambiente=? ORDER BY sequencia FOR UPDATE",[chave,ambiente]);
    need(!rows.some(x=>x.tipo==="110111"&&x.estado==="registrado"),"Nota já cancelada.");
    need(!rows.some(x=>["rascunho","enviando","incerto"].includes(x.estado)),"Existe evento em rascunho ou com resultado incerto; conclua ou consulte antes de preparar outro.");
    if(tipo==="110111"){
     need(!rows.some(x=>x.tipo===tipo),"Já existe solicitação de cancelamento para esta nota. Abra o evento existente.");
     const authorized=new Date(v(d.prot,"dhRecbto")).getTime();
     need(Number.isFinite(authorized)&&Date.now()>=authorized&&Date.now()-authorized<=480*3600000,"O prazo de recepção de cancelamento em SP de 480 horas expirou; consulte o procedimento fiscal extemporâneo.");
    }
    const sequencia=tipo==="110111"?1:Math.max(0,...rows.filter(x=>x.tipo===tipo).map(x=>Number(x.sequencia)))+1;
    const e=eventoXml({chave,cnpj:company,ambiente,tipo,sequencia,protocolo:v(d.prot,"nProt"),justificativa});
    const r=await db("INSERT INTO rp_fiscal_evento_nfe(chave,ambiente,tipo,sequencia,justificativa,xml,estado,autor) VALUES(?,?,?,?,?,?,'rascunho',?)",[chave,ambiente,tipo,sequencia,justificativa,e.xml,req.usuario.id]);
    await auditar(req.usuario.id,"nfe_evento_preparado",chave+"/"+tipo,req.ip,db);
    return {id:r.insertId,estado:"rascunho",transmissao:ambiente==="2"};
   });res.json(result);
  }catch(e){res.status(422).json({erro:e.message||"Evento não preparado."});}
 }));
 router.get(root+"/:id/xml",wrap(async(req,res)=>{
  if(!exigirAdmin(req,res))return;
  if(!/^[1-9]\d{0,15}$/.test(req.params.id))return res.sendStatus(400);
  await prepare();const [r]=await q("SELECT chave,xml,assinada,retorno FROM rp_fiscal_evento_nfe WHERE id=?",[req.params.id]);
  if(!r||r.chave.slice(6,20)!==await emitenteProducao())return res.sendStatus(404);
  res.attachment("evento-"+req.params.id+".xml").type("application/octet-stream").send(r.retorno||r.assinada||r.xml);
 }));
 router.post(root+"/:id/enviar",wrap(async(req,res)=>{
  if(!exigirAdmin(req,res))return;
  let pfx,identity;
  try {
    if(!/^[1-9]\d{0,15}$/.test(req.params.id))return res.sendStatus(400);
    const err=await new Promise(resolve=>uploadEventoFiscal(req,res,resolve));
    if(err)return res.status(422).json({erro:"Confira os campos de confirmação ou o arquivo A1 (opcional).",codigo:"EVENTO_MULTIPART_INVALIDO"});
    await prepare();await prepararReservaManual();
    const company=await emitenteProducao(),[event]=await q("SELECT * FROM rp_fiscal_evento_nfe WHERE id=?",[req.params.id]);
    need(event&&event.chave.slice(6,20)===company,"Evento não localizado.");
    need(event.estado==="rascunho","Este evento não está mais em rascunho. Consulte sua situação antes de enviar novamente.");
    need(event.ambiente==="2"||event.ambiente==="1"&&event.tipo==="110111","A CC-e em produção ainda não está habilitada.");
    if(event.ambiente==="1"){
      need(req.body?.confirmar==="sim"&&req.body?.semCirculacao==="sim","Confirme expressamente o cancelamento e a ausência de circulação da mercadoria.");
    }
    const invoice=await nota(event.chave,event.ambiente,company);
    const [already]=await q("SELECT chave FROM rp_nfe_cancelamento WHERE chave=?",[event.chave]);
    need(!already,"O cancelamento desta NF-e já foi registrado. Consulte a situação.");
    if(event.ambiente==="1"){
      const authorized=Date.parse(v(invoice.prot,"dhRecbto"));
      need(Number.isFinite(authorized)&&Date.now()>=authorized&&Date.now()-authorized<=480*3600000,"O prazo de recepção de 480 horas expirou. Utilize o procedimento fiscal extemporâneo.");
      if(Date.now()-authorized>24*3600000)need(req.body?.cienciaForaPrazo==="sim","O cancelamento está fora do prazo regulamentar de 24 horas. Confirme a ciência das consequências fiscais antes de enviar.");
    }
    const credential=await credencialProducaoPersistida(req.file?.buffer,req.body||{});
    pfx=credential.pfx;identity=abrirA1(pfx,credential.senha);
    const fresh=eventoXml({chave:event.chave,cnpj:company,ambiente:event.ambiente,tipo:event.tipo,sequencia:Number(event.sequencia),protocolo:v(invoice.prot,"nProt"),justificativa:event.justificativa});
    const signed=assinarEvento(fresh.xml,identity);
    const claim=await q("UPDATE rp_fiscal_evento_nfe SET xml=?,assinada=?,estado='enviando' WHERE id=? AND estado='rascunho'",[fresh.xml,signed,event.id]);
    need(claim.affectedRows===1,"Outro usuário já iniciou o envio ou consulta deste evento.");
    let answer;
    try{
      const batch='<envEvento xmlns="'+ns+'" versao="1.00">'+tag("idLote",event.id)+signed+'</envEvento>';
      const response=await (event.ambiente==="1"?exchangeProduction:exchange)("evento",batch,identity);
      answer=respostaEvento(response,{chave:event.chave,ambiente:event.ambiente,tipo:event.tipo,sequencia:Number(event.sequencia)});
      const responseXml=new XMLSerializer().serializeToString(response);
      await transaction(async run=>{
        if(answer.aceito&&event.ambiente==="1"&&event.tipo==="110111")
          await registrarCancelamento(run,event,answer,responseXml,req.usuario.id,req.ip);
        else {
          const state=answer.aceito?"registrado":answer.codigo==="573"?"incerto":"rejeitado";
          await run("UPDATE rp_fiscal_evento_nfe SET retorno=?,estado=?,codigo=?,protocolo=?,mensagem=? WHERE id=?",[responseXml,state,answer.codigo,answer.protocolo,answer.mensagem.slice(0,250),event.id]);
          await auditar(req.usuario.id,"nfe_evento_resposta",event.chave+"/"+answer.codigo,req.ip,run);
        }
      });
      return res.json({...answer,estado:answer.aceito?"registrado":answer.codigo==="573"?"incerto":"rejeitado"});
    }catch(e){
      await q("UPDATE rp_fiscal_evento_nfe SET estado='incerto' WHERE id=? AND estado='enviando'",[event.id]);
      throw transportError(e);
    }
  }catch(e){res.status(e.status||422).json({erro:e.message||"Evento indisponível. Consulte a situação da nota.",codigo:e.codigo||undefined});}
  finally {identity?.key.fill(0);pfx?.fill(0);if(req.body)delete req.body.senha;}
 }));
 router.post(root+"/:id/consultar",wrap(async(req,res)=>{
  if(!exigirAdmin(req,res))return;
  let pfx,identity;
  try{
    if(!/^[1-9]\d{0,15}$/.test(req.params.id))return res.sendStatus(400);
    const err=await new Promise(resolve=>uploadEventoFiscal(req,res,resolve));
    if(err)return res.status(422).json({erro:"Confira o certificado."});
    await prepare();await prepararReservaManual();
    const company=await emitenteProducao(),[event]=await q("SELECT * FROM rp_fiscal_evento_nfe WHERE id=?",[req.params.id]);
    need(event&&event.chave.slice(6,20)===company,"Evento não localizado.");
    need(event.ambiente==="1"&&event.tipo==="110111","Consulta automática de cancelamento disponível somente em produção.");
    if(event.estado==="registrado")return res.json({estado:"registrado",protocolo:event.protocolo,codigo:event.codigo,mensagem:event.mensagem});
    const credential=await credencialProducaoPersistida(req.file?.buffer,req.body||{});
    pfx=credential.pfx;identity=abrirA1(pfx,credential.senha);
    const remote=await exchangeProduction("consulta",consultaXml("1",event.chave),identity);
    const canceled=cancelamentoConsultado(remote,event.chave);
    if(canceled){
      await transaction(async run=>{
        await registrarCancelamento(run,event,{codigo:canceled.codigo,protocolo:canceled.protocolo,mensagem:canceled.mensagem},canceled.xml,req.usuario.id,req.ip);
      });
      return res.json({estado:"registrado",codigo:canceled.codigo,protocolo:canceled.protocolo,mensagem:canceled.mensagem});
    }
    return res.json({estado:event.estado,codigo:v(remote,"cStat"),mensagem:v(remote,"xMotivo"),aviso:"Nenhum protocolo de cancelamento confirmado. Não reenvie automaticamente o evento."});
  }catch(e){res.status(e.status||422).json({erro:e.message||"Consulta do cancelamento indisponível.",codigo:e.codigo||undefined});}
  finally{identity?.key.fill(0);pfx?.fill(0);if(req.body)delete req.body.senha;}
 }));
}
