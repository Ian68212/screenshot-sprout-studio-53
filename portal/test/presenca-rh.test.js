import test from "node:test";
import assert from "node:assert/strict";
import {situacao,jornadaDia,diaSP,faltaOficial} from "../src/presenca-rh.js";
const turno={Entrada1:"07:00",Saida1:"12:00",Entrada2:"13:00",Saida2:"17:00"};
test("transições por coluna, atraso e retorno acumulativo",()=>{
 const row={};assert.equal(situacao(row,turno).estado,null);
 for(const [k,v,e] of [["Entrada1","07:12","presentes"],["Saida1","12:20","almoco"],["Entrada2","13:20","presentes"],["Saida2","17:09","encerrados"]]){
  row[k]=v;assert.equal(situacao(row,turno).estado,e);
 }
 assert.equal(situacao(row,turno).retorno,true);
});
test("jornada sem intervalo, horários extras, remanejamento e registros incompletos",()=>{
 assert.equal(situacao({Entrada1:"08:00",Saida1:"12:00"},{Saida1:"12:00"}).estado,"encerrados");
 assert.equal(situacao({...turno,Entrada3:"18:00"},turno).estado,"presentes");
 assert.equal(situacao({Entrada1:"07:00",Saida2:"17:09"},turno).estado,"encerrados");
 assert.equal(situacao({Saida1:"12:00"},null).incerto,true);
});
test("falta diária confirmada, atraso parcial, folga, férias e afastamento sem falta oficial",()=>{
 const calc=(c,f)=>faltaOficial({Colunas:["Carga","Faltas"],Totais:[c,f]});
 assert.equal(calc("08:00","08:00"),true);
 assert.equal(calc("08:00","00:20"),false);
 assert.equal(calc("00:00","00:00"),false);
 assert.equal(calc("08:00","00:00"),false);
 assert.equal(faltaOficial({}),null);
});
test("data de São Paulo, virada e jornada noturna configurada",()=>{
 assert.equal(diaSP(new Date("2026-12-05T02:59:59Z")),"2026-12-04");
 assert.equal(diaSP(new Date("2026-12-05T03:00:00Z")),"2026-12-05");
 assert.equal(jornadaDia({Dias:[{DiaSemana:4,Entrada1:"22:00",Saida1:"06:00"}]},"2026-12-04").Saida1,"06:00");
});
