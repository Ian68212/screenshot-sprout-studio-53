import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { createContasPagarService, loadPayableOrigins, mountContasPagar, normalizePayable, normalizePayableInput, payableDate, payableId, payablePermissions, requireContasPagar } from "../src/oficina/contas-pagar.js";

const columns = ["Fornecedor", "Data emissão", "Data vencimento", "Valor documento", "Valor pago", "Situação", "Número documento", "Data liquidação", "Conta financeira", "Histórico", "Categoria", "Forma pagamento", "Campo legado"];
const cashColumns = ["Data", "Cliente", "Categoria", "Histórico", "Tipo", "Valor"];
const allPermissions = { create: true, edit: true, pay: true, delete: true, manage: true };
const request = (body = {}, overrides = {}) => ({ usuario: { id: 7, ativo: 1, perfil: "admin", senha_provisoria: false }, of: { "contas-pagar": true, comprar: true, pagar: true, "emissao-notas": true }, body, query: {}, ip: "127.0.0.1", ...overrides });
const form = (overrides = {}) => ({ supplier: "Fornecedor de teste", history: "Manutenção documentada", method: "Boleto", bank: "Banco de teste", category: "Manutenção", due: "2026-12-15", competence: "2026-12-01", discount: 500, amount: 9500, type: "Única", document: "TESTE-1", taxId: "00000000000000", email: "teste@example.test", notes: "Somente dados de teste", ...overrides });
function row(id, values = {}, extra = {}) {
  const data = { Fornecedor: "Fornecedor de teste " + id, "Data emissão": "01/12/2026", "Data vencimento": "10/12/2026", "Valor documento": "100,00", "Valor pago": "0,00", "Situação": "aberto", "Número documento": "DOC-" + id, "Data liquidação": "", "Conta financeira": "Banco de teste", "Histórico": "Histórico de teste", Categoria: "Original", "Forma pagamento": "Boleto", "Campo legado": "Preservar este campo", ...values };
  return { id, modulo: "contas_pagar", linha_origem: id, dados: JSON.stringify(columns.map(name => data[name] ?? "")), versao: 1, ...extra };
}
const status = code => error => error.status === code;
const normalized = (record, options = {}) => normalizePayable(record, columns, { today: "2026-12-12", permissions: allPermissions, ...options });

