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
  const search = input(group, label, "search", "");
  search.maxLength = 100;
  search.placeholder = "Buscar no cadastro";
  const note = element("small", refLabel(selected), group);
  note.setAttribute("role", "status");
  const matches = input(group, "Resultados", "select", "");
  matches.closest("label").hidden = true;
  let results = [];
  const searchButton = button(group, "Buscar", async () => {
    if (searchButton.disabled || search.value.trim().length < 2) {
      note.textContent = "Digite pelo menos dois caracteres.";
      return;
    }
    searchButton.disabled = true;
    matches.closest("label").hidden = true;
    try {
      const term = search.value.trim();
      let { data } = await request(path + type + "?" + new URLSearchParams({ q: term }));
      if (!data.length && ["peca", "servico"].includes(type)) {
        ({ data } = await request(path + type + "?" + new URLSearchParams({ q: term, codigo: "1" })));
      }
      results = data;
      matches.replaceChildren(new Option("Selecione um resultado", ""));
      for (const row of results) matches.add(new Option([row.nome, row.codigo].filter(Boolean).join(" · "), row.id));
      matches.closest("label").hidden = !results.length;
      note.textContent = results.length ? "Selecione um cadastro." : "Nenhum resultado.";
    } catch (error) {
      note.textContent = error.message;
    } finally { searchButton.disabled = false; }
  });
  matches.onchange = () => {
    const item = results.find(row => row.id === matches.value);
    if (!item) return;
    select(item);
    note.textContent = refLabel(item);
    matches.closest("label").hidden = true;
  };
  search.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); searchButton.click(); } });
  return { group, note };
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

