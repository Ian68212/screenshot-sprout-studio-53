export const assuntosRh = Object.freeze({
  atestado: "Atestado ou declaração",
  ponto: "Ajuste de ponto",
  documento: "Envio de documento",
  homologacao: "Homologação ou rescisão",
  ferias: "Férias",
  holerite: "Holerite",
  beneficios: "Benefícios",
  atendimento: "Falar com o RH",
});

export const estadosRh = Object.freeze({
  recebido: "Recebido",
  em_analise: "Em análise",
  aguardando: "Aguardando complemento",
  concluido: "Concluído",
});

export function setorRh(setor) {
  const nome = String(setor ?? "").trim().toLocaleLowerCase("pt-BR");
  return nome === "rh" || nome === "recursos humanos";
}

export function transicaoRh(status, acao, equipe) {
  if (!Object.hasOwn(estadosRh, status) || status === "concluido") return null;
  if (!equipe) return acao === "complementar" && status === "aguardando" ? "em_analise" : null;
  if (acao === "assumir") return status === "recebido" ? "em_analise" : status;
  if (acao === "responder") return status === "recebido" ? "em_analise" : status;
  if (acao === "pedir_complemento") return "aguardando";
  if (acao === "concluir") return "concluido";
  return null;
}

export function dataRhValida(valor) {
  if (typeof valor !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(valor + "T00:00:00Z");
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}
