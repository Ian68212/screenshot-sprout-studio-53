import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import express from "express";

// Execute the router's real first middleware, isolating module imports and the
// subsequent database initializer. Assertions below concern request behavior,
// not the text or formatting of the access rule.
const source = readFileSync(new URL("../src/erp-historico.js", import.meta.url), "utf8");
const start = source.indexOf("const router = Router();");
const end = source.indexOf("\nrouter.get(", start);
if (start < 0 || end <= start) throw Error("Revisar o isolamento do middleware inicial do histórico.");
const router = vm.runInNewContext(source.slice(start, end) + "\nrouter;", {
  Router: express.Router,
  ensureHistory() { throw Error("O teste de acesso não pode inicializar banco de dados."); },
});
const guard = router.stack[0].handle;
const administrator = { id: 10, ativo: true, perfil: "admin", senha_provisoria: false };
const uploadPath = "/fiscal/central/certificado-digital";
const localOrigin = "https://rodrinoxpro.com.br";

function enter({ usuario = administrator, origin = localOrigin, path = uploadPath, contentType = "multipart/form-data; boundary=----test-boundary" } = {}) {
  const req = Object.create(express.request);
  req.method = "POST";
  req.url = path;
  req.headers = { "content-type": contentType, "transfer-encoding": "chunked", ...(origin === null ? {} : { origin }) };
  req.usuario = usuario;
  const outcome = { next: false, status: null, headers: {} };
  const res = {
    set(name, value) { outcome.headers[name] = value; return this; },
    sendStatus(status) { outcome.status = status; return this; },
  };
  guard(req, res, () => { outcome.next = true; });
  return outcome;
}

test("administrador ativo com senha definitiva pode enviar A1 multipart no caminho exato e origem oficial", () => {
  const result = enter();
  assert.equal(result.next, true);
  assert.equal(result.status, null);
  assert.equal(result.headers["Cache-Control"], "private, no-store");
});

test("upload A1 continua bloqueado para anônimo, inativo, não administrador e senha provisória", () => {
  for (const [usuario, expected] of [
    [null, 401],
    [{ ...administrator, ativo: false }, 403],
    [{ ...administrator, perfil: "colaborador" }, 403],
    [{ ...administrator, senha_provisoria: true }, 403],
  ]) {
    const result = enter({ usuario });
    assert.equal(result.next, false);
    assert.equal(result.status, expected);
  }
});

test("a exceção multipart exige origem HTTPS exata e não permite caminhos vizinhos", () => {
  for (const origin of [null, "null", "http://rodrinoxpro.com.br", "https://outro.example", "https://rodrinoxpro.com.br.outro.example"]) {
    const result = enter({ origin });
    assert.equal(result.next, false, String(origin));
    assert.equal(result.status, 403);
  }
  for (const path of [uploadPath + "/", uploadPath + "/excluir", uploadPath + "-outro", "/fiscal/central/outro-upload", "/fiscal/central/certificado-digital/arquivo"]) {
    const result = enter({ path });
    assert.equal(result.next, false, path);
    assert.equal(result.status, 403);
  }
});

test("JSON de manutenção do certificado mantém a mesma autorização e origem; texto livre não vira upload", () => {
  for (const path of [uploadPath, uploadPath + "/excluir"]) {
    assert.equal(enter({ path, contentType: "application/json; charset=utf-8" }).next, true);
    assert.equal(enter({ path, contentType: "application/json", origin: "https://outro.example" }).status, 403);
    assert.equal(enter({ path, contentType: "application/json", usuario: { ...administrator, senha_provisoria: true } }).status, 403);
  }
  const plain = enter({ contentType: "text/plain" });
  assert.equal(plain.next, false);
  assert.equal(plain.status, 403);
});
