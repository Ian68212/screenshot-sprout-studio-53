function createDialog(ui, title) {
  const dialog = ui.element("dialog", undefined, document.body, "ge-os-mail");
  ui.element("h3", title, dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  return dialog;
}

export function showOrderActions(ui, row, actions) {
  const dialog = createDialog(ui, "Ações da OS #" + (row.numero || row.id));
  const buttons = ui.element("div", undefined, dialog, "ge-os-dialog-actions");
  for (const [label, action] of actions) {
    ui.button(buttons, label, () => { dialog.close(); action(); });
  }
  ui.button(buttons, "Fechar", () => dialog.close());
  dialog.showModal();
}

export async function applyOrderAction(ui, orders, request, action, onChanged) {
  const { element, button, input } = ui;
  const deleting = action === "excluir";
  const dialog = createDialog(ui, deleting ? "Excluir ordens de serviço" : "Alterar situação");
  const list = element("ul", undefined, dialog);
  for (const row of orders) element("li", "OS #" + (row.numero || row.id) + " · " + ui.name(row.contato), list);
  const form = element("form", undefined, dialog);
  let field;
  if (deleting) {
    element("p", "A exclusão é definitiva no ERP. Digite EXCLUIR para confirmar as ordens acima.", form);
    field = input(form, "Confirmação", "text", "");
    field.pattern = "EXCLUIR";
  } else {
    field = input(form, "Nova situação", "select", "");
    field.add(new Option("Selecione", ""));
  }
  field.required = true;
  const results = element("ul", undefined, form);
  const feedback = element("p", deleting ? "" : "Consultando situações…", form);
  feedback.setAttribute("role", "status");
  const actions = element("div", undefined, form, "ge-os-actions");
  const submit = element("button", deleting ? "Excluir selecionadas" : "Aplicar situação", actions);
  submit.type = "submit";
  submit.disabled = !deleting;
  const close = button(actions, "Fechar", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (close.disabled) event.preventDefault(); });
  dialog.showModal();
  if (!deleting) {
    try {
      const { data } = await request("ordens-servico/situacoes");
      if (!dialog.open) return;
      for (const state of data) field.add(new Option(state.nome, state.id));
      submit.disabled = !data.length;
      feedback.textContent = data.length ? "" : "A integração não retornou as situações.";
    } catch (error) { feedback.textContent = error.message; }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    const value = field.value;
    submit.disabled = close.disabled = field.disabled = true;
    let changed = 0;
    const processed = [];
    try {
      for (const [index, row] of orders.entries()) {
        const label = "OS #" + (row.numero || row.id);
        const id = String(row.id);
        feedback.textContent = "Processando " + (index + 1) + " de " + orders.length + "…";
        try {
          await request("ordens-servico/" + id + (deleting ? "" : "/situacao"), deleting
            ? { method: "DELETE", body: { confirmar: id } }
            : { method: "PATCH", body: { situacao: value } });
          processed.push(id);
          changed++;
          element("li", label + (deleting ? " · excluída" : " · situação alterada"), results);
        } catch (error) {
          element("li", label + " · " + error.message, results);
          if (!error.status || error.status === 429 || error.status >= 500) {
            for (const pending of orders.slice(index + 1)) {
              element("li", "OS #" + (pending.numero || pending.id) + " · não processada", results);
            }
            break;
          }
        }
      }
      feedback.textContent = changed + " de " + orders.length + " operações confirmadas.";
      if (processed.length) onChanged(processed);
    } finally { close.disabled = false; }
  };
}
