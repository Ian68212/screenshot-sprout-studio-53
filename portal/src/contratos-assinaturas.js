import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {q, transaction} from "./db.js";
import {exigir} from "./auth.js";
import {uploadDriveFile,readDriveFile,deleteDriveFile,folder,driveFileIsOwnerOnly} from "./drive-storage.js";
import {signCompany,signEmployee,sha256,maxOriginal,aceiteEmpresa,aceiteColaborador,companyIdentity} from "./contratos-assinatura-pdf.js";

export function createSignatureRouter({q:dbQuery=q,transaction:dbTransaction=transaction,uploadDriveFile:uploadFile=uploadDriveFile,readDriveFile:readFileBytes=readDriveFile,deleteDriveFile:deleteFile=deleteDriveFile,folder:driveFolder=folder,driveFileIsOwnerOnly:isPrivate=driveFileIsOwnerOnly}={}){
const r=express.Router(),wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const validId=id=>typeof id==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const text=(v,n)=>String(v??"").trim().slice(0,n);
function fileName(value){const raw=String(value??"contrato.pdf"),decoded=Buffer.from(raw,"latin1").toString("utf8");return text(decoded.includes("\ufffd")?raw:decoded,255)||"contrato.pdf";}
const same=(a,b)=>String(a)===String(b);
const admin=req=>req.usuario.perfil==="admin";
const companyOnly=(req,res,next)=>admin(req)?next():res.status(403).json({erro:"Somente administradores podem representar a empresa neste módulo."});
const dataFields="id,titulo,arquivo_nome,status,representante_id,representante_nome,empresa_data,colaborador_id,colaborador_nome,enviado_por,enviado_em,colaborador_data,original_sha,empresa_sha,final_sha";
let ready;
function schema(){return ready??=dbQuery(`CREATE TABLE IF NOT EXISTS contratos_assinaturas (
 id CHAR(36) PRIMARY KEY, titulo VARCHAR(200) NOT NULL, arquivo_nome VARCHAR(255) NOT NULL,
 status ENUM('empresa_assinou','aguardando_colaborador','concluido') NOT NULL,
 representante_id BIGINT NOT NULL, representante_nome VARCHAR(200) NOT NULL, empresa_data VARCHAR(30) NOT NULL,
 colaborador_id BIGINT NULL, colaborador_nome VARCHAR(200) NULL,
 enviado_por BIGINT NULL, enviado_em VARCHAR(30) NULL, colaborador_data VARCHAR(30) NULL,
 original_drive VARCHAR(255) NOT NULL, original_sha CHAR(64) NOT NULL,
 empresa_drive VARCHAR(255) NOT NULL, empresa_sha CHAR(64) NOT NULL,
 final_drive VARCHAR(255) NULL, final_sha CHAR(64) NULL,
 aceite_empresa VARCHAR(500) NOT NULL, aceite_colaborador VARCHAR(500) NULL,
 INDEX idx_destinatario(colaborador_id,status), INDEX idx_status(status)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(e=>{ready=null;throw e;});}
r.use(exigir("painel"),wrap(async(req,res,next)=>{
 res.set("Cache-Control","private, no-store");
 if(req.usuario.senha_provisoria)return res.status(403).json({erro:"Altere sua senha provisória antes de assinar documentos."});
 await schema();next();
}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:maxOriginal,files:1,fields:3,fieldSize:2048}}).single("arquivo");
function uploadPdf(req,res,next){upload(req,res,e=>e?.code==="LIMIT_FILE_SIZE"?res.status(413).json({erro:"Envie um PDF de até 20 MB."}):e?next(e):next());}
// O Nitro empacota o servidor fora da pasta de origem. Use a pasta pública
// resolvida pelo próprio portal em produção e o caminho local nos testes.
const logoName="logo-horizontal-oficial-colorida.png";
const logoPath=new URL("../public/assets/"+logoName,import.meta.url);
function logoBytes(req){return readFile(req.app.locals.portalPublicDir?path.join(req.app.locals.portalPublicDir,"assets",logoName):logoPath);}
async function privateFolder(){
 const parent=await driveFolder("Rodrinoxpro - Assinaturas de contratos privadas");
 if(!await isPrivate(parent))throw Error("A pasta de assinaturas deve ser privada.");
 return parent;
}
async function storePdf(parent,id,kind,bytes){
 return uploadFile({parentId:parent,ownerOnly:true,name:id+"-"+kind+".pdf",mime:"application/pdf",buffer:bytes});
}
async function verifiedPdf(drive,hash){
 if(!drive||!hash||!await isPrivate(drive))throw Error("Documento não está disponível em armazenamento privado.");
 const bytes=await readFileBytes(drive);
 if(sha256(bytes)!==hash)throw Error("A integridade do documento não corresponde ao registro.");
 return bytes;
}
async function clean(files){for(const id of files)try{await deleteFile(id);}catch(e){console.error("[assinatura] limpeza pendente",id,e.code||e.name);}}
async function audit(x,req,acao,id,detail){
 await x("INSERT INTO auditoria(usuario_id,acao,detalhe,ip) VALUES(?,?,?,?)",[req.usuario.id,acao,JSON.stringify({registro:id,...detail}).slice(0,500),req.ip||null]);
}
function canRead(req,row){return admin(req)||row.colaborador_id!=null&&same(row.colaborador_id,req.usuario.id)&&row.status!=="empresa_assinou";}
function payload(req,row){const signer=companyIdentity(row.representante_nome);return {...row,representante_nome_exibicao:signer.name,representante_cargo:signer.role,propria_assinatura:row.status==="aguardando_colaborador"&&same(row.colaborador_id,req.usuario.id),pode_enviar:admin(req)&&row.status==="empresa_assinou"};}
r.get("/contexto",(req,res)=>{const signer=companyIdentity(req.usuario.nome);return res.json({nome:req.usuario.nome,representante:admin(req),empresa:"Rodrinoxpro",nome_assinatura:admin(req)?signer.name:req.usuario.nome,cargo_assinatura:admin(req)?signer.role:null});});
r.get("/avisos",wrap(async(req,res)=>{
 const [row]=await dbQuery("SELECT COUNT(*) total FROM contratos_assinaturas WHERE colaborador_id=? AND status='aguardando_colaborador'",[req.usuario.id]);
 res.json({count:Number(row.total)});
}));
r.get("/colaboradores",companyOnly,wrap(async(req,res)=>{
 res.json(await dbQuery("SELECT id,nome FROM usuarios WHERE ativo=1 AND id<>? ORDER BY nome,id",[req.usuario.id]));
}));
r.get("/",wrap(async(req,res)=>{
 const rows=admin(req)?await dbQuery("SELECT "+dataFields+" FROM contratos_assinaturas ORDER BY empresa_data DESC,id DESC"):await dbQuery("SELECT "+dataFields+" FROM contratos_assinaturas WHERE colaborador_id=? AND status IN ('aguardando_colaborador','concluido') ORDER BY empresa_data DESC,id DESC",[req.usuario.id]);
 res.json(rows.map(row=>payload(req,row)));
}));
r.post("/",companyOnly,uploadPdf,wrap(async(req,res)=>{
 const f=req.file,titulo=text(req.body.titulo,200);
 if(!f||!titulo||req.body.aceite!=="true")return res.status(400).json({erro:"Informe o título, anexe o PDF e confirme o aceite de representante."});
 const id=crypto.randomUUID(),at=new Date().toISOString(),representante=text(req.usuario.nome,200);
 if(!representante)return res.status(400).json({erro:"Seu cadastro não possui nome completo."});
 const originalHash=sha256(f.buffer);
 if(req.body.sha256!==originalHash)return res.status(409).json({erro:"O arquivo selecionado mudou. Confira o PDF e confirme novamente."});
 let signed;
 try{signed=await signCompany(f.buffer,{id,title:titulo,name:representante,at},await logoBytes(req));}
 catch(e){return res.status(400).json({erro:e.message});}
 const companyHash=sha256(signed),parent=await privateFolder(),files=[];
 try{
  files.push(await storePdf(parent,id,"original",f.buffer));files.push(await storePdf(parent,id,"empresa",signed));
  await dbTransaction(async x=>{
   await x("INSERT INTO contratos_assinaturas(id,titulo,arquivo_nome,status,representante_id,representante_nome,empresa_data,original_drive,original_sha,empresa_drive,empresa_sha,aceite_empresa) VALUES(?,?,?,'empresa_assinou',?,?,?,?,?,?,?,?)",[id,titulo,fileName(f.originalname),req.usuario.id,representante,at,files[0],originalHash,files[1],companyHash,aceiteEmpresa]);
   await audit(x,req,"contrato_assinado_empresa",id,{sha256:originalHash,resultado:companyHash,nome_completo:representante,...companyIdentity(representante)});
  });
 }catch(e){await clean(files);throw e;}
 res.status(201).json({id,status:"empresa_assinou"});
}));
r.post("/:id/enviar",companyOnly,wrap(async(req,res)=>{
 const id=req.params.id,receiver=req.body?.colaborador_id;
 if(!validId(id)||!/^\d+$/.test(String(receiver)))return res.sendStatus(400);
 const result=await dbTransaction(async x=>{
  const [row]=await x("SELECT * FROM contratos_assinaturas WHERE id=? FOR UPDATE",[id]);
  if(!row)return {status:404,erro:"Documento não encontrado."};
  if(row.status!=="empresa_assinou")return {status:409,erro:"O documento já foi enviado."};
  if(same(receiver,row.representante_id))return {status:400,erro:"O outro signatário deve ser uma pessoa diferente do representante."};
  const [u]=await x("SELECT id,nome FROM usuarios WHERE id=? AND ativo=1 FOR UPDATE",[receiver]);
  if(!u||!u.nome)return {status:400,erro:"Selecione um colaborador ativo."};
  const at=new Date().toISOString();
  await x("UPDATE contratos_assinaturas SET status='aguardando_colaborador',colaborador_id=?,colaborador_nome=?,enviado_por=?,enviado_em=? WHERE id=?",[u.id,u.nome,req.usuario.id,at,id]);
  await audit(x,req,"contrato_enviado_assinatura",id,{colaborador_id:u.id});
  return {status:200,ok:true};
 });
 res.status(result.status).json(result);
}));
r.post("/:id/assinar",wrap(async(req,res)=>{
 const id=req.params.id;
 if(!validId(id)||req.body?.aceite!==true||! /^[a-f0-9]{64}$/.test(req.body?.sha256||""))return res.status(400).json({erro:"Confira o PDF e confirme seu aceite."});
 let finalDrive;
 try{
  const result=await dbTransaction(async x=>{
   const [row]=await x("SELECT * FROM contratos_assinaturas WHERE id=? AND colaborador_id=? FOR UPDATE",[id,req.usuario.id]);
   if(!row)return {status:404,erro:"Documento não encontrado para sua conta."};
   if(row.status!=="aguardando_colaborador")return {status:409,erro:"Este documento já foi assinado ou não está disponível."};
   if(req.body.sha256!==row.empresa_sha)return {status:409,erro:"A versão não corresponde ao documento apresentado. Abra novamente."};
   const at=new Date().toISOString(),name=text(req.usuario.nome,200);
   if(!name)return {status:400,erro:"Seu cadastro não possui nome completo."};
   const company=await verifiedPdf(row.empresa_drive,row.empresa_sha);
   const final=await signEmployee(company,{id,title:row.titulo,name,at},await logoBytes(req));
   const hash=sha256(final);
   finalDrive=await storePdf(await privateFolder(),id,"assinado",final);
   await x("UPDATE contratos_assinaturas SET status='concluido',colaborador_nome=?,colaborador_data=?,aceite_colaborador=?,final_drive=?,final_sha=? WHERE id=?",[name,at,aceiteColaborador,finalDrive,hash,id]);
   await audit(x,req,"contrato_assinado_colaborador",id,{sha256:row.empresa_sha,resultado:hash});
   return {status:200,ok:true};
  });
  res.status(result.status).json(result);
 }catch(e){if(finalDrive)await clean([finalDrive]);throw e;}
}));
r.get("/:id/pdf/:kind",wrap(async(req,res)=>{
 const {id,kind}=req.params;
 if(!validId(id)||!["original","empresa","final"].includes(kind))return res.sendStatus(404);
 const [row]=await dbQuery("SELECT * FROM contratos_assinaturas WHERE id=?",[id]);
 if(!row||!canRead(req,row))return res.sendStatus(404);
 if(kind==="original"&&!admin(req))return res.sendStatus(404);
 if(kind==="final"&&row.status!=="concluido")return res.sendStatus(404);
 const bytes=await verifiedPdf(row[kind+"_drive"],row[kind+"_sha"]);
 res.set("X-Content-Type-Options","nosniff");
 res.attachment((row.arquivo_nome||"contrato").replace(/\.pdf$/i,"")+(kind==="final"?" - assinado":kind==="empresa"?" - empresa":" - original")+".pdf");
 res.type("application/pdf").send(bytes);
}));
return r;
}
export default createSignatureRouter();
