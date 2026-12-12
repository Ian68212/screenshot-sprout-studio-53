import {aprovar,anexar,baixar,receberPdf} from "./alimentacao-financeiro.js";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import {painelFornecedor} from "./alimentacao-fornecedor.js";
import { requireModule } from "./module-access.js";
import { exigir } from "./auth.js";
import {listarFornecedores,fornecedorPorId} from "./fornecedores.js";
import { q, auditar, transaction } from "./db.js";
import { ensureAlimentacaoSchema } from "./alimentacao-schema.js";
import { cardapioHoje, confirmarPedido, responderMimo, avancarPedido, criarFechamento } from "./alimentacao-service.js";

const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(e=>{
  if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});
  if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Registro já existente."});
  next(e);
});
const uploadFoto=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:6,fieldSize:16000}}).single("foto");
function receberFoto(req,res,next){uploadFoto(req,res,e=>e?res.status(400).json({erro:"Envie uma foto de até 5 MB."}):next());}
async function normalizarFoto(file){
 if(!file)return null;
 try{
  const image=sharp(file.buffer,{limitInputPixels:20000000,failOn:"error"});
  const meta=await image.metadata();
  if(!["jpeg","png","webp"].includes(meta.format))throw Error("Formato");
  return await image.rotate().resize({width:1000,height:750,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:82}).toBuffer();
 }catch{throw Object.assign(Error("Foto inválida. Utilize JPG, PNG ou WebP."),{status:400});}
}
async function guardarFoto(run,ref,imagem){if(imagem)await run("INSERT INTO alimentacao_refeicao_fotos(refeicao_id,imagem) VALUES(?,?) ON DUPLICATE KEY UPDATE imagem=VALUES(imagem)",[ref,imagem]);}
function enviarFoto(res,rows){if(!rows.length)return res.sendStatus(404);res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}).type("image/jpeg").send(rows[0].imagem);}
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
router.get("/minha/foto/:id",wrap(async(req,res)=>{
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 enviarFoto(res,await q("SELECT f.imagem FROM alimentacao_refeicao_fotos f JOIN alimentacao_refeicoes r ON r.id=f.refeicao_id JOIN alimentacao_restaurantes t ON t.id=r.restaurante_id WHERE f.refeicao_id=? AND r.ativo=1 AND t.ativo=1 AND EXISTS(SELECT 1 FROM alimentacao_cardapios c WHERE c.refeicao_id=r.id AND c.dia=? AND c.publicado=1)",[id(req.params.id),dia]));
}));
router.use("/gestao",requireModule("gestao-alimentacao","admin"));
router.get("/gestao",wrap(async(req,res)=>{
  const dia=day(req.query.dia||new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
  const [restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos]=await Promise.all([
    q("SELECT r.*,v.contato_id,COALESCE(p.fechar,0) pode_fechar,COALESCE(a.pedidos,1) pode_pedidos,COALESCE(a.financeiro,1) pode_financeiro,CASE WHEN r.ativo=1 AND c.expira_em>NOW() THEN 1 ELSE 0 END acesso_ativo,c.expira_em FROM alimentacao_restaurantes r LEFT JOIN alimentacao_fornecedor_vinculo v ON v.restaurante_id=r.id LEFT JOIN alimentacao_permissoes_fornecedor p ON p.restaurante_id=r.id LEFT JOIN alimentacao_visibilidade_fornecedor a ON a.restaurante_id=r.id LEFT JOIN alimentacao_credenciais c ON c.restaurante_id=r.id ORDER BY r.nome"),
    q("SELECT r.*,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos f WHERE f.refeicao_id=r.id) tem_foto FROM alimentacao_refeicoes r ORDER BY nome"),
    q("SELECT * FROM alimentacao_cardapios WHERE dia=?",[dia]),
    q("SELECT p.*,r.nome refeicao,r.restaurante_id,u.nome colaborador FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN usuarios u ON u.id=p.usuario_id WHERE p.dia=? ORDER BY p.id",[dia]),
    q("SELECT m.*, (SELECT COUNT(*) FROM alimentacao_mimo_respostas a WHERE a.mimo_id=m.id AND a.aceitou=1) aceitos FROM alimentacao_mimos m WHERE dia=?",[dia]),
    q("SELECT * FROM alimentacao_fechamentos ORDER BY id DESC LIMIT 200")
  ]);
  res.json({dia,restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos});
}));
router.get("/gestao/fornecedores",wrap(async(req,res)=>res.json(await listarFornecedores(req.query.busca||"",req.query.pagina||1))));
router.post("/gestao/restaurantes",wrap(async(req,res)=>{
 const contatoId=id(req.body?.contatoId);
 const f=await fornecedorPorId(contatoId);
 const result=await transaction(async run=>{
  const [contato]=await run("SELECT id FROM rp_erp_registro WHERE id=? AND modulo='contatos' FOR UPDATE",[contatoId]);
  if(!contato)return null;
  const [existing]=await run("SELECT restaurante_id FROM alimentacao_fornecedor_vinculo WHERE contato_id=?",[contatoId]);
  if(existing)return {id:existing.restaurante_id,existente:true};
  const doc=f.documento.replace(/[.\s/-]/g,"").toUpperCase();
  const rows=doc?await run("SELECT id FROM alimentacao_restaurantes WHERE UPPER(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cnpj,''),'.',''),'/',''),'-',''),' ',''))=? FOR UPDATE",[doc]):[];
  if(rows.length>1)throw Object.assign(Error("Mais de um restaurante possui esse documento. Revise os registros existentes."),{status:409});
  let restauranteId=rows[0]?.id;
  if(restauranteId){const [v]=await run("SELECT contato_id FROM alimentacao_fornecedor_vinculo WHERE restaurante_id=?",[restauranteId]);if(v)throw Object.assign(Error("Restaurante já vinculado a outro fornecedor."),{status:409});}
  else restauranteId=(await run("INSERT INTO alimentacao_restaurantes(nome,cnpj,contato) VALUES(?,?,?)",[f.nome.slice(0,180),f.documento.slice(0,18)||null,(f.celular||f.telefone||f.email).slice(0,180)||null])).insertId;
  await run("INSERT INTO alimentacao_fornecedor_vinculo(restaurante_id,contato_id) VALUES(?,?)",[restauranteId,contatoId]);
  await auditar(req.usuario.id,"alimentacao_vincular_fornecedor",String(restauranteId)+":"+contatoId,req.ip,run);
  return {id:restauranteId,existente:Boolean(rows.length)};
 });
 if(!result)return res.sendStatus(404);
 res.status(result.existente?200:201).json(result);
}));
router.post("/gestao/refeicoes",receberFoto,wrap(async(req,res)=>{
 const b=req.body||{},foto=await normalizarFoto(req.file);
 const r=await transaction(async run=>{
  const result=await run("INSERT INTO alimentacao_refeicoes(restaurante_id,nome,descricao,preco) VALUES(?,?,?,?)",[id(b.restauranteId),str(b.nome),b.descricao?str(b.descricao,4000):null,money(b.preco)]);
  await guardarFoto(run,result.insertId,foto);return result;
 });
 res.status(201).json({id:r.insertId});
}));
router.get("/gestao/refeicoes/:id/foto",wrap(async(req,res)=>enviarFoto(res,await q("SELECT imagem FROM alimentacao_refeicao_fotos WHERE refeicao_id=?",[id(req.params.id)]))));
router.post("/gestao/refeicoes/:id/foto",receberFoto,wrap(async(req,res)=>{
 const ref=id(req.params.id),foto=await normalizarFoto(req.file);if(!foto)invalid();
 await transaction(async run=>{
  const [r]=await run("SELECT id FROM alimentacao_refeicoes WHERE id=? FOR UPDATE",[ref]);if(!r)throw Object.assign(Error("Refeição não encontrada."),{status:404});
  await guardarFoto(run,ref,foto);await auditar(req.usuario.id,"alimentacao_foto_refeicao",ref,req.ip,run);
 });res.json({ok:true});
}));
router.get("/gestao/restaurantes/:id/previa",wrap(async(req,res)=>{
 const [r]=await q("SELECT r.id,r.nome,r.ativo,COALESCE(v.pedidos,1) pode_pedidos,COALESCE(v.financeiro,1) pode_financeiro,CASE WHEN r.ativo=1 AND c.expira_em>NOW() THEN 1 ELSE 0 END acesso_ativo,c.expira_em FROM alimentacao_restaurantes r LEFT JOIN alimentacao_visibilidade_fornecedor v ON v.restaurante_id=r.id LEFT JOIN alimentacao_credenciais c ON c.restaurante_id=r.id WHERE r.id=?",[id(req.params.id)]);
 if(!r)return res.sendStatus(404);
 res.json({...await painelFornecedor(r),acessoAtivo:Boolean(r.acesso_ativo),expiraEm:r.expira_em});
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
router.get("/gestao/restaurantes/:id/contato",wrap(async(req,res)=>{
 const [v]=await q("SELECT contato_id FROM alimentacao_fornecedor_vinculo WHERE restaurante_id=?",[id(req.params.id)]);
 if(!v)return res.status(404).json({erro:"Vincule este restaurante ao cadastro central."});
 const f=await fornecedorPorId(v.contato_id);
 res.json({nome:f.nome,email:f.email,telefone:f.telefone,celular:f.celular});
}));
router.post("/gestao/restaurantes/:id/visibilidade",wrap(async(req,res)=>{
 const b=req.body||{},restauranteId=id(req.params.id);
 if(typeof b.pedidos!=="boolean"||typeof b.financeiro!=="boolean"||typeof b.fechar!=="boolean"||(!b.financeiro&&b.fechar))invalid();
 await transaction(async run=>{
  const [r]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? FOR UPDATE",[restauranteId]);if(!r)throw Object.assign(Error("Restaurante não encontrado."),{status:404});
  await run("INSERT INTO alimentacao_visibilidade_fornecedor(restaurante_id,pedidos,financeiro) VALUES(?,?,?) ON DUPLICATE KEY UPDATE pedidos=VALUES(pedidos),financeiro=VALUES(financeiro)",[restauranteId,b.pedidos,b.financeiro]);
  await run("INSERT INTO alimentacao_permissoes_fornecedor(restaurante_id,fechar) VALUES(?,?) ON DUPLICATE KEY UPDATE fechar=VALUES(fechar)",[restauranteId,b.fechar]);
  await auditar(req.usuario.id,"alimentacao_visibilidade",restauranteId+":"+JSON.stringify(b),req.ip,run);
 });
 res.json({ok:true});
}));
export default router;
