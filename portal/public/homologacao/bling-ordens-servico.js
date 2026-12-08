export { openOrderContact } from "./ordem-servico-contato.js?v=1";
import { openServiceOperation } from "./ordem-servico-operacoes.js?v=1";
import { newOrderComplements, orderEditor, saveNewOrderComplements } from "./ordem-servico-editor.js?v=formulario-1";
import { mailOrder, mailOrders, orderComplements, orderSummary, printOrder, printOrders } from "./ordem-servico-tools.js?v=3";
import { importOrderHistory } from "./ordem-servico-historico.js?v=1";
import { applyOrderAction, showOrderActions } from "./ordem-servico-acoes.js?v=1";
import { detailFilters, hasLocalFilters, listAllServiceOrders, matchServiceOrders, serviceListParams, serviceListTotals } from "./ordem-servico-lista.js?v=1";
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
const dateRanges = [...dateFields, ["dataGarantia", "Garantia"]];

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
    ["Hora de início", data.horaInicio], ["Hora de fim", data.horaFim], ["ID do registro", id],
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
    ["Desconto", data.desconto?.valor == null ? "—" : ["%", "PERCENTUAL"].includes(data.desconto.unidade) ? data.desconto.valor + "%" : money(data.desconto.valor)],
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

function drawEdit(panels, data, copying = false) {
  const fields = {};
  const initial = {};
  const definitions = [
    ...dateFields.map(([key, label]) => [key, label, "date"]),
    ["horaInicio", "Hora de início", "time"], ["horaFim", "Hora de término", "time"], ["diasGarantia", "Garantia em dias", "number"],
    ...textFields.map(([key, label, expanded]) => [key, label, expanded ? "textarea" : "text"]),
    ["orcar", "Orçar", "checkbox"], ["orcado", "Orçado", "checkbox"],
  ];
  const valueOf = field => {
    if (field.type === "checkbox") return field.checked;
    if (field.type === "number") return field.value === "" ? 0 : Number(field.value);
    if (field.type === "time" && field.value.length === 5) return field.value + ":00";
    return field.value;
  };
  const groups = {
    main: ["equipamento", "numeroSerieEquipamento", "descricaoProblema", "observacoes", "observacoesInternas"],
    details: [...dateFields.map(([key]) => key), "horaInicio", "horaFim", "diasGarantia", "orcar", "orcado", "garantia"],
    notes: ["observacoesServico"],
    tech: ["tecnico"],
  };
  for (const [panel, keys] of Object.entries(groups)) for (const key of keys) {
    const [, label, type] = definitions.find(([field]) => field === key);
    const grid = panels[panel];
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
    if (panel === "main" || panel === "notes") {
      field.closest("label").classList.add("ge-os-form-" + key);
    }
    if (key === "garantia") field.closest("label").classList.add("ge-os-form-warranty");
    initial[key] = valueOf(field);
  }
  return () => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, valueOf(field)])
    .filter(([key, value]) => copying ? value !== "" : initial[key] !== value));
}

const ui = { element, button, input, section, money, date, name };

