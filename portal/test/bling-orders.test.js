import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import mysql from "mysql2/promise";
import { createOrderRequestsTable } from "../migrations/20261130-bling-orders.js";
import { mountBlingOrders } from "../src/bling-order-routes.js";
import { orderPayload } from "../src/bling-orders.js";

const purchase = {
  participanteId: "23", data: "2026-11-30", dataPrevista: "2026-12-15", referencia: "OC-23",
  itens: [{ produtoId: "90", descricao: "Produto de teste", quantidade: 2.5, valor: 10.52, unidade: "m" }],
};
const sale = { ...purchase, dataSaida: "2026-12-12" };
const origin = "https://rodrinoxpro.com.br";

test("cria os corpos documentados para compra e venda e recusa movimentos e datas inválidas", () => {
  assert.deepEqual(orderPayload("compras", purchase), {
    fornecedor: { id: 23 }, data: purchase.data, dataPrevista: purchase.dataPrevista, ordemCompra: "OC-23",
    itens: [{ produto: { id: 90 }, descricao: "Produto de teste", quantidade: 2.5, valor: 10.52, unidade: "m" }],
  });
  assert.deepEqual(orderPayload("vendas", sale), {
    contato: { id: 23 }, data: sale.data, dataPrevista: sale.dataPrevista, dataSaida: sale.dataSaida,
    numeroPedidoCompra: "OC-23", itens: orderPayload("compras", purchase).itens, parcelas: [],
  });
  assert.equal(orderPayload("compras", { ...purchase, situacao: { id: 1 } }), null);
  assert.equal(orderPayload("vendas", { ...sale, parcelas: [{ id: 10 }] }), null);
  assert.equal(orderPayload("vendas", { ...sale, dataSaida: "2026-02-30" }), null);
  assert.equal(orderPayload("compras", { ...purchase, participanteId: "9007199254740993" }), null);
  assert.equal(orderPayload("compras", { ...purchase, itens: [{ ...purchase.itens[0], quantidade: 0 }] }), null);
});

function mockOrderRequests() {
  const rows = new Map();
  return async (sql, params = []) => {
    if (sql === createOrderRequestsTable) return [];
    const [resource, id] = sql.startsWith("UPDATE") ? params.slice(2) : params;
    const key = resource + "/" + id;
    if (sql.startsWith("SELECT")) return rows.has(key) ? [rows.get(key)] : [];
    if (sql.startsWith("INSERT")) {
      assert.ok(!rows.has(key));
      rows.set(key, { user_id: params[2], fingerprint: params[3], state: "pending", bling_id: null });
    } else if (sql.startsWith("UPDATE")) {
      Object.assign(rows.get(key), { state: params[0], bling_id: params[1] });
    } else if (sql.startsWith("DELETE")) rows.delete(key);
    else assert.fail("SQL inesperado");
  };
}

async function startOrderApp(t, upstream, q = mockOrderRequests()) {
  const app = express();
  app.use(express.json());
  const calls = [];
  const audit = [];
  const busy = new Set();
  mountBlingOrders(app, {
    guard: (permission, handler) => (req, res, next) => {
      if (req.get("x-test-grant") !== permission) return res.sendStatus(403);
      req.usuario = { id: Number(req.get("x-test-user") ?? 20) };
      Promise.resolve(handler(req, res)).catch(next);
    },
    request: async (path, options) => {
      calls.push({ path, options });
      return upstream(path, options);
    },
    q,
    lock: async (key, work, res) => {
      if (busy.has(key)) return res.sendStatus(409);
      busy.add(key);
      try { return await work(); } finally { busy.delete(key); }
    },
    audit: async (...args) => { audit.push(args); },
    configured: () => true,
    supplierType: async () => 17,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {
    calls, audit,
    read: (path, { method = "GET", payload, grant = "bling.estoque.criar", site = origin, user = 20 } = {}) =>
      fetch("http://127.0.0.1:" + server.address().port + "/pedidos/" + path, {
        method, headers: { "Content-Type": "application/json", "x-test-user": String(user), "x-test-grant": grant, Origin: site },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      }),
  };
}

test("compra confirmada tem recibo reutilizável e permanece protegida por sessão, origem e permissão", async t => {
  const api = await startOrderApp(t, () => Response.json({ data: { id: 12345 } }, { status: 201 }));
  const requestId = randomUUID();
  const payload = { requestId, pedido: purchase };
  assert.equal((await api.read("compras", { method: "POST", payload, grant: "bling.estoque.ver" })).status, 403);
  assert.equal((await api.read("compras", { method: "POST", payload, site: "https://outra-origem.test" })).status, 403);
  const resp = await api.read("compras", { method: "POST", payload });
  assert.equal(resp.status, 201);
  assert.deepEqual(await resp.json(), { state: "confirmed", id: "12345" });
  assert.deepEqual(await (await api.read("compras", { method: "POST", payload })).json(), { state: "confirmed", id: "12345" });
  assert.equal((await api.read("compras", { method: "POST", payload: { ...payload, pedido: { ...purchase, referencia: "outra" } } })).status, 409);
  assert.equal((await api.read("compras/envios/" + requestId, { user: 21 })).status, 404);
  assert.equal((await api.read("compras/envios/" + requestId)).status, 200);
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].path, "pedidos/compras");
  assert.equal(api.audit.length, 1);
});

