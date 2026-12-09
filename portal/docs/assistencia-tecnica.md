# Assistência Técnica Rodrinox Pro

A equipe abre o módulo pelo menu lateral do Portal do Colaborador, entre Central de Pedidos e Contratos na ordem padrão. O acesso direto é `/colaborador/assistencia-tecnica`. O painel de permissões e a organização de menu do portal controlam as ações, a visibilidade e a posição. Quem já tinha uma ordem personalizada recebe o novo item abaixo de Central de Pedidos, podendo movê-lo depois.

A equipe que recebe as conversas é a da Central de Atendimento no portal Rodrinox Pro. A lista considera usuários ativos, regras de perfil, setor, cargo e usuário e o nível individual salvo na matriz. Quem tem acesso à Central herda a visualização da Assistência quando ela não possui regra própria. Atendentes com ações de criação e edição na Central podem protocolar a conversa que assumiram. Laudos, garantias, orçamentos, exportações e configurações continuam sujeitos às permissões específicas. Em modo corporativo o canal WhatsApp usa a identidade da empresa e a atribuição é registrada pelo ID do usuário do portal.

## Operação

- **Atendimento.** Na Central de Atendimento, abra a conversa, selecione **Protocolar na Assistência Técnica** e consulte o protocolo existente ou registre a ocorrência. Ao abrir manualmente, informe empresa, solicitante, canal, problema e, se disponível, o número de série. O preenchimento pela série usa o último atendimento do equipamento. O sistema aceita cadastro provisório e atribui número AT por ano.
- **Recebimento.** Dentro do protocolo, selecione **Anexar arquivos** ou use a câmera do celular. Registre embalagem, estado físico, conferência, acessórios, fotos e avarias. Selecione até quatro imagens JPEG/PNG para o PDF. Cada linha do checklist admite condição, observação e foto. Em **Galeria e comparação**, é possível ordenar, editar legendas, selecionar a capa e salvar marcações em uma cópia.
- **Técnico.** Registre diagnóstico, garantia, OS e, se necessário, orçamento. Registre a decisão antes de executar uma OS que exija aprovação. As atividades da OS permitem iniciar, pausar, retomar e finalizar. A equipe pode solicitar peças, agendar visitas, preencher os testes de qualidade, emitir o laudo final e registrar a expedição. Ficam disponíveis as revisões do laudo e seus dados na data de emissão.
- **Gestão.** Libere acesso ao módulo e às ações na matriz de permissões do portal. Use o Kanban, a agenda, os indicadores e a pesquisa por cliente, série ou protocolo. A exportação oferece CSV, XLSX e PDF. Em **Integrações**, configure o expediente, feriados e regras de prazo e revise as notificações.
- **Cliente.** A equipe gera um link com validade de sete dias dentro do protocolo e seleciona quais documentos liberar. O link permite consultar o andamento, enviar mensagens e arquivos, decidir sobre um orçamento liberado, avaliar o chamado concluído e registrar outra ocorrência. A emissão de um novo link para o protocolo substitui os anteriores.

## Integrações

| Serviço | Operação | Condição |
| --- | --- | --- |
| DigiSAC | Vínculo de ticket, importação de mensagens e recuperação de anexos; respostas e consulta da caixa técnica | Credenciais mantidas no servidor, permissões da assistência e do atendimento. As mensagens devem identificar o ticket. |
| DigiSAC automático | Verificação a cada dois minutos das conversas ativas. Abertura opcional para um departamento confirmado pela API | Desativado até o gestor selecionar um departamento técnico. A leitura periódica opera independentemente de webhook. |
| Notificações | Dezesseis modelos, prévia, ativação individual e fila com estado de envio | Inativos por padrão. O envio automático exige identidade corporativa válida e exatamente uma conversa vinculada. Um resultado ambíguo exige conferência na caixa do provedor. Cada evento e modelo admite um envio. |
| Bling | Consulta de contato pelo documento | Usa as permissões e o conector já instalados. O operador confere o resultado antes de salvar. |
| Central de Pedidos | Consulta do pedido referenciado | Exige acesso à Central de Pedidos. |
| Gestão de Tarefas | Criação de tarefa em projeto acessível, com referência ao protocolo | Exige permissões de ambos os módulos. |
| PCP, Almoxarifado, Qualidade | Filas de solicitações de fabricação, solicitações de peças e testes | A consulta inclui a permissão do setor correspondente. A solicitação de peça não movimenta o saldo do ERP. |
| Google Drive | Cópia privativa de arquivo por ação do operador | Exige permissão de criação e integração de Drive configurada. |
| Monitoramento | Contagem agregada para o painel da empresa | Segue o controle de acesso do portal. |

Os originais ficam no banco em blocos privados de até 512 KiB. O limite por arquivo é 15 MiB. Fotos JPEG, PNG e WebP podem ser consultadas na galeria. Os documentos utilizam JPEG e PNG. O QR dos PDFs aponta ao protocolo interno e requer acesso ao portal.

## Banco e rotas

A migração aditiva e idempotente `portal/migrations/20261208-assistencia.js` cria as tabelas na primeira solicitação autenticada que precisar do esquema. Todas usam InnoDB.

