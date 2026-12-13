import {randomBytes,createCipheriv,createDecipheriv,X509Certificate} from "node:crypto";
import multer from "multer";
import {q,transaction,auditar} from "./db.js";
import {abrirA1,ErroHomologacao} from "./nfe-a1.js";
const url="/fiscal/central/certificado-digital";
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:900000,files:1,fields:2,parts:3}}).single("certificado");
let ready;
function ensure(){return ready??=q("CREATE TABLE IF NOT EXISTS rp_fiscal_certificado_a1 (id TINYINT UNSIGNED PRIMARY KEY, cifra MEDIUMBLOB NOT NULL, iv VARBINARY(12) NOT NULL, tag VARBINARY(16) NOT NULL, dados TEXT NOT NULL, usuario BIGINT UNSIGNED NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;});}
function master(){const raw=String(process.env.FISCAL_CERT_VAULT_KEY||"").trim();return /^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,"hex"):null;}
function admin(req){return req.usuario?.ativo&&req.usuario.perfil==="admin"&&!req.usuario.senha_provisoria;}
function meta(pfx,senha){const identity=abrirA1(pfx,senha);try{const leaf=new X509Certificate(identity.leaf);return {titular:leaf.subject,emissor:leaf.issuer,validoDe:leaf.validFrom,validoAte:leaf.validTo,serial:leaf.serialNumber,digital:leaf.fingerprint256,tipo:"A1 - Servidor"};}finally{identity.key.fill(0);}}
export async function certificadoA1Existe(){await ensure();const [row]=await q("SELECT id FROM rp_fiscal_certificado_a1 WHERE id=1");return !!row;}
export async function certificadoA1Ler(){
 await ensure();const [r]=await q("SELECT cifra,iv,tag FROM rp_fiscal_certificado_a1 WHERE id=1");if(!r)return null;
 const key=master();if(!key)throw new ErroHomologacao("A1_CHAVE","A chave de proteção do A1 não está disponível no servidor.",503);
 let plain;try{const dec=createDecipheriv("aes-256-gcm",key,r.iv);dec.setAAD(Buffer.from("rodrinox:a1:v1"));dec.setAuthTag(r.tag);plain=Buffer.concat([dec.update(r.cifra),dec.final()]);const d=JSON.parse(plain.toString("utf8"));const pfx=Buffer.from(d.pfx,"base64");if(!pfx.length||pfx.length>900000||typeof d.senha!=="string"||!d.senha)throw Error();return {pfx,senha:d.senha};}
 catch{throw new ErroHomologacao("A1_PROTEGIDO","Não foi possível abrir o A1 protegido. Confira a chave do servidor.",503);}
 finally{plain?.fill(0);key.fill(0);}
}
export function mountCertificadoDigital(router,wrap){
 router.get(url,wrap(async(req,res)=>{
  if(!admin(req))return res.sendStatus(403);res.set("Cache-Control","private, no-store");await ensure();
  const [r]=await q("SELECT dados,atualizado_em FROM rp_fiscal_certificado_a1 WHERE id=1");
  const key=master(),armazenamentoDisponivel=!!key;key?.fill(0);
  res.json({configurado:!!r,armazenamentoDisponivel,origem:r?"armazenado":process.env.SEFAZ_PFX_BASE64?"variavel_ambiente":"nenhum",certificado:r?{...JSON.parse(r.dados),atualizadoEm:r.atualizado_em}:null});
 }));
 router.post(url,wrap(async(req,res)=>{
  if(!admin(req))return res.sendStatus(403);
  const key=master();if(!key)return res.status(503).json({erro:"Configure a chave FISCAL_CERT_VAULT_KEY de 64 dígitos hexadecimais na hospedagem antes de instalar o A1."});
  const parseError=await new Promise(resolve=>upload(req,res,resolve));
  if(parseError){key.fill(0);return res.status(422).json({erro:"Arquivo inválido ou acima de 900 KB."});}
  const pfx=req.file?.buffer,senha=req.body?.senha;let encrypted;
  try{
   if(!pfx||!/\.(p12|pfx)$/i.test(req.file.originalname)||typeof senha!=="string"||!senha||senha.length>256)return res.status(422).json({erro:"Selecione um arquivo PFX/P12 e informe a senha."});
   const dados=meta(pfx,senha),plain=Buffer.from(JSON.stringify({pfx:pfx.toString("base64"),senha}),"utf8"),iv=randomBytes(12);
   try{const cipher=createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from("rodrinox:a1:v1"));encrypted={cifra:Buffer.concat([cipher.update(plain),cipher.final()]),iv,tag:cipher.getAuthTag()};}finally{plain.fill(0);}
   await ensure();await transaction(async run=>{
    await run("INSERT INTO rp_fiscal_certificado_a1(id,cifra,iv,tag,dados,usuario) VALUES(1,?,?,?,?,?) ON DUPLICATE KEY UPDATE cifra=VALUES(cifra),iv=VALUES(iv),tag=VALUES(tag),dados=VALUES(dados),usuario=VALUES(usuario),atualizado_em=CURRENT_TIMESTAMP",[encrypted.cifra,encrypted.iv,encrypted.tag,JSON.stringify(dados),req.usuario.id]);
    await auditar(req.usuario.id,"fiscal_certificado_instalado",dados.digital,req.ip,run);
   });
   res.set("Cache-Control","private, no-store");return res.json({ok:true,certificado:dados});
  }catch(e){return res.status(e instanceof ErroHomologacao?e.status:503).json({erro:e instanceof ErroHomologacao?e.message:"Não foi possível gravar o A1 protegido. Nenhuma instalação foi confirmada."});}
  finally{pfx?.fill(0);key.fill(0);encrypted?.cifra.fill(0);if(req.body)delete req.body.senha;}
 }));
 router.post(url+"/excluir",wrap(async(req,res)=>{
  if(!admin(req))return res.sendStatus(403);
  if(req.body?.confirmar!==true)return res.status(422).json({erro:"Confirme a exclusão do certificado."});
  await ensure();await transaction(async run=>{await run("DELETE FROM rp_fiscal_certificado_a1 WHERE id=1");await auditar(req.usuario.id,"fiscal_certificado_excluido","A1 removido",req.ip,run);});
  res.set("Cache-Control","private, no-store");return res.json({ok:true});
 }));
}
