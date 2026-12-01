import { createManualInvoice } from "./bling-nfe-manual.js?v=fiscal-formulario-20261201";

const statusNames = {
  1: "Pendente", 2: "Cancelada", 3: "Aguardando recibo", 4: "Rejeitada",
  5: "Autorizada", 6: "Emitida DANFE", 7: "Registrada", 8: "Aguardando protocolo",
  9: "Denegada", 10: "Consulta situação", 11: "Bloqueada",
};
export function describeNfeStatus(value) {
  return statusNames[value?.valor ?? value?.id ?? value] ?? "Indefinida";
}
const endpoint = "fiscal/saidas";
const externalBling = "https://bling.com.br/notas.fiscais.php#list";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function create(tag, text, props = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return Object.assign(node, props);
}
function button(text, action) {
  return create("button", text, { type: "button", onclick: action });
}
function label(text, input) {
  const node = create("label", text);
  node.append(input);
  return node;
}
function todayRange() {
  const end = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const start = new Date(end + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - 30);
  return { de: start.toISOString().slice(0, 10), ate: end };
}
function downloadLink(text) {
  return create("a", text, { href: externalBling, target: "_blank", rel: "noopener noreferrer" });
}
function dateDisplay(value) {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  return day ? day.split("-").reverse().join("/") : "—";
}

