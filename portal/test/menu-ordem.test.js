import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {normalizeOrder} from "../src/menu-permissoes.js";

test("saved menu order is preserved verbatim",()=>{
 const ordem=["cadastro-clientes","inicio","central-pedidos","ordem-servico"];
 assert.deepEqual(normalizeOrder({ordem,ocultos:["inicio"],nomes:{}}).ordem,ordem);
});
test("sidebar does not impose a fixed business module order",()=>{
 const source=readFileSync(new URL("../public/menu-organizacao.js",import.meta.url),"utf8");
 assert.ok(!source.includes("const sequencia="));
 assert.ok(source.includes('e.style.setProperty("order",String(i),"important")'));
});
