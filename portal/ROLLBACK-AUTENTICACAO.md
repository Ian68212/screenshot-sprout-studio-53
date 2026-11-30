# Publicação e reversão da autenticação híbrida

Antes de publicar, registre o SHA em execução e confirme um ponto de recuperação do
MySQL da Hostinger. Use o banco e as variáveis de ambiente já configurados para o portal.

A primeira consulta de sessão ou tentativa de login executa a migração idempotente.
O comando `npm run db:init` em `portal/` também executa a migração. Ela permite
e-mail e hash nulos, cria o índice único de nome de usuário e adiciona os controles
de senha provisória e revisão de credenciais. Os IDs e relacionamentos são mantidos.
A migração limpa as senhas de caixas individuais antes armazenadas em `email_caixas`.
As credenciais das caixas compartilhadas são mantidas.

Após publicar, verifique o login corporativo de teste, o painel administrativo e
o fluxo interno do cadastro até a primeira troca de senha. Confirme também que
uma conta interna recebe 403 na API de e-mail. Para validar a troca de senha na
Hostinger, use uma caixa de teste autorizada.

Os logins corporativos existentes continuam com a sessão do portal. Para reativar
o e-mail individual após a implantação ou reinício do processo, o colaborador pode
entrar novamente no portal ou conectar a caixa dentro do módulo. A senha permanece
em memória durante a sessão. Um ambiente com múltiplos processos requer afinidade
de sessão para o módulo de e-mail individual.

Para reversão imediata, reimplante o SHA anterior e mantenha as colunas e os dados
da migração. As contas corporativas continuam acessíveis pela Hostinger.
Cadastros exclusivamente internos permanecem no banco e voltam a acessar o portal
quando a versão híbrida for republicada. A versão anterior pode voltar a gravar
as credenciais individuais no banco.

Para retornar ao esquema antigo, use o plano de recuperação do banco após
reconciliar os registros gravados desde a publicação. O esquema antigo exige
e-mail e hash em todos os cadastros. A reversão da aplicação não requer restaurar
o banco, remover colunas ou excluir colaboradores.
