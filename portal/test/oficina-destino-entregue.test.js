import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

const ui=fs.readFileSync(new URL("../public/oficina/destino.js",import.meta.url),"utf8");
const backend=fs.readFileSync(new URL("../src/oficina/destino.js",import.meta.url),"utf8");

test("destino preparado de OS entregue pode ser confirmado sem reabrir a etapa",()=>{
  assert.match(ui,/o\.fase === "Entregue" && o\.dados\.destino && !o\.dados\.destinoPreparado/);
  assert.match(backend,/confirmaPreparadoEntregue/);
  assert.match(backend,/os\.dados\.destinoPreparado/);
});

test("confirmação consulta automaticamente o pedido informado na Central",()=>{
  assert.match(ui,/const r = await consultar\(numero\.value\.trim\(\)\)/);
  assert.match(ui,/if \(r\) selecionado\(r\.pedido\)/);
});


test("pedido concluído da Central é aceito quando já é o pedido do destino preparado",()=>{
  assert.match(backend,/mesmoPedidoPreparado/);
  assert.match(backend,/destinoPreparado\?\.pedido\?\.id/);
  assert.match(backend,/p\.status === "concluido" && !mesmoPedidoConfirmado && !mesmoPedidoPreparado/);
  assert.match(backend,/p\.status === "concluido"[\s\S]{0,220}destinoPreparado\?\.pedido\?\.id/);
});
