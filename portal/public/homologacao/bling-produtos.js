const endpoint = "catalogo/produtos";
const bling = "https://bling.com.br/produtos.php#list";
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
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
function external(name, href = bling) {
  return element("a", name, { href, target: "_blank", rel: "noopener noreferrer" });
}
function numericText(format, value) {
  return typeof value === "number" ? format.format(value) : "—";
}
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(text) && typeof value !== "number") text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function mountProducts(root, { request, can, open, createProduct, dialog }) {
  const title = element("header", null, { className: "ge-nfe-top ge-products-top" });
  const stores = select([["", "Todas as lojas"]]);
  stores.setAttribute("aria-label", "Loja");
  title.append(element("h4", "Produtos"), stores);
  if (can("cadastros.criar")) title.append(button("+ Incluir cadastro", createProduct,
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
  filterFields.append(label("Situação", criteria), label("Tipo", type), label("Incluído de", start),
    label("Incluído até", end), element("button", "Aplicar filtros", { type: "submit" }));
  filters.append(icon(element("summary"), "Filtros", "▼"), filterFields);
  const chips = element("div", null, { className: "ge-products-chips" });
  const filterLabel = element("span");
  chips.append(filterLabel, button("Limpar", () => {
    stores.value = search.value = start.value = end.value = "";
    criteria.value = "1";
    type.value = "T";
    apply();
  }));
  const period = icon(button("", () => { filters.open = true; start.focus(); }), "Período de inclusão", "▦");
  form.append(filters, searchBox, period, chips);

  const notice = element("div", null, { className: "ge-products-notice" });
  const noticeTitle = element("strong", "Aviso de atualização de estoque por NF-e");
  const noticeCopy = element("div");
  noticeCopy.append(noticeTitle, element("p", "Importe o XML de uma nota fiscal de entrada no Bling para registrar a entrada de produtos."));
  const noticeIcon = element("span", "i", { className: "ge-products-notice-mark" });
  noticeIcon.setAttribute("aria-hidden", "true");
  notice.append(noticeIcon, noticeCopy,
    external("Saiba mais", "https://ajuda.bling.com.br/hc/pt-br/articles/360036460513-Como-importar-o-XML-de-nota-de-entrada"),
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
  for (const text of ["Imagem", "Descrição", "Código", "Unidade", "Preço", "Estoque", ""]) {
    tableHead.append(element("th", text, { scope: "col" }));
  }
  const body = table.createTBody();
  const status = element("p", null, { className: "ge-products-status" });
  status.setAttribute("role", "status");
  const refresh = icon(button("", () => load(true)), "Atualizar produtos", "↻");
  const info = element("div", null, { className: "ge-nfe-toolbar" });
  const expanded = icon(button("", () => setDensity(false), { "aria-pressed": "true" }), "Visualização padrão", "▤");
  const compact = icon(button("", () => setDensity(true), { "aria-pressed": "false" }), "Visualização compacta", "☰");
  const display = element("div", null, { className: "ge-products-density" });
  display.append(expanded, compact);
  info.append(selectAll, refresh, status, display);
  const previous = button("Anterior", () => { page--; load(); });
  const next = button("Próxima", () => { page++; load(); });
  const pageLabel = element("span");
  const pages = element("div", null, { className: "ge-nfe-pagination" });
  pages.append(previous, pageLabel, next);
  scrolling.append(table);
  listing.append(info, scrolling, pages);
  grid.append(listing, side);
  root.replaceChildren(title, form, notice, grid);

  const actions = element("div", null, { className: "ge-nfe-actions" });
  const selected = new Map();
  const exportSelected = button("Exportar selecionados (CSV)", () => exportCsv([...selected.values()]));
  const printSelected = button("Imprimir etiquetas selecionadas", () => printLabels([...selected.values()]));
  const categorySelected = button("Incluir categoria para selecionados", () => changeCategory([...selected.values()]));
  const externalActions = ["Exportar produtos multiloja", "Sincronizar estoque do sistema na loja virtual",
    "Sincronizar preços do sistema na loja virtual"];
  for (const name of externalActions) {
    const link = external(name);
    link.setAttribute("aria-label", name + " · abrir Bling em nova aba");
    actions.append(link);
  }
  if (can("cadastros.editar")) actions.append(categorySelected);
  actions.append(printSelected);
  const more = element("details", null, { className: "ge-nfe-more" });
  more.append(element("summary", "Mais ações"), exportSelected);
  const quantity = element("strong", "—");
  const selection = element("small");
  side.append(actions, more, element("h5", "Informações"), element("span", "Quantidade de produtos"), quantity, selection);

  let disposed = false;
  let rows = [];
  let page = 1;
  let loading = false;
  let totalPages = 1;
  let revision = 0;
  let params;

  function setDensity(useCompact) {
    table.classList.toggle("ge-products-compact", useCompact);
    expanded.setAttribute("aria-pressed", String(!useCompact));
    compact.setAttribute("aria-pressed", String(useCompact));
  }

  function updateControls() {
    const marked = rows.filter(row => selected.has(row.id)).length;
    selectAll.checked = marked > 0 && marked === rows.length;
    selectAll.indeterminate = marked > 0 && marked < rows.length;
    selectAll.disabled = loading || !rows.length;
    exportSelected.disabled = printSelected.disabled = !selected.size;
    categorySelected.disabled = loading || !selected.size || selected.size > 25 || [...selected.values()].some(row => row.situacao === "E");
    selection.textContent = selected.size ? selected.size + " selecionado(s)" : "";
    previous.disabled = loading || page <= 1;
    next.disabled = loading || page >= totalPages;
    refresh.disabled = loading;
    pageLabel.textContent = "Página " + page + " de " + totalPages;
  }

  function exportCsv(products) {
    const lines = [["Descrição", "Código", "GTIN", "Unidade", "Preço (R$)", "Estoque físico"],
      ...products.map(row => [row.nome, row.codigo, row.gtin, row.unidade, row.preco, row.estoque])];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.map(line => line.map(csvCell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    element("a", "", { href: url, download: "produtos-selecionados.csv" }).click();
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
      if (!confirm("Atualizar o preço deste produto no Bling?")) return;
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
        if (!category.value || !confirm("Alterar a categoria de " + products.length + " produto(s) no Bling?")) return;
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
          (failed.length ? " Confira no Bling: " + failed.join(", ") + "." : "");
        load(true);
      });
      modal.dialog.addEventListener("cancel", event => { if (modal.close.disabled) event.preventDefault(); });
      modal.note.textContent = all.length ? "A categoria escolhida será aplicada aos produtos selecionados." : "Nenhuma categoria disponível.";
      modal.body.append(label("Categoria de produto", category), apply);
      apply.disabled = !all.length;
    } catch (error) { modal.note.textContent = error.message; }
  }

  function productActions(product) {
    const modal = dialog(product.nome || "Produto");
    const run = operation => { modal.dialog.close(); operation(); };
    modal.body.append(button("Abrir cadastro", () => run(() => open(product.id))));
    if (can("cadastros.editar") && product.situacao !== "E") {
      modal.body.append(button("Editar preço", () => run(() => editPrice(product))),
        button("Incluir categoria", () => run(() => changeCategory([product]))));
    }
    modal.body.append(button("Imprimir etiqueta", () => run(() => printLabels([product]))));
  }

  function photo(cell, product) {
    cell.replaceChildren();
    if (!product.imagem) {
      const placeholder = element("span", null, { className: "ge-product-placeholder" });
      placeholder.setAttribute("aria-label", "Sem imagem");
      cell.append(placeholder);
      return;
    }
    const image = element("img", null, { loading: "lazy", referrerPolicy: "no-referrer", alt: "", src: product.imagem });
    image.onerror = () => photo(cell, { imagem: "" });
    cell.append(image);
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
      tr.insertCell().append(button(row.nome || "Abrir cadastro", () => open(row.id)));
      tr.insertCell().textContent = row.codigo || "—";
      tr.insertCell().textContent = row.unidade || "—";
      const price = numericText(reais, row.preco);
      const priceCell = tr.insertCell();
      if (can("cadastros.editar") && row.situacao !== "E") priceCell.append(button(price, () => editPrice(row), { "aria-label": "Editar preço de " + row.nome }));
      else priceCell.textContent = price;
      tr.insertCell().textContent = numericText(decimal, row.estoque);
      tr.insertCell().append(icon(button("", () => productActions(row)), "Ações de " + row.nome, "⋮"));
    }
    if (!rows.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 8;
      cell.textContent = "Nenhum produto encontrado.";
    }
    updateControls();
  }

  async function enrich(current) {
    const ids = rows.map(row => row.id);
    if (!ids.length) return;
    if (can("estoque.ver")) request("consulta/estoques?" + new URLSearchParams({ ids: ids.join(",") })).then(({ data }) => {
      if (disposed || current !== revision) return;
      const stock = new Map(data.map(row => [String(row.produto?.id), row.saldoFisicoTotal]));
      rows.forEach((row, index) => {
        const value = stock.get(row.id);
        if (typeof value !== "number" || !Number.isFinite(value)) return;
        row.estoque = value;
        body.rows[index].cells[6].textContent = numericText(decimal, value);
      });
    }).catch(() => { if (!disposed && current === revision) status.textContent = "Produtos carregados. Estoque indisponível na consulta."; });
    for (let i = 0; i < ids.length; i += 6) {
      if (disposed || current !== revision) return;
      try {
        const { data } = await request(endpoint + "/detalhes?" + new URLSearchParams({ ids: ids.slice(i, i + 6).join(",") }));
        if (disposed || current !== revision) return;
        rows.forEach((row, index) => {
          const details = data[row.id];
          if (!details) return;
          body.rows[index].cells[4].textContent = details.unidade || row.unidade || "—";
          if (details.imagem && details.imagem !== row.imagem) photo(body.rows[index].cells[1], details);
          row.unidade = details.unidade || row.unidade;
          row.gtin = details.gtin || row.gtin;
          row.imagem = details.imagem || row.imagem;
        });
      } catch { return; }
    }
  }

  async function load(force = false) {
    const current = ++revision;
    loading = true;
    updateControls();
    status.textContent = "Consultando produtos…";
    const query = new URLSearchParams(params);
    query.set("pagina", String(page));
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
      status.textContent = rows.length + " produto(s) nesta página";
      loading = false;
      draw();
      if (result.consultarQuantidade) {
        request(endpoint + "?" + query).then(count => {
          if (!active()) return;
          quantity.textContent = String(count.quantidade) + (count.completo ? "" : "+");
          totalPages = count.paginas;
          updateControls();
        }).catch(() => { if (active()) quantity.textContent = "Indisponível"; });
      }
      enrich(current);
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
    page = 1;
    filterLabel.textContent = "Situação: " + criteria.selectedOptions[0].textContent +
      (start.value || end.value ? " · Período de inclusão" : "");
    filters.open = false;
    params = new URLSearchParams({ criterio: criteria.value, tipo: type.value, loja: stores.value, de: start.value, ate: end.value, pesquisa: search.value.trim() });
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
  request(endpoint + "/opcoes").then(({ data }) => {
    if (!disposed) for (const shop of data) stores.add(new Option(shop.nome, shop.id));
  }).catch(() => { stores.title = "Lojas indisponíveis na consulta."; });
  apply();
  return { dispose: () => { disposed = true; }, refresh: () => load(true) };
}
