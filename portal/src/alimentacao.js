import {aprovar,anexar,baixar,receberPdf} from "./alimentacao-financeiro.js";
import express from "express";
import { requireModule } from "./module-access.js";
import { exigir } from "./auth.js";
import { q, auditar } from "./db.js";
import { ensureAlimentacaoSchema } from "./alimentacao-schema.js";
import { cardapioHoje, confirmarPedido, responderMimo, avancarPedido, criarFechamento } from "./alimentacao-service.js";

const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(e=>{
  if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});
  if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Registro já existente."});
  next(e);
});
const invalid=()=>{throw Object.assign(new Error("Dados inválidos."),{status:400});};
const id=v=>{if(!/^[1-9][0-9]{0,18}$/.test(String(v)))invalid();return String(v);};
const str=(v,max=180)=>{if(typeof v!=="string"||!v.trim()||v.length>max)invalid();return v.trim();};
const money=v=>{if(!/^\d{1,10}(\.\d{1,2})?$/.test(String(v)))invalid();return String(v);};
const day=v=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)invalid();return v;};
router.use(exigir("painel"),wrap(async(req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  await ensureAlimentacaoSchema();next();
}));
router.get("/minha",wrap(async(req,res)=>res.json(await cardapioHoje(req.usuario.id))));
router.post("/minha/pedido",wrap(async(req,res)=>res.json(await confirmarPedido(req.usuario.id,id(req.body?.cardapioId),req.ip))));
router.post("/minha/mimos/:id",wrap(async(req,res)=>res.json(await responderMimo(req.usuario.id,id(req.params.id),req.body?.aceitou))));
router.use("/gestao",requireModule("gestao-alimentacao","admin"));
router.get("/gestao",wrap(async(req,res)=>{
  const dia=day(req.query.dia||new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
  const [restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos]=await Promise.all([
    q("SELECT r.*,COALESCE(p.fechar,0) pode_fechar FROM alimentacao_restaurantes r LEFT JOIN alimentacao_permissoes_fornecedor p ON p.restaurante_id=r.id ORDER BY r.nome"),
    q("SELECT * FROM alimentacao_refeicoes ORDER BY nome"),
    q("SELECT * FROM alimentacao_cardapios WHERE dia=?",[dia]),
    q("SELECT p.*,r.nome refeicao,r.restaurante_id,u.nome colaborador FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN usuarios u ON u.id=p.usuario_id WHERE p.dia=? ORDER BY p.id",[dia]),
    q("SELECT m.*, (SELECT COUNT(*) FROM alimentacao_mimo_respostas a WHERE a.mimo_id=m.id AND a.aceitou=1) aceitos FROM alimentacao_mimos m WHERE dia=?",[dia]),
    q("SELECT * FROM alimentacao_fechamentos ORDER BY id DESC LIMIT 200")
  ]);
  res.json({dia,restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos});
}));
router.post("/gestao/restaurantes",wrap(async(req,res)=>{
  const b=req.body||{};
  const r=await q("INSERT INTO alimentacao_restaurantes(nome,cnpj,contato) VALUES(?,?,?)",[str(b.nome),b.cnpj?str(b.cnpj,18):null,b.contato?str(b.contato):null]);
  await auditar(req.usuario.id,"alimentacao_restaurante",String(r.insertId),req.ip);
  res.status(201).json({id:r.insertId});
}));
router.post("/gestao/refeicoes",wrap(async(req,res)=>{
  const b=req.body||{};
  const r=await q("INSERT INTO alimentacao_refeicoes(restaurante_id,nome,descricao,preco) VALUES(?,?,?,?)",[id(b.restauranteId),str(b.nome),b.descricao?str(b.descricao,4000):null,money(b.preco)]);
  res.status(201).json({id:r.insertId});
}));
router.post("/gestao/cardapios",wrap(async(req,res)=>{
  const b=req.body||{},dia=day(b.dia);
  if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(b.hora))invalid();
  const r=await q("INSERT INTO alimentacao_cardapios(refeicao_id,dia,limite,publicado,preco) SELECT id,?,?,1,preco FROM alimentacao_refeicoes WHERE id=? AND ativo=1",[dia,dia+" "+b.hora+":00",id(b.refeicaoId)]);
  if(!r.affectedRows)return res.status(404).json({erro:"Refeição indisponível."});
  res.status(201).json({id:r.insertId});
}));
router.post("/gestao/mimos",wrap(async(req,res)=>{
  const b=req.body||{};
  if(!Number.isInteger(b.quantidade)||b.quantidade<1||b.quantidade>100000)invalid();
  const r=await q("INSERT INTO alimentacao_mimos(dia,nome,descricao,quantidade) VALUES(?,?,?,?)",[day(b.dia),str(b.nome),b.descricao?str(b.descricao,4000):null,b.quantidade]);
  res.status(201).json({id:r.insertId});
}));
router.post("/gestao/pedidos/:id/status",wrap(async(req,res)=>res.json(await avancarPedido({id:id(req.params.id),status:str(req.body?.status,30),ator:"usuario:"+req.usuario.id}))));
router.post("/gestao/fechamentos",wrap(async(req,res)=>res.status(201).json(await criarFechamento({restauranteId:id(req.body?.restauranteId),inicio:day(req.body?.inicio),fim:day(req.body?.fim),usuarioId:req.usuario.id,ip:req.ip}))));
router.post("/gestao/fechamentos/:id/aprovar",wrap(async(req,res)=>res.json(await aprovar(req.params.id,req.usuario.id,req.ip,req.body?.vencimento))));
router.post("/gestao/fechamentos/:id/:tipo",receberPdf,wrap(async(req,res)=>res.json(await anexar({id:req.params.id,tipo:req.params.tipo,file:req.file,usuario:req.usuario.id,ip:req.ip,info:req.body}))));
router.get("/gestao/fechamentos/:id/:tipo",wrap(async(req,res)=>baixar({id:req.params.id,tipo:req.params.tipo},res)));
router.post("/gestao/restaurantes/:id/permissoes",wrap(async(req,res)=>{
 if(typeof req.body?.fechar!=="boolean")invalid();
 const restauranteId=id(req.params.id);
 await q("INSERT INTO alimentacao_permissoes_fornecedor(restaurante_id,fechar) VALUES(?,?) ON DUPLICATE KEY UPDATE fechar=VALUES(fechar)",[restauranteId,req.body.fechar]);
 await auditar(req.usuario.id,"alimentacao_permissao_fornecedor",restauranteId+":"+req.body.fechar,req.ip);
 res.json({ok:true});
}));
export default router;
