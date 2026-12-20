import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const cfg=fs.readFileSync(new URL("../src/fiscal-configuracoes.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");

test("Rodrinox pré-preenche Giss, regime não-Simples e IM quando NFS-e está vazia",()=>{
  assert.match(cfg,/26764054000117/);
  assert.match(cfg,/n\.provedor="giss"/);
  assert.match(cfg,/n\.regime="normal"/);
  assert.match(cfg,/n\.inscricaoMunicipal="168294"/);
});

test("configuração NFS-e sugere série e próximo RPS pelo histórico Giss",()=>{
  assert.match(lote,/sugestoesConfiguracaoLoteNfse/);
  assert.match(lote,/MAX\(CAST\(numero AS UNSIGNED\)\)/);
  assert.match(ui,/nfse-lote\/sugestoes/);
  assert.match(ui,/sug\.origem==="historico-giss"/);
});

test("lote usa destino confirmado quando destinatário fiscal legado está incompleto",()=>{
  assert.match(lote,/function destinoFiscalValido\(os\)/);
  assert.match(lote,/const destino=destinoFiscalValido\(os\)/);
});


test("primeira integração Giss usa série NFSe e inicia RPS em 1 quando não há sequência configurada",()=>{
  assert.match(cfg,/n\.serieRps="NFSe"/);
  assert.match(cfg,/n\.proximoRps="1"/);
});
