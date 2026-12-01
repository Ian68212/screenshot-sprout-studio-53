const columns = [
  ["restaurante", 0, 20], ["numero", 20, 30], ["emissao", 30, 45],
  ["codigo", 45, 60], ["quantidade", 60, 70], ["descricao", 70, 123],
  ["reais", 123, 143], ["dolares", 143, 163], ["responsavel", 163, 187],
  ["observacao", 187, 441], ["oc", 441, 445], ["cnpj", 445, 463],
];

export function decodificarPedidos(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

function erro(linha, motivo) {
  throw new Error(`Linha ${linha}: ${motivo}.`);
}

function decimal(value, linha) {
  if (!value) return null;
  if (!/^-?(?:\d{1,12}(?:[,.]\d{1,6})?|\d{1,3}(?:\.\d{3})+,\d{1,6})$/.test(value)) {
    erro(linha, "valor numérico inválido");
  }
  const normalized = value.includes(",") ? value.replaceAll(".", "").replace(",", ".") : value;
  if (normalized.split(".")[0].replace("-", "").length > 12) erro(linha, "valor numérico excede o limite");
  return normalized;
}

function emissao(value, linha) {
  const matched = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!matched) erro(linha, "data de emissão inválida");
  const [, day, month, year] = matched;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(iso + "T00:00:00Z");
  if (year < "1000" || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== iso) {
    erro(linha, "data de emissão inválida");
  }
  return iso;
}

export function interpretarMcd(buffer) {
  const lines = decodificarPedidos(buffer).split(/\r?\n/);
  const validHeader = line => line.startsWith("RESTAURANTE") && line.indexOf("PEDIDO") === 20
    && line.indexOf("ITEM") === 45 && line.indexOf("QTDE") === 60
    && line.indexOf("OBSERVA") === 187 && line.indexOf("CNPJ") === 444;
  if (!validHeader(lines[0])) erro(1, "cabeçalho de transmissão desconhecido");
  const orders = new Map();
  let order, item;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    const n = index + 1;
    if (!line.trim() || validHeader(line)) continue;
    if (/\p{C}/u.test(line) || line.slice(463).trim()) erro(n, "registro fora do formato");
    const row = Object.fromEntries(columns.map(([key, start, end]) => [key, line.slice(start, end).trim()]));
    const { restaurante, numero, codigo, descricao, observacao, responsavel, oc } = row;
    if (numero) {
      const cnpj = row.cnpj || (order?.numero === numero ? order.cnpj : "");
      const digits = cnpj.replace(/[.\/-]/g, "");
      if (!/^\d{1,10}$/.test(numero) || !/^\d{14}$/.test(digits)) erro(n, "pedido ou CNPJ inválido");
      const key = `${digits}:${numero}`;
      const previous = orders.get(key);
      const date = row.emissao ? emissao(row.emissao, n) : previous?.emissao;
      if (!date || (!restaurante && !previous)) erro(n, "restaurante ou emissão ausente");
      order = previous || { restaurante, cnpj, numero, emissao: date, itens: [] };
      if ((restaurante && restaurante !== order.restaurante) || date !== order.emissao) {
        erro(n, "dados divergentes para o mesmo pedido");
      }
      orders.set(key, order);
      item = order.itens.at(-1);
    } else if (!order || (restaurante && restaurante !== order.restaurante) || row.emissao || row.cnpj) {
      erro(n, "continuação sem pedido correspondente");
    }
    if (codigo) {
      if (!/^[\w.-]{1,15}$/.test(codigo)) erro(n, "código de item inválido");
      item = {
        codigo, quantidade: decimal(row.quantidade, n), descricao: descricao || null,
        reais: decimal(row.reais, n), dolares: decimal(row.dolares, n),
        responsavel: responsavel || null, observacao: observacao || null, oc: oc || null,
      };
      order.itens.push(item);
    } else {
      if (!item || row.quantidade || row.reais || row.dolares || responsavel || oc || (!descricao && !observacao)) {
        erro(n, "continuação de item inválida");
      }
      if (descricao) item.descricao = [item.descricao, descricao].filter(Boolean).join(" ");
      if (observacao) item.observacao = [item.observacao, observacao].filter(Boolean).join("\n");
    }
  }
  if (!orders.size) erro(1, "arquivo sem pedidos");
  return [...orders.values()];
}
