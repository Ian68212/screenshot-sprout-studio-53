import { isBlingId } from "./bling-finance.js";

const header = ["id_ordem", "tipo", "base", "nome", "valor"];
const baseTypes = new Set(["pecas", "servicos"]);
const keyOf = name => name.trim().normalize("NFC").toLocaleLowerCase("pt-BR");

export function csvRows(source) {
  const records = [];
  let record = [], field = "", state = "plain", line = 1, start = 1;
  const cell = () => { record.push(field); field = ""; state = "plain"; };
  const row = () => {
    cell();
    if (record.some(value => value.trim())) records.push({ cells: record, line: start });
    record = [];
  };
  const input = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (state === "quoted") {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') state = "closed";
      else { field += char; if (char === "\n") line++; }
      continue;
    }
    if (char === ";") cell();
    else if (char === "\n") { row(); start = ++line; }
    else if (char === '"' && state === "plain" && !field) state = "quoted";
    else if (char === '"' || state === "closed") throw Error("Confira as aspas na linha " + line + ".");
    else field += char;
  }
  if (state === "quoted") throw Error("Uma coluna entre aspas ficou aberta na linha " + start + ".");
  row();
  return records;
}

export function parseServiceOrderHistory(csv) {
  if (typeof csv !== "string" || Buffer.byteLength(csv) > 48000 || csv.includes("\0")) {
    throw Error("Selecione um arquivo CSV UTF-8 de até 48 KB.");
  }
  const [first, ...rows] = csvRows(csv);
  if (!first || first.cells.map(cell => cell.trim().toLowerCase()).join(";") !== header.join(";")) {
    throw Error("Use as colunas do modelo, com ponto e vírgula como separador.");
  }
  if (!rows.length || rows.length > 120) throw Error("Inclua de 1 a 120 linhas de dados no CSV.");
  const orders = new Map();
  for (const { cells, line } of rows) {
    const [id, type, base, name, value] = cells.map(cell => cell.trim());
    const invalid = () => { throw Error("Revise o ID, o tipo, a base, o nome e o valor na linha " + line + "."); };
    if (cells.length !== 5 || !isBlingId(id) || !name || name.length > 120) invalid();
    if (!orders.has(id)) orders.set(id, { comissoes: [], campos: [] });
    const order = orders.get(id);
    if (type === "campo" && !base && cells[4].length <= 2000) {
      order.campos.push({ nome: name, valor: cells[4] });
    } else if (type === "comissao" && baseTypes.has(base) && /^\d{1,3}([,.]\d{1,4})?$/.test(value)) {
      const percentual = Number(value.replace(",", "."));
      if (percentual > 100) invalid();
      order.comissoes.push({ tipo: base, responsavel: name, percentual });
    } else invalid();
  }
  if (orders.size > 20) throw Error("Importe até 20 ordens por arquivo.");
  return orders;
}

function mergeRows(existing, incoming, key, value, name, type) {
  const current = new Map();
  for (const row of existing) {
    const id = key(row);
    if (!current.has(id)) current.set(id, new Set());
    current.get(id).add(value(row));
  }
  const groups = new Map();
  for (const row of incoming) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  const rows = [...existing];
  let repetidos = 0;
  const conflitos = [];
  for (const [id, candidates] of groups) {
    const [row] = candidates;
    const values = new Set(candidates.map(value));
    const recorded = current.get(id);
    if (values.size !== 1 || (recorded && !recorded.has(value(row)))) {
      conflitos.push({ tipo: type, nome: name(row) });
      continue;
    }
    if (!recorded) rows.push(row);
    repetidos += candidates.length - Number(!recorded);
  }
  return { rows, novos: rows.length - existing.length, repetidos, conflitos };
}

export function mergeServiceOrderHistory(current, incoming) {
  const fields = mergeRows(current.campos, incoming.campos, row => keyOf(row.nome), row => row.valor, row => row.nome, "campo");
  const commissions = mergeRows(current.comissoes, incoming.comissoes, row => row.tipo + "\0" + keyOf(row.responsavel),
    row => row.percentual, row => row.responsavel + " · " + row.tipo, "comissão");
  return {
    dados: { campos: fields.rows, comissoes: commissions.rows },
    novos: fields.novos + commissions.novos,
    repetidos: fields.repetidos + commissions.repetidos,
    conflitos: [...fields.conflitos, ...commissions.conflitos],
    limite: fields.rows.length > 40 || commissions.rows.length > 40,
  };
}
