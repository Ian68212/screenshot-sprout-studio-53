import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";

test("autenticação híbrida preserva o cadastro e revoga sessões ao trocar credenciais", {
  skip: process.env.AUTH_INTEGRATION_TEST !== "1" && "Requer banco descartável rodrinox_auth_test com o esquema anterior",
}, async (t) => {
  assert.equal(process.env.DB_HOST, "127.0.0.1");
  assert.equal(process.env.DB_NAME, "rodrinox_auth_test");
  const { default: app } = await import("../src/server.js");
  const { pool, q } = await import("../src/db.js");
  const { login, COOKIE } = await import("../src/auth.js");
  const { MAX_TENTATIVAS } = await import("../src/permissions.js");
  const { EmailAuthUnavailableError } = await import("../src/hostinger-auth.js");
  const server = http.createServer(app).listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/colaborador/";
  const chamar = (url, { cookie, method = "GET", body, origin, appDevice } = {}) => fetch(base + url, {
    method, redirect: "manual", headers: {
      "X-Portal": "1", "Content-Type": "application/json", ...(appDevice ? { "User-Agent": "RodrinoxDevice/1" } : {}), ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookieDe = (response) => response.headers.get("set-cookie")?.split(";")[0];
  const entrar = (identificador, senha) => chamar("api/login", { method: "POST", body: { identificador, senha } });
  const caixaAdmin = "admin-teste@rodrinoxpro.com.br";
  const caixaMatheus = "matheus-teste@rodrinoxpro.com.br";
  const senhaAntiga = "Senha provisória 1";
  const senhaNova = "Senha definitiva 2";
  const provisoria = "Senha provisória 3";
  let senhaDaHostinger = "Senha IMAP atual";
  const validarImap = async (_email, senha) => senha === senhaDaHostinger;

  // A conta é inserida com as colunas do esquema anterior, antes do primeiro login.
  const admin = await q("INSERT INTO usuarios (nome,email,senha_hash,perfil) VALUES (?,?,?,'admin')",
    ["Admin Teste", caixaAdmin, "hash-legado"]);
  const sessaoAdmin = await login(caixaAdmin, senhaDaHostinger, "127.0.0.1", validarImap);
  const adminCookie = COOKIE + "=" + sessaoAdmin.token;
  assert.equal((await chamar("painel/oficial/", { cookie: adminCookie })).status, 200);
  const [adminDepois] = await q("SELECT id,senha_hash FROM usuarios WHERE email=?", [caixaAdmin]);
  assert.equal(adminDepois.id, admin.insertId);
  assert.equal(adminDepois.senha_hash, "hash-legado");

  const criar = (username) => chamar("api/admin/usuarios", {
    method: "POST", cookie: adminCookie, body: { nome: "Matheus Teste", username, senha: senhaAntiga },
  });
  const cadastro = await criar("matheus.silva");
  assert.equal(cadastro.status, 200);
  const { id } = await cadastro.json();
  assert.equal((await criar("MATHEUS.SILVA")).status, 409);

  const loginInicial = await entrar("  Matheus.Silva  ", senhaAntiga);
  assert.equal(loginInicial.status, 200);
  const primeiroCookie = cookieDe(loginInicial);
  assert.equal((await (await chamar("api/eu", { cookie: primeiroCookie })).json()).senha_provisoria, true);
  assert.equal((await chamar("oficial/", { cookie: primeiroCookie })).status, 302);
  assert.equal((await chamar("api/tarefas/responsaveis", { cookie: primeiroCookie })).status, 403);

  const troca = await chamar("api/senha", {
    method: "POST", cookie: primeiroCookie, body: { atual: senhaAntiga, nova: senhaNova },
  });
  assert.equal(troca.status, 200);
  assert.equal((await chamar("api/eu", { cookie: primeiroCookie })).status, 401);
  const interno = cookieDe(troca);
  // Simula sessão legada perto do vencimento: a atividade renova o mesmo token.
  const hashInterno = crypto.createHash("sha256").update(interno.split("=")[1]).digest("hex");
  await q("UPDATE sessoes SET expira_em=DATE_ADD(NOW(), INTERVAL 1 MINUTE) WHERE token_hash=?", [hashInterno]);
  const renovada = await chamar("api/eu", { cookie: interno });
  assert.equal(renovada.status, 200);
  assert.equal(cookieDe(renovada), interno);
  assert.match(renovada.headers.get("set-cookie"), /HttpOnly/i);
  const [prazo] = await q("SELECT TIMESTAMPDIFF(SECOND,NOW(),expira_em) AS segundos FROM sessoes WHERE token_hash=?", [hashInterno]);
  assert.ok(prazo.segundos > 1800);
  const temporaria = cookieDe(await entrar("matheus.silva", senhaNova));
  const hashTemporaria = crypto.createHash("sha256").update(temporaria.split("=")[1]).digest("hex");
  await q("UPDATE sessoes SET expira_em=DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE token_hash=?", [hashTemporaria]);
  assert.equal((await chamar("api/eu", { cookie: temporaria })).status, 401);
  const outraSessao = cookieDe(await entrar("matheus.silva", senhaNova));
  assert.equal((await chamar("api/logout", { method: "POST", cookie: outraSessao })).status, 200);
  assert.equal((await chamar("api/eu", { cookie: outraSessao })).status, 401);
  assert.equal((await chamar("oficial/", { cookie: interno })).status, 200);
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const der = publicKey.export({ type: "spki", format: "der" });
  const deviceId = crypto.createHash("sha256").update(der).digest("hex");
  const appPost = (path, body, cookie) => chamar("api/" + path, { method: "POST", body, cookie, appDevice: true });
  const deviceLogin = () => appPost("login", {
    identificador: "matheus.silva", senha: senhaNova, chaveDispositivo: der.toString("base64"),
  });
  const renovarApp = async () => {
    const desafioResponse = await appPost("sessao-app/desafio", { id: deviceId });
    assert.equal(desafioResponse.status, 200);
    const { desafio } = await desafioResponse.json();
    const assinatura = crypto.sign("sha256",
      Buffer.from(`rodrinoxpro:sessao-app:v1:${deviceId}:${desafio}`), privateKey).toString("base64");
    const dados = { id: deviceId, desafio, assinatura };
    const resposta = await appPost("sessao-app/renovar", dados);
    assert.equal(resposta.status, 200);
    assert.equal((await appPost("sessao-app/renovar", dados)).status, 401);
    return cookieDe(resposta);
  };
  const sessaoAppOriginal = cookieDe(await deviceLogin());
  assert.ok(sessaoAppOriginal);
  const appRenovado = await renovarApp();
  assert.equal((await chamar("api/eu", { cookie: sessaoAppOriginal })).status, 401);
  assert.equal((await chamar("api/eu", { cookie: appRenovado })).status, 200);
  assert.equal((await appPost("logout", {}, appRenovado)).status, 200);
  assert.equal((await appPost("sessao-app/desafio", { id: deviceId })).status, 401);
  assert.ok(cookieDe(await deviceLogin()));
  const lista = await chamar("api/tarefas/responsaveis", { cookie: interno });
  assert.ok((await lista.json()).some(pessoa => pessoa.id === id && pessoa.email === null));
  assert.equal((await chamar("api/email-corporativo/minhas", { cookie: interno })).status, 403);
  assert.equal((await chamar("oficial/email-corporativo.html", { cookie: interno })).status, 403);
  assert.equal((await chamar("painel/oficial/", { cookie: interno })).status, 403);

  // Conferir as autorizações reais sem enviar operações ao ERP.
  const bling = (route, options = {}) => chamar("api/bling/" + route, { cookie: interno, ...options });
  const grant = botoes => chamar("api/menu/regras", { cookie: adminCookie, method: "PUT",
    body: { escopo: "usuario", alvo: String(id), botoes } });
  assert.deepEqual((await (await bling("acessos")).json()).resources, []);
  assert.equal((await bling("consulta/pagar")).status, 403);
  assert.equal((await grant({ "bling.financeiro.ver": true })).status, 200);
  assert.ok((await (await bling("acessos")).json()).resources.includes("pagar"));
  assert.equal((await bling("cadastros-oficiais/colaboradores")).status, 403);
  assert.equal((await bling("financeiro/pagar/exportar", { method: "POST", body: {}, origin: "https://rodrinoxpro.com.br" })).status, 403);
  assert.equal((await bling("financeiro/pagar/id-invalido/baixar", { method: "POST", body: {}, origin: "https://rodrinoxpro.com.br" })).status, 403);
  assert.equal((await grant({ "bling.financeiro.baixar": true })).status, 200);
  assert.equal((await bling("financeiro/pagar/id-invalido/baixar", { method: "POST", body: {}, origin: "https://rodrinoxpro.com.br" })).status, 400);

  const revogarTodas = () => chamar("api/admin/usuarios/" + id + "/revogar-sessoes", { method: "POST", cookie: adminCookie });
  assert.equal((await chamar("api/admin/usuarios/" + id + "/revogar-sessoes", { method: "POST", cookie: interno })).status, 403);
  assert.equal((await revogarTodas()).status, 200);
  assert.equal((await chamar("api/eu", { cookie: interno })).status, 401);
  assert.equal((await appPost("sessao-app/desafio", { id: deviceId })).status, 401);
  const editar = (body) => chamar("api/admin/usuarios/" + id, { method: "PATCH", cookie: adminCookie, body });
  assert.equal((await editar({ senha: provisoria })).status, 200);
  assert.equal((await appPost("sessao-app/desafio", { id: deviceId })).status, 401);
  assert.equal((await chamar("api/eu", { cookie: interno })).status, 401);
  for (let i = 0; i < MAX_TENTATIVAS; i++) assert.equal((await entrar("matheus.silva", senhaNova)).status, 401);
  assert.equal((await entrar("matheus.silva", provisoria)).status, 401);
  const [contaBloqueada] = await q("SELECT bloqueado_ate FROM usuarios WHERE id=?", [id]);
  assert.ok(contaBloqueada.bloqueado_ate > new Date());

  assert.equal((await editar({ senha: provisoria })).status, 200);
  const antesDaMigracao = cookieDe(await entrar("matheus.silva", provisoria));
  assert.ok(antesDaMigracao);
  assert.equal((await editar({ email: caixaMatheus })).status, 200);
  assert.equal((await chamar("api/eu", { cookie: antesDaMigracao })).status, 401);
  assert.equal((await entrar("matheus.silva", provisoria)).status, 401);
  const [migrada] = await q("SELECT id,perfil,username,senha_hash,senha_provisoria FROM usuarios WHERE id=?", [id]);
  assert.deepEqual(migrada, { id, perfil: "colaborador", username: "matheus.silva", senha_hash: null, senha_provisoria: 0 });
  assert.deepEqual(await login(caixaMatheus, provisoria, null, async () => { throw new EmailAuthUnavailableError(); }), { indisponivel: true });
  assert.ok((await login(caixaMatheus, senhaDaHostinger, null, validarImap)).token);
  const senhaAnterior = senhaDaHostinger;
  senhaDaHostinger = "Senha IMAP alterada";
  assert.equal(await login(caixaMatheus, senhaAnterior, null, validarImap), null);
  const sessaoCorporativa = await login(caixaMatheus, senhaDaHostinger, null, validarImap);
  const corporativo = COOKIE + "=" + sessaoCorporativa.token;
  assert.equal((await chamar("api/eu", { cookie: corporativo })).status, 200);
  assert.equal((await editar({ email: "" })).status, 400);
  assert.equal((await editar({ email: "", senha: provisoria })).status, 200);
  assert.equal((await chamar("api/eu", { cookie: corporativo })).status, 401);
  assert.equal((await entrar("matheus.silva", provisoria)).status, 200);
  const auditoria = await q("SELECT acao,detalhe FROM auditoria");
  assert.ok(auditoria.some(registro => registro.acao === "alterou_senha_interna"));
  assert.ok(auditoria.some(registro => registro.acao === "redefiniu_senha_interna"));
  assert.ok(!JSON.stringify(auditoria).includes(provisoria));
});
