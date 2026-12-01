# Integração Bling na Rodrinoxpro

## Diagnóstico de 30/11/2026

O Express serve os painéis oficiais a partir dos arquivos em portal/public/homologacao e portal/public/painel/homologacao. Ambos carregam o mesmo JavaScript de Gestão Empresarial. O ambiente oficial tem implantação automática e o ponto de recuperação do MySQL foi conferido no painel da hospedagem.

O snapshot anterior buscava as páginas antes de aplicar o filtro de vencimento, e a baixa enviava `valor` em vez de `valorRecebido`. Os retornos de listas podem omitir saldos. O valor original e o saldo de um título parcialmente liquidado representam valores diferentes. A sincronização nova consulta os detalhes dos títulos em aberto e reaproveita os detalhes já sincronizados de títulos encerrados sem alteração na listagem.

## Estado por funcionalidade

| Grupo | Recurso | Base | Estado |
| --- | --- | --- | --- |
| Conexão | OAuth, renovação, limites e cache | API e MySQL existentes | Cliente centralizado. Leituras podem renovar após 401. A escrita exige reconciliação após erro de resultado incerto. |
| Meu Negócio | Pedidos por dia, mês e canal | Pedidos paginados | Relatórios por data da venda e ID de loja. Totais indisponíveis quando faltam valores. Metas, margens e Curva ABC dependem de regras e dados adicionais. |
| Cadastros | Clientes, fornecedores, produtos e serviços | Contatos e produtos do Bling | Consulta, inclusão com verificação de CPF/CNPJ ou SKU, edição de campos selecionados e inativação. Exclusão, importação e edição em lote pendentes. |
| Cadastros | Colaborador e contato externo | Usuários, tabela de vínculos e API de contatos | Vínculo manual por IDs com CPF conferido no Bling e confirmação do cadastro do RH. O cadastro de usuário não tem CPF. Outras entidades e integrações setoriais pendentes. |
| Cadastros | Contas financeiras, categorias, depósitos, vendedores e formas de pagamento | API direta, conforme escopo | Consulta. Escritas pendentes. A referência pública consultada não lista um endpoint para listas de preço. |
| Vendas | Pedidos, anúncios, notas, propostas, logística, contratos e ordens de serviço | API direta ou parcial | Consultas no menu. Criação de pedidos de venda com cliente e produtos do Bling, e edição de prazo, referência e observações de pedidos em aberto. Ações fiscais e integração com PCP pendentes. |
| Fiscal | XML e DANFE de NF-e | Endpoint oficial de documentos da NF-e | Download administrativo. A API entrega conteúdo em base64 compactado com GZIP. NFC-e e NFS-e têm endpoints próprios. |
| Estoque | Saldos, depósitos, compras e ordens de produção | API direta ou parcial | Consultas disponíveis. Criação de pedido de compra com fornecedor e produtos do Bling. Recebimento, inventário, movimentações e rastreabilidade interna pendentes. |
| Financeiro | Edição, baixa, baixa parcial, baixa em lote, exclusão e estorno | Contas a pagar e receber e borderôs | Edição restrita a títulos em aberto sem baixa. Estorno restrito a um borderô individual vinculado. Baixa consulta o saldo real. Validação de gravações com respostas simuladas. |
| Financeiro | Recibo | Baixa identificada no borderô | Impressão com data, valor pago e referência confirmados. Bloqueia correspondências ambíguas. |
| Financeiro | Conciliação | Listagem e saldos dos títulos em aberto | Compara sincronização local com leitura ao vivo por ID, vencimento, situação, valor original e saldo. |
| Financeiro | Caixas e bancos | Consulta oficial de caixas | Relatório de créditos, débitos e movimento líquido por conta. Saldo de fechamento e projeções pendentes. |
| Financeiro | Remessas CNAB, conta digital, DAS MEI, GNRE/DARE-SP e espaço do contador | A referência consultada não lista endpoints equivalentes | Itens sem ação ativa. Boletos e remessas logísticas cobrem outros fluxos. |
| Administração | Permissões e auditoria | Sessão e auditoria da Rodrinoxpro | Consultas, escritas e exportação têm permissões por perfil, setor, cargo ou usuário. Todas as concessões começam desabilitadas para colaboradores e gestores. O servidor confere a regra efetiva. A tela Situação da integração apresenta autorização, escopos informados pelo Bling, sincronizações, quantidade de vínculos e auditoria recente. Filas e webhooks pendentes. |

## NF-e de saída

