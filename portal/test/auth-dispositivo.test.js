import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { assinaturaValida, chaveDispositivo } from "../src/auth-dispositivo.js";

const gerar = (namedCurve = "prime256v1") => crypto.generateKeyPairSync("ec", { namedCurve });
const publica = key => key.export({ format: "der", type: "spki" }).toString("base64");

test("aceita a chave pública EC P-256 no formato do Android e identifica sua DER", () => {
  const { publicKey } = gerar();
  const base64 = publica(publicKey);
  const dispositivo = chaveDispositivo(base64);
  assert.equal(dispositivo.id, crypto.createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex"));
  assert.equal(dispositivo.publica, base64);
  assert.equal(chaveDispositivo(publica(gerar("secp384r1").publicKey)), null);
  assert.equal(chaveDispositivo(Buffer.alloc(91).toString("base64")), null);
  assert.equal(chaveDispositivo(base64.replace(/=+$/, "")), null);
});

test("a prova só vale para a chave, o aparelho e o desafio que foram assinados", () => {
  const { publicKey, privateKey } = gerar();
  const { id, publica: chave } = chaveDispositivo(publica(publicKey));
  const desafio = crypto.randomBytes(32).toString("hex");
  const assinatura = crypto.sign("sha256", Buffer.from(`rodrinoxpro:sessao-app:v1:${id}:${desafio}`), privateKey).toString("base64");
  assert.equal(assinaturaValida(chave, id, desafio, assinatura), true);
  assert.equal(assinaturaValida(chave, id, "0".repeat(64), assinatura), false);
  assert.equal(assinaturaValida(chave, "0".repeat(64), desafio, assinatura), false);
  assert.equal(assinaturaValida(publica(gerar().publicKey), id, desafio, assinatura), false);
  assert.equal(assinaturaValida(chave, id, desafio, assinatura.slice(2)), false);
});
