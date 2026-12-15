import {aprovar,anexar,baixar,receberPdf,estornar,arquivarFechamento,garantirComprovantes} from "./alimentacao-financeiro.js";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import {painelFornecedor} from "./alimentacao-fornecedor.js";
import { catalogoRestaurante,salvarSemana,disponibilidadeHoje,sincronizarDia } from "./alimentacao-cardapio.js";
import { requireModule } from "./module-access.js";
import { exigir } from "./auth.js";
import {listarFornecedores,fornecedorPorId} from "./fornecedores.js";
import { q, auditar, transaction } from "./db.js";
import { ensureAlimentacaoSchema } from "./alimentacao-schema.js";
import {listarEscalas,salvarEscala,salvarPadrao,executarPedidosAutomaticos} from "./alimentacao-automatico.js";
import {listarOperacaoDia,configurarHorarioFechamento,registrarAusencia,criarPedidosAvulsos} from "./alimentacao-operacao.js";
import { cardapioHoje, confirmarPedido, responderMimo, avancarPedido, excluirPedido, excluirPedidosLote, cancelarPedidosLote, criarFechamento, pedidosParaReceber, receberPedidos, historicoRecebimentos } from "./alimentacao-service.js";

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
router.get("/minha/historico",wrap(async(req,res)=>{
 const periodo=String(req.query.periodo||"7"),pagina=Number(req.query.pagina||1);
 if(!["7","15","30","all"].includes(periodo)||!Number.isSafeInteger(pagina)||pagina<1||pagina>10000)invalid();
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const args=[req.usuario.id,dia];let where="p.usuario_id=? AND p.dia<=?";
 if(periodo!=="all"){where+=" AND p.dia>=DATE_SUB(?,INTERVAL ? DAY)";args.push(dia,Number(periodo)-1);}
 const rows=await q("SELECT p.id,DATE_FORMAT(p.dia,'%Y-%m-%d') dia,p.status,p.cardapio_id,r.nome,r.id refeicao_id,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos f WHERE f.refeicao_id=r.id) tem_foto FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE "+where+" ORDER BY p.dia DESC,p.id DESC LIMIT 101 OFFSET "+((pagina-1)*100),args);
 res.json({registros:rows.slice(0,100),mais:rows.length>100});
}));
router.get("/minha/historico/foto/:id",wrap(async(req,res)=>{
 enviarFoto(res,await q("SELECT f.imagem FROM alimentacao_refeicao_fotos f JOIN alimentacao_cardapios c ON c.refeicao_id=f.refeicao_id JOIN alimentacao_pedidos p ON p.cardapio_id=c.id WHERE p.id=? AND p.usuario_id=?",[id(req.params.id),req.usuario.id]));
}));
router.post("/minha/pedido",wrap(async(req,res)=>res.json(await confirmarPedido(req.usuario.id,id(req.body?.cardapioId),req.ip))));
router.post("/minha/mimos/:id",wrap(async(req,res)=>res.json(await responderMimo(req.usuario.id,id(req.params.id),req.body?.aceitou))));
router.get("/minha/foto/:id",wrap(async(req,res)=>{
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 enviarFoto(res,await q("SELECT f.imagem FROM alimentacao_refeicao_fotos f JOIN alimentacao_refeicoes r ON r.id=f.refeicao_id JOIN alimentacao_restaurantes t ON t.id=r.restaurante_id WHERE f.refeicao_id=? AND r.ativo=1 AND t.ativo=1 AND EXISTS(SELECT 1 FROM alimentacao_cardapios c WHERE c.refeicao_id=r.id AND c.dia=? AND c.publicado=1)",[id(req.params.id),dia]));
}));
router.use("/recebimentos",requireModule("alimentacao.receber"));
router.get("/recebimentos",wrap(async(req,res)=>{const [rows,historico]=await Promise.all([pedidosParaReceber(),historicoRecebimentos()]);res.json({pedidos:rows.slice(0,500),mais:rows.length>500,historico});}));
router.post("/recebimentos",wrap(async(req,res)=>res.json(await receberPedidos({restauranteId:id(req.body?.restauranteId),ids:req.body?.ids,entregador:str(req.body?.entregador,180),usuarioId:req.usuario.id,ip:req.ip}))));
router.use("/gestao",requireModule("gestao-alimentacao","admin"));
router.get("/gestao/recebimentos",wrap(async(req,res)=>{
 const [rows,historico]=await Promise.all([pedidosParaReceber(),historicoRecebimentos()]);
 res.json({pedidos:rows.slice(0,500),mais:rows.length>500,historico});
}));
router.post("/gestao/recebimentos",wrap(async(req,res)=>res.json(await receberPedidos({
 restauranteId:id(req.body?.restauranteId),ids:req.body?.ids,
 entregador:str(req.body?.entregador,180),usuarioId:req.usuario.id,ip:req.ip
}))));

