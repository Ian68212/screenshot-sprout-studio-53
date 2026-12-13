# Validação local de NF-e 4.00

## Origem e integridade

Os cinco arquivos em `PL_010i_v1.02` são cópias **inalteradas, byte a byte** da
pasta `NFe` do pacote oficial publicado em 07/12/2026, obtido em 13/12/2026:

- [Pacote oficial na SVRS](https://dfe-portal.svrs.rs.gov.br/NFE/DownloadArquivoEstatico/?sistema=NFE&tipoArquivo=2&nomeArquivo=PL_010i_v1.02.zip).
- [Índice oficial de documentos](https://dfe-portal.svrs.rs.gov.br/NFe/Documentos).
- [Aviso de publicação do Portal Nacional](https://www.nfe.fazenda.gov.br/portal/informe.aspx?Informe=VZq3aGwpsmg%3D&ehCTG=false).

`manifest.json` registra origem, hash SHA-256 do ZIP, hashes individuais e tamanhos.
O pacote é parcial: contém a entrada `nfe_v4.00.xsd`, seus includes e o import da
assinatura. **Não contém `enviNFe_v4.00.xsd`**; a validação aqui é do documento NFe
assinado, não do envelope SOAP, evento de cancelamento ou lote.

Preservamos cabeçalhos e avisos dos arquivos originais. O ZIP não inclui uma
licença de software separada para os schemas governamentais; não lhes atribuímos
a licença do portal. O schema de assinatura é a adaptação oficial da NF-e para
XMLDSig/ICP-Brasil, preservada como fornecida. A dependência `libxml2-wasm@0.7.2`
e libxml2 possuem licenças MIT nos respectivos arquivos do pacote npm; não foi
copiado ou recompilado seu código neste diretório.

## Publicação e vigência são diferentes

PL_010i_v1.02 foi publicado em 07/12/2026. O cronograma oficial distingue essa
disponibilidade em homologação da implantação em produção de novos campos de
NT 2026.005/006/008 e da primeira etapa de NT 2025.002 v1.60 em **14/12/2026**.
A versão 1.61 traz também ajustes de regras de aplicação imediata. Portanto, a
validação bem-sucedida por este pacote **não prova** que todo campo novo esteja
habilitado em produção em 13/12, nem autoriza antecipar sua vigência.

O gerador direto deve emitir somente os grupos explicitamente implementados,
com dados fiscais fornecidos pelo operador, e bloquear recursos não suportados.
Não se deve habilitar campos futuros, tipos especiais de documento, tributos ou
classificações apenas porque o XSD os aceita. O validador retorna a identificação
do pacote usado, sem alegar autorização fiscal ou conformidade com todas as regras.
O schema não é escolhido pela data de emissão retroativa: o ambiente de recepção
tem seu próprio cronograma de implantação.

Fontes oficiais para revisar o cronograma e regras, consultadas em 13/12/2026:

- [Histórico de implantação do MOC](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/HistoricoDeImpla.html).
- [Regras de validação do MOC](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/RegrasDeValida%C3%A7%C3%A3o.html).
- [Visão geral, validação XSD e assinatura](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/VisaoGeral.html).
- [NT 2025.002 v1.61, oficial SVRS](https://dfe-portal.svrs.rs.gov.br/NFE/DownloadArquivoEstatico/?sistema=NFE&tipoArquivo=3&nomeArquivo=NT_2025.002_v1.61_RTC_NF-e_IBS_CBS_IS.pdf).
- [Tabela oficial de CST e classificação tributária](https://dfe-portal.svrs.rs.gov.br/DFE/ClassificacaoTributaria).

Em particular, uma assinatura é obrigatória no tipo TNFe; validar um XML sem
assinatura ou acrescentar uma assinatura fictícia não equivale à verificação do
documento efetivamente transmitido. A aplicação primeiro assina e verifica sua
assinatura e depois valida **os mesmos bytes** por XSD, antes da transmissão.
O XSD não verifica a criptografia, somatórios monetários, vigência de códigos,
cadastro do destinatário ou aplicabilidade de alíquotas. Essas verificações são
separadas, e a SEFAZ realiza sua própria validação e autorização.

## Implementação e empacotamento

`validarNfeXsd(xmlAssinado)` usa libxml2 real em WebAssembly, sem processo nativo,
Java ou execução de comandos. O módulo WASM vem embutido no pacote npm. Um worker
isolado por validação tem prazo de oito segundos e é terminado inclusive em
timeout. São permitidas duas validações simultâneas; não há fila sem limite.

A entrada é limitada a 900.000 bytes e rejeita DTD, declarações de entidades e
NUL. A biblioteca opera sem provedores de rede ou filesystem: durante a compilação
do schema, apenas os cinco buffers fixados são legíveis; durante a validação da
nota, nenhum recurso externo pode ser aberto. O parser não habilita recuperação,
substituição de entidades, XInclude, DTD, descompressão ou modo HUGE. Os limites de
heap do worker são adicionais; não são apresentados como limite da memória linear
do WASM. Os erros devolvidos contêm somente nomes de campos, linha e categoria,
sem valores da nota, certificado, chave, XML ou caminhos internos.

`portal/src/nfe-xsd-pacote.js` é gerado por:

```sh
node portal/scripts/empacotar-schemas-nfe.mjs
```

O script confere o manifesto e comprime os bytes originais para incluí-los no
bundle Nitro. A descompressão verifica novamente tamanho e SHA-256 dentro do
worker. Não há downloads de schemas durante a execução do portal. No build
Nitro, `libxml2-wasm` precisa permanecer disponível como dependência externa e
ser incluído no rastreamento de arquivos de `.output/server/node_modules`.
Isso deve ser verificado executando o validador no artefato final de produção.

Para atualizar, obtenha outro ZIP diretamente do portal oficial, preserve os
arquivos originais, registre os hashes, revise o cronograma e as regras, atualize
o gerador de pacote e execute os testes de XML válido e inválido. Não altere um
XSD oficial para fazer um XML incorreto passar.
