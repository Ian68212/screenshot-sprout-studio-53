import {modelo, validarModelo, personalizar, hash, gerarPdf,readIdentity,validIdentity,identityFields} from "./sst-via-digital.js";
import {dadosPessoa} from "./epi/routes.js";
import {PDFDocument} from "pdf-lib";
import {moduleLevel} from "./module-access.js";
import sharp from "sharp";
import bcrypt from "bcryptjs";
import {gestorSstAnterior,moduleActions,requireAction} from "./module-actions.js";
import distribuicao,{pastaColaboradores} from "./sst-distribuicao.js";
import {ensureProfilePhotoSchema} from "./profile-photo.js";
import {iniciarEpi} from "./epi/schema.js";
import express from "express";
import crypto from "node:crypto";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { validarSenhaHostinger } from "./hostinger-auth.js";
import path from "node:path";
import {uploadDriveFile,readDriveFile,deleteDriveFile} from "./drive-storage.js";
import { q, auditar, pool, transaction } from "./db.js";
import { exigir } from "./auth.js";
const router=express.Router();
const trainingAdmin=u=>u.perfil==="admin"||/^(diretor|diretora)(\s|$)/i.test(String(u.cargo||"").trim());
const manager=gestorSstAnterior;
export const documentosPessoais=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
let schema;
function init(){return schema??=(async()=>{
await q("CREATE TABLE IF NOT EXISTS sst_modelos_excluidos (modelo VARCHAR(32) PRIMARY KEY, excluido_por BIGINT NOT NULL, excluido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
await q("CREATE TABLE IF NOT EXISTS sst_config_documentos_digitais (chave VARCHAR(80) PRIMARY KEY, config_json JSON NOT NULL, revisao INT NOT NULL, atualizado_por BIGINT, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS sst_documentos (id BIGINT AUTO_INCREMENT PRIMARY KEY, titulo VARCHAR(200) NOT NULL, categoria VARCHAR(80) NOT NULL, corpo TEXT NOT NULL, autor_id BIGINT NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
await q("CREATE TABLE IF NOT EXISTS sst_assinaturas (documento_id BIGINT NOT NULL, usuario_id BIGINT NOT NULL, assinado_em DATETIME NULL, evidencia CHAR(64) NULL, PRIMARY KEY(documento_id,usuario_id))");
await q("CREATE TABLE IF NOT EXISTS sst_epi_catalogo (id BIGINT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL, ca VARCHAR(40) NOT NULL DEFAULT '', UNIQUE KEY produto(nome,ca))");
await q("CREATE TABLE IF NOT EXISTS sst_pastas (nome VARCHAR(80) PRIMARY KEY)");
await q("CREATE TABLE IF NOT EXISTS sst_pasta_config (chave VARCHAR(80) PRIMARY KEY, rotulo VARCHAR(80) NOT NULL, oculto TINYINT NOT NULL DEFAULT 0)");
await q("CREATE TABLE IF NOT EXISTS sst_versoes (id BIGINT AUTO_INCREMENT PRIMARY KEY, documento_id BIGINT NOT NULL, corpo TEXT NOT NULL, autor_id BIGINT NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
const archiveCols=await q("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sst_documentos' AND COLUMN_NAME='arquivado_em'");if(!archiveCols.length)await q("ALTER TABLE sst_documentos ADD COLUMN arquivado_em DATETIME NULL");
await q("CREATE TABLE IF NOT EXISTS sst_treinamentos (id BIGINT AUTO_INCREMENT PRIMARY KEY,titulo VARCHAR(200) NOT NULL,inicio DATETIME NOT NULL,local VARCHAR(200) NOT NULL,descricao TEXT NOT NULL,autor_id BIGINT NOT NULL,documentos TEXT NOT NULL)");
await q("CREATE TABLE IF NOT EXISTS sst_treinamento_convites (treinamento_id BIGINT NOT NULL,usuario_id BIGINT NOT NULL,PRIMARY KEY(treinamento_id,usuario_id))");
await q("CREATE TABLE IF NOT EXISTS sst_treinamento_respostas (treinamento_id BIGINT NOT NULL,usuario_id BIGINT NOT NULL,status VARCHAR(20) NOT NULL,atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(treinamento_id,usuario_id))");
await q("CREATE TABLE IF NOT EXISTS academy_cursos (id BIGINT AUTO_INCREMENT PRIMARY KEY,autor_id BIGINT NOT NULL,titulo VARCHAR(200) NOT NULL,area VARCHAR(100) NOT NULL,conteudo MEDIUMTEXT NOT NULL,estado VARCHAR(20) NOT NULL DEFAULT 'rascunho',criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
await q("CREATE TABLE IF NOT EXISTS academy_matriculas (curso_id BIGINT NOT NULL,usuario_id BIGINT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(curso_id,usuario_id))");
await q("CREATE TABLE IF NOT EXISTS academy_progresso (curso_id BIGINT NOT NULL,usuario_id BIGINT NOT NULL,etapa INT NOT NULL,concluido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(curso_id,usuario_id,etapa))");
await q("CREATE TABLE IF NOT EXISTS sst_treinamento_destaques (treinamento_id BIGINT PRIMARY KEY, oculto TINYINT NOT NULL DEFAULT 0)");
const tc=await q("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sst_treinamentos' AND COLUMN_NAME='excluido_em'");if(!tc.length){try{await q("ALTER TABLE sst_treinamentos ADD COLUMN excluido_em DATETIME NULL");}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e;}}
await q("CREATE TABLE IF NOT EXISTS sst_instrutores_modelo (documento_id BIGINT PRIMARY KEY, prova MEDIUMBLOB NOT NULL)");
const viaCols=await q("SHOW COLUMNS FROM sst_assinaturas LIKE 'via_digital'");
if(!viaCols.length){try{await q("ALTER TABLE sst_assinaturas ADD COLUMN via_digital MEDIUMTEXT NULL");}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e;}}
const cols=await q("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sst_assinaturas' AND COLUMN_NAME='provas'");
if(!cols.length){try{await q("ALTER TABLE sst_assinaturas ADD COLUMN provas MEDIUMBLOB NULL");}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e;}}
})().catch(e=>{schema=null;throw e;});}
router.use(exigir("painel"),wrap(async(req,res,next)=>{await init();
  req.gestorDocumentosSst = (await moduleLevel(req.usuario,"seguranca",gestorSstAnterior(req.usuario)?"admin":"colaborador"))==="admin";
  res.set("Cache-Control","private, no-store");next();}));
router.get("/modelos/excluidos",wrap(async(req,res)=>{
  if(!req.gestorDocumentosSst)return res.sendStatus(403);
  const a=await moduleActions(req.usuario,"seguranca");
  const rows=await q("SELECT modelo FROM sst_modelos_excluidos");
  res.json({excluidos:rows.map(r=>r.modelo),podeExcluir:Boolean(a.excluir)});
}));
router.post("/modelos/:modelo/atualizar",requireAction("seguranca","editar"),wrap(async(req,res)=>{
  if(!req.gestorDocumentosSst)return res.sendStatus(403);
  const chave=req.params.modelo,{titulo,corpo,anterior,tituloAnterior}=req.body||{};
  const m=typeof corpo==="string"&&corpo.length<=50000&&modelo(corpo);
  if((chave!=="epi"&&!/^[1-9][0-9]{0,18}$/.test(chave))||typeof titulo!=="string"||!titulo.trim()||titulo.length>200||!m||!validarModelo(m)||typeof anterior!=="string")return res.status(400).json({erro:"Modelo inválido."});
  const novo=JSON.stringify({...m,layout:"sst-institucional-v1"});
  if(Buffer.byteLength(novo)>65000)return res.status(400).json({erro:"Modelo muito grande."});
  const resultado=await transaction(async run=>{
    if(chave==="epi"){
      const claim=await run("INSERT IGNORE INTO sst_modelos_excluidos(modelo,excluido_por) VALUES('epi',?)",[req.usuario.id]);
      if(!claim.affectedRows)return null;
      const n=await run("INSERT INTO sst_documentos(titulo,categoria,corpo,autor_id) VALUES(?,?,?,?)",[titulo,"Documentos para colaboradores",novo,req.usuario.id]);
      await auditar(req.usuario.id,"sst_atualizar_modelo","epi -> "+n.insertId,req.ip,run);
      return {id:n.insertId,corpo:novo};
    }
    const [d]=await run("SELECT * FROM sst_documentos WHERE id=? AND arquivado_em IS NULL FOR UPDATE",[chave]);
    if(!d||!modelo(d.corpo))return null;
    const [oculto]=await run("SELECT modelo FROM sst_modelos_excluidos WHERE modelo=?",[chave]);
    if(oculto||d.corpo!==anterior||(typeof tituloAnterior==="string"&&d.titulo!==tituloAnterior))return null;
    if(d.titulo===titulo&&d.corpo===novo)return {id:d.id,corpo:d.corpo};
    const [a]=await run("SELECT documento_id FROM sst_assinaturas WHERE documento_id=? LIMIT 1",[chave]);
    const [instrutor]=await run("SELECT documento_id FROM sst_instrutores_modelo WHERE documento_id=?",[chave]);
    const [treino]=await run("SELECT id FROM sst_treinamentos WHERE JSON_VALID(documentos) AND (JSON_CONTAINS(documentos,?) OR JSON_CONTAINS(documentos,?)) LIMIT 1",[JSON.stringify(Number(chave)),JSON.stringify(chave)]);
    let historico=false;
    const tabelas=await run("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('sst_documento_assinaturas_excluidas','sst_envios_documentos')");
    for(const t of tabelas){const nome=t.nome;if(!["sst_documento_assinaturas_excluidas","sst_envios_documentos"].includes(nome))continue;const [h]=await run("SELECT documento_id FROM "+nome+" WHERE documento_id=? LIMIT 1",[chave]);if(h)historico=true;}
    let id=d.id;
    if(a||instrutor||treino||historico){
      // Issued material and instructor evidence remain immutable. Only the active template is replaced.
      const n=await run("INSERT INTO sst_documentos(titulo,categoria,corpo,autor_id) VALUES(?,?,?,?)",[titulo,d.categoria,novo,req.usuario.id]);id=n.insertId;
      await run("INSERT INTO sst_modelos_excluidos(modelo,excluido_por) VALUES(?,?)",[chave,req.usuario.id]);
    }else{
      await run("UPDATE sst_documentos SET titulo=?,corpo=?,autor_id=? WHERE id=?",[titulo,novo,req.usuario.id,chave]);
    }
    await auditar(req.usuario.id,"sst_atualizar_modelo",chave+" -> "+id,req.ip,run);
    return {id,corpo:novo};
  });
  if(!resultado)return res.status(409).json({erro:"O modelo foi alterado ou removido. Reabra o editor antes de salvar."});
  res.json(resultado);
}));
router.post("/modelos/:modelo/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{
  if(!req.gestorDocumentosSst)return res.sendStatus(403);
  const chave=req.params.modelo;
  if(chave!=="epi"){
    if(!/^[1-9][0-9]{0,18}$/.test(chave))return res.sendStatus(400);
    const [doc]=await q("SELECT corpo FROM sst_documentos WHERE id=? AND arquivado_em IS NULL",[chave]);
    if(!modelo(doc?.corpo))return res.status(404).json({erro:"Modelo indisponível."});
  }
  await transaction(async run=>{
    const r=await run("INSERT IGNORE INTO sst_modelos_excluidos(modelo,excluido_por) VALUES(?,?)",[chave,req.usuario.id]);
    if(r.affectedRows)await auditar(req.usuario.id,"sst_excluir_modelo",chave,req.ip,run);
  });
  res.json({ok:true});
}));
router.get("/identificacao",wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);res.json({...await readIdentity(q),podeConfigurar:(await moduleActions(req.usuario,"seguranca")).configurardocumentos});}));
router.post("/identificacao",requireAction("seguranca","configurardocumentos"),wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);const {campos,revisao}=req.body||{};if(!validIdentity(campos)||!Number.isSafeInteger(revisao)||revisao<0)return res.status(400).json({erro:"Campos inválidos."});const result=await transaction(async run=>{await run("INSERT IGNORE INTO sst_config_documentos_digitais(chave,config_json,revisao) VALUES('identificacao',?,0)",[JSON.stringify(["nome","cpf","matricula"])]);const r=await run("UPDATE sst_config_documentos_digitais SET config_json=?,revisao=revisao+1,atualizado_por=? WHERE chave='identificacao' AND revisao=?",[JSON.stringify(campos),req.usuario.id,revisao]);if(!r.affectedRows)return null;await auditar(req.usuario.id,"sst_identificacao_global",JSON.stringify({revisao:revisao+1,campos}),req.ip,run);return {campos,revisao:revisao+1};});if(!result)return res.status(409).json({erro:"Configuração alterada por outro usuário. Reabra a janela."});res.json(result);}));
router.use("/distribuicao",distribuicao);
router.get("/epi/resumo",wrap(async(req,res)=>{
  await iniciarEpi();
  const a=await moduleActions(req.usuario,"seguranca"),gestao=a.fichas||a.entregas;
  const mes=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}).slice(0,7);
  const inicio=new Date(mes+"-01T00:00:00-03:00"),fim=new Date(inicio);fim.setUTCMonth(fim.getUTCMonth()+1);
  const [stats]=await q(`SELECT COUNT(DISTINCT CASE WHEN entrega>=? AND entrega<? AND estado NOT IN ('rascunho','cancelado','excluido') THEN lote_id END) mes,
    COUNT(CASE WHEN estado='pendente' THEN 1 END) pendentes FROM sst_epi_registros`+(gestao?"":" WHERE usuario_id=?"),
    [inicio.toISOString(),fim.toISOString(),...(gestao?[]:[req.usuario.id])]);
  const [proprias]=await q("SELECT COUNT(*) n FROM sst_epi_registros WHERE usuario_id=? AND estado='pendente'",[req.usuario.id]);
  res.json({...stats,mes:Number(stats.mes),proprias:Number(proprias.n),gestao,lancar:a.entregas&&a.criar});
}));
router.get("/epi/catalogo",wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);res.json(await q("SELECT id,nome,ca FROM sst_epi_catalogo ORDER BY nome"));}));
router.get("/epi/historico",wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);res.json(await q("SELECT d.id,d.titulo,d.corpo,d.criado_em,u.nome colaborador,a.assinado_em FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id JOIN usuarios u ON u.id=a.usuario_id WHERE d.categoria='Entrega de EPI' ORDER BY d.id DESC"));}));
// Clientes antigos precisam recarregar para conferir e assinar cada item individualmente.
router.post("/epi/entregar",(_req,res)=>res.status(409).json({erro:"Atualize o portal e use Registrar entrega de EPI para gerar os registros por item."}));
documentosPessoais.use(exigir("painel"),wrap(async(req,res,next)=>{req.sstPessoal=true;await init();res.set("Cache-Control","private, no-store");next();}));
router.get("/assinaturas/historico",wrap(async(req,res)=>{
  await Promise.all([iniciarEpi(),ensureProfilePhotoSchema()]);
  const u=req.usuario,docs=req.gestorDocumentosSst,a=await moduleActions(u,"seguranca"),epis=a.fichas||a.entregas;
  const dadosEpi="r.id,r.usuario_id,JSON_UNQUOTE(JSON_EXTRACT(r.ficha,'$.item.nome')) titulo,u.foto_url";
  const [documentos,ativos,excluidos]=await Promise.all([
    q(`SELECT 'documento' tipo,d.id,d.titulo,d.categoria,d.arquivado_em,a.usuario_id,a.assinado_em,a.evidencia,
      COALESCE(u.nome,CONCAT('Colaborador #',a.usuario_id)) nome,u.foto_url FROM sst_documentos d
      JOIN sst_assinaturas a ON a.documento_id=d.id LEFT JOIN usuarios u ON u.id=a.usuario_id
      WHERE a.assinado_em IS NOT NULL`+(docs?"":" AND a.usuario_id=?"),docs?[]:[u.id]),
    q(`SELECT 'epi' tipo,${dadosEpi},JSON_UNQUOTE(JSON_EXTRACT(r.prova,'$.nome')) nome,
      JSON_UNQUOTE(JSON_EXTRACT(r.prova,'$.instante')) assinado_em FROM sst_epi_registros r LEFT JOIN usuarios u ON u.id=r.usuario_id
      WHERE r.pdf_hash IS NOT NULL`+(epis?"":" AND r.usuario_id=?"),epis?[]:[u.id]),
    q(`SELECT 'epi' tipo,${dadosEpi},x.id arquivo,x.excluida_em,x.autor_nome,x.motivo,
      JSON_UNQUOTE(JSON_EXTRACT(x.prova,'$.nome')) nome,JSON_UNQUOTE(JSON_EXTRACT(x.prova,'$.instante')) assinado_em
      FROM sst_epi_assinaturas_excluidas x JOIN sst_epi_registros r ON r.id=x.registro_id LEFT JOIN usuarios u ON u.id=r.usuario_id`+
      (epis?"":" WHERE r.usuario_id=?"),epis?[]:[u.id])
  ]);
  for(const documento of documentos)documento.podeExcluir=Boolean(docs&&a.excluirassinatura);
  res.json([...documentos,...ativos,...excluidos].sort((x,y)=>new Date(y.assinado_em)-new Date(x.assinado_em)||y.id-x.id));
}));
router.get("/pastas",wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);res.json(await q("SELECT nome FROM sst_pastas ORDER BY nome"));}));
router.post("/pastas",requireAction("seguranca","criar"),wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);const nome=String(req.body?.nome||"").trim();if(!nome||nome.length>80)return res.sendStatus(400);await q("INSERT IGNORE INTO sst_pastas(nome) VALUES(?)",[nome]);res.json({ok:true});}));
router.post("/:id/organizar",requireAction("seguranca","editar"),wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);const titulo=String(req.body?.titulo||"").trim(),categoria=String(req.body?.categoria||"").trim();if(!titulo||titulo.length>200||!categoria||categoria.length>80)return res.sendStatus(400);const r=await q("UPDATE sst_documentos SET titulo=?,categoria=? WHERE id=? AND arquivado_em IS NULL AND NOT EXISTS (SELECT 1 FROM sst_assinaturas WHERE documento_id=? )",[titulo,categoria,req.params.id,req.params.id]);if(!r.affectedRows)return res.status(409).json({erro:"Documento com solicitação de assinatura ou inexistente. Preserve o original."});res.json({ok:true});}));
router.get("/:id/versoes",wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);res.json(await q("SELECT v.id,v.criado_em,u.nome autor FROM sst_versoes v LEFT JOIN usuarios u ON u.id=v.autor_id WHERE v.documento_id=? ORDER BY v.id DESC",[req.params.id]));}));
router.get("/:id/versoes/:versao",wrap(async(req,res)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);const [v]=await q("SELECT corpo FROM sst_versoes WHERE documento_id=? AND id=?",[req.params.id,req.params.versao]);let a;try{a=JSON.parse(v?.corpo);}catch{}if(a?.tipo!=="sst-anexo-v1")return res.sendStatus(404);const bytes=await readDriveFile(a.id);if(crypto.createHash("sha256").update(bytes).digest("hex")!==a.hash)return res.sendStatus(409);res.attachment(a.name);res.type("application/octet-stream");res.send(bytes);}));
router.get("/treinamentos/:id/materiais",wrap(async(req,res)=>{const [t]=await q("SELECT t.documentos FROM sst_treinamentos t WHERE t.id=? AND (?=1 OR EXISTS(SELECT 1 FROM sst_treinamento_convites c WHERE c.treinamento_id=t.id AND c.usuario_id=?))",[req.params.id,manager(req.usuario)?1:0,req.usuario.id]);if(!t)return res.sendStatus(404);const ids=JSON.parse(t.documentos);const out=[];for(const id of ids){const [d]=await q("SELECT id,titulo FROM sst_documentos WHERE id=?",[id]);if(d)out.push(d);}res.json(out);}));
router.get("/treinamentos/:id/material/:doc",wrap(async(req,res)=>{const [t]=await q("SELECT t.documentos FROM sst_treinamentos t WHERE t.id=? AND (?=1 OR EXISTS(SELECT 1 FROM sst_treinamento_convites c WHERE c.treinamento_id=t.id AND c.usuario_id=?))",[req.params.id,manager(req.usuario)?1:0,req.usuario.id]);if(!t||!JSON.parse(t.documentos).some(id=>String(id)===req.params.doc))return res.sendStatus(404);const [d]=await q("SELECT titulo,corpo FROM sst_documentos WHERE id=?",[req.params.doc]);if(!d)return res.sendStatus(404);let a;try{a=JSON.parse(d.corpo);}catch{}if(a?.tipo==="sst-anexo-v1"){const bytes=await readDriveFile(a.id);if(crypto.createHash("sha256").update(bytes).digest("hex")!==a.hash)return res.sendStatus(409);res.attachment(a.name);return res.type("application/octet-stream").send(bytes);}res.attachment("material.txt");res.type("text/plain").send(d.corpo);}));
router.get("/academy/cursos/:id/acompanhamento",wrap(async(req,res)=>{
if(!manager(req.usuario))return res.sendStatus(403);
const [curso]=await q("SELECT titulo,conteudo FROM academy_cursos WHERE id=? AND (?=1 OR autor_id=?)",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);if(!curso)return res.sendStatus(404);
const total=JSON.parse(curso.conteudo).modulos.length;
const alunos=await q("SELECT u.id,u.nome,COUNT(DISTINCT p.etapa) etapas FROM academy_matriculas m JOIN usuarios u ON u.id=m.usuario_id LEFT JOIN academy_progresso p ON p.curso_id=m.curso_id AND p.usuario_id=m.usuario_id WHERE m.curso_id=? GROUP BY u.id,u.nome ORDER BY u.nome",[req.params.id]);
res.json({titulo:curso.titulo,total,alunos:alunos.map(a=>({id:a.id,nome:a.nome,etapas:Number(a.etapas),status:Number(a.etapas)===0?"Pendente":Number(a.etapas)>=total?"Concluído":"Em andamento"}))});
}));
router.get("/academy/alunos",wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);res.json(await q("SELECT id,nome FROM usuarios WHERE ativo=1 ORDER BY nome"));}));
router.post("/academy/cursos/:id/matricular",requireAction("seguranca","criar"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const ids=req.body?.usuarios;if(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(x=>!/^\d+$/.test(String(x))))return res.sendStatus(400);const conn=await pool.getConnection();try{await conn.beginTransaction();const [cs]=await conn.execute("SELECT id FROM academy_cursos WHERE id=? AND estado='publicado' AND (?=1 OR autor_id=?) FOR UPDATE",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);if(!cs.length){await conn.rollback();return res.sendStatus(404);}for(const id of new Set(ids)){const [us]=await conn.execute("SELECT id FROM usuarios WHERE id=? AND ativo=1",[id]);if(!us.length){await conn.rollback();return res.sendStatus(400);}await conn.execute("INSERT IGNORE INTO academy_matriculas(curso_id,usuario_id) VALUES(?,?)",[req.params.id,id]);}await conn.commit();res.json({ok:true});}catch(e){await conn.rollback();throw e;}finally{conn.release();}}));
router.get("/academy/meus",wrap(async(req,res)=>{const rows=await q("SELECT c.id,c.titulo,c.area,c.conteudo FROM academy_cursos c JOIN academy_matriculas m ON m.curso_id=c.id WHERE m.usuario_id=? AND c.estado='publicado'",[req.usuario.id]);const done=await q("SELECT curso_id,etapa FROM academy_progresso WHERE usuario_id=?",[req.usuario.id]);res.json(rows.map(c=>{const data=JSON.parse(c.conteudo);return {id:c.id,titulo:c.titulo,area:c.area,modulos:(data.modulos||[]).map(m=>({title:m.title,body:m.body,url:m.url,question:m.question,options:m.options,image:m.image})),concluidas:done.filter(d=>String(d.curso_id)===String(c.id)).map(d=>d.etapa)};}));}));
router.post("/academy/cursos/:id/etapa",requireAction("seguranca","editar"),wrap(async(req,res)=>{const n=req.body?.etapa;if(!Number.isInteger(n)||n<0)return res.sendStatus(400);const [c]=await q("SELECT c.conteudo FROM academy_cursos c JOIN academy_matriculas m ON m.curso_id=c.id WHERE c.id=? AND m.usuario_id=? AND c.estado='publicado'",[req.params.id,req.usuario.id]);if(!c)return res.sendStatus(404);const m=JSON.parse(c.conteudo).modulos?.[n];if(!m)return res.sendStatus(400);const done=await q("SELECT etapa FROM academy_progresso WHERE curso_id=? AND usuario_id=?",[req.params.id,req.usuario.id]);if(Array.from({length:n},(_,i)=>i).some(i=>!done.some(d=>d.etapa===i)))return res.status(409).json({erro:"Conclua as etapas anteriores."});if(m.question&&(!m.answer||String(req.body?.resposta||"").trim().toLocaleLowerCase("pt-BR")!==String(m.answer).trim().toLocaleLowerCase("pt-BR")))return res.status(400).json({erro:"Resposta incorreta. Revise o conteúdo."});await q("INSERT IGNORE INTO academy_progresso(curso_id,usuario_id,etapa) VALUES(?,?,?)",[req.params.id,req.usuario.id,n]);res.json({ok:true});}));
router.get("/academy/permissoes",wrap(async(req,res)=>{res.json({professor:manager(req.usuario)});}));
router.post("/academy/cursos/:id/publicar",requireAction("seguranca","editar"),wrap(async(req,res)=>{
if(!manager(req.usuario))return res.sendStatus(403);
const [curso]=await q("SELECT * FROM academy_cursos WHERE id=? AND estado='rascunho' AND (?=1 OR autor_id=?)",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);
if(!curso)return res.sendStatus(404);
const data=JSON.parse(curso.conteudo);if(!data.modulos?.length||data.modulos.some(m=>!String(m.title||"").trim()))return res.status(400).json({erro:"Cadastre etapas válidas."});
const r=await q("UPDATE academy_cursos SET estado='publicado' WHERE id=? AND estado='rascunho'",[curso.id]);if(!r.affectedRows)return res.sendStatus(409);res.json({ok:true});
}));
router.get("/academy/cursos",wrap(async(req,res)=>{res.json(await q("SELECT id,titulo,area,estado,conteudo FROM academy_cursos WHERE (?=1 OR autor_id=?) AND estado<>'excluido' ORDER BY id DESC",[req.usuario.perfil==="admin"?1:0,req.usuario.id]));}));
router.post("/academy/cursos",requireAction("seguranca","criar"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const {titulo,area,modulos,certificado}=req.body||{};if(typeof titulo!=="string"||!titulo.trim()||titulo.length>200||typeof area!=="string"||area.length>100||!Array.isArray(modulos)||modulos.length>50)return res.sendStatus(400);const conteudo=JSON.stringify({modulos,certificado});if(conteudo.length>80000)return res.sendStatus(400);const r=await q("INSERT INTO academy_cursos(autor_id,titulo,area,conteudo) VALUES(?,?,?,?)",[req.usuario.id,titulo,area,conteudo]);res.status(201).json({id:r.insertId});}));
router.post("/academy/cursos/:id/editar",requireAction("seguranca","editar"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const {titulo,area,modulos,certificado}=req.body||{};if(typeof titulo!=="string"||!titulo.trim()||titulo.length>200||typeof area!=="string"||area.length>100||!Array.isArray(modulos)||modulos.length>50)return res.sendStatus(400);const conteudo=JSON.stringify({modulos,certificado});if(conteudo.length>80000)return res.sendStatus(400);const conn=await pool.getConnection();try{await conn.beginTransaction();const [rows]=await conn.execute("SELECT estado FROM academy_cursos WHERE id=? AND estado<>'excluido' AND (?=1 OR autor_id=?) FOR UPDATE",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);if(!rows.length){await conn.rollback();return res.sendStatus(404);}const [enrolled]=await conn.execute("SELECT usuario_id FROM academy_matriculas WHERE curso_id=? LIMIT 1",[req.params.id]);if(rows[0].estado==="publicado"&&(enrolled.length||!modulos.length||modulos.some(m=>!String(m.title||"").trim()))){await conn.rollback();return res.status(409).json({erro:"Cursos com matrículas precisam de uma nova edição versionada para preservar o histórico. Cursos publicados precisam de etapas válidas."});}await conn.execute("UPDATE academy_cursos SET titulo=?,area=?,conteudo=? WHERE id=?",[titulo,area,conteudo,req.params.id]);await conn.commit();res.json({ok:true});}catch(e){await conn.rollback();throw e;}finally{conn.release();}}));
router.post("/academy/cursos/:id/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const r=await q("UPDATE academy_cursos SET estado='excluido' WHERE id=? AND estado='rascunho' AND (?=1 OR autor_id=?)",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);if(!r.affectedRows)return res.sendStatus(409);res.json({ok:true});}));
router.get("/treinamentos/permissoes",wrap(async(req,res)=>res.json({gerenciar:trainingAdmin(req.usuario)})));
router.post("/treinamentos/:id/gestao",requireAction("seguranca","editar"),wrap(async(req,res)=>{
if(!trainingAdmin(req.usuario))return res.sendStatus(403);
const acao=req.body?.acao;
if(!["ocultar","exibir","excluir"].includes(acao))return res.sendStatus(400);
const [t]=await q("SELECT id FROM sst_treinamentos WHERE id=? AND excluido_em IS NULL",[req.params.id]);if(!t)return res.sendStatus(404);
if(acao==="excluir")await q("UPDATE sst_treinamentos SET excluido_em=NOW() WHERE id=?",[t.id]);
else await q("INSERT INTO sst_treinamento_destaques(treinamento_id,oculto) VALUES(?,?) ON DUPLICATE KEY UPDATE oculto=VALUES(oculto)",[t.id,acao==="ocultar"?1:0]);
res.json({ok:true});
}));
router.get("/treinamentos/meus",wrap(async(req,res)=>{res.json(await q("SELECT t.*,COALESCE(h.oculto,0) destaque_oculto,u.nome responsavel,COALESCE(r.status,'convite') status FROM sst_treinamentos t LEFT JOIN sst_treinamento_destaques h ON h.treinamento_id=t.id LEFT JOIN usuarios u ON u.id=t.autor_id JOIN sst_treinamento_convites c ON c.treinamento_id=t.id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=t.id AND r.usuario_id=c.usuario_id WHERE c.usuario_id=? AND (t.excluido_em IS NULL OR r.status='concluido') ORDER BY t.inicio DESC",[req.usuario.id]));}));
router.post("/treinamentos/:id/responder",requireAction("seguranca","editar"),wrap(async(req,res)=>{const status=req.body?.status;if(!["aceito","recusado","concluido"].includes(status))return res.sendStatus(400);const [c]=await q("SELECT c.usuario_id,t.inicio,r.status FROM sst_treinamento_convites c JOIN sst_treinamentos t ON t.id=c.treinamento_id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=c.treinamento_id AND r.usuario_id=c.usuario_id WHERE c.treinamento_id=? AND c.usuario_id=? AND t.excluido_em IS NULL",[req.params.id,req.usuario.id]);if(!c)return res.sendStatus(404);if(c.status==="concluido"||(status==="concluido"&&(c.status!=="aceito"||new Date(c.inicio)>new Date())))return res.sendStatus(409);await q("INSERT INTO sst_treinamento_respostas(treinamento_id,usuario_id,status) VALUES(?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)",[req.params.id,req.usuario.id,status]);res.json({ok:true});}));
router.get("/treinamentos/:id/participantes",wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);res.json(await q("SELECT u.nome,COALESCE(r.status,'convite') status FROM sst_treinamento_convites c JOIN usuarios u ON u.id=c.usuario_id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=c.treinamento_id AND r.usuario_id=c.usuario_id WHERE c.treinamento_id=? ORDER BY u.nome",[req.params.id]));}));
router.post("/treinamentos/:id/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const r=await q("UPDATE sst_treinamentos SET excluido_em=NOW() WHERE id=? AND excluido_em IS NULL AND (?=1 OR autor_id=?)",[req.params.id,req.usuario.perfil==="admin"?1:0,req.usuario.id]);if(!r.affectedRows)return res.sendStatus(404);res.json({ok:true});}));
router.get("/treinamentos",wrap(async(req,res)=>{res.json(await q("SELECT t.*, (SELECT COUNT(*) FROM sst_treinamento_convites c WHERE c.treinamento_id=t.id) convidados FROM sst_treinamentos t"+(manager(req.usuario)?"":" JOIN sst_treinamento_convites c ON c.treinamento_id=t.id AND c.usuario_id=?")+" WHERE t.excluido_em IS NULL ORDER BY inicio",manager(req.usuario)?[]:[req.usuario.id]));}));
router.post("/treinamentos",requireAction("seguranca","criar"),wrap(async(req,res)=>{if(!manager(req.usuario))return res.sendStatus(403);const {titulo,inicio,local,descricao,emails,documentos}=req.body||{};if(typeof titulo!=="string"||!titulo.trim()||titulo.length>200||typeof inicio!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(inicio)||!Number.isFinite(Date.parse(inicio+"-03:00"))||typeof local!=="string"||local.length>200||typeof descricao!=="string"||descricao.length>5000||!Array.isArray(emails)||!emails.length||emails.length>500||!Array.isArray(documentos)||documentos.length>50)return res.sendStatus(400);const conn=await pool.getConnection();try{await conn.beginTransaction();const ids=[];for(const id of documentos){const [rows]=await conn.execute("SELECT id FROM sst_documentos WHERE id=? AND arquivado_em IS NULL",[id]);if(!rows.length){await conn.rollback();return res.sendStatus(400);}ids.push(rows[0].id);}const [r]=await conn.execute("INSERT INTO sst_treinamentos(titulo,inicio,local,descricao,autor_id,documentos) VALUES(?,?,?,?,?,?)",[titulo,inicio.replace("T"," ")+":00",local,descricao,req.usuario.id,JSON.stringify(ids)]);for(const email of new Set(emails)){const [rows]=await conn.execute("SELECT id FROM usuarios WHERE email=? AND ativo=1",[email]);if(!rows.length){await conn.rollback();return res.sendStatus(400);}await conn.execute("INSERT INTO sst_treinamento_convites(treinamento_id,usuario_id) VALUES(?,?)",[r.insertId,rows[0].id]);}await conn.commit();res.status(201).json({id:r.insertId});}catch(err){await conn.rollback();throw err;}finally{conn.release();}}));
router.get("/minhas",wrap(async(req,res)=>{res.json(await q("SELECT d.*,a.assinado_em,u.nome autor_nome FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id LEFT JOIN usuarios u ON u.id=d.autor_id WHERE a.usuario_id=? AND (d.arquivado_em IS NULL OR a.assinado_em IS NOT NULL) ORDER BY a.assinado_em IS NOT NULL,d.id DESC",[req.usuario.id]));}));
router.get("/",wrap(async(req,res)=>{
const admin=req.gestorDocumentosSst;
const documentos=await q(admin?"SELECT d.*, u.nome autor_nome, (SELECT COUNT(*) FROM sst_assinaturas a WHERE a.documento_id=d.id AND a.assinado_em IS NOT NULL) assinados, (SELECT COUNT(*) FROM sst_assinaturas a WHERE a.documento_id=d.id AND a.assinado_em IS NULL) pendentes FROM sst_documentos d LEFT JOIN usuarios u ON u.id=d.autor_id WHERE d.arquivado_em IS NULL ORDER BY d.id DESC":"SELECT d.*,u.nome autor_nome,a.assinado_em FROM sst_documentos d LEFT JOIN usuarios u ON u.id=d.autor_id JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=? ORDER BY d.id DESC",admin?[]:[req.usuario.id]);
res.json({gestor:admin,administrador:req.usuario.perfil==="admin",documentos});
}));
router.post("/",requireAction("seguranca","criar"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const {titulo,categoria,corpo}=req.body||{};
if(typeof titulo!=="string"||!titulo.trim()||titulo.length>200||typeof categoria!=="string"||categoria.length>80||typeof corpo!=="string"||!corpo.trim()||corpo.length>50000)return res.sendStatus(400);
const digital=modelo(corpo);
const corpoSalvo=digital?JSON.stringify({...digital,layout:"sst-institucional-v1"}):corpo;
if(Buffer.byteLength(corpoSalvo)>65000 || (digital&&!validarModelo(digital)))return res.status(400).json({erro:"Confira os campos e o tamanho do modelo."});
try{if(JSON.parse(corpo)?.tipo==="sst-anexo-v1")return res.sendStatus(400);}catch{}
const result=await q("INSERT INTO sst_documentos(titulo,categoria,corpo,autor_id) VALUES(?,?,?,?)",[titulo,categoria,corpoSalvo,req.usuario.id]);res.status(201).json({id:result.insertId,corpo:corpoSalvo});
}));
router.post("/:id/solicitar",requireAction("seguranca","criar"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const [d]=await q("SELECT id,corpo FROM sst_documentos WHERE id=? AND arquivado_em IS NULL",[req.params.id]);
if(modelo(d?.corpo))return res.status(409).json({erro:"Envie este modelo por Documentos para colaboradores."});
const [u]=await q("SELECT id FROM usuarios WHERE email=? AND ativo=1",[String(req.body?.email||"").trim().toLowerCase()]);
if(!d||!u)return res.sendStatus(404);
await q("INSERT IGNORE INTO sst_assinaturas(documento_id,usuario_id) VALUES(?,?)",[d.id,u.id]);res.json({ok:true});
}));
const provasUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:2,fields:4,fieldSize:512}}).fields([{name:"foto",maxCount:1},{name:"assinatura",maxCount:1}]);
const assinarDocumento=[rateLimit({windowMs:15*60000,limit:5,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.usuario.id)}),provasUpload,wrap(async(req,res)=>{
if(req.body?.aceito!=="true")return res.sendStatus(400);
const foto=req.files?.foto?.[0]?.buffer, assinatura=req.files?.assinatura?.[0]?.buffer;
const png=b=>b?.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
const jpeg=b=>b?.length>3&&b[0]===255&&b[1]===216&&b[2]===255;
if(!jpeg(foto)||!png(assinatura))return res.status(400).json({erro:"Foto e assinatura obrigatórias"});
const presencial=!!req.body.email;
if(presencial&&(req.sstPessoal||!req.gestorDocumentosSst))return res.sendStatus(403);
const [signer]=await q("SELECT id,nome,email,senha_hash,senha_provisoria FROM usuarios WHERE ativo=1 AND "+(presencial?"email=?":"id=?"),[presencial?String(req.body.email).trim().toLowerCase():req.usuario.id]);
if(!signer)return res.sendStatus(404);
if(!signer.email&&signer.senha_provisoria)return res.sendStatus(403);
const instante=new Date();
const registro={instante:instante.toISOString(),modalidade:presencial?"presencial":"portal",gestor:presencial?req.usuario.id:null,foto:foto.toString("base64"),assinatura:assinatura.toString("base64"),autenticacao:signer.email?"senha Hostinger confirmada":"senha do portal confirmada",usuario:signer.id,nome:signer.nome,ip:req.ip};
const [d]=req.instrutor
  ? await q("SELECT * FROM sst_documentos WHERE id=? AND autor_id=? AND arquivado_em IS NULL",[req.params.id,signer.id])
  : await q("SELECT d.*,a.via_digital FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE d.id=? AND a.usuario_id=? AND a.assinado_em IS NULL",[req.params.id,signer.id]);
if(req.instrutor&&(presencial||!modelo(d?.corpo)?.instrutor))return res.sendStatus(403);
if(!req.instrutor && modelo(d?.corpo) && (!d.via_digital||req.body?.revisao!==hash(d.via_digital)))return res.status(409).json({erro:"Reabra a via individual antes de assinar."});
if(!d)return res.sendStatus(404);
const senha=req.body?.senha;
if(typeof senha!=="string"||!senha||senha.length>512)return res.status(400).json({erro:"Confirme sua senha"});
let validada;try{validada=signer.email?await validarSenhaHostinger(signer.email,senha):!!signer.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,signer.senha_hash);}catch{return res.status(503).json({erro:"Autenticação indisponível"});}
if(!validada)return res.status(401).json({erro:"Senha incorreta"});
if(req.instrutor||d.via_digital){
  try{
    const opts={limitInputPixels:12000000};
    registro.foto=(await sharp(foto,opts).rotate().resize({width:540,withoutEnlargement:true}).jpeg({quality:82}).toBuffer()).toString("base64");
    registro.assinatura=(await sharp(assinatura,opts).resize({width:720,withoutEnlargement:true}).png().toBuffer()).toString("base64");
  }catch{return res.status(400).json({erro:"Foto ou assinatura inválida. Capture novamente."});}
}
if(req.instrutor){
  registro.modeloHash=hash(JSON.stringify([d.titulo,d.corpo]));
  const ins=await transaction(async run=>{
    const [atual]=await run("SELECT titulo,corpo,autor_id FROM sst_documentos WHERE id=? AND arquivado_em IS NULL FOR UPDATE",[d.id]);
    if(!atual||String(atual.autor_id)!==String(signer.id)||hash(JSON.stringify([atual.titulo,atual.corpo]))!==registro.modeloHash)return {affectedRows:0};
    const [oculto]=await run("SELECT modelo FROM sst_modelos_excluidos WHERE modelo=?",[String(d.id)]);
    if(oculto)return {affectedRows:0};
    return run("INSERT IGNORE INTO sst_instrutores_modelo(documento_id,prova) VALUES(?,?)",[d.id,JSON.stringify(registro)]);
  });
  if(!ins.affectedRows)return res.status(409).json({erro:"O instrutor já assinou este modelo."});
  return res.json({ok:true});
}
let provas=JSON.stringify(registro);
const evidencia=crypto.createHash("sha256").update(JSON.stringify([d.id,d.titulo,d.categoria,d.via_digital||d.corpo,signer.id,instante.toISOString(),crypto.createHash("sha256").update(provas).digest("hex")])).digest("hex");
if(d.via_digital){
  const pdf=await gerarPdf(JSON.parse(d.via_digital),registro,evidencia);
  provas=JSON.stringify({...registro,pdf:pdf.toString("base64"),hashDocumento:hash(d.via_digital)});
}
const result=await q("UPDATE sst_assinaturas SET assinado_em=?,evidencia=?,provas=? WHERE documento_id=? AND usuario_id=? AND assinado_em IS NULL AND via_digital <=> ?",[instante,evidencia,provas,d.id,signer.id,d.via_digital??null]);
if(!result.affectedRows)return res.sendStatus(409);res.json({ok:true,evidencia});
})];
router.post("/instrutor/:id/assinar",requireAction("seguranca","criar"),(req,res,next)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);req.instrutor=true;next();},...assinarDocumento);
router.post("/previa.pdf",requireAction("seguranca","criar"),wrap(async(req,res)=>{
  if(!req.gestorDocumentosSst)return res.sendStatus(403);
  const {titulo,documento,usuario,corpo}=req.body||{};
  const m=typeof corpo==="string" && Buffer.byteLength(corpo)<=65000 && modelo(corpo);
  if(typeof titulo!=="string"||!titulo.trim()||titulo.length>200||!m||!validarModelo(m))return res.status(400).json({erro:"Preencha o título e o conteúdo da prévia."});
  let instrutor=null;
  if(m.instrutor && Number.isSafeInteger(documento)){
    const [row]=await q("SELECT d.titulo,d.corpo,i.prova FROM sst_documentos d JOIN sst_instrutores_modelo i ON i.documento_id=d.id WHERE d.id=?",[documento]);
    if(row && row.titulo===titulo && JSON.stringify(modelo(row.corpo)?.blocos)===JSON.stringify(m.blocos)){
      const prova=JSON.parse(String(row.prova));
      if(prova.modeloHash===hash(JSON.stringify([row.titulo,row.corpo])))instrutor=prova;
    }
  }
  const keys=m.identificacao??(await readIdentity(q)).campos;
  let via;
  if(usuario){
    if(!Number.isSafeInteger(usuario)||usuario<=0)return res.sendStatus(400);
    const pessoa=await dadosPessoa(q,usuario);
    if(!pessoa)return res.sendStatus(404);
    try{via=personalizar({titulo},m,pessoa,instrutor,keys);}catch(e){return res.status(422).json({erro:e.message});}
  }else{
    const campos={nome:"[Nome do colaborador]",cpf:"[CPF]",matricula:"[Matrícula]",funcao:"[Função]",setor:"[Setor]",admissao:"[Data de admissão]",rg:"[RG]"};
    via={layout:"sst-institucional-v2",titulo,nome:campos.nome,cpf:campos.cpf,instrutor,identificacao:identityFields(keys,campos),
      blocos:m.blocos.map(b=>({...b,texto:b.texto.replace(/\{\{(\w+)\}\}/g,(_,k)=>campos[k])}))};
  }
  if(m.instrutor&&!instrutor)via.blocos.push({estilo:"titulo",texto:"Identificação do instrutor",alinhar:"esquerda"},{estilo:"texto",texto:"Aguardando assinatura do instrutor.",alinhar:"esquerda"});
  res.type("application/pdf").send(await gerarPdf(via));
}));
const viaIndividual=wrap(async(req,res)=>{
  const uid=req.query.usuario||req.usuario.id;
  if(String(uid)!==String(req.usuario.id)&&(req.sstPessoal||!req.gestorDocumentosSst))return res.sendStatus(403);
  const [row]=await q("SELECT via_digital,provas,assinado_em FROM sst_assinaturas WHERE documento_id=? AND usuario_id=? AND via_digital IS NOT NULL",[req.params.id,uid]);
  if(!row)return res.sendStatus(404);
  const signed=row.assinado_em&&JSON.parse(String(row.provas)).pdf;
  res.set("X-Via-Revisao",hash(row.via_digital));
  res.set("Content-Disposition",'inline; filename="documento-SST-'+Number(req.params.id)+'.pdf"');
  res.type("application/pdf").send(signed?Buffer.from(signed,"base64"):await gerarPdf(JSON.parse(row.via_digital)));
});
const documentoColaborador=wrap(async(req,res,next)=>{
  const uid=String(req.query.usuario||req.usuario.id);
  if(uid!==String(req.usuario.id)&&(req.sstPessoal||!req.gestorDocumentosSst))return res.sendStatus(403);
  const [row]=await q("SELECT d.titulo,d.corpo,a.via_digital,a.assinado_em,a.provas,a.evidencia,u.nome FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id LEFT JOIN usuarios u ON u.id=a.usuario_id WHERE d.id=? AND a.usuario_id=?",[req.params.id,uid]);
  if(!row)return res.sendStatus(404);
  let anexo;try{anexo=JSON.parse(row.corpo);}catch{}
  const prova=row.assinado_em && row.provas ? JSON.parse(String(row.provas)) : null;
  const baixar=req.query.baixar==="1";
  const nome="SST-"+Number(req.params.id)+"-"+Number(uid)+(row.assinado_em?"-assinado":"-pendente")+".pdf";
  function pdf(bytes){res.attachment(nome);if(!baixar)res.set("Content-Disposition",'inline; filename="'+nome+'"');return res.type("application/pdf").send(bytes);}
  if(row.via_digital){
    if(row.assinado_em&&!prova?.pdf)return res.sendStatus(409);
    return pdf(prova?.pdf?Buffer.from(prova.pdf,"base64"):await gerarPdf(JSON.parse(row.via_digital)));
  }
  if(anexo?.tipo==="sst-anexo-v1"){
    const bytes=await readDriveFile(anexo.id);
    if(hash(bytes)!==anexo.hash)return res.sendStatus(409);
    const ext=path.extname(anexo.name).toLowerCase();
    if(ext===".pdf" && prova?.assinatura && prova?.foto){
      const recibo=await gerarPdf({layout:"sst-institucional-v1",titulo:"Comprovante de assinatura",nome:prova.nome||row.nome,cpf:"—",blocos:[{texto:row.titulo+" · SHA-256 do arquivo: "+anexo.hash,estilo:"texto",alinhar:"esquerda"}]},prova,row.evidencia);
      const original=await PDFDocument.load(bytes);
      const saida=await PDFDocument.create();
      for(const parte of [original,await PDFDocument.load(recibo)]){
        for(const pagina of await saida.copyPages(parte,parte.getPageIndices()))saida.addPage(pagina);
      }
      return pdf(Buffer.from(await saida.save()));
    }
    const mime={".pdf":"application/pdf",".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".webp":"image/webp",".txt":"text/plain",".csv":"text/plain"}[ext];
    res.attachment(anexo.name);
    if(mime&&!baixar)res.set("Content-Disposition","inline");
    return res.set("X-Content-Type-Options","nosniff").type(mime||"application/octet-stream").send(bytes);
  }
  if(modelo(row.corpo))return res.status(409).send("Via individual indisponível.");
  const via={layout:"sst-institucional-v1",titulo:row.titulo,nome:prova?.nome||row.nome||uid,cpf:"—",blocos:[{texto:row.corpo,estilo:"texto",alinhar:"esquerda"}]};
  if(row.assinado_em&&!prova?.assinatura)return res.status(409).send("Consulte o comprovante no histórico.");
  return pdf(await gerarPdf(via,prova,row.evidencia));
});
router.get("/:id/documento-colaborador",documentoColaborador);
documentosPessoais.get("/:id/documento-colaborador",documentoColaborador);
router.get("/:id/via.pdf",viaIndividual);
documentosPessoais.get("/:id/via.pdf",viaIndividual);
router.post("/:id/assinar",requireAction("seguranca","editar"),...assinarDocumento);
documentosPessoais.post("/:id/assinar",...assinarDocumento);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:1,fields:2,fieldSize:1024},fileFilter:(_r,f,cb)=>cb(null,/\.(pdf|docx?|xlsx?|png|jpe?g|webp|txt|csv)$/i.test(f.originalname))}).single("arquivo");
router.post("/:id/versao",requireAction("seguranca","editar"),(req,res,next)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);upload(req,res,err=>err?res.sendStatus(400):next());},wrap(async(req,res)=>{
if(!req.file)return res.sendStatus(400);const [d]=await q("SELECT * FROM sst_documentos WHERE id=?",[req.params.id]);let old;try{old=JSON.parse(d?.corpo);}catch{}if(old?.tipo!=="sst-anexo-v1")return res.sendStatus(404);
const name=path.basename(req.file.originalname).slice(0,200),hash=crypto.createHash("sha256").update(req.file.buffer).digest("hex"),id=await uploadDriveFile({category:"Segurança do Trabalho",name,mime:"application/octet-stream",buffer:req.file.buffer});const corpo=JSON.stringify({tipo:"sst-anexo-v1",id,name,hash});const conn=await pool.getConnection();let novo=d.id;try{await conn.beginTransaction();const [r]=await conn.execute("UPDATE sst_documentos SET corpo=? WHERE id=? AND corpo=? AND NOT EXISTS (SELECT 1 FROM sst_assinaturas WHERE documento_id=?)",[corpo,d.id,d.corpo,d.id]);if(r.affectedRows){await conn.execute("INSERT INTO sst_versoes(documento_id,corpo,autor_id) VALUES(?,?,?)",[d.id,d.corpo,d.autor_id]);}else{const [n]=await conn.execute("INSERT INTO sst_documentos(titulo,categoria,corpo,autor_id) VALUES(?,?,?,?)",[("Nova versão - "+d.titulo).slice(0,200),"Em elaboração",corpo,req.usuario.id]);novo=n.insertId;}await conn.commit();}catch(err){await conn.rollback();await deleteDriveFile(id).catch(()=>{});throw err;}finally{conn.release();}res.json({ok:true,id:novo});
}));
router.post("/upload",requireAction("seguranca","criar"),(req,res,next)=>{if(!req.gestorDocumentosSst)return res.sendStatus(403);upload(req,res,err=>{if(err)return res.status(400).json({erro:"Arquivo inválido ou acima de 25 MB"});next();});},wrap(async(req,res)=>{
const titulo=String(req.body.titulo||"").trim(),categoria=String(req.body.categoria||"").trim();
if(!req.file||!titulo||titulo.length>200||!categoria||categoria.length>80)return res.status(400).json({erro:"Informe arquivo, título e categoria"});
const name=path.basename(req.file.originalname).slice(0,200),hash=crypto.createHash("sha256").update(req.file.buffer).digest("hex");
const id=await uploadDriveFile({category:categoria===pastaColaboradores?pastaColaboradores:"Segurança do Trabalho",name,mime:"application/octet-stream",buffer:req.file.buffer});
try{const result=await q("INSERT INTO sst_documentos(titulo,categoria,corpo,autor_id) VALUES(?,?,?,?)",[titulo,categoria,JSON.stringify({tipo:"sst-anexo-v1",id,name,hash}),req.usuario.id]);res.status(201).json({id:result.insertId});}catch(e){await deleteDriveFile(id).catch(()=>{});throw e;}
}));
const arquivoSst=wrap(async(req,res)=>{
const [d]=await q((!req.sstPessoal && req.gestorDocumentosSst)?"SELECT corpo FROM sst_documentos WHERE id=?":"SELECT d.corpo FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE d.id=? AND a.usuario_id=?",(!req.sstPessoal && req.gestorDocumentosSst)?[req.params.id]:[req.params.id,req.usuario.id]);
let a;try{a=JSON.parse(d?.corpo||"");}catch{}if(a?.tipo!=="sst-anexo-v1"||!/^[A-Za-z0-9_-]{10,}$/.test(a.id))return res.sendStatus(404);
const bytes=await readDriveFile(a.id);if(crypto.createHash("sha256").update(bytes).digest("hex")!==a.hash)return res.sendStatus(409);
const types={".pdf":"application/pdf",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".txt":"text/plain",".csv":"text/plain"};
const mime=types[path.extname(a.name).toLowerCase()];
if(req.query.visualizar==="1"&&mime){res.type(mime);res.set("Content-Disposition","inline");res.set("X-Content-Type-Options","nosniff");}else{res.attachment(a.name);res.type("application/octet-stream");}res.send(bytes);
});
router.get("/:id/arquivo",arquivoSst);
documentosPessoais.get("/:id/arquivo",arquivoSst);
router.get("/colaboradores",wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
res.json(await q("SELECT nome,email FROM usuarios WHERE ativo=1 ORDER BY nome"));
}));
router.post("/:id/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const permanente=req.body?.permanente===true;
if(permanente&&(req.usuario.perfil!=="admin"||req.body?.confirmacao!=="EXCLUIR"))return res.status(403).json({erro:"Exclusão permanente exige administrador e confirmação."});
const [doc]=await q("SELECT id,titulo,corpo,categoria FROM sst_documentos WHERE id=?",[req.params.id]);
if(!doc)return res.status(404).json({erro:"Documento inexistente."});
if(["Entrega de EPI","Retirada de EPI","Fichas de EPI"].includes(doc.categoria))return res.status(409).json({erro:"A ficha de EPI integra o histórico permanente do colaborador."});
const conn=await pool.getConnection();try{await conn.beginTransaction();await conn.execute("UPDATE sst_documentos SET arquivado_em=NOW() WHERE id=? AND arquivado_em IS NULL",[doc.id]);await conn.execute("DELETE FROM sst_assinaturas WHERE documento_id=? AND assinado_em IS NULL",[doc.id]);await conn.commit();}catch(err){await conn.rollback();throw err;}finally{conn.release();}
res.json({ok:true,arquivado:true});

}));
router.get("/:id/comprovantes",wrap(async(req,res)=>{
const rows=await q("SELECT a.usuario_id,u.nome,a.assinado_em,a.evidencia FROM sst_assinaturas a JOIN usuarios u ON u.id=a.usuario_id WHERE a.documento_id=? AND a.assinado_em IS NOT NULL"+(req.gestorDocumentosSst?"":" AND a.usuario_id=?"),req.gestorDocumentosSst?[req.params.id]:[req.params.id,req.usuario.id]);
res.json(rows);
}));
const comprovanteSst=wrap(async(req,res)=>{
if(!(!req.sstPessoal && req.gestorDocumentosSst)&&String(req.usuario.id)!==req.params.usuario)return res.sendStatus(403);
const [r]=await q("SELECT d.titulo,d.categoria,d.corpo,a.assinado_em,a.evidencia,a.provas,u.nome FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id JOIN usuarios u ON u.id=a.usuario_id WHERE d.id=? AND a.usuario_id=? AND a.assinado_em IS NOT NULL",[req.params.id,req.params.usuario]);
if(!r)return res.sendStatus(404);
let provas=null;try{provas=JSON.parse(String(r.provas));}catch{}
let hashDocumento;try{const a=JSON.parse(r.corpo);if(a.tipo==="sst-anexo-v1")hashDocumento=a.hash;}catch{}
const temVia=Boolean(provas?.pdf); if(temVia){hashDocumento=provas.hashDocumento;delete provas.pdf;}
res.json({temVia,titulo:r.titulo,categoria:r.categoria,nome:provas?.nome||r.nome,assinado_em:r.assinado_em,evidencia:r.evidencia,hashDocumento:hashDocumento||crypto.createHash("sha256").update(r.corpo).digest("hex"),provas});
});
router.get("/:id/comprovante/:usuario",comprovanteSst);
documentosPessoais.get("/:id/comprovante/:usuario",comprovanteSst);
const protectedFolders=["Todos",pastaColaboradores,"Certificados e CAs","Fiscalização","Para assinatura","Em elaboração","Documentos assinados","Treinamentos","Fichas de EPI","PGR, PCMSO e laudos","PGR","PCMSO","Laudos","EPI","Entrega de EPI","Retirada de EPI","DDS"];
const reservedFolder=n=>protectedFolders.some(x=>x.localeCompare(n,"pt-BR",{sensitivity:"base"})===0);
router.get("/pastas/config",wrap(async(req,res)=>{res.json(await q("SELECT chave,rotulo,oculto FROM sst_pasta_config"));}));
router.post("/pastas/config",requireAction("seguranca","editar"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const chave=String(req.body?.chave||"").trim(),rotulo=String(req.body?.rotulo||"").trim(),oculto=req.body?.oculto===true;
if(!chave||chave==="Todos"||chave.length>80||!rotulo||rotulo.length>80||rotulo==="Todos")return res.sendStatus(400);
await q("INSERT INTO sst_pasta_config(chave,rotulo,oculto) VALUES(?,?,?) ON DUPLICATE KEY UPDATE rotulo=VALUES(rotulo),oculto=VALUES(oculto)",[chave,rotulo,oculto?1:0]);res.json({ok:true});
}));
router.post("/pastas/renomear",requireAction("seguranca","editar"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const nome=String(req.body?.nome||"").trim(),novo=String(req.body?.novo||"").trim();
if(!nome||!novo||novo.length>80||reservedFolder(nome)||reservedFolder(novo))return res.status(400).json({erro:"Categoria protegida ou nome inválido."});
const [p]=await q("SELECT nome FROM sst_pastas WHERE nome=?",[nome]);if(!p)return res.sendStatus(404);
const [exists]=await q("SELECT nome FROM sst_pastas WHERE nome=? UNION SELECT categoria FROM sst_documentos WHERE categoria=? LIMIT 1",[novo,novo]);if(exists)return res.status(409).json({erro:"Já existe uma categoria com esse nome."});
await q("UPDATE sst_pastas p LEFT JOIN sst_documentos d ON d.categoria=p.nome SET p.nome=?,d.categoria=? WHERE p.nome=?",[novo,novo,nome]);res.json({ok:true});
}));
router.post("/pastas/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{
if(!req.gestorDocumentosSst)return res.sendStatus(403);
const nome=String(req.body?.nome||"").trim();if(!nome||reservedFolder(nome))return res.sendStatus(400);
const r=await q("DELETE FROM sst_pastas WHERE nome=? AND NOT EXISTS (SELECT 1 FROM sst_documentos WHERE categoria=?)",[nome,nome]);if(!r.affectedRows)return res.status(409).json({erro:"Transfira os documentos para outra categoria antes de excluir."});res.json({ok:true});
}));

export default router;
