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
  let savedRecord;
  let preparing = false;
  const pendingPhotos = [];
  const photoRoute = productId => "/colaborador/api/bling/catalogo/produtos/" + productId + "/fotos";

  const fields = new Map();
  const supplierQueue = [];
  function changes() {
    const updates = {};
    for (const [key, { input, initial, parse }] of fields) {
      if (input.disabled || input.readOnly || (!creating && input.value === initial)) continue;
      if ((creating || key === "tributacao.origem") && input.value === "") continue;
      if (input.type === "number" && input.value === "") continue;
      updates[key] = parse(input.value);
    }
    const axes = ["largura", "altura", "profundidade", "unidadeMedida"];
    if (axes.some(key => Object.hasOwn(updates, key))) {
      updates.dimensoes = {};
      for (const key of axes) {
        const value = fields.get(key)?.input.value;
        if (value != null && value !== "") updates.dimensoes[key] = Number(value);
        delete updates[key];
      }
    }
    for (const key of Object.keys(updates)) {
      if (!key.includes(".")) continue;
      const [group, name] = key.split(".");
      updates[group] ??= {};
      updates[group][name] = name === "grupoProduto" ? { id: Number(updates[key]) } :
        name === "origem" ? Number(updates[key]) : updates[key];
      delete updates[key];
    }
    return updates;
  }

  function leave() {
    if (sending) return;
    const dirty = [...fields.values()].some(({ input, initial }) => !input.disabled && !input.readOnly && input.value !== initial);
    if ((!dirty && !pendingPhotos.length && !supplierQueue.length) || confirm("Descartar as alterações neste produto?")) close();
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
      if (index === 3 && can("estoque.ver")) { const list = node("section"); panels[index].panel.append(list); void loadSuppliers(list, 1); }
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
      const index = panels.findIndex(({ panel }) => panel.contains(event.target));
      if (index >= 0) activate(index);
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
      add(extra, key, label, { value: dimensions[key], type: "number" });
    }
    add(extra, "unidadeMedida", "Unidade das dimensões", { value: dimensions.unidadeMedida ?? "", options: [["", "Selecione"], [0, "Metros"], [1, "Centímetros"], [2, "Milímetros"]] });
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
    const imagesPanel = panels[1].panel;
    imagesPanel.append(gallery);
    function portalPhoto(url, caption) {
      const frame = grid("ge-product-photo");
      frame.append(node("img", null, { src: url, alt: caption }),
        node("a", "Baixar imagem", { href: url, download: "produto.jpg" }));
      gallery.append(frame);
      return frame;
    }
    if (!creating) {
      request("catalogo/produtos/" + id + "/fotos").then(({ data }) => {
        for (const { digest } of data) portalPhoto(photoRoute(id) + "/" + digest, "Foto do produto");
      }).catch(error => imagesPanel.append(node("p", error.message)));
    }
    if (editable) {
      const picker = node("input", null, { type: "file", multiple: true, accept: "image/jpeg,image/png,image/webp" });
      const drop = node("label", "Arraste imagens para cá ou selecione os arquivos. As fotos ficam no portal interno.");
      drop.style.cssText = "display:grid;gap:12px;padding:24px;border:2px dashed #309461;border-radius:8px";
      drop.append(picker);
      imagesPanel.prepend(drop);
      async function attach(files) {
        if (sending || preparing || savedRecord) return;
        preparing = true;
        try {
          for (const file of Array.from(files)) {
            if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 12*1024*1024) throw Error("Selecione uma imagem JPEG, PNG ou WebP de até 12 MB.");
            const image = await createImageBitmap(file);
            const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
            const canvas = node("canvas", null, {width: Math.max(1,Math.round(image.width*scale)), height: Math.max(1,Math.round(image.height*scale))});
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "white";
            ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.drawImage(image,0,0,canvas.width,canvas.height);
            image.close();
            const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",0.85));
            if (!blob || blob.size > 3*1024*1024) throw Error("Não foi possível preparar a imagem. Escolha uma foto menor.");
            const url = URL.createObjectURL(blob);
            const frame = portalPhoto(url,file.name);
            const item = {blob,url};
            pendingPhotos.push(item);
            frame.append(control("Remover anexo", () => {
              if (sending) return;
              pendingPhotos.splice(pendingPhotos.indexOf(item),1);
              URL.revokeObjectURL(url);
              frame.remove();
            }));
          }
        } catch (error) { note.textContent = error.message; }
        finally { preparing = false; picker.value = ""; }
      }
      picker.onchange = () => attach(picker.files);
      drop.ondragover = event => event.preventDefault();
      drop.ondrop = event => { event.preventDefault(); void attach(event.dataTransfer.files); };
    }
    const video = https(product.midia?.video?.url);
    if (video) panels[1].panel.append(node("a", "Abrir vídeo do produto", { href: video, target: "_blank", rel: "noopener noreferrer" }));
    if (can("estoque.ver")) {
      const stock = grid();
      panels[2].panel.append(stock);
      for (const [key, name] of [["minimo","Mínimo"],["maximo","Máximo"],["crossDocking","Cross-docking (dias)"],["localizacao","Localização"]]) {
        add(stock, "estoque."+key, name, {value: product.estoque?.[key] ?? (key === "crossDocking" ? product.estoque?.crossdocking : ""), type:key === "localizacao" ? "text" : "number"});
      }
    } else panels[2].panel.append(node("p","Seu perfil não tem acesso ao estoque."));

    if (editable && can("estoque.ver")) {
      const supplierPanel = panels[3].panel;
      const search = node("input",null,{placeholder:"Nome ou documento"});
      const choices = node("select");
      const code = node("input",null,{maxLength:100});
      const cost = node("input",null,{type:"number",min:"0",step:"any"});
      const purchase = node("input",null,{type:"number",min:"0",step:"any"});
      const message = node("p","",{role:"status"});
      const rows = node("ul");
      function labelled(text,input) { const l=node("label",text); l.append(input); return l; }
      const group = grid();
      const lookup = control("Pesquisar fornecedores", async () => {
        choices.replaceChildren();
        try {
          const { data } = await request("consulta/fornecedores?" + new URLSearchParams({pesquisa:search.value.trim(),limite:"50"}));
          for (const row of data) choices.add(new Option(row.nome,String(row.id)));
          message.textContent = data.length ? "" : "Nenhum fornecedor encontrado.";
        } catch (error) { message.textContent = error.message; }
      });
      group.append(labelled("Buscar fornecedor",search),lookup,labelled("Fornecedor",choices),labelled("Código no fornecedor",code),
        labelled("Preço de custo",cost),labelled("Preço de compra",purchase));
      supplierPanel.append(group,control("Adicionar fornecedor ao cadastro", () => {
        if (sending || savedRecord) return;
        if (!choices.value || supplierQueue.some(row => row.id === choices.value)) {message.textContent="Selecione um fornecedor que ainda não foi adicionado.";return;}
        if (!cost.reportValidity() || !purchase.reportValidity()) return;
        const item = {id:choices.value,codigo:code.value.trim()};
        if (cost.value) item.precoCusto=Number(cost.value);
        if (purchase.value) item.precoCompra=Number(purchase.value);
        supplierQueue.push(item);
        const row=node("li",choices.selectedOptions[0].textContent);
        row.append(control("Remover",()=>{if (!sending && supplierQueue.includes(item)) {supplierQueue.splice(supplierQueue.indexOf(item),1);row.remove();}}));
        rows.append(row);
        cost.value=purchase.value=code.value="";
        message.textContent="Fornecedor incluído para gravação ao salvar o produto.";
      }),rows,message);
    } else if (!can("estoque.ver")) panels[3].panel.append(node("p","Seu perfil não tem acesso aos fornecedores."));
    const tax = product.tributacao ?? {};
    const taxPanel = panels[4].panel;
    const groups = [
      ["Dados da nota fiscal","origem ncm cest spedTipoItem percentualTributos grupoProduto nFCI codigoListaServicos codigoItem"],
      ["ICMS","valorBaseStRetencao valorStRetencao valorICMSSubstituto"],
      ["IPI","codigoExcecaoTipi classeEnquadramentoIpi valorIpiFixo codigoSeloIpi"],
      ["PIS / COFINS","valorPisFixo valorCofinsFixo"],
      ["Combustíveis","codigoANP descricaoANP percentualGLP percentualGasNacional percentualGasImportado valorPartida"],
      ["Dados adicionais","dadosAdicionais"]
    ];
    for (const [title, keys] of groups) {
      const section = node("details",null,{open:true});
      const group = grid();
      section.append(node("summary",title),group);
      taxPanel.append(section);
      for (const key of keys.split(" ")) {
        const options = key === "origem" ? [["","Selecione"], ...["Nacional","Estrangeira · importação direta","Estrangeira · mercado interno","Nacional · conteúdo importado acima de 40% até 70%","Nacional · processos produtivos básicos","Nacional · conteúdo importado até 40%","Estrangeira · importação direta sem similar","Estrangeira · mercado interno sem similar","Nacional · conteúdo importado acima de 70%"].map((v,i)=>[String(i),i+" · "+v])] : undefined;
        const type = /^(valor|percentual)/.test(key) || key==="grupoProduto" ? "number" : key==="dadosAdicionais" ? "textarea" : "text";
        add(group,"tributacao."+key,taxLabels[key]+(key==="grupoProduto"?" (ID)":""),{value:key==="grupoProduto"?tax[key]?.id:tax[key],type,options});
      }
    }
    const extraTax = Object.entries(tax).filter(([key])=>!groups.some(([,keys])=>keys.split(" ").includes(key)));
    if (extraTax.length) facts(taxPanel,extraTax.map(([key,v])=>[taxLabels[key]||fieldLabel(key),formatValue(v)]));

    side.append(node("h5", "Dados do cadastro"));
    facts(side, [["Situação", statusLabels[product.situacao] ?? (creating ? "Novo cadastro" : "—")],
      ["ID no ERP", product.id], ["Categoria", product.categoria?.descricao || product.categoria?.id || null]]);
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
      if (!stock) return balances.append(node("p", "Nenhum saldo retornado pelo ERP."));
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
    note.textContent = "Consultando produto no ERP…";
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
    if (preparing) { note.textContent = "Aguarde o preparo das imagens."; return; }
    const body = changes();
    if (!Object.keys(body).length && !pendingPhotos.length && !supplierQueue.length) {
      note.textContent = "Nenhuma alteração para salvar.";
      return;
    }
    sending = save.disabled = back.disabled = cancel.disabled = true;
    note.textContent = "Salvando produto no ERP…";
    const bodyFields = [...fields.values()].map(({ input }) => input).filter(input => !input.disabled);
    bodyFields.forEach(input => { input.disabled = true; });
    try {
      const result = savedRecord || (!Object.keys(body).length ? { id } : await request(creating ? "produtos" : "produtos/" + id, { method: creating ? "POST" : "PATCH", body }));
      savedRecord = result;
      const productId = id || result.id;
      while (supplierQueue.length) {
        if (!productId) throw Error("Produto salvo sem ID no retorno. Reabra o cadastro para vincular fornecedores.");
        const item = supplierQueue[0];
        await request("catalogo/produtos/"+productId+"/fornecedor/"+item.id+(creating?"/inclusao":"/edicao"),{method:"PUT",body:item});
        supplierQueue.shift();
      }
      while (pendingPhotos.length) {
        if (!productId) throw Error("Produto salvo sem ID de retorno. Reabra o cadastro para anexar as fotos.");
        const response = await fetch(photoRoute(productId) + (creating ? "/inclusao" : "/edicao"), { method: "POST", headers: { "Content-Type": "image/jpeg", "X-Portal": "1" }, body: pendingPhotos[0].blob });
        if (!response.ok) throw Error("Cadastro salvo. A foto ficou pendente. Clique em Salvar produto para reenviar.");
        URL.revokeObjectURL(pendingPhotos.shift().url);
      }
      if (sheet.isConnected) close(result.warning || "Produto salvo no ERP.", id || result.id);
    } catch (error) {
      note.textContent = error.message;
      note.scrollIntoView({ block: "nearest" });
    } finally {
      sending = save.disabled = back.disabled = cancel.disabled = false;
      bodyFields.forEach(input => { input.disabled = Boolean(savedRecord); });
    }
  };
  void load();
  return leave;
}


