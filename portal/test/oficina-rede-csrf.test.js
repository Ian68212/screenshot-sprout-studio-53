import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const ler = p => readFile(new URL(p, import.meta.url), "utf8");
const servidor = await ler("../src/server.js");
const inicio = servidor.indexOf("// Proteção CSRF:");
const fim = servidor.indexOf("// CMS administrativo", inicio);
assert.ok(inicio >= 0 && fim > inicio);
let middleware;
vm.runInNewContext(servidor.slice(inicio, fim), {r:{use(fn){middleware=fn;}}});
const base="/api/acompanhamento-os/rede/";
const origem="https://rodrinoxpro.com.br";
function testar(path, {origin=origem, tipo="application/json", authorization="", portal="", method="POST"}={}) {
  let status=200;
  const headers={Origin:origin,Host:"rodrinoxpro.com.br",Authorization:authorization,"X-Portal":portal};
  middleware({method,path,get:k=>headers[k],is:t=>t===tipo}, {status(n){status=n;return this;},json(){}},()=>{});
  return status;
}
test("login externo funciona com cabeçalho e com fallback estrito da origem oficial",()=>{
  assert.equal(testar(base+"login",{portal:"1"}),200);
  assert.equal(testar(base+"login"),200);
  assert.equal(testar(base+"login",{origin:"https://outro.example"}),403);
  assert.equal(testar(base+"login",{origin:""}),403);
  assert.equal(testar(base+"login",{tipo:"text/plain"}),403);
  assert.equal(testar(base+"login",{method:"PUT"}),403);
  assert.equal(testar(base+"outra"),403);
});
test("fallback de remessa exige multipart, origem oficial e formato de Bearer",()=>{
  const dados={tipo:"multipart/form-data",authorization:"Bearer "+"a".repeat(64)};
  assert.equal(testar(base+"remessas/123",dados),200);
  assert.equal(testar(base+"remessas/123",{...dados,origin:"https://outro.example"}),403);
  assert.equal(testar(base+"remessas/123",{...dados,authorization:""}),403);
  assert.equal(testar(base+"remessas/123",{...dados,tipo:"application/json"}),403);
  assert.equal(testar(base+"remessas/abc",dados),403);
});
test("os dois clientes incluem X-Portal nas escritas sem alterar o formato da senha",async()=>{
  const js=await ler("../public/oficina/acesso-externo.js");
  const legado=await ler("../public/oficina/rede-cliente.js");
  const html=await ler("../public/oficina/acesso-externo.html");
  assert.match(js,/headers:\{"Content-Type":"application\/json","X-Portal":"1"\}/);
  assert.match(js,/headers:\{Authorization:"Bearer "\+token,"X-Portal":"1"\},body:dados/);
  assert.match(legado,/headers: \{ Authorization: "Bearer " \+ segredo, "X-Portal": "1" \},\s*body: dados/);
  assert.ok(html.includes('pattern="\\d{6}"'));
  assert.match(html,/acesso-externo\.js\?v=csrf-/);
});