test("um timeout bloqueia a repetição e uma recusa explícita permite corrigir o pedido", async t => {
  let calls = 0;
  const api = await startOrderApp(t, () => {
    if (++calls === 1) throw new Error("tempo esgotado");
    if (calls === 2) return new Response(null, { status: 400 });
    return Response.json({ data: { id: 989 } }, { status: 201 });
  });
  const request = () => ({ requestId: randomUUID(), pedido: sale });
  const unresolved = request();
  const grant = "bling.vendas.criar";
  const post = data => api.read("vendas", { method: "POST", grant, payload: data });
  assert.equal((await post(unresolved)).status, 502);
  assert.deepEqual(await (await api.read("vendas/envios/" + unresolved.requestId, { grant })).json(), { state: "uncertain" });
  assert.equal((await post(unresolved)).status, 409);
  const refused = request();
  assert.equal((await post(refused)).status, 422);
  assert.equal((await post(refused)).status, 201);
  assert.equal(calls, 3);
});

test("referências de compra respeitam o tipo fornecedor e retornam somente os dados utilizados pelo formulário", async t => {
  const api = await startOrderApp(t, () => Response.json({ data: [
    { id: 1, nome: "Fornecedor", numeroDocumento: "omitido", situacao: "A" },
    { id: 2, nome: "Desativado", situacao: "I" },
  ] }));
  const r = await api.read("compras/referencias/participantes?q=oficina");
  assert.deepEqual(await r.json(), { data: [{ id: "1", nome: "Fornecedor" }] });
  const url = new URL(api.calls[0].path, "https://local.test/");
  assert.equal(url.searchParams.get("idTipoContato"), "17");
});

test("edita apenas campos permitidos de uma venda em aberto com a versão atual", async t => {
  const row = { id: 40, data: sale.data, dataPrevista: sale.dataPrevista, observacoes: "Versão anterior", situacao: { valor: 0 } };
  const api = await startOrderApp(t, (_, options) => {
    if (options?.method === "PATCH") return new Response(null, { status: 204 });
    return Response.json({ data: row });
  });
  const grant = "bling.vendas.editar";
  const read = () => api.read("vendas/40/edicao", { grant });
  const patch = payload => api.read("vendas/40", { method: "PATCH", payload, grant });
  const first = await (await read()).json();
  row.observacoes = "Outro usuário editou";
  assert.equal((await patch({ versao: first.versao, dados: { observacoes: "Teste" } })).status, 409);
  const { versao } = await (await read()).json();
  assert.equal((await patch({ versao, dados: { situacao: 1 } })).status, 400);
  assert.equal((await patch({ versao, dados: { observacoes: "Teste" } })).status, 200);
  const writes = api.calls.filter(call => call.options?.method === "PATCH");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].options.body, { observacoes: "Teste" });
});

const mysqlUrl = process.env.BLING_TEST_MYSQL_URL;
test("a tabela de envios é aditiva e persiste recibos de pedidos entre reinicializações", { skip: !mysqlUrl }, async t => {
  const dbURL = new URL(mysqlUrl);
  assert.equal(dbURL.pathname, "/rodrinox_bling_test");
  assert.ok(["127.0.0.1", "localhost"].includes(dbURL.hostname));
  const connection = await mysql.createConnection(mysqlUrl);
  t.after(() => connection.end());
  const q = async (...args) => (await connection.execute(...args))[0];
  const id = randomUUID();
  const first = await startOrderApp(t, () => Response.json({ data: { id: 728 } }, { status: 201 }), q);
  const replay = await startOrderApp(t, () => assert.fail("Não reenviar ao Bling"), q);
  const command = { method: "POST", payload: { requestId: id, pedido: purchase } };
  assert.equal((await first.read("compras", command)).status, 201);
  assert.equal((await replay.read("compras", command)).status, 200);
  assert.deepEqual(await (await replay.read("compras/envios/" + id)).json(), { state: "confirmed", id: "728" });
});
