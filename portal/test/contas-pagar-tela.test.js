import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const code = await readFile(new URL('../public/oficina/contas-pagar.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../public/oficina/contas-pagar.html', import.meta.url), 'utf8');
function setup(fetch = async () => { throw Error('sem rede'); }) {
  const nodes = new Map();
  const body = { classList: { toggle() {} } };
  const document = { readyState: 'loading', addEventListener() {}, getElementById: id => nodes.get(id), querySelectorAll: () => [], body };
  const context = vm.createContext({ window: {}, document, Intl, Date, URL, Blob, FormData, crypto: globalThis.crypto, fetch, setTimeout, clearTimeout });
  vm.runInContext(code, context);
  return { app: context.window.App, nodes };
}
const record = (id, extra = {}) => ({ id: String(id), version: 1, supplier: 'Fornecedor de teste', history: '', amount: 10000, total: 10000, paidAmount: 0, balance: 10000, discount: 0, due: '2026-12-10', competence: '2026-12-01', bank: 'Banco teste', category: 'Serviços', method: 'Boleto', type: 'Única', status: 'open', origin: { type: 'manual' }, attachments: [], ...extra });
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => data });
const permissions = { create: true, edit: true, pay: true, delete: true, manage: true };

test('a tela usa os scripts externos e remove os dados da demonstração do HTML', () => {
  assert.match(html, /src="contas-pagar\.js\?v=/);
  assert.match(html, /src="contas-pagar-dialogs\.js\?v=/);
  assert.doesNotMatch(html, /<script\s*>|\sonclick\s*=|176\.541,87|2 contas selecionadas|contas de demonstração/);
  assert.doesNotMatch(code, /localStorage|seedState|acc-001/);
});

test('abertas, vencidas e parciais preservam o saldo e excluem contas pagas/canceladas', () => {
  const { app } = setup();
  app.today = '2026-12-12';
  app.state.records = [record(1), record(2, { status: 'partial', paidAmount: 3000, balance: 7000 }), record(3, { status: 'paid', paidAmount: 10000, balance: 0 }), record(4, { status: 'canceled', balance: 0 }), record(5, { due: '2026-12-15' })];
  assert.deepEqual(Array.from(app.getFiltered(), r => r.id), ['1', '2', '5']);
  app.filters.status = 'overdue';
  assert.deepEqual(Array.from(app.getFiltered(), r => r.id), ['1', '2']);
  assert.equal(app.status(app.find('2')), 'Parcial');
  assert.equal(app.net(app.find('2')), 7000);
  app.filters.status = 'partial';
  assert.deepEqual(Array.from(app.getFiltered(), r => r.id), ['2']);
  app.filters.status = 'paid';
  assert.deepEqual(Array.from(app.getFiltered(), r => r.id), ['3']);
});

test('busca sem acento, valor do documento e datas de vencimento são combináveis', () => {
  const { app } = setup();
  app.state.records = [record(1, { supplier: 'Oxigênio & Máquinas', taxId: '12345678000190', status: 'partial', paidAmount: 4000, balance: 6000 }), record(2, { amount: 6000, total: 6000, balance: 6000, due: '2027-01-02' })];
  app.filters.search = 'oxigenio';
  app.filters.value = '100,00';
  app.filters.from = '2026-12-01'; app.filters.to = '2026-12-31';
  assert.deepEqual(Array.from(app.getFiltered(), r => r.id), ['1']);
  app.filters.value = '60,00';
  assert.equal(app.getFiltered().length, 0);
  assert.equal(app.parseMoney('R$ 2.188,05'), 218805);
  assert.equal(app.parseMoney('2.188'), 218800);
  assert.ok(Number.isNaN(app.parseMoney('1,2,3')));
  assert.equal(app.validDate('2027-02-29'), false);
  assert.equal(app.validDate('2028-02-29'), true);
});

test('valores e nomes de fornecedores são escapados na tabela', () => {
  const { app, nodes } = setup();
  const table = { innerHTML: '' }; nodes.set('table-body', table);
  app.state.records = [record(1, { supplier: '<img src=x onerror=alert(1)>', history: '" onclick="alert(1)' })];
  app.loading = false; app.stale = false; app.render();
  assert.doesNotMatch(table.innerHTML, /<img|title="" onclick=/);
  assert.match(table.innerHTML, /&lt;img/);
});

test('somente publica os totais depois de carregar todas as páginas', async () => {
  let calls = 0;
  const { app } = setup(async url => {
    calls++;
    assert.equal(app.state.records.length, 0);
    if (calls === 1) return response({ records: [record(1)], nextCursor: '1', permissions, today: '2026-12-12' });
    assert.match(url, /cursor=1$/);
    return response({ records: [record(2)], nextCursor: null, permissions });
  });
  await app.refresh();
  assert.equal(calls, 2);
  assert.equal(app.state.records.length, 2);
  assert.equal(app.state.records.reduce((sum, r) => sum + r.balance, 0), 20000);
  assert.equal(app.stale, false);
  assert.equal(app.loading, false);
});

test('uma paginação incompleta mantém a última consulta e bloqueia alterações', async () => {
  let calls = 0;
  const { app } = setup(async () => ++calls === 1 ? response({ records: [record(2)], nextCursor: '2', permissions }) : response({ erro: 'Indisponível' }, 503));
  app.state.records = [record(1)];
  await assert.rejects(app.refresh(), /Indisponível/);
  assert.deepEqual(Array.from(app.state.records, r => r.id), ['1']);
  assert.equal(app.stale, true);
  assert.throws(() => app.ensureWritable(), /Atualize/);
});

test('perda de autorização remove a consulta anterior da tela', async () => {
  const { app } = setup(async () => response({ erro: 'Acesso negado' }, 403));
  app.state.records = [record(1)]; app.selected.add('1');
  await assert.rejects(app.refresh(), /Acesso negado/);
  assert.equal(app.state.records.length, 0);
  assert.equal(app.selected.size, 0);
  assert.equal(app.permissions.pay, false);
});

test('pagamentos com resposta incerta exigem conferência e não simulam sucesso', async () => {
  const { app } = setup(async () => { throw Error('offline'); });
  app.loading = false; app.stale = false;
  await assert.rejects(app.api('/contas-pagar/1/baixar', { version: 1 }), e => e.uncertain === true && /conferir/.test(e.message));
  assert.equal(app.stale, true);
});

test('filtro Hoje usa pagamento efetivo de alimentação e vencimento dos pendentes', () => {
  const {app}=setup();
  app.today='2026-12-13';
  app.state.records=[
    record(1,{supplier:'OLIVEIRA RESTAURANTE',amount:2000,total:2000,paidAmount:2000,balance:0,status:'paid',due:'2026-12-12',paidDate:'2026-12-13',origin:{type:'alimentacao',id:'2'}}),
    record(2,{supplier:'Fornecedor pendente',due:'2026-12-13',origin:{type:'os',os:5}}),
    record(3,{supplier:'Outro pagamento',amount:3000,paidAmount:3000,balance:0,status:'paid',due:'2026-12-13',paidDate:'2026-12-12'})
  ];
  app.filters.status='all';app.filters.from='2026-12-13';app.filters.to='2026-12-13';
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),['1','2']);
  app.filters.status='paid';
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.supplier),['OLIVEIRA RESTAURANTE']);
  app.filters.origin='alimentacao';
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),['1']);
  app.filters.origin='os';
  assert.equal(app.getFiltered().length,0);
});

