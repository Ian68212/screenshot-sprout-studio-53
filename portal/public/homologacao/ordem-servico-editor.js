const path = "ordens-servico/referencias/";
const objectId = value => value ? { id: value } : null;
const fieldValue = value => value == null ? "" : String(value);
const numeric = control => Number(control.value);
const round = number => Math.round((number + Number.EPSILON) * 100) / 100;
const asArray = value => Array.isArray(value) ? value : [];
const refLabel = selected => selected?.nome || selected?.descricao || (selected?.id ? "Cadastro " + selected.id : "Selecionar");

function picker(ui, parent, request, type, label, selected, select) {
  const { element, input, button } = ui;
  const group = element("div", undefined, parent, "ge-os-picker");
  const controls = element("div", undefined, group, "ge-os-lookup-controls");
  const search = input(controls, label, "search", "");
  if (!label) search.setAttribute("aria-label", type === "peca" ? "Buscar peça" : "Buscar serviço");
  search.maxLength = 100;
  search.placeholder = ["peca", "servico"].includes(type) ? "Nome ou código" : "Nome no cadastro";
  const note = element("small", selected ? refLabel(selected) : "", group);
  note.setAttribute("role", "status");
  const matches = input(group, "Resultados", "select", "");
  matches.closest("label").hidden = true;
  let results = [];
  const searchButton = button(controls, "Buscar", async () => {
    if (searchButton.disabled || search.value.trim().length < 2) {
      note.textContent = "Digite pelo menos dois caracteres.";
      return;
    }
    const term = search.value.trim();
    searchButton.disabled = true;
    matches.closest("label").hidden = true;
    try {
      let { data } = await request(path + type + "?" + new URLSearchParams({ q: term }));
      if (!data.length && ["peca", "servico"].includes(type)) {
        ({ data } = await request(path + type + "?" + new URLSearchParams({ q: term, codigo: "1" })));
      }
      if (search.value.trim() !== term || !group.isConnected) return;
      results = data;
      matches.replaceChildren(new Option("Selecione um resultado", ""));
      for (const row of results) matches.add(new Option([row.nome, row.codigo].filter(Boolean).join(" · "), row.id));
      matches.closest("label").hidden = !results.length;
      note.textContent = results.length ? "Selecione um cadastro." : "Nenhum resultado.";
      if (results.length) matches.focus();
    } catch (error) {
      note.textContent = error.message;
    } finally { searchButton.disabled = false; }
  });
  function apply(item) {
    select(item);
    search.value = "";
    note.textContent = item ? refLabel(item) : "";
    matches.closest("label").hidden = true;
  }
  matches.onchange = () => {
    const item = results.find(row => String(row.id) === matches.value);
    if (item) apply(item);
  };
  search.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); searchButton.click(); } });
  return { group, controls, search, note, apply };
}

