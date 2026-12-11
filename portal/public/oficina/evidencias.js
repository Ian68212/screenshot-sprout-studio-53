export const ETR = "Evidência Técnica de Recebimento (ETR)";
export const ETPM = "Evidência Técnica Pós-Manutenção (ETPM)";
export function roteiroComEvidencias(fases) {
  const lista = fases.filter(f => f !== ETPM);
  const teste = lista.indexOf("Em teste");
  lista.splice(teste >= 0 ? teste + 1 : lista.indexOf("Concluída"), 0, ETPM);
  return lista;
}
