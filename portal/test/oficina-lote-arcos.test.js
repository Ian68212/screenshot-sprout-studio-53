import test from "node:test";
import assert from "node:assert/strict";
import { validarLoteArcos } from "../src/oficina/lote-arcos-validacao.js";

test("normaliza pedidos e siglas sem alterar os números",()=>{
  assert.deepEqual(validarLoteArcos([{pedido:" 00123 ",destino:" abc "}]),[{pedido:"00123",destino:"ABC"}]);
});
test("rejeita duplicidade, ausência e formatos inválidos",()=>{
  for(const lote of [[],[{pedido:"12",destino:"ABC"},{pedido:"12",destino:"DEF"}],[{pedido:"12x",destino:"ABC"}],[{pedido:"12",destino:"?"}]])
    assert.throws(()=>validarLoteArcos(lote));
});
