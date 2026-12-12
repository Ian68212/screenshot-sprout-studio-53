import {moduleLevel} from "./module-access.js";
import {aprovar,anexar,baixar,receberPdf} from "./alimentacao-financeiro.js";
import express from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import {q,transaction,auditar} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import {avancarPedido,criarFechamento} from "./alimentacao-service.js";
const router=express.Router();
const hash=t=>crypto.createHash("sha256").update(t).digest("hex");
let ready;
function init(){return ready??=(async()=>{
 await ensureAlimentacaoSchema();
 await q("CREATE TABLE IF NOT EXISTS alimentacao_credenciais (restaurante_id BIGINT PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE, expira_em DATETIME NOT NULL, FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{ready=null;throw e;});}
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(e=>{if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});next(e)});
router.use(rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false}));
router.use(wrap(async(req,res,next)=>{res.set("Cache-Control","private, no-store");await init();next();}));
router.post("/credencial/:id",wrap(async(req,res)=>{
 if(!req.usuario||req.usuario.senha_provisoria||await moduleLevel(req.usuario,"gestao-alimentacao")!=="admin")return res.sendStatus(403);
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 const token=crypto.randomBytes(32).toString("hex");
 const ok=await transaction(async run=>{
  const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[req.params.id]);if(!f)return false;
  await run("INSERT INTO alimentacao_credenciais(restaurante_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 30 DAY)) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expira_em=VALUES(expira_em)",[f.id,hash(token)]);
  await auditar(req.usuario.id,"alimentacao_credencial",String(f.id),req.ip,run);return true;
 });
 if(!ok)return res.sendStatus(404);
 res.json({token,validadeDias:30});
}));
router.post("/revogar/:id",wrap(async(req,res)=>{
 if(!req.usuario||req.usuario.senha_provisoria||await moduleLevel(req.usuario,"gestao-alimentacao")!=="admin")return res.sendStatus(403);
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 await transaction(async run=>{await run("DELETE FROM alimentacao_credenciais WHERE restaurante_id=?",[req.params.id]);await auditar(req.usuario.id,"alimentacao_revogar_acesso",req.params.id,req.ip,run);});res.json({ok:true});
}));
router.use(wrap(async(req,res,next)=>{
 const token=req.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token)return res.sendStatus(401);
 const [f]=await q("SELECT r.id,r.nome,COALESCE(v.pedidos,1) pode_pedidos,COALESCE(v.financeiro,1) pode_financeiro FROM alimentacao_credenciais c JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id LEFT JOIN alimentacao_visibilidade_fornecedor v ON v.restaurante_id=r.id WHERE c.token_hash=? AND c.expira_em>NOW() AND r.ativo=1",[hash(token)]);
 if(!f)return res.sendStatus(401);req.restaurante=f;next();
}));
export async function painelFornecedor(restaurante){
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const pedidos=restaurante.pode_pedidos?await q("SELECT p.id,u.nome colaborador,r.nome refeicao,p.status FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN usuarios u ON u.id=p.usuario_id WHERE r.restaurante_id=? AND p.dia=? AND p.status<>'cancelado' ORDER BY p.id",[restaurante.id,dia]):[];
 const fechamentos=restaurante.pode_financeiro?await q("SELECT id,inicio,fim,total,status FROM alimentacao_fechamentos WHERE restaurante_id=? ORDER BY id DESC LIMIT 100",[restaurante.id]):[];
 const [p]=await q("SELECT fechar FROM alimentacao_permissoes_fornecedor WHERE restaurante_id=?",[restaurante.id]);
 return {restaurante:restaurante.nome,dia,pedidos,fechamentos,podeFechar:Boolean(p?.fechar&&restaurante.pode_financeiro),podePedidos:Boolean(restaurante.pode_pedidos),podeFinanceiro:Boolean(restaurante.pode_financeiro)};
}
router.get("/",wrap(async(req,res)=>res.json(await painelFornecedor(req.restaurante))));

router.use("/pedidos",(req,res,next)=>req.restaurante.pode_pedidos?next():res.sendStatus(403));
router.use("/fechamentos",(req,res,next)=>req.restaurante.pode_financeiro?next():res.sendStatus(403));
router.post("/pedidos/:id/status",wrap(async(req,res)=>{
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id)||!["visualizado","producao","pronto","transporte"].includes(req.body?.status))return res.sendStatus(400);
 res.json(await avancarPedido({id:req.params.id,status:req.body.status,ator:"restaurante:"+req.restaurante.id,restauranteId:req.restaurante.id}));
}));
router.post("/fechamentos/:id/nf",receberPdf,wrap(async(req,res)=>res.json(await anexar({id:req.params.id,tipo:"nf",file:req.file,restaurante:req.restaurante.id,ip:req.ip}))));
router.get("/fechamentos/:id/:tipo",wrap(async(req,res)=>baixar({id:req.params.id,tipo:req.params.tipo,restaurante:req.restaurante.id},res)));
router.post("/fechamentos",wrap(async(req,res)=>{
 const {inicio,fim}=req.body||{};
 const valid=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!valid(inicio)||!valid(fim))return res.status(400).json({erro:"Período inválido."});
 res.status(201).json(await criarFechamento({restauranteId:req.restaurante.id,inicio,fim,fornecedor:true,ip:req.ip}));
}));
export default router;
