import assert from "node:assert/strict";
import { once } from "node:events";
import { gzipSync } from "node:zlib";
import test from "node:test";
import express from "express";
import mysql from "mysql2/promise";
import { createNfeOpsTable } from "../migrations/20261201-bling-nfe-ops.js";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { mountBlingOutgoingNfe } from "../src/bling-nfe-routes.js";
import { filterOutgoing, nfeOutFilters, nfeOutRow, NFE_STATUS } from "../src/bling-nfe-saidas.js";

const key = "3".repeat(44);
const invoice = { id: 20, tipo: 1, numero: "000456", dataEmissao: "2026-11-25 15:00:00",
  situacao: 6, contato: { nome: "Oficina São José", numeroDocumento: "01.234.567/0001-89" }, loja: { id: 10 }, chaveAcesso: key };
const cancelled = { ...invoice, id: 21, numero: "000448", situacao: 2, dataEmissao: "2026-11-19 08:00:00" };
const range = "de=2026-10-31&ate=2026-11-30";

test("mapeia situações e pesquisa registros por nome, documento e número com zeros", () => {
  assert.equal(NFE_STATUS[6], "Emitida DANFE");
  assert.equal(nfeOutRow(invoice).valorCentavos, null);
  assert.equal(nfeOutRow({ ...invoice, valorNota: 1234.56 }).valorCentavos, 123456);
  assert.equal(nfeOutRow({ ...invoice, tipo: 0 }), null);
  const source = [nfeOutRow(invoice), nfeOutRow(cancelled)];
  for (const q of ["456", "000456"]) assert.deepEqual(filterOutgoing(source, { q }).map(row => row.id), ["20"]);
  for (const q of ["sao josé", "01.234.567/0001-89"]) assert.equal(filterOutgoing(source, { q, canal: "10" }).length, 2);
  assert.equal(nfeOutFilters({ situacao: "1" }).pagina, 1);
  assert.equal(nfeOutFilters({ situacao: "2" }), null);
  assert.equal(nfeOutFilters({ de: "2020-01-01", ate: "2026-11-30" }), null);
});