// Repositório transacional em memória: os testes exercitam o serviço real e as suas
// consultas, sem importar conexão de produção nem ler dados financeiros privados.
function fixture(initial = [], options = {}) {
  let state = { rows: new Map(initial.map(record => [record.id, structuredClone(record)])), meta: new Map(), operations: new Map(), audits: [], proofs: [], corporateEvents: [], nextId: Math.max(0, ...initial.map(record => record.id)) + 1 };
  const calls = [];
  const links = { os: [], meals: [], industry: [], corporate: [], manualFiles: [], mealFiles: [], osFiles: [], industryFiles: [], ...options.links };
  async function execute(target, sql, params = [], transactional = false) {
    const query = sql.replace(/\s+/g, " ").trim();
    calls.push({ query, params: structuredClone(params), transactional });
    if (query.startsWith("CREATE TABLE IF NOT EXISTS")) return { affectedRows: 0 };
    if (query.startsWith("INSERT IGNORE INTO rp_conta_pagar_operacao")) {
      const [operacao, usuario, acao, payload_hash] = params;
      if (target.operations.has(operacao)) return { affectedRows: 0 };
      target.operations.set(operacao, { usuario, acao, payload_hash, resultado: null });
      return { affectedRows: 1 };
    }
    if (query.startsWith("SELECT usuario,acao,payload_hash,resultado")) return target.operations.has(params[0]) ? [{ ...target.operations.get(params[0]) }] : [];
    if (query.startsWith("UPDATE rp_conta_pagar_operacao SET resultado=")) { target.operations.get(params[1]).resultado = params[0]; return { affectedRows: 1 }; }
    if (query.startsWith("SELECT r.id,r.modulo,r.linha_origem,r.dados,r.versao")) {
      let records = [...target.rows.values()].filter(item => item.modulo === "contas_pagar");
      if (query.includes("r.id>?")) records = records.filter(item => item.id > params[0]);
      else records = records.filter(item => params.includes(item.id));
      records.sort((a, b) => a.id - b.id);
      const limit = / LIMIT (\d+)/.exec(query);
      if (limit) records = records.slice(0, Number(limit[1]));
      return records.map(item => ({ ...item, meta: target.meta.get(item.id)?.dados ?? item.meta ?? null }));
    }
    if (query.includes(" FROM of_titulo ")) return links.os.filter(item => params.includes(item.registro));
    if (query.includes(" FROM alimentacao_erp_vinculos ")) return links.meals.filter(item => params.includes(item.registro_id));
    if (query.startsWith("SELECT s.status,s.liberado,s.utilizado,d.valor FROM rp_corp_despesa")) return links.corporate.filter(item => String(item.id)===String(params[0])&&String(item.registro_id)===String(params[1])&&String(item.solicitacao)===String(params[2]));
    if (query.includes(" FROM rp_corp_despesa ")) return links.corporate.filter(item => params.includes(item.registro_id));
    if (query.includes(" FROM ind_registro ")) return links.industry.filter(item => params.includes(Number(JSON.parse(item.dados).registro)));
    if (query.includes(" FROM rp_cp_anexo ")) return [...links.manualFiles,...target.proofs].filter(item => params.includes(item.registro_id));
    if(query.startsWith("INSERT INTO rp_cp_anexo(")){const id=target.proofs.length+1;target.proofs.push({id,registro_id:params[0],nome:params[1],mime:params[2]});return {insertId:id,affectedRows:1};}
    if(query.startsWith("INSERT INTO rp_corp_evento(")){target.corporateEvents.push(params);return {insertId:target.corporateEvents.length,affectedRows:1};}
    if (query.includes(" FROM alimentacao_comprovantes ")) return links.mealFiles.filter(item => params.includes(item.fechamento_id));
    if (query.includes(" FROM of_documento_arquivo ")) return links.osFiles.filter(item => params.includes(item.doc));
    if (query.includes(" FROM ind_arquivo ")) return links.industryFiles.filter(item => params.includes(item.id));
    if (query.startsWith("INSERT INTO rp_erp_registro(modulo,dados,operacao)")) {
      if ([...target.rows.values()].some(item => item.operacao === params[1])) throw Object.assign(Error("Operação duplicada"), { code: "ER_DUP_ENTRY" });
      const id = target.nextId++;
      target.rows.set(id, { id, modulo: query.includes("VALUES('caixa_bancos'") ? "caixa_bancos" : "contas_pagar", linha_origem: null, dados: params[0], operacao: params[1], versao: 1 });
      return { affectedRows: 1, insertId: id };
    }
    if (query.startsWith("UPDATE rp_erp_registro SET dados=")) {
      const [dados, id, version] = params, record = target.rows.get(id);
      if (!record || record.versao !== version || record.modulo !== "contas_pagar" || options.failUpdateId === id) return { affectedRows: 0 };
      record.dados = dados; record.versao++;
      return { affectedRows: 1 };
    }
    if (query.startsWith("UPDATE rp_erp_registro SET modulo='contas_pagar_arquivada'")) {
      const [id, version] = params, record = target.rows.get(id);
      if (!record || record.versao !== version || record.modulo !== "contas_pagar" || options.failUpdateId === id) return { affectedRows: 0 };
      record.modulo = "contas_pagar_arquivada"; record.versao++;
      return { affectedRows: 1 };
    }
    if (query.startsWith("INSERT INTO rp_conta_pagar_meta")) {
      const [id, dados, created, updated] = params;
      target.meta.set(id, { dados, criado_por: target.meta.get(id)?.criado_por ?? created, atualizado_por: updated });
      return { affectedRows: 1 };
    }
    if (query === "TEST_AUDIT") {
      if (options.failAudit) throw Error("Falha de auditoria simulada");
      target.audits.push(params); return { affectedRows: 1 };
    }
    throw Error("Consulta inesperada no teste: " + query);
  }
  const service = createContasPagarService({
    q: (sql, params) => execute(state, sql, params),
    transaction: async callback => { const working = structuredClone(state); const result = await callback((sql, params) => execute(working, sql, params, true)); state = working; return result; },
    audit: (user, action, detail, ip, run) => run("TEST_AUDIT", [user, action, detail, ip]),
    baseLocal: async () => ({ resumo: { contas_pagar: { colunas: options.columns || columns }, caixa_bancos: { colunas: cashColumns } } }),
    today: () => "2026-12-12",
  });
  return { service, calls, links, get state() { return state; } };
}

