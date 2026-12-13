# Envio de NF-e a partir da ficha

Implementação de 13/12/2026 para o emissor próprio da Rodrinox Pro.

## Fluxo do operador

1. Salvar a ficha da nota com destinatário, itens e tributação conferidos.
2. Selecionar uma ou mais notas e abrir **Enviar NF-e selecionadas**.
3. Conferir emitente, endereço, destinatários, totais, série e numeração. A abertura apenas consulta e valida; não gera nem transmite documentos.
4. Se houver pendências, usar **Revisar dados**. Quando uma reserva tiver número ocupado externamente, usar **Reservar próximo número** e conferir o resultado.
5. Confirmar os dados e enviar. O A1 configurado no servidor é usado; se não houver certificado configurado, informar PFX/P12 e sua senha somente para essa operação.
6. Acompanhar a preparação, o envio e a resposta. Autorização depende dos códigos 100/150, protocolo, chave, ambiente e digest da assinatura compatíveis. Retorno incerto interrompe o lote e oferece consulta pela mesma chave.

O envio automático de e-mail, baixa de estoque, contas financeiras e contingência não são executados por esta implementação. O fluxo existente de envio de XML/DANFE por e-mail continua disponível por ação explícita depois da autorização. Não há emissão real nos testes automatizados ou na prévia visual.

## Numeração

O administrador apresentou a NF-e 477 autorizada no Bling para FGB, enquanto a reserva local 477 identificava DCR. O marco externo da série 1 foi elevado para 477. Isso não importa nem inventa protocolo: a ficha local continua sendo uma preparação e exige renumeração explícita antes do envio.

A próxima reserva é o maior número entre marco externo, histórico, XMLs locais e reservas, acrescido de um. O bloqueio por CNPJ, as transações e as restrições únicas serializam as gravações. Um número que já tenha XML ligado não é renumerado. Novas emissões por outro sistema precisam ser incorporadas ao histórico/controle antes de operar a mesma série no portal.

## Contratos e persistência

- `GET /fiscal/producao/envio/contexto`: cadastro do emitente, referência de origem, presença de A1 configurado e numeração. Não expõe credenciais.
- `POST /fiscal/producao/preparacoes/:id/validar`: exige a versão da ficha e devolve resumo e revisão criptográfica do candidato. Não grava XML.
- `POST /fiscal/producao/preparacoes/:id/gerar`: exige versão, revisão e confirmação. Revalida sob bloqueio, cria o rascunho e vincula a reserva na mesma transação. Repetição da mesma confirmação devolve a mesma chave/hash, inclusive após uma mudança posterior no cadastro do emitente.
- `POST /fiscal/producao/operar/autorizar`: exige chave, hash e confirmação. Assina, valida os mesmos bytes no XSD e consulta a chave antes de transmitir. Não reenvia se a consulta não confirmar ausência da nota.
- `POST /fiscal/producao/preparacoes/:id/renumerar`: muda somente uma reserva sem XML quando seu número ficou ocupado; mantém a ficha e incrementa a versão.
- `POST /fiscal/producao/notas/:chave/revisar-ficha`: permite reabrir somente um rascunho nunca enviado ou rejeição explícita conhecida, sem protocolo. Mantém a reserva; arquiva assinatura de XML rejeitado e audita a revisão. Processamento, duplicidade, autorização e retorno incerto não permitem reabertura.

Todos esses endpoints permanecem sob autenticação administrativa, conta ativa, senha não provisória, origem oficial para POST e cache privado sem armazenamento. `rp_nfe_preparacao_envio` associa preparação/versão/revisão à chave. O histórico de operações é registrado em `auditoria`.

O código numérico deriva de CNPJ e UUID da preparação. A hora de emissão não preenchida usa o instante salvo da ficha, convertido para São Paulo; não muda entre conferência e geração. Mudanças de ficha ou cadastro do emitente invalidam a conferência anterior.

## Cadastro e certificado

O cadastro do emitente é recuperado exclusivamente de NF-e própria protocolada e assinada. A assinatura e seu vínculo com o digest, a chave, o CNPJ e o protocolo são verificados antes da extração. Somente o grupo `emit` é reutilizado; não são copiados cliente, produto, imposto ou pagamento da operação anterior. A tela identifica a origem para conferência. Entre referências válidas, usa-se a data de emissão mais recente; datas futuras não são aceitas como cadastro atual.

O A1 configurado utiliza `SEFAZ_PFX_BASE64` e `SEFAZ_PFX_PASSWORD`, já utilizados pelo ambiente fiscal. Upload parcial não é combinado com senha de outro certificado. Buffers de PFX/chave são limpos no término, e senha não é gravada nem devolvida. As credenciais não são adicionadas ao repositório.

## Perfil fiscal implementado

Geração direta para NF-e modelo 55, emissão própria normal de saída nacional em produção de São Paulo, série 1 no controle de reservas. Produtos e referências de remessa/retorno com finalidade normal podem utilizar os grupos suportados. Complemento, devolução, ajuste, importação/exportação, serviços/ISS, contingência e grupos especiais incompletos são bloqueados com indicação de pendência.

O gerador utiliza aritmética decimal inteira para quantidade, preço, centavos e distribuição de ajustes. Valores adicionais do cabeçalho são rateados entre itens de forma determinística, uma única vez. Impostos são calculados somente quando base e alíquota foram informadas; valores explícitos incompatíveis são rejeitados.

Grupos implementados incluem ICMS comum compatível com os campos do editor, IPI, PIS/COFINS, retenções suportadas e IBS/CBS de tributação integral (`000`/`000001`) com bases e alíquotas explícitas. Campos de substituição tributária, desoneração, crédito presumido, DIFAL ou classificação especial sem contrato completo não são descartados silenciosamente: impedem a geração. Cashback não é convertido em devolução ou diferimento. O perfil RTC usado neste código é delimitado a 2026; exercícios posteriores exigem revisão das fórmulas e grupos.

As bases, alíquotas e classificações continuam sendo responsabilidade da configuração fiscal da operação. O sistema não presume que uma tributação usada em outra nota seja aplicável à atual.

## Validação e distribuição

O pacote oficial e sua proveniência estão em [schemas/nfe](../schemas/nfe/README.md). A validação por XSD acontece depois da assinatura e antes de qualquer transmissão. Não representa autorização nem substitui as regras de negócio da SEFAZ. A identificação do pacote publicado não antecipa a vigência de novos grupos.

`libxml2-wasm@0.7.2` permanece fixado nos dois manifests. O hook `compiled` do Nitro copia explicitamente o pacote completo para o servidor distribuído. Seus metadados são lidos via `createRequire` somente durante a validação, sem import ESM de JSON no bootstrap. O processamento XML ocorre em worker isolado. Schemas são embutidos com hashes e não são baixados em tempo de execução.

A verificação `portal/scripts/validar-nitro-startup.mjs`, executada no CI depois do build com Node 22, copia o servidor distribuído para uma pasta temporária independente, inicia o processo com ambiente sem credenciais e exige resposta 200 de `/colaborador/health`. Assim a validação abrange a inicialização real do artefato e suas dependências empacotadas, além da compilação.

Os testes usam banco e APIs simulados e certificados sintéticos. Cobrem valores decimais, chave estável, revisão concorrente, numeração externa, idempotência, falhas parciais, assinatura e XSD real, isolamento de recursos externos, timeout, limites, estados da interface e reabertura segura. Nenhum teste automatizado autoriza documentos na SEFAZ.
