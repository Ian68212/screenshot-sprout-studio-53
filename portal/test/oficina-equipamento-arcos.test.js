import test from "node:test";
import assert from "node:assert/strict";
import { correspondeEquipamentoArcos } from "../src/oficina/lote-arcos-validacao.js";
test("exige pedido e destino atuais para padronizar equipamento",()=>{
 const row={dados:JSON.stringify({destinoPreparado:{sigla:"TUC",numero:"6482978"}})};
 assert.equal(correspondeEquipamentoArcos(row,"6482978","TUC"),true);
 assert.equal(correspondeEquipamentoArcos(row,"6482978","USP"),false);
 assert.equal(correspondeEquipamentoArcos(row,"6482974","TUC"),false);
 assert.equal(correspondeEquipamentoArcos({dados:{destino:{sigla:"PIL",pedido:{numero:"6482972"}}}},"6482972","PIL"),true);
});
