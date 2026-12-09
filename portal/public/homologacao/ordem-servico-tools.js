const emailApi = "/colaborador/api/email-corporativo/";
const serviceApi = "/colaborador/api/bling/ordens-servico/";
const idValid = id => /^[1-9]\d{0,17}$/.test(String(id));

export function orderSummary(data, { money, date, name }) {
  const lines = [
    ["Ordem", data.numero], ["Cliente", name(data.contato)], ["Situação", name(data.situacao)],
    ["Entrada", date(data.data)], ["Previsão", date(data.dataPrevista)], ["Origem / equipamento", data.equipamento],
    ["Número de série", data.numeroSerieEquipamento], ["Problema", data.descricaoProblema],
    ["Serviço executado", data.observacoesServico], ["Garantia", data.garantia],
  ].filter(([, value]) => value != null && value !== "" && value !== "—");
  for (const [key, title, amount] of [["pecas", "Peça", "quantidade"], ["servicos", "Serviço", "horas"]]) {
    for (const item of data[key] ?? []) {
      lines.push([title, [name(item.produto), item[amount], money(item.valorUnitario)].filter(value => value != null).join(" · ")]);
    }
  }
  if (data.valorFrete) lines.push(["Frete", money(data.valorFrete)]);
  if (data.desconto?.valor) lines.push(["Desconto", data.desconto.unidade === "PERCENTUAL" || data.desconto.unidade === "%"
    ? data.desconto.valor + "%" : money(data.desconto.valor)]);
  if (data.total != null) lines.push(["Total", money(data.total)]);
  for (const item of data.parcelas ?? []) lines.push(["Parcela", [date(item.dataVencimento), name(item.formaPagamento), money(item.valor)].join(" · ")]);
  return lines;
}

export function printOrder(ui, data) {
  printOrders(ui, [data], "ordens");
}

export function printOrders(ui, orders, mode) {
  document.querySelector(".ge-os-print-view")?.remove();
  const page = ui.element("main", undefined, document.body, "ge-os-print-view");
  if (mode === "etiquetas") page.classList.add("ge-os-print-labels");
  for (const data of orders) {
    const card = ui.element("section", undefined, page, "ge-os-print-order");
    ui.element("h1", "Rodrinoxpro", card);
    const number = "#" + (data.numero || data.id);
    ui.element("h2", mode === "etiquetas" ? "OS " + number : "Ordem de serviço " + number, card);
    if (mode === "tecnico") ui.element("h3", "Via do técnico", card);
    const sheet = ui.element("dl", undefined, card);
    const lines = mode === "etiquetas" ? [
      ["Cliente", ui.name(data.contato)], ["Equipamento", data.equipamento],
      ["Série", data.numeroSerieEquipamento], ["Previsão", ui.date(data.dataPrevista)],
    ] : mode === "tecnico" ? [
      ["Cliente", ui.name(data.contato)], ["Técnico", data.tecnico],
      ["Entrada", ui.date(data.data)], ["Previsão", ui.date(data.dataPrevista)],
      ["Equipamento", data.equipamento], ["Série", data.numeroSerieEquipamento],
      ["Problema", data.descricaoProblema], ["Serviço executado", data.observacoesServico],
      ...((data.pecas ?? []).map(i => ["Peça", ui.name(i.produto) + " · " + (i.quantidade ?? "—")])),
      ...((data.servicos ?? []).map(i => ["Serviço", ui.name(i.produto) + " · " + (i.horas ?? "—") + " h"])),
    ] : orderSummary(data, ui);
    for (const [label, value] of lines) {
      if (value == null || value === "") continue;
      ui.element("dt", label, sheet);
      ui.element("dd", value, sheet);
    }
  }
  const clean = () => page.remove();
  window.addEventListener("afterprint", clean, { once: true });
  window.print();
}

