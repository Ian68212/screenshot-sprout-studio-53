import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { uploadDriveFile, driveFileIsOwnerOnly, deleteDriveFile } from "./drive-storage.js";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import { q,transaction,auditar } from "./db.js";
const router=Router();
router.use((req,res,next)=>{res.set("Cache-Control","no-store");res.set("Referrer-Policy","no-referrer");next();});
router.use(rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const hash=token=>typeof token==="string"&&/^[A-Za-z0-9_-]{43}$/.test(token)?crypto.createHash("sha256").update(token).digest("hex"):null;
const fields={nome_social:150,cep:10,logradouro:200,numero:20,complemento:100,bairro:100,cidade:100,uf:2,celular:30};
let schema;
function init(){return schema??=q("CREATE TABLE IF NOT EXISTS rp_admissao_cadastros (admissao_id BIGINT UNSIGNED PRIMARY KEY,dados JSON NOT NULL,enviado_em DATETIME DEFAULT CURRENT_TIMESTAMP)").catch(e=>{schema=null;throw e;});}
const available=async()=>Number((await q("SELECT COUNT(*) total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('rp_admissoes_digitais','rp_admissao_convites')"))[0].total)===2;
router.post("/consultar",wrap(async(req,res)=>{
 const h=hash(req.body?.token);if(!h||!await available())return res.sendStatus(404);
 const [row]=await q("SELECT a.id FROM rp_admissao_convites c JOIN rp_admissoes_digitais a ON a.id=c.admissao_id WHERE c.token_hash=? AND c.expira_em>NOW() AND c.revogado_em IS NULL AND c.usado_em IS NULL AND a.estado IN ('pre_cadastro','em_documentacao')",[h]);
 if(!row)return res.sendStatus(404);res.json({ok:true});
}));
router.post("/enviar",wrap(async(req,res)=>{
 const h=hash(req.body?.token),data=req.body?.dados;if(!h||!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).some(k=>!Object.hasOwn(fields,k)||typeof data[k]!=="string"||data[k].length>fields[k]))return res.sendStatus(400);
 const clean=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.trim()]));
 if(!["cep","logradouro","numero","bairro","cidade","uf","celular"].every(k=>clean[k])||!/^\d{5}-?\d{3}$/.test(clean.cep)||!/^[A-Z]{2}$/.test(clean.uf))return res.status(400).json({erro:"Confira os campos obrigatórios."});
 if(!await available())return res.sendStatus(404);await init();
 const result=await transaction(async run=>{
 const [lookup]=await run("SELECT admissao_id FROM rp_admissao_convites WHERE token_hash=?",[h]);if(!lookup)return false;
 const [a]=await run("SELECT id,estado FROM rp_admissoes_digitais WHERE id=? FOR UPDATE",[lookup.admissao_id]);if(!a||!["pre_cadastro","em_documentacao"].includes(a.estado))return false;
 const [c]=await run("SELECT admissao_id FROM rp_admissao_convites WHERE admissao_id=? AND token_hash=? AND expira_em>NOW() AND revogado_em IS NULL AND usado_em IS NULL FOR UPDATE",[a.id,h]);if(!c)return false;
 await run("INSERT INTO rp_admissao_cadastros(admissao_id,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados),enviado_em=NOW()",[a.id,JSON.stringify(clean)]);
 await run("UPDATE rp_admissao_convites SET usado_em=NOW() WHERE admissao_id=?",[a.id]);
 await run("UPDATE rp_admissoes_digitais SET estado='em_validacao',revisao=revisao+1 WHERE id=?",[a.id]);
 await auditar(null,"admissao_cadastro_recebido",String(a.id),req.ip,run);return true;
 });if(!result)return res.sendStatus(404);res.json({ok:true});
}));
const categories=new Set(["identidade","cpf","residencia","ctps","escolaridade","cnh","foto","complementar"]);
let docSchema;
function initDocs(){return docSchema??=q("CREATE TABLE IF NOT EXISTS rp_admissao_documentos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,admissao_id BIGINT UNSIGNED NOT NULL,categoria VARCHAR(30) NOT NULL,drive_id VARCHAR(200) NOT NULL UNIQUE,mime VARCHAR(100) NOT NULL,criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY admissao_categoria(admissao_id,categoria))").catch(e=>{docSchema=null;throw e;});}
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:2,parts:3,fieldSize:256}}).single("arquivo");
router.post("/documentos",(req,res,next)=>process.env.RP_ADMISSAO_DOCUMENTOS==="true"?next():res.sendStatus(503),(req,res,next)=>upload(req,res,e=>e?res.sendStatus(400):next()),wrap(async(req,res)=>{
 const h=hash(req.body?.token),category=req.body?.categoria,file=req.file;if(!h||!categories.has(category)||!file)return res.sendStatus(400);
 const type=await fileTypeFromBuffer(file.buffer);if(!type||!["application/pdf","image/jpeg","image/png"].includes(type.mime)||type.mime!==file.mimetype)return res.sendStatus(415);
 if(!await available())return res.sendStatus(404);await initDocs();await q("CREATE TABLE IF NOT EXISTS rp_admissao_documento_versoes (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,documento_id BIGINT UNSIGNED NOT NULL,drive_id VARCHAR(200) NOT NULL UNIQUE,mime VARCHAR(100) NOT NULL,criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,INDEX(documento_id,id))");
 const [candidate]=await q("SELECT a.id FROM rp_admissao_convites c JOIN rp_admissoes_digitais a ON a.id=c.admissao_id WHERE c.token_hash=? AND c.expira_em>NOW() AND c.revogado_em IS NULL AND c.usado_em IS NULL AND a.estado IN ('pre_cadastro','em_documentacao')",[h]);if(!candidate)return res.sendStatus(404);
 let driveId,committed=false;
 try{
 driveId=await uploadDriveFile({category:"RH - Prontuarios Privados",name:"admissao-"+crypto.randomUUID()+"."+type.ext,mime:type.mime,buffer:file.buffer,ownerOnly:true});
 if(!await driveFileIsOwnerOnly(driveId))throw Error("Armazenamento privado indisponível");
 const result=await transaction(async run=>{
 const [a]=await run("SELECT estado FROM rp_admissoes_digitais WHERE id=? FOR UPDATE",[candidate.id]);if(!a||!["pre_cadastro","em_documentacao"].includes(a.estado))return 404;
 const [invite]=await run("SELECT admissao_id FROM rp_admissao_convites WHERE admissao_id=? AND token_hash=? AND expira_em>NOW() AND revogado_em IS NULL AND usado_em IS NULL FOR UPDATE",[candidate.id,h]);if(!invite)return 404;
 const [existing]=await run("SELECT id,drive_id,mime FROM rp_admissao_documentos WHERE admissao_id=? AND categoria=? FOR UPDATE",[candidate.id,category]);
 if(existing){
 const tables=await run("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_admissao_documento_analises'");if(!tables.length)return 409;
 const [last]=await run("SELECT status FROM rp_admissao_documento_analises WHERE documento_id=? ORDER BY id DESC LIMIT 1",[existing.id]);if(last?.status!=="correcao")return 409;
 await run("INSERT INTO rp_admissao_documento_versoes(documento_id,drive_id,mime) VALUES(?,?,?)",[existing.id,existing.drive_id,existing.mime]);
 await run("UPDATE rp_admissao_documentos SET drive_id=?,mime=?,criado_em=NOW() WHERE id=?",[driveId,type.mime,existing.id]);
 await run("INSERT INTO rp_admissao_documento_analises(documento_id,status,justificativa,autor_id) VALUES(?,'pendente','Documento reenviado',?)",[existing.id,0]);
 await auditar(null,"admissao_documento_reenviado",String(candidate.id)+" "+category,req.ip,run);return 201;
 }
 await run("INSERT INTO rp_admissao_documentos(admissao_id,categoria,drive_id,mime) VALUES(?,?,?,?)",[candidate.id,category,driveId,type.mime]);await auditar(null,"admissao_documento_recebido",String(candidate.id)+" "+category,req.ip,run);return 201;
 });if(result!==201)return res.sendStatus(result);committed=true;res.status(201).json({ok:true,categoria:category});
 }finally{if(driveId&&!committed)await deleteDriveFile(driveId).catch(()=>{});}
}));
router.post("/documentos/consultar",wrap(async(req,res)=>{
 if(process.env.RP_ADMISSAO_DOCUMENTOS!=="true")return res.sendStatus(503);
 const h=hash(req.body?.token);if(!h||!await available())return res.sendStatus(404);
 const [candidate]=await q("SELECT a.id FROM rp_admissao_convites c JOIN rp_admissoes_digitais a ON a.id=c.admissao_id WHERE c.token_hash=? AND c.expira_em>NOW() AND c.revogado_em IS NULL AND c.usado_em IS NULL AND a.estado IN ('pre_cadastro','em_documentacao')",[h]);if(!candidate)return res.sendStatus(404);
 await initDocs();
 const tables=await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_admissao_documento_analises'");
 const docs=await q(tables.length?"SELECT d.categoria,COALESCE(a.status,'pendente') status,CASE WHEN a.status='correcao' THEN a.justificativa ELSE NULL END justificativa FROM rp_admissao_documentos d LEFT JOIN rp_admissao_documento_analises a ON a.id=(SELECT MAX(x.id) FROM rp_admissao_documento_analises x WHERE x.documento_id=d.id) WHERE d.admissao_id=?":"SELECT categoria,'pendente' status,NULL justificativa FROM rp_admissao_documentos WHERE admissao_id=?",[candidate.id]);
 res.json({documentos:docs});
}));
export default router;