function createLines(ui, parent, order, request, type, changed) {
  const { element, section, input, button } = ui;
  const pieces = type === "pecas";
  const count = pieces ? "quantidade" : "horas";
  const box = section(parent, pieces ? "Peças" : "Serviços executados");
  const container = element("div", undefined, box, "ge-os-rows");
  const entries = new Map();
  let dirty = false;
  function markChanged() { dirty = true; changed(); }

  function add(row = {}, userAction = true) {
    const panel = element("fieldset", undefined, container, "ge-os-filters");
    element("legend", pieces ? "Peça" : "Serviço", panel);
    let product = row.produto;
    const quantity = amount(ui, panel, pieces ? "Quantidade" : "Horas", row[count] ?? 1, "0.000001", 1000000);
    quantity.min = "0.000001";
    quantity.required = true;
    const unit = pieces ? input(panel, "Unidade", "text", "", row.unidade ?? "") : undefined;
    if (unit) unit.maxLength = 12;
    const price = amount(ui, panel, "Preço unitário (R$)", row.valorUnitario ?? 0);
    price.required = true;
    const listPrice = amount(ui, panel, "Preço de lista (R$)", row.precoLista);
    const discount = amount(ui, panel, "Desconto (%)", row.desconto ?? 0, "0.01", 100);
    const quote = pieces ? null : input(panel, "Orçar", "checkbox", "");
    const completed = pieces ? null : input(panel, "Concluído", "checkbox", "");
    if (quote) { quote.checked = Boolean(row.orcar); quote.closest("label").className = "ge-os-check"; }
    if (completed) { completed.checked = Boolean(row.concluido); completed.closest("label").className = "ge-os-check"; }
    const chosen = picker(ui, panel, request, pieces ? "peca" : "servico", "Cadastro do item", product, item => {
      product = item;
      if (unit) unit.value = item.unidade ?? unit.value;
      if (item.preco != null && Number.isFinite(Number(item.preco))) price.value = listPrice.value = String(item.preco);
      markChanged();
    });
    panel.prepend(chosen.group);
    button(panel, "Remover item", () => { entries.delete(panel); panel.remove(); markChanged(); });
    for (const field of [quantity, unit, price, listPrice, discount, quote, completed].filter(Boolean)) field.addEventListener("input", markChanged);
    entries.set(panel, () => ({
      produto: objectId(product?.id), [count]: numeric(quantity), valorUnitario: numeric(price), desconto: numeric(discount),
      ...(listPrice.value === "" ? {} : { precoLista: numeric(listPrice) }),
      ...(pieces ? { unidade: unit.value } : { orcar: quote.checked, concluido: completed.checked }),
    }));
    if (userAction) markChanged();
  }
  for (const item of asArray(order[type])) add(item, false);
  button(box, pieces ? "Adicionar peça" : "Adicionar serviço", () => add());
  return {
    get dirty() { return dirty; },
    items: () => [...entries.values()].map(read => read()),
  };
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

export function orderEditor(ui, parent, order, request, creation, copying = false) {
  const { element, section, input, button, money } = ui;
  const contact = { current: order.contato };
  const vendor = { current: order.vendedor };
  const first = section(parent, "Cadastros vinculados");
  const members = element("div", undefined, first, "ge-os-filters");
  picker(ui, members, request, "contato", "Cliente", contact.current, item => { contact.current = item; });
  const seller = picker(ui, members, request, "vendedor", "Vendedor", vendor.current, item => { vendor.current = item; });
  button(seller.group, "Limpar vendedor", () => { vendor.current = null; seller.note.textContent = "Sem vendedor"; });
  const store = referenceId(ui, members, "Código da loja", order.loja?.id || "");
  const unit = referenceId(ui, members, "Código da unidade de negócio", order.loja?.unidadeNegocio?.id || "");
  const category = referenceId(ui, members, "Código da categoria", order.categoria?.id || "");
  const techs = input(members, "Códigos dos técnicos", "text", "", asArray(order.tecnicos).join(", "));
  techs.maxLength = 1500;
  const technical = picker(ui, members, request, "contato", "Buscar técnico no cadastro", null, item => {
    const ids = techs.value.split(/[,\s]+/).filter(Boolean);
    if (!ids.includes(item.id)) techs.value = [...ids, item.id].join(", ");
  });
  technical.note.textContent = "Adicione apenas contatos cadastrados como técnicos.";
  const initial = [store.value, unit.value, category.value, techs.value];

  const totals = {};
  function updateTotal() {
    const sum = (rows, key) => round(rows.reduce((subtotal, row) => subtotal + round(row[key] * row.valorUnitario * (1 - row.desconto / 100)), 0));
    const items = (pieces.dirty ? sum(pieces.items(), "quantidade") : Number(order.totalPecas ?? sum(pieces.items(), "quantidade")))
      + (services.dirty ? sum(services.items(), "horas") : Number(order.totalServicos ?? sum(services.items(), "horas")));
    const gross = items + numeric(freight);
    totals.value = !pieces.dirty && !services.dirty && freight.value === initialFreight
      && discount.value === initialDiscount && discountType.value === initialDiscountType && order.total != null
      ? Number(order.total) : round(gross - numeric(discount) * (discountType.value === "PERCENTUAL" ? gross / 100 : 1));
    total.textContent = "Total da ordem · " + money(totals.value);
  }

  const pieces = createLines(ui, parent, order, request, "pecas", updateTotal);
  const services = createLines(ui, parent, order, request, "servicos", updateTotal);
  const payment = section(parent, "Pagamento");
  const paymentGrid = element("div", undefined, payment, "ge-os-filters");
  const freight = amount(ui, paymentGrid, "Frete (R$)", order.valorFrete ?? 0);
  const discount = amount(ui, paymentGrid, "Desconto", order.desconto?.valor ?? 0);
  const discountType = input(paymentGrid, "Tipo de desconto", "select", "");
  discountType.add(new Option("Valor (R$)", "REAL"));
  discountType.add(new Option("Percentual (%)", "PERCENTUAL"));
  discountType.value = order.desconto?.unidade === "PERCENTUAL" || order.desconto?.unidade === "%" ? "PERCENTUAL" : "REAL";
  const initialFreight = freight.value, initialDiscount = discount.value, initialDiscountType = discountType.value;
  const total = element("p", undefined, payment);
  for (const control of [freight, discount, discountType]) control.addEventListener("input", updateTotal);
  updateTotal();
  const details = element("div", undefined, payment, "ge-os-rows");
  const plans = new Map();
  let dirty = false;
  function addPayment(row = {}, userAction = true) {
    const panel = element("fieldset", undefined, details, "ge-os-filters");
    element("legend", "Parcela", panel);
    let method = row.formaPagamento;
    picker(ui, panel, request, "pagamento", "Forma de pagamento", method, item => { method = item; dirty = true; });
    const day = input(panel, "Vencimento", "date", "", row.dataVencimento ?? "");
    day.required = true;
    const amountField = amount(ui, panel, "Valor (R$)", row.valor);
    amountField.required = true;
    amountField.min = "0.01";
    const note = input(panel, "Observações", "text", "", row.observacoes ?? "");
    note.maxLength = 500;
    for (const field of [day, amountField, note]) field.addEventListener("input", () => { dirty = true; });
    button(panel, "Remover parcela", () => { panel.remove(); plans.delete(panel); dirty = true; });
    plans.set(panel, () => ({ formaPagamento: objectId(method?.id), dataVencimento: day.value, valor: numeric(amountField), observacoes: note.value }));
    if (userAction) dirty = true;
  }
  for (const row of asArray(order.parcelas)) addPayment(row, false);
  const steps = element("div", undefined, payment, "ge-os-filters");
  const schedule = input(steps, "Condição em dias", "text", "");
  schedule.placeholder = "30, 60, 90";
  const day = input(steps, "Data-base das parcelas", "date", "", order.data || "");
  const status = element("p", "", payment, "ge-os-feedback");
  status.setAttribute("role", "status");
  button(steps, "Gerar parcelas", () => {
    const rows = installmentPlan(totals.value, schedule.value, day.value);
    if (!rows) { status.textContent = "Informe a data-base, um total positivo e os intervalos em dias."; return; }
    if (plans.size && !window.confirm("Substituir as parcelas da ficha pelos novos vencimentos?")) return;
    plans.clear();
    details.replaceChildren();
    rows.forEach(row => addPayment(row));
    status.textContent = "Selecione a forma de pagamento de cada parcela.";
  });
  button(payment, "Adicionar parcela", () => addPayment());

  return () => {
    const changes = {};
    if (!contact.current?.id) throw Error("Selecione o cliente no cadastro.");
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
        if (items.some(row => !row.produto)) throw Error("Selecione um cadastro para cada peça ou serviço.");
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
