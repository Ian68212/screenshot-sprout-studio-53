const endpoint = "fiscal/saidas/manual";
const amount = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const money = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plainDecimal = value => {
  const raw = String(value ?? "").trim();
  return /^\d{1,3}(?:\.\d{3})+,\d+$/.test(raw) ? raw.replaceAll(".", "").replace(",", ".") : raw.replace(",", ".");
};
const number = value => Number(plainDecimal(value));
const formatted = (value, format = amount) => value === "" || value == null || !Number.isFinite(number(value)) ? "—" : format.format(number(value));
const lineValue = item => Math.round(number(item.quantidade) * number(item.valor) * 100) / 100;
const glyphs = {
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  cubes: "m12 2 5 3-5 3-5-3z M7 5v6l5 3 5-3V5 M12 8v6 M2 14l5-3 5 3-5 3z M2 14v5l5 3 5-3v-5 M7 17v5 M12 14l5-3 5 3-5 3z M17 17v5l5-3v-5",
  cube: "m12 2 9 5-9 5-9-5z M3 7v10l9 5 9-5V7 M12 12v10",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z M12 11v6 M12 7h.01",
  edit: "m15 5 4 4 M3 21l5-1L21 7a2 2 0 0 0-4-4L4 16z",
  trash: "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
};
function el(tag, text, className) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}
function action(label, fn, className) {
  const b = el("button", label, className);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function icon(label, name, fn) {
  const b = action("", fn, "rx-item-icon rx-icon-" + name);
  b.title = label;
  b.setAttribute("aria-label", label);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", glyphs[name]);
  svg.append(path);
  b.append(svg);
  return b;
}
function listing(headers, rows) {
  const table = el("table", null, "rx-item-listing");
  const head = el("thead"), tr = el("tr"), body = el("tbody");
  for (const title of headers) tr.append(el("th", title));
  head.append(tr);
  for (const row of rows) {
    const line = el("tr");
    for (const value of row) line.append(el("td", value ?? "—"));
    body.append(line);
  }
  table.append(head, body);
  return table;
}
const origins = [["", "Selecione"], ...["Nacional", "Estrangeira – importação direta", "Estrangeira – mercado interno", "Nacional – conteúdo importado de 40% a 70%", "Nacional – processos produtivos básicos", "Nacional – conteúdo importado até 40%", "Estrangeira – importação direta sem similar", "Estrangeira – mercado interno sem similar", "Nacional – conteúdo importado acima de 70%"].map((label, i) => [String(i), i + " · " + label])];
const numeric = { inputMode: "decimal", maxLength: 15, pattern: "[0-9]{1,9}([.,][0-9]{1,4})?" };
const required = { required: true };
const groups = {
  head: [["descricao", "Descrição", { ...required, maxLength: 120 }], ["codigo", "Código", { ...required, maxLength: 60 }], ["tipo", "Tipo", [["P", "Produto"], ["S", "Serviço"]]]],
  main: [
    ["quantidade", "Quantidade", { ...numeric, ...required }], ["unidade", "Unidade", { ...required, maxLength: 10 }],
    ["valor", "Valor unitário", { ...numeric, ...required }], ["cfop", "CFOP", { pattern: "[1-7][.]?[0-9]{3}", maxLength: 5 }],
    ["classificacaoFiscal", "NCM", { maxLength: 10 }], ["cest", "CEST", { maxLength: 10 }], ["gtin", "GTIN/EAN", { maxLength: 14 }],
    ["informacoesAdicionais", "Informações adicionais do item", { tag: "textarea", maxLength: 500, rows: 2 }],
  ],
  icms: [["origem", "Origem do produto", origins], ["icmsSt", "Situação tributária do ICMS", { pattern: "[0-9]{1,3}", maxLength: 3 }],
    ["icmsOrigem", "Origem na tributação do ICMS", origins], ["icmsModalidade", "Modalidade da base de cálculo", [["", "Da natureza"], ["0", "Margem de valor agregado"], ["1", "Pauta"], ["2", "Preço tabelado máximo"], ["3", "Valor da operação"]]],
    ["icmsAliquota", "Alíquota ICMS (%)", numeric], ["icmsValor", "Valor ICMS (R$)", { ...numeric, pattern: "[0-9]{1,9}([.,][0-9]{1,2})?" }]],
  other: [["numeroPedidoCompra", "Número do pedido de compra", { maxLength: 15 }], ["tributosAproximados", "Valor aproximado dos tributos (R$)", { ...numeric, pattern: "[0-9]{1,9}([.,][0-9]{1,2})?" }],
    ["unidadeTributaria", "Unidade tributária", { maxLength: 10 }], ["quantidadeTributaria", "Quantidade tributária", numeric],
    ["chaveItem", "Chave de acesso do documento de origem", { maxLength: 44, pattern: "[0-9]{44}" }], ["numeroItemOrigem", "Número do item de origem", { maxLength: 3, pattern: "[1-9][0-9]{0,2}" }]],
  stock: [["pesoBruto", "Peso bruto (kg)", numeric], ["pesoLiquido", "Peso líquido (kg)", numeric]],
  exports: [["drawback", "Número do ato concessório de drawback", { maxLength: 20 }],
    ["registroExportacao", "Número do registro de exportação", { maxLength: 20 }],
    ["chaveExportacao", "Chave de acesso da NF-e recebida para exportação", { maxLength: 44, pattern: "[0-9]{44}" }]],
  service: [["codigoServico", "Código do serviço", { maxLength: 30 }]],
};
const tabs = [
  ["main", "Dados do item"], ["icms", "ICMS"], ["ipi", "IPI"], ["service", "ISSQN"], ["pis", "PIS/COFINS"], ["imports", "Importação"], ["exports", "Exportação"],
  ["other", "Outros"], ["stock", "Estoque"], ["withheld", "Retenções"], ["is", "IS"], ["ibs", "IBS"], ["cbs", "CBS"],
];
const taxSections = {
  icms: ["ICMS"], ipi: ["IPI", "impostoDevol"], service: ["ISSQN"], pis: ["PIS", "PISST", "COFINS", "COFINSST"],
  imports: ["DI", "II"], stock: ["rastro"], withheld: ["retencoes", "retTrib"], is: ["IS"], ibs: ["gIBSUF", "gIBSMun", "gIBSCredPres", "gIBSEstornoCred"], cbs: ["gCBS", "gCBSCredPres", "gCBSEstornoCred"]
};
const sourceFields = [
  ["frete", "vFrete", "Frete do item (R$)"], ["desconto", "vDesc", "Desconto do item (R$)"],
  ["tipoDesconto", "", "Tipo de desconto"], ["gtinEmbalagem", "cEANTrib", "GTIN/EAN tributário"],
  ["codigoBarras", "cBarra", "Código de barras interno"], ["codigoBarrasTributario", "cBarraTrib", "Código de barras tributário"],
  ["volumes", "", "Volumes"], ["faturado", "", "Faturado"],
  ["informacoesComplementares", "infAdProd", "Informações complementares do item"],
  ["informacoesFisco", "", "Informações de interesse do fisco do item"],
];
const xmlNames = { CST: "Situação tributária", cEnq: "Código de enquadramento", cClassTrib: "Classificação tributária", vBC: "Base de cálculo", vIPI: "Valor do IPI", pIPI: "Alíquota IPI", vPIS: "Valor do PIS", pPIS: "Alíquota PIS", vCOFINS: "Valor da COFINS", pCOFINS: "Alíquota COFINS", nLote: "Número do lote", qLote: "Quantidade do lote", dFab: "Data de fabricação", dVal: "Data de validade" };
function flatten(value, prefix = "") {
  return Object.entries(value ?? {}).flatMap(([key, entry]) => {
    const name = [prefix, xmlNames[key] || key].filter(Boolean).join(" · ");
    return entry != null && typeof entry === "object" ? flatten(entry, name) : entry == null ? [] : [[name, String(entry)]];
  });
}
export function readSourceItem(initial, resetFiscal) {
  const icms = initial.impostos?.icms ?? {};
  const data = { ...initial, cfop: initial.cfop ?? initial.tributacao?.cfop, codigoServico: initial.codigoServico,
    unidadeTributaria: initial.unidadeTributavel?.unidade, quantidadeTributaria: initial.unidadeTributavel?.quantidade,
    chaveItem: initial.documentoReferenciado?.chaveAcesso, numeroItemOrigem: initial.documentoReferenciado?.numeroItem,
    tributosAproximados: initial.impostos?.valorAproximadoTotalTributos, icmsSt: icms.st, icmsOrigem: icms.origem,
    icmsModalidade: icms.modalidade, icmsAliquota: icms.aliquota, icmsValor: icms.valor };
  // O ERP devolve grupos opcionais vazios com quantidade ou número de item igual a zero.
  if (!data.unidadeTributaria && number(data.quantidadeTributaria) === 0) delete data.quantidadeTributaria;
  if (!data.chaveItem && number(data.numeroItemOrigem) === 0) delete data.numeroItemOrigem;
  if (resetFiscal) for (const key of ["cfop", "tributosAproximados", ...groups.icms.map(([key]) => key).filter(key => key !== "origem")]) delete data[key];
  if (!resetFiscal) Object.assign(data, { drawback: initial.exportacao?.drawback, registroExportacao: initial.exportacao?.registroExportacao, chaveExportacao: initial.exportacao?.chaveAcessoNFe });
  const result = {};
  for (const [key] of Object.values(groups).flat()) result[key] = String(data[key] ?? (key === "tipo" ? "P" : key === "quantidade" ? "1" : ""));
  return result;
}
function useCatalogData(item, detail) {
  if (item.codigo !== detail.codigo) return readSourceItem({ ...detail, quantidade: item.quantidade }, true);
  const next = { ...item };
  for (const key of ["descricao", "codigo", "unidade", "tipo", "valor", "classificacaoFiscal", "origem", "gtin", "cest", "pesoBruto", "pesoLiquido"]) {
    if (detail[key] != null) next[key] = String(detail[key]);
  }
  if (number(item.valor) !== number(next.valor)) next.icmsValor = next.tributosAproximados = "";
  return next;
}
export function invoiceItems({ target, host, request, can, fields, picker, nature, contact, source, entrada, resetFiscal, onChange }) {
  const scroll = el("div", null, "rx-items-scroll");
  const table = listing(["", "Produto ou serviço", "Código", "UN", "Qtde", "Preço un.", "Preço total", "NCM", "Ações", ""], []);
  table.className = "rx-items-table";
  const tbody = table.querySelector("tbody"), rows = [];
  scroll.append(table);
  const add = action("+ Adicionar outro item (Alt+Z)", () => edit(null), "rx-add-item");
  target.append(scroll, add);
  let overlay, xmlPromise;
  function popup(title) {
    const previous = document.activeElement;
    const previousEntry = rows.find(entry => entry.tr?.contains(previous));
    const d = el("dialog", null, "rx-item-dialog");
    const head = el("header"), main = el("div", null, "rx-item-dialog-body"), foot = el("footer");
    const h = el("h3", title);
    const close = action("×", () => d.close(), "rx-item-close");
    close.setAttribute("aria-label", "Fechar");
    head.append(h, close);
    d.setAttribute("aria-label", title);
    d.append(head, main, foot);
    host.append(d);
    d.addEventListener("cancel", event => event.stopPropagation());
    d.addEventListener("close", event => {
      event.stopPropagation();
      d.remove();
      if (overlay === d) overlay = null;
      const target = previous?.isConnected && host.contains(previous) ? previous : previousEntry?.tr.querySelector(".rx-icon-edit");
      (target ?? add).focus();
    });
    overlay = d;
    d.showModal();
    return { d, main, foot, close };
  }
  function note(panel, message) { panel.replaceChildren(el("p", message)); }
  async function exact(code) {
    if (!code?.trim()) return null;
    const { data } = await request(endpoint + "/referencias/codigos?q=" + encodeURIComponent(code));
    const matches = data.filter(item => item.codigo === code);
    if (matches.length > 1) throw new Error("Mais de um cadastro tem este código. Confira o SKU.");
    return matches[0] ?? null;
  }
  async function stock(panel, item, byDeposit) {
    note(panel, "Consultando estoque…");
    try {
      const product = await exact(item.codigo);
      if (!product) return note(panel, "O SKU do item ainda não tem vínculo com o catálogo.");
      const { data } = await request("consulta/estoques?ids=" + encodeURIComponent(product.id));
      const balance = data.find(row => String(row.produto?.id) === String(product.id));
      if (!balance) return note(panel, "O ERP não devolveu saldo para este SKU.");
      const projected = val => val == null ? "—" : formatted(number(val) + (entrada ? 1 : -1) * number(item.quantidade));
      if (byDeposit) {
        const { data: names } = await request("consulta/depositos?limite=100");
        const deposits = (balance.depositos ?? []).map(row => [names.find(n => String(n.id) === String(row.id))?.descricao || "Depósito " + row.id,
          formatted(row.saldoFisico), formatted(row.saldoVirtual), projected(row.saldoFisico)]);
        if (!deposits.length) return note(panel, "O ERP não retornou saldos por depósito.");
        panel.replaceChildren(listing(["Depósito", "Físico", "Disponível", "Se o item for lançado neste depósito"], deposits));
      } else {
        const ficha = can("cadastros.ver") ? await request("catalogo/produtos/" + product.id + "/ficha").catch(() => null) : null;
        panel.replaceChildren(listing(["Estoque", "Quantidade"], [["Saldo físico", formatted(balance.saldoFisicoTotal)],
          ["Saldo disponível", formatted(balance.saldoVirtualTotal)], ["Estoque mínimo", formatted(ficha?.data?.estoque?.minimo)],
          ["Estoque máximo", formatted(ficha?.data?.estoque?.maximo)], ["Físico após o lançamento do item", projected(balance.saldoFisicoTotal)]]));
      }
    } catch (error) { note(panel, error.message); }
  }
  function history(item) {
    const { main, foot, d } = popup("Histórico do produto para o cliente");
    const contactId = contact();
    if (!contactId || !item.codigo) return note(main, "Selecione um contato cadastrado e informe o SKU do produto.");
    const out = listing(["Pedido", "Data", "Unidade", "Quantidade", "Preço unitário"], []);
    const message = el("p");
    message.setAttribute("role", "status");
    main.append(el("h4", item.descricao), out, message);
    let page = 1, total = 0;
    const next = action("Consultar mais pedidos", load);
    foot.append(next);
    async function load() {
      next.disabled = true;
      message.textContent = "Consultando pedidos do cliente…";
      try {
        const response = await request(endpoint + "/historico-item?" + new URLSearchParams({ contato: contactId, codigo: item.codigo, pagina: page }));
        if (!d.open) return;
        for (const record of response.data) {
          const tr = el("tr");
          for (const v of [record.pedido, record.data, record.unidade, formatted(record.quantidade), formatted(record.valor, money)]) tr.append(el("td", v));
          out.querySelector("tbody").append(tr);
        }
        total += response.consultados;
        message.textContent = total + " pedido(s) consultado(s). " + (out.querySelector("tbody").childElementCount ? "" : "O produto não aparece nesses pedidos.");
        next.hidden = !response.mais;
        page++;
      } catch (error) { message.textContent = error.message; }
      finally { next.disabled = false; }
    }
    load();
  }
  async function reconcile(entry) {
    const item = entry.data;
    const { main, foot, d } = popup("Conciliar produto da nota");
    note(main, "Consultando o código no catálogo…");
    try {
      const current = await exact(item.codigo);
      if (!d.open) return;
      const product = current ? await request(endpoint + "/referencias/produtos/" + current.id) : {};
      if (!d.open) return;
      const pairs = [["Nome", "descricao", "nome"], ["Unidade", "unidade", "unidade"], ["Preço", "valor", "preco"]];
      const body = listing(["Campo", "Na nota", "No catálogo"], pairs.map(([label, key]) => [label, item[key], product[key] ?? "—"]));
      main.replaceChildren(el("h4", "SKU " + item.codigo), body);
      const use = detail => {
        if (item.codigo !== detail.codigo) entry.original = null;
        entry.data = useCatalogData(item, detail);
        render();
        onChange();
        d.close();
      };
      picker(main, "Vincular outro produto pelo nome ou código", "produtos", request, use, "codigos");
      if (current) foot.append(action("Usar cadastro neste item", () => use(product)));
      if (!can(current ? "cadastros.editar" : "cadastros.criar")) return;
      const message = el("p");
      main.append(message);
      const label = current ? "Atualizar produto no catálogo" : "Criar produto no catálogo";
      const write = action(label, async () => {
        if (!confirm(label + " com os valores exibidos na coluna Na nota? A alteração do cadastro é imediata.")) return;
        write.disabled = true;
        const payload = { nome: item.descricao, unidade: item.unidade, preco: number(item.valor) };
        if (!current) Object.assign(payload, { codigo: item.codigo, tipo: item.tipo });
        try {
          const result = await request(current ? "produtos/" + current.id : "produtos", { method: current ? "PATCH" : "POST", body: payload });
          if (d.open) { message.textContent = result.warning || "Cadastro confirmado no ERP."; write.remove(); }
        } catch (error) { message.textContent = error.message; write.disabled = false; }
      }, "rx-item-primary");
      foot.append(write);
    } catch (error) { note(main, error.message); }
  }
  async function originalXml() {
    const key = String(source?.chaveAcesso ?? "");
    if (!can("fiscal.exportar") || !/^\d{44}$/.test(key)) return null;
    if (!xmlPromise) xmlPromise = (async () => {
      const result = await fetch("/colaborador/api/bling/fiscal/nfe/" + key + "/xml", { credentials: "same-origin" });
      if (!result.ok) throw new Error("A consulta do XML de origem falhou (" + result.status + ").");
      const doc = new DOMParser().parseFromString(await result.text(), "application/xml");
      const info = doc.getElementsByTagNameNS("*", "infNFe")[0];
      if (!info || info.getAttribute("Id") !== "NFe" + key) throw new Error("O XML recebido não corresponde à nota de origem.");
      return Array.from(info.children).filter(n => n.localName === "det");
    })().catch(error => { xmlPromise = null; throw error; });
    return xmlPromise;
  }
  async function xmlLine(entry) {
    if (!entry?.original) return null;
    const lines = await originalXml();
    const line = lines?.find(n => Number(n.getAttribute("nItem")) === entry.sourceLine);
    return line?.getElementsByTagNameNS("*", "cProd")[0]?.textContent === entry.original.codigo ? line : null;
  }
  async function itemReference(entry) {
    const values = {};
    if (!entry?.original) return { values };
    let warning;
    let line;
    try { line = await xmlLine(entry); }
    catch (error) { warning = error.message; }
    for (const [key, tag] of sourceFields) {
      const v = entry.original?.[key] ?? (tag && line?.getElementsByTagNameNS("*", tag)[0]?.textContent);
      if (v == null || v === "" || typeof v === "object") continue;
      if (key === "faturado") values[key] = v === true || v === 1 ? "Sim" : v === false || v === 0 ? "Não" : String(v);
      else values[key] = ["frete", "desconto"].includes(key) ? formatted(v, money) : String(v);
    }
    return { values, warning };
  }
  async function taxSource(panel, key, entry) {
    const native = entry?.original;
    const tags = taxSections[key];
    let rows = [];
    if (native) {
      for (const tag of tags) {
        const group = native.impostos?.[tag.toLowerCase()] ?? native.impostos?.[tag] ?? native[tag.toLowerCase()];
        if (group) rows.push(...flatten(group, tag));
      }
      try {
        const line = await xmlLine(entry);
        if (line) {
          for (const tag of tags) for (const section of line.getElementsByTagNameNS("*", tag)) {
            for (const child of [section, ...section.getElementsByTagNameNS("*", "*")]) {
              if (!child.children.length) rows.push([tag + " · " + (xmlNames[child.localName] || child.localName), child.textContent]);
            }
          }
        }
      } catch (error) { panel.append(el("p", error.message)); }
    }
    panel.append(rows.length ? listing(["Informação na origem", "Valor na origem"], rows) :
      el("p", "A origem não forneceu valores para esta aba.", "rx-item-help"));
  }
  function edit(entry) {
    if (!entry && rows.length >= 100) return;
    const { d, main, foot } = popup("Item da nota fiscal");
    d.classList.add("rx-item-editor");
    const initial = entry?.data ?? readSourceItem({}, false);
    const controls = {};
    const header = el("div", null, "rx-item-fields rx-item-identity");
    Object.assign(controls, fields(header, groups.head));
    main.append(header);
    const bar = el("div", null, "rx-item-tabs");
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "Informações do item");
    main.append(bar);
    const panes = new Map(), buttons = new Map(), sources = new Map();
    let sourceEntry = entry;
    function activate(key) {
      for (const [k, p] of panes) {
        p.hidden = k !== key;
        buttons.get(k).setAttribute("aria-selected", String(k === key));
        buttons.get(k).tabIndex = k === key ? 0 : -1;
      }
      if (taxSections[key] && !sources.has(key)) {
        const block = el("section", null, "rx-item-source");
        panes.get(key).append(block);
        sources.set(key, block);
        taxSource(block, key, sourceEntry);
      }
    }
    for (const [key, title] of tabs) {
      const tab = action(title, () => activate(key));
      tab.setAttribute("role", "tab");
      tab.id = "rx-item-tab-" + key;
      const pane = el("section", null, "rx-item-pane");
      pane.id = "rx-item-panel-" + key;
      pane.setAttribute("role", "tabpanel");
      pane.setAttribute("aria-labelledby", tab.id);
      tab.setAttribute("aria-controls", pane.id);
      tab.onkeydown = event => {
        const active = [...buttons.values()].filter(b => !b.hidden);
        const i = active.indexOf(tab);
        const dest = ({ ArrowLeft: (i + active.length - 1) % active.length, ArrowRight: (i + 1) % active.length, Home: 0, End: active.length - 1 })[event.key];
        if (dest == null) return;
        event.preventDefault(); active[dest].click(); active[dest].focus();
      };
      buttons.set(key, tab); panes.set(key, pane); bar.append(tab); main.append(pane);
      const grid = el("div", null, "rx-item-fields");
      pane.append(grid);
      Object.assign(controls, fields(grid, groups[key] ?? []));
    }
    panes.get("icms").append(el("p", "O ERP determina a tributação da nota. Ao salvar, o portal confere os valores de ICMS devolvidos para este item.", "rx-item-help"));
    const first = panes.get("main").firstElementChild;
    const total = fields(first, [["total", "Valor total", { readOnly: true }]]).total;
    controls.valor.parentElement.after(total.parentElement);
    const natureField = fields(first, [["nature", "Natureza da operação", { readOnly: true }]]).nature;
    natureField.value = nature() || "";
    controls.cfop.parentElement.before(natureField.parentElement);
    const extra = fields(first, sourceFields.map(([key,,label]) => [key, label, { readOnly: true, placeholder: "—", title: "Valor informado pela nota de origem" }]));
    const referenceNote = el("div", null, "rx-item-help");
    panes.get("main").append(referenceNote);
    const primary = { ...controls, ...extra, total, nature: natureField };
    const order = ["quantidade", "unidade", "valor", "total", "frete", "desconto", "tipoDesconto", "nature", "cfop", "classificacaoFiscal", "cest", "gtin", "gtinEmbalagem",
      "codigoBarras", "codigoBarrasTributario", "volumes", "faturado", "informacoesAdicionais", "informacoesComplementares", "informacoesFisco"];
    first.classList.add("rx-item-main-fields");
    for (const key of order) {
      const label = primary[key].parentElement;
      label.dataset.itemField = key;
      first.append(label);
    }
    itemReference(entry).then(({ values, warning }) => {
      if (!d.open || sourceEntry !== entry) return;
      for (const [key, value] of Object.entries(values)) extra[key].value = value;
      if (warning) referenceNote.textContent = warning;
    });
    for (const key of ["quantidade", "valor"]) {
      const c = controls[key];
      c.removeAttribute("pattern");
      c.onfocus = () => { if (c.value && Number.isFinite(number(c.value))) c.value = plainDecimal(c.value).replace(".", ","); };
      c.onblur = () => { if (/^\d{1,9}(\.\d{1,4})?$/.test(plainDecimal(c.value))) c.value = formatted(c.value); };
    }
    const choose = el("details");
    choose.append(el("summary", "Localizar produto no ERP"));
    panes.get("main").append(choose);
    function load(data) {
      for (const [key, control] of Object.entries(controls)) control.value = data[key] ?? "";
      for (const key of ["quantidade", "valor"]) if (controls[key].value !== "") controls[key].value = formatted(controls[key].value);
      refreshItem();
    }
    picker(choose, "Pesquisar produto", "produtos", request, detail => {
      const current = Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value]));
      if (detail.codigo !== current.codigo) {
        sourceEntry = null;
        for (const c of Object.values(extra)) c.value = "";
        for (const block of sources.values()) block.remove();
        sources.clear();
      }
      load(useCatalogData(current, detail));
      choose.open = false;
    }, "codigos");
    function refreshItem() {
      total.value = formatted(lineValue({ quantidade: controls.quantidade.value, valor: controls.valor.value }), money);
      buttons.get("service").hidden = controls.tipo.value !== "S";
      buttons.get("exports").hidden = !/^7/.test(controls.cfop.value) && !controls.drawback.value && !controls.registroExportacao.value && !controls.chaveExportacao.value && source?.operacaoComExterior !== true;
      for (const key of ["service", "exports"]) if (buttons.get(key).hidden && !panes.get(key).hidden) activate("main");
    }
    const recalculation = el("p", "", "rx-item-help");
    recalculation.setAttribute("role", "status");
    panes.get("main").append(recalculation);
    main.addEventListener("input", event => {
      if ([controls.quantidade, controls.valor, controls.cfop, controls.codigo].includes(event.target)) {
        const affected = [controls.icmsValor, controls.tributosAproximados];
        if (affected.some(c => c.value !== "")) {
          for (const c of affected) c.value = "";
          recalculation.textContent = "O valor de ICMS e os tributos aproximados da origem foram retirados. Confira a tributação da nova operação.";
        }
      }
      refreshItem();
    });
    main.addEventListener("change", refreshItem);
    main.addEventListener("keydown", event => { if (event.key === "Enter" && event.target.tagName === "INPUT" && event.target.type !== "search") event.preventDefault(); });
    const message = el("p", "", "rx-item-error");
    message.setAttribute("role", "alert");
    foot.append(message, action("Cancelar", () => d.close()), action("Aplicar ao rascunho", () => {
      const data = {};
      for (const [key, c] of Object.entries(controls)) data[key] = c.value.trim();
      for (const key of ["quantidade", "valor"]) data[key] = plainDecimal(data[key]);
      const invalid = Object.values(controls).find(c => !c.checkValidity());
      let bad = invalid;
      for (const key of ["quantidade", "valor"]) {
        if (!bad && !/^\d{1,9}(\.\d{1,4})?$/.test(data[key])) bad = controls[key];
      }
      if (!bad && number(data.quantidade) <= 0) bad = controls.quantidade;
      if (!bad && data.tipo === "P" && !/^\d{8}$/.test(data.classificacaoFiscal.replaceAll(".", ""))) bad = controls.classificacaoFiscal;
      if (!bad && data.tipo === "P" && !data.origem) bad = controls.origem;
      if (!bad && data.gtin && data.gtin !== "SEM GTIN" && !/^(?:\d{8}|\d{12,14})$/.test(data.gtin)) bad = controls.gtin;
      if (!bad && data.cest && !/^\d{7}$/.test(data.cest.replaceAll(".", ""))) bad = controls.cest;
      if (!bad && data.icmsAliquota && number(data.icmsAliquota) > 100) bad = controls.icmsAliquota;
      if (!bad && Boolean(data.unidadeTributaria) !== Boolean(data.quantidadeTributaria)) bad = data.unidadeTributaria ? controls.quantidadeTributaria : controls.unidadeTributaria;
      if (!bad && data.unidadeTributaria && number(data.quantidadeTributaria) <= 0) bad = controls.quantidadeTributaria;
      if (!bad && Boolean(data.chaveItem) !== Boolean(data.numeroItemOrigem)) bad = data.chaveItem ? controls.numeroItemOrigem : controls.chaveItem;
      if (bad) {
        const pane = [...panes].find(([, panel]) => panel.contains(bad));
        if (pane) activate(pane[0]);
        message.textContent = "Confira o campo " + bad.parentElement.firstChild.textContent.replace(" *", "") + ".";
        bad.focus(); bad.reportValidity(); return;
      }
      if (data.tipo !== "S") data.codigoServico = "";
      if (buttons.get("exports").hidden) data.drawback = data.registroExportacao = data.chaveExportacao = "";
      if (entry) {
        if (entry.data.codigo !== data.codigo || !sourceEntry) entry.original = null;
        entry.data = data;
      } else rows.push({ data });
      render(); onChange(); d.close();
    }, "rx-item-primary"));
    load(initial); activate("main"); controls.descricao.focus();
  }
  function render() {
    const focus = document.activeElement;
    const activeIndex = rows.findIndex(entry => entry.tr?.contains(focus));
    tbody.replaceChildren();
    rows.forEach((entry, index) => {
      const item = entry.data;
      const tr = el("tr");
      entry.tr = tr;
      const cells = [String(index + 1), item.descricao, item.codigo, item.unidade, formatted(item.quantidade), formatted(item.valor), formatted(lineValue(item), money), item.classificacaoFiscal];
      for (const [i, value] of cells.entries()) {
        const td = el("td", value);
        td.onclick = () => edit(entry);
        if (i === 1) td.title = item.descricao;
        tr.append(td);
      }
      const tools = el("td"), del = el("td");
      const stockButton = (single) => {
        const title = single ? "Estoque por depósito" : "Todos os depósitos";
        const b = icon(title, single ? "cube" : "cubes", () => stock(popup(title).main, item, single));
        b.disabled = !can("estoque.ver");
        if (b.disabled) b.title += " · Sem permissão para consultar estoque";
        return b;
      };
      const info = icon("Visualizar histórico do produto para o cliente", "info", () => history(item));
      info.disabled = !can("vendas.ver") || !contact();
      if (info.disabled) info.title += !contact() ? " · Selecione um contato do ERP" : " · Sem permissão para consultar vendas";
      tools.append(icon("Atualizar ou criar produtos a partir da nota", "link", () => reconcile(entry)), stockButton(false), stockButton(true), info,
        icon("Editar item da nota fiscal", "edit", () => edit(entry)));
      del.append(icon("Remover item do rascunho", "trash", () => {
        if (!confirm("Remover " + (item.descricao || "este item") + " do rascunho?")) return;
        rows.splice(rows.indexOf(entry), 1); render(); onChange();
        (tbody.children[Math.min(index, rows.length - 1)]?.querySelector(".rx-icon-edit") ?? add).focus();
      }));
      tr.append(tools, del); tbody.append(tr);
    });
    add.disabled = rows.length >= 100;
    if (activeIndex >= 0) rows[activeIndex].tr.querySelector(".rx-icon-edit").focus();
  }
  host.addEventListener("keydown", event => {
    if (!overlay && host.open && !add.closest("[inert]") && event.altKey && !event.ctrlKey && event.key.toLowerCase() === "z") {
      event.preventDefault(); add.click();
    }
  });
  (source?.itens ?? []).forEach((original, i) => rows.push({ data: readSourceItem(original, resetFiscal), original, sourceLine: i + 1 }));
  render();
  return { values: () => rows.map(row => row.data), render };
}
