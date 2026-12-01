import { cents, isBlingId, isFinancePeriod } from "./bling-finance.js";

export const NFE_STATUS = Object.freeze({
  1: "Pendente", 2: "Cancelada", 3: "Aguardando recibo", 4: "Rejeitada",
  5: "Autorizada", 6: "Emitida DANFE", 7: "Registrada", 8: "Aguardando protocolo",
  9: "Denegada", 10: "Consulta situação", 11: "Bloqueada",
});

export function statusNfe(row) {
  return Number(row?.situacao?.valor ?? row?.situacao?.id ?? row?.situacao);
}

export const fiscalKey = value => typeof value === "string" && /^\d{44}$/.test(value);

export function nfeOutFilters(query) {
  const { de = "", ate = "", situacao = "", canal = "", q = "", pagina = "1" } = query;
  if (![de, ate, situacao, canal, q, pagina].every(value => typeof value === "string") ||
      q.trim().length > 100 || !/^\d{1,3}$/.test(pagina) || Number(pagina) < 1 ||
      (canal && !isBlingId(canal)) || (situacao && !Object.hasOwn(NFE_STATUS, situacao))) return null;
  if ((!de && !ate) ? situacao !== "1" : !isFinancePeriod(de, ate)) return null;
  return { de, ate, situacao, canal, q: q.trim(), pagina: Number(pagina) };
}

export function nfeListPath(filters, page, situation) {
  const params = new URLSearchParams({ tipo: "1", pagina: String(page), limite: "100" });
  if (filters.de) {
    params.set("dataEmissaoInicial", filters.de + " 00:00:00");
    params.set("dataEmissaoFinal", filters.ate + " 23:59:59");
  }
  if (situation) params.set("situacao", situation);
  return "nfe?" + params;
}

function text(value) {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function noteAmount(row) {
  const value = cents(row.valorNota ?? row.valor);
  return value === null || value < 0 ? null : value;
}

export function nfeOutRow(row) {
  if (!isBlingId(row?.id) || (row.tipo != null && Number(row.tipo) !== 1)) return null;
  return {
    id: String(row.id), numero: text(row.numero), emissao: text(row.dataEmissao),
    cliente: text(row.contato?.nome), documento: text(row.contato?.numeroDocumento),
    canal: text(row.loja?.id), situacao: statusNfe(row),
    valorCentavos: noteAmount(row), temChave: fiscalKey(row.chaveAcesso),
  };
}

function fold(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function filterOutgoing(rows, filters) {
  const search = fold(filters.q);
  const compact = search.replace(/[.\/\-\s]/g, "");
  const numeric = /^\d+$/.test(search) ? search.replace(/^0+(?=\d)/, "") : null;
  return rows.filter(row => {
    if (filters.canal && row.canal !== filters.canal) return false;
    if (!search) return true;
    const document = fold(row.documento.replace(/[.\/\-\s]/g, ""));
    return fold(row.cliente).includes(search) || row.numero === search ||
      (numeric !== null && row.numero.replace(/^0+(?=\d)/, "") === numeric) ||
      (compact.length >= 4 && /^[a-z0-9]+$/.test(compact) && /\d/.test(compact) && document.includes(compact));
  }).sort((a, b) => b.emissao.slice(0, 10).localeCompare(a.emissao.slice(0, 10)) || b.numero.localeCompare(a.numero, "pt-BR", { numeric: true }) || b.emissao.localeCompare(a.emissao));
}

export function nfeSelection(value, max) {
  if (!Array.isArray(value) || !value.length || value.length > max || value.some(id => !isBlingId(id))) return null;
  return [...new Set(value.map(String))];
}
