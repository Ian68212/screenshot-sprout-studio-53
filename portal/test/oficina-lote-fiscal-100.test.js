import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server=await readFile(new URL("../src/oficina/ordens.js",import.meta.url),"utf8");
const ui=await readFile(new URL("../public/oficina/ordens.js",import.meta.url),"utf8");
const html=await readFile(new URL("../public/oficina/ordens.html",import.meta.url),"utf8");

test("painel principal carrega até 100 OS por página",()=>{
  assert.match(server,/const limite = painel \? 100 : 50/);
  assert.match(ui,/limite: "100"/);
  assert.match(html,/Marcar todas \(até 100\)/);
});

test("seleção de OS oferece dispensa e reativação da NF de produto em lote",()=>{
  assert.match(server,/export async function dispensarProdutoEmLote/);
  assert.match(server,/item:"nfe",dispensado,justificativa,lote:true/);
  assert.match(ui,/NF de produto como não necessária/);
  assert.match(ui,/Voltar a exigir NF de produto/);
  assert.match(html,/id="dispensarProdutoMarcadas"/);
  assert.match(html,/id="exigirProdutoMarcadas"/);
});
