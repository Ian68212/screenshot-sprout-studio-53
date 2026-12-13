# Execução por etapas da Ordem de Produção

O detalhe da OP apresenta o acompanhamento de execução antes dos materiais. O painel reúne o roteiro, a etapa atual, a quantidade de etapas concluídas, o tempo previsto e o tempo efetivo. A linha de processos e a lista lateral abrem os detalhes de cada etapa.

## Uso

1. Abra **Produção e PCP → Ordem de Produção** e selecione uma OP.
2. Em **Configurar execução**, defina os processos da fabricação, a descrição, os responsáveis, o tempo previsto em minutos, o checklist e a eventual exigência de foto. Adicione ou reordene processos ainda não iniciados.
3. Escolha se o roteiro será sequencial. Nesse modo, a próxima etapa só pode começar depois das anteriores. Ordens antigas conservam o comportamento paralelo até uma configuração explícita.
4. Selecione a etapa e use **Iniciar etapa**, **Pausar**, **Retomar** ou **Concluir etapa**. A pausa requer motivo. Use **Salvar alterações** para guardar descrição, responsáveis, observações, checklist e foto sem mudar o estado da execução.
5. Tire uma foto pelo celular ou selecione um arquivo da galeria. As evidências são privadas, vinculadas à etapa e acessíveis no histórico. Cada envio aceita uma imagem JPG, PNG ou WebP de até 5 MB.
6. Complete os itens obrigatórios e anexe a foto quando exigida. A conclusão também verifica a retirada dos materiais previstos para a etapa.
7. Quando todas as etapas terminarem, faça a inspeção de qualidade de cada unidade. A aprovação mantém o lançamento de produto pronto, série e estoque já existentes.

## Tempos, progresso e quantidades

- O relógio considera os intervalos entre início/retomada e pausa/conclusão. O servidor determina os horários; o relógio da tela apenas apresenta a evolução entre consultas.
- O tempo efetivo das etapas soma os períodos trabalhados. Em processos paralelos, ele pode ser maior que o tempo corrido da OP.
- Os apontamentos anteriores permitem recuperar o tempo das OPs já iniciadas. O sistema não inventa horas ausentes de um histórico incompleto.
- O percentual mede etapas concluídas do roteiro. Ele não representa a quantidade de unidades prontas. Um roteiro com várias unidades acompanha a execução do lote; as inspeções aprovam cada unidade separadamente.
- Uma reprovação reabre a última etapa para retrabalho. Seus registros anteriores permanecem no histórico, mas o checklist precisa ser novamente conferido e uma nova foto é necessária quando configurada como obrigatória.

## Proteção dos registros

Etapas com materiais ou apontamentos não podem ser excluídas. Etapas concluídas são preservadas. A configuração não pode ser alterada depois que existirem unidades prontas. O backend valida a ordem das etapas, os requisitos obrigatórios e a liberação para qualidade, inclusive para solicitações feitas diretamente à API.

As mutações continuam utilizando a transação industrial existente, chave idempotente e versão do painel. Uma atualização concorrente exige nova consulta antes de repetir a ação. Os dados continuam armazenados no registro JSON da OP e os arquivos no armazenamento industrial existente; não há migração destrutiva de tabelas.

## Integração

- `GET /colaborador/api/oficina/industrial`: inclui `agora`, projeção de execução por ordem e tempos das etapas, sem gravar projeções de leitura.
- `GET /colaborador/api/oficina/industrial/equipe`: lista os colaboradores ativos para usuários com permissão de execução.
- `POST /colaborador/api/oficina/industrial`, ação `roteiro`: configura os processos específicos da OP.
- A ação `etapa` mantém os comandos existentes e acrescenta `Salvar`, checklist, responsáveis, descrição e evidência de execução.
- A ação `qualidade` confirma que todas as etapas e requisitos foram atendidos antes de produzir uma unidade.

## Verificação

```bash
cd portal
node --test test/industrial.test.js test/industrial-execucao.test.js test/industrial-execucao-ui.test.js
```

Os testes cobrem o ciclo de execução, pausas, sequência, obrigatoriedade de checklist e foto, preservação de legados, retrabalho, cancelamento, qualidade parcial e as interações do componente. A publicação também deve passar pelo build e pelo teste de inicialização do pacote Nitro distribuído.
