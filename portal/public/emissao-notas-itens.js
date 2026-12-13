/* Ações por item no emissor próprio. Todas as consultas usam a sessão do portal. */
(function (scope) {
  "use strict";
  const M = scope.RodrinoxFiscalItemModel;
  const states = new WeakMap();
  const clone = value => structuredClone(value);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const amount = value => value == null || value === "" || !Number.isFinite(Number(String(value).replace(",", "."))) ? "Não informado" : Number(String(value).replace(",", ".")).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  const money = cents => Number.isFinite(cents) ? (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
  const paths = {
    link: '<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 2 1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0"/>',
    boxes: '<path d="m12 2 5 3v6l-5 3-5-3V5zM7 5l5 3 5-3M12 8v6M6 11l5 3v6l-5 3-5-3v-6zM1 14l5 3 5-3M6 17v6m12-12 5 3v6l-5 3-5-3v-6zM13 14l5 3 5-3M18 17v6"/>',
    cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
    info: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 10v7m0-11v1" stroke="white" stroke-width="2.5"/>',
    pencil: '<path d="m4 16 12-12 4 4L8 20H4zM14 6l4 4M3 22h18"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
  };
  const svg = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
  const button = (text, onClick, style = "") => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.className = style;
    b.addEventListener("click", onClick); return b;
  };
  function modal(title, owner) {
    const d = document.createElement("dialog"); d.className = "nfi-action-dialog";
    const id = "nfi-" + crypto.randomUUID();
    d.setAttribute("aria-labelledby", id);
    d.innerHTML = '<header><h2 id="' + id + '">' + esc(title) + '</h2></header><div class="nfi-body"></div><footer></footer>';
    const close = button("×", () => { if (!d.dataset.busy) d.close(); }, "nfi-close");
    close.setAttribute("aria-label", "Fechar " + title); d.querySelector("header").append(close);
    const main = d.querySelector(".nfi-body"), foot = d.querySelector("footer");
    const status = document.createElement("p"); status.className = "nfi-status"; status.setAttribute("role", "status"); main.append(status);
    d.addEventListener("cancel", e => { if (d.dataset.busy) e.preventDefault(); });
    d.addEventListener("close", () => { d.remove(); if (owner?.isConnected) owner.focus({ preventScroll: true }); });
    document.body.append(d); d.showModal();
    return { d, main, foot, status };
  }
  function read(tr) {
    const state = states.get(tr); if (!state) return {};
    const values = Object.fromEntries([...tr.querySelectorAll("[data-nf-key]")].map(input => [input.dataset.nfKey, input.value.trim()]));
    return M.merge(state.item, values);
  }
  function put(tr, item) {
    const state = states.get(tr); state.item = M.merge(item, {});
    for (const input of tr.querySelectorAll("[data-nf-key]")) input.value = state.item[input.dataset.nfKey] ?? "";
    const name = tr.querySelector(".nfi-name"); name.textContent = state.item.descricao || "Clique para informar o produto ou serviço";
    name.title = state.item.descricao || "Editar item da nota fiscal";
    update(tr); state.options.changed?.();
  }
  function update(tr) {
    const item = read(tr), value = M.line(item);
    tr.querySelector(".nf-line-total").textContent = money(value.gross);
    const badge = tr.querySelector(".nfi-index");
    if (tr.parentElement) badge.textContent = [...tr.parentElement.children].indexOf(tr) + 1;
    const name = tr.querySelector(".nfi-name"); name.setAttribute("aria-label", "Editar item " + (item.descricao || badge.textContent));
  }
  function productPath(item, context, depot = "") {
    const p = new URLSearchParams({ sku: item.codigo || "", quantidade: String(M.number(item.quantidade, 4)), tipo: context.tipo || "Venda", unidade: item.unidade || "" });
    if (item.productId) p.set("produto", item.productId);
    if (depot) p.set("deposito", depot);
    return "/fiscal/central/item-produto?" + p;
  }
  async function product(tr, depot = "") {
    const s = states.get(tr), item = read(tr);
    if (!item.codigo) throw Error("Informe o código ou selecione o produto no catálogo.");
    if (!(M.number(item.quantidade, 4) > 0)) throw Error("Informe uma quantidade válida para consultar o estoque.");
    return s.options.api(productPath(item, s.options.context(), depot));
  }
  function summaryHtml(summary) {
    return '<dl class="nfi-stock-summary">' + [["Estoque atual", summary?.saldo], ["Estoque mínimo", summary?.minimo], ["Estoque máximo", summary?.maximo], ["Estoque depois da venda", summary?.depoisVenda]].map(([title, value]) => '<div><dt>' + title + '</dt><dd' + (Number(value) < 0 ? ' class="nfi-negative"' : '') + '>' + esc(amount(value)) + '</dd></div>').join("") + '</dl>';
  }
  function attachStockHint(tr, b) {
    let timer, tip, seq = 0;
    const hide = () => { clearTimeout(timer); seq++; tip?.remove(); tip = null; b.removeAttribute("aria-describedby"); };
    const show = () => {
      if (tip) return;
      clearTimeout(timer);
      const token = ++seq;
      timer = setTimeout(async () => {
        const host = b.closest("dialog"); if (!host?.open || token !== seq) return;
        tip = document.createElement("div"); tip.className = "nfi-stock-hint"; tip.id = "nfi-hint-" + crypto.randomUUID(); tip.setAttribute("role", "tooltip");
        tip.textContent = "Consultando todos os depósitos…"; host.append(tip); b.setAttribute("aria-describedby", tip.id);
        const place = () => { if (!tip) return; const r = b.getBoundingClientRect(), w = Math.min(330, innerWidth - 16); tip.style.width = w + "px"; tip.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + "px"; tip.style.top = Math.max(8, Math.min(r.bottom + 7, innerHeight - tip.offsetHeight - 8)) + "px"; };
        place();
        try { const result = await product(tr); if (seq !== token || !tip) return; tip.innerHTML = '<strong>Todos os depósitos · ' + esc(result.produto?.unidade || 'Unidade não informada') + '</strong>' + summaryHtml(result.resumo); place(); }
        catch (e) { if (seq === token && tip) { tip.textContent = e.message; place(); } }
      }, 300);
    };
    b.addEventListener("pointerenter", show); b.addEventListener("focus", show);
    b.addEventListener("pointerleave", hide); b.addEventListener("blur", hide); b.addEventListener("click", hide);
    b.addEventListener("keydown", e => { if (e.key === "Escape" && tip) { e.preventDefault(); e.stopPropagation(); hide(); } });
  }
  async function stock(tr, owner, focusDeposit = false) {
    const ui = modal("Estoque do produto", owner); ui.status.textContent = "Consultando depósitos…";
    const content = document.createElement("div"); ui.main.append(content);
    let seq = 0;
    async function load(depot = "") {
      const token = ++seq; ui.status.textContent = "Consultando depósitos…";
      try {
        const result = await product(tr, depot); if (!ui.d.open || token !== seq) return;
        const item = read(tr), selected = (result.depositos || []).find(x => String(x.id) === depot);
        content.innerHTML = '<p class="nfi-product-title">' + esc(result.produto?.nome || item.descricao) + '<small>' + esc(item.codigo) + ' · Unidade do estoque: ' + esc(result.produto?.unidade || 'Não informada') + '</small></p>' +
          '<label class="nfi-depot">Depósito<select aria-label="Depósito do estoque"><option value="">Todos os depósitos</option>' + (result.depositos || []).map(x => '<option value="' + esc(x.id) + '" ' + (String(x.id) === depot ? "selected" : "") + '>' + esc(x.deposito) + '</option>').join("") + '</select></label>' +
          summaryHtml(selected || result.resumo) + '<div class="nfi-scroll"><table><thead><tr><th>Depósito</th><th>Estoque atual</th><th>Mínimo</th><th>Máximo</th><th>Depois da venda</th></tr></thead><tbody>' +
          (result.depositos || []).map(x => '<tr><td>' + esc(x.deposito) + '</td>' + [x.saldo, x.minimo, x.maximo, x.depoisVenda].map(v => '<td>' + esc(amount(v)) + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>' +
          '<p class="nfi-help">Projeção para ' + esc(amount(M.number(item.quantidade, 4))) + ' ' + esc(item.unidade || "unidade(s)") + ' deste item. A consulta não movimenta o estoque.</p>';
        const select = content.querySelector("select"); select.addEventListener("change", () => load(select.value));
        if (focusDeposit) { select.focus(); focusDeposit = false; }
        ui.status.textContent = (result.avisos || []).join(" ") || (!result.depositos?.length ? "Nenhum depósito vinculado a este produto." : "Saldos consultados no estoque oficial.");
      } catch (e) { if (ui.d.open && token === seq) ui.status.textContent = e.message; }
    }
    ui.foot.append(button("Fechar", () => ui.d.close())); await load();
  }
  async function history(tr, owner) {
    const ui = modal("Histórico do produto para o cliente", owner), s = states.get(tr), item = read(tr), context = s.options.context();
    const documentNumber = String(context.documento || "").replace(/\D/g, "");
    ui.foot.append(button("Fechar", () => ui.d.close()));
    if (![11, 14].includes(documentNumber.length)) { ui.status.textContent = "Selecione um cliente com CPF ou CNPJ na nota para consultar o histórico deste produto."; return; }
    if (!item.codigo) { ui.status.textContent = "Informe o código do produto para consultar o histórico."; return; }
    const title = document.createElement("p"); title.className = "nfi-product-title"; title.textContent = item.descricao + " · " + context.cliente; ui.main.append(title);
    const wrap = document.createElement("div"); wrap.className = "nfi-scroll";
    wrap.innerHTML = '<table><thead><tr><th>Data</th><th>Nota / série</th><th>Quantidade</th><th>Preço un.</th><th>Total</th><th>Situação</th></tr></thead><tbody></tbody></table>'; ui.main.append(wrap);
    let cursor = null, count = 0;
    const more = button("Carregar mais", () => load(), "nfi-primary"); ui.foot.prepend(more);
    async function load() {
      more.disabled = true; ui.status.textContent = "Consultando notas do cliente…";
      try {
        const params = new URLSearchParams({ sku: item.codigo, documento: documentNumber });
        if (cursor) params.set("cursor", JSON.stringify(cursor));
        const result = await s.options.api("/fiscal/central/item-historico?" + params); if (!ui.d.open) return;
        for (const x of result.registros || []) {
          const row = document.createElement("tr"), date = String(x.data || "").slice(0, 10);
          row.innerHTML = '<td>' + esc(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split("-").reverse().join("/") : date || "—") + '</td><td><details><summary>' + esc(x.numero || "—") + ' / ' + esc(x.serie || "—") + '</summary><div class="nfi-history-detail">' + esc(x.descricao) + '<br>Chave: ' + esc(x.chave || "—") + '</div></details></td><td>' + esc(amount(x.quantidade)) + ' ' + esc(x.unidade) + '</td><td>' + esc(money(M.cents(x.preco))) + '</td><td>' + esc(money(M.cents(x.total))) + '</td><td>' + esc(x.situacao || "Autorizada") + '</td>';
          wrap.querySelector("tbody").append(row); count++;
        }
        cursor = result.proximo; more.hidden = !cursor;
        ui.status.textContent = (count ? count + " item(ns) encontrado(s). " : "Não há notas deste produto para o cliente informado. ") + (result.avisos || []).join(" ");
      } catch (e) { ui.status.textContent = e.message; }
      finally { more.disabled = false; }
    }
    await load();
  }
  async function reconcile(tr, owner) {
    const ui = modal("Atualizar ou criar produto a partir da nota", owner), s = states.get(tr), item = read(tr);
    ui.status.textContent = "Conferindo o cadastro do produto…";
    const cancel = button("Cancelar", () => ui.d.close()); ui.foot.append(cancel);
    let current = null;
    try { current = (await product(tr)).produto; }
    catch (e) {
      if (e.status !== 404) { ui.status.textContent = e.message; return; }
    }
    if (!ui.d.open) return;
    if (!item.codigo || !item.descricao || !item.unidade) { ui.status.textContent = "Preencha código, descrição e unidade no item antes de criar o produto."; return; }
    const fields = [["Código", current?.codigo, item.codigo], ["Descrição", current?.nome, item.descricao], ["Unidade", current?.unidade, item.unidade], ["Preço de venda", current?.preco, item.preco], ["NCM", current?.ncm, item.ncm], ["CEST", current?.cest, item.cest], ["Origem", current?.origem, item.origem]];
    const content = document.createElement("div"); content.innerHTML = '<div class="nfi-scroll"><table><thead><tr><th>Campo</th><th>Cadastro atual</th><th>Dados da nota</th></tr></thead><tbody>' + fields.map(([k, a, b]) => '<tr><th>' + esc(k) + '</th><td>' + esc(a ?? "—") + '</td><td>' + esc(b ?? "") + '</td></tr>').join("") + '</tbody></table></div>';
    ui.main.append(content);
    ui.status.textContent = current ? "Confira os dados antes de atualizar o cadastro. Saldos e componentes não serão modificados." : "Será criado um produto no cadastro, sem entrada de estoque.";
    if (current && (String(current.codigo) !== String(item.codigo) || String(current.unidade || "").toLocaleLowerCase() !== String(item.unidade || "").toLocaleLowerCase())) { ui.status.textContent = "O código ou a unidade diferem do cadastro. Corrija o item ou atualize o produto pelo cadastro de estoque."; return; }
    const key = crypto.randomUUID();
    const save = button(current ? "Atualizar cadastro do produto" : "Criar produto no cadastro", async () => {
      save.disabled = true; cancel.disabled = true; ui.d.dataset.busy = "1"; ui.status.textContent = "Salvando cadastro…";
      try {
        const ficha = {};
        for (const [from, to] of [["preco", "precoVenda"], ["ncm", "ncm"], ["cest", "cest"], ["origem", "origem"]]) if (item[from] != null && item[from] !== "") ficha[to] = from === "preco" ? M.decimal(item[from]).text : item[from];
        for (const k of ["gtin", "gtinTributario"]) if (item.detalhes?.dados?.[k]) ficha[k === "gtinTributario" ? "gtinTrib" : k] = item.detalhes.dados[k];
        const result = await s.options.api("/fiscal/central/item-produto", { produto: current?.id, versao: current?.versao, codigo: item.codigo, nome: item.descricao, unidade: current?.unidade || item.unidade, ficha, chave: key, confirmar: true });
        if (tr.isConnected) put(tr, { ...item, productId: String(result.produto.id), codigoVinculado: result.produto.codigo });
        ui.status.textContent = "Cadastro salvo com sucesso."; save.remove(); cancel.textContent = "Fechar";
      } catch (e) { ui.status.textContent = e.message; save.disabled = false; }
      finally { delete ui.d.dataset.busy; cancel.disabled = false; }
    }, "nfi-primary"); ui.foot.append(save);
  }
  async function components(tr, owner) {
    const ui = modal("Editar componentes do produto", owner), s = states.get(tr), item = read(tr);
    ui.status.textContent = "Consultando composição do produto…";
    const content = document.createElement("div"); ui.main.append(content);
    const draft = Array.isArray(item.componentes) ? clone(item.componentes) : null;
    let initial = draft || [], source, sourceError = "";
    try { source = await product(tr); if (!draft) initial = clone(source.componentes || []); }
    catch (e) { sourceError = e.message + " Você pode informar os componentes deste item."; }
    if (!ui.d.open) return;
    content.innerHTML = '<p class="nfi-help">Composição deste item da nota. As alterações ficam nesta nota; o cadastro mestre do kit permanece independente.</p>' +
      '<div class="nfi-components-lookup"><label>Adicionar produto do estoque<input type="search" placeholder="Código ou nome do componente" aria-label="Pesquisar componente"></label><button type="button">Buscar</button></div><div class="nfi-component-results"></div>' +
      '<div class="nfi-scroll"><table class="nfi-components"><thead><tr><th>Código</th><th>Componente</th><th>UN</th><th>Qtde por kit</th><th>Perda por kit</th><th>Total para este item</th><th>Ação</th></tr></thead><tbody></tbody></table></div>';
    const body = content.querySelector("tbody"), resultBox = content.querySelector(".nfi-component-results");
    const entries = new WeakMap();
    function readComponent(row) { const original = entries.get(row), next = { ...original, ...Object.fromEntries([...row.querySelectorAll("input")].map(x => [x.dataset.key, x.value.trim()])) }; if (next.codigo !== original.codigo) { delete next.produto; delete next.estoque; } return next; }
    function recalc(row) {
      const c = readComponent(row), q = M.number(c.quantidade, 4), loss = c.perda === "" ? 0 : M.number(c.perda, 4), count = M.number(read(tr).quantidade, 4);
      row.querySelector("output").textContent = q > 0 && loss >= 0 && Number.isFinite(count) ? amount((q + loss) * count) : "—";
    }
    function add(c) {
      const row = document.createElement("tr"); entries.set(row, clone(c));
      row.innerHTML = ["codigo", "descricao", "unidade", "quantidade", "perda"].map(k => '<td><input data-key="' + k + '" aria-label="' + esc(({ codigo: "Código do componente", descricao: "Descrição do componente", unidade: "Unidade do componente", quantidade: "Quantidade por kit", perda: "Perda do componente" })[k]) + '" value="' + esc(c[k] ?? (k === "quantidade" ? "1" : k === "perda" ? "0" : "")) + '"></td>').join("") + '<td><output></output></td><td></td>';
      row.querySelector("td:last-child").append(button("Remover", () => row.remove(), "nfi-danger"));
      row.addEventListener("input", () => recalc(row)); body.append(row); recalc(row);
    }
    initial.forEach(add);
    if (source?.estruturas?.length > 1 && !draft) {
      const label = document.createElement("label"); label.textContent = "Composição do depósito";
      const select = document.createElement("select");
      for (const [i, structure] of source.estruturas.entries()) { const option = document.createElement("option"); option.value = i; option.textContent = structure.deposito || "Depósito " + (i + 1); select.append(option); }
      select.addEventListener("change", () => { body.replaceChildren(); (source.estruturas[Number(select.value)]?.componentes || []).forEach(add); });
      label.append(select); content.prepend(label);
    }
    let seq = 0;
    const search = content.querySelector('input[type="search"]'), searchButton = content.querySelector(".nfi-components-lookup button");
    async function lookup() {
      const token = ++seq; resultBox.textContent = "Buscando componentes…";
      try {
        const result = await s.options.api("/fiscal/central/catalogo-produtos?busca=" + encodeURIComponent(search.value.trim()) + "&pagina=1&limite=15");
        if (!ui.d.open || seq !== token) return;
        resultBox.replaceChildren();
        for (const p of result.registros || []) resultBox.append(button((p.codigo || "") + " · " + p.nome, () => { add({ codigo: p.codigo, descricao: p.nome, unidade: p.unidade, quantidade: "1", perda: "0", produto: p.id }); resultBox.replaceChildren(); search.value = ""; }));
        if (!result.registros?.length) resultBox.textContent = "Nenhum produto encontrado.";
      } catch (e) { if (token === seq) resultBox.textContent = e.message; }
    }
    searchButton.addEventListener("click", lookup); search.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); lookup(); } });
    ui.status.textContent = sourceError || (initial.length ? "Componentes carregados. Confira as quantidades por kit." : source?.estruturas?.length > 1 ? "Selecione a composição do depósito para este item." : "Este produto não possui composição cadastrada. Adicione os componentes desejados.");
    ui.foot.append(button("Cancelar", () => ui.d.close()), button("Adicionar manualmente", () => add({})), button("Salvar componentes", () => {
      const list = [...body.children].map(readComponent);
      if (list.some(c => !c.descricao || !(M.number(c.quantidade, 4) > 0) || (c.perda !== "" && !(M.number(c.perda, 4) >= 0)))) { ui.status.textContent = "Confira descrição, quantidade e perda de todos os componentes."; return; }
      if (tr.isConnected) put(tr, { ...read(tr), componentes: list }); ui.d.close();
    }, "nfi-primary"));
  }
  function append(tbody, item, options) {
    const tr = document.createElement("tr"); tr.className = "nfi-row";
    const original = M.merge({ quantidade: "1", ...item }, {});
    if (original.productId && !original.codigoVinculado) original.codigoVinculado = original.codigo;
    states.set(tr, { item: original, options });
    tr.innerHTML = '<td class="nfi-index-cell"><span class="nfi-index"></span></td><td class="nfi-name-cell"><button type="button" class="nfi-name"></button></td>' +
      [["codigo", "Código"], ["unidade", "Unidade"], ["quantidade", "Quantidade"], ["preco", "Preço unitário"]].map(([k, label]) => '<td data-label="' + label + '"><input data-nf-key="' + k + '" aria-label="' + label + '"' + (["quantidade", "preco"].includes(k) ? ' inputmode="decimal"' : '') + '></td>').join("") +
      '<td data-label="Preço total"><output class="nf-line-total"></output></td><td data-label="NCM"><input data-nf-key="ncm" aria-label="NCM"></td><td class="nfi-tools-cell"><div class="nfi-tools"></div></td><td class="nfi-delete-cell"></td>';
    const name = tr.querySelector(".nfi-name");
    name.addEventListener("click", () => scope.RodrinoxFiscalItemEditor.open({ item: read(tr), context: options.context(), onSave: value => { if (tr.isConnected) put(tr, value); } }));
    for (const [icon, title, fn] of [["link", "Atualizar ou criar produto a partir da nota", reconcile], ["boxes", "Todos os depósitos: estoque atual, mínimo, máximo e depois da venda", stock], ["cube", "Consultar estoque por depósito", (row, owner) => stock(row, owner, true)], ["info", "Visualizar histórico do produto para o cliente", history], ["pencil", "Editar componentes do produto", components]]) {
      const b = button("", () => fn(tr, b), "nfi-icon nfi-" + icon); b.innerHTML = svg(icon); b.title = title; b.setAttribute("aria-label", title); tr.querySelector(".nfi-tools").append(b);
      if (icon === "boxes") attachStockHint(tr, b);
    }
    const remove = button("", () => { tr.remove(); [...tbody.children].forEach(update); options.changed?.(); }, "nfi-icon nfi-trash"); remove.innerHTML = svg("trash"); remove.title = "Remover item da nota"; remove.setAttribute("aria-label", "Remover item da nota"); tr.querySelector(".nfi-delete-cell").append(remove);
    tr.addEventListener("input", () => { update(tr); options.changed?.(); });
    tbody.append(tr); put(tr, original); return tr;
  }
  scope.RodrinoxFiscalItems = Object.freeze({ append, read, update, items: tbody => [...tbody.querySelectorAll("tr.nfi-row")].map(read) });
})(globalThis);
