import test from "node:test";
import assert from "node:assert/strict";
import { statusRecebimento } from "../src/oficina/financeiro.js";

const hoje="2026-12-15";
test("status financeiro público da OS reflete o contas a receber sem expor valores",()=>{
  assert.deepEqual(statusRecebimento([],hoje),{status:"Sem lançamento no contas a receber",tom:"neutro"});
  assert.deepEqual(statusRecebimento([{total:10000,recebido:0,saldo:10000,vencimento:"2026-12-20"}],hoje),{status:"Pagamento em aberto",tom:"pendente"});
  assert.deepEqual(statusRecebimento([{total:10000,recebido:0,saldo:10000,vencimento:"2026-12-10"}],hoje),{status:"Pagamento em aberto · vencido",tom:"cancelada"});
  assert.deepEqual(statusRecebimento([{total:10000,recebido:4000,saldo:6000,vencimento:"2026-12-20"}],hoje),{status:"Parcialmente recebido",tom:"parcial"});
  assert.deepEqual(statusRecebimento([{total:10000,recebido:4000,saldo:6000,vencimento:"2026-12-10"}],hoje),{status:"Parcialmente recebido · vencido",tom:"cancelada"});
  assert.deepEqual(statusRecebimento([{total:10000,recebido:10000,saldo:0,vencimento:"2026-12-10"}],hoje),{status:"Recebido",tom:"ok"});
});
