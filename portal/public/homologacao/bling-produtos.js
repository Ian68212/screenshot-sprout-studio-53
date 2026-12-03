import { showProductSheet } from "./bling-produto-ficha.js?v=erp-interno-20261202";

const endpoint = "catalogo/produtos";
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const states = { A: "Ativo", I: "Inativo", E: "Excluído" };
const formats = { E: "Composição", V: "Com variações" };
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function element(tag, text, props = {}) {
  const result = Object.assign(document.createElement(tag), props);
  if (text != null) result.textContent = text;
  return result;
}
function button(text, handler, attributes = {}) {
  const control = element("button", text, { type: "button", onclick: handler });
  for (const [key, value] of Object.entries(attributes)) control.setAttribute(key, value);
  return control;
}
function icon(control, name, glyph) {
  control.classList.add("ge-products-icon-button");
  control.title = name;
  control.setAttribute("aria-label", name);
  const mark = element("span", glyph, { className: "ge-products-icon" });
  mark.setAttribute("aria-hidden", "true");
  control.replaceChildren(mark);
  return control;
}
function select(options) {
  const control = element("select");
  for (const [value, label] of options) control.add(new Option(label, value));
  return control;
}
function label(name, control) {
  const result = element("label", name);
  result.append(control);
  return result;
}
function numericText(format, value) {
  return typeof value === "number" ? format.format(value) : "—";
}
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(text) && typeof value !== "number") text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function mountProducts(root, { request, can, dialog, createSale }) {
  const title = element("header", null, { className: "ge-nfe-top ge-products-top" });
  const stores = select([["", "Todas as lojas"]]);
  stores.setAttribute("aria-label", "Loja");
  title.append(element("h4", "Produtos"), stores);
  if (can("cadastros.criar")) title.append(button("+ Incluir cadastro", () => open(),
    { class: "ge-nfe-primary ge-products-include" }));

  const form = element("form", null, { className: "ge-nfe-filters ge-products-filters" });
  const search = element("input", null, { type: "search", maxLength: 120, placeholder: "Pesquisar por código, descrição ou GTIN" });
  search.setAttribute("aria-label", "Pesquisar por código, descrição ou GTIN");
  const searchBox = element("div", null, { className: "ge-nfe-search" });
  searchBox.append(search, icon(element("button", null, { type: "submit" }), "Buscar", "⌕"));
  const filters = element("details", null, { className: "ge-nfe-advanced" });
  const criteria = select([["1", "Últimos incluídos"], ["2", "Ativos"], ["3", "Inativos"], ["4", "Excluídos"], ["5", "Todos"]]);
  const type = select([["T", "Todos"], ["P", "Produtos"], ["S", "Serviços"], ["E", "Composições"], ["PS", "Produtos simples"], ["C", "Com variações"], ["V", "Variações"]]);
  const start = element("input", null, { type: "date" });
  const end = element("input", null, { type: "date" });
  const filterFields = element("div", null, { className: "ge-products-filter-fields" });
  const balance = select([["", "Todos"], ["positivo", "Positivo"], ["zero", "Zerado"], ["negativo", "Negativo"]]);
  const images = select([["", "Todas"], ["sim", "Com imagem"], ["nao", "Sem imagem"]]);
  const lot = element("input", null, { type: "search", maxLength: 100, placeholder: "Código do lote" });
  const tags = select([["", "Todos"], ["-", "Sem Tag"]]);
  const categoryFilter = select([["", "Todas"]]);
  const classification = select([["", "Todas"], ["00", "Mercadoria para Revenda"], ["01", "Matéria-Prima"],
    ["02", "Embalagem"], ["03", "Produto em Processo"], ["04", "Produto Acabado"], ["05", "Subproduto"],
    ["06", "Produto Intermediário"], ["07", "Material de Uso e Consumo"], ["08", "Ativo Imobilizado"],
    ["09", "Serviços"], ["10", "Outros insumos"], ["99", "Outras"]]);
  const hasNcm = select([["", "Selecione uma opção"], ["sem", "Sem NCM"], ["com", "Com NCM"]]);
  const ncm = element("input", null, { type: "search", maxLength: 8, placeholder: "Código NCM", inputMode: "numeric" });
  hasNcm.onchange = () => {
    ncm.hidden = hasNcm.value !== "com";
    if (ncm.hidden) ncm.value = "";
  };
  ncm.setAttribute("aria-label", "Código NCM");
  ncm.hidden = true;
  ncm.oninput = () => { ncm.value = ncm.value.replace(/\D/g, ""); };
  filterFields.append(label("Situação", criteria));
  if (can("estoque.ver")) filterFields.append(label("Estoque", balance));
  filterFields.append(label("Imagens", images));
  if (can("estoque.ver")) filterFields.append(label("Lote", lot));
  filterFields.append(label("Tags do portal", tags), label("Categoria", categoryFilter), label("NCM", hasNcm), ncm, label("Classificação", classification), label("Tipo", type), label("Incluído de", start),
    label("Incluído até", end), element("button", "Aplicar filtros", { type: "submit" }));
  filters.append(icon(element("summary"), "Filtros", "▼"), filterFields);
  const chips = element("div", null, { className: "ge-products-chips" });
  const filterLabel = element("span");
  chips.append(filterLabel, button("Limpar", () => {
    stores.value = search.value = start.value = end.value = "";
    criteria.value = "1";
    type.value = "T";
    tags.value = classification.value = hasNcm.value = "";
    ncm.hidden = true;
    lot.value = balance.value = images.value = categoryFilter.value = ncm.value = "";
    apply();
  }));
  const period = icon(button("", () => { filters.open = true; start.focus(); }), "Período de inclusão", "▦");
  form.append(searchBox, period, chips);
  form.id = "ge-product-search";
  filterFields.querySelector("button").setAttribute("form", form.id);
  filters.firstChild.textContent = "Filtrar";
  filters.open = true;

  const notice = element("div", null, { className: "ge-products-notice" });
  const noticeTitle = element("strong", "Aviso de atualização de estoque por NF-e");
  const noticeCopy = element("div");
  noticeCopy.append(noticeTitle, element("p", "Os produtos recebidos são atualizados pelos registros de entrada do ERP."));
  const noticeIcon = element("span", "i", { className: "ge-products-notice-mark" });
  noticeIcon.setAttribute("aria-hidden", "true");
  notice.append(noticeIcon, noticeCopy,
    icon(button("", () => { notice.hidden = true; search.focus(); }), "Fechar aviso", "×"));

  const grid = element("div", null, { className: "ge-nfe-grid ge-products-grid" });
  const listing = element("div", null, { className: "ge-products-list" });
  const scrolling = element("div", null, { className: "ge-nfe-scroll" });
  const side = element("aside", null, { className: "ge-nfe-sidebar" });
  const table = element("table", null, { className: "ge-data-table ge-products-table" });
  const tableHead = table.createTHead().insertRow();
  const selectAll = element("input", null, { type: "checkbox" });
  selectAll.setAttribute("aria-label", "Selecionar produtos desta página");
  tableHead.append(element("th"));
  for (const text of ["Imagem", "Descrição", "Código", "Unidade", "Preço", "Estoque", "NCM", "Marca", "Estoque mínimo", "Estoque máximo", "Preço de custo", ""]) {
    tableHead.append(element("th", text, { scope: "col" }));
  }
  const body = table.createTBody();
  const status = element("p", null, { className: "ge-products-status" });
  status.setAttribute("role", "status");
  const saved = element("p", null, { className: "ge-product-saved", role: "status", hidden: true });
  const refresh = icon(button("", () => load(true)), "Atualizar produtos", "↻");
  const info = element("div", null, { className: "ge-nfe-toolbar" });
  const expanded = icon(button("", () => setDensity(false), { "aria-pressed": "true" }), "Visualização padrão", "▤");
  const compact = icon(button("", () => setDensity(true), { "aria-pressed": "false" }), "Visualização compacta", "☰");
  const display = element("div", null, { className: "ge-products-density" });
  display.append(expanded, compact);
  info.append(selectAll, refresh, status, saved, display);
  const previous = button("Anterior", () => { page--; load(); });
  const next = button("Próxima", () => { page++; load(); });
  const pageLabel = element("span");
  const pages = element("div", null, { className: "ge-nfe-pagination" });
  pages.append(previous, pageLabel, next);
  scrolling.append(table);
  listing.append(info, scrolling, pages);
  listing.prepend(form, notice);
  const layout = element("style");
  layout.textContent = `
    #ge-live .ge-products {display:flex;flex-direction:column;min-width:0;overflow:auto}
    #ge-live .ge-products-grid {display:grid;grid-template-columns:clamp(145px,14%,200px) minmax(0,1fr) clamp(155px,15%,216px);grid-template-rows:minmax(0,1fr);align-items:stretch;gap:10px;min-height:0;flex:1}
    #ge-live .ge-products-left {grid-area:1/1;position:static;min-width:0;overflow:auto;background:white;border:1px solid #dce5ee;border-radius:6px;padding:8px}
    #ge-live .ge-products-left > summary {cursor:pointer;color:#25844e;font-weight:600;list-style:none;width:auto;height:auto}
    #ge-live .ge-products-left[open] > .ge-products-filter-fields {position:static;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;width:auto;min-width:0;border:0;box-shadow:none;padding:8px 0;margin:0}
    #ge-live .ge-products-filter-fields label {display:grid;gap:3px;min-width:0;font-size:12px}
    #ge-live .ge-products-filter-fields :is(input,select,button) {width:100%;min-width:0;max-width:100%;box-sizing:border-box}
    #ge-live .ge-products-list {grid-area:1/2;min-width:0;min-height:0}
    #ge-live .ge-products-grid > .ge-nfe-sidebar {grid-area:1/3;min-width:0;max-height:100%;align-self:start;box-sizing:border-box}
    #ge-live .ge-products-grid .ge-nfe-more button {display:block;width:100%;white-space:normal;text-align:left}
    #ge-live .ge-products-list .ge-nfe-scroll {min-width:0;overflow:auto}
    @container ge-workspace (width >= 700px) {
      #ge-live .ge-products-list .ge-products-table {min-width:920px;width:100%;table-layout:auto}
      #ge-live .ge-products-table th:nth-child(n) {width:auto;white-space:normal}
      #ge-live .ge-products-table td:nth-child(3) {min-width:155px}
      #ge-live .ge-products-table td {overflow-wrap:normal}
    }
    @container ge-workspace (width < 700px) {
      #ge-live .ge-products-grid {display:flex;flex-direction:column;flex:none}
      #ge-live .ge-products-grid > * {width:100%;box-sizing:border-box}
      #ge-live .ge-products-left[open] > .ge-products-filter-fields {grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr))}
      #ge-live .ge-products-list .ge-nfe-scroll {flex:none;max-height:58dvh}
    }
  `;
  filters.classList.add("ge-products-left");
  grid.append(filters, listing, side);
  root.replaceChildren(layout, title, grid);

  const actions = element("div", null, { className: "ge-nfe-actions" });
  const selected = new Map();
  const bag = new Map();
  const bagButton = button("Sacola (0)", reviewBag);
  if (can("vendas.criar") && createSale) info.append(bagButton);
  function updateBag() {
    const amount = [...bag.values()].reduce((sum, item) => sum + item.quantidade, 0);
    bagButton.textContent = "Sacola (" + amount + ")";
    bagButton.disabled = !bag.size;
  }
  function addToBag(row) {
    const item = bag.get(row.id);
    if (item) item.quantidade++;
    else {
      if (bag.size >= 50) { status.textContent = "O pedido comporta até 50 produtos diferentes."; return; }
      bag.set(row.id, { id: row.id, nome: row.nome, preco: row.preco, unidade: row.unidade, quantidade: 1 });
    }
    updateBag();
    status.textContent = row.nome + " adicionado à sacola.";
  }
  function reviewBag() {
    const modal = dialog("Sacola de venda");
    const render = () => {
      modal.body.replaceChildren();
      for (const item of bag.values()) {
        const line = element("div");
        line.append(element("span", item.nome + " · " + item.quantidade + " un. "),
          button("Remover", () => { bag.delete(item.id); updateBag(); render(); }));
        modal.body.append(line);
      }
      const proceed = button("Gerar pedido de venda", () => {
        modal.dialog.close();
        createSale([...bag.values()].map(item => ({ ...item })), () => { bag.clear(); updateBag(); });
      });
      proceed.disabled = !bag.size;
      modal.body.append(proceed);
    };
    render();
  }
  updateBag();
  const exportSelected = button("Exportar selecionados (CSV)", () => exportCsv([...selected.values()]));
  const printSelected = button("Imprimir etiquetas selecionadas", () => printLabels([...selected.values()]));
  const categorySelected = button("Incluir categoria para selecionados", () => changeCategory([...selected.values()]));
  if (can("cadastros.editar")) actions.append(categorySelected);
  actions.append(printSelected);
  const more = element("details", null, { className: "ge-nfe-more" });
  const exportFiltered = button("Exportar dados para planilha", () => exportCatalog(false));
  more.open = true;
  const exportStructure = button("Exportar dados de estrutura para planilha", () => exportCatalog(true));
  const exportLinks = button("Exportar planilha de produtos selecionados para vínculo multiloja", exportStoreLinks);
  more.append(element("summary", "Mais ações"), element("h5", "Planilhas"), exportFiltered, exportStructure, exportLinks, exportSelected);
  const tagSelected = button("Incluir tags para selecionados", () => editTags(false));
  const removeTag = button("Remover tag dos selecionados", () => editTags(true));
  function editTags(remove) {
    const ids = [...selected.keys()];
    const modal = dialog(remove ? "Remover tag do portal" : "Incluir tag do portal");
    const field = remove ? select(Array.from(tags.options).filter(option => option.value.startsWith("+"))
      .map(option => [option.text, option.text])) : element("input", null, { required: true, maxLength: 64 });
    const save = element("button", "Aplicar aos selecionados", { type: "submit" });
    const form = element("form");
    form.append(label("Nome da tag", field), save);
    modal.body.append(form);
    form.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        await request(endpoint + "/tags", { method: "POST", body: { ids, tag: field.value.trim(), acao: remove ? "remover" : "incluir" } });
        modal.dialog.close();
        await loadTags();
        apply();
      } catch (error) { modal.note.textContent = error.message; }
      finally { save.disabled = false; }
    };
  }
  if (can("cadastros.editar")) more.append(element("h5", "Edição"), tagSelected, removeTag);
  async function loadTags() {
    const { data } = await request(endpoint + "/tags");
    const previous = tags.value;
    tags.replaceChildren(new Option("Todos", ""), new Option("Sem Tag", "-"));
    for (const tag of data) tags.add(new Option(tag, "+" + tag));
    tags.value = Array.from(tags.options).some(option => option.value === previous) ? previous : "";
    updateControls();
  }
  loadTags().catch(error => { tags.title = error.message; });
  const quantity = element("strong", "—");
  const selection = element("small");
  side.append(actions, more, element("h5", "Informações"), element("span", "Quantidade de produtos"), quantity, selection);

  let disposed = false;
  let sheet;
  let leaveSheet;
  let restoreFocus;
  let rows = [];
  let page = 1;
  let loading = false;
  let totalPages = 1;
  let revision = 0;
  let params;
  let size = 20;
  const resize = new ResizeObserver(resizePage);
  resize.observe(scrolling);

  function showList(message, id) {
    if (!sheet || disposed) return;
    sheet.remove();
    sheet = null;
    leaveSheet = null;
    root.hidden = false;
    if (restoreFocus?.isConnected && root.contains(restoreFocus)) restoreFocus.focus({ preventScroll: true });
    else search.focus({ preventScroll: true });
    if (!message) return;
    saved.textContent = message;
    saved.hidden = false;
    if (id) selected.delete(id);
    load(true);
  }

  function open(product) {
    if (sheet || disposed) return;
    restoreFocus = document.activeElement;
    sheet = element("section", null, { className: "ge-product-sheet" });
    sheet.setAttribute("aria-label", "Ficha do produto");
    root.hidden = true;
    root.after(sheet);
    leaveSheet = showProductSheet(sheet, { id: product?.id, initial: product?.ficha,
      balance: product?.saldos, request, can, close: showList });
  }

  function setDensity(useCompact) {
    table.classList.toggle("ge-products-compact", useCompact);
    expanded.setAttribute("aria-pressed", String(!useCompact));
    compact.setAttribute("aria-pressed", String(useCompact));
    resizePage();
  }

  function fittingSize() {
    if (root.clientWidth < 700) return 8;
    const rowHeight = Number.parseFloat(getComputedStyle(table).getPropertyValue("--product-row-height")) || 55;
    if (scrolling.clientHeight < rowHeight * 3) return 8;
    const headHeight = Math.max(32, table.tHead.offsetHeight);
    return Math.max(1, Math.min(20, Math.floor((scrolling.clientHeight - headHeight - 6) / (rowHeight + 5))));
  }
  function resizePage() {
    if (disposed || !params || !scrolling.clientWidth) return;
    const amount = fittingSize();
    if (size === amount) return;
    page = Math.floor((page - 1) * size / amount) + 1;
    size = amount;
    load();
  }

  function updateControls() {
    const marked = rows.filter(row => selected.has(row.id)).length;
    selectAll.checked = marked > 0 && marked === rows.length;
    selectAll.indeterminate = marked > 0 && marked < rows.length;
    selectAll.disabled = loading || !rows.length;
    exportSelected.disabled = printSelected.disabled = !selected.size;
    exportLinks.disabled = !selected.size || selected.size > 200;
    tagSelected.disabled = loading || !selected.size || selected.size > 200;
    removeTag.disabled = tagSelected.disabled || tags.options.length <= 2;
    categorySelected.disabled = loading || !selected.size || selected.size > 25 || [...selected.values()].some(row => row.situacao === "E");
    selection.textContent = selected.size ? selected.size + " selecionado(s)" : "";
    previous.disabled = loading || page <= 1;
    next.disabled = loading || page >= totalPages;
    refresh.disabled = loading;
    pageLabel.textContent = "Página " + page + " de " + totalPages;
  }

  async function exportCatalog(structures) {
    const query = new URLSearchParams(params);
    query.set("limite", "20");
    if (structures) query.set("tipo", "E");
    const products = new Map();
    exportStructure.disabled = exportFiltered.disabled = true;
    try {
      for (let number = 1; ; number++) {
        query.set("pagina", String(number));
        const result = await request(endpoint + "?" + query);
        if (disposed) return;
        for (const product of result.data) products.set(product.id, product);
        if (number >= result.paginas) {
          if (result.completo === false) throw new Error("A consulta retornou um catálogo parcial. Refine os filtros para exportar.");
          break;
        }
      }
      if (structures) {
        const lines = [["ID composição", "Código composição", "Descrição", "ID componente", "Quantidade"]];
        for (const row of products.values()) {
          if (disposed) return;
          const { data } = await request(endpoint + "/" + row.id + "/ficha");
          const components = data.estrutura?.componentes;
          if (!Array.isArray(components)) throw new Error("Estrutura indisponível para " + row.nome + ".");
          for (const component of components) lines.push([row.id, row.codigo, row.nome, component.produto?.id, component.quantidade]);
        }
        downloadCsv(lines, "estruturas-produtos.csv");
      } else exportCsv([...products.values()], "catalogo-produtos.csv");
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exportStructure.disabled = exportFiltered.disabled = false;
    }
  }

  function exportCsv(products, filename = "produtos-selecionados.csv") {
    const lines = [["Descrição", "Código", "GTIN", "Unidade", "Preço (R$)", "Estoque físico"],
      ...products.map(row => [row.nome, row.codigo, row.gtin, row.unidade, row.preco, row.estoque])];
    downloadCsv(lines, filename);
  }

  function downloadCsv(lines, filename) {
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.map(line => line.map(csvCell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    element("a", "", { href: url, download: filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function printLabels(products) {
    const page = window.open("", "_blank");
    if (!page) { status.textContent = "Permita a abertura da aba de impressão."; return; }
    page.opener = null;
    const doc = page.document;
    doc.title = "Etiquetas de produtos";
    const css = doc.createElement("style");
    css.textContent = "body{font:14px Arial,sans-serif}.labels{display:grid;grid-template-columns:repeat(auto-fit,minmax(55mm,1fr));gap:4mm}.labels article{border:1px solid #aaa;padding:3mm;break-inside:avoid}p{margin:4px 0}@media print{button{display:none}}";
    doc.head.append(css);
    const sheet = doc.createElement("section");
    sheet.className = "labels";
    const print = doc.createElement("button");
    print.textContent = "Imprimir etiquetas";
    print.onclick = () => page.print();
    doc.body.append(print, sheet);
    for (const product of products) {
      const item = doc.createElement("article");
      const name = doc.createElement("strong");
      name.textContent = product.nome;
      const code = doc.createElement("p");
      code.textContent = [product.codigo, product.gtin].filter(Boolean).join(" · ");
      item.append(name, code);
      sheet.append(item);
    }
  }

  function editPrice(product) {
    const modal = dialog("Editar preço · " + product.nome);
    const form = element("form");
    const price = element("input", null, { type: "number", min: "0", max: "999999999", step: "0.01", required: true,
      value: product.preco ?? "" });
    const save = element("button", "Salvar preço", { type: "submit" });
    form.append(label("Preço (R$)", price), save);
    modal.body.append(form);
    form.onsubmit = async event => {
      event.preventDefault();
      if (!confirm("Atualizar o preço deste produto no ERP?")) return;
      save.disabled = true;
      try {
        await request("produtos/" + product.id, { method: "PATCH", body: { preco: Number(price.value) } });
        modal.dialog.close();
        selected.delete(product.id);
        load(true);
      } catch (error) { modal.note.textContent = error.message; }
      finally { save.disabled = false; }
    };
  }

  async function changeCategory(products) {
    if (!products.length || products.length > 25) return;
    const modal = dialog("Incluir categoria para selecionados");
    modal.note.textContent = "Consultando categorias…";
    try {
      const all = [];
      for (let page = 1; page <= 10; page++) {
        const result = await request("consulta/categoriasProdutos?pagina=" + page + "&limite=100");
        if (!modal.dialog.open) return;
        all.push(...result.data);
        if (!result.hasMore) break;
      }
      const category = select([["", "Selecione a categoria"], ...all.map(row => [row.id, row.descricao])]);
      const apply = button("Salvar categoria", async () => {
        if (!category.value || !confirm("Alterar a categoria de " + products.length + " produto(s) no ERP?")) return;
        apply.disabled = modal.close.disabled = true;
        const failed = [];
        let finished = 0;
        for (const row of products) {
          try {
            await request("produtos/" + row.id, { method: "PATCH", body: { categoria: { id: Number(category.value) } } });
            selected.delete(row.id);
          } catch { failed.push(row.nome); }
          modal.note.textContent = ++finished + " / " + products.length + " processados.";
        }
        apply.remove();
        modal.close.disabled = false;
        modal.note.textContent = (products.length - failed.length) + " produto(s) atualizado(s)." +
          (failed.length ? " Confira no ERP: " + failed.join(", ") + "." : "");
        load(true);
      });
      modal.dialog.addEventListener("cancel", event => { if (modal.close.disabled) event.preventDefault(); });
      modal.note.textContent = all.length ? "A categoria escolhida será aplicada aos produtos selecionados." : "Nenhuma categoria disponível.";
      modal.body.append(label("Categoria de produto", category), apply);
      apply.disabled = !all.length;
    } catch (error) { modal.note.textContent = error.message; }
  }

  function storeSelector() {
    return select([["", "Selecione uma loja"], ...Array.from(stores.options).filter(option => option.value)
      .map(option => [option.value, option.text])]);
  }

  function exportStoreLinks() {
    const products = [...selected.values()];
    const modal = dialog("Exportar vínculos multiloja");
    const shop = storeSelector();
    shop.value = stores.value;
    const save = button("Exportar CSV", async () => {
      if (!shop.value) { modal.note.textContent = "Selecione a loja para exportar."; return; }
      save.disabled = shop.disabled = true;
      const lines = [["ID do produto", "ID na loja", "Nome", "Código", "Preço", "Preço promocional",
        "ID do fornecedor", "ID da marca", "Categoria Facebook", "Nome da loja"]];
      try {
        for (const row of products) {
          if (!modal.dialog.open || disposed) return;
          modal.note.textContent = "Consultando " + lines.length + " de " + products.length + " produtos…";
          const { data } = await request(endpoint + "/" + row.id + "/lojas");
          const matches = data.filter(link => link.loja === shop.value);
          for (const link of matches.length ? matches : [null]) {
            lines.push([row.id, link?.codigo, row.nome, row.codigo, link?.preco ?? row.preco,
              link?.precoPromocional, link?.fornecedor ?? 0, link?.marca ?? 0, "", shop.selectedOptions[0].text]);
          }
        }
        if (modal.dialog.open) { downloadCsv(lines, "vinculos-multiloja.csv"); modal.dialog.close(); }
      } catch (error) { modal.note.textContent = error.message; }
      finally { save.disabled = shop.disabled = false; }
    });
    modal.body.append(label("Loja", shop), save);
  }

  function linkEditor(modal, row, links) {
    const form = element("form");
    const shop = storeSelector();
    const code = element("input", null, { required: true, maxLength: 100 });
    const priceField = () => element("input", null, { type: "number", min: "0", max: "999999999", step: "any", required: true });
    const price = priceField();
    const promo = priceField();
    const save = element("button", "Salvar vínculo", { type: "submit" });
    const refresh = () => {
      const matches = links.filter(link => link.loja === shop.value);
      const link = matches[0];
      code.value = link?.codigo ?? "";
      price.value = link?.preco ?? row.preco ?? 0;
      promo.value = link?.precoPromocional ?? 0;
      save.disabled = !shop.value || matches.length > 1;
      if (matches.length > 1) modal.note.textContent = "Há vários anúncios nesta loja para o mesmo produto.";
    };
    shop.onchange = refresh;
    shop.value = stores.value || (links.length === 1 ? links[0].loja : "");
    refresh();
    form.append(label("Loja", shop), label("ID na loja", code), label("Preço", price),
      label("Preço promocional", promo), save);
    form.onsubmit = async event => {
      event.preventDefault();
      const link = links.find(item => item.loja === shop.value);
      const body = { vinculo: link?.id ?? null, anterior: link || null, codigo: code.value.trim(),
        preco: price.valueAsNumber, precoPromocional: promo.valueAsNumber };
      save.disabled = true;
      try {
        const result = await request(endpoint + "/" + row.id + "/lojas/" + shop.value, { method: "PUT", body });
        modal.body.replaceChildren();
        modal.note.textContent = result.mensagem;
      } catch (error) { modal.note.textContent = error.message; refresh(); }
    };
    modal.body.append(form);
  }

  async function showLinks(row) {
    const modal = dialog("Vínculos com lojas · " + row.nome);
    modal.note.textContent = "Consultando vínculos…";
    try {
      const { data } = await request(endpoint + "/" + row.id + "/lojas");
      if (!modal.dialog.open) return;
      const names = new Map(Array.from(stores.options, option => [option.value, option.text]));
      modal.note.textContent = data.length ? "" : "Nenhum vínculo encontrado para este produto.";
      for (const link of data) {
        modal.body.append(element("p", [names.get(link.loja) || "Loja " + link.loja,
          link.codigo, numericText(reais, link.preco)].filter(Boolean).join(" · ")));
      }
      if (can("cadastros.editar") && row.situacao !== "E") linkEditor(modal, row, data);
    } catch (error) { modal.note.textContent = error.message; }
  }

  function productActions(product) {
    const modal = dialog(product.nome || "Produto");
    const run = operation => { modal.dialog.close(); operation(); };
    modal.body.append(button("Abrir cadastro", () => run(() => open(product))));
    if (can("cadastros.editar") && product.situacao !== "E") {
      modal.body.append(button("Editar preço", () => run(() => editPrice(product))),
        button("Incluir categoria", () => run(() => changeCategory([product]))));
    }
    modal.body.append(button("Imprimir etiqueta", () => run(() => printLabels([product]))));
  }

  async function openStock(product) {
    const modal = dialog("Estoque · " + product.nome);
    const stock = product.saldos;
    const notes = [
      ["Saldo físico", stock.saldoFisicoTotal],
      ["Saldo disponível", stock.saldoVirtualTotal],
    ];
    const list = element("dl");
    for (const [name, value] of notes) list.append(element("dt", name), element("dd", numericText(decimal, value)));
    modal.body.append(list);
    if (!Array.isArray(stock.depositos) || !stock.depositos.length) return;
    modal.note.textContent = "Consultando depósitos…";
    try {
      const { data } = await request("consulta/depositos?limite=100");
      if (!modal.dialog.open) return;
      const names = new Map(data.map(item => [String(item.id), item.descricao]));
      for (const location of stock.depositos) list.append(
        element("dt", names.get(String(location.id)) || "Depósito " + location.id),
        element("dd", numericText(decimal, location.saldoFisico)));
      modal.note.textContent = "";
    } catch { modal.note.textContent = "O ERP não retornou os nomes dos depósitos."; }
  }

  function unit(cell, row) {
    cell.classList.toggle("ge-product-pending", !row.unidade);
    cell.textContent = row.unidade || (row.detalhesCarregados ? "—" : "…");
    cell.title = row.unidade ? "" : row.detalhesCarregados ? "Unidade não informada no cadastro do ERP" : "Consultando unidade";
  }

  function stockCell(cell, row) {
    cell.replaceChildren();
    cell.classList.toggle("ge-product-pending", row.estoque == null);
    if (typeof row.estoque === "number") {
      cell.append(button(numericText(decimal, row.estoque), () => openStock(row), {
        class: "ge-product-stock", "aria-label": "Ver estoque de " + row.nome, title: "Ver estoque por depósito",
      }));
      return;
    }
    cell.textContent = !can("estoque.ver") || row.estoqueCarregado ? "—" : "…";
    cell.title = can("estoque.ver") ? row.estoqueCarregado ? "O ERP não retornou saldo" : "Consultando saldo" : "Seu perfil não tem acesso ao estoque";
  }

  function photo(cell, product) {
    cell.replaceChildren();
    const sources = [...new Set([product.imagem, ...(product.imagensAlternativas ?? [])].filter(Boolean))];
    if (sources.length) {
      const image = element("img", null, { loading: "lazy", decoding: "async", referrerPolicy: "no-referrer", alt: "" });
      image.onerror = () => {
        const next = sources.shift();
        if (next) image.src = next;
        else photo(cell, {});
      };
      image.src = sources.shift();
      cell.append(image);
    } else {
      const placeholder = element("span", null, { className: "ge-product-placeholder" });
      placeholder.setAttribute("aria-label", "Sem imagem");
      cell.append(placeholder);
    }
  }

  function draw() {
    body.replaceChildren();
    for (const row of rows) {
      const tr = body.insertRow();
      tr.dataset.id = row.id;
      const check = element("input", null, { type: "checkbox", checked: selected.has(row.id) });
      check.setAttribute("aria-label", "Selecionar " + row.nome);
      check.onchange = () => {
        if (check.checked) selected.set(row.id, row);
        else selected.delete(row.id);
        tr.classList.toggle("ge-nfe-selected", check.checked);
        updateControls();
      };
      tr.classList.toggle("ge-nfe-selected", check.checked);
      tr.insertCell().append(check);
      photo(tr.insertCell(), row);
      const description = tr.insertCell();
      description.append(button(row.nome || "Abrir cadastro", () => open(row),
        { class: "ge-product-name", title: row.nome }));
      const context = [states[row.situacao], formats[row.formato] || (row.tipo === "S" || row.tipo === "N" ? "Serviço" : "")].filter(Boolean);
      if (context.length) description.append(element("span", context.join(" · "), { className: "ge-product-state" }));
      const codeCell = tr.insertCell();
      codeCell.dataset.label = "Código";
      codeCell.textContent = row.codigo || "—";
      const unitCell = tr.insertCell();
      unitCell.dataset.label = "Unidade";
      unit(unitCell, row);
      const price = numericText(reais, row.preco);
      const priceCell = tr.insertCell();
      priceCell.dataset.label = "Preço";
      if (can("cadastros.editar") && row.situacao !== "E") priceCell.append(button("✎ " + price, () => editPrice(row), { "aria-label": "Editar preço de " + row.nome }));
      else priceCell.textContent = price;
      const balanceCell = tr.insertCell();
      balanceCell.dataset.label = "Estoque";
      stockCell(balanceCell, row);
      const sheet = row.ficha;
      for (const [name, value] of [
        ["NCM", sheet?.tributacao?.ncm], ["Marca", sheet?.marca],
        ["Estoque mínimo", numericText(decimal, sheet?.estoque?.minimo)],
        ["Estoque máximo", numericText(decimal, sheet?.estoque?.maximo)],
        ["Preço de custo", numericText(reais, sheet?.fornecedor?.precoCusto)],
      ]) {
        const cell = tr.insertCell();
        cell.dataset.label = name;
        cell.textContent = value || "—";
      }
      const shortcuts = tr.insertCell();
      shortcuts.style.whiteSpace = "nowrap";
      const cart = icon(button("", () => showLinks(row)), "Vínculos com lojas de " + row.nome, "");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("fill", "#279758");
      path.setAttribute("d", "M2 3h3l1 3h15l-3 9H8L4 5H2z M9 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4m8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4");
      svg.append(path);
      cart.replaceChildren(svg);
      if (can("estoque.ver") && row.saldos) shortcuts.append(icon(button("", () => openStock(row)), "Estoque por depósito de " + row.nome, "▣"));
      shortcuts.append(cart);
      if (can("vendas.criar") && createSale && row.situacao === "A") {
        const addItem = icon(button("", () => addToBag(row)), "Adicionar à sacola de venda · " + row.nome, "");
        const bagSvg = svg.cloneNode(true);
        bagSvg.firstChild.setAttribute("d", "M7 7V6a5 5 0 0 1 10 0v1h3l1 14H3L4 7zm2 0h6V6a3 3 0 0 0-6 0z");
        addItem.replaceChildren(bagSvg);
        shortcuts.append(addItem);
      }
      shortcuts.append(icon(button("", () => productActions(row)), "Ações de " + row.nome, "⋮"));
    }
    if (!rows.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = tableHead.cells.length;
      cell.textContent = "Nenhum produto encontrado.";
    }
    updateControls();
  }

  async function enrich(current) {
    const ids = rows.filter(row => !row.estoqueCarregado).map(row => row.id);
    const active = () => !disposed && current === revision;
    if (ids.length && can("estoque.ver")) {
      request("consulta/estoques?" + new URLSearchParams({ ids: ids.join(",") })).then(({ data }) => {
        if (!active()) return;
        const stock = new Map(data.map(row => [String(row.produto?.id), row]));
        rows.forEach((row, index) => {
          if (row.estoqueCarregado) return;
          const info = stock.get(row.id);
          row.estoqueCarregado = true;
          if (typeof info?.saldoFisicoTotal === "number" && Number.isFinite(info.saldoFisicoTotal)) {
            row.estoque = info.saldoFisicoTotal;
            row.saldos = info;
          }
          stockCell(body.rows[index].cells[6], row);
        });
      }).catch(() => {
        if (!active()) return;
        rows.forEach((row, index) => {
          if (row.estoqueCarregado) return;
          row.estoqueCarregado = true;
          stockCell(body.rows[index].cells[6], row);
        });
        status.textContent = "Produtos carregados. Estoque indisponível na consulta.";
      });
    }
    const remaining = rows.filter(row => !row.detalhesCarregados).map(row => row.id);
    const batchSize = 3;
    for (let i = 0; i < remaining.length; i += batchSize) {
      if (!active()) return;
      const batch = remaining.slice(i, i + batchSize);
      let data;
      try { ({ data } = await request(endpoint + "/detalhes?" + new URLSearchParams({ ids: batch.join(",") }))); }
      catch { data = {}; }
      if (!active()) return;
      rows.forEach((row, index) => {
        if (!batch.includes(row.id)) return;
        const detail = data[row.id];
        row.detalhesCarregados = true;
        if (detail) {
          row.unidade = detail.unidade || row.unidade;
          row.gtin = detail.gtin || row.gtin;
          if (detail.imagem) {
            row.imagensAlternativas = [...(detail.imagensAlternativas ?? []), row.imagem];
            row.imagem = detail.imagem;
            photo(body.rows[index].cells[1], row);
          }
        }
        const cell = body.rows[index].cells[4];
        unit(cell, row);
        if (!detail && !row.unidade) cell.title = "Detalhe indisponível nesta consulta";
      });
    }
  }

  async function load(force = false) {
    const current = ++revision;
    loading = true;
    updateControls();
    status.textContent = "Consultando produtos…";
    const query = new URLSearchParams(params);
    query.set("pagina", String(page));
    query.set("limite", String(size));
    query.set("fichas", "1");
    if (force) query.set("atualizar", "1");
    const preview = new URLSearchParams(query);
    if (page === 1 && !query.get("pesquisa")) preview.set("previa", "1");
    const active = () => !disposed && current === revision;
    try {
      const result = await request(endpoint + "?" + preview);
      if (!active()) return;
      rows = result.data;
      for (const row of rows) if (selected.has(row.id)) selected.set(row.id, row);
      page = result.pagina;
      totalPages = result.paginas;
      quantity.textContent = result.consultarQuantidade ? "Calculando…" : String(result.quantidade) + (result.completo ? "" : "+");
      quantity.title = result.sincronizadoEm ? "Última sincronização em " + new Date(result.sincronizadoEm).toLocaleString("pt-BR") : "";
      status.textContent = rows.length + " produto(s) nesta página";
      loading = false;
      draw();
      scrolling.scrollTop = 0;
      enrich(current);
      if (result.consultarQuantidade) {
        query.set("somenteTotal", "1");
        request(endpoint + "?" + query).then(count => {
          if (!active()) return;
          quantity.textContent = String(count.quantidade) + (count.completo ? "" : "+");
          totalPages = count.paginas;
          updateControls();
        }).catch(() => { if (active()) quantity.textContent = "Indisponível"; });
      }
    } catch (error) {
      if (!active()) return;
      rows = [];
      loading = false;
      quantity.textContent = "—";
      totalPages = page = 1;
      status.textContent = error.message;
      draw();
    }
  }

  function apply() {
    selected.clear();
    saved.hidden = true;
    page = 1;
    size = fittingSize();
    filterLabel.textContent = "Situação: " + criteria.selectedOptions[0].textContent +
      (start.value || end.value ? " · Período de inclusão" : "");

    params = new URLSearchParams({ tag: tags.value, classificacao: classification.value, presencaNcm: hasNcm.value, lote: lot.value.trim(), estoque: balance.value, imagens: images.value, categoria: categoryFilter.value, ncm: ncm.value, criterio: criteria.value, tipo: type.value, loja: stores.value, de: start.value, ate: end.value, pesquisa: search.value.trim() });
    load();
  }
  form.onsubmit = event => { event.preventDefault(); apply(); };
  stores.onchange = apply;
  selectAll.onchange = () => {
    for (const row of rows) {
      if (selectAll.checked) selected.set(row.id, row);
      else selected.delete(row.id);
    }
    draw();
  };
  (async () => {
    for (let page = 1; ; page++) {
      const result = await request("consulta/categoriasProdutos?pagina=" + page + "&limite=100");
      if (disposed) return;
      for (const row of result.data) categoryFilter.add(new Option(row.descricao, row.id));
      if (!result.hasMore || !result.data.length) break;
    }
  })().catch(() => { categoryFilter.title = "Categorias indisponíveis na consulta."; });
  request(endpoint + "/opcoes").then(({ data }) => {
    if (!disposed) for (const shop of data) stores.add(new Option(shop.nome, shop.id));
  }).catch(() => { stores.title = "Lojas indisponíveis na consulta."; });
  apply();
  return {
    dispose: () => { disposed = true; resize.disconnect(); sheet?.remove(); },
    refresh: () => load(true),
    showList: () => leaveSheet?.(),
  };
}








