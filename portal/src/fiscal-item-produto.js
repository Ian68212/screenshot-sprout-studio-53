import { createHash } from "node:crypto";
import { q, transaction, auditar } from "./db.js";
import { baseLocal } from "./erp-local.js";
import { prepararCadastroEstoque, camposCadastro, validarFicha } from "./industrial/estoque-cadastro.js";
import { projectProduct } from "./fiscal-catalogo.js";
import { parseXml } from "./nfe-homologacao.js";
import { emitenteProducao } from "./emitente-producao.js";

const ns = "http://www.portalfiscal.inf.br/nfe";
const norm = x => String(x ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const index = (cols, names) => cols.findIndex(c => names.some(n => norm(n) === norm(c)));
const at = (line, i) => i < 0 ? "" : String(line[i] ?? "").trim();
const json = x => typeof x === "string" ? JSON.parse(x) : x;
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const need = (ok, message, status = 422) => { if (!ok) fail(status, message); };
const idNumber = x => { const n = Number(x); need(Number.isSafeInteger(n) && n > 0, "Identificador de produto inválido."); return n; };
const text = (x, max, label) => { need(typeof x === "string" && x.trim() && x.trim().length <= max, "Confira " + label + "."); return x.trim(); };
const uuid = x => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x || "");
const missing = e => e.code === "ER_NO_SUCH_TABLE";

