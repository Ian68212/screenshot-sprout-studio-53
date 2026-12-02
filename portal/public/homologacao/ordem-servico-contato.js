const states = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SE SP TO".split(" ");
const validId = id => /^[1-9]\d{0,17}$/.test(String(id ?? "")) && Number.isSafeInteger(Number(id));

function node(tag, parent, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  parent?.append(element);
  return element;
}

function button(parent, text, action, className) {
  const control = node("button", parent, text, className);
  control.type = "button";
  control.onclick = action;
  return control;
}

function section(parent, title) {
  const block = node("section", parent, "", "ge-contact-block");
  node("h3", block, title);
  return node("div", block, "", "ge-contact-grid");
}

function addField(parent, label, name, options = {}) {
  const wrapper = node("label", parent, "", options.wide ? "ge-contact-wide" : "");
  const title = node("span", wrapper, label);
  const kind = options.choices;
  const input = node(kind ? "select" : options.multiline ? "textarea" : "input", wrapper);
  input.name = name;
  if (kind) {
    for (const [value, text] of kind) input.add(new Option(text, value));
  } else if (!options.multiline) input.type = options.type ?? "text";
  if (options.length) input.maxLength = options.length;
  if (options.required) input.required = true;
  return { wrapper, title, input };
}

function value(field) {
  return field.input.value.trim();
}

function payload(fields, address, selectedTypes, form, typesLoaded) {
  const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, value(field)]).filter(([, text]) => text));
  const { dataNascimento, ...contact } = values;
  const geral = Object.fromEntries(Object.entries(address).map(([key, field]) => [key, value(field)]).filter(([, text]) => text));
  if (Object.keys(geral).length) contact.endereco = { geral };
  if (dataNascimento && contact.tipo === "F") contact.dadosAdicionais = { dataNascimento };
  contact.situacao = form.elements.namedItem("situacao").value;
  contact.indicadorIe = Number(contact.indicadorIe);
  if (typesLoaded) contact.tiposContato = [...selectedTypes.keys()].map(id => ({ id: Number(id) }));
  return contact;
}

function buildContactFields(parent) {
  const grid = section(parent, "Identificação");
  const input = (label, name, options) => addField(grid, label, name, options);
  const fields = {
    codigo: input("Código", "codigo", { length: 60 }),
    nome: input("Nome completo *", "nome", { length: 250, required: true }),
    fantasia: input("Nome fantasia", "fantasia", { length: 250, wide: true }),
    tipo: input("Tipo de pessoa", "tipo", { choices: [["F", "Pessoa física"], ["J", "Pessoa jurídica"]] }),
    numeroDocumento: input("CPF *", "numeroDocumento", { length: 22, required: true }),
    ie: input("Inscrição estadual", "ie", { length: 40 }),
    indicadorIe: input("Contribuinte de ICMS", "indicadorIe", {
      choices: [["9", "9 · Não contribuinte"], ["1", "1 · Contribuinte"], ["2", "2 · Isento"]],
    }),
    dataNascimento: input("Data de nascimento", "dataNascimento", { type: "date" }),
    rg: input("RG", "rg", { length: 40 }),
  };
  fields.nome.input.autofocus = true;
  const personal = () => {
    const cpf = fields.tipo.input.value === "F";
    fields.nome.title.textContent = cpf ? "Nome completo *" : "Razão social *";
    fields.numeroDocumento.title.textContent = cpf ? "CPF *" : "CNPJ *";
    fields.numeroDocumento.input.inputMode = cpf ? "numeric" : "text";
    for (const key of ["dataNascimento", "rg"]) {
      fields[key].wrapper.hidden = !cpf;
      fields[key].input.disabled = !cpf;
    }
  };
  fields.tipo.input.addEventListener("change", personal);
  fields.indicadorIe.input.onchange = () => {
    fields.ie.input.required = fields.indicadorIe.input.value === "1";
    fields.ie.title.textContent = fields.ie.input.required ? "Inscrição estadual *" : "Inscrição estadual";
  };
  personal();
  return fields;
}

