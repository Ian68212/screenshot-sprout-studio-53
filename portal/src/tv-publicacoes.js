import {Router} from "express";
import multer from "multer";
import crypto from "node:crypto";
import {q,transaction,auditar} from "./db.js";
import {exigir} from "./auth.js";
import {podeAcessarMenu} from "./menu-permissoes.js";
import {requireAction} from "./module-actions.js";
export const tvAdmin=Router(),tvPublic=Router();
const hash=v=>crypto.createHash("sha256").update(v).digest("hex");
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(next);
const fail=(res,s,erro)=>res.status(s).json({erro});
const ident=v=>typeof v==="string"&&/^[a-f0-9]{32}$/.test(v);
const name=v=>typeof v==="string"?v.trim().slice(0,120):"";
let setup;
function init(){return setup??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS tv_eventos(id CHAR(32) PRIMARY KEY,nome VARCHAR(120) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS tv_conteudos(id CHAR(32) PRIMARY KEY,evento CHAR(32) NOT NULL,nome VARCHAR(120) NOT NULL,html MEDIUMBLOB NOT NULL, FOREIGN KEY(evento) REFERENCES tv_eventos(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS tv_dispositivos(id CHAR(32) PRIMARY KEY,segredo CHAR(64) NOT NULL,pin CHAR(6) UNIQUE,nome VARCHAR(120),expira DATETIME NOT NULL,visto DATETIME NOT NULL,conteudo CHAR(32),versao INT NOT NULL DEFAULT 0,estado ENUM('espera','play') NOT NULL DEFAULT 'espera', FOREIGN KEY(conteudo) REFERENCES tv_conteudos(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{setup=null;throw e;});}
const uid=()=>crypto.randomBytes(16).toString("hex");
const limit=new Map();
function throttle(req,res,next){const now=Date.now(),key=req.ip||"unknown";for(const [k,v] of limit)if(v.until<now)limit.delete(k);if(limit.size>=10000&&!limit.has(key))return res.sendStatus(429);const v=limit.get(key)||{n:0,until:now+60000};v.n++;limit.set(key,v);if(v.n>30)return res.sendStatus(429);next();}
const noStore=(req,res,next)=>{res.set("Cache-Control","no-store");next();};
tvAdmin.use(noStore,exigir("painel"),wrap(async(req,res,next)=>{if(req.usuario.senha_provisoria||!await podeAcessarMenu(req.usuario,"marketing"))return res.sendStatus(403);await init();next();}));
tvAdmin.get("/",wrap(async(req,res)=>res.json({eventos:await q("SELECT * FROM tv_eventos ORDER BY nome"),conteudos:await q("SELECT id,evento,nome FROM tv_conteudos ORDER BY nome"),tvs:await q("SELECT id,nome,estado,conteudo,versao,(visto>=DATE_SUB(NOW(),INTERVAL 15 SECOND)) online FROM tv_dispositivos WHERE nome IS NOT NULL ORDER BY nome")})));
tvAdmin.post("/eventos",requireAction("marketing","criar"),wrap(async(req,res)=>{const n=name(req.body?.nome);if(!n)return fail(res,400,"Informe o evento.");const id=uid();await q("INSERT INTO tv_eventos VALUES(?,?)",[id,n]);res.status(201).json({id});}));
tvAdmin.post("/conteudos",requireAction("marketing","criar"),multer({limits:{fileSize:5*1024*1024,files:1,fields:2}}).single("arquivo"),wrap(async(req,res)=>{const e=req.body?.evento,n=name(req.body?.nome);if(!ident(e)||!n||!req.file?.size||!/\.html?$/i.test(req.file.originalname))return fail(res,400,"Selecione evento, nome e HTML de até 5 MB.");const id=uid();await q("INSERT INTO tv_conteudos VALUES(?,?,?,?)",[id,e,n,req.file.buffer]);res.status(201).json({id});}));
tvAdmin.get("/conteudos/:id",wrap(async(req,res)=>{const [v]=await q("SELECT html FROM tv_conteudos WHERE id=?",[req.params.id]);if(!v)return res.sendStatus(404);res.type("text/plain").send(v.html);}));
tvAdmin.post("/parear",requireAction("marketing","editar"),wrap(async(req,res)=>{const pin=req.body?.pin,n=name(req.body?.nome);if(typeof pin!=="string"||!/^\d{6}$/.test(pin)||!n)return fail(res,400,"Informe PIN e nome.");const ok=await transaction(async run=>{const [v]=await run("SELECT id FROM tv_dispositivos WHERE pin=? AND nome IS NULL AND expira>NOW() AND visto>=DATE_SUB(NOW(),INTERVAL 30 SECOND) FOR UPDATE",[pin]);if(!v)return false;await run("UPDATE tv_dispositivos SET nome=?,pin=NULL WHERE id=?",[n,v.id]);await auditar(req.usuario.id,"tv_parear",v.id,req.ip,run);return true;});if(!ok)return fail(res,404,"PIN expirado ou TV desconectada.");res.json({ok:true});}));
tvAdmin.post("/transmitir",requireAction("marketing","editar"),wrap(async(req,res)=>{const {tvs,conteudo,estado}=req.body||{};if(!Array.isArray(tvs)||!tvs.length||tvs.length>100||!tvs.every(ident)||!["play","espera"].includes(estado)||(estado==="play"&&!ident(conteudo)))return fail(res,400,"Seleção inválida.");await transaction(async run=>{if(estado==="play"){const [c]=await run("SELECT id FROM tv_conteudos WHERE id=?",[conteudo]);if(!c)throw Object.assign(Error("Apresentação não encontrada."),{status:404});}const ids=[...new Set(tvs)];const result=await run("UPDATE tv_dispositivos SET estado=?,conteudo=?,versao=versao+1 WHERE nome IS NOT NULL AND id IN ("+ids.map(()=>"?").join(",")+")",[estado,estado==="play"?conteudo:null,...ids]);if(result.affectedRows!==ids.length)throw Object.assign(Error("Uma TV não está mais vinculada."),{status:409});await auditar(req.usuario.id,"tv_transmitir",estado+":"+tvs.join(","),req.ip,run);});res.json({ok:true});}));
tvAdmin.post("/revogar",requireAction("marketing","editar"),wrap(async(req,res)=>{if(!ident(req.body?.id))return res.sendStatus(400);await q("DELETE FROM tv_dispositivos WHERE id=?",[req.body.id]);await auditar(req.usuario.id,"tv_revogar",req.body.id,req.ip);res.json({ok:true});}));
tvPublic.use(noStore,wrap(async(req,res,next)=>{await init();next();}));
tvPublic.post("/nova",throttle,wrap(async(req,res)=>{await q("DELETE FROM tv_dispositivos WHERE nome IS NULL AND expira<NOW()");const id=uid(),segredo=crypto.randomBytes(32).toString("hex");for(let i=0;i<8;i++){const pin=String(crypto.randomInt(100000,1000000));try{await q("INSERT INTO tv_dispositivos(id,segredo,pin,expira,visto) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE),NOW())",[id,hash(segredo),pin]);return res.json({id,segredo,pin});}catch(e){if(e.code!=="ER_DUP_ENTRY")throw e;}}res.sendStatus(503);}));
tvPublic.use(wrap(async(req,res,next)=>{const token=req.get("Authorization")||"",m=/^Bearer ([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token);if(!m)return res.sendStatus(401);const [v]=await q("SELECT * FROM tv_dispositivos WHERE id=? AND segredo=? AND (nome IS NOT NULL OR expira>NOW())",[m[1],hash(m[2])]);if(!v)return res.sendStatus(401);req.tv=v;next();}));
tvPublic.get("/estado",wrap(async(req,res)=>{const v=req.tv;await q("UPDATE tv_dispositivos SET visto=NOW() WHERE id=?",[v.id]);res.json({pin:v.pin,nome:v.nome,estado:v.estado,versao:v.versao,conteudo:v.conteudo});}));
tvPublic.get("/conteudo",wrap(async(req,res)=>{const v=req.tv;if(!v.nome||v.estado!=="play"||!v.conteudo)return res.sendStatus(404);const [c]=await q("SELECT html FROM tv_conteudos WHERE id=?",[v.conteudo]);if(!c)return res.sendStatus(404);res.type("text/plain").send(c.html);}));

tvAdmin.use((e,req,res,next)=>{if(res.headersSent)return next(e);if(e.code==="LIMIT_FILE_SIZE")return fail(res,413,"HTML de até 5 MB.");if(e.status===404||e.status===409)return fail(res,e.status,e.message);next(e);});
