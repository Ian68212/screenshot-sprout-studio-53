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
 await q("CREATE TABLE IF NOT EXISTS tv_atualizacoes(dispositivo CHAR(32) PRIMARY KEY, pedido CHAR(32) NOT NULL, confirmado CHAR(32), solicitado_em DATETIME NOT NULL, confirmado_em DATETIME, FOREIGN KEY(dispositivo) REFERENCES tv_dispositivos(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS tv_configuracoes(dispositivo CHAR(32) PRIMARY KEY,modo ENUM('leve','equilibrado','maximo') NOT NULL DEFAULT 'leve',encaixe ENUM('preencher','original') NOT NULL DEFAULT 'preencher',ocultar TINYINT NOT NULL DEFAULT 1,`loop` TINYINT NOT NULL DEFAULT 1, FOREIGN KEY(dispositivo) REFERENCES tv_dispositivos(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS tv_videos(conteudo CHAR(32) PRIMARY KEY, tamanho INT UNSIGNED NOT NULL, FOREIGN KEY(conteudo) REFERENCES tv_conteudos(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS tv_video_blocos(conteudo CHAR(32) NOT NULL, bloco INT UNSIGNED NOT NULL, dados MEDIUMBLOB NOT NULL, PRIMARY KEY(conteudo,bloco), FOREIGN KEY(conteudo) REFERENCES tv_videos(conteudo) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{setup=null;throw e;});}
const uid=()=>crypto.randomBytes(16).toString("hex");
const limit=new Map();
function throttle(req,res,next){const now=Date.now(),key=req.ip||"unknown";for(const [k,v] of limit)if(v.until<now)limit.delete(k);if(limit.size>=10000&&!limit.has(key))return res.sendStatus(429);const v=limit.get(key)||{n:0,until:now+60000};v.n++;limit.set(key,v);if(v.n>30)return res.sendStatus(429);next();}
const noStore=(req,res,next)=>{res.set("Cache-Control","no-store");next();};
tvAdmin.use(noStore,exigir("painel"),wrap(async(req,res,next)=>{if(req.usuario.senha_provisoria||!await podeAcessarMenu(req.usuario,"marketing"))return res.sendStatus(403);await init();next();}));
tvAdmin.get("/",wrap(async(req,res)=>res.json({eventos:await q("SELECT * FROM tv_eventos ORDER BY nome"),conteudos:await q("SELECT c.id,c.evento,c.nome,IF(v.conteudo IS NULL,\'html\',\'mp4\') tipo FROM tv_conteudos c LEFT JOIN tv_videos v ON v.conteudo=c.id ORDER BY c.nome"),tvs:await q("SELECT d.id,d.nome,d.estado,d.conteudo,d.versao,(d.visto>=DATE_SUB(NOW(),INTERVAL 15 SECOND)) online,a.pedido atualizacao,a.confirmado atualizacao_confirmada,a.solicitado_em,a.confirmado_em,COALESCE(f.modo,\'leve\') modo,COALESCE(f.encaixe,\'preencher\') encaixe,COALESCE(f.ocultar,1) ocultar,COALESCE(f.`loop`,1) AS `loop` FROM tv_dispositivos d LEFT JOIN tv_atualizacoes a ON a.dispositivo=d.id LEFT JOIN tv_configuracoes f ON f.dispositivo=d.id WHERE d.nome IS NOT NULL ORDER BY d.nome")})));
tvAdmin.post("/eventos",requireAction("marketing","criar"),wrap(async(req,res)=>{const n=name(req.body?.nome);if(!n)return fail(res,400,"Informe o evento.");const id=uid();await q("INSERT INTO tv_eventos VALUES(?,?)",[id,n]);res.status(201).json({id});}));
tvAdmin.post("/conteudos",requireAction("marketing","criar"),multer({limits:{fileSize:50*1024*1024,files:1,fields:2}}).single("arquivo"),wrap(async(req,res)=>{const e=req.body?.evento,n=name(req.body?.nome);const f=req.file;if(!ident(e)||!n||!f?.size)return fail(res,400,"Selecione evento, nome e arquivo.");
 const video=/\.mp4$/i.test(f.originalname);
 if(video?(f.size<12||f.buffer.toString("ascii",4,8)!=="ftyp"):(!/\.html?$/i.test(f.originalname)||f.size>5*1024*1024))return fail(res,400,"Envie HTML de até 5 MB ou MP4 válido de até 50 MB.");
 const id=uid();await transaction(async run=>{
 await run("INSERT INTO tv_conteudos VALUES(?,?,?,?)",[id,e,n,video?Buffer.alloc(0):f.buffer]);
 if(video){await run("INSERT INTO tv_videos VALUES(?,?)",[id,f.size]);for(let offset=0,i=0;offset<f.size;offset+=1048576,i++)await run("INSERT INTO tv_video_blocos VALUES(?,?,?)",[id,i,f.buffer.subarray(offset,offset+1048576)]);}
 });res.status(201).json({id});}));
tvAdmin.get("/conteudos/:id",wrap(async(req,res)=>{const [v]=await q("SELECT html FROM tv_conteudos WHERE id=?",[req.params.id]);if(!v)return res.sendStatus(404);res.type("text/plain").send(v.html);}));
tvAdmin.post("/parear",requireAction("marketing","editar"),wrap(async(req,res)=>{const pin=req.body?.pin,n=name(req.body?.nome);if(typeof pin!=="string"||!/^\d{6}$/.test(pin)||!n)return fail(res,400,"Informe PIN e nome.");const ok=await transaction(async run=>{const [v]=await run("SELECT id FROM tv_dispositivos WHERE pin=? AND nome IS NULL AND expira>NOW() AND visto>=DATE_SUB(NOW(),INTERVAL 30 SECOND) FOR UPDATE",[pin]);if(!v)return false;await run("UPDATE tv_dispositivos SET nome=?,pin=NULL WHERE id=?",[n,v.id]);await auditar(req.usuario.id,"tv_parear",v.id,req.ip,run);return true;});if(!ok)return fail(res,404,"PIN expirado ou TV desconectada.");res.json({ok:true});}));
tvAdmin.post("/transmitir",requireAction("marketing","editar"),wrap(async(req,res)=>{const {tvs,conteudo,estado}=req.body||{};if(!Array.isArray(tvs)||!tvs.length||tvs.length>100||!tvs.every(ident)||!["play","espera"].includes(estado)||(estado==="play"&&!ident(conteudo)))return fail(res,400,"Seleção inválida.");await transaction(async run=>{if(estado==="play"){const [c]=await run("SELECT id FROM tv_conteudos WHERE id=?",[conteudo]);if(!c)throw Object.assign(Error("Apresentação não encontrada."),{status:404});}const ids=[...new Set(tvs)];const result=await run("UPDATE tv_dispositivos SET estado=?,conteudo=?,versao=versao+1 WHERE nome IS NOT NULL AND id IN ("+ids.map(()=>"?").join(",")+")",[estado,estado==="play"?conteudo:null,...ids]);if(result.affectedRows!==ids.length)throw Object.assign(Error("Uma TV não está mais vinculada."),{status:409});await auditar(req.usuario.id,"tv_transmitir",estado+":"+tvs.join(","),req.ip,run);});res.json({ok:true});}));
tvAdmin.post("/configurar",requireAction("marketing","editar"),wrap(async(req,res)=>{
 const {id,modo,encaixe,ocultar,loop}=req.body||{};
 if(!ident(id)||!["leve","equilibrado","maximo"].includes(modo)||!["preencher","original"].includes(encaixe)||typeof ocultar!=="boolean"||typeof loop!=="boolean")return fail(res,400,"Configuração inválida.");
 await transaction(async run=>{const [d]=await run("SELECT id FROM tv_dispositivos WHERE id=? AND nome IS NOT NULL FOR UPDATE",[id]);if(!d)throw Object.assign(Error("TV não vinculada."),{status:404});
 await run("INSERT INTO tv_configuracoes VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE modo=VALUES(modo),encaixe=VALUES(encaixe),ocultar=VALUES(ocultar),`loop`=VALUES(`loop`)",[id,modo,encaixe,Number(ocultar),Number(loop)]);
 await run("UPDATE tv_dispositivos SET versao=versao+1 WHERE id=?",[id]);await auditar(req.usuario.id,"tv_configurar",id,req.ip,run);});res.json({ok:true});
}));
tvAdmin.post("/atualizar",requireAction("marketing","editar"),wrap(async(req,res)=>{
 const {id,todas}=req.body||{};if(!((todas===true&&id===undefined)||(todas===undefined&&ident(id))))return fail(res,400,"Selecione uma TV ou todas.");
 const pedido=uid();
 const total=await transaction(async run=>{
  const rows=await run("SELECT id FROM tv_dispositivos WHERE nome IS NOT NULL"+(todas===true?"":" AND id=?")+" ORDER BY id FOR UPDATE",todas===true?[]:[id]);
  for(const row of rows){
   await run("INSERT INTO tv_atualizacoes(dispositivo,pedido,solicitado_em) VALUES(?,?,NOW()) ON DUPLICATE KEY UPDATE pedido=VALUES(pedido),solicitado_em=NOW(),confirmado=NULL,confirmado_em=NULL",[row.id,pedido]);
   await run("UPDATE tv_dispositivos SET versao=versao+1 WHERE id=?",[row.id]);
  }
  if(rows.length)await auditar(req.usuario.id,"tv_atualizar",todas===true?"Todas as TVs: "+rows.length:id,req.ip,run);
  return rows.length;
 });
 if(!total)return fail(res,404,"Nenhuma TV vinculada encontrada.");
 res.json({ok:true,total,pedido});
}));
tvAdmin.post("/revogar",requireAction("marketing","editar"),wrap(async(req,res)=>{if(!ident(req.body?.id))return res.sendStatus(400);await q("DELETE FROM tv_dispositivos WHERE id=?",[req.body.id]);await auditar(req.usuario.id,"tv_revogar",req.body.id,req.ip);res.json({ok:true});}));
tvPublic.use(noStore,wrap(async(req,res,next)=>{await init();next();}));
tvPublic.post("/nova",throttle,wrap(async(req,res)=>{await q("DELETE FROM tv_dispositivos WHERE nome IS NULL AND expira<NOW()");const id=uid(),segredo=crypto.randomBytes(32).toString("hex");for(let i=0;i<8;i++){const pin=String(crypto.randomInt(100000,1000000));try{await q("INSERT INTO tv_dispositivos(id,segredo,pin,expira,visto) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE),NOW())",[id,hash(segredo),pin]);return res.json({id,segredo,pin});}catch(e){if(e.code!=="ER_DUP_ENTRY")throw e;}}res.sendStatus(503);}));
tvPublic.use(wrap(async(req,res,next)=>{const token=req.get("Authorization")||"",m=/^Bearer ([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token);if(!m)return res.sendStatus(401);const [v]=await q("SELECT * FROM tv_dispositivos WHERE id=? AND segredo=? AND (nome IS NOT NULL OR expira>NOW())",[m[1],hash(m[2])]);if(!v)return res.sendStatus(401);req.tv=v;next();}));
tvPublic.get("/estado",wrap(async(req,res)=>{const v=req.tv;await q("UPDATE tv_dispositivos SET visto=NOW() WHERE id=?",[v.id]);const [a]=await q("SELECT pedido,confirmado FROM tv_atualizacoes WHERE dispositivo=?",[v.id]);const [f]=await q("SELECT modo,encaixe,ocultar,`loop` FROM tv_configuracoes WHERE dispositivo=?",[v.id]);const [video]=v.conteudo?await q("SELECT tamanho FROM tv_videos WHERE conteudo=?",[v.conteudo]):[];res.json({pin:v.pin,nome:v.nome,estado:v.estado,versao:v.versao,conteudo:v.conteudo,tipo:video?"mp4":"html",config:f||{modo:"leve",encaixe:"preencher",ocultar:1,loop:1},atualizacao:a?.pedido||null,atualizacao_confirmada:a?.confirmado||null});}));
tvPublic.post("/confirmar-atualizacao",wrap(async(req,res)=>{
 const pedido=req.body?.pedido;
 if(!req.tv.nome||!ident(pedido))return fail(res,400,"Comando inválido.");
 const r=await q("UPDATE tv_atualizacoes SET confirmado=pedido,confirmado_em=COALESCE(confirmado_em,NOW()) WHERE dispositivo=? AND pedido=?",[req.tv.id,pedido]);
 if(!r.affectedRows)return fail(res,409,"Comando substituído.");
 res.json({ok:true});
}));
tvPublic.get("/conteudo",wrap(async(req,res)=>{const v=req.tv;if(!v.nome||v.estado!=="play"||!v.conteudo)return res.sendStatus(404);const [video]=await q("SELECT tamanho FROM tv_videos WHERE conteudo=?",[v.conteudo]);if(video){res.type("video/mp4");res.set("Content-Length",String(video.tamanho));for(let i=0;i<Math.ceil(video.tamanho/1048576);i++){const [b]=await q("SELECT dados FROM tv_video_blocos WHERE conteudo=? AND bloco=?",[v.conteudo,i]);if(!b)throw Error("Vídeo incompleto.");if(!res.write(b.dados))await new Promise(resolve=>{res.once("drain",resolve);res.once("close",resolve);});if(res.destroyed)return;}return res.end();}const [c]=await q("SELECT html FROM tv_conteudos WHERE id=?",[v.conteudo]);if(!c)return res.sendStatus(404);res.type("text/plain").send(c.html);}));

tvAdmin.use((e,req,res,next)=>{if(res.headersSent)return next(e);if(e.code==="LIMIT_FILE_SIZE")return fail(res,413,"HTML de até 5 MB ou MP4 de até 50 MB.");if(e.status===404||e.status===409)return fail(res,e.status,e.message);next(e);});
