(function () {
  'use strict';

  const API = '/colaborador/api/oficina';
  const $ = id => document.getElementById(id);
  const normalizeText = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const defaults = () => ({ search: '', status: 'open', category: 'all', type: 'all', method: 'all', value: '', document: '', account: 'all', origin: 'all', from: '', to: '' });
  const formatMoney = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const formatAmount = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const inputs = { search: 'search', 'filter-status': 'status', 'filter-category': 'category', 'filter-type': 'type', 'filter-method': 'method', 'filter-value': 'value', 'filter-document': 'document', 'filter-origin': 'origin', 'filter-from': 'from', 'filter-to': 'to', 'account-filter': 'account' };
  const noPermissions = () => ({ create: false, edit: false, pay: false, delete: false, manage: false });
  let refreshPromise;
  let searchTimer;
  let lastRefresh = '';
  let layoutFrame;

  const App = window.App = {
    actions: {}, state: { records: [], categories: [], settings: {} },
    permissions: noPermissions(), selected: new Set(), filters: defaults(),
    page: 1, pageSize: 10, sort: { key: null, dir: 1 },
    compact: false, filtersCollapsed: false, loading: true, stale: true,
    today: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
    constants: { METHODS: ['Boleto', 'Pix', 'Cartão', 'Transferência', 'Dinheiro'], TYPES: ['Única', 'Parcelada', 'Recorrente'], BANKS: [] }
  };

  App.esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  App.icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + String(name || 'info').replace(/[^a-z0-9-]/g, '') + '"></use></svg>';
  App.money = cents => formatMoney.format(Number.isSafeInteger(cents) ? cents / 100 : 0);
  App.amount = cents => formatAmount.format(Number.isSafeInteger(cents) ? cents / 100 : 0);
  App.date = iso => /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? String(iso).split('-').reverse().join('/') : '—';
  App.uid = () => crypto.randomUUID();
  App.normalizeText = normalizeText;
  App.net = record => Number.isSafeInteger(record.balance) ? record.balance : 0;
  App.find = id => App.state.records.find(record => record.id === String(id));
  App.selectedRecords = () => App.state.records.filter(record => App.selected.has(record.id));
  App.status = record => record.status === 'canceled' ? 'Cancelada' : record.status === 'paid' ? 'Paga' : record.status === 'partial' ? 'Parcial' : record.due && record.due < App.today ? 'Atrasada' : 'Em aberto';
  App.validDate = function (value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return y >= 1900 && y <= 2200 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  };
  App.parseMoney = function (value) {
    if (typeof value === 'number') return Number.isFinite(value) && Number.isSafeInteger(Math.round(value * 100)) ? Math.round(value * 100) : NaN;
    let raw = String(value ?? '').trim().replace(/R\$/gi, '').replace(/[\s\u00a0]/g, '');
    if (!raw || !/^-?[\d.,]+$/.test(raw)) return NaN;
    const negative = raw.startsWith('-');
    if (negative) raw = raw.slice(1);
    if (raw.includes(',')) {
      if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(raw)) return NaN;
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) raw = raw.replace(/\./g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) return NaN;
    const [integer, fraction = ''] = raw.split('.');
    const cents = Number(integer) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(cents) && cents <= 999999999999 ? cents * (negative ? -1 : 1) : NaN;
  };
  App.ensureWritable = function () {
    if (App.loading || App.stale) throw Error('Atualize as contas antes de fazer alterações. A consulta precisa estar sincronizada.');
  };
  App.api = async function (path, body) {
    if (!path.startsWith('/') || path.startsWith('//')) throw Error('Endereço inválido.');
    const writing = body !== undefined && body !== null;
    if (writing) App.ensureWritable();
    const form = writing && body instanceof FormData;
    let response;
    try {
      response = await fetch(API + path, {
        method: writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: { 'X-Portal': '1', ...(writing && !form ? { 'Content-Type': 'application/json' } : {}) },
        body: writing ? form ? body : JSON.stringify(body) : undefined
      });
    } catch (_) {
      const error = Error(writing ? 'A conexão foi interrompida. Atualize a lista para conferir se a operação foi registrada antes de tentar novamente.' : 'Não foi possível conectar ao financeiro. Verifique sua conexão e tente novamente.');
      error.status = 0;
      error.uncertain = writing;
      if (writing) { App.stale = true; App.render(); }
      throw error;
    }
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json().catch(() => null) : null;
    if (!response.ok || !data) {
      const error = Error(data?.erro || (response.status === 401 || response.redirected ? 'Sua sessão expirou. Entre novamente no portal.' : response.status === 403 ? 'Você não tem permissão para esta ação.' : response.status === 409 ? 'Esta conta foi alterada por outra pessoa. Atualize a consulta e confira os dados.' : 'O financeiro não retornou uma resposta válida (' + response.status + ').'));
      error.status = response.status;
      error.uncertain = writing && (response.status >= 500 || !data);
      if (writing && (error.uncertain || response.status === 409)) { App.stale = true; App.render(); }
      throw error;
    }
    return data;
  };
  App.toast = function (message, type = 'success') {
    const container = $('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const state = ['success', 'warning', 'danger', 'error', 'info'].includes(type) ? type : 'info';
    toast.className = 'toast ' + state;
    toast.setAttribute('role', ['error', 'danger'].includes(state) ? 'alert' : 'status');
    toast.innerHTML = App.icon(['error', 'danger', 'warning'].includes(state) ? 'alert-circle' : 'check-circle') + '<span></span><button class="icon-button" type="button" aria-label="Fechar aviso">' + App.icon('x') + '</button>';
    toast.querySelector('span').textContent = String(message);
    toast.querySelector('button').addEventListener('click', () => toast.remove());
    container.appendChild(toast);
    setTimeout(() => toast.remove(), ['warning', 'error'].includes(state) ? 10000 : 6000);
  };
  App.download = function (filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = String(filename || 'arquivo').replace(/[\\/<>:"|?*]/g, '-');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  App.getFiltered = function () {
    const f = App.filters, query = normalizeText(f.search), number = normalizeText(f.document);
    const exact = f.value === '' ? NaN : App.parseMoney(f.value);
    const records = App.state.records.filter(r => {
      const pending = r.status !== 'paid' && r.status !== 'canceled';
      if (f.status === 'open' && !pending) return false;
      if (f.status === 'overdue' && (!pending || !r.due || r.due >= App.today)) return false;
      if (f.status === 'upcoming' && (!pending || !r.due || r.due < App.today)) return false;
      if (f.status === 'paid' && r.status !== 'paid') return false;
      if (f.status === 'partial' && r.status !== 'partial') return false;
      if (f.status === 'canceled' && r.status !== 'canceled') return false;
      if (f.category !== 'all' && r.category !== f.category) return false;
      if (f.type !== 'all' && r.type !== f.type) return false;
      if (f.method !== 'all' && r.method !== f.method) return false;
      if (f.account !== 'all' && r.bank !== f.account) return false;
      if (f.origin !== 'all' && r.origin?.type !== f.origin) return false;
      // Para títulos pagos, período significa a data efetiva de liquidação;
      // para títulos pendentes, continua sendo a data de vencimento.
      const filterDate = r.status === 'paid' ? r.paidDate : r.due;
      if (f.from && (!filterDate || filterDate < f.from)) return false;
      if (f.to && (!filterDate || filterDate > f.to)) return false;
      if (Number.isFinite(exact) && r.amount !== exact) return false;
      if (number && !normalizeText(r.document).includes(number)) return false;
      if (query && !normalizeText([r.supplier, r.history, r.document, r.taxId, r.email].join(' ')).includes(query)) return false;
      return true;
    });
    if (App.sort.key) {
      const { key, dir } = App.sort;
      records.sort((a, b) => {
        const left = key === 'status' ? App.status(a) : a[key];
        const right = key === 'status' ? App.status(b) : b[key];
        return (typeof left === 'number' && typeof right === 'number' ? left - right : String(left || '').localeCompare(String(right || ''), 'pt-BR', { sensitivity: 'base', numeric: true })) * dir;
      });
    }
    return records;
  };
  function syncInputs() { Object.entries(inputs).forEach(([id, field]) => { if ($(id)) $(id).value = App.filters[field]; }); }
  App.syncPeriodInputs = syncInputs;
  function readInputs() { Object.entries(inputs).forEach(([id, field]) => { if ($(id)) App.filters[field] = $(id).value; }); }
  App.refreshOptions = function () {
    const options = [
      ['filter-category', 'category', 'Todas as categorias', [...App.state.categories, ...App.state.records.map(r => r.category)]],
      ['account-filter', 'account', 'Todas as contas financeiras', App.state.records.map(r => r.bank)],
      ['filter-method', 'method', 'Todas', [...App.constants.METHODS, ...App.state.records.map(r => r.method)]]
    ];
    options.forEach(([id, field, label, values]) => {
      const element = $(id);
      if (!element) return;
      const unique = [...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'));
      element.innerHTML = '<option value="all">' + label + '</option>' + unique.map(v => '<option value="' + App.esc(v) + '">' + App.esc(v) + '</option>').join('');
      if (App.filters[field] !== 'all' && !unique.includes(App.filters[field])) App.filters[field] = 'all';
      element.value = App.filters[field];
    });
    App.constants.BANKS = [...new Set(App.state.records.map(r => r.bank))].filter(Boolean);
  };
  App.resetFilters = function () {
    App.filters = defaults(); App.page = 1; App.sort = { key: null, dir: 1 };
    App.refreshOptions(); syncInputs(); App.render();
  };
  function filterSummary() {
    const f = App.filters, labels = [];
    if (f.search) labels.push('Pesquisa');
    if (f.status !== 'open') labels.push({ all: 'Todas as situações', overdue: 'Atrasadas', upcoming: 'A vencer', paid: 'Pagas', partial: 'Parcialmente pagas', canceled: 'Canceladas' }[f.status] || 'Situação');
    ['category', 'type', 'method', 'account'].forEach(k => { if (f[k] !== 'all') labels.push(f[k]); });
    if (f.origin !== 'all') labels.push(({alimentacao:'Alimentação',os:'Ordens de serviço',industrial:'Produção industrial',corporativa:'Solicitações corporativas',manual:'Financeiro'})[f.origin]);
    if (f.value) labels.push('Valor');
    if (f.document) labels.push('Documento');
    if (f.from || f.to) labels.push('Período: pagamento para pagas / vencimento para pendentes');
    if ($('filter-summary')) $('filter-summary').textContent = labels.join(' · ') || 'Contas em aberto · todos os períodos';
    const range = $('date-range-label');
    if (range) range.textContent = f.from && f.to ? App.date(f.from) + ' até ' + App.date(f.to) : f.from ? 'A partir de ' + App.date(f.from) : f.to ? 'Até ' + App.date(f.to) : 'Todos os períodos';
  }
  function rowHtml(r) {
    const status = App.status(r), id = App.esc(r.id), checked = App.selected.has(r.id);
    const kind = { Paga: 'paid', Parcial: 'partial', Cancelada: 'canceled', Atrasada: 'overdue' }[status] || 'open';
    const origin = r.origin?.type === 'os' ? 'OS RX-' + (r.origin.os || '') : r.origin?.type === 'alimentacao' ? 'Alimentação' : r.origin?.type === 'industrial' ? 'Produção' : r.origin?.type === 'corporativa' ? 'SCOR-'+r.origin.sourceId : 'Financeiro';
    const method = [r.method, r.bank].filter(Boolean).join(' · ') || '—';
    const methodName = String(r.method || '').trim(), bankName = String(r.bank || '').trim();
    const methodMarkup = '<span class="payable-method">'+App.esc(methodName || bankName || '—')+'</span>'+(methodName && bankName && normalizeText(methodName)!==normalizeText(bankName) ? '<small class="payable-bank">'+App.esc(bankName)+'</small>' : '');
    return '<tr data-row-id="' + id + '" class="' + (checked ? 'selected' : '') + '">' +
      '<td class="select-cell"><input type="checkbox" data-select-id="' + id + '" aria-label="Selecionar conta de ' + App.esc(r.supplier) + ', documento ' + App.esc(r.document || r.id) + '" ' + (checked ? 'checked' : '') + '></td>' +
      '<td class="supplier-cell">' + '<button type="button" class="payable-supplier-link" data-action="view" data-id="' + id + '" aria-label="Abrir detalhes da conta de ' + App.esc(r.supplier || 'Fornecedor não informado') + '" title="Abrir detalhes da conta">' + App.esc(r.supplier || 'Fornecedor não informado') + '</button>' + (origin ? '<small class="origin-label">' + App.esc(origin) + '</small>' : '') + '</td>' +
      '<td class="history-cell" data-label="Histórico" title="' + App.esc(r.history) + '">' + App.esc(r.history || r.document || '—') + '</td>' +
      '<td class="method-cell" data-label="Forma de pagamento" title="' + App.esc(method) + '">' + methodMarkup + '</td>' +
      '<td class="category-cell" data-label="Categoria" title="' + App.esc(r.category) + '">' + App.esc(r.category || 'Sem categoria') + '</td>' +
      '<td class="date-cell ' + (r.balance > 0 && r.due && r.due < App.today ? 'overdue' : '') + '" data-label="Vencimento">' + App.date(r.due) + '</td>' +
      '<td class="date-cell" data-label="Competência">' + App.date(r.competence) + '</td>' +
      '<td class="money-cell" data-label="Descontos" title="Desconto já considerado no valor do documento">' + App.amount(r.discount) + '</td>' +
      '<td class="money-cell amount-cell" data-label="Valor" title="Valor do documento: ' + App.esc(App.money(r.amount)) + ' · Saldo: ' + App.esc(App.money(r.balance)) + '">' + App.amount(r.amount) + (r.status === 'partial' ? '<small class="balance-note">Saldo ' + App.esc(App.money(r.balance)) + '</small>' : '') + '</td>' +
      '<td class="status-cell" data-label="Situação"><span class="status-badge ' + kind + '">' + status + '</span></td>' +
      '<td class="action-cell"><button type="button" class="icon-button" data-action="view" data-id="' + id + '" aria-label="Visualizar conta de ' + App.esc(r.supplier) + '" title="Visualizar conta">' + App.icon('eye') + '</button>' +
      (r.attachments?.length ? '<button type="button" class="icon-button" data-action="attachments" data-id="' + id + '" aria-label="Ver anexos de ' + App.esc(r.supplier) + '" title="Ver documentos">' + App.icon('paperclip') + '</button>' : '') +
      '<button type="button" class="icon-button" data-action="row-menu" data-id="' + id + '" aria-label="Mais ações para ' + App.esc(r.supplier) + '" title="Mais ações">' + App.icon('more') + '</button></td></tr>';
  }
  function pagesHtml(total) {
    const button = (action, label, icon, disabled) => '<button type="button" class="icon-button page-nav" data-action="' + action + '" aria-label="' + label + '" title="' + label + '" ' + (disabled ? 'disabled' : '') + '>' + App.icon(icon) + '</button>';
    let html = button('page-first', 'Primeira página', 'chevrons-left', App.page === 1) + button('page-prev', 'Página anterior', 'chevron-left', App.page === 1);
    const pages = new Set([1, total]);
    const neighbours = window.innerWidth < 640 ? 0 : 2;
    for (let n = Math.max(1, App.page - neighbours); n <= Math.min(total, App.page + neighbours); n++) pages.add(n);
    let previous = 0;
    [...pages].sort((a, b) => a - b).forEach(n => {
      if (previous && n > previous + 1) html += '<span class="page-ellipsis">…</span>';
      html += '<button type="button" class="page-button ' + (n === App.page ? 'active' : '') + '" data-action="page" data-page="' + n + '" aria-label="Página ' + n + '" ' + (n === App.page ? 'aria-current="page"' : '') + '>' + n + '</button>';
      previous = n;
    });
    return html + button('page-next', 'Próxima página', 'chevron-right', App.page === total) + button('page-last', 'Última página', 'chevrons-right', App.page === total);
  }

  // Os KPIs refletem a base carregada, não valores da arte de referência.
  function financialTotals(rows, now) {
    const pending = rows.filter(r => r.status !== 'paid' && r.status !== 'canceled');
    const overdue = pending.filter(r => r.due && r.due < now);
    return { total: rows.length, open: pending.length, overdue: overdue.length,
      balance: pending.reduce((sum, r) => sum + r.balance, 0),
      overdueBalance: overdue.reduce((sum, r) => sum + r.balance, 0) };
  }
  function dateWindow(kind, iso) {
    if (!App.validDate(iso)) return null;
    const d = new Date(iso+'T12:00:00Z'), date = v => v.toISOString().slice(0,10);
    if (kind === 'today') return [iso,iso];
    if (kind === 'week') {
      const start = new Date(d), end = new Date(d);
      start.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));end.setTime(start.getTime());end.setUTCDate(start.getUTCDate()+6);
      return [date(start),date(end)];
    }
    if (kind === 'month') return [iso.slice(0,7)+'-01',date(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12)))];
    return null;
  }
  function renderDashboard(records) {
    const ready = !App.stale || Boolean(lastRefresh);
    const totals = financialTotals(App.state.records,App.today), query = financialTotals(records,App.today);
    for (const [key,value] of Object.entries({all:totals.total,open:totals.open,overdue:totals.overdue,balance:App.money(totals.balance)})) {
      if ($('kpi-'+key)) $('kpi-'+key).textContent = ready ? String(value) : '—';
    }
    if ($('kpi-open-detail')) $('kpi-open-detail').textContent = ready ? App.money(totals.balance) : 'Saldo em aberto';
    if ($('kpi-overdue-detail')) $('kpi-overdue-detail').textContent = ready ? App.money(totals.overdueBalance) : 'Saldo vencido';
    if ($('summary-overdue')) $('summary-overdue').textContent = ready ? App.money(query.overdueBalance) : '—';
    if ($('ledger-count')) $('ledger-count').textContent = ready ? records.length+' conta(s) encontrada(s)' : '—';
    document.querySelectorAll('[data-action="quick-status"]').forEach(b => {const active=b.dataset.key===App.filters.status;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    document.querySelectorAll('[data-action="quick-period"]').forEach(b => {const w=dateWindow(b.dataset.key,App.today),active=!!w&&w[0]===App.filters.from&&w[1]===App.filters.to;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  }

  App.render = function () {
    const records = App.getFiltered(), allowed = new Set(records.map(r => r.id));
    App.selected.forEach(id => { if (!allowed.has(id)) App.selected.delete(id); });
    const totalPages = Math.max(1, Math.ceil(records.length / App.pageSize));
    App.page = Math.max(1, Math.min(Number(App.page) || 1, totalPages));
    const start = (App.page - 1) * App.pageSize, shown = records.slice(start, start + App.pageSize);
    const selected = App.selectedRecords();
    if ($('table-body')) $('table-body').innerHTML = shown.length ? shown.map(rowHtml).join('') : '<tr><td colspan="11"><div class="empty-state">' + App.icon(App.loading ? 'refresh' : App.stale ? 'alert-circle' : 'search') + '<strong>' + (App.loading ? 'Carregando as contas do financeiro…' : App.stale ? 'Consulta indisponível' : 'Nenhuma conta encontrada') + '</strong><p>' + (App.loading ? 'Aguarde a atualização dos lançamentos.' : App.stale ? 'Atualize a consulta para conferir os lançamentos.' : 'Experimente outro período ou limpe os filtros.') + '</p><button class="btn btn-outline" type="button" data-action="' + (App.stale ? 'refresh' : 'filter-reset') + '">' + (App.stale ? 'Tentar novamente' : 'Limpar filtros') + '</button></div></td></tr>';
    if ($('selection-count')) $('selection-count').textContent = selected.length ? selected.length + (selected.length === 1 ? ' conta selecionada' : ' contas selecionadas') : 'Nenhuma conta selecionada';
    if ($('selection-total')) $('selection-total').textContent = App.money(selected.reduce((sum, r) => sum + r.amount, 0));
    if ($('selection-badge')) $('selection-badge').classList.toggle('empty', !selected.length);
    if ($('summary-count')) $('summary-count').textContent = App.stale && !lastRefresh ? '—' : String(records.length);
    const paidView = App.filters.status === 'paid';
    if ($('summary-caption')) $('summary-caption').textContent = paidView ? 'Pagamentos registrados' : 'Saldo a pagar';
    if ($('summary-total')) $('summary-total').textContent = App.stale && !lastRefresh ? '—' : App.money(records.reduce((sum, r) => sum + (paidView ? r.paidAmount : r.balance), 0));
    if ($('pagination-info')) $('pagination-info').textContent = records.length ? 'Exibindo ' + (start + 1) + '–' + (start + shown.length) + ' de ' + records.length + ' contas' : App.loading ? 'Consultando lançamentos…' : 'Nenhuma conta para exibir';
    if ($('page-buttons')) $('page-buttons').innerHTML = pagesHtml(totalPages);
    if ($('select-all')) {
      const count = shown.filter(r => App.selected.has(r.id)).length;
      $('select-all').checked = !!shown.length && count === shown.length;
      $('select-all').indeterminate = count > 0 && count < shown.length;
      $('select-all').disabled = !shown.length || App.loading;
    }
    document.querySelectorAll('[data-action="sort"]').forEach(b => {
      const active = b.dataset.key === App.sort.key;
      b.classList.toggle('sorted', active);
      b.setAttribute('data-direction', active ? App.sort.dir === 1 ? 'asc' : 'desc' : '');
      b.closest('th')?.setAttribute('aria-sort', active ? App.sort.dir === 1 ? 'ascending' : 'descending' : 'none');
    });
    if ($('sort-mobile')) $('sort-mobile').value = App.sort.key || '';
    if ($('sort-direction-mobile')) { $('sort-direction-mobile').textContent = App.sort.dir === 1 ? 'Crescente' : 'Decrescente'; $('sort-direction-mobile').disabled = !App.sort.key; }
    document.body.classList.toggle('is-loading', App.loading);
    document.body.classList.toggle('compact-view', App.compact);
    $('table-shell')?.classList.toggle('compact', App.compact);
    ['view-comfort', 'view-compact'].forEach(id => {
      if (!$(id)) return;
      const active = id === 'view-compact' ? App.compact : !App.compact;
      $(id).classList.toggle('active', active); $(id).setAttribute('aria-pressed', String(active));
    });
    const blocked = App.loading || App.stale;
    const controls = { include: !App.permissions.create, 'batch-pay': !App.permissions.pay || !selected.length || !selected.some(r => r.canPay), 'batch-category': !App.permissions.manage || !selected.length || !selected.every(r => r.origin?.type === 'manual'), 'batch-delete': !App.permissions.delete || !selected.length || !selected.every(r => r.canDelete), import: !App.permissions.create };
    Object.entries(controls).forEach(([action, disabled]) => document.querySelectorAll('[data-action="' + action + '"]').forEach(b => { b.disabled = blocked || disabled; }));
    document.querySelectorAll('[data-action="refresh"]').forEach(b => { b.disabled = App.loading; });
    if ($('storage-status')) $('storage-status').textContent = App.loading ? 'Atualizando contas…' : App.stale ? 'Consulta precisa ser atualizada' : 'Atualizado às ' + lastRefresh + ' · Dados do financeiro';
    filterSummary();
    renderDashboard(records);
    scheduleLayout();
  };
  // Paginação estável por densidade; a altura das linhas acompanha o texto completo.
  // A rolagem natural da página evita cortar linhas e mantém todos os campos disponíveis.
  function scheduleLayout() {
    if (!window.requestAnimationFrame) return;
    window.cancelAnimationFrame(layoutFrame);
    layoutFrame = window.requestAnimationFrame(() => {
      if (App.loading) return;
      const desktop = window.matchMedia('(min-width: 960px)').matches;
      const size = desktop ? (App.compact ? 16 : 12) : 6;
      if (size === App.pageSize) return;
      const first = (App.page - 1) * App.pageSize;
      App.pageSize = size;
      App.page = Math.floor(first / size) + 1;
      App.render();
    });
  }
  function notice(message, kind = '') {
    const element = $('connection-notice');
    if (!element) return;
    element.className = 'connection-notice ' + kind;
    element.hidden = !message;
    element.replaceChildren();
    if (!message) return;
    const label = document.createElement('span'); label.textContent = message; element.append(label);
    if (kind) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-outline btn-sm'; button.dataset.action = 'refresh'; button.textContent = 'Atualizar consulta'; element.append(button);
    }
  }
  App.refresh = function () {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      App.loading = true; App.render(); notice('Consultando as contas e os documentos do financeiro…');
      try {
        let cursor = '', first, all = [];
        const seen = new Set(), cursors = new Set();
        do {
          const data = await App.api('/contas-pagar' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
          if (!Array.isArray(data.records) || !data.permissions) throw Error('A consulta retornou um formato inesperado. Atualize a página.');
          if (!first) first = data;
          for (const r of data.records) {
            r.id = String(r.id);
            if (seen.has(r.id)) throw Error('A consulta mudou durante o carregamento. Atualize para conferir os totais.');
            if (!/^\d+$/.test(r.id) || !['amount', 'balance', 'paidAmount', 'discount'].every(k => Number.isSafeInteger(r[k]) && r[k] >= 0)) throw Error('Há um lançamento com valores inválidos. O total não foi calculado; confira a base financeira.');
            seen.add(r.id); all.push(r);
          }
          cursor = data.nextCursor == null ? '' : String(data.nextCursor);
          if (cursor && cursors.has(cursor)) throw Error('A paginação não avançou. Atualize a consulta.');
          if (cursor) cursors.add(cursor);
          if (cursor) notice('Carregando os lançamentos: ' + all.length + ' contas recebidas…');
        } while (cursor);
        App.state.records = all;
        App.state.categories = [...new Set([...(first.categories || []), ...all.map(r => r.category)].filter(Boolean))];
        App.permissions = { ...noPermissions(), ...first.permissions };
        if (App.validDate(first.today)) App.today = first.today;
        App.stale = false;
        lastRefresh = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date());
        App.refreshOptions(); syncInputs(); notice('');
        return all;
      } catch (error) {
        App.stale = true;
        if ([401, 403].includes(error.status)) { App.state.records = []; App.permissions = noPermissions(); App.selected.clear(); lastRefresh = ''; }
        notice(error.message + (App.state.records.length ? ' Os valores exibidos são da última consulta concluída.' : ''), 'error');
        throw error;
      } finally {
        App.loading = false; refreshPromise = null; App.render();
      }
    })();
    return refreshPromise;
  };
  function applyFilters(showMessage) {
    const from = $('filter-from')?.value || '', to = $('filter-to')?.value || '';
    if ((from && !App.validDate(from)) || (to && !App.validDate(to)) || (from && to && from > to)) {
      App.toast('Confira o período: a data inicial não pode ser posterior à data final.', 'warning');
      if (from && to && from > to) $('filter-to')?.focus();
      return;
    }
    readInputs();
    if (App.filters.value && (!Number.isFinite(App.parseMoney(App.filters.value)) || App.parseMoney(App.filters.value) < 0)) { App.toast('Informe um valor válido, por exemplo 2.188,05.', 'warning'); $('filter-value')?.focus(); return; }
    App.page = 1; App.render();
    if (showMessage) App.toast(App.getFiltered().length + ' conta(s) encontrada(s).', 'info');
  }
  function collapse(collapsed) {
    App.filtersCollapsed = collapsed;
    if ($('filter-content')) $('filter-content').hidden = collapsed;
    $('filter-card')?.classList.toggle('collapsed', collapsed);
    if ($('filter-toggle')) { $('filter-toggle').setAttribute('aria-expanded', String(!collapsed)); $('filter-toggle').innerHTML = App.icon(collapsed ? 'chevron-down' : 'chevron-up'); }
    scheduleLayout();
  }
  Object.assign(App.actions, {
    home: () => { App.selected.clear(); App.resetFilters(); },
    refresh: async () => { await App.refresh(); App.toast('Contas atualizadas.'); },
    'filters-toggle': () => collapse(!App.filtersCollapsed), 'filters-close': () => collapse(true),
    'filter-reset': () => App.resetFilters(), 'filter-apply': () => applyFilters(true),
    'quick-status': ({ element }) => {
      const key=element.dataset.key;
      if (!['all','open','overdue','paid','upcoming','partial'].includes(key)) return;
      $('filter-status').value=key;applyFilters(false);
    },
    'quick-period': ({ element }) => {
      const w=dateWindow(element.dataset.key,App.today);if(!w)return;
      App.filters.from=w[0];App.filters.to=w[1];
      if(App.filters.status==='open')App.filters.status='all';
      syncInputs();applyFilters(false);
    },
    'kpi-filter': ({ element }) => {
      const key=element.dataset.key;if(!['all','open','overdue','balance'].includes(key))return;
      App.filters={...defaults(),status:key==='balance'?'open':key};App.page=1;App.selected.clear();syncInputs();App.render();
    },
    'view-comfort': () => { App.compact = false; App.render(); }, 'view-compact': () => { App.compact = true; App.render(); },
    'page-first': () => { App.page = 1; App.render(); }, 'page-prev': () => { App.page--; App.render(); },
    'page-next': () => { App.page++; App.render(); }, 'page-last': () => { App.page = Math.ceil(App.getFiltered().length / App.pageSize); App.render(); },
    page: ({ element }) => { App.page = Number(element.dataset.page); App.render(); },
    'sort-direction': () => { App.sort.dir *= -1; App.page = 1; App.render(); },
    sort: ({ element }) => { const key = element.dataset.key; if (!['supplier', 'history', 'method', 'category', 'due', 'competence', 'discount', 'amount', 'status'].includes(key)) return; App.sort = { key, dir: App.sort.key === key ? -App.sort.dir : 1 }; App.page = 1; App.render(); }
  });
  function initialize() {
    document.addEventListener('click', event => {
      const element = event.target.closest('[data-action]');
      if (!element || element.disabled) return;
      const handler = App.actions[element.dataset.action];
      if (typeof handler !== 'function') return;
      event.preventDefault();
      Promise.resolve().then(() => handler({ event, element, id: element.dataset.id })).catch(error => App.toast(error.message || 'Não foi possível concluir esta ação.', 'error'));
    });
    document.addEventListener('change', event => {
      const checkbox = event.target.closest('[data-select-id]');
      if (checkbox) { checkbox.checked ? App.selected.add(checkbox.dataset.selectId) : App.selected.delete(checkbox.dataset.selectId); App.render(); return; }
      if (event.target.id === 'select-all') { App.getFiltered().slice((App.page - 1) * App.pageSize, App.page * App.pageSize).forEach(r => event.target.checked ? App.selected.add(r.id) : App.selected.delete(r.id)); App.render(); return; }
      if (event.target.id === 'sort-mobile') { App.sort.key = event.target.value || null; App.page = 1; App.render(); return; }
      if (['filter-status', 'filter-category', 'filter-type', 'filter-method', 'filter-origin', 'account-filter'].includes(event.target.id)) applyFilters(false);
      if (['filter-from','filter-to'].includes(event.target.id)) applyFilters(false);
    });
    $('search')?.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => applyFilters(false), 160); });
    $('filter-form')?.addEventListener('submit', event => { event.preventDefault(); applyFilters(true); });
    document.addEventListener('keydown', event => {
      if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' || event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) && !document.querySelector('dialog[open]')) { event.preventDefault(); collapse(false); $('search')?.focus(); }
    });
    window.addEventListener('online', () => { if (App.stale) App.refresh().catch(() => {}); });
    window.addEventListener('resize', scheduleLayout, { passive: true });
    if (window.ResizeObserver && $('table-shell')) new window.ResizeObserver(scheduleLayout).observe($('table-shell'));
    syncInputs(); App.refresh().catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
}());
