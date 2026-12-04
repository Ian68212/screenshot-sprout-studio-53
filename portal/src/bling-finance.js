import { createHash } from "node:crypto";

export const isFinanceResource = resource => resource === "pagar" || resource === "receber";
export const isBlingId = value => (typeof value !== "number" || Number.isSafeInteger(value)) &&
  /^[1-9]\d{0,17}$/.test(String(value));
export const isBlingDate = value => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

export function financeDueDateQuery(resource, from, to, page) {
  const period = resource === "pagar"
    ? { dataVencimentoInicial: from, dataVencimentoFinal: to }
    : { tipoFiltroData: "V", dataInicial: from, dataFinal: to };
  return new URLSearchParams({ pagina: String(page), limite: "100", ...period });
}

export function isFinancePeriod(from, to) {
  if (!isBlingDate(from) || !isBlingDate(to) || from > to) return false;
  const anniversary = new Date(from);
  const originalMonth = anniversary.getUTCMonth();
  anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 1);
  if (anniversary.getUTCMonth() !== originalMonth) anniversary.setUTCDate(0);
  return to <= anniversary.toISOString().slice(0, 10);
}

export function cents(value) {
  if (!["number", "string"].includes(typeof value) || String(value).trim() === "") return null;
  const amount = Number(value);
  const scaled = Math.round(amount * 100);
  return Number.isSafeInteger(scaled) && Math.abs(amount * 100 - scaled) < 0.0001 ? scaled : null;
}

export function isOpenFinance(row) {
  return [1, 3, 6].includes(Number(row?.situacao?.id ?? row?.situacao));
}

const referenceFields = ["categoria", "portador", "formaPagamento"];
const noteFields = ["historico", "numeroDocumento"];
const editableFields = ["vencimento", "valor", ...referenceFields, ...noteFields];

function reference(value) {
  const id = value?.id ?? value;
  if (!isBlingId(id) || !Number.isSafeInteger(Number(id))) return null;
  return { id: Number(id) };
}

function financeFields(body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = {};
  for (const [name, value] of Object.entries(body)) {
    if (!allowed.includes(name)) return null;
    if (["vencimento", "dataEmissao", "competencia"].includes(name) && isBlingDate(value)) fields[name] = value;
    else if (name === "valor" && typeof value === "number" && cents(value) > 0 && value <= 999999999) fields[name] = value;
    else if (noteFields.includes(name) && typeof value === "string" && value.length <= (name === "historico" ? 2000 : 250)) fields[name] = value;
    else if ([...referenceFields, "contato"].includes(name) && reference(value)) fields[name] = reference(value);
    else return null;
  }
  return fields;
}

export function createFinancePayload(body) {
  const fields = financeFields(body, [...editableFields, "contato", "dataEmissao", "competencia"]);
  if (!fields?.contato || !fields.vencimento || !fields.valor) return null;
  return { ...fields, situacao: 1, ocorrencia: { tipo: 1 } };
}