function buildAddress(parent, request) {
  const grid = section(parent, "Endereço");
  const postal = node("div", grid, "", "ge-contact-postal");
  const fields = {
    cep: addField(postal, "CEP", "cep", { length: 9 }),
    uf: addField(grid, "UF", "uf", { choices: [["", "Selecione"], ...states.map(state => [state, state])] }),
    municipio: addField(grid, "Cidade", "municipio", { length: 100 }),
    bairro: addField(grid, "Bairro", "bairro", { length: 100 }),
    endereco: addField(grid, "Logradouro", "endereco", { length: 160, wide: true }),
    numero: addField(grid, "Número", "numero", { length: 30 }),
    complemento: addField(grid, "Complemento", "complemento", { length: 160 }),
  };
  fields.cep.input.inputMode = "numeric";
  fields.cep.input.autocomplete = "postal-code";
  const notice = node("p", grid, "", "ge-contact-wide ge-contact-note");
  notice.setAttribute("role", "status");
  const locate = button(postal, "Buscar", async () => {
    const cep = value(fields.cep).replace("-", "");
    if (!/^\d{8}$/.test(cep)) {
      notice.textContent = "Informe os oito dígitos do CEP.";
      fields.cep.input.focus();
      return;
    }
    locate.disabled = true;
    notice.textContent = "Consultando endereço…";
    const previous = Object.fromEntries(["uf", "municipio", "bairro", "endereco"].map(key => [key, value(fields[key])]));
    try {
      const { data } = await request("contatos/referencias/cep/" + cep);
      if (value(fields.cep).replace("-", "") !== cep) {
        notice.textContent = "";
        return;
      }
      for (const key of Object.keys(previous)) if (value(fields[key]) === previous[key] && typeof data[key] === "string" && data[key]) {
        fields[key].input.value = data[key];
      }
      fields.cep.input.value = cep.slice(0, 5) + "-" + cep.slice(5);
      if (document.activeElement === locate || document.activeElement === fields.cep.input) fields.numero.input.focus();
      notice.textContent = "Confira o endereço e informe o número.";
    } catch (error) { notice.textContent = error.message; }
    finally { locate.disabled = false; }
  });
  locate.setAttribute("aria-label", "Buscar endereço pelo CEP");
  fields.cep.input.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); locate.click(); }
  });
  return fields;
}

function buildContactTypes(grid, request, selected) {
  const block = node("div", grid, "", "ge-contact-wide");
  const { input } = addField(block, "Tipo de contato", "tipoContato", { choices: [["", "Selecione para adicionar"]] });
  const list = node("ul", block, "", "ge-contact-types");
  list.setAttribute("aria-label", "Tipos selecionados");
  const note = node("p", block, "", "ge-contact-note");
  note.setAttribute("role", "status");
  let options = [];
  let loaded = false;
  let touched = false;
  function render() {
    list.replaceChildren();
    for (const [id, description] of selected) {
      const item = node("li", list, description);
      const remove = button(item, "×", () => {
        selected.delete(id);
        render();
        input.focus();
      }, "ge-contact-remove");
      remove.setAttribute("aria-label", "Remover tipo " + description);
    }
    input.replaceChildren(new Option("Selecione para adicionar", ""));
    for (const row of options) if (!selected.has(row.id)) input.add(new Option(row.descricao, row.id));
    input.disabled = input.options.length < 2;
  }
  input.onchange = () => {
    const option = options.find(row => row.id === input.value);
    if (option) {
      touched = true;
      selected.set(option.id, option.descricao);
      render();
    }
  };
  async function load() {
    retry.hidden = true;
    input.disabled = true;
    note.textContent = "Consultando tipos cadastrados…";
    try {
      const { data } = await request("contatos/referencias/tipos");
      if (!block.isConnected) return;
      loaded = true;
      options = data.filter(row => validId(row.id)).map(row => ({ ...row, id: String(row.id) }));
      const client = options.find(row => /^clientes?$/i.test(row.descricao.trim()));
      if (client && !touched) selected.set(client.id, client.descricao);
      render();
      note.textContent = options.length ? "" : "Nenhum tipo de contato disponível no ERP.";
    } catch (error) {
      note.textContent = error.message;
      retry.hidden = false;
    }
  }
  const retry = button(block, "Recarregar tipos", load);
  retry.hidden = true;
  return { load, loaded: () => loaded };
}

