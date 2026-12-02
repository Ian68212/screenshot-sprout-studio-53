import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { listAllServiceOrders, matchServiceOrders, serviceListTotals } from "../public/homologacao/ordem-servico-lista.js";
import { mountServiceOrders } from "../src/bling-service-order-routes.js";

test("totals use all pages and local search criteria stay out of the ERP query", async () => {
  const requests = [];
  const rows = await listAllServiceOrders(async path => {
    const params = new URLSearchParams(path.split("?")[1]);
    requests.push(Object.fromEntries(params));
    return params.get("pagina") === "1"
      ? { data: [{ id: 11, total: 10.10 }], hasMore: true }
      : { data: [{ id: 12, total: 20.20 }], hasMore: false };
  }, new URLSearchParams("busca=loja&tecnico=Paulo&situacao=3"), () => true, () => {}, false);
  assert.deepEqual(requests, [
    { situacao: "3", pagina: "1", limite: "100" },
    { situacao: "3", pagina: "2", limite: "100" },
  ]);
  assert.deepEqual(serviceListTotals(rows), { quantity: 2, amount: 30.30 });
  assert.deepEqual(serviceListTotals([{ total: null }]), { quantity: 1, amount: null });
});

test("contact search and shop, technician, origin, parts and service filters compose together", async () => {
  const rows = [11, 12, 13].map(id => ({ id, numero: id, contato: { id: id === 13 ? 88 : 99, nome: "Arcos Dourados" } }));
  const reads = [];
  const filters = new URLSearchParams({ busca: "42.591.651/0692-67", loja: "3", tecnico: "Andre", origem: "wla", peca: "5773", servico: "revisão" });
  const matching = await matchServiceOrders({
    rows, filters, active: () => true, progress() {},
    detail: async id => ({
      loja: { id: id === 11 ? 3 : 4 }, tecnicos: [{ nome: "André" }], equipamento: "WLA",
      pecas: [{ produto: { codigo: "5773" } }], servicos: [{ produto: { descricao: "Revisão técnica" } }],
    }),
    contact: async id => {
      reads.push(id);
      return { numeroDocumento: id === "99" ? "42591651069267" : "00000000000000" };
    },
  });
  assert.deepEqual(matching.map(row => row.id), [11]);
  assert.deepEqual(reads, ["99", "88"]);
});

test("exclusion requires an authorized request and preserves orders with local links or attachments", async t => {
  const app = express();
  app.use(express.json());
  const removed = [];
  const audited = [];
  mountServiceOrders(app, {
    guard: (permission, handler) => [(req, res, next) => {
      if (req.get("X-Permission") !== permission) return res.sendStatus(403);
      req.usuario = { id: 1 };
      Promise.resolve(handler(req, res)).catch(next);
    }],
    request: async (path, options) => {
      const id = Number(path.split("/").at(-1));
      if (options?.method === "DELETE") { removed.push(id); return new Response(null, { status: 204 }); }
      return Response.json({ data: { id, contato: { id: 6 } } });
    },
    configured: () => true,
    lock: (key, action) => action(),
    invalidate: async () => {},
    audit: async (...fields) => audited.push(fields),
    q: async (sql, [id]) => (sql.includes("cp_ordens_servico") && id === "11")
      || (sql.includes("rp_os_anexos") && id === "12") ? [{ id: 1 }] : [],
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  function remove(id, permission = "bling.vendas.excluir_os", confirmation = id) {
    return fetch("http://127.0.0.1:" + server.address().port + "/ordens-servico/" + id, {
      method: "DELETE", body: JSON.stringify({ confirmar: confirmation }),
      headers: { "Content-Type": "application/json", Origin: "https://rodrinoxpro.com.br", "X-Permission": permission },
    });
  }
  assert.equal((await remove("13", "bling.vendas.editar_os")).status, 403);
  assert.equal((await remove("13", undefined, "12")).status, 400);
  assert.equal((await remove("11")).status, 409);
  assert.equal((await remove("12")).status, 409);
  assert.deepEqual(await (await remove("13")).json(), { ok: true });
  assert.deepEqual(removed, [13]);
  assert.deepEqual(audited, [[1, "ordensServico", "13", "DELETE", ["exclusao"]]]);
});
