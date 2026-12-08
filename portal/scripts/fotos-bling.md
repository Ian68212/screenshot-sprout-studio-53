# Fotos das ordens de serviço
O celular usa a sessão Rodrinox e a permissão de editar a OS. A foto aguarda em MySQL na hospedagem atual. A extensão recebe uma ordem por vez usando a sessão de um administrador da Rodrinox e o formulário da conta RODRINOXPRO já aberta naquele perfil do Chrome. As instruções e a versão empacotada ficam em `/colaborador/fotos-os/instalar.html`.

A fila identifica repetições pelo conteúdo e pela OS. Uma reserva expira se o Chrome fechar. A extensão compara a revisão da ordem antes de salvar, verifica o arquivo em outra aba recém-aberta e confirma o número, o ID e o nome no portal. Após a confirmação, o portal libera os bytes da fila e mantém os dados de acompanhamento. O painel mostra o total pendente e o total confirmado de cada ordem.

Para atualizar o ZIP, compacte os arquivos de `portal/chrome-fotos-os/` com `manifest.json` na raiz. A extensão usa somente o formulário de OS do Bling e a página de conexão da Rodrinox. A versão Android 1.0.39 ou posterior abre a câmera desse formulário.
