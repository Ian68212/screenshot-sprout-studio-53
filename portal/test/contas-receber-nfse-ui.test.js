import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

const html=fs.readFileSync(new URL("../public/oficina/contas-receber.html",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../public/oficina/contas-receber.js",import.meta.url),"utf8");
const api=fs.readFileSync(new URL("../src/oficina/contas-receber.js",import.meta.url),"utf8");
const css=fs.readFileSync(new URL("../public/oficina/contas-receber.css",import.meta.url),"utf8");

test("Contas a Receber mostra botão direto de emissão de NFS-e somente para títulos de OS aptos",()=>{
  assert.match(ui,/function podeEmitirNfse\(x\)/);
  assert.match(ui,/x\?\.origem==="os"/);
  assert.match(ui,/permissions\.solicitarNfse/);
  assert.match(ui,/Emitir nota de serviço/);
  assert.match(ui,/data-nfse=/);
  assert.match(css,/\.nfse-row-btn/);
  assert.match(html,/contas-receber\.js\?v=(?:emitir-nfse-os|nfse-lote-100|status-nfse-emitida)-20261220/);
});

test("botão reutiliza o fluxo fiscal oficial vinculado à OS",()=>{
  assert.match(ui,/request\("\/solicitar-nfse"/);
  assert.match(ui,/rpOpenFiscal\?\.\(r\.os,r\.doc\)/);
  assert.match(ui,/emissao-notas\.html\?os=/);
  assert.match(api,/router\.post\(root\+"\/solicitar-nfse"/);
  assert.match(api,/tipo:"NFS-e"/);
  assert.match(api,/origem:"contas-receber"/);
});


test("emissão direta não é bloqueada pelo próprio estado busy do runWrite",()=>{
  const trecho=ui.match(/async function solicitarNfseTitulo[\s\S]*?return r;\n}/)?.[0]||"";
  assert.match(trecho,/if\(stale\|\|loading\)throw Error/);
  assert.doesNotMatch(trecho,/stale\|\|loading\|\|busy/);
});
