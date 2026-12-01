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
export default router;
