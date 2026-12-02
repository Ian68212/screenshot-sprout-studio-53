const prefix = "ordens-servico/operacoes/";
const labels = {
  contas: "Lançar contas a receber",
  estoque: "Lançar saída de peças",
  nfe: "Gerar NF-e",
  nfce: "Gerar NFC-e",
  boletos: "Consultar boletos",
  historico: "Histórico de operações",
};
const status = { confirmado: "Confirmado", parcial: "Parcial", pendente: "Pendente de conferência",
  incerto: "A confirmar", recusado: "Recusado" };
const fiscalNames = { nfe: "NF-e", nfce: "NFC-e" };

function displayResults(ui, parent, result, openRecord) {
  const { element, button } = ui;
  const model = result.modelo;
  const list = element("ul", undefined, parent);
  for (const row of result.resultados ?? []) {
    const item = element("li", row.item + " · " + (status[row.estado] || row.estado) + (row.id ? " · ID " + row.id : ""), list);
    if (row.id && ["nfe", "nfce", "contas"].includes(model) && openRecord) {
      button(item, "Consultar registro", () => openRecord(({ nfe: "notas", nfce: "nfce", contas: "receber" })[model], row.id));
    }
  }
}

function fiscalFields(ui, fields, action) {
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
  }).format(new Date()).split(" ");
  const number = ui.input(fields, "Próximo número para a série configurada", "text", "numero");
  number.required = true;
  number.pattern = "[0-9]{1,9}";
  number.inputMode = "numeric";
  ui.input(fields, "Data da operação", "date", "data", local[0]).required = true;
  ui.input(fields, "Hora", "time", "hora", local[1]).required = true;
  const select = ui.input(fields, "Natureza de operação", "select", "natureza");
  if (action === "nfe") {
    const shipping = ui.input(fields, "Modalidade do frete", "select", "fretePorConta");
    for (const [text, id] of [["Sem frete", "9"], ["Remetente", "0"], ["Destinatário", "1"],
      ["Terceiro", "2"], ["Transporte próprio do remetente", "3"], ["Transporte próprio do destinatário", "4"]]) {
      shipping.add(new Option(text, id));
    }
  }
  return select;
}

