# Modo de manutenção — Rodrinox Pro

Estado inicial: desativado. O controle aparece somente no painel de administradores globais. A rota de emergência é /admin ou /adm no domínio oficial (também /colaborador/admin-acesso.html), protegida pelo login existente e perfil admin ativo sem senha provisória. Não é um atalho de autenticação.

A tabela rp_portal_manutencao é criada com estado OFF e preserva o estado entre reinícios; alterações são auditadas. O servidor rejeita acessos comuns durante a manutenção, mesmo com sessão antiga. A tela reutiliza a animação do monitoramento e consulta o estado a cada 10 segundos. A integração do site institucional usa HTTP para verificar o gate do portal; as páginas já abertas também consultam o estado.

## Publicação e homologação
- Fazer build completo do projeto com o Nitro config atualizado; o conteúdo portal/public passa a ser copiado para server/portal-public e servido pelo Express, não por publicAssets. Remover da implantação antiga qualquer cópia estática de /colaborador que possa contornar o Express. Garantir que o host encaminhe /admin e /adm para Node.
- Antes de ativar, verificar /admin em janela privada com credenciais de administrador e confirmar acesso ao painel. Testar no ambiente de homologação: visitante público, usuário normal já logado, usuário normal tentando login administrativo, administrador, acesso direto à API, Android conectado. Confirmar que desligar libera todos e que o estado persiste após reinício.
- O aplicativo Android precisa estar conectado ao portal; uma tela já armazenada offline, versões antigas em cache e os arquivos públicos institucionais entregues por CDN externo exigem validação adicional. A manutenção não substitui o desligamento do próprio servidor nem interrompe workers em segundo plano.
- Se o site público estiver hospedado estaticamente fora do Nitro, configurar o proxy/host para consultar /colaborador/api/manutencao/gateway e exibir /colaborador/manutencao.html quando retornar 403 com X-Portal-Maintenance: 1. Não cachear esse endpoint. Não usar uma URL secreta como autorização.