export async function mailOrders(ui, orders, request, canReadContacts) {
  const { element, input, button } = ui;
  const dialog = element("dialog", undefined, document.body, "ge-os-mail");
  element("h3", "Enviar ordens selecionadas por e-mail", dialog);
  element("p", "Será preparado um e-mail por ordem. Confira os destinatários antes de enviar.", dialog);
  const form = element("form", undefined, dialog);
  const box = input(form, "Remetente", "select", "");
  const rows = orders.map((order, index) => {
    const number = order.numero || order.id;
    const to = input(form, "OS #" + number + " · " + ui.name(order.contato), "email", "destino-" + index);
    to.required = true;
    return { order, number, to };
  });
  const note = element("p", "Consultando caixas corporativas…", form);
  note.setAttribute("role", "status");
  const results = element("ul", undefined, form);
  const actions = element("div", undefined, form);
  const close = button(actions, "Fechar", () => dialog.close());
  const send = element("button", "Enviar e-mails", actions);
  send.type = "submit";
  send.disabled = true;
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", event => { if (close.disabled) event.preventDefault(); });
  dialog.showModal();
  try {
    const { caixas } = await corporate("minhas");
    if (!dialog.open) return;
    for (const entry of caixas.filter(entry => entry.conectado && idValid(entry.id)
        && (entry.pode_enviar || (entry.tipo === "compartilhada" && entry.pode_ler == null)))) {
      box.add(new Option(entry.endereco, entry.id));
    }
    if (!box.options.length) { note.textContent = "Conecte uma caixa corporativa com permissão de envio."; return; }
    if (canReadContacts) {
      const recipients = new Map();
      for (const { order, to } of rows) {
        if (!dialog.open) return;
        const id = String(order.contato?.id);
        if (!idValid(id)) continue;
        if (!recipients.has(id)) {
          const result = await request("consulta/contatos/" + id).catch(() => null);
          recipients.set(id, result?.data?.email || "");
        }
        if (!to.value) to.value = recipients.get(id);
      }
    }
    send.disabled = false;
    note.textContent = "Revise o remetente e os destinatários.";
  } catch (error) { note.textContent = error.message; }
  form.onsubmit = async event => {
    event.preventDefault();
    if (send.disabled || !idValid(box.value) || !form.reportValidity()) return;
    const sender = box.value;
    const destinations = rows.map(row => row.to.value.trim());
    send.disabled = close.disabled = box.disabled = true;
    rows.forEach(row => { row.to.disabled = true; });
    let sent = 0;
    try {
      for (const [index, { order, number }] of rows.entries()) {
        note.textContent = "Enviando " + (index + 1) + " de " + rows.length + "…";
        const payload = new FormData();
        payload.set("para", destinations[index]);
        payload.set("assunto", "Rodrinoxpro · Ordem de serviço #" + number);
        payload.set("texto", orderSummary(order, ui).map(([label, value]) => label + " · " + value).join("\n"));
        try {
          await corporate(sender + "/enviar", { method: "POST", headers: { "X-Portal": "1" }, body: payload });
          element("li", "OS #" + number + " · enviado", results);
        } catch (error) {
          element("li", "OS #" + number + " · " + error.message, results);
          for (const pending of rows.slice(index + 1)) element("li", "OS #" + pending.number + " · não enviada", results);
          note.textContent = sent + " envios confirmados. Confira a caixa Enviados antes de tentar novamente.";
          return;
        }
        sent++;
      }
      note.textContent = sent + " e-mails enviados.";
    } finally { close.disabled = false; }
  };
}

