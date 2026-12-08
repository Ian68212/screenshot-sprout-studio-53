const endpoint = "fiscal/saidas/manual";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function node(tag, text, props = {}) {
  const field = Object.assign(document.createElement(tag), props);
  if (text) field.textContent = text;
  return field;
}
function button(text, action) {
  return node("button", text, { type: "button", onclick: action });
}
function group(target, title, className = "ge-nfe-form-grid") {
  const section = node("fieldset");
  const fields = node("div", "", { className });
  section.append(node("legend", title), fields);
  target.append(section);
  return fields;
}
function fill(fields, data) {
  for (const [name, field] of Object.entries(fields)) {
    if (data[name] != null) field.value = String(data[name]);
  }
}
function values(fields) {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value]));
}
function fields(target, setup) {
  return Object.fromEntries(setup.map(([name, label, config]) => {
    let field;
    if (Array.isArray(config)) {
      field = node("select");
      for (const [key, title] of config) field.add(new Option(title, key));
    } else {
      const { tag = "input", ...props } = config ?? {};
      field = node(tag, "", props);
    }
    const wrapper = node("label", label + (field.required ? " *" : ""));
    if (field.tagName === "TEXTAREA") wrapper.className = "ge-nfe-span";
    wrapper.append(field);
    target.append(wrapper);
    return [name, field];
  }));
}
function picker(target, name, kind, request, select, alternate) {
  const wrapper = node("div", "", { className: "ge-nfe-lookup" });
  const query = node("input", "", { type: "search", maxLength: 100, placeholder: name, ariaLabel: name });
  const results = node("div", "", { className: "ge-nfe-options" });
  const status = node("p");
  status.setAttribute("role", "status");
  let latest = 0;
  async function search(resource) {
    const revision = ++latest;
    if (kind !== "naturezas" && query.value.trim().length < 2) {
      status.textContent = "Digite pelo menos dois caracteres.";
      return;
    }
    status.textContent = "Consultando…";
    results.replaceChildren();
    try {
      const { data } = await request(endpoint + "/referencias/" + resource + "?q=" + encodeURIComponent(query.value.trim()));
      if (revision !== latest || !wrapper.isConnected) return;
      status.textContent = data.length ? "Selecione um resultado." : "Nenhum resultado.";
      for (const item of data) results.append(button([item.nome, item.codigo].filter(Boolean).join(" · "), async () => {
        const selection = ++latest;
        results.replaceChildren();
        status.textContent = "Carregando dados…";
        try {
          const detail = kind === "naturezas" ? item : await request(endpoint + "/referencias/" + kind + "/" + item.id);
          if (selection !== latest || !wrapper.isConnected) return;
          select(detail);
          status.textContent = "";
          query.value = "";
        } catch (error) { if (selection === latest) status.textContent = error.message; }
      }));
    } catch (error) { if (revision === latest) status.textContent = error.message; }
  }
  const label = node("label", name);
  label.append(query);
  const controls = node("div");
  controls.append(label, button(kind === "naturezas" ? "Consultar naturezas" : "Buscar", () => search(kind)));
  if (alternate) controls.append(button("Buscar por código", () => search(alternate)));
  query.onkeydown = event => {
    if (event.key === "Enter") { event.preventDefault(); search(kind); }
  };
  wrapper.append(controls, status, results);
  target.append(wrapper);
}

const req = { required: true };
const decimal = { inputMode: "decimal", placeholder: "0,00", maxLength: 14 };
const purposes = [["1", "Normal"], ["2", "Complementar"], ["3", "Ajuste"], ["4", "Devolução"]];
const freightModes = [["9", "Sem frete"], ["0", "Por conta do remetente"], ["1", "Por conta do destinatário"],
  ["2", "Por conta de terceiros"], ["3", "Transporte próprio do remetente"], ["4", "Transporte próprio do destinatário"]];

const issuerStates = "11 RO 12 AC 13 AM 14 RR 15 PA 16 AP 17 TO 21 MA 22 PI 23 CE 24 RN 25 PB 26 PE 27 AL 28 SE 29 BA 31 MG 32 ES 33 RJ 35 SP 41 PR 42 SC 43 RS 50 MS 51 MT 52 GO 53 DF".split(" ");
const validStates = new Set(issuerStates.filter((_, index) => index % 2));

