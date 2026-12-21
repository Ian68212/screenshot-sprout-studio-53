import test from "node:test";
import assert from "node:assert/strict";
import { draftData } from "../src/ecommerce-model.js";
import { readFileSync } from "node:fs";
const valid={channel:"mercado-livre",sku:" RX1 ",title:"Peça",quantity:10,cost:30,price:80,fee:12,shipping:5};
test("validar rascunho, sem modificar estoque",()=>{assert.deepEqual(draftData(valid),["mercado-livre","RX1","Peça",10,30,80,12,5]);for(const bad of [{quantity:-1},{quantity:1.4},{channel:"outro"},{price:0},{fee:101},{sku:" "},{shipping:Infinity},{cost:"10"}])assert.equal(draftData({...valid,...bad}),null)});
test("os dois painéis abrem o módulo no próprio layout",()=>{for(const p of ["homologacao","painel/homologacao"]){const html=readFileSync(new URL("../public/"+p+"/index.html",import.meta.url),"utf8");assert.match(html,/data-tab="e-commerce" data-matriz="e-commerce" hidden/);const js=readFileSync(new URL("../public/"+p+"/"+(p.startsWith("painel")?"colaborador-base.js":"homologacao.js"),import.meta.url),"utf8");assert.match(js,/if\(tab==="e-commerce"\).*?frame.src="\/colaborador\/ecommerce.html"/)}});
