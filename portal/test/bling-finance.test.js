import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { once } from "node:events";
import { createBlingClient } from "../src/bling-client.js";
import {
  createFinancePayload, editFinancePayload, financeDueDateQuery, financeRevision,
  isFinancePeriod, linkedBordero, settlementPayload,
} from "../src/bling-finance.js";
import { mountBlingFinance } from "../src/bling-finance-routes.js";

const account = {
  id: 17, situacao: 1, saldo: 99.90, valor: 99.90, vencimento: "2026-12-31",
  contato: { id: 21, nome: "Fornecedor de teste" }, categoria: { id: 42 },
  historico: "Lançamento de teste", numeroDocumento: "ABC", borderos: [],
};
const origin = "https://rodrinoxpro.com.br";

test("constrói filtros de vencimento conforme cada operação da API", () => {
  assert.deepEqual(Object.fromEntries(financeDueDateQuery("pagar", "2026-10-01", "2026-12-31", 2)), {
    pagina: "2", limite: "100", dataVencimentoInicial: "2026-10-01", dataVencimentoFinal: "2026-12-31",
  });
  assert.deepEqual(Object.fromEntries(financeDueDateQuery("receber", "2026-10-01", "2026-12-31", 1)), {
    pagina: "1", limite: "100", tipoFiltroData: "V", dataInicial: "2026-10-01", dataFinal: "2026-12-31",
  });
  assert.equal(isFinancePeriod("2026-02-30", "2026-12-31"), false);
  assert.equal(isFinancePeriod("2024-02-29", "2025-02-28"), true);
  assert.equal(isFinancePeriod("2024-02-29", "2025-03-01"), false);
});

test("valida criação, edição e o corpo documentado da baixa", () => {
  const create = { contato: "21", valor: 99.90, vencimento: account.vencimento };
  assert.deepEqual(createFinancePayload(create), {
    contato: { id: 21 }, valor: 99.90, vencimento: account.vencimento, ocorrencia: { tipo: 1 }, situacao: 1,
  });
  assert.equal(createFinancePayload({ ...create, situacao: 2 }), null);
  assert.equal(createFinancePayload({ ...create, valor: 0.001 }), null);
  assert.equal(editFinancePayload({ ...account, situacao: 3 }, { valor: 120 }), null);
  assert.equal(editFinancePayload({ ...account, origem: { id: 3 } }, { valor: 120 }), null);
  assert.equal(editFinancePayload({ ...account, ocorrencia: { tipo: 2 } }, { valor: 120 }), null);
  assert.equal(editFinancePayload({ ...account, borderos: [9] }, { valor: 120 }), null);
  assert.deepEqual(editFinancePayload({ ...account, numeroBanco: "read-only" }, { valor: 120 }), {
    situacao: 1, contato: { id: 21 }, vencimento: account.vencimento,
    valor: 120, categoria: { id: 42 }, historico: account.historico, numeroDocumento: "ABC",
  });
  assert.deepEqual(settlementPayload({ data: "2026-12-30", valor: 20, portador: 5, juros: 1 }, account), {
    data: "2026-12-30", usarDataVencimento: false, portador: { id: 5 }, categoria: { id: 42 },
    historico: account.historico, valorRecebido: 20, juros: 1,
  });
});

test("limita requisições, renova somente leituras com 401 e respeita 429", async () => {
  let now = 0;
  let bearer = "first";
  const attempts = [];
  const fakeStatuses = [401, 200, 401, 429, 200];
  const client = createBlingClient({
    now: () => now, wait: async ms => { now += ms; },
    accessToken: async rejected => {
      if (rejected === bearer) bearer = "second";
      return bearer;
    },
    request: async (url, init) => {
      attempts.push({ now, method: init.method, token: init.headers.Authorization, path: url.pathname });
      const status = fakeStatuses.shift();
      return new Response(null, { status, headers: status === 429 ? { "Retry-After": "5" } : {} });
    },
  });
  assert.equal((await client("contas/pagar")).status, 200);
  assert.equal((await client("contas/pagar", { method: "POST", body: {} })).status, 401);
  assert.equal((await client("contatos")).status, 429);
  assert.equal((await client("produtos")).status, 429);
  now += 5000;
  assert.equal((await client("produtos")).status, 200);
  assert.equal(attempts.length, 5);
  assert.deepEqual(attempts.slice(0, 2).map(item => item.token), ["Bearer first", "Bearer second"]);
  assert.ok(attempts.every((item, index) => !index || item.now - attempts[index - 1].now >= 360));
  await assert.rejects(client("https://example.com/contas"));
});

