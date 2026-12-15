import test from "node:test";
import assert from "node:assert/strict";
import {clockAt} from "../src/alimentacao-automatico.js";
import {fechamentoLiberado,FECHAMENTO_RESTAURANTE_HORA,avisoFechamento} from "../src/alimentacao-service.js";

test("Horários de pedido e fechamento usam São Paulo",()=>{
 const start=clockAt(new Date("2026-12-14T08:00:00-03:00"));
 assert.equal(start.hora,"08:00");
 assert.equal(start.semana,0);
 assert.equal(FECHAMENTO_RESTAURANTE_HORA,"09:00");
 assert.equal(fechamentoLiberado(new Date("2026-12-14T08:00:00-03:00")),false);
 assert.equal(fechamentoLiberado(new Date("2026-12-14T08:59:59-03:00")),false);
 assert.equal(fechamentoLiberado(new Date("2026-12-14T09:00:00-03:00")),true);
 assert.equal(fechamentoLiberado(new Date("2026-12-14T12:00:00-03:00")),true);
 assert.equal(fechamentoLiberado(new Date("2026-12-14T07:00:00-03:00"),"10:30",false),true);
 assert.equal(fechamentoLiberado(new Date("2026-12-14T07:00:00-03:00"),"10:30",true),false);
 assert.match(avisoFechamento,/a partir das 9h/);
});
