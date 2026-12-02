const endpoint = "ordens-servico/historico";
const statusText = {
  nao_encontrada: "Ordem não encontrada",
  indisponivel: "Consulta indisponível. Tente novamente.",
  alterada: "A ordem mudou após a prévia. Revise antes de importar.",
  ocupada: "Ordem em edição. Tente novamente.",
  limite: "O limite de campos ou comissões da ordem seria excedido.",
};

function downloadModel() {
  const file = new Blob(["\uFEFFid_ordem;tipo;base;nome;valor\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "historico-ordens-de-servico.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importOrderHistory(ui, request) {
  const { element, button, input } = ui;
  const dialog = element("dialog", undefined, document.body, "ge-os-mail ge-os-history");
  element("h3", "Importar histórico de ordens de serviço", dialog);
  element("p", "Use o ID do registro que aparece na ficha. Inclua até 20 ordens por arquivo.", dialog);
  const guide = element("details", undefined, dialog);
  element("summary", "Como preencher o CSV", guide);
  element("p", "Para campos personalizados, use o tipo campo, deixe a base vazia e informe o nome e o valor.", guide);
  element("p", "Para comissões, use o tipo comissao, a base pecas ou servicos, o nome do responsável e o percentual em número, como 5,25.", guide);
  element("p", "Para importar documentos, abra a ficha da ordem e use Anexos e complementos.", guide);
  button(guide, "Baixar modelo CSV", downloadModel);
  const form = element("form", undefined, dialog);
  const file = input(form, "Arquivo CSV UTF-8", "file", "");
  file.accept = ".csv,text/csv";
  file.required = true;
  const actions = element("div", undefined, form);
  const preview = element("button", "Gerar prévia", actions);
  preview.type = "submit";
  const apply = button(actions, "Importar selecionadas", () => importSelected());
  apply.hidden = true;
  const close = button(actions, "Fechar", () => dialog.close());
  const note = element("p", "", dialog);
  note.setAttribute("role", "status");
  const list = element("ul", undefined, dialog);
  let source, busy = false;
  const selection = new Map();

  function reset() {
    selection.clear();
    list.replaceChildren();
    apply.hidden = true;
  }
  function lock(locked) {
    busy = locked;
    file.disabled = preview.disabled = apply.disabled = close.disabled = locked;
  }
  function render(rows, confirmed) {
    reset();
    for (const row of rows) {
      const item = element("li", undefined, list);
      const title = (row.numero ? "OS #" + row.numero : "Registro " + row.id) + (row.cliente ? " · " + row.cliente : "");
      if (!confirmed && row.status === "previa" && row.novos) {
        const selected = input(item, title, "checkbox", "");
        selected.checked = true;
        selection.set(row.id, { selected, version: row.revisao });
      } else element("strong", title, item);
      const details = statusText[row.status] || [
        row.novos + (confirmed ? " importados" : " novos"), row.repetidos + " repetidos", row.conflitos.length + " conflitos",
      ].join(" · ");
      element("p", details, item);
      for (const conflict of row.conflitos ?? []) element("small", "Conflito · " + conflict.tipo + " " + conflict.nome, item);
    }
    apply.hidden = !selection.size;
  }

  async function importSelected() {
    if (busy) return;
    const revisoes = Object.fromEntries([...selection].filter(([, row]) => row.selected.checked).map(([id, row]) => [id, row.version]));
    if (!Object.keys(revisoes).length) { note.textContent = "Selecione ao menos uma ordem."; return; }
    lock(true);
    note.textContent = "Importando os registros selecionados…";
    try {
      const { resultado } = await request(endpoint, { method: "POST", body: { csv: source, confirmar: true, revisoes } });
      render(resultado, true);
      const total = resultado.filter(row => row.status === "importada").reduce((sum, row) => sum + row.novos, 0);
      note.textContent = "Registros importados: " + total + ".";
    } catch (error) {
      note.textContent = error.message + " Gere uma nova prévia para conferir o resultado.";
      apply.hidden = true;
    } finally { lock(false); }
  }

  file.onchange = () => { reset(); note.textContent = ""; };
  form.onsubmit = async event => {
    event.preventDefault();
    const selected = file.files[0];
    if (busy || !selected) return;
    reset();
    if (selected.size > 48000) { note.textContent = "Selecione um CSV de até 48 KB."; return; }
    lock(true);
    note.textContent = "Conferindo ordens e complementos…";
    try {
      const bytes = await selected.arrayBuffer();
      try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw Error("Salve a planilha no formato CSV UTF-8."); }
      const { resultado } = await request(endpoint, { method: "POST", body: { csv: source, confirmar: false } });
      render(resultado, false);
      note.textContent = selection.size ? "Selecione as ordens a importar." : "Nenhum registro novo disponível para importação.";
    } catch (error) { note.textContent = error.message; }
    finally { lock(false); }
  };
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}
