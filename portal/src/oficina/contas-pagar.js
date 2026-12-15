import { createHash } from "node:crypto";
import multer from "multer";
import { centavos, prepararBaixa } from "../erp-baixas.js";

const MODULO = "contas_pagar";
const MAX_CENTS = 999999999999;
const MAX_BATCH = 500;
const REQUIRED = ["supplier", "amount", "paidAmount", "status", "due", "paidDate", "bank"];
const FIELDS = {
  supplier: ["Fornecedor"], history: ["Histórico", "Historico"],
  method: ["Forma pagamento", "Forma de pagamento"], bank: ["Conta financeira", "Portador"],
  category: ["Categoria"], due: ["Data vencimento", "Vencimento"],
  competence: ["Competência", "Data competência", "Data de competência"],
  discount: ["Desconto", "Descontos", "Valor desconto"], amount: ["Valor documento"],
  paidAmount: ["Valor pago"], paidDate: ["Data liquidação"], status: ["Situação"],
  type: ["Tipo de pagamento", "Tipo"], document: ["Número documento", "Número do documento", "Nº documento"],
  taxId: ["CNPJ/CPF", "CPF/CNPJ", "CPF / CNPJ", "CNPJ", "CPF"], email: ["E-mail", "Email"],
  notes: ["Observações", "Observação"], issued: ["Data emissão", "Data de emissão"],
};
const MUTABLE = ["supplier", "history", "method", "bank", "category", "due", "competence", "discount", "amount", "type", "document", "taxId", "email", "notes"];
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rp_cp_estorno_pagamento (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, registro_id BIGINT UNSIGNED NOT NULL,
    caixa_original BIGINT UNSIGNED NOT NULL UNIQUE, caixa_estorno BIGINT UNSIGNED NOT NULL,
    usuario BIGINT NOT NULL, motivo VARCHAR(500) NOT NULL, registro LONGTEXT NOT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_cp_estorno_comprovante (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, fechamento_id BIGINT NOT NULL,
    operacao CHAR(36) NOT NULL UNIQUE, arquivo MEDIUMBLOB NOT NULL, sha256 CHAR(64) NOT NULL,
    autor VARCHAR(100) NOT NULL, criado_original TIMESTAMP NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_conta_pagar_meta (
    registro_id BIGINT UNSIGNED PRIMARY KEY,
    dados LONGTEXT NOT NULL,
    criado_por BIGINT NULL,
    atualizado_por BIGINT NULL,
    atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY(registro_id) REFERENCES rp_erp_registro(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rp_conta_pagar_operacao (
    operacao CHAR(36) CHARACTER SET ascii PRIMARY KEY,
    usuario BIGINT NOT NULL,
    acao VARCHAR(24) NOT NULL,
    payload_hash CHAR(64) CHARACTER SET ascii NOT NULL,
    resultado LONGTEXT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

function fail(status, message) { throw Object.assign(new Error(message), { status, oficina: true }); }
const textKey = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const safeText = (value, length, label, required = false) => {
  if (value == null) value = "";
  if (typeof value !== "string" || value.length > length || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
    fail(422, "Confira o campo " + label + ".");
  const result = value.trim();
  if (required && !result) fail(422, "Informe " + label + ".");
  return result;
};
export function payableId(value) {
  const str = String(value ?? "");
  if (!/^[1-9]\d{0,15}$/.test(str) || !Number.isSafeInteger(Number(str))) fail(422, "Identificador da conta inválido.");
  return Number(str);
}
function version(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail(422, "Informe a versão atual da conta.");
  return value;
}
function operationKey(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value))
    fail(422, "Identificador da operação inválido. Atualize a página.");
  return value.toLowerCase();
}
export function payableDate(value, optional = false) {
  if ((value === "" || value == null) && optional) return "";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(422, "Informe uma data válida no formato ano-mês-dia.");
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 2200 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    fail(422, "Informe uma data existente no calendário.");
  return value;
}
function storedDate(value, label, id, optional = true) {
  const raw = String(value ?? "").trim();
  if (!raw && optional) return "";
  const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(raw) ? raw.split("/").reverse().join("-") : raw;
  try { return payableDate(iso, optional); }
  catch { fail(409, "A conta #" + id + " possui " + label + " inválida. Confira o cadastro de origem."); }
}
const brDate = value => value ? value.split("-").reverse().join("/") : "";
const brAmount = value => Math.floor(value / 100) + "," + String(value % 100).padStart(2, "0");
function inputCents(value, label, positive = false) {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value > MAX_CENTS) fail(422, "Informe " + label + " em centavos inteiros válidos.");
  return value;
}
function storedCents(value, label, id, blankZero = false) {
  const raw = String(value ?? "").trim();
  const n = !raw && blankZero ? 0 : centavos(raw);
  if (n === null || !Number.isSafeInteger(n) || n < 0 || n > MAX_CENTS)
    fail(409, "A conta #" + id + " possui " + label + " inválido. O valor não foi substituído por zero.");
  return n;
}
const todaySP = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
function dictionary(raw, label, id) {
  let parsed;
  try { parsed = typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch { fail(409, label + " inválidos na conta #" + id + "."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail(409, label + " inválidos na conta #" + id + ".");
  return parsed;
}
export function payableColumns(columns) {
  if (!Array.isArray(columns) || !columns.length || columns.some(c => typeof c !== "string")) fail(409, "O esquema de Contas a Pagar está indisponível.");
  const normalized = columns.map(textKey);
  const map = Object.fromEntries(Object.entries(FIELDS).map(([key, aliases]) => [key, normalized.findIndex(col => aliases.some(alias => textKey(alias) === col))]));
  if (REQUIRED.some(key => map[key] < 0)) fail(409, "O esquema de Contas a Pagar está incompleto. Confira a base operacional.");
  return map;
}
function rowData(row, columns) {
  let data;
  try { data = typeof row.dados === "string" ? JSON.parse(row.dados) : row.dados; }
  catch { fail(409, "Os dados da conta #" + row.id + " estão inválidos."); }
  if (!Array.isArray(data) || data.length !== columns.length || data.some(value => typeof value !== "string"))
    fail(409, "As colunas da conta #" + row.id + " não correspondem ao cadastro operacional.");
  return data;
}
function rowMeta(row) { return row.meta == null ? {} : dictionary(row.meta, "Os dados complementares", row.id); }

export function payablePermissions(req) {
  const user = req.usuario;
  const read = Boolean(user?.ativo && !user.senha_provisoria && req.of?.["contas-pagar"]);
  const admin = read && user.perfil === "admin";
  return { create: read && Boolean(req.of.comprar), edit: admin, pay: read && Boolean(req.of.pagar), delete: admin, manage: admin };
}
export function requireContasPagar(req, action = "read") {
  if (!req.usuario?.ativo) fail(401, "Entre no portal para acessar Contas a Pagar.");
  if (req.usuario.senha_provisoria || !req.of?.["contas-pagar"]) fail(403, "Acesso ao módulo Contas a Pagar não autorizado.");
  if (action !== "read" && !payablePermissions(req)[action]) fail(403, "Você não tem permissão para esta operação em Contas a Pagar.");
  return payablePermissions(req);
}
async function optionalTable(run, sql, params) {
  try { return await run(sql, params); }
  catch (error) { if (error.code === "ER_NO_SUCH_TABLE") return []; throw error; }
}

// A origem vem exclusivamente dos vínculos persistidos, nunca do nome ou do histórico.
export async function loadPayableOrigins(run, ids, { lock = false } = {}) {
  const normalized = Array.from(new Set(ids.map(payableId)));
  const map = new Map(normalized.map(id => [String(id), { type: "manual", id: String(id) }]));
  if (!normalized.length) return map;
  const slots = normalized.map(() => "?").join(",");
  const ending = lock ? " FOR UPDATE" : "";
  function assign(registro, origin) {
    const key = String(payableId(registro));
    const current = map.get(key);
    if (!current) fail(409, "Vínculo financeiro fora da consulta solicitada.");
    if (current.type !== "manual") fail(409, "A conta #" + key + " possui mais de um vínculo de origem. Confira a integridade antes de alterar.");
    map.set(key, origin);
  }
  const osRows = await optionalTable(run,
    `SELECT id,registro,os,doc,parcela,tipo FROM of_titulo WHERE registro IN (${slots})` + ending, normalized);
  for (const row of osRows) {
    if (row.tipo !== MODULO) fail(409, "Vínculo de OS incompatível com a conta #" + row.registro + ".");
    assign(row.registro, { type: "os", id: String(payableId(row.id)), os: payableId(row.os), documentId: row.doc == null ? null : payableId(row.doc), installment: Number(row.parcela) || 1,
      url: "/colaborador/oficina/index.html?modulo=contas-pagar&os=" + payableId(row.os) });
  }
  const meals = await optionalTable(run,
    `SELECT v.registro_id,v.fechamento_id,f.status,f.restaurante_id FROM alimentacao_erp_vinculos v LEFT JOIN alimentacao_fechamentos f ON f.id=v.fechamento_id WHERE v.registro_id IN (${slots})` + ending, normalized);
  for (const row of meals) {
    if (!row.status) fail(409, "Fechamento de alimentação ausente na conta #" + row.registro_id + ".");
    assign(row.registro_id, { type: "alimentacao", id: String(payableId(row.fechamento_id)), status: row.status, restaurantId: row.restaurante_id == null ? null : String(payableId(row.restaurante_id)),
      url: "/colaborador/alimentacao-gestao.html" });
  }
  const industry = await optionalTable(run,
    `SELECT id,dados FROM ind_registro WHERE grupo='titulos' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(dados,'$.registro')) AS UNSIGNED) IN (${slots})` + ending, normalized);
  for (const row of industry) {
    const data = dictionary(row.dados, "Os dados industriais", row.id);
    if (data.tipo !== MODULO) fail(409, "Vínculo industrial incompatível com a conta #" + data.registro + ".");
    assign(data.registro, { type: "industrial", id: String(payableId(row.id)), sourceId: data.origem == null ? null : String(payableId(data.origem)),
      documentFileId: data.arquivo == null ? null : String(payableId(data.arquivo)),
      paymentFileIds: Array.isArray(data.baixas) ? data.baixas.filter(value => value?.arquivo != null).map(value => String(payableId(value.arquivo))) : [],
      url: "/colaborador/oficial/?abrir=industrial&secao=Financeiro" });
  }
  const corporate = await optionalTable(run, `SELECT id,solicitacao,registro_id FROM rp_corp_despesa WHERE registro_id IN (${slots})` + ending, normalized);
  for(const row of corporate) assign(row.registro_id,{type:"corporativa",id:String(row.id),sourceId:String(row.solicitacao),url:"/colaborador/corporativas.html?id="+row.solicitacao});
  return map;
}

export function normalizePayable(row, columns, { origin = { type: "manual", id: String(row.id) }, permissions = {}, today = todaySP(), attachments = [] } = {}) {
  const mapping = payableColumns(columns), data = rowData(row, columns), meta = rowMeta(row);
  const id = String(payableId(row.id));
  const get = (key, fallback = "") => mapping[key] >= 0 ? data[mapping[key]].trim() : Object.hasOwn(meta, key) ? meta[key] : fallback;
  const amount = storedCents(get("amount"), "valor do documento", id);
  const paidAmount = storedCents(get("paidAmount"), "valor pago", id, true);
  if (paidAmount > amount) fail(409, "O valor pago da conta #" + id + " é maior que o documento. Confira a conciliação.");
  const discount = mapping.discount >= 0 ? storedCents(get("discount"), "desconto", id, true) : meta.discount ?? 0;
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > MAX_CENTS) fail(409, "A conta #" + id + " possui desconto complementar inválido.");
  const rawStatus = textKey(get("status"));
  let status;
  if (rawStatus.startsWith("cancelad") || rawStatus === "estornado") status = "canceled";
  else if (["pago", "paga", "quitado", "quitada"].includes(rawStatus)) status = "paid";
  else if (["parcial", "parcialmente pago", "pago parcialmente"].includes(rawStatus)) status = "partial";
  else if (["aberto", "em aberto", "aberta", "em aberto/atrasada", "atrasado", "atrasada"].includes(rawStatus)) status = "open";
  else fail(409, "A situação financeira da conta #" + id + " não foi reconhecida: " + String(get("status")).slice(0, 40) + ".");
  if ((status === "paid" && paidAmount !== amount) || (status === "partial" && !(paidAmount > 0 && paidAmount < amount)) || (status === "open" && paidAmount !== 0))
    fail(409, "A situação e o valor pago da conta #" + id + " estão divergentes. Confira a conciliação.");
  const due = storedDate(get("due"), "data de vencimento", id, false);
  const competence = storedDate(get("competence", get("issued")), "competência", id);
  const paidDate = storedDate(get("paidDate"), "data de liquidação", id);
  const balance = status === "canceled" ? 0 : amount - paidAmount;
  const manual = origin.type === "manual";
  const untouched = status === "open" && paidAmount === 0 && !paidDate;
  const normalizedOrigin = { ...origin, imported: row.linha_origem != null, createdInModule: meta.criadoNoModulo === true };
  const mealReady = origin.type === "alimentacao" && origin.status === "aguardando_pagamento" && origin.hasInvoice && origin.hasBoleto && !origin.hasPaymentProof;
  return {
    id, version: version(Number(row.versao)), supplier: String(get("supplier")), history: String(get("history")), method: String(get("method")), bank: String(get("bank")),
    category: String(get("category", "Sem categoria")) || "Sem categoria", due, competence, discount,
    amount, total: amount, balance, paidAmount, paidDate, paid: status === "paid", status,
    overdue: ["open", "partial"].includes(status) && due < today,
    type: String(get("type", "Única")) || "Única", document: String(get("document")), taxId: String(get("taxId")), email: String(get("email")), notes: String(get("notes")),
    origin: normalizedOrigin, attachments,
    canEdit: Boolean(permissions.edit && manual && untouched),
    canPay: Boolean(permissions.pay && status !== "canceled" && origin.type !== "industrial" && (origin.type === "alimentacao" ? mealReady : balance > 0 && ["open", "partial"].includes(status))),
    canDelete: Boolean(permissions.delete && manual && untouched),
    canReversePayment: Boolean(permissions.delete && permissions.pay && ["manual","alimentacao","corporativa"].includes(origin.type) && paidAmount > 0 && ["paid","partial"].includes(status) && (manual || origin.type==="corporativa" || origin.status === "pago")),
    canDeleteMeal: Boolean(permissions.delete && origin.type === "alimentacao" && origin.status === "aguardando_pagamento" && untouched && !origin.hasPaymentProof),
    canManageAttachments: Boolean(permissions.manage && manual),
  };
}

export function normalizePayableInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(422, "Informe os dados da conta.");
  if (Object.keys(raw).some(key => !MUTABLE.includes(key))) fail(422, "O formulário contém campos que não podem ser alterados por esta operação.");
  const input = {
    supplier: safeText(raw.supplier, 240, "o fornecedor", true), history: safeText(raw.history, 2000, "histórico"),
    method: safeText(raw.method, 120, "a forma de pagamento", true), bank: safeText(raw.bank, 120, "conta financeira"),
    category: safeText(raw.category, 120, "categoria") || "Sem categoria", due: payableDate(raw.due), competence: payableDate(raw.competence, true),
    discount: inputCents(raw.discount ?? 0, "o desconto discriminado"), amount: inputCents(raw.amount, "o valor líquido do documento", true),
    type: raw.type ?? "Única", document: safeText(raw.document, 120, "número do documento"), taxId: safeText(raw.taxId, 32, "CPF/CNPJ"),
    email: safeText(raw.email, 240, "e-mail"), notes: safeText(raw.notes, 6000, "observações"),
  };
  if (!["Única", "Parcelada", "Recorrente"].includes(input.type)) fail(422, "Tipo de pagamento inválido.");
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) fail(422, "Informe um e-mail válido.");
  return input;
}
function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function itemsInput(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_BATCH) fail(422, "Selecione entre 1 e " + MAX_BATCH + " contas.");
  const result = raw.map(item => ({ id: payableId(item?.id), version: version(item?.version) })).sort((a, b) => a.id - b.id);
  if (new Set(result.map(item => item.id)).size !== result.length) fail(422, "A seleção contém contas repetidas.");
  return result;
}

let realDependencies;
async function defaultDependencies() {
  return realDependencies ??= Promise.all([import("../db.js"), import("../erp-local.js"), import("../contas-bancarias.js")]).then(([database, local, bancos]) => ({ q: database.q, transaction: database.transaction, audit: database.auditar, baseLocal: local.baseLocal, ensureBankSchema:bancos.ensureBankSchema, requireRegisteredBank:bancos.requireRegisteredBank,copyBankLink:bancos.copyBankLink }));
}

export function createContasPagarService(injected = {}) {
  let readyPromise;
  async function ready() {
    return readyPromise ??= (async () => {
      const complete = ["q", "transaction", "audit", "baseLocal"].every(key => typeof injected[key] === "function");
      const deps = complete ? { ...injected } : { ...await defaultDependencies(), ...injected };
      const base = await deps.baseLocal();
      if (!base?.resumo?.contas_pagar?.colunas) fail(409, "A base operacional de Contas a Pagar está indisponível.");
      const columns = base.resumo.contas_pagar.colunas;
      payableColumns(columns);
      for (const sql of SCHEMA) await deps.q(sql);
      return { ...deps, base, columns, today: typeof injected.today === "function" ? injected.today : todaySP };
    })().catch(error => { readyPromise = null; throw error; });
  }
  async function metadata(run, id, data, user, create = false) {
    await run(`INSERT INTO rp_conta_pagar_meta(registro_id,dados,criado_por,atualizado_por) VALUES(?,?,?,?)
      ON DUPLICATE KEY UPDATE dados=VALUES(dados),atualizado_por=VALUES(atualizado_por)`,
    [id, JSON.stringify(data), create ? user.id : null, user.id]);
  }
  async function rawRecords(run, ids, { lock = false } = {}) {
    return run(`SELECT r.id,r.modulo,r.linha_origem,r.dados,r.versao,m.dados AS meta FROM rp_erp_registro r LEFT JOIN rp_conta_pagar_meta m ON m.registro_id=r.id
      WHERE r.modulo='contas_pagar' AND r.id IN (${ids.map(() => "?").join(",")}) ORDER BY r.id` + (lock ? " FOR UPDATE" : ""), ids);
  }
  async function withOperation(context, req, key, action, payload, fn) {
    const operation = operationKey(key), author = payableId(req.usuario.id);
    const hash = createHash("sha256").update(stable(payload)).digest("hex");
    return context.transaction(async run => {
      const inserted = await run("INSERT IGNORE INTO rp_conta_pagar_operacao(operacao,usuario,acao,payload_hash) VALUES(?,?,?,?)", [operation, author, action, hash]);
      const [saved] = await run("SELECT usuario,acao,payload_hash,resultado FROM rp_conta_pagar_operacao WHERE operacao=? FOR UPDATE", [operation]);
      if (!saved || String(saved.usuario) !== String(author) || saved.acao !== action || saved.payload_hash !== hash)
        fail(409, "Esta identificação de operação já foi usada com outros dados. Atualize a consulta.");
      if (!inserted.affectedRows) {
        if (!saved.resultado) fail(409, "A operação está pendente de confirmação. Atualize antes de repetir.");
        let result;
        try { result = JSON.parse(saved.resultado); } catch { fail(409, "Não foi possível confirmar o resultado anterior desta operação."); }
        return { ...result, replayed: true };
      }
      const result = await fn(run, operation);
      await run("UPDATE rp_conta_pagar_operacao SET resultado=? WHERE operacao=?", [JSON.stringify(result), operation]);
      return result;
    });
  }
  async function lockedRecords(context, req, run, items, allowedOrigins = ["manual"]) {
    const ids = items.map(item => item.id), rows = await rawRecords(run, ids, { lock: true });
    if (rows.length !== items.length) fail(409, "Uma das contas não está mais disponível. Atualize a listagem.");
    const expected = new Map(items.map(item => [String(item.id), item.version]));
    const origins = await loadPayableOrigins(run, ids, { lock: true });
    const permissions = payablePermissions(req), today = context.today();
    return rows.map(row => {
      if (Number(row.versao) !== expected.get(String(row.id))) fail(409, "A conta #" + row.id + " mudou. Reabra a consulta antes de continuar.");
      const origin = origins.get(String(row.id));
      if (!allowedOrigins.includes(origin.type)) fail(409, "A conta #" + row.id + " pertence a " + ({ os: "uma OS", alimentacao: "um fechamento de alimentação", industrial: "um processo industrial", corporativa: "uma solicitação corporativa" })[origin.type] + ". Faça a operação pelo módulo de origem.");
      return { row, normalized: normalizePayable(row, context.columns, { origin, permissions, today }), data: rowData(row, context.columns), meta: rowMeta(row) };
    });
  }
  async function evidence(context, req, rows, origins) {
    const attachments = new Map(rows.map(row => [String(row.id), []]));
    if (!rows.length) return attachments;
    const ids = rows.map(row => payableId(row.id)), slots = ids.map(() => "?").join(",");
    const manualFiles = await optionalTable(context.q, `SELECT id,registro_id,nome,mime FROM rp_cp_anexo WHERE registro_id IN (${slots}) ORDER BY id`, ids);
    for (const file of manualFiles) attachments.get(String(file.registro_id))?.push({ id: "manual:" + file.id, sourceId: String(file.id), name: file.nome, url: "/colaborador/api/oficina/contas-pagar/" + payableId(file.registro_id) + "/anexos/" + payableId(file.id), type: file.mime, source: "manual" });
    const mealPairs = [...origins.entries()].filter(([, origin]) => origin.type === "alimentacao");
    if (mealPairs.length) {
      const mealIds = mealPairs.map(([, origin]) => payableId(origin.id));
      const docs = await optionalTable(context.q, `SELECT fechamento_id,tipo FROM alimentacao_comprovantes WHERE fechamento_id IN (${mealIds.map(() => "?").join(",")})`, mealIds);
      for (const [registro, origin] of mealPairs) {
        const own = docs.filter(doc => String(doc.fechamento_id) === origin.id);
        origin.hasInvoice = own.some(doc => doc.tipo === "nf"); origin.hasBoleto = own.some(doc => doc.tipo === "boleto"); origin.hasPaymentProof = own.some(doc => doc.tipo === "pagamento");
        for (const doc of own) if (["nf", "boleto", "pagamento"].includes(doc.tipo)) attachments.get(registro).push({ id: "alimentacao:" + origin.id + ":" + doc.tipo, name: ({ nf: "Nota fiscal", boleto: "Boleto para pagamento", pagamento: "Comprovante de pagamento" })[doc.tipo] + " · " + origin.id + ".pdf", url: "/colaborador/api/oficina/titulos-alimentacao/" + origin.id + "/" + doc.tipo, type: "application/pdf", source: "alimentacao" });
      }
    }
    const osPairs = [...origins.entries()].filter(([, origin]) => origin.type === "os" && origin.documentId != null);
    if (osPairs.length && req.of?.["emissao-notas"]) {
      const docs = osPairs.map(([, origin]) => origin.documentId);
      const files = await optionalTable(context.q, `SELECT doc,nome,mime FROM of_documento_arquivo WHERE doc IN (${docs.map(() => "?").join(",")})`, docs);
      for (const [registro, origin] of osPairs) for (const file of files.filter(file => Number(file.doc) === origin.documentId)) attachments.get(registro).push({ id: "os:" + file.doc, name: file.nome, type: file.mime, source: "os", url: "/colaborador/api/oficina/ordens/" + origin.os + "/notas/" + origin.documentId + "/arquivo" });
    }
    const industrialPairs = [...origins.entries()].filter(([, origin]) => origin.type === "industrial");
    const industrialIds = Array.from(new Set(industrialPairs.flatMap(([, origin]) => [origin.documentFileId, ...origin.paymentFileIds].filter(Boolean))));
    if (industrialIds.length) {
      const files = await optionalTable(context.q, `SELECT id,nome,mime FROM ind_arquivo WHERE id IN (${industrialIds.map(() => "?").join(",")})`, industrialIds.map(payableId));
      for (const [registro, origin] of industrialPairs) for (const file of files.filter(file => [origin.documentFileId, ...origin.paymentFileIds].includes(String(file.id)))) attachments.get(registro).push({ id: "industrial:" + file.id, name: file.nome, type: file.mime, source: "industrial", url: "/colaborador/api/oficina/industrial/arquivos/" + payableId(file.id) });
    }
    return attachments;
  }
  return {
    ready,
    async list(req) {
      const permissions = requireContasPagar(req), context = await ready();
      const cursor = req.query?.cursor == null || req.query.cursor === "0" ? 0 : payableId(req.query.cursor);
      const limit = req.query?.limit == null ? MAX_BATCH : Number(req.query.limit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_BATCH) fail(422, "O limite deve estar entre 1 e 500 contas.");
      const raw = await context.q(`SELECT r.id,r.modulo,r.linha_origem,r.dados,r.versao,m.dados AS meta FROM rp_erp_registro r LEFT JOIN rp_conta_pagar_meta m ON m.registro_id=r.id
        WHERE r.modulo='contas_pagar' AND r.id>? ORDER BY r.id LIMIT ${limit + 1}`, [cursor]);
      const rows = raw.slice(0, limit), today = context.today();
      const origins = await loadPayableOrigins(context.q, rows.map(row => row.id));
      const files = await evidence(context, req, rows, origins);
      return { records: rows.map(row => normalizePayable(row, context.columns, { origin: origins.get(String(row.id)), permissions, today, attachments: files.get(String(row.id)) || [] })),
        nextCursor: raw.length > limit ? String(rows.at(-1).id) : null, today, permissions };
    },
    async getRecord(req, id, { run, lock = false } = {}) {
      const permissions = requireContasPagar(req), context = await ready(), db = run || context.q;
      if (lock && !run) throw Error("A trava da conta exige uma transação.");
      const [row] = await rawRecords(db, [payableId(id)], { lock });
      if (!row) fail(404, "Conta a pagar não encontrada.");
      const origins = await loadPayableOrigins(db, [row.id], { lock });
      return normalizePayable(row, context.columns, { origin: origins.get(String(row.id)), permissions, today: context.today() });
    },
    async save(req) {
      const body = req.body || {}, editing = body.id != null;
      requireContasPagar(req, editing ? "edit" : "create");
      const input = normalizePayableInput(body.record), id = editing ? payableId(body.id) : null, expected = editing ? version(body.version) : null;
      const context = await ready(), columns = context.columns, mapping = payableColumns(columns);
      return withOperation(context, req, body.operation, editing ? "editar" : "criar", { id, version: expected, record: input }, async (run, operation) => {
        let data, meta, nextVersion, savedId;
        if (editing) {
          const [current] = await lockedRecords(context, req, run, [{ id, version: expected }]);
          if (!current.normalized.canEdit) fail(409, "Edite somente contas manuais em aberto e sem baixa registrada.");
          data = [...current.data]; meta = { ...current.meta }; nextVersion = expected + 1; savedId = id;
        } else {
          data = columns.map(() => ""); meta = { criadoNoModulo: true }; nextVersion = 1;
          data[mapping.status] = "aberto"; data[mapping.paidAmount] = "0,00"; data[mapping.paidDate] = "";
          if (mapping.issued >= 0) data[mapping.issued] = brDate(context.today());
        }
        for (const key of MUTABLE) {
          meta[key] = input[key];
          if (mapping[key] >= 0) data[mapping[key]] = ["amount", "discount"].includes(key) ? brAmount(input[key]) : ["due", "competence"].includes(key) ? brDate(input[key]) : input[key];
        }
        if (editing) {
          const changed = await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?", [JSON.stringify(data), id, expected]);
          if (changed.affectedRows !== 1) fail(409, "A conta mudou durante a edição. Atualize a consulta.");
        } else {
          const added = await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contas_pagar',?,?)", [JSON.stringify(data), operation]);
          savedId = payableId(added.insertId);
        }
        await metadata(run, savedId, meta, req.usuario, !editing);
        await context.audit(req.usuario.id, editing ? "contas_pagar_editar" : "contas_pagar_criar", JSON.stringify({ id: savedId, version: nextVersion, operation }), req.ip, run);
        return { ok: true, id: String(savedId), version: nextVersion };
      });
    },
    async pay(req, value, corporate = false) {
      requireContasPagar(req, "pay");
      const body = req.body || {}, id = payableId(value), expected = version(corporate ? Number(body.version) : body.version);
      const amount = centavos(body.value), date = payableDate(body.date), bank = safeText(body.bank, 120, "a conta financeira", true);
      if (!amount || amount > MAX_CENTS) fail(422, "Informe um valor de baixa positivo em reais, por exemplo 123,45.");
      const context = await ready();
      if (date > context.today()) fail(422, "A data efetiva do pagamento não pode ser futura.");
      await context.ensureBankSchema?.();
      let proof=null;
      if(corporate){
        const anexos=await import("./contas-pagar-anexos.js");
        proof=await anexos.validarAnexoConta(req.file);
        await context.q(anexos.esquema);
      }
      return withOperation(context, req, body.operation, "baixar", { id, version: expected, value: amount, date, bank, ...(corporate?{corporate:true,proofHash:createHash("sha256").update(proof.corpo).digest("hex"),proofName:proof.nome}:{}) }, async (run, operation) => {
        const [current] = await lockedRecords(context, req, run, [{ id, version: expected }], corporate?["corporativa"]:["manual"]);
        await context.requireRegisteredBank?.(run,bank,date);
        if(corporate){
          const origin=current.normalized.origin;
          const [source]=await run("SELECT s.status,s.liberado,s.utilizado,d.valor FROM rp_corp_despesa d JOIN rp_corp_solicitacao s ON s.id=d.solicitacao WHERE d.id=? AND d.registro_id=? AND s.id=? FOR UPDATE",[origin.id,id,origin.sourceId]);
          if(!source||!["liberada","concluida"].includes(source.status)||Number(source.liberado)<Number(source.utilizado)||Number(source.valor)!==current.normalized.amount)fail(409,"A autorização corporativa ou o valor da despesa está divergente. Confira a solicitação de origem.");
        }
        if (!current.normalized.canPay || amount > current.normalized.balance) fail(409, "Confira o saldo atual antes de registrar a baixa.");
        const caixa = context.base.resumo.caixa_bancos?.colunas;
        if (!Array.isArray(caixa)) fail(409, "A base de caixa e bancos está indisponível.");
        const mapping = payableColumns(context.columns), paymentColumns = [...context.columns];
        // O cálculo compartilhado usa os nomes canônicos. A cópia mantém todos os
        // índices do schema histórico e só esta baixa grava o estado normalizado.
        for (const [key, index] of Object.entries(mapping)) if (index >= 0) paymentColumns[index] = FIELDS[key][0];
        const paymentData = [...current.data];
        paymentData[mapping.status] = current.normalized.status === "partial" ? "parcial" : "aberto";
        const baixa = prepararBaixa(MODULO, paymentColumns, paymentData, brAmount(amount), date, bank, caixa);
        if (!baixa) fail(409, "Não foi possível conciliar a baixa com o saldo da conta.");
        if (caixa.includes("Categoria")) baixa.caixa[caixa.indexOf("Categoria")] = current.normalized.category;
        baixa.caixa[caixa.indexOf("Histórico")] = "Pagamento · " + current.normalized.document + " · " + bank;
        await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)", [JSON.stringify(baixa.caixa), operation]);
        const changed = await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?", [JSON.stringify(baixa.dados), id, expected]);
        if (changed.affectedRows !== 1) fail(409, "O saldo mudou durante a baixa. Atualize a consulta.");
        if(corporate){
          const anexos=await run("SELECT id FROM rp_cp_anexo WHERE registro_id=? FOR UPDATE",[id]);
          if(anexos.length>=12)fail(409,"Esta conta atingiu o limite de comprovantes e anexos.");
          const saved=await run("INSERT INTO rp_cp_anexo(registro_id,nome,mime,tamanho,corpo,autor) VALUES(?,?,?,?,?,?)",[id,proof.nome,proof.mime,proof.tamanho,proof.corpo,req.usuario.id]);
          await run("INSERT INTO rp_corp_evento(solicitacao,chave,autor,acao,nota,valor) VALUES(?,?,?,?,?,?)",[current.normalized.origin.sourceId,operation,req.usuario.id,"pagamento","Pagamento registrado em Contas a Pagar · conta #"+id+" · "+date+" · "+bank+" · comprovante #"+saved.insertId,amount]);
        }
        await context.audit(req.usuario.id, "contas_pagar_baixa", JSON.stringify({ id, valor: amount, data: date, conta: bank, operation }), req.ip, run);
        return { ok: true, id: String(id), version: expected + 1, paidAmount: current.normalized.paidAmount + amount, balance: current.normalized.balance - amount };
      });
    },
    async reversePayment(req, value) {
      requireContasPagar(req, "delete");
      requireContasPagar(req, "pay");
      const body=req.body||{}, id=payableId(value), expected=version(body.version);
      const motivo=safeText(body.motivo,500,"o motivo do estorno",true), date=payableDate(body.date);
      const context=await ready();
      if(body.confirmed!==true||date>context.today())fail(422,"Confirme a regularização financeira e a data do estorno.");
      await context.ensureBankSchema?.();
      return withOperation(context,req,body.operation,"estorno_pagamento",{id,version:expected,motivo,date},async(run,operation)=>{
        const [row]=await rawRecords(run,[id],{lock:true});
        if(!row||Number(row.versao)!==expected)fail(409,"A conta mudou. Atualize a consulta.");
        const origin=(await loadPayableOrigins(run,[id],{lock:true})).get(String(id));
        const r=normalizePayable(row,context.columns,{origin,permissions:payablePermissions(req),today:context.today()});
        if(!r.canReversePayment)fail(409,"Estorno indisponível para esta conta.");
        const mapping=payableColumns(context.columns), cols=context.base.resumo.caixa_bancos?.colunas;
        if(!Array.isArray(cols)||!["Data","Tipo","Valor","Histórico","Cliente"].every(k=>cols.includes(k)))fail(409,"Base de caixa incompatível.");
        const idx=k=>cols.indexOf(k);
        let candidates=[];
        if(origin.type==="alimentacao"){
          const [f]=await run("SELECT id,status,total FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[origin.id]);
          if(!f||f.status!=="pago"||r.status!=="paid"||r.document!=="ALIM-"+origin.id||r.amount!==centavos(String(f.total).replace(".",",")))fail(409,"Fechamento divergente.");
          const [proof]=await run("SELECT tipo FROM alimentacao_comprovantes WHERE fechamento_id=? AND tipo='pagamento' FOR UPDATE",[origin.id]);
          if(!proof)fail(409,"Comprovante original não localizado.");
          candidates=await run("SELECT c.id,c.dados FROM rp_erp_registro c LEFT JOIN rp_cp_estorno_pagamento e ON e.caixa_original=c.id WHERE c.modulo='caixa_bancos' AND e.id IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(c.dados,?))=? AND JSON_UNQUOTE(JSON_EXTRACT(c.dados,?))='D' FOR UPDATE",["$["+idx("Histórico")+"]","Pagamento · "+r.document+" · "+r.bank,"$["+idx("Tipo")+"]"]);
          candidates=candidates.filter(c=>{const d=JSON.parse(c.dados);return d[idx("Cliente")]===r.supplier&&d[idx("Data")]===r.paidDate.split("-").reverse().join("/")&&centavos(d[idx("Valor")])===r.paidAmount;});
          if(candidates.length!==1)fail(409,"Não foi possível identificar uma única baixa original no caixa. Nenhum saldo foi alterado.");
        }else{
          candidates=await run("SELECT c.id,c.dados FROM rp_conta_pagar_operacao o JOIN rp_erp_registro c ON c.operacao=o.operacao AND c.modulo='caixa_bancos' LEFT JOIN rp_cp_estorno_pagamento e ON e.caixa_original=c.id WHERE o.acao='baixar' AND JSON_UNQUOTE(JSON_EXTRACT(o.resultado,'$.id'))=? AND e.id IS NULL ORDER BY c.id FOR UPDATE",[String(id)]);
        }
        const debits=candidates.map(c=>({id:c.id,data:JSON.parse(c.dados)}));
        if(!debits.length||debits.some(c=>c.data[idx("Tipo")]!=="D"||!(centavos(c.data[idx("Valor")])>0))||debits.reduce((a,c)=>a+centavos(c.data[idx("Valor")]),0)!==r.paidAmount)fail(409,"Baixas originais não conciliadas integralmente. Regularize a origem antes do estorno.");
        const {randomUUID}=await import("node:crypto");
        for(const c of debits){
          const d=[...c.data];d[idx("Data")]=date.split("-").reverse().join("/");d[idx("Tipo")]="C";d[idx("Histórico")]="Estorno · "+c.data[idx("Histórico")]+" · conta #"+id;
          const result=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)",[JSON.stringify(d),randomUUID()]);
          await context.copyBankLink?.(run,c.id,result.insertId,req.usuario.id);
          await run("INSERT INTO rp_cp_estorno_pagamento(registro_id,caixa_original,caixa_estorno,usuario,motivo,registro) VALUES(?,?,?,?,?,?)",[id,c.id,result.insertId,req.usuario.id,motivo,JSON.stringify({conta:rowData(row,context.columns),caixa:c.data})]);
        }
        if(origin.type==="alimentacao"){
          await run("INSERT INTO rp_cp_estorno_comprovante(fechamento_id,operacao,arquivo,sha256,autor,criado_original) SELECT fechamento_id,?,arquivo,sha256,autor,criado_em FROM alimentacao_comprovantes WHERE fechamento_id=? AND tipo='pagamento'",[operation,origin.id]);
          await run("DELETE FROM alimentacao_comprovantes WHERE fechamento_id=? AND tipo='pagamento'",[origin.id]);
          await run("UPDATE alimentacao_fechamentos SET status='aguardando_pagamento' WHERE id=?",[origin.id]);
        }
        const data=rowData(row,context.columns);data[mapping.paidAmount]="0,00";data[mapping.paidDate]="";data[mapping.status]="aberto";
        const changed=await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?",[JSON.stringify(data),id,expected]);
        if(changed.affectedRows!==1)fail(409,"A conta mudou durante o estorno.");
        if(origin.type==="corporativa") await run("INSERT INTO rp_corp_evento(solicitacao,chave,autor,acao,nota,valor) VALUES(?,?,?,?,?,?)",[origin.sourceId,operation,req.usuario.id,"estorno_pagamento","Estorno em Contas a Pagar · conta #"+id+" · "+motivo,r.paidAmount]);
        await context.audit(req.usuario.id,"contas_pagar_estornar_pagamento",JSON.stringify({id,motivo,date,operation,valor:r.paidAmount,caixa:debits.map(c=>c.id)}),req.ip,run);
        return {ok:true,id:String(id),balance:r.amount,version:expected+1};
      });
    },
    async archiveMeal(req,value){
      requireContasPagar(req,"delete");
      const body=req.body||{},id=payableId(value),expected=version(body.version),motivo=safeText(body.motivo,500,"o motivo da exclusão",true);
      if(body.notaRegularizada!==true)fail(422,"Confirme a regularização da nota fiscal com o fornecedor.");
      const context=await ready();
      return withOperation(context,req,body.operation,"arquivar_alimentacao",{id,version:expected,motivo},async(run,operation)=>{
        const [row]=await rawRecords(run,[id],{lock:true});
        if(!row||Number(row.versao)!==expected)fail(409,"A conta mudou. Atualize a consulta.");
        const origin=(await loadPayableOrigins(run,[id],{lock:true})).get(String(id));
        const r=normalizePayable(row,context.columns,{origin,permissions:payablePermissions(req),today:context.today()});
        if(!r.canDeleteMeal)fail(409,"Estorne primeiro o pagamento.");
        const [f]=await run("SELECT * FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[origin.id]);
        if(!f||f.status!=="aguardando_pagamento")fail(409,"Fechamento alterado.");
        const [proof]=await run("SELECT tipo FROM alimentacao_comprovantes WHERE fechamento_id=? AND tipo='pagamento' FOR UPDATE",[origin.id]);
        if(proof)fail(409,"Existe comprovante ativo de pagamento.");
        const pedidos=await run("SELECT id,usuario_id,preco FROM alimentacao_pedidos WHERE fechamento_id=? ORDER BY id FOR UPDATE",[origin.id]);
        if(!pedidos.length)fail(409,"Fechamento sem pedidos vinculados.");
        const {estornarTitulo}=await import("../alimentacao-erp.js");
        await estornarTitulo(run,f,{cols:context.columns});
        await run("INSERT INTO alimentacao_fechamentos_estornos(fechamento_id,usuario_id,motivo,status_anterior,titulo_id,pedidos) VALUES(?,?,?,?,?,?)",[origin.id,req.usuario.id,motivo,f.status,id,JSON.stringify(pedidos)]);
        await run("UPDATE alimentacao_pedidos SET fechamento_id=NULL WHERE fechamento_id=?",[origin.id]);
        await run("UPDATE alimentacao_fechamentos SET status='estornado' WHERE id=?",[origin.id]);
        await run("INSERT INTO alimentacao_fechamentos_excluidos(fechamento_id,excluido_por,motivo) VALUES(?,?,?)",[origin.id,req.usuario.id,motivo]);
        await context.audit(req.usuario.id,"contas_pagar_excluir_alimentacao",JSON.stringify({id,fechamento:origin.id,motivo,operation,pedidosLiberados:pedidos.length}),req.ip,run);
        return {ok:true,id:String(id)};
      });
    },
    async categories(req) {
      requireContasPagar(req, "manage");
      const body = req.body || {}, items = itemsInput(body.items), category = safeText(body.category, 120, "a categoria", true), context = await ready();
      const mapping = payableColumns(context.columns);
      return withOperation(context, req, body.operation, "categorias", { items, category }, async (run, operation) => {
        const current = await lockedRecords(context, req, run, items);
        const changed = [];
        for (const item of current) {
          const data = [...item.data], meta = { ...item.meta, category };
          if (mapping.category >= 0) data[mapping.category] = category;
          const result = await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?", [JSON.stringify(data), item.row.id, item.row.versao]);
          if (result.affectedRows !== 1) fail(409, "Uma conta mudou durante a atualização. Nenhuma categoria foi gravada.");
          await metadata(run, item.row.id, meta, req.usuario);
          await context.audit(req.usuario.id, "contas_pagar_categoria", JSON.stringify({ id: item.row.id, anterior: item.normalized.category, categoria: category, operation }), req.ip, run);
          changed.push({ id: String(item.row.id), version: Number(item.row.versao) + 1 });
        }
        return { ok: true, items: changed };
      });
    },
    async archive(req) {
      requireContasPagar(req, "delete");
      const body = req.body || {}, items = itemsInput(body.items), context = await ready();
      return withOperation(context, req, body.operation, "arquivar", { items }, async (run, operation) => {
        const current = await lockedRecords(context, req, run, items);
        if (current.some(item => !item.normalized.canDelete)) fail(409, "Exclua somente contas manuais em aberto, sem pagamento e sem data de liquidação.");
        for (const item of current) {
          const result = await run("UPDATE rp_erp_registro SET modulo='contas_pagar_arquivada',versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?", [item.row.id, item.row.versao]);
          if (result.affectedRows !== 1) fail(409, "Uma conta mudou durante a exclusão. Nenhuma conta foi arquivada.");
          await metadata(run, item.row.id, { ...item.meta, arquivadoEm: new Date().toISOString(), arquivadoPor: req.usuario.id }, req.usuario);
          await context.audit(req.usuario.id, "contas_pagar_arquivar", JSON.stringify({ id: item.row.id, version: Number(item.row.versao) + 1, operation }), req.ip, run);
        }
        return { ok: true, archived: items.map(item => String(item.id)) };
      });
    },
  };
}

export const contasPagarService = createContasPagarService();
export function mountContasPagar(router, service = contasPagarService) {
  const route = handler => (req, res, next) => Promise.resolve().then(() => {
    if (req.method !== "GET" && !req.is("application/json")) fail(415, "Envie os dados em JSON.");
    return handler(req);
  }).then(value => res.set("Cache-Control", "private, no-store").json(value)).catch(error => {
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ erro: error.message });
    next(error);
  });
  router.get("/contas-pagar", route(req => service.list(req)));
  router.post("/contas-pagar/salvar", route(req => service.save(req)));
  router.post("/contas-pagar/:id/baixar", route(req => service.pay(req, req.params.id)));
  const proofUpload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024,fields:5,fieldSize:1000}}).single("arquivo");
  router.post("/contas-pagar/:id/baixar-corporativa",(req,res,next)=>{
    try{requireContasPagar(req,"pay");if(!req.is("multipart/form-data"))fail(415,"Envie o comprovante e os dados do pagamento.");}catch(e){return res.status(e.status||403).json({erro:e.message})}
    proofUpload(req,res,e=>{
      if(e)return e instanceof multer.MulterError?res.status(e.code==="LIMIT_FILE_SIZE"?413:422).json({erro:"Envie um único comprovante de até 5 MB."}):next(e);
      Promise.resolve(service.pay(req,req.params.id,true)).then(v=>res.set("Cache-Control","private, no-store").json(v)).catch(e=>e.status>=400&&e.status<500?res.status(e.status).json({erro:e.message}):next(e));
    });
  });
  router.post("/contas-pagar/:id/estornar-pagamento", route(req => service.reversePayment(req,req.params.id)));
  router.post("/contas-pagar/:id/excluir-alimentacao", route(req => service.archiveMeal(req,req.params.id)));
  router.post("/contas-pagar/categorias", route(req => service.categories(req)));
  router.post("/contas-pagar/excluir", route(req => service.archive(req)));
}