export function decimalEstoque(value) {
  if (value == null || String(value).trim() === "") return null;
  let raw = String(value).trim();
  if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d{1,10}(?:\.\d{1,4})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
  const scaled = Number(whole) * 10000 + Number(fraction.padEnd(4, "0"));
  return Number.isSafeInteger(scaled) ? (raw.startsWith("-") ? -scaled : scaled) : null;
}
const decimal = value => value == null ? null : (value < 0 ? "-" : "") + (Math.floor(Math.abs(value) / 10000)) + "." + String(Math.abs(value) % 10000).padStart(4, "0");
const sum = values => {
  if (!values.length || values.some(v => !Number.isSafeInteger(v))) return null;
  const total = values.reduce((a, b) => a + BigInt(b), 0n);
  return total <= BigInt(Number.MAX_SAFE_INTEGER) && total >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(total) : null;
};
const projected = (value, direction, qty) => { const result = value + direction * qty; return Number.isSafeInteger(result) ? result : null; };
// Imported stock rows use the same Brazilian grouping convention as
// oficina/materiais.localNum. Request quantities remain ordinary decimals.
const sourceDecimal = value => decimalEstoque(value == null ? value : String(value).replace(/\.(?=\d{3}(?:\.|,|$))/g, ""));
const colValue = (row, cols, names) => at(row, index(cols, names));
async function productBase() {
  const base = await baseLocal(), pc = base?.resumo?.produtos?.colunas, sc = base?.resumo?.saldos_estoque?.colunas;
  need(Array.isArray(pc) && Array.isArray(sc), "Cadastro oficial de produtos indisponível.", 409);
  need(["ID", "Código", "Descrição", "Unidade"].every(k => index(pc, [k]) >= 0) && index(sc, ["ID Produto"]) >= 0, "Estrutura do cadastro oficial indisponível.", 409);
  return { pc, sc };
}
async function productRow(db, base, { produto, sku }, lock = false) {
  const { pc } = base;
  const code = String(sku || "").trim();
  need(code.length <= 100 && (produto || code), "Selecione ou informe o código do produto.");
  const rows = produto
    ? await db("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='produtos' AND id=?" + (lock ? " FOR UPDATE" : ""), [idNumber(produto)])
    : await db("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? LIMIT 2" + (lock ? " FOR UPDATE" : ""), ["$[" + index(pc, ["Código"]) + "]", code]);
  need(rows.length === 1, rows.length ? "Código duplicado no cadastro. Confira a ficha do produto." : "Produto não encontrado no cadastro.", rows.length ? 409 : 404);
  const row = rows[0], line = json(row.dados), actualCode = at(line, index(pc, ["Código"]));
  need(!code || actualCode === code, "O código foi alterado no item. Selecione novamente o produto para consultar a ficha correta.", 409);
  const [supp] = await db("SELECT dados FROM ind_produto_ficha WHERE produto=?" + (lock ? " FOR UPDATE" : ""), [row.id]);
  const ficha = supp ? json(supp.dados) : {};
  for (const [key, aliases] of Object.entries(camposCadastro)) {
    const value = at(line, index(pc, aliases));
    if (value) ficha[key] = value;
  }
  return { row, line, ficha, ref: at(line, index(pc, ["ID"])) };
}
async function stockRows(db, base, ref, lock = false) {
  if (!ref) return [];
  return db("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='saldos_estoque' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? ORDER BY id" + (lock ? " FOR UPDATE" : ""), ["$[" + index(base.sc, ["ID Produto"]) + "]", ref]);
}
export function projetarDepositos(rows, pc, sc, product, industrial = new Map(), opts = {}) {
  const qty = decimalEstoque(opts.quantidade), unit = at(product.line, index(pc, ["Unidade"]));
  const unitKey = x => String(x || "").trim().toLocaleLowerCase();
  const sameUnit = !!unit && !!opts.unidade && unitKey(unit) === unitKey(opts.unidade);
  const direction = sameUnit ? opts.tipo === "Entrada" ? 1 : opts.tipo === "Venda" || !opts.tipo ? -1 : 0 : 0;
  const code = at(product.line, index(pc, ["Código"]));
  const matched = rows.filter(row => !colValue(json(row.dados), sc, ["Código SKU*"]) || colValue(json(row.dados), sc, ["Código SKU*"]) === code);
  const sole = matched.length === 1 ? String(matched[0].id) : null;
  const selected = opts.deposito ? String(opts.deposito) : sole;
  const sourceMin = sourceDecimal(colValue(product.line, pc, ["Estoque mínimo", "Mínimo"]));
  const columnMax = colValue(product.line, pc, ["Estoque máximo", "Máximo"]);
  const sourceMax = columnMax ? sourceDecimal(columnMax) : decimalEstoque(product.ficha.maximo);
  const values = matched.map(row => {
    const line = json(row.dados), config = industrial.get(String(row.id));
    const current = sourceDecimal(colValue(line, sc, ["Movimentação de Estoque*"]));
    const min = config && Number.isSafeInteger(config.minimo) ? config.minimo : sourceDecimal(colValue(line, sc, ["Estoque mínimo", "Mínimo"]));
    const max = sourceDecimal(colValue(line, sc, ["Estoque máximo", "Máximo"]));
    return { id: String(row.id), deposito: colValue(line, sc, ["Depósito*"]), unidade: unit, saldo: current, minimo: min, maximo: max,
      depoisVenda: direction && current != null && qty != null && qty >= 0 && String(row.id) === selected ? projected(current, direction, qty) : null };
  });
  const total = matched.length === rows.length ? sum(values.map(x => x.saldo)) : null;
  return { depositos: values.map(x => ({ ...x, saldo: decimal(x.saldo), minimo: decimal(x.minimo), maximo: decimal(x.maximo), depoisVenda: decimal(x.depoisVenda) })),
    resumo: { unidade: unit, saldo: decimal(total), minimo: decimal(sourceMin ?? sum(values.map(x => x.minimo))), maximo: decimal(sourceMax ?? sum(values.map(x => x.maximo))), depoisVenda: decimal(direction && total != null && qty != null && qty >= 0 ? projected(total, direction, qty) : null) },
    inconsistentes: rows.length !== matched.length, unidadeDivergente: !sameUnit };
}
async function structures(db, base, stocks, industrial) {
  const results = [];
  for (const stock of stocks) {
    const config = industrial.get(String(stock.id)), lines = config?.ficha?.linhas;
    if (!Array.isArray(lines) || !lines.length) continue;
    const components = [];
    for (const l of lines.slice(0, 100)) {
      if (!Number.isSafeInteger(Number(l.item)) || Number(l.item) < 1) continue;
      const [row] = await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='saldos_estoque' AND id=?", [Number(l.item)]);
      if (!row) continue;
      const vals = json(row.dados), ref = colValue(vals, base.sc, ["ID Produto"]);
      const masters = await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? LIMIT 2", ["$[" + index(base.pc, ["ID"]) + "]", ref]);
      const sourceSku = colValue(vals, base.sc, ["Código SKU*"]);
      const master = masters.length === 1 && (!sourceSku || colValue(json(masters[0].dados), base.pc, ["Código"]) === sourceSku) ? masters[0] : null, masterVals = master ? json(master.dados) : [];
      components.push({ estoque: String(row.id), produto: master ? String(master.id) : null, codigo: colValue(vals, base.sc, ["Código SKU*"]), descricao: colValue(vals, base.sc, ["Nome do Produto"]), unidade: colValue(masterVals, base.pc, ["Unidade"]), quantidade: decimal(Number.isSafeInteger(l.uso) ? l.uso : null), perda: decimal(Number.isSafeInteger(l.perda) ? l.perda : null), etapa: String(l.etapa || "") });
    }
    results.push({ estoque: String(stock.id), deposito: colValue(json(stock.dados), base.sc, ["Depósito*"]), componentes: components });
  }
  return results;
}
export async function detalheItemProduto(db, base, opts) {
  const product = await productRow(db, base, opts), stocks = await stockRows(db, base, product.ref);
  const ids = stocks.map(r => r.id), industrial = new Map(), avisos = [];
  if (ids.length) try {
    for (const r of await db("SELECT id,dados FROM ind_registro WHERE grupo='itens' AND id IN (" + ids.map(() => "?").join(",") + ")", ids)) industrial.set(String(r.id), json(r.dados));
  } catch (e) { if (!missing(e)) throw e; }
  const stock = projetarDepositos(stocks, base.pc, base.sc, product, industrial, opts);
  if (stock.inconsistentes) avisos.push("Há vínculos de estoque com código divergente. Esses saldos não foram somados.");
  if (stock.unidadeDivergente) avisos.push("A unidade do item está ausente ou difere da unidade do estoque. A projeção depois da venda não foi calculada; confira a unidade antes de continuar.");
  if (!stock.depositos.length) avisos.push("Nenhum saldo por depósito cadastrado para este produto.");
  const estr = await structures(db, base, stocks.filter(s => stock.depositos.some(d => d.id === String(s.id))), industrial);
  const chosen = opts.deposito ? estr.find(x => x.estoque === String(opts.deposito)) : estr[0];
  const same = estr.every(x => JSON.stringify(x.componentes) === JSON.stringify(estr[0]?.componentes));
  if (estr.length > 1 && !same && !opts.deposito) avisos.push("A composição varia entre depósitos. Selecione o depósito para carregar os componentes corretos.");
  return { produto: { ...projectProduct({ ...product.row, ficha: product.ficha }, base.pc), versao: Number(product.row.versao), ficha: product.ficha }, depositos: stock.depositos, resumo: stock.resumo,
    componentes: chosen && (opts.deposito || same) ? chosen.componentes : [], estruturas: estr, avisos };
}

