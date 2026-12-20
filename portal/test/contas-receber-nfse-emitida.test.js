import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ui=fs.readFileSync(new URL("../public/oficina/contas-receber.js",import.meta.url),"utf8");
const css=fs.readFileSync(new URL("../public/oficina/contas-receber.css",import.meta.url),"utf8");
const html=fs.readFileSync(new URL("../public/oficina/contas-receber.html",import.meta.url),"utf8");
const api=fs.readFileSync(new URL("../src/oficina/contas-receber.js",import.meta.url),"utf8");

test("Contas a Receber mostra selo verde quando NFS-e da OS está autorizada",()=>{
  assert.match(api,/nfseEmitida/);
  assert.match(api,/estado==="Autorizado"&&!!r\.protocolo/);
  assert.match(ui,/Nota fiscal emitida/);
  assert.match(ui,/nfse-issued-badge/);
  assert.match(ui,/!x\.nfseEmitida/);
  assert.match(css,/\.nfse-issued-badge/);
  assert.match(html,/status-nfse-emitida-20261220/);
});

test("selo autorizado substitui ação de emissão e preserva número\/protocolo",()=>{
  assert.match(api,/nfseNumero/);
  assert.match(api,/nfseProtocolo/);
  assert.match(ui,/NFS-e "\+x\.nfseNumero/);
});