async function corporate(path, options) {
  const response = await fetch(emailApi + path, { cache: "no-store", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.erro || "Não foi possível usar a caixa corporativa.");
  return data;
}

export async function mailOrder(ui, data, request) {
  const { element, input, button } = ui;
  const dialog = element("dialog", undefined, document.body, "ge-os-mail");
  element("h3", "Enviar ordem por e-mail", dialog);
  const form = element("form", undefined, dialog);
  const box = input(form, "Remetente", "select", "");
  const recipient = input(form, "Destinatário", "email", "para");
  recipient.required = true;
  const subject = input(form, "Assunto", "text", "assunto", "Rodrinoxpro · Ordem de serviço #" + (data.numero || data.id));
  subject.required = true;
  const message = input(form, "Mensagem", "textarea", "texto", orderSummary(data, ui).map(([label, value]) => label + " · " + value).join("\n"));
  message.required = true;
  const files = input(form, "Anexos do computador", "file", "");
  files.multiple = true;
  const included = element("div", undefined, form);
  const actions = element("div", undefined, form, "ge-os-actions");
  const send = element("button", "Enviar e-mail", actions);
  send.type = "submit";
  send.disabled = true;
  const close = button(actions, "Fechar", () => dialog.close());
  const feedback = element("p", "Consultando caixas de envio…", form);
  feedback.setAttribute("role", "status");
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", event => { if (close.disabled) event.preventDefault(); });
  dialog.showModal();
  const stored = [];
  request("ordens-servico/" + data.id + "/complementos").then(({ anexos }) => {
    if (!dialog.open || !anexos.length) return;
    element("p", "Anexos da ordem", included);
    for (const row of anexos) {
      if (!idValid(row.id)) continue;
      stored.push({ row, field: input(included, row.nome, "checkbox", "") });
    }
  }).catch(() => {});
  try {
    const { caixas } = await corporate("minhas");
    if (!dialog.open) return;
    // Caixas compartilhadas retornadas sem uma concessão individual pertencem à visão administrativa.
    for (const entry of caixas.filter(entry => entry.conectado && idValid(entry.id)
        && (entry.pode_enviar || (entry.tipo === "compartilhada" && entry.pode_ler == null)))) {
      box.add(new Option(entry.endereco, entry.id));
    }
    send.disabled = !box.options.length;
    feedback.textContent = send.disabled ? "Conecte uma caixa com permissão de envio no e-mail corporativo." : "";
  } catch (error) {
    feedback.textContent = error.message;
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (send.disabled || !idValid(box.value) || !form.reportValidity()) return;
    const selected = stored.filter(file => file.field.checked);
    if (selected.length + files.files.length > 5 || [...files.files].some(file => file.size > 10 * 1024 * 1024)) {
      feedback.textContent = "Selecione até cinco anexos de até 10 MB cada.";
      return;
    }
    send.disabled = close.disabled = true;
    feedback.textContent = "Preparando o envio…";
    let submitting = false;
    try {
      const dataToSend = new FormData(form);
      for (const file of files.files) dataToSend.append("anexos", file);
      for (const { row } of selected) {
        const response = await fetch(serviceApi + data.id + "/anexos/" + row.id, { cache: "no-store" });
        if (!response.ok) throw Error("Não foi possível incluir " + row.nome + ".");
        dataToSend.append("anexos", await response.blob(), row.nome);
      }
      submitting = true;
      const result = await corporate(box.value + "/enviar", { method: "POST", headers: { "X-Portal": "1" }, body: dataToSend });
      feedback.textContent = result.savedToSent ? "E-mail enviado e arquivado em Enviados." : "E-mail enviado.";
    } catch (error) {
      feedback.textContent = submitting ? error.message + " Confira a caixa Enviados antes de repetir." : error.message;
      if (!submitting) send.disabled = false;
    } finally {
      close.disabled = false;
    }
  };
}

export async function orderComplements(ui, parent, data, request, editable) {
  const { element, input, button, money } = ui;
  const paths = "ordens-servico/" + data.id;
  const mount = element("div", undefined, parent);
  async function load(messages = []) {
    mount.replaceChildren();
    const note = element("p", "Carregando anexos e complementos…", mount);
    note.setAttribute("role", "status");
    let saved;
    try { saved = await request(paths + "/complementos"); }
    catch (error) {
      note.textContent = error.message;
      button(mount, "Tentar novamente", load);
      return;
    }
    if (!mount.isConnected) return;
    note.textContent = "Os arquivos ficam disponíveis na Rodrinox. As fotos também seguem para a aba Anexos da OS no Bling.";
    if (messages.length) {
      const feedback = element("ul", undefined, mount);
      feedback.setAttribute("role", "status");
      for (const message of messages) element("li", message, feedback);
    }
    const list = element("ul", undefined, mount, "ge-os-attachments");
    for (const row of saved.anexos) {
      if (!idValid(row.id)) continue;
      const item = element("li", undefined, list);
      const link = element("a", row.nome, item);
      link.href = serviceApi + data.id + "/anexos/" + row.id;
      link.download = row.nome;
      if (editable) button(item, "Excluir", async () => {
        if (!window.confirm("Excluir o anexo “" + row.nome + "” desta ordem?")) return;
        try { await request(paths + "/anexos/" + row.id, { method: "DELETE", body: {} }); await load(); }
        catch (error) { note.textContent = error.message; }
      });
    }
    if (!list.children.length) element("li", "Nenhum anexo registrado.", list);
    if (editable) {
      const upload = element("form", undefined, mount, "ge-os-actions");
      const field = input(upload, "Arquivos PDF, PNG ou JPEG (até 5 MB cada)", "file", "arquivo");
      field.accept = "application/pdf,image/png,image/jpeg";
      field.required = true;
      field.multiple = true;
      const add = element("button", "Anexar arquivos", upload);
      add.type = "submit";
      upload.onsubmit = async event => {
        event.preventDefault();
        if (add.disabled || !field.files.length) return;
        const files = [...field.files];
        if (files.length > 20 || files.some(file => file.size > 5 * 1024 * 1024)) {
          note.textContent = "Selecione até 20 arquivos, de até 5 MB cada.";
          return;
        }
        field.disabled = add.disabled = true;
        const messages = [];
        for (const [index, file] of files.entries()) {
          if (!mount.isConnected) return;
          note.textContent = "Enviando arquivo " + (index + 1) + " de " + files.length + "…";
          const body = new FormData();
          body.append("arquivo", file);
          try {
            const result = await request(paths + "/anexos?destino=portal", { method: "POST", body });
            if (result.foto) messages.push(file.name + (result.foto.confirmado ? " · anexada no Bling" : " · recebida para envio ao Bling"));
            else messages.push(file.name + (result.repetido ? " · já salvo na Rodrinox" : " · salvo na Rodrinox"));
          } catch (error) { messages.push(file.name + " · " + error.message); }
        }
        await load(messages);
      };
    }
    const form = element("form", undefined, mount);
    if (editable) form.autocomplete = "off";
    const commissions = element("div", undefined, form, "ge-os-rows");
    element("h4", "Comissões", commissions);
    const reads = new Map();
    function commission(dataRow = {}) {
      const row = element("div", undefined, commissions, "ge-os-filters");
      const type = input(row, "Base", "select", "");
      type.add(new Option("Peças", "pecas"));
      type.add(new Option("Serviços", "servicos"));
      type.value = dataRow.tipo ?? "pecas";
      const worker = input(row, "Responsável", "text", "", dataRow.responsavel ?? "");
      worker.maxLength = 120;
      worker.required = true;
      const rate = input(row, "Percentual", "number", "", String(dataRow.percentual ?? 0));
      rate.min = "0"; rate.max = "100"; rate.step = ".01";
      const value = element("output", "", row);
      const update = () => {
        const base = type.value === "pecas" ? data.totalPecas : data.totalServicos;
        value.textContent = money(Number(base || 0) * Number(rate.value) / 100);
      };
      type.onchange = rate.oninput = update;
      update();
      for (const field of [type, worker, rate]) field.disabled = !editable;
      if (editable) button(row, "Remover", () => { reads.delete(row); row.remove(); });
      reads.set(row, () => ({ tipo: type.value, responsavel: worker.value, percentual: Number(rate.value) }));
    }
    saved.comissoes.forEach(commission);
    if (editable) button(commissions, "Adicionar comissão", () => commission());
    else if (!saved.comissoes.length) element("p", "Nenhuma comissão registrada.", commissions);
    const fields = element("div", undefined, form, "ge-os-rows");
    element("h4", "Campos personalizados", fields);
    const custom = new Map();
    function extra(dataRow = {}) {
      const row = element("div", undefined, fields, "ge-os-filters");
      const label = input(row, "Nome do campo", "text", "", dataRow.nome ?? "");
      label.maxLength = 120;
      label.required = true;
      const value = input(row, "Valor", "text", "", dataRow.valor ?? "");
      value.maxLength = 2000;
      label.disabled = value.disabled = !editable;
      if (editable) button(row, "Remover", () => { row.remove(); custom.delete(row); });
      custom.set(row, () => ({ nome: label.value, valor: value.value }));
    }
    saved.campos.forEach(extra);
    if (!editable) {
      if (!saved.campos.length) element("p", "Nenhum campo registrado.", fields);
      return;
    }
    button(fields, "Adicionar campo", () => extra());
    const save = element("button", "Salvar complementos", form, "ge-os-primary");
    save.type = "submit";
    const status = element("p", "", form);
    status.setAttribute("role", "status");
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      try {
        const { revisao } = await request(paths + "/complementos", { method: "PUT", body: {
          revisao: saved.revisao, comissoes: [...reads.values()].map(read => read()), campos: [...custom.values()].map(read => read()),
        } });
        saved.revisao = revisao;
        status.textContent = "Complementos salvos.";
      } catch (error) { status.textContent = error.message; }
      finally { save.disabled = false; }
    };
  }
  await load();
}
