/* Cadastro central de naturezas fiscais. Os valores são informados pela empresa. */
(function () {
  "use strict";

  const ROOT = "/fiscal/central/naturezas";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const clone = value => JSON.parse(JSON.stringify(value));
  const uuid = () => globalThis.crypto.randomUUID();
  const tabs = [["icms", "ICMS"], ["ipi", "IPI"], ["pis", "PIS"], ["cofins", "COFINS"], ["iss", "ISSQN"], ["outros", "Outros"], ["retencoes", "Retenções"], ["is", "IS"], ["cbs", "CBS"], ["ibs", "IBS"]];
  const ruleGroups = tabs.map(t => t[0]).filter(t => !["outros", "retencoes"].includes(t));
  const ufs = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO EX".split(" ");
  const types = ["Venda", "Remessa", "Retorno", "Devolução", "Complementar", "Entrada"];
  const profileOptions=[["Compra","Padrão compra","entrada",false],["VendaPessoaFisica","Padrão venda física","saida",false],["VendaPessoaJuridica","Padrão venda jurídica","saida",false],["CompraPessoaFisica","Padrão compra física","entrada",false],["CompraPessoaJuridica","Padrão compra jurídica","entrada",false],["VendaCupom","Padrão venda cupom","saida",false],["DevolucaoEntrada","Padrão devolução (entrada)","entrada",true],["DevolucaoSaida","Padrão devolução (saída)","saida",true]];
  const yesNo = [["false", "Não"], ["true", "Sim"]];
  const presence = [["", "Usar o preenchimento da nota"], ["0", "0 - Não se aplica"], ["1", "1 - Operação presencial"], ["2", "2 - Operação não presencial, pela Internet"], ["3", "3 - Operação não presencial, teleatendimento"], ["4", "4 - NFC-e com entrega em domicílio"], ["5", "5 - Operação presencial, fora do estabelecimento"], ["9", "9 - Operação não presencial, outros"]];
  const codes = {
    icms: [["00", "Tributada integralmente"], ["10", "Tributada e com cobrança do ICMS por substituição tributária"], ["20", "Com redução da base de cálculo"], ["30", "Isenta ou não tributada e com cobrança por substituição tributária"], ["40", "Isenta"], ["41", "Não tributada"], ["50", "Suspensão"], ["51", "Diferimento"], ["60", "ICMS cobrado anteriormente por substituição tributária"], ["70", "Com redução de base e cobrança por substituição tributária"], ["90", "Outras"], ["101", "Simples Nacional, com permissão de crédito"], ["102", "Simples Nacional, sem permissão de crédito"], ["103", "Isenção no Simples Nacional por faixa de receita"], ["201", "Simples Nacional, com crédito e substituição tributária"], ["202", "Simples Nacional, sem crédito e com substituição tributária"], ["203", "Simples Nacional, isenção e substituição tributária"], ["300", "Imune"], ["400", "Não tributada pelo Simples Nacional"], ["500", "ICMS cobrado anteriormente por substituição tributária ou antecipação"], ["900", "Outros (Simples Nacional)"]],
    ipi: [["00", "Entrada com recuperação de crédito"], ["01", "Entrada tributada com alíquota zero"], ["02", "Entrada isenta"], ["03", "Entrada não tributada"], ["04", "Entrada imune"], ["05", "Entrada com suspensão"], ["49", "Outras entradas"], ["50", "Saída tributada"], ["51", "Saída tributada com alíquota zero"], ["52", "Saída isenta"], ["53", "Saída não tributada"], ["54", "Saída imune"], ["55", "Saída com suspensão"], ["99", "Outras saídas"]],
    contribution: [["01", "Operação tributável (alíquota normal, cumulativo ou não)"], ["02", "Operação tributável com alíquota diferenciada"], ["03", "Operação tributável por unidade de medida"], ["04", "Operação monofásica, revenda a alíquota zero"], ["05", "Operação tributável por substituição tributária"], ["06", "Operação tributável a alíquota zero"], ["07", "Operação isenta"], ["08", "Operação sem incidência"], ["09", "Operação com suspensão"], ["49", "Outras operações de saída"], ["50", "Crédito: receita tributada no mercado interno"], ["51", "Crédito: receita não tributada no mercado interno"], ["52", "Crédito: receita de exportação"], ["53", "Crédito: receitas tributadas e não tributadas no mercado interno"], ["54", "Crédito: receita tributada no mercado interno e exportação"], ["55", "Crédito: receita não tributada no mercado interno e exportação"], ["56", "Crédito: receitas do mercado interno e exportação"], ["60", "Crédito presumido: receita tributada no mercado interno"], ["61", "Crédito presumido: receita não tributada no mercado interno"], ["62", "Crédito presumido: receita de exportação"], ["63", "Crédito presumido: receitas tributadas e não tributadas no mercado interno"], ["64", "Crédito presumido: mercado interno tributado e exportação"], ["65", "Crédito presumido: mercado interno não tributado e exportação"], ["66", "Crédito presumido: mercado interno e exportação"], ["67", "Crédito presumido: outras operações"], ["70", "Aquisição sem direito a crédito"], ["71", "Aquisição com isenção"], ["72", "Aquisição com suspensão"], ["73", "Aquisição a alíquota zero"], ["74", "Aquisição sem incidência"], ["75", "Aquisição por substituição tributária"], ["98", "Outras operações de entrada"], ["99", "Outras operações"]],
    reform: [["000", "Tributação integral"], ["010", "Tributação com alíquotas uniformes"], ["011", "Tributação com alíquotas uniformes reduzidas"], ["200", "Alíquota reduzida"], ["220", "Alíquota fixa"], ["221", "Alíquota fixa proporcional"], ["222", "Redução de base de cálculo"], ["400", "Isenção"], ["410", "Imunidade e não incidência"], ["510", "Diferimento"], ["515", "Diferimento com redução de alíquota"], ["550", "Suspensão"], ["620", "Tributação monofásica"], ["800", "Transferência de crédito"], ["810", "Ajuste de IBS na ZFM"], ["811", "Ajustes"], ["820", "Tributação em documento específico"], ["830", "Exclusão da base de cálculo"]]
  };
  const compositions = [["manual", "Usar a base em R$ preenchida no item"], ["produto", "Valor bruto dos produtos"], ["produto-frete", "Produtos + frete"], ["produto-ajustes", "Produto + frete + seguro + despesas − desconto"], ["produto-ajustes-menos-icms", "Produto com ajustes, descontando ICMS"]];
  const icons = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    filter: '<path d="M3 4h18l-7 8v7l-4 2v-9z"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    gear: '<path d="m9 3-1 3-3 1-2 4 2 3 1 4 4 2 4-1 4-1 2-4-1-4-2-3-4-1z"/><circle cx="11" cy="12" r="3"/>',
    empty: '<path d="M5 3h8l4 4v5M5 3v18h10M13 3v5h4"/><circle cx="16" cy="16" r="4"/><path d="m19 19 3 3m-8-8 4 4m0-4-4 4"/>',
    back: '<path d="m14 5-7 7 7 7"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'
  };
  const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || icons.more) + '</svg>';
  let instance = null;

  function defaults() {
    return { descricao: "", serie: "1", tipo: "saida", crt: "", atividadeSimples: "produto", presenca: "", faturada: true, consumidorFinal: false, devolucao: false, ativa: true,
      regras: Object.fromEntries(ruleGroups.map(k => [k, []])), ipiIncluirFrete: false,
      outros: { presumidoPisCofins: false, somarOutrasDespesas: false, aliquotaFunrural: "0.0000", compraProdutorRural: false, descontarFunrural: false, tipoAproximadoTributos: "tabela", tipoDesconto: "Incondicional" },
      retencoes: { csrf: false, aliquotaCSRF: "0.0000", ir: false, aliquotaIR: "0.0000" }, informacoesComplementares: "", informacoesFisco: "" };
  }
  function get(data, path) { return path.split(".").reduce((current, key) => current?.[key], data); }
  function set(data, path, value) { const keys = path.split("."); let node = data; keys.slice(0, -1).forEach(key => { node = node[key] ||= {}; }); node[keys.at(-1)] = value; }
  function optionList(options, value) {
    const all = [...options], text = String(value ?? "");
    if (!all.some(([key]) => String(key) === text)) all.unshift([text, text || "Selecione"]);
    return all.map(([key, label]) => '<option value="' + esc(key) + '"' + (String(key) === text ? ' selected' : '') + '>' + esc(label) + '</option>').join("");
  }
  function field(path, label, width = 3, options, extra = {}) {
    const value = get(instance.record.dados, path), id = "fn-field-" + path.replaceAll(".", "-");
    const attrs = ' id="' + id + '" data-fn-field="' + esc(path) + '"' + (extra.required ? ' required' : '') + (extra.max ? ' maxlength="' + extra.max + '"' : '') + (extra.numeric ? ' inputmode="decimal"' : '') + (extra.boolean ? ' data-fn-boolean' : '');
    let control;
    if (options) control = '<select' + attrs + '>' + optionList(options, value) + '</select>';
    else if (extra.area) control = '<textarea' + attrs + ' rows="4">' + esc(value) + '</textarea>';
    else control = '<input' + attrs + ' value="' + esc(extra.numeric && value != null ? String(value).replace(".", ",") : value) + '" type="text">';
    return '<label class="fn-field fn-span-' + width + '" for="' + id + '"><span>' + esc(label) + '</span>' + control + (extra.help ? '<small>' + esc(extra.help) + '</small>' : '') + '</label>';
  }
  function toggle(path, label, width = 3) {
    return '<label class="fn-toggle fn-span-' + width + '"><input type="checkbox" data-fn-field="' + esc(path) + '"' + (get(instance.record.dados, path) ? ' checked' : '') + '><i aria-hidden="true"></i><span>' + esc(label) + '</span></label>';
  }
  function button(action, label, className = "", attrs = "") { return '<button type="button" data-fn-action="' + action + '" class="' + className + '" ' + attrs + '>' + label + '</button>'; }
  function header(title, edit = false) {
    return '<header class="fn-header"><h2 id="fnTitle">' + (!edit ? '<span class="fn-chevron" aria-hidden="true">›</span>' : '') + esc(title) + '</h2><div class="fn-header-actions">' +
      (edit ? button("cancel-edit", "Cancelar", "fn-outline") + button("save", "Salvar", "fn-primary") : button("close", "Fechar ×", "fn-close", 'aria-label="Fechar naturezas de operação"')) + '</div></header><div id="fnMessage" class="fn-message" role="alert" hidden></div>';
  }
  function feedback(message, error = false) {
    const el = instance?.dialog.querySelector("#fnMessage"); if (!el) return;
    el.textContent = message; el.hidden = !message; el.classList.toggle("fn-error", error);
    if (error) el.scrollIntoView?.({ block: "nearest" });
  }
  function busy(value) {
    const s = instance; if (!s) return;
    s.busy = value; s.dialog.setAttribute("aria-busy", String(value));
    if (value) {
      s.disabled = new Map([...s.dialog.querySelectorAll("button,input,select,textarea")].map(el => [el, el.disabled]));
      s.disabled.forEach((_, el) => { el.disabled = true; });
    } else { s.disabled?.forEach((wasDisabled, el) => { if (el.isConnected) el.disabled = wasDisabled; }); s.disabled = null; }
  }
  function changed() { if (instance) instance.dirty = true; }
  function allowDiscard() { return !instance.dirty || globalThis.confirm("Há alterações que ainda não foram salvas. Deseja descartá-las?"); }
  function close() {
    const s = instance; if (!s || s.busy || !allowDiscard()) return;
    clearTimeout(s.timer); s.sequence++; s.catalogSequence++; window.removeEventListener("beforeunload", s.beforeUnload); s.dialog.close(); s.dialog.remove(); instance = null; s.focus?.focus?.();
  }
  function preservedFocus(render) {
    const active = document.activeElement, id = active?.id, start = active?.selectionStart, end = active?.selectionEnd;
    render();
    const next = id ? document.getElementById(id) : null;
    if (next && instance.dialog.contains(next)) { next.focus({ preventScroll: true }); if (start != null && typeof next.setSelectionRange === "function") try { next.setSelectionRange(start, end); } catch {} }
  }
  function listMarkup() {
    const s = instance, selected = s.selected, all = s.rows.length && s.rows.every(row => selected.has(String(row.id)));
    const count = Number(s.total) || 0, pages = Math.max(1, Math.ceil(count / 50));
    const defaultNames = id => [...types.map(type=>[type,type]),...profileOptions.map(([k,label])=>[k,label])].filter(([key])=>String(s.padroes?.padroes?.[key]??"")===String(id)).map(([,label])=>label).join(", ");
    const body = s.rows.map(row => '<tr class="' + (!row.dados.ativa ? "fn-inactive" : "") + '"><td class="fn-select-col"><input type="checkbox" data-fn-select="' + esc(row.id) + '" aria-label="Selecionar ' + esc(row.dados.descricao) + '"' + (selected.has(String(row.id)) ? ' checked' : '') + '></td><td>' + button("edit", esc(row.dados.descricao), "fn-row-link", 'data-id="' + esc(row.id) + '"') + (!row.dados.ativa ? '<small class="fn-state">Inativa</small>' : '') + '</td><td>' + esc(defaultNames(row.id) || "—") + '</td><td class="fn-muted" title="Nenhuma integração externa vinculada">—</td><td class="fn-actions-col"><details class="fn-row-menu"><summary aria-label="Ações de ' + esc(row.dados.descricao) + '">' + icon("more") + '</summary><div>' + button("edit", "Editar", "", 'data-id="' + esc(row.id) + '"') + button("duplicate", "Clonar Operação", "", 'data-id="' + esc(row.id) + '"') + profileOptions.map(([key,label])=>button("profile-default",label,String(s.padroes?.padroes?.[key]??"")===String(row.id)?"fn-profile-current":"",'data-id="' + esc(row.id) + '" data-profile="' + esc(key) + '"' + (!row.dados.ativa?' disabled title="Ative a natureza para definir o padrão"':""))).join("") + '<div class="fn-menu-divider"></div>' + button("state", row.dados.ativa ? "Inativar" : "Ativar", "", 'data-id="' + esc(row.id) + '"') + '</div></details></td></tr>').join("");
    return header("Naturezas de operação") + '<div class="fn-list-layout"><section class="fn-list-main"><div class="fn-toolbar">' + button("filter", icon("filter"), "fn-icon", 'aria-label="Filtrar por situação" aria-expanded="' + s.filterOpen + '"') + '<div class="fn-search"><input id="fnSearch" type="search" value="' + esc(s.search) + '" placeholder="Pesquisar" aria-label="Pesquisar natureza de operação">' + button("search", icon("search"), "fn-icon", 'aria-label="Pesquisar"') + '</div>' + button("batch-state", icon("trash"), "fn-icon fn-batch", 'title="Inativar naturezas selecionadas" aria-label="Inativar selecionadas"' + (!selected.size ? ' disabled' : '')) + '</div>' +
      (s.filterOpen ? '<div class="fn-filter-panel"><label>Situação<select id="fnSituation">' + optionList([["ativas", "Ativas"], ["inativas", "Inativas"], ["todas", "Todas"]], s.situacao) + '</select></label></div>' : '') +
      '<div class="fn-filter-summary">Situação: ' + ({ ativas: "Ativas", inativas: "Inativas", todas: "Todas" })[s.situacao] + ' ' + button("clear", "Limpar", "fn-text") + '</div><div class="fn-list-tools"><input id="fnSelectAll" type="checkbox" aria-label="Selecionar todas as naturezas desta página"' + (all ? ' checked' : '') + (!s.rows.length ? ' disabled' : '') + '>' + button("reload", icon("refresh"), "fn-icon fn-refresh", 'aria-label="Atualizar naturezas"') + '<span class="fn-muted">' + (selected.size ? selected.size + " selecionada(s)" : "") + '</span></div><div class="fn-table-wrap"><table class="fn-table"><thead><tr><th class="fn-select-col"></th><th>Descrição</th><th>Natureza Padrão</th><th>Integrações sincronizadas</th><th class="fn-actions-col"></th></tr></thead><tbody>' + body + '</tbody></table></div>' +
      (!s.rows.length ? '<div class="fn-empty">' + icon("empty") + '<strong>' + (s.loading ? "Consultando naturezas…" : "Nenhum resultado encontrado.") + '</strong><p>' + (s.loading ? "Aguarde a consulta ao cadastro da empresa." : s.search ? "Verifique as palavras ou limpe a pesquisa para buscar novamente." : "Inclua uma natureza ou altere o filtro de situação.") + '</p></div>' : '') +
      '<footer class="fn-pagination"><span>' + (s.loading ? 'Consultando… · ' : '') + count + ' natureza(s) · Página ' + s.page + ' de ' + pages + '</span><div>' + button("prev", "‹ Anterior", "", s.page <= 1 ? 'disabled' : '') + button("next", "Próxima ›", "", s.page >= pages ? 'disabled' : '') + '</div></footer></section><aside class="fn-sidebar">' + button("new", icon("plus") + " Incluir natureza", "fn-primary") + '<div class="fn-sidebar-card">' + button("globals", icon("gear") + " Configurações globais", "fn-global-button") + '<hr><h3>Informações</h3><span>Quantidade de operações fiscais</span><strong>' + count + '</strong><p class="fn-muted">Regras salvas no cadastro fiscal da Rodrinox.</p></div></aside></div>';
  }
  async function loadList({ page = instance.page, message = "" } = {}) {
    const s = instance; clearTimeout(s.timer); s.sequence++; const seq = s.sequence;
    s.view = "list"; s.page = page; s.dirty = false; s.ruleEdit = null; s.loading = true; s.selected.clear();
    preservedFocus(() => { s.dialog.innerHTML = listMarkup(); });
    try {
      const [result, padroes] = await Promise.all([s.api(ROOT + "?busca=" + encodeURIComponent(s.search) + "&situacao=" + s.situacao + "&pagina=" + page + "&limite=50"), s.api(ROOT + "/padroes")]);
      if (instance !== s || seq !== s.sequence || s.view !== "list") return;
      s.rows = result.registros || []; s.total = result.total || 0; s.padroes = padroes; s.loading = false;
      preservedFocus(() => { s.dialog.innerHTML = listMarkup(); }); if (message) feedback(message);
    } catch (e) { if (instance === s && seq === s.sequence) { s.loading = false; preservedFocus(() => { s.dialog.innerHTML = listMarkup(); }); feedback(e.message || "Não foi possível consultar as naturezas.", true); } }
  }
  function numeric(value) { return value == null || value === "" ? "—" : String(value).replace(".", ","); }
  function situationLabel(group, value) {
    const list = codes[group] || (["pis", "cofins"].includes(group) ? codes.contribution : ["ibs", "cbs"].includes(group) ? codes.reform : []);
    const label = list.find(([key]) => key === value)?.[1]; return label ? value + " - " + label : value || "Não informado";
  }
  function ruleList(group) {
    const rows = instance.record.dados.regras[group] || [], label = tabs.find(([key]) => key === group)?.[1];
    return '<div class="fn-rule-table-wrap"><table class="fn-rules"><thead><tr><th class="fn-rule-number"></th><th>Destino(s)</th><th>Produto(s)</th>' + (group === "icms" ? '<th>CFOP</th>' : '') + '<th>Alíq. %</th><th>Base %</th><th>Situação tributária</th><th class="fn-rule-actions"></th></tr></thead><tbody>' + rows.map((row, index) => '<tr><td class="fn-rule-number"><span>' + (index + 1) + '</span></td><td>' + button("edit-rule", row.destinos.includes("*") ? "Qualquer" : esc(row.destinos.join(", ")), "fn-rule-cell", 'data-index="' + index + '"') + '</td><td>' + button("edit-rule", row.produtos.includes("*") ? "Qualquer" : esc(row.produtos.join(", ")), "fn-rule-cell", 'data-index="' + index + '"') + '</td>' + (group === "icms" ? '<td>' + button("edit-rule", esc(row.cfop || "—"), "fn-rule-cell", 'data-index="' + index + '"') + '</td>' : '') + '<td>' + button("edit-rule", esc(numeric(row.aliquota)), "fn-rule-cell", 'data-index="' + index + '"') + '</td><td>' + button("edit-rule", esc(numeric(row.base)), "fn-rule-cell", 'data-index="' + index + '"') + '</td><td>' + button("edit-rule", esc(situationLabel(group, row.situacao)), "fn-rule-cell", 'data-index="' + index + '"') + '</td><td class="fn-rule-actions">' + button("remove-rule", icon("trash"), "fn-icon fn-danger", 'data-index="' + index + '" aria-label="Remover regra ' + (index + 1) + ' de ' + label + '"') + '</td></tr>').join("") + '</tbody></table></div>' + '<div class="fn-rule-add">' + button("add-rule", icon("plus") + " Adicionar regra", "fn-text") + '</div>' +
      (group === "ipi" ? '<label class="fn-check"><input type="checkbox" data-fn-field="ipiIncluirFrete"' + (instance.record.dados.ipiIncluirFrete ? ' checked' : '') + '>Incluir frete na base do IPI</label>' : '') +
      (instance.ruleEdit ? ruleEditor(group) : '');
  }
  function ruleInput(key, label, options, extra = {}) {
    const value = instance.ruleEdit.rule[key] ?? "";
    const attrs = ' data-fn-rule="' + key + '" id="fn-rule-' + key + '"' + (extra.max ? ' maxlength="' + extra.max + '"' : '') + (extra.numeric ? ' inputmode="decimal"' : '');
    return '<label class="fn-field fn-span-' + (extra.width || 4) + '" for="fn-rule-' + key + '"><span>' + esc(label) + '</span>' + (options ? '<select' + attrs + '>' + optionList(options, value) + '</select>' : '<input type="text"' + attrs + ' value="' + esc(extra.numeric ? String(value).replace(".", ",") : value) + '">') + (extra.help ? '<small>' + esc(extra.help) + '</small>' : '') + '</label>';
  }
  function ruleEditor(group) {
    const edit = instance.ruleEdit, rule = edit.rule, label = tabs.find(([key]) => key === group)[1];
    const lists = codes[group] || (["pis", "cofins"].includes(group) ? codes.contribution : ["ibs", "cbs"].includes(group) ? codes.reform : null);
    const taxOptions = lists ? [["", "Selecione"], ...lists.map(([key, text]) => [key, key + " - " + text])] : null;
    return '<section class="fn-rule-editor" aria-labelledby="fnRuleTitle"><div class="fn-rule-editor-head"><h4 id="fnRuleTitle">' + (edit.index == null ? "Adicionar regra" : "Editar regra " + (edit.index + 1)) + ' · ' + label + '</h4><span>Os dados serão gravados ao salvar a natureza.</span></div><div id="fnRuleError" class="fn-rule-error" role="alert" hidden></div><div class="fn-rule-scope"><fieldset><legend>Destino(s)</legend><label class="fn-check"><input type="checkbox" data-fn-any="destinos"' + (rule.destinos.includes("*") ? ' checked' : '') + '>Qualquer destino</label><div class="fn-ufs">' + ufs.map(uf => '<label><input type="checkbox" data-fn-uf="' + uf + '"' + (rule.destinos.includes(uf) ? ' checked' : '') + (rule.destinos.includes("*") ? ' disabled' : '') + '>' + (uf === "EX" ? "Exterior" : uf) + '</label>').join("") + '</div></fieldset><fieldset><legend>Produto(s)</legend><label class="fn-check"><input type="checkbox" data-fn-any="produtos"' + (rule.produtos.includes("*") ? ' checked' : '') + '>Qualquer produto</label><div class="fn-product-scope"' + (rule.produtos.includes("*") ? ' hidden' : '') + '><div class="fn-product-selected">' + rule.produtos.filter(code => code !== "*").map(code => '<span>' + esc(code) + button("remove-sku", "×", "", 'data-sku="' + esc(code) + '" aria-label="Remover produto ' + esc(code) + '"') + '</span>').join("") + '</div><div class="fn-product-query"><input id="fnProductSearch" type="search" placeholder="Código ou nome do produto" aria-label="Pesquisar produto da regra" value="' + esc(edit.search || "") + '">' + button("search-products", icon("search"), "fn-icon", 'aria-label="Buscar produtos"') + '</div><div id="fnProductResults" role="status" class="fn-product-results"></div><div class="fn-product-manual"><label>Código exato (SKU)<input id="fnManualSku" maxlength="60" autocomplete="off" placeholder="Código cadastrado"></label>' + button("add-sku", "Adicionar código", "fn-outline") + '</div><small>Use o código exato do cadastro. Produtos sem correspondência não recebem esta regra.</small></div></fieldset></div><div class="fn-grid fn-rule-values">' +
      (group === "icms" ? ruleInput("cfop", "CFOP", null, { max: 4, width: 3 }) : '') +
      ruleInput("aliquota", group === "ibs" ? "Alíquota IBS estadual %" : "Alíquota %", null, { numeric: true, width: 3 }) + ruleInput("base", "Base %", null, { numeric: true, width: 3 }) +
      ruleInput("situacao", "Situação tributária", taxOptions, { max: group === "iss" ? 30 : 3, width: group === "icms" ? 3 : 6 }) +
      ruleInput("composicaoBase", "Composição da base de cálculo", compositions, { width: 6, help: "A base em R$ é calculada somente conforme a composição explicitamente escolhida." }) +
      (group === "icms" ? ruleInput("modalidadeBase", "Modalidade da base de ICMS", [["", "Preencher no item"], ["0", "Margem Valor Agregado (%)"], ["1", "Pauta (valor)"], ["2", "Preço tabelado máximo (valor)"], ["3", "Valor da operação"]], { width: 6 }) : '') +
      (group === "ipi" ? ruleInput("codigoEnquadramento", "Código de enquadramento do IPI", null, { max: 3, width: 6 }) : '') +
      (["ibs", "cbs", "is"].includes(group) ? ruleInput("classificacao", "Classificação tributária", null, { max: 6, width: 6, help: "Informe a classificação aplicável ao produto e à operação." }) : '') +
      (group === "ibs" ? ruleInput("aliquotaMunicipal", "Alíquota IBS municipal %", null, { numeric: true, width: 6 }) : '') +
      '</div><div class="fn-rule-editor-footer">' + button("cancel-rule", "Cancelar regra", "fn-outline") + button("apply-rule", "Concluir regra", "fn-primary") + '</div></section>';
  }
  function othersMarkup() {
    return '<div class="fn-grid fn-other-fields">' + field("outros.presumidoPisCofins", "Presumido no cálculo do PIS/COFINS", 4, yesNo, { boolean: true }) + field("outros.somarOutrasDespesas", "Somar outras despesas", 3, yesNo, { boolean: true }) + '<span class="fn-span-5"></span>' + field("outros.aliquotaFunrural", "Alíquota funrural (%)", 3, null, { numeric: true }) + field("outros.compraProdutorRural", "Compra de produtor rural", 3, yesNo, { boolean: true }) + '<span class="fn-span-6"></span>' + field("outros.descontarFunrural", "Descontar funrural do total faturado", 4, yesNo, { boolean: true }) + field("outros.tipoAproximadoTributos", "Tipo % Aprox. Trib.", 3, [["tabela", "Alíquota Tabela"], ["manual", "Informado no item"]]) + field("outros.tipoDesconto", "Tipo desconto", 3, [["Incondicional", "Incondicional"], ["Condicional", "Condicional"]]) + '</div>';
  }
  function retentionsMarkup() {
    return '<div class="fn-grid fn-other-fields">' + field("retencoes.csrf", "Possui retenção de CSRF", 4, yesNo, { boolean: true }) + field("retencoes.aliquotaCSRF", "Alíquota CSRF retido %", 3, null, { numeric: true }) + '<span class="fn-span-5"></span>' + field("retencoes.ir", "Possui retenção de IR", 4, yesNo, { boolean: true }) + field("retencoes.aliquotaIR", "Alíquota IR retido %", 3, null, { numeric: true }) + '</div>';
  }
  function editorMarkup() {
    const s = instance;
    return header("Natureza da operação", true) + '<form id="fnNaturezaForm" class="fn-editor" novalidate><section class="fn-section"><h3>Dados gerais</h3><div class="fn-grid">' + field("descricao", "Descrição", 12, null, { max: 60, required: true }) + field("serie", "Série", 2, null, { max: 3, required: true }) + field("tipo", "Tipo", 2, [["saida", "Saída"], ["entrada", "Entrada"]]) + field("crt", "Código de regime tributário", 3, [["", "Usar o regime do emitente"], ["1", "Simples Nacional"], ["2", "Simples Nacional – excesso de sublimite"], ["3", "Regime normal"], ["4", "Simples Nacional – MEI"]]) + field("atividadeSimples", "Atividade do Simples Nacional", 4, [["produto", "Usar a do produto"], ["industria", "Indústria"], ["comercio", "Comércio"], ["servicos", "Serviços"]]) + '<span class="fn-span-1"></span>' + field("presenca", "Indicador de presença", 3, presence) + '<span class="fn-span-2"></span>' + toggle("faturada", "Faturada", 2) + toggle("consumidorFinal", "Consumidor final", 4) + '<span class="fn-span-1"></span>' + toggle("devolucao", "Operação de devolução", 5) + '</div></section><section class="fn-section fn-tax-section"><h3>Regras de Tributação</h3><nav class="fn-tax-tabs" role="tablist" aria-label="Regras de tributação">' + tabs.map(([key, label]) => '<button type="button" id="fn-tab-' + key + '" role="tab" aria-selected="' + (s.tab === key) + '" aria-controls="fnTaxPanel" data-fn-tab="' + key + '" tabindex="' + (s.tab === key ? "0" : "-1") + '">' + label + '</button>').join("") + '</nav><div id="fnTaxPanel" class="fn-tax-panel" role="tabpanel" aria-labelledby="fn-tab-' + s.tab + '">' + (s.tab === "outros" ? othersMarkup() : s.tab === "retencoes" ? retentionsMarkup() : ruleList(s.tab)) + '</div></section><section class="fn-section"><h3>Informações adicionais</h3><div class="fn-grid">' + field("informacoesComplementares", "Informações complementares", 12, null, { area: true, max: 5000 }) + '<div class="fn-span-12 fn-variables">' + button("variables", "variáveis que podem ser utilizadas nas informações complementares", "fn-text", 'aria-expanded="' + s.variables + '"') + (s.variables ? '<div class="fn-variables-list"><p>Use uma variável para preencher o texto com dados da nota.</p>' + [["[NOME_DESTINATARIO]", "Nome do destinatário"], ["[DOCUMENTO_DESTINATARIO]", "CPF/CNPJ do destinatário"], ["[NUMERO_NF]", "Número da nota"], ["[SERIE]", "Série"], ["[NATUREZA_OPERACAO]", "Descrição da natureza"], ["[PEDIDO_OS]", "Pedido / OS"]].map(([token, label]) => button("insert-variable", '<code>' + esc(token) + '</code> ' + esc(label), "", 'data-token="' + esc(token) + '"')).join("") + '</div>' : '') + '</div>' + field("informacoesFisco", "Informações adicionais de interesse do fisco", 12, null, { area: true, max: 2000 }) + '</div></section><div class="fn-editor-footnote">' + (s.record.id ? 'Natureza nº ' + esc(s.record.id) + ' · Versão ' + esc(s.record.versao) + ' · ' + (s.record.dados.ativa ? "Ativa" : "Inativa") : 'Nova natureza de operação') + '</div></form>';
  }
  function renderEditor() { instance.dialog.innerHTML = editorMarkup(); }
  async function edit(id, duplicate = false) {
    const s = instance; if (!allowDiscard()) return; clearTimeout(s.timer); s.sequence++; const seq = s.sequence;
    busy(true); feedback(duplicate ? "Carregando a natureza para duplicar…" : "Carregando a natureza…");
    try {
      const record = id ? await s.api(ROOT + "/" + encodeURIComponent(id)) : { dados: defaults() };
      if (instance !== s || seq !== s.sequence) return;
      s.record = clone(record); s.record.dados = { ...defaults(), ...s.record.dados }; s.operation = uuid();
      if (duplicate) { delete s.record.id; delete s.record.versao; s.record.dados.descricao = (s.record.dados.descricao + " (cópia)").slice(0, 60); s.record.dados.ativa = true; for (const key of ruleGroups) s.record.dados.regras[key].forEach(rule => { rule.id = uuid(); }); }
      s.tab = "icms"; s.view = "editor"; s.dirty = duplicate; s.ruleEdit = null; s.variables = false; renderEditor(); s.dialog.scrollTop = 0; s.dialog.querySelector('[data-fn-field="descricao"]')?.focus();
    } catch (e) { feedback(e.message || "Não foi possível abrir a natureza.", true); } finally { if (instance === s) busy(false); }
  }
  function readFields() {
    const s = instance; if (!s?.record) return;
    s.dialog.querySelectorAll("[data-fn-field]").forEach(el => set(s.record.dados, el.dataset.fnField, el.type === "checkbox" ? el.checked : el.hasAttribute("data-fn-boolean") ? el.value === "true" : el.value));
  }
  function startRule(index) {
    const s = instance; if (s.ruleEdit && !globalThis.confirm("Descartar as alterações da regra aberta?")) return;
    readFields(); s.ruleEdit = { index, rule: index == null ? { id: uuid(), destinos: ["*"], produtos: ["*"], cfop: "", aliquota: "", base: "", situacao: "", composicaoBase: "manual", modalidadeBase: "", codigoEnquadramento: "", classificacao: "", aliquotaMunicipal: "" } : clone(s.record.dados.regras[s.tab][index]), search: "" }; s.catalogSequence++; renderEditor(); s.dialog.querySelector(".fn-rule-editor")?.scrollIntoView({ block: "nearest" }); s.dialog.querySelector("[data-fn-rule]")?.focus({ preventScroll: true });
  }
  function readRule() {
    if (!instance.ruleEdit) return;
    instance.dialog.querySelectorAll("[data-fn-rule]").forEach(el => { instance.ruleEdit.rule[el.dataset.fnRule] = el.value.trim(); });
  }
  function validateDecimal(value, label, allowBlank = true) {
    const text = String(value ?? "").trim().replace(",", ".");
    if (allowBlank && !text) return "";
    if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(text) || Number(text) > 100) throw Error(label + ": informe um percentual de 0 a 100 com até quatro casas decimais.");
    return text;
  }
  function commitRule() {
    const s = instance; if (!s.ruleEdit) return true;
    readRule(); const r = s.ruleEdit.rule;
    try {
      if (!r.destinos.length) throw Error("Selecione ao menos um destino ou marque Qualquer destino.");
      if (!r.produtos.length) throw Error("Selecione ao menos um produto ou marque Qualquer produto.");
      if (!r.situacao.trim()) throw Error("Informe a situação tributária desta regra.");
      for (const [key, label] of [["aliquota", "Alíquota"], ["base", "Base"], ["aliquotaMunicipal", "Alíquota municipal"]]) r[key] = validateDecimal(r[key], label);
      if (s.tab === "icms" && r.cfop && !(s.record.dados.tipo === "entrada" ? /^[123]\d{3}$/ : /^[567]\d{3}$/).test(r.cfop)) throw Error("Informe um CFOP de quatro dígitos correspondente à entrada ou saída.");
      if (r.composicaoBase === "manual" && r.base && Number(r.base) !== 100) throw Error("No modo manual, preencha a base final em reais no item. Para aplicar um percentual diferente de 100, selecione uma composição de base automática.");
      if (s.tab === "ipi" && r.codigoEnquadramento && !/^\d{3}$/.test(r.codigoEnquadramento)) throw Error("O código de enquadramento do IPI precisa ter três dígitos.");
      if (["ibs", "cbs", "is"].includes(s.tab) && r.classificacao && !/^\d{6}$/.test(r.classificacao)) throw Error("A classificação tributária precisa ter seis dígitos.");
      if (s.ruleEdit.index == null) s.record.dados.regras[s.tab].push(clone(r)); else s.record.dados.regras[s.tab][s.ruleEdit.index] = clone(r);
      s.ruleEdit = null; s.catalogSequence++; changed(); return true;
    } catch (e) { const el = s.dialog.querySelector("#fnRuleError"); el.textContent = e.message; el.hidden = false; el.scrollIntoView?.({ block: "nearest" }); return false; }
  }
  async function save() {
    const s = instance; if (s.view === "globals") return saveGlobals(); if (s.view !== "editor") return;
    readFields(); const hadOpenRule = !!s.ruleEdit; if (!commitRule()) return; if (hadOpenRule) renderEditor();
    if (!s.record.dados.descricao.trim()) { feedback("Informe a descrição da natureza de operação.", true); s.dialog.querySelector('[data-fn-field="descricao"]')?.focus(); return; }
    if (!/^\d{1,3}$/.test(String(s.record.dados.serie)) || Number(s.record.dados.serie) > 889) { feedback("Informe a série de emissão própria entre 0 e 889.", true); return; }
    try {
      for (const [path, label] of [["outros.aliquotaFunrural", "Alíquota funrural"], ["retencoes.aliquotaCSRF", "Alíquota CSRF"], ["retencoes.aliquotaIR", "Alíquota IR"]]) set(s.record.dados, path, validateDecimal(get(s.record.dados, path), label, false));
    } catch (e) { feedback(e.message, true); return; }
    busy(true); feedback("Salvando a natureza de operação…");
    try {
      const body = { chave: s.operation, dados: clone(s.record.dados), ...(s.record.id ? { id: s.record.id, versao: s.record.versao } : {}) };
      const saved = await s.api(ROOT, body); if (instance !== s) return;
      s.dirty = false; s.record = saved; s.operation = uuid(); await s.onSaved?.(saved); await loadList({ page: 1, message: "Natureza de operação salva no cadastro fiscal da Rodrinox." });
    } catch (e) { if (instance === s) feedback(e.message || "Não foi possível salvar. Seus dados continuam nesta tela.", true); } finally { if (instance === s) busy(false); }
  }
  async function changeState(id) {
    const s = instance, row = s.rows.find(r => String(r.id) === String(id)); if (!row) return;
    const ativa = !row.dados.ativa;
    if (!globalThis.confirm((ativa ? "Ativar" : "Inativar") + ' a natureza "' + row.dados.descricao + '"?' + (ativa ? "" : " As notas já preparadas mantêm seu histórico."))) return;
    busy(true);
    try { const saved = await s.api(ROOT + "/" + encodeURIComponent(id) + "/estado", { versao: row.versao, ativa, chave: uuid() }); await s.onSaved?.(saved); await loadList({ message: "Natureza " + (ativa ? "ativada." : "inativada.") }); }
    catch (e) { feedback(e.message || "Não foi possível alterar a situação.", true); } finally { if (instance === s) busy(false); }
  }
  async function setProfileDefault(id,key){
    const s=instance,profile=profileOptions.find(([k])=>k===key),row=s.rows.find(r=>String(r.id)===String(id));
    if(!profile||!row)return;
    const [,label,tipo,devolucao]=profile;
    if(!row.dados.ativa){feedback("Ative esta natureza antes de defini-la como padrão.",true);return;}
    if(row.dados.tipo!==tipo||Boolean(row.dados.devolucao)!==devolucao){
      feedback(label+" exige uma natureza de "+(tipo==="entrada"?"entrada":"saída")+(devolucao?" marcada como devolução.":" sem a marcação de devolução.")+" Corrija os dados gerais antes de continuar.",true);return;
    }
    if(String(s.padroes?.padroes?.[key]??"")===String(id)){feedback(label+" já está configurado nesta natureza.");return;}
    if(!globalThis.confirm('Definir "'+row.dados.descricao+'" como '+label+'? As notas anteriores não serão alteradas.'))return;
    busy(true);
    try{
      const current=await s.api(ROOT+"/padroes");
      const saved=await s.api(ROOT+"/padroes",{padroes:{...current.padroes,[key]:Number(id)},versao:current.versao,chave:uuid()});
      s.padroes=saved;await s.onSaved?.();
      await loadList({page:s.page,message:label+" salvo: "+row.dados.descricao+"."});
    }catch(e){feedback(e.message||"Não foi possível salvar o padrão.",true);}
    finally{if(instance===s)busy(false);}
  }
  async function batchState() {
    const s = instance, rows = s.rows.filter(row => s.selected.has(String(row.id)) && row.dados.ativa);
    if (!rows.length) { feedback("Selecione naturezas ativas para inativar.", true); return; }
    if (!globalThis.confirm("Inativar " + rows.length + " natureza(s) selecionada(s)? As notas já preparadas mantêm seu histórico.")) return;
    busy(true); let completed = 0;
    try {
      for (const row of rows) { await s.api(ROOT + "/" + encodeURIComponent(row.id) + "/estado", { versao: row.versao, ativa: false, chave: uuid() }); completed++; }
      await s.onSaved?.(); await loadList({ page: 1, message: completed + " natureza(s) inativada(s)." });
    } catch (e) { await loadList({ page: 1 }); feedback(completed + " natureza(s) inativada(s). " + (e.message || "Atualize a lista para conferir as demais."), true); }
    finally { if (instance === s) busy(false); }
  }
  function globalsMarkup() {
    const s = instance, options = [["", "Sem natureza padrão"], ...s.options.filter(row => row.dados.ativa).map(row => [String(row.id), row.dados.descricao])];
    return header("Configurações globais", true) + '<form id="fnGlobalsForm" class="fn-editor"><section class="fn-section"><h3>Natureza padrão por operação</h3><p class="fn-intro">Selecione a natureza que será sugerida nas novas fichas. Cada nota conserva a versão das regras aplicada à sua preparação.</p><div class="fn-grid">' + types.map(type => {
      const selected = String(s.globalDraft[type] ?? ""), all = [...options], original = s.options.find(row => String(row.id) === selected);
      if (selected && !all.some(([id]) => id === selected)) all.push([selected, original ? original.dados.descricao + " (inativa)" : "Natureza nº " + selected]);
      return '<label class="fn-field fn-span-6"><span>' + esc(type) + '</span><select data-fn-default="' + esc(type) + '">' + optionList(all, selected) + '</select></label>';
    }).join("") + '</div></section><div class="fn-editor-footnote">Versão ' + esc(s.padroes.versao) + '</div></form>';
  }
  async function openGlobals() {
    const s = instance; if (!allowDiscard()) return; s.sequence++; busy(true); feedback("Carregando configurações globais…");
    try {
      const padroes = await s.api(ROOT + "/padroes"), options = []; let page = 1;
      while (true) {
        const result = await s.api(ROOT + "?situacao=todas&pagina=" + page + "&limite=50"); options.push(...(result.registros || []));
        if (!result.registros?.length || options.length >= Number(result.total)) break;
        if (++page > 200) throw Error("O cadastro possui muitas naturezas. Use a seleção individual para revisar os padrões.");
      }
      if (instance !== s) return;
      s.padroes = padroes; s.options = options; s.globalDraft = clone(padroes.padroes); s.operation = uuid(); s.view = "globals"; s.dirty = false; s.dialog.innerHTML = globalsMarkup(); s.dialog.scrollTop = 0;
    } catch (e) { feedback(e.message || "Não foi possível carregar os padrões.", true); } finally { if (instance === s) busy(false); }
  }
  async function saveGlobals() {
    const s = instance;
    s.dialog.querySelectorAll("[data-fn-default]").forEach(el => { s.globalDraft[el.dataset.fnDefault] = el.value ? Number(el.value) : null; });
    busy(true); feedback("Salvando configurações globais…");
    try {
      s.padroes = await s.api(ROOT + "/padroes", { versao: s.padroes.versao, padroes: s.globalDraft, chave: s.operation }); s.dirty = false; s.operation = uuid(); await s.onSaved?.(); await loadList({ page: 1, message: "Naturezas padrão salvas para as novas notas." });
    } catch (e) { feedback(e.message || "Não foi possível salvar os padrões.", true); } finally { if (instance === s) busy(false); }
  }
  function renderRuleScope() { readFields(); readRule(); renderEditor(); }
  async function products() {
    const s = instance; if (!s.ruleEdit) return;
    const edit = s.ruleEdit, seq = ++s.catalogSequence; edit.search = s.dialog.querySelector("#fnProductSearch")?.value.trim() || "";
    const out = s.dialog.querySelector("#fnProductResults"); if (!out) return; out.textContent = "Consultando produtos…";
    try {
      const result = await s.api("/fiscal/central/catalogo-produtos?busca=" + encodeURIComponent(edit.search) + "&pagina=1&limite=25");
      if (instance !== s || edit !== s.ruleEdit || seq !== s.catalogSequence || !out.isConnected) return;
      edit.results = result.registros || [];
      out.innerHTML = edit.results.length ? edit.results.map((product, index) => button("pick-product", '<strong>' + esc(product.codigo) + '</strong><span>' + esc(product.nome) + '</span>', "fn-product-result", 'data-index="' + index + '"' + (!product.codigo ? ' disabled' : ''))).join("") + (Number(result.total) > 25 ? '<small>Mostrando os primeiros 25 produtos. Refine a pesquisa para localizar o código.</small>' : '') : '<p>Nenhum produto encontrado.</p>';
    } catch (e) { if (instance === s && seq === s.catalogSequence && out.isConnected) out.textContent = e.message || "Catálogo indisponível."; }
  }
  function addSku(sku) {
    const s = instance, code = String(sku || "").trim(); if (!s.ruleEdit) return; if (!code || code.length > 60 || /[\u0000-\u001f]/.test(code)) { const el = s.dialog.querySelector("#fnRuleError"); el.textContent = "Informe o código exato do produto, com até 60 caracteres."; el.hidden = false; return; }
    readRule(); const r = s.ruleEdit.rule; r.produtos = [...new Set([...r.produtos.filter(v => v !== "*"), code])]; renderRuleScope();
  }
  function dispatch(action, target) {
    const s = instance; if (!s || s.busy) return;
    switch (action) {
      case "close": return close();
      case "filter": s.filterOpen = !s.filterOpen; s.dialog.innerHTML = listMarkup(); return;
      case "search": s.search = s.dialog.querySelector("#fnSearch").value.trim(); return loadList({ page: 1 });
      case "clear": s.search = ""; s.situacao = "todas"; return loadList({ page: 1 });
      case "reload": return loadList();
      case "prev": return loadList({ page: Math.max(1, s.page - 1) });
      case "next": return loadList({ page: s.page + 1 });
      case "new": return edit(null);
      case "edit": return edit(target.dataset.id);
      case "duplicate": return edit(target.dataset.id, true);
      case "profile-default": return setProfileDefault(target.dataset.id,target.dataset.profile);
      case "state": return changeState(target.dataset.id);
      case "batch-state": return batchState();
      case "globals": return openGlobals();
      case "cancel-edit": if (allowDiscard()) return loadList(); return;
      case "save": return save();
      case "variables": readFields(); s.variables = !s.variables; renderEditor(); return;
      case "insert-variable": {
        readFields(); const field = s.dialog.querySelector('[data-fn-field="informacoesComplementares"]');
        if (!field) return; const start = field.selectionStart ?? field.value.length, end = field.selectionEnd ?? start;
        field.value = field.value.slice(0, start) + target.dataset.token + field.value.slice(end); set(s.record.dados, "informacoesComplementares", field.value); changed(); field.focus(); field.setSelectionRange(start + target.dataset.token.length, start + target.dataset.token.length); return;
      }
      case "add-rule": return startRule(null);
      case "edit-rule": return startRule(Number(target.dataset.index));
      case "remove-rule": if (globalThis.confirm("Remover esta regra da natureza? A alteração será gravada ao salvar.")) { readFields(); s.record.dados.regras[s.tab].splice(Number(target.dataset.index), 1); s.ruleEdit = null; s.catalogSequence++; changed(); renderEditor(); } return;
      case "cancel-rule": if (globalThis.confirm("Descartar as alterações desta regra?")) { readFields(); s.ruleEdit = null; s.catalogSequence++; renderEditor(); } return;
      case "apply-rule": readFields(); if (commitRule()) renderEditor(); return;
      case "search-products": return products();
      case "pick-product": return addSku(s.ruleEdit?.results?.[Number(target.dataset.index)]?.codigo);
      case "add-sku": return addSku(s.dialog.querySelector("#fnManualSku")?.value);
      case "remove-sku": readRule(); s.ruleEdit.rule.produtos = s.ruleEdit.rule.produtos.filter(v => v !== target.dataset.sku); renderRuleScope(); return;
    }
  }
  function bind(dialog) {
    dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
    dialog.addEventListener("submit", e => { e.preventDefault(); e.stopPropagation(); if (!instance.busy) save(); });
    dialog.addEventListener("click", e => {
      const target = e.target.closest("[data-fn-action]"); if (target) { e.preventDefault(); e.stopPropagation(); Promise.resolve(dispatch(target.dataset.fnAction, target)).catch(error => feedback(error.message || "Não foi possível concluir esta ação.", true)); return; }
      const tab = e.target.closest("[data-fn-tab]");
      if (tab && !instance.busy && tab.dataset.fnTab !== instance.tab) { e.preventDefault(); if (instance.ruleEdit && !globalThis.confirm("Descartar as alterações da regra aberta antes de trocar de aba?")) return; readFields(); instance.tab = tab.dataset.fnTab; instance.ruleEdit = null; instance.catalogSequence++; renderEditor(); dialog.querySelector("#fn-tab-" + instance.tab)?.focus({ preventScroll: true }); }
    });
    dialog.addEventListener("input", e => {
      if (instance.busy) return;
      if (e.target.hasAttribute("data-fn-field")) { readFields(); changed(); }
      if (e.target.hasAttribute("data-fn-rule")) { readRule(); changed(); }
      if (e.target.id === "fnSearch") { instance.search = e.target.value; clearTimeout(instance.timer); instance.timer = setTimeout(() => loadList({ page: 1 }), 300); }
      if (e.target.id === "fnProductSearch") { instance.ruleEdit.search = e.target.value; clearTimeout(instance.timer); instance.timer = setTimeout(products, 250); }
    });
    dialog.addEventListener("change", e => {
      const s = instance, el = e.target; if (!s || s.busy) return;
      if (el.hasAttribute("data-fn-field")) { readFields(); changed(); }
      if (el.hasAttribute("data-fn-rule")) { readRule(); changed(); }
      if (el.hasAttribute("data-fn-default")) { s.globalDraft[el.dataset.fnDefault] = el.value ? Number(el.value) : null; changed(); }
      if (el.id === "fnSituation") { s.situacao = el.value; loadList({ page: 1 }); }
      if (el.hasAttribute("data-fn-select")) { if (el.checked) s.selected.add(el.dataset.fnSelect); else s.selected.delete(el.dataset.fnSelect); preservedFocus(() => { dialog.innerHTML = listMarkup(); }); }
      if (el.id === "fnSelectAll") { s.rows.forEach(row => { if (el.checked) s.selected.add(String(row.id)); else s.selected.delete(String(row.id)); }); preservedFocus(() => { dialog.innerHTML = listMarkup(); }); }
      if (el.hasAttribute("data-fn-any")) { readRule(); s.ruleEdit.rule[el.dataset.fnAny] = el.checked ? ["*"] : []; changed(); renderRuleScope(); }
      if (el.hasAttribute("data-fn-uf")) { readRule(); const uf = el.dataset.fnUf, values = s.ruleEdit.rule.destinos.filter(v => v !== "*" && v !== uf); if (el.checked) values.push(uf); s.ruleEdit.rule.destinos = values; changed(); }
    });
    dialog.addEventListener("keydown", e => {
      if (e.key === "Enter" && ["fnSearch", "fnProductSearch", "fnManualSku"].includes(e.target.id)) { e.preventDefault(); clearTimeout(instance.timer); dispatch(e.target.id === "fnSearch" ? "search" : e.target.id === "fnManualSku" ? "add-sku" : "search-products", e.target); }
      const tab = e.target.closest("[data-fn-tab]");
      if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) { e.preventDefault(); const index = tabs.findIndex(([key]) => key === tab.dataset.fnTab); const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length; dialog.querySelector("#fn-tab-" + tabs[next][0])?.click(); }
    });
  }
  async function open({ api, onSaved } = {}) {
    if (instance) { instance.dialog.focus(); return; }
    if (typeof api !== "function") throw Error("Consulta fiscal indisponível.");
    const dialog = document.createElement("dialog"); dialog.id = "fiscalNaturezasDialog"; dialog.setAttribute("aria-labelledby", "fnTitle"); dialog.setAttribute("tabindex", "-1");
    instance = { dialog, api, onSaved, focus: document.activeElement, view: "list", busy: false, dirty: false, sequence: 0, catalogSequence: 0, page: 1, total: 0, rows: [], selected: new Set(), search: "", situacao: "ativas", filterOpen: false, loading: false, padroes: { versao: 1, padroes: {} }, record: null, tab: "icms", ruleEdit: null };
    instance.beforeUnload = e => { if (instance?.dirty) { e.preventDefault(); e.returnValue = ""; } }; window.addEventListener("beforeunload", instance.beforeUnload);
    dialog.innerHTML = listMarkup(); document.body.append(dialog); bind(dialog); dialog.showModal(); await loadList({ page: 1 });
  }
  globalThis.RodrinoxNaturezas = Object.freeze({ open });
})();
