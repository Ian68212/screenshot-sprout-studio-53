const official = "https://bling.com.br/ordem.servicos.php";
const servicePath = "consulta/ordensServico";
const editPath = "ordens-servico";
const validId = id => /^[1-9]\d{0,17}$/.test(String(id ?? ""));
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") && value !== "0000-00-00"
  ? value.split("-").reverse().join("/") : "—";
const money = value => value != null && value !== "" && Number.isFinite(Number(value))
  ? Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
const name = value => value?.nome || value?.descricao || (validId(value?.id) ? "ID " + value.id : "—");
const marker = /^Rodrinoxpro CP [a-f0-9-]{36}$/i;
const publicNotes = notes => String(notes ?? "").split(/\r?\n/).filter(line => !marker.test(line)).join("\n");

const dateFields = [
  ["data", "Entrada"], ["dataPrevista", "Previsão"], ["dataConclusao", "Conclusão"], ["dataSaida", "Saída"],
];
const textFields = [
  ["equipamento", "Origem / sigla ou equipamento"], ["numeroSerieEquipamento", "Número de série"], ["tecnico", "Técnico"],
  ["descricaoProblema", "Problema", true], ["observacoes", "Observações do recebimento", true],
  ["observacoesServico", "Observações do serviço", true], ["observacoesInternas", "Observações internas", true],
  ["garantia", "Termos da garantia", true],
];
const dateKeys = new Set(dateFields.map(([key]) => key));

function element(tag, text, parent, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

function button(parent, label, callback, primary = false) {
  const control = element("button", label, parent, primary ? "ge-os-primary" : "");
  control.type = "button";
  control.onclick = callback;
  return control;
}

function nativeLink(parent, label, fragment, primary = false) {
  const link = element("a", label, parent, primary ? "ge-os-primary" : "ge-os-link");
  link.href = official + "#" + fragment;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
}

function input(parent, label, type, key, value = "") {
  const wrapper = element("label", label, parent);
  const control = element(type === "textarea" || type === "select" ? type : "input", undefined, wrapper);
  if (control.tagName === "INPUT") control.type = type;
  control.name = key;
  control.value = value;
  return control;
}

function table(parent, columns, rows, empty) {
  if (!rows.length) {
    element("p", empty, parent, "ge-os-empty");
    return null;
  }
  const area = element("div", undefined, parent, "ge-os-table-wrap");
  const grid = element("table", undefined, area);
  const heading = grid.createTHead().insertRow();
  columns.forEach(label => {
    const th = element("th", label, heading);
    th.scope = "col";
  });
  return grid.createTBody();
}

function section(parent, title) {
  const card = element("section", undefined, parent, "ge-os-card");
  element("h3", title, card);
  return card;
}

function facts(parent, entries) {
  const list = element("dl", undefined, parent, "ge-os-facts");
  for (const [label, value] of entries) {
    const pair = element("div", undefined, list);
    element("dt", label, pair);
    element("dd", value === undefined || value === null || value === "" ? "—" : value, pair);
  }
}

function populateLines(parent, columns, rows, empty) {
  const body = table(parent, columns, rows, empty);
  if (!body) return;
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value ?? "—";
  }
}

function pieceTotal(row) {
  if (row.quantidade == null || row.valorUnitario == null) return "—";
  const discount = Number(row.desconto ?? 0);
  return money(Number(row.quantidade) * Number(row.valorUnitario) * (1 - discount / 100));
}