test("normalização usa centavos exatos, valor líquido e desconto somente discriminado", () => {
  const result = normalized(row(1, { "Valor documento": "1.234,56", "Valor pago": "234,56", "Situação": "parcial", "Data liquidação": "11/12/2026" }, { meta: JSON.stringify({ discount: 10000, competence: "2026-11-01", notes: "Preservada", type: "Recorrente" }) }));
  assert.equal(result.amount, 123456); assert.equal(result.total, 123456); assert.equal(result.paidAmount, 23456); assert.equal(result.balance, 100000);
  assert.equal(result.discount, 10000); assert.equal(result.status, "partial"); assert.equal(result.overdue, true);
  assert.equal(result.due, "2026-12-10"); assert.equal(result.competence, "2026-11-01"); assert.equal(result.paidDate, "2026-12-11");
  assert.equal(result.type, "Recorrente"); assert.equal(result.notes, "Preservada"); assert.equal(result.canEdit, false); assert.equal(result.canPay, true);
});

test("cancelamento zera apenas saldo; industrial usa origem; alimentação aceita comprovação com saldo zero", () => {
  const canceled = normalized(row(1, { "Situação": "cancelado" }));
  assert.equal(canceled.balance, 0); assert.equal(canceled.amount, 10000); assert.equal(canceled.paidAmount, 0); assert.equal(canceled.canPay, false);
  assert.equal(normalized(row(2), { origin: { type: "industrial", id: "2" } }).canPay, false);
  const paid = row(3, { "Valor pago": "100,00", "Situação": "pago", "Data liquidação": "11/12/2026" });
  const origin = { type: "alimentacao", id: "19", status: "aguardando_pagamento", hasInvoice: true, hasBoleto: true, hasPaymentProof: false };
  const pending = normalized(paid, { origin });
  assert.equal(pending.balance, 0); assert.equal(pending.canPay, true); assert.equal(pending.canEdit, false);
  assert.equal(normalized(paid, { origin: { ...origin, hasPaymentProof: true } }).canPay, false);
});

test("valores, datas e estados incompatíveis interrompem a consulta sem inventar saldos", () => {
  for (const money of ["1.2,00", "12.34,56", "-1,00", "NaN", "1e3", "9999999999999999,99"]) assert.throws(() => normalized(row(1, { "Valor documento": money })), status(409));
  for (const value of [{ "Valor pago": "101,00", "Situação": "pago" }, { "Valor pago": "0,00", "Situação": "pago" }, { "Valor pago": "1,00", "Situação": "aberto" }, { "Situação": "desconhecida" }, { "Data vencimento": "31/02/2026" }]) assert.throws(() => normalized(row(2, value)), status(409));
  assert.throws(() => normalized(row(3, {}, { meta: JSON.stringify({ discount: -1 }) })), status(409));
  assert.throws(() => normalized(row(4, {}, { dados: "[]" })), status(409));
  assert.throws(() => payableDate("2026-02-29"), status(422));
  assert.equal(payableDate("2028-02-29"), "2028-02-29");
  for (const id of [0, -1, "1e3", "01", "9007199254740992"]) assert.throws(() => payableId(id), status(422));
});

