import { isBlingDate, isBlingId } from "./bling-finance.js";

const plain = value => value && typeof value === "object" && !Array.isArray(value);
const id = value => isBlingId(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const amount = (value, maximum = 99999999) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= maximum;
const reference = value => plain(value) && id(value.id) ? { id: id(value.id) } : null;
const nullableRefs = new Set(["vendedor", "categoria", "loja"]);
const listFields = new Set(["pecas", "servicos", "parcelas", "tecnicos"]);
export const orderValues = new Set(["contato", ...nullableRefs, ...listFields, "valorFrete", "desconto"]);

function line(row, type) {
  if (!plain(row)) return null;
  if (type === "parcelas") {
    if (!reference(row.formaPagamento) || !isBlingDate(row.dataVencimento) || !amount(row.valor) || row.valor === 0 ||
        typeof row.observacoes !== "string" || row.observacoes.length > 500) return null;
    return { formaPagamento: reference(row.formaPagamento), dataVencimento: row.dataVencimento, valor: row.valor, observacoes: row.observacoes };
  }
  const pieces = type === "pecas";
  const field = pieces ? "quantidade" : "horas";
  if (!reference(row.produto) || !amount(row[field], 1000000) || row[field] === 0 ||
      !amount(row.valorUnitario) || !amount(row.desconto ?? 0, 100)) return null;
  const value = { produto: reference(row.produto), [field]: row[field], valorUnitario: row.valorUnitario, desconto: row.desconto ?? 0 };
  if (row.precoLista !== undefined) {
    if (!amount(row.precoLista)) return null;
    value.precoLista = row.precoLista;
  }
  if (pieces) {
    if (typeof row.unidade !== "string" || row.unidade.length > 12) return null;
    return { ...value, unidade: row.unidade };
  }
  if (typeof row.orcar !== "boolean" || typeof row.concluido !== "boolean") return null;
  return { ...value, orcar: row.orcar, concluido: row.concluido, valorTotal: serviceLineTotal(value, "horas") };
}

export function serviceLineTotal(row, field) {
  return Math.round((row[field] * row.valorUnitario * (1 - (row.desconto ?? 0) / 100) + Number.EPSILON) * 100) / 100;
}

export function normalizeServiceValue(key, value) {
  if (key === "valorFrete") return amount(value) ? value : undefined;
  if (key === "desconto") {
    if (!plain(value) || !["REAL", "PERCENTUAL"].includes(value.unidade) ||
        !amount(value.valor, value.unidade === "PERCENTUAL" ? 100 : 99999999)) return undefined;
    return { valor: value.valor, unidade: value.unidade };
  }
  if (value === null && nullableRefs.has(key)) return null;
  if (key === "loja") {
    const store = reference(value);
    if (!store) return undefined;
    if (value.unidadeNegocio != null) {
      const unit = reference(value.unidadeNegocio);
      if (!unit) return undefined;
      store.unidadeNegocio = unit;
    }
    return store;
  }
  if (["contato", "vendedor", "categoria"].includes(key)) return reference(value) ?? undefined;
  if (!Array.isArray(value) || value.length > 80) return undefined;
  if (key === "tecnicos") {
    const ids = value.map(id);
    return ids.some(value => value === null) ? undefined : [...new Set(ids)];
  }
  const rows = value.map(row => line(row, key));
  return rows.some(row => row === null) ? undefined : rows;
}

export function serviceTotals(body, changed) {
  if (changed.includes("pecas")) body.totalPecas = sumLines(body.pecas, "quantidade");
  if (changed.includes("servicos")) body.totalServicos = sumLines(body.servicos, "horas");
  if (changed.some(key => ["pecas", "servicos", "valorFrete", "desconto"].includes(key))) {
    const subtotal = Number(body.totalPecas ?? sumLines(body.pecas, "quantidade"))
      + Number(body.totalServicos ?? sumLines(body.servicos, "horas")) + Number(body.valorFrete ?? 0);
    const discount = Number(body.desconto?.valor ?? 0);
    const deduction = body.desconto?.unidade === "PERCENTUAL" ? subtotal * discount / 100 : discount;
    if (!Number.isFinite(subtotal) || !Number.isFinite(deduction) || deduction > subtotal) return false;
    body.total = Math.round((subtotal - deduction + Number.EPSILON) * 100) / 100;
  }
  if (changed.includes("parcelas") || changed.some(key => ["pecas", "servicos", "valorFrete", "desconto"].includes(key))) {
    const installments = body.parcelas ?? [];
    if (installments.length && installments.reduce((sum, row) => sum + Math.round(Number(row.valor) * 100), 0)
        !== Math.round(Number(body.total) * 100)) return false;
  }
  return true;
}

function sumLines(rows, field) {
  return (rows ?? []).reduce((sum, row) => sum + Math.round(serviceLineTotal(row, field) * 100), 0) / 100;
}