async function testServer(t, rows = { pagar: structuredClone(account), receber: structuredClone(account) }) {
  const app = express();
  app.use(express.json());
  const calls = [];
  const audits = [];
  const payment = { contato: { id: 21 }, numeroDocumento: "ABC", valorPago: 20, juros: 0, desconto: 0, acrescimo: 0, tarifa: 0 };
  let bordero = { id: 29, data: "2026-12-20", pagamentos: [payment] };
  let failLookup = false;
  mountBlingFinance(app, {
    guard: handler => (req, res) => {
      if (req.get("x-test-profile") !== "admin") return res.sendStatus(403);
      req.usuario = { id: 18 };
      return handler(req, res);
    },
    lock: async (_record, fn) => fn(),
    invalidate: async () => {},
    audit: async (...record) => { audits.push(record); },
    request: async (path, options = {}) => {
      const method = options.method ?? "GET";
      calls.push({ path, ...options, method });
      if (path.startsWith("borderos/")) {
        return method === "GET" ? Response.json({ data: bordero }) : new Response(null, { status: 204 });
      }
      const resource = path.split("/")[1];
      if (method === "GET") return failLookup ? new Response(null, { status: 403 }) : Response.json({ data: rows[resource] });
      if (/\/baixar$/.test(path)) {
        rows[resource].saldo = +(rows[resource].saldo - options.body.valorRecebido).toFixed(2);
        rows[resource].situacao = rows[resource].saldo > 0 ? 3 : 2;
        return Response.json({ bordero: { id: 29 } });
      }
      if (method === "PUT") { Object.assign(rows[resource], options.body); return new Response(null, { status: 204 }); }
      if (method === "POST") return Response.json({ data: { id: 99 } }, { status: 201 });
      return new Response(null, { status: 204 });
    },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return {
    calls, rows, audits, setBordero: next => { bordero = next; }, failLookup: () => { failLookup = true; },
    api: (path, { method = "GET", body, profile = "admin", site = origin } = {}) => fetch(
      "http://127.0.0.1:" + server.address().port + "/financeiro/" + path,
      { method, headers: { "x-test-profile": profile, origin: site, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body) },
    ),
  };
}

test("testa inclusão, baixa parcial e em sequência sem repetições ou saldo divergente", async t => {
  const { api, calls, audits } = await testServer(t);
  const created = await api("pagar/incluir", { method: "POST", body: {
    contato: "21", vencimento: account.vencimento, valor: 100,
  } });
  assert.equal((await created.json()).id, "99");
  const input = { data: "2026-12-31", confirmar: true, valor: 20, portador: 5, saldoEsperado: 99.90 };
  for (const resource of ["pagar", "receber"]) {
    const path = resource + "/17/baixar";
    assert.equal((await api(path, { method: "POST", body: input, profile: "gestor" })).status, 403);
    assert.equal((await api(path, { method: "POST", body: input, site: "https://example.com" })).status, 403);
    const response = await api(path, { method: "POST", body: input });
    assert.equal((await response.json()).borderoId, "29");
    assert.equal((await api(path, { method: "POST", body: input })).status, 409);
    const remaining = { ...input, valor: 79.90, saldoEsperado: 79.90 };
    assert.equal((await api(path, { method: "POST", body: remaining })).status, 200);
  }
  const settlements = calls.filter(item => item.path.endsWith("/baixar"));
  assert.equal(settlements.length, 4);
  assert.deepEqual(settlements.map(item => item.body.valorRecebido), [20, 79.90, 20, 79.90]);
  assert.ok(settlements.every(item => !("valor" in item.body)));
  assert.equal(audits.filter(item => item[3] === "BAIXA").length, 4);
});

test("impede edição obsoleta e exclusão de conta parcialmente baixada", async t => {
  const { api, rows, calls, failLookup } = await testServer(t);
  const preview = await (await api("pagar/17/editar")).json();
  assert.equal(preview.revision, financeRevision(account));
  rows.pagar.historico = "Alterado externamente";
  const opts = { method: "PUT", body: { revision: preview.revision, changes: { valor: 115 } } };
  assert.equal((await api("pagar/17", opts)).status, 409);
  assert.ok(calls.every(item => item.method !== "PUT"));
  opts.body.revision = financeRevision(rows.pagar);
  assert.equal((await api("pagar/17", opts)).status, 200);
  assert.equal(rows.pagar.historico, "Alterado externamente");
  const deletion = { method: "DELETE", body: { confirmar: true } };
  assert.equal((await api("receber/17", deletion)).status, 200);
  rows.receber.situacao = 3;
  assert.equal((await api("receber/17", deletion)).status, 409);
  failLookup();
  assert.equal((await api("receber/17", deletion)).status, 403);
});

test("recibo usa a baixa confirmada e estorno individual recusa borderô agrupado", async t => {
  const { api, rows, setBordero, calls } = await testServer(t);
  const path = "pagar/17/borderos/29";
  assert.equal((await api(path)).status, 404);
  rows.pagar.borderos = [{ id: 29 }];
  const evidence = await (await api(path)).json();
  assert.equal(evidence.valorPago, 20);
  assert.equal(evidence.podeEstornar, true);
  const unrelated = { contato: { id: 85 }, numeroDocumento: "DISJUNTO", valorPago: 12 };
  const original = { contato: { id: 21 }, numeroDocumento: "ABC", valorPago: 20 };
  const grouped = { id: 29, data: "2026-12-20", pagamentos: [original, unrelated] };
  setBordero(grouped);
  assert.equal(linkedBordero(rows.pagar, 29, grouped).single, false);
  const deletion = { method: "DELETE", body: { confirmar: true } };
  assert.equal((await api(path, deletion)).status, 409);
  assert.ok(calls.every(item => item.method !== "DELETE"));
  setBordero({ ...grouped, pagamentos: [original] });
  assert.equal((await api(path, deletion)).status, 200);
  assert.equal(calls.filter(item => item.method === "DELETE").length, 1);
});
