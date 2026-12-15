export const clienteArcos = "McDonald's Brasil / Arcos Dourados";
export const pedidoActions = Object.freeze({
  visualizar: "Visualizar pedidos",
  notificacoes: "Receber notificações de pedidos",
  historico: "Consultar histórico de pedidos",
  comentar: "Comentar e anexar documentos aos pedidos",
  status: "Alterar status, classificação e prazo dos pedidos",
  delegar: "Delegar pedidos",
  pcp: "Encaminhar pedidos ao PCP",
  tarefas: "Criar tarefas de pedidos",
  exportar: "Exportar pedidos",
  arquivar: "Arquivar pedidos",
  excluir: "Excluir e restaurar pedidos na lixeira",
  integracao: "Administrar sincronização de pedidos",
});
export const pedidoModuleKeys = ["central-pedidos", ...Object.keys(pedidoActions).map(action => "pedidos." + action)];

