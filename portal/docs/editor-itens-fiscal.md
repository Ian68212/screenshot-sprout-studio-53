# Itens no emissor próprio

O formulário de Emissão de Notas usa um editor sobreposto por item. O nome do produto abre a ficha com Dados do item, ICMS, IPI, PIS/COFINS, Importação, Outros, Estoque, Retenções, IS, IBS e CBS. A aba ISS é independente e aparece para serviços.

## Dados e ações

- O objeto completo da linha é preservado, inclusive campos anteriores desconhecidos. Os grupos adicionais ficam em `item.detalhes`, versão 1. A composição específica da nota fica em `item.componentes`.
- Salvar no editor aplica uma cópia à nota em edição; cancelar, fechar e Escape descartam essa cópia. Salvar a nota persiste o JSON em `rp_fiscal_preparacao`.
- O cadastro do produto só muda mediante o botão explícito de criação/atualização. A operação usa versão, UUID, hash do pedido, transação e auditoria. Não há entrada de estoque implícita.
- Os botões de estoque consultam saldos reais por depósito. Ausência de saldo/limites aparece como não informada. A projeção é para a quantidade deste item, em sua unidade, e não baixa saldos. Divergência de unidade impede a projeção; não se presume conversão.
- O histórico filtra produto e destinatário exatos nos XMLs de saída autorizados disponíveis. Arquivos importados são identificados como autorização no XML; não representam consulta atual à SEFAZ. Cancelamentos conhecidos são respeitados.
- A perda da composição industrial é uma quantidade absoluta por kit. O total sugerido do componente é `(quantidade + perda) × quantidade de kits`.

## Valores

Quantidade aceita quatro casas decimais; preço do item aceita dez. Totais comerciais são arredondados em centavos com aritmética decimal inteira. Frete, desconto e despesas dos itens entram uma vez no total; os campos do cabeçalho são ajustes adicionais e são identificados assim na tela.

“Somar tributos informados nos itens” agrega os valores digitados, sem escolher alíquotas ou calcular enquadramento fiscal. Campos sem valores ficam preservados. CST e classificação são strings, preservando zeros iniciais. Os percentuais de cashback são metadados de edição e não são convertidos em diferimento.

## Integração fiscal

Este editor grava a ficha de preparação. A transmissão permanece no fluxo existente de vinculação/conferência de XML. Salvar a ficha não gera um XML tributário automaticamente nem altera um XML já vinculado. Essa limitação continua explícita na tela de preparação.

Referências primárias para a distinção dos grupos, consultadas em 13/12/2026:

- [Documentação oficial NF-e — SVRS](https://dfe-portal.svrs.rs.gov.br/NFe/Documentos)
- [Classificação tributária — SVRS](https://dfe-portal.svrs.rs.gov.br/DFE/ClassificacaoTributaria)
- [Validador de grupos RTC — SVRS](https://dfe-portal.svrs.rs.gov.br/Cff/ValidadorRTCNfe)

## Validação

Testes comportamentais cobrem precisão em centavos, preservação de grupos/zeros, identificação após troca de SKU, limites do JSON, projeção e unidade do estoque, atualização com conflito e repetição idempotente, cadastro sem saldo e histórico com destinatário/produto/autorização exatos.

Conferência no navegador com dados isolados: abas, ISS condicional, cancelar, salvar/reabrir a nota, consulta de depósitos, histórico, composição, criação e atualização de produto e telas de 320, 390, 1.024, 1.366 e 1.920 pixels. Arquivos reais da aplicação são servidos com CSP; nenhum registro de produção é usado nesses testes.
