import express from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import multer from "multer";
import sharp from "sharp";
import rateLimit from "express-rate-limit";
import {exigir} from "../auth.js";
import {validarSenhaHostinger} from "../hostinger-auth.js";
import {moduleActions} from "../module-actions.js";
import {q, transaction} from "../db.js";
import {contarPendenciasSst} from "./pendencias.js";
import {podeAcessarMenu} from "../menu-permissoes.js";
import {baseLocal} from "../erp-local.js";
import {buscarMaterial} from "../oficina/materiais.js";
import {catalogoSQL,catalogoComSaldo,transacaoEstoque,operacaoEstoque,entradaEstoque,atualizarVinculo,baixarEntrega} from "./estoque.js";
import {iniciarEpi} from "./schema.js";
import {motivos, situacoes, termo, validarTraco} from "./modelo.js";
import {comprovantePDF,fichaCompleta} from "./pdf.js";

export const pessoal=express.Router(), gestao=express.Router(), estoque=express.Router();
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
const agora=()=>new Date().toISOString();
class Falha extends Error {
  constructor(status,message){super(message);this.status=status;}
}
const recusar=(status,msg)=>{throw new Falha(status,msg);};
const rota=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(err=>{
  if(err instanceof Falha||err.oficina)res.status(err.status).json({erro:err.message});else next(err);
});
const id=(n)=>/^[1-9]\d{0,14}$/.test(String(n))?Number(n):recusar(400,"Identificador inválido.");
function texto(value,max,obrigatorio=false){
  if(value!=null && typeof value!=="string")recusar(400,"Texto inválido.");
  const s=(value||"").trim();
  if(s.length>max|| (obrigatorio&&!s))recusar(400,"Confira os campos obrigatórios e o tamanho do texto.");
  return s;
}
function instante(value){
  if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)recusar(400,"Data e horário inválidos.");
  return value;
}
const comum=rota(async(req,res,next)=>{res.set("Cache-Control","private, no-store");await iniciarEpi();next();});
pessoal.use(exigir("painel"),comum);
gestao.use(exigir("painel"),rota(async(req,res,next)=>{
  const a=await moduleActions(req.usuario,"seguranca");
  req.epi={ler:a.fichas || a.entregas, lancar:a.entregas && a.criar, alterar:a.entregas && a.editar, excluirAssinatura:a.excluirassinatura, excluir:a.excluir, movimentar:await podeMovimentar(req.usuario)};
  if(!req.epi.ler)return res.sendStatus(403);
  next();
}),comum);
const permitir=acao=>(req,res,next)=>req.epi?.[acao]?next():res.sendStatus(403);
async function podeMovimentar(u){
  return await podeAcessarMenu(u,"estoque-local") && (await moduleActions(u,"estoque-local")).movimentar;
}
estoque.use(exigir("painel"),comum,rota(async(req,res,next)=>{
  const movimentar=await podeMovimentar(req.usuario);
  req.epi={movimentar,alterar:movimentar};next();
}));
estoque.get("/",rota(async(req,res)=>res.json({catalogo:await catalogoComSaldo(),permissoes:req.epi})));
const pessoaSQL=`SELECT u.id,u.nome,u.ativo,s.nome setor,c.nome funcao FROM usuarios u
  LEFT JOIN setores s ON s.id=u.setor_id LEFT JOIN cargos c ON c.id=u.cargo_id`;