export function financeRevision(row) {
  const values = [
    row.id, row.situacao?.id ?? row.situacao, row.saldo, row.contato?.id,
    ...editableFields.map(field => row[field]?.id ?? row[field]),
    row.vendedor?.id, row.dataEmissao, row.competencia, row.vencimentoOriginal,
    row.numeroBanco, row.contaContabil?.id, row.borderos, row.ocorrencia, row.origem?.id,
  ];
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export function editFinancePayload(row, changes) {
  const fields = financeFields(changes, editableFields);
  if (!fields || !Object.keys(fields).length || Number(row.situacao?.id ?? row.situacao) !== 1 ||
      cents(row.saldo) <= 0 || cents(row.saldo) !== cents(row.valor) ||
      !reference(row.contato) || !isBlingDate(row.vencimento) || row.origem?.id ||
      (row.ocorrencia?.tipo != null && Number(row.ocorrencia.tipo) !== 1) ||
      !Array.isArray(row.borderos) || row.borderos.length) return null;

  const payload = {
    situacao: Number(row.situacao?.id ?? row.situacao),
    contato: reference(row.contato),
    vencimento: row.vencimento,
    valor: Number(row.valor),
  };
  for (const field of [...noteFields, "dataEmissao", "competencia"]) {
    if (typeof row[field] === "string") payload[field] = row[field];
  }
  for (const field of [...referenceFields, "vendedor"]) {
    const current = row[field] ?? (field === "portador" ? row.contaContabil : undefined);
    if (reference(current)) payload[field] = reference(current);
  }
  return { ...payload, ...fields };
}

const adjustmentFields = ["juros", "desconto", "acrescimo", "tarifa"];

export function settlementPayload(body, row) {
  if (!isBlingDate(body?.data) || !reference(body.portador) ||
      typeof body.valor !== "number" || cents(body.valor) <= 0 || body.valor > 999999999) return null;
  if (body.categoria != null && !reference(body.categoria)) return null;
  if (body.historico != null && (typeof body.historico !== "string" || body.historico.length > 2000)) return null;
  if (body.usarVencimento === true && !isBlingDate(row.vencimento)) return null;
  const adjustments = {};
  for (const field of adjustmentFields) {
    if (body[field] == null) continue;
    if (typeof body[field] !== "number" || cents(body[field]) == null || body[field] < 0 || body[field] > 999999999) return null;
    adjustments[field] = body[field];
  }
  if ((cents(adjustments.desconto) ?? 0) > cents(body.valor)) return null;

  return {
    data: body.usarVencimento === true ? row.vencimento : body.data,
    usarDataVencimento: body.usarVencimento === true,
    portador: reference(body.portador),
    categoria: reference(body.categoria) ?? reference(row.categoria) ?? { id: 0 },
    historico: body.historico ?? (typeof row.historico === "string" ? row.historico : ""),
    valorRecebido: body.valor,
    ...adjustments,
  };
}

export function settlementIsCurrent(body, row) {
  const balance = cents(row?.saldo);
  return [1, 3].includes(Number(row?.situacao?.id ?? row?.situacao)) && balance > 0 && cents(body.valor) <= balance &&
    (body.saldoEsperado == null ? cents(body.valor) === balance : cents(body.saldoEsperado) === balance);
}

export function linkedBordero(row, borderoId, bordero) {
  if (!isBlingId(borderoId) || String(bordero?.id) !== String(borderoId) ||
      !Array.isArray(row?.borderos) || !row.borderos.some(item => String(item?.id ?? item) === String(borderoId)) ||
      !Array.isArray(bordero.pagamentos) || !isBlingDate(bordero.data)) return null;

  const contactId = String(row.contato?.id);
  const document = String(row.numeroDocumento ?? "").trim();
  const payments = bordero.pagamentos.filter(p => String(p.contato?.id) === contactId &&
    String(p.numeroDocumento ?? "").trim() === document && cents(p.valorPago) > 0);
  if (payments.length !== 1 || !isBlingId(contactId) || (!document && bordero.pagamentos.length !== 1)) return null;
  return { payment: payments[0], single: bordero.pagamentos.length === 1 };
}

export function compareFinanceRows(cached, live) {
  const savedById = new Map(cached.map(row => [String(row.id), row]));
  const liveById = new Map(live.map(row => [String(row.id), row]));
  const changes = [];
  for (const [id, current] of liveById) {
    const saved = savedById.get(id);
    if (!saved) {
      changes.push({ id, tipo: "Somente no Bling", atual: current });
      continue;
    }
    const fields = [];
    if (saved.vencimento !== current.vencimento) fields.push("Vencimento");
    if (Number(saved.situacao?.id ?? saved.situacao) !== Number(current.situacao?.id ?? current.situacao)) fields.push("Situação");
    if (cents(saved.valor) !== cents(current.valor)) fields.push("Valor original");
    if ((isOpenFinance(saved) || isOpenFinance(current)) && cents(saved.saldo) !== cents(current.saldo)) fields.push("Saldo em aberto");
    if (fields.length) changes.push({ id, tipo: fields.join(", "), anterior: saved, atual: current });
  }
  for (const [id, saved] of savedById) {
    if (!liveById.has(id)) changes.push({ id, tipo: "Somente na última sincronização", anterior: saved });
  }
  return changes;
}

export function financeOpenTotals(rows) {
  let count = 0;
  let balance = 0;
  let missing = 0;
  for (const row of rows) {
    if (!isOpenFinance(row)) continue;
    count++;
    const value = cents(row.saldo);
    if (value === null || value < 0) missing++;
    else balance += value;
  }
  return { count, balance: missing ? null : balance / 100, missing };
}

export function reuseClosedFinanceDetails(listRow, previous) {
  if (!previous?._geDone || isOpenFinance(listRow) ||
      Number(listRow.situacao?.id ?? listRow.situacao) !== Number(previous.situacao?.id ?? previous.situacao) ||
      listRow.vencimento !== previous.vencimento || cents(listRow.valor) !== cents(previous.valor)) return;
  const currentContactId = listRow.contato?.id;
  if (currentContactId != null && String(currentContactId) !== String(previous.contato?.id)) return;
  const contact = listRow.contato?.nome ? listRow.contato : previous.contato;
  Object.assign(listRow, { ...previous, ...listRow, contato: contact });
}


export function financeCsv(rows, kind) {
  const columns = kind === "conciliacao"
    ? ["id", "contato", "historico", "numeroDocumento", "vencimento", "situacao", "valor", "saldo", "formaPagamento", "portador"]
    : ["id", "contato", "historico", "formaPagamento", "numeroIdentificacao", "numeroDocumento", "vencimento", "valor", "situacao"];
  const safe = value => {
    let text = String(value == null ? "" : typeof value === "object" ? value.nome ?? value.descricao ?? value.id ?? "" : value);
    if (/^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + [columns.join(";"), ...rows.map(row => columns.map(key => safe(row[key])).join(";"))].join("\r\n");
}