export async function openServiceOperation(ui, rows, action, request, openRecord) {
  const { element, input, button, money, date } = ui;
  const fiscal = Boolean(fiscalNames[action]);
  const ids = rows.map(row => String(row.id));
  const dialog = element("dialog", undefined, document.body, "ge-os-mail");
  const title = labels[action] + (ids.length === 1 ? " · OS #" + (rows[0].numero || ids[0]) : " · " + ids.length + " ordens");
  element("h3", title, dialog);
  const panel = element("div", undefined, dialog);
  const note = element("p", "", dialog);
  note.setAttribute("role", "status");
  const commands = element("div", undefined, dialog, "ge-os-actions");
  const close = button(commands, "Fechar", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", event => { if (close.disabled) event.preventDefault(); });
  dialog.showModal();
  if (action === "boletos" || action === "historico") {
    note.textContent = "Consultando…";
    try {
      const result = await request(prefix + ids[0] + "/" + action);
      if (!dialog.open) return;
      note.textContent = "";
      if (action === "historico") {
        if (!result.data.length) note.textContent = "Nenhuma operação registrada pelo portal para esta OS.";
        for (const record of result.data) {
          element("h4", labels[record.modelo] + " · " + (status[record.estado] || record.estado), panel);
          displayResults(ui, panel, record, openRecord);
        }
      } else {
        if (!result.data.length) note.textContent = result.semNota ? "Vincule uma nota à OS para consultar os boletos registrados."
          : "O ERP ainda não retornou boletos para esta nota.";
        element("p", "A emissão de novos boletos depende de um canal bancário integrado.", panel);
        const list = element("ul", undefined, panel);
        const bankStatus = { 1: "Em aberto", 2: "Recebido", 3: "Parcialmente recebido", 4: "Devolvido", 5: "Parcialmente devolvido", 6: "Cancelado" };
        for (const row of result.data) {
          element("li", [row.numeroExterno || "ID " + row.id, date(row.vencimento), money(row.valor),
            bankStatus[row.situacao] || "Situação indisponível"].join(" · "), list);
        }
      }
    } catch (error) { if (dialog.open) note.textContent = error.message; }
    return;
  }
  const form = element("form", undefined, panel);
  const settings = element("fieldset", undefined, form, "ge-os-filters");
  element("legend", "Dados para conferência", settings);
  if (ids.length > 10) {
    note.textContent = "Selecione até dez ordens para agrupar em uma nota.";
    settings.remove();
    return;
  }
  const selection = fiscal ? fiscalFields(ui, settings, action)
    : action === "estoque" ? input(settings, "Depósito", "select", "deposito") : null;
  if (action === "contas") element("p", "Cada parcela registrada na OS dará origem a uma conta a receber.", settings);
  const description = {
    contas: "Confira se essas parcelas ainda precisam ser lançadas.",
    estoque: "Confira se as peças ainda precisam sair do estoque e se o depósito está correto.",
    nfe: "Confira o número e a natureza de operação com o fiscal. A geração grava a nota como pendente.",
    nfce: "Para mercadorias vendidas a consumidor pessoa física em São Paulo. A geração grava a nota como pendente.",
  };
  element("p", description[action], settings);
  const preview = element("div", undefined, form);
  const submit = element("button", "Conferir", form, "ge-os-primary");
  submit.type = "submit";
  let reviewed;
  let failedWrite = false;
  if (selection) {
    selection.required = true;
    selection.add(new Option("Selecione", ""));
    submit.disabled = true;
    note.textContent = "Carregando opções do ERP…";
    try {
      const { data } = await request(prefix + action + "/referencias");
      if (!dialog.open) return;
      for (const row of data) selection.add(new Option(row.nome, row.id));
      submit.disabled = !data.length;
      note.textContent = data.length ? "" : "O ERP não retornou opções ativas.";
    } catch (error) { if (dialog.open) note.textContent = error.message; }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || failedWrite) return;
    submit.disabled = close.disabled = true;
    const confirming = Boolean(reviewed);
    note.textContent = confirming ? "Enviando ao ERP…" : "Preparando a conferência…";
    try {
      const body = reviewed ? { ...reviewed, confirmar: true }
        : { ...Object.fromEntries(new FormData(form)), ordens: ids };
      const result = await request(prefix + action, { method: "POST", body });
      if (result.estado === "confirmado") {
        preview.replaceChildren();
        displayResults(ui, preview, result, openRecord);
        note.textContent = fiscal ? fiscalNames[action] + " gravada. Confira a situação fiscal no registro." : "Lançamento confirmado pelo ERP.";
        submit.remove();
        return;
      }
      reviewed = { ...body, revisao: result.revisao };
      settings.disabled = true;
      const change = button(preview, "Rever dados", () => {
        reviewed = undefined;
        settings.disabled = false;
        preview.replaceChildren();
        note.textContent = "";
        submit.textContent = "Conferir";
      });
      const orders = result.ordens.map(o => "#" + o.numero + " · " + o.cliente).join(" / ");
      element("p", orders, preview);
      if (result.jaConfirmados) element("p", result.jaConfirmados + " lançamento(s) já confirmado(s). A lista abaixo mostra o que ainda falta.", preview);
      if (result.total != null) element("p", "Total · " + money(result.total), preview);
      if (fiscal) element("p", result.loja ? "Loja · " + result.loja +
        (result.unidade ? " · Unidade de negócio " + result.unidade : "") : "Loja padrão do ERP", preview);
      if (result.deposito) element("p", "Depósito · " + result.deposito, preview);
      if (result.natureza) element("p", "Natureza de operação · " + result.natureza, preview);
      if (result.somentePecas) element("p", "Esta nota inclui o valor das peças. A parte de serviços permanece na OS.", preview);
      const list = element("ul", undefined, preview);
      for (const item of result.itens) {
        if (item.itens) {
          for (const product of item.itens) element("li", product.codigo + " · " + product.descricao + " · " +
            product.quantidade + " " + product.unidade + " × " + money(product.valor), list);
          if (item.desconto) element("li", "Desconto · " + money(item.desconto), list);
          if (item.frete) element("li", "Frete · " + money(item.frete), list);
          for (const part of item.parcelas ?? []) element("li", "Parcela · " + date(part.data) + " · " + money(part.valor), list);
        } else element("li", item.label + " · " + (item.data ? date(item.data) + " · " + money(item.valor) : item.quantidade), list);
      }
      change.focus();
      note.textContent = "Revise os dados antes de confirmar.";
      submit.textContent = fiscal ? "Confirmar geração" : "Confirmar lançamento";
    } catch (error) {
      note.textContent = error.message;
      if (error.anterior) {
        preview.replaceChildren();
        displayResults(ui, preview, error.anterior, openRecord);
      }
      if (confirming) {
        failedWrite = true;
        settings.disabled = true;
        if (!error.status || error.status >= 500) note.textContent += " Consulte o histórico antes de tentar novamente.";
      }
    } finally {
      submit.disabled = failedWrite;
      close.disabled = false;
    }
  };
}