export async function dadosPessoa(run,uid){
  const [p]=await run(pessoaSQL+" WHERE u.id=?",[uid]);
  if(!p)return null;
  let d={};
  try{
    const [r]=await run("SELECT dados FROM rp_prontuarios WHERE usuario_id=?",[uid]);
    if(r)d=typeof r.dados==="string"?JSON.parse(r.dados):r.dados;
  }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
  return {...p,cpf:d?.cpf||"",matricula:d?.matricula||"",admissao:d?.admissao||"",rg:d?.rg||""};
}
async function evento(run,rid,acao,u,detalhe=""){
  await run("INSERT INTO sst_epi_eventos(registro_id,evento,autor_id,autor_nome,instante,detalhe) VALUES(?,?,?,?,?,?)",[rid,acao,u.id,u.nome,agora(),detalhe]);
}
const rodadaSql="(SELECT COALESCE(MAX(x.id),0) FROM sst_epi_assinaturas_excluidas x WHERE x.registro_id=sst_epi_registros.id)";
const resumoSQL=`SELECT id,usuario_id,estado,versao,anterior,entrega,baixa,pdf_hash,JSON_UNQUOTE(JSON_EXTRACT(prova,'$.instante')) assinado_em,JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.pessoa.nome')) nome,
  JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.pessoa.setor')) setor, JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.pessoa.funcao')) funcao,
  JSON_EXTRACT(ficha,'$.item') item,
  (SELECT MAX(e.instante) FROM sst_epi_eventos e WHERE e.registro_id=sst_epi_registros.id AND e.evento IN ('envio','reenvio')) solicitado_em
  FROM sst_epi_registros`;
