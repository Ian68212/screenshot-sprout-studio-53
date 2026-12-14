import test from "node:test";
import assert from "node:assert/strict";
import { sessionPolicy, cookieOptions, shouldRenew, renewSession } from "../src/session-persistence.js";

test("sessão persistente de 30 dias com limite de configuração", () => {
  assert.deepEqual(sessionPolicy({ SESSION_HOURS: "8" }), { seconds: 2592000, renewAfter: 3600 });
  assert.deepEqual(sessionPolicy({ SESSION_IDLE_HOURS: "1" }), { seconds: 3600, renewAfter: 900 });
  assert.equal(sessionPolicy({ SESSION_IDLE_HOURS: "9999" }).seconds, 2592000);
  assert.equal(sessionPolicy({ SESSION_IDLE_HOURS: "NaN" }).seconds, 2592000);
});

test("renovação sem escrita a cada requisição e sem aceitar sessão vencida", () => {
  const policy = sessionPolicy({});
  assert.equal(shouldRenew(policy.seconds - 1, policy), false);
  assert.equal(shouldRenew(policy.seconds - 3600, policy), true);
  assert.equal(shouldRenew(10, policy), true);
  assert.equal(shouldRenew(0, policy), false);
  assert.equal(shouldRenew(-1, policy), false);
  assert.equal(shouldRenew(NaN, policy), false);
});

test("cookie persistente e protegido, sem ampliar domínio", () => {
  assert.deepEqual(cookieOptions(7200000, { NODE_ENV: "production" }), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/colaborador", maxAge: 7200000,
  });
});

test("SQL de renovação condiciona a escrita a token vigente e usuário ativo", async () => {
  const policy = sessionPolicy({});
  const result = await renewSession(async (sql, args) => {
    assert.match(sql, /UPDATE sessoes x JOIN usuarios u/);
    assert.match(sql, /x\.token_hash=\? AND x\.expira_em>NOW\(\)/);
    assert.match(sql, /u\.ativo=1 AND \(u\.bloqueado_ate IS NULL OR u\.bloqueado_ate<=NOW\(\)\)/);
    assert.deepEqual(args, [2592000, "token-hash", 2588400]);
    return { affectedRows: 0 };
  }, "token-hash", policy);
  assert.equal(result.affectedRows, 0);
});

test("falha no banco é propagada e não convertida em token revogado", async () => {
  await assert.rejects(renewSession(async () => { throw new Error("database offline"); }, "token-hash", sessionPolicy({})), /database offline/);
});
