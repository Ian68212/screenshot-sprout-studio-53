import test from "node:test";
import assert from "node:assert/strict";
import {numeroOficial,totalServicos,idValido,dataValida,descricaoFiscal} from "../src/proposta-regras.js";
test("numeração oficial global, determinística e sem reutilizar identificadores",()=>{
 assert.equal(numeroOficial(21,"2026-12-18"),"2026/PC-000021");
 assert.notEqual(numeroOficial(22,"2026-12-18"),numeroOficial(21,"2026-12-18"));
});
test("total em centavos arredondado por serviço",()=>{
 assert.equal(totalServicos([{descricao:"Soldagem",quantidade:3,valor:0.1},{descricao:"Fabricação",quantidade:1.5,valor:99.99}]),15029);
 for(const itens of [[],[{descricao:"",quantidade:1,valor:2}],[{descricao:"S",quantidade:0,valor:2}],[{descricao:"S",quantidade:1,valor:0}],[{descricao:"S",quantidade:1,valor:1.001}]])assert.throws(()=>totalServicos(itens));
});
test("datas e IDs válidos, descrição específica de serviços preservada",()=>{
 assert.equal(dataValida("2026-02-30"),false);assert.equal(dataValida("2026-12-18"),true);assert.equal(idValido("123"),123);assert.throws(()=>idValido("1 OR 1=1"));
 assert.equal(descricaoFiscal([{descricao:"Soldagem\n TIG",quantidade:2}]),"Soldagem\n TIG — quantidade: 2");
});
