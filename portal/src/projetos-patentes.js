import {requireAction} from "./module-actions.js";
import express from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import rateLimit from "express-rate-limit";
import { COOKIE, exigir, gerarHash, mensagemSenha, senhaValida } from "./auth.js";
import { q, transaction, auditar } from "./db.js";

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
    "CREATE TABLE IF NOT EXISTS pp_versoes (item INT UNSIGNED PRIMARY KEY, raiz INT UNSIGNED NOT NULL, versao INT UNSIGNED NOT NULL, categoria VARCHAR(30) NOT NULL, titulo VARCHAR(255) NOT NULL, UNIQUE(raiz,versao), FOREIGN KEY(item) REFERENCES pp_itens(id))",
    "CREATE TABLE IF NOT EXISTS pp_lixeira (projeto INT UNSIGNED PRIMARY KEY, pessoa VARCHAR(255) NOT NULL, data TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(projeto) REFERENCES pp_projetos(id))",
    "CREATE TABLE IF NOT EXISTS pp_capas (projeto INT UNSIGNED PRIMARY KEY, raiz INT UNSIGNED NOT NULL, FOREIGN KEY(projeto) REFERENCES pp_projetos(id) ON DELETE CASCADE)",
    "CREATE TABLE IF NOT EXISTS pp_eventos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, projeto INT UNSIGNED NOT NULL, item INT UNSIGNED, acao VARCHAR(40) NOT NULL, detalhe TEXT NOT NULL, pessoa VARCHAR(255) NOT NULL, usuario BIGINT NOT NULL, data TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3), INDEX(projeto,id), FOREIGN KEY(projeto) REFERENCES pp_projetos(id))",
    "CREATE TABLE IF NOT EXISTS pp_inicializacao (id INT PRIMARY KEY)"
  ]) await q(sql);
  await transaction(async run=>{
    const first=await run("INSERT IGNORE INTO pp_inicializacao(id) VALUES(1)");
    if(first.affectedRows) await run("INSERT IGNORE INTO pp_projetos(nome) VALUES ('Painel Digital')");
  });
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
  res.json({token,podeExcluir:req.usuario.perfil==="admin"});
}));
router.use(wrap(async(req,res,next)=>{
  const token=req.get("X-Projeto")||"";
  if(!/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(403);
  const [ok]=await q("SELECT 1 FROM pp_sessoes WHERE token=? AND usuario=? AND sessao=? AND expira>NOW()",[digest(token),req.usuario.id,session(req)]);
  if(!ok) return res.sendStatus(403);
  next();
}));
router.get("/",wrap(async(req,res)=>res.json(await q("SELECT id,nome FROM pp_projetos WHERE id NOT IN (SELECT projeto FROM pp_lixeira) ORDER BY nome"))));
router.post("/",requireAction("projetos-patentes","criar"),wrap(async(req,res)=>{
  const nome=String(req.body.nome||"").trim();
  if(!nome || nome.length>160) return res.sendStatus(400);
  try {const row=await transaction(async run=>{const project=await run("INSERT INTO pp_projetos(nome) VALUES(?)",[nome]);await evento(run,req,project.insertId,null,"Projeto criado",nome);return project;});res.status(201).json({id:row.insertId});}
  catch(e){if(e.code!=="ER_DUP_ENTRY") throw e;res.status(409).json({erro:"Já existe um projeto com esse nome."});}
}));
router.put("/:id/nome",requireAction("projetos-patentes","editar"),wrap(async(req,res)=>{
  const nome=typeof req.body.nome==="string"?req.body.nome.trim():"";
  if(!nome||nome.length>160)return res.status(400).json({erro:"Informe um nome de até 160 caracteres."});
  try{
    const status=await transaction(async run=>{
      const [project]=await run("SELECT nome FROM pp_projetos WHERE id=? FOR UPDATE",[req.params.id]);
      if(!project)return 404;
      if(!await active(run,req.params.id))return 409;
      if(project.nome!==req.body.anterior)return 409;
      if(project.nome!==nome){
        await run("UPDATE pp_projetos SET nome=? WHERE id=?",[nome,req.params.id]);
        await evento(run,req,req.params.id,null,"Projeto renomeado",project.nome+" → "+nome);
      }
      return 200;
    });
    res.status(status).json(status===200?{ok:true}:{erro:"O projeto mudou. Atualize o acervo."});
  }catch(error){
    if(error.code!=="ER_DUP_ENTRY")throw error;
    res.status(409).json({erro:"Já existe um projeto com esse nome."});
  }
}));
router.get("/lixeira",exigir("admin.usuarios"),wrap(async(req,res)=>{
  res.json(await q("SELECT p.id,p.nome,l.pessoa,l.data FROM pp_lixeira l JOIN pp_projetos p ON p.id=l.projeto ORDER BY l.data DESC,p.id"));
}));
async function changeArchive(req,res,restore){
  const id=req.params.id;
  const status=await transaction(async run=>{
    const [project]=await run("SELECT nome FROM pp_projetos WHERE id=? FOR UPDATE",[id]);
    if(!project)return 404;
    if(project.nome!==req.body.nome)return 409;
    const [archived]=await run("SELECT projeto FROM pp_lixeira WHERE projeto=? FOR UPDATE",[id]);
    if(Boolean(archived)===restore){
      if(restore)await run("DELETE FROM pp_lixeira WHERE projeto=?",[id]);
      else await run("INSERT INTO pp_lixeira(projeto,pessoa) VALUES(?,?)",[id,req.usuario.nome]);
      const action=restore?"Projeto restaurado":"Projeto movido para a lixeira";
      await evento(run,req,id,null,action,project.nome);
      await auditar(req.usuario.id,restore?"projeto_restaurado":"projeto_arquivado",id+" · "+project.nome,req.ip,run);
    }
    return 200;
  });
  res.status(status).json(status===200?{ok:true}:{erro:"O projeto mudou. Atualize o acervo."});
}
const archive=wrap((req,res)=>changeArchive(req,res,false));
router.delete("/:id",requireAction("projetos-patentes","excluir"),exigir("admin.usuarios"),archive);
router.post("/:id/arquivar",requireAction("projetos-patentes","excluir"),exigir("admin.usuarios"),archive);
router.post("/:id/restaurar",requireAction("projetos-patentes","editar"),exigir("admin.usuarios"),wrap((req,res)=>changeArchive(req,res,true)));
async function active(run,id){
  const [project]=await run("SELECT id FROM pp_projetos WHERE id=? FOR UPDATE",[id]);
  if(!project)return false;
  const [archived]=await run("SELECT projeto FROM pp_lixeira WHERE projeto=?",[id]);
  return !archived;
}
router.use("/:id",wrap(async(req,res,next)=>{
  if(/^\d+$/.test(req.params.id)){
    const [archived]=await q("SELECT projeto FROM pp_lixeira WHERE projeto=?",[req.params.id]);
    if(archived)return res.status(409).json({erro:"Este projeto está em Projetos excluídos."});
  }
  next();
}));
function evento(run,req,project,item,action,detail){
  return run("INSERT INTO pp_eventos(projeto,item,acao,detalhe,pessoa,usuario) VALUES(?,?,?,?,?,?)",
    [project,item,action,detail,req.usuario.nome,req.usuario.id]);
}
const view = `SELECT i.*,COALESCE(v.raiz,i.id) raiz,COALESCE(v.versao,1) versao,
  COALESCE(v.categoria,IF(i.arquivo,'Documento','Informação')) categoria,
  EXISTS(SELECT 1 FROM pp_capas c WHERE c.projeto=i.projeto AND c.raiz=COALESCE(v.raiz,i.id)) principal, COALESCE(v.titulo,i.nome) titulo,u.nome pessoa FROM pp_itens i
  LEFT JOIN pp_versoes v ON v.item=i.id LEFT JOIN usuarios u ON u.id=i.autor`;
router.get("/:id/itens",wrap(async(req,res)=>{
  res.json(await q(view+" WHERE i.projeto=? AND NOT EXISTS(SELECT 1 FROM pp_versoes n WHERE n.raiz=COALESCE(v.raiz,i.id) AND n.versao>COALESCE(v.versao,1)) ORDER BY i.id DESC",[req.params.id]));
}));
router.put("/:id/capa",requireAction("projetos-patentes","editar"),wrap(async(req,res)=>{
  const updated=await transaction(async run=>{
    if(!await active(run,req.params.id))return false;
    const [photo]=await run(view+" WHERE i.projeto=? AND i.id=? AND i.arquivo=1 AND v.categoria='Foto' FOR UPDATE",[req.params.id,req.body.item]);
    if(!photo)return false;
    const [latest]=await run("SELECT item FROM pp_versoes WHERE raiz=? ORDER BY versao DESC LIMIT 1 FOR UPDATE",[photo.raiz]);
    if(Number(latest.item)!==Number(photo.id))return false;
    await run("INSERT INTO pp_capas(projeto,raiz) VALUES(?,?) ON DUPLICATE KEY UPDATE raiz=VALUES(raiz)",[photo.projeto,photo.raiz]);
    await evento(run,req,photo.projeto,photo.id,"Foto principal definida",photo.titulo);
    return true;
  });
  if(!updated)return res.status(409).json({erro:"A foto mudou de projeto ou versão. Atualize a galeria."});
  res.json({ok:true});
}));
router.get("/item/:id/versoes",wrap(async(req,res)=>res.json(await q(view+" WHERE i.projeto NOT IN (SELECT projeto FROM pp_lixeira) AND COALESCE(v.raiz,i.id)=? ORDER BY versao DESC",[Number(req.params.id)]))));
router.post("/:id/visita",wrap(async(req,res)=>{
  await evento(q,req,req.params.id,null,"Projeto aberto","");res.json({ok:true});
}));
router.get("/:id/historico",wrap(async(req,res)=>{
  const id=req.params.id;
  const eventos=await q(`SELECT acao,CONVERT(detalhe USING utf8mb4) COLLATE utf8mb4_unicode_ci AS detalhe,CONVERT(pessoa USING utf8mb4) COLLATE utf8mb4_unicode_ci AS pessoa,data,id FROM pp_eventos WHERE projeto=?
    UNION ALL SELECT 'Item salvo',CONVERT(i.nome USING utf8mb4) COLLATE utf8mb4_unicode_ci,CONVERT(u.nome USING utf8mb4) COLLATE utf8mb4_unicode_ci,i.criado,0 FROM pp_itens i LEFT JOIN usuarios u ON u.id=i.autor
    WHERE i.projeto=? AND NOT EXISTS(SELECT 1 FROM pp_versoes v WHERE v.item=i.id)
    AND NOT EXISTS(SELECT 1 FROM pp_eventos e WHERE e.item=i.id AND e.acao='Item salvo')
    ORDER BY data DESC,id DESC`,[id,id]);
  res.json(eventos);
}));
router.post("/:id/informacoes",requireAction("projetos-patentes","criar"),wrap(async(req,res)=>{
  const texto=String(req.body.texto||"").trim();
  if(!texto||texto.length>8000)return res.sendStatus(400);
  const saved=await transaction(async run=>{
    if(!await active(run,req.params.id))return false;
    await evento(run,req,req.params.id,null,"Informações atualizadas",texto);return true;
  });
  res.status(saved?200:409).json({ok:saved});
}));
const categories=["Projeto","AutoCAD","Patente","PDF","Informação","Foto","Documento"];
const upload=multer({limits:{files:1,fileSize:25*1024*1024,fields:5,fieldSize:32000}}).single("arquivo");
router.post("/:id/itens",requireAction("projetos-patentes","criar"),upload,wrap(async(req,res)=>{
  const file=req.file, nota=String(req.body.nota||"").trim();
  const nome=String(file?.originalname||req.body.nome||"").trim();
  const titulo=String(req.body.nome||nome).trim();
  const categoria=req.body.categoria||(file?"Documento":"Informação");
  if(!categories.includes(categoria)||!nome||nome.length>255||!titulo||titulo.length>255||(!file&&!nota)||file?.size===0)return res.sendStatus(400);
  if(categoria==="Foto" && !photoType(file?.buffer))return res.status(400).json({erro:"Selecione uma foto JPEG, PNG ou WebP."});
  const result=await transaction(async run=>{
    if(!await active(run,req.params.id))return false;
    let raiz,versao=1;
    if(req.body.anterior){
      const [previous]=await run(view+" WHERE i.id=?",[req.body.anterior]);
      if(!previous)return false;
      raiz=previous.raiz;
      await run("SELECT id FROM pp_itens WHERE id=? FOR UPDATE",[raiz]);
      const [latest]=await run("SELECT item,versao FROM pp_versoes WHERE raiz=? ORDER BY versao DESC LIMIT 1 FOR UPDATE",[raiz]);
      const [root]=await run("SELECT projeto FROM pp_itens WHERE id=? FOR UPDATE",[raiz]);
      if(String(root.projeto)!==req.params.id||Number(latest?.item||raiz)!==Number(previous.id)||Boolean(previous.arquivo)!==Boolean(file))return false;
      versao=Number(latest?.versao||1)+1;
    }
    const item=await run("INSERT INTO pp_itens(projeto,nome,nota,arquivo,autor) VALUES(?,?,?,?,?)",[req.params.id,nome,nota,!!file,req.usuario.id]);
    await run("INSERT INTO pp_versoes VALUES(?,?,?,?,?)",[item.insertId,raiz||item.insertId,versao,categoria,titulo]);
    const chunk=512*1024;
    for(let i=0;i<(file?.size||0);i+=chunk)await run("INSERT INTO pp_partes VALUES(?,?,?)",[item.insertId,i/chunk,file.buffer.subarray(i,i+chunk)]);
    await evento(run,req,req.params.id,item.insertId,raiz?"Item atualizado":"Item salvo",titulo+" · v"+versao);
    return true;
  });
  if(!result)return res.status(409).json({erro:"Confira o projeto, a versão atual e o tipo de anexo antes de salvar."});
  res.status(201).json({ok:true});
}));
router.post("/:id/mover",requireAction("projetos-patentes","editar"),wrap(async(req,res)=>{
  const {raiz,destino}=req.body;
  if(!Number.isSafeInteger(Number(destino))||String(destino)===req.params.id)return res.sendStatus(400);
  const moved=await transaction(async run=>{
    if(!await active(run,req.params.id))return false;
    if(!await active(run,destino))return false;
    const [root]=await run("SELECT projeto,nome FROM pp_itens WHERE id=? FOR UPDATE",[raiz]);
    if(String(root?.projeto)!==req.params.id)return false;
    const [to]=await run("SELECT nome FROM pp_projetos WHERE id=?",[destino]);
    const [from]=await run("SELECT nome FROM pp_projetos WHERE id=?",[req.params.id]);
    if(!to)return false;
    // Preserve a data e a autoria originais dos itens anteriores ao histórico.
    const [legacy]=await run("SELECT i.id FROM pp_itens i LEFT JOIN pp_versoes v ON v.item=i.id WHERE i.id=? AND v.item IS NULL",[raiz]);
    if(legacy)await run(`INSERT INTO pp_eventos(projeto,item,acao,detalhe,pessoa,usuario,data)
      SELECT i.projeto,i.id,'Item salvo',i.nome,COALESCE(u.nome,'Colaborador'),i.autor,i.criado FROM pp_itens i LEFT JOIN usuarios u ON u.id=i.autor WHERE i.id=? AND NOT EXISTS(SELECT 1 FROM pp_eventos e WHERE e.item=i.id AND e.acao='Item salvo')`,[raiz]);
    await run("DELETE FROM pp_capas WHERE projeto=? AND raiz=?",[req.params.id,raiz]);
    await run("UPDATE pp_itens SET projeto=? WHERE id=? OR id IN(SELECT item FROM pp_versoes WHERE raiz=?)",[destino,raiz,raiz]);
    const detail=root.nome+" · "+from.nome+" → "+to.nome;
    for(const project of [req.params.id,destino])await evento(run,req,project,raiz,"Item remanejado",detail);
    return true;
  });
  if(!moved)return res.sendStatus(409);
  res.json({ok:true});
}));
function photoType(data){
  if(data?.subarray(0,8).toString("hex")==="89504e470d0a1a0a")return "image/png";
  if(data?.subarray(0,3).toString("hex")==="ffd8ff")return "image/jpeg";
  if(data?.toString("ascii",0,4)==="RIFF" && data.toString("ascii",8,12)==="WEBP")return "image/webp";
}
router.get("/foto/:id",wrap(async(req,res)=>{
  const parts=await q("SELECT p.dados FROM pp_partes p JOIN pp_versoes v ON v.item=p.item JOIN pp_itens i ON i.id=p.item WHERE i.projeto NOT IN (SELECT projeto FROM pp_lixeira) AND p.item=? AND v.categoria='Foto' ORDER BY p.ordem",[req.params.id]);
  const type=photoType(parts[0]?.dados);
  if(!type)return res.sendStatus(404);
  res.type(type).send(Buffer.concat(parts.map(p=>p.dados)));
}));
router.get("/arquivo/:id",wrap(async(req,res)=>{
  const [file]=await q("SELECT nome,projeto FROM pp_itens WHERE id=? AND projeto NOT IN (SELECT projeto FROM pp_lixeira) AND arquivo=1",[req.params.id]);
  if(!file)return res.sendStatus(404);
  const parts=await q("SELECT dados FROM pp_partes WHERE item=? ORDER BY ordem",[req.params.id]);
  await evento(q,req,file.projeto,req.params.id,"Arquivo aberto",file.nome);
  res.attachment(file.nome).type("application/octet-stream").send(Buffer.concat(parts.map(p=>p.dados)));
}));
export default router;
