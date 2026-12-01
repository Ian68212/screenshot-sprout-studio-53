const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const statusLabels = { A: "Ativo", I: "Inativo", E: "Excluído" };
const kinds = [["P", "Produto"], ["S", "Serviço"], ["N", "Serviço (06, 21, 22)"]];
const formats = { S: "Simples", V: "Com variações", E: "Composição" };
const tabs = ["Características", "Imagens", "Estoque", "Fornecedores", "Tributação"];

function node(tag, text, props = {}) {
  const element = Object.assign(document.createElement(tag), props);
  if (text != null) element.textContent = text;
  return element;
}

function control(text, onclick, className = "") {
  return node("button", text, { type: "button", onclick, className });
}

function grid(className = "ge-product-fields") {
  return node("div", null, { className });
}

function facts(container, items) {
  const list = node("dl", null, { className: "ge-product-facts" });
  for (const [label, value] of items) {
    const group = node("div");
    group.append(node("dt", label), node("dd", value ?? "—"));
    list.append(group);
  }
  container.append(list);
}

function https(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function photos(product) {
  const media = product.midia?.imagens ?? {};
  const entries = [
    ...(media.internas ?? []).map(item => [item.linkMiniatura, item.link]),
    ...(media.externas ?? []).map(item => [item.link]),
    [product.imagemURL],
  ];
  const seen = new Set();
  return entries.reduce((images, entry) => {
    const urls = entry.map(https).filter(Boolean);
    if (!urls.length || urls.some(url => seen.has(url))) return images;
    urls.forEach(url => seen.add(url));
    images.push(urls);
    return images;
  }, []);
}

function displayPhoto(frame, urls = [], alt = "", loading = "eager") {
  const fallback = () => frame.replaceChildren(node("span", "Sem imagem"));
  if (!urls.length) return fallback();
  const sources = [...urls];
  const image = node("img", null, { alt, loading, decoding: "async", referrerPolicy: "no-referrer" });
  image.onerror = () => sources.length ? image.src = sources.shift() : fallback();
  image.src = sources.shift();
  frame.append(image);
}

const taxLabels = {
  origem: "Origem", ncm: "NCM", cest: "CEST", nFCI: "FCI",
  codigoListaServicos: "Código da lista de serviços", spedTipoItem: "Tipo de item no SPED",
  codigoItem: "Código do item", percentualTributos: "Tributos (%)",
  valorBaseStRetencao: "Base de cálculo do ICMS-ST retido", valorStRetencao: "ICMS-ST retido",
  valorICMSSubstituto: "ICMS do substituto", codigoExcecaoTipi: "Exceção TIPI",
  classeEnquadramentoIpi: "Enquadramento do IPI", valorIpiFixo: "IPI fixo", codigoSeloIpi: "Selo do IPI",
  valorPisFixo: "PIS fixo", valorCofinsFixo: "COFINS fixo", codigoANP: "Código ANP", descricaoANP: "Descrição ANP",
  percentualGLP: "GLP (%)", percentualGasNacional: "Gás nacional (%)", percentualGasImportado: "Gás importado (%)",
  valorPartida: "Valor de partida", dadosAdicionais: "Dados adicionais",
  tipoArmamento: "Tipo de armamento", descricaoCompletaArmamento: "Descrição do armamento",
  grupoProduto: "Grupo tributário",
};

function fieldLabel(key) {
  const text = key.replace(/([a-z\d])([A-Z])/g, "$1 $2");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatValue(value) {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (Array.isArray(value)) return value.map(formatValue).join("\n") || "—";
  if (typeof value === "object") {
    return Object.entries(value).filter(([, item]) => item != null && item !== "")
      .map(([key, item]) => fieldLabel(key) + " · " + formatValue(item)).join("\n") || "—";
  }
  return String(value);
}

export function showProductSheet(sheet, { id, initial, balance, request, can, close }) {
  const creating = id == null;
  const title = node("h4", creating ? "Incluir produto ou serviço" : "Cadastro do produto");
  title.tabIndex = -1;
  const note = node("p", "", { className: "ge-product-sheet-note", role: "status" });
  const form = node("form", null, { className: "ge-product-sheet-form" });
  const heading = node("header", null, { className: "ge-product-sheet-header" });
  const back = control("← Produtos", leave);
  const cancel = control("Cancelar", leave);
  const save = node("button", "Salvar produto", { type: "submit", className: "ge-product-sheet-save" });
  const buttons = grid("ge-product-sheet-actions");
  buttons.append(cancel, save);
  heading.append(back, title, buttons);
  form.append(heading, note);
  sheet.append(form);
  save.hidden = true;
  cancel.hidden = true;
  title.focus();

  let sending = false;
  const fields = new Map();
  function changes() {
    const updates = {};
    for (const [key, { input, initial, parse }] of fields) {
      if (input.disabled || input.readOnly || (!creating && input.value === initial)) continue;
      if (creating && input.value === "") continue;
      if (input.type === "number" && input.value === "") continue;
      updates[key] = parse(input.value);
    }
    return updates;
  }

  function leave() {
    if (sending) return;
    const dirty = [...fields.values()].some(({ input, initial }) => !input.disabled && !input.readOnly && input.value !== initial);
    if (!dirty || confirm("Descartar as alterações neste produto?")) close();
  }

  function draw(product) {
    title.textContent = product.nome || title.textContent;
    const editable = creating ? can("cadastros.criar") : can("cadastros.editar") && product.situacao !== "E";
    const body = grid("ge-product-sheet-body");
    const main = node("div", null, { className: "ge-product-sheet-main" });
    const side = node("aside", null, { className: "ge-product-sheet-side" });
    const primary = grid("ge-product-overview");
    const core = grid();
    const photoset = photos(product);
    const preview = grid("ge-product-photo");
    displayPhoto(preview, photoset[0], product.nome ? "Foto de " + product.nome : "");
    primary.append(preview, core);
    main.append(primary);

    function add(container, key, label, { options, value = product[key], type = "text", maxLength, editableField = true } = {}) {
      const editing = editable && editableField;
      const input = options
        ? node("select")
        : node(type === "textarea" ? "textarea" : "input", null, type === "textarea" ? { rows: 3 } : { type });
      const initial = value == null ? "" : String(value);
      if (options) {
        if (!options.some(([code]) => String(code) === initial)) input.add(new Option(initial || "Não informado", initial));
        for (const [code, name] of options) input.add(new Option(name, code));
        input.disabled = !editing;
      } else input.readOnly = !editing;
      input.value = initial;
      if (maxLength) input.maxLength = maxLength;
      if (type === "number") {
        input.min = "0";
        input.max = "999999999";
        input.step = key === "volumes" ? "1" : "any";
      }
      input.required = editing && (["nome", "codigo"].includes(key) || (type === "number" && !!initial));
      if (key === "gtin") input.pattern = "[0-9]{8}|[0-9]{12,14}";
      if (key === "gtinEmbalagem") input.pattern = "[0-9]{8}|[0-9]{12,13}";
      if (key === "codigo" && creating) input.pattern = String.raw`[0-9A-Za-z_.\/\-]+`;
      const wrapper = node("label", label, { className: type === "textarea" || key === "nome" ? "ge-product-field-wide" : "" });
      wrapper.append(input);
      container.append(wrapper);
      const parse = type === "number" || key === "condicao" ? Number
        : key === "freteGratis" ? text => text === "true" : text => text.trim();
      if (editing) fields.set(key, { input, initial: input.value, parse });
    }

    add(core, "nome", "Nome", { maxLength: 120 });
    add(core, "codigo", "Código (SKU)", { maxLength: 60, editableField: creating });
    add(core, "formato", "Formato", { value: creating ? "Simples" : formats[product.formato], editableField: false });
    add(core, "tipo", "Tipo", { options: creating ? kinds.slice(0, 2) : kinds, value: creating ? "P" : product.tipo, editableField: creating });
    add(core, "situacao", "Situação", { options: Object.entries(statusLabels).slice(0, 2), value: creating ? "A" : product.situacao });
    add(core, "preco", "Preço de venda (R$)", { type: "number" });
    add(core, "unidade", "Unidade", { maxLength: 12 });
    add(core, "condicao", "Condição", { options: [[0, "Não especificada"], [1, "Novo"], [2, "Usado"]], value: product.condicao ?? 0 });

    const tabstrip = grid("ge-product-tabstrip");
    tabstrip.setAttribute("role", "tablist");
    tabstrip.setAttribute("aria-label", "Dados do produto");
    const panels = tabs.map((label, index) => {
      const tab = control(label, () => activate(index));
      const panel = node("section", null, { id: "ge-product-tab-panel-" + index });
      tab.id = "ge-product-tab-" + index;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      tabstrip.append(tab);
      return { tab, panel };
    });
    main.append(tabstrip, ...panels.map(({ panel }) => panel));
    const visited = new Set();
    let active = 0;
    function activate(index) {
      active = index;
      panels.forEach(({ tab, panel }, i) => {
        tab.tabIndex = i === index ? 0 : -1;
        tab.setAttribute("aria-selected", String(i === index));
        panel.hidden = i !== index;
      });
      if (creating || visited.has(index)) return;
      visited.add(index);
      if (index === 2 && can("estoque.ver")) void loadStock(panels[index].panel, balance);
      if (index === 3 && can("estoque.ver")) void loadSuppliers(panels[index].panel, 1);
    }
    tabstrip.onkeydown = event => {
      const key = event.key;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const next = key === "Home" ? 0 : key === "End" ? tabs.length - 1
        : (active + tabs.length + (key === "ArrowLeft" ? -1 : 1)) % tabs.length;
      activate(next);
      panels[next].tab.focus();
    };
    form.addEventListener("invalid", event => {
      if (panels[0].panel.contains(event.target)) activate(0);
    }, true);

    const extra = grid();
    add(extra, "marca", "Marca", { maxLength: 120 });
    add(extra, "tipoProducao", "Produção", { options: [["P", "Própria"], ["T", "Terceiros"]] });
    add(extra, "dataValidade", "Data de validade", { type: "date", value: /^\d{4}-\d{2}-\d{2}$/.test(product.dataValidade) ? product.dataValidade : "" });
    add(extra, "freteGratis", "Frete grátis", { options: [["false", "Não"], ["true", "Sim"]], value: product.freteGratis ?? false });
    add(extra, "pesoLiquido", "Peso líquido (kg)", { type: "number" });
    add(extra, "pesoBruto", "Peso bruto (kg)", { type: "number" });
    const dimensions = product.dimensoes ?? {};
    for (const [key, label] of [["largura", "Largura"], ["altura", "Altura"], ["profundidade", "Profundidade"]]) {
      add(extra, key, label, { value: dimensions[key], editableField: false });
    }
    add(extra, "unidadeMedida", "Unidade das dimensões", { value: ["m", "cm", "mm"][dimensions.unidadeMedida], editableField: false });
    add(extra, "volumes", "Volumes", { type: "number" });
    add(extra, "itensPorCaixa", "Itens por caixa", { type: "number" });
    add(extra, "gtin", "GTIN / EAN", { maxLength: 14 });
    add(extra, "gtinEmbalagem", "GTIN da embalagem", { maxLength: 13 });
    add(extra, "descricaoCurta", "Descrição curta", { type: "textarea", maxLength: 500 });
    add(extra, "descricaoComplementar", "Descrição complementar", { type: "textarea", maxLength: 5000 });
    add(extra, "observacoes", "Observações", { type: "textarea", maxLength: 5000 });
    add(extra, "descricaoEmbalagemDiscreta", "Descrição discreta da embalagem", { type: "textarea", editableField: false });
    const additional = {
      idProdutoPai: "Produto pai", linhaProduto: "Linha de produto", estrutura: "Composição",
      variacoes: "Variações", camposCustomizados: "Campos personalizados", duns: "Códigos DUN",
      artigoPerigoso: "Artigo perigoso", dataAlteracao: "Última alteração", linkExterno: "Link externo",
    };
    const custom = Object.entries(additional).filter(([key]) => product[key] != null && product[key] !== "" &&
      (!Array.isArray(product[key]) || product[key].length));
    if (custom.length) {
      const more = node("details", null, { className: "ge-product-more" });
      more.append(node("summary", "Mais dados do cadastro"));
      facts(more, custom.map(([key, label]) => [label, formatValue(product[key])]));
      extra.append(more);
    }
    panels[0].panel.append(extra);

    const gallery = grid("ge-product-gallery");
    photoset.forEach((urls, index) => {
      const frame = grid("ge-product-photo");
      displayPhoto(frame, urls, "Imagem " + (index + 1) + " de " + product.nome, "lazy");
      gallery.append(frame);
    });
    panels[1].panel.append(photoset.length ? gallery : node("p", "Nenhuma imagem cadastrada."));
    const video = https(product.midia?.video?.url);
    if (video) panels[1].panel.append(node("a", "Abrir vídeo do produto", { href: video, target: "_blank", rel: "noopener noreferrer" }));
    if (can("estoque.ver") && !creating) {
      const stock = product.estoque ?? {};
      facts(panels[2].panel, [["Estoque mínimo", stock.minimo], ["Estoque máximo", stock.maximo],
        ["Cross-docking", stock.crossdocking], ["Localização", stock.localizacao || null]]);
    } else if (!creating) panels[2].panel.append(node("p", "Seu perfil não tem acesso aos detalhes de estoque."));
    if (!creating && !can("estoque.ver")) panels[3].panel.append(node("p", "Seu perfil não tem acesso aos fornecedores."));
    if (!creating && can("estoque.ver") && product.fornecedor?.contato?.id) {
      const supplier = product.fornecedor;
      const details = node("div");
      details.append(node("h5", "Fornecedor padrão"));
      facts(details, [["Fornecedor", supplier.contato.nome || "Fornecedor " + supplier.contato.id],
        ["Código no fornecedor", supplier.codigo || null],
        ["Preço de compra", supplier.precoCompra == null ? null : currency.format(supplier.precoCompra)],
        ["Custo", supplier.precoCusto == null ? null : currency.format(supplier.precoCusto)]]);
      panels[3].panel.append(details);
    }
    if (creating) {
      panels[2].panel.append(node("p", "Salve o produto para consultar o estoque."));
      panels[3].panel.append(node("p", "Salve o produto para consultar os fornecedores."));
    }
    const tax = product.tributacao ?? {};
    const taxes = new Set(["origem", "ncm", "cest", ...Object.keys(tax)]);
    facts(panels[4].panel, [...taxes].map(key => [taxLabels[key] ?? fieldLabel(key), formatValue(tax[key])]));

    side.append(node("h5", "Dados do cadastro"));
    facts(side, [["Situação", statusLabels[product.situacao] ?? (creating ? "Novo cadastro" : "—")],
      ["ID no Bling", product.id], ["Categoria", product.categoria?.descricao || product.categoria?.id || null]]);
    if (!editable) side.append(node("p", "Consulta do cadastro."));
    body.append(main, side);
    form.append(body);
    activate(0);
    save.hidden = !editable;
    cancel.hidden = !editable;
  }

  async function loadStock(panel, savedBalance) {
    const balances = node("div");
    if (!savedBalance) balances.append(node("p", "Consultando saldos por depósito…", { role: "status" }));
    panel.append(balances);
    try {
      let stock = savedBalance;
      if (!stock) {
        const { data } = await request("consulta/estoques?" + new URLSearchParams({ ids: id }));
        stock = data.find(row => String(row.produto?.id) === id);
      }
      balances.replaceChildren();
      if (!stock) return balances.append(node("p", "Nenhum saldo retornado pelo Bling."));
      facts(balances, [["Saldo físico", stock.saldoFisicoTotal], ["Saldo disponível", stock.saldoVirtualTotal]]);
      if (stock.depositos?.length) {
        const deposits = node("div");
        balances.append(deposits);
        const drawDeposits = names => {
          deposits.replaceChildren();
          facts(deposits, stock.depositos.map(item => [item.nome || names.get(String(item.id)) || "Depósito " + item.id,
            item.saldoFisico == null ? "—" : number.format(item.saldoFisico)]));
        };
        drawDeposits(new Map());
        if (stock.depositos.every(item => item.nome)) return;
        const locations = await request("consulta/depositos?limite=100").catch(() => null);
        if (locations) drawDeposits(new Map(locations.data.map(item => [String(item.id), item.descricao])));
      }
    } catch (error) {
      balances.replaceChildren(node("p", error.message), control("Tentar novamente", () => { balances.remove(); void loadStock(panel); }));
    }
  }

  async function loadSuppliers(panel, page) {
    const loading = node("p", "Consultando fornecedores…", { role: "status" });
    if (page > 1 || panel.querySelector("article")) panel.replaceChildren();
    panel.append(loading);
    try {
      const { data, hasMore } = await request("catalogo/produtos/" + id + "/fornecedores?" + new URLSearchParams({ pagina: page }));
      panel.replaceChildren();
      if (!data.length) panel.append(node("p", page > 1 ? "Fim da lista de fornecedores." : "Nenhum fornecedor vinculado."));
      for (const item of data) {
        const supplier = node("article", null, { className: "ge-product-supplier" });
        const supplierId = String(item.fornecedor?.id ?? "");
        const name = node("h5", item.fornecedor?.nome || (supplierId ? "Fornecedor " + supplierId : "Fornecedor"));
        supplier.append(name);
        facts(supplier, [["Código no fornecedor", item.codigo || null], ["Descrição", item.descricao || null],
          ["Preço de compra", item.precoCompra == null ? null : currency.format(item.precoCompra)],
          ["Custo", item.precoCusto == null ? null : currency.format(item.precoCusto)],
          ["Fornecedor padrão", item.padrao ? "Sim" : "Não"]]);
        panel.append(supplier);
        if (!item.fornecedor?.nome && /^\d{1,18}$/.test(supplierId)) {
          request("consulta/contatos/" + supplierId).then(({ data: contact }) => {
            if (contact?.nome) name.textContent = contact.nome;
          }).catch(() => {});
        }
      }
      if (page > 1) panel.append(control("Anterior", () => loadSuppliers(panel, page - 1)));
      if (hasMore) panel.append(control("Próxima", () => loadSuppliers(panel, page + 1)));
    } catch (error) {
      const retry = control("Tentar novamente", () => { retry.remove(); loading.remove(); void loadSuppliers(panel, page); });
      loading.textContent = error.message;
      panel.append(retry);
    }
  }

  async function load() {
    if (creating) return draw({});
    if (String(initial?.id) === id) return draw(initial);
    note.textContent = "Consultando produto no Bling…";
    try {
      const { data } = await request("catalogo/produtos/" + id + "/ficha");
      if (!sheet.isConnected) return;
      if (String(data?.id) !== id) throw new Error("Cadastro indisponível.");
      note.textContent = "";
      draw(data);
    } catch (error) {
      if (!sheet.isConnected) return;
      note.replaceChildren(node("span", error.message + " "), control("Tentar novamente", load));
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (sending || save.hidden) return;
    const body = changes();
    if (!Object.keys(body).length) {
      note.textContent = "Nenhuma alteração para salvar.";
      return;
    }
    sending = save.disabled = back.disabled = cancel.disabled = true;
    note.textContent = "Salvando produto no Bling…";
    const bodyFields = [...fields.values()].map(({ input }) => input).filter(input => !input.disabled);
    bodyFields.forEach(input => { input.disabled = true; });
    try {
      const result = await request(creating ? "produtos" : "produtos/" + id, { method: creating ? "POST" : "PATCH", body });
      if (sheet.isConnected) close(result.warning || "Produto salvo no Bling.", id || result.id);
    } catch (error) {
      note.textContent = error.message;
      note.scrollIntoView({ block: "nearest" });
    } finally {
      sending = save.disabled = back.disabled = cancel.disabled = false;
      bodyFields.forEach(input => { input.disabled = false; });
    }
  };
  void load();
  return leave;
}
