import test from "node:test";
import assert from "node:assert/strict";
import { projetarRecebimento } from "../src/oficina/previsao-arcos.js";
const base={financeiroPermitido:true,titulos:[],financeiro:{value:0,saldo:0,conferir:false},orcamento:{situacao:"Aprovado",preco:2668965},fase:"Rascunho"};
test("orçamento aprovado aparece como previsão sem criar título",()=>{
  assert.deepEqual(projetarRecebimento(base),{previsaoServico:2668965,saldoProjetado:2668965,valorProjetado:2668965});
});
test("título existente usa somente o saldo financeiro",()=>{
  assert.deepEqual(projetarRecebimento({...base,titulos:[{}],financeiro:{value:2668965,saldo:1000000}}),
    {previsaoServico:0,saldoProjetado:1000000,valorProjetado:2668965});
});
test("não projeta orçamento cancelado, não aprovado ou sem acesso",()=>{
  for(const alteracao of [{fase:"Cancelada"},{orcamento:{situacao:"Cancelado",preco:2668965}},{financeiroPermitido:false},{financeiro:{value:0,saldo:0,conferir:true}},{orcamento:{situacao:"Aprovado",preco:-1}}])
    assert.equal(projetarRecebimento({...base,...alteracao}).previsaoServico,0);
});