test("formulário rejeita campos financeiros protegidos, frações de centavo e dados inválidos", () => {
  assert.deepEqual(normalizePayableInput(form()), form());
  for (const values of [{ amount: 1.2 }, { amount: 0 }, { discount: -1 }, { paidAmount: 100 }, { status: "paid" }, { origin: { type: "manual" } }, { email: "inválido" }, { type: "Outro" }, { supplier: "" }]) assert.throws(() => normalizePayableInput(form(values)), status(422));
});

test("permissões separam leitura, criação, pagamento e administração", async () => {
  const req = request({}, { usuario: { id: 8, ativo: true, perfil: "colaborador" } });
  assert.deepEqual(payablePermissions(req), { create: true, edit: false, pay: true, delete: false, manage: false });
  assert.throws(() => requireContasPagar(req, "edit"), status(403));
  assert.throws(() => requireContasPagar(request({}, { of: {} })), status(403));
  assert.throws(() => requireContasPagar(request({}, { usuario: null })), status(401));
  const f = fixture();
  await assert.rejects(f.service.save(request({ record: form(), operation: randomUUID() }, { of: { "contas-pagar": true, comprar: false } })), status(403));
  assert.equal(f.calls.length, 0);
});

test("origens são resolvidas somente por vínculo explícito; documento de OS pode ser nulo", async () => {
  const f = fixture([row(1), row(2), row(3), row(4, { Fornecedor: "Restaurante OS industrial", "Histórico": "ALIM-99 OS-10" })], { links: {
    os: [{ registro: 1, id: 31, os: 71, doc: null, parcela: 1, tipo: "contas_pagar" }],
    meals: [{ registro_id: 2, fechamento_id: 41, status: "aguardando_pagamento", restaurante_id: 9 }],
    industry: [{ id: 51, dados: JSON.stringify({ registro: 3, tipo: "contas_pagar", origem: 81, arquivo: 91, baixas: [{ arquivo: 92 }] }) }],
  } });
  const result = await f.service.list(request());
  assert.deepEqual(result.records.map(item => item.origin.type), ["os", "alimentacao", "industrial", "manual"]);
  assert.equal(result.records[0].origin.documentId, null); assert.equal(result.records[0].canEdit, false);
  assert.equal(result.records[2].origin.sourceId, "81"); assert.equal(result.records[3].canEdit, true);
});

test("vínculos conflitantes e erros de banco nunca viram origem manual silenciosamente", async () => {
  const run = async sql => sql.includes("FROM of_titulo") ? [{ registro: 1, id: 2, os: 3, doc: null, tipo: "contas_pagar" }] : sql.includes("FROM alimentacao_erp_vinculos") ? [{ registro_id: 1, fechamento_id: 4, status: "pago", restaurante_id: 5 }] : [];
  await assert.rejects(loadPayableOrigins(run, [1]), status(409));
  await assert.rejects(loadPayableOrigins(async () => { throw Object.assign(Error("Sem conexão"), { code: "ECONNRESET" }); }, [1]), /Sem conexão/);
  const absent = await loadPayableOrigins(async () => { throw Object.assign(Error("Não existe"), { code: "ER_NO_SUCH_TABLE" }); }, [1]);
  assert.equal(absent.get("1").type, "manual");
});

test("paginação inclui todos os IDs uma vez e termina com cursor nulo; linha inválida falha inteira", async () => {
  const f = fixture([row(1), row(3), row(5)]);
  const first = await f.service.list(request({}, { query: { limit: "2" } }));
  assert.deepEqual(first.records.map(item => item.id), ["1", "3"]); assert.equal(first.nextCursor, "3"); assert.equal(first.today, "2026-12-12");
  const second = await f.service.list(request({}, { query: { cursor: first.nextCursor, limit: "2" } }));
  assert.deepEqual(second.records.map(item => item.id), ["5"]); assert.equal(second.nextCursor, null);
  assert.equal([...first.records, ...second.records].reduce((sum, item) => sum + item.balance, 0), 30000);
  await assert.rejects(f.service.list(request({}, { query: { limit: "501" } })), status(422));
  f.state.rows.set(3, row(3, { "Valor documento": "inválido" }));
  await assert.rejects(f.service.list(request()), status(409));
});

