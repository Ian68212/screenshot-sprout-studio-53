import { Router } from "express";
import { q, transaction, auditar } from "./db.js";
import { exigir } from "./auth.js";
const router=Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
let schema;
function init(){return schema??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_prontuarios (usuario_id INT NOT NULL PRIMARY KEY, dados JSON NOT NULL, revisao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
 await q("CREATE TABLE IF NOT EXISTS rp_prontuario_permissoes (usuario_id INT NOT NULL PRIMARY KEY, visualizar BOOLEAN NOT NULL DEFAULT FALSE, editar BOOLEAN NOT NULL DEFAULT FALSE)");
})().catch(e=>{schema=null;throw e;});}
router.use(exigir("painel"),wrap(async(req,res,next)=>{
 res.set("Cache-Control","private, no-store");
 await init();
 const admin=req.usuario.perfil==="admin";
 const [p]=admin?[]:await q("SELECT visualizar,editar FROM rp_prontuario_permissoes WHERE usuario_id=?",[req.usuario.id]);
 if(!admin&&!p?.visualizar)return res.sendStatus(403);
 req.prontuarioEditar=admin||!!p?.editar;next();
}));
const admin=(req,res,next)=>req.usuario.perfil==="admin"?next():res.sendStatus(403);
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
export default router;
