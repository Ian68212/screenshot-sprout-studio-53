(function () {
  'use strict';
  const A = window.App;
  const E = value => A.esc(value == null ? '' : value);
  const moneyInput = cents => (Number(cents || 0) / 100).toFixed(2).replace('.', ',');
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const methods = ['Boleto', 'Pix', 'Cartão', 'Transferência', 'Dinheiro'];
  const types = ['Única', 'Parcelada', 'Recorrente'];
  const records = () => A.state && Array.isArray(A.state.records) ? A.state.records : [];
  const categories = () => Array.from(new Set(['Sem categoria', ...(A.state.categories || []).map(c => typeof c === 'string' ? c : c.name || c.nome), ...records().map(r => r.category)].filter(Boolean)));
  const bankOptions = current => Array.from(new Set([...records().map(r => r.bank), current].filter(Boolean)));
  const manual = record => record && record.origin && record.origin.type === 'manual';
  const permission = (name, record) => Boolean(A.permissions && A.permissions[name] && (!record || record[{ edit: 'canEdit', pay: 'canPay', delete: 'canDelete' }[name]]));
  let opener = null;
  let activeMenu = null;
  let attachmentContext = null;

  function button(action, text, iconName, id, style = 'btn-outline', attrs = '') {
    return `<button type="button" class="btn ${style}" data-action="${E(action)}"${id != null ? ` data-id="${E(id)}"` : ''} ${attrs}>${iconName ? A.icon(iconName) : ''}${E(text)}</button>`;
  }
  function options(values, selected) { return values.map(value => `<option value="${E(value)}"${value === selected ? ' selected' : ''}>${E(value)}</option>`).join(''); }
  function input(name, label, value = '', type = 'text', attrs = '') { return `<label class="field"><span>${E(label)}</span><input name="${E(name)}" type="${E(type)}" value="${E(value)}" ${attrs}></label>`; }
  function select(name, label, values, selected) { return `<label class="field"><span>${E(label)}</span><select name="${E(name)}">${options(values, selected)}</select></label>`; }
  function formNotice() { return '<div class="notice danger form-error span-2" role="alert" hidden></div>'; }
  function errorIn(target, error) {
    const message = error && error.message ? error.message : String(error || 'Não foi possível concluir a operação.');
    const box = target && target.querySelector('.form-error');
    if (box) { box.hidden = false; box.textContent = message; box.scrollIntoView({ block: 'nearest' }); }
    else A.toast(message, 'error');
  }
  function writable() {
    if (typeof A.ensureWritable !== 'function') throw new Error('Aguarde o carregamento completo das contas antes de continuar.');
    A.ensureWritable();
  }
  function localURL(value) {
    try { const url = new URL(String(value), location.origin); return url.origin === location.origin && /^https?:$/.test(url.protocol) && url.pathname.startsWith('/colaborador/') ? url.href : ''; } catch (_) { return ''; }
  }
  function sourceName(record) { return ({ manual: 'Lançamento manual', os: 'Ordem de serviço', alimentacao: 'Gestão de alimentação', industrial: 'Financeiro de produção', corporativa:'Solicitação corporativa' })[record.origin && record.origin.type] || 'Módulo de origem'; }
  function sourceURL(record) {
    if (!record || !record.origin || manual(record)) return '';
    if (record.origin.url) { const url = localURL(record.origin.url); if (url) return url; }
    if (record.origin.type === 'os' && record.origin.os != null) return localURL('/colaborador/oficina/index.html?modulo=contas-pagar&os=' + encodeURIComponent(record.origin.os));
    if (record.origin.type === 'alimentacao') return localURL('/colaborador/alimentacao-gestao.html#finance');
    if (record.origin.type === 'industrial') return localURL('/colaborador/oficial/?abrir=industrial&secao=Financeiro');
    return '';
  }
  function sourceLink(record, label) { const url = sourceURL(record); return url ? `<a class="btn btn-outline" href="${E(url)}" target="_blank" rel="noopener">${A.icon('link')}${E(label || 'Abrir origem')}</a>` : ''; }
  function sourceNotice(record) {
    if(manual(record))return '';
    const origin=record.origin||{};
    const meal=origin.type==='alimentacao'?'<p><strong>Fechamento do restaurante:</strong> '+E(record.document||'ALIM-'+origin.id)+(origin.periodoInicio&&origin.periodoFim?' · Período '+E(A.date(origin.periodoInicio))+' a '+E(A.date(origin.periodoFim)):'')+' · '+E(({pago:'Pagamento comprovado',aguardando_pagamento:'Aguardando pagamento',aguardando_nf:'Aguardando documentos',estornado:'Estornado'})[origin.status]||'Em acompanhamento')+'</p>':'';
    const os=origin.type==='os'?'<p>Ordem de serviço RX-'+E(origin.os||'—')+'</p>':'';
    return '<div class="notice"><strong>'+E(sourceName(record))+(origin.id!=null?' · #'+E(origin.id):'')+'</strong>'+meal+os+'<p>Os dados e documentos vinculados seguem as regras do módulo de origem.</p>'+sourceLink(record)+'</div>';
  }
  function blocked(title, message, record) { modal(title, `<div class="notice warning">${E(message)}</div>${record ? sourceNotice(record) : ''}`, button('close-modal', 'Fechar'), { size: 'small' }); }
  function closeMenu() { if (activeMenu) activeMenu.remove(); activeMenu = null; const host = document.getElementById('menu-root'); if (host) host.innerHTML = ''; }
  function closeModal() {
    const dialog = document.getElementById('finance-dialog');
    if (dialog && dialog.dataset.busy === 'true') { A.toast('Aguarde a conclusão da operação em andamento.', 'info'); return false; }
    if (dialog) { if (dialog.open) dialog.close(); dialog.remove(); }
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    return true;
  }
  function modal(title, body, footer = '', settings = {}) {
    closeMenu(); const previous = document.activeElement, old = document.getElementById('finance-dialog');
    if (old && old.dataset.busy === 'true') return old;
    if (!old || !old.contains(previous)) opener = previous;
    if (old) { if (old.open) old.close(); old.remove(); }
    const dialog = document.createElement('dialog'); dialog.id = 'finance-dialog'; dialog.className = `modal ${settings.size || ''}`; dialog.setAttribute('aria-labelledby', 'finance-dialog-title');
    dialog.innerHTML = `<header class="modal-head"><div><h2 class="modal-title" id="finance-dialog-title">${E(title)}</h2>${settings.subtitle ? `<p class="modal-subtitle">${E(settings.subtitle)}</p>` : ''}</div><button type="button" class="icon-button" data-action="close-modal" title="Fechar janela" aria-label="Fechar janela">${A.icon('x')}</button></header><section class="modal-body">${body}</section><footer class="modal-foot">${footer || button('close-modal', 'Fechar')}</footer>`;
    document.getElementById('modal-root').appendChild(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
    dialog.addEventListener('click', event => { if (event.target !== dialog) return; const b = dialog.getBoundingClientRect(); if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) closeModal(); });
    dialog.showModal(); const focus = dialog.querySelector('[autofocus]') || dialog.querySelector('input:not([type="hidden"]),select,textarea'); if (focus) setTimeout(() => focus.focus({ preventScroll: true }), 0);
    return dialog;
  }
  function busy(dialog, value) {
    if (!value && dialog.dataset.busy !== 'true') return;
    dialog.dataset.busy = value ? 'true' : 'false'; dialog.setAttribute('aria-busy', String(value));
    dialog.querySelectorAll('button,input,select,textarea').forEach(element => {
      if (value) { element.dataset.wasDisabled = element.disabled ? '1' : '0'; element.disabled = true; }
      else { element.disabled = element.dataset.wasDisabled === '1'; delete element.dataset.wasDisabled; }
    });
  }
  async function refreshed(message) {
    try { await A.refresh(); if (message) A.toast(message); return true; }
    catch (error) { A.toast((message ? message + ' ' : '') + 'Não foi possível atualizar a lista: ' + error.message, 'warning'); return false; }
  }
  async function mutate(dialog, target, work, success) {
    if (dialog.dataset.busy === 'true' || dialog.dataset.completed === 'true') return;
    let attempted = false;
    try { writable(); busy(dialog, true); attempted = true; await work(); dialog.dataset.completed = 'true'; busy(dialog, false); closeModal(); await refreshed(success); }
    catch (error) {
      busy(dialog, false);
      const uncertain = attempted && (!error.status || Number(error.status) >= 500);
      errorIn(target, error);
      if (uncertain) {
        dialog.dataset.completed = 'true';
        dialog.querySelectorAll('[type="submit"], [data-mutation]').forEach(item => item.disabled = true);
        const notice = document.createElement('div'); notice.className = 'notice warning'; notice.innerHTML = 'Não foi possível confirmar o resultado. Consulte a lista antes de tentar uma nova operação. ' + button('reload-data', 'Atualizar lista', 'refresh');
        dialog.querySelector('.modal-body').appendChild(notice);
      } else if (Number(error.status) === 409) {
        dialog.querySelector('.modal-body').insertAdjacentHTML('beforeend', '<div class="notice warning">Os dados podem ter sido alterados por outro usuário. ' + button('reload-data', 'Atualizar lista', 'refresh') + '</div>');
      }
    }
  }
  function selectedOrTell() { const rows = A.selectedRecords(); if (!rows.length) A.toast('Selecione pelo menos uma conta na tabela.', 'warning'); return rows; }
  function detail(label, value) { return `<div class="detail-item"><span>${E(label)}</span><strong>${E(value == null || value === '' ? '—' : value)}</strong></div>`; }
  function statusTag(record) { return `<span class="status-badge ${record.status === 'canceled' ? 'canceled' : record.paid ? 'paid' : record.status === 'partial' ? 'partial' : record.due < A.today ? 'overdue' : 'open'}">${E(A.status(record))}</span>`; }
  function bankInput(name, label, current = '') { return `<label class="field"><span>${E(label)}</span><input name="${E(name)}" value="${E(current)}" list="bank-options" required maxlength="120"><datalist id="bank-options">${bankOptions(current).map(bank => `<option value="${E(bank)}"></option>`).join('')}</datalist></label>`; }
  function checkAmount(value, label, positive = true) { const cents = A.parseMoney(value); if (!Number.isSafeInteger(cents) || (positive ? cents <= 0 : cents < 0) || cents > 999999999999) throw new Error(label + ' inválido.'); return cents; }

  A.openEditor = function (id, draft) {
    const current = id != null ? A.find(String(id)) : null;
    if (id != null && !current) return A.toast('Conta não encontrada. Atualize a lista.', 'warning');
    if (current && (!manual(current) || !permission('edit', current))) return blocked('Edição indisponível', 'Este lançamento não pode ser editado com o seu acesso nesta tela.', current);
    if (!current && !permission('create')) return blocked('Inclusão indisponível', 'Seu perfil não possui permissão para incluir contas.');
    const r = current || draft || { supplier: '', history: '', amount: 0, discount: 0, due: A.today, competence: A.today, method: 'Boleto', bank: '', category: 'Sem categoria', type: 'Única', document: '', taxId: '', email: '', notes: '' };
    const locked = current && Number(current.paidAmount) > 0;
    const body = `<form id="account-form" class="form-grid">${formNotice()}${input('supplier', 'Fornecedor *', r.supplier, 'text', 'required maxlength="140" autofocus')}${input('document', 'Nº do documento', r.document, 'text', 'maxlength="80"')}${input('history', 'Histórico / descrição *', r.history, 'text', 'required maxlength="240"')}${input('category', 'Categoria', r.category || 'Sem categoria', 'text', 'list="category-options" maxlength="120"')}<datalist id="category-options">${categories().map(c => `<option value="${E(c)}"></option>`).join('')}</datalist>${input('due', 'Vencimento *', r.due, 'date', 'required')}${input('competence', 'Competência *', r.competence, 'date', 'required')}${input('amount', 'Valor a pagar (líquido) *', moneyInput(r.amount), 'text', `required inputmode="decimal"${locked ? ' readonly' : ''}`)}${input('discount', 'Desconto já considerado (R$)', moneyInput(r.discount), 'text', `inputmode="decimal"${locked ? ' readonly' : ''}`)}<p class="muted small-text span-2">Informe o valor final do documento. O desconto é apenas discriminado e não será subtraído novamente.</p>${select('method', 'Forma de pagamento', Array.from(new Set([...methods, r.method].filter(Boolean))), r.method)}${bankInput('bank', 'Conta financeira', r.bank || '')}${select('type', 'Tipo de pagamento', types, types.includes(r.type) ? r.type : 'Única')}${input('taxId', 'CPF / CNPJ do fornecedor', r.taxId, 'text', 'maxlength="24"')}${input('email', 'E-mail do fornecedor', r.email, 'email', 'maxlength="160"')}<label class="field span-2"><span>Observações</span><textarea name="notes" rows="3" maxlength="1600">${E(r.notes)}</textarea></label>${locked ? '<div class="notice warning span-2">Esta conta já possui pagamentos. Os valores financeiros permanecem bloqueados.</div>' : ''}</form>`;
    const d = modal(current ? 'Editar conta' : 'Incluir conta', body, `${button('close-modal', 'Cancelar')}<button type="submit" form="account-form" class="btn btn-primary">${A.icon('save')}Salvar conta</button>`);
    const operation = A.uid();
    d.querySelector('form').addEventListener('submit', event => {
      event.preventDefault(); const form = event.currentTarget;
      try {
        const v = Object.fromEntries(new FormData(form));
        if (!v.supplier.trim() || !v.history.trim()) throw new Error('Preencha o fornecedor e o histórico.');
        if (!A.validDate(v.due) || !A.validDate(v.competence)) throw new Error('Informe datas válidas de vencimento e competência.');
        const record = { ...v, supplier: v.supplier.trim(), history: v.history.trim(), bank: v.bank.trim(), category: v.category.trim() || 'Sem categoria', amount: checkAmount(v.amount, 'Valor líquido'), discount: checkAmount(v.discount || '0', 'Desconto', false) };
        if (locked && (record.amount !== r.amount || record.discount !== r.discount)) throw new Error('Os valores de uma conta com pagamentos não podem ser alterados.');
        mutate(d, form, () => A.api('/contas-pagar/salvar', { ...(current ? { id: current.id, version: current.version } : {}), operation, record }), current ? 'Conta atualizada.' : 'Conta incluída.');
      } catch (error) { errorIn(form, error); }
    });
  };

  A.openDetails = function (id) {
    const r = A.find(String(id)); if (!r) return A.toast('Conta não encontrada. Atualize a lista.', 'warning');
    const body = `<div class="row between"><div><h3 style="margin:0 0 8px">${E(r.supplier)}</h3><span class="muted">${E(r.history)}</span></div>${statusTag(r)}</div><div class="detail-grid" style="margin-top:22px">${detail('Valor líquido do documento', A.money(r.amount))}${detail('Desconto já considerado', A.money(r.discount))}${detail('Valor pago', A.money(r.paidAmount))}${detail('Saldo pendente', A.money(r.balance))}${detail('Vencimento', A.date(r.due))}${detail('Competência', A.date(r.competence))}${detail('Nº documento', r.document)}${detail('Forma de pagamento', r.method)}${detail('Conta financeira', r.bank)}${detail('Tipo', r.type)}${detail('Categoria', r.category)}${detail('Origem', sourceName(r))}${detail('CPF / CNPJ', r.taxId)}${detail('E-mail', r.email)}${detail('Última data de pagamento', r.paidDate ? A.date(r.paidDate) : '—')}</div>${r.notes ? `<div class="notice" style="margin-top:18px"><strong>Observações recebidas / registradas</strong><p style="white-space:pre-wrap">${E(r.notes)}</p></div>` : ''}${sourceNotice(r)}${r.attachments?.length ? `<section class="origin-attachment-list"><strong>Documentos vinculados</strong>${r.attachments.map(file=>`<div class="origin-attachment"><span>${A.icon("file")}${E(file.name)}</span><a href="${E(localURL(file.url)||"#")}" target="_blank" rel="noopener" ${localURL(file.url)?"":'aria-disabled="true"'}>Visualizar</a></div>`).join("")}</section>` : ""}<div class="row between" style="margin-top:20px"><div><strong>Documentos e comprovantes</strong><p class="muted small-text">Consulte os documentos vinculados a este lançamento.</p></div>${button('attachments', 'Visualizar anexos', 'paperclip', r.id)}</div>`;
    let footer = button('close-modal', 'Fechar');
    if (permission('create')) footer += button('duplicate', 'Duplicar como manual', 'copy', id);
    if (manual(r) && permission('edit', r)) footer += button('edit', 'Editar conta', 'edit', id);
    if (permission('pay', r) && r.origin.type !== 'industrial') footer += button('pay', r.balance > 0 ? 'Registrar pagamento' : 'Anexar comprovante', 'check', id, 'btn-primary');
    if (r.origin.type === 'industrial') footer += sourceLink(r, 'Abrir Financeiro de produção');
    modal('Detalhes da conta', body, footer);
  };

  function paymentRequest(record, value, date, bank, operation, file) {
    if (record.origin.type === 'corporativa') { const body=new FormData();body.append('version',String(record.version));body.append('operation',operation);body.append('value',moneyInput(value));body.append('date',date);body.append('bank',bank);body.append('arquivo',file);return {path:'/contas-pagar/'+encodeURIComponent(record.id)+'/baixar-corporativa',body}; }
    if (record.origin.type === 'manual') return { path: '/contas-pagar/' + encodeURIComponent(record.id) + '/baixar', body: { version: record.version, operation, value: moneyInput(value), date, bank } };
    if (record.origin.type === 'os' && record.origin.os != null && record.origin.id != null) return { path: '/ordens/' + encodeURIComponent(record.origin.os) + '/pagamento', body: { id: record.origin.id, versao: record.version, chave: operation, valor: moneyInput(value), data: date, conta: bank } };
    if (record.origin.type === 'alimentacao' && record.origin.id != null) { const body = new FormData(); body.append('arquivo', file); body.append('data', date); body.append('conta', bank); body.append('valor', moneyInput(value)); return { path: '/titulos-alimentacao/' + encodeURIComponent(record.origin.id) + '/pagar', body }; }
    throw new Error('Registre este pagamento no módulo de origem.');
  }
  function paymentAllowed(record) { return permission('pay', record) && record.origin && ['manual', 'os', 'alimentacao', 'corporativa'].includes(record.origin.type); }
  A.openPayment = async function (ids) {
    const selected = (ids || []).map(id => A.find(String(id))).filter(Boolean);
    if (!selected.length) return A.toast('Selecione uma conta para registrar o pagamento.', 'warning');
    const blockedRows = selected.filter(r => !paymentAllowed(r));
    if (blockedRows.length) {
      const eligible = selected.filter(paymentAllowed);
      const d = modal('Revise as contas selecionadas', `<div class="notice warning">Algumas contas exigem acesso ou tratamento no módulo de origem. Nenhum pagamento foi registrado.</div><div class="stack" style="margin-top:16px">${blockedRows.map(r => `<div class="attachment-item"><div><strong>${E(r.supplier)}</strong><p class="muted small-text">${E(sourceName(r))} · ${E(A.status(r))}</p></div>${sourceLink(r)}</div>`).join('')}</div>`, `${button('close-modal', 'Fechar')}${eligible.length ? '<button class="btn btn-primary" type="button" id="eligible-payments">Continuar com ' + eligible.length + ' conta(s) permitida(s)</button>' : ''}`);
      if (eligible.length) d.querySelector('#eligible-payments').addEventListener('click', () => A.openPayment(eligible.map(r => r.id)));
      return;
    }
    let accounts; try { const response=await fetch("/colaborador/api/contas-bancarias/opcoes",{credentials:"same-origin",cache:"no-store"}); if(!response.ok)throw Error("Cadastro de contas indisponível."); accounts=await response.json(); if(!Array.isArray(accounts))throw Error("Cadastro indisponível."); } catch(error){return A.toast(error.message,"warning");}
    if(!accounts.length)return A.toast("Cadastre uma conta ativa em Financeiro → Gestão de Contas Bancárias.","warning");
    const operations = new Map(selected.map(r => [r.id, A.uid()]));
    const defaultBank = selected.every(r => r.bank === selected[0].bank) ? selected[0].bank || '' : '';
    const body = `<div class="notice">Registre um pagamento já realizado. Esta operação atualiza o financeiro e não executa transferência bancária.</div><form id="payment-form" class="stack" style="margin-top:18px">${formNotice()}<div class="form-grid">${input('date', 'Data efetiva do pagamento *', A.today, 'date', `required max="${E(A.today)}"`)}<label class="field"><span>Conta financeira utilizada *</span><select name="bank" required><option value="">Selecione a conta cadastrada</option>${accounts.map(a=>`<option value="${E(a.label)}" ${a.label===defaultBank?"selected":""}>${E(a.label)}</option>`).join("")}</select></label></div><div class="stack">${selected.map((r, i) => `<section class="notice" style="margin:0"><div class="row between"><div><strong>${E(r.supplier)}</strong><p class="small-text muted">${E(r.document || r.history)} · ${E(sourceName(r))}</p></div><span>Saldo: <strong>${E(A.money(r.balance))}</strong></span></div>${input('value-' + i, r.origin.type === 'alimentacao' && r.balance === 0 ? 'Valor já registrado (R$)' : 'Valor deste pagamento (R$)', moneyInput(r.balance > 0 ? r.balance : r.paidAmount || r.amount), 'text', `required inputmode="decimal"${r.origin.type === 'alimentacao' ? ' readonly' : ''}`)}${r.origin.type === 'alimentacao' ? `<label class="field" style="margin-top:12px"><span>Comprovante do pagamento (PDF, até 5 MB) *</span><input type="file" name="file-${i}" accept="application/pdf,.pdf" required></label><p class="small-text muted">${r.balance > 0 ? 'Este fechamento exige quitação integral do saldo e comprovante.' : 'O saldo já está quitado. O comprovante será vinculado ao fechamento.'}</p>` : r.origin.type === 'corporativa' ? `<label class="field" style="margin-top:12px"><span>Comprovante do pagamento (PDF, JPG, PNG ou WebP, até 5 MB) *</span><input type="file" name="file-${i}" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" required></label><p class="small-text muted">O valor pode ser parcial e não deve ultrapassar o saldo pendente.</p>` : '<p class="small-text muted">O valor pode ser parcial e não deve ultrapassar o saldo pendente.</p>'}</section>`).join('')}</div><label class="check-line"><input type="checkbox" name="confirm" required>Confirmo que os pagamentos informados foram efetivamente realizados.</label></form>`;
    const d = modal('Registrar pagamento', body, `${button('close-modal', 'Cancelar')}<button type="submit" form="payment-form" class="btn btn-primary">${A.icon('check-circle')}Confirmar registro</button>`, { size: selected.length > 1 ? 'wide' : '' });
    d.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); const form = event.currentTarget;
      if (d.dataset.busy === 'true' || d.dataset.completed === 'true') return;
      let requests;
      try {
        writable(); const values = new FormData(form), date = values.get('date'), bank = String(values.get('bank') || '').trim();
        if (!A.validDate(date) || date > A.today) throw new Error('Informe a data efetiva, sem usar uma data futura.');
        const registered = accounts.find(a=>a.label===bank);
        if (!registered) throw new Error('Selecione uma conta financeira cadastrada.');
        if (date<registered.dataInicial) throw new Error('A data do pagamento é anterior ao saldo inicial da conta selecionada.');
        requests = selected.map((r, index) => {
          if (!paymentAllowed(r)) throw new Error('A permissão de pagamento foi alterada. Atualize a lista.');
          const value = checkAmount(values.get('value-' + index), 'Valor do pagamento');
          if (r.balance > 0 && value > r.balance) throw new Error('O pagamento de ' + r.supplier + ' ultrapassa o saldo pendente.');
          let file = null;
          if (r.origin.type === 'alimentacao') {
            if (r.balance > 0 && value !== r.balance) throw new Error('O fechamento de alimentação exige o valor integral do saldo.');
            file = values.get('file-' + index);
            if (!(file instanceof File) || !file.size || !/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new Error('Anexe o comprovante em PDF para ' + r.supplier + '.');
            if (file.size > 5 * 1024 * 1024) throw new Error('Cada comprovante deve ter até 5 MB.');
          } else if(r.origin.type==='corporativa'){
            file=values.get('file-'+index);
            if(r.balance<=0)throw new Error('A conta já não possui saldo para pagamento.');
            if(!(file instanceof File)||!file.size||file.size>5*1024*1024||!/\.(pdf|jpe?g|png|webp)$/i.test(file.name))throw new Error('Anexe um comprovante PDF, JPG, PNG ou WebP de até 5 MB para '+r.supplier+'.');
          } else if (r.balance <= 0) throw new Error('A conta de ' + r.supplier + ' já não possui saldo para pagamento.');
          return { record: r, ...paymentRequest(r, value, date, bank, operations.get(r.id), file) };
        });
      } catch (error) { errorIn(form, error); return; }
      busy(d, true); const completed = []; let failure = null;
      for (const item of requests) {
        try { writable(); await A.api(item.path, item.body); completed.push(item); }
        catch (error) { failure = { item, error }; break; }
      }
      d.dataset.completed = 'true'; busy(d, false); closeModal(); await refreshed();
      if (!failure) { A.toast(completed.length + ' pagamento(s) registrado(s).'); return; }
      const uncertain = !failure.error.status || Number(failure.error.status) >= 500;
      const remaining = requests.length - completed.length - 1;
      modal('Resultado do registro de pagamentos', `<div class="notice ${completed.length ? 'warning' : 'danger'}"><strong>${completed.length} pagamento(s) confirmado(s) pelo servidor.</strong><p>${E(failure.item.record.supplier)}: ${E(failure.error.message)}</p>${uncertain ? '<p>O resultado desta última solicitação não pôde ser confirmado. Confira o saldo e os documentos antes de registrar novamente.</p>' : ''}<p>${remaining} conta(s) seguinte(s) não foram processadas. Nenhum reenvio automático foi realizado.</p></div>${completed.length ? `<ul>${completed.map(item => `<li>${E(item.record.supplier)}</li>`).join('')}</ul>` : ''}`, `${button('reload-data', 'Atualizar lista', 'refresh', null, 'btn-primary')}${button('close-modal', 'Fechar')}`);
    });
  };

  function openCategoryBulk() {
    const selected = selectedOrTell(); if (!selected.length) return;
    if (!permission('manage') || selected.some(r => !manual(r))) return blocked('Alteração de categorias indisponível', 'A alteração exige permissão administrativa e seleção apenas de lançamentos manuais. Ajuste a seleção para continuar.');
    const operation = A.uid();
    const d = modal('Alterar categorias', `<p>A categoria será aplicada às <strong>${selected.length} conta(s)</strong> selecionadas.</p><form id="category-form">${formNotice()}${input('category', 'Categoria *', selected[0].category || 'Sem categoria', 'text', 'list="category-options" required maxlength="120" autofocus')}<datalist id="category-options">${categories().map(c => `<option value="${E(c)}"></option>`).join('')}</datalist></form>`, `${button('close-modal', 'Cancelar')}<button type="submit" form="category-form" class="btn btn-primary">${A.icon('check')}Aplicar categoria</button>`, { size: 'small' });
    d.querySelector('form').addEventListener('submit', event => { event.preventDefault(); const form = event.currentTarget, category = String(new FormData(form).get('category') || '').trim(); if (!category) return errorIn(form, new Error('Informe a categoria.')); mutate(d, form, () => A.api('/contas-pagar/categorias', { items: selected.map(r => ({ id: r.id, version: r.version })), category, operation }), 'Categorias atualizadas.'); });
  }
  function openCategories() {
    const list = categories().filter(category => records().some(r => r.category === category));
    const body = `<p class="muted">As categorias abaixo estão vinculadas às contas carregadas. Uma nova categoria passa a existir quando é atribuída a um lançamento.</p>${list.length ? `<table class="mini-table"><thead><tr><th>Categoria</th><th>Contas</th><th>Saldo</th></tr></thead><tbody>${list.map(category => { const rows = records().filter(r => r.category === category); return `<tr><td>${E(category)}</td><td>${rows.length}</td><td>${E(A.money(rows.reduce((sum, r) => sum + r.balance, 0)))}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty-state">Não há categorias vinculadas às contas carregadas.</div>'}`;
    modal('Gerenciar categorias', body, `${button('close-modal', 'Fechar')}${permission('manage') ? button('batch-category', 'Alterar nas contas selecionadas', 'tag', null, 'btn-primary') : ''}`);
  }
  function reversePayment(id) {
    const r=A.find(String(id));if(!r?.canReversePayment)return blocked('Estorno indisponível','Confira a situação da conta.');
    const operation=A.uid();
    const d=modal('Estornar pagamento',`<form id="reverse-payment-form">${formNotice()}<p><strong>${E(r.supplier)}</strong> · ${E(A.money(r.paidAmount))}</p><p>O pagamento registrado será revertido no caixa e a conta voltará a ficar em aberto. Esta operação não movimenta dinheiro no banco. O comprovante anterior será preservado no histórico.</p>${input('date','Data do estorno',A.today,'date','required max="'+E(A.today)+'"')}<label class="field"><span>Justificativa obrigatória</span><textarea name="motivo" required maxlength="500" rows="3"></textarea></label><label class="check-line"><input name="confirmed" type="checkbox" required>Confirmo que houve devolução do pagamento ou que a baixa foi registrada indevidamente e que a situação bancária foi conferida.</label></form>`,`${button('close-modal','Cancelar')}<button type="submit" form="reverse-payment-form" class="btn btn-danger">Confirmar estorno</button>`,{size:'small'});
    d.querySelector('form').addEventListener('submit',event=>{event.preventDefault();const f=Object.fromEntries(new FormData(event.currentTarget));mutate(d,event.currentTarget,()=>A.api('/contas-pagar/'+encodeURIComponent(r.id)+'/estornar-pagamento',{version:r.version,operation,motivo:f.motivo,date:f.date,confirmed:f.confirmed==='on'}),'Pagamento estornado. Conta em aberto.');});
  }
  function deleteMealAccount(id){
    const r=A.find(String(id));if(!r?.canDeleteMeal)return blocked('Exclusão indisponível','Estorne primeiro o pagamento.');
    const operation=A.uid();
    const d=modal('Excluir conta de alimentação',`<form id="delete-meal-account-form">${formNotice()}<p><strong>${E(r.supplier)}</strong> · ${E(A.money(r.amount))}</p><p>O fechamento será estornado e arquivado, os pedidos voltarão a ficar disponíveis para correção e os documentos ficarão preservados. Não cancela a nota fiscal externamente.</p><label class="field"><span>Justificativa obrigatória</span><textarea name="motivo" required maxlength="500" rows="3"></textarea></label><label class="check-line"><input name="nota" type="checkbox" required>Confirmo que a nota fiscal foi regularizada com o fornecedor.</label></form>`,`${button('close-modal','Cancelar')}<button type="submit" form="delete-meal-account-form" class="btn btn-danger">Excluir conta</button>`,{size:'small'});
    d.querySelector('form').addEventListener('submit',event=>{event.preventDefault();const f=Object.fromEntries(new FormData(event.currentTarget));mutate(d,event.currentTarget,()=>A.api('/contas-pagar/'+encodeURIComponent(r.id)+'/excluir-alimentacao',{version:r.version,operation,motivo:f.motivo,notaRegularizada:f.nota==='on'}),'Conta e fechamento excluídos dos painéis.');});
  }
  function deleteRecords(ids) {
    const selected = ids.map(id => A.find(String(id))).filter(Boolean); if (!selected.length) return;
    if (selected.some(r => !manual(r) || !permission('delete', r) || Number(r.paidAmount) > 0)) return blocked('Exclusão indisponível', 'A exclusão exige perfil autorizado e contas manuais sem pagamentos. Lançamentos vinculados devem ser tratados na origem.');
    const operation = A.uid();
    const d = modal('Excluir contas', `<form id="delete-form">${formNotice()}<p>Confirme a exclusão das <strong>${selected.length} conta(s)</strong> abaixo.</p><ul>${selected.map(r => `<li>${E(r.supplier)} · ${E(r.document || r.history)} · ${E(A.money(r.amount))}</li>`).join('')}</ul><label class="check-line"><input type="checkbox" required>Conferi a seleção e confirmo a exclusão.</label></form>`, `${button('close-modal', 'Cancelar')}<button type="submit" form="delete-form" class="btn btn-danger">${A.icon('trash')}Excluir contas</button>`, { size: 'small' });
    d.querySelector('form').addEventListener('submit', event => { event.preventDefault(); mutate(d, event.currentTarget, () => A.api('/contas-pagar/excluir', { items: selected.map(r => ({ id: r.id, version: r.version })), operation }), 'Contas excluídas.'); });
  }
  function openDateRange() {
    const d = modal('Selecionar período', `<form id="range-form" class="form-grid">${formNotice()}${input('from', 'Data inicial', A.filters.from || '', 'date')}${input('to', 'Data final', A.filters.to || '', 'date')}<div class="toolbar span-2"><button type="button" class="btn btn-soft btn-sm" data-preset="month">Este mês</button><button type="button" class="btn btn-soft btn-sm" data-preset="next">Próximos 30 dias</button><button type="button" class="btn btn-soft btn-sm" data-preset="all">Todo o período</button></div></form>`, `${button('close-modal', 'Cancelar')}<button type="submit" form="range-form" class="btn btn-primary">Aplicar período</button>`, { size: 'small' });
    const form = d.querySelector('form');
    d.querySelectorAll('[data-preset]').forEach(btn => btn.addEventListener('click', () => {
      if (btn.dataset.preset === 'all') { form.elements.from.value = ''; form.elements.to.value = ''; }
      else if (btn.dataset.preset === 'month') { const [y, m] = A.today.split('-').map(Number); form.elements.from.value = `${y}-${String(m).padStart(2, '0')}-01`; form.elements.to.value = new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10); }
      else { form.elements.from.value = A.today; const date = new Date(A.today + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + 30); form.elements.to.value = date.toISOString().slice(0, 10); }
    }));
    form.addEventListener('submit', async event => { event.preventDefault(); const v = Object.fromEntries(new FormData(form)); if ((v.from && !A.validDate(v.from)) || (v.to && !A.validDate(v.to)) || (v.from && v.to && v.from > v.to)) return errorIn(form, new Error('Informe um período válido.')); A.filters.from = v.from; A.filters.to = v.to; A.syncPeriodInputs?.(); if (A.selected) A.selected.clear(); A.page = 1; closeModal(); if (typeof A.render === 'function') A.render(); else await refreshed(); });
  }
  function openRowMenu(id, anchor) {
    if (activeMenu && activeMenu.dataset.id === String(id)) return closeMenu();
    closeMenu(); const r = A.find(String(id)); if (!r) return;
    const items = [['view', 'Visualizar conta', 'eye'], ['attachments', 'Documentos e comprovantes', 'paperclip']];
    if (manual(r) && permission('edit', r)) items.push(['edit', 'Editar conta', 'edit']);
    if (permission('create')) items.push(['duplicate', 'Duplicar como manual', 'copy']);
    if (paymentAllowed(r)) items.push(['pay', r.balance > 0 ? 'Registrar pagamento' : 'Anexar comprovante', 'check']);
    if (r.canReversePayment) items.push(['reverse-payment','Estornar pagamento','refresh']);
    if (r.canDeleteMeal) items.push(['delete-meal-account','Excluir conta','trash']);
    if (manual(r) && permission('delete', r) && !r.paidAmount) items.push(['delete', 'Excluir conta', 'trash']);
    const menu = document.createElement('div'); menu.className = 'row-menu'; menu.dataset.id = id; menu.setAttribute('role', 'menu');
    menu.innerHTML = items.map(([action, label, icon]) => `<button type="button" role="menuitem" data-action="${action}" data-id="${E(id)}"${action === 'delete' ? ' class="text-danger"' : ''}>${A.icon(icon)}${E(label)}</button>`).join('') + (sourceURL(r) ? `<a role="menuitem" href="${E(sourceURL(r))}" target="_blank" rel="noopener" class="btn btn-ghost">${A.icon('link')}${E('Abrir ' + sourceName(r))}</a>` : '');
    document.getElementById('menu-root').appendChild(menu); activeMenu = menu;
    const rect = anchor.getBoundingClientRect(), height = menu.getBoundingClientRect().height;
    menu.style.position = 'fixed'; menu.style.left = Math.max(8, Math.min(rect.right - 260, innerWidth - 268)) + 'px'; menu.style.top = Math.max(8, Math.min(rect.bottom + 5, innerHeight - height - 8)) + 'px';
    menu.querySelector('button').focus();
    menu.addEventListener('keydown', event => { const options = Array.from(menu.querySelectorAll('button,a')), i = options.indexOf(document.activeElement); if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); options[(i + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus(); } if (event.key === 'Escape') { closeMenu(); anchor.focus(); } });
  }
  document.addEventListener('click', event => { if (activeMenu && !activeMenu.contains(event.target) && !event.target.closest('[data-action="row-menu"]')) closeMenu(); });
  document.addEventListener('scroll', closeMenu, true);

  function attachmentRecord(raw) { return { id: String(raw.id), name: raw.name || raw.nome || 'Documento', type: raw.type || raw.mime || '', size: raw.size || raw.tamanho || 0, url: localURL(raw.url), downloadURL: localURL(raw.urlDownload || raw.downloadURL || raw.url) }; }
  function attachmentHTML(file, record, canDelete) {
    return `<div class="attachment-item"><div class="row">${A.icon('file')}<div><strong>${E(file.name)}</strong>${file.size ? '<p class="muted small-text">' + Math.max(1, Math.round(file.size / 1024)) + ' KB</p>' : ''}</div></div><div class="row">${file.url ? button('preview-attachment', 'Visualizar', 'eye', record.id, 'btn-outline btn-sm', `data-file="${E(file.id)}"`) : '<span class="muted">Documento sem endereço válido</span>'}${file.downloadURL ? `<a class="btn btn-outline btn-sm" href="${E(file.downloadURL)}" target="_blank" rel="noopener">${A.icon('download')}Baixar</a>` : ''}${canDelete ? `<button class="icon-button text-danger" type="button" data-action="remove-attachment" data-id="${E(record.id)}" data-file="${E(file.id)}" title="Excluir anexo" aria-label="Excluir anexo ${E(file.name)}">${A.icon('trash')}</button>` : ''}</div></div>`;
  }
  async function openAttachments(id) {
    const r = A.find(String(id)); if (!r) return A.toast('Conta não encontrada.', 'warning');
    const d = modal('Documentos e comprovantes', `<p><strong>${E(r.supplier)}</strong></p><div id="attachment-content" class="stack"><div class="notice" role="status">Carregando documentos…</div></div>`, `${button('view', 'Voltar à conta', 'arrow-left', id)}${button('close-modal', 'Fechar')}`);
    const target = d.querySelector('#attachment-content');
    try {
      const data = manual(r) ? await A.api('/contas-pagar/' + encodeURIComponent(r.id) + '/anexos') : { anexos: r.attachments || [], podeAnexar: false, podeExcluir: false };
      if (!d.isConnected) return;
      const files = (data.anexos || data.attachments || []).map(attachmentRecord);
      const canUpload = manual(r) && permission('edit') && Boolean(data.podeAnexar);
      const canDelete = manual(r) && permission('edit') && Boolean(data.podeExcluir);
      attachmentContext = { id: r.id, files, canUpload, canDelete };
      target.innerHTML = `${sourceNotice(r)}${canUpload ? `<form id="upload-form" class="stack">${formNotice()}<label class="field"><span>Adicionar PDF, JPG, PNG ou WEBP (até 5 MB)</span><input type="file" name="arquivo" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" required></label><div><button class="btn btn-primary" type="submit">${A.icon('upload')}Enviar documento</button></div></form>` : manual(r) ? '<div class="notice">A inclusão e exclusão de anexos exigem permissão administrativa.</div>' : ''}<div class="attachment-list">${files.length ? files.map(file => attachmentHTML(file, r, canDelete)).join('') : '<div class="empty-state">Nenhum documento disponível para este lançamento.</div>'}</div>`;
      const form = target.querySelector('form');
      if (form) form.addEventListener('submit', async event => {
        event.preventDefault(); const file = form.elements.arquivo.files[0];
        if (!file || !file.size) return errorIn(form, new Error('Selecione o documento.'));
        if (file.size > 5 * 1024 * 1024) return errorIn(form, new Error('O arquivo deve ter até 5 MB.'));
        if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) return errorIn(form, new Error('Use PDF, JPG, PNG ou WEBP.'));
        if (files.length >= Number(data.limites && data.limites.porConta || 12)) return errorIn(form, new Error('O limite de anexos desta conta foi atingido.'));
        const body = new FormData(); body.append('arquivo', file);
        if (d.dataset.busy === 'true' || d.dataset.completed === 'true') return;
        try { writable(); busy(d, true); await A.api('/contas-pagar/' + encodeURIComponent(r.id) + '/anexos', body); busy(d, false); await refreshed('Documento anexado.'); if (d.isConnected) openAttachments(r.id); }
        catch (error) { busy(d, false); errorIn(form, error); if (!error.status || Number(error.status) >= 500) { d.dataset.completed = 'true'; form.querySelector('[type="submit"]').disabled = true; target.insertAdjacentHTML('beforeend', '<div class="notice warning">O envio pode ter sido recebido. ' + button('attachments', 'Consultar anexos', 'refresh', r.id) + ' antes de enviar novamente.</div>'); } }
      });
    } catch (error) { if (d.isConnected) target.innerHTML = `<div class="notice danger" role="alert">Não foi possível consultar os documentos: ${E(error.message)}</div>${button('attachments', 'Tentar consulta novamente', 'refresh', r.id)}${sourceNotice(r)}`; }
  }
  function previewAttachment(id, fileId) {
    if (!attachmentContext || attachmentContext.id !== String(id)) return openAttachments(id);
    const file = attachmentContext.files.find(f => f.id === String(fileId)); if (!file || !file.url) return A.toast('Documento indisponível. Atualize a lista de anexos.', 'warning');
    let body = '<div class="notice">Abra ou baixe o documento para visualizar este formato.</div>';
    if (/^image\/(jpeg|png|webp)$/.test(file.type)) body = `<img src="${E(file.url)}" alt="${E(file.name)}" style="display:block;max-width:100%;max-height:65vh;margin:auto;object-fit:contain">`;
    else if (file.type === 'application/pdf') body = `<iframe src="${E(file.url)}" title="${E(file.name)}" style="width:100%;height:65vh;border:0"></iframe><p class="small-text muted">Use “Abrir documento” se o navegador não exibir o PDF nesta janela.</p>`;
    modal(file.name, body, `${button('attachments', 'Voltar aos anexos', 'arrow-left', id)}<a class="btn btn-primary" href="${E(file.url)}" target="_blank" rel="noopener">${A.icon('eye')}Abrir documento</a>`, { size: 'wide' });
  }
  function removeAttachment(id, fileId) {
    const context = attachmentContext, r = A.find(String(id));
    if (!r || !context || context.id !== String(id) || !context.canDelete || !manual(r) || !permission('edit')) return blocked('Exclusão indisponível', 'Você não possui permissão para excluir este anexo.', r);
    const file = context.files.find(item => item.id === String(fileId)); if (!file) return;
    const d = modal('Excluir anexo', `<form id="delete-attachment-form">${formNotice()}<p>Confirma a exclusão de <strong>${E(file.name)}</strong>?</p><label class="check-line"><input type="checkbox" required>Conferi o arquivo e confirmo a exclusão.</label></form>`, `${button('attachments', 'Cancelar', null, id)}<button type="submit" form="delete-attachment-form" class="btn btn-danger">Excluir anexo</button>`, { size: 'small' });
    d.querySelector('form').addEventListener('submit', event => { event.preventDefault(); mutate(d, event.currentTarget, () => A.api('/contas-pagar/' + encodeURIComponent(id) + '/anexos/' + encodeURIComponent(fileId) + '/excluir', {}), 'Anexo excluído.'); });
  }

  function reportHead(title) { return `<h1>${E(title)}</h1><p>Relatório interno · Emitido em ${E(A.date(A.today))}</p>`; }
  function printRows(rows) {
    return `<table><thead><tr><th>Fornecedor</th><th>Documento / histórico</th><th>Vencimento</th><th>Origem</th><th>Valor líquido</th><th>Pago</th><th>Saldo</th><th>Situação</th></tr></thead><tbody>${rows.map(r => `<tr><td>${E(r.supplier)}</td><td>${E(r.document || r.history)}</td><td>${E(A.date(r.due))}</td><td>${E(sourceName(r))}</td><td>${E(A.money(r.amount))}</td><td>${E(A.money(r.paidAmount))}</td><td>${E(A.money(r.balance))}</td><td>${E(A.status(r))}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="4">Total · ${rows.length} conta(s)</td><td>${E(A.money(rows.reduce((sum, r) => sum + r.amount, 0)))}</td><td>${E(A.money(rows.reduce((sum, r) => sum + r.paidAmount, 0)))}</td><td>${E(A.money(rows.reduce((sum, r) => sum + r.balance, 0)))}</td><td></td></tr></tfoot></table>`;
  }
  function printHTML(html) { if (!closeModal()) return; closeMenu(); document.getElementById('print-area').innerHTML = html; setTimeout(() => window.print(), 80); }
  A.printReport = function (grouped) {
    const rows = A.selectedRecords().length ? A.selectedRecords() : A.getFiltered();
    if (!rows.length) return A.toast('Não há contas para imprimir nesta consulta.', 'warning');
    let html = reportHead(grouped ? 'Contas a pagar por fornecedor' : 'Contas a pagar');
    if (grouped) { const groups = new Map(); rows.forEach(r => { if (!groups.has(r.supplier)) groups.set(r.supplier, []); groups.get(r.supplier).push(r); }); for (const [supplier, items] of groups) html += `<section class="print-group"><h2>${E(supplier)}</h2>${printRows(items)}</section>`; }
    else html += printRows(rows);
    printHTML(html);
  };
  function paymentReportHTML(rows) {
    return reportHead('Relatório interno de pagamentos registrados') + '<p>Este relatório apresenta os registros do sistema e não substitui o comprovante bancário.</p>' + rows.map(r => `<section class="print-receipt"><h2>${E(r.supplier)}</h2><table><tbody><tr><th>Documento</th><td>${E(r.document || '—')}</td></tr><tr><th>Histórico</th><td>${E(r.history)}</td></tr><tr><th>Origem</th><td>${E(sourceName(r))}${r.origin.id != null ? ' · #' + E(r.origin.id) : ''}</td></tr><tr><th>Vencimento</th><td>${E(A.date(r.due))}</td></tr><tr><th>Data registrada</th><td>${E(A.date(r.paidDate))}</td></tr><tr><th>Valor pago</th><td>${E(A.money(r.paidAmount))}</td></tr><tr><th>Conta financeira</th><td>${E(r.bank || '—')}</td></tr><tr><th>Saldo</th><td>${E(A.money(r.balance))}</td></tr></tbody></table></section>`).join('');
  }
  function openPaymentReports(allPayments = false) {
    const selected = allPayments ? [] : A.selectedRecords(), paid = (selected.length ? selected : records()).filter(r => r.paid && r.balance === 0 && r.paidAmount > 0);
    if (!paid.length) return modal('Relatório de pagamentos', '<div class="empty-state">Não há contas integralmente pagas nesta seleção.</div><p class="muted">Consulte os pagamentos registrados ou selecione contas quitadas na tabela.</p>', `${button('close-modal', 'Fechar')}${button('manage-payments', 'Gerenciar pagamentos', 'card')}`, { size: 'small' });
    const d = modal('Relatório de pagamentos', `<div class="notice">Relatório interno de pagamentos registrados. Para comprovar uma transação bancária, consulte o documento anexado à conta.</div><div class="stack" style="margin-top:16px">${paid.map(r => `<label class="check-line"><input type="checkbox" name="report-id" value="${E(r.id)}" checked><span>${E(r.supplier)} · ${E(r.document)} · <strong>${E(A.money(r.paidAmount))}</strong></span></label>`).join('')}</div>`, `${button('close-modal', 'Cancelar')}<button type="button" class="btn btn-primary" id="print-payment-reports">${A.icon('printer')}Imprimir / salvar PDF</button>`);
    d.querySelector('#print-payment-reports').addEventListener('click', () => { const rows = Array.from(d.querySelectorAll('[name="report-id"]:checked')).map(item => A.find(item.value)).filter(r => r && r.paid && r.balance === 0); if (!rows.length) return A.toast('Selecione pelo menos uma conta paga.', 'warning'); printHTML(paymentReportHTML(rows)); });
  }
  function openPayments() {
    const rows = records().filter(r => Number(r.paidAmount) > 0).sort((a, b) => String(b.paidDate).localeCompare(String(a.paidDate)));
    modal('Gerenciar pagamentos', `<div class="payment-summary"><span>${rows.length} conta(s) com pagamentos registrados</span><strong class="amount-big">${E(A.money(rows.reduce((sum, r) => sum + r.paidAmount, 0)))}</strong></div>${rows.length ? `<table class="mini-table"><thead><tr><th>Fornecedor</th><th>Data</th><th>Pago</th><th>Saldo</th><th>Ações</th></tr></thead><tbody>${rows.map(r => `<tr><td>${E(r.supplier)}</td><td>${E(A.date(r.paidDate))}</td><td>${E(A.money(r.paidAmount))}</td><td>${E(A.money(r.balance))}</td><td><div class="row">${button('view', 'Detalhes', 'eye', r.id, 'btn-outline btn-sm')}${button('attachments', 'Comprovantes', 'paperclip', r.id, 'btn-outline btn-sm')}</div></td></tr>`).join('')}</tbody></table>` : '<div class="empty-state">Nenhum pagamento encontrado nas contas carregadas.</div>'}`, `${button('close-modal', 'Fechar')}${button('history-receipts', 'Relatório de pagamentos', 'receipt')}`, { size: 'wide', subtitle: 'Contas quitadas e pagamentos parciais registrados no sistema.' });
  }

  function safeCSV(value) { let text = String(value == null ? '' : value); if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; }
  function csvExport(rows) {
    const header = ['Fornecedor', 'Histórico', 'Forma de pagamento', 'Conta financeira', 'Categoria', 'Vencimento', 'Competência', 'Desconto já considerado', 'Valor líquido', 'Valor pago', 'Saldo', 'Situação', 'Nº documento', 'Tipo de pagamento', 'CPF/CNPJ', 'E-mail', 'Data de pagamento', 'Origem'];
    const data = rows.map(r => [r.supplier, r.history, r.method, r.bank, r.category, A.date(r.due), A.date(r.competence), moneyInput(r.discount), moneyInput(r.amount), moneyInput(r.paidAmount), moneyInput(r.balance), A.status(r), r.document, r.type, r.taxId, r.email, r.paidDate ? A.date(r.paidDate) : '', sourceName(r)]);
    return '\uFEFF' + [header, ...data].map(row => row.map(safeCSV).join(';')).join('\r\n');
  }
  function openExport() {
    const rows = A.getFiltered();
    const d = modal('Exportar consulta', `<p>O CSV conterá <strong>${rows.length} conta(s)</strong> da consulta atual, com valores em reais, origem, pagamentos e saldo.</p><div class="notice">O arquivo pode ser aberto no Excel ou em outro aplicativo de planilhas.</div>`, `${button('close-modal', 'Cancelar')}<button class="btn btn-primary" type="button" id="export-csv">${A.icon('download')}Baixar CSV</button>`, { size: 'small' });
    d.querySelector('#export-csv').addEventListener('click', () => { A.download('Contas-a-Pagar-' + A.today + '.csv', csvExport(rows), 'text/csv;charset=utf-8'); closeModal(); });
  }
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, ''); const first = text.split(/\r?\n/)[0] || '', delimiter = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], value = '', quoted = false;
    for (let i = 0; i < text.length; i++) { const char = text[i]; if (char === '"') { if (quoted && text[i + 1] === '"') { value += '"'; i++; } else if (!value || quoted) quoted = !quoted; else value += char; } else if (char === delimiter && !quoted) { row.push(value); value = ''; } else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[i + 1] === '\n') i++; row.push(value); if (row.some(v => v.trim())) rows.push(row); row = []; value = ''; } else value += char; }
    if (quoted) throw new Error('O CSV contém aspas sem fechamento.'); row.push(value); if (row.some(v => v.trim())) rows.push(row);
    if (rows.length < 2) throw new Error('O CSV precisa conter um cabeçalho e pelo menos uma conta.'); return rows;
  }
  function fromDate(value) { value = String(value || '').trim(); const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return match ? `${match[3]}-${match[2]}-${match[1]}` : value; }
  function csvRecords(text) {
    const [header, ...rows] = parseCSV(text), keys = header.map(value => normalize(value).replace(/[^a-z0-9]/g, ''));
    const pick = (row, names) => { const i = keys.findIndex(key => names.includes(key)); return i < 0 ? '' : String(row[i] || '').trim(); };
    if (!keys.includes('fornecedor') || !keys.includes('vencimento') || !keys.some(k => ['valor', 'valorliquido', 'valorapagar'].includes(k))) throw new Error('Informe as colunas Fornecedor, Vencimento e Valor líquido (ou Valor).');
    if (rows.length > 500) throw new Error('Importe no máximo 500 contas por arquivo. Divida a planilha em arquivos menores.');
    return rows.map((row, index) => {
      try {
        const status = normalize(pick(row, ['situacao', 'status']));
        if (status && !['aberto', 'em aberto', 'aberta', 'em atraso', 'atrasada', 'a vencer', 'open'].includes(status)) throw new Error('A importação aceita somente contas novas em aberto.');
        const paid = pick(row, ['valorpago', 'paidamount']), paidDate = pick(row, ['datadepagamento', 'dataliquidacao']);
        if ((paid && checkAmount(paid, 'Valor pago', false) !== 0) || paidDate) throw new Error('Não importe contas com pagamentos ou baixa já registrados.');
        const due = fromDate(pick(row, ['vencimento', 'datavencimento'])), competence = fromDate(pick(row, ['competencia', 'dataemissao'])) || due;
        const methodRaw = pick(row, ['formadepagamento', 'formapagamento', 'metodo']) || 'Boleto';
        const method = methods.find(item => normalize(item) === normalize(methodRaw)); if (!method) throw new Error('Forma de pagamento inválida.');
        const typeRaw = pick(row, ['tipodepagamento', 'tipo']) || 'Única', type = types.find(item => normalize(item) === normalize(typeRaw)); if (!type) throw new Error('Tipo de pagamento inválido.');
        const record = { supplier: pick(row, ['fornecedor']), history: pick(row, ['historico', 'descricao']) || 'Importação de contas a pagar', method, bank: pick(row, ['contafinanceira', 'banco']), category: pick(row, ['categoria']) || 'Sem categoria', due, competence, amount: checkAmount(pick(row, ['valorliquido', 'valorapagar', 'valor']), 'Valor líquido'), discount: checkAmount(pick(row, ['descontojaconsiderado', 'descontos', 'desconto']) || '0', 'Desconto', false), type, document: pick(row, ['ndocumento', 'nodocumento', 'numerodocumento', 'documento']), taxId: pick(row, ['cpfcnpj', 'cnpjcpf']), email: pick(row, ['email']), notes: pick(row, ['observacoes', 'notas']) };
        if (!record.supplier || record.supplier.length > 140) throw new Error('Informe um fornecedor com até 140 caracteres.');
        if (!A.validDate(due) || !A.validDate(competence)) throw new Error('Vencimento ou competência inválidos.');
        return record;
      } catch (error) { throw new Error('Linha ' + (index + 2) + ': ' + error.message); }
    });
  }
  function recordKey(record) { return [normalize(record.supplier), normalize(record.document || record.history), record.due, record.amount].join('|'); }
  function queueHTML(jobs) {
    const labels = { pending: 'Aguardando', running: 'Enviando…', success: 'Criada', error: 'Não concluída' };
    return `<table class="mini-table"><thead><tr><th>Fornecedor</th><th>Vencimento</th><th>Valor líquido</th><th>Resultado</th></tr></thead><tbody>${jobs.map(job => `<tr><td>${E(job.record.supplier)}</td><td>${E(A.date(job.record.due))}</td><td>${E(A.money(job.record.amount))}</td><td><strong>${E(labels[job.status])}</strong>${job.error ? '<p class="small-text text-danger">' + E(job.error) + '</p>' : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  function openCreateQueue(title, proposed) {
    if (!permission('create')) return blocked('Inclusão indisponível', 'Seu perfil não possui permissão para criar contas.');
    const jobs = proposed.map(record => ({ record, operation: A.uid(), status: 'pending', error: '' }));
    const d = modal(title, `<div class="notice">Confira os lançamentos antes de salvar. Cada conta será criada no financeiro com um identificador próprio de operação.</div><div id="queue-summary" class="notice" style="margin-top:12px"><strong>${jobs.length} conta(s)</strong> · ${E(A.money(jobs.reduce((sum, job) => sum + job.record.amount, 0)))}</div><div id="queue-content" style="max-height:50vh;overflow:auto">${queueHTML(jobs)}</div><label class="check-line" style="margin-top:16px"><input id="queue-confirm" type="checkbox">Conferi os dados e autorizo a criação destas contas.</label>`, `${button('close-modal', 'Cancelar')}<button type="button" class="btn btn-outline" id="queue-report" hidden>${A.icon('download')}Baixar resultado</button><button class="btn btn-primary" type="button" id="queue-start" disabled>${A.icon('save')}Salvar contas</button>`, { size: 'wide' });
    const start = d.querySelector('#queue-start'), confirm = d.querySelector('#queue-confirm'), report = d.querySelector('#queue-report'), content = d.querySelector('#queue-content'), summary = d.querySelector('#queue-summary');
    confirm.addEventListener('change', () => start.disabled = !confirm.checked);
    report.addEventListener('click', () => { const data = [['Fornecedor', 'Documento', 'Vencimento', 'Valor líquido', 'Resultado', 'Detalhes'], ...jobs.map(job => [job.record.supplier, job.record.document, A.date(job.record.due), moneyInput(job.record.amount), job.status === 'success' ? 'Criada' : 'Não confirmada', job.error])]; A.download('Resultado-criacao-contas-' + A.today + '.csv', '\uFEFF' + data.map(row => row.map(safeCSV).join(';')).join('\r\n'), 'text/csv;charset=utf-8'); });
    start.addEventListener('click', async () => {
      if (d.dataset.busy === 'true' || !confirm.checked) return;
      try { writable(); } catch (error) { summary.textContent = error.message; return; }
      busy(d, true); let failure = null;
      for (const job of jobs.filter(item => item.status !== 'success')) {
        job.status = 'running'; job.error = ''; content.innerHTML = queueHTML(jobs);
        try { writable(); await A.api('/contas-pagar/salvar', { operation: job.operation, record: job.record }); job.status = 'success'; }
        catch (error) { job.status = 'error'; job.error = error.message; failure = error; break; }
        content.innerHTML = queueHTML(jobs);
      }
      content.innerHTML = queueHTML(jobs); busy(d, false); report.hidden = false;
      const successful = jobs.filter(job => job.status === 'success').length, refreshedOK = await refreshed();
      summary.className = 'notice ' + (failure ? 'warning' : 'success');
      summary.textContent = failure ? successful + ' conta(s) criada(s). As demais não foram confirmadas. ' + failure.message + ' Os identificadores dos itens serão mantidos se você retomar nesta janela.' : successful + ' conta(s) criada(s) com sucesso.';
      confirm.disabled = true; start.textContent = failure ? 'Retomar contas pendentes' : 'Concluído'; start.disabled = !failure || !refreshedOK;
      if (failure && (!failure.status || Number(failure.status) >= 500)) summary.textContent += ' A última solicitação pode ter sido recebida; a retomada usa o mesmo identificador para evitar duplicação.';
    });
  }
  A.openImport = function () {
    if (!permission('create')) return blocked('Importação indisponível', 'Seu perfil não possui permissão para incluir contas.');
    let preview = null, generation = 0;
    const d = modal('Importação de registros financeiros', `<div class="notice">Importe somente novos lançamentos manuais em aberto. O valor informado deve ser o líquido a pagar; o desconto já considerado não será subtraído novamente.</div><form class="stack" style="margin-top:16px"><label class="field"><span>Arquivo CSV (até 5 MB, 500 contas)</span><input type="file" id="import-file" accept=".csv,text/csv" required></label><div id="import-preview" aria-live="polite"></div></form>`, `${button('close-modal', 'Cancelar')}<button type="button" class="btn btn-outline" id="csv-template">${A.icon('download')}Baixar modelo CSV</button><button type="button" class="btn btn-primary" id="review-import" disabled>Revisar e confirmar</button>`, { size: 'wide' });
    const target = d.querySelector('#import-preview'), review = d.querySelector('#review-import');
    d.querySelector('#csv-template').addEventListener('click', () => { const header = ['Fornecedor', 'Histórico', 'Valor líquido', 'Desconto já considerado', 'Vencimento', 'Competência', 'Forma de pagamento', 'Conta financeira', 'Categoria', 'Nº documento', 'Tipo de pagamento']; A.download('Modelo-importacao-contas.csv', '\uFEFF' + header.map(safeCSV).join(';') + '\r\n', 'text/csv;charset=utf-8'); });
    d.querySelector('#import-file').addEventListener('change', async event => {
      const run = ++generation; preview = null; review.disabled = true; target.innerHTML = ''; const file = event.currentTarget.files[0]; if (!file) return;
      try {
        if (!/\.csv$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw new Error('Selecione um arquivo CSV de até 5 MB.');
        const text = await file.text(); if (!d.isConnected || run !== generation) return;
        const parsed = csvRecords(text), seen = new Set(records().map(recordKey)); let duplicates = 0;
        preview = parsed.filter(record => { const key = recordKey(record); if (seen.has(key)) { duplicates++; return false; } seen.add(key); return true; });
        target.innerHTML = `<div class="notice ${preview.length ? 'success' : 'warning'}">${preview.length} conta(s) nova(s) validada(s). ${duplicates} registro(s) repetido(s) desconsiderado(s).</div>${preview.length ? `<table class="mini-table" style="margin-top:14px"><thead><tr><th>Fornecedor</th><th>Documento</th><th>Vencimento</th><th>Valor líquido</th></tr></thead><tbody>${preview.slice(0, 10).map(r => `<tr><td>${E(r.supplier)}</td><td>${E(r.document)}</td><td>${E(A.date(r.due))}</td><td>${E(A.money(r.amount))}</td></tr>`).join('')}</tbody></table><p class="small-text muted">A próxima janela mostra todas as contas antes do envio.</p>` : ''}`; review.disabled = !preview.length;
      } catch (error) { target.innerHTML = `<div class="notice danger">${E(error.message)}</div>`; }
    });
    review.addEventListener('click', () => { if (preview && preview.length) openCreateQueue('Confirmar importação de contas', preview); });
  };
  function nextMonth(iso, offset) { const [year, month, day] = iso.split('-').map(Number); const date = new Date(Date.UTC(year, month - 1 + offset, 1, 12)); const max = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(); date.setUTCDate(Math.min(day, max)); return date.toISOString().slice(0, 10); }
  function openRecurring() {
    const rows = records().filter(r => normalize(r.type) === 'recorrente').sort((a, b) => a.due.localeCompare(b.due));
    modal('Gerenciar contas recorrentes', `<div class="notice">Veja os lançamentos recorrentes já existentes. “Criar série mensal” cadastra as parcelas futuras após a sua conferência.</div>${rows.length ? `<table class="mini-table" style="margin-top:18px"><thead><tr><th>Fornecedor / histórico</th><th>Vencimento</th><th>Valor líquido</th><th>Situação</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><strong>${E(r.supplier)}</strong><br><span class="muted small-text">${E(r.history)}</span></td><td>${E(A.date(r.due))}</td><td>${E(A.money(r.amount))}</td><td>${E(A.status(r))}</td><td>${button('view', 'Visualizar', 'eye', r.id, 'btn-outline btn-sm')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty-state">Não há contas recorrentes entre os lançamentos carregados.</div>'}`, `${button('close-modal', 'Fechar')}${permission('create') ? button('new-recurring', 'Criar série mensal', 'plus', null, 'btn-primary') : ''}`, { size: 'wide' });
  }
  function newRecurring() {
    if (!permission('create')) return blocked('Inclusão indisponível', 'Seu perfil não possui permissão para criar contas.');
    const d = modal('Criar série mensal', `<form id="recurring-form" class="form-grid">${formNotice()}${input('supplier', 'Fornecedor *', '', 'text', 'required maxlength="140" autofocus')}${input('history', 'Histórico / descrição *', '', 'text', 'required maxlength="220"')}${input('amount', 'Valor líquido por conta (R$) *', '', 'text', 'required inputmode="decimal"')}${input('discount', 'Desconto já considerado por conta (R$)', '0,00', 'text', 'inputmode="decimal"')}${input('due', 'Primeiro vencimento *', A.today, 'date', 'required')}${input('months', 'Quantidade de meses *', 3, 'number', 'required min="1" max="24" step="1"')}${select('method', 'Forma de pagamento', methods, 'Boleto')}${bankInput('bank', 'Conta financeira', '')}${input('category', 'Categoria', 'Sem categoria', 'text', 'list="category-options" maxlength="120"')}<datalist id="category-options">${categories().map(c => `<option value="${E(c)}"></option>`).join('')}</datalist>${input('document', 'Prefixo do documento (opcional)', '', 'text', 'maxlength="65"')}<p class="small-text muted span-2">Cada parcela será criada como um lançamento manual recorrente. Nos meses sem o dia escolhido, será usado o último dia do mês.</p></form>`, `${button('manage-recurring', 'Cancelar')}<button type="submit" form="recurring-form" class="btn btn-primary">Revisar parcelas</button>`);
    d.querySelector('form').addEventListener('submit', event => {
      event.preventDefault(); const form = event.currentTarget;
      try {
        const v = Object.fromEntries(new FormData(form)), count = Number(v.months), amount = checkAmount(v.amount, 'Valor líquido'), discount = checkAmount(v.discount || '0', 'Desconto', false);
        if (!v.supplier.trim() || !v.history.trim() || !A.validDate(v.due)) throw new Error('Preencha fornecedor, histórico e primeiro vencimento.');
        if (!Number.isInteger(count) || count < 1 || count > 24) throw new Error('Informe de 1 a 24 meses.');
        const proposed = Array.from({ length: count }, (_, index) => { const due = nextMonth(v.due, index); if (!A.validDate(due)) throw new Error('O período informado não é válido.'); return { supplier: v.supplier.trim(), history: v.history.trim() + ' · ' + (index + 1) + '/' + count, amount, discount, due, competence: due, method: v.method, bank: v.bank.trim(), category: v.category.trim() || 'Sem categoria', document: v.document.trim() ? v.document.trim() + '-' + String(index + 1).padStart(2, '0') : '', type: 'Recorrente', taxId: '', email: '', notes: '' }; });
        openCreateQueue('Conferir série mensal', proposed);
      } catch (error) { errorIn(form, error); }
    });
  }
  function openHelp() {
    modal('Como usar Contas a pagar', `<div class="stack"><div><h3>Consultar e organizar</h3><p>Use os filtros, a busca e a ordenação das colunas. Selecione as contas para ações em lote, impressão e alteração de categoria quando o seu acesso permitir.</p></div><div><h3>Registrar pagamentos</h3><p>Registre somente pagamentos já realizados. Lançamentos manuais e de ordens de serviço aceitam baixa conforme o saldo; fechamentos de alimentação exigem o comprovante em PDF e a quitação integral. Contas industriais mantêm o fluxo de Financeiro de produção.</p></div><div><h3>Origem e permissões</h3><p>O olhinho mostra a origem e os documentos. Os três pontos oferecem as ações autorizadas para cada conta. A edição, exclusão e gestão de anexos respeitam as permissões do portal.</p></div><div><h3>Importação e relatórios</h3><p>O CSV de importação aceita somente novas contas em aberto e exige uma prévia antes de salvar. A exportação reflete a consulta atual. O relatório de pagamentos é interno e não substitui comprovantes bancários.</p></div></div>`, `${button('close-modal', 'Fechar')}${button('reload-data', 'Atualizar dados', 'refresh', null, 'btn-primary')}`);
  }

  Object.assign(A.actions, {
    'close-modal': closeModal,
    include: () => A.openEditor(),
    view: ({ id }) => A.openDetails(id),
    edit: ({ id }) => A.openEditor(id),
    duplicate: ({ id }) => { const r = A.find(String(id)); if (r) A.openEditor(null, { supplier: r.supplier, history: r.history, amount: r.amount, discount: r.discount, due: A.today, competence: A.today, method: r.method, bank: r.bank, category: r.category, type: 'Única', document: '', taxId: r.taxId, email: r.email, notes: r.notes }); },
    pay: ({ id }) => A.openPayment([id]),
    'batch-pay': () => { const rows = selectedOrTell(); if (rows.length) A.openPayment(rows.map(r => r.id)); },
    'batch-category': openCategoryBulk,
    'reverse-payment': ({id}) => reversePayment(id),
    'delete-meal-account': ({id}) => deleteMealAccount(id),
    delete: ({ id }) => deleteRecords([id]),
    'batch-delete': () => { const rows = selectedOrTell(); if (rows.length) deleteRecords(rows.map(r => r.id)); },
    'date-range': openDateRange,
    'row-menu': ({ id, element }) => openRowMenu(id, element),
    attachments: ({ id }) => openAttachments(id),
    'preview-attachment': ({ id, element }) => previewAttachment(id, element.dataset.file),
    'remove-attachment': ({ id, element }) => removeAttachment(id, element.dataset.file),
    'print-list': () => A.printReport(false),
    'print-grouped': () => A.printReport(true),
    receipts: () => openPaymentReports(false),
    'history-receipts': () => openPaymentReports(true),
    'manage-payments': openPayments,
    'manage-categories': openCategories,
    'manage-recurring': openRecurring,
    'new-recurring': newRecurring,
    import: () => A.openImport(),
    export: openExport,
    help: openHelp,
    'reload-data': async () => { if (!closeModal()) return; await refreshed('Lista atualizada.'); }
  });
})();