test("evidências alimentam anexos reais e condições para baixa de alimentação", async () => {
  const f = fixture([row(1), row(2)], { links: {
    manualFiles: [{ id: 6, registro_id: 1, nome: "nota.pdf", mime: "application/pdf" }],
    meals: [{ registro_id: 2, fechamento_id: 4, status: "aguardando_pagamento", restaurante_id: 9 }],
    mealFiles: [{ fechamento_id: 4, tipo: "nf" }, { fechamento_id: 4, tipo: "boleto" }],
  } });
  const result = await f.service.list(request());
  assert.equal(result.records[0].attachments[0].url, "/colaborador/api/oficina/contas-pagar/1/anexos/6");
  assert.equal(result.records[1].attachments.length, 2); assert.equal(result.records[1].canPay, true);
  f.links.mealFiles.push({ fechamento_id: 4, tipo: "pagamento" });
  assert.equal((await f.service.list(request())).records[1].canPay, false);
});

test("criação guarda dados adicionais, versão e auditoria; repetir a operação não duplica", async () => {
  const f = fixture(), body = { operation: randomUUID(), record: form() };
  const result = await f.service.save(request(body));
  assert.equal(result.id, "1"); assert.equal(result.version, 1);
  assert.equal(f.state.rows.size, 1); assert.equal(f.state.audits.length, 1);
  const saved = (await f.service.list(request())).records[0];
  for (const key of ["supplier", "history", "method", "bank", "category", "due", "competence", "discount", "amount", "type", "document", "taxId", "email", "notes"]) assert.equal(saved[key], body.record[key], key);
  assert.equal(saved.balance, 9500); assert.equal(saved.origin.createdInModule, true);
  assert.equal((await f.service.save(request(body))).replayed, true); assert.equal(f.state.rows.size, 1); assert.equal(f.state.audits.length, 1);
  await assert.rejects(f.service.save(request({ ...body, record: form({ amount: 10000 }) })), status(409));
  await assert.rejects(f.service.save(request(body, { usuario: { id: 9, ativo: true, perfil: "admin" } })), status(409));
});

test("edição preserva colunas desconhecidas e não altera origem ou baixas", async () => {
  const f = fixture([row(1)]);
  const before = JSON.parse(f.state.rows.get(1).dados);
  const result = await f.service.save(request({ id: "1", version: 1, operation: randomUUID(), record: form() }));
  assert.equal(result.version, 2);
  const after = JSON.parse(f.state.rows.get(1).dados);
  assert.equal(after[columns.indexOf("Campo legado")], before[columns.indexOf("Campo legado")]);
  assert.equal(after[columns.indexOf("Valor pago")], "0,00"); assert.equal(after[columns.indexOf("Situação")], "aberto");
  assert.equal(f.state.rows.get(1).linha_origem, 1);
  await assert.rejects(f.service.save(request({ id: "1", version: 1, operation: randomUUID(), record: form() })), status(409));
  assert.equal(f.state.rows.get(1).versao, 2);
});

test("origens vinculadas não podem ser editadas, baixadas, recategorizadas ou arquivadas pelo serviço genérico", async () => {
  const f = fixture([row(1)], { links: { os: [{ registro: 1, id: 5, os: 9, doc: null, tipo: "contas_pagar" }] } });
  const attempts = [
    () => f.service.save(request({ id: "1", version: 1, operation: randomUUID(), record: form() })),
    () => f.service.pay(request({ version: 1, operation: randomUUID(), value: "100,00", date: "2026-12-12", bank: "Banco" }), 1),
    () => f.service.categories(request({ items: [{ id: "1", version: 1 }], operation: randomUUID(), category: "Nova" })),
    () => f.service.archive(request({ items: [{ id: "1", version: 1 }], operation: randomUUID() })),
  ];
  for (const attempt of attempts) await assert.rejects(attempt(), status(409));
  assert.equal(f.state.rows.get(1).versao, 1); assert.equal(f.state.audits.length, 0); assert.equal(f.state.operations.size, 0);
});

