import test from "node:test";
import assert from "node:assert/strict";
import { relatorioOficial, somarDuracoes } from "../src/rh-ponto-relatorio.js";

test("preserva o histórico diário, zeros e saldos negativos da Secullum",()=>{
  const resposta={Colunas:["Data","Saldo"],Totais:["","-00:30"],Linhas:[{Value:["01/12","00:00"]}]};
  assert.deepEqual(relatorioOficial(resposta),{colunas:resposta.Colunas,totais:resposta.Totais,linhas:[["01/12","00:00"]]});
  assert.throws(()=>relatorioOficial({...resposta,Totais:[]}));
});
test("consolida por nome de coluna em minutos, sem somar campos de texto",()=>{
  assert.deepEqual(somarDuracoes([{colunas:["Saldo","Observação"],totais:["-01:20","Ok"]},
    {colunas:["Extras","Saldo"],totais:["00:00","00:50"]}]),
    [{nome:"Saldo",valor:"-0:30"},{nome:"Extras",valor:"0:00"}]);
});
