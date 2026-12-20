import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {filtrarArcos} from "../src/oficina/gestao-arcos-dourados.js";
const calc=runInNewContext(readFileSync(new URL("../public/oficina/arcos-impostos.js",import.meta.url),"utf8")+"\nestimarImpostosArcos");
const data=[{id:1,saldo:5000,value:8000,paid:3000,nfEmitida:true,emissoes:["2026-12-02"],remessa:"1",retorno:"2"},{id:2,value:0,saldo:0,saldoProjetado:3000,valorProjetado:3000,previsaoServico:3000,remessa:"3"}];
test("saldo e faturamento separados em todas as páginas",()=>{
 const {basesImposto:b}=filtrarArcos(data,{pageSize:1});
 const x=calc(b,"saldo","7,5");
 assert.equal(x.base,8000);assert.equal(x.previsao,3000);assert.equal(x.imposto,600);assert.equal(x.liquido,7400);
 assert.equal(calc(b,"emitida","10").imposto,800);
 assert.equal(calc(b,"valor","10").imposto,1100);
});
test("emissão, período e categoria restringem as bases",()=>{
 const get=query=>filtrarArcos(data,query).basesImposto;
 assert.equal(get({category:3})[0].id,"2");
 assert.equal(get({dateMode:"emissao",period:"custom",from:"2026-12-01",to:"2026-12-03"}).length,1);
 assert.equal(get({dateMode:"emissao",period:"custom",from:"2026-12-05",to:"2026-12-08"}).length,0);
});
test("não presume alíquota, exclui inconsistências e arredonda uma vez",()=>{
 const b=[{saldo:5},{saldo:1,conferir:true}];
 for(const r of ["","-1","101","2,12345"])assert.equal(calc(b,"saldo",r).imposto,null);
 assert.equal(calc(b,"saldo","10").imposto,1);assert.equal(calc(b,"saldo","10").revisar,1);
});