function interstateWarning(origin, destination, cfop, description, index) {
  if (!validStates.has(origin) || !validStates.has(destination) || origin === destination) return "";
  const code = String(cfop ?? "").replace(".", "");
  if (!/^5\d{3}$/.test(code)) return "";
  return "Item " + index + " · " + description + ": confira o CFOP " + code + " da origem para a saída de " + origin + " para " + destination + ".";
}

function showSourceSections(form, source) {
  const sections = [
    ["Documento referenciado", source.documentosReferenciados], ["Compra governamental", source.compraGovernamental],
    ["Cálculo de imposto", source.totais ?? source.impostos], ["Retenções", source.retencoes],
    ["Transportador e volumes", source.transporte], ["Pagamento", source.parcelas],
    ["Pessoas autorizadas a acessar o XML", source.pessoasAutorizadas ?? source.autorizadosXML],
    ["Intermediador", source.intermediador], ["Informações adicionais", source.informacoesComplementares ?? source.observacoes]
  ];
  const panel = node("section");
  panel.append(node("h3", "Conferência da nota de origem"));
  function render(value) {
    if (value == null || value === "") return node("span", "Não informado");
    if (typeof value !== "object") return node("span", String(value));
    const list = node("dl");
    for (const [key, child] of Object.entries(value)) {
      list.append(node("dt", Array.isArray(value) ? "Registro " + (Number(key) + 1) : key.replace(/([a-z])([A-Z])/g, "$1 $2")));
      const content = node("dd");
      content.append(render(child));
      list.append(content);
    }
    return list.childElementCount ? list : node("span", "Sem registros");
  }
  for (const [title, value] of sections) {
    const details = node("details");
    details.append(node("summary", title), value == null ? node("p", "Informação não retornada pelo ERP.") : render(value));
    panel.append(details);
  }
  form.append(panel);
}

