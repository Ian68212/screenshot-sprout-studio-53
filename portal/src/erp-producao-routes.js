import { emitenteProducao as emitente } from "./emitente-producao.js";
import { randomInt, randomUUID } from "node:crypto";
import multer from "multer";
import { q, pool, transaction, auditar } from "./db.js";
import { abrirA1, ErroHomologacao } from "./nfe-a1.js";
import { signInvoice, processProduction, exchangeProduction, statusResult, transportError } from "./nfe-homologacao.js";
import { notaProducao, cancelamentoConsultado, chaveArquivada, modeloDeVenda, concluirModelo } from "./nfe-producao.js";
import { mountEnvioPreparacoes, fichaFiscalEditavel } from "./nfe-preparacao-routes.js";
import { credencialProducaoPersistida } from "./nfe-certificado-producao.js";
import { validarNfeXsd } from "./nfe-validacao-xsd.js";

import { alterar, falhar, obter, prepararOficina } from "./oficina/base.js";
import { prepararNfeDaOficina, revisarDocumento, saldoRemessas } from "./oficina/financeiro.js";
import { podeAcessarMenu } from "./menu-permissoes.js";
import { moduleActions } from "./module-actions.js";

async function exigirOficina(usuario) {
  if (!(await podeAcessarMenu(usuario, "emissao-notas")) ||
      !(await moduleActions(usuario, "emissao-notas")).emitir)
    falhar(403, "Permissão de emissão fiscal necessária.");
}

