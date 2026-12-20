import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

const html=fs.readFileSync(new URL("../public/oficina/ordens.html",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../public/oficina/ordens.js",import.meta.url),"utf8");
const routes=fs.readFileSync(new URL("../src/oficina/rotas.js",import.meta.url),"utf8");
const financeiro=fs.readFileSync(new URL("../src/oficina/financeiro.js",import.meta.url),"utf8");

test("lista financeira de OS expõe filtros, seleção e envio em lote",()=>{
  for(const id of ["financeListView","financeSearch","financeStatus","financeFiscal","financeSelectAll","financeSendSelected","financeRows"])
    assert.match(html,new RegExp('id="'+id+'"'));
  assert.match(ui,/Lista de OS · Contas a Receber/);
  assert.match(ui,/ordens-contas-receber/);
  assert.match(ui,/enviar-contas-receber-lote/);
  assert.match(ui,/financeSelecionadas\.size >= 100/);
});

test("backend preserva a regra oficial de envio por OS e limita o lote",()=>{
  assert.match(routes,/\/ordens-contas-receber/);
  assert.match(routes,/\/ordens\/enviar-contas-receber-lote/);
  assert.match(routes,/itens\.length > 100/);
  assert.match(routes,/enviarContasReceber\(db, os, \{ vencimento, forma \}\)/);
  assert.match(financeiro,/export async function listarEnviosContasReceber/);
  assert.match(financeiro,/estado === "enviada"|estado,/);
  assert.match(financeiro,/saldoEnviar/);
  assert.match(financeiro,/dados\.destinoPreparado \|\| dados\.destino/);
  assert.match(financeiro,/Confirme o destino preparado antes de enviar ao financeiro/);
  assert.match(ui,/Destino preparado · aguardando confirmação definitiva/);
});


test("envio financeiro usa destino confirmado quando destinatário fiscal está incompleto e mostra o erro individual",()=>{
  assert.match(financeiro,/function destinoParaCobranca\(os\)/);
  assert.match(financeiro,/return fiscalValido[\s\S]{0,120}destino \|\| fiscal/);
  assert.match(ui,/falhas\.slice\(0,3\)\.map\(x=>siglaOS\(x\.id\)\+" · "\+\(x\.erro/);
});