test("baixa parcial e integral conciliam caixa exatamente uma vez e usam travas transacionais", async () => {
  const f = fixture([row(1, { "Situação": "Aberto" })]);
  const partial = { version: 1, operation: randomUUID(), value: "33,33", date: "2026-12-12", bank: "Banco" };
  const first = await f.service.pay(request(partial), "1");
  assert.equal(first.paidAmount, 3333); assert.equal(first.balance, 6667); assert.equal(first.version, 2);
  assert.equal((await f.service.pay(request(partial), "1")).replayed, true);
  assert.equal([...f.state.rows.values()].filter(item => item.modulo === "caixa_bancos").length, 1);
  assert.equal((await f.service.list(request())).records[0].status, "partial");
  const final = await f.service.pay(request({ ...partial, version: 2, operation: randomUUID(), value: "66,67" }), "1");
  assert.equal(final.paidAmount, 10000); assert.equal(final.balance, 0);
  const record = (await f.service.list(request())).records[0];
  assert.equal(record.status, "paid"); assert.equal(record.canPay, false); assert.equal(record.canEdit, false); assert.equal(record.canDelete, false);
  const cash = [...f.state.rows.values()].filter(item => item.modulo === "caixa_bancos").map(item => JSON.parse(item.dados));
  assert.deepEqual(cash.map(item => item[cashColumns.indexOf("Valor")]), ["33,33", "66,67"]);
  assert(cash.every(item => item[cashColumns.indexOf("Tipo")] === "D"));
  assert(f.calls.filter(call => call.query.includes("FOR UPDATE")).every(call => call.transactional));
  assert.equal(f.state.audits.length, 2);
});

test("baixa inválida ou desatualizada não cria caixa nem marca operação concluída", async () => {
  const f = fixture([row(1)]), base = { version: 1, value: "100,00", date: "2026-12-12", bank: "Banco" };
  for (const update of [{ value: "100,01" }, { version: 2 }, { value: "-1,00" }, { value: "1.2,00" }, { date: "2026-12-13" }, { bank: "" }]) {
    await assert.rejects(f.service.pay(request({ ...base, ...update, operation: randomUUID() }), 1), error => [409, 422].includes(error.status));
  }
  assert.equal(f.state.rows.size, 1); assert.equal(f.state.operations.size, 0); assert.equal(f.state.audits.length, 0);
});

test("baixa aceita aliases históricos reconhecidos mantendo índices e campos legados", async () => {
  const aliases = columns.map(name => ({ "Conta financeira": "Portador", "Data vencimento": "Vencimento", "Número documento": "Número do documento", "Forma pagamento": "Forma de pagamento" })[name] || name);
  for (const rawStatus of ["Em aberto", "Atrasada"]) {
    const original = row(1, { "Situação": rawStatus });
    const f = fixture([original], { columns: aliases });
    const result = await f.service.pay(request({ version: 1, operation: randomUUID(), value: "100,00", date: "2026-12-12", bank: "Banco novo" }), 1);
    assert.equal(result.balance, 0);
    const after = JSON.parse(f.state.rows.get(1).dados);
    assert.equal(after[columns.indexOf("Situação")], "pago");
    assert.equal(after[columns.indexOf("Conta financeira")], "Banco novo");
    assert.equal(after[columns.indexOf("Campo legado")], "Preservar este campo");
    assert.equal(after[columns.indexOf("Data vencimento")], "10/12/2026");
    assert.equal((await f.service.list(request())).records[0].status, "paid");
    assert.deepEqual(aliases, columns.map(name => ({ "Conta financeira": "Portador", "Data vencimento": "Vencimento", "Número documento": "Número do documento", "Forma pagamento": "Forma de pagamento" })[name] || name));
  }
  const inconsistent = fixture([row(1, { "Situação": "Em aberto", "Valor pago": "1,00" })], { columns: aliases });
  await assert.rejects(inconsistent.service.pay(request({ version: 1, operation: randomUUID(), value: "1,00", date: "2026-12-12", bank: "Banco" }), 1), status(409));
  assert.equal(inconsistent.state.rows.size, 1); assert.equal(inconsistent.state.operations.size, 0);
});

