import { createHash } from "node:crypto";
import { q, pool, auditar } from "./db.js";
import { abrirA1 } from "./nfe-a1.js";
import { emitenteProducao } from "./emitente-producao.js";
import { lerLote } from "./oficina/servico-giss.js";
import { assinarXmlLote, consultaXml, resultadoMunicipal } from "./nfse-rps-teste.js";
import { vinculosSoap } from "./nfse-giss-homologacao.js";
import { chamarGiss } from "./nfse-giss-soap.js";
import multer from "multer";
let ready;
const prepare=()=>ready??=q("CREATE TABLE IF NOT EXISTS rp_nfse_avulsa (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ambiente CHAR(1) NOT NULL, cnpj CHAR(14) NOT NULL, im VARCHAR(15) NOT NULL, serie VARCHAR(5) NOT NULL, numero VARCHAR(15) NOT NULL, lote VARCHAR(15) NOT NULL, dados MEDIUMTEXT NOT NULL, hash CHAR(64) NOT NULL, xml MEDIUMTEXT NOT NULL, assinada MEDIUMTEXT NULL, autorizada MEDIUMTEXT NULL, estado VARCHAR(40) NOT NULL, protocolo VARCHAR(50), nota VARCHAR(15), verificacao VARCHAR(30), mensagem VARCHAR(700), autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY rps(ambiente,cnpj,im,serie,numero), UNIQUE KEY lote(ambiente,cnpj,im,lote)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;});
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:900000,fields:2,fieldSize:512}}).single("certificado");
const need=(x,m)=>{if(!x)throw Error(m);};
const validId=s=>/^[1-9]\d{0,15}$/.test(String(s));
export function mountNfseAvulsa(router,wrap){
 const root="/fiscal/central/nfse-avulsa";
 router.get(root,wrap(async(_req,res)=>{
  await prepare();const rows=await q("SELECT id,ambiente,serie,numero,estado,protocolo,nota,verificacao,mensagem,criado_em,dados FROM rp_nfse_avulsa WHERE cnpj=? ORDER BY id DESC LIMIT 100",[await emitenteProducao()]);
  res.json(rows.map(({dados,...x})=>{const d=JSON.parse(dados);return {...x,documento:d.tomador,descricao:d.descricao,valor:d.valor,dia:d.dia};}));
 }));
 router.post(root,wrap(async(req,res)=>{
  try{
   const {ambiente,xml,confirmar}=req.body||{};
   need(["1","2"].includes(ambiente)&&confirmar===true,"Confirme o ambiente e os dados do RPS.");
   need(typeof xml==="string"&&Buffer.byteLength(xml)<=75000,"Informe um XML de RPS de até 75 KB.");
   const {r}=lerLote(xml),company=await emitenteProducao();need(r.cnpj===company,"Prestador divergente.");
   if(ambiente==="2")need(r.serie==="HMA"&&/SEM VALOR FISCAL/i.test(r.descricao),"Use série HMA e descrição indicando SEM VALOR FISCAL no RPS de teste.");
   if(ambiente==="1")need(!["HML","HMA"].includes(r.serie)&&!/SEM VALOR FISCAL/i.test(r.descricao),"Série ou descrição de teste não pode ser utilizada em produção.");
   await prepare();const hash=createHash("sha256").update(xml).digest("hex");
   const [old]=await q("SELECT id,hash FROM rp_nfse_avulsa WHERE ambiente=? AND cnpj=? AND im=? AND serie=? AND numero=?",[ambiente,company,r.im,r.serie,r.numero]);
   if(old){need(old.hash===hash,"Número de RPS já utilizado com outro conteúdo.");return res.json({id:old.id,existente:true});}
   const x=await q("INSERT INTO rp_nfse_avulsa(ambiente,cnpj,im,serie,numero,lote,dados,hash,xml,estado,autor) VALUES(?,?,?,?,?,?,?,?,?,'Rascunho',?)",[ambiente,company,r.im,r.serie,r.numero,r.lote,JSON.stringify(r),hash,xml,req.usuario.id]);
   await auditar(req.usuario.id,"nfse_avulsa_rascunho",String(x.insertId),req.ip);res.json({id:x.insertId});
  }catch(e){res.status(422).json({erro:e.message||"Não foi possível salvar RPS."});}
 }));
 router.get(root+"/:id/xml",wrap(async(req,res)=>{
  if(!validId(req.params.id))return res.sendStatus(400);await prepare();
  const [r]=await q("SELECT xml,autorizada FROM rp_nfse_avulsa WHERE id=? AND cnpj=?",[req.params.id,await emitenteProducao()]);
  if(!r)return res.sendStatus(404);
  res.attachment("nfse-avulsa-"+req.params.id+(r.autorizada?"-autorizada":"-rascunho")+".xml").type("application/octet-stream").send(r.autorizada||r.xml);
 }));
 router.post(root+"/:id/operar",wrap(async(req,res)=>{
  let pfx,identity,conn,locked=false,lock;
  try{
   if(!validId(req.params.id))return res.sendStatus(400);
   const error=await new Promise(resolve=>upload(req,res,resolve));if(error)return res.status(422).json({erro:"Confira o certificado."});
   const op=req.body.op;need(["enviar","consultar"].includes(op),"Operação inválida.");
   await prepare();const company=await emitenteProducao();
   conn=await pool.getConnection();const db=async(sql,args)=>(await conn.execute(sql,args))[0];lock="rp_nfse_avulsa:"+req.params.id;
   const [l]=await db("SELECT GET_LOCK(?,0) ok",[lock]);locked=Number(l.ok)===1;need(locked,"Outra operação está em andamento.");
   const [row]=await db("SELECT * FROM rp_nfse_avulsa WHERE id=? AND cnpj=?",[req.params.id,company]);need(row,"RPS não localizado.");
   need(row.ambiente==="2","Envio da NFS-e avulsa em produção ainda bloqueado até validação e controle de numeração municipal.");
   if(row.estado==="Autorizado"||row.estado==="Recusado")return res.json({estado:row.estado,nota:row.nota,verificacao:row.verificacao,mensagem:row.mensagem});
   need(op==="enviar"?row.estado==="Rascunho":row.estado!=="Rascunho","Envie somente rascunhos ou consulte a tentativa existente.");
   const file=req.file?.buffer;pfx=file||Buffer.from(process.env.SEFAZ_PFX_BASE64||"","base64");const pass=file?req.body.senha:process.env.SEFAZ_PFX_PASSWORD;need(pfx.length&&pass,"Informe o A1 no portal.");
   identity=abrirA1(pfx,pass);const r={...JSON.parse(row.dados),protocolo:row.protocolo,estado:row.estado};const acoes=await vinculosSoap(identity);
   let metodo,xml;
   if(op==="enviar"){
    const parsed=lerLote(row.xml);xml=assinarXmlLote(row.xml,parsed.ids,identity);metodo="RecepcionarLoteRps";
    await db("UPDATE rp_nfse_avulsa SET assinada=?,estado='Aguardando confirmação' WHERE id=?",[xml,row.id]);
   }else{metodo=r.protocolo?"ConsultarLoteRps":"ConsultarNfsePorRps";xml=consultaXml(r);}
   let v;
   try{v=resultadoMunicipal(metodo,await chamarGiss(metodo,xml,identity,acoes),r);}
   catch(e){await db("UPDATE rp_nfse_avulsa SET mensagem=? WHERE id=?",["Retorno incerto. Consulte o mesmo RPS antes de repetir.",row.id]);throw Error("Retorno municipal incerto. Consulte o mesmo RPS antes de repetir.");}
   await db("UPDATE rp_nfse_avulsa SET estado=?,protocolo=COALESCE(?,protocolo),nota=?,verificacao=?,mensagem=?,autorizada=? WHERE id=?",[v.estado,v.protocolo||null,v.nota||null,v.verificacao||null,v.mensagem||null,v.xml||null,row.id]);
   await auditar(req.usuario.id,"nfse_avulsa_"+op,String(row.id),req.ip);
   res.json({estado:v.estado,protocolo:v.protocolo,nota:v.nota,verificacao:v.verificacao,mensagem:v.mensagem});
  }catch(e){res.status(422).json({erro:e.message||"Operação municipal indisponível."});}
  finally{identity?.key.fill(0);pfx?.fill(0);if(req.body)delete req.body.senha;if(conn){try{if(locked)await conn.execute("SELECT RELEASE_LOCK(?)",[lock]);conn.release();}catch{conn.destroy();}}}
 }));
}
export {prepare as prepararAvulsa};
