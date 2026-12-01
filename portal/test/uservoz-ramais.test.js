import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { exigir } from "../src/auth.js";
import { pool } from "../src/db.js";
import ramaisRouter, { abrirMeuWebphone, assinarMeuRamal, consultarMeuRamal } from "../src/uservoz-ramais.js";

test("ramal pronto só aparece no discador após o vínculo com seu colaborador ativo", async t => {
  const users = new Map([
    [1, { id: 1, nome: "Admin", ativo: 1, perfil: "admin" }],
    [2, { id: 2, nome: "Colaborador", ativo: 1, perfil: "colaborador" }],
    [3, { id: 3, nome: "Outro", ativo: 1, perfil: "colaborador" }],
  ]);
  const ramais = new Map([["100", {
    numero: "100", usuario_id: 1, usuario_sip: "teste-100", ativo: 1, senha_sip_cifrada: "fixture",
  }]]);
  const link = numero => `https://suite.uservoz.com.br/suite/softphone_web.php?token=fixture&ramal=teste-${numero}`;
  const ambiente = {
    USERVOZ_CREDENTIAL_KEY: "ab".repeat(32),
    USERVOZ_WEBPHONE_100_URL: link("100"),
    USERVOZ_WEBPHONE_101_URL: "",
    USERVOZ_DISCADOR_FIXO: "1",
  };
  const anterior = Object.fromEntries(Object.keys(ambiente).map(nome => [nome, process.env[nome]]));
  Object.assign(process.env, ambiente);
  t.after(() => {
    for (const [nome, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });

  const execute = async (sql, params = []) => {
    if (sql.startsWith("CREATE TABLE") || sql.startsWith("INSERT INTO auditoria")) return [{}];
    if (sql.startsWith("SHOW COLUMNS")) return [[{}]];
    if (sql.startsWith("SELECT usuario_sip")) return [[ramais.get(params[0])].filter(Boolean)];
    if (sql.startsWith("SELECT ativo FROM usuarios")) return [[users.get(params[0])].filter(Boolean)];
    if (sql.startsWith("SELECT id, nome, ativo")) return [[...users.values()]];
    if (sql.startsWith("SELECT numero, usuario_id")) return [[...ramais.values()].map(row => {
      const { senha_sip_cifrada, ...ramal } = row;
      return { ...ramal, tem_senha: Boolean(senha_sip_cifrada) };
    })];
    if (sql.includes("WHERE r.usuario_id = ?")) {
      assert.match(sql, /JOIN usuarios u ON u\.id = r\.usuario_id AND u\.ativo = 1/);
      return [[...ramais.values()].filter(row =>
        row.usuario_id === params[0] && row.ativo && row.senha_sip_cifrada && users.get(row.usuario_id)?.ativo)];
    }
    if (sql.startsWith("SELECT r.numero, u.nome") || sql.startsWith("SELECT r.usuario_sip AS identificadorSip")) {
      assert.match(sql, /JOIN usuarios u ON u\.id = r\.usuario_id/);
      return [[...ramais.values()].filter(row => row.ativo && users.get(row.usuario_id)?.ativo)
        .map(row => ({ numero: row.numero, nome: users.get(row.usuario_id).nome, identificadorSip: row.usuario_sip }))];
    }
    if (/^(INSERT INTO|UPDATE) uservoz_ramais/.test(sql)) {
      const [usuario_id, usuario_sip, senha_sip_cifrada, link_webphone_cifrado, ativo] =
        sql.startsWith("INSERT") ? params.slice(1) : params;
      const numero = sql.startsWith("INSERT") ? params[0] : params[5];
      ramais.set(numero, { numero, usuario_id, usuario_sip, senha_sip_cifrada, link_webphone_cifrado, ativo });
      return [{}];
    }
    assert.fail(`Consulta inesperada no teste: ${sql}`);
  };
  t.mock.method(pool, "execute", execute);
  t.mock.method(pool, "getConnection", async () => ({
    execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
  }));

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.usuario = users.get(Number(req.get("X-Test-User"))); next(); });
  app.use("/ramais", ramaisRouter);
  app.get("/meu-ramal", exigir("painel"), consultarMeuRamal);
  app.put("/assinar", exigir("painel"), assinarMeuRamal);
  app.get("/webphone", exigir("painel"), abrirMeuWebphone);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));

  const request = (user, path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: body ? "PUT" : "GET", redirect: "manual",
    headers: { "X-Test-User": String(user), "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reserva = { usuarioId: null, usuarioSip: "teste-101", senha: "senha-ficticia", ativo: true };
  assert.equal((await request(1, "/ramais/101", reserva)).status, 422);
  assert.equal((await request(1, "/ramais/101", { ...reserva, linkWebphone: link("100") })).status, 422);
  assert.equal((await request(1, "/ramais/101", { ...reserva, linkWebphone: link("101") })).status, 200);
  assert.equal(ramais.get("101").usuario_id, null);
  assert.equal(ramais.get("101").ativo, 1);
  assert.notEqual(ramais.get("101").link_webphone_cifrado, link("101"));
  const cadastro = await (await request(1, "/ramais")).json();
  assert.equal(cadastro.ramais.find(row => row.numero === "101").tem_webphone, true);
  assert.doesNotMatch(JSON.stringify(cadastro), /fixture|senha_sip_cifrada|link_webphone_cifrado/);
  assert.equal((await request(2, "/ramais")).status, 403);
  assert.equal((await request(2, "/webphone")).status, 404);
  const registro = {
    metodo: "REGISTER", uri: "sip:suite.uservoz.com.br", realm: "discador",
    algoritmo: "MD5", nonce: "challenge-101",
  };
  assert.equal((await request(0, "/assinar", registro)).status, 401);
  assert.equal((await request(2, "/assinar", registro)).status, 404);
  assert.equal((await request(1, "/webphone")).headers.get("location"), link("100"));
  assert.deepEqual((await (await request(1, "/meu-ramal")).json()).ramais.map(row => row.numero), ["100"]);

  assert.equal((await request(1, "/ramais/101", { ...reserva, usuarioId: 2, senha: "" })).status, 200);
  const discador = await request(2, "/webphone");
  assert.equal(discador.status, 303);
  assert.equal(discador.headers.get("location"), link("101"));
  assert.equal(discador.headers.get("cache-control"), "no-store");
  assert.equal((await request(3, "/webphone")).status, 404);
  assert.equal((await request(3, "/assinar", registro)).status, 404);
  assert.equal((await request(2, "/assinar", { ...registro, realm: "outro-provedor" })).status, 422);
  assert.equal((await request(2, "/assinar", { ...registro, uri: "sip:outro.exemplo" })).status, 422);
  const assinada = await request(2, "/assinar", { ...registro, usuarioSip: "teste-100" });
  assert.equal(assinada.status, 200);
  assert.equal(assinada.headers.get("cache-control"), "no-store");
  const md5 = valor => createHash("md5").update(valor).digest("hex");
  assert.deepEqual(await assinada.json(), {
    assinatura: md5(md5("teste-101:discador:senha-ficticia") + ":challenge-101:" + md5("REGISTER:sip:suite.uservoz.com.br")),
  });
  assert.deepEqual((await (await request(1, "/meu-ramal")).json()).ramais.map(row => row.numero), ["100", "101"]);

  assert.equal((await request(1, "/ramais/101", { ...reserva, senha: "" })).status, 200);
  assert.equal((await request(2, "/webphone")).status, 404);
  assert.equal((await request(2, "/assinar", registro)).status, 404);
  assert.deepEqual((await (await request(1, "/meu-ramal")).json()).ramais.map(row => row.numero), ["100"]);
});
