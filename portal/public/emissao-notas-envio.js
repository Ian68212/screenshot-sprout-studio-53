/* Conferência e envio sequencial de NF-e. Autorizações vêm exclusivamente da SEFAZ. */
(function (scope) {
  "use strict";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = value => value !== "" && value != null && Number.isFinite(Number(value)) ? Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
  const authorized = result => result?.autorizada !== false && ["100", "150"].includes(String(result?.codigo)) && !!String(result?.protocolo || "").trim();
  const numericConflict = error => ["NUMERACAO_EXTERNA", "NUMERO_OCUPADO"].includes(error?.codigo);
  const labels = { checking: "Conferindo dados", ready: "Pronta para envio", invalid: "Revisão necessária", generating: "Preparando a nota", sending: "Enviando à SEFAZ", authorized: "Autorizada", pending: "Consultar situação", rejected: "Rejeitada", error: "Envio interrompido", waiting: "Não enviada" };
  const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ({ document: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>', check: '<path d="m5 12 4 4L19 6"/>', send: '<path d="m3 3 18 9-18 9 4-9zM7 12h14"/>', alert: '<path d="m12 3 10 18H2zM12 8v5m0 3v1"/>' }[name] || '') + '</svg>';
  let current = null;

  function fallbackSummary(row) {
    const data = row.raw?.dados || {};
    let items = null, amount = row.amount;
    try { items = Array.isArray(data.itens) ? data.itens : JSON.parse(data.itens || "null"); } catch (_) { /* A validação informará os dados pendentes. */ }
    if (Array.isArray(items) && scope.RodrinoxFiscalItemModel) {
      const total = scope.RodrinoxFiscalItemModel.totals(items, data);
      if (total.valid) amount = total.total / 100;
    }
    return { numero: row.numero || row.raw?.reservado, serie: row.serie || data.serie, destinatario: row.name || data.cliente, documento: row.doc || data.documento, valor: amount, itens: Array.isArray(items) ? items : null };
  }
  function button(label, fn, className = "") {
    const element = document.createElement("button"); element.type = "button"; element.className = className; element.textContent = label; element.addEventListener("click", fn); return element;
  }
  function shownRow(entry) {
    if (!entry.target) return entry.row;
    return { ...entry.row, id: "prod:" + entry.target.chave, source: "prod", key: entry.target.chave, numero: entry.summary.numero, serie: entry.summary.serie, name: entry.summary.destinatario, doc: entry.summary.documento, amount: entry.summary.valor, state: entry.state === "authorized" ? "autorizada" : entry.state === "rejected" ? "rejeitada" : entry.state === "pending" ? "pendente" : "rascunho", protocol: entry.result?.protocolo || null, xml: "/colaborador/api/erp-historico/fiscal/producao/notas/" + entry.target.chave + "/xml", raw: { ...entry.row.raw, ...entry.target, hash: entry.target.hash, fichaEditavel: entry.editable === true } };
  }
  function notice(state, text, kind = "") {
    const element = state.dialog.querySelector(".nfe-send-notice"); element.textContent = text; element.className = "nfe-send-notice" + (kind ? " " + kind : "");
  }
  function credentialMarkup(context) {
    if (context.certificadoConfigurado) return '<div class="nfe-send-certificate ready">' + icon("check") + '<div><strong>Certificado A1 configurado</strong><span>A assinatura será realizada com o certificado da empresa.</span></div></div>';
    return '<fieldset class="nfe-send-certificate-fields"><legend>Certificado para assinatura</legend><label>Certificado A1 (.pfx / .p12)<input type="file" name="certificado" accept=".pfx,.p12" aria-label="Certificado A1 para envio"></label><label>Senha do certificado<input type="password" name="senha" autocomplete="off" aria-label="Senha do certificado para envio"></label></fieldset>';
  }
  function credentials(state, target, operation = "autorizar") {
    const body = new FormData(); body.append("chave", target.chave); body.append("hash", target.hash);
    if (operation === "autorizar") body.append("confirmar", "1");
    if (!state.context?.certificadoConfigurado) {
      const file = state.dialog.querySelector('[name="certificado"]')?.files?.[0], password = state.dialog.querySelector('[name="senha"]')?.value;
      if (!file || !password) throw Error("Selecione o certificado A1 e informe a senha para continuar.");
      body.append("certificado", file); body.append("senha", password);
    }
    return body;
  }
  function hasCredentials(state) {
    return !!state.context?.certificadoConfigurado || !!(state.dialog.querySelector('[name="certificado"]')?.files?.[0] && state.dialog.querySelector('[name="senha"]')?.value);
  }
  function clearPassword(state) { const input = state.dialog.querySelector('[name="senha"]'); if (input) input.value = ""; }
  function syncControls(state) {
    const ready = !!state.context && state.entries.length > 0 && state.entries.every(e => ["ready", "authorized"].includes(e.state)) && state.entries.some(e => e.state === "ready");
    const confirmation = state.dialog.querySelector('[name="confirmarEnvio"]');
    state.dialog.querySelector(".nfe-send-primary").disabled = state.busy || state.checking || !ready || !confirmation.checked || !hasCredentials(state);
    state.dialog.querySelector(".nfe-send-primary").hidden = state.finished;
    state.dialog.querySelector(".nfe-send-review").disabled = state.busy || state.checking;
    state.dialog.querySelector(".nfe-send-review").hidden = state.finished;
    state.dialog.querySelector(".nfe-send-options").hidden = state.finished;
    state.dialog.querySelectorAll('[data-nfe-send-close]').forEach(b => { b.disabled = state.busy; });
    confirmation.disabled = state.busy || state.finished || state.checking;
    state.dialog.querySelector(".nfe-send-confirmation").hidden = state.finished;
    state.dialog.querySelectorAll('.nfe-send-entry button').forEach(b => { b.disabled = state.busy || state.checking; });
    state.dialog.querySelectorAll('[name="certificado"],[name="senha"]').forEach(input => { input.disabled = state.busy; });
  }
  function setBusy(state, value) { state.busy = value; state.dialog.setAttribute("aria-busy", String(value)); syncControls(state); }
  function resultDescription(entry) {
    if (entry.error) return entry.error.message || "Confira o retorno da operação.";
    const result = entry.result;
    if (!result) return entry.error?.message || "";
    return [result.codigo ? "Código " + result.codigo : "", result.mensagem || result.motivo || "", result.protocolo ? "Protocolo " + result.protocolo : ""].filter(Boolean).join(" · ");
  }
  function renderEntry(state, entry) {
    const card = entry.card, summary = entry.summary;
    card.className = "nfe-send-entry state-" + entry.state;
    const count = Array.isArray(summary.itens) ? summary.itens.length : Number(summary.itens) || null;
    card.innerHTML = '<div class="nfe-send-entry-top"><strong>NF-e ' + esc(summary.numero || "—") + ' <small>/ série ' + esc(summary.serie || "—") + '</small></strong><span class="nfe-send-state">' + esc(labels[entry.state]) + '</span></div>' +
      '<div class="nfe-send-recipient"><b>' + esc(summary.destinatario || "Destinatário não informado") + '</b><span>' + esc(summary.documento || "") + '</span></div>' +
      '<div class="nfe-send-value"><span>' + (count != null ? count + (count === 1 ? " item" : " itens") : "Total da nota") + '</span><strong>' + money(summary.valor) + '</strong></div>' +
      (entry.target?.chave ? '<div class="nfe-send-key">Chave de acesso <span>' + esc(entry.target.chave) + '</span></div>' : '') +
      (resultDescription(entry) ? '<p class="nfe-send-result" role="status">' + esc(resultDescription(entry)) + '</p>' : '') +
      (entry.error?.pendencias?.length ? '<ul class="nfe-send-issues">' + entry.error.pendencias.map(p => '<li>' + (p.item != null ? '<b>Item ' + esc(p.item) + ':</b> ' : '') + esc(p.mensagem || p.campo || "Confira os dados da nota.") + '</li>').join('') + '</ul>' : '') +
      (entry.target && entry.editable && /^NFEXSD_/.test(entry.error?.codigo || "") ?
        '<p class="nfe-send-number-note">O XML já preparado desta nota precisa ser recriado com a versão corrigida do gerador. Clique em <strong>Revisar dados</strong>, confirme <strong>Reabrir ficha para edição</strong>, confira e salve a ficha. Depois selecione a mesma nota e faça uma nova conferência. O número reservado será mantido. Não tente transmitir novamente este XML inválido.</p>' : '') +
      '<div class="nfe-send-entry-actions"></div>';
    const actions = card.querySelector(".nfe-send-entry-actions");
    if (entry.state === "authorized") {
      actions.append(button("Ver detalhes", () => leaveFor(state, () => state.options.onView?.(shownRow(entry)))));
      if (state.options.onEmail) actions.append(button("Enviar por e-mail", () => leaveFor(state, () => state.options.onEmail(shownRow(entry)))));
    } else if (["pending", "rejected", "error"].includes(entry.state) && entry.target) {
      actions.append(button("Consultar situação", () => consult(state, entry), "nfe-send-consult"));
      actions.append(button("Ver detalhes", () => leaveFor(state, () => state.options.onView?.(shownRow(entry)))));
    } else if (entry.state === "invalid" && entry.row.source === "pre" && !entry.target) {
      if (numericConflict(entry.error)) {
        const text = document.createElement("p"); text.className = "nfe-send-number-note";
        text.textContent = "Esta reserva não pode ser enviada. O sistema reservará outro número disponível; confira o novo número antes do envio."; actions.before(text);
        actions.append(button("Reservar próximo número", () => renumber(state, entry), "nfe-send-reserve"));
      }
      actions.append(button("Revisar nota", () => leaveFor(state, () => state.options.onEdit?.(entry.row))));
      if (state.options.onConfig && entry.error?.pendencias?.some(p => /emitente|empresa|configur/i.test(String(p.campo)))) actions.append(button("Configuração fiscal", () => leaveFor(state, state.options.onConfig)));
    } else if (entry.state === "invalid" && entry.target) {
      actions.append(button("Ver detalhes", () => leaveFor(state, () => state.options.onView?.(shownRow(entry)))));
    } else if (entry.state === "ready") {
      if (!entry.target) actions.append(button("Revisar dados", () => leaveFor(state, () => state.options.onEdit?.(entry.row))));
      else if (!entry.editable) actions.append(button("Ver detalhes", () => leaveFor(state, () => state.options.onView?.(shownRow(entry)))));
    }
    if (entry.editable && entry.target && !["authorized", "sending", "generating", "checking"].includes(entry.state)) actions.prepend(button("Revisar dados", () => confirmReopen(state, entry), "nfe-send-edit"));
    syncControls(state);
  }
  function confirmReopen(state, entry) {
    if (state.busy || state.checking || !entry.editable || !entry.target || entry.card.querySelector(".nfe-send-reopen-confirm")) return;
    const confirm = document.createElement("div"); confirm.className = "nfe-send-reopen-confirm";
    confirm.innerHTML = '<p>A ficha será reaberta para edição, mantendo o número ' + esc(entry.summary.numero) + '. Confira os dados e clique em Salvar para gerar um novo XML na próxima conferência. O XML anterior será desvinculado somente após sua confirmação, e nenhuma nota será transmitida nesta etapa.</p>';
    confirm.append(button("Cancelar", () => confirm.remove()), button("Reabrir ficha para edição", () => reopen(state, entry), "nfe-send-reserve"));
    entry.card.append(confirm); confirm.querySelector("button:last-child").focus();
  }
  async function reopen(state, entry) {
    if (state.busy || state.checking || !entry.editable || !entry.target) return;
    setBusy(state, true); notice(state, "Reabrindo os dados da nota para revisão…");
    let next;
    try {
      const result = await state.options.api("/fiscal/producao/notas/" + encodeURIComponent(entry.target.chave) + "/revisar-ficha", { hash: entry.target.hash, confirmar: true });
      if (!result.id || !result.dados || !result.versao) throw Error("Não foi possível confirmar a reabertura. Atualize a central para conferir a ficha.");
      next = { id: "pre:" + result.id, source: "pre", type: result.tipo, numero: result.reservado || result.dados.numero, serie: result.dados.serie, name: result.dados.cliente, doc: result.dados.documento, state: "preparacao", raw: result };
      state.changed = true;
    } catch (error) { entry.error = error; renderEntry(state, entry); notice(state, error.message, "error"); }
    finally { setBusy(state, false); }
    if (next) await leaveFor(state, () => state.options.onEdit?.(next));
  }
  async function refreshEditCapability(state, entry) {
    entry.editable = false;
    if (!entry.target || entry.state === "authorized") return;
    try {
      const result = await state.options.api("/fiscal/producao/notas/" + encodeURIComponent(entry.target.chave));
      entry.editable = result.fichaEditavel === true && result.hash === entry.target.hash && !result.protocolo && ["rascunho", "rejeitada"].includes(result.estado);
      if (result.estado === "rejeitada" && entry.state !== "authorized") entry.state = "rejected";
    } catch { /* A ausência de confirmação mantém a reabertura indisponível. */ }
  }
  async function leaveFor(state, callback) {
    if (state.busy) return;
    state.leaving = true; state.dialog.close();
    try { await state.options.onRefresh?.(); await callback(); } catch (error) { state.options.onError?.(error); }
  }
  async function validateEntry(state, entry) {
    entry.state = "checking"; entry.error = null; entry.result = null; renderEntry(state, entry);
    try {
      if (entry.row.source === "pre") {
        const result = await state.options.api("/fiscal/producao/preparacoes/" + encodeURIComponent(entry.row.raw.id) + "/validar", { versao: Number(entry.row.raw.versao) });
        if (result.valida !== true || !result.revisao || !result.resumo) throw Error("A conferência da nota não foi concluída. Revise os dados e tente novamente.");
        entry.validation = result; entry.summary = result.resumo; entry.state = "ready";
      } else {
        const result = await state.options.api("/fiscal/producao/notas/" + encodeURIComponent(entry.row.key));
        entry.summary = { numero: result.numero, serie: result.serie, destinatario: result.destinatario, documento: result.documento, valor: result.valor, itens: result.itens };
        entry.target = { chave: result.chave, hash: result.hash };
        entry.editable = result.fichaEditavel === true && !result.protocolo && ["rascunho", "rejeitada"].includes(result.estado);
        if (authorized(result) && result.estado !== "cancelada") { entry.result = result; entry.state = "authorized"; }
        else if (["pendente", "em_consulta"].includes(result.estado)) { entry.state = "pending"; entry.result = result; }
        else if (!["rascunho", "rejeitada"].includes(result.estado)) throw Error("Esta nota não está disponível para transmissão. Atualize a situação fiscal.");
        else if (result.hash !== entry.row.raw.hash) throw Error("O rascunho foi alterado. Reabra a nota para conferir a versão atual.");
        else entry.state = "ready";
      }
    } catch (error) { entry.state = "invalid"; entry.error = error; }
    if (state.dialog.open) renderEntry(state, entry);
  }
  async function validate(state, only) {
    if (state.busy || state.checking) return;
    state.checking = true; state.finished = false; state.dialog.querySelector('[name="confirmarEnvio"]').checked = false;
    syncControls(state); notice(state, "Conferindo emitente, numeração e dados das notas…");
    try {
      state.context = await state.options.api("/fiscal/producao/envio/contexto");
      if (!state.dialog.open) return;
      const emit = state.context.emitente || {}, company = state.dialog.querySelector(".nfe-send-company");
      company.innerHTML = '<span>Emitente</span><strong>' + esc(emit.nome || "Rodrinox Pro") + '</strong><small>' + esc([emit.cnpj, emit.ie ? "IE " + emit.ie : ""].filter(Boolean).join(" · ")) + '</small>' + (emit.endereco ? '<small>' + esc(emit.endereco) + '</small>' : '') + (emit.numeroOrigem ? '<small class="nfe-send-origin">Cadastro do emitente conferido com a NF-e ' + esc(emit.numeroOrigem) + (emit.serieOrigem != null ? ' / série ' + esc(emit.serieOrigem) : '') + '.</small>' : emit.origem ? '<small class="nfe-send-origin">' + esc(emit.origem) + '</small>' : '');
      const holder = state.dialog.querySelector(".nfe-send-credentials"), oldConfigured = holder.dataset.configured;
      if (oldConfigured !== String(!!state.context.certificadoConfigurado)) { holder.innerHTML = credentialMarkup(state.context); holder.dataset.configured = String(!!state.context.certificadoConfigurado); }
      for (const entry of only ? [only] : state.entries) { if (!state.dialog.open) return; await validateEntry(state, entry); }
      const invalid = state.entries.filter(e => e.state === "invalid"), pending = state.entries.some(e => e.state === "pending");
      if (invalid.length) notice(state, "Confira as pendências indicadas abaixo. As notas só poderão ser enviadas depois da revisão.", "warning");
      else if (pending) notice(state, "Há uma nota aguardando confirmação da SEFAZ. Consulte sua situação antes de continuar.", "warning");
      else if (state.entries.every(e => e.state === "authorized")) { notice(state, "Todas as notas selecionadas já estão autorizadas.", "success"); state.finished = true; }
      else notice(state, "Dados conferidos. Revise os destinatários, valores e números antes de enviar.");
    } catch (error) { notice(state, error.message || "Não foi possível conferir a configuração de envio.", "error"); state.context = null; }
    finally { state.checking = false; if (state.dialog.open) syncControls(state); }
  }
  async function renumber(state, entry) {
    if (state.busy || state.checking || !numericConflict(entry.error)) return;
    setBusy(state, true); notice(state, "Reservando um novo número para esta nota…");
    try {
      const result = await state.options.api("/fiscal/producao/preparacoes/" + encodeURIComponent(entry.row.raw.id) + "/renumerar", { versao: Number(entry.row.raw.versao), confirmar: true });
      if (!Number.isSafeInteger(Number(result.numero)) || !Number.isSafeInteger(Number(result.versao))) throw Error("Não foi possível confirmar a nova reserva. Atualize a central antes de continuar.");
      entry.row.raw.versao = result.versao; entry.row.raw.reservado = result.numero; entry.row.raw.dados.numero = String(result.numero); entry.row.numero = result.numero; entry.row.serie = result.serie || 1; entry.summary.numero = result.numero;
      entry.validation = null; entry.target = null; entry.error = null; state.changed = true;
      notice(state, "Novo número reservado: " + result.numero + ". Confira a nota antes de enviar.");
    } catch (error) { entry.error = error; entry.state = "invalid"; renderEntry(state, entry); notice(state, error.message, "error"); }
    finally { setBusy(state, false); }
    if (!entry.error) await validate(state, entry);
  }
  async function send(state) {
    if (state.busy || state.checking || state.finished || !state.context || !state.dialog.querySelector('[name="confirmarEnvio"]').checked || !hasCredentials(state)) return;
    if (!state.entries.every(e => ["ready", "authorized"].includes(e.state))) return;
    setBusy(state, true); state.finished = true; state.started = true;
    const queued = state.entries.filter(e => e.state === "ready"), progress = state.dialog.querySelector(".nfe-send-progress"), bar = progress.querySelector("progress"), text = progress.querySelector("span");
    progress.hidden = false; bar.max = queued.length; bar.value = 0;
    try {
      for (const [index, entry] of queued.entries()) {
        text.textContent = "Enviando " + (index + 1) + " de " + queued.length + "…";
        notice(state, "Aguarde o retorno da SEFAZ. O resultado de cada nota será exibido abaixo.");
        try {
          if (!entry.target) {
            entry.state = "generating"; renderEntry(state, entry);
            const result = await state.options.api("/fiscal/producao/preparacoes/" + encodeURIComponent(entry.row.raw.id) + "/gerar", { versao: Number(entry.validation.versao), revisao: entry.validation.revisao, confirmar: true });
            if (!/^\d{44}$/.test(result.chave || "") || !/^[a-f0-9]{64}$/.test(result.hash || "")) throw Error("O preparo da nota não foi confirmado. Atualize a central para consultar o rascunho antes de repetir.");
            entry.target = result; state.changed = true;
          }
          entry.state = "sending"; renderEntry(state, entry);
          const result = await state.options.api("/fiscal/producao/operar/autorizar", credentials(state, entry.target));
          entry.result = result; state.changed = true;
          entry.state = authorized(result) ? "authorized" : result.estado === "rejeitada" || result.rejeitada ? "rejected" : "pending";
          if (entry.state !== "authorized") await refreshEditCapability(state, entry);
          renderEntry(state, entry); bar.value = index + 1;
          if (entry.state !== "authorized") {
            queued.slice(index + 1).forEach(e => { e.state = "waiting"; renderEntry(state, e); });
            notice(state, "O lote foi interrompido. Confira o retorno e consulte a situação da nota antes de tentar outro envio.", "warning");
            text.textContent = "Envio interrompido · " + (index + 1) + " de " + queued.length + " processada(s)"; break;
          }
        } catch (error) {
          entry.error = error; entry.state = entry.target ? "pending" : "invalid";
          if (entry.target) { await refreshEditCapability(state, entry); if (entry.editable && /^NFEXSD_/.test(error.codigo || "")) entry.state = "invalid"; }
          renderEntry(state, entry);
          queued.slice(index + 1).forEach(e => { e.state = "waiting"; renderEntry(state, e); });
          notice(state, entry.editable && /^NFEXSD_/.test(error.codigo || "") ? "A nota não foi transmitida. O XML preparado precisa ser recriado: clique em Revisar dados, confirme a reabertura, salve a ficha e volte a conferir antes do envio." : !entry.target && [409, 422].includes(error.status) ? error.message + " Revise os dados antes de continuar." : entry.target ? "O retorno não foi concluído. Consulte a situação da nota antes de repetir a transmissão." : error.message + " Atualize a central para conferir o rascunho antes de tentar novamente.", "warning");
          text.textContent = "Envio interrompido · " + index + " de " + queued.length + " confirmada(s)"; break;
        }
      }
      if (state.entries.every(e => e.state === "authorized")) {
        notice(state, state.entries.length === 1 ? "Nota fiscal autorizada com sucesso." : "Notas fiscais autorizadas com sucesso.", "success");
        text.textContent = queued.length + " de " + queued.length + " autorizada(s)"; bar.value = queued.length;
      }
    } finally {
      clearPassword(state); setBusy(state, false);
      try { await state.options.onRefresh?.(); } catch (error) { state.options.onError?.(error); }
    }
  }
  async function consult(state, entry) {
    if (state.busy || state.checking || !entry.target) return;
    if (!hasCredentials(state)) { notice(state, "Informe o certificado A1 e a senha para consultar esta nota.", "warning"); state.dialog.querySelector('[name="senha"]')?.focus(); return; }
    setBusy(state, true); notice(state, "Consultando a situação atual na SEFAZ…");
    try {
      const result = await state.options.api("/fiscal/producao/operar/consultar", credentials(state, entry.target, "consultar"));
      entry.result = result; entry.error = null; entry.state = authorized(result) ? "authorized" : "pending"; state.changed = true;
      if (entry.state !== "authorized") await refreshEditCapability(state, entry);
      renderEntry(state, entry);
      if (entry.state === "authorized") {
        const approvedCount = state.entries.filter(item => item.state === "authorized").length;
        const waitingCount = state.entries.filter(item => item.state === "waiting").length;
        const progress = state.dialog.querySelector(".nfe-send-progress");
        progress.hidden = false;
        progress.querySelector("span").textContent = approvedCount + " de " + state.entries.length + " autorizada(s)" + (waitingCount ? " · " + waitingCount + " não enviada(s)" : "");
        progress.querySelector("progress").max = state.entries.length;
        progress.querySelector("progress").value = approvedCount;
      }
      notice(state, entry.state === "authorized" ? "Autorização confirmada pela SEFAZ." : "Confira o retorno da consulta nos detalhes da nota.", entry.state === "authorized" ? "success" : "warning");
    } catch (error) { entry.error = error; notice(state, error.message, "error"); renderEntry(state, entry); }
    finally { clearPassword(state); setBusy(state, false); try { await state.options.onRefresh?.(); } catch (error) { state.options.onError?.(error); } }
  }
  function open(options) {
    if (current?.dialog.open) { if (current.busy) return current.dialog; current.dialog.close(); }
    const rows = structuredClone(options.items || []);
    if (!rows.length) return null;
    const dialog = document.createElement("dialog"); dialog.id = "nfeSendDialog"; dialog.className = "nfe-send-dialog"; dialog.setAttribute("aria-labelledby", "nfeSendTitle");
    dialog.innerHTML = '<form class="nfe-send-form" novalidate><header class="nfe-send-header"><div class="nfe-send-header-title">' + icon("send") + '<div><h2 id="nfeSendTitle">Enviar notas fiscais</h2><p>NF-e · Emissão em produção</p></div></div><button type="button" class="nfe-send-close" data-nfe-send-close aria-label="Fechar envio de notas">×</button></header>' +
      '<div class="nfe-send-body"><div class="nfe-send-company"><span>Emitente</span><strong>Consultando dados da empresa…</strong></div><p class="nfe-send-notice" role="status">Conferindo as notas selecionadas…</p>' +
      '<section class="nfe-send-progress" hidden aria-label="Progresso do envio"><span aria-live="polite"></span><progress value="0" max="1"></progress></section>' +
      '<section class="nfe-send-list" aria-label="Notas selecionadas"></section><div class="nfe-send-credentials"></div>' +
      '<div class="nfe-send-options"><strong>Opções de envio</strong><label><input type="checkbox" disabled> Enviar e-mail automaticamente</label><small>Após a autorização, utilize “Enviar por e-mail” para conferir o destinatário e os anexos.</small><div class="nfe-send-unavailable"><label><input type="checkbox" disabled> Lançar estoque</label><label><input type="checkbox" disabled> Lançar contas</label><label><input type="checkbox" disabled> Contingência</label></div><small>As opções acima não fazem parte deste envio. A emissão utiliza o modo normal da SEFAZ.</small></div>' +
      '<label class="nfe-send-confirmation"><input type="checkbox" name="confirmarEnvio"><span>Conferi os dados das notas e autorizo o envio à SEFAZ.</span></label></div>' +
      '<footer class="nfe-send-footer"><button type="button" class="nfe-send-review">Conferir novamente</button><button type="button" class="nfe-send-secondary" data-nfe-send-close>Fechar</button><button type="submit" class="nfe-send-primary" disabled>Enviar selecionadas</button></footer></form>';
    const state = { dialog, options, entries: rows.map(row => ({ row, summary: fallbackSummary(row), state: "checking", target: row.source === "prod" ? { chave: row.key, hash: row.raw.hash } : null })), context: null, busy: false, checking: false, changed: false, started: false, finished: false, opener: document.activeElement };
    current = state;
    const list = dialog.querySelector(".nfe-send-list");
    state.entries.forEach(entry => { entry.card = document.createElement("article"); list.append(entry.card); renderEntry(state, entry); });
    dialog.querySelectorAll('[data-nfe-send-close]').forEach(b => b.addEventListener("click", () => { if (!state.busy) dialog.close(); }));
    dialog.querySelector(".nfe-send-review").addEventListener("click", () => validate(state));
    dialog.querySelector("form").addEventListener("submit", event => { event.preventDefault(); event.stopPropagation(); send(state); });
    dialog.addEventListener("input", () => syncControls(state)); dialog.addEventListener("change", () => syncControls(state));
    dialog.addEventListener("cancel", event => { if (state.busy) event.preventDefault(); });
    const beforeUnload = event => { if (state.busy) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", beforeUnload);
    dialog.addEventListener("close", () => { clearPassword(state); window.removeEventListener("beforeunload", beforeUnload); dialog.remove(); if (current === state) current = null; if (state.opener?.isConnected) state.opener.focus({ preventScroll: true }); if (state.changed && !state.leaving) Promise.resolve(options.onRefresh?.()).catch(error => options.onError?.(error)); });
    document.body.append(dialog); dialog.showModal(); validate(state); return dialog;
  }
  scope.RodrinoxNFeEnvio = Object.freeze({ open });
})(globalThis);
