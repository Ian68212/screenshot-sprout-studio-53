import assert from "node:assert/strict";
import test from "node:test";
import { createBlingRegistryTable } from "../migrations/20261130-bling-registry.js";
import mysql from "mysql2/promise";
import { normalizeCpf } from "../src/bling-catalog.js";

test("normaliza e verifica dígitos do CPF sem aceitar identificadores parecidos", () => {
  assert.equal(normalizeCpf("529.982.247-25"), "52998224725");
  assert.equal(normalizeCpf("529.982.247-26"), null);
  assert.equal(normalizeCpf("111.111.111-11"), null);
  assert.equal(normalizeCpf("529.982.247-25a"), null);
});

test("migração de vínculos é reexecutável, mantém dados existentes e evita duplicidades", {
  skip: !process.env.BLING_TEST_MYSQL_URL && "Requer o banco descartável rodrinox_bling_test",
}, async t => {
  const url = new URL(process.env.BLING_TEST_MYSQL_URL);
  assert.equal(url.pathname, "/rodrinox_bling_test");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  const db = await mysql.createConnection(url.href);
  t.after(() => db.end());
  await db.execute(createBlingRegistryTable);
  await db.execute("INSERT INTO rp_bling_contact_links(usuario_id,bling_contato_id,vinculado_por) VALUES (61,'71',81)");
  await db.execute(createBlingRegistryTable);
  const [[row]] = await db.execute("SELECT usuario_id,bling_contato_id,vinculado_por FROM rp_bling_contact_links WHERE usuario_id=61");
  assert.deepEqual(row, { usuario_id: 61, bling_contato_id: "71", vinculado_por: 81 });
  await assert.rejects(db.execute("INSERT INTO rp_bling_contact_links(usuario_id,bling_contato_id,vinculado_por) VALUES (62,'71',81)"),
    { code: "ER_DUP_ENTRY" });
});