test("falha na atualização ou na auditoria desfaz caixa, saldo e chave idempotente", async () => {
  for (const options of [{ failUpdateId: 1 }, { failAudit: true }]) {
    const f = fixture([row(1)], options);
    await assert.rejects(f.service.pay(request({ version: 1, operation: randomUUID(), value: "100,00", date: "2026-12-12", bank: "Banco" }), 1));
    assert.equal(f.state.rows.size, 1); assert.equal(f.state.rows.get(1).versao, 1); assert.equal(f.state.operations.size, 0); assert.equal(f.state.audits.length, 0);
    assert.equal(JSON.parse(f.state.rows.get(1).dados)[columns.indexOf("Valor pago")], "0,00");
  }
});

test("categorias em lote preservam finanças e metadados e falham atomicamente", async () => {
  const records = [row(1, { "Valor pago": "20,00", "Situação": "parcial", "Data liquidação": "11/12/2026" }, { meta: JSON.stringify({ notes: "Preservar", discount: 200 }) }), row(2)];
  const f = fixture(records), operation = randomUUID(), items = [{ id: "2", version: 1 }, { id: "1", version: 1 }];
  const result = await f.service.categories(request({ items, operation, category: "Serviços" }));
  assert.deepEqual(result.items.map(item => item.id), ["1", "2"]);
  for (const original of records) {
    const before = JSON.parse(original.dados), after = JSON.parse(f.state.rows.get(original.id).dados);
    after[columns.indexOf("Categoria")] = before[columns.indexOf("Categoria")];
    assert.deepEqual(after, before);
  }
  assert.equal(JSON.parse(f.state.meta.get(1).dados).notes, "Preservar"); assert.equal(f.state.audits.length, 2);
  assert.equal((await f.service.categories(request({ items: [...items].reverse(), operation, category: "Serviços" }))).replayed, true);
  const failed = fixture(records, { failUpdateId: 2 });
  await assert.rejects(failed.service.categories(request({ items, operation: randomUUID(), category: "Nova" })), status(409));
  assert.equal(failed.state.rows.get(1).versao, 1); assert.equal(failed.state.audits.length, 0); assert.equal(failed.state.meta.size, 0);
});

test("exclusão é arquivo lógico; pagamentos e lotes inconsistentes bloqueiam a ação inteira", async () => {
  const f = fixture([row(1), row(2)]), body = { items: [{ id: 1, version: 1 }], operation: randomUUID() };
  const before = f.state.rows.get(1).dados;
  const result = await f.service.archive(request(body));
  assert.deepEqual(result.archived, ["1"]); assert.equal(f.state.rows.size, 2);
  assert.equal(f.state.rows.get(1).modulo, "contas_pagar_arquivada"); assert.equal(f.state.rows.get(1).dados, before);
  assert.equal((await f.service.archive(request(body))).replayed, true);
  assert.deepEqual((await f.service.list(request())).records.map(item => item.id), ["2"]);
  assert(f.state.meta.get(1).dados.includes("arquivadoPor"));
  const blocked = fixture([row(1), row(2, { "Valor pago": "1,00", "Situação": "parcial", "Data liquidação": "11/12/2026" })]);
  await assert.rejects(blocked.service.archive(request({ items: [{ id: 1, version: 1 }, { id: 2, version: 1 }], operation: randomUUID() })), status(409));
  assert(blocked.state.rows.get(1).modulo === "contas_pagar"); assert.equal(blocked.state.audits.length, 0);
});

