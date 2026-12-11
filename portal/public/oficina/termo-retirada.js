export function declaracao(nome, cpf) {
  return "Eu, " + nome + ", CPF " + cpf + ", confirmo que estou retirando da Rodrinox Pro os equipamentos relacionados abaixo.";
}
export function descricao(item) {
  return ["OS RX-" + String(item.id).padStart(6,"0"), item.tipo || "Equipamento", item.plaqueta,
    item.serie && "Série " + item.serie, item.cliente].filter(Boolean).join(" · ");
}
