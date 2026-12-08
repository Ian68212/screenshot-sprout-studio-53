import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mountBlingPhotos } from "../src/bling-photo-routes.js";

test("envio de foto exige a conexão corporativa, a origem do portal e a OS correta", async () => {
  const app = express();
  let connected = false, ran = false, role = "operador";
  const requested = [];
  mountBlingPhotos(app, {
    guard: (permission, handler) => [(req, res, next) => {
      assert.equal(permission, "bling.vendas.editar_os"); req.usuario = { id: 7, perfil: role }; next();
    }, handler],
    ready: async () => ({ disponivel: connected, perfil: connected, navegador: false }),
    lock: async (_, action) => action(),
    request: async path => { requested.push(path); return Response.json({ data: { id: 23, numero: 131 } }); },
    run: () => { ran = true; throw Error(); }, q: async () => [], audit: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/ordens-servico/";
  const upload = async (numero, origin) => {
    const body = new FormData();
    // A valid PNG, used only in the isolated test.
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/T1sAAAAASUVORK5CYII=", "base64");
    body.append("arquivo", new Blob([png], { type: "image/png" }), "teste.png");
    return fetch(base + "23/fotos-bling?numero=" + numero, { method: "POST", headers: { Origin: origin }, body });
  };
  try {
    assert.deepEqual(await (await fetch(base + "conexao-fotos")).json(), { disponivel: false });
    role = "admin";
    assert.equal((await (await fetch(base + "conexao-fotos")).json()).perfil, false);
    assert.equal((await upload("131", "https://rodrinoxpro.com.br")).status, 503);
    connected = true;
    assert.equal((await upload("131", "https://example.org")).status, 403);
    assert.equal((await upload("132", "https://rodrinoxpro.com.br")).status, 409);
    assert.deepEqual(requested, ["ordens/servico/23"]); assert.equal(ran, false);
    assert.equal((await upload("131", "https://rodrinoxpro.com.br")).status, 502);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
