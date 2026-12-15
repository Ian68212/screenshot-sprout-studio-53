import test from "node:test";
import assert from "node:assert/strict";
import { consolidarServicos, prepararServicosOrcamento } from "../src/oficina/orcamento-itens.js";

test("orçamento com vários serviços soma centavos e consolida o mesmo saldo",()=>{
  const r=consolidarServicos([
    {nome:"Troca de cilindro",preco:"1000,10",materiais:[{estoque:7,quantidade:"1,2500"}]},
    {nome:"Manutenção",preco:"350,25",materiais:[{estoque:"7",quantidade:"2,7500"},{estoque:8,quantidade:"1"}]}
  ]);
  assert.equal(r.total,135035);
  assert.equal(r.servicos.length,2);
  assert.deepEqual(r.materiais,[{estoque:7,quantidade:"4,0000"},{estoque:8,quantidade:"1,0000"}]);
});
test("rejeita serviço sem nome, lista vazia ou material duplicado no mesmo serviço",()=>{
  assert.throws(()=>consolidarServicos([]));
  assert.throws(()=>consolidarServicos([{nome:"",preco:"10",materiais:[]}]));
  assert.throws(()=>consolidarServicos([{nome:"A",preco:"10",materiais:[{estoque:1,quantidade:"1"},{estoque:1,quantidade:"1"}]}]));
  assert.throws(()=>consolidarServicos([{nome:"A",preco:"-500",materiais:[]}]));
});
test("prepara uma versão única com dois serviços manuais sem depender de modelos",async()=>{
  const r=await prepararServicosOrcamento(()=>{throw Error("DB não esperado");},[
    {nome:"A",preco:"26.50",materiais:[]},{nome:"B",preco:"34.90",materiais:[]}
  ]);
  assert.equal(r.preco,"61,40");
  assert.equal(r.total,6140);
  assert.equal(r.modelo,null);
  assert.equal(r.servicos[0].preco,2650);
  assert.equal(r.servicos[1].preco,3490);
});
