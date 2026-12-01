# Central de Pedidos

## Ambientes e ativação

A migração `20261201-central-pedidos.js` cria as tabelas `cp_*` de forma idempotente. O painel administrativo usa **Permissões de Acesso → Níveis por módulo** para liberar a Central de Pedidos e suas ações.

Use `CENTRAL_PEDIDOS_MODE=homologacao` com um banco MySQL e sessões de teste isolados. Na publicação validada, use `CENTRAL_PEDIDOS_MODE=oficial`. A ausência dessa variável mantém a Central indisponível. O código oficial e o administrativo incluem o módulo no menu para usuários autorizados.

Configure `CENTRAL_PEDIDOS_IMAP=1` para ativar a leitura automática e manual. A integração reutiliza a credencial criptografada da caixa compartilhada `contato@rodrinoxpro.com.br`. Quando necessário, a variável protegida `CENTRAL_PEDIDOS_IMAP_PASSWORD` fornece a credencial diretamente. Em ambiente de teste, indique uma caixa isolada em `CENTRAL_PEDIDOS_IMAP_MAILBOX`. Com a leitura habilitada, o Node inicia o processamento pelo Nitro e repete a consulta a cada dois minutos. A primeira sincronização completa faz a carga histórica sem alertas individuais. O relatório mostra importações, reenvios, versões e arquivos com erro.

A ação **Encaminhar ao PCP** cria a entrada na fila PCP, após a classificação do pedido. O número da ordem de produção pode ser vinculado por um profissional com permissão PCP depois da emissão. A criação de tarefas usa projetos de equipe e respeita as permissões existentes da Gestão de Tarefas.

## Validação e reversão

Execute `npm --prefix portal test`. O teste de integração usa a variável `PEDIDOS_TEST_MYSQL_URL` apontando para o banco local descartável `rodrinox_pedidos_test`. A amostra do cliente deve ser exercitada no ambiente de teste de acesso restrito e mantida fora do repositório.

Antes da publicação, registre a revisão ativa e exporte o banco pelo recurso de backup do provedor. Na prévia, confirme migração, leitura da caixa de teste, dados após reinício, permissões, destinatários dos avisos, PCP e Gestão de Tarefas. Valide o toque da notificação Android em uma compilação que leia `pedidoId`.

Em caso de indisponibilidade, desative a sincronização e remova o valor de `CENTRAL_PEDIDOS_MODE`. Reimplante a revisão anterior conforme necessário. As tabelas da Central e seus registros podem permanecer disponíveis para recuperação.
