import { Router } from "express";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { q, transaction } from "../db.js";
import { moduleActions } from "../module-actions.js";
import { podeAcessarMenu } from "../menu-permissoes.js";
import { natural, chave, falhar } from "../oficina/base.js";
import { baseLocal } from "../erp-local.js";
import { buscarMaterial } from "../oficina/materiais.js";
import { preparar, carregar, salvar } from "./base.js";
import { classificarMaterial, gerenciarCategoria } from "./categorias.js";
import { iniciarEpi } from "../epi/schema.js";
import { listarEpisIndustriais } from "./epis.js";
import { disponivel, ok, prever, solicitarManual } from "./plano.js";
import { operar, revisarReservas } from "./producao.js";
import { projetarExecucao } from "./execucao.js";
import { comprar, titulos } from "./compras.js";
import { listarFornecedores } from "../fornecedores.js";
import { createHash } from "node:crypto";
import { prepararCadastroEstoque, detalheCadastro, salvarCadastroEstoque } from "./estoque-cadastro.js";
const router = Router(),
  wrap = (f) => (req, res, next) => Promise.resolve(f(req, res, next)).catch(next);
async function direitos(u) {
  if (!u?.ativo || u.senha_provisoria) falhar(403, "Acesso restrito.");
  const a = u.perfil === "admin";
  const ac = async (k, acao) =>
    a || ((await podeAcessarMenu(u, k)) && (!acao || (await moduleActions(u, k))[acao]));
  const p = await ac("pcp"),
    e = await ac("estoque-local", "movimentar"),
    c = await ac("contas-pagar", "criar"),
    compras = await ac("gestao-compras"),
    cotar = await ac("gestao-compras","cotar"),
    aprovar = await ac("gestao-compras","aprovar"),
    emitir = await ac("gestao-compras","emitir"),
    f = await ac("emissao-notas", "emitir"),
    v = await ac("contas-pagar", "baixar"),
    r = await ac("contas-receber", "baixar"),
    t = await ac("qualidade"),
    os = await ac("ordem-servico", "orcamento");
  if (!(p || e || c || compras || f || v || r || t || os)) falhar(403, "Sem acesso ao módulo industrial.");
  return {
    admin: a,
    material: e,
    solicitarCompra: e,
    estoqueCadastro:e,
    estoqueMovimento:e,
    classificar: e,
    categoriaMaterial: a,
    produto: e,
    excluirProduto: a,
    entrada: e,
    ficha: p,
    gas: p,
    prever: p,
    previsao: p,
    excluirPrevisao: a,
    confirmar: p,
    cancelar: p,
    excluirOrdem: a,
    retirar: e,
    devolver: e,
    etapa: p,
    roteiro: p,
    qualidade: t,
    expedir: e,
    compras,
    excluirSolicitacaoCompra: a,
    excluirProposta: a,
    definir: c || cotar,
    proposta: c || cotar,
    enviar: c || cotar,
    decidir: a || aprovar,
    revisar: c || cotar,
    pedido: c || emitir,
    receber: e,
    pagar: c,
    faturar: f,
    contas_pagar: v,
    contas_receber: r,
    os,
  };
}
// Pesquisa de fornecedores do cadastro ERP para as cotações industriais.
router.get("/fornecedores-cotacao", wrap(async (req,res) => {
  res.set("Cache-Control","private, no-store");
  const g=await direitos(req.usuario);
  if(!g.proposta)falhar(403,"Sem permissão para consultar fornecedores da cotação.");
  const busca=String(req.query.busca||"");
  const pagina=Number(req.query.pagina||1);
  const resultado=await listarFornecedores(busca,pagina);
  res.json({registros:resultado.registros.map(f=>({id:f.id,nome:f.nome,fantasia:f.fantasia,documento:f.documento})),mais:resultado.mais});
}));
// Pendências de compras: projeção somente de leitura, sem disparar replanejamento.
router.get("/avisos-compras", wrap(async (req,res) => {
  res.set("Cache-Control","private, no-store");
  const g=await direitos(req.usuario);
  const allowed={cotacao:!!g.proposta,aprovacao:!!g.decidir,emissao:!!g.pedido,recebimento:!!g.receber,financeiro:!!g.pagar};
  const counts={cotacao:0,aprovacao:0,emissao:0,recebimento:0,financeiro:0};
  if(Object.values(allowed).some(Boolean)){
    await preparar();
    await transaction(async db=>{
      const s=await carregar(db,false);
      for(const c of Object.values(s.compras)){
        const k=["Cotação","Revisão"].includes(c.status)?"cotacao":c.status==="Em análise"?"aprovacao":c.status==="Aprovada"?"emissao":["A receber","Parcial"].includes(c.status)?"recebimento":c.status==="Recebida"&&!c.documento?"financeiro":null;
        if(k&&allowed[k])counts[k]++;
      }
    });
  }
  res.json({allowed,counts});
}));
// Projeção de leitura do estoque: não concede acesso à produção nem a mutações.
router.get("/estoque-resumo", wrap(async (req,res) => {
  res.set("Cache-Control","private, no-store");
  const u=req.usuario;
  if(!u?.ativo || u.senha_provisoria || !(u.perfil==="admin" || await podeAcessarMenu(u,"estoque-local")))
    falhar(403,"Sem acesso ao estoque.");
  const custo=u.perfil==="admin" || (await moduleActions(u,"estoque-local")).movimentar;
  await preparar();
  ok(await baseLocal(),"Base local indisponível.");
  let epiDisponivel=true;
  try{await iniciarEpi();}catch(e){epiDisponivel=false;console.warn("[estoque] Catálogo SST indisponível",e.code||e.name);}
  const data=await transaction(async db=>{
    const s=await carregar(db,false),pool=disponivel(s);
    const itens=Object.values(s.itens).map(m=>({id:m.id,codigo:m.codigo,nome:m.nome,deposito:m.deposito,unidade:m.unidade,fisico:m.fisico,livre:pool[m.id].livre,minimo:m.minimo,categoria:m.categoria,subcategoria:m.subcategoria,custo:custo?m.custo:null}));
    let epis=null;
    if(epiDisponivel)try{epis=await listarEpisIndustriais(db,s,pool,{material:custo});}catch(e){console.warn("[estoque] Falha na leitura dos EPIs",e.code||e.name);}
    return {itens,epis,categorias:s.categorias,versao:Number(s.versao),movimentar:!!custo};
  });
  res.json(data);
}));
router.use(
  wrap(async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    req.ind = await direitos(req.usuario);
    if (req.path === "/piloto" || req.path.startsWith("/piloto/"))
      return res
        .status(410)
        .json({ erro: "Abra a Ordem de Produção atualizada para usar o cadastro oficial." });
    await preparar();
    if(req.path.startsWith("/estoque-ficha"))await prepararCadastroEstoque();
    await transaction((db) => revisarReservas(db, req.usuario));
    ok(await baseLocal(), "Base local indisponível.");
    next();
  }),
);
router.get("/equipe", wrap(async (req, res) => {
  if (!req.ind.etapa) falhar(403, "Sem permissão para consultar a equipe da produção.");
  res.json(await q("SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 ORDER BY nome"));
}));
router.get("/estoque-ficha/:id",wrap(async(req,res)=>{
 if(!req.ind.estoqueCadastro)falhar(403,"Sem permissão para editar estoque.");
 const id=natural(req.params.id);
 const data=await transaction(async db=>{
  const s=await carregar(db,false),d=await detalheCadastro(db,s,id);
  d.series=Object.values(s.series).filter(x=>x.item===id&&!x.saiu&&!x.reservada).map(x=>({id:x.id,serie:x.serie}));
  d.temSeries=Object.values(s.series).some(x=>x.item===id&&!x.saiu);
  return d;
 });res.json(data);
}));
router.get("/estoque-historico",wrap(async(req,res)=>{
 if(!req.ind.estoqueMovimento)falhar(403,"Sem permissão para consultar movimentos.");
 const id=req.query.id?natural(req.query.id):null;
 const rows=await q("SELECT id,nome,acao,criado,dados FROM ind_evento WHERE acao IN ('estoqueMovimento','entrada')"+(id?" AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.id'))=?":"")+" ORDER BY id DESC LIMIT 100",id?[String(id)]:[]);
 res.json(rows.map(x=>{const d=JSON.parse(x.dados);return {id:x.id,nome:x.nome,acao:x.acao,criado:x.criado,item:d.id,tipo:d.tipo||"Entrada",delta:d.delta??null,quantidade:d.quantidade??null,referencia:d.referencia||d.documento||"",saldoApos:d.saldoApos??null};}));
}));
router.get(
  "/buscar",
  wrap(async (req, res) => {
    if (!req.ind.material) falhar(403, "Sem acesso.");
    res.json(await buscarMaterial(q, req.query.busca || ""));
  }),
);
router.get(
  "/arquivos/:id",
  wrap(async (req, res) => {
    const [f] = await q("SELECT * FROM ind_arquivo WHERE id=?", [natural(req.params.id)]);
    const g = req.ind;
    if (
      !f ||
      !(
        g.admin ||
        (f.tipo === "produto_imagem" ? g.estoqueCadastro : f.tipo === "proposta"
          ? (g.proposta || g.decidir || g.pedido)
          : ["baixa", "documento"].some((k) => f.tipo.startsWith(k + "_"))
            ? f.tipo.endsWith("receber")
              ? g.contas_receber || g.faturar
              : g.contas_pagar || g.pagar
            : g.receber || g.qualidade || g.etapa)
      )
    )
      return res.sendStatus(403);
    if (req.query.visualizar === "1" && ["image/jpeg", "image/png", "image/webp"].includes(f.mime)) {
      res.set({ "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Content-Security-Policy": "sandbox; default-src 'none'" }).type(f.mime).send(f.corpo);
      return;
    }
    res
      .set({
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      })
      .attachment(f.nome)
      .type(f.mime)
      .send(f.corpo);
  }),
);
router.get(
  "/",
  wrap(async (req, res) => {
    let epiDisponivel = true;
    try { await iniciarEpi(); } catch (e) { epiDisponivel = false; console.warn("[industrial] Catálogo SST indisponível",e.code||e.name); }
    const s = await transaction(async (db) => {
      const s = await carregar(db, false),
        g = req.ind;
      const pool = disponivel(s);
      s.epis = null;
      if(epiDisponivel) {
        try { s.epis = await listarEpisIndustriais(db,s,pool,g); }
        catch(e) { console.warn("[industrial] Falha na leitura do catálogo SST",e.code||e.name); }
      }
      if(s.epis===null) s.epiErro="Não foi possível consultar o catálogo SST. Atualize para conferir os EPIs.";
      for (const m of Object.values(s.itens)) {
        m.livre = pool[m.id].livre;
        if (!g.prever && !g.material && !g.proposta && !g.os) {
          delete m.custo;
          delete m.media;
        }
      }
      for (const t of Object.values(s.titulos))
        if (!g[t.tipo] && !(t.tipo === "contas_receber" ? g.faturar : g.pagar))
          delete s.titulos[t.id];
      await titulos(db, s);
      if (!g.prever) s.previsoes = {};
      else for (const [id, p] of Object.entries(s.previsoes)) if (p.excluida) delete s.previsoes[id];
      for (const o of Object.values(s.ordens)) {
        if (!g.faturar && !g.contas_receber) delete o.documento;
        if (!g.prever && !g.material && !g.proposta && !g.os) {
          delete o.previsto;
          delete o.taxa;
          delete o.indireto;
          for (const l of o.linhas) {
            delete l.gasto;
            for (const mov of l.saidas || []) {
              delete mov.valor;
              delete mov.custo;
            }
          }
        }
      }
      if (!g.prever && !g.material && !g.proposta && !g.os)
        for (const x of Object.values(s.series)) delete x.valor;
      if (!g.proposta && !g.decidir && !g.pedido)
        for (const c of Object.values(s.compras)) {
          delete c.ofertas;
          delete c.documento;
          delete c.historico;
        }
      if (!g.admin) s.eventos = [];
      else
        s.eventos = await db(
          "SELECT id,nome,acao,criado,JSON_UNQUOTE(JSON_EXTRACT(dados,'$.id')) referencia FROM ind_evento ORDER BY id DESC LIMIT 100",
        );
      s.g = g;
      s.agora = new Date().toISOString();
      for (const [id, o] of Object.entries(s.ordens)) {
        if (o.excluida) delete s.ordens[id];
        else s.ordens[id] = projetarExecucao(o, s.agora);
      }
      return s;
    });
    res.json(s);
  }),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 5, fileSize: 5 * 1024 * 1024, fields: 1, fieldSize: 102400 },
}).array("arquivo", 5);
async function resolverResponsavel(db,b){
  const id=b.responsavelId;
  let rows;
  if(id!==undefined&&id!==null&&id!==""){
    rows=await db("SELECT id,nome FROM usuarios WHERE id=? AND ativo=1",[natural(id)]);
  }else{
    // Compatibilidade com versões anteriores do formulário, sem aceitar nome livre.
    const nome=String(b.responsavel||"").trim();
    if(!nome||nome.length>180)falhar(422,"Selecione um responsável cadastrado.");
    rows=await db("SELECT id,nome FROM usuarios WHERE ativo=1 AND nome=? LIMIT 2",[nome]);
  }
  if(rows.length!==1)falhar(422,"Selecione um colaborador ativo e cadastrado para a produção.");
  b.responsavelId=Number(rows[0].id);
  b.responsavel=rows[0].nome;
}
export async function executar(db, u, g, b, file) {
  chave(b.chave);
  const s = await carregar(db);
  const permissao = b.acao === "baixa" ? s.titulos[b.id]?.tipo : b.acao;
  if (!Object.hasOwn(g, permissao) || g[permissao] !== true)
    falhar(403, "Sem permissão para esta ação.");
  if (b.acao === "prever") {
    // A consulta de custo é somente uma simulação, sem criação de previsão/OP.
    if(!(b.consultaCusto===true||(!b.responsavelId&&b.responsavel==="Consulta de custo")))await resolverResponsavel(db,b);
    else{b.responsavel=u.nome;b.responsavelId=Number(u.id);}
    const { ordens, compras } = prever(s, b);
    return {
      ordens,
      compras,
      assinatura: createHash("sha256")
        .update(JSON.stringify([ordens, compras]))
        .digest("hex"),
    };
  }
  const [repetido] = await db("SELECT usuario,acao FROM ind_evento WHERE chave=? FOR UPDATE", [
    b.chave,
  ]);
  if (repetido) {
    ok(repetido.usuario === u.id && repetido.acao === b.acao);
    return { repetido: true };
  }
  ok(s.versao === b.versao, "Outro lançamento alterou o painel. Atualize e confira novamente.");
  if(["previsao","confirmar"].includes(b.acao))await resolverResponsavel(db,b);
  const arquivos = Array.isArray(file) ? file : file ? [file] : [];
  if (b.acao === "qualidade") {
    const previstas = Array.isArray(b.respostas)
      ? b.respostas.filter((r) => r?.anexo === true).length
      : 0;
    ok(arquivos.length === previstas + Number(b.laudo === true), "Confira os anexos da inspeção.");
  } else ok(arquivos.length <= 1, "Selecione apenas um arquivo.");
  const anexo = async (tipo, origem, indice = 0) => {
    const file = arquivos[indice];
    if (!file) return null;
    const mime = (await fileTypeFromBuffer(file.buffer))?.mime;
    if (tipo === "execucao_foto") ok(["image/jpeg", "image/png", "image/webp"].includes(mime), "Use uma foto JPG, PNG ou WebP de até 5 MB.");
    ok(
      ["image/jpeg", "image/webp", "image/png", "application/pdf"].includes(mime),
      "Use PDF, PNG, JPG ou WebP até 5 MB.",
    );
    return (
      await db("INSERT INTO ind_arquivo(tipo,origem,nome,mime,corpo,autor) VALUES(?,?,?,?,?,?)", [
        tipo,
        origem,
        file.originalname.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(-150),
        mime,
        file.buffer,
        u.id,
      ])
    ).insertId;
  };
  if(b.acao==="estoqueCadastro"){
    if(b.foto===true){ok(arquivos.length===1,"Selecione uma imagem.");const mime=(await fileTypeFromBuffer(arquivos[0].buffer))?.mime;ok(["image/jpeg","image/webp","image/png"].includes(mime),"Use JPG, PNG ou WebP.");}else ok(!arquivos.length,"Anexo inesperado.");
    await salvarCadastroEstoque(db,s,b,anexo);
  }
  else if (b.acao === "excluirSolicitacaoCompra") await comprar(db,s,u,b,anexo);
  else if (b.acao === "solicitarCompra") { const c = solicitarManual(s, ok(s.itens[natural(b.id)], "Material não configurado."), b, u); b.solicitacao = c.id; }
  else if (b.acao === "categoriaMaterial") gerenciarCategoria(s, b);
  else if (b.acao === "classificar") classificarMaterial(s, ok(s.itens[Number(b.id)], "Material não localizado."), b);
  else if (!(await operar(db, s, u, b, anexo))) await comprar(db, s, u, b, anexo);
  await salvar(db, s, u, b);
  return { ok: true, ...(b.acao === "solicitarCompra" ? { solicitacao:b.solicitacao } : {}), ...(b.acao === "estoqueCadastro" ? { id:b.id } : {}), ...(b.acao === "confirmar" ? { op: s.opGerada } : {}) };
}
router.post(
  "/",
  upload,
  wrap(async (req, res) => {
    let b = req.body;
    if (req.is("multipart/form-data")) {
      try {
        b = JSON.parse(req.body.dados);
      } catch {
        falhar(422, "Formulário inválido.");
      }
    }
    ok(b && typeof b.acao === "string");
    if(b.acao==="estoqueCadastro"){if(!req.ind.estoqueCadastro)falhar(403,"Sem permissão.");await prepararCadastroEstoque();}
    if(b.acao==="estoqueMovimento"){if(!req.ind.estoqueMovimento)falhar(403,"Sem permissão.");await iniciarEpi();}
    res.json(await transaction((db) => executar(db, req.usuario, req.ind, b, req.files)));
  }),
);
router.use((e, req, res, next) => {
  if (e.oficina) return res.status(e.status).json({ erro: e.message });
  if (e instanceof multer.MulterError)
    return res
      .status(422)
      .json({ erro: "Confira os anexos. Limite de 5 arquivos de até 5 MB cada." });
  if (e.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Registro já existente." });
  console.error("[industrial]", e.code || e.name);
  res.status(500).json({ erro: "Falha na operação. Atualize o painel para conferir." });
});
export default router;
