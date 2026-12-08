# Conferência da inclusão e da clonagem de NF-e

Use a mesma nota de origem para conferir os dados no editor e na resposta do ERP. Na clonagem, confira o identificador da nova nota ao reabri-la. A coluna “A conferir” registra também os comportamentos que um print isolado não revela.

| Área | Campos e ações identificados nas referências | Implementação e pontos a conferir |
| --- | --- | --- |
| Abertura e cabeçalho | Clonar, origem da nota, tipo de saída, série, número, cancelar e salvar | O editor identifica a origem, mantém o rascunho local e pede numeração ao ERP em Salvar. Testar cancelamento e nova tentativa após interrupção. A série da origem é identificada como tal. |
| Atenção | Aviso no topo, item, descrição e CFOP que precisa de revisão | Conferência prévia do caso de saída interestadual com CFOP iniciado em 5, quando houver UF e CFOP da origem. Editar CFOP, revisar o aviso e conferir o valor enviado. Outras rejeições dependem do retorno do ERP. |
| Operação | Loja, unidade de negócio, natureza, emissão, saída, hora, regime tributário, finalidade e indicador de presença | Natureza, loja, finalidade, data e hora de saída têm controles. Emissão é tratada pelo ERP. Unidade, regime e presença ainda exigem mapeamento para edição e gravação. |
| Referências | Tipo do documento e identificação | Suporte às chaves de NF-e. Conferir o tratamento dos demais modelos de documento antes de habilitá-los. |
| Destinatário | Nome, pesquisa, editar e consultar contato, tipo de pessoa, documento, vendedor, consumidor final, CEP, UF, município, bairro, logradouro, número, complemento, fone e e-mail | Busca, dados cadastrais, documento e endereço no formulário. Vendedor, consumidor final e ações específicas do cadastro ainda precisam de integração. |
| Compra governamental | Ente governamental e controles condicionais | Consulta dos dados devolvidos na nota de origem. Edição e persistência pendentes. |
| Itens | Produto, código, unidade, quantidade, preço unitário, preço total, NCM, adicionar (Alt+Z), vincular, ações por ícone, informações, editar e remover | Tabela com editor lateral, abas fiscais e ações por linha. A corrente concilia o SKU com o catálogo, os cubos consultam saldo total e por depósito e o histórico filtra os pedidos do cliente pelo SKU. O lápis edita o rascunho e a lixeira remove o item. A visibilidade das ações depende das permissões e dos dados do item. |
| Cálculo de imposto | Cálculo automático, produtos, frete, seguro, despesas, desconto, total da nota, base e valor ICMS, base e valor ICMS ST, IPI, IS, IBS, CBS, serviços, ISSQN, Funrural, total faturado e tributos aproximados | Subtotal dos itens calculado no formulário. Frete, seguro, despesas e desconto editáveis. Tributos da origem para conferência quando disponíveis. Recálculo fiscal do rascunho e chave de ativação pendentes. |
| Retenções | Abrir e recolher a seção | Consulta dos valores disponíveis na origem. Levantar os campos internos da seção aberta e validar persistência. |
| Transporte | Tipo de transporte, frete por conta, transportadora, documento, IE, endereço, município e UF, placa, UF do veículo e RNTC | Modalidade do frete, transportadora, endereço e veículo no formulário. Verificar o tipo de transporte independente e o suporte ao RNTC. |
| Volumes | Quantidade, peso bruto e líquido, numeração, espécie e marca | Quantidade, pesos, numeração e espécie no formulário. Marca do veículo e marca do volume são dados distintos. A marca do volume exige mapeamento próprio. |
| Pagamento | Condição, gerar parcelas, categoria, vencimentos, valores e formas | A clonagem de saída carrega as parcelas da origem. Geração por prazos em dias, total informado e forma, com distribuição de centavos. Conferir categoria financeira e condições cadastradas no ERP. |
| Acesso ao XML | Pessoas autorizadas, abrir e recolher | Consulta quando o ERP devolve esses dados. Inclusão e exclusão de pessoas ainda precisam de integração. |
| Intermediador | Identificação do intermediador | CNPJ e usuário com persistência. Conferir a apresentação e os demais controles condicionais da conta. |
| Informações adicionais | Complementares, texto da natureza, informações de interesse do fisco e acesso às naturezas | Observações editáveis. Textos fiscais da natureza e acesso direto ao respectivo cadastro ainda precisam de integração. |

## Editor de item

- O campo de CFOP, os dados comerciais, a unidade tributável, o serviço, o documento referenciado, a exportação, a origem, as opções de ICMS e os tributos aproximados entram na requisição da nova NF-e quando preenchidos. O esquema público de inclusão não documenta CFOP, GTIN nem o grupo ICMS do item. Para esses valores, o portal compara o retorno da nota salva com o rascunho e exibe divergências ou ausência de confirmação. Ao mudar o SKU, quantidade, preço ou CFOP no editor, os valores absolutos de imposto copiados da origem precisam de nova conferência.
- IPI, PIS/COFINS, importação, retenções, IS, IBS e CBS consultam os dados que o ERP devolveu no item ou no XML de origem. A consulta ao XML respeita a permissão de exportação e verifica a chave da nota, a posição e o SKU. A edição desses grupos depende de um contrato de escrita e de validação fiscal.
- Criar ou atualizar um produto na conciliação utiliza as permissões de cadastro e a confirmação específica da operação. Aplicar ajustes ao item mantém a nota em rascunho. O histórico consulta cinco pedidos por página e permite continuar a busca.

## Critérios de aceite

- Abrir e cancelar um clone deve deixar intactos a nota de origem, a sequência no ERP e o estoque.
- Conferir valores e descrições no zoom de 100%, em janela inteira e dividida. Testar com descrições longas e vários itens.
- Conferir ações de teclado, navegação, estado desabilitado, erros por campo e o retorno ao editor após corrigir o dado.
- Verificar, para cada campo editável, o valor enviado e o valor devolvido ao reabrir a nota gravada em ambiente de teste. Distinguir campo ausente de valor zero.
- Conferir o número e a série efetivamente devolvidos pelo ERP após salvar. Repetir o pedido após falha de comunicação e verificar a ausência de duplicidade.
