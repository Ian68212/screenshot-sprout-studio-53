import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { once } from "node:events";
import express from "express";

test("pré-cadastro aceita itens extensos com e sem prefixo Nitro, mantendo os demais limites", async t => {
  const app = express();
  const source = await fs.readFile(new URL("../src/server.js", import.meta.url), "utf8");
  // Execute the production parser registrations without starting database-backed
  // routes, workers or the full portal. This catches registration/order regressions.
  const start = source.indexOf("// Rich invoice item drafts");
  const end = source.indexOf("app.use(cookieParser());", start);
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), { app, express, BASE: "/colaborador", Buffer });
  app.use((req, res) => res.json({ received: req.body?.padding?.length || 0 }));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.type }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const route = "/api/erp-historico/fiscal/central/preparacoes";
  const payload = JSON.stringify({ padding: "x".repeat(120 * 1024) });
  const send = (path, body = payload, method = "POST") => fetch(origin + path, {
    method, headers: { "Content-Type": "application/json" }, body,
  });
  for (const prefix of ["/colaborador", ""]) {
    const response = await send(prefix + route);
    assert.equal(response.status, 200, prefix + route);
    assert.equal((await response.json()).received, 120 * 1024);
  }
  for (const path of ["/colaborador/api/other", "/api/other", route + "/other"]) {
    const response = await send(path);
    assert.equal(response.status, 413, path);
    await response.text();
  }
  const wrongMethod = await send(route, payload, "PUT");
  assert.equal(wrongMethod.status, 413);
  await wrongMethod.text();
  const excessive = await send(route, JSON.stringify({ padding: "x".repeat(2 * 1024 * 1024) }));
  assert.equal(excessive.status, 413);
  await excessive.text();
  const malformed = await send(route, "{invalid");
  assert.equal(malformed.status, 400);
  await malformed.text();
});
