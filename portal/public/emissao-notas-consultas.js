/* Consultas de documentos fiscais preservados pela Rodrinox. */
(function (global) {
  "use strict";
  const endpoint = "/fiscal/central/consultas", apiRoot = "/colaborador/api/erp-historico";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const titles = { correcoes: "Cartas de correções", inutilizacoes: "Inutilizações de NF-e" };
  const icons = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    filter: '<path d="M3 4h18l-7 8v7l-4 2v-9Z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18M7 15h1m3 0h1m3 0h1m-9 3h1m3 0h1"/>',
    print: '<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1"/>',
    reload: '<path d="M20 5v6h-6M19 11a7.5 7.5 0 1 0-1 7"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    back: '<path d="m14 5-7 7 7 7"/>',
    empty: '<path d="M14 3H5v18h8M5 8h5V3M17 9a5 5 0 1 0 0 10 5 5 0 0 0 0-10m3.5 8.5L23 21M15 12l4 4m0-4-4 4"/>'
  };
  const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
  function day(value) {
    const text = String(value || "");
    return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10).split("-").reverse().join("/") : "—";
  }
  function date(value) {
    const text = String(value || "");
    return day(text) + (/T\d{2}:\d{2}/.test(text) ? " " + text.slice(11, 19) : "");
  }
  const identifier = row => row.identidade || [row.origem, row.id].join(":");
  const docUrl = (s, row) => apiRoot + endpoint + "/" + s.tipo + "/" + encodeURIComponent(row.origem) + "/" + encodeURIComponent(row.id) + "/xml";
  function defaultDates() {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const from = new Date(today + "T12:00:00Z"); from.setUTCDate(from.getUTCDate() - 30);
    return { dataInicial: from.toISOString().slice(0, 10), dataFinal: today };
  }
  function open(tipo, options = {}) {
    if (!Object.hasOwn(titles, tipo) || typeof options.api !== "function") throw Error("Consulta fiscal indisponível.");
    const old = document.getElementById("fiscalConsultasDialog");
    if (old?.open) { old.focus(); return old; }
    old?.remove();
    const dialog = document.createElement("dialog");
    dialog.id = "fiscalConsultasDialog"; dialog.className = "fcq";
    dialog.setAttribute("aria-labelledby", "fcqTitle");
    const s = { dialog, tipo, api: options.api, seq: 0, pending: false, rows: [], cursor: null, scanned: 0, complete: false, detail: null, opener: document.activeElement,
      filters: { busca: "", ambiente: options.ambiente === "homologacao" || options.ambiente === "2" ? "2" : "1", dataInicial: "", dataFinal: "", ...(tipo === "inutilizacoes" ? defaultDates() : {}) } };
    dialog.innerHTML = '<header class="fcq-head"><button type="button" class="fcq-back" data-fcq="close" aria-label="Voltar à emissão de notas">' + icon("back") + '</button><h2 id="fcqTitle">' + titles[tipo] + '</h2><button type="button" class="fcq-close" data-fcq="close" aria-label="Fechar consulta">×</button></header>' +
      '<div class="fcq-content"><form class="fcq-search" role="search"><button type="button" class="fcq-icon" data-fcq="filters" aria-label="Filtros da consulta" aria-expanded="false">' + icon("filter") + '</button><label class="fcq-search-input"><span class="fcq-sr">Pesquisar</span><input name="busca" maxlength="160" placeholder="Pesquisar" autocomplete="off"><button type="submit" aria-label="Pesquisar">' + icon("search") + '</button></label><button type="button" class="fcq-icon" data-fcq="period" aria-label="Selecionar período" aria-expanded="false">' + icon("calendar") + '</button><div class="fcq-toolbar-end"><button type="button" class="fcq-import-button" data-fcq="import">Importar XML</button><button type="button" class="fcq-icon" data-fcq="print" aria-label="Imprimir consulta">' + icon("print") + '</button></div>' +
      '<div class="fcq-filters" hidden><label>Ambiente<select name="ambiente"><option value="1">Produção</option><option value="2">Homologação</option></select></label><label>De<input type="date" name="dataInicial"></label><label>Até<input type="date" name="dataFinal"></label><button type="submit" class="fcq-primary">Aplicar filtros</button></div></form>' +
      '<div class="fcq-filter-summary"></div><div class="fcq-subtoolbar"><button type="button" class="fcq-refresh" data-fcq="reload" aria-label="Atualizar consulta">' + icon("reload") + '</button><span class="fcq-progress" role="status" aria-live="polite"></span></div><p class="fcq-error" role="alert" hidden></p><div class="fcq-results"></div><footer class="fcq-pagination"><span></span><button type="button" data-fcq="more" hidden>Carregar mais</button></footer>' +
      '<p class="fcq-source-note">Consulta aos documentos preservados no portal. A origem e o protocolo ficam disponíveis em cada registro.</p>' +
      (tipo === "inutilizacoes" ? '<details class="fcq-sp-note"><summary>Orientação atual para São Paulo</summary><p>A SEFAZ-SP informa a dispensa de pedido de inutilização de NF-e e NFC-e desde 01/11/2026. Esta tela preserva os protocolos históricos.</p><a href="https://portal.fazenda.sp.gov.br/servicos/nfe/" target="_blank" rel="noopener noreferrer">Consultar orientação da SEFAZ-SP</a></details>' : '') + '</div><section class="fcq-overlay" hidden aria-label="Detalhes do documento"></section>';
    document.body.append(dialog);
    const form = dialog.querySelector("form");
    for (const [name, value] of Object.entries(s.filters)) form.elements.namedItem(name).value = value;
    const cleanPrint = () => document.body.classList.remove("fcq-printing");
    global.addEventListener("afterprint", cleanPrint);
    dialog.addEventListener("close", () => { s.seq++; cleanPrint(); global.removeEventListener("afterprint", cleanPrint); s.opener?.focus(); });
    dialog.addEventListener("cancel", event => { if (s.pendingImport) { event.preventDefault(); return; } if (s.detail || !dialog.querySelector(".fcq-overlay").hidden) { event.preventDefault(); closeOverlay(s); } });
    form.addEventListener("submit", event => { event.preventDefault(); search(s); });
    dialog.addEventListener("click", async event => {
      const button = event.target.closest("[data-fcq]"); if (!button || !dialog.contains(button)) return;
      const action = button.dataset.fcq;
      try {
        if (action === "close") { if (!s.pendingImport) dialog.close(); }
        else if (action === "filters" || action === "period") {
          const box = dialog.querySelector(".fcq-filters"); box.hidden = !box.hidden;
          dialog.querySelectorAll('[data-fcq="filters"],[data-fcq="period"]').forEach(x => x.setAttribute("aria-expanded", String(!box.hidden)));
          if (!box.hidden) form.elements.namedItem(action === "period" ? "dataInicial" : "ambiente").focus();
        } else if (action === "clear") {
          form.elements.busca.value = ""; form.elements.dataInicial.value = ""; form.elements.dataFinal.value = ""; search(s);
        } else if (action === "reload") await load(s, false);
        else if (action === "more") await load(s, true);
        else if (action === "detail") await detail(s, button.dataset.row);
        else if (action === "back") closeOverlay(s);
        else if (action === "print") {
          if (!s.rows.length && !s.detail) throw Error("A consulta ainda não possui registros para impressão.");
          dialog.dataset.print = s.detail ? "detail" : "list";
          document.body.classList.add("fcq-printing"); global.print();
        } else if (action === "import") importForm(s);
      } catch (error) { showError(s, error.message); }
    });
    dialog.showModal(); load(s, false); return dialog;
  }
  function showError(s, message) {
    const box = s.dialog.querySelector(".fcq-error"); box.textContent = message || "Não foi possível concluir a consulta."; box.hidden = false;
  }
  function summary(s) {
    const f = s.filters, parts = [];
    if (f.ambiente === "2") parts.push("Ambiente: Homologação · sem valor fiscal");
    if (f.dataInicial || f.dataFinal) parts.push("Período: " + (f.dataInicial ? day(f.dataInicial) : "início") + " até " + (f.dataFinal ? day(f.dataFinal) : "hoje"));
    if (f.busca) parts.push("Pesquisa: " + f.busca);
    s.dialog.querySelector(".fcq-filter-summary").innerHTML = (parts.length ? esc(parts.join(" · ")) + ' <button type="button" data-fcq="clear">× Limpar</button>' : "Nenhum filtro de pesquisa ou período aplicado") + '<span class="fcq-environment">' + (f.ambiente === "1" ? "Produção" : "Homologação") + '</span>';
  }
  function search(s) {
    const form = s.dialog.querySelector("form"), next = Object.fromEntries(new FormData(form));
    if (next.dataInicial && next.dataFinal && next.dataInicial > next.dataFinal) { showError(s, "A data inicial deve ser anterior ou igual à data final."); return; }
    s.filters = { busca: String(next.busca || "").trim(), ambiente: next.ambiente, dataInicial: next.dataInicial, dataFinal: next.dataFinal };
    load(s, false);
  }
  function render(s) {
    const output = s.dialog.querySelector(".fcq-results"), cce = s.tipo === "correcoes";
    if (!s.rows.length) {
      const text = s.pending ? "Pesquisando documentos…" : s.complete ? "Nenhum resultado encontrado." : s.failed ? "Não foi possível concluir a consulta." : "A pesquisa continua no histórico.";
      const desc = s.pending ? "Conferindo os registros disponíveis no portal." : s.complete ? "Verifique as palavras, o período ou importe o XML do documento." : s.failed ? "Use Atualizar para tentar novamente." : "Clique em Carregar mais para continuar a pesquisa dos documentos anteriores.";
      output.innerHTML = '<div class="fcq-empty">' + icon("empty") + '<h3>' + text + '</h3><p>' + desc + '</p></div>';
    } else {
      output.innerHTML = '<div class="fcq-tablewrap"><table><thead><tr>' + (cce ? '<th>Série</th><th>Número</th><th>Correção</th><th>Data</th>' : '<th>Ano</th><th>Modelo</th><th>Série</th><th>Numeração</th><th>Justificativa / protocolo</th><th>Data</th>') + '<th class="fcq-actions-head"><span class="fcq-sr">Ações</span></th></tr></thead><tbody>' + s.rows.map(row => '<tr>' + (cce ? '<td>' + esc(row.serie) + '</td><td class="fcq-number">' + esc(row.numero) + '</td><td class="fcq-correction"><button type="button" data-fcq="detail" data-row="' + esc(identifier(row)) + '">' + esc(row.correcao || "Correção em preparação") + '</button><small>' + esc(row.confirmacao || row.estado) + (row.sequencia ? ' · CC-e ' + esc(row.sequencia) : '') + '</small></td><td class="fcq-date">' + esc(date(row.data)) + '</td>' : '<td>' + esc(row.ano) + '</td><td>' + esc(row.modelo) + '</td><td>' + esc(row.serie) + '</td><td class="fcq-number">' + esc(row.inicio) + (String(row.inicio) !== String(row.fim) ? ' a ' + esc(row.fim) : '') + '</td><td><button type="button" data-fcq="detail" data-row="' + esc(identifier(row)) + '">' + esc(row.justificativa || row.protocolo || "Consultar protocolo") + '</button><small>' + esc(row.confirmacao || row.estado) + '</small></td><td class="fcq-date">' + esc(date(row.data)) + '</td>') + '<td class="fcq-row-actions"><details><summary aria-label="Ações do registro">' + icon("more") + '</summary><div><button type="button" data-fcq="detail" data-row="' + esc(identifier(row)) + '">Visualizar detalhes</button><a href="' + esc(docUrl(s, row)) + '" download>Baixar XML</a></div></details></td></tr>').join("") + '</tbody></table></div>';
    }
    s.dialog.querySelector(".fcq-progress").textContent = s.pending ? "Consultando…" : s.failed ? "Consulta incompleta" : s.cursor ? "Há documentos anteriores para consultar" : "";
    const footer = s.dialog.querySelector(".fcq-pagination");
    footer.querySelector("span").textContent = s.rows.length ? s.rows.length + " registro(s) carregado(s)" + (s.cursor ? " · consulta parcial" : "") : "";
    const more = footer.querySelector("button"); more.hidden = !s.cursor; more.disabled = s.pending;
    s.dialog.querySelector('[data-fcq="reload"]').disabled = s.pending;
    s.dialog.querySelector('[data-fcq="print"]').disabled = !s.rows.length;
  }
  async function load(s, append) {
    if (append && (s.pending || !s.cursor)) return;
    const seq = ++s.seq, initialCursor = append ? s.cursor : null;
    if (!append) { s.rows = []; s.cursor = null; s.scanned = 0; }
    s.pending = true; s.complete = false; s.failed = false;
    s.dialog.querySelector(".fcq-error").hidden = true; summary(s); render(s);
    try {
      let current = initialCursor, pages = 0;
      do {
        const params = new URLSearchParams({ ...s.filters, limite: "50" }); if (current) params.set("cursor", current);
        const result = await s.api(endpoint + "/" + s.tipo + "?" + params);
        if (!s.dialog.open || seq !== s.seq) return;
        if (!Array.isArray(result.registros) || (result.proximo != null && typeof result.proximo !== "string")) throw Error("O servidor retornou uma consulta incompleta. Atualize a tela.");
        const found = new Map(s.rows.map(row => [identifier(row), row]));
        for (const row of result.registros) { const key = identifier(row); const old = found.get(key); if (!old || row.origem === "portal" || old.origem === "arquivo") found.set(key, row); }
        s.rows = [...found.values()].sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));
        s.scanned += Number(result.examinados || 0); s.cursor = result.proximo || null;
        if (s.cursor && s.cursor === current) throw Error("A paginação não avançou. Atualize a consulta.");
        current = s.cursor; pages++;
      } while (!s.rows.length && current && pages < 6);
      s.complete = !s.cursor;
    } catch (error) {
      if (seq === s.seq && s.dialog.open) { s.failed = true; showError(s, error.message); }
    } finally { if (seq === s.seq && s.dialog.open) { s.pending = false; render(s); } }
  }
  function closeOverlay(s) {
    if (s.pendingImport) return;
    s.detailSeq = (s.detailSeq || 0) + 1; s.detail = null;
    const overlay = s.dialog.querySelector(".fcq-overlay"); overlay.hidden = true; overlay.innerHTML = "";
    s.dialog.querySelector(".fcq-content").removeAttribute("inert");
    s.dialog.querySelector('[data-fcq="reload"]').focus();
  }
  function showOverlay(s, html) {
    const overlay = s.dialog.querySelector(".fcq-overlay"); overlay.innerHTML = html; overlay.hidden = false;
    s.dialog.querySelector(".fcq-content").setAttribute("inert", "");
    overlay.querySelector("button,input")?.focus(); return overlay;
  }
  async function detail(s, id) {
    const row = s.rows.find(x => identifier(x) === id); if (!row) return;
    const seq = s.detailSeq = (s.detailSeq || 0) + 1;
    showOverlay(s, '<header><h3>Documento fiscal</h3><button type="button" data-fcq="back">Voltar</button></header><p role="status">Carregando os detalhes…</p>');
    try {
      const result = await s.api(endpoint + "/" + s.tipo + "/" + encodeURIComponent(row.origem) + "/" + encodeURIComponent(row.id));
      if (!s.dialog.open || s.detailSeq !== seq) return;
      const r = result.registro || result; s.detail = r;
      const values = s.tipo === "correcoes" ? [["Série", r.serie], ["Número da NF-e", r.numero], ["Sequência", r.sequencia], ["Chave de acesso", r.chave]] : [["Ano", r.ano], ["Modelo", r.modelo], ["Série", r.serie], ["Faixa de numeração", r.inicio + " a " + r.fim]];
      values.push(["Ambiente", r.ambiente === "1" ? "Produção" : "Homologação · sem valor fiscal"], ["Data do registro", date(r.data)], ["Protocolo", r.protocolo || "Não disponível"], ["Situação", r.confirmacao || r.estado], ["Código do retorno", r.codigo || "—"], ["Origem", ({ portal: "Emissor Rodrinox", arquivo: "Arquivo histórico importado", importado: "XML importado no portal" })[r.origem] || r.origem]);
      showOverlay(s, '<header><h3>' + (s.tipo === "correcoes" ? "Carta de correção" : "Protocolo de inutilização") + '</h3><button type="button" data-fcq="back">Voltar à consulta</button></header><div class="fcq-detail-grid">' + values.map(([label, value]) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>').join("") + '</div><h4>' + (s.tipo === "correcoes" ? "Correção" : "Justificativa") + '</h4><p class="fcq-document-text">' + esc(r.correcao || r.justificativa || "Não consta no documento consultado.") + '</p>' + (r.mensagem ? '<p>' + esc(r.mensagem) + '</p>' : '') + '<p class="fcq-document-source">' + (r.origem === "portal" ? "Dados do evento preservado pelo emissor Rodrinox." : "Protocolo identificado no XML importado. Esta consulta não revalida o documento na SEFAZ.") + '</p><div class="fcq-detail-actions"><a class="fcq-primary" href="' + esc(docUrl(s, row)) + '" download>Baixar XML</a><button type="button" data-fcq="print">' + icon("print") + ' Imprimir</button></div>');
    } catch (error) {
      if (s.detailSeq === seq) showOverlay(s, '<header><h3>Documento fiscal</h3><button type="button" data-fcq="back">Voltar</button></header><p role="alert">' + esc(error.message) + '</p>');
    }
  }
  function importForm(s) {
    s.detail = null;
    const overlay = showOverlay(s, '<header><h3>Importar ' + (s.tipo === "correcoes" ? "carta de correção" : "protocolo de inutilização") + '</h3><button type="button" data-fcq="back">Cancelar</button></header><p>Selecione o XML original com o protocolo do emitente da Rodrinox. O arquivo será preservado no histórico.</p><form class="fcq-import-form"><label>Documento XML<input name="arquivo" type="file" accept=".xml,application/xml,text/xml" required></label><p class="fcq-import-status" role="status"></p><button type="submit" class="fcq-primary">Importar XML</button></form>');
    const form = overlay.querySelector("form");
    form.addEventListener("submit", async event => {
      event.preventDefault(); if (s.pendingImport) return;
      const status = form.querySelector("[role=status]"), file = form.elements.arquivo.files[0];
      if (!file || file.size > 70000) { status.textContent = "Selecione um XML com até 70 KB."; return; }
      s.pendingImport = true; overlay.querySelectorAll("button,input").forEach(x => x.disabled = true); status.textContent = "Conferindo e preservando o documento…";
      try {
        const result = await s.api(endpoint + "/importar", { tipo: s.tipo, xml: await file.text(), nome: file.name });
        s.pendingImport = false; closeOverlay(s);
        const searchForm = s.dialog.querySelector(".fcq-search");
        searchForm.elements.busca.value = ""; searchForm.elements.dataInicial.value = ""; searchForm.elements.dataFinal.value = "";
        if (["1", "2"].includes(result.registro?.ambiente)) searchForm.elements.ambiente.value = result.registro.ambiente;
        search(s);
      } catch (error) { status.textContent = error.message; }
      finally { s.pendingImport = false; if (form.isConnected) overlay.querySelectorAll("button,input").forEach(x => x.disabled = false); }
    });
  }
  global.RodrinoxConsultas = Object.freeze({ open });
})(globalThis);
