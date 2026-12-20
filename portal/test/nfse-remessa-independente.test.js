import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const giss=fs.readFileSync(new URL("../src/oficina/servico-giss.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const financeiro=fs.readFileSync(new URL("../src/oficina/financeiro.js",import.meta.url),"utf8");

test("NFS-e de serviço não é bloqueada por saldo de remessa/retorno",()=>{
  const trecho=giss.match(/export async function operarServicoGiss[\s\S]*/)?.[0]||"";
  assert.doesNotMatch(trecho,/saldoRemessas\(/);
  assert.match(financeiro,/export async function saldoRemessas/);
  assert.match(financeiro,/prepararNfeDaOficina[\s\S]{0,500}saldoRemessas/);
});

test("falha do lote mantém o número real da OS no retorno",()=>{
  assert.match(lote,/let osErro=null/);
  assert.match(lote,/osErro=doc\?\.os\|\|null/);
  assert.match(lote,/resultados\.push\(\{id,os:osErro,ok:false/);
});
