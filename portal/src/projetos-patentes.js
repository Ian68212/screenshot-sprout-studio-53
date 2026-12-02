import express from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import rateLimit from "express-rate-limit";
import { COOKIE, exigir, gerarHash, mensagemSenha, senhaValida } from "./auth.js";
import { q, transaction } from "./db.js";

const router = express.Router();
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const digest = value => createHash("sha256").update(value).digest("hex");
const session = req => digest(req.cookies[COOKIE]);
let ready;
async function schema() {
  for (const sql of [
    "CREATE TABLE IF NOT EXISTS pp_chaves (usuario BIGINT PRIMARY KEY, senha CHAR(60) NOT NULL)",
    "CREATE TABLE IF NOT EXISTS pp_sessoes (token CHAR(64) PRIMARY KEY, usuario BIGINT NOT NULL, sessao CHAR(64) NOT NULL, expira DATETIME NOT NULL, INDEX(usuario), INDEX(expira))",
    "CREATE TABLE IF NOT EXISTS pp_projetos (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL UNIQUE)",
    "CREATE TABLE IF NOT EXISTS pp_itens (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, projeto INT UNSIGNED NOT NULL, nome VARCHAR(255) NOT NULL, nota TEXT, arquivo BOOLEAN NOT NULL, autor BIGINT NOT NULL, criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(projeto) REFERENCES pp_projetos(id))",
    "CREATE TABLE IF NOT EXISTS pp_partes (item INT UNSIGNED NOT NULL, ordem INT NOT NULL, dados MEDIUMBLOB NOT NULL, PRIMARY KEY(item,ordem), FOREIGN KEY(item) REFERENCES pp_itens(id))",
    "INSERT IGNORE INTO pp_projetos(nome) VALUES ('Painel Digital')"
  ]) await q(sql);
}
router.use(exigir("painel"),wrap(async(req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  await (ready ??= schema().catch(e=>{ready=null;throw e;}));
  next();
}));
router.put("/acesso/:id",exigir("admin.usuarios"),wrap(async(req,res)=>{
  const senha=req.body.senha;
  if(senha!==null && !senhaValida(senha)) return res.status(400).json({erro:mensagemSenha});
  const hash=senha===null ? null : await gerarHash(senha);
  await transaction(async run=>{
    const [user]=await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[req.params.id]);
    if(!user) throw Object.assign(new Error("Colaborador inexistente"),{status:404});
    if(hash) await run("INSERT INTO pp_chaves(usuario,senha) VALUES(?,?) ON DUPLICATE KEY UPDATE senha=VALUES(senha)",[user.id,hash]);
    else await run("DELETE FROM pp_chaves WHERE usuario=?",[user.id]);
    await run("DELETE FROM pp_sessoes WHERE usuario=?",[user.id]);
  });
  res.json({ok:true});
}));
router.post("/abrir",rateLimit({windowMs:900000,max:8,keyGenerator:req=>String(req.usuario.id),message:{erro:"Aguarde 15 minutos antes de tentar novamente."}}),wrap(async(req,res)=>{
  const id=req.usuario.id, senha=req.body.senha;
  const [cred]=await q("SELECT senha FROM pp_chaves WHERE usuario=?",[id]);
  if(!cred || !senhaValida(senha) || !await bcrypt.compare(senha,cred.senha)) return res.status(403).json({erro:"Senha inválida ou acesso ainda não liberado."});
  const token=randomBytes(32).toString("hex");
  await q("DELETE FROM pp_sessoes WHERE expira<=NOW()");
  const saved=await transaction(async run=>{
    const [current]=await run("SELECT senha FROM pp_chaves WHERE usuario=? FOR UPDATE",[id]);
    if(current?.senha!==cred.senha) return false;
    await run("INSERT INTO pp_sessoes VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 30 MINUTE))",[digest(token),id,session(req)]);
    return true;
  });
  if(!saved) return res.sendStatus(403);
  res.json({token});
}));
router.use(wrap(async(req,res,next)=>{
  const token=req.get("X-Projeto")||"";
  if(!/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(403);
  const [ok]=await q("SELECT 1 FROM pp_sessoes WHERE token=? AND usuario=? AND sessao=? AND expira>NOW()",[digest(token),req.usuario.id,session(req)]);
  if(!ok) return res.sendStatus(403);
  next();
}));
router.get("/",wrap(async(req,res)=>res.json(await q("SELECT id,nome FROM pp_projetos ORDER BY nome"))));
router.post("/",wrap(async(req,res)=>{
  const nome=String(req.body.nome||"").trim();
  if(!nome || nome.length>160) return res.sendStatus(400);
  try {const row=await q("INSERT INTO pp_projetos(nome) VALUES(?)",[nome]);res.status(201).json({id:row.insertId});}
  catch(e){if(e.code!=="ER_DUP_ENTRY") throw e;res.status(409).json({erro:"Já existe um projeto com esse nome."});}
}));
router.get("/:id/itens",wrap(async(req,res)=>res.json(await q("SELECT i.id,i.nome,i.nota,i.arquivo,i.criado,u.nome autor FROM pp_itens i LEFT JOIN usuarios u ON u.id=i.autor WHERE projeto=? ORDER BY i.id DESC",[req.params.id]))));
const upload=multer({limits:{files:1,fileSize:25*1024*1024,fields:2,fieldSize:32000}}).single("arquivo");
router.post("/:id/itens",upload,wrap(async(req,res)=>{
  const file=req.file, nota=String(req.body.nota||"").trim();
  const nome=String(file?.originalname||req.body.nome||"").trim();
  if(!nome || nome.length>255 || (!file && !nota) || file?.size===0) return res.sendStatus(400);
  await transaction(async run=>{
    const item=await run("INSERT INTO pp_itens(projeto,nome,nota,arquivo,autor) VALUES(?,?,?,?,?)",[req.params.id,nome,nota,!!file,req.usuario.id]);
    const chunk=512*1024;
    for(let i=0;i<(file?.size||0);i+=chunk) await run("INSERT INTO pp_partes VALUES(?,?,?)",[item.insertId,i/chunk,file.buffer.subarray(i,i+chunk)]);
  });
  res.status(201).json({ok:true});
}));
router.get("/arquivo/:id",wrap(async(req,res)=>{
  const [file]=await q("SELECT nome FROM pp_itens WHERE id=? AND arquivo=1",[req.params.id]);
  if(!file) return res.sendStatus(404);
  const parts=await q("SELECT dados FROM pp_partes WHERE item=? ORDER BY ordem",[req.params.id]);
  res.attachment(file.nome).type("application/octet-stream").send(Buffer.concat(parts.map(p=>p.dados)));
}));
export default router;