const base="/fiscal/producao";
// Marco externo atualizado pelas telas de autorização apresentadas pelo
// administrador em 13/12/2026: NF-e 477 para FGB emitida no Bling.
// Restrito à NF-e modelo 55 de produção do emitente configurado, série 1.
// Não importa protocolo nem marca como autorizada a reserva local para DCR.
const ultimoExternoSerie1=477;
export function proximoNumeroSerie1(historico,local){
  return Math.max(ultimoExternoSerie1,Number(historico)||0,Number(local)||0)+1;
}
function validarMarco(serie,numero){
  if(Number(serie)===1 && Number(numero)<=ultimoExternoSerie1)
    throw new ErroHomologacao("NUMERACAO_EXTERNA","Série 1: a última emissão externa informada é 477. Utilize o próximo número disponível a partir de 478.",409);
}
let reservasSchema;
export async function prepararReservaManual(){
 await tabela();
 return reservasSchema??=(async()=>{
  await q("CREATE TABLE IF NOT EXISTS rp_nfe_sequencia_lock (cnpj CHAR(14) PRIMARY KEY) ENGINE=InnoDB");
  await q("CREATE TABLE IF NOT EXISTS rp_nfe_reserva_manual (cnpj CHAR(14) NOT NULL, numero INT UNSIGNED NOT NULL, preparacao BIGINT UNSIGNED NOT NULL UNIQUE, chave_fiscal CHAR(44) NULL, PRIMARY KEY(cnpj,numero)) ENGINE=InnoDB");
  await q("CREATE TABLE IF NOT EXISTS rp_nfe_preparacao_envio (preparacao BIGINT UNSIGNED PRIMARY KEY, versao INT NOT NULL, revisao CHAR(64) CHARACTER SET ascii NOT NULL, chave CHAR(44) CHARACTER SET ascii NOT NULL UNIQUE, xml_hash CHAR(64) CHARACTER SET ascii NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");
 })().catch(e=>{reservasSchema=null;throw e;});
}
export async function bloquearSequencia(run,cnpj){
 await run("INSERT IGNORE INTO rp_nfe_sequencia_lock(cnpj) VALUES(?)",[cnpj]);
 await run("SELECT cnpj FROM rp_nfe_sequencia_lock WHERE cnpj=? FOR UPDATE",[cnpj]);
}
export async function proximoManual(run,cnpj,hist){
 const [local]=await run("SELECT COALESCE(MAX(numero),0) ultimo FROM rp_nfe_producao WHERE cnpj=? AND serie=1",[cnpj]);
 const [reservado]=await run("SELECT COALESCE(MAX(numero),0) ultimo FROM rp_nfe_reserva_manual WHERE cnpj=?",[cnpj]);
 return proximoNumeroSerie1(hist.series.get(1),Math.max(Number(local?.ultimo)||0,Number(reservado?.ultimo)||0));
}
export async function historicoParaReserva(cnpj){await prepararReservaManual();return historico(cnpj);}
async function validarNovaNumeracao(run,cnpj,hist,serie,numero){
  validarMarco(serie,numero);
  if(Number(serie)!==1)return;
  const proximo=await proximoManual(run,cnpj,hist);
  if(Number(numero)!==proximo)
    throw new ErroHomologacao("NUMERO_SEQUENCIAL","Próximo número disponível da série 1 na base local: "+proximo+". Atualize a numeração do XML e confira a última emissão externa.",409);
}
const arquivo=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:900000,fields:4,fieldSize:18000,parts:5}});
const resenha="chave,serie,numero,destinatario,valor,estado,codigo,motivo,protocolo,hash";
let schema, cache;
async function tabela(){
  return schema ??= q(`CREATE TABLE IF NOT EXISTS rp_nfe_producao (
    chave CHAR(44) CHARACTER SET ascii PRIMARY KEY, cnpj CHAR(14) CHARACTER SET ascii NOT NULL,
    serie SMALLINT UNSIGNED NOT NULL, numero INT UNSIGNED NOT NULL, hash CHAR(64) CHARACTER SET ascii NOT NULL,
    xml MEDIUMTEXT NOT NULL, assinada MEDIUMTEXT, autorizada MEDIUMTEXT, protocolo VARCHAR(20), codigo VARCHAR(4),
    motivo VARCHAR(250), destinatario VARCHAR(180) NOT NULL, valor DECIMAL(15,2) NOT NULL,
    estado VARCHAR(24) NOT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY numeracao(cnpj,serie,numero)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(()=>q(`CREATE TABLE IF NOT EXISTS rp_nfe_producao_revisao (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(44) CHARACTER SET ascii NOT NULL, assinada MEDIUMTEXT NOT NULL,
    codigo VARCHAR(4), motivo VARCHAR(250), autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)).then(()=>q(`CREATE TABLE IF NOT EXISTS rp_nfe_cancelamento (
    chave CHAR(44) CHARACTER SET ascii PRIMARY KEY, protocolo VARCHAR(20) NOT NULL, evento MEDIUMTEXT NOT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)).then(async()=>{
    // cStat também admite quatro dígitos nas versões atuais do leiaute.
    for(const name of ["rp_nfe_producao","rp_nfe_producao_revisao"]){
      const [column]=await q("SHOW COLUMNS FROM "+name+" LIKE 'codigo'");
      if(String(column?.Type).toLowerCase()==="varchar(3)")await q("ALTER TABLE "+name+" MODIFY codigo VARCHAR(4) NULL");
    }
  }).catch(e=>{schema=undefined;throw e;});
}
async function historico(cnpj){
  const [top]=await q("SELECT COALESCE(MAX(id),0) id FROM rp_hist_documento WHERE modulo='nfe'");
  if(cache?.cnpj===cnpj && cache.id===top.id)return cache;
  const series=new Map(), usadas=new Set(), documentos=new Map();
  let last=0;
  while(last<top.id){
    const rows=await q("SELECT id,arquivo FROM rp_hist_documento WHERE modulo='nfe' AND id>? AND id<=? AND LOWER(nome) LIKE '%.xml' ORDER BY id LIMIT 40",[last,top.id]);
    if(!rows.length)break;
    for(const row of rows){
      last=row.id;
      const text=row.arquivo.toString("utf8");
      if(!text.includes("nfeProc"))continue;
      const item=chaveArquivada(text,cnpj);
      if(item){documentos.set(item.serie+"/"+item.numero, row.id);usadas.add(item.serie+"/"+item.numero);series.set(item.serie,Math.max(item.numero,series.get(item.serie)||0));}
    }
  }
  cache={cnpj,id:top.id,series,usadas,documentos};
  return cache;
}
const erro=(req,res,error)=>{
  if(error.oficina)return res.status(error.status).json({erro:error.message});
  if(error instanceof ErroHomologacao)return res.status(error.status).json({erro:error.message,codigo:error.codigo,...(error.pendencias?{pendencias:error.pendencias}:{})});
  if(/^NFEXSD_/.test(error.codigo||""))return res.status(error.status||422).json({erro:error.message,codigo:error.codigo,...(error.pendencias?{pendencias:error.pendencias}:{})});
  if(error.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"A série e o número já pertencem a outra nota. Atualize a lista."});
  const ref=randomUUID().slice(0,8);
  console.warn("[nfe-producao]",{ref,codigo:error.code || error.name});
  return res.status(500).json({erro:"A operação não foi confirmada. Consulte o registro pela mesma chave. Referência "+ref+"."});
};
const handle=fn=>async(req,res)=>{try{return await fn(req,res);}catch(e){return erro(req,res,e);}};
async function receber(mw,req,res){
  const error=await new Promise(resolve=>mw(req,res,resolve));
  if(error)throw new ErroHomologacao("ARQUIVO","Selecione o arquivo correto de até 900 KB.");
}
export function mountProducao(router,wrap){
  mountEnvioPreparacoes(router,wrap,{q,transaction,auditar,preparar:prepararReservaManual,emitente,historico,bloquearSequencia,proximoManual,ultimoExterno:ultimoExternoSerie1});
  router.get(base,wrap(handle(async(_req,res)=>{
    await prepararReservaManual(); const cnpj=await emitente(), hist=await historico(cnpj);
    const registros=await q("SELECT "+resenha+",xml,criado_em,(assinada IS NOT NULL) assinada,(SELECT preparacao FROM rp_nfe_preparacao_envio e WHERE e.chave=rp_nfe_producao.chave) preparacao FROM rp_nfe_producao WHERE cnpj=? ORDER BY criado_em DESC,chave DESC LIMIT 100",[cnpj]);
    const notas=registros.map(({xml,assinada,...n})=>{const fichaEditavel=fichaFiscalEditavel({...n,assinada});try{const d=notaProducao(xml,cnpj);return {...n,fichaEditavel,data:d.data,natureza:d.natureza,documento:d.documento};}catch{return {...n,fichaEditavel};}});
    const locais=await q("SELECT serie,MAX(numero) ultimo FROM rp_nfe_producao WHERE cnpj=? GROUP BY serie",[cnpj]);
    const proximo=await proximoManual(q,cnpj,hist);
    res.json({cnpj,notas,series:[...new Set([1,...hist.series.keys(),...locais.map(l=>Number(l.serie))])].map(serie=>({
      serie,historico:hist.series.get(serie)||0,local:locais.find(l=>Number(l.serie)===serie)?.ultimo||0,
      ...(serie===1?{ultimoExterno:ultimoExternoSerie1,proximo}:{})}))});
  })));
  router.post(base+"/modelo",wrap(handle(async(req,res)=>{
    const cnpj=await emitente(),hist=await historico(cnpj);
    const {serieOrigem,numeroOrigem,serie,numero,frete,pagamento,complemento=""}=req.body || {};
    if(!Number.isSafeInteger(numeroOrigem)||!Number.isSafeInteger(serieOrigem)||typeof complemento!=="string"||complemento.length>5000)return res.sendStatus(400);
    await prepararReservaManual();
    await validarNovaNumeracao(q,cnpj,hist,serie,numero);
    if(hist.usadas.has(serie+"/"+numero))throw new ErroHomologacao("NUMERO_OCUPADO","O número escolhido já consta no histórico.",409);
    const id=hist.documentos.get(serieOrigem+"/"+numeroOrigem);
    if(!id)throw new ErroHomologacao("ORIGEM","A série e o número de referência não foram encontrados no arquivo de NF-e da Rodrinox.",404);
    const [ref]=await q("SELECT arquivo FROM rp_hist_documento WHERE id=?",[id]);
    const stamp=new Date(Date.now()-3*3600000).toISOString().slice(0,19)+"-03:00";
    const raw=modeloDeVenda(ref.arquivo.toString("utf8"),cnpj,serie,numero,String(randomInt(10000000,100000000)),stamp);
    res.json({xml:concluirModelo(raw,cnpj,frete,pagamento,complemento)});
  })));
  router.post(base+"/rascunhos",wrap(handle(async(req,res)=>{
    await receber(arquivo.single("nota"),req,res);
    const cnpj=await emitente(), nota=notaProducao(req.file?.buffer.toString("utf8"),cnpj);
    const hist=await historico(cnpj);
    if(hist.usadas.has(nota.serie+"/"+nota.numero))return res.status(409).json({erro:"Esta numeração já consta no histórico fiscal importado."});
    await prepararReservaManual();
    await prepararOficina();
    let pedido;
    if (req.body.oficina) {
      try { pedido=JSON.parse(req.body.oficina); } catch { falhar(422, "Confira os dados da oficina."); }
      if (!pedido || !pedido.os || !pedido.chave) falhar(422, "Confira os dados da oficina.");
      await exigirOficina(req.usuario);
    }
    let documento;
    await transaction(async run=>{
      if (pedido) await obter(run,pedido.os,true);
      if(nota.serie===1)await bloquearSequencia(run,cnpj);
      const [reserva]=nota.serie===1?await run("SELECT preparacao,chave_fiscal FROM rp_nfe_reserva_manual WHERE cnpj=? AND numero=? FOR UPDATE",[cnpj,nota.numero]):[];
      if(req.body.preparacao||reserva&&!reserva.chave_fiscal){
       if(!reserva||String(reserva.preparacao)!==String(req.body.preparacao)||pedido)throw new ErroHomologacao("RESERVA_MANUAL","Abra o pré-cadastro reservado desta nota e utilize Vincular XML fiscal.",409);
       const [pre]=await run("SELECT dados FROM rp_fiscal_preparacao WHERE id=? FOR UPDATE",[reserva.preparacao]);
       const d=pre&&JSON.parse(pre.dados);if(!d||!d.documento||String(d.documento).replace(/\D/g,"")!==String(nota.documento).replace(/\D/g,""))throw new ErroHomologacao("DESTINATARIO","Destinatário do XML diverge do pré-cadastro reservado. Confira a nota.",409);
       if(reserva.chave_fiscal&&reserva.chave_fiscal!==nota.chave)throw new ErroHomologacao("RESERVA_MANUAL","Pré-cadastro já vinculado a outra chave.",409);
      }
      const [old]=await run("SELECT chave,hash,estado FROM rp_nfe_producao WHERE cnpj=? AND serie=? AND numero=? FOR UPDATE",[cnpj,nota.serie,nota.numero]);
      if(!old&&!reserva) await validarNovaNumeracao(run,cnpj,hist,nota.serie,nota.numero);
      else if(old&&old.hash!==nota.hash) validarMarco(nota.serie,nota.numero);
      if(old?.hash!==nota.hash && old){
        const [generated]=await run("SELECT preparacao FROM rp_nfe_preparacao_envio WHERE chave=?",[old.chave]);
        if(generated)throw new ErroHomologacao("REVISAO_FICHA","Esta nota foi gerada pela ficha do portal. Use Revisar dados para corrigir seus campos e preservar a conferência fiscal.",409);
        const [vinculo] = await run("SELECT os FROM of_documento WHERE chave_oficial=?", [old.chave]);
        if(vinculo && (!pedido || Number(pedido.os)!==vinculo.os || old.chave!==nota.chave))
          falhar(409,"Corrija a NF-e pelo mesmo documento da OS, mantendo a chave reservada.");
      }
      if(pedido) {
        const [vinculo]=await run("SELECT os FROM of_documento WHERE chave_oficial=?", [nota.chave]);
        if(old && !["rascunho","rejeitada"].includes(old.estado) && !vinculo)
          falhar(409,"Use um XML novo para esta emissão. A nota informada já foi processada.");
        const resultado=await alterar(run,pedido.os,pedido,req.usuario,"preparar-nfe",
          async os=>({documento:await prepararNfeDaOficina(run,os,nota,pedido),hash:nota.hash}));
        if (resultado.hash!==nota.hash) falhar(409,"Identificador de operação já utilizado.");
        documento=resultado.documento;
      }
      if(old?.hash===nota.hash){if(reserva&&!reserva.chave_fiscal)await run("UPDATE rp_nfe_reserva_manual SET chave_fiscal=? WHERE preparacao=?",[nota.chave,reserva.preparacao]);return;}
      if(old && (!["rascunho","rejeitada"].includes(old.estado) || old.hash!==req.body.substituir))
        throw new ErroHomologacao("NUMERO_RESERVADO","Série e número já reservados. Abra o rascunho existente para revisá-lo.",409);
      if(old){
        if(old.estado==="rejeitada")await run("INSERT INTO rp_nfe_producao_revisao(chave,assinada,codigo,motivo,autor) SELECT chave,assinada,codigo,motivo,autor FROM rp_nfe_producao WHERE chave=?",[old.chave]);
        await run("DELETE FROM rp_nfe_producao WHERE chave=?",[old.chave]);
      }
      await run("INSERT INTO rp_nfe_producao(chave,cnpj,serie,numero,hash,xml,destinatario,valor,autor,estado) VALUES(?,?,?,?,?,?,?,?,?,'rascunho')",
        [nota.chave,cnpj,nota.serie,nota.numero,nota.hash,nota.xml,nota.destinatario,nota.valor,req.usuario.id]);
      if(reserva)await run("UPDATE rp_nfe_reserva_manual SET chave_fiscal=? WHERE preparacao=?",[nota.chave,reserva.preparacao]);
      await auditar(req.usuario.id,"nfe_producao_rascunho",nota.chave,req.ip,run);
    });
    const {xml,...dados}=nota;res.json({...dados,documentoOficina:documento});
  })));
  router.get(base+"/notas/:chave",wrap(handle(async(req,res)=>{
    await prepararReservaManual(); const [r]=await q("SELECT "+resenha+",xml,(assinada IS NOT NULL) assinada,(SELECT preparacao FROM rp_nfe_preparacao_envio e WHERE e.chave=rp_nfe_producao.chave) preparacao FROM rp_nfe_producao WHERE cnpj=? AND chave=?",[await emitente(),req.params.chave]);
    if(!r)return res.sendStatus(404);
    const {xml,assinada,...info}=r, nota=notaProducao(xml,r.chave.slice(6,20));
    res.json({...info,fichaEditavel:fichaFiscalEditavel({...info,assinada}),documento:nota.documento,itens:nota.itens,natureza:nota.natureza});
  })));
  router.get(base+"/notas/:chave/xml",wrap(handle(async(req,res)=>{
    await tabela();const [r]=await q("SELECT xml,autorizada FROM rp_nfe_producao WHERE cnpj=? AND chave=?",[await emitente(),req.params.chave]);
    if(!r)return res.sendStatus(404);
    res.attachment(req.params.chave+(r.autorizada?"-procNFe.xml":"-rascunho.xml")).type("application/octet-stream").send(r.autorizada||r.xml);
  })));
  router.post(base+"/operar/:op",wrap(handle(async(req,res)=>{
    const op=req.params.op;
    if(!["status","consultar","autorizar"].includes(op))return res.sendStatus(404);
    await receber(arquivo.single("certificado"),req,res);
    return operarProducao(req,res,op);
  })));
}

export async function operarProducao(req,res,op,rapida=false){
    let pfx=req.file?.buffer,identity,connection,locked=false,lock;
    try{
      if(op==="autorizar" && req.body?.confirmar!=="1")throw new ErroHomologacao("CONFIRMACAO","Confirme o envio da nota selecionada.",400);
      const credential=await credencialProducaoPersistida(pfx,req.body);
      pfx=credential.pfx;
      identity=abrirA1(pfx,credential.senha);
      const call=async(operacao,xml)=>{
        try{return await exchangeProduction(operacao,xml,identity);}catch(e){throw transportError(e);}
      };
      if(op==="status"){
        const result=statusResult(await call("status",'<consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>1</tpAmb><cUF>35</cUF><xServ>STATUS</xServ></consStatServ>'));
        if(result.uf!=="35")throw new ErroHomologacao("UF","A resposta de produção não identifica São Paulo.",502);
        return res.json(result);
      }
      const {chave,hash}=req.body;
      if(!/^\d{44}$/.test(chave||"") || !/^[a-f0-9]{64}$/.test(hash||""))return res.sendStatus(400);
      await tabela();const cnpj=await emitente(),hist=await historico(cnpj);
      connection=await pool.getConnection();
      lock="rp_prod:"+chave;
      const run=async(sql,params)=>(await connection.execute(sql,params))[0];
      const [l]=await run("SELECT GET_LOCK(?,0) ok",[lock]); locked=Number(l.ok)===1;
      if(!locked)return res.status(409).json({erro:"Outra operação já está em andamento para esta chave."});
      const [r]=await run("SELECT * FROM rp_nfe_producao WHERE cnpj=? AND chave=?",[cnpj,chave]);
      if(!r)return res.sendStatus(404);
      if(rapida && (r.assinada || r.estado!=="rascunho"))op="consultar";
      if(r.hash!==hash)return res.status(409).json({erro:"O rascunho mudou. Confira a versão atual."});
      await prepararOficina();
      const [vinculo]=await run("SELECT id,os,tipo FROM of_documento WHERE chave_oficial=?",[chave]);
      if(vinculo){
        await exigirOficina(req.usuario);
        const os=await obter(run,vinculo.os);
        if(op==="autorizar" && os.fase!=="Concluída" && !(os.fase==="Entregue" && vinculo.tipo==="NF-e"))
          falhar(409,"A OS precisa estar em Aguardando coleta para emitir a nota.");
        const doc=await revisarDocumento(run,os,{doc:vinculo.id,chaveFiscal:chave});
        if(op==="autorizar" && doc.tipo==="NF-e")await saldoRemessas(run,os.id);
      }
      if (r.protocolo && r.estado!=="cancelada" && op==="consultar") {
        const resposta = await call("consulta",'<consSitNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>1</tpAmb><xServ>CONSULTAR</xServ><chNFe>'+chave+'</chNFe></consSitNFe>');
        const cancelamento = cancelamentoConsultado(resposta, chave);
        if (cancelamento) {
          await connection.beginTransaction();
          try {
            await run("INSERT INTO rp_nfe_cancelamento(chave,protocolo,evento) VALUES(?,?,?) ON DUPLICATE KEY UPDATE protocolo=VALUES(protocolo),evento=VALUES(evento)",[chave,cancelamento.protocolo,cancelamento.xml]);
            await run("UPDATE rp_nfe_producao SET estado='cancelada',codigo=?,motivo=? WHERE chave=?", [cancelamento.codigo,cancelamento.mensagem,chave]);
            await connection.commit();
          } catch(e) {await connection.rollback(); throw e;}
          return res.json({codigo:cancelamento.codigo,mensagem:cancelamento.mensagem,protocolo:cancelamento.protocolo});
        }
        const atual=statusResult(resposta);
        return res.json({...atual,protocolo:["100","150"].includes(atual.codigo) ? r.protocolo : null});
      }
      if(r.protocolo)return res.json({codigo:r.codigo,mensagem:r.motivo,protocolo:r.protocolo});
      if(op==="autorizar") validarMarco(r.serie,r.numero);
      if(op==="autorizar" && hist.usadas.has(r.serie+"/"+r.numero))return res.status(409).json({erro:"Esta numeração consta no histórico fiscal importado."});
      if(!r.assinada && op==="consultar")return res.status(409).json({erro:"Este rascunho ainda não foi enviado."});
      const assinada=r.assinada || signInvoice(notaProducao(r.xml,cnpj),identity);
      if(op==="autorizar"){
        await validarNfeXsd(assinada);
        const claim=await run("UPDATE rp_nfe_producao SET assinada=?,estado='em_consulta' WHERE chave=? AND hash=?",[assinada,chave,hash]);
        if(!claim.affectedRows)return res.status(409).json({erro:"O rascunho mudou. Reabra a nota."});
      }
      let transmitida=false;
      const result=await processProduction(assinada,chave,identity,op==="autorizar",async(acao,xml)=>{
        if(acao==="autorizar")transmitida=true;
        return call(acao,xml);
      });
      // Duplicidade, processamento ou retorno incerto devem manter o XML assinado.
      const rejeicao=transmitida && ["215","225","590","591","610","629","630","696","778","806"].includes(result.codigo);
      const estado=result.autorizada?"autorizada":rejeicao?"rejeitada":"pendente";
      if(op==="consultar" && r.estado==="rejeitada" && result.codigo==="217")return res.json(result);
      await run("UPDATE rp_nfe_producao SET estado=?,autorizada=?,protocolo=?,codigo=?,motivo=? WHERE chave=? AND hash=?",[estado,result.xml||null,result.protocolo||null,result.codigo,(result.mensagem||"").slice(0,250),chave,hash]);
      await auditar(req.usuario.id,"nfe_producao_"+op,chave+"/"+result.codigo,req.ip,run);
      const {xml,...info}=result;res.json(info);
    }finally{
      identity?.key.fill(0);pfx?.fill(0);if(req.body)delete req.body.senha;
      if(connection){
        try{if(locked)await connection.execute("SELECT RELEASE_LOCK(?)",[lock]);connection.release();}
        catch{connection.destroy();}
      }
    }
}