function includeFromOrder({ dialog, request, open, refresh }) {
  const modal = dialog("Gerar NF-e a partir de pedido");
  const info = create("p", "Localize um pedido de venda para gerar uma NF-e com os dados do pedido.");
  const input = create("input", null, { type: "text", inputMode: "numeric", pattern: "[0-9]{1,12}", required: true, maxLength: 12 });
  const form = create("form", null, { className: "ge-nfe-filters" });
  form.append(label("Nº do pedido de venda", input), create("button", "Buscar pedido", { type: "submit" }));
  const results = create("div", null, { className: "ge-nfe-order-results" });
  modal.body.append(info, form, results);
  let working = false;
  modal.dialog.addEventListener("cancel", event => { if (working) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    if (working) return;
    results.replaceChildren();
    modal.note.textContent = "Consultando pedidos…";
    try {
      const { data } = await request(endpoint + "/pedidos?numero=" + encodeURIComponent(input.value.trim()));
      if (!modal.dialog.open) return;
      modal.note.textContent = data.length ? "Selecione o pedido de origem." : "Nenhum pedido com esse número.";
      for (const order of data) {
        const row = button([order.numero, order.cliente].filter(Boolean).join(" · "), async () => {
          if (working) return;
          working = row.disabled = modal.close.disabled = true;
          try {
            const current = await request(endpoint + "/pedido/" + order.id);
            if (current.notaId) {
              modal.note.textContent = "Este pedido já tem uma NF-e.";
              results.replaceChildren(button("Abrir nota vinculada", () => { modal.dialog.close(); open(current.notaId); }));
              return;
            }
            if (!confirm("Gerar a NF-e a partir do pedido " + order.numero + "?")) return;
            modal.note.textContent = "Gerando nota no Bling…";
            const invoice = await request(endpoint + "/gerar/" + order.id, { method: "POST", body: { confirmar: true } });
            results.replaceChildren(button("Abrir NF-e gerada", () => { modal.dialog.close(); open(invoice.id); }));
            form.remove();
            modal.note.textContent = "NF-e gerada no Bling. Confira a nota antes de transmitir.";
            refresh();
          } catch (error) {
            modal.note.textContent = error.message;
          } finally {
            working = row.disabled = modal.close.disabled = false;
          }
        });
        results.append(row);
      }
    } catch (error) { modal.note.textContent = error.message; }
  };
}

export function mountOutgoingNfe(root, options) {
  const { request, open, can } = options;
  const filters = create("form", null, { className: "ge-nfe-filters" });
  const search = create("input", null, { type: "search", placeholder: "Nome, CPF/CNPJ ou número", maxLength: 100 });
  const from = create("input", null, { type: "date" });
  const to = create("input", null, { type: "date" });
  const status = create("select");
  status.add(new Option("Todas", ""));
  for (const [code, name] of Object.entries(statusNames)) status.add(new Option(name, code));
  const channel = create("select");
  channel.add(new Option("Todos", ""));
  const period = todayRange();
  from.value = period.de;
  to.value = period.ate;
  const clear = button("Limpar");
  filters.append(label("Pesquisar", search), label("Emissão de", from), label("até", to),
    label("Situação", status), label("Canal de venda", channel), create("button", "Filtrar", { type: "submit" }), clear);

  const heading = create("div", null, { className: "ge-nfe-top" });
  const title = create("h4", "Notas fiscais de saída");
  const resultLine = create("p");
  resultLine.setAttribute("role", "status");
  heading.append(title, resultLine);
  const grid = create("div", null, { className: "ge-nfe-grid" });
  const scroll = create("div", null, { className: "ge-nfe-scroll" });
  const sidebar = create("aside", null, { className: "ge-nfe-sidebar" });
  const table = create("table", null, { className: "ge-data-table ge-nfe-table" });
  const header = table.createTHead().insertRow();
  const pageSelect = create("input", null, { type: "checkbox" });
  pageSelect.setAttribute("aria-label", "Selecionar notas desta página");
  const selectCell = create("th");
  selectCell.append(pageSelect);
  header.append(selectCell);
  for (const name of ["Número", "Emissão", "Cliente", "Situação", "Valor da nota", "Detalhes"]) {
    header.append(create("th", name, { scope: "col" }));
  }
  const rows = table.createTBody();
  const pagination = create("div", null, { className: "ge-nfe-pagination" });
  const previous = button("Anterior");
  const next = button("Próxima");
  const where = create("span");
  const refresh = button("Atualizar");
  pagination.append(previous, where, next, refresh);
  scroll.append(table);
  grid.append(scroll, sidebar);
  root.replaceChildren(heading, filters, grid, pagination);

  const quantity = create("strong");
  const total = create("strong");
  const coverage = create("small");
  const selection = create("small");
  const totalsButton = button("Calcular total do período");
  const actionMessage = create("p");
  actionMessage.setAttribute("role", "status");
  const actions = create("div", null, { className: "ge-nfe-actions" });
  const actionButtons = [];
  function addAction(title, permission, scope, behavior) {
    if (!can(permission)) return;
    const entry = button(title, behavior);
    actionButtons.push({ entry, scope });
    actions.append(entry);
  }
  if (can("fiscal.incluir")) {
    const include = button("+ Incluir nota fiscal", () => {
      const flow = { ...options, refresh: () => load(true) };
      createManualInvoice(options.dialog("Incluir nota fiscal de saída"), {
        ...flow, fromOrder: () => includeFromOrder(flow),
      });
    });
    include.classList.add("ge-nfe-primary");
    actions.append(include);
  }
  addAction("Transmitir selecionadas", "fiscal.enviar", "pending", () => writeSelection("enviar"));
  if (can("fiscal.enviar")) actions.append(button("Revisar notas pendentes", () => {
    from.value = to.value = search.value = channel.value = "";
    status.value = "1";
    apply();
  }));
  addAction("Imprimir selecionadas", "fiscal.exportar", "docs", () => documents("pdf", true));
  addAction("Gerar PDF DANFE", "fiscal.exportar", "docs", () => documents("pdf"));
  addAction("Exportar XML (ZIP)", "fiscal.exportar", "docs", () => documents("xml"));
  addAction("Excluir pendentes", "fiscal.excluir", "pending", () => writeSelection("excluir"));
  if (actions.childElementCount) sidebar.append(create("h5", "Ações"), actions, actionMessage);
  sidebar.append(create("h5", "Resumo dos filtros"), create("span", "Quantidade de notas"), quantity,
    create("span", "Valor total"), total, coverage, totalsButton, selection, downloadLink("Mais ações no Bling"));

  let disposed = false;
  let page = 1;
  let filterParams = new URLSearchParams();
  let data = [];
  let pageCount = 1;
  let count = 0;
  let complete = true;
  let busy = false;
  let generation = 0;
  let calculating = false;
  const selected = new Map();
  let values = new Map();

  function updateSummary() {
    quantity.textContent = String(count) + (complete ? "" : "+");
    const amounts = [...values.values()].filter(Number.isSafeInteger);
    const sum = amounts.reduce((current, amount) => current + amount, 0);
    total.textContent = complete && values.size === amounts.length && Number.isSafeInteger(sum) ? currency.format(sum / 100) : "—";
    coverage.textContent = (!complete ? "Consulta parcial. Reduza o período para obter o total. " : "") +
      (values.size > amounts.length ? amounts.length + " de " + count + " valores conferidos." : "");
    totalsButton.hidden = !complete || amounts.length >= values.size;
    totalsButton.disabled = calculating || busy;
    totalsButton.textContent = calculating ? "Conferindo valores…" : "Calcular total do período";
    selection.textContent = selected.size ? selected.size + " selecionada(s)" + (selected.size > 15 ? " · Limite de 15 por ação." : "") : "";
    const visibleSelections = data.reduce((n, row) => n + Number(selected.has(row.id)), 0);
    pageSelect.checked = data.length > 0 && visibleSelections === data.length;
    pageSelect.indeterminate = visibleSelections > 0 && visibleSelections < data.length;
    pageSelect.disabled = !data.length || busy;
    for (const checkbox of rows.querySelectorAll("input[type=checkbox]")) checkbox.disabled = busy;
    for (const { entry, scope } of actionButtons) {
      entry.disabled = busy || !selected.size || selected.size > 15 ||
        [...selected.values()].some(row => scope === "docs" ? !row.temChave : row.situacao !== 1);
    }
    where.textContent = "Página " + page + " de " + pageCount;
    previous.disabled = busy || page <= 1;
    next.disabled = busy || page >= pageCount;
    refresh.disabled = busy;
  }

  function drawRows() {
    rows.replaceChildren();
    for (const note of data) {
      const tr = rows.insertRow();
      const checkbox = create("input", null, { type: "checkbox", checked: selected.has(note.id), disabled: busy });
      checkbox.setAttribute("aria-label", "Selecionar NF-e " + note.numero);
      checkbox.onchange = () => {
        if (checkbox.checked) selected.set(note.id, note);
        else selected.delete(note.id);
        updateSummary();
      };
      tr.insertCell().append(checkbox);
      tr.insertCell().textContent = note.numero || "—";
      tr.insertCell().textContent = dateDisplay(note.emissao);
      tr.insertCell().textContent = note.cliente || "—";
      const category = [5, 6, 7].includes(note.situacao) ? "issued" : [2, 4, 9, 11].includes(note.situacao) ? "blocked" : "pending";
      tr.insertCell().append(create("span", describeNfeStatus(note.situacao), { className: "ge-nfe-badge " + category }));
      const amount = values.get(note.id);
      tr.insertCell().textContent = Number.isSafeInteger(amount) ? currency.format(amount / 100) : "—";
      tr.insertCell().append(button("Abrir", () => open(note.id)));
    }
    if (!data.length) {
      const cell = rows.insertRow().insertCell();
      cell.colSpan = 7;
      cell.textContent = "Nenhuma nota correspondente.";
    }
    updateSummary();
  }

  async function fillValues(ids, id) {
    const missing = ids.filter(key => values.get(key) == null);
    for (let offset = 0; offset < missing.length; offset += 8) {
      if (disposed || id !== generation) return;
      const batch = missing.slice(offset, offset + 8);
      try {
        const result = await request(endpoint + "/valores?" + new URLSearchParams({ ids: batch.join(",") }));
        if (disposed || id !== generation) return;
        for (const [key, amount] of Object.entries(result.data)) if (Number.isSafeInteger(amount)) values.set(key, amount);
        const amounts = rows.querySelectorAll("tr td:nth-child(6)");
        data.forEach((note, index) => {
          const total = values.get(note.id);
          if (amounts[index] && Number.isSafeInteger(total)) amounts[index].textContent = currency.format(total / 100);
        });
        updateSummary();
      } catch {
        if (!disposed && id === generation) coverage.textContent = "Consulta de valores interrompida. Tente calcular novamente.";
        break;
      }
    }
  }

  async function load(force = false) {
    const id = ++generation;
    calculating = false;
    resultLine.textContent = "Consultando o Bling…";
    busy = true;
    updateSummary();
    try {
      const params = new URLSearchParams(filterParams);
      params.set("pagina", String(page));
      if (force) params.set("atualizar", "1");
      const result = await request(endpoint + "?" + params);
      if (disposed || id !== generation) return;
      data = result.data;
      count = result.quantidade;
      page = result.pagina;
      pageCount = result.paginas;
      complete = result.completo;
      const known = values;
      values = new Map(Object.entries(result.valores).map(([key, amount]) => [key, amount ?? (force ? null : known.get(key) ?? null)]));
      for (const row of data) if (selected.has(row.id)) selected.set(row.id, row);
      resultLine.textContent = data.length + " nota(s) nesta página";
      busy = false;
      drawRows();
      calculating = true;
      updateSummary();
      await fillValues(complete && count <= 40 ? [...new Set([...data.map(row => row.id), ...values.keys()])] : data.map(row => row.id), id);
    } catch (error) {
      if (disposed || id !== generation) return;
      data = [];
      values = new Map();
      selected.clear();
      count = 0;
      complete = false;
      resultLine.textContent = error.message;
      drawRows();
    } finally {
      if (!disposed && id === generation) {
        calculating = busy = false;
        updateSummary();
      }
    }
  }

  function apply() {
    if (busy) return;
    filterParams = new URLSearchParams({ de: from.value, ate: to.value, situacao: status.value, canal: channel.value, q: search.value });
    selected.clear();
    values.clear();
    actionMessage.textContent = "";
    page = 1;
    load();
  }

  async function documents(format, print) {
    const ids = [...selected.keys()];
    if (!ids.length || busy) return;
    const preview = print ? window.open("", "_blank") : null;
    if (print && !preview) { actionMessage.textContent = "Permita a abertura de uma nova aba para imprimir."; return; }
    if (preview) { preview.opener = null; preview.document.body.textContent = "Preparando DANFE…"; }
    busy = true;
    updateSummary();
    actionMessage.textContent = "Preparando " + ids.length + " documento(s)…";
    try {
      const response = await fetch("/colaborador/api/bling/" + endpoint + "/documentos", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Portal": "1" },
        body: JSON.stringify({ ids, formato: format }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).erro || "O lote não pôde ser preparado.");
      const url = URL.createObjectURL(await response.blob());
      if (preview) preview.location.href = url;
      else create("a", "", { href: url, download: format === "pdf" ? "danfe-saida.pdf" : "nfe-saida-xml.zip" }).click();
      setTimeout(() => URL.revokeObjectURL(url), preview ? 300000 : 30000);
      actionMessage.textContent = print ? "Use o botão Imprimir no visualizador de PDF." : "Arquivo preparado.";
    } catch (error) {
      preview?.close();
      actionMessage.textContent = error.message;
    } finally {
      busy = false;
      updateSummary();
    }
  }

  async function writeSelection(operation) {
    if (busy || !selected.size || selected.size > 15) return;
    const notes = [...selected.values()];
    if (notes.some(row => row.situacao !== 1)) return;
    const listing = notes.map(row => row.numero || row.id).join(", ");
    if (operation === "excluir") {
      if (prompt("Excluir permanentemente as notas pendentes " + listing + "? Digite EXCLUIR para confirmar.") !== "EXCLUIR") return;
    } else if (!confirm("Transmitir à SEFAZ as notas " + listing + "? Aguarde o retorno e confira a situação de cada nota.")) return;
    busy = true;
    updateSummary();
    let confirmed = 0;
    const errors = [];
    for (const note of notes) {
      if (disposed) break;
      actionMessage.textContent = "Processando " + (confirmed + errors.length + 1) + " de " + notes.length + "…";
      try {
        await request(endpoint + "/" + operation + "/" + note.id, { method: "POST", body: { confirmar: true } });
        confirmed++;
        selected.delete(note.id);
      } catch (error) { errors.push((note.numero || note.id) + " · " + error.message); }
    }
    actionMessage.textContent = confirmed + " de " + notes.length + (operation === "enviar"
      ? " envio(s) aceito(s) pelo Bling. Confira a situação fiscal." : " exclusão(ões) confirmada(s).") +
      (errors.length ? " " + errors.join(" | ") : "");
    busy = false;
    if (!disposed) load(true);
  }

  filters.onsubmit = event => { event.preventDefault(); apply(); };
  clear.onclick = () => {
    from.value = period.de;
    to.value = period.ate;
    search.value = status.value = channel.value = "";
    apply();
  };
  refresh.onclick = () => { if (!busy) load(true); };
  previous.onclick = () => { if (!busy) { page--; load(); } };
  next.onclick = () => { if (!busy) { page++; load(); } };
  totalsButton.onclick = async () => {
    if (calculating) return;
    const id = generation;
    calculating = true;
    updateSummary();
    await fillValues([...values.keys()], id);
    if (!disposed && id === generation) { calculating = false; updateSummary(); }
  };
  pageSelect.onchange = () => {
    for (const note of data) {
      if (pageSelect.checked) selected.set(note.id, note);
      else selected.delete(note.id);
    }
    drawRows();
  };
  request(endpoint + "/canais").then(({ data }) => {
    if (!disposed) for (const item of data) channel.add(new Option(item.descricao, item.id));
  }).catch(() => { if (!disposed) channel.title = "Consulta de canais indisponível."; });
  apply();
  return () => { disposed = true; };
}