export function openOrderContact(request, onCreated) {
  const dialog = node("dialog", document.body, "", "ge-order-contact");
  dialog.setAttribute("aria-labelledby", "ge-order-contact-title");
  const form = node("form", dialog);
  const header = node("header", form);
  const heading = node("h2", header, "Adicionar cadastro");
  heading.id = "ge-order-contact-title";
  const topClose = button(header, "×", () => dialog.close(), "ge-contact-close");
  topClose.setAttribute("aria-label", "Fechar cadastro");
  const main = node("div", form, "", "ge-contact-content");
  const statePanel = node("fieldset", main, "", "ge-contact-status");
  node("legend", statePanel, "Situação do cadastro");
  for (const [id, label] of [["A", "Ativo"], ["I", "Inativo"], ["S", "Sem movimentação"]]) {
    const line = node("label", statePanel);
    const field = node("input", line);
    field.type = "radio";
    field.name = "situacao";
    field.value = id;
    field.checked = id === "A";
    node("span", line, label);
  }
  const identity = buildContactFields(main);
  const address = buildAddress(main, request);
  const contacts = section(main, "Contato");
  const selectedTypes = new Map();
  const channels = {
    email: addField(contacts, "E-mail", "email", { type: "email", length: 250 }),
    emailNotaFiscal: addField(contacts, "E-mail para envio de NF-e", "emailNotaFiscal", { type: "email", length: 250 }),
    celular: addField(contacts, "Celular", "celular", { type: "tel", length: 40 }),
    telefone: addField(contacts, "Telefone", "telefone", { type: "tel", length: 40 }),
  };
  const contactTypes = buildContactTypes(contacts, request, selectedTypes);
  channels.informacoesContato = addField(contacts, "Informações do contato", "informacoesContato", { length: 250, wide: true });
  channels.observacoes = addField(contacts, "Observações", "observacoes", { length: 3000, wide: true, multiline: true });
  const footer = node("footer", form);
  const note = node("p", footer, "", "ge-contact-note");
  note.setAttribute("role", "status");
  const actions = node("div", footer, "", "ge-contact-actions");
  const cancel = button(actions, "Cancelar", () => dialog.close());
  const save = node("button", actions, "Salvar", "ge-contact-primary");
  save.type = "submit";
  let completed = false;
  let pending = false;
  form.onsubmit = async event => {
    event.preventDefault();
    if (pending || completed) return;
    const values = payload({ ...identity, ...channels }, address, selectedTypes, form, contactTypes.loaded());
    if (!values.nome || !values.numeroDocumento) {
      note.textContent = "Preencha o nome e o documento.";
      return;
    }
    if (values.tipo === "J") delete values.rg;
    pending = true;
    save.disabled = cancel.disabled = topClose.disabled = true;
    main.inert = true;
    note.textContent = "Salvando no ERP…";
    try {
      const result = await request("contatos", { method: "POST", body: values });
      completed = true;
      const linked = validId(result.id) && values.situacao !== "I";
      if (linked) onCreated({ id: String(result.id), nome: values.nome });
      if (linked && !result.warning) dialog.close();
      else {
        const feedback = values.situacao === "I" ? "Cadastro inativo salvo. Para vinculá-lo à OS, ative-o no ERP."
          : linked ? "Cliente vinculado à ordem." : "Busque o cliente pelo nome para vinculá-lo à ordem.";
        note.textContent = [result.warning?.replace(/\bBling\b/gi, "ERP"), feedback].filter(Boolean).join(" ");
        save.hidden = true;
        cancel.textContent = "Concluir";
      }
    } catch (error) { note.textContent = error.message; }
    finally {
      pending = false;
      topClose.disabled = cancel.disabled = false;
      save.disabled = main.inert = completed;
    }
  };
  dialog.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
  save.disabled = true;
  contactTypes.load().finally(() => { if (!completed && !pending) save.disabled = false; });
  return dialog;
}
