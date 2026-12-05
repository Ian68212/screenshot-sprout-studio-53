export const assuntosRh = Object.freeze({
  atestado: "Atestado ou declaração",
  ponto: "Ajuste de ponto",
  documento: "Envio de documento",
  homologacao: "Homologação ou rescisão",
  ferias: "Férias",
  holerite: "Holerite",
  beneficios: "Benefícios",
  atendimento: "Falar com o RH",
  cadastro: "Atualização cadastral",
});

export const estadosRh = Object.freeze({
  recebido: "Recebida",
  em_analise: "Em andamento",
  aguardando: "Aguardando complemento",
  validado: "Validado",
  recusado: "Recusado",
  avaliado: "Avaliada",
  autorizado: "Autorizada",
  nao_autorizado: "Não autorizada",
  concluido: "Concluída",
});

export function setorRh(setor) {
  const nome = String(setor ?? "").trim().toLocaleLowerCase("pt-BR");
  return nome === "rh" || nome === "recursos humanos";
}

const atendimentoRh = {
  recebido: { assumir: "em_analise", responder: "em_analise", pedir_complemento: "aguardando", validar: "validado", recusar: "recusado" },
  em_analise: { assumir: "em_analise", responder: "em_analise", pedir_complemento: "aguardando", validar: "validado", recusar: "recusado", avaliar: "avaliado" },
  aguardando: { assumir: "aguardando", responder: "aguardando", pedir_complemento: "aguardando" },
  avaliado: {
    assumir: "avaliado", responder: "avaliado", pedir_complemento: "aguardando", validar: "validado", recusar: "recusado",
    autorizar: "autorizado", nao_autorizar: "nao_autorizado", concluir: "concluido",
  },
};

function fluxoRh(status, equipe) {
  if (!equipe) return status === "aguardando" ? { complementar: "em_analise" } : {};
  return Object.hasOwn(atendimentoRh, status) ? atendimentoRh[status] : {};
}

export function transicaoRh(status, acao, equipe) {
  const fluxo = fluxoRh(status, equipe);
  return Object.hasOwn(fluxo, acao) ? fluxo[acao] : null;
}

export function acoesDisponiveisRh(pedido, equipe) {
  return Object.keys(fluxoRh(pedido.status, equipe)).filter(acao => acao !== "assumir" || !pedido.responsavel_id);
}

export function dataRhValida(valor) {
  if (typeof valor !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(valor + "T00:00:00Z");
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}