A tela fiscal combina a consulta normal com a consulta de canceladas para incluir todas as situações. Pesquisa e filtros são aplicados sobre a listagem do período, e o portal consulta os valores oficiais nos detalhes e indica a cobertura antes de apresentar o total. A listagem mostra quando o tamanho do período excede o limite da consulta. O canal usa o identificador da loja vinculada retornado pelo Bling.

Ações disponíveis com permissões distintas: incluir a partir de um pedido de venda, transmitir pendentes à SEFAZ, excluir pendentes, gerar DANFE consolidado e exportar XML em ZIP. Revisar pendentes abre uma consulta própria. Agrupamento de arquivos e operações fiscais aceitam até 15 notas por ação. O retorno da transmissão indica aceite da operação pelo Bling, e a situação fiscal precisa ser consultada para confirmar a autorização.

Envios, exclusões e geração a partir de pedidos usam a migração portal/migrations/20261201-bling-nfe-ops.js para manter o estado e evitar repetir uma operação de resultado incerto. As ações fiscais são verificadas com respostas simuladas. A inclusão manual, o envio de dados para loja virtual e o DANFE simplificado ficam disponíveis pela interface do Bling.

## Dados, testes e recuperação

- A Rodrinoxpro controla identidades internas, cargos, setores e acesso. O Bling permanece como fonte dos dados fiscais, comerciais, financeiros e de estoque que ele controla. O vínculo manual preserva os IDs e registra usuário, data e operação na auditoria.
- A migração portal/migrations/20261130-bling-registry.js é aditiva e reexecutável. O primeiro acesso administrativo à Central cria a tabela se necessário. A migração preserva as tabelas existentes e deixa a vinculação a cargo do operador. Uma reversão de código pode preservar a tabela e o histórico.
- Execute `cd portal && npm test`. O teste da migração exige `BLING_TEST_MYSQL_URL` apontando para o banco local e descartável `rodrinox_bling_test`. O workflow de validação usa um serviço MariaDB separado para esse teste.
- A migração portal/migrations/20261130-bling-orders.js guarda o identificador de cada envio, o estado e o ID confirmado. Envios sem confirmação ficam disponíveis para conferência. O portal não chama as rotas de estoque, financeiro ou emissão fiscal na criação de um pedido.
- Em produção, valide consultas, menus e acesso. Use respostas simuladas ou ambiente de testes autorizado para gravações financeiras, fiscais e de estoque.
- Para conciliar o histórico, compare períodos e situações equivalentes. Registre os horários das leituras e compare os IDs. O Bling pode mudar entre páginas durante uma leitura.

[Bling API V3](https://developer.bling.com.br/referencia) · [Limites](https://developer.bling.com.br/limites) · [Webhooks](https://developer.bling.com.br/webhooks).

### Preenchimento manual de notas de saída

O botão **Incluir nota fiscal** abre o formulário da Rodrinoxpro. O portal consulta
naturezas de operação, cadastros de contatos, produtos e formas de pagamento no
Bling. É possível preencher o destinatário e os itens na própria nota, informar
frete, acréscimos, desconto, parcelas e notas referenciadas. A opção de gerar
pelo pedido de venda permanece no formulário.

O portal grava por `POST /nfe` com a permissão de inclusão fiscal e exige o
número documentado pela API. O Bling atribui data de emissão e aplica a série e
as regras da natureza de operação configurada. A consulta de número inclui
canceladas e bloqueia numeração já usada em qualquer série. Uma resposta
incerta bloqueia novas tentativas para o mesmo número até conciliação no Bling.
A transmissão usa a ação fiscal própria.

A referência pública é [Bling API v3](https://developer.bling.com.br/referencia).
Regime informado por nota, indicador de presença, compra governamental e unidade
de negócio no cabeçalho são controles da tela nativa sem campos correspondentes
na criação de NF-e documentada. Emissão de exportação, crédito/débito, configuração
avançada de tributos, DANFE simplificado e envio à loja virtual são fluxos fora
deste formulário.

### Ações da NF-e na listagem

O menu de três pontos por nota oferece detalhes, DANFE, XML, transmissão e
exclusão quando aplicáveis. Com as permissões fiscais de contas e estoque,
também oferece lançamento e estorno desses movimentos. O lançamento de estoque
aceita o depósito padrão ou um depósito ativo retornado pelo Bling.
O servidor registra o último resultado de cada grupo e bloqueia novas tentativas
quando o resultado fica incerto. Os comandos afetam o financeiro e estoque reais
e são distintos da transmissão à SEFAZ.

A API pública de NF-e especifica os documentos PDF e XML. Emissão de Carta de
Correção, cancelamento de NF-e autorizada, DANFE simplificado e envio à loja
virtual podem ser acessados na interface do Bling.
