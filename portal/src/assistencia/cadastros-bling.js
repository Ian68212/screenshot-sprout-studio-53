import {listarClientes, obterCliente} from "../oficina/clientes.js";
import {podeAcessarMenu, resolverAcessoBling} from "../menu-permissoes.js";
import {q} from "../db.js";
import {erro, json, texto} from "./modelo.js";

const limite = 10;
const idValido = id => /^[1-9]\d{0,17}$/.test(String(id));
const normalizarSerie = s => String(s ?? "").trim().toUpperCase();
const documento = s => String(s ?? "").replace(/[.\s/-]/g, "").toUpperCase();
const valor = s => typeof s === "string" || typeof s === "number" ? String(s).trim() : "";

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
function contatoLocal(c) {
  return {id:String(c.id), empresa:c.nome, documento:documento(c.documento), bling:c.codigo || "",
    fantasia:c.fantasia, telefone:c.celular || c.telefone, email:c.email,
    local:[c.endereco,c.numero,c.complemento,c.bairro,c.cidade,c.uf,c.cep].filter(Boolean).join(", ")};
}
async function exigirCadastro(usuario) {
  if (!await podeAcessarMenu(usuario,"cadastro-clientes")) throw erro(403,"Acesso ao Cadastro de Clientes necessário.");
}
export function montarCadastrosBling(router, wrap) {
  router.get("/clientes-locais", wrap(async (req,res) => {
    await exigirCadastro(req.usuario);
    const nome = texto(req.query.nome,160), doc = documento(texto(req.query.documento,22));
    if (doc ? !/^(?:\d{11}|[A-Z0-9]{12}\d{2})$/.test(doc) : nome.length < 2) throw erro(400,"Digite pelo menos duas letras ou o documento completo.");
    const {registros} = await listarClientes(q,{busca:doc || nome});
    res.json(registros.filter(c=>!doc || documento(c.documento)===doc).map(contatoLocal));
  }));
  router.get("/clientes-locais/:id", wrap(async (req,res) => {
    await exigirCadastro(req.usuario);
    if (!idValido(req.params.id)) throw erro(400,"Código inválido.");
    await obterCliente(q,req.params.id,true);
    res.json(contatoLocal(await obterCliente(q,req.params.id)));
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
    const resultado = {locais,maisLocais:rows.length>limite,ordens:[],maisBling:false,editar:false,lerContato:false};
    // Archived contact IDs belong to the external system, never to the local client table.
    if ((await resolverAcessoBling(req.usuario)).permissions["bling.vendas.ver"]) {
      const salvos = await q("SELECT dados,verificado_em FROM at_equipamento_os_bling WHERE serie=? ORDER BY os_id DESC LIMIT "+(limite+1)+" OFFSET "+offset,[serie]);
      resultado.ordens = salvos.slice(0,limite).map(row=>({...json(row.dados),verificadoEm:row.verificado_em}));
      resultado.maisBling = salvos.length > limite;

    }
    res.json(resultado);
  }));
}