| Finalidade | Tabelas |
| --- | --- |
| Protocolos e equipamento | at_sequencias, at_chamados, at_equipamentos, at_registros |
| Arquivos, originais e galeria | at_anexos, at_anexo_blocos, at_fotos |
| Conversas e entregas | at_conversas, at_mensagens, at_importacoes_anexos, at_notificacoes |
| Portal do cliente | at_acessos_cliente, at_acesso_documentos |
| Configuração e conteúdo | at_config, at_artigos, at_rascunhos |

As rotas internas abaixo usam o prefixo `/colaborador/api/assistencia-tecnica`.

| Finalidade | Métodos e caminhos |
| --- | --- |
| Navegação e consultas | GET /catalogo, /indicadores, /gestao, /exportar, /agenda, /documentos, /equipamentos/:serie, /caixa |
| Atendimento | GET e POST /chamados; GET e PUT /chamados/:id; POST /chamados/:id/registros |
| Arquivos e documentos | POST /chamados/:id/anexos; GET /chamados/:id/anexos/:anexo e /chamados/:id/documentos/:reg; PUT /chamados/:id/galeria; GET /chamados/:id/etiqueta.png |
| Fontes e comunicação | GET /integracoes, /digisac/:ticket, /chamados/:id/mensagens e /integracoes/atendente; POST /chamados/:id/conversas e /chamados/:id/sincronizar |
| Configuração | GET e PUT /integracoes/digisac e /configuracoes/sla; GET /integracoes/departamentos e /notificacoes; PUT /notificacoes/:modelo |
| Recursos da equipe | GET, PUT e DELETE /rascunho; GET e POST /artigos; GET /projetos e /setor/:setor; POST /chamados/:id/tarefa e /chamados/:id/anexos/:anexo/drive |
| Compartilhamento | POST /chamados/:id/acesso-cliente |

A página externa fica em `/colaborador/suporte`. O link leva a credencial no fragmento da URL. A aplicação a envia em um cabeçalho Bearer à API pública do módulo. Essa API expõe GET /, GET /documentos/:reg, POST /chamados, POST /respostas e POST /anexos sob o prefixo `/colaborador/api/suporte-cliente`. O formulário do colaborador e as filas setoriais usam a sessão existente do portal.

## Publicação e reversão

Antes do deploy, registre o identificador do backup dos arquivos e do banco em produção, a revisão ativa e a saúde do portal. A referência Git anterior ao desenvolvimento é `7a271ac8b4a315780f9ed36c8ff692b77387a13f`. Confira a revisão mais recente antes de integrar. O backup da base deve ficar em armazenamento privado da empresa.

Após o deploy na Hostinger, confira o menu de administrador e de colaborador com permissão e faça um teste sem permissão. Na conta controlada, valide os dois canais de ponta a ponta, incluindo anexos, reenvio, protocolo único e retorno ao cliente. Confira os anexos pendentes, filas e estado das notificações. A sincronização usa o cliente DigiSAC do portal e as capacidades disponíveis para o contrato da empresa.

Para reverter, desative os modelos e a abertura automática, retire a permissão do módulo, reverta o commit de integração na branch principal e reimplante. Preserve todas as tabelas at_* com os protocolos abertos. Uma restauração integral do banco afeta alterações de todos os setores e exige recuperação coordenada a partir de cópia privada.

## Cobertura e limites

O conjunto controlado exercita concorrência, reenvio sem duplicação, acesso, recebimento, PDFs com quatro fotos, orçamento, OS, teste de qualidade, encerramento e reabertura. O teste de canais usa respostas simuladas de WhatsApp e e-mail no contrato do DigiSAC. O teste visual usa Chromium com os dois painéis do portal e largura de 390 px.

A integração em produção precisa ser confirmada separadamente na Hostinger, no DigiSAC (WhatsApp e e-mail), no Bling e no Drive da empresa. Permanecem fora da versão a ativação de webhook no provedor, a movimentação física do estoque com conciliação no ERP, assinaturas eletrônicas formais, pausas e escalonamentos de SLA, o acesso multiequipamento por conta de cliente e a divisão de mensagens de um mesmo ticket entre vários protocolos. O link do cliente é individual por protocolo. A prévia móvel foi testada em navegador, sem validação com câmera e aparelho físicos.

## Painel V2 e reversão

A abertura lista cinco chamados por página. A foto de capa usa uma miniatura privada. As imagens originais continuam disponíveis nos laudos já emitidos. Retirar uma foto exige a ação Excluir e grava o responsável. Emitir um laudo cria o acesso exclusivo por sete dias na transação do documento. O envio por e-mail depende de uma ação explícita e da permissão de envio da caixa escolhida. O histórico distingue a aceitação SMTP de um envio sem confirmação.

A cópia anterior à implantação está na branch `backup/assistencia-v2-20261209`. Para reverter somente esta atualização, aplique `git revert -m 1 <merge-da-implantacao>` sobre a main atual e publique pelo fluxo GitHub da Hostinger. O histórico da PR identifica o merge de implantação. Preserve as tabelas de chamados, arquivos, laudos e a nova tabela de fotos retiradas. O painel anterior volta a listar fotos retiradas pelo V2. Após a reversão, entre em Assistência Técnica, abra um protocolo existente e confira a galeria e um PDF já emitido.
