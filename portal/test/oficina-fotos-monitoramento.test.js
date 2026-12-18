import test from "node:test";
import assert from "node:assert/strict";
import {ETR,ETPM,VISTAS_ETR,slotsETR,pendenciasETR} from "../public/oficina/evidencias.js";
test("quatro vistas obrigatórias independentes e fora de ordem",()=>{
 const f=(id,legenda,item=null,categoria=ETR)=>({id,legenda,item,categoria});
 const fotos=[f(1,"Cuba"),f(2,"Capa"),f(3,"Cilindro externo",3),f(4,"Cilindro interno",null,ETPM)];
 assert.deepEqual(slotsETR(fotos).map(x=>x?.id??null),[2,null,1,null]);
 assert.deepEqual(pendenciasETR(fotos),["Cilindro interno","Cilindro externo"]);
 assert.deepEqual(pendenciasETR([]),VISTAS_ETR);
 assert.equal(pendenciasETR([...fotos,f(5,"Cilindro interno"),f(6,"Cilindro externo")]).length,0);
});
test("fotos antigas mantidas e duplicatas identificadas não contam duas vezes",()=>{
 const fotos=[{id:1,categoria:ETR,legenda:"Foto 1"},{id:2,categoria:ETR,legenda:"Foto 2"},{id:3,categoria:ETR,legenda:"Cuba"},{id:4,categoria:ETR,legenda:"Cuba"}];
 assert.deepEqual(slotsETR(fotos).map(x=>x?.id??null),[1,2,3,null]);
});
