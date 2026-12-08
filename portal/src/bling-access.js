export const BLING_PERMISSIONS = Object.freeze({
  "bling.colaboradores.ver": "ERP · Consultar colaboradores",
  "bling.cadastros.ver": "ERP · Consultar cadastros",
  "bling.cadastros.criar": "ERP · Incluir cadastros",
  "bling.cadastros.excluir": "ERP · Excluir contatos",
  "bling.cadastros.editar": "ERP · Editar cadastros",
  "bling.vendas.ver": "ERP · Consultar vendas e serviços",
  "bling.vendas.criar": "ERP · Incluir pedidos de venda",
  "bling.vendas.editar": "ERP · Editar pedidos de venda",
  "bling.vendas.criar_os": "ERP · Criar ordem de serviço a partir da Central de Pedidos",
  "bling.vendas.editar_os": "ERP · Editar dados e situação de ordens de serviço",
  "bling.vendas.excluir_os": "ERP · Excluir ordens de serviço",
  "bling.estoque.ver": "ERP · Consultar compras e estoque",
  "bling.estoque.movimentar": "ERP · Lançar saída de peças de ordens de serviço",
  "bling.estoque.gerirProducao": "ERP · Criar e gerenciar ordens de produção",
  "bling.estoque.criar": "ERP · Incluir pedidos de compra",
  "bling.fiscal.ver": "ERP · Consultar notas fiscais",
  "bling.fiscal.incluir": "ERP · Incluir NF-e de saída",
  "bling.fiscal.incluir_nfce": "ERP · Gerar NFC-e a partir de ordens de serviço",
  "bling.fiscal.cancelar": "ERP · Cancelar NF-e na SEFAZ",
  "bling.fiscal.corrigir": "ERP · Registrar carta de correção na SEFAZ",
  "bling.fiscal.enviar": "ERP · Transmitir NF-e de saída à SEFAZ",
  "bling.fiscal.excluir": "ERP · Excluir NF-e de saída pendente",
  "bling.fiscal.contas": "ERP · Lançar ou estornar contas pela nota fiscal",
  "bling.fiscal.estoque": "ERP · Lançar ou estornar estoque pela nota fiscal",
  "bling.fiscal.exportar": "ERP · Baixar XML e DANFE",
  "bling.financeiro.ver": "ERP · Consultar financeiro",
  "bling.financeiro.incluir": "ERP · Incluir títulos",
  "bling.financeiro.editar": "ERP · Editar títulos",
  "bling.financeiro.baixar": "ERP · Baixar títulos",
  "bling.financeiro.estornar": "ERP · Estornar baixas",
  "bling.financeiro.excluir": "ERP · Excluir títulos",
  "bling.financeiro.exportar": "ERP · Imprimir e exportar relatórios financeiros",
  "bling.relatorios.ver": "ERP · Consultar relatórios gerenciais",
});

const sections = {
  "bling.colaboradores.ver": ["funcionarios"],
  "bling.cadastros.ver": ["contatos", "produtos", "vendedores", "categoriasProdutos"],
  "bling.vendas.ver": ["vendas", "anuncios", "propostas", "ordensServico", "contratos", "logisticas"],
  "bling.estoque.ver": ["estoques", "depositos", "compras", "fornecedores", "ordensProducao"],
  "bling.fiscal.ver": ["notas", "notasEntrada", "nfce", "nfse"],
  "bling.financeiro.ver": ["pagar", "receber", "caixas", "formas", "portadores", "categorias"],
  "bling.relatorios.ver": ["relatorioDiario", "relatorioMensal", "relatorioCanal", "relatorioCaixas"],
};
const resources = Object.fromEntries(Object.entries(sections).flatMap(([key, values]) => values.map(value => [value, key])));

export function blingResourcePermission(resource) {
  return Object.hasOwn(resources, resource) ? resources[resource] : null;
}

export function blingAccess(user, rules) {
  const permissions = Object.fromEntries(Object.keys(BLING_PERMISSIONS).map(key => [key, user.perfil === "admin"]));
  const targets = { perfil: user.perfil, setor: user.setor_id, cargo: user.cargo_id, usuario: user.id };
  for (const [scope, target] of Object.entries(targets)) {
    if (target == null) continue;
    for (const row of rules) {
      if (row.escopo === scope && String(row.alvo) === String(target) && Object.hasOwn(permissions, row.botao)) {
        permissions[row.botao] = Number(row.permitido) === 1;
      }
    }
  }
  for (const key of Object.keys(permissions)) {
    const read = key.replace(/\.[^.]+$/, ".ver");
    if (key !== read && !permissions[read]) permissions[key] = false;
  }
  const visible = Object.entries(resources)
    .filter(([, key]) => permissions[key])
    .map(([resource]) => resource);
  if (!permissions["bling.financeiro.ver"]) {
    const index = visible.indexOf("relatorioCaixas");
    if (index >= 0) visible.splice(index, 1);
  }
  if (user.perfil === "admin") visible.push("cadastrosOficiais", "integracaoBling");
  return { permissions, resources: visible };
}

