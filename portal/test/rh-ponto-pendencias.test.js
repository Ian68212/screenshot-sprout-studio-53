import test from "node:test";
import assert from "node:assert/strict";
import {avaliarPendencias,fontesRecentes,transicaoAutomatica,motivoAutomatico} from "../src/rh-ponto-pendencias.js";
const dia="2026-12-10",hoje="2026-12-14",empty=[null,null];
const marks=(...pares)=>[{dia,pares:[...pares,...Array.from({length:5-pares.length},()=>empty)]}];
const evalDay=(marcacoes,values=["08:00","00:00"],extra={})=>avaliarPendencias({inicio:"2026-12-01",fim:"2026-12-13",hoje,marcacoes,calculo:{Colunas:["Carga","Faltas"],Linhas:[{Key:dia,Value:values}]},...extra});
const has=(rows,tipo,pendente)=>rows.some(x=>x.tipo===tipo&&x.pendente===pendente);
test("fecha ajuste antigo após confirmação dos pares de entrada e saída",()=>{
 const result=evalDay(marks(["06:58","12:29"],["13:33","17:00"]));
 assert.ok(has(result,"ajuste",false));
 assert.equal(transicaoAutomatica({estado:"pendente"},false),"concluir");
});
test("mantém marcação incompleta mesmo com cálculo de faltas zerado",()=>{
 const result=evalDay(marks(["06:58","12:29"],["13:33",null]));
 assert.ok(has(result,"ajuste",true));assert.ok(!has(result,"ajuste",false));
});
test("não encerra com dados ausentes, justificativa ambígua, duplicidade ou dia corrente",()=>{
 for(const r of [evalDay([]),evalDay(marks(["07:00","12:00"],["ATESTADO","17:00"])),evalDay([...marks(["07:00","17:00"]),...marks(["07:00","17:00"])]),evalDay(marks(["07:00","17:00"]),undefined,{hoje:dia}),evalDay(marks(["07:00","17:00"]),undefined,{inicio:"2026-12-11"}),evalDay(marks(["07:00","17:00"]),undefined,{calculo:{Colunas:["Carga","Faltas"],Linhas:[]}})])assert.ok(!has(r,"ajuste",false));
});
test("ausência somente encerra quando faltas são explicitamente zeradas e há evidência suficiente",()=>{
 assert.ok(has(evalDay([],["08:00","08:00"]),"ausencia",true));
 assert.ok(!has(evalDay([],["08:00","00:00"]),"ausencia",false));
 assert.ok(!has(evalDay(marks(["07:00","17:00"]),["08:00",""]),"ausencia",false));
 assert.ok(!has(evalDay(marks(["07:00","17:00"]),["08:00","01:00"]),"ausencia",false));
 assert.ok(has(evalDay(marks(["07:00","17:00"])),"ausencia",false));
 assert.ok(has(evalDay([],["00:00","00:00"]),"ausencia",false));
});
test("recusa cache vencido, cobertura incompleta e timestamps inválidos",()=>{
 const agora=1000000,base={inicio:"2026-12-01",fim:"2026-12-13",marcacoesAte:"2026-12-13",calculadoAte:"2026-12-13",marcacoesEm:agora-1000,calculosEm:agora-1000,agora};
 assert.ok(fontesRecentes(base));
 for(const delta of [{marcacoesAte:"2026-12-12"},{calculadoAte:"2026-12-12"},{marcacoesEm:agora-300000},{calculosEm:agora-300001},{calculosEm:agora+1},{marcacoesEm:undefined}])assert.equal(fontesRecentes({...base,...delta}),false);
});
test("reabre somente pendências concluídas automaticamente, preservando tratativas manuais",()=>{
 assert.equal(transicaoAutomatica(null,true),"inserir");
 assert.equal(transicaoAutomatica(null,false),null);
 assert.equal(transicaoAutomatica({estado:"concluido",autor_id:null,motivo:motivoAutomatico},true),"reabrir");
 assert.equal(transicaoAutomatica({estado:"concluido",autor_id:12,motivo:"Analisado pelo RH"},true),null);
 assert.equal(transicaoAutomatica({estado:"concluido",autor_id:null,motivo:motivoAutomatico},false),null);
});
