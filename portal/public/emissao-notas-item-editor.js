/* Editor de itens da ficha fiscal. Mantém os valores informados; não transmite notas. */
(function () {
  "use strict";

  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const object = v => v && typeof v === "object" && !Array.isArray(v);
  const clone = v => JSON.parse(JSON.stringify(v));
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const groups = ["dados", "icms", "ipi", "pis", "cofins", "importacao", "outros", "estoque", "retencoes", "is", "ibs", "cbs", "iss"];
  const yesNo = [["", "Selecione"], ["Não", "Não"], ["Sim", "Sim"]];
  const origins = [["", "Selecione"], ["0", "0 - Nacional, exceto as indicadas nos códigos 3, 4, 5 e 8"], ["1", "1 - Estrangeira: importação direta"], ["2", "2 - Estrangeira: adquirida no mercado interno"], ["3", "3 - Nacional: conteúdo de importação superior a 40% e até 70%"], ["4", "4 - Nacional: produção conforme processos produtivos básicos"], ["5", "5 - Nacional: conteúdo de importação até 40%"], ["6", "6 - Estrangeira: importação direta, sem similar nacional"], ["7", "7 - Estrangeira: adquirida no mercado interno, sem similar nacional"], ["8", "8 - Nacional: conteúdo de importação superior a 70%"]];
  const icmsCodes = [["", "Selecione"], ["00", "00 - Tributada integralmente"], ["10", "10 - Tributada e com cobrança do ICMS por substituição tributária"], ["20", "20 - Com redução de base de cálculo"], ["30", "30 - Isenta ou não tributada e com cobrança do ICMS por substituição tributária"], ["40", "40 - Isenta"], ["41", "41 - Não tributada"], ["50", "50 - Suspensão"], ["51", "51 - Diferimento"], ["60", "60 - ICMS cobrado anteriormente por substituição tributária"], ["70", "70 - Com redução de base e cobrança do ICMS por substituição tributária"], ["90", "90 - Outras"], ["101", "101 - Simples Nacional, com permissão de crédito"], ["102", "102 - Simples Nacional, sem permissão de crédito"], ["103", "103 - Isenção do ICMS no Simples Nacional por faixa de receita"], ["201", "201 - Simples Nacional, com crédito e substituição tributária"], ["202", "202 - Simples Nacional, sem crédito e com substituição tributária"], ["203", "203 - Simples Nacional, isenção por faixa e substituição tributária"], ["300", "300 - Imune"], ["400", "400 - Não tributada pelo Simples Nacional"], ["500", "500 - ICMS cobrado anteriormente por substituição tributária ou antecipação"], ["900", "900 - Outros (Simples Nacional)"]];
  const ipiCodes = [["", "Selecione"], ["00", "00 - Entrada com recuperação de crédito"], ["01", "01 - Entrada tributada com alíquota zero"], ["02", "02 - Entrada isenta"], ["03", "03 - Entrada não tributada"], ["04", "04 - Entrada imune"], ["05", "05 - Entrada com suspensão"], ["49", "49 - Outras entradas"], ["50", "50 - Saída tributada"], ["51", "51 - Saída tributada com alíquota zero"], ["52", "52 - Saída isenta"], ["53", "53 - Saída não tributada"], ["54", "54 - Saída imune"], ["55", "55 - Saída com suspensão"], ["99", "99 - Outras saídas"]];
  const contributionCodes = [["", "Selecione"], ["01", "01 - Operação tributável (alíquota normal, cumulativo ou não)"], ["02", "02 - Operação tributável com alíquota diferenciada"], ["03", "03 - Operação tributável com alíquota por unidade de medida"], ["04", "04 - Operação tributável monofásica: revenda a alíquota zero"], ["05", "05 - Operação tributável por substituição tributária"], ["06", "06 - Operação tributável a alíquota zero"], ["07", "07 - Operação isenta"], ["08", "08 - Operação sem incidência"], ["09", "09 - Operação com suspensão"], ["49", "49 - Outras operações de saída"], ["50", "50 - Operação com direito a crédito: receita tributada no mercado interno"], ["51", "51 - Operação com direito a crédito: receita não tributada no mercado interno"], ["52", "52 - Operação com direito a crédito: receita de exportação"], ["53", "53 - Operação com direito a crédito: receitas tributadas e não tributadas no mercado interno"], ["54", "54 - Operação com direito a crédito: receita tributada no mercado interno e exportação"], ["55", "55 - Operação com direito a crédito: receita não tributada no mercado interno e exportação"], ["56", "56 - Operação com direito a crédito: receitas no mercado interno e exportação"], ["60", "60 - Crédito presumido: aquisição vinculada a receita tributada no mercado interno"], ["61", "61 - Crédito presumido: receita não tributada no mercado interno"], ["62", "62 - Crédito presumido: receita de exportação"], ["63", "63 - Crédito presumido: receitas tributadas e não tributadas no mercado interno"], ["64", "64 - Crédito presumido: receita tributada no mercado interno e exportação"], ["65", "65 - Crédito presumido: receita não tributada no mercado interno e exportação"], ["66", "66 - Crédito presumido: receitas no mercado interno e exportação"], ["67", "67 - Crédito presumido: outras operações"], ["70", "70 - Aquisição sem direito a crédito"], ["71", "71 - Aquisição com isenção"], ["72", "72 - Aquisição com suspensão"], ["73", "73 - Aquisição a alíquota zero"], ["74", "74 - Aquisição sem incidência"], ["75", "75 - Aquisição por substituição tributária"], ["98", "98 - Outras operações de entrada"], ["99", "99 - Outras operações"]];

  const field = (path, label, span = 4, extra = {}) => ({ path, label, span, ...extra });
  const d = (path, label, span = 4, extra = {}) => field("detalhes." + path, label, span, extra);
  const number = (path, label, span = 2, extra = {}) => d(path, label, span, { numeric: true, precision: 4, ...extra });
  const amount = (path, label, span = 2, extra = {}) => number(path, label, span, { precision: 2, ...extra });
  const option = (path, label, options, span = 4, extra = {}) => d(path, label, span, { options, ...extra });
  const note = (group, label) => [d(group + ".complemento", "Informações complementares " + label, 12), d(group + ".fisco", "Informações adicionais de interesse do fisco " + label, 12)];
  const heading = (text, extra = {}) => ({ heading: text, ...extra });
  const contribution = (key, label) => [option(key + ".cst", "Situação tributária " + (key === "pis" ? "do " : "da ") + label, contributionCodes, 12), number(key + ".percentualBase", "% Base " + label), amount(key + ".base", "Valor Base " + label), number(key + ".aliquota", "Alíq. " + label), amount(key + ".valor", "Valor " + label), number(key + ".valorFixo", "Valor fixo " + label, 2, { precision: 10, help: "Valor por unidade tributável informado para este item." }), ...note(key, "do " + label)];
  // Tabela publicada no portal oficial da SVRS. Não se aplica ao IS.
  const reformCodes = [["", "Selecione"], ["000", "000 - Tributação integral"], ["010", "010 - Tributação com alíquotas uniformes"], ["011", "011 - Tributação com alíquotas uniformes reduzidas"], ["200", "200 - Alíquota reduzida"], ["220", "220 - Alíquota fixa"], ["221", "221 - Alíquota fixa proporcional"], ["222", "222 - Redução de Base de Cálculo"], ["400", "400 - Isenção"], ["410", "410 - Imunidade e não incidência"], ["510", "510 - Diferimento"], ["515", "515 - Diferimento com redução de alíquota"], ["550", "550 - Suspensão"], ["620", "620 - Tributação Monofásica"], ["800", "800 - Transferência de crédito"], ["810", "810 - Ajuste de IBS na ZFM"], ["811", "811 - Ajustes"], ["820", "820 - Tributação em documento específico"], ["830", "830 - Exclusão da Base de Cálculo"]];
  const taxCode = (group, label, span = 12, extra = {}) => d(group + ".cst", label, span, { maxLength: 3, code: "digits", placeholder: "Informe o CST", ...(group === "is" ? {} : { options: reformCodes }), ...extra });
  const classification = group => d(group + ".classificacao", "Código de Classificação Tributária", 10, { maxLength: 6, code: "digits", placeholder: "Informe o código", suggestions: [["000001", "Situações tributadas integralmente pelo IBS e CBS"]], link: "https://dfe-portal.svrs.rs.gov.br/DFE/ClassificacaoTributaria", help: "Preencha o código da classificação tributária aplicável ao item. Consulte a tabela oficial para outras classificações." });
  const tabs = [
    { id: "dados", label: "Dados do item", fields: [
      field("quantidade", "Quantidade", 1, { numeric: true, precision: 4, positive: true, required: true }),
      field("unidade", "Unidade", 1, { maxLength: 12, required: true }),
      field("preco", "Valor Unitário", 2, { numeric: true, precision: 10, required: true }),
      amount("dados.valorTotal", "Valor Total", 2, { readOnly: true, help: "Quantidade multiplicada pelo valor unitário, antes de frete e desconto." }),
      amount("dados.frete", "Valor Frete"), amount("dados.desconto", "Valor Desconto"),
      option("dados.tipoDesconto", "Tipo desconto", [["", "Selecione"], ["Incondicional", "Incondicional"], ["Condicional", "Condicional"]], 2, { help: "Classificação do desconto informado para o item." }),
      d("dados.natureza", "Natureza da Operação"), field("cfop", "CFOP", 4, { maxLength: 4, code: "cfop" }), field("ncm", "NCM", 4, { maxLength: 10, code: "ncm" }),
      field("cest", "CEST", 4, { maxLength: 9, code: "cest", help: "Código Especificador da Substituição Tributária, quando aplicável." }),
      d("dados.gtin", "GTIN/EAN", 4, { placeholder: "SEM GTIN", help: "Código de barras comercial. Use SEM GTIN quando aplicável." }),
      d("dados.gtinTributario", "GTIN/EAN tributário", 4, { placeholder: "SEM GTIN", help: "Código de barras da unidade tributável." }),
      d("dados.codigoBarras", "Código de barras interno", 4, { help: "Identificação interna do produto nesta ficha." }),
      d("dados.codigoBarrasTributario", "Código de barras tributário", 4, { help: "Identificação da unidade tributável nesta ficha." }), number("dados.volumes", "Volumes", 4, { precision: 0 }),
      d("dados.faturado", "Faturado", 12, { checkbox: true }),
      d("dados.informacoes", "Informações adicionais", 12, { help: "Observação adicional específica deste item." }),
      d("dados.complemento", "Informações complementares do item", 12), d("dados.fisco", "Informações adicionais de interesse do fisco do item", 12)
    ] },
    { id: "icms", label: "ICMS", fields: [
      field("cst", "Situação tributária do ICMS", 12, { options: icmsCodes }), heading("Geral", { rule: true }),
      field("origem", "Origem", 6, { options: origins }),
      option("icms.modalidadeBase", "Modalidade BC ICMS", [["", "Selecione"], ["0", "Margem Valor Agregado (%)"], ["1", "Pauta (valor)"], ["2", "Preço tabelado máximo (valor)"], ["3", "Valor da operação"]], 4), number("icms.presumido", "Presumido %", 2),
      number("icms.aliquota", "% ICMS"), amount("icms.valor", "Valor ICMS"), d("icms.posicaoAliquota", "Posição de Alíquota", 2),
      number("icms.fcpAliquota", "% FCP", 1), amount("icms.fcpValor", "Valor FCP", 1),
      d("icms.creditoPresumido", "Código crédito presumido", 4, { help: "Código informado para o crédito presumido, quando aplicável." }),
      ...note("icms", "do ICMS"),
      { disclosure: "Base de cálculo e substituição tributária", fields: [amount("icms.base", "Base ICMS", 3), number("icms.reducaoBase", "% Redução BC", 3), amount("icms.baseST", "Base ICMS ST", 3), number("icms.aliquotaST", "% ICMS ST", 3), amount("icms.valorST", "Valor ICMS ST", 3), number("icms.mva", "% MVA", 3), number("icms.fcpSTAliquota", "% FCP ST", 3), amount("icms.fcpSTValor", "Valor FCP ST", 3)] }
    ] },
    { id: "ipi", label: "IPI", fields: [option("ipi.cst", "Situação tributária do IPI", ipiCodes, 12), number("ipi.percentualBase", "% Base IPI"), amount("ipi.base", "Valor Base IPI"), number("ipi.aliquota", "Alíq. IPI"), amount("ipi.valor", "Valor IPI"), number("ipi.valorFixoUnitario", "Valor IPI Fixo Unit.", 2, { precision: 10 }), d("ipi.classeEnquadramento", "Classe Enquad. IPI", 2), d("ipi.codigoEnquadramento", "Cód Enquad. IPI", 2, { maxLength: 3, code: "digits" }), d("ipi.excecaoTIPI", "Código exceção da TIPI", 3, { help: "Código da exceção da TIPI aplicável ao item, quando houver." }), ...note("ipi", "do IPI")] },
    { id: "pis-cofins", label: "PIS/COFINS", fields: [...contribution("pis", "PIS"), ...contribution("cofins", "COFINS")] },
    { id: "importacao", label: "Importação", fields: [option("importacao.situacao", "Situação", [["", "Selecione"], ["Não tributado", "Não tributado"], ["Tributado", "Tributado"]], 2),
      { conditional: "importacao", fields: [heading("Dados de importação"), amount("importacao.base", "Valor Base II", 3), amount("importacao.despesasAduaneiras", "Despesas aduaneiras", 3), amount("importacao.valor", "Valor II", 3), amount("importacao.iof", "Valor IOF", 3), d("importacao.documento", "Número da DI / DUIMP", 4), d("importacao.dataRegistro", "Data de registro", 2, { type: "date" }), d("importacao.localDesembaraco", "Local de desembaraço", 4), d("importacao.ufDesembaraco", "UF", 2, { maxLength: 2 }), d("importacao.dataDesembaraco", "Data de desembaraço", 3, { type: "date" }), d("importacao.codigoExportador", "Código do exportador", 3), d("importacao.numeroAdicao", "Número da adição", 3, { code: "digits" }), d("importacao.sequenciaAdicao", "Sequência da adição", 3, { code: "digits" }), d("importacao.fabricante", "Código do fabricante", 6), d("importacao.complemento", "Informações de importação", 6)] }
    ] },
    { id: "outros", label: "Outros", fields: [
      option("outros.presumidoPisCofins", "Presumido no cálculo do PIS/COFINS", yesNo, 5), number("outros.aliquotaFunrural", "Alíq. Funrural", 4), { spacer: 3 },
      option("outros.tipoItem", "Tipo do item", [["", "Selecione"], ["00", "Mercadoria para Revenda"], ["01", "Matéria-Prima"], ["02", "Embalagem"], ["03", "Produto em Processo"], ["04", "Produto Acabado"], ["05", "Subproduto"], ["06", "Produto Intermediário"], ["07", "Material de Uso e Consumo"], ["08", "Ativo Imobilizado"], ["09", "Serviços"], ["10", "Outros insumos"], ["99", "Outras"]], 4), amount("outros.baseComissao", "Base Comissão", 5), { spacer: 3 },
      number("outros.aliquotaComissao", "Alíquota Comissão", 4), amount("outros.valorComissao", "Valor Comissão", 4), d("outros.numeroPedidoCompra", "Número do Pedido de Compra", 4),
      d("outros.itemPedidoCompra", "Nr. Item Pedido de Compra", 4, { help: "Número deste item no pedido de compra do destinatário." }), number("outros.percentualIBPT", "% Aprox. Trib. IBPT"), amount("outros.valorAproximadoTributos", "Valor Aprox. Trib."),
      heading("Unidade de tributação (preenchimento opcional)"), d("outros.unidadeTributaria", "Unidade tributária", 2, { maxLength: 6, help: "Preencha os três campos tributários somente quando diferirem da unidade comercial. Se não houver conversão, use o botão abaixo." }), number("outros.quantidadeTributaria", "Quantidade tributária", 2, { help: "Obrigatória junto com unidade e preço tributários quando uma conversão for informada." }),
      number("outros.valorUnitarioTributario", "Valor unitário tributário", 2, { precision: 10, help: "Preço unitário expresso na unidade tributária, até 10 casas decimais." }), amount("outros.valorOutrasDespesas", "Valor outras despesas", 2),
      heading("Documento referenciado"), d("outros.chaveReferencia", "Chave de acesso", 6, { maxLength: 44, code: "key", placeholder: "Digite a chave de acesso da nota referenciada (44 dígitos)", counter: 44 }),
      d("outros.numeroReferencia", "Número", 2, { code: "digits" }), d("outros.serieReferencia", "Série", 2, { code: "digits" }), d("outros.itemReferencia", "Nº do item de origem", 2, { code: "digits", help: "Número do item no documento de origem." })
    ] },
    { id: "estoque", label: "Estoque", fields: [d("estoque.codigoFornecedor", "Código no fornecedor", 3), heading("Escala relevante"), option("estoque.escalaRelevante", "Indicador de escala relevante", [["", "Selecione"], ["S", "S - Produzido em Escala Relevante"], ["N", "N - Produzido em Escala NÃO Relevante"]], 3, { help: "Indicador informado para a fabricação do produto, quando aplicável." }), heading("Controle de lote"), d("estoque.lote", "Número do lote", 2), d("estoque.fabricacao", "Data de fabricação", 2, { type: "date" }), d("estoque.validade", "Data de validade", 2, { type: "date" }), d("estoque.agregacao", "Código de agregação", 2)] },
    { id: "retencoes", label: "Retenções", fields: [option("retencoes.reterCSRF", "Reter CSRF", yesNo, 2, { help: "Indica a retenção de contribuições sociais informada para este item." }), number("retencoes.aliquotaCSLL", "Alíq. CSLL"), amount("retencoes.valorCSLL", "Valor CSLL"), { spacer: 6 }, option("retencoes.reterIR", "Reter IR", yesNo, 2), amount("retencoes.baseIRCSLL", "Base IR e CSLL"), number("retencoes.aliquotaIR", "Alíq. IR"), amount("retencoes.valorIR", "Valor IR")] },
    { id: "is", label: "IS", fields: [taxCode("is", "Código de Situação Tributária (CST)", 12, { help: "IS significa Imposto Seletivo. É diferente do ISS, utilizado para serviços." }), d("is.classificacao", "Código de Classificação Tributária", 6, { maxLength: 6, code: "digits" }), amount("is.base", "Valor Base IS"), number("is.aliquota", "Alíq. IS %"), amount("is.valor", "Valor IS"), d("is.unidadeTributavel", "Unidade Tributável", 2), number("is.quantidadeTributavel", "Qtd. Tributável", 2)] },
    { id: "ibs", label: "IBS", fields: [taxCode("ibs", "Código de Situação Tributária (CST)"), classification("ibs"), amount("ibs.base", "Valor Base"), number("ibs.aliquotaUF", "Alíq. IBS/UF"), amount("ibs.valorUF", "Valor do IBS/UF"), number("ibs.percentualCashbackUF", "% Cashback IBS/UF"), amount("ibs.valorCashbackUF", "Valor Cashback do IBS/UF"), number("ibs.aliquotaMunicipal", "Alíq. IBS/Mun"), amount("ibs.valorMunicipal", "Valor do IBS/Mun"), number("ibs.percentualCashbackMunicipal", "% Cashback IBS/Mun"), amount("ibs.valorCashbackMunicipal", "Valor Cashback do IBS/Mun")] },
    { id: "cbs", label: "CBS", fields: [taxCode("cbs", "Código de Situação Tributária (CST)"), classification("cbs"), amount("cbs.base", "Valor Base"), number("cbs.aliquota", "Alíq. CBS"), amount("cbs.valor", "Valor do CBS"), number("cbs.percentualCashback", "% Cashback CBS"), amount("cbs.valorCashback", "Valor Cashback do CBS")] },
    { id: "iss", label: "ISS", service: true, fields: [d("iss.codigoServico", "Código do serviço", 4), d("iss.itemListaServico", "Item da lista de serviços", 4), d("iss.codigoMunicipio", "Código do município de incidência", 4, { maxLength: 7, code: "digits" }), amount("iss.base", "Base ISS", 3), number("iss.aliquota", "Alíq. ISS %", 3), amount("iss.valor", "Valor ISS", 3), option("iss.retido", "ISS retido", yesNo, 3), ...note("iss", "do ISS")] }
  ];
  const identity = [field("descricao", "Descrição", 6, { required: true, maxLength: 500 }), field("codigo", "Código", 4, { maxLength: 120 }), field("tipo", "Tipo", 2, { options: [["Produto", "Produto"], ["Serviço", "Serviço"]] })];
  const flatFields = entries => entries.flatMap(f => f.fields ? flatFields(f.fields) : f.path ? [f] : []);
  const allFields = [...identity, ...tabs.flatMap(t => flatFields(t.fields).map(f => ({ ...f, tab: t.id })))];
  const descriptors = new Map(allFields.map(f => [f.path, f]));
  let instance = null;

  function get(data, path) { return path.split(".").reduce((v, k) => object(v) && own(v, k) ? v[k] : undefined, data); }
  function set(data, path, value) {
    const keys = path.split("."); let node = data;
    keys.slice(0, -1).forEach(k => { if (!object(node[k])) node[k] = {}; node = node[k]; });
    node[keys[keys.length - 1]] = value;
  }
  function decimal(value, precision = 10) {
    if (value == null || String(value).trim() === "") return null;
    let str = String(value).trim();
    const digits = precision ? "(?:[.,]\\d{1," + precision + "})?" : "";
    if (str.includes(",")) {
      if (!new RegExp("^(?:\\d+|\\d{1,3}(?:\\.\\d{3})+)" + (precision ? "(?:,\\d{1," + precision + "})?" : "") + "$").test(str)) return NaN;
      str = str.replace(/\./g, "").replace(",", ".");
    } else if (!new RegExp("^\\d+" + digits + "$").test(str)) return NaN;
    const n = Number(str);
    return Number.isFinite(n) && n <= 999999999999.99 ? n : NaN;
  }
  function normalizeDecimal(value) {
    let s = String(value).trim();
    if (s.includes(",")) s = s.replace(/\./g, "");
    else s = s.replace(".", ",");
    return s;
  }
  function fieldMarkup(f, item) {
    const id = "nfi-" + f.path.replace(/\./g, "-"), value = get(item, f.path), current = value == null ? "" : String(value);
    const help = f.help ? '<span class="nfi-help" tabindex="0" aria-label="' + esc(f.help) + '" title="' + esc(f.help) + '">i<span class="nfi-tooltip" role="tooltip">' + esc(f.help) + '</span></span>' : "";
    const label = '<span class="nfi-label">' + esc(f.label) + (f.required ? ' <span aria-hidden="true" class="nfi-required">*</span>' : "") + help + (f.link ? '<a class="nfi-reference" href="' + esc(f.link) + '" target="_blank" rel="noopener noreferrer" title="Consultar tabela oficial de classificação tributária">↗ Consultar</a>' : '') + '</span>';
    const attrs = ' id="' + id + '" data-nfi-field="' + esc(f.path) + '"' + (f.required ? ' required' : '') + (f.readOnly ? ' readonly' : '') + (f.maxLength ? ' maxlength="' + f.maxLength + '"' : '') + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + (f.numeric ? ' inputmode="decimal"' : f.code ? ' inputmode="numeric"' : '') + ' autocomplete="off"';
    let control;
    if (f.checkbox) control = '<input' + attrs + ' type="checkbox"' + (value === true || value === "true" || value === "Sim" || value === 1 ? ' checked' : '') + '>';
    else if (f.options) {
      const list = [...f.options];
      if (!list.some(o => String(o[0]) === current)) list.unshift([current, current || "Selecione"]);
      control = '<select' + attrs + '>' + list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === current ? ' selected' : '') + '>' + esc(l) + '</option>').join("") + '</select>';
    } else control = '<input' + attrs + (f.suggestions ? ' list="' + id + '-options"' : '') + ' type="' + (f.type || "text") + '" value="' + esc(current) + '">';
    if (f.suggestions) control += '<datalist id="' + id + '-options">' + f.suggestions.map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('') + '</datalist>';
    if (f.counter) control += '<span class="nfi-counter" data-nfi-counter="' + esc(f.path) + '">' + current.length + '/' + f.counter + '</span>';
    return '<label for="' + id + '" class="nfi-field nfi-span-' + f.span + (f.checkbox ? ' nfi-checkbox' : '') + '">' + (f.checkbox ? control + label : label + '<span class="nfi-control">' + control + '</span>') + '</label>';
  }
  function gridMarkup(entries, item) {
    return entries.map(f => {
      if (f.heading) return '<h3 class="nfi-subheading' + (f.rule ? ' nfi-rule' : '') + '"><span>' + esc(f.heading) + '</span></h3>';
      if (f.disclosure) return '<details class="nfi-disclosure"><summary>' + esc(f.disclosure) + '</summary><div class="nfi-grid">' + gridMarkup(f.fields, item) + '</div></details>';
      if (f.conditional) return '<div class="nfi-grid nfi-conditional" data-nfi-conditional="' + f.conditional + '">' + gridMarkup(f.fields, item) + '</div>';
      if (f.spacer) return '<span aria-hidden="true" class="nfi-spacer nfi-span-' + f.spacer + '"></span>';
      return fieldMarkup(f, item);
    }).join("");
  }
  function service(item) { return /servi[cç]o/i.test(String(item.tipo || "")); }
  function read(instance) {
    instance.dialog.querySelectorAll("[data-nfi-field]").forEach(el => set(instance.item, el.dataset.nfiField, el.type === "checkbox" ? el.checked : el.value));
    return instance.item;
  }
  function recalculate(current) {
    const quantity = decimal(get(current.item, "quantidade"), 4), price = decimal(get(current.item, "preco"), 10);
    const gross = window.RodrinoxFiscalItemModel?.line(current.item).gross;
    const total = quantity != null && price != null && Number.isFinite(quantity) && Number.isFinite(price) && Number.isSafeInteger(gross) && gross <= 99999999999999 ? (gross / 100).toFixed(2).replace(".", ",") : "";
    set(current.item, "detalhes.dados.valorTotal", total);
    const output = current.dialog.querySelector('[data-nfi-field="detalhes.dados.valorTotal"]');
    if (output) output.value = total;
  }
  function refreshConditions(current) {
    const isService = service(current.item);
    current.dialog.querySelector('[data-nfi-tab="iss"]').hidden = !isService;
    if (!isService && current.active === "iss") activate(current, "dados");
    const taxable = get(current.item, "detalhes.importacao.situacao") === "Tributado";
    current.dialog.querySelector('[data-nfi-conditional="importacao"]').hidden = !taxable;
    current.dialog.querySelectorAll("[data-nfi-counter]").forEach(el => {
      const f = descriptors.get(el.dataset.nfiCounter);
      el.textContent = String(get(current.item, f.path) ?? "").length + "/" + f.counter;
    });
  }
  function activate(current, id, focus = false) {
    current.active = id;
    current.dialog.querySelectorAll("[data-nfi-tab]").forEach(button => {
      const active = button.dataset.nfiTab === id;
      button.setAttribute("aria-selected", String(active)); button.tabIndex = active ? 0 : -1;
      if (active && focus) button.focus({ preventScroll: true });
    });
    current.dialog.querySelectorAll("[data-nfi-panel]").forEach(panel => { panel.hidden = panel.dataset.nfiPanel !== id; });
    current.dialog.querySelector(".nfi-panels").scrollTop = 0;
    const panel = current.dialog.querySelector('[data-nfi-panel="' + id + '"]');
    panel.scrollTop = 0;
  }
  function validation(current) {
    const data = current.item;
    for (const f of allFields) {
      if (f.readOnly || (f.tab === "iss" && !service(data))) continue;
      if (f.path.startsWith("detalhes.importacao.") && f.path !== "detalhes.importacao.situacao" && get(data, "detalhes.importacao.situacao") !== "Tributado") continue;
      const value = get(data, f.path), str = String(value ?? "").trim();
      if (f.required && !str) return { f, message: "Preencha " + f.label.toLowerCase() + "." };
      if (!str || f.checkbox) continue;
      if (f.numeric) {
        const n = decimal(str, f.precision);
        if (!Number.isFinite(n)) return { f, message: "Informe um número válido em “" + f.label + "”, com até " + f.precision + " casa(s) decimal(is)." };
        if (f.positive && n <= 0) return { f, message: f.label + " deve ser maior que zero." };
      }
      const digits = str.replace(/[.\s]/g, "");
      if (f.code === "key" && !/^\d{44}$/.test(str)) return { f, message: "A chave de acesso deve conter 44 dígitos." };
      if (f.code === "digits" && !/^\d+$/.test(str)) return { f, message: "Use somente números em “" + f.label + "”." };
      if (f.code === "cfop" && !/^\d{4}$/.test(str)) return { f, message: "O CFOP deve conter quatro dígitos." };
      if (f.code === "ncm" && !/^(?:\d{8}|00)$/.test(digits)) return { f, message: "Confira o NCM informado (oito dígitos; 00 quando aplicável)." };
      if (f.code === "cest" && !/^\d{7}$/.test(digits)) return { f, message: "O CEST deve conter sete dígitos." };
    }
    const taxFields=["unidadeTributaria","quantidadeTributaria","valorUnitarioTributario"];
    const taxPresent=taxFields.filter(key=>String(get(data,"detalhes.outros."+key)??"").trim()!=="");
    if(taxPresent.length>0 && taxPresent.length<taxFields.length){
      const missing=taxFields.find(key=>!taxPresent.includes(key));
      return { f: descriptors.get("detalhes.outros."+missing),
        message:"Conversão tributária incompleta: preencha unidade, quantidade e preço unitário tributários juntos, ou use ‘Utilizar unidade comercial’ para limpar os três campos e aproveitar a unidade comercial." };
    }
    const q = decimal(data.quantidade, 4), p = decimal(data.preco, 10), discount = decimal(get(data, "detalhes.dados.desconto"), 2);
    if (q * p > 999999999999.99) return { f: descriptors.get("preco"), message: "O valor total do item excede o limite suportado. Confira quantidade e preço." };
    const commercial = window.RodrinoxFiscalItemModel?.line(data);
    if (discount != null && commercial && commercial.discount > commercial.gross) return { f: descriptors.get("detalhes.dados.desconto"), message: "O desconto do item não pode ser maior que o valor dos produtos." };
    const made = get(data, "detalhes.estoque.fabricacao"), expires = get(data, "detalhes.estoque.validade");
    if (made && expires && made > expires) return { f: descriptors.get("detalhes.estoque.validade"), message: "A validade não pode ser anterior à fabricação." };
    return null;
  }
  function focusError(current, invalid) {
    const error = current.dialog.querySelector(".nfi-error"); error.textContent = invalid.message; error.hidden = false;
    if (invalid.f?.tab) activate(current, invalid.f.tab);
    const control = invalid.f && current.dialog.querySelector('[data-nfi-field="' + invalid.f.path + '"]');
    const disclosure = control?.closest("details"); if (disclosure) disclosure.open = true;
    control?.setAttribute("aria-invalid", "true"); control?.focus();
  }
  function close(current) {
    if (current.busy) return;
    current.dialog.close();
  }
  function open({ item = {}, context = {}, onSave } = {}) {
    if (instance) {
      if (instance.busy) return instance.dialog;
      instance.dialog.close();
    }
    const copy = clone(object(item) ? item : {});
    if (!object(copy.detalhes)) copy.detalhes = {};
    for (const group of groups) if (!object(copy.detalhes[group])) copy.detalhes[group] = {};
    if (!own(copy.detalhes.dados, "faturado")) copy.detalhes.dados.faturado = true;
    if (!own(copy.detalhes, "versao")) copy.detalhes.versao = 1;
    if (copy.tipo == null || copy.tipo === "") copy.tipo = context.tipo === "Serviço" ? "Serviço" : "Produto";
    if (!own(copy, "quantidade")) copy.quantidade = "1";
    if (!own(copy.detalhes.dados, "natureza")) copy.detalhes.dados.natureza = context.natureza || "";
    const dialog = document.createElement("dialog");
    dialog.id = "nfItemEditor"; dialog.className = "nfi-dialog";
    dialog.setAttribute("aria-labelledby", "nfItemEditorTitle");
    dialog.innerHTML = '<form class="nfi-form" novalidate><header class="nfi-header"><h2 id="nfItemEditorTitle">Item da nota fiscal</h2><button type="button" class="nfi-close" data-nfi-close aria-label="Fechar item da nota fiscal" title="Fechar sem aplicar">×</button></header>' +
      '<div class="nfi-grid nfi-identity">' + identity.map(f => fieldMarkup(f, copy)).join("") + '</div>' +
      '<nav class="nfi-tabs" role="tablist" aria-label="Dados e tributos do item">' + tabs.map((t, i) => '<button type="button" role="tab" id="nfi-tab-' + t.id + '" aria-controls="nfi-panel-' + t.id + '" aria-selected="' + !i + '" tabindex="' + (i ? -1 : 0) + '" data-nfi-tab="' + t.id + '">' + t.label + '</button>').join("") + '</nav>' +
      '<div class="nfi-panels">' + tabs.map((t, i) => '<section class="nfi-panel" role="tabpanel" aria-labelledby="nfi-tab-' + t.id + '" id="nfi-panel-' + t.id + '" data-nfi-panel="' + t.id + '"' + (i ? ' hidden' : '') + '><div class="nfi-grid">' + gridMarkup(t.fields, copy) + '</div>' + (t.id === "outros" ? '<p class="nfi-tax-unit-help">Se a unidade tributável for igual à comercial, não é necessário informar conversão tributária. O XML utilizará os valores comerciais.</p><button type="button" class="nfi-unit-reset" data-nfi-reset-unit>Utilizar unidade comercial</button>' : '') + '</section>').join("") + '</div>' +
      '<footer class="nfi-footer"><p class="nfi-error" role="alert" hidden></p><div class="nfi-footer-actions"><button type="button" class="nfi-cancel" data-nfi-close>Cancelar</button><button type="submit" class="nfi-save">Salvar</button></div></footer></form>';
    const current = { dialog, item: copy, active: "dados", onSave, opener: document.activeElement, busy: false };
    instance = current;
    dialog.addEventListener("cancel", event => { if (current.busy) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      if (instance === current) instance = null;
      dialog.remove();
      if (current.opener?.isConnected) current.opener.focus({ preventScroll: true });
    });
    dialog.addEventListener("click", event => {
      const target = event.target.closest("button");
      if (!target) return;
      if (target.hasAttribute("data-nfi-reset-unit")) {
        const keys=["unidadeTributaria","quantidadeTributaria","valorUnitarioTributario"];
        if(keys.some(key=>String(get(copy,"detalhes.outros."+key)??"").trim()) &&
           !confirm("Usar a mesma unidade, quantidade e valor comercial para tributação? Os três campos de conversão tributária informados serão limpos desta ficha."))return;
        for(const key of keys){
          set(copy,"detalhes.outros."+key,"");
          const control=dialog.querySelector('[data-nfi-field="detalhes.outros.'+key+'"]');
          if(control){control.value="";control.removeAttribute("aria-invalid");}
        }
        const error=dialog.querySelector(".nfi-error");
        if(error){error.hidden=true;error.textContent="";}
        return;
      }
      if (target.hasAttribute("data-nfi-close")) close(current);
      if (target.dataset.nfiTab) activate(current, target.dataset.nfiTab);
    });
    dialog.addEventListener("keydown", event => {
      const target = event.target.closest("[data-nfi-tab]");
      if (!target || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const visible = [...dialog.querySelectorAll("[data-nfi-tab]")].filter(x => !x.hidden), index = visible.indexOf(target);
      const next = event.key === "Home" ? 0 : event.key === "End" ? visible.length - 1 : event.key === "ArrowRight" ? (index + 1) % visible.length : (index + visible.length - 1) % visible.length;
      activate(current, visible[next].dataset.nfiTab, true);
    });
    const input = event => {
      if (!event.target.matches("[data-nfi-field]")) return;
      event.target.removeAttribute("aria-invalid");
      set(copy, event.target.dataset.nfiField, event.target.type === "checkbox" ? event.target.checked : event.target.value);
      if (["quantidade", "preco"].includes(event.target.dataset.nfiField)) recalculate(current);
      refreshConditions(current);
    };
    dialog.addEventListener("input", input); dialog.addEventListener("change", input);
    dialog.querySelector("form").addEventListener("submit", async event => {
      event.preventDefault(); event.stopPropagation(); if (current.busy) return;
      read(current); recalculate(current);
      const invalid = validation(current);
      if (invalid) return focusError(current, invalid);
      for (const f of allFields) {
        const val = get(copy, f.path);
        if (f.numeric && val != null && val !== "" && Number.isFinite(decimal(val, f.precision))) set(copy, f.path, normalizeDecimal(val));
      }
      current.busy = true;
      const buttons = [...dialog.querySelectorAll("button")]; buttons.forEach(b => { b.disabled = true; });
      const save = dialog.querySelector(".nfi-save"); save.textContent = "Salvando…";
      try {
        if (typeof current.onSave === "function") await current.onSave(clone(copy));
        current.busy = false; dialog.close();
      } catch (error) {
        current.busy = false; buttons.forEach(b => { b.disabled = false; }); save.textContent = "Salvar";
        focusError(current, { message: error?.message || "Não foi possível salvar o item. Tente novamente." });
      }
    });
    document.body.append(dialog); recalculate(current); refreshConditions(current); dialog.showModal();
    dialog.querySelector('[data-nfi-field="descricao"]').focus({ preventScroll: true });
    return dialog;
  }

  window.RodrinoxFiscalItemEditor = Object.freeze({ open, close: () => { if (instance) close(instance); }, describe: () => allFields.map(({ path, label, tab, numeric, precision }) => ({ path, label, tab, numeric: !!numeric, precision })) });
})();
