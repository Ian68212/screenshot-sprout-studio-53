import { relatorioSstCompacto } from "./prontuario-sst-pdf.js";
import { fileTypeFromBuffer } from "file-type";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {workbook} from "./planilha.js";
import crypto from "node:crypto";
import multer from "multer";
import { uploadDriveFile, driveFileIsOwnerOnly, streamDriveFile, deleteDriveFile } from "./drive-storage.js";
import { Router } from "express";
import { q, transaction, auditar } from "./db.js";
import { exigir } from "./auth.js";
import { moduleLevel } from "./module-access.js";
const router=Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
let schema;
function init(){return schema??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_prontuarios (usuario_id INT NOT NULL PRIMARY KEY, dados JSON NOT NULL, revisao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
 await q("CREATE TABLE IF NOT EXISTS rp_prontuario_permissoes (usuario_id INT NOT NULL PRIMARY KEY, visualizar BOOLEAN NOT NULL DEFAULT FALSE, editar BOOLEAN NOT NULL DEFAULT FALSE)");
})().catch(e=>{schema=null;throw e;});}
const scopes=["cadastro","documentos","integracoes","sst","trabalhista","checklist","banco","aso","desenvolvimento","linha-do-tempo","alertas"];
let scopeSchema;
function initScopes(){return scopeSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_escopos (usuario_id INT NOT NULL, escopo VARCHAR(40) NOT NULL, visualizar BOOLEAN NOT NULL, editar BOOLEAN NOT NULL, PRIMARY KEY(usuario_id,escopo))").catch(e=>{scopeSchema=null;throw e;});}
router.use(exigir("painel"),wrap(async(req,res,next)=>{
 res.set("Cache-Control","private, no-store");
 await init();
 const admin=req.usuario.perfil==="admin";
 const [p]=admin?[]:await q("SELECT visualizar,editar FROM rp_prontuario_permissoes WHERE usuario_id=?",[req.usuario.id]);
 if(admin){req.prontuarioEditar=true;return next();}
 const level=await moduleLevel(req.usuario,"admin.pessoas");
 if(level==="admin"&&!/^\/permissoes(?:\/|$)/.test(req.path)){req.prontuarioEditar=true;return next();}
 if(req.path==="/diretorio" && req.method==="GET" && level!=="none")return next();
 await initScopes();
 const parts=req.path.split("/").filter(Boolean),scope=parts.length===1?"cadastro":parts[1];
 if(!/^[1-9]\d*$/.test(parts[0]||"")||!scopes.includes(scope))return res.sendStatus(403);
 const [grant]=await q("SELECT visualizar,editar FROM rp_prontuario_escopos WHERE usuario_id=? AND escopo=?",[req.usuario.id,scope]);
 if(!p?.visualizar||!grant?.visualizar)return res.sendStatus(403);
 req.prontuarioEditar=!!p.editar&&!!grant.editar;
 if(!["GET","HEAD"].includes(req.method)&&!req.prontuarioEditar)return res.sendStatus(403);
 next();
}));
router.get("/diretorio",wrap(async(req,res)=>{
 if(await moduleLevel(req.usuario,"admin.pessoas")==="none")return res.sendStatus(403);
 await auditar(req.usuario.id,"colaboradores_diretorio","consulta",req.ip);
 res.json(await q("SELECT u.id,u.nome,u.foto_url,s.nome setor,c.nome cargo FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id WHERE u.ativo=1 ORDER BY u.nome"));
}));
const admin=wrap(async(req,res,next)=>{if(req.usuario.perfil==="admin"||(!/^\/permissoes(?:\/|$)/.test(req.path)&&await moduleLevel(req.usuario,"admin.pessoas")==="admin"))return next();res.sendStatus(403);});
const edit=(req,res,next)=>req.prontuarioEditar?next():res.sendStatus(403);
const fields={nome_social:150,cpf:14,rg:30,orgao_emissor:30,nascimento:10,naturalidade:100,nacionalidade:80,estado_civil:40,cep:10,logradouro:200,numero:20,complemento:100,bairro:100,cidade:100,uf:2,celular:30,email_pessoal:254,emergencia_nome:150,emergencia_telefone:30,emergencia_parentesco:50,escolaridade:100,matricula:50,pis:30,ctps:50,admissao:10,regime:50,jornada:100};
router.put("/permissoes/:id",admin,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id))return res.sendStatus(400);
 const [u]=await q("SELECT id FROM usuarios WHERE id=?",[req.params.id]);if(!u)return res.sendStatus(404);
 const v=req.body?.visualizar===true,e=v&&req.body?.editar===true;
 await transaction(async run=>{await run("INSERT INTO rp_prontuario_permissoes VALUES(?,?,?) ON DUPLICATE KEY UPDATE visualizar=VALUES(visualizar),editar=VALUES(editar)",[u.id,v,e]);await auditar(req.usuario.id,"prontuario_permissao",String(u.id),req.ip,run);});res.json({ok:true});
}));
router.get("/permissoes",admin,wrap(async(req,res)=>{
 res.json(await q("SELECT u.id,u.nome,COALESCE(p.visualizar,0) visualizar,COALESCE(p.editar,0) editar FROM usuarios u LEFT JOIN rp_prontuario_permissoes p ON p.usuario_id=u.id ORDER BY u.nome"));
}));
router.get("/permissoes/:id/escopos",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initScopes();const rows=await q("SELECT escopo,visualizar,editar FROM rp_prontuario_escopos WHERE usuario_id=?",[id]);res.json(scopes.map(escopo=>({escopo,visualizar:false,editar:false,...rows.find(r=>r.escopo===escopo),restrito:!["cadastro","documentos","integracoes"].includes(escopo)})));
}));
router.put("/permissoes/:id/escopos",admin,wrap(async(req,res)=>{
 const id=req.params.id,items=req.body?.escopos;if(!/^[1-9]\d*$/.test(id)||!Array.isArray(items)||items.length!==scopes.length||new Set(items.map(x=>x?.escopo)).size!==scopes.length||items.some(x=>!scopes.includes(x?.escopo)||typeof x.visualizar!=="boolean"||typeof x.editar!=="boolean"||(x.editar&&!x.visualizar)||(!["cadastro","documentos","integracoes"].includes(x.escopo)&&(x.visualizar||x.editar))))return res.sendStatus(400);
 await initScopes();const ok=await transaction(async run=>{if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;await run("DELETE FROM rp_prontuario_escopos WHERE usuario_id=?",[id]);for(const x of items)await run("INSERT INTO rp_prontuario_escopos VALUES(?,?,?,?)",[id,x.escopo,x.visualizar,x.editar]);await run("INSERT INTO rp_prontuario_permissoes VALUES(?,?,?) ON DUPLICATE KEY UPDATE visualizar=VALUES(visualizar),editar=VALUES(editar)",[id,items.some(x=>x.visualizar),items.some(x=>x.editar)]);await auditar(req.usuario.id,"prontuario_escopos_atualizados",id,req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.json({ok:true});
}));
router.get("/:id/integracoes",wrap(async(req,res)=>{
 const id=req.params.id;
 if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 const [u]=await q("SELECT id FROM usuarios WHERE id=?",[id]);if(!u)return res.sendStatus(404);
 const admin=req.usuario.perfil==="admin";
 const exists=async name=>(await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",[name])).length>0;
 let contratos=null,rh=null;
 if(await exists("contratos")){
  const allowed=admin||(await exists("contratos_permissoes")&&!!(await q("SELECT visualizar FROM contratos_permissoes WHERE usuario_id=?",[req.usuario.id]))[0]?.visualizar);
  if(allowed)contratos=await q("SELECT id,titulo,numero,inicio,vencimento,criado_em,arquivado_em FROM contratos WHERE colaborador_id=? ORDER BY id DESC",[id]);
 }
 // RH protocol metadata is restricted to administrators until RH-specific authorization is wired.
 if(admin&&await exists("rp_rh_pedidos"))rh=await q("SELECT id,assunto,status,criado_em,atualizado_em FROM rp_rh_pedidos WHERE usuario_id=? AND excluido_em IS NULL ORDER BY id DESC",[id]);
 await auditar(req.usuario.id,"prontuario_integracoes",id,req.ip);
 res.json({contratos,rh});
}));
router.get("/:id/sst",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 const exists=async names=>{for(const name of names)if(!(await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",[name])).length)return false;return true;};
 const documentos=await exists(["sst_documentos","sst_assinaturas"])?await q("SELECT d.id,d.titulo,d.categoria,d.criado_em,a.assinado_em FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=? ORDER BY d.id DESC",[id]):null;
 const treinamentos=await exists(["sst_treinamentos","sst_treinamento_convites","sst_treinamento_respostas"])?await q("SELECT t.id,t.titulo,t.inicio,t.local,r.status,r.atualizado_em FROM sst_treinamentos t JOIN sst_treinamento_convites c ON c.treinamento_id=t.id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=t.id AND r.usuario_id=c.usuario_id WHERE c.usuario_id=? AND t.excluido_em IS NULL ORDER BY t.inicio DESC",[id]):null;
 let cursos=null;
 if(await exists(["academy_cursos","academy_matriculas","academy_progresso"])){
 const rows=await q("SELECT c.id,c.titulo,c.area,c.conteudo,m.criado_em FROM academy_cursos c JOIN academy_matriculas m ON m.curso_id=c.id WHERE m.usuario_id=? AND c.estado='publicado'",[id]);
 const progress=await q("SELECT curso_id,etapa,concluido_em FROM academy_progresso WHERE usuario_id=?",[id]);
 cursos=rows.map(({conteudo,...c})=>{const data=typeof conteudo==="string"?JSON.parse(conteudo):conteudo;const total=data.modulos?.length||0;const etapas=progress.filter(p=>String(p.curso_id)===String(c.id)&&Number.isInteger(Number(p.etapa))&&Number(p.etapa)>=0&&Number(p.etapa)<total).length;return {...c,total,etapas,status:total&&etapas>=total?"Concluído":etapas?"Em andamento":"Pendente"};});
 }
 await auditar(req.usuario.id,"prontuario_sst_visualizado",id,req.ip);
 const epis=await exists(["sst_epi_registros"])?await q(`SELECT id,estado,entrega,baixa,JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.item.nome')) titulo,JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.instante')) criado_em,JSON_UNQUOTE(JSON_EXTRACT(prova,'$.instante')) assinado_em,(pdf_hash IS NOT NULL AND pdf IS NOT NULL) tem_pdf FROM sst_epi_registros WHERE usuario_id=? AND estado NOT IN ('excluido','rascunho') ORDER BY entrega DESC,id DESC`,[id]):null;
 res.json({documentos,treinamentos,cursos,epis});
}));
// Relatório por período das fontes vinculadas ao prontuário.
function diaSst(v){
 if(!v)return "";
 if(v instanceof Date)return Number.isNaN(v.getTime())?"":v.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 const s=String(v);if(/Z$|[+-]\d\d:\d\d$/.test(s)){const d=new Date(s);if(!Number.isNaN(d.getTime()))return d.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});}
 return /^\d{4}-\d\d-\d\d/.test(s)?s.slice(0,10):"";
}
function dataSst(v){
 if(typeof v!=="string"||!/^\d{4}-\d\d-\d\d$/.test(v))return false;
 const d=new Date(v+"T12:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function jsonSst(v){if(!v)return null;if(Buffer.isBuffer(v))v=v.toString("utf8");return typeof v==="string"?JSON.parse(v):v;}
router.get("/:id/sst/relatorio.pdf",admin,wrap(async(req,res)=>{
 const id=req.params.id,{inicio,fim}=req.query;
 if(!/^[1-9]\d*$/.test(id)||!dataSst(inicio)||!dataSst(fim)||inicio>fim)return res.status(400).json({erro:"Informe um período válido, com início anterior ou igual ao fim."});
 const [pessoa]=await q("SELECT u.id,u.nome,s.nome setor,c.nome cargo funcao FROM usuarios u LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id WHERE u.id=?",[id]);
 if(!pessoa)return res.sendStatus(404);
 const available=new Set((await q("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()")).map(r=>r.nome));
 const has=(...tables)=>tables.every(t=>available.has(t));
 const period=(rows,key)=>rows.filter(r=>{const d=diaSst(r[key]);return d&&d>=inicio&&d<=fim;});
 const epis=has("sst_epi_registros")?period((await q("SELECT id,estado,entrega,baixa,ficha,prova,pdf_hash FROM sst_epi_registros WHERE usuario_id=? AND estado NOT IN ('excluido','rascunho') ORDER BY entrega,id",[id])).map(r=>({...r,ficha:jsonSst(r.ficha),prova:jsonSst(r.prova)})),"entrega"):null;
 const documentos=has("sst_documentos","sst_assinaturas")?period(await q("SELECT d.id,d.titulo,d.categoria,d.criado_em,a.assinado_em FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=? ORDER BY d.criado_em,d.id",[id]),"criado_em"):null;
 const treinamentos=has("sst_treinamentos","sst_treinamento_convites","sst_treinamento_respostas")?period(await q("SELECT t.id,t.titulo,t.inicio,t.local,r.status FROM sst_treinamentos t JOIN sst_treinamento_convites c ON c.treinamento_id=t.id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=t.id AND r.usuario_id=c.usuario_id WHERE c.usuario_id=? AND t.excluido_em IS NULL ORDER BY t.inicio",[id]),"inicio"):null;
 let cursos=null;
 if(has("academy_cursos","academy_matriculas","academy_progresso")){
  const rows=period(await q("SELECT c.id,c.titulo,c.area,c.conteudo,m.criado_em FROM academy_cursos c JOIN academy_matriculas m ON m.curso_id=c.id WHERE m.usuario_id=? AND c.estado='publicado'",[id]),"criado_em");
  const progress=await q("SELECT curso_id,etapa,concluido_em FROM academy_progresso WHERE usuario_id=?",[id]);
  cursos=rows.map(({conteudo,...r})=>{const total=jsonSst(conteudo)?.modulos?.length||0,etapas=progress.filter(p=>String(p.curso_id)===String(r.id)&&Number.isInteger(Number(p.etapa))&&Number(p.etapa)>=0&&Number(p.etapa)<total).length;return {...r,total,etapas,status:total&&etapas>=total?"Concluído":etapas?"Em andamento":"Pendente"};});
 }
 const bytes=await relatorioSstCompacto({pessoa,epis,documentos,treinamentos,cursos,inicio,fim},req.app.locals.portalPublicDir);
 await auditar(req.usuario.id,"prontuario_sst_relatorio",id,req.ip);
 res.set("Content-Disposition",'inline; filename="Seguranca-Trabalho-'+id+'-'+inicio+'-'+fim+'.pdf"').type("application/pdf").send(bytes);
}));
router.get("/:id/sst/epis/:registro",admin,wrap(async(req,res)=>{
 const {id,registro}=req.params;if(!/^[1-9]\d*$/.test(id)||!/^[1-9]\d*$/.test(registro))return res.sendStatus(400);
 const [r]=await q("SELECT id,estado,entrega,baixa,ficha,prova FROM sst_epi_registros WHERE id=? AND usuario_id=? AND estado NOT IN ('excluido','rascunho')",[registro,id]);
 if(!r)return res.sendStatus(404);
 const f=jsonSst(r.ficha)||{},p=jsonSst(r.prova);
 await auditar(req.usuario.id,"prontuario_sst_ficha",id,req.ip);
 res.json({id:r.id,estado:r.estado,entrega:r.entrega,baixa:r.baixa,item:f.item||{},responsavel:f.responsavel?.nome,local:f.local,observacoes:f.observacoes,termo:f.termo,assinante:p?.nome,assinado_em:p?.instante});
}));
router.get("/:id/sst/epis/:registro/pdf",admin,wrap(async(req,res)=>{
 const {id,registro}=req.params;if(!/^[1-9]\d*$/.test(id)||!/^[1-9]\d*$/.test(registro))return res.sendStatus(400);
 const [r]=await q("SELECT pdf,pdf_hash FROM sst_epi_registros WHERE id=? AND usuario_id=? AND estado NOT IN ('excluido','rascunho')",[registro,id]);
 if(!r?.pdf||!r.pdf_hash)return res.status(404).json({erro:"Comprovante assinado indisponível."});
 if(crypto.createHash("sha256").update(r.pdf).digest("hex")!==r.pdf_hash)return res.status(409).json({erro:"Falha na verificação do comprovante original."});
 await auditar(req.usuario.id,"prontuario_sst_comprovante",id,req.ip);
 res.set("Content-Disposition",'inline; filename="Ficha-EPI-'+registro+'.pdf"').type("application/pdf").send(r.pdf);
}));

// Read-only consolidated sources; the original records and signatures remain authoritative.
router.get("/:id/assinaturas",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 const available=new Set((await q("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()")).map(r=>r.nome));
 const sources=[
 ["epis",["sst_epi_registros"],`SELECT id,JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.item.nome')) titulo,estado status,entrega data,JSON_UNQUOTE(JSON_EXTRACT(prova,'$.instante')) assinado_em,(pdf_hash IS NOT NULL AND pdf IS NOT NULL) tem_pdf FROM sst_epi_registros WHERE usuario_id=? AND estado NOT IN ('excluido','rascunho') ORDER BY entrega DESC,id DESC`],
 ["sst",["sst_documentos","sst_assinaturas"],`SELECT d.id,d.titulo,d.categoria,d.criado_em data,a.assinado_em,CASE WHEN a.assinado_em IS NULL THEN 'pendente' ELSE 'assinado' END status FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=? ORDER BY d.id DESC`],
 ["ponto",["rp_rh_folhas_assinatura"],`SELECT id,titulo,inicio,fim,criado_em data,assinado_em,CASE WHEN assinado_em IS NULL THEN 'pendente' ELSE 'assinado' END status FROM rp_rh_folhas_assinatura WHERE usuario_id=? ORDER BY id DESC`],
 ["epis_anteriores",["sst_epi_registros","sst_epi_assinaturas_excluidas"],`SELECT x.id,r.id registro_id,JSON_UNQUOTE(JSON_EXTRACT(r.ficha,'$.item.nome')) titulo,x.excluida_em data,JSON_UNQUOTE(JSON_EXTRACT(x.prova,'$.instante')) assinado_em,'assinatura excluída' status FROM sst_epi_assinaturas_excluidas x JOIN sst_epi_registros r ON r.id=x.registro_id WHERE r.usuario_id=? ORDER BY x.id DESC`]
 ];
 const result={};for(const [key,tables,sql] of sources)result[key]=tables.every(t=>available.has(t))?await q(sql,[id]):null;
 await auditar(req.usuario.id,"prontuario_assinaturas_visualizado",id,req.ip);res.json(result);
}));
router.get("/:id/acessos",admin,wrap(async(req,res)=>{
 if(req.usuario.perfil!=="admin")return res.sendStatus(403);
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 const [usuario]=await q("SELECT id,nome,email,ativo,perfil,senha_provisoria FROM usuarios WHERE id=?",[id]);if(!usuario)return res.sendStatus(404);
 const page=Number(req.query.pagina||1);if(!Number.isSafeInteger(page)||page<1||page>10000)return res.sendStatus(400);
 const eventos=await q("SELECT acao,criado_em FROM auditoria WHERE usuario_id=? AND acao IN ('login','login_falhou') ORDER BY criado_em DESC LIMIT 51 OFFSET "+((page-1)*50),[id]);
 await auditar(req.usuario.id,"prontuario_acessos_visualizado",id,req.ip);res.json({usuario,eventos:eventos.slice(0,50),mais:eventos.length>50});
}));
router.get("/dashboard",admin,wrap(async(req,res)=>{
 const available=new Set((await q("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()")).map(r=>r.nome));
 const [usuarios]=await q("SELECT COUNT(*) total,COALESCE(SUM(ativo=1),0) ativos,COALESCE(SUM(ativo=0),0) inativos FROM usuarios");
 const setores=await q("SELECT u.setor_id,COUNT(*) total FROM usuarios u WHERE u.ativo=1 GROUP BY u.setor_id ORDER BY total DESC");
 const metrics=[
 ["prontuarios",["rp_prontuarios"],"SELECT COUNT(*) total FROM rp_prontuarios p JOIN usuarios u ON u.id=p.usuario_id WHERE u.ativo=1"],
 ["admissoes_mes",["rp_prontuario_trabalhista"],"SELECT COUNT(DISTINCT usuario_id) total FROM rp_prontuario_trabalhista WHERE tipo='admissao' AND inicio>=DATE_FORMAT(CURDATE(),'%Y-%m-01') AND inicio<=CURDATE()"],
 ["desligamentos_mes",["rp_prontuario_trabalhista"],"SELECT COUNT(DISTINCT usuario_id) total FROM rp_prontuario_trabalhista WHERE tipo='desligamento' AND inicio>=DATE_FORMAT(CURDATE(),'%Y-%m-01') AND inicio<=CURDATE()"],
 ["contratos_vencendo",["contratos"],"SELECT COUNT(*) total FROM contratos c JOIN usuarios u ON u.id=c.colaborador_id WHERE u.ativo=1 AND c.arquivado_em IS NULL AND c.vencimento BETWEEN CURDATE() AND DATE_ADD(CURDATE(),INTERVAL 30 DAY)"],
 ["documentos_vencidos",["rp_prontuario_documentos","rp_prontuario_documento_eventos"],"SELECT COUNT(*) total FROM rp_prontuario_documentos d JOIN usuarios u ON u.id=d.usuario_id WHERE u.ativo=1 AND d.validade<CURDATE() AND COALESCE((SELECT e.acao='arquivado' FROM rp_prontuario_documento_eventos e WHERE e.documento_id=d.id ORDER BY e.id DESC LIMIT 1),0)=0"],
 ["asos_vencidos",["rp_prontuario_aso"],"SELECT COUNT(*) total FROM rp_prontuario_aso a JOIN usuarios u ON u.id=a.usuario_id WHERE u.ativo=1 AND a.vencimento<CURDATE() AND NOT EXISTS(SELECT 1 FROM rp_prontuario_aso b WHERE b.usuario_id=a.usuario_id AND b.tipo=a.tipo AND (b.realizado>a.realizado OR (b.realizado=a.realizado AND b.id>a.id)))"],
 ["metas_pendentes",["rp_prontuario_desenvolvimento"],"SELECT COUNT(*) total FROM rp_prontuario_desenvolvimento d JOIN usuarios u ON u.id=d.usuario_id WHERE u.ativo=1 AND d.tipo IN ('meta','pdi') AND d.progresso<100"],
 ["matriculas",["academy_matriculas"],"SELECT COUNT(*) total FROM academy_matriculas m JOIN usuarios u ON u.id=m.usuario_id WHERE u.ativo=1"]
 ];
 const indicadores={};for(const [key,tables,sql] of metrics){indicadores[key]=tables.every(t=>available.has(t))&&(key!=="documentos_vencidos"||process.env.RP_PRONTUARIO_DOCUMENTOS==="true")?Number((await q(sql))[0].total):null;}
 await auditar(req.usuario.id,"prontuario_dashboard_visualizado","consolidado",req.ip);
 res.json({usuarios,setores,indicadores,atualizado_em:new Date().toISOString()});
}));
router.get("/exportacoes/colaboradores.xlsx",admin,wrap(async(req,res)=>{
 const status=req.query.status||"todos";if(!["todos","ativos","inativos"].includes(status))return res.sendStatus(400);
 const rows=await q("SELECT id,nome,email,ativo,setor_id,cargo_id FROM usuarios "+(status==="todos"?"":status==="ativos"?"WHERE ativo=1":"WHERE ativo=0")+" ORDER BY nome,id LIMIT 10001");
 if(rows.length>10000)return res.status(413).json({erro:"Relatório excede 10 mil registros; refine o filtro."});
 const bytes=workbook([["ID","Nome","E-mail corporativo","Acesso","Setor ID","Cargo ID"],...rows.map(u=>[u.id,u.nome,u.email,Number(u.ativo)===1?"Ativo":"Inativo",u.setor_id,u.cargo_id])]);
 await auditar(req.usuario.id,"prontuario_exportacao_xlsx",status,req.ip);
 res.attachment("rodrinoxpro-colaboradores.xlsx").type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(bytes);
}));
const reportSpecs={
 contratos:{tables:["contratos"],headers:["Colaborador","Contrato","Número","Início","Vencimento","Situação"],sql:"SELECT u.nome,c.titulo,c.numero,DATE_FORMAT(c.inicio,'%Y-%m-%d'),DATE_FORMAT(c.vencimento,'%Y-%m-%d'),CASE WHEN c.vencimento IS NULL THEN 'Sem validade' WHEN c.vencimento<CURDATE() THEN 'Vencido' WHEN c.vencimento<=DATE_ADD(CURDATE(),INTERVAL 30 DAY) THEN 'A vencer' ELSE 'Vigente' END FROM contratos c JOIN usuarios u ON u.id=c.colaborador_id WHERE c.arquivado_em IS NULL"},
 documentos:{tables:["rp_prontuario_documentos","rp_prontuario_documento_eventos"],headers:["Colaborador","Categoria","Documento","Validade","Situação"],sql:"SELECT u.nome,d.categoria,d.nome,DATE_FORMAT(d.validade,'%Y-%m-%d'),CASE WHEN d.validade IS NULL THEN 'Sem validade' WHEN d.validade<CURDATE() THEN 'Vencido' WHEN d.validade<=DATE_ADD(CURDATE(),INTERVAL 30 DAY) THEN 'A vencer' ELSE 'Vigente' END FROM rp_prontuario_documentos d JOIN usuarios u ON u.id=d.usuario_id WHERE COALESCE((SELECT e.acao='arquivado' FROM rp_prontuario_documento_eventos e WHERE e.documento_id=d.id ORDER BY e.id DESC LIMIT 1),0)=0"},
 treinamentos:{tables:["sst_treinamentos","sst_treinamento_convites","sst_treinamento_respostas"],headers:["Colaborador","Treinamento","Data","Resposta"],sql:"SELECT u.nome,t.titulo,DATE_FORMAT(t.inicio,'%Y-%m-%d'),COALESCE(r.status,'Pendente') FROM sst_treinamentos t JOIN sst_treinamento_convites c ON c.treinamento_id=t.id JOIN usuarios u ON u.id=c.usuario_id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=t.id AND r.usuario_id=c.usuario_id WHERE t.excluido_em IS NULL"},
 pendencias:{tables:["rp_rh_pedidos"],headers:["Colaborador","Protocolo","Assunto","Situação","Criado em"],sql:"SELECT u.nome,CONCAT('RH-',p.id),p.assunto,p.status,DATE_FORMAT(p.criado_em,'%Y-%m-%d') FROM rp_rh_pedidos p JOIN usuarios u ON u.id=p.usuario_id WHERE p.excluido_em IS NULL AND p.status IN ('recebido','em_analise','aguardando')"},
 vencimentos:{tables:["contratos"],headers:["Colaborador","Contrato","Vencimento","Situação"],sql:"SELECT u.nome,c.titulo,DATE_FORMAT(c.vencimento,'%Y-%m-%d'),CASE WHEN c.vencimento<CURDATE() THEN 'Vencido' ELSE 'A vencer' END FROM contratos c JOIN usuarios u ON u.id=c.colaborador_id WHERE c.arquivado_em IS NULL AND c.vencimento<=DATE_ADD(CURDATE(),INTERVAL 30 DAY)"}
};
router.get("/exportacoes/avancados/:tipo",admin,wrap(async(req,res)=>{
 const tipo=req.params.tipo;if(!Object.hasOwn(reportSpecs,tipo))return res.sendStatus(404);
 const spec=reportSpecs[tipo],status=req.query.status||"todos";if(!["todos","ativos","inativos"].includes(status))return res.sendStatus(400);
 if(tipo==="documentos"&&process.env.RP_PRONTUARIO_DOCUMENTOS!=="true")return res.status(503).json({erro:"Documentos aguardando homologação."});
 for(const table of spec.tables)if(!(await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",[table])).length)return res.status(503).json({erro:"Fonte de dados indisponível."});
 const rows=await q(spec.sql+(status==="todos"?"":status==="ativos"?" AND u.ativo=1":" AND u.ativo=0")+" ORDER BY u.nome,u.id LIMIT 10001");
 if(rows.length>10000)return res.status(413).json({erro:"Relatório excede 10 mil registros; refine o filtro."});
 const bytes=workbook([spec.headers,...rows.map(row=>Object.values(row))]);
 await auditar(req.usuario.id,"prontuario_exportacao_avancada",tipo+" "+status,req.ip);
 res.attachment("rodrinoxpro-"+tipo+".xlsx").type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(bytes);
}));
router.get("/:id/exportacao.pdf",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 const [u]=await q("SELECT id,nome,email,ativo,setor_id,cargo_id FROM usuarios WHERE id=?",[id]);if(!u)return res.sendStatus(404);
 const [p]=await q("SELECT dados FROM rp_prontuarios WHERE usuario_id=?",[id]);const data=typeof p?.dados==="string"?JSON.parse(p.dados):p?.dados||{};
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const clean=v=>Array.from(String(v??"—")).map(ch=>{try{font.encodeText(ch);return ch;}catch{return "?";}}).join("").replace(/[\r\n\t]/g," ");
 let page,y;const newPage=()=>{page=pdf.addPage([595,842]);page.drawRectangle({x:0,y:770,width:595,height:72,color:rgb(.06,.16,.26)});page.drawText("RODRINOXPRO | Gestão de Pessoas",{x:36,y:803,size:17,font:bold,color:rgb(1,1,1)});page.drawText("CONFIDENCIAL - Uso administrativo",{x:36,y:782,size:10,font,color:rgb(1,1,1)});y=740;};newPage();
 const line=(label,value)=>{const str=clean(label+": "+(value??"—"));let chunk="";for(const ch of str){if(font.widthOfTextAtSize(chunk+ch,11)>520){if(y<45)newPage();page.drawText(chunk,{x:36,y,size:11,font});y-=17;chunk="";}chunk+=ch;}if(y<45)newPage();page.drawText(chunk,{x:36,y,size:11,font});y-=22;};
 line("Colaborador",u.nome);line("ID",u.id);line("E-mail corporativo",u.email);line("Acesso",Number(u.ativo)===1?"Ativo":"Inativo");line("Setor ID",u.setor_id);line("Cargo ID",u.cargo_id);
 if(req.query.contato==="1"){for(const [k,label] of Object.entries({nome_social:"Nome social",celular:"Celular",email_pessoal:"E-mail pessoal",cep:"CEP",logradouro:"Logradouro",numero:"Número",complemento:"Complemento",bairro:"Bairro",cidade:"Cidade",uf:"UF"}))line(label,data[k]);}
 line("Emitido em",new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}));const bytes=Buffer.from(await pdf.save());await auditar(req.usuario.id,"prontuario_exportacao_pdf",id,req.ip);res.attachment("rodrinoxpro-prontuario-"+id+".pdf").type("application/pdf").send(bytes);
}));
let admissionSchema;
function initAdmissions(){return admissionSchema??=q("CREATE TABLE IF NOT EXISTS rp_admissoes_digitais (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,nome VARCHAR(150) NOT NULL,email VARCHAR(254) NOT NULL,telefone VARCHAR(30) NOT NULL,setor VARCHAR(100) NOT NULL,cargo VARCHAR(100) NOT NULL,estado VARCHAR(30) NOT NULL DEFAULT 'pre_cadastro',revisao INT UNSIGNED NOT NULL DEFAULT 1,autor_id INT NOT NULL,criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,INDEX(estado,id))").catch(e=>{admissionSchema=null;throw e;});}
let inviteSchema;
function initInvites(){return inviteSchema??=q("CREATE TABLE IF NOT EXISTS rp_admissao_convites (admissao_id BIGINT UNSIGNED PRIMARY KEY,token_hash CHAR(64) NOT NULL UNIQUE,expira_em DATETIME NOT NULL,revogado_em DATETIME NULL,usado_em DATETIME NULL,autor_id INT NOT NULL)").catch(e=>{inviteSchema=null;throw e;});}
router.post("/admissoes/:id/convite",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 await initAdmissions();await initInvites();
 const token=crypto.randomBytes(32).toString("base64url"),hash=crypto.createHash("sha256").update(token).digest("hex");
 const result=await transaction(async run=>{const [row]=await run("SELECT estado FROM rp_admissoes_digitais WHERE id=? FOR UPDATE",[id]);if(!row)return 404;if(row.estado==="em_validacao"){
 if(process.env.RP_ADMISSAO_DOCUMENTOS!=="true")return 503;
 const tables=await run("SELECT COUNT(*) total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('rp_admissao_documentos','rp_admissao_documento_analises')");if(Number(tables[0].total)!==2)return 409;
 const pending=await run("SELECT d.id FROM rp_admissao_documentos d JOIN rp_admissao_documento_analises a ON a.id=(SELECT MAX(x.id) FROM rp_admissao_documento_analises x WHERE x.documento_id=d.id) WHERE d.admissao_id=? AND a.status='correcao' LIMIT 1",[id]);if(!pending.length)return 409;
 await run("UPDATE rp_admissoes_digitais SET estado='em_documentacao',revisao=revisao+1 WHERE id=?",[id]);await auditar(req.usuario.id,"admissao_reaberta_correcao",id,req.ip,run);
 }else if(!["pre_cadastro","em_documentacao"].includes(row.estado))return 409;
 await run("INSERT INTO rp_admissao_convites(admissao_id,token_hash,expira_em,autor_id) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 72 HOUR),?) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expira_em=VALUES(expira_em),autor_id=VALUES(autor_id),revogado_em=NULL,usado_em=NULL",[id,hash,req.usuario.id]);await auditar(req.usuario.id,"admissao_convite_gerado",id,req.ip,run);return 200;});
 if(result!==200)return res.sendStatus(result);res.json({token,validade_horas:72});
}));
router.delete("/admissoes/:id/convite",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);await initInvites();
 await transaction(async run=>{await run("UPDATE rp_admissao_convites SET revogado_em=NOW() WHERE admissao_id=? AND revogado_em IS NULL",[id]);await auditar(req.usuario.id,"admissao_convite_revogado",id,req.ip,run);});res.json({ok:true});
}));
router.get("/admissoes/:id/cadastro",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 await initAdmissions();
 const [a]=await q("SELECT id,nome,email,telefone,setor,cargo,estado,revisao FROM rp_admissoes_digitais WHERE id=?",[id]);if(!a)return res.sendStatus(404);
 const tables=await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_admissao_cadastros'");
 const rows=tables.length?await q("SELECT dados,enviado_em FROM rp_admissao_cadastros WHERE admissao_id=?",[id]):[];
 const row=rows[0];await auditar(req.usuario.id,"admissao_cadastro_visualizado",id,req.ip);
 res.json({admissao:a,cadastro:row?{dados:typeof row.dados==="string"?JSON.parse(row.dados):row.dados,enviado_em:row.enviado_em}:null});
}));
let admissionReviewSchema;
function initAdmissionReviews(){return admissionReviewSchema??=q("CREATE TABLE IF NOT EXISTS rp_admissao_documento_analises (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,documento_id BIGINT UNSIGNED NOT NULL,status VARCHAR(20) NOT NULL,justificativa VARCHAR(500) NOT NULL,autor_id INT NOT NULL,criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,INDEX(documento_id,id))").catch(e=>{admissionReviewSchema=null;throw e;});}
const admissionDocsEnabled=(req,res,next)=>process.env.RP_ADMISSAO_DOCUMENTOS==="true"?next():res.sendStatus(503);
const admissionDocsExist=async()=> (await q("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_admissao_documentos'")).length>0;
router.get("/admissoes/:id/documentos",admin,admissionDocsEnabled,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);await initAdmissions();if(!(await q("SELECT id FROM rp_admissoes_digitais WHERE id=?",[id])).length)return res.sendStatus(404);
 if(!await admissionDocsExist())return res.json({documentos:[]});await initAdmissionReviews();
 const rows=await q("SELECT d.id,d.categoria,d.mime,d.criado_em,COALESCE(a.status,'pendente') status,a.justificativa,a.id revisao FROM rp_admissao_documentos d LEFT JOIN rp_admissao_documento_analises a ON a.id=(SELECT MAX(x.id) FROM rp_admissao_documento_analises x WHERE x.documento_id=d.id) WHERE d.admissao_id=? ORDER BY d.id",[id]);await auditar(req.usuario.id,"admissao_documentos_listados",id,req.ip);res.json({documentos:rows});
}));
router.get("/admissoes/:id/documentos/:doc",admin,admissionDocsEnabled,wrap(async(req,res)=>{
 const {id,doc}=req.params;if(![id,doc].every(x=>/^[1-9]\d*$/.test(x)))return res.sendStatus(400);if(!await admissionDocsExist())return res.sendStatus(404);
 const [row]=await q("SELECT drive_id FROM rp_admissao_documentos WHERE id=? AND admissao_id=?",[doc,id]);if(!row)return res.sendStatus(404);if(!await driveFileIsOwnerOnly(row.drive_id))return res.sendStatus(403);
 await auditar(req.usuario.id,"admissao_documento_baixado",id+" "+doc,req.ip);res.set("Content-Disposition",'attachment; filename="documento-admissional-'+doc+'"');res.set("X-Content-Type-Options","nosniff");await streamDriveFile(row.drive_id,res);
}));
router.post("/admissoes/:id/documentos/:doc/analise",admin,admissionDocsEnabled,wrap(async(req,res)=>{
 const {id,doc}=req.params,{status,justificativa="",revisao=null}=req.body||{};if(![id,doc].every(x=>/^[1-9]\d*$/.test(x))||!["aprovado","correcao"].includes(status)||typeof justificativa!=="string"||justificativa.length>500||(status==="correcao"&&!justificativa.trim()))return res.sendStatus(400);
 if(!await admissionDocsExist())return res.sendStatus(404);await initAdmissionReviews();await initAdmissions();
 const result=await transaction(async run=>{const [a]=await run("SELECT estado FROM rp_admissoes_digitais WHERE id=? FOR UPDATE",[id]);if(!a)return 404;if(a.estado!=="em_validacao")return 409;const [d]=await run("SELECT id FROM rp_admissao_documentos WHERE id=? AND admissao_id=? FOR UPDATE",[doc,id]);if(!d)return 404;const [last]=await run("SELECT id FROM rp_admissao_documento_analises WHERE documento_id=? ORDER BY id DESC LIMIT 1",[doc]);if(String(last?.id??"")!==String(revisao??""))return 409;await run("INSERT INTO rp_admissao_documento_analises(documento_id,status,justificativa,autor_id) VALUES(?,?,?,?)",[doc,status,justificativa.trim(),req.usuario.id]);await auditar(req.usuario.id,"admissao_documento_analisado",id+" "+doc+" "+status,req.ip,run);return 200;});if(result!==200)return res.sendStatus(result);res.json({ok:true});
}));
router.get("/admissoes",admin,wrap(async(req,res)=>{
 await initAdmissions();const page=Number(req.query.pagina||1);if(!Number.isInteger(page)||page<1||page>10000)return res.sendStatus(400);
 const rows=await q("SELECT id,nome,email,telefone,setor,cargo,estado,revisao,criado_em,atualizado_em FROM rp_admissoes_digitais ORDER BY id DESC LIMIT 51 OFFSET "+((page-1)*50));
 await auditar(req.usuario.id,"admissoes_listadas",String(page),req.ip);res.json({registros:rows.slice(0,50),mais:rows.length>50,pagina:page});
}));
router.post("/admissoes",admin,wrap(async(req,res)=>{
 const b=req.body||{},limits={nome:150,email:254,telefone:30,setor:100,cargo:100};
 if(Object.entries(limits).some(([k,n])=>typeof b[k]!=="string"||!b[k].trim()||b[k].trim().length>n)||!/^\S+@\S+\.\S+$/.test(b.email.trim()))return res.status(400).json({erro:"Confira os dados do pré-cadastro."});
 await initAdmissions();const id=await transaction(async run=>{const result=await run("INSERT INTO rp_admissoes_digitais(nome,email,telefone,setor,cargo,autor_id) VALUES(?,?,?,?,?,?)",[...Object.keys(limits).map(k=>b[k].trim()),req.usuario.id]);await auditar(req.usuario.id,"admissao_pre_cadastrada",String(result.insertId),req.ip,run);return result.insertId;});res.status(201).json({id});
}));
router.put("/admissoes/:id/estado",admin,wrap(async(req,res)=>{
 const id=req.params.id,{estado,revisao}=req.body||{};if(!/^[1-9]\d*$/.test(id)||!Number.isInteger(revisao)||revisao<1)return res.sendStatus(400);
 const transitions={pre_cadastro:["em_documentacao","cancelado"],em_documentacao:["em_validacao","cancelado"],em_validacao:["em_documentacao","documentacao_validada","cancelado"],documentacao_validada:["em_validacao","cancelado"]};
 await initAdmissions();const result=await transaction(async run=>{const [row]=await run("SELECT estado,revisao FROM rp_admissoes_digitais WHERE id=? FOR UPDATE",[id]);if(!row)return 404;if(Number(row.revisao)!==revisao||!transitions[row.estado]?.includes(estado))return 409;if(estado==="documentacao_validada"){const tables=await run("SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rp_admissao_cadastros'");if(!tables.length)return 409;const submitted=await run("SELECT admissao_id FROM rp_admissao_cadastros WHERE admissao_id=?",[id]);if(!submitted.length)return 409;}await run("UPDATE rp_admissoes_digitais SET estado=?,revisao=revisao+1 WHERE id=?",[estado,id]);await auditar(req.usuario.id,"admissao_estado",id+" "+row.estado+" -> "+estado,req.ip,run);return 200;});if(result!==200)return res.sendStatus(result);res.json({ok:true});
}));
router.get("/:id",wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id))return res.sendStatus(400);
 const [u]=await q("SELECT id,nome,email,ativo,setor_id,cargo_id FROM usuarios WHERE id=?",[req.params.id]);if(!u)return res.sendStatus(404);
 const [p]=await q("SELECT dados,revisao,atualizado_em FROM rp_prontuarios WHERE usuario_id=?",[u.id]);
 await auditar(req.usuario.id,"prontuario_visualizado",String(u.id),req.ip);
 res.json({usuario:u,dados:p?.dados||{},revisao:p?.revisao||0,atualizado_em:p?.atualizado_em||null});
}));
router.put("/:id",edit,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id))return res.sendStatus(400);
 const b=req.body?.dados,rev=req.body?.revisao;
 if(!b||typeof b!=="object"||Array.isArray(b)||!Number.isSafeInteger(rev)||rev<0)return res.sendStatus(400);
 const dados={};for(const [k,v] of Object.entries(b)){if(!Object.hasOwn(fields,k)||typeof v!=="string"||v.length>fields[k])return res.sendStatus(400);dados[k]=v.trim();}
 const result=await transaction(async run=>{
 const [u]=await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[req.params.id]);if(!u)return 404;
 const [p]=await run("SELECT revisao FROM rp_prontuarios WHERE usuario_id=? FOR UPDATE",[u.id]);if(Number(p?.revisao||0)!==rev)return 409;
 await run("INSERT INTO rp_prontuarios(usuario_id,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados),revisao=revisao+1",[u.id,JSON.stringify(dados)]);
 await auditar(req.usuario.id,"prontuario_atualizado",String(u.id),req.ip,run);return 200;
 });if(result!==200)return res.sendStatus(result);res.json({ok:true,revisao:rev+1});
}));
// Documentos privados: habilitação somente após validação das rotas gerais de Drive.
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:1,fields:4,parts:5,fieldSize:1024}});
const validDocument=async f=>!!f&&["application/pdf","image/jpeg","image/png"].includes(f.mimetype)&&(await fileTypeFromBuffer(f.buffer).catch(()=>null))?.mime===f.mimetype;
const categorias=new Set(["Pessoais","Admissionais","Trabalhistas","Profissionais","Complementares"]);
let docSchema;
function initDocs(){return docSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_documentos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, categoria VARCHAR(50) NOT NULL, nome VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, drive_id VARCHAR(200) NOT NULL UNIQUE, validade DATE NULL, criado_por INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(usuario_id))").catch(e=>{docSchema=null;throw e;});}
const docsEnabled=(req,res,next)=>process.env.RP_PRONTUARIO_DOCUMENTOS==="true"?next():res.status(503).json({erro:"Documentos aguardando homologação"});
router.get("/:id/documentos",docsEnabled,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id))return res.sendStatus(400);
 await initDocs();
 await auditar(req.usuario.id,"prontuario_documentos_listados",req.params.id,req.ip);
 await initDocEvents();
 res.json(await q("SELECT d.id,d.categoria,d.nome,d.mime,d.validade,d.criado_em, COALESCE((SELECT e.acao='arquivado' FROM rp_prontuario_documento_eventos e WHERE e.documento_id=d.id ORDER BY e.id DESC LIMIT 1),0) AS arquivado, CASE WHEN d.validade IS NULL THEN 'sem_validade' WHEN d.validade<CURDATE() THEN 'vencido' WHEN d.validade<=DATE_ADD(CURDATE(),INTERVAL 30 DAY) THEN 'a_vencer' ELSE 'vigente' END AS status_validade FROM rp_prontuario_documentos d WHERE d.usuario_id=? ORDER BY d.id DESC",[req.params.id]));
}));
router.post("/:id/documentos",docsEnabled,edit,upload.single("arquivo"),wrap(async(req,res)=>{
 const id=req.params.id,categoria=req.body?.categoria,validade=req.body?.validade||null,f=req.file;
 if(!/^[1-9]\d*$/.test(id)||!categorias.has(categoria)||!await validDocument(f)|| (validade&&!validDate(validade)))return res.sendStatus(400);
 const [u]=await q("SELECT id FROM usuarios WHERE id=?",[id]);if(!u)return res.sendStatus(404);
 await initDocs();
 const nome=String(f.originalname).replace(/[\x00-\x1f\x7f]/g,"").slice(0,200);
 const drive=await uploadDriveFile({category:"RH - Prontuarios Privados",name:nome,mime:f.mimetype,buffer:f.buffer,ownerOnly:true});
 try{
 if(!await driveFileIsOwnerOnly(drive))throw Error("Arquivo não privado");
 await transaction(async run=>{
 await run("INSERT INTO rp_prontuario_documentos(usuario_id,categoria,nome,mime,drive_id,validade,criado_por) VALUES(?,?,?,?,?,?,?)",[id,categoria,nome,f.mimetype,drive,validade,req.usuario.id]);
 await auditar(req.usuario.id,"prontuario_documento_adicionado",id,req.ip,run);
 });
 }catch(e){await deleteDriveFile(drive).catch(()=>{});throw e;}
 res.status(201).json({ok:true});
}));
router.get("/:id/documentos/:doc",docsEnabled,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id)||!/^[1-9]\d*$/.test(req.params.doc))return res.sendStatus(400);
 await initDocs();
 const [d]=await q("SELECT nome,drive_id FROM rp_prontuario_documentos WHERE usuario_id=? AND id=?",[req.params.id,req.params.doc]);if(!d)return res.sendStatus(404);
 if(!await driveFileIsOwnerOnly(d.drive_id))return res.sendStatus(403);
 await auditar(req.usuario.id,"prontuario_documento_baixado",String(req.params.doc),req.ip);
 res.set("Content-Type","application/octet-stream");res.set("X-Content-Type-Options","nosniff");res.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(d.nome));
 await streamDriveFile(d.drive_id,res);
}));
// Arquivamento lógico preserva o documento e sua trilha de auditoria.
let docEventsSchema;
function initDocEvents(){return docEventsSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_documento_eventos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, documento_id BIGINT UNSIGNED NOT NULL, ator_id INT NOT NULL, acao VARCHAR(30) NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(documento_id,id))").catch(e=>{docEventsSchema=null;throw e;});}
router.put("/:id/documentos/:doc/arquivo",docsEnabled,edit,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id)||!/^[1-9]\d*$/.test(req.params.doc)||typeof req.body?.arquivado!=="boolean")return res.sendStatus(400);
 await initDocs();await initDocEvents();
 const result=await transaction(async run=>{
 const [d]=await run("SELECT id FROM rp_prontuario_documentos WHERE usuario_id=? AND id=? FOR UPDATE",[req.params.id,req.params.doc]);if(!d)return false;
 const acao=req.body.arquivado?"arquivado":"restaurado";
 await run("INSERT INTO rp_prontuario_documento_eventos(documento_id,ator_id,acao) VALUES(?,?,?)",[d.id,req.usuario.id,acao]);
 await auditar(req.usuario.id,"prontuario_documento_"+acao,String(d.id),req.ip,run);return true;
 });if(!result)return res.sendStatus(404);res.json({ok:true});
}));
router.get("/:id/documentos/:doc/historico",docsEnabled,wrap(async(req,res)=>{
 if(!/^[1-9]\d*$/.test(req.params.id)||!/^[1-9]\d*$/.test(req.params.doc))return res.sendStatus(400);
 await initDocs();await initDocEvents();
 const [d]=await q("SELECT id,criado_por,criado_em FROM rp_prontuario_documentos WHERE usuario_id=? AND id=?",[req.params.id,req.params.doc]);if(!d)return res.sendStatus(404);
 const eventos=await q("SELECT ator_id,acao,criado_em FROM rp_prontuario_documento_eventos WHERE documento_id=? ORDER BY id DESC",[d.id]);
 await auditar(req.usuario.id,"prontuario_documento_historico",String(d.id),req.ip);
 res.json({eventos:[...eventos,{ator_id:d.criado_por,acao:"criado",criado_em:d.criado_em}]});
}));
let versionsSchema;
function initVersions(){return versionsSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_documento_versoes (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, documento_id BIGINT UNSIGNED NOT NULL, nome VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, drive_id VARCHAR(200) NOT NULL UNIQUE, validade DATE NULL, substituido_por INT NOT NULL, substituido_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(documento_id,id))").catch(e=>{versionsSchema=null;throw e;});}
router.post("/:id/documentos/:doc/versoes",docsEnabled,edit,upload.single("arquivo"),wrap(async(req,res)=>{
 const {id,doc}=req.params,f=req.file,validade=req.body?.validade||null;
 if(!/^[1-9]\d*$/.test(id)||!/^[1-9]\d*$/.test(doc)||!await validDocument(f)||(validade&&!validDate(validade)))return res.sendStatus(400);
 await initDocs();await initVersions();await initDocEvents();
 const [existing]=await q("SELECT id FROM rp_prontuario_documentos WHERE usuario_id=? AND id=?",[id,doc]);if(!existing)return res.sendStatus(404);
 const nome=String(f.originalname).replace(/[\x00-\x1f\x7f]/g,"").slice(0,200);
 const drive=await uploadDriveFile({category:"RH - Prontuarios Privados",name:nome,mime:f.mimetype,buffer:f.buffer,ownerOnly:true});
 try{
 if(!await driveFileIsOwnerOnly(drive))throw Error("Arquivo não privado");
 await transaction(async run=>{
 const [d]=await run("SELECT * FROM rp_prontuario_documentos WHERE usuario_id=? AND id=? FOR UPDATE",[id,doc]);if(!d)throw Error("Documento indisponível");
 await run("INSERT INTO rp_prontuario_documento_versoes(documento_id,nome,mime,drive_id,validade,substituido_por) VALUES(?,?,?,?,?,?)",[d.id,d.nome,d.mime,d.drive_id,d.validade,req.usuario.id]);
 await run("UPDATE rp_prontuario_documentos SET nome=?,mime=?,drive_id=?,validade=? WHERE id=?",[nome,f.mimetype,drive,validade,d.id]);
 await run("INSERT INTO rp_prontuario_documento_eventos(documento_id,ator_id,acao) VALUES(?,?,?)",[d.id,req.usuario.id,"substituido"]);
 await auditar(req.usuario.id,"prontuario_documento_substituido",String(d.id),req.ip,run);
 });
 }catch(e){/* Preserve uploaded private file on ambiguous commit outcome for reconciliation. */throw e;}
 res.status(201).json({ok:true});
}));
router.get("/:id/documentos/:doc/versoes",docsEnabled,wrap(async(req,res)=>{
 const {id,doc}=req.params;if(!/^[1-9]\d*$/.test(id)||!/^[1-9]\d*$/.test(doc))return res.sendStatus(400);
 await initDocs();await initVersions();
 await auditar(req.usuario.id,"prontuario_versoes_listadas",doc,req.ip);
 res.json(await q("SELECT v.id,v.nome,v.mime,v.validade,v.substituido_por,v.substituido_em FROM rp_prontuario_documento_versoes v JOIN rp_prontuario_documentos d ON d.id=v.documento_id WHERE d.usuario_id=? AND d.id=? ORDER BY v.id DESC",[id,doc]));
}));
router.get("/:id/documentos/:doc/versoes/:versao",docsEnabled,wrap(async(req,res)=>{
 const {id,doc,versao}=req.params;if(![id,doc,versao].every(x=>/^[1-9]\d*$/.test(x)))return res.sendStatus(400);
 await initDocs();await initVersions();
 const [v]=await q("SELECT v.nome,v.drive_id FROM rp_prontuario_documento_versoes v JOIN rp_prontuario_documentos d ON d.id=v.documento_id WHERE d.usuario_id=? AND d.id=? AND v.id=?",[id,doc,versao]);if(!v)return res.sendStatus(404);
 if(!await driveFileIsOwnerOnly(v.drive_id))return res.sendStatus(403);
 await auditar(req.usuario.id,"prontuario_versao_baixada",versao,req.ip);
 res.set("Content-Type","application/octet-stream");res.set("X-Content-Type-Options","nosniff");res.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(v.nome));
 await streamDriveFile(v.drive_id,res);
}));
// Histórico trabalhista administrativo; não altera folha, ERP ou benefícios externos.
let laborSchema;
function initLabor(){return laborSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_trabalhista (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, tipo VARCHAR(24) NOT NULL, inicio DATE NOT NULL, fim DATE NULL, valor DECIMAL(14,2) NULL, descricao VARCHAR(300) NOT NULL, autor_id INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(usuario_id,tipo,inicio))").catch(e=>{laborSchema=null;throw e;});}
const laborTypes=new Set(["salario","beneficio","ferias","afastamento","cargo","admissao","desligamento"]);
const validDate=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
router.get("/:id/trabalhista",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initLabor();await auditar(req.usuario.id,"prontuario_trabalhista_visualizado",id,req.ip);
 res.json(await q("SELECT id,tipo,inicio,fim,valor,descricao,criado_em FROM rp_prontuario_trabalhista WHERE usuario_id=? ORDER BY inicio DESC,id DESC",[id]));
}));
router.post("/:id/trabalhista",admin,edit,wrap(async(req,res)=>{
 const id=req.params.id,{tipo,inicio,fim=null,valor=null,descricao}=req.body||{};
 if(!/^[1-9]\d*$/.test(id)||!laborTypes.has(tipo)||!validDate(inicio)||(fim!==null&&(!validDate(fim)||fim<inicio))||typeof descricao!=="string"||!descricao.trim()||descricao.length>300)return res.sendStatus(400);
 if(valor!==null&&(!["salario","beneficio"].includes(tipo)||typeof valor!=="string"||!/^\d{1,12}(\.\d{1,2})?$/.test(valor)))return res.sendStatus(400);
 if(tipo==="salario"&&(valor===null||Number(valor)<=0))return res.sendStatus(400);
 await initLabor();const ok=await transaction(async run=>{
 if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;
 await run("INSERT INTO rp_prontuario_trabalhista(usuario_id,tipo,inicio,fim,valor,descricao,autor_id) VALUES(?,?,?,?,?,?,?)",[id,tipo,inicio,fim,valor,descricao.trim(),req.usuario.id]);
 await auditar(req.usuario.id,"prontuario_trabalhista_registrado",id+":"+tipo,req.ip,run);return true;
 });if(!ok)return res.sendStatus(404);res.status(201).json({ok:true});
}));
const checklistItems={admissao:["Documentos pessoais","Validação cadastral","ASO admissional","Contrato e assinaturas","Salário e benefícios","Cadastro de setor e cargo","E-mail e ramal","Uniformes e EPIs","Treinamento de integração"],desligamento:["Documentação rescisória","ASO demissional quando aplicável","Devolução de equipamentos","Conferência de benefícios","Revisão de acessos","Entrega de documentos","Arquivamento do prontuário"]};
let checklistSchema;
function initChecklist(){return checklistSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_checklist (usuario_id INT NOT NULL, processo VARCHAR(20) NOT NULL, ciclo INT UNSIGNED NOT NULL, item INT UNSIGNED NOT NULL, concluido BOOLEAN NOT NULL, ator_id INT NOT NULL, atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY(usuario_id,processo,ciclo,item))").catch(e=>{checklistSchema=null;throw e;});}
router.get("/:id/checklist/:processo/:ciclo",admin,wrap(async(req,res)=>{
 const {id,processo,ciclo}=req.params;if(!/^[1-9]\d*$/.test(id)||!Object.hasOwn(checklistItems,processo)||!/^[1-9]\d{0,8}$/.test(ciclo))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initChecklist();const rows=await q("SELECT item,concluido,ator_id,atualizado_em FROM rp_prontuario_checklist WHERE usuario_id=? AND processo=? AND ciclo=?",[id,processo,ciclo]);
 await auditar(req.usuario.id,"prontuario_checklist_visualizado",id+":"+processo+":"+ciclo,req.ip);
 res.json(checklistItems[processo].map((titulo,item)=>({titulo,item,concluido:false,...rows.find(r=>Number(r.item)===item)})));
}));
router.put("/:id/checklist/:processo/:ciclo/:item",admin,edit,wrap(async(req,res)=>{
 const {id,processo,ciclo,item}=req.params;if(!/^[1-9]\d*$/.test(id)||!Object.hasOwn(checklistItems,processo)||!/^[1-9]\d{0,8}$/.test(ciclo)||!/^\d+$/.test(item)||Number(item)>=checklistItems[processo].length||typeof req.body?.concluido!=="boolean")return res.sendStatus(400);
 await initChecklist();const ok=await transaction(async run=>{
 if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;
 await run("INSERT INTO rp_prontuario_checklist(usuario_id,processo,ciclo,item,concluido,ator_id) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE concluido=VALUES(concluido),ator_id=VALUES(ator_id),atualizado_em=CURRENT_TIMESTAMP",[id,processo,ciclo,item,req.body.concluido,req.usuario.id]);
 await auditar(req.usuario.id,"prontuario_checklist_atualizado",[id,processo,ciclo,item,req.body.concluido].join(":"),req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.json({ok:true});
}));
let protectedSchema;
function initProtected(){return protectedSchema??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_prontuario_banco (usuario_id INT PRIMARY KEY, envelope TEXT NOT NULL, atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
 await q("CREATE TABLE IF NOT EXISTS rp_prontuario_aso (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, tipo VARCHAR(30) NOT NULL, realizado DATE NOT NULL, vencimento DATE NULL, autor_id INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(usuario_id,vencimento))");
})().catch(e=>{protectedSchema=null;throw e;});}
function bankKey(){const s=process.env.RP_PRONTUARIO_BANK_KEY||"";return /^[a-fA-F0-9]{64}$/.test(s)?Buffer.from(s,"hex"):null;}
router.get("/:id/banco",admin,wrap(async(req,res)=>{
 const id=req.params.id,key=bankKey();if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);if(!key)return res.status(503).json({erro:"Criptografia bancária não configurada"});
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initProtected();const [r]=await q("SELECT envelope FROM rp_prontuario_banco WHERE usuario_id=?",[id]);await auditar(req.usuario.id,"prontuario_banco_visualizado",id,req.ip);
 if(!r)return res.json({dados:{}});const e=JSON.parse(r.envelope),d=crypto.createDecipheriv("aes-256-gcm",key,Buffer.from(e.iv,"hex"));d.setAAD(Buffer.from("rp-banco:"+id));d.setAuthTag(Buffer.from(e.tag,"hex"));res.json({dados:JSON.parse(Buffer.concat([d.update(Buffer.from(e.data,"hex")),d.final()]).toString("utf8"))});
}));
router.put("/:id/banco",admin,edit,wrap(async(req,res)=>{
 const id=req.params.id,key=bankKey();if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);if(!key)return res.sendStatus(503);
 const b=req.body?.dados,limits={banco:100,agencia:20,conta:30,tipo:30,pix:150};if(!b||typeof b!=="object"||Array.isArray(b)||Object.entries(b).some(([k,v])=>!Object.hasOwn(limits,k)||typeof v!=="string"||v.length>limits[k]))return res.sendStatus(400);
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from("rp-banco:"+id));const data=Buffer.concat([cipher.update(JSON.stringify(b),"utf8"),cipher.final()]);const envelope=JSON.stringify({iv:iv.toString("hex"),tag:cipher.getAuthTag().toString("hex"),data:data.toString("hex")});
 await initProtected();const ok=await transaction(async run=>{if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;await run("INSERT INTO rp_prontuario_banco(usuario_id,envelope) VALUES(?,?) ON DUPLICATE KEY UPDATE envelope=VALUES(envelope)",[id,envelope]);await auditar(req.usuario.id,"prontuario_banco_atualizado",id,req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.json({ok:true});
}));
router.get("/:id/aso",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initProtected();await auditar(req.usuario.id,"prontuario_aso_visualizado",id,req.ip);res.json(await q("SELECT id,tipo,realizado,vencimento,CASE WHEN vencimento IS NULL THEN 'sem_validade' WHEN vencimento<CURDATE() THEN 'vencido' WHEN vencimento<=DATE_ADD(CURDATE(),INTERVAL 30 DAY) THEN 'a_vencer' ELSE 'vigente' END status FROM rp_prontuario_aso WHERE usuario_id=? ORDER BY realizado DESC,id DESC",[id]));
}));
router.post("/:id/aso",admin,edit,wrap(async(req,res)=>{
 const id=req.params.id,{tipo,realizado,vencimento=null}=req.body||{};if(!/^[1-9]\d*$/.test(id)||!["Admissional","Periódico","Retorno ao trabalho","Mudança de riscos","Demissional"].includes(tipo)||!validDate(realizado)||(vencimento!==null&&(!validDate(vencimento)||vencimento<realizado)))return res.sendStatus(400);
 await initProtected();const ok=await transaction(async run=>{if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;await run("INSERT INTO rp_prontuario_aso(usuario_id,tipo,realizado,vencimento,autor_id) VALUES(?,?,?,?,?)",[id,tipo,realizado,vencimento,req.usuario.id]);await auditar(req.usuario.id,"prontuario_aso_registrado",id,req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.status(201).json({ok:true});
}));
let developmentSchema;
function initDevelopment(){return developmentSchema??=q("CREATE TABLE IF NOT EXISTS rp_prontuario_desenvolvimento (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, tipo VARCHAR(20) NOT NULL, titulo VARCHAR(150) NOT NULL, descricao VARCHAR(2000) NOT NULL, nota TINYINT UNSIGNED NULL, prazo DATE NULL, progresso TINYINT UNSIGNED NOT NULL DEFAULT 0, autor_id INT NOT NULL, criado_em DATETIME DEFAULT CURRENT_TIMESTAMP, atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, INDEX(usuario_id,tipo))").catch(e=>{developmentSchema=null;throw e;});}
router.get("/:id/desenvolvimento",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 await initDevelopment();await auditar(req.usuario.id,"prontuario_desenvolvimento_visualizado",id,req.ip);res.json(await q("SELECT id,tipo,titulo,descricao,nota,prazo,progresso,criado_em,atualizado_em FROM rp_prontuario_desenvolvimento WHERE usuario_id=? ORDER BY id DESC",[id]));
}));
router.post("/:id/desenvolvimento",admin,edit,wrap(async(req,res)=>{
 const id=req.params.id,{tipo,titulo,descricao,nota=null,prazo=null}=req.body||{};
 if(!/^[1-9]\d*$/.test(id)||!["avaliacao","feedback","competencia","meta","pdi"].includes(tipo)||typeof titulo!=="string"||!titulo.trim()||titulo.length>150||typeof descricao!=="string"||!descricao.trim()||descricao.length>2000||(nota!==null&&(!["avaliacao","competencia"].includes(tipo)||!Number.isInteger(nota)||nota<1||nota>5))||(prazo!==null&&(!["meta","pdi"].includes(tipo)||!validDate(prazo))))return res.sendStatus(400);
 await initDevelopment();const ok=await transaction(async run=>{if(!(await run("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id])).length)return false;await run("INSERT INTO rp_prontuario_desenvolvimento(usuario_id,tipo,titulo,descricao,nota,prazo,autor_id) VALUES(?,?,?,?,?,?,?)",[id,tipo,titulo.trim(),descricao.trim(),nota,prazo,req.usuario.id]);await auditar(req.usuario.id,"prontuario_desenvolvimento_registrado",id+":"+tipo,req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.status(201).json({ok:true});
}));
router.put("/:id/desenvolvimento/:registro/progresso",admin,edit,wrap(async(req,res)=>{
 const {id,registro}=req.params,p=req.body?.progresso;if(![id,registro].every(x=>/^[1-9]\d*$/.test(x))||!Number.isInteger(p)||p<0||p>100)return res.sendStatus(400);
 await initDevelopment();const ok=await transaction(async run=>{const [r]=await run("SELECT progresso FROM rp_prontuario_desenvolvimento WHERE usuario_id=? AND id=? AND tipo IN ('meta','pdi') FOR UPDATE",[id,registro]);if(!r)return false;await run("UPDATE rp_prontuario_desenvolvimento SET progresso=? WHERE usuario_id=? AND id=?",[p,id,registro]);await auditar(req.usuario.id,"prontuario_desenvolvimento_progresso",[id,registro,r.progresso,p].join(":"),req.ip,run);return true;});if(!ok)return res.sendStatus(404);res.json({ok:true});
}));
// Timeline uses metadata only; never includes bank data, medical details or salary amounts.
router.get("/:id/linha-do-tempo",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 const page=Number(req.query.pagina||1);if(!Number.isSafeInteger(page)||page<1||page>10000)return res.sendStatus(400);
 const sources=[
 ["cadastro",["rp_prontuarios"],"SELECT usuario_id id, atualizado_em data, 'Cadastro atualizado' titulo FROM rp_prontuarios WHERE usuario_id=?"],
 ["documentos",["rp_prontuario_documentos"],"SELECT id,criado_em data,'Documento cadastrado' titulo FROM rp_prontuario_documentos WHERE usuario_id=?"],
 ["contratos",["contratos"],"SELECT id,criado_em data,'Contrato vinculado' titulo FROM contratos WHERE colaborador_id=?"],
 ["rh",["rp_rh_pedidos"],"SELECT id,criado_em data,'Solicitação de RH registrada' titulo FROM rp_rh_pedidos WHERE usuario_id=? AND excluido_em IS NULL"],
 ["sst",["sst_documentos","sst_assinaturas"],"SELECT d.id,d.criado_em data,CASE WHEN d.categoria='Entrega de EPI' THEN 'Entrega de EPI registrada' ELSE 'Documento SST vinculado' END titulo FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=?"],
 ["epi",["sst_epi_registros"],"SELECT id,COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(prova,'$.instante')),'null'),entrega) data,CONCAT('Ficha de EPI: ',estado) titulo FROM sst_epi_registros WHERE usuario_id=? AND estado NOT IN ('excluido','rascunho')"],
 ["ponto",["rp_rh_folhas_assinatura"],"SELECT id,COALESCE(assinado_em,criado_em) data,CASE WHEN assinado_em IS NULL THEN 'Folha de ponto enviada' ELSE 'Folha de ponto assinada' END titulo FROM rp_rh_folhas_assinatura WHERE usuario_id=?"],
 ["treinamentos",["sst_treinamentos","sst_treinamento_convites"],"SELECT t.id,t.inicio data,'Treinamento programado' titulo FROM sst_treinamentos t JOIN sst_treinamento_convites c ON c.treinamento_id=t.id WHERE c.usuario_id=? AND t.excluido_em IS NULL"],
 ["cursos",["academy_matriculas"],"SELECT curso_id id,criado_em data,'Matrícula em curso' titulo FROM academy_matriculas WHERE usuario_id=?"],
 ["trabalhista",["rp_prontuario_trabalhista"],"SELECT id,inicio data,CONCAT('Registro trabalhista: ',tipo) titulo FROM rp_prontuario_trabalhista WHERE usuario_id=?"],
 ["checklists",["rp_prontuario_checklist"],"SELECT item id,atualizado_em data,CONCAT('Checklist ',processo,' — ciclo ',ciclo,' — item ',item+1) titulo FROM rp_prontuario_checklist WHERE usuario_id=?"],
 ["desenvolvimento",["rp_prontuario_desenvolvimento"],"SELECT id,criado_em data,CONCAT('Desenvolvimento: ',tipo) titulo FROM rp_prontuario_desenvolvimento WHERE usuario_id=?"]
 ];
 const available=new Set((await q("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()")).map(r=>r.nome));
 const selected=sources.filter(([key,tables])=>tables.every(t=>available.has(t))&&(!req.query.categoria||req.query.categoria===key));
 const missing=sources.filter(([key,tables])=>!tables.every(t=>available.has(t))).map(([key])=>key);
 if(req.query.categoria&&!sources.some(([key])=>key===req.query.categoria))return res.sendStatus(400);
 const sql=selected.map(([key,,query])=>"SELECT '"+key+"' categoria, e.* FROM ("+query+") e").join(" UNION ALL ");
 const rows=sql?await q("SELECT * FROM ("+sql+") eventos ORDER BY data DESC,categoria,id DESC LIMIT 51 OFFSET "+((page-1)*50),selected.map(()=>id)):[];
 await auditar(req.usuario.id,"prontuario_timeline_visualizada",id,req.ip);
 res.json({eventos:rows.slice(0,50),pagina:page,mais:rows.length>50,fontes_indisponiveis:missing});
}));
router.get("/:id/alertas",admin,wrap(async(req,res)=>{
 const id=req.params.id;if(!/^[1-9]\d*$/.test(id))return res.sendStatus(400);
 if(!(await q("SELECT id FROM usuarios WHERE id=?",[id])).length)return res.sendStatus(404);
 const days=Number(req.query.dias||30);if(![7,15,30,60,90].includes(days))return res.sendStatus(400);
 const available=new Set((await q("SELECT TABLE_NAME nome FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()")).map(r=>r.nome));
 const sources=[
 ["contratos",["contratos"],"SELECT id,vencimento prazo,'Contrato' titulo FROM contratos WHERE colaborador_id=? AND arquivado_em IS NULL"],
 ["documentos",["rp_prontuario_documentos","rp_prontuario_documento_eventos"],"SELECT d.id,d.validade prazo,'Documento cadastral' titulo FROM rp_prontuario_documentos d WHERE d.usuario_id=? AND COALESCE((SELECT e.acao='arquivado' FROM rp_prontuario_documento_eventos e WHERE e.documento_id=d.id ORDER BY e.id DESC LIMIT 1),0)=0"],
 ["aso",["rp_prontuario_aso"],"SELECT a.id,a.vencimento prazo,'ASO' titulo FROM rp_prontuario_aso a WHERE a.usuario_id=? AND NOT EXISTS (SELECT 1 FROM rp_prontuario_aso b WHERE b.usuario_id=a.usuario_id AND b.tipo=a.tipo AND (b.realizado>a.realizado OR (b.realizado=a.realizado AND b.id>a.id)))"],
 ["desenvolvimento",["rp_prontuario_desenvolvimento"],"SELECT id,prazo,CASE WHEN tipo='meta' THEN 'Meta individual' ELSE 'PDI' END titulo FROM rp_prontuario_desenvolvimento WHERE usuario_id=? AND tipo IN ('meta','pdi') AND progresso<100"]
 ];
 const alertas=[],indisponiveis=[];
 for(const [categoria,tables,sql] of sources){
 if(!tables.every(t=>available.has(t))||(categoria==="documentos"&&process.env.RP_PRONTUARIO_DOCUMENTOS!=="true")){indisponiveis.push(categoria);continue;}
 const rows=await q("SELECT e.*,DATEDIFF(e.prazo,CURDATE()) dias FROM ("+sql+") e WHERE e.prazo IS NOT NULL AND e.prazo<=DATE_ADD(CURDATE(),INTERVAL "+days+" DAY) ORDER BY e.prazo,e.id",[id]);
 for(const row of rows)alertas.push({...row,categoria,status:Number(row.dias)<0?"vencido":Number(row.dias)===0?"hoje":"a_vencer"});
 }
 if(available.has("sst_documentos")&&available.has("sst_assinaturas")&&(await q("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=\'sst_documentos\' AND COLUMN_NAME=\'arquivado_em\'")).length){
 const rows=await q("SELECT d.id,'Assinatura SST pendente' titulo FROM sst_documentos d JOIN sst_assinaturas a ON a.documento_id=d.id WHERE a.usuario_id=? AND a.assinado_em IS NULL AND d.arquivado_em IS NULL",[id]);
 for(const row of rows)alertas.push({...row,categoria:"assinaturas",status:"pendente",prazo:null,dias:null});
 }else indisponiveis.push("assinaturas");
 if(["sst_treinamentos","sst_treinamento_convites","sst_treinamento_respostas"].every(t=>available.has(t))){
 const rows=await q("SELECT t.id,'Convite de treinamento sem resposta' titulo FROM sst_treinamentos t JOIN sst_treinamento_convites c ON c.treinamento_id=t.id LEFT JOIN sst_treinamento_respostas r ON r.treinamento_id=t.id AND r.usuario_id=c.usuario_id WHERE c.usuario_id=? AND r.usuario_id IS NULL AND t.excluido_em IS NULL AND t.inicio>=NOW()",[id]);
 for(const row of rows)alertas.push({...row,categoria:"treinamentos",status:"pendente",prazo:null,dias:null});
 }else indisponiveis.push("treinamentos");
 alertas.sort((a,b)=>(a.dias??Infinity)-(b.dias??Infinity)||a.categoria.localeCompare(b.categoria));
 await auditar(req.usuario.id,"prontuario_alertas_visualizados",id,req.ip);
 res.json({alertas,indisponiveis,dias:days});
}));
export default router;