router.get("/gestao/operacao-dia",wrap(async(req,res)=>res.json(await listarOperacaoDia())));
router.post("/gestao/operacao-dia/horario/:id",wrap(async(req,res)=>res.json(await configurarHorarioFechamento({
 restauranteId:id(req.params.id),hora:req.body?.hora,ativo:req.body?.ativo,usuarioId:req.usuario.id,ip:req.ip
}))));
router.post("/gestao/operacao-dia/ausencias/:id",wrap(async(req,res)=>res.json(await registrarAusencia({
 usuarioId:id(req.params.id),usuarioGestor:req.usuario.id,ip:req.ip,ausente:req.body?.ausente
}))));
router.post("/gestao/pedidos-avulsos",wrap(async(req,res)=>res.status(201).json(await criarPedidosAvulsos({
 cardapioId:id(req.body?.cardapioId),quantidade:req.body?.quantidade,usuarioGestor:req.usuario.id,ip:req.ip
}))));
router.get("/gestao/escalas",wrap(async(req,res)=>res.json(await listarEscalas())));
router.post("/gestao/escalas/:id",wrap(async(req,res)=>res.json(await salvarEscala({
 usuarioId:id(req.params.id),dias:req.body?.dias,automatico:req.body?.automatico,autor:req.usuario.id,ip:req.ip
}))));
router.post("/gestao/padrao-semana/:dia",wrap(async(req,res)=>res.json(await salvarPadrao({
 semana:Number(req.params.dia),refeicaoId:req.body?.refeicaoId??null,autor:req.usuario.id,ip:req.ip
}))));
router.post("/gestao/pedidos-automaticos/executar",wrap(async(req,res)=>{
 // Reprocessamento idempotente, restrito ao administrador: nunca executa antes das 09h.
 res.json(await executarPedidosAutomaticos(new Date(),{forcar:req.body?.forcar===true}));
}));
router.get("/gestao/catalogo/:id",wrap(async(req,res)=>res.json(await catalogoRestaurante(req.params.id))));
router.post("/gestao/catalogo/:id/semana",wrap(async(req,res)=>res.json(await salvarSemana({restauranteId:req.params.id,semana:req.body?.semana,opcoes:req.body?.opcoes,usuarioId:req.usuario.id,ip:req.ip}))));
router.post("/gestao/catalogo/:id/disponibilidade",wrap(async(req,res)=>res.json(await disponibilidadeHoje({restauranteId:req.params.id,refeicaoId:req.body?.refeicaoId,disponivel:req.body?.disponivel,usuarioId:req.usuario.id,ip:req.ip}))));
router.get("/gestao",wrap(async(req,res)=>{
  await garantirComprovantes();
  const dia=day(req.query.dia||new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
  if(dia===hoje())await transaction(run=>sincronizarDia(run,dia));
  const [restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos]=await Promise.all([
    q("SELECT r.*,v.contato_id,cr.login conta_login,COALESCE(cr.ativo,0) conta_ativa,COALESCE(cr.pode_cardapio,0) conta_cardapio,COALESCE(p.fechar,0) pode_fechar,COALESCE(a.pedidos,1) pode_pedidos,COALESCE(a.financeiro,1) pode_financeiro,CASE WHEN r.ativo=1 AND c.expira_em>NOW() THEN 1 ELSE 0 END acesso_ativo,c.expira_em FROM alimentacao_restaurantes r LEFT JOIN alimentacao_fornecedor_vinculo v ON v.restaurante_id=r.id LEFT JOIN alimentacao_permissoes_fornecedor p ON p.restaurante_id=r.id LEFT JOIN alimentacao_visibilidade_fornecedor a ON a.restaurante_id=r.id LEFT JOIN alimentacao_credenciais c ON c.restaurante_id=r.id LEFT JOIN alimentacao_contas_restaurante cr ON cr.restaurante_id=r.id ORDER BY r.nome"),
    q("SELECT r.*,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos f WHERE f.refeicao_id=r.id) tem_foto FROM alimentacao_refeicoes r ORDER BY nome"),
    q("SELECT *,DATE_FORMAT(dia,'%Y-%m-%d') data,DATE_FORMAT(limite,'%H:%i') hora FROM alimentacao_cardapios c WHERE dia=? AND publicado=1 AND NOT EXISTS(SELECT 1 FROM alimentacao_indisponibilidades x WHERE x.refeicao_id=c.refeicao_id AND x.dia=c.dia)",[dia]),
    q("SELECT p.*,EXISTS(SELECT 1 FROM alimentacao_eventos ev WHERE ev.pedido_id=p.id AND ev.autor IN ('sistema:automatico_0800','sistema:automatico_0900')) automatico,r.nome refeicao,r.restaurante_id,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id WHERE p.dia=? ORDER BY p.id",[dia]),
    q("SELECT m.*, (SELECT COUNT(*) FROM alimentacao_mimo_respostas a WHERE a.mimo_id=m.id AND a.aceitou=1) aceitos FROM alimentacao_mimos m WHERE dia=?",[dia]),
    q("SELECT f.*,e.status_anterior,e.motivo motivo_estorno,e.criado_em estornado_em,e.usuario_id estornado_por,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='nf') tem_nf,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='boleto') tem_boleto FROM alimentacao_fechamentos f LEFT JOIN alimentacao_fechamentos_estornos e ON e.fechamento_id=f.id WHERE NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id) ORDER BY f.id DESC LIMIT 200")
  ]);
  res.json({dia,restaurantes,refeicoes,cardapios,pedidos,mimos,fechamentos,podeHistoricoPrivado:req.usuario.perfil==="admin"});
}));
router.get("/gestao/fornecedores",wrap(async(req,res)=>res.json(await listarFornecedores(req.query.busca||"",req.query.pagina||1))));
router.post("/gestao/restaurantes",wrap(async(req,res)=>{
 const contatoId=id(req.body?.contatoId);
 const f=await fornecedorPorId(contatoId);
 const result=await transaction(async run=>{
  const [contato]=await run("SELECT id FROM rp_erp_registro WHERE id=? AND modulo='contatos' FOR UPDATE",[contatoId]);
  if(!contato)return null;
  const [existing]=await run("SELECT restaurante_id FROM alimentacao_fornecedor_vinculo WHERE contato_id=?",[contatoId]);
  if(existing){await run("UPDATE alimentacao_restaurantes SET ativo=1 WHERE id=?",[existing.restaurante_id]);return {id:existing.restaurante_id,existente:true};}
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
  const result=await transaction(async run=>{
    const ref=id(b.refeicaoId);
    const [m]=await run("SELECT r.id,r.preco FROM alimentacao_refeicoes r JOIN alimentacao_restaurantes t ON t.id=r.restaurante_id WHERE r.id=? AND r.ativo=1 AND t.ativo=1 FOR UPDATE",[ref]);
    if(!m)throw Object.assign(Error("Refeição indisponível."),{status:404});
    const [c]=await run("SELECT id,publicado FROM alimentacao_cardapios WHERE refeicao_id=? AND dia=? FOR UPDATE",[ref,dia]);
    if(c){
      if(c.publicado)throw Object.assign(Error("Essa refeição já está publicada nesta data."),{status:409});
      const [p]=await run("SELECT id FROM alimentacao_pedidos WHERE cardapio_id=? LIMIT 1",[c.id]);
      if(p)throw Object.assign(Error("Esta opção tem histórico de pedidos; publique uma nova refeição."),{status:409});
      await run("UPDATE alimentacao_cardapios SET limite=?,publicado=1,preco=?,semanal=0 WHERE id=?",[dia+" "+b.hora+":00",m.preco,c.id]);return c.id;
    }
    return (await run("INSERT INTO alimentacao_cardapios(refeicao_id,dia,limite,publicado,preco) VALUES(?,?,?,1,?)",[ref,dia,dia+" "+b.hora+":00",m.preco])).insertId;
  });
  res.status(201).json({id:result});
}));
router.post("/gestao/mimos",wrap(async(req,res)=>{
  const b=req.body||{};
  if(!Number.isInteger(b.quantidade)||b.quantidade<1||b.quantidade>100000)invalid();
  const r=await q("INSERT INTO alimentacao_mimos(dia,nome,descricao,quantidade) VALUES(?,?,?,?)",[day(b.dia),str(b.nome),b.descricao?str(b.descricao,4000):null,b.quantidade]);
  res.status(201).json({id:r.insertId});
}));
router.post("/gestao/pedidos/lote/excluir",wrap(async(req,res)=>res.json(await excluirPedidosLote({ids:req.body?.ids,usuarioId:req.usuario.id,motivo:str(req.body?.motivo,500),ip:req.ip}))));
router.post("/gestao/pedidos/lote/cancelar",wrap(async(req,res)=>res.json(await cancelarPedidosLote({ids:req.body?.ids,usuarioId:req.usuario.id}))));
router.post("/gestao/pedidos/:id/excluir",wrap(async(req,res)=>res.json(await excluirPedido({id:id(req.params.id),usuarioId:req.usuario.id,motivo:str(req.body?.motivo,500),ip:req.ip}))));
router.post("/gestao/pedidos/:id/status",wrap(async(req,res)=>res.json(await avancarPedido({id:id(req.params.id),status:str(req.body?.status,30),ator:"usuario:"+req.usuario.id}))));
router.post("/gestao/fechamentos",wrap(async(req,res)=>res.status(201).json(await criarFechamento({restauranteId:id(req.body?.restauranteId),inicio:day(req.body?.inicio),fim:day(req.body?.fim),usuarioId:req.usuario.id,ip:req.ip}))));
router.post("/gestao/fechamentos/:id/aprovar",wrap(async(req,res)=>res.json(await aprovar(req.params.id,req.usuario.id,req.ip,req.body?.vencimento))));
const historicoPrivado=(req,res,next)=>req.usuario.perfil==="admin"?next():res.status(403).json({erro:"Histórico privado reservado ao administrador geral."});
router.get("/gestao/historico",historicoPrivado,wrap(async(req,res)=>{
 const tipo=String(req.query.tipo||"excluidos"),pagina=Number(req.query.pagina||1);
 if(!["pedidos","estornos","excluidos","fechamentos"].includes(tipo)||!Number.isSafeInteger(pagina)||pagina<1||pagina>10000)invalid();
 const limit=" LIMIT 101 OFFSET "+((pagina-1)*100);
 let rows;
 if(tipo==="pedidos"){
  rows=await q("SELECT p.id,p.usuario_id,p.status,p.preco,p.fechamento_id,DATE_FORMAT(p.dia,'%Y-%m-%d') data,EXISTS(SELECT 1 FROM alimentacao_eventos ev WHERE ev.pedido_id=p.id AND ev.autor IN ('sistema:automatico_0800','sistema:automatico_0900')) automatico,r.nome refeicao,r.restaurante_id,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id ORDER BY p.dia DESC,p.id DESC"+limit);
 }else if(tipo==="fechamentos"){
  rows=await q("SELECT f.*,r.nome restaurante,e.status_anterior,e.motivo motivo_estorno,e.criado_em estornado_em,e.usuario_id estornado_por FROM alimentacao_fechamentos f JOIN alimentacao_restaurantes r ON r.id=f.restaurante_id LEFT JOIN alimentacao_fechamentos_estornos e ON e.fechamento_id=f.id WHERE NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id) ORDER BY f.id DESC"+limit);
 }else if(tipo==="estornos"){
  rows=await q("SELECT e.fechamento_id,e.motivo,e.status_anterior,e.criado_em,e.usuario_id,u.nome responsavel,f.total,r.nome restaurante FROM alimentacao_fechamentos_estornos e JOIN alimentacao_fechamentos f ON f.id=e.fechamento_id JOIN alimentacao_restaurantes r ON r.id=f.restaurante_id LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id) ORDER BY e.criado_em DESC,e.fechamento_id DESC"+limit);
 }else{
  rows=await q("SELECT * FROM (SELECT 'pedido' tipo,x.pedido_id id,x.excluido_em,x.motivo,x.excluido_por,a.nome responsavel,COALESCE(u.nome,IF(JSON_EXTRACT(x.registro,'$.avulso')=true,'Marmita extra avulsa',CONCAT('Colaborador #',x.usuario_id))) descricao,COALESCE(m.nome,'Refeição') item,JSON_UNQUOTE(JSON_EXTRACT(x.registro,'$.preco')) valor,JSON_UNQUOTE(JSON_EXTRACT(x.registro,'$.dia')) data,JSON_UNQUOTE(JSON_EXTRACT(x.registro,'$.status')) status_anterior FROM alimentacao_pedidos_excluidos x LEFT JOIN usuarios a ON a.id=x.excluido_por LEFT JOIN usuarios u ON u.id=x.usuario_id LEFT JOIN alimentacao_cardapios c ON c.id=JSON_UNQUOTE(JSON_EXTRACT(x.registro,'$.cardapio_id')) LEFT JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id UNION ALL SELECT 'fechamento',x.fechamento_id,x.excluido_em,x.motivo,x.excluido_por,a.nome,r.nome,'Fechamento estornado',CAST(f.total AS CHAR),DATE_FORMAT(f.inicio,'%Y-%m-%d'),'estornado' FROM alimentacao_fechamentos_excluidos x JOIN alimentacao_fechamentos f ON f.id=x.fechamento_id JOIN alimentacao_restaurantes r ON r.id=f.restaurante_id LEFT JOIN usuarios a ON a.id=x.excluido_por) h ORDER BY excluido_em DESC,tipo,id DESC"+limit);
 }
 res.json({registros:rows.slice(0,100),mais:rows.length>100,pagina,tipo});
}));
router.post("/gestao/fechamentos/:id/excluir",historicoPrivado,wrap(async(req,res)=>res.json(await arquivarFechamento({id:id(req.params.id),usuario:req.usuario.id,motivo:str(req.body?.motivo,500),ip:req.ip}))));
router.get("/gestao/historico/fechamentos/:id/nf",historicoPrivado,wrap(async(req,res)=>{
 const ref=id(req.params.id);const [x]=await q("SELECT fechamento_id FROM alimentacao_fechamentos_excluidos WHERE fechamento_id=?",[ref]);if(!x)return res.sendStatus(404);return baixar({id:ref,tipo:"nf",privado:true},res);
}));
router.get("/gestao/estornos",historicoPrivado,wrap(async(req,res)=>res.json({registros:await q("SELECT e.fechamento_id,e.motivo,e.status_anterior,e.titulo_id,e.criado_em,e.usuario_id,u.nome responsavel,f.total,f.restaurante_id,r.nome restaurante FROM alimentacao_fechamentos_estornos e JOIN alimentacao_fechamentos f ON f.id=e.fechamento_id JOIN alimentacao_restaurantes r ON r.id=f.restaurante_id LEFT JOIN usuarios u ON u.id=e.usuario_id WHERE NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id) ORDER BY e.criado_em DESC,e.fechamento_id DESC LIMIT 200")})));
router.post("/gestao/fechamentos/:id/estornar",wrap(async(req,res)=>res.json(await estornar({id:id(req.params.id),usuario:req.usuario.id,motivo:str(req.body?.motivo,500),notaRegularizada:req.body?.notaRegularizada,ip:req.ip}))));
router.post("/gestao/fechamentos/:id/:tipo",receberPdf,wrap(async(req,res)=>res.json(await anexar({id:req.params.id,tipo:req.params.tipo,file:req.file,usuario:req.usuario.id,ip:req.ip,info:req.body}))));
router.get("/gestao/fechamentos/:id/:tipo",wrap(async(req,res)=>{
 const ref=id(req.params.id);
 const [x]=await q("SELECT fechamento_id FROM alimentacao_fechamentos_excluidos WHERE fechamento_id=?",[ref]);if(x)return res.sendStatus(404);
 return baixar({id:ref,tipo:req.params.tipo},res);
}));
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

const conflito=message=>{throw Object.assign(Error(message),{status:409});};
const hoje=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const horaValida=h=>typeof h==="string"&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(h);
router.get("/gestao/indicadores",wrap(async(req,res)=>{
 const dia=day(req.query.dia||hoje());
 const [status,custos]=await Promise.all([
 q("SELECT status,COUNT(*) total,SUM(dia=?) hoje,SUM(dia>=DATE_SUB(?,INTERVAL 6 DAY)) semana FROM alimentacao_pedidos WHERE dia<=? GROUP BY status",[dia,dia,dia]),
 q("SELECT DATE_FORMAT(dia,'%Y-%m-%d') dia,SUM(preco) total FROM alimentacao_pedidos WHERE dia BETWEEN DATE_SUB(?,INTERVAL 29 DAY) AND ? AND status<>'cancelado' GROUP BY dia ORDER BY dia",[dia,dia])
 ]);res.json({status,custos});
}));
router.get("/gestao/pedidos",wrap(async(req,res)=>{
 const dia=day(req.query.dia||hoje()),periodo=req.query.periodo||"today";
 if(!["today","week","all"].includes(periodo))invalid();
 const where=periodo==="today"?"p.dia=?":periodo==="week"?"p.dia BETWEEN DATE_SUB(?,INTERVAL 6 DAY) AND ?":"p.dia<=?";
 const params=periodo==="week"?[dia,dia]:[dia];
 const rows=await q("SELECT p.id,p.usuario_id,p.status,p.preco,p.fechamento_id,DATE_FORMAT(p.dia,'%Y-%m-%d') data,r.nome refeicao,r.restaurante_id,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id WHERE "+where+" ORDER BY p.dia DESC,p.id DESC LIMIT 501",params);
 res.json({pedidos:rows.slice(0,500),mais:rows.length>500});
}));
router.get("/gestao/colaboradores",wrap(async(req,res)=>{
 const busca=typeof req.query.busca==="string"?req.query.busca.trim().slice(0,160):"";
 res.json({registros:await q("SELECT id,nome FROM usuarios WHERE ativo=1 AND LOCATE(?,LOWER(nome))>0 ORDER BY nome LIMIT 100",[busca.toLowerCase()])});
}));
router.post("/gestao/pedidos",wrap(async(req,res)=>{
 const u=id(req.body?.usuarioId),c=id(req.body?.cardapioId);
 const [p]=await q("SELECT id FROM usuarios WHERE id=? AND ativo=1",[u]);if(!p)return res.sendStatus(404);
 res.status(201).json(await confirmarPedido(u,c,req.ip,req.usuario.id));
}));
router.post("/gestao/refeicoes/:id/editar",receberFoto,wrap(async(req,res)=>{
 const ref=id(req.params.id),b=req.body||{},foto=await normalizarFoto(req.file),rest=id(b.restauranteId);
 await transaction(async run=>{
  const [m]=await run("SELECT * FROM alimentacao_refeicoes WHERE id=? AND ativo=1 FOR UPDATE",[ref]);if(!m)conflito("Refeição indisponível.");
  const [t]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1",[rest]);if(!t)conflito("Restaurante indisponível.");
  if(String(m.restaurante_id)!==rest){const [c]=await run("SELECT id FROM alimentacao_cardapios WHERE refeicao_id=? LIMIT 1",[ref]);if(c)conflito("Não é possível trocar o restaurante de uma refeição que já possui cardápio. Cadastre outra refeição.");}
  await run("UPDATE alimentacao_refeicoes SET restaurante_id=?,nome=?,descricao=?,preco=? WHERE id=?",[rest,str(b.nome),b.descricao?str(b.descricao,4000):null,money(b.preco),ref]);
  await guardarFoto(run,ref,foto);await auditar(req.usuario.id,"alimentacao_editar_refeicao",ref,req.ip,run);
 });res.json({ok:true});
}));
router.post("/gestao/refeicoes/:id/excluir",wrap(async(req,res)=>{
 const ref=id(req.params.id);
 await transaction(async run=>{
  const [r]=await run("SELECT id FROM alimentacao_refeicoes WHERE id=? FOR UPDATE",[ref]);if(!r)conflito("Refeição não encontrada.");
  const [p]=await run("SELECT p.id FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id WHERE c.refeicao_id=? AND p.status NOT IN ('entregue','cancelado') LIMIT 1",[ref]);if(p)conflito("Existem pedidos em andamento. Conclua-os antes de desativar.");
  await run("UPDATE alimentacao_refeicoes SET ativo=0 WHERE id=?",[ref]);await run("UPDATE alimentacao_cardapios SET publicado=0 WHERE refeicao_id=? AND dia>=?",[ref,hoje()]);await auditar(req.usuario.id,"alimentacao_desativar_refeicao",ref,req.ip,run);
 });res.json({ok:true});
}));
router.post("/gestao/cardapios/:id/editar",wrap(async(req,res)=>{
 const ref=id(req.params.id),dia=day(req.body?.dia),hora=req.body?.hora;if(!horaValida(hora))invalid();
 await transaction(async run=>{
  const [c]=await run("SELECT id FROM alimentacao_cardapios WHERE id=? AND publicado=1 FOR UPDATE",[ref]);if(!c)conflito("Publicação indisponível.");
  const [p]=await run("SELECT id FROM alimentacao_pedidos WHERE cardapio_id=? LIMIT 1",[ref]);if(p)conflito("Já existem pedidos neste cardápio; não é possível alterar a publicação.");
  await run("UPDATE alimentacao_cardapios SET dia=?,limite=?,semanal=0 WHERE id=?",[dia,dia+" "+hora+":00",ref]);await auditar(req.usuario.id,"alimentacao_editar_cardapio",ref,req.ip,run);
 });res.json({ok:true});
}));
router.post("/gestao/cardapios/:id/remover",wrap(async(req,res)=>{
 const ref=id(req.params.id);
 await transaction(async run=>{
  const [c]=await run("SELECT id FROM alimentacao_cardapios WHERE id=? FOR UPDATE",[ref]);if(!c)conflito("Publicação indisponível.");
  const [p]=await run("SELECT id FROM alimentacao_pedidos WHERE cardapio_id=? AND status<>'cancelado' LIMIT 1",[ref]);if(p)conflito("Já existem pedidos nesta opção. Não é possível removê-la.");
  await run("UPDATE alimentacao_cardapios SET publicado=0,semanal=0 WHERE id=?",[ref]);await auditar(req.usuario.id,"alimentacao_remover_cardapio",ref,req.ip,run);
 });res.json({ok:true});
}));
router.post("/gestao/mimos/:id/excluir",wrap(async(req,res)=>{
 const ref=id(req.params.id);
 await transaction(async run=>{
  const [m]=await run("SELECT id FROM alimentacao_mimos WHERE id=? FOR UPDATE",[ref]);if(!m)conflito("Cortesia não encontrada.");
  const [p]=await run("SELECT usuario_id FROM alimentacao_mimo_respostas WHERE mimo_id=? AND aceitou=1 LIMIT 1",[ref]);if(p)conflito("Esta cortesia já foi aceita por colaboradores.");
  await run("UPDATE alimentacao_mimos SET ativo=0 WHERE id=?",[ref]);await auditar(req.usuario.id,"alimentacao_desativar_mimo",ref,req.ip,run);
 });res.json({ok:true});
}));
router.post("/gestao/restaurantes/:id/desvincular",wrap(async(req,res)=>{
 const ref=id(req.params.id);
 await transaction(async run=>{
  const [r]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? FOR UPDATE",[ref]);if(!r)conflito("Restaurante não encontrado.");
  const [p]=await run("SELECT p.id FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id WHERE m.restaurante_id=? AND (p.status NOT IN ('entregue','cancelado') OR (p.status='entregue' AND p.fechamento_id IS NULL)) LIMIT 1",[ref]);if(p)conflito("Existem pedidos em andamento ou não fechados.");
  const [f]=await run("SELECT id FROM alimentacao_fechamentos WHERE restaurante_id=? AND status NOT IN ('pago','estornado') LIMIT 1",[ref]);if(f)conflito("Existem fechamentos pendentes.");
  await run("UPDATE alimentacao_restaurantes SET ativo=0 WHERE id=?",[ref]);await run("DELETE FROM alimentacao_credenciais WHERE restaurante_id=?",[ref]);await auditar(req.usuario.id,"alimentacao_desvincular_restaurante",ref,req.ip,run);
 });res.json({ok:true});
}));
export default router;