async function startApp(t, upstream, detail = async (_resource, id) => ({ data: { ...invoice, id: Number(id), valorNota: 1234.56 } })) {
  const app = express();
  app.use(express.json());
  const cache = new Map();
  const operations = new Map();
  const requestLog = [];
  mountBlingOutgoingNfe(app, {
    guard: (permission, handler) => (req, res, next) => {
      if (req.get("x-test-permission") !== permission) return res.sendStatus(403);
      req.usuario = { id: 4 };
      Promise.resolve(handler(req, res)).catch(next);
    },
    request: async (path, options) => {
      requestLog.push([path, options]);
      return upstream(path, options);
    },
    cachedDetail: detail,
    readStored: async key => cache.get(key),
    saveStored: async (key, result) => cache.set(key, result),
    q: async (sql, args = []) => {
      if (sql.includes("CREATE TABLE")) return;
      if (sql.startsWith("SELECT")) {
        return [...operations.values()].filter(row => row.record === args[0] &&
          (args[1] === "gerar" ? row.operation === "gerar" : row.operation !== "gerar"));
      }
      if (sql.startsWith("INSERT")) {
        operations.set(args[0] + args[1], { operation: args[0], record: args[1], state: "pending" });
      } else if (sql.startsWith("UPDATE")) {
        Object.assign(operations.get(args[2] + args[3]), { state: args[0], nfe_id: args[1] });
      } else if (sql.startsWith("DELETE")) operations.delete(args[0] + args[1]);
      else assert.fail(sql);
    },
    lock: async (_id, run) => run(),
    configured: () => true,
    audit: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {
    requestLog,
    call: (path = "", { permission = "ver", body, origin = "https://rodrinoxpro.com.br" } = {}) =>
      fetch("http://127.0.0.1:" + server.address().port + "/fiscal/saidas" + path, {
        method: body ? "POST" : "GET",
        headers: { "x-test-permission": "bling.fiscal." + permission, Origin: origin, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

test("a listagem do período busca canceladas separadamente, reaproveita cache e preenche valores pelos detalhes", async t => {
  const api = await startApp(t, path => Response.json({ data: path.includes("situacao=2") ? [cancelled] : [invoice] }));
  const list = await (await api.call("?" + range)).json();
  assert.equal(list.quantidade, 2);
  assert.deepEqual(list.data.map(row => row.situacao), [6, 2]);
  assert.deepEqual(list.valores, { 20: null, 21: null });
  assert.equal((await (await api.call("?" + range + "&q=448")).json()).quantidade, 1);
  assert.equal(api.requestLog.length, 2);
  assert.equal((await (await api.call("/valores?ids=20,21")).json()).data[20], 123456);
  assert.equal((await api.call("/valores?ids=externo")).status, 400);
});

test("consolida DANFEs e exporta XML em lote pelo identificador oficial da NF-e", async t => {
  const example = await PDFDocument.create();
  example.addPage();
  const pdf = Buffer.from(await example.save());
  const api = await startApp(t, path => {
    if (path.startsWith("nfe/documento/")) {
      const content = path.endsWith("pdf") ? pdf : Buffer.from('<?xml version="1.0"?><nfeProc/>');
      return Response.json({ data: [{ conteudo: gzipSync(content).toString("base64") }] });
    }
    return Response.json({ data: path.endsWith("/20") ? invoice : { ...cancelled, chaveAcesso: "2".repeat(44) } });
  });
  const get = (formato, permission = "exportar") => api.call("/documentos", { permission, body: { ids: ["20", "21"], formato } });
  assert.equal((await get("pdf", "ver")).status, 403);
  const combined = await get("pdf");
  assert.equal(combined.status, 200);
  assert.equal((await PDFDocument.load(new Uint8Array(await combined.arrayBuffer()))).getPageCount(), 2);
  const zipped = await get("xml");
  assert.equal(zipped.status, 200);
  assert.equal(Object.keys(unzipSync(new Uint8Array(await zipped.arrayBuffer()))).length, 2);
});

test("transmissão exige origem, permissão e nota de saída pendente e bloqueia reenvio incerto", async t => {
  const api = await startApp(t, (path, options) => {
    if (options?.method === "POST") throw new Error("timeout");
    return Response.json({ data: { ...invoice, situacao: 1 } });
  });
  const send = (permission, origin) => api.call("/enviar/20", { permission, origin, body: { confirmar: true } });
  assert.equal((await send("ver")).status, 403);
  assert.equal((await send("enviar", "https://external.test")).status, 403);
  assert.equal((await send("enviar")).status, 502);
  assert.equal((await send("enviar")).status, 409);
  assert.equal((await api.call("/excluir/20", { permission: "excluir", body: { confirmar: true } })).status, 409);
  assert.deepEqual(api.requestLog.filter(call => call[1]?.method === "POST").map(call => call[0]), ["nfe/20/enviar?enviarEmail=false"]);
});

test("gerar a partir de pedido reaproveita o registro da operação e não chama a SEFAZ", async t => {
  const api = await startApp(t, (path, options) => options?.method
    ? Response.json({ idNotaFiscal: 43 }, { status: 201 })
    : Response.json({ data: { id: 32, numero: "7", notaFiscal: { id: 0 } } }));
  const generate = () => api.call("/gerar/32", { permission: "incluir", body: { confirmar: true } });
  assert.deepEqual(await (await generate()).json(), { estado: "confirmado", id: "43" });
  assert.deepEqual(await (await generate()).json(), { estado: "confirmado", id: "43", repetido: true });
  assert.deepEqual(api.requestLog.map(call => call[0]), ["pedidos/vendas/32", "pedidos/vendas/32/gerar-nfe"]);
});

const mysqlUrl = process.env.BLING_TEST_MYSQL_URL;
test("a migração fiscal é reexecutável e mantém uma única tentativa por operação e documento", { skip: !mysqlUrl }, async t => {
  const url = new URL(mysqlUrl);
  assert.equal(url.pathname, "/rodrinox_bling_test");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  const db = await mysql.createConnection(mysqlUrl);
  t.after(() => db.end());
  const record = String(Date.now());
  await db.execute(createNfeOpsTable);
  await db.execute("INSERT INTO rp_bling_nfe_ops(operation,record_id,user_id) VALUES ('enviar',?,7)", [record]);
  await db.execute(createNfeOpsTable);
  const [[row]] = await db.execute("SELECT operation,state FROM rp_bling_nfe_ops WHERE record_id=? AND operation IN ('enviar','excluir') ORDER BY operation=? DESC LIMIT 1", [record, "enviar"]);
  assert.deepEqual(row, { operation: "enviar", state: "pending" });
  await assert.rejects(db.execute("INSERT INTO rp_bling_nfe_ops(operation,record_id,user_id) VALUES ('enviar',?,9)", [record]), { code: "ER_DUP_ENTRY" });
});