const parse=v=>typeof v==="string"?JSON.parse(v):v;
const resumir=rows=>rows.map(r=>({...r,item:parse(r.item)}));
async function fichaPessoa(uid,privado){
  const pessoa=await dadosPessoa(q,uid);
  const registros=resumir(await q(resumoSQL+" WHERE estado<>'excluido' AND usuario_id=?"+(privado?" AND estado<>'rascunho' AND EXISTS(SELECT 1 FROM sst_epi_eventos e WHERE e.registro_id=sst_epi_registros.id AND e.evento='envio')":"")+" ORDER BY entrega DESC,id DESC",[uid]));
  if(!pessoa&&!registros.length)recusar(404,"Ficha não encontrada.");
  const titular=pessoa||parse((await q("SELECT ficha FROM sst_epi_registros WHERE id=?",[registros[0].id]))[0].ficha).pessoa;
  let documentos=[];
  try{
    documentos=await q(`SELECT d.id,d.titulo,d.categoria,d.corpo,d.criado_em,d.arquivado_em,a.assinado_em,a.evidencia
      FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id WHERE a.usuario_id=?
      AND (d.arquivado_em IS NULL OR a.assinado_em IS NOT NULL)`+(privado?"":" AND d.categoria IN ('Entrega de EPI','Fichas de EPI','Retirada de EPI')")+" ORDER BY d.id DESC",[uid]);
  }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
  return {pessoa:titular,registros,documentos,termo,motivos,situacoes};
}
pessoal.get("/pendencias",rota(async(req,res)=>{
  res.json({total:await contarPendenciasSst(req.usuario.id)});
}));
pessoal.get("/",rota(async(req,res)=>res.json(await fichaPessoa(req.usuario.id,true))));
gestao.get("/pessoas/:id",rota(async(req,res)=>res.json(await fichaPessoa(id(req.params.id),false))));
gestao.get("/",rota(async(req,res)=>{
  const pessoas=await q(pessoaSQL+" ORDER BY u.nome");
  const registros=resumir(await q(resumoSQL+" WHERE estado<>'excluido' ORDER BY entrega DESC,id DESC"));
  const ids=new Set(pessoas.map(p=>String(p.id)));
  for(const r of registros)if(!ids.has(String(r.usuario_id))){pessoas.push({id:r.usuario_id,nome:r.nome,ativo:0,setor:r.setor,funcao:r.funcao});ids.add(String(r.usuario_id));}
  res.json({pessoas,registros,catalogo:await catalogoComSaldo(),motivos,situacoes,permissoes:req.epi});
}));
for(const router of [gestao,estoque]){
  router.get("/materiais",permitir("movimentar"),rota(async(req,res)=>{
    if(!await baseLocal())recusar(409,"A base operacional do Estoque está indisponível.");
    res.json(await buscarMaterial(q,String(req.query.busca||"").trim()));
  }));
  router.get("/catalogo/:id/movimentos",rota(async(req,res)=>res.json(await q(
    "SELECT id,registro,tipo,quantidade,saldo_apos,autor_nome,observacao,criado_em FROM sst_epi_estoque_movimentos WHERE produto=? ORDER BY id DESC LIMIT 100",[id(req.params.id)]))));
  router.post("/catalogo/:id/entrada",permitir("movimentar"),rota(async(req,res)=>{
    const pid=id(req.params.id),b=req.body;
    if(!await baseLocal())recusar(409,"A base operacional do Estoque está indisponível.");
    res.json(await transacaoEstoque(run=>operacaoEstoque(run,req.usuario.id,b.chave,["entrada",pid,b],
      ()=>entradaEstoque(run,pid,b,req.usuario))));
  }));
  router.post("/catalogo",permitir("alterar"),rota(async(req,res)=>{
    const b=req.body,nome=texto(b.nome,160,true),ca=texto(b.ca,40),unidade=texto(b.unidade,30,true);
    if(b.entrada!=null&&!req.epi.movimentar)recusar(403,"Sem permissão para registrar entrada de estoque.");
    if(b.id||b.entrada!=null){
      const base=await baseLocal();
      if(b.entrada!=null&&!base)recusar(409,"A base operacional do Estoque está indisponível.");
    }
    const resultado=await transacaoEstoque(async run=>{
      async function salvar(){
        let pid;
        if(b.id){
          pid=id(b.id);
          if(!(await run("SELECT id FROM sst_epi_catalogo WHERE id=? FOR UPDATE",[pid])).length)recusar(404,"EPI não encontrado.");
          await run("UPDATE sst_epi_catalogo SET nome=?,ca=? WHERE id=?",[nome,ca,pid]);
          await atualizarVinculo(run,{id:pid,nome,ca,unidade});
        }else pid=(await run("INSERT INTO sst_epi_catalogo(nome,ca) VALUES(?,?)",[nome,ca])).insertId;
        await run(`INSERT INTO sst_epi_produto(produto_id,fabricante,modelo,categoria,unidade,ativo) VALUES(?,?,?,?,?,?)
          ON DUPLICATE KEY UPDATE fabricante=VALUES(fabricante),modelo=VALUES(modelo),categoria=VALUES(categoria),unidade=VALUES(unidade),ativo=VALUES(ativo)`,
          [pid,texto(b.fabricante,120),texto(b.modelo,120),texto(b.categoria,100),unidade,b.ativo===false?0:1]);
        if(b.entrada!=null)await entradaEstoque(run,pid,b.entrada,req.usuario);
        return {id:pid};
      }
      return (b.chave||b.entrada!=null)?operacaoEstoque(run,req.usuario.id,b.chave,["catalogo",b],salvar):salvar();
    }).catch(e=>{if(e.code==="ER_DUP_ENTRY")recusar(409,"Já existe um equipamento com essa descrição e CA.");throw e;});
    res.json(resultado);
  }));
}
async function enviar(run,r,u,item){
  if(r.anterior){
    const [orig]=await run("SELECT id,estado,usuario_id FROM sst_epi_registros WHERE id=? FOR UPDATE",[r.anterior]);
    if(!orig||String(orig.usuario_id)!==String(r.usuario_id)||!["assinado","pendente","contestado"].includes(orig.estado))recusar(409,"O registro de origem já foi encerrado. Confira o histórico.");
    await run("UPDATE sst_epi_registros SET estado='substituido' WHERE id=?",[orig.id]);
    await evento(run,orig.id,"substituicao",u,"Novo registro "+r.id);
  }
  await baixarEntrega(run,r,item,u);
  await run("UPDATE sst_epi_registros SET estado='pendente' WHERE id=?",[r.id]);
  await evento(run,r.id,"envio",u);
}
gestao.post("/entregas",permitir("lancar"),rota(async(req,res)=>{
  const b=req.body;
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.chave)||!Array.isArray(b.itens)||!b.itens.length||b.itens.length>50)recusar(400,"Selecione de 1 a 50 itens.");
  const uid=id(b.usuario), entrega=instante(b.entrega), observacoes=texto(b.observacoes,1500), local=texto(b.local,200);
  const pedido=hash(JSON.stringify([uid,entrega,observacoes,local,b.itens,b.rascunho===true]));
  if(!b.rascunho)await baseLocal();
  const ids=await transacaoEstoque(async run=>{
    const lote=await run("INSERT INTO sst_epi_lotes(autor_id,chave,pedido_hash) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)",[req.usuario.id,b.chave,pedido]);
    const lid=lote.insertId;
    const [l]=await run("SELECT pedido_hash FROM sst_epi_lotes WHERE id=? FOR UPDATE",[lid]);
    if(l.pedido_hash!==pedido)recusar(409,"Este envio já foi registrado com outros dados.");
    const salvos=await run("SELECT id FROM sst_epi_registros WHERE lote_id=? ORDER BY id",[lid]);
    if(salvos.length)return salvos.map(r=>r.id);
    const pessoa=await dadosPessoa(run,uid);
    if(!pessoa?.ativo)recusar(400,"Selecione um colaborador ativo.");
    const ids=[];
    for(const i of b.itens){
      if(!i||!motivos.includes(i.motivo)||!Number.isInteger(i.quantidade)||i.quantidade<1||i.quantidade>10000)recusar(400,"Quantidade ou motivo inválido.");
      const [produto]=await run(catalogoSQL+" WHERE c.id=? FOR UPDATE",[id(i.produto)]);
      if(!produto?.ativo)recusar(409,"O equipamento precisa estar ativo no catálogo.");
      const anterior=i.anterior?id(i.anterior):null;
      if(anterior && !(await run("SELECT id FROM sst_epi_registros WHERE id=? AND usuario_id=? AND estado IN ('assinado','pendente','contestado')",[anterior,uid])).length)recusar(409,"Registro de origem inválido para este colaborador.");
      if(i.motivo==="Correção de registro"&&!anterior)recusar(400,"Indique o registro a corrigir.");
      const item={...produto,quantidade:i.quantidade,motivo:i.motivo,anterior};
      const ficha=JSON.stringify({modelo:1,empresa:"RodrinoxPro",pessoa,item,entrega,local,observacoes,termo,responsavel:{id:req.usuario.id,nome:req.usuario.nome}});
      const r=await run("INSERT INTO sst_epi_registros(lote_id,usuario_id,estado,ficha,versao,anterior,entrega) VALUES(?,?,'rascunho',?,?,?,?)",[lid,uid,ficha,hash(ficha),anterior,entrega]);
      await evento(run,r.insertId,"criacao",req.usuario);
      if(!b.rascunho)await enviar(run,{id:r.insertId,usuario_id:uid,anterior},req.usuario,item);
      ids.push(r.insertId);
    }
    return ids;
  });
  res.status(201).json({ids});
}));
const visivelPessoal=" AND usuario_id=? AND EXISTS(SELECT 1 FROM sst_epi_eventos e WHERE e.registro_id=sst_epi_registros.id AND e.evento='envio')";
for(const [router,privado] of [[gestao,false],[pessoal,true]]){
  router.get(privado?"/ficha.pdf":"/pessoas/:id/ficha.pdf",rota(async(req,res)=>{
    const uid=privado?req.usuario.id:id(req.params.id);
    const dados=await fichaPessoa(uid,privado);
    const complementos=await q("SELECT id,ficha,prova FROM sst_epi_registros WHERE usuario_id=?"+(privado?visivelPessoal:""),privado?[uid,uid]:[uid]);
    const detalhes=new Map(complementos.map(r=>[String(r.id),parse(r.ficha)]));
    for(const r of dados.registros)r.detalhes=detalhes.get(String(r.id));
    const provas=complementos.filter(r=>r.prova);
    const bytes=await fichaCompleta(dados,new Map(provas.map(r=>[String(r.id),parse(r.prova)])),req.app.locals.portalPublicDir);
    res.attachment("Ficha-Individual-EPI-"+uid+".pdf").type("application/pdf").send(bytes);
  }));
  router.get("/registros/:id",rota(async(req,res)=>{
    const [r]=await q("SELECT id,estado,ficha,versao,baixa,pdf_hash,prova,"+rodadaSql+" rodada FROM sst_epi_registros WHERE id=?"+(privado?visivelPessoal:""),privado?[id(req.params.id),req.usuario.id]:[id(req.params.id)]);
    if(!r)recusar(404,"Registro não encontrado.");
    res.json({...r,ficha:parse(r.ficha),prova:parse(r.prova),eventos:await q("SELECT evento,autor_nome,instante,detalhe FROM sst_epi_eventos WHERE registro_id=? ORDER BY id",[r.id])});
  }));
  router.get("/registros/:id/selfie",rota(async(req,res)=>{
    const [r]=await q(`SELECT s.imagem, JSON_UNQUOTE(JSON_EXTRACT(prova,'$.selfie.sha256')) AS sha
      FROM sst_epi_registros JOIN sst_epi_selfies s ON s.registro_id=sst_epi_registros.id
      WHERE sst_epi_registros.id=?`+(privado?visivelPessoal:""),privado?[id(req.params.id),req.usuario.id]:[id(req.params.id)]);
    if(!r)recusar(404,"Selfie indisponível.");
    if(hash(r.imagem)!==r.sha)recusar(409,"Falha na verificação da selfie.");
    res.type("image/jpeg").send(r.imagem);
  }));
  router.get("/registros/:id/excluidas/:arquivo/pdf",rota(async(req,res)=>{
    const [r]=await q(`SELECT x.pdf,x.pdf_hash FROM sst_epi_assinaturas_excluidas x JOIN sst_epi_registros r ON r.id=x.registro_id
      WHERE r.id=? AND x.id=?`+(privado?" AND r.usuario_id=?":""),[id(req.params.id),id(req.params.arquivo),...(privado?[req.usuario.id]:[])]);
    if(!r)recusar(404,"Comprovante arquivado indisponível.");
    if(hash(r.pdf)!==r.pdf_hash)recusar(409,"Falha na verificação do comprovante.");
    res.attachment("Assinatura-excluida-EPI-"+id(req.params.id)+".pdf").type("application/pdf").send(r.pdf);
  }));
  router.get("/registros/:id/pdf",rota(async(req,res)=>{
    const [r]=await q("SELECT pdf,pdf_hash,ficha,prova FROM sst_epi_registros WHERE id=?"+(privado?visivelPessoal:""),privado?[id(req.params.id),req.usuario.id]:[id(req.params.id)]);
    if(!r?.pdf)recusar(404,"Comprovante indisponível.");
    if(hash(r.pdf)!==r.pdf_hash)recusar(409,"Falha na verificação do comprovante.");
    const rid=id(req.params.id);
    res.set("Cache-Control","private, no-store");
    if(req.query.original==="1")return res.attachment("Ficha-EPI-"+rid+"-original.pdf").type("application/pdf").send(r.pdf);
    try{
      const ficha=parse(Buffer.isBuffer(r.ficha)?r.ficha.toString("utf8"):r.ficha),prova=parse(Buffer.isBuffer(r.prova)?r.prova.toString("utf8"):r.prova);
      if(!ficha?.pessoa||!prova?.tracos)throw new Error("Dados históricos incompletos");
      const [s]=await q("SELECT imagem FROM sst_epi_selfies WHERE registro_id=?",[rid]);
      const imagem=s?.imagem?Buffer.from(s.imagem):undefined;
      if(prova.selfie?.sha256&&(!imagem||hash(imagem)!==prova.selfie.sha256))throw new Error("Evidência fotográfica indisponível ou divergente");
      const bytes=await comprovantePDF(ficha,rid,prova,req.app.locals.portalPublicDir,imagem,{segundaVia:true});
      res.set("X-EPI-Layout","corporativo-v2");
      if(req.query.visualizar==="1")return res.set("Content-Disposition",`inline; filename="Ficha-EPI-${rid}-atualizada.pdf"`).type("application/pdf").send(bytes);
      return res.attachment("Ficha-EPI-"+rid+"-atualizada.pdf").type("application/pdf").send(bytes);
    }catch(err){
      console.error("[EPI] segunda via",rid,err.name,err.code||"",err.message);
      return res.status(422).json({erro:"Não foi possível gerar a segunda via atualizada. O original permanece preservado.",original:req.baseUrl+"/registros/"+rid+"/pdf?original=1"});
    }
  }));
}
gestao.post("/registros/excluir",permitir("excluir"),rota(async(req,res)=>{
  const itens=req.body?.registros;
  if(!Array.isArray(itens)||!itens.length)recusar(400,"Selecione os registros para excluir.");
  const esperados=new Map(itens.map(item=>[id(item?.id),item?.estado]));
  const ids=[...esperados.keys()].sort((a,b)=>a-b);
  const marcadores=ids.map(()=>"?").join(",");
  await transaction(async run=>{
    const registros=await run("SELECT id,estado FROM sst_epi_registros WHERE id IN ("+marcadores+") ORDER BY id FOR UPDATE",ids);
    if(registros.length!==ids.length||registros.some(r=>r.estado!=="excluido"&&r.estado!==esperados.get(Number(r.id)))){
      recusar(409,"Um registro mudou desde a seleção. Reabra a lista antes de excluir.");
    }
    for(const registro of registros){
      if(registro.estado==="excluido")continue;
      await run("UPDATE sst_epi_registros SET estado='excluido' WHERE id=?",[registro.id]);
      await evento(run,registro.id,"exclusao_registro",req.usuario,"Situação anterior: "+registro.estado);
    }
  });
  res.json({ok:true});
}));
gestao.post("/registros/:id/excluir-assinatura",permitir("excluirAssinatura"),rota(async(req,res)=>{
  const rid=id(req.params.id), motivo=texto(req.body?.motivo,1500,true), esperado=texto(req.body?.pdf_hash,64,true);
  const estado=await transaction(async run=>{
    const [r]=await run("SELECT estado,baixa,pdf_hash FROM sst_epi_registros WHERE id=? FOR UPDATE",[rid]);
    if(!r)recusar(404,"Registro não encontrado.");
    if(r.estado==="excluido"||!r.pdf_hash||r.pdf_hash!==esperado)recusar(409,"A assinatura já foi alterada. Atualize a ficha.");
    await run(`INSERT INTO sst_epi_assinaturas_excluidas(registro_id,prova,pdf,pdf_hash,selfie,excluida_em,autor_id,autor_nome,motivo)
      SELECT r.id,r.prova,r.pdf,r.pdf_hash,s.imagem,?,?,?,? FROM sst_epi_registros r
      LEFT JOIN sst_epi_selfies s ON s.registro_id=r.id WHERE r.id=?`,[agora(),req.usuario.id,req.usuario.nome,motivo,rid]);
    const novo=r.estado==="assinado"?(r.baixa?"assinatura_excluida":"pendente"):r.estado;
    await run("DELETE FROM sst_epi_selfies WHERE registro_id=?",[rid]);
    await run("UPDATE sst_epi_registros SET estado=?,prova=NULL,pdf=NULL,pdf_hash=NULL WHERE id=?",[novo,rid]);
    await evento(run,rid,"exclusao_assinatura",req.usuario,motivo);
    if(novo==="pendente")await evento(run,rid,"reenvio",req.usuario,"Nova assinatura solicitada após exclusão.");
    return novo;
  });
  res.json({estado});
}));
gestao.post("/registros/:id/excluir-pendente",permitir("excluir"),rota(async(req,res)=>{
  const rid=id(req.params.id),motivo=texto(req.body?.justificativa,1500,true);
  await transacaoEstoque(async run=>{
    const [r]=await run("SELECT id,estado FROM sst_epi_registros WHERE id=? FOR UPDATE",[rid]);
    if(!r)recusar(404,"Registro não encontrado.");
    if(r.estado!=="pendente")recusar(409,"A solicitação já foi assinada ou atualizada.");
    await run("UPDATE sst_epi_registros SET estado='cancelado' WHERE id=?",[rid]);
    await evento(run,rid,"cancelar",req.usuario,"Solicitação excluída: "+motivo);
  });
  res.json({ok:true});
}));
gestao.post("/registros/:id/:acao",permitir("alterar"),rota(async(req,res)=>{
  const acao=req.params.acao;
  if(acao==="enviar")await baseLocal();
  await transacaoEstoque(async run=>{
    const [r]=await run("SELECT id,usuario_id,estado,anterior,baixa,entrega,pdf_hash,ficha FROM sst_epi_registros WHERE id=? FOR UPDATE",[id(req.params.id)]);
    if(!r)recusar(404,"Registro não encontrado.");
    if(acao==="enviar"&&r.estado==="rascunho")return enviar(run,r,req.usuario,parse(r.ficha).item);
    if(acao==="reenviar"&&r.estado==="pendente")return evento(run,r.id,"reenvio",req.usuario,"Solicitação reapresentada no Meu RH");
    const detalhe=texto(req.body.justificativa,1500,true);
    if(acao==="cancelar"&&["rascunho","pendente","contestado"].includes(r.estado)){
      await run("UPDATE sst_epi_registros SET estado='cancelado' WHERE id=?",[r.id]);
    }else if(acao==="baixa"&&r.estado!=="excluido"&&r.pdf_hash&&!r.baixa){
      const data=instante(req.body.data);
      if(data<r.entrega||data>agora())recusar(400,"Confira a data da baixa.");
      await run("UPDATE sst_epi_registros SET baixa=? WHERE id=?",[data,r.id]);
    }else recusar(409,"Ação indisponível para este registro.");
    await evento(run,r.id,acao,req.usuario,detalhe);
  });res.json({ok:true});
}));
pessoal.post("/registros/:id/contestar",rota(async(req,res)=>{
  const detalhe=texto(req.body.justificativa,1500,true);
  await transaction(async run=>{
    const r=await run("UPDATE sst_epi_registros SET estado='contestado' WHERE id=? AND usuario_id=? AND estado='pendente' AND versao=?",[id(req.params.id),req.usuario.id,texto(req.body.versao,64,true)]);
    if(!r.affectedRows)recusar(409,"Esta solicitação já foi atualizada.");
    await evento(run,id(req.params.id),"contestacao",req.usuario,detalhe);
  });res.json({ok:true});
}));
const limite=rateLimit({windowMs:15*60000,limit:8,skipSuccessfulRequests:true,keyGenerator:req=>String(req.usuario.id),message:{erro:"Aguarde para tentar confirmar sua senha novamente."}});
const uploadSelfie=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:512*1024,fields:1,fieldSize:100*1024,parts:3}}).single("selfie");
function receberSelfie(req,res,next){
  if(!req.is("multipart/form-data"))return res.status(400).json({erro:"A selfie é obrigatória. Atualize a página e tire a foto antes de assinar."});
  uploadSelfie(req,res,err=>{
    if(err)return res.status(err.code==="LIMIT_FILE_SIZE"?413:400).json({erro:"Não foi possível receber a selfie. Tire a foto novamente."});
    next();
  });
}
async function prepararSelfie(arquivo){
  if(!arquivo?.length||arquivo[0]!==255||arquivo[1]!==216)recusar(400,"Tire uma selfie válida antes de assinar.");
  try{
    const imagem=sharp(arquivo,{limitInputPixels:4_000_000,failOn:"warning"});
    const meta=await imagem.metadata();
    if(meta.format!=="jpeg"||Math.min(meta.width,meta.height)<96)throw Error();
    return await imagem.rotate().resize({width:800,height:800,fit:"inside",withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
  }catch{recusar(400,"Selfie inválida. Tire a foto novamente.");}
}
function assinar(presencial){return rota(async(req,res)=>{
  if(!req.file)recusar(400,"Tire sua selfie antes de confirmar a assinatura.");
  let dados;
  try{dados=JSON.parse(req.body.assinatura);}catch{recusar(400,"Dados da assinatura inválidos.");}
  const {senha,tracos,versao,aceito}=dados||{},rid=id(req.params.id);
  if(aceito!==true||!validarTraco(tracos)||typeof senha!=="string"||!senha||senha.length>512)recusar(400,"Confirme o termo, desenhe sua assinatura e informe sua senha.");
  const [r]=await q("SELECT id,usuario_id,estado,ficha,versao,"+rodadaSql+" rodada FROM sst_epi_registros WHERE id=?"+(presencial?"":" AND usuario_id=?"),presencial?[rid]:[rid,req.usuario.id]);
  if(!r)recusar(404,"Registro não encontrado.");
  if(Number(dados.rodada??0)!==Number(r.rodada)||r.estado!=="pendente"||r.versao!==versao||hash(r.ficha)!==versao)recusar(409,"A ficha foi atualizada. Confira o registro novamente.");
  const uid=r.usuario_id;
  const selfie=await prepararSelfie(req.file.buffer);
  const [u]=await q("SELECT id,nome,email,senha_hash,auth_revision,ativo,senha_provisoria,bloqueado_ate FROM usuarios WHERE id=?",[uid]);
  if(!u?.ativo||(!u.email&&u.senha_provisoria)||new Date(u.bloqueado_ate)>new Date())recusar(403,"Conta indisponível para assinatura.");
  let ok;
  try{ok=u.email?await validarSenhaHostinger(u.email,senha):!!u.senha_hash&&Buffer.byteLength(senha)<=72&&await bcrypt.compare(senha,u.senha_hash);}
  catch{recusar(503,"Não foi possível validar a senha agora.");}
  if(!ok)recusar(401,"Senha incorreta.");
  const prova={registro:rid,versao,usuario:u.id,nome:u.nome,instante:agora(),metodo:u.email?"Senha corporativa":"Senha do portal",ip:req.ip||"",agente:String(req.get("user-agent")||"").slice(0,500),tracos,selfie:{tipo:"image/jpeg",sha256:hash(selfie)}};
  if(presencial){prova.modalidade="presencial";prova.coletor={id:req.usuario.id,nome:req.usuario.nome};}
  prova.evidencia=hash(JSON.stringify(prova));
  const pdf=await comprovantePDF(parse(r.ficha),rid,prova,req.app.locals.portalPublicDir,selfie);
  await transaction(async run=>{
    const [atual]=await run("SELECT ativo,email,auth_revision FROM usuarios WHERE id=? FOR UPDATE",[uid]);
    if(!atual?.ativo||atual.email!==u.email||atual.auth_revision!==u.auth_revision)recusar(409,"A conta foi atualizada. Entre novamente.");
    const result=await run("UPDATE sst_epi_registros SET estado='assinado',prova=?,pdf=?,pdf_hash=? WHERE id=? AND usuario_id=? AND estado='pendente' AND versao=? AND "+rodadaSql+"=?",[JSON.stringify(prova),pdf,hash(pdf),rid,uid,versao,r.rodada]);
    if(!result.affectedRows)recusar(409,"A solicitação já foi atualizada.");
    await run("INSERT INTO sst_epi_selfies(registro_id,imagem) VALUES(?,?)",[rid,selfie]);
    await evento(run,rid,"assinatura",u,prova.evidencia);
  });res.json({ok:true,evidencia:prova.evidencia});
});}
pessoal.post("/registros/:id/assinar",limite,receberSelfie,assinar(false));
gestao.post("/registros/:id/assinatura-presencial/confirmar",permitir("lancar"),limite,receberSelfie,assinar(true));
