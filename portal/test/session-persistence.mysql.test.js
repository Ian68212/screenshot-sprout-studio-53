import test from "node:test";
import assert from "node:assert/strict";
import { renewSession, sessionPolicy } from "../src/session-persistence.js";

test("MySQL: renovação mantém token, não ressuscita sessões e respeita revogação", {
  skip: !process.env.SESSION_TEST_MYSQL_URL && "requer MariaDB descartável",
}, async () => {
  const { default: mysql } = await import("mysql2/promise");
  const db = await mysql.createConnection(process.env.SESSION_TEST_MYSQL_URL);
  try {
    await db.query("CREATE TEMPORARY TABLE usuarios (id INT PRIMARY KEY, ativo TINYINT, bloqueado_ate DATETIME NULL)");
    await db.query("CREATE TEMPORARY TABLE sessoes (token_hash VARCHAR(64) PRIMARY KEY, usuario_id INT, expira_em DATETIME)");
    await db.query("INSERT INTO usuarios VALUES (1,1,NULL),(2,0,NULL),(3,1,DATE_ADD(NOW(), INTERVAL 1 HOUR))");
    await db.query("INSERT INTO sessoes VALUES ('vigente',1,DATE_ADD(NOW(),INTERVAL 1 MINUTE)),('vencido',1,DATE_SUB(NOW(),INTERVAL 1 MINUTE)),('desativado',2,DATE_ADD(NOW(),INTERVAL 1 MINUTE)),('bloqueado',3,DATE_ADD(NOW(),INTERVAL 1 MINUTE))");
    const execute = async (sql, params) => (await db.execute(sql, params))[0];
    const policy = sessionPolicy({});
    assert.equal((await renewSession(execute, "vigente", policy)).affectedRows, 1);
    const [rows] = await db.query("SELECT TIMESTAMPDIFF(SECOND,NOW(),expira_em) segundos FROM sessoes WHERE token_hash='vigente'");
    assert.ok(rows[0].segundos >= policy.seconds - 5);
    assert.equal((await renewSession(execute, "vigente", policy)).affectedRows, 0);
    for (const token of ["vencido", "desativado", "bloqueado", "inexistente"])
      assert.equal((await renewSession(execute, token, policy)).affectedRows, 0);
    await db.query("DELETE FROM sessoes WHERE token_hash='vigente'");
    assert.equal((await renewSession(execute, "vigente", policy)).affectedRows, 0);
  } finally { await db.end(); }
});