function drawDetail(view, data, id) {
  const general = section(view, "Dados da ordem");
  facts(general, [
    ["Cliente", name(data.contato)], ["Vendedor", name(data.vendedor)], ["Loja", name(data.loja)],
    ["Unidade de negócio", name(data.loja?.unidadeNegocio)], ["Categoria", name(data.categoria)],
    ["Técnico", data.tecnico], ["Técnicos vinculados", Array.isArray(data.tecnicos) && data.tecnicos.join(", ") || "—"],
    ["Origem / sigla ou equipamento", data.equipamento], ["Número de série", data.numeroSerieEquipamento],
    ...dateFields.map(([key, label]) => [label, date(data[key])]),
    ["Hora de início", data.horaInicio], ["Hora de fim", data.horaFim], ["ID no Bling", id],
  ]);
  const diagnosis = section(view, "Diagnóstico e observações");
  const details = element("div", undefined, diagnosis, "ge-os-notes");
  for (const [key, label] of textFields.filter(([, , expanded]) => expanded)) {
    const field = element("div", undefined, details);
    element("h4", label, field);
    element("p", key === "observacoesInternas" ? publicNotes(data[key]) || "—" : data[key] || "—", field);
  }
  facts(diagnosis, [["Garantia em dias", data.diasGarantia]]);
  const asArray = list => Array.isArray(list) ? list : [];
  const pieces = section(view, "Peças");
  populateLines(pieces, ["Descrição", "Código", "Quantidade", "Un.", "Preço de lista", "Preço unitário", "Desconto", "Subtotal"],
    asArray(data.pecas).map(row => [name(row.produto), row.produto?.codigo, row.quantidade, row.unidade,
      money(row.precoLista), money(row.valorUnitario), row.desconto == null ? "—" : row.desconto + "%", pieceTotal(row)]),
    "Nenhuma peça registrada nesta ordem.");
  const services = section(view, "Serviços");
  populateLines(services, ["Descrição", "Código", "Horas", "Preço de lista", "Preço unitário", "Desconto", "Total", "Orçar", "Concluído"],
    asArray(data.servicos).map(row => [name(row.produto), row.produto?.codigo, row.horas, money(row.precoLista), money(row.valorUnitario),
      row.desconto == null ? "—" : row.desconto + "%", money(row.valorTotal), row.orcar ? "Sim" : "—", row.concluido ? "Sim" : "—"]),
    "Nenhum serviço registrado nesta ordem.");
  const billing = section(view, "Valores e pagamento");
  facts(billing, [
    ["Peças", money(data.totalPecas)], ["Serviços", money(data.totalServicos)], ["Frete", money(data.valorFrete)],
    ["Desconto", data.desconto?.valor == null ? "—" : data.desconto.unidade === "%" ? data.desconto.valor + "%" : money(data.desconto.valor)],
    ["Total da ordem", money(data.total)], ["Orçar", data.orcar == null ? "—" : data.orcar ? "Sim" : "Não"],
    ["Orçado", data.orcado == null ? "—" : data.orcado ? "Sim" : "Não"],
    ["NF vinculada", validId(data.idNotaFiscal) ? data.idNotaFiscal : "—"],
    ["NFS-e vinculada", validId(data.idNotaServico) ? data.idNotaServico : "—"],
    ["Documento de origem", validId(data.idOrigem) ? data.idOrigem : "—"],
  ]);
  const payments = element("div", undefined, billing, "ge-os-payments");
  element("h4", "Parcelas", payments);
  populateLines(payments, ["Vencimento", "Forma de pagamento", "Valor", "Observações"],
    asArray(data.parcelas).map(row => [date(row.dataVencimento), name(row.formaPagamento), money(row.valor), row.observacoes]),
    "Nenhuma parcela registrada nesta ordem.");
}

function drawEdit(parent, data) {
  const fields = {};
  const initial = {};
  const grid = element("div", undefined, parent, "ge-os-edit");
  const definitions = [
    ...dateFields.map(([key, label]) => [key, label, "date"]),
    ["horaInicio", "Hora de início", "time"], ["horaFim", "Hora de fim", "time"], ["diasGarantia", "Garantia em dias", "number"],
    ...textFields.map(([key, label, expanded]) => [key, label, expanded ? "textarea" : "text"]),
    ["orcar", "Orçar", "checkbox"], ["orcado", "Orçado", "checkbox"],
  ];
  const valueOf = field => {
    if (field.type === "checkbox") return field.checked;
    if (field.type === "number") return field.value === "" ? 0 : Number(field.value);
    if (field.type === "time" && field.value.length === 5) return field.value + ":00";
    return field.value;
  };
  for (const [key, label, type] of definitions) {
    const value = key === "observacoesInternas" ? publicNotes(data[key]) : String(data[key] ?? "");
    const field = fields[key] = input(grid, label, type, key, type === "checkbox" ? "" : value);
    if (type === "time") field.step = "1";
    if (type === "checkbox") {
      field.checked = data[key] === true || data[key] === 1;
      field.closest("label").className = "ge-os-check";
    }
    if (type === "number") {
      field.min = "0";
      field.max = "36500";
    }
    if (type === "textarea" || type === "text") field.maxLength = 16000;
    if (type === "textarea") field.closest("label").className = "ge-os-wide";
    initial[key] = valueOf(field);
  }
  return () => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, valueOf(field)])
    .filter(([key, value]) => initial[key] !== value));
}

