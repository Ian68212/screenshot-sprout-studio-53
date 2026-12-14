import test from "node:test";
import assert from "node:assert/strict";
import { calcularServico, entradaServico } from "../src/oficina/servicos.js";
const entrada={maoObra:[{atividade:"Soldagem",funcao:"Soldador",minutos:90,pessoas:2,hora:"60.00"}],operacional:"65",terceiros:"0",imposto:"8",meta:"30"};
test("formação de preço inclui equipe, tributos e margem sobre venda",()=>{const c=calcularServico(entrada,16600,85000);assert.equal(c.maoObra,18000);assert.equal(c.custo,41100);assert.equal(c.tributos,6800);assert.equal(c.lucro,37100);assert.equal(c.precoSugerido,66291);assert.deepEqual(calcularServico(entradaServico(c),16600,85000),c);});
test("material sem custo não produz lucro fictício",()=>{const c=calcularServico(entrada,null,85000);assert.equal(c.lucro,null);assert.equal(c.margem,null);assert.equal(c.precoSugerido,null);});
test("rejeita margem e tributos que inviabilizam preço",()=>{assert.throws(()=>calcularServico({...entrada,meta:"92"},16600,85000));});
