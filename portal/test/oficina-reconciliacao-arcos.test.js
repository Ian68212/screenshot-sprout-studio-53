import test from "node:test";
import assert from "node:assert/strict";
import { correspondeArcos } from "../src/oficina/lote-arcos-validacao.js";
test("confere pedido e destino atuais antes de restaurar",()=>{
  const dados={destino:{sigla:"PIL",pedido:{numero:"6482972"}}};
  assert.equal(correspondeArcos(dados,"6482972","PIL"),true);
  assert.equal(correspondeArcos(JSON.stringify(dados),"6482972","ROM"),false);
  assert.equal(correspondeArcos(dados,"6482978","PIL"),false);
  assert.equal(correspondeArcos({destinoPreparado:{sigla:"TUC",numero:"6482978"}},"6482978","TUC"),true);
});
