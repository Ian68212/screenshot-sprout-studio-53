import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const cfg=fs.readFileSync(new URL("../src/fiscal-configuracoes.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");

test("modelo fiscal 76 é o padrão da recuperação do cilindro N3",()=>{
  assert.match(cfg,/itemListaServico:"14\.05\.02"/);
  assert.match(cfg,/codigoTributacaoMunicipio:"449"/);
  assert.match(cfg,/codigoNbs:"1\.2002\.90\.00"/);
  assert.match(cfg,/aliquotaIss:"4\.00"/);
  assert.match(lote,/MANUTENÇÃO CORRETIVA E RECUPERAÇÃO TÉCNICA DO CILINDRO N3 DE MÁQUINA PARA PRODUÇÃO DE SORVETES\./);
});

test("interface mostra os mesmos códigos do modelo autorizado",()=>{
  assert.match(ui,/14\.05\.02/);
  assert.match(ui,/1\.2002\.90\.00/);
});
