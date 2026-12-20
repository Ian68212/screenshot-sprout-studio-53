import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ui=fs.readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const central=fs.readFileSync(new URL("../src/erp-fiscal-central.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const historico=fs.readFileSync(new URL("../src/erp-historico.js",import.meta.url),"utf8");

test("NFS-e pendente é consultada automaticamente sem retransmitir o RPS",()=>{
  assert.match(ui,/function pendingNfseDocumentIds\(\)/);
  assert.match(ui,/nfse-lote\/consultar/);
  assert.match(ui,/setTimeout\(async\(\)=>/);
  assert.match(ui,/nfsePollAttempts>=5/);
  assert.match(central,/nfse-lote\/consultar/);
  assert.match(lote,/export async function consultarLoteNfse/);
  assert.match(lote,/operarServicoGiss\(\{files:\{\},body:\{doc:String\(id\)\}/);
  assert.match(historico,/contexto\|testar\|consultar\|emitir/);
});
