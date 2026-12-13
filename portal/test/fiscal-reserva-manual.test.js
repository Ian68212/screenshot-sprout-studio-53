import test from "node:test";
import assert from "node:assert/strict";
import { proximoManual, bloquearSequencia } from "../src/erp-producao-routes.js";
test("numeração considera histórico, XMLs e reservas manuais",async()=>{
 let local=0,reserva=0;const hist={series:new Map([[1,404]])};
 const db=async(sql)=>[{ultimo:sql.includes("rp_nfe_producao")?local:reserva}];
 assert.equal(await proximoManual(db,"11111111000191",hist),477);
 reserva=477;assert.equal(await proximoManual(db,"11111111000191",hist),478);
 local=479;assert.equal(await proximoManual(db,"11111111000191",hist),480);
 hist.series.set(1,483);assert.equal(await proximoManual(db,"11111111000191",hist),484);
});
test("reserva e importação usam bloqueio transacional por emitente",async()=>{
 const calls=[];await bloquearSequencia(async(sql,args)=>{calls.push({sql,args});return [];},"11111111000191");
 assert.equal(calls.length,2);assert.match(calls[0].sql,/INSERT IGNORE/);assert.match(calls[1].sql,/FOR UPDATE/);assert.deepEqual(calls[0].args,calls[1].args);
});