let prepared;
async function prepareOperations() {
  await prepararCadastroEstoque();
  return prepared ??= q("CREATE TABLE IF NOT EXISTS rp_fiscal_produto_operacao (chave CHAR(36) CHARACTER SET ascii PRIMARY KEY, hash CHAR(64) CHARACTER SET ascii NOT NULL, autor BIGINT UNSIGNED NOT NULL, resposta MEDIUMTEXT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e => { prepared = null; throw e; });
}
export function validarAtualizacaoProduto(body) {
  need(body && typeof body === "object" && body.confirmar === true && uuid(body.chave), "Confirme a atualização do cadastro do produto.");
  const produto = body.produto == null || body.produto === "" ? null : idNumber(body.produto), versao = produto ? idNumber(body.versao) : null;
  const ficha = validarFicha(body.ficha || {});
  return { produto, versao, codigo: text(body.codigo, 100, "o código do produto"), nome: text(body.nome, 180, "a descrição"), unidade: text(body.unidade, 15, "a unidade"), ficha: Object.fromEntries(Object.entries(ficha).sort(([a], [b]) => a.localeCompare(b))), chave: body.chave.toLowerCase() };
}
export async function atualizarProdutoDaNota(db, base, data, user, ip) {
  const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  await db("INSERT INTO rp_fiscal_produto_operacao(chave,hash,autor) VALUES(?,?,?) ON DUPLICATE KEY UPDATE chave=chave", [data.chave, hash, user.id]);
  const [operation] = await db("SELECT hash,autor,resposta FROM rp_fiscal_produto_operacao WHERE chave=? FOR UPDATE", [data.chave]);
  need(operation?.hash === hash && String(operation.autor) === String(user.id), "Esta operação já foi usada com outros dados. Reabra a atualização.", 409);
  if (operation.resposta) return json(operation.resposta);
  let p;
  if (data.produto) {
    p = await productRow(db, base, { produto: data.produto, sku: data.codigo }, true);
    need(Number(p.row.versao) === data.versao, "O cadastro foi alterado por outro usuário. Reabra a ficha antes de atualizar.", 409);
    need(at(p.line, index(base.pc, ["Unidade"])) === data.unidade, "A unidade do cadastro é diferente da nota. Altere a unidade na ficha do estoque com a revisão dos saldos.", 409);
    const oldName = at(p.line, index(base.pc, ["Descrição"]));
    if (oldName !== data.nome) {
      const stocks = await stockRows(db, base, p.ref, true);
      if (stocks.length) try {
        const links = await db("SELECT estoque FROM sst_epi_estoque_vinculos WHERE estoque IN (" + stocks.map(() => "?").join(",") + ") LIMIT 1", stocks.map(x => x.id));
        need(!links.length, "Atualize o nome deste EPI no catálogo SST para preservar a identificação compartilhada.", 409);
      } catch (e) { if (!missing(e)) throw e; }
      for (const stock of stocks) {
        const vals = json(stock.dados), sku = colValue(vals, base.sc, ["Código SKU*"]);
        need(!sku || sku === data.codigo, "Vínculo de estoque divergente. Confira o cadastro antes de renomear o produto.", 409);
        const j = index(base.sc, ["Nome do Produto"]); need(j >= 0, "Cadastro de depósito sem descrição.", 409); vals[j] = data.nome;
        await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [JSON.stringify(vals), stock.id]);
      }
    }
    p.line[index(base.pc, ["Descrição"])] = data.nome;
  } else {
    // The predicate lock serializes duplicate code creation; the operation key
    // makes retries idempotent. No inventory/deposit row is created here.
    const existing = await db("SELECT id FROM rp_erp_registro WHERE modulo='produtos' AND (JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,?))=?) LIMIT 1 FOR UPDATE", ["$[" + index(base.pc, ["Código"]) + "]", data.codigo, "$[" + index(base.pc, ["ID"]) + "]", data.codigo]);
    need(!existing.length, "Este código já está cadastrado. Selecione o produto e atualize sua ficha.", 409);
    const line = base.pc.map(() => "");
    for (const [key, val] of [["ID", data.codigo], ["Código", data.codigo], ["Descrição", data.nome], ["Unidade", data.unidade], ["Situação", "Ativo"]]) { const j = index(base.pc, [key]); if (j >= 0) line[j] = val; }
    const row = await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('produtos',?,?)", [JSON.stringify(line), data.chave]);
    p = { row: { id: row.insertId, versao: 1 }, line, ficha: {} };
  }
  for (const [key, val] of Object.entries(data.ficha)) { const j = index(base.pc, camposCadastro[key]); if (j >= 0) p.line[j] = val; }
  const nextVersion = Number(p.row.versao) + 1;
  await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?", [JSON.stringify(p.line), p.row.id]);
  const ficha = { ...p.ficha, ...data.ficha };
  await db("INSERT INTO ind_produto_ficha(produto,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)", [p.row.id, JSON.stringify(ficha)]);
  await auditar(user.id, data.produto ? "fiscal_produto_atualizado" : "fiscal_produto_criado", String(p.row.id), ip, db);
  const result = { produto: { ...projectProduct({ id: p.row.id, dados: p.line, ficha }, base.pc), versao: nextVersion, ficha } };
  await db("UPDATE rp_fiscal_produto_operacao SET resposta=? WHERE chave=?", [JSON.stringify(result), data.chave]);
  return result;
}