export function mountServiceOrders(view, { request, can, openId }) {
  let sequence = 0;
  let page = 1;
  let currentId;
  let filters = new URLSearchParams();
  let previousRows = [];
  let shownFilters = false;
  const statusOptions = (select, list, current) => {
    select.replaceChildren(new Option("Selecione", ""));
    for (const item of list) select.add(new Option(item.nome, item.id));
    select.value = current || "";
  };
  const alive = seq => view.isConnected && seq === sequence;

  async function readDetail(id, feedback, seq) {
    for (let retry = 0; ; retry++) {
      try {
        return await request(servicePath + "/" + id);
      } catch (error) {
        const seconds = error.retryAfter ?? "2";
        const duration = /^\d+$/.test(seconds) ? Number(seconds) * 1000 : Date.parse(seconds) - Date.now();
        if (!alive(seq) || error.status !== 429 || retry >= 2 || !Number.isFinite(duration) || duration > 10000) throw error;
        feedback.textContent = "O Bling limitou as consultas. Tentando de novo em instantes…";
        await new Promise(resolve => setTimeout(resolve, Math.max(1000, duration)));
        if (!alive(seq)) return null;
      }
    }
  }

  function top(title, description) {
    const header = element("header", undefined, view, "ge-os-header");
    const heading = element("div", undefined, header);
    element("h2", title, heading);
    if (description) element("p", description, heading);
    return element("div", undefined, header, "ge-os-actions");
  }

  function displayStatus(parent, data, id, seq) {
    const info = element("div", undefined, parent, "ge-os-state");
    element("span", name(data.situacao), info, "ge-os-badge");
    if (!can("vendas.editar_os")) return;
    const trigger = button(info, "Alterar situação", async () => {
      trigger.disabled = true;
      note.textContent = "Consultando situações…";
      try {
        const { data: options } = await request(editPath + "/situacoes");
        if (!alive(seq)) return;
        if (!options.length) {
          note.textContent = "As situações da empresa estão disponíveis na ordem aberta no Bling.";
          trigger.disabled = false;
          return;
        }
        const form = element("form", undefined, info, "ge-os-actions");
        const select = input(form, "Nova situação", "select", "situacao");
        statusOptions(select, options, data.situacao?.id);
        select.required = true;
        const apply = element("button", "Confirmar situação", form, "ge-os-primary");
        apply.type = "submit";
        note.textContent = "";
        form.onsubmit = async event => {
          event.preventDefault();
          if (apply.disabled || !select.value) return;
          apply.disabled = true;
          select.disabled = true;
          note.textContent = "Salvando situação…";
          try {
            const { aviso } = await request(editPath + "/" + id + "/situacao", { method: "PATCH", body: { situacao: select.value } });
            if (alive(seq)) await open(id, aviso || "Situação atualizada no Bling.");
          } catch (error) {
            if (alive(seq)) note.textContent = error.message;
          } finally {
            apply.disabled = false;
            select.disabled = false;
          }
        };
      } catch (error) {
        note.textContent = error.message;
        trigger.disabled = false;
      }
    });
    const note = element("p", "", info, "ge-os-feedback");
    note.setAttribute("role", "status");
  }

  async function edit(id) {
    const seq = ++sequence;
    view.replaceChildren();
    const actions = top("Editar ordem de serviço", "Dados operacionais");
    button(actions, "Cancelar", () => open(id));
    nativeLink(actions, "Abrir no Bling", "edit/" + id);
    const feedback = element("p", "Consultando a versão atual no Bling…", view, "ge-os-feedback");
    feedback.setAttribute("role", "status");
    try {
      const { data, versao } = await request(editPath + "/" + id + "/edicao");
      if (!alive(seq)) return;
      const card = section(view, "OS " + (data.numero || id) + " · " + name(data.contato));
      const form = element("form", undefined, card);
      const changes = drawEdit(form, data);
      const formActions = element("div", undefined, form, "ge-os-actions");
      const save = element("button", "Salvar alterações", formActions, "ge-os-primary");
      save.type = "submit";
      feedback.textContent = "";
      form.onsubmit = async event => {
        event.preventDefault();
        if (save.disabled) return;
        const dados = changes();
        if (!Object.keys(dados).length) { feedback.textContent = "Altere um campo para salvar."; return; }
        save.disabled = true;
        feedback.textContent = "Salvando a ordem no Bling…";
        try {
          const { aviso } = await request(editPath + "/" + id, { method: "PATCH", body: { dados, versao } });
          if (alive(seq)) await open(id, aviso || "Ordem atualizada no Bling.");
        } catch (error) {
          if (alive(seq)) feedback.textContent = error.message;
        } finally {
          save.disabled = false;
        }
      };
    } catch (error) {
      if (alive(seq)) feedback.textContent = error.message;
    }
  }

  async function open(id, notice) {
    if (!validId(id)) return;
    currentId = String(id);
    const seq = ++sequence;
    const known = previousRows.find(row => String(row.id) === String(id));
    view.replaceChildren();
    const actions = top("Ordem de serviço" + (known?.numero ? " #" + known.numero : ""), known?.contato?.nome);
    button(actions, "Voltar à lista", () => showList());
    nativeLink(actions, "Abrir no Bling", "edit/" + id);
    const feedback = element("p", "Consultando a ficha completa no Bling…", view, "ge-os-feedback");
    feedback.setAttribute("role", "status");
    try {
      const result = await readDetail(id, feedback, seq);
      if (!alive(seq)) return;
      const data = result?.data;
      if (!data || String(data.id) !== String(id)) throw Error("O Bling retornou uma ficha incompleta.");
      const header = view.querySelector("h2");
      header.textContent = "Ordem de serviço #" + (data.numero || id);
      if (can("vendas.editar_os")) button(actions, "Editar dados", () => edit(id), true);
      feedback.textContent = notice || "";
      displayStatus(view, data, id, seq);
      drawDetail(view, data, id);
      const other = section(view, "Anexos e operações do Bling");
      element("p", "Abra a ordem no Bling para consultar anexos e comissões, editar itens, imprimir ou enviar por e-mail.", other);
      nativeLink(other, "Abrir ordem no Bling", "edit/" + id);
    } catch (error) {
      if (!alive(seq)) return;
      feedback.textContent = error.status === 429
        ? "O Bling ainda está limitando as consultas. Tente atualizar ou abra a ordem diretamente no Bling." : error.message;
      button(actions, "Tentar novamente", () => open(id), true);
      if (known) facts(section(view, "Resumo da lista"), [
        ["Cliente", name(known.contato)], ["Situação", name(known.situacao)],
        ["Entrada", date(known.data)], ["Previsão", date(known.dataPrevista)], ["Total", money(known.total)],
      ]);
    }
  }

  function drawFilters(controls, refresh, seq) {
    const grid = element("div", undefined, controls, "ge-os-filters");
    input(grid, "Número da OS", "search", "numero", filters.get("numero") || "");
    input(grid, "Número de série", "search", "numeroSerie", filters.get("numeroSerie") || "");
    const selected = filters.get("situacao") || "";
    const select = input(grid, "Situação", "select", "situacao");
    select.add(new Option(selected ? "Situação selecionada" : "Todas", selected));
    const load = button(grid, "Carregar situações", async () => {
      load.disabled = true;
      try {
        const { data } = await request(editPath + "/situacoes");
        if (!alive(seq)) return;
        if (!data.length) { load.textContent = "Situações disponíveis no Bling"; return; }
        statusOptions(select, data, select.value);
        select.options[0].textContent = "Todas";
        load.hidden = true;
      } catch (error) {
        if (alive(seq)) {
          load.textContent = "Tentar carregar situações";
          load.title = error.message;
          load.disabled = false;
        }
      }
    });
    const expanded = element("details", undefined, controls, "ge-os-advanced");
    expanded.open = shownFilters;
    expanded.ontoggle = () => { shownFilters = expanded.open; };
    element("summary", "Filtros avançados", expanded);
    const advanced = element("div", undefined, expanded, "ge-os-filters");
    input(advanced, "Cliente (ID Bling)", "text", "idContato", filters.get("idContato") || "").inputMode = "numeric";
    input(advanced, "Vendedor (ID Bling)", "text", "idVendedor", filters.get("idVendedor") || "").inputMode = "numeric";
    for (const [key, label] of [...dateFields, ["dataGarantia", "Garantia"]]) {
      for (const [suffix, cover] of [["Inicial", "de"], ["Final", "até"]]) {
        const filter = key + suffix;
        input(advanced, label + " " + cover, "date", filter, filters.get(filter) || "");
      }
    }
    const actions = element("div", undefined, controls, "ge-os-actions");
    const submit = element("button", "Filtrar", actions, "ge-os-primary");
    submit.type = "submit";
    button(actions, "Limpar", () => { filters = new URLSearchParams(); page = 1; refresh(); });
  }

  async function showList(force = false) {
    currentId = undefined;
    const seq = ++sequence;
    view.replaceChildren();
    const actions = top("Ordens de serviço");
    button(actions, "Atualizar", () => showList(true));
    nativeLink(actions, "Abrir lista no Bling", "list");
    if (can("vendas.criar_os")) nativeLink(actions, "Incluir ordem no Bling", "add", true);
    const controls = element("form", undefined, view, "ge-os-card");
    drawFilters(controls, showList, seq);
    controls.onsubmit = event => {
      event.preventDefault();
      filters = new URLSearchParams([...new FormData(controls)].filter(([, value]) => value));
      page = 1;
      showList();
    };
    const feedback = element("p", "Consultando ordens…", view, "ge-os-feedback");
    feedback.setAttribute("role", "status");
    const params = new URLSearchParams(filters);
    params.set("pagina", page);
    params.set("limite", "20");
    if (force) params.set("atualizar", "1");
    try {
      const result = await request(servicePath + "?" + params);
      if (!alive(seq)) return;
      const rows = previousRows = Array.isArray(result.data) ? result.data : [];
      feedback.textContent = "Página " + page + " · " + rows.length + " registros";
      const grid = table(view, ["Número", "Entrada", "Previsão", "Cliente", "Total", "Situação", "Ações"], rows, "Nenhuma ordem encontrada.");
      for (const item of rows) {
        const row = grid.insertRow();
        for (const value of [item.numero, date(item.data), date(item.dataPrevista), name(item.contato), money(item.total)]) {
          row.insertCell().textContent = value ?? "—";
        }
        element("span", name(item.situacao), row.insertCell(), "ge-os-badge");
        if (validId(item.id)) button(row.insertCell(), "Abrir", () => open(item.id)).setAttribute("aria-label", "Abrir OS " + (item.numero || item.id));
        else row.insertCell().textContent = "—";
      }
      const paging = element("div", undefined, view, "ge-os-actions ge-os-pagination");
      button(paging, "Anterior", () => { page--; showList(); }).disabled = page <= 1;
      button(paging, "Próxima", () => { page++; showList(); }).disabled = !result.hasMore;
    } catch (error) {
      if (alive(seq)) feedback.textContent = error.status === 429 ? "O Bling limitou as consultas. Atualize em instantes." : error.message;
    }
  }

  if (openId) open(openId);
  else showList();
  return { open, showList, refresh: () => currentId ? open(currentId) : showList(true), dispose: () => { sequence++; } };
}
