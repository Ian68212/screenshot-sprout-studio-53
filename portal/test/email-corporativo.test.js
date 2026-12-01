import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { ImapFlow } from "imapflow";

test("login corporativo mantém caixas individuais isoladas e reconecta o IMAP", {
  skip: process.env.EMAIL_INTEGRATION_TEST !== "1" && "Requer o banco local descartável rodrinox_email_test",
}, async (t) => {
  assert.equal(process.env.DB_HOST, "127.0.0.1");
  assert.equal(process.env.DB_NAME, "rodrinox_email_test");
  process.env.EMAIL_CREDENTIALS_KEY = randomBytes(32).toString("hex");

  const { default: app } = await import("../src/server.js");
  const { pool, q } = await import("../src/db.js");
  const admin = { email: "admin@teste.invalid", senha: "senha IMAP administrador", perfil: "admin" };
  const frank = { email: "frank@teste.invalid", senha: "senha IMAP colaborador", perfil: "colaborador" };
  const senhas = new Map([admin, frank].map(conta => [conta.email, conta.senha]));
  for (const conta of [admin, frank]) {
    await q("INSERT INTO usuarios (nome,email,perfil) VALUES (?,?,?)", [conta.perfil, conta.email, conta.perfil]);
  }
  await q(`CREATE TABLE email_caixas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, endereco VARCHAR(254) NOT NULL UNIQUE, nome VARCHAR(120) NOT NULL,
    tipo ENUM('individual','compartilhada') NOT NULL, usuario_dono_id BIGINT NULL, ativo TINYINT(1) NOT NULL DEFAULT 1,
    cred_enc TEXT NULL, cred_iv VARCHAR(32) NULL, cred_tag VARCHAR(32) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`INSERT INTO email_caixas (endereco,nome,tipo,usuario_dono_id)
    SELECT email,nome,'individual',id FROM usuarios WHERE email=?`, [frank.email]);

  t.mock.method(ImapFlow.prototype, "connect", async function () {
    const { user, pass } = this.options.auth;
    if (senhas.get(user) !== pass) throw Object.assign(new Error("authentication failed"), { authenticationFailed: true });
    this.usable = true;
  });
  t.mock.method(ImapFlow.prototype, "logout", async function () { this.close(); });
  t.mock.method(ImapFlow.prototype, "close", function () { this.usable = false; });
  let tentativasFrank = 0;
  t.mock.method(ImapFlow.prototype, "list", async function () {
    const { user } = this.options.auth;
    if (user === frank.email && ++tentativasFrank === 1) {
      this.emit("error", Object.assign(new Error("conexão interrompida"), { code: "ECONNRESET" }));
      throw Object.assign(new Error("conexão interrompida"), { code: "NoConnection" });
    }
    return [{ path: "INBOX", name: user, specialUse: "\\Inbox" }];
  });

  const server = http.createServer(app).listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/colaborador/";
  const request = (path, cookie) => fetch(base + path, { headers: { Cookie: cookie }, redirect: "manual" });
  const login = async conta => {
    const response = await fetch(base + "api/login", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Portal": "1" },
      body: JSON.stringify({ identificador: conta.email, senha: conta.senha }),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };

  const [cookieAdmin, cookieFrank] = await Promise.all([login(admin), login(frank)]);
  const rows = await q("SELECT id,endereco,cred_enc,cred_iv,cred_tag FROM email_caixas ORDER BY endereco");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.ok(row.cred_enc);
    assert.equal(Buffer.from(row.cred_iv, "base64").length, 12);
    assert.equal(Buffer.from(row.cred_tag, "base64").length, 16);
    assert.notEqual(Buffer.from(row.cred_enc, "base64").toString(), senhas.get(row.endereco));
  }

  // Reexecuta a inicialização de autenticação como em um processo novo.
  const { ensureAuthSchema } = await import("../src/auth-schema.js?novo-processo");
  await ensureAuthSchema();
  assert.deepEqual(await q("SELECT id,endereco,cred_enc,cred_iv,cred_tag FROM email_caixas ORDER BY endereco"), rows);

  const emailAPI = "api/email-corporativo/";
  const caixas = await Promise.all([cookieAdmin, cookieFrank].map(async cookie => {
    const response = await request(emailAPI + "minhas", cookie);
    assert.equal(response.status, 200);
    return (await response.json()).caixas;
  }));
  assert.deepEqual(caixas.map(lista => lista.map(caixa => [caixa.endereco, caixa.conectado])), [
    [[admin.email, true]], [[frank.email, true]],
  ]);
  assert.ok(caixas.flat().every(caixa => !Object.keys(caixa).some(campo => campo.startsWith("cred_"))));
  const [caixaAdmin, caixaFrank] = caixas.flat();
  const [pastasAdmin, pastasFrank] = await Promise.all([caixaAdmin, caixaFrank].map(async (caixa, index) => {
    const response = await request(emailAPI + caixa.id + "/pastas", [cookieAdmin, cookieFrank][index]);
    assert.equal(response.status, 200);
    return (await response.json()).pastas[0].name;
  }));
  assert.deepEqual([pastasAdmin, pastasFrank], [admin.email, frank.email]);
  assert.equal(tentativasFrank, 2);
  assert.equal((await request(emailAPI + caixaFrank.id + "/pastas", cookieAdmin)).status, 404);
  assert.equal((await request(emailAPI + caixaAdmin.id + "/pastas", cookieFrank)).status, 404);
  assert.equal((await request("oficial/email-corporativo.html", cookieAdmin)).status, 200);
  assert.equal((await request("homologacao/email-corporativo.html", cookieFrank)).status, 200);

  const novaSessaoFrank = await login(frank);
  assert.notEqual(novaSessaoFrank, cookieFrank);
  assert.equal((await request(emailAPI + caixaFrank.id + "/pastas", novaSessaoFrank)).status, 200);
});
