import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {normalizeOrder,validMenuAssignments} from "../src/menu-permissoes.js";

test("saved menu order is preserved verbatim",()=>{
 const ordem=["cadastro-clientes","inicio","central-pedidos","ordem-servico"];
 assert.deepEqual(normalizeOrder({ordem,ocultos:["inicio"],nomes:{}}).ordem,ordem);
});
test("sidebar does not impose a fixed business module order",()=>{
 const source=readFileSync(new URL("../public/menu-organizacao.js",import.meta.url),"utf8");
 assert.ok(!source.includes("const sequencia="));
 assert.ok(source.includes('e.style.setProperty("order",String(i),"important")'));
});

test("preserva categorias de navegação e configurações anteriores",()=>{
 const categorias={"cadastro-clientes":"categoria.pedidos-servicos","contas-pagar":"categoria.administrativo-sistema"};
 const cfg={ordem:["cadastro-clientes","contas-pagar"],ocultos:["contas-pagar"],nomes:{"cadastro-clientes":"Clientes"},categorias};
 assert.deepEqual(normalizeOrder(cfg),cfg);
 assert.deepEqual(normalizeOrder(["inicio"]).categorias,{});
});
test("impede destinos inválidos e mudança de grupo dos atalhos protegidos",()=>{
 for(const categorias of [{"inicio":"categoria.cadastros"},{"admin.controle":"categoria.financeiro"},{"admin.ordem":"categoria.financeiro"},{"shortcut.chat":"categoria.cadastros"},{"contas-pagar":"inexistente"},[]]){
  assert.equal(validMenuAssignments(categorias),false);
  assert.deepEqual(normalizeOrder({ordem:[],categorias}).categorias,{});
 }
 assert.equal(validMenuAssignments({"cadastro-clientes":"categoria.financeiro"}),true);
});
test("menu lateral conserva permissões originais e aplica a categoria configurada",()=>{
 const source=readFileSync(new URL("../public/menu-organizacao.js",import.meta.url),"utf8");
 assert.ok(source.includes("const g=displayCategory(k)"));
 assert.ok(source.includes("categoryAllowed(originalCategory(k))&&categoryAllowed(g)"));
});