export function mountServiceOrders(view, { request, can, openId, openRecord, createContact, compact = false }) {
  let sequence = 0;
  let page = 1;
  let currentId;
  let filters = new URLSearchParams();
  let previousRows = [];
  let shownFilters = false;
  let filtersOpen;
  let actionsOpen;
  let situations;
  let loadingSituations;
  let snapshot;
  const selectedRows = new Map();
  const statusOptions = (select, list, current) => {
    select.replaceChildren(new Option("Selecione", ""));
    for (const item of list) select.add(new Option(item.nome, item.id));
    select.value = current || "";
  };
  const alive = seq => view.isConnected && seq === sequence;

  async function readWithRetry(path, feedback, seq) {
    for (let retry = 0; ; retry++) {
      try {
        return await request(path);
      } catch (error) {
        const seconds = error.retryAfter ?? "2";
        const duration = /^\d+$/.test(seconds) ? Number(seconds) * 1000 : Date.parse(seconds) - Date.now();
        if (!alive(seq) || error.status !== 429 || retry >= 2 || !Number.isFinite(duration) || duration > 10000) throw error;
        feedback.textContent = "O ERP pediu uma pausa entre consultas. Tentando de novo em instantes…";
        await new Promise(resolve => setTimeout(resolve, Math.max(1000, duration)));
        if (!alive(seq)) return null;
      }
    }
  }

  const readDetail = (id, feedback, seq) => readWithRetry(servicePath + "/" + id, feedback, seq);

  function top(title, description) {
    const header = element("header", undefined, view, "ge-os-header");
    const heading = element("div", undefined, header);
    element("h2", title, heading);
    if (description) element("p", description, heading);
    return { heading, actions: element("div", undefined, header, "ge-os-actions") };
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
          note.textContent = "A integração não retornou opções de situação.";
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
            if (alive(seq)) await open(id, aviso || "Situação atualizada.");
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

  async function edit(id, copy) {
    const creation = !id;
    if (creation) currentId = undefined;
    const seq = ++sequence;
    view.replaceChildren();
    view.scrollTop = 0;
    const form = element("form", undefined, view, "ge-os-editor ge-os-form");
    const header = element("header", undefined, form, "ge-os-form-header");
    const heading = element("div", undefined, header);
    const title = element("h2", copy ? "Clonar ordem de serviço" : creation ? "Nova ordem de serviço" : "Editar ordem de serviço", heading);
    const listed = creation ? null : previousRows.find(row => String(row.id) === String(id));
    const initialPhoto = listed && photoActions(heading, listed);
    const actions = element("div", undefined, header, "ge-os-actions");
    let savedId;
    const cancel = button(actions, "Cancelar", () => savedId ? open(savedId, "Ordem criada.") : creation ? showList() : open(id));
    const save = element("button", "Salvar", actions, "ge-os-primary");
    save.type = "submit";
    save.disabled = true;
    const status = element("p", creation ? "" : "Consultando a versão atual…", header, "ge-os-feedback");
    status.setAttribute("role", "status");
    try {
      const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short" }).format(new Date());
      const { data, versao } = creation ? { data: copy ? {
        ...copy, data: today(), dataPrevista: "", dataConclusao: "", dataSaida: "", horaInicio: "", horaFim: "",
        parcelas: [], orcado: false, observacoesInternas: "", observacoesServico: "",
        servicos: (copy.servicos ?? []).map(service => ({ ...service, concluido: false })),
      } : { data: today() } } : await request(editPath + "/" + id + "/edicao");
      if (!alive(seq)) return;
      if (!creation) {
        if (String(data?.id) !== String(id)) throw Error("O Bling não confirmou a OS selecionada.");
        title.textContent = "Editar ordem de serviço #" + (data.numero || id);
        if (!initialPhoto || String(listed.numero) !== String(data.numero)) {
          initialPhoto?.remove();
          photoActions(heading, data);
        }
      }
      const body = element("div", undefined, form, "ge-os-form-body");
      const extras = creation && !compact && can("vendas.editar_os") ? newOrderComplements(ui) : null;
      const collect = orderEditor(ui, body, data, request, {
        creation, copying: !!copy, complements: extras,
        createContact: createContact && can("cadastros.criar") ? assign => createContact(item => { if (alive(seq)) assign(item); }) : null,
        operational: panels => drawEdit(panels, data, !!copy),
      });
      status.textContent = "";
      save.disabled = false;
      let requestId;
      let pendingCreation;
      let pendingExtras;
      form.onsubmit = async event => {
        event.preventDefault();
        if (save.disabled) return;
        let dados = pendingCreation;
        if (!savedId && !dados) {
          try {
            dados = collect();
            pendingExtras = extras?.read();
          } catch (error) { status.textContent = error.message; return; }
          if (creation && dados.data === undefined) dados.data = data.data;
          if (!Object.keys(dados).length) { status.textContent = "Altere um campo para salvar."; return; }
        }
        save.disabled = cancel.disabled = true;
        status.textContent = savedId ? "Salvando complementos…" : "Salvando a ordem…";
        try {
          if (!savedId) {
            if (creation) {
              requestId ??= window.crypto.randomUUID();
              pendingCreation = dados;
            }
            const result = creation ? await request(editPath, { method: "POST", body: { dados, requestId } })
              : await request(editPath + "/" + id, { method: "PATCH", body: { dados, versao } });
            if (!alive(seq)) return;
            if (!creation) { await open(id, result.aviso || "Ordem atualizada."); return; }
            if (!validId(result.id)) throw Error("A resposta ainda não confirmou o identificador da ordem.");
            savedId = result.id;
            if (compact) {
              filters = new URLSearchParams();
              page = 1;
            }
          }
          if (pendingExtras?.data || pendingExtras?.files.length) {
            status.textContent = "Ordem criada. Salvando complementos…";
            await saveNewOrderComplements(savedId, pendingExtras, request);
          }
          if (alive(seq)) await open(savedId, "Ordem criada.");
        } catch (error) {
          if (!alive(seq)) return;
          if (savedId) {
            status.textContent = "Ordem criada. Complementos pendentes. " + error.message;
            save.textContent = "Tentar salvar complementos";
            cancel.textContent = "Abrir ordem";
            body.remove();
          } else {
            status.textContent = error.message;
            if (creation && (!error.status || error.status >= 500 || error.pendente)) {
              save.textContent = "Consultar envio";
              body.inert = true;
            } else {
              pendingCreation = undefined;
              body.inert = false;
              save.textContent = "Salvar";
            }
          }
        } finally {
          save.disabled = cancel.disabled = false;
        }
      };
    } catch (error) {
      if (alive(seq)) status.textContent = error.message;
    }
  }

  async function open(id, notice) {
    if (!validId(id)) return;
    currentId = String(id);
    const seq = ++sequence;
    const known = previousRows.find(row => String(row.id) === String(id));
    view.replaceChildren();
    view.scrollTop = 0;
    const { heading, actions } = top("Ordem de serviço" + (known?.numero ? " #" + known.numero : ""), known?.contato?.nome);
    const initialPhoto = known && photoActions(heading, known);
    button(actions, "Voltar à lista", () => showList(compact));
    const feedback = element("p", "Consultando a ficha completa…", view, "ge-os-feedback");
    feedback.setAttribute("role", "status");
    try {
      const result = await readDetail(id, feedback, seq);
      if (!alive(seq)) return;
      const data = result?.data;
      if (!data || String(data.id) !== String(id)) throw Error("O ERP retornou uma ficha incompleta.");
      const header = view.querySelector("h2");
      header.textContent = "Ordem de serviço #" + (data.numero || id);
      if (!initialPhoto || String(known.numero) !== String(data.numero)) {
        initialPhoto?.remove();
        photoActions(heading, data);
      }
      if (compact) {
        if (can("vendas.editar_os")) button(actions, "Editar serviço", () => edit(id));
        feedback.textContent = notice || "";
        drawDetail(view, data, id);
        return;
      }
      button(actions, "Imprimir", () => printOrder(ui, data));
      button(actions, "Enviar por e-mail", () => mailOrder(ui, data, request));
      button(actions, "Mais ações", () => rowActions(data, feedback, seq));
      if (can("vendas.editar_os")) button(actions, "Editar dados", () => edit(id), true);
      feedback.textContent = notice || "";
      displayStatus(view, data, id, seq);
      drawDetail(view, data, id);
      const other = section(view, "Anexos e complementos");
      const additional = element("details", undefined, other);
      element("summary", "Anexos, comissões e campos personalizados", additional);
      additional.ontoggle = () => {
        if (!additional.open || additional.dataset.loaded) return;
        additional.dataset.loaded = "true";
        orderComplements(ui, additional, data, request, can("vendas.editar_os"));
      };
    } catch (error) {
      if (!alive(seq)) return;
      feedback.textContent = error.status === 429
        ? "O ERP ainda está limitando as consultas. Tente atualizar em instantes." : error.message;
      button(actions, "Tentar novamente", () => open(id), true);
      if (known) facts(section(view, "Resumo da lista"), [
        ["Cliente", name(known.contato)], ["Situação", name(known.situacao)],
        ["Entrada", date(known.data)], ["Previsão", date(known.dataPrevista)], ["Total", money(known.total)],
      ]);
    }
  }

  function drawFilters(panel, seq) {
    const fields = element("div", undefined, panel, "ge-os-filter-fields");
    const selected = filters.get("situacao") || "";
    const select = input(fields, "Situação", "select", "situacao");
    select.add(new Option(selected ? "Situação selecionada" : "Todas", selected));
    const load = button(fields, "Carregar situações", loadSituations);
    load.hidden = true;
    const status = element("small", "", fields, "ge-os-feedback");
    status.setAttribute("role", "status");

    async function loadSituations() {
      load.disabled = true;
      status.textContent = "Carregando situações…";
      try {
        loadingSituations ??= request(editPath + "/situacoes").finally(() => { loadingSituations = undefined; });
        const { data } = await loadingSituations;
        if (!data.length) throw Error("O ERP não retornou situações.");
        situations = data;
        if (alive(seq)) setSituations();
      } catch (error) {
        if (alive(seq)) {
          status.textContent = error.message;
          load.hidden = false;
        }
      } finally { load.disabled = false; }
    }

    function setSituations() {
      statusOptions(select, situations, select.value);
      select.options[0].textContent = "Todas";
      load.hidden = true;
      status.textContent = "";
    }

    if (situations) setSituations();
    else loadSituations();
    const sellerSearch = input(fields, "Vendedor", "search", "");
    sellerSearch.placeholder = "Nome do vendedor";
    sellerSearch.maxLength = 100;
    const sellerChoices = input(fields, "Selecione o vendedor", "select", "");
    sellerChoices.closest("label").hidden = true;
    const sellerNote = element("small", "", fields, "ge-os-feedback");
    sellerNote.setAttribute("role", "status");
    const lookup = button(fields, "Buscar vendedor", async () => {
      if (sellerSearch.value.trim().length < 2) { sellerNote.textContent = "Informe ao menos dois caracteres."; return; }
      lookup.disabled = true;
      try {
        const { data } = await request(editPath + "/referencias/vendedor?" + new URLSearchParams({ q: sellerSearch.value.trim() }));
        if (!alive(seq)) return;
        statusOptions(sellerChoices, data, sellerId.value);
        sellerChoices.closest("label").hidden = !data.length;
        sellerNote.textContent = data.length ? "" : "Nenhum vendedor encontrado.";
      } catch (error) { sellerNote.textContent = error.message; }
      finally { lookup.disabled = false; }
    });
    sellerChoices.onchange = () => { sellerId.value = sellerChoices.value; };
    sellerSearch.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); lookup.click(); } });
    for (const [key, label] of [["tecnico", "Técnico"], ["origem", "Origem / sigla"], ["numeroSerie", "Número de série"],
      ["peca", "Peça"], ["servico", "Serviço"]]) {
      const field = input(fields, label, "search", key, filters.get(key) || "");
      field.maxLength = 100;
      if (["peca", "servico"].includes(key)) field.placeholder = "Nome, código ou ID";
    }
    const expanded = element("details", undefined, fields, "ge-os-advanced");
    expanded.open = shownFilters;
    expanded.ontoggle = () => { shownFilters = expanded.open; };
    element("summary", "Datas e códigos", expanded);
    const advanced = element("div", undefined, expanded, "ge-os-filter-fields");
    input(advanced, "Número da OS", "search", "numero", filters.get("numero") || "").maxLength = 100;
    input(advanced, "Cliente (código do cadastro)", "text", "idContato", filters.get("idContato") || "").inputMode = "numeric";
    const sellerId = input(advanced, "Vendedor (código do cadastro)", "text", "idVendedor", filters.get("idVendedor") || "");
    sellerId.inputMode = "numeric";
    for (const [key, label] of dateRanges) {
      for (const [suffix, cover] of [["Inicial", "de"], ["Final", "até"]]) {
        const filter = key + suffix;
        input(advanced, label + " " + cover, "date", filter, filters.get(filter) || "");
      }
    }
    const actions = element("div", undefined, panel, "ge-os-filter-buttons");
    const submit = element("button", "Filtrar", actions, "ge-os-primary");
    submit.type = "submit";
    button(actions, "Limpar filtros", () => { filters = new URLSearchParams(); selectedRows.clear(); page = 1; showList(); });
    return () => {
      panel.open = true;
      expanded.open = true;
      const from = advanced.querySelector("[type=date]");
      from.focus();
      try { from.showPicker?.(); } catch { /* O campo fica em foco quando o seletor nativo estiver indisponível. */ }
    };
  }

  async function fullDetails(rows, feedback, seq) {
    const details = [];
    for (const [index, row] of rows.entries()) {
      if (!alive(seq)) return null;
      feedback.textContent = "Consultando ficha " + (index + 1) + " de " + rows.length + "…";
      const result = await readDetail(row.id, feedback, seq);
      if (!alive(seq)) return null;
      if (String(result?.data?.id) !== String(row.id)) throw Error("Não foi possível consultar a OS #" + (row.numero || row.id) + ".");
      details.push(result.data);
    }
    feedback.textContent = "";
    return details;
  }

  function orderOperations(rows, feedback, seq, batch = false) {
    async function prepare(action) {
      if (rows.length > 20) { feedback.textContent = "Selecione até 20 ordens por operação."; return; }
      try {
        const details = await fullDetails(rows, feedback, seq);
        if (details) action(details);
      } catch (error) { if (alive(seq)) feedback.textContent = error.message; }
    }
    function apply(action) {
      if (rows.length > 20) { feedback.textContent = "Selecione até 20 ordens por operação."; return; }
      applyOrderAction(ui, rows, request, action, processed => {
        for (const id of processed) selectedRows.delete(id);
        if (alive(seq)) showList(true);
      });
    }
    const available = [
      ["imprimir", batch ? "Imprimir ordens selecionadas" : "Imprimir ordem", () => prepare(data => printOrders(ui, data, "ordens"))],
      ["etiquetas", "Imprimir etiquetas", () => prepare(data => printOrders(ui, data, "etiquetas"))],
      ["via", "Imprimir via do técnico", () => prepare(data => printOrders(ui, data, "tecnico"))],
      ["email", batch ? "Enviar selecionadas por e-mail" : "Enviar por e-mail", () => prepare(data => data.length === 1 ? mailOrder(ui, data[0], request) : mailOrders(ui, data, request, can("cadastros.ver")))],
    ];
    const openOperation = action => openServiceOperation(ui, rows, action, request, openRecord);
    if (rows.length === 1) {
      if (can("financeiro.incluir")) available.push(["contas", "Lançar contas a receber", () => openOperation("contas")]);
      if (can("estoque.movimentar")) available.push(["estoque", "Lançar saída de peças", () => openOperation("estoque")]);
      if (can("financeiro.ver")) available.push(["boletos", "Consultar boletos", () => openOperation("boletos")]);
      if (["financeiro", "estoque", "fiscal"].some(area => can(area + ".ver"))) {
        available.push(["historico", "Histórico de operações", () => openOperation("historico")]);
      }
    }
    if (can("fiscal.incluir")) available.push(["nfe", rows.length === 1 || !batch ? "Gerar NF-e" : "Agrupar em uma NF-e", () => openOperation("nfe")]);
    if (can("fiscal.incluir_nfce")) available.push(["nfce", rows.length === 1 || !batch ? "Gerar NFC-e" : "Agrupar em uma NFC-e", () => openOperation("nfce")]);
    if (can("vendas.editar_os")) available.push(["situacao", "Mudar situação", () => apply("situacao")]);
    if (can("vendas.excluir_os")) available.push(["excluir", "Excluir", () => apply("excluir")]);
    return available;
  }

  function rowActions(row, feedback, seq) {
    const menu = [["Abrir ficha", () => open(row.id)], ...orderOperations([row], feedback, seq).map(([, label, run]) => [label, run])];
    const atendimento = document.querySelector('[data-tab="atendimento"]');
    if (atendimento && !atendimento.hidden && window.abrirAtendimentoComOrdem) {
      menu.push(["Preparar envio por WhatsApp", async () => {
        try {
          const [data] = await fullDetails([row], feedback, seq) ?? [];
          if (!data) return;
          const texto = "Rodrinoxpro\n" + orderSummary(data, ui).map(([label, value]) => label + " · " + value).join("\n");
          if (!window.abrirAtendimentoComOrdem({ texto, cliente: name(data.contato) })) {
            feedback.textContent = "A Central de Atendimento está indisponível ou o resumo excede o tamanho permitido.";
          }
        } catch (error) { if (alive(seq)) feedback.textContent = error.message; }
      }]);
    }
    if (can("vendas.editar_os")) menu.push(["Editar ordem", () => edit(row.id)]);
    if (can("vendas.criar_os")) menu.push(["Clonar ordem", async () => {
      try {
        const data = await fullDetails([row], feedback, seq);
        if (data) edit(undefined, data[0]);
      } catch (error) { if (alive(seq)) feedback.textContent = error.message; }
    }]);
    showOrderActions(ui, row, menu);
  }

  function selectionTools(panel, actionsBar, feedback, seq) {
    const controls = [];
    const count = element("p", "", panel, "ge-os-batch-count");
    count.setAttribute("aria-live", "polite");
    const actions = element("div", undefined, panel, "ge-os-batch-actions");
    const more = element("details", undefined, panel, "ge-os-more-actions");
    more.open = true;
    element("summary", "Mais ações", more);
    const extra = element("div", undefined, more, "ge-os-batch-actions");
    if (can("vendas.editar_os")) button(more, "Importar histórico", () => importOrderHistory(ui, request));
    const print = button(actionsBar, "Imprimir", () => runCommand("imprimir"));
    print.setAttribute("aria-label", "Imprimir ordens selecionadas");
    const remove = can("vendas.excluir_os") ? button(actionsBar, "Excluir", () => runCommand("excluir")) : null;
    remove?.setAttribute("aria-label", "Excluir ordens selecionadas");
    const selectAll = element("input");
    selectAll.type = "checkbox";
    selectAll.setAttribute("aria-label", "Selecionar ordens desta página");
    let rows = [];
    let commands = new Map();

    function runCommand(id) {
      if (selectedRows.size) commands.get(id)?.run();
    }

    function addCommand(parent, id) {
      const command = commands.get(id);
      if (!command) return;
      const item = button(parent, command.label, () => runCommand(id));
      item.disabled = !selectedRows.size;
    }

    const update = () => {
      const onPage = rows.filter(row => selectedRows.has(String(row.id))).length;
      selectAll.checked = !!rows.length && onPage === rows.length;
      selectAll.indeterminate = onPage > 0 && onPage < rows.length;
      for (const [id, input] of controls) input.checked = selectedRows.has(id);
      count.textContent = selectedRows.size + (selectedRows.size === 1 ? " selecionada" : " selecionadas");
      panel.querySelector("summary").textContent = selectedRows.size ? "Ações da seleção · " + selectedRows.size : "Ações da seleção";
      print.disabled = !selectedRows.size;
      if (remove) remove.disabled = !selectedRows.size;
      commands = new Map(orderOperations([...selectedRows.values()], feedback, seq, true).map(([id, label, run]) => [id, { label, run }]));
      actions.replaceChildren();
      extra.replaceChildren();
      for (const id of ["imprimir", "situacao", "etiquetas", "email"]) addCommand(actions, id);
      for (const id of ["via", "nfe", "nfce", "contas", "estoque", "boletos", "historico"]) addCommand(extra, id);
      if (selectedRows.size) button(extra, "Limpar seleção", () => { selectedRows.clear(); update(); });
    };
    selectAll.onchange = () => {
      for (const row of rows) {
        const id = String(row.id);
        if (selectAll.checked) selectedRows.set(id, row);
        else selectedRows.delete(id);
      }
      update();
    };
    return {
      selectAll, update,
      setRows(records) { rows = records.filter(row => validId(row.id)); },
      add(parent, row) {
        if (!validId(row.id)) return;
        const id = String(row.id);
        const check = element("input", undefined, parent);
        check.type = "checkbox";
        check.setAttribute("aria-label", "Selecionar OS " + (row.numero || id));
        controls.push([id, check]);
        check.onchange = () => {
          if (check.checked) selectedRows.set(id, row);
          else selectedRows.delete(id);
          update();
        };
      },
    };
  }

  async function completeList(feedback, seq, force) {
    const key = filters.toString();
    if (!force && snapshot?.key === key && Date.now() - snapshot.timestamp < 120000) return snapshot.rows;
    const active = () => alive(seq);
    const read = (path) => readWithRetry(path, feedback, seq);
    const rows = await listAllServiceOrders(read, filters, active, () => {}, force);
    if (!rows || !active()) return null;
    const filtered = hasLocalFilters(filters) ? await matchServiceOrders({
      rows, filters, active,
      detail: async id => {
        const result = await readDetail(id, feedback, seq);
        if (!result?.data && active()) throw Error("O detalhe de uma ordem não pôde ser consultado.");
        return result?.data ?? {};
      },
      contact: async id => {
        if (!can("cadastros.ver")) throw Error("A pesquisa por e-mail, CEP ou documento exige acesso ao cadastro de contatos.");
        const result = await read("consulta/contatos/" + id);
        if (!result?.data && active()) throw Error("O cadastro de um cliente não pôde ser consultado.");
        return result?.data ?? {};
      },
      progress: (number, count) => {
        if (detailFilters.some(field => filters.get(field))) feedback.textContent = "Conferindo ordem " + number + " de " + count + "…";
      },
    }) : rows;
    if (filtered && active()) snapshot = { key, rows: filtered, timestamp: Date.now() };
    return filtered;
  }

  function photoActions(parent, row) {
    if (!can("vendas.editar_os") || !validId(row.id) || !validId(row.numero)) return;
    const actions = element("div", undefined, parent, "ge-os-photo-actions");
    if (/\bRodrinoxOSFoto\/1\b/.test(navigator.userAgent)) {
      for (const [source, label] of [["camera", "Anexar foto"], ["galeria", "Escolher da galeria"]]) {
        const link = element("a", label, actions, source === "camera" ? "ge-os-link ge-os-primary" : "ge-os-link");
        link.href = "rodrinox-os://foto?" + new URLSearchParams({ id: row.id, numero: row.numero, origem: source });
        link.setAttribute("aria-label", label + " na OS " + row.numero);
      }
    } else {
      const attach = button(actions, "Anexar foto", () => showPhotoOptions(row), true);
      attach.setAttribute("aria-label", "Anexar foto na OS " + row.numero);
    }
    return actions;
  }

  function showPhotoOptions(row) {
    const dialog = element("dialog", undefined, view, "ge-os-photo-dialog");
    dialog.setAttribute("aria-label", "Anexar foto na OS " + row.numero);
    element("h3", "Anexar foto · OS " + row.numero, dialog);
    const android = /Android|RodrinoxAndroid/i.test(navigator.userAgent);
    if (android) {
      element("p", "Para tirar a foto aqui e enviá-la ao Bling, instale a versão 1.0.38 do Rodrinox Pro e abra esta ordem pelo aplicativo.", dialog);
      const update = element("a", "Baixar aplicativo com câmera", dialog, "ge-os-link ge-os-primary");
      update.href = "/colaborador/assets/Rodrinox-Pro-1.0.38-98.apk";
      update.download = "Rodrinox-Pro-1.0.38-98.apk";
    } else {
      element("p", "Abra esta ordem no Bling e escolha Anexos para selecionar a foto.", dialog);
    }
    const bling = element("a", "Abrir OS " + row.numero + " no Bling", dialog, "ge-os-link");
    bling.href = "https://www.bling.com.br/ordem.servicos.php#edit/" + row.id;
    bling.target = "_blank";
    bling.rel = "noopener noreferrer";
    button(dialog, "Fechar", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  async function compactList(seq, force) {
    const form = element("form", undefined, view, "ge-os-quick-search");
    const field = input(form, "Número da OS", "search", "numero", filters.get("numero") || "");
    field.inputMode = "numeric";
    field.placeholder = "Buscar por número";
    field.maxLength = 18;
    const search = element("button", "Buscar", form);
    search.type = "submit";
    if (filters.has("numero")) button(form, "Limpar", () => { filters.delete("numero"); page = 1; showList(); });
    button(form, "Atualizar", () => showList(true));
    if (can("vendas.criar_os")) button(form, "Nova ordem", () => edit(), true);
    form.onsubmit = event => {
      event.preventDefault();
      const term = field.value.trim();
      if (term) filters.set("numero", term);
      else filters.delete("numero");
      page = 1;
      showList();
    };
    const feedback = element("p", "Consultando o Bling…", view, "ge-os-feedback");
    feedback.setAttribute("role", "status");
    const params = new URLSearchParams(filters);
    params.set("pagina", page);
    params.set("limite", 20);
    if (force) params.set("atualizar", "1");
    try {
      const result = await readWithRetry(servicePath + "?" + params, feedback, seq);
      if (!alive(seq)) return;
      if (!Array.isArray(result?.data)) throw Error("O Bling não retornou a lista de ordens.");
      previousRows = result.data;
      feedback.textContent = previousRows.length ? "Página " + page : "Nenhuma ordem encontrada.";
      const list = element("div", undefined, view, "ge-os-quick-list");
      for (const row of previousRows) {
        if (!validId(row.id)) continue;
        const card = element("article", undefined, list, "ge-os-card");
        const number = row.numero || row.id;
        const heading = element("h3", undefined, card);
        button(heading, "OS " + number, () => open(row.id));
        photoActions(card, row);
        element("p", name(row.contato), card);
        element("small", [date(row.data), name(row.situacao)].join(" · "), card);
      }
      const paging = element("div", undefined, view, "ge-os-actions");
      button(paging, "Anterior", () => { page--; showList(); }).disabled = page === 1;
      button(paging, "Próxima", () => { page++; showList(); }).disabled = !result.hasMore;
    } catch (error) {
      if (alive(seq)) feedback.textContent = error.message;
    }
  }

  async function showList(force = false) {
    currentId = undefined;
    const seq = ++sequence;
    if (force) snapshot = undefined;
    view.replaceChildren();
    view.scrollTop = 0;
    if (compact) return compactList(seq, force);
    const style = window.getComputedStyle(view);
    const contentWidth = view.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const wide = contentWidth >= 1050;
    const controls = element("form", undefined, view, "ge-os-list-layout");
    const head = element("header", undefined, controls, "ge-os-list-heading");
    const title = element("div", undefined, head, "ge-os-list-title");
    element("h2", "Ordens de serviço", title);
    const store = input(title, "Loja (código)", "text", "loja", filters.get("loja") || "");
    store.placeholder = "Todas as lojas";
    store.pattern = "[0-9]{1,18}";
    store.inputMode = "numeric";
    if (can("vendas.criar_os")) button(head, "Nova ordem", () => edit(), true);

    const filterPanel = element("details", undefined, controls, "ge-os-filter-rail");
    filterPanel.open = filtersOpen ?? wide;
    filterPanel.ontoggle = () => { if (alive(seq)) filtersOpen = filterPanel.open; };
    element("summary", "Filtros", filterPanel);
    const openDates = drawFilters(filterPanel, seq);
    controls.onsubmit = event => {
      event.preventDefault();
      filters = new URLSearchParams([...new FormData(controls)].filter(([key]) => key)
        .map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      selectedRows.clear();
      page = 1;
      if (!wide) filtersOpen = false;
      showList();
    };

    const center = element("section", undefined, controls, "ge-os-list-center");
    center.setAttribute("aria-label", "Lista de ordens de serviço");
    const toolbar = element("div", undefined, center, "ge-os-list-toolbar");
    const searchTools = element("div", undefined, toolbar, "ge-os-list-search");
    const search = input(searchTools, "Pesquisar ordens", "search", "busca", filters.get("busca") || "");
    search.placeholder = "Nome, e-mail, CEP, CPF/CNPJ ou nº da OS";
    search.maxLength = 100;
    const find = element("button", "Buscar", searchTools, "ge-os-primary");
    find.type = "submit";
    button(searchTools, "Datas", openDates).setAttribute("aria-label", "Filtrar por datas");
    const commands = element("div", undefined, toolbar, "ge-os-actions ge-os-list-commands");
    button(commands, "Atualizar", () => showList(true));
    const chips = element("div", undefined, center, "ge-os-filter-chips");
    const labels = { busca: "Busca", loja: "Loja", situacao: "Situação", numero: "OS", numeroSerie: "Série",
      idContato: "Cliente", idVendedor: "Vendedor", tecnico: "Técnico", origem: "Origem", peca: "Peça", servico: "Serviço" };
    for (const [key, value] of filters) {
      const range = dateRanges.find(([field]) => key === field + "Inicial" || key === field + "Final");
      const label = labels[key] || (range ? range[1] + (key.endsWith("Inicial") ? " de" : " até") : key);
      const selectedSituation = key === "situacao" ? situations?.find(item => String(item.id) === value)?.nome : undefined;
      const chip = button(chips, label + " " + (selectedSituation || (range ? date(value) : value)) + " ×", () => {
        filters.delete(key);
        selectedRows.clear();
        page = 1;
        showList();
      });
      chip.setAttribute("aria-label", "Remover filtro " + label);
    }
    if (!filters.size) element("p", "Nenhum filtro aplicado", chips);
    const feedback = element("p", "Consultando ordens…", center, "ge-os-feedback");
    feedback.setAttribute("role", "status");

    const side = element("aside", undefined, controls, "ge-os-list-side");
    side.setAttribute("aria-label", "Ações e resumo das ordens");
    const actionPanel = element("details", undefined, side, "ge-os-selection-rail");
    actionPanel.open = actionsOpen ?? wide;
    actionPanel.ontoggle = () => { if (alive(seq)) actionsOpen = actionPanel.open; };
    element("summary", "Ações da seleção", actionPanel);
    const selected = selectionTools(actionPanel, commands, feedback, seq);
    selected.update();
    const information = element("section", undefined, side, "ge-os-list-info");
    element("h3", "Resumo das ordens", information);
    const metrics = element("dl", undefined, information, "ge-os-list-metrics");
    const count = element("div", undefined, metrics);
    element("dt", "Quantidade de ordens", count);
    const quantity = element("dd", "—", count);
    const value = element("div", undefined, metrics);
    element("dt", "Valor total", value);
    const total = element("dd", "—", value);
    const totals = element("p", "Calculando totais…", information, "ge-os-feedback");
    totals.setAttribute("role", "status");
    const showTotals = rows => {
      const summary = serviceListTotals(rows);
      quantity.textContent = summary.quantity.toLocaleString("pt-BR");
      total.textContent = money(summary.amount);
      totals.textContent = summary.amount === null ? "Valores incompletos." : "";
    };

    const params = serviceListParams(filters);
    params.set("pagina", page);
    params.set("limite", "20");
    if (force) params.set("atualizar", "1");
    try {
      const local = hasLocalFilters(filters);
      const result = local ? null : await readWithRetry(servicePath + "?" + params, feedback, seq);
      const all = local ? await completeList(feedback, seq, force) : null;
      if (!alive(seq)) return;
      const rows = previousRows = local ? all.slice((page - 1) * 20, page * 20) : result.data;
      const more = local ? page * 20 < all.length : result.hasMore;
      feedback.textContent = "Página " + page + " · " + rows.length + " registros";
      const work = element("div", undefined, center, "ge-os-results");
      selected.setRows(rows);
      const grid = table(work, ["Seleção", "Número", "Entrada", "Previsão", "Cliente", "Total", "Situação", "Ações"], rows, "Nenhuma ordem encontrada.");
      grid?.closest("table").tHead.rows[0].cells[0].replaceChildren(selected.selectAll);
      for (const item of rows) {
        const row = grid.insertRow();
        selected.add(row.insertCell(), item);
        const number = row.insertCell();
        if (validId(item.id)) {
          const openNumber = button(number, String(item.numero ?? item.id), () => open(item.id));
          openNumber.classList.add("ge-os-open-number");
          openNumber.setAttribute("aria-label", "Abrir OS " + (item.numero || item.id));
        } else number.textContent = item.numero ?? "—";
        for (const value of [date(item.data), date(item.dataPrevista), name(item.contato), money(item.total)]) {
          row.insertCell().textContent = value ?? "—";
        }
        const situation = row.insertCell();
        element("span", name(item.situacao), situation, "ge-os-badge");
        if (publicNotes(item.observacoesInternas).trim()) element("small", "Com observações", situation, "ge-os-row-note");
        const cell = row.insertCell();
        if (validId(item.id)) button(cell, "⋮", () => rowActions(item, feedback, seq))
          .setAttribute("aria-label", "Mais ações da OS " + (item.numero || item.id));
        else cell.textContent = "—";
      }
      selected.update();
      const paging = element("div", undefined, center, "ge-os-actions ge-os-pagination");
      button(paging, "Anterior", () => { page--; showList(); }).disabled = page <= 1;
      button(paging, "Próxima", () => { page++; showList(); }).disabled = !more;
      if (local) showTotals(all);
      else completeList(totals, seq, force).then(items => {
        if (items && alive(seq)) showTotals(items);
      }).catch(error => { if (alive(seq)) totals.textContent = "Totais indisponíveis. " + error.message; });
    } catch (error) {
      if (alive(seq)) {
        totals.textContent = "Totais indisponíveis.";
        feedback.textContent = error.status === 429 ? "O ERP limitou as consultas. Atualize em instantes." : error.message;
      }
    }
  }

  if (openId) open(openId);
  else showList();
  return { open, showList, refresh: () => currentId ? open(currentId) : showList(true), dispose: () => { sequence++; } };
}
