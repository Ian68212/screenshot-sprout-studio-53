import {blingServiceOrders} from "../bling-oauth.js";
import {resolverAcessoBling} from "../menu-permissoes.js";
import {q} from "../db.js";
import {erro, json, texto} from "./modelo.js";

const limite = 10;
const idValido = id => /^[1-9]\d{0,17}$/.test(String(id));
const normalizarSerie = s => String(s ?? "").trim().toUpperCase();
const documento = s => String(s ?? "").replace(/[.\s/-]/g, "").toUpperCase();
const valor = s => typeof s === "string" || typeof s === "number" ? String(s).trim() : "";

async function ler(path) {
  if (!blingServiceOrders.configured()) throw erro(503, "A conexão com o Bling precisa ser configurada.");
  try {
    await blingServiceOrders.ready();
    const response = await blingServiceOrders.request(path);
    if (response.ok) {
      const payload = await response.json();
      if (payload.data != null) return payload.data;
    } else {
      await response.body?.cancel();
      if (response.status === 429) throw erro(429, "O Bling atingiu o limite de consultas. Tente novamente em instantes.");
    }
  } catch (e) { if (e.operacional) throw e; }
  throw erro(502, "Não foi possível consultar o Bling agora.");
}
async function permissoes(usuario) {
  if (!usuario?.ativo || usuario.senha_provisoria) return {};
  return (await resolverAcessoBling(usuario)).permissions;
}
function resumoContato(c) {
  return {id:String(c.id), empresa:valor(c.nome), documento:documento(c.numeroDocumento), bling:valor(c.codigo) || String(c.id)};
}
export function dadosContato(c) {
  const e = c.endereco?.geral || {};
  const pessoas = (c.pessoasContato || []).map(p => valor(p.descricao || p.nome)).filter(Boolean);
  return {...resumoContato(c), fantasia:valor(c.fantasia), email:valor(c.email),
    telefone:valor(c.celular) || valor(c.telefone),
    solicitante:pessoas.length === 1 ? pessoas[0] : c.tipo === "F" ? valor(c.nome) : "",
    local:[e.endereco, e.numero, e.complemento, e.bairro, [e.municipio,e.uf].filter(Boolean).join("/"), e.cep].map(valor).filter(Boolean).join(", ")};
}
const rotuloFabricacao = /^(fabricante|fabrica[çc][ãa]o(?: pr[óo]pria)?|data de fabrica[çc][ãa]o|origem (?:de|da) fabrica[çc][ãa]o|(?:op|ordem) de (?:fabrica[çc][ãa]o|produ[çc][ãa]o))$/i;
export function dadosOrdem(os, serie, campos = []) {
  if (!idValido(os?.id) || normalizarSerie(os.numeroSerieEquipamento) !== normalizarSerie(serie)) return null;
  const evidencias = [];
  for (const p of [{nome:"Fabricante",valor:os.fabricante?.nome || os.fabricante},{nome:"Data de fabricação",valor:os.dataFabricacao}, ...campos]) {
    if (rotuloFabricacao.test(valor(p.nome)) && valor(p.valor) && !/^0000-00-00/.test(p.valor)) evidencias.push(p.nome + ": " + valor(p.valor));
  }
  for (const obs of [os.observacoes, os.observacoesServico, os.observacoesInternas]) {
    for (const linha of valor(obs).split(/\r?\n/)) {
      const separador = linha.indexOf(":");
      if (separador > 0 && rotuloFabricacao.test(linha.slice(0,separador).trim()) && linha.slice(separador+1).trim()) evidencias.push(linha.trim());
    }
  }
  const data = d => /^\d{4}-\d\d-\d\d/.test(d || "") && !d.startsWith("0000") ? d.slice(0,10) : "";
  return {id:String(os.id), numero:valor(os.numero) || String(os.id), modelo:valor(os.equipamento),
    abertura:data(os.data), conclusao:data(os.dataConclusao), situacao:valor(os.situacao?.nome || os.situacao?.descricao),
    relato:valor(os.descricaoProblema), servico:valor(os.observacoesServico), fabricacao:[...new Set(evidencias)],
    contatoId:idValido(os.contato?.id) ? String(os.contato.id) : ""};
}
async function complementos(id) {
  try {
    const [row] = await q("SELECT dados FROM rp_os_dados WHERE ordem_id=?", [id]);
    return row ? json(row.dados)?.campos || [] : [];
  } catch (e) { if (e.code === "ER_NO_SUCH_TABLE") return []; throw e; }
}
export function montarCadastrosBling(router, wrap) {
  router.get("/clientes-bling", wrap(async (req,res) => {
    if (!(await permissoes(req.usuario))["bling.cadastros.ver"]) throw erro(403,"Seu perfil precisa de acesso aos cadastros do Bling.");
    const nome = texto(req.query.nome,180), doc = documento(texto(req.query.documento,22));
    if (doc ? !/^(?:\d{11}|[A-Z0-9]{12}\d{2})$/.test(doc) : nome.length < 2) throw erro(400,"Digite pelo menos duas letras ou o documento completo.");
    const query = new URLSearchParams({criterio:"1",pagina:"1",limite:"20",...(doc ? {numeroDocumento:doc} : {pesquisa:nome})});
    const contatos = await ler("contatos?"+query);
    if (!Array.isArray(contatos)) throw erro(502,"O Bling retornou um cadastro inesperado.");
    res.json(contatos.filter(c=>idValido(c.id) && (!doc || doc === documento(c.numeroDocumento))).map(resumoContato));
  }));
  router.get("/clientes-bling/:id", wrap(async (req,res) => {
    if (!(await permissoes(req.usuario))["bling.cadastros.ver"]) throw erro(403,"Seu perfil precisa de acesso aos cadastros do Bling.");
    if (!idValido(req.params.id)) throw erro(400,"Código inválido.");
    const c = await ler("contatos/"+req.params.id);
    if (String(c.id) !== req.params.id) throw erro(502,"O Bling não confirmou este contato.");
    res.json(dadosContato(c));
  }));
  router.get("/historico-equipamento", wrap(async (req,res) => {
    const serie = normalizarSerie(texto(req.query.serie,120,true));
    const pagina = Number(req.query.pagina || 1);
    if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina > 10000) throw erro(400,"Página inválida.");
    const offset = (pagina-1)*limite;
    const rows = await q("SELECT id,protocolo,serie,status,dados FROM at_chamados WHERE serie=? AND BINARY UPPER(serie)=BINARY ? ORDER BY id DESC LIMIT "+(limite+1)+" OFFSET "+offset,[serie,serie]);
    const locais = rows.slice(0,limite).map(r=>{
      const d = json(r.dados);
      return {id:r.id,protocolo:r.protocolo,status:r.status,modelo:d.modelo,produto:d.produto,nota:d.nota,pedido:d.pedido,
        compra:d.compra,instalacao:d.instalacao,fabricante:d.fabricante,empresa:d.empresa,cliente:{empresa:d.empresa,fantasia:d.fantasia,documento:d.documento,local:d.local,bling:d.bling}};
    });
    const perms = await permissoes(req.usuario);
    const resultado = {locais,maisLocais:rows.length>limite,ordens:[],maisBling:false,editar:!!perms["bling.vendas.editar_os"],lerContato:!!perms["bling.cadastros.ver"]};
    if (!perms["bling.vendas.ver"]) return res.json({...resultado,aviso:"Seu perfil precisa de acesso às ordens de serviço do Bling para ver o histórico do ERP."});
    try {
      const lista = await ler("ordens/servico?"+new URLSearchParams({numeroSerie:serie,pagina,limite}));
      if (!Array.isArray(lista)) throw erro(502,"O Bling retornou uma lista inesperada.");
      resultado.maisBling = lista.length === limite;
      for (const row of lista) {
        if (!idValido(row.id)) continue;
        const os = await ler("ordens/servico/"+row.id);
        if (String(os.id) !== String(row.id)) throw erro(502,"O Bling não confirmou a ordem solicitada.");
        const item = dadosOrdem(os, serie, await complementos(os.id));
        if (!item) {
          await q("DELETE FROM at_equipamento_os_bling WHERE os_id=? AND serie=?", [os.id,serie]);
          continue;
        }
        await q(`INSERT INTO at_equipamento_os_bling(os_id,serie,dados) VALUES (?,?,?)
          ON DUPLICATE KEY UPDATE serie=VALUES(serie),dados=VALUES(dados),verificado_em=CURRENT_TIMESTAMP`,[item.id,serie,JSON.stringify(item)]);
        resultado.ordens.push(item);
      }
    } catch (e) {
      if (!e.operacional) throw e;
      const salvos = await q("SELECT dados,verificado_em FROM at_equipamento_os_bling WHERE serie=? ORDER BY os_id DESC LIMIT "+(limite+1)+" OFFSET "+offset,[serie]);
      resultado.ordens = salvos.slice(0,limite).map(row=>({...json(row.dados),verificadoEm:row.verificado_em}));
      resultado.maisBling = salvos.length > limite;
      resultado.aviso = e.message;
    }
    res.json(resultado);
  }));
}
