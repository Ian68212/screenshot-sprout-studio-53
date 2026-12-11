import {modelo,personalizar,hash,readIdentity} from "./sst-via-digital.js";
import {dadosPessoa} from "./epi/routes.js";
import {Router} from "express";
import {q,transaction,auditar} from "./db.js";
import {moduleActions,requireAction} from "./module-actions.js";
import {iniciarEpi} from "./epi/schema.js";

const router=Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(err=>err instanceof Falha?res.status(err.status).json({erro:err.message}):next(err));
class Falha extends Error {constructor(status,msg){super(msg);this.status=status;}}
const idValido=n=>Number.isSafeInteger(n)&&n>0;
export const pastaColaboradores="Documentos para colaboradores";
let inicializacao;
function iniciar(){
  return inicializacao??=(async()=>{
    await q(`CREATE TABLE IF NOT EXISTS sst_pasta_colaboradores (documento_id BIGINT PRIMARY KEY, incluido TINYINT NOT NULL) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_documento_assinaturas_excluidas (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, documento_id BIGINT NOT NULL, usuario_id BIGINT NOT NULL,
      assinado_em DATETIME NOT NULL, evidencia CHAR(64), provas MEDIUMBLOB, titulo VARCHAR(200) NOT NULL,
      excluida_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, excluida_por BIGINT NOT NULL, INDEX(documento_id,usuario_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sst_publicos (id INT AUTO_INCREMENT PRIMARY KEY,nome VARCHAR(100) NOT NULL UNIQUE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await q(`CREATE TABLE IF NOT EXISTS sst_publico_cargos (publico_id INT NOT NULL,cargo_id INT NOT NULL,
      PRIMARY KEY(publico_id,cargo_id), FOREIGN KEY(publico_id) REFERENCES sst_publicos(id) ON DELETE CASCADE) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS sst_envios_documentos (documento_id BIGINT NOT NULL,usuario_id BIGINT NOT NULL,
      solicitado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, autor_id BIGINT NOT NULL, publico VARCHAR(120) NOT NULL,
      PRIMARY KEY(documento_id,usuario_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e=>{inicializacao=null;throw e;});
}
router.use(wrap(async(_req,_res,next)=>{await iniciar();next();}));
router.get("/pendentes",wrap(async(req,res)=>{
  await iniciarEpi();
  const u=req.usuario,docs=req.gestorDocumentosSst,a=await moduleActions(u,"seguranca"),epis=a.fichas||a.entregas;
  const [documentos,entregas]=await Promise.all([
    q(`SELECT 'documento' tipo,d.id,d.titulo,a.usuario_id,COALESCE(u.nome,CONCAT('Colaborador #',a.usuario_id)) colaborador,
      c.nome funcao,m.solicitado_em FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id
      LEFT JOIN usuarios u ON u.id=a.usuario_id LEFT JOIN cargos c ON c.id=u.cargo_id
      LEFT JOIN sst_envios_documentos m ON m.documento_id=d.id AND m.usuario_id=a.usuario_id
      WHERE d.arquivado_em IS NULL AND a.assinado_em IS NULL`+(docs?"":" AND a.usuario_id=?"),docs?[]:[u.id]),
    q(`SELECT 'epi' tipo,r.id,JSON_UNQUOTE(JSON_EXTRACT(r.ficha,'$.item.nome')) titulo,r.usuario_id,
      JSON_UNQUOTE(JSON_EXTRACT(r.ficha,'$.pessoa.nome')) colaborador,JSON_UNQUOTE(JSON_EXTRACT(r.ficha,'$.pessoa.funcao')) funcao,
      (SELECT MAX(e.instante) FROM sst_epi_eventos e WHERE e.registro_id=r.id AND e.evento IN ('envio','reenvio')) solicitado_em
      FROM sst_epi_registros r WHERE r.estado='pendente'`+(epis?"":" AND r.usuario_id=?"),epis?[]:[u.id])
  ]);
  res.json({items:[...documentos,...entregas].sort((x,y)=>x.colaborador.localeCompare(y.colaborador,"pt-BR")||x.titulo.localeCompare(y.titulo,"pt-BR")),podeExcluir:a.excluir});
}));
router.use((req,res,next)=>req.gestorDocumentosSst?next():res.sendStatus(403));
router.get("/pasta",wrap(async(req,res)=>{
  const documentos=await q(`SELECT d.id FROM sst_documentos d LEFT JOIN sst_pasta_colaboradores p ON p.documento_id=d.id
    WHERE d.arquivado_em IS NULL AND COALESCE(p.incluido,d.categoria=?)=1`,[pastaColaboradores]);
  res.json(documentos.map(d=>String(d.id)));
}));
function alterarVinculo(incluir){
  return wrap(async(req,res)=>{
    const id=Number(req.params.id);
    if(!idValido(id))throw new Falha(400,"Documento inválido.");
    await transaction(async run=>{
      const [doc]=await run("SELECT titulo FROM sst_documentos WHERE id=? AND arquivado_em IS NULL FOR UPDATE",[id]);
      if(!doc)throw new Falha(404,"Documento indisponível.");
      await run("INSERT INTO sst_pasta_colaboradores(documento_id,incluido) VALUES(?,?) ON DUPLICATE KEY UPDATE incluido=?",[id,incluir,incluir]);
      await auditar(req.usuario.id,incluir?"sst_pasta_incluir":"sst_pasta_remover",id+" · "+doc.titulo,req.ip,run);
    });
    res.json({ok:true});
  });
}
router.post("/pasta/:id/incluir",requireAction("seguranca","criar"),alterarVinculo(1));
router.post("/pasta/:id/remover",requireAction("seguranca","excluir"),alterarVinculo(0));
router.get("/publicos",wrap(async(req,res)=>{
  const [pessoas,cargos,grupos,associacoes,acoes]=await Promise.all([
    q("SELECT id,nome,email,cargo_id FROM usuarios WHERE ativo=1 ORDER BY nome,id"),
    q("SELECT id,nome FROM cargos ORDER BY nome"),q("SELECT id,nome FROM sst_publicos ORDER BY nome"),
    q("SELECT publico_id,cargo_id FROM sst_publico_cargos ORDER BY cargo_id"),moduleActions(req.usuario,"seguranca")
  ]);
  res.json({pessoas,cargos,grupos:grupos.map(g=>({...g,cargos:associacoes.filter(v=>v.publico_id===g.id).map(v=>v.cargo_id)})),criar:acoes.criar,editar:acoes.editar,excluir:acoes.excluir});
}));
async function gravarGrupo(req,res){
  const nome=typeof req.body?.nome==="string"?req.body.nome.trim():"", lista=req.body?.cargos;
  if(!nome||nome.length>100||!Array.isArray(lista)||!lista.length||lista.length>250||!lista.every(idValido))throw new Falha(400,"Informe um nome e selecione as funções da categoria.");
  const cargos=[...new Set(lista)], editar=req.params.id!==undefined;
  const id=await transaction(async run=>{
    const encontrados=await run("SELECT id FROM cargos WHERE id IN ("+cargos.map(()=>"?").join(",")+")",cargos);
    if(encontrados.length!==cargos.length)throw new Falha(409,"Uma das funções selecionadas não está mais disponível.");
    let gid;
    if(editar){
      gid=Number(req.params.id);
      if(!idValido(gid)||!(await run("SELECT id FROM sst_publicos WHERE id=? FOR UPDATE",[gid])).length)throw new Falha(404,"Categoria não encontrada.");
      await run("UPDATE sst_publicos SET nome=? WHERE id=?",[nome,gid]);await run("DELETE FROM sst_publico_cargos WHERE publico_id=?",[gid]);
    }else gid=(await run("INSERT INTO sst_publicos(nome) VALUES(?)",[nome])).insertId;
    await run("INSERT INTO sst_publico_cargos(publico_id,cargo_id) VALUES "+cargos.map(()=>"(?,?)").join(","),cargos.flatMap(c=>[gid,c]));
    await auditar(req.usuario.id,"sst_categoria_colaboradores",gid+" · "+nome,req.ip,run);
    return gid;
  }).catch(e=>{if(e.code==="ER_DUP_ENTRY")throw new Falha(409,"Já existe uma categoria com esse nome.");throw e;});
  res.status(editar?200:201).json({id});
}
router.post("/publicos",requireAction("seguranca","criar"),wrap(gravarGrupo));
router.post("/publicos/:id",requireAction("seguranca","editar"),wrap(gravarGrupo));
router.post("/assinaturas/:documento/:usuario/excluir",requireAction("seguranca","excluirassinatura"),wrap(async(req,res)=>{
  const doc=Number(req.params.documento),usuario=Number(req.params.usuario),esperada=req.body?.evidencia;
  if(!idValido(doc)||!idValido(usuario)||typeof esperada!=="string")throw new Falha(400,"Assinatura inválida.");
  await transaction(async run=>{
    const [d]=await run("SELECT titulo FROM sst_documentos WHERE id=? FOR UPDATE",[doc]);
    const [a]=await run("SELECT evidencia,assinado_em FROM sst_assinaturas WHERE documento_id=? AND usuario_id=? FOR UPDATE",[doc,usuario]);
    if(!d||!a?.assinado_em||(a.evidencia||"")!==esperada)throw new Falha(409,"A assinatura mudou. Reabra o histórico.");
    await run(`INSERT INTO sst_documento_assinaturas_excluidas(documento_id,usuario_id,assinado_em,evidencia,provas,titulo,excluida_por)
      SELECT documento_id,usuario_id,assinado_em,evidencia,provas,?,? FROM sst_assinaturas WHERE documento_id=? AND usuario_id=?`,[d.titulo,req.usuario.id,doc,usuario]);
    await run("DELETE FROM sst_envios_documentos WHERE documento_id=? AND usuario_id=?",[doc,usuario]);
    await run("DELETE FROM sst_assinaturas WHERE documento_id=? AND usuario_id=?",[doc,usuario]);
    await auditar(req.usuario.id,"sst_exclusao_assinatura_documento",doc+" · colaborador "+usuario+" · "+d.titulo,req.ip,run);
  });
  res.json({ok:true});
}));
router.post("/solicitacoes/:documento/:usuario/excluir",requireAction("seguranca","excluir"),wrap(async(req,res)=>{
  const documento=Number(req.params.documento),usuario=Number(req.params.usuario);
  if(!idValido(documento)||!idValido(usuario))throw new Falha(400,"Solicitação inválida.");
  await transaction(async run=>{
    const [assinatura]=await run("SELECT a.assinado_em,d.titulo FROM sst_assinaturas a JOIN sst_documentos d ON d.id=a.documento_id WHERE a.documento_id=? AND a.usuario_id=? AND d.arquivado_em IS NULL FOR UPDATE",[documento,usuario]);
    if(!assinatura||assinatura.assinado_em)throw new Falha(409,"Esta solicitação já foi assinada ou removida.");
    await run("DELETE FROM sst_assinaturas WHERE documento_id=? AND usuario_id=? AND assinado_em IS NULL",[documento,usuario]);
    await run("DELETE FROM sst_envios_documentos WHERE documento_id=? AND usuario_id=?",[documento,usuario]);
    await auditar(req.usuario.id,"sst_solicitacao_assinatura_excluir",documento+" · colaborador "+usuario+" · "+assinatura.titulo,req.ip,run);
  });
  res.json({ok:true});
}));
router.post("/documentos/:id/enviar",requireAction("seguranca","criar"),wrap(async(req,res)=>{
  const doc=Number(req.params.id),{tipo,alvo}=req.body||{};
  if(!idValido(doc)||!["pessoa","todos","categoria"].includes(tipo)||(tipo!=="todos"&&!idValido(alvo)))throw new Falha(400,"Selecione o documento e o público.");
  const resultado=await transaction(async run=>{
    const [d]=await run("SELECT id,titulo,corpo FROM sst_documentos WHERE id=? AND arquivado_em IS NULL FOR UPDATE",[doc]);
    if(!d)throw new Falha(404,"Documento indisponível.");
    let filtro="",publico="Todos os colaboradores",args=[doc];
    if(tipo==="pessoa"){filtro=" AND u.id=?";args.push(alvo);publico="Individual";}
    if(tipo==="categoria"){
      const [g]=await run("SELECT nome FROM sst_publicos WHERE id=? FOR UPDATE",[alvo]);
      if(!g)throw new Falha(404,"Categoria não encontrada.");
      filtro=" AND EXISTS(SELECT 1 FROM sst_publico_cargos c WHERE c.cargo_id=u.cargo_id AND c.publico_id=?)";args.push(alvo);publico="Categoria · "+g.nome;
    }
    const pessoas=await run("SELECT u.id,a.usuario_id vinculado FROM usuarios u LEFT JOIN sst_assinaturas a ON a.documento_id=? AND a.usuario_id=u.id WHERE u.ativo=1"+filtro+" ORDER BY u.id",args);
    if(!pessoas.length)throw new Falha(400,"Não há colaboradores ativos nesse público.");
    const novos=pessoas.filter(p=>p.vinculado==null);
    const m=modelo(d.corpo);
    const keys=m?(m.identificacao??(await readIdentity(run)).campos):null;
    let instrutor=null;
    if(m?.instrutor && novos.length){
      const [i]=await run("SELECT prova FROM sst_instrutores_modelo WHERE documento_id=?",[doc]);
      if(!i)throw new Falha(409,"O autor precisa assinar como instrutor antes do envio.");
      instrutor=JSON.parse(String(i.prova));
      if(instrutor.modeloHash!==hash(JSON.stringify([d.titulo,d.corpo])))throw new Falha(409,"O modelo mudou. Salve uma nova versão para assinatura do instrutor.");
    }
    for(let i=0;i<novos.length;i+=250){
      const lote=novos.slice(i,i+250);
      await run("INSERT INTO sst_assinaturas(documento_id,usuario_id) VALUES "+lote.map(()=>"(?,?)").join(",")+" ON DUPLICATE KEY UPDATE documento_id=VALUES(documento_id)",lote.flatMap(p=>[doc,p.id]));
      if(m)for(const p of lote){
        const dados=await dadosPessoa(run,p.id);
        let via;
        try{via=personalizar(d,m,dados,instrutor,keys);}catch(e){throw new Falha(422,e.message);}
        await run("UPDATE sst_assinaturas SET via_digital=? WHERE documento_id=? AND usuario_id=? AND assinado_em IS NULL",[JSON.stringify(via),doc,p.id]);
      }
      await run("INSERT INTO sst_envios_documentos(documento_id,usuario_id,autor_id,publico) VALUES "+lote.map(()=>"(?,?,?,?)").join(",")+" ON DUPLICATE KEY UPDATE documento_id=VALUES(documento_id)",lote.flatMap(p=>[doc,p.id,req.usuario.id,publico]));
    }
    if(novos.length)await auditar(req.usuario.id,"sst_envio_documento",doc+" · "+publico+" · "+novos.length+" destinatário(s)",req.ip,run);
    return {enviados:novos.length,existentes:pessoas.length-novos.length};
  });
  res.json(resultado);
}));
export default router;
