function falhar(status, message) {
  throw Object.assign(new Error(message), {status, oficina:true});
}

export function validarLoteArcos(linhas) {
  if (!Array.isArray(linhas) || !linhas.length || linhas.length > 100)
    falhar(422, "Informe de 1 a 100 pedidos.");
  const vistos = new Set();
  return linhas.map(({ pedido, destino } = {}) => {
    pedido = String(pedido ?? "").trim();
    destino = String(destino ?? "").trim().toUpperCase();
    if (!/^\d{1,30}$/.test(pedido) || !/^[A-Z0-9]{2,12}$/.test(destino))
      falhar(422, "Informe número do pedido e sigla válidos em todas as linhas.");
    if (vistos.has(pedido)) falhar(422, "Pedido repetido no lote: " + pedido);
    vistos.add(pedido);
    return { pedido, destino };
  });
}


export function correspondeArcos(dados,pedido,sigla) {
  const d=typeof dados==="string"?JSON.parse(dados):dados||{}, destino=d.destino||d.destinoPreparado||{};
  const numero=destino.pedido?.numero||destino.numero||d.pedidoNumero;
  return String(numero||"")===String(pedido) &&
    String(destino.sigla||"").toUpperCase()===String(sigla).toUpperCase();
}