export function orderFormTabs(ui, parent, id, labels) {
  const { element, button } = ui;
  const controls = element("div", undefined, parent, "ge-os-form-tabs");
  controls.setAttribute("role", "tablist");
  const panels = [];
  function select(active, focus = false) {
    panels.forEach(({ tab, panel }, index) => {
      tab.setAttribute("aria-selected", String(index === active));
      tab.tabIndex = index === active ? 0 : -1;
      panel.hidden = index !== active;
    });
    if (focus) panels[active].tab.focus();
  }
  labels.forEach((label, index) => {
    const tab = button(controls, label, () => select(index));
    tab.id = id + "-tab-" + index;
    tab.setAttribute("role", "tab");
    const panel = element("div", undefined, parent);
    panel.id = id + "-pane-" + index;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", panel.id);
    tab.addEventListener("keydown", event => {
      const target = { ArrowRight: (index + 1) % labels.length, ArrowLeft: (index + labels.length - 1) % labels.length,
        Home: 0, End: labels.length - 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      select(target, true);
    });
    panels.push({ tab, panel });
    panel.addEventListener("invalid", () => select(index), true);
  });
  select(0);
  return panels.map(({ panel }) => panel);
}

function amount(ui, parent, label, value, step = "0.01", maximum) {
  const control = ui.input(parent, label, "number", "", fieldValue(value));
  control.min = "0";
  control.step = step;
  if (maximum) control.max = String(maximum);
  return control;
}

function referenceId(ui, parent, label, value) {
  const control = ui.input(parent, label, "text", "", fieldValue(value));
  control.inputMode = "numeric";
  control.pattern = "[1-9][0-9]{0,17}";
  control.maxLength = 18;
  return control;
}

function createLines(ui, parent, order, request, type, changed, commissions) {
  const { element, input, button, money } = ui;
  const pieces = type === "pecas";
  const count = pieces ? "quantidade" : "horas";
  const title = pieces ? "Peças" : "Serviços executados";
  const box = formSection(ui, parent, title);
  const [items, commissionPanel] = commissions ? orderFormTabs(ui, box, "ge-os-" + type, ["Itens", "Comissões"]) : [box];
  if (commissions) commissions(commissionPanel, type);
  const scroll = element("div", undefined, items, "ge-os-item-scroll");
  const table = element("table", undefined, scroll, "ge-os-item-table");
  const names = pieces
    ? ["Descrição", "Código", "Qtd.", "UN", "Preço unitário", "Preço total", "Ações"]
    : ["Descrição", "Código", "Horas", "Preço unitário", "Preço total", "Orçar", "OK", "Ações"];
  const heading = table.createTHead().insertRow();
  for (const label of names) element("th", label, heading).scope = "col";
  const body = table.createTBody();
  const entries = new Map();
  let dirty = false;
  function markChanged() { dirty = true; changed(); }
  function accessible(field, name) {
    field.setAttribute("aria-label", name);
    return field;
  }

  function add(row = {}) {
    const line = body.insertRow();
    const lineDetails = body.insertRow();
    const itemOptions = lineDetails.insertCell();
    itemOptions.colSpan = names.length;
    lineDetails.hidden = true;
    lineDetails.className = "ge-os-item-options";
    let product = row.produto;
    let entered = false;
    const desc = line.insertCell();
    const code = element("output", row.produto?.codigo || "—", line.insertCell());
    const quantity = accessible(amount(ui, line.insertCell(), "", row[count] ?? 1, "0.000001", 1000000), pieces ? "Quantidade" : "Horas");
    quantity.min = "0.000001";
    const unit = pieces ? accessible(input(line.insertCell(), "", "text", "", row.unidade ?? ""), "Unidade") : undefined;
    if (unit) unit.maxLength = 12;
    const price = accessible(amount(ui, line.insertCell(), "", row.valorUnitario ?? 0), "Preço unitário");
    const subtotal = element("output", "", line.insertCell(), "ge-os-line-total");
    const quote = pieces ? null : accessible(input(line.insertCell(), "", "checkbox", ""), "Orçar");
    const completed = pieces ? null : accessible(input(line.insertCell(), "", "checkbox", ""), "Concluído");
    if (quote) quote.checked = Boolean(row.orcar);
    if (completed) completed.checked = Boolean(row.concluido);
    const actions = element("div", undefined, line.insertCell(), "ge-os-item-actions");
    const more = button(actions, "Detalhes", () => {
      lineDetails.hidden = !lineDetails.hidden;
      more.setAttribute("aria-expanded", String(!lineDetails.hidden));
    });
    more.setAttribute("aria-expanded", "false");
    button(actions, "Remover", () => {
      entries.delete(line);
      line.remove();
      lineDetails.remove();
      if (!entries.size) add();
      markChanged();
    }).setAttribute("aria-label", pieces ? "Remover peça" : "Remover serviço");
    const options = element("div", undefined, itemOptions, "ge-os-form-row");
    const listPrice = amount(ui, options, "Preço de lista (R$)", row.precoLista);
    const discount = amount(ui, options, "Desconto (%)", row.desconto ?? 0, "0.01", 100);

    const render = () => {
      code.textContent = product?.codigo || "—";
      subtotal.textContent = money(round(numeric(quantity) * numeric(price) * (1 - numeric(discount) / 100)));
      quantity.required = price.required = Boolean(product?.id);
    };
    const change = () => { entered = true; render(); markChanged(); };
    const chosen = picker(ui, desc, request, pieces ? "peca" : "servico", "", product, item => {
      product = item;
      if (unit) unit.value = item.unidade ?? unit.value;
      if (item.preco != null && Number.isFinite(Number(item.preco))) price.value = listPrice.value = String(item.preco);
      change();
    });
    chosen.search.addEventListener("input", () => { dirty = true; });
    options.addEventListener("invalid", () => { lineDetails.hidden = false; more.setAttribute("aria-expanded", "true"); }, true);
    for (const field of [quantity, unit, price, listPrice, discount, quote, completed].filter(Boolean)) field.addEventListener("input", change);
    entries.set(line, () => product?.id || entered || chosen.search.value.trim() ? ({
      produto: objectId(product?.id), [count]: numeric(quantity), valorUnitario: numeric(price), desconto: numeric(discount),
      ...(listPrice.value === "" ? {} : { precoLista: numeric(listPrice) }),
      ...(pieces ? { unidade: unit.value } : { orcar: quote.checked, concluido: completed.checked }),
    }) : null);
    render();
  }
  const existing = asArray(order[type]);
  existing.length ? existing.forEach(row => add(row)) : add();
  const actions = element("div", undefined, items, "ge-os-form-add");
  button(actions, pieces ? "+ Adicionar peça" : "+ Adicionar serviço", () => {
    add();
    body.querySelector("tr:nth-last-child(2) input[type=search]")?.focus();
  });
  return {
    get dirty() { return dirty; },
    items: () => [...entries.values()].map(read => read()).filter(Boolean),
  };
}

function formSection(ui, parent, title) {
  const section = ui.element("section", undefined, parent, "ge-os-form-section");
  ui.element("h3", title, section);
  return section;
}

export function installmentPlan(total, schedule, start) {
  const days = schedule.trim().split(/[\s,;]+/).filter(Boolean);
  const cents = Math.round(total * 100);
  if (!digitsDate(start) || !Number.isSafeInteger(cents) || cents <= 0 || !days.length ||
      days.length > 80 || days.length > cents || days.some(day => !/^\d{1,4}$/.test(day) || Number(day) > 3650)) return null;
  const base = Math.floor(cents / days.length);
  const residue = cents % days.length;
  return days.map((day, index) => {
    const date = new Date(start + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + Number(day));
    return { dataVencimento: date.toISOString().slice(0, 10), valor: (base + Number(index < residue)) / 100 };
  });
}

function digitsDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
}

