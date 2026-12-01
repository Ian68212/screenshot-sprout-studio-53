import crypto from "node:crypto";
import { q, transaction } from "./db.js";

const dias = 90;
const hex64 = /^[a-f0-9]{64}$/;
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
let schemaPromise;

export function chaveDispositivo(valor) {
  if (typeof valor !== "string" || !/^[A-Za-z0-9+/]{120,128}={0,2}$/.test(valor)) return null;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(valor, "base64"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails.namedCurve !== "prime256v1") return null;
    const der = key.export({ format: "der", type: "spki" });
    if (der.toString("base64") !== valor) return null;
    return { id: hash(der), publica: valor };
  } catch {
    return null;
  }
}

export function garantirDispositivos() {
  if (!schemaPromise) {
    schemaPromise = q(`CREATE TABLE IF NOT EXISTS sessoes_dispositivo (
      id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      usuario_id BIGINT UNSIGNED NOT NULL,
      auth_revision INT UNSIGNED NOT NULL,
      chave_publica VARCHAR(132) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      sessao_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expira_em DATETIME NOT NULL,
      desafio CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      desafio_expira_em DATETIME NULL,
      INDEX ix_dispositivo_sessao (sessao_hash)
    ) ENGINE=InnoDB`).catch(error => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

export async function vincularDispositivo(execute, chave, conta, token) {
  const [anterior] = await execute("SELECT sessao_hash FROM sessoes_dispositivo WHERE id=? FOR UPDATE", [chave.id]);
  if (anterior) await execute("DELETE FROM sessoes WHERE token_hash=?", [anterior.sessao_hash]);
  await execute(
    `INSERT INTO sessoes_dispositivo
       (id, usuario_id, auth_revision, chave_publica, sessao_hash, expira_em)
     VALUES (?,?,?,?,?,DATE_ADD(NOW(), INTERVAL ? DAY))
     ON DUPLICATE KEY UPDATE usuario_id=VALUES(usuario_id), auth_revision=VALUES(auth_revision),
       chave_publica=VALUES(chave_publica), sessao_hash=VALUES(sessao_hash), expira_em=VALUES(expira_em),
       desafio=NULL, desafio_expira_em=NULL`,
    [chave.id, conta.id, conta.auth_revision, chave.publica, hash(token), dias],
  );
}

export async function criarDesafio(id) {
  if (typeof id !== "string" || !hex64.test(id)) return null;
  await garantirDispositivos();
  const desafio = crypto.randomBytes(32).toString("hex");
  const cadastro = await q(
    `UPDATE sessoes_dispositivo d JOIN usuarios u ON u.id=d.usuario_id
        SET d.desafio=?, d.desafio_expira_em=DATE_ADD(NOW(), INTERVAL 60 SECOND)
      WHERE d.id=? AND d.expira_em>NOW() AND u.ativo=1 AND u.auth_revision=d.auth_revision
        AND (u.bloqueado_ate IS NULL OR u.bloqueado_ate<=NOW())
        AND (u.email IS NOT NULL OR u.senha_provisoria=0)`,
    [desafio, id],
  );
  return cadastro.affectedRows ? desafio : null;
}

export function assinaturaValida(chave, id, desafio, assinatura) {
  if (typeof assinatura !== "string" || !/^[A-Za-z0-9+/]{80,104}={0,2}$/.test(assinatura)) return false;
  try {
    const publicKey = crypto.createPublicKey({ key: Buffer.from(chave, "base64"), format: "der", type: "spki" });
    return crypto.verify("sha256", Buffer.from(`rodrinoxpro:sessao-app:v1:${id}:${desafio}`), publicKey,
      Buffer.from(assinatura, "base64"));
  } catch {
    return false;
  }
}

export async function renovarDispositivo(id, desafio, assinatura, criarSessao) {
  if (typeof id !== "string" || !hex64.test(id) || typeof desafio !== "string" || !hex64.test(desafio)) return null;
  await garantirDispositivos();
  const [referencia] = await q("SELECT usuario_id FROM sessoes_dispositivo WHERE id=?", [id]);
  if (!referencia) return null;
  return transaction(async execute => {
    const [conta] = await execute(
      `SELECT id, auth_revision FROM usuarios WHERE id=? AND ativo=1
       AND (bloqueado_ate IS NULL OR bloqueado_ate<=NOW())
       AND (email IS NOT NULL OR senha_provisoria=0) FOR UPDATE`,
      [referencia.usuario_id],
    );
    if (!conta) return null;
    const [cadastro] = await execute(
      `SELECT chave_publica, sessao_hash FROM sessoes_dispositivo
       WHERE id=? AND usuario_id=? AND auth_revision=? AND desafio=?
         AND expira_em>NOW() AND desafio_expira_em>NOW() FOR UPDATE`,
      [id, conta.id, conta.auth_revision, desafio],
    );
    if (!cadastro || !assinaturaValida(cadastro.chave_publica, id, desafio, assinatura)) return null;
    const sessao = await criarSessao(conta.id, execute);
    await execute(
      `UPDATE sessoes_dispositivo SET sessao_hash=?, expira_em=DATE_ADD(NOW(), INTERVAL ? DAY),
        desafio=NULL, desafio_expira_em=NULL WHERE id=?`,
      [hash(sessao.token), dias, id],
    );
    await execute("DELETE FROM sessoes WHERE token_hash=?", [cadastro.sessao_hash]);
    return sessao;
  });
}

export async function revogarDispositivo(execute, token) {
  if (token) await execute("DELETE FROM sessoes_dispositivo WHERE sessao_hash=?", [hash(token)]);
}
