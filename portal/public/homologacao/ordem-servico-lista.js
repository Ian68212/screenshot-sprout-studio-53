const resource = "consulta/ordensServico";
export const detailFilters = ["loja", "tecnico", "origem", "peca", "servico"];
const localKeys = ["busca", ...detailFilters];
const maxPages = 100;
const fold = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const digits = value => String(value ?? "").replace(/\D/g, "");
const comparable = item => [item?.id, item?.nome, item?.codigo, item?.descricao];
const has = (values, term) => values.some(value => fold(value).includes(fold(term)));

export function serviceListParams(filters) {
  const params = new URLSearchParams(filters);
  for (const key of localKeys) params.delete(key);
  return params;
}

export function hasLocalFilters(filters) {
  return localKeys.some(key => !!filters.get(key));
}

export function validOrderId(id) {
  return /^[1-9]\d{0,17}$/.test(String(id ?? ""));
}

export function serviceListTotals(rows) {
  let cents = 0;
  for (const { total } of rows) {
    if (total == null || total === "" || !Number.isFinite(Number(total))) return { quantity: rows.length, amount: null };
    cents += Math.round(Number(total) * 100);
  }
  return { quantity: rows.length, amount: Number.isSafeInteger(cents) ? cents / 100 : null };
}

export function orderMatchesDetails(order, filters) {
  const store = filters.get("loja");
  if (store && String(order?.loja?.id || "0") !== store) return false;
  const technical = filters.get("tecnico");
  if (technical && !has([order.tecnico, ...(order.tecnicos ?? []).flatMap(item => typeof item === "object" ? comparable(item) : [item])], technical)) return false;
  const origin = filters.get("origem");
  if (origin && !has([order.equipamento], origin)) return false;
  return [["peca", order.pecas], ["servico", order.servicos]].every(([key, list]) =>
    !filters.get(key) || has((list ?? []).flatMap(row => comparable(row.produto)), filters.get(key)));
}

export function contactMatches(contact, term) {
  const typed = digits(term);
  if (String(term).includes("@")) return has([contact.email, contact.emailNotaFiscal], term);
  if (!/^[-.\/\s\d]+$/.test(term)) return false;
  if (typed.length === 8) {
    return [contact.endereco?.geral, contact.endereco?.cobranca]
      .some(address => digits(address?.cep) === typed);
  }
  return [11, 14].includes(typed.length) && digits(contact.numeroDocumento) === typed;
}

export function contactSearch(term) {
  return term.includes("@") || (/^[-.\/\s\d]+$/.test(term) && [8, 11, 14].includes(digits(term).length));
}

export async function listAllServiceOrders(request, filters, active, progress, force) {
  const rows = new Map();
  for (let page = 1; page <= maxPages; page++) {
    if (!active()) return null;
    const params = serviceListParams(filters);
    params.set("pagina", page);
    params.set("limite", "100");
    if (force) params.set("atualizar", "1");
    const result = await request(resource + "?" + params);
    if (!active()) return null;
    if (!Array.isArray(result?.data)) throw Error("A consulta não retornou uma lista de ordens.");
    const before = rows.size;
    for (const row of result.data) if (validOrderId(row.id)) rows.set(String(row.id), row);
    progress(rows.size);
    if (!result.hasMore) return [...rows.values()];
    if (before === rows.size) throw Error("A consulta de ordens ficou incompleta. Atualize a listagem.");
  }
  throw Error("A consulta excedeu 10.000 ordens. Use um intervalo de datas menor.");
}

export async function matchServiceOrders({ rows, filters, active, detail, contact, progress }) {
  const term = filters.get("busca") ?? "";
  const checkDetails = detailFilters.some(key => !!filters.get(key));
  const customerMatches = new Map();
  const matching = [];
  for (const [index, row] of rows.entries()) {
    if (!active()) return null;
    progress(index + 1, rows.length);
    const nameOrNumber = !term || fold(row.numero) === fold(term.replace(/^#/, "")) || has([row.contato?.nome], term);
    if (!nameOrNumber) {
      if (!contactSearch(term) || !validOrderId(row.contato?.id)) continue;
      const id = String(row.contato.id);
      if (!customerMatches.has(id)) customerMatches.set(id, contactMatches(await contact(id), term));
      if (!customerMatches.get(id)) continue;
    }
    if (checkDetails && !orderMatchesDetails(await detail(row.id), filters)) continue;
    matching.push(row);
  }
  return matching;
}