export function orderEditor(ui, parent, order, request, { creation, copying, complements, createContact, operational }) {
  const { element, input, button, money } = ui;
  const contact = { current: order.contato };
  const vendor = { current: order.vendedor };
  const first = formSection(ui, parent, "Cliente e unidade");
  const members = element("div", undefined, first, "ge-os-form-members");
  const customer = picker(ui, members, request, "contato", "Cliente *", contact.current, item => { contact.current = item; });
  if (createContact) {
    const add = button(customer.controls, "+", () => createContact(customer.apply));
    add.setAttribute("aria-label", "Cadastrar cliente");
    add.title = "Cadastrar cliente";
  }
  const seller = picker(ui, members, request, "vendedor", "Vendedor", vendor.current, item => { vendor.current = item; });
  const clearSeller = button(seller.controls, "Limpar", () => seller.apply(null));
  clearSeller.setAttribute("aria-label", "Limpar vendedor");
  clearSeller.hidden = !vendor.current;
  seller.group.addEventListener("change", () => { clearSeller.hidden = !vendor.current; });
  clearSeller.addEventListener("click", () => { clearSeller.hidden = true; });
  const store = referenceId(ui, members, "Loja", order.loja?.id || "");
  store.placeholder = "Código da loja";
  const unit = referenceId(ui, members, "Unidade de negócio", order.loja?.unidadeNegocio?.id || "");
  unit.placeholder = "Código da unidade";

  const overview = formSection(ui, parent, complements ? "Dados e documentos" : "Dados gerais");
  const [general, attachmentPanel] = complements
    ? orderFormTabs(ui, overview, "ge-os-geral", ["Dados gerais", "Anexos"]) : [overview];
  const main = element("div", undefined, general, "ge-os-form-row ge-os-form-overview");
  if (complements) complements.attachments(attachmentPanel);

  const totals = {};
  function updateTotal() {
    const sum = (rows, key) => round(rows.reduce((subtotal, row) => subtotal +
      (row.produto ? round(row[key] * row.valorUnitario * (1 - row.desconto / 100)) : 0), 0));
    totals.pecas = pieces.dirty ? sum(pieces.items(), "quantidade") : Number(order.totalPecas ?? sum(pieces.items(), "quantidade"));
    totals.servicos = services.dirty ? sum(services.items(), "horas") : Number(order.totalServicos ?? sum(services.items(), "horas"));
    const gross = totals.pecas + totals.servicos + numeric(freight);
    totals.value = !pieces.dirty && !services.dirty && freight.value === initialFreight
      && discount.value === initialDiscount && discountType.value === initialDiscountType && order.total != null
      ? Number(order.total) : round(gross - numeric(discount) * (discountType.value === "PERCENTUAL" ? gross / 100 : 1));
    totalPieces.value = money(totals.pecas);
    totalServices.value = money(totals.servicos);
    totalOrder.value = money(totals.value);
    complements?.updateTotals(totals);
  }

  const commissions = complements?.commissions;
  const pieces = createLines(ui, parent, order, request, "pecas", updateTotal, commissions);
  const services = createLines(ui, parent, order, request, "servicos", updateTotal, commissions);
  const details = formSection(ui, parent, "Detalhes da ordem de serviço");
  const overviewFields = element("div", undefined, details, "ge-os-form-row ge-os-form-details");
  const number = input(overviewFields, "Número da OS", "text", "", copying ? "" : order.numero ?? "");
  number.readOnly = true;
  number.placeholder = "Gerado pelo ERP ao salvar";
  const values = element("div", undefined, details, "ge-os-form-row ge-os-form-totals");
  const freight = amount(ui, values, "Frete (R$)", order.valorFrete ?? 0);
  const discount = amount(ui, values, "Desconto", order.desconto?.valor ?? 0);
  const discountType = input(values, "Tipo de desconto", "select", "");
  discountType.add(new Option("Valor (R$)", "REAL"));
  discountType.add(new Option("Percentual (%)", "PERCENTUAL"));
  discountType.value = order.desconto?.unidade === "PERCENTUAL" || order.desconto?.unidade === "%" ? "PERCENTUAL" : "REAL";
  const initialFreight = freight.value, initialDiscount = discount.value, initialDiscountType = discountType.value;
  const readout = label => {
    const field = input(values, label, "text", "");
    field.readOnly = true;
    field.classList.add("ge-os-form-total");
    return field;
  };
  const totalPieces = readout("Total de peças");
  const totalServices = readout("Total de serviços");
  const totalOrder = readout("Total da ordem");
  totalOrder.classList.add("ge-os-form-grand");
  for (const control of [freight, discount, discountType]) control.addEventListener("input", updateTotal);
  updateTotal();
  const notes = element("div", undefined, details, "ge-os-form-row ge-os-form-notes");
  const techPanel = element("div", undefined, details, "ge-os-form-row ge-os-form-tech");
  const changesForDetails = operational({ main, details: overviewFields, notes, tech: techPanel });
  const technical = picker(ui, techPanel, request, "contato", "Técnico da OS", null, item => {
    const ids = techs.value.split(/[,\s]+/).filter(Boolean);
    if (!ids.includes(String(item.id))) techs.value = [...ids, item.id].join(", ");
  });
  technical.search.placeholder = "Buscar técnico no cadastro";
  const techs = input(techPanel, "Códigos dos técnicos vinculados", "text", "", asArray(order.tecnicos).join(", "));
  techs.maxLength = 1500;

  const payment = formSection(ui, parent, "Pagamento");
  const steps = element("div", undefined, payment, "ge-os-form-row ge-os-form-payment");
  const schedule = input(steps, "Condição de pagamento em dias", "text", "");
  schedule.placeholder = "30, 60, 90";
  const day = input(steps, "Data-base das parcelas", "date", "", order.data || "");
  const status = element("p", "", payment, "ge-os-feedback");
  status.setAttribute("role", "status");
  button(steps, "Gerar parcelas", () => {
    const rows = installmentPlan(totals.value, schedule.value, day.value);
    if (!rows) { status.textContent = "Informe a data-base, um total positivo e os intervalos em dias."; return; }
    if (plans.size && !window.confirm("Substituir as parcelas da ficha pelos novos vencimentos?")) return;
    plans.clear();
    installments.replaceChildren();
    rows.forEach(row => addPayment(row));
    status.textContent = "Selecione a forma de pagamento de cada parcela.";
  });
  const category = referenceId(ui, steps, "Categoria", order.categoria?.id || "");
  category.placeholder = "Código da categoria";
  const initial = [store.value, unit.value, category.value, techs.value];
  const installments = element("div", undefined, payment, "ge-os-rows");
  const plans = new Map();
  let dirty = false;

  function addPayment(row = {}, userAction = true) {
    const panel = element("fieldset", undefined, installments, "ge-os-form-row ge-os-form-installment");
    element("legend", "Parcela", panel);
    let method = row.formaPagamento;
    picker(ui, panel, request, "pagamento", "Forma de pagamento", method, item => { method = item; dirty = true; });
    const due = input(panel, "Vencimento", "date", "", row.dataVencimento ?? "");
    due.required = true;
    const amountField = amount(ui, panel, "Valor (R$)", row.valor);
    amountField.required = true;
    amountField.min = "0.01";
    const note = input(panel, "Observações", "text", "", row.observacoes ?? "");
    note.maxLength = 500;
    for (const field of [due, amountField, note]) field.addEventListener("input", () => { dirty = true; });
    button(panel, "Remover parcela", () => { panel.remove(); plans.delete(panel); dirty = true; });
    plans.set(panel, () => ({ formaPagamento: objectId(method?.id), dataVencimento: due.value, valor: numeric(amountField), observacoes: note.value }));
    if (userAction) dirty = true;
  }
  for (const row of asArray(order.parcelas)) addPayment(row, false);
  button(element("div", undefined, payment, "ge-os-form-add"), "+ Adicionar parcela", () => addPayment());
  if (complements) complements.customFields(formSection(ui, parent, "Campos personalizados"));

  return () => {
    const changes = changesForDetails();
    if (!contact.current?.id) { customer.search.focus(); throw Error("Selecione o cliente no cadastro."); }
    if (creation || contact.current.id !== order.contato?.id) changes.contato = objectId(contact.current.id);
    if ((copying && vendor.current?.id) || vendor.current?.id !== order.vendedor?.id) changes.vendedor = objectId(vendor.current?.id);
    if (unit.value && !store.value) throw Error("Informe a loja à qual pertence a unidade de negócio.");
    if ((copying && store.value) || store.value !== initial[0] || unit.value !== initial[1]) {
      changes.loja = store.value ? { id: store.value, ...(unit.value ? { unidadeNegocio: objectId(unit.value) } : {}) } : null;
    }
    if ((copying && category.value) || category.value !== initial[2]) changes.categoria = objectId(category.value);
    if ((copying && techs.value) || techs.value !== initial[3]) changes.tecnicos = techs.value.split(/[,\s]+/).filter(Boolean);
    if (copying || freight.value !== initialFreight) changes.valorFrete = numeric(freight);
    if (copying || discount.value !== initialDiscount || discountType.value !== initialDiscountType) {
      changes.desconto = { valor: numeric(discount), unidade: discountType.value };
    }
    for (const [key, state] of [["pecas", pieces], ["servicos", services]]) {
      if (state.dirty || copying) {
        const items = state.items();
        if (items.some(row => !row.produto)) throw Error("Selecione um cadastro para cada peça ou serviço preenchido.");
        changes[key] = items;
      }
    }
    if (dirty) {
      changes.parcelas = [...plans.values()].map(read => read());
      if (changes.parcelas.some(row => !row.formaPagamento)) throw Error("Selecione a forma de pagamento de cada parcela.");
    }
    return changes;
  };
}