const children = (node, tag) => Array.from(node?.childNodes || []).filter(n => n.namespaceURI === ns && n.localName === tag);
const one = (node, tag) => { const matches = children(node, tag); return matches.length === 1 ? matches[0] : null; };
const value = (node, tag) => one(node, tag)?.textContent || "";
export function historicoProdutoXml(raw, { sku, documento, company, origem, id, cancelada = false }) {
  try {
    const root = parseXml(raw).documentElement, inf = one(one(root, "NFe"), "infNFe"), ide = one(inf, "ide"), emit = one(inf, "emit"), dest = one(inf, "dest"), prot = one(one(root, "protNFe"), "infProt");
    const chave = value(prot, "chNFe"), doc = value(dest, "CNPJ") || value(dest, "CPF");
    if (root.localName !== "nfeProc" || root.namespaceURI !== ns || value(ide, "tpAmb") !== "1" || value(prot, "tpAmb") !== "1" || value(ide, "tpNF") !== "1" || value(ide, "mod") !== "55" || value(emit, "CNPJ") !== company || doc !== documento || !/^[0-9]{44}$/.test(chave) || chave.slice(6, 20) !== company || chave.slice(20, 22) !== "55" || inf?.getAttribute("Id") !== "NFe" + chave || !["100", "150"].includes(value(prot, "cStat")) || !value(prot, "nProt")) return [];
    return children(inf, "det").filter(det => value(one(det, "prod"), "cProd") === sku).map(det => {
      const product = one(det, "prod");
      return { origem, id: String(id), chave, numero: value(ide, "nNF"), serie: value(ide, "serie"), data: value(ide, "dhEmi") || value(ide, "dEmi"), cliente: value(dest, "xNome"), documento: doc, item: det.getAttribute("nItem"), codigo: sku, descricao: value(product, "xProd"), unidade: value(product, "uCom"), quantidade: value(product, "qCom"), preco: value(product, "vUnCom"), total: value(product, "vProd"), situacao: cancelada ? "Cancelada" : origem === "arquivo" ? "Autorizada no XML importado" : "Autorizada" };
    });
  } catch { return []; }
}
export function validarConsultaHistorico(query) {
  const sku = text(query.sku, 100, "o código do produto"), documento = String(query.documento || "").replace(/\D/g, "");
  need(/^\d{11}$|^\d{14}$/.test(documento), "Informe o CPF ou CNPJ do cliente na nota para consultar seu histórico.");
  let cursor = { arquivo: Number.MAX_SAFE_INTEGER, producao: "9".repeat(44) };
  if (query.cursor) {
    try { cursor = JSON.parse(query.cursor); } catch { fail(422, "Cursor do histórico inválido."); }
    need(cursor && typeof cursor === "object" && (cursor.arquivo === null || Number.isSafeInteger(cursor.arquivo) && cursor.arquivo > 0) && (cursor.producao === null || /^\d{44}$/.test(cursor.producao)), "Cursor do histórico inválido.");
  }
  return { sku, documento, cursor };
}
async function history(db, query, company) {
  const { sku, documento, cursor } = validarConsultaHistorico(query), registros = [], next = { arquivo: null, producao: null }, avisos = [], page = 50;
  const candidates = [];
  if (cursor.arquivo !== null) {
    const rows = await db("SELECT id,arquivo FROM rp_hist_documento WHERE modulo='nfe' AND LOWER(nome) LIKE '%.xml' AND id<? AND LOCATE(?,CONVERT(arquivo USING utf8mb4))>0 ORDER BY id DESC LIMIT " + (page + 1), [cursor.arquivo, documento]);
    if (rows.length > page) next.arquivo = Number(rows[page - 1].id);
    candidates.push(...rows.slice(0, page).map(row => ({ origem: "arquivo", id: row.id, raw: row.arquivo.toString("utf8") })));
  }
  if (cursor.producao !== null) try {
    const rows = await db("SELECT chave,autorizada,estado FROM rp_nfe_producao WHERE cnpj=? AND protocolo IS NOT NULL AND autorizada IS NOT NULL AND chave<? AND LOCATE(?,autorizada)>0 ORDER BY chave DESC LIMIT " + (page + 1), [company, cursor.producao, documento]);
    if (rows.length > page) next.producao = rows[page - 1].chave;
    candidates.push(...rows.slice(0, page).map(row => ({ origem: "producao", id: row.chave, raw: row.autorizada.toString("utf8"), cancelada: row.estado === "cancelada" })));
  } catch (e) { if (!missing(e)) throw e; }
  for (const item of candidates) registros.push(...historicoProdutoXml(item.raw, { sku, documento, company, ...item }));
  const keys = [...new Set(registros.map(r => r.chave))];
  if (keys.length) try {
    const cancelled = new Set((await db("SELECT chave FROM rp_nfe_cancelamento WHERE chave IN (" + keys.map(() => "?").join(",") + ")", keys)).map(x => x.chave));
    registros.forEach(x => { if (cancelled.has(x.chave)) x.situacao = "Cancelada"; });
  } catch (e) { if (!missing(e)) throw e; }
  const unique = new Map();
  for (const r of registros) { const key = r.chave + ":" + r.item, old = unique.get(key); if (!old || r.origem === "producao") unique.set(key, r); }
  avisos.push("Histórico dos XMLs de saída autorizados disponíveis no portal. Documentos não importados não aparecem nesta consulta.");
  return { registros: [...unique.values()].sort((a, b) => b.data.localeCompare(a.data) || b.chave.localeCompare(a.chave)), proximo: next.arquivo !== null || next.producao !== null ? next : null, avisos };
}
export function mountFiscalItemProdutos(router, wrap) {
  const root = "/fiscal/central";
  const safe = fn => wrap(async (req, res) => {
    // Keep a local guard as well as erp-historico's authenticated admin gate.
    if (!req.usuario) return res.sendStatus(401);
    if (!req.usuario.ativo || req.usuario.senha_provisoria || (req.usuario.perfil !== "admin" && !(req.fiscalAccess?.acesso && ["GET","HEAD"].includes(req.method)))) return res.sendStatus(403);
    if (req.method === "POST" && (!req.is("application/json") || req.get("origin") !== "https://rodrinoxpro.com.br")) return res.sendStatus(403);
    try { await fn(req, res); } catch (e) {
      if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT", "ER_DUP_ENTRY"].includes(e.code)) return res.status(409).json({ erro: "O cadastro está sendo alterado em outra operação. Reabra a consulta e confira os dados antes de tentar novamente." });
      if (e.status && e.status >= 400 && e.status < 500) return res.status(e.status).json({ erro: e.message });
      throw e;
    }
  });
  router.get(root + "/item-produto", safe(async (req, res) => {
    await prepararCadastroEstoque(); const base = await productBase();
    const quantidade = req.query.quantidade == null ? "0" : String(req.query.quantidade);
    need(decimalEstoque(quantidade) != null && decimalEstoque(quantidade) >= 0, "Quantidade inválida para consultar o estoque.");
    res.json(await detalheItemProduto(q, base, { ...req.query, quantidade }));
  }));
  router.post(root + "/item-produto", safe(async (req, res) => {
    const data = validarAtualizacaoProduto(req.body), base = await productBase(); await prepareOperations();
    res.json(await transaction(db => atualizarProdutoDaNota(db, base, data, req.usuario, req.ip)));
  }));
  router.get(root + "/item-historico", safe(async (req, res) => { validarConsultaHistorico(req.query); res.json(await history(q, req.query, await emitenteProducao())); }));
}
