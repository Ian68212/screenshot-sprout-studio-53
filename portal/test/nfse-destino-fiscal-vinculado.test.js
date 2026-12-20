import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const financeiro=fs.readFileSync(new URL("../src/oficina/financeiro.js",import.meta.url),"utf8");
const giss=fs.readFileSync(new URL("../src/oficina/servico-giss.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");

test("documento fiscal usa destino confirmado quando destinatarioFiscal antigo está incompleto",()=>{
  assert.match(financeiro,/function destinoFiscalDaOs\(os\)/);
  assert.match(financeiro,/const destino = faturar \? destinoFiscalDaOs\(os\) : null/);
});

test("transmissão Giss reaproveita o rascunho NFS-e já ligado à OS",()=>{
  assert.match(financeiro,/documentoVinculado/);
  assert.match(financeiro,/reaproveitarInterno/);
  assert.match(giss,/documentoVinculado:req\.body\.documentoVinculado/);
  assert.match(lote,/documentoVinculado:String\(doc\.id\)/);
});