const attachmentTypes = new Set(["application/pdf", "image/png", "image/jpeg"]);

export function newOrderComplements(ui) {
  const { element, input, button, money } = ui;
  const files = new Map();
  const commissions = new Map();
  const fields = new Map();
  let totals = {};

  return {
    attachments(parent) {
      const selector = input(parent, "Anexar PDF, PNG ou JPEG", "file", "");
      selector.multiple = true;
      selector.accept = [...attachmentTypes].join(",");
      const notice = element("p", "", parent, "ge-os-feedback");
      notice.setAttribute("role", "status");
      const list = element("ul", undefined, parent, "ge-os-attachments");
      selector.addEventListener("change", () => {
        notice.textContent = "";
        for (const file of selector.files) {
          const key = [file.name, file.size, file.lastModified].join("/");
          if (files.has(key)) continue;
          if (files.size >= 20) { notice.textContent = "Limite de 20 arquivos por ordem."; break; }
          if (!attachmentTypes.has(file.type) || file.size > 5 * 1024 * 1024) {
            notice.textContent = "Use arquivos PDF, PNG ou JPEG de até 5 MB cada.";
            continue;
          }
          const item = element("li", file.name, list);
          button(item, "Remover", () => { files.delete(key); item.remove(); });
          files.set(key, file);
        }
        selector.value = "";
      });
    },
    commissions(parent, type) {
      const rows = element("div", undefined, parent, "ge-os-rows");
      const commands = element("div", undefined, parent, "ge-os-form-add");
      button(commands, "+ Adicionar comissão", () => {
        if (commissions.size >= 40) { window.alert("Limite de 40 comissões por ordem."); return; }
        const row = element("div", undefined, rows, "ge-os-form-row ge-os-form-complement");
        const owner = input(row, "Responsável", "text", "");
        owner.maxLength = 120;
        owner.required = true;
        const rate = amount(ui, row, "Percentual (%)", 0, "0.01", 100);
        const amountField = input(row, "Valor calculado", "text", "");
        amountField.readOnly = true;
        const update = () => { amountField.value = money(Number(totals[type] ?? 0) * numeric(rate) / 100); };
        rate.addEventListener("input", update);
        update();
        button(row, "Remover", () => { commissions.delete(row); row.remove(); });
        commissions.set(row, { update, read: () => ({ tipo: type, responsavel: owner.value.trim(), percentual: numeric(rate) }) });
        owner.focus();
      });
    },
    customFields(parent) {
      const rows = element("div", undefined, parent, "ge-os-rows");
      button(element("div", undefined, parent, "ge-os-form-add"), "+ Adicionar campo", () => {
        if (fields.size >= 40) { window.alert("Limite de 40 campos personalizados por ordem."); return; }
        const row = element("div", undefined, rows, "ge-os-form-row ge-os-form-custom");
        const label = input(row, "Nome do campo", "text", "");
        label.maxLength = 120;
        label.required = true;
        const value = input(row, "Valor", "text", "");
        value.maxLength = 2000;
        button(row, "Remover", () => { fields.delete(row); row.remove(); });
        fields.set(row, () => ({ nome: label.value.trim(), valor: value.value }));
        label.focus();
      });
    },
    updateTotals(values) {
      totals = values;
      for (const entry of commissions.values()) entry.update();
    },
    read() {
      const comissoes = [...commissions.values()].map(entry => entry.read());
      const campos = [...fields.values()].map(read => read());
      if (comissoes.some(row => !row.responsavel) || campos.some(row => !row.nome)) {
        throw Error("Confira os responsáveis pelas comissões e os nomes dos campos personalizados.");
      }
      return { data: comissoes.length || campos.length ? { comissoes, campos } : null, files: [...files.values()] };
    },
  };
}

export async function saveNewOrderComplements(id, pending, request) {
  const base = "ordens-servico/" + id;
  if (pending.data) {
    const saved = await request(base + "/complementos");
    const current = { comissoes: saved.comissoes, campos: saved.campos };
    const alreadySaved = JSON.stringify(current) === JSON.stringify(pending.data);
    if (!alreadySaved) {
      if (saved.revisao !== 0) throw Error("A ordem já tem complementos gravados. Confira os dados antes de alterá-los.");
      await request(base + "/complementos", { method: "PUT", body: { ...pending.data, revisao: 0 } });
    }
    pending.data = null;
  }
  while (pending.files.length) {
    const body = new FormData();
    body.append("arquivo", pending.files[0]);
    await request(base + "/anexos?destino=portal", { method: "POST", body });
    pending.files.shift();
  }
}
