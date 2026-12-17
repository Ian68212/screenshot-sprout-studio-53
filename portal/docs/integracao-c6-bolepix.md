# Integração C6 — fase de homologação

## Portal

Em **Contas a Receber**, administradores podem abrir **Integração bancária · C6**,
vincular uma conta ativa cadastrada em Gestão de Contas Bancárias (banco C6/336),
e selecionar um título para abrir **Boletos C6 Bank**. O rascunho é único por título,
registra seu saldo, vencimento, versão e conta selecionada e tem auditoria. Se o
ERP ou conta mudar, é necessário atualizar a preparação. Nenhum rascunho é uma
cobrança bancária, nem impede o fluxo atual de recebimento do ERP.

## Credenciamento e sandbox

1. Solicitar acesso em https://developers.c6bank.com.br/create-access e obter as
   credenciais e certificado de **sandbox**, bem como um pagador de teste válido
   e chave Pix aleatória de teste (EVP). Não usar dados de um cliente real.
2. Em ambiente isolado, cadastrar `C6_SANDBOX_ENABLED=1`, `C6_SANDBOX_CLIENT_ID`,
   `C6_SANDBOX_CLIENT_SECRET`, `C6_SANDBOX_PFX_BASE64` (arquivo PFX codificado em
   Base64, sem quebras de linha), `C6_SANDBOX_PFX_PASSWORD` (se houver),
   `C6_SANDBOX_PIX_EVP` e `C6_SANDBOX_PAYER_JSON` no servidor. O JSON possui
   `name`, `tax_id` e `address` com `address`, `neighborhood`, `city`, `state`,
   `zip_code`. Utilize exclusivamente os dados fictícios autorizados pelo C6.
   Para um certificado fornecido em PEM, converter localmente para PKCS#12 com
   OpenSSL em ambiente seguro. Nunca enviar segredo, PFX ou chave pelo chat/Git.
3. No modal, testar conexão, emitir boleto de R$ 1,23 e conferir dados, boleto
   com Pix, PDF, consulta e cancelamento. A referência de 26 caracteres é
   persistida antes da chamada externa e somente uma emissão de sandbox pode
   permanecer ativa. Se houver timeout/erro, consultar a mesma referência;
   jamais presumir que o banco não registrou a cobrança ou emitir uma duplicada.
   Em caso de referência não localizada após falha, verificar com o banco antes
   de qualquer liberação administrativa da reserva. Não existe botão para
   descartar automaticamente uma emissão indeterminada.
4. Validar os cenários do roteiro oficial. O sandbox trabalha com dados
   fictícios e, conforme a documentação, funciona em dias úteis, de 7h às 22h.
   PDFs e códigos deste modo são identificados como testes no portal e não
   podem ser enviados a pagadores nem utilizados para pagamento real.

## Contrato técnico verificado

- https://developers.c6bank.com.br/apis/auth (v1.1.3): OAuth client credentials
  via mTLS; token somente em memória, cache curto.
- https://developers.c6bank.com.br/apis/bolepix (v1.2.0): host fixo de sandbox
  `baas-api-sandbox.c6bank.info`, carteira 21, `/v2/bank_slips`, consulta,
  PDF e cancelamento por `external_reference_id`. Para Pix, tipo `EVP`.
- https://developers.c6bank.com.br/apis/webhook (v1.0.12): notificações sem prova
  criptográfica de origem; jamais utilizá-las como fonte de verdade para baixa.
  `WAITING_CONFIRMATION` não é liquidação. A consulta autenticada deve confirmar
  `PAID`, e o extrato/retorno deve comprovar valor efetivo e data de crédito.

## Próxima fase — explicitamente bloqueada

Nenhuma rota desta versão envia cobranças para produção, recebe webhooks externos,
manda e-mail ou cria baixa financeira. O teste é uma carteira independente; a
consulta registra o estado bancário de teste, não a situação dos títulos reais.
Não existe variável de ambiente que permita trocar o host para produção.

Antes de liberar produção: demonstrar homologação do C6 e autorização da conta,
validar a identidade do beneficiário/conta (consulta autenticada), vincular ao
cadastro fiscal do pagador (endereço completo), validar os dados finais da cobrança,
implantar reserva idempotente de cobrança real com bloqueios contra edição/baixa
concorrentes em TODOS os fluxos (OS, produção e Contas a Receber), confirmar
liquidação e crédito pelo retorno autenticado (não por payload do webhook),
comparar referência, identidade, saldo em centavos, conta e data do crédito,
e reutilizar a transação `prepararBaixa` do ERP para atualização de título, caixa
e situação da OS. Divergências de valor, juros, multas, descontos, baixas manuais
ou estornos exigem tratamento e revisão; a automação deve ser idempotente.
Registrar webhooks somente após validação da rota, limitação de taxa e reconsulta
bancária. Habilitar e-mail e disponibilizar PDF real somente após registro oficial.

As tabelas MySQL são criadas apenas na primeira abertura autorizada do módulo C6.
São independentes, sem alteração em tabelas existentes. O rollback do código não
remove o histórico do módulo. Fazer backup antes de qualquer mudança de esquema
ou configuração de produção.

## Gestão de cobranças antes da homologação

Em Contas a Receber, selecione um título e prepare a cobrança ou abra
**Gerenciar boletos e conciliação**. Usuários com a permissão existente de
baixar/receber valores no módulo podem gerir rascunhos; somente administradores
podem vincular a conta bancária, testar credenciais e operar o sandbox.

- Cada título possui um único rascunho ativo por versão, com valor em centavos,
  vencimento e conta vinculada. Preparações repetidas são idempotentes; descartar
  um rascunho não cancela um título nem um boleto no banco.
- O painel carrega páginas de 100 rascunhos, com pesquisa e indicadores dos
  registros carregados (cliente, documento, origem/OS e situação do ERP).
- Registro histórico auditável de preparação, descarte e preparação de e-mail.
  Rascunhos anteriores não ganham eventos retroativos inventados.
- A mensagem de cobrança utiliza o e-mail registrado do cliente e pode ser
  preparada e salva no servidor; não há envio SMTP, anexo ou código pagável.
  Alterar o título exige preparar novamente a cobrança e a mensagem.
- A conciliação exibe a situação real do título no ERP, separada da situação
  bancária. O núcleo `c6-conciliacao.js` valida registro/liquidação e crédito
  de produção, identidade, conta, saldo, versão, data e prepara os dados da
  baixa via a rotina do ERP; não executa nenhuma baixa, não recebe webhooks
  e não confia em dados enviados pelo navegador.

Após credenciamento, ainda será necessário implementar e homologar o adaptador
de produção, reserva de emissão real, confirmação efetiva do crédito, baixa
transacional idempotente e envio SMTP com PDF bancário confirmado. A produção
não pode ser habilitada por variável de ambiente nesta versão. Não usar
o sandbox ou rascunhos para cobrança de clientes.