test("rotas retornam erros de permissão e validação, usam JSON e não armazenam cache", async t => {
  const f = fixture([row(1)]), app = express();
  app.use(express.json());
  app.use((req, _res, next) => { const user = request(); req.usuario = user.usuario; req.of = req.headers["x-test-deny"] ? {} : user.of; next(); });
  mountContasPagar(app, f.service);
  app.use((error, _req, res, _next) => res.status(500).json({ erro: "Falha de teste" }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port;
  let response = await fetch(url + "/contas-pagar");
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store"); assert.equal((await response.json()).records.length, 1);
  response = await fetch(url + "/contas-pagar", { headers: { "x-test-deny": "1" } }); assert.equal(response.status, 403);
  response = await fetch(url + "/contas-pagar/salvar", { method: "POST", body: "texto" }); assert.equal(response.status, 415);
  response = await fetch(url + "/contas-pagar/salvar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: randomUUID(), record: form({ amount: -1 }) }) }); assert.equal(response.status, 422);
  assert.equal(f.state.rows.size, 1);
});


test("conta corporativa preserva vínculo e permite baixa, sem editar ou excluir a origem",async()=>{
 const origin=(await loadPayableOrigins(async sql=>sql.includes("FROM rp_corp_despesa")?[{id:3,solicitacao:8,registro_id:1}]:[],[1])).get("1");
 assert.equal(origin.type,"corporativa");assert.equal(origin.sourceId,"8");
 const r=normalized(row(1),{origin});assert.equal(r.canPay,true);assert.equal(r.canEdit,false);assert.equal(r.canDelete,false);
});

test("baixa corporativa atualiza a mesma conta, caixa, comprovante e histórico sem duplicação",async()=>{
 const link={id:3,solicitacao:8,registro_id:1,status:"liberada",liberado:10000,utilizado:10000,valor:10000};
 const f=fixture([row(1)],{links:{corporate:[link]}});
 const file={originalname:"comprovante.pdf",buffer:Buffer.from("%PDF-1.4\n"+ "x".repeat(64)+"\n%%EOF")};
 const body={version:"1",operation:randomUUID(),value:"40,00",date:"2026-12-12",bank:"Banco de teste"};
 const req=request(body,{file});
 const r=await f.service.pay(req,1,true);
 assert.equal(r.balance,6000);assert.equal(r.paidAmount,4000);
 assert.equal(f.state.rows.size,2);assert.equal(f.state.rows.get(1).modulo,"contas_pagar");
 assert.equal(f.state.proofs.length,1);assert.equal(f.state.corporateEvents[0][0],"8");
 assert.equal(f.state.corporateEvents[0][3],"pagamento");
 assert.equal((await f.service.pay(req,1,true)).replayed,true);
 assert.equal(f.state.rows.size,2);assert.equal(f.state.proofs.length,1);
 const list=await f.service.list(request());assert.equal(list.records[0].status,"partial");assert.equal(list.records[0].attachments.length,1);
 await assert.rejects(f.service.pay(request({...body,version:2,operation:randomUUID()}),1),status(409));
 await assert.rejects(f.service.pay(request({...body,version:"2",value:"61,00",operation:randomUUID()},{file}),1,true),status(409));
 const final=await f.service.pay(request({...body,version:"2",value:"60,00",operation:randomUUID()},{file}),1,true);
 assert.equal(final.balance,0);assert.equal(f.state.rows.size,3);assert.equal(f.state.proofs.length,2);
 assert.equal((await f.service.list(request())).records[0].status,"paid");
 const blocked=fixture([row(1)],{links:{corporate:[{...link,status:"aprovada",liberado:0}]}});
 await assert.rejects(blocked.service.pay(req,1,true),status(409));assert.equal(blocked.state.rows.size,1);assert.equal(blocked.state.proofs.length,0);
});
