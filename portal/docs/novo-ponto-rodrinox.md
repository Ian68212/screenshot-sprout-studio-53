# Novo Ponto Rodrinox — fase de homologação

Menu RH → Gestão Folha de Ponto → Novo Ponto Rodrinox. Esta fase importa o CSV/TSV nativo EVO (UTF-8, tabulação, cabeçalho de 7 colunas), guarda a fonte original e eventos em tabelas isoladas, registra auditoria e apresenta o histórico. Não publica marcações na folha oficial nem transmite comandos ao aparelho. O horário local original é preservado; o identificador do colaborador deve ser validado antes de vincular ao cadastro oficial. O campo No é ordinal da exportação, não NSR. Mode e Event permanecem brutos.

## Próximas etapas
1. Obter SDK/documentação do protocolo EVO AiFace f40v v2.09 (TCP 7788), incluindo autenticação, confirmação, reenvio e identificador permanente. Não presumir HTTP ou inventar respostas.
2. Verificar VPS/serviço TCP disponível e segurança de transporte antes de expor servidor. Não expor o WebServer local na internet.
3. Testar equipamento em janela controlada, reconciliar dados e recuperar eventos offline. Fazer backup integral antes de alterar qualquer configuração. Guardar configuração antiga para reversão.
4. Mapear os IDs ao RH, validar duplicidade/repetições, tratamento de jornada, requisitos Portaria 671 e LGPD. CSV não equivale a AFD oficial.
5. Só após aprovação e testes reais, ativar fonte oficial e desativar Secullum. Não alterar o ponto atual nesta fase.
