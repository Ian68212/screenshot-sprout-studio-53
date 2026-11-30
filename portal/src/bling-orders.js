import { createHash } from "node:crypto";
import { isBlingDate, isBlingId } from "./bling-finance.js";

export const ORDER_PERMISSIONS = Object.freeze({
  vendas: "bling.vendas.criar",
  compras: "bling.estoque.criar",
});

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const orderId = value => isBlingId(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const textField = (value, max) => typeof value === "string" && value.trim().length <= max ? value.trim() : null;
const positive = (value, maximum) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= maximum;

export const isOrderRequestId = value => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

export function orderFingerprint(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function orderPayload(resource, body) {
  if (!Object.hasOwn(ORDER_PERMISSIONS, resource) || !isRecord(body)) return null;
  const sales = resource === "vendas";
  const recipient = orderId(body.participanteId);
  if (!recipient || !isBlingDate(body.data) || !isBlingDate(body.dataPrevista) || body.dataPrevista < body.data ||
      (sales && (!isBlingDate(body.dataSaida) || body.dataSaida < body.data))) return null;
  const allowed = ["participanteId", "data", "dataPrevista", "dataSaida", "referencia", "observacoes", "itens"];
  if (Object.keys(body).some(key => !allowed.includes(key)) || (!sales && Object.hasOwn(body, "dataSaida"))) return null;
  const reference = textField(body.referencia ?? "", 60);
  const notes = textField(body.observacoes ?? "", 2000);
  if (reference === null || notes === null || !Array.isArray(body.itens) || !body.itens.length || body.itens.length > 50) return null;

  const items = [];
  for (const row of body.itens) {
    if (!isRecord(row) || Object.keys(row).some(key => !["produtoId", "descricao", "unidade", "quantidade", "valor"].includes(key))) return null;
    const id = orderId(row.produtoId);
    const description = textField(row.descricao, 120);
    const unit = textField(row.unidade ?? "", 12);
    if (!id || !description || unit === null || !positive(row.quantidade, 1000000) ||
        !positive(row.valor, 100000000) || row.quantidade * row.valor > 1000000000) return null;
    items.push({
      produto: { id }, descricao: description, ...(unit ? { unidade: unit } : {}),
      quantidade: row.quantidade, valor: row.valor,
    });
  }
  if (items.reduce((sum, row) => sum + row.valor * row.quantidade, 0) > 1000000000) return null;

  return {
    [sales ? "contato" : "fornecedor"]: { id: recipient },
    data: body.data,
    dataPrevista: body.dataPrevista,
    ...(sales ? { dataSaida: body.dataSaida } : {}),
    ...(reference ? { [sales ? "numeroPedidoCompra" : "ordemCompra"]: reference } : {}),
    ...(notes ? { observacoes: notes } : {}),
    itens: items,
    ...(sales ? { parcelas: [] } : {}),
  };
}

export function salesOrderEditableFields(row) {
  return {
    dataPrevista: isBlingDate(row.dataPrevista) ? row.dataPrevista : null,
    numeroPedidoCompra: row.numeroPedidoCompra ?? "",
    observacoes: row.observacoes ?? "",
    observacoesInternas: row.observacoesInternas ?? "",
  };
}

export function salesOrderChanges(body, current) {
  if (!isRecord(body) || !Object.keys(body).length) return null;
  const changes = {};
  for (const [name, value] of Object.entries(body)) {
    if (name === "dataPrevista" && isBlingDate(value) && (!isBlingDate(current.data) || value >= current.data)) {
      changes[name] = value;
    } else if (["numeroPedidoCompra", "observacoes", "observacoesInternas"].includes(name)) {
      const text = textField(value, name === "numeroPedidoCompra" ? 60 : 2000);
      if (text === null) return null;
      changes[name] = text;
    } else return null;
  }
  return changes;
}