export function createManualInvoice(modal, { request, open, refresh, fromOrder, source, purpose, entrada = false }) {
  modal.dialog.classList.add("ge-nfe-editor");
  modal.close.textContent = "Cancelar";
  const title = modal.dialog.querySelector("h3");
  const editorHeader = node("header", "", { className: "ge-nfe-editor-header" });
  modal.dialog.prepend(editorHeader);
  editorHeader.append(title, modal.close);
  const form = node("form", "", { className: "ge-nfe-form" });
  const intro = node("div", "", { className: "ge-nfe-form-intro" });
  intro.append(node("p", "Preencha os dados para salvar a nota no ERP e revisar seus dados antes da transmissão."),
    button("Gerar a partir de pedido de venda", () => {
      if (hasEdits && !confirm("Descartar os dados preenchidos e buscar um pedido de venda?")) return;
      modal.dialog.close();
      fromOrder();
    }));
  const warning = node("section");
  warning.setAttribute("role", "alert");
  warning.hidden = true;
  warning.style.cssText = "border-left:4px solid #b57912;background:#fff4d4;color:#563e16;padding:14px 18px;white-space:pre-line";
  form.append(warning, intro);
  const header = group(form, "Dados da operação");
  const attemptId = crypto.randomUUID();
  fields(header, [["numeroAutomatico", "Número da nova nota", { readOnly: true, value: "Automático ao salvar" }]]);
  const headerFields = fields(header, [
    ["tipoSaida", "Tipo de saída", { readOnly: true, value: entrada ? "Entrada própria" : "Emissão própria" }],
    ...(source ? [["serieOrigem", "Série da nota de origem", { readOnly: true, value: source.serie ?? "Não informada" }]] : []),
    ["loja", "Canal de venda", [["", "Padrão do ERP"]]],
    ["finalidade", "Finalidade", purposes],
    ["data", "Data de saída", { ...req, type: "date" }],
    ["hora", "Hora de saída", { ...req, type: "time" }],
  ]);
  const now = new Date();
  headerFields.data.value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  headerFields.hora.value = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(now);
  const hint = node("p", "O ERP atribui o número na série da natureza de operação selecionada ao salvar.");
  hint.className = "ge-nfe-span ge-nfe-hint";
  header.append(hint);
  const nature = node("input", "", { readOnly: true, placeholder: "Selecione uma natureza cadastrada" });
  let natureId = "";
  picker(header, "Natureza de operação", "naturezas", request, item => { nature.value = item.nome; natureId = item.id; hasEdits = true; });
  const natureLabel = node("label", "Natureza selecionada *");
  natureLabel.append(nature);
  header.append(natureLabel);

  const recipient = group(form, "Destinatário");
  let contactId;
  picker(recipient, "Localizar contato no ERP", "contatos", request, detail => {
    contactId = detail.id;
    fill(contactFields, Object.fromEntries(Object.keys(contactFields).map(name => [name, ""])));
    fill(addressFields, Object.fromEntries(Object.keys(addressFields).map(name => [name, ""])));
    fill(contactFields, detail);
    fill(addressFields, detail.endereco ?? {});
    syncRecipient();
    hasEdits = true;
  });
  const contactFields = fields(recipient, [
    ["nome", "Nome ou razão social", { ...req, maxLength: 120 }],
    ["tipoPessoa", "Tipo de pessoa", [["", "Selecione"], ["J", "Jurídica"], ["F", "Física"]]],
    ["numeroDocumento", "CPF / CNPJ", { ...req, maxLength: 20 }],
    ["contribuinte", "Indicador de IE", [["", "Selecione"], ["1", "Contribuinte ICMS"], ["2", "Contribuinte isento"], ["9", "Não contribuinte"]]],
    ["ie", "Inscrição estadual", { maxLength: 25 }], ["telefone", "Telefone", { type: "tel", maxLength: 30 }],
    ["email", "E-mail fiscal", { type: "email", maxLength: 200 }],
  ]);
  const addressFields = fields(recipient, [
    ["cep", "CEP", { ...req, maxLength: 10 }], ["uf", "UF", { ...req, maxLength: 2 }],
    ["municipio", "Município", { ...req, maxLength: 70 }], ["bairro", "Bairro", { ...req, maxLength: 70 }],
    ["endereco", "Logradouro", { ...req, maxLength: 120 }], ["numero", "Número / S/N", { ...req, maxLength: 20 }],
    ["complemento", "Complemento", { maxLength: 70 }],
  ]);
  for (const key of ["nome", "tipoPessoa", "numeroDocumento"]) contactFields[key].addEventListener("change", () => { contactId = undefined; });
  function syncRecipient() {
    contactFields.ie.required = contactFields.contribuinte.value === "1";
  }
  contactFields.tipoPessoa.required = contactFields.contribuinte.required = true;
  contactFields.contribuinte.onchange = syncRecipient;

  const items = group(form, "Itens da nota", "ge-nfe-form-stack");
  const itemRows = new Map();
  const originCodes = new WeakMap();
  const fiscalReview = node("aside");
  fiscalReview.setAttribute("role", "status");
  form.insertBefore(fiscalReview, intro);
  function reviewCodes() {
    if (!source || entrada || purpose) return;
    const key = String(source.chaveAcesso ?? "");
    const ufIndex = /^\d{44}$/.test(key) ? issuerStates.indexOf(key.slice(0, 2)) : -1;
    const origin = source.emitente?.endereco?.uf ?? (ufIndex >= 0 ? issuerStates[ufIndex + 1] : "");
    const destination = addressFields.uf.value.trim().toUpperCase();
    const notes = Array.from(itemRows.values(), (item, index) => interstateWarning(origin, destination, originCodes.get(item), item.descricao.value, index + 1)).filter(Boolean);
    fiscalReview.replaceChildren();
    if (notes.length) fiscalReview.append(node("strong", "Atenção · Confira a natureza de operação"), ...notes.map(message => node("p", message)));
    fiscalReview.hidden = !notes.length;
  }
  const installments = new Map();
  const itemTotal = node("strong");
  const charges = group(form, "Frete, valores e pagamento");
  const chargeFields = fields(charges, [
    ["fretePorConta", "Modalidade do frete", freightModes], ["frete", "Frete (R$)", decimal],
    ["seguro", "Seguro (R$)", decimal], ["despesas", "Outras despesas (R$)", decimal], ["desconto", "Desconto (R$)", decimal],
  ]);
  const payment = node("div", "", { className: "ge-nfe-span ge-nfe-form-stack" });
  const paymentRows = node("div", "", { className: "ge-nfe-form-stack" });
  const paymentsStatus = node("p");
  paymentsStatus.setAttribute("role", "status");
  let paymentOptions;
  const addInstallment = button("Adicionar parcela", async () => {
    if (installments.size >= 36) return;
    addInstallment.disabled = true;
    try {
      paymentOptions ??= (await request(endpoint + "/referencias/formas")).data;
      if (!modal.dialog.open) return;
      if (!paymentOptions.length) { paymentsStatus.textContent = "Nenhuma forma de pagamento disponível."; return; }
      const row = node("div", "", { className: "ge-nfe-form-grid ge-nfe-item" });
      const fieldsForRow = fields(row, [
        ["data", "Vencimento", { ...req, type: "date" }],
        ["valor", "Valor (R$)", { ...decimal, ...req }],
        ["formaPagamento", "Forma de pagamento", [["", "Selecione"], ...paymentOptions.map(item => [item.id, item.nome])]],
      ]);
      fieldsForRow.formaPagamento.required = true;
      row.append(button("Remover parcela", () => { installments.delete(row); row.remove(); }));
      installments.set(row, fieldsForRow);
      paymentRows.append(row);
      hasEdits = true;
      paymentsStatus.textContent = "";
    } catch (error) { paymentsStatus.textContent = error.message; }
    finally { addInstallment.disabled = false; }
  });
  payment.append(paymentRows, addInstallment, paymentsStatus);
  charges.append(payment);

  const additional = group(form, "Documentos e observações");
  const otherFields = fields(additional, [
    ["chaves", "Chaves de NF-e referenciadas", { tag: "textarea", rows: 2, maxLength: 3000, placeholder: "Uma chave de 44 dígitos por linha" }],
    ["observacoes", "Informações complementares", { tag: "textarea", rows: 3, maxLength: 2000 }],
  ]);
  const footer = node("div", "", { className: "ge-nfe-form-footer" });
  const save = node("button", "Salvar nota", { type: "submit", className: "ge-nfe-primary" });
  form.id = "ge-nfe-manual-form";
  save.setAttribute("form", form.id);
  editorHeader.append(save);
  footer.append(itemTotal);
  form.append(footer);
  modal.body.append(form);

  let busy = false;
  let hasEdits = false;
  const displayDecimal = field => Number(field.value.replace(",", ".")) || 0;
  function updateTotal() {
    let cents = 0;
    for (const item of itemRows.values()) cents += Math.round(displayDecimal(item.quantidade) * displayDecimal(item.valor) * 100);
    reviewCodes();
    itemTotal.textContent = "Subtotal dos itens · " + currency.format(cents / 100);
  }
  function addItem() {
    if (itemRows.size >= 100) return;
    const row = node("div", "", { className: "ge-nfe-form-grid ge-nfe-item ge-nfe-product-row" });
    picker(row, "Localizar produto no ERP", "produtos", request, item => {
      originCodes.delete(itemFields);
      fill(itemFields, { codigo: "", descricao: "", unidade: "", valor: "", classificacaoFiscal: "", origem: "" });
      fill(itemFields, item);
      updateTotal();
      hasEdits = true;
    }, "codigos");
    const itemFields = fields(row, [
      ["descricao", "Produto ou serviço", { ...req, maxLength: 120 }],
      ["codigo", "Código", { ...req, maxLength: 60 }], ["unidade", "Unidade", { ...req, maxLength: 10 }],
      ["quantidade", "Quantidade", { ...decimal, ...req, value: "1" }], ["valor", "Valor unitário (R$)", { ...decimal, ...req }],
      ["classificacaoFiscal", "NCM", { maxLength: 10, inputMode: "numeric" }],
      ["tipo", "Tipo do item", [["P", "Produto"], ["S", "Serviço"]]],
      ["origem", "Código de origem", [["", "Selecione"], ...Array.from({ length: 9 }, (_, number) => [String(number), number === 0 ? "0 · Nacional" : String(number)])]],
      ["informacoesAdicionais", "Informações do item", { tag: "textarea", rows: 1, maxLength: 500 }],
    ]);
    row.append(button("Remover item", () => { itemRows.delete(row); row.remove(); updateTotal(); hasEdits = true; }));
    itemRows.set(row, itemFields);
    items.insertBefore(row, addItemButton);
  }
  const addItemButton = button("Adicionar item", () => { addItem(); updateTotal(); hasEdits = true; });
  items.append(addItemButton);
  if (source) {
    headerFields.finalidade.value = String(purpose ?? source.finalidade ?? 1);
    const recipient = source.contato ?? {};
    contactId = recipient.id;
    fill(contactFields, { ...recipient, tipoPessoa: recipient.tipoPessoa ?? recipient.tipo, contribuinte: recipient.contribuinte ?? recipient.indicadorIe });
    if (contactId) {
      const originalContact = contactId;
      request(endpoint + "/referencias/contatos/" + encodeURIComponent(originalContact)).then(detail => {
        if (!modal.dialog.open || contactId !== originalContact) return;
        for (const [key, field] of Object.entries(contactFields)) {
          if (!field.value && detail[key] != null) field.value = String(detail[key]);
        }
        syncRecipient();
      }).catch(() => {});
    }
    fill(addressFields, recipient.endereco ?? {});
    syncRecipient();
    fill(chargeFields, {...source, ...source.transporte});
    fill(otherFields, {observacoes:source.observacoes, chaves:purpose ? source.chaveAcesso : ""});
    if (!purpose && !entrada && source.naturezaOperacao?.id) {
      natureId = source.naturezaOperacao.id;
      nature.value = source.naturezaOperacao.descricao || source.naturezaOperacao.nome || String(natureId);
    }
    for (const item of source.itens ?? []) {
      addItem();
      const clonedItem = Array.from(itemRows.values()).at(-1);
      originCodes.set(clonedItem, item.cfop ?? item.tributacao?.cfop);
      fill(clonedItem, item);
    }
    showSourceSections(form, source);
    hasEdits = true;
  }
  if (!itemRows.size) addItem();
  updateTotal();
  form.oninput = () => { hasEdits = true; updateTotal(); };
  const checkClose = () => !busy && (!hasEdits || confirm("Descartar os dados preenchidos nesta nota?"));
  modal.close.onclick = () => { if (checkClose()) modal.dialog.close(); };
  modal.dialog.addEventListener("cancel", event => { if (!checkClose()) event.preventDefault(); });

  request("fiscal/saidas/canais").then(({ data }) => {
    if (!modal.dialog.open) return;
    for (const item of data) headerFields.loja.add(new Option(item.descricao, item.id));
    if (source?.loja?.id && !headerFields.loja.value) headerFields.loja.value = String(source.loja.id);
  }).catch(error => { if (modal.dialog.open) modal.note.textContent = error.message; });

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    if (!natureId || !itemRows.size) {
      modal.note.textContent = "Selecione uma natureza de operação e inclua ao menos um item.";
      return;
    }
    const body = {
      entrada, ...values(headerFields), ...values(chargeFields), ...values(otherFields), natureza: natureId,
      contato: { ...values(contactFields), id: contactId, endereco: values(addressFields) },
      itens: Array.from(itemRows.values(), values), parcelas: Array.from(installments.values(), values), confirmar: true,
    };
    body.tentativa = attemptId;
    if (!confirm("Salvar a nova NF-e com numeração automática no ERP para revisão?")) return;
    busy = save.disabled = modal.close.disabled = form.inert = true;
    modal.note.textContent = "Salvando nota…";
    try {
      const invoice = await request(endpoint, { method: "POST", body });
      form.remove();
      save.remove();
      modal.close.textContent = "Voltar à lista";
      hasEdits = false;
      modal.note.textContent = "NF-e nº " + invoice.numero + " · Série " + invoice.serie + " salva no ERP. Confira os dados antes de transmitir.";
      modal.body.append(button("Abrir nota salva", () => { modal.dialog.close(); open(invoice.id); }));
      refresh();
    } catch (error) {
      modal.note.textContent = "";
      warning.replaceChildren(node("strong", "Atenção"), node("p", "Não foi possível confirmar a gravação da nota fiscal."), node("p", error.message));
      warning.hidden = false;
      warning.scrollIntoView({ block: "center" });
    }
    finally { busy = save.disabled = modal.close.disabled = form.inert = false; }
  };
}