test('filtro por origem usa somente vinculação informada pelo servidor',()=>{
  const {app}=setup();
  app.state.records=[
    record(1,{supplier:'Restaurante nome fantasia',origin:{type:'manual'}}),
    record(2,{supplier:'OLIVEIRA RESTAURANTE',origin:{type:'alimentacao',id:'2'}}),
    record(3,{supplier:'OS de manutenção',origin:{type:'os',os:22}})
  ];
  app.filters.origin='alimentacao';
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),['2']);
  app.filters.origin='os';
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),['3']);
});

test('pesquisa tem calendários inicial e final visíveis no próprio filtro',()=>{
  assert.match(html, /id="filter-from" type="date"/);
  assert.match(html, /id="filter-to" type="date"/);
  assert.match(code, /App\.syncPeriodInputs = syncInputs/);
});
test('intervalo escolhido manualmente combina data de pagamento das pagas e vencimento das pendentes',()=>{
  const {app,nodes}=setup();
  const today='2026-12-13';
  nodes.set('filter-from',{value:'2026-12-11'});
  nodes.set('filter-to',{value:today});
  app.today=today;
  app.state.records=[
    record(1,{status:'paid',paidAmount:10000,balance:0,paidDate:'2026-12-13',due:'2026-11-30'}),
    record(2,{status:'open',due:'2026-12-12'}),
    record(3,{status:'paid',paidAmount:10000,balance:0,paidDate:'2026-12-09'})
  ];
  app.filters.status='all';
  app.filters.from='2026-12-11';app.filters.to=today;
  assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),['1','2']);
  app.filters.from='2026-12-14';assert.deepEqual(Array.from(app.getFiltered(),r=>r.id),[]);
});

test('o nome do fornecedor abre a mesma ficha de detalhes do ícone de visualizar',()=>{
 assert.ok(code.includes('class="payable-supplier-link" data-action="view" data-id='));
 assert.ok(code.includes('class="icon-button" data-action="view" data-id='));
 assert.match(code,/App\.esc\(r\.supplier \|\| 'Fornecedor não informado'\)/);
});
