# Conexão corporativa de fotos da OS

O portal recebe a foto por HTTPS com a sessão do colaborador e exige a permissão de edição da OS. O servidor usa o formulário de anexos do Bling e confere a imagem na ordem reaberta. O arquivo permanece em memória durante o envio. O banco registra a ordem, a assinatura do arquivo, o autor e a confirmação.

No servidor que executa o Node, use o mesmo usuário do serviço e um diretório pessoal persistente. É necessário Chromium com sandbox e um ambiente gráfico para a autorização inicial. Se o Chromium já estiver instalado em um caminho diferente do padrão, defina `BLING_FOTOS_CHROME` com o caminho absoluto tanto no portal quanto no comando de conexão. Na implantação da aplicação principal, definir `BLING_FOTOS_INSTALAR_CHROMIUM=1` solicita a instalação do navegador oficial no pacote privado da aplicação. Também é possível instalar o Chromium compatível usando `npx playwright-core install chromium` nesse usuário.

No diretório `portal` do projeto ou em `.output/server/portal` do pacote implantado, execute `node scripts/conectar-fotos-bling.js ID_DA_OS NUMERO_DA_OS` em uma sessão gráfica de administração do servidor. Entre no site oficial do Bling usando a conta técnica da Rodrinox com acesso às ordens e aos anexos. Volte ao terminal e pressione Enter. O comando valida o número da ordem e a empresa. O perfil exclusivo fica em `~/.rodrinox-bling-fotos/`, fora da área pública. Repita essa conexão se o Bling encerrar a sessão.

O Android 1.0.39 abre a câmera pelo formulário do portal. A galeria e o navegador também enviam pela mesma rota autenticada. A seção de anexos locais de Gestão Empresarial continua identificando seus arquivos como salvos na Rodrinox.
