import { pool } from "./db.js";

let ready;

// O bloqueio é por banco e cobre o DDL em todos os processos do portal.
export function ensureAuthSchema() {
  if (!ready) ready = migrate().catch(error => { ready = null; throw error; });
  return ready;
}

async function migrate() {
  const connection = await pool.getConnection();
  let locked = false;
  try {
    const [[{ lockName }]] = await connection.query(
      "SELECT CONCAT('rodri-auth:', SHA1(DATABASE())) AS lockName",
    );
    const [[{ acquired }]] = await connection.execute("SELECT GET_LOCK(?, 20) AS acquired", [lockName]);
    if (Number(acquired) !== 1) throw new Error("Migração de autenticação em andamento.");
    locked = true;
    const [columns] = await connection.query("SHOW COLUMNS FROM usuarios");
    const [indexes] = await connection.query("SHOW INDEX FROM usuarios");
    const byName = new Map(columns.map(column => [column.Field, column]));
    const changes = [];
    if (byName.get("email")?.Null !== "YES") changes.push("MODIFY email VARCHAR(190) NULL");
    if (byName.get("senha_hash")?.Null !== "YES") changes.push("MODIFY senha_hash VARCHAR(100) NULL");
    if (!byName.has("username")) changes.push("ADD username VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NULL");
    if (!indexes.some(index => index.Key_name === "uk_usuarios_username")) changes.push("ADD UNIQUE KEY uk_usuarios_username (username)");
    if (!byName.has("senha_provisoria")) changes.push("ADD senha_provisoria TINYINT(1) NOT NULL DEFAULT 0");
    if (!byName.has("auth_revision")) changes.push("ADD auth_revision INT UNSIGNED NOT NULL DEFAULT 0");
    if (changes.length) await connection.query("ALTER TABLE usuarios " + changes.join(", "));
    const [[{ total }]] = await connection.query(`SELECT COUNT(*) AS total FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='email_caixas'
        AND COLUMN_NAME IN ('cred_enc','cred_iv','cred_tag')`);
    if (Number(total) === 3) {
      await connection.query(`UPDATE email_caixas SET cred_enc=NULL, cred_iv=NULL, cred_tag=NULL
        WHERE tipo='individual' AND (cred_enc IS NOT NULL OR cred_iv IS NOT NULL OR cred_tag IS NOT NULL)`);
    }
  } finally {
    try {
      if (locked) await connection.query("SELECT RELEASE_LOCK(CONCAT('rodri-auth:', SHA1(DATABASE())))");
    } finally {
      connection.release();
    }
  }
}
