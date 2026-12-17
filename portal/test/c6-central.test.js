import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const backend=readFileSync(new URL("../src/c6-central.js",import.meta.url),"utf8");
const ui=readFileSync(new URL("../public/oficina/c6-central-ui.js",import.meta.url),"utf8");
const context={createHash,Intl,Date};vm.createContext(context);
vm.runInContext(backend.slice(backend.indexOf("const fail="),backend.indexOf("let ready;")).replaceAll("export function","function"),context);
const plain=x=>JSON.parse(JSON.stringify(x));
test("extrato exige referência única, valor positivo e data válida",()=>{
 const input={reference:"TX-123",date:"2026-12-15",type:"C",amount:12550,description:"Crédito"};
 const row=context.normalizeStatementRow(input,"2026-12-17");
 assert.equal(row.amount,12550);
 assert.equal(row.identity,context.normalizeStatementRow(input,"2026-12-17").identity);
 assert.throws(()=>context.normalizeStatementRow({...input,reference:""},"2026-12-17"));
 assert.throws(()=>context.normalizeStatementRow({...input,date:"2026-02-30"},"2026-12-17"));
 assert.throws(()=>context.normalizeStatementRow({...input,date:"2026-12-18"},"2026-12-17"));
 assert.throws(()=>context.normalizeStatementRow({...input,amount:0},"2026-12-17"));
});
test("conciliação exige conta, data, direção e valor exatos",()=>{
 const s={conta_id:"1",data:"2026-12-15",tipo:"D",valor:12550};
 const m={accountId:"1",date:"2026-12-15",type:"D",value:12550};
 assert.equal(context.matchStatement(s,m),true);
 for(const bad of [{accountId:"2"},{date:"2026-12-16"},{type:"C"},{value:12549}])assert.equal(context.matchStatement(s,{...m,...bad}),false);
});
test("solicitação rejeita títulos pagos, alterados e valores divergentes",()=>{
 const t={version:5,status:"open",balance:12300};
 assert.equal(context.validatePaymentTitle(t,5).balance,12300);
 assert.throws(()=>context.validatePaymentTitle(t,4));
 assert.throws(()=>context.validatePaymentTitle({...t,status:"paid"},5));
 assert.throws(()=>context.validatePaymentTitle(t,5,12000));
});
test("segregação de aprovação interna",()=>{
 const p={situacao:"pendente",solicitante:7};
 assert.doesNotThrow(()=>context.validateApproval(p,8));
 assert.throws(()=>context.validateApproval(p,"7"));
 assert.throws(()=>context.validateApproval({...p,situacao:"aprovada"},8));
});
test("modelo CSV mantém centavos e descrição com ponto e vírgula",()=>{
 const scope={};vm.createContext(scope);
 vm.runInContext(ui.slice(ui.indexOf("function parseCSV"),ui.indexOf("$('importStatement').onclick")),scope);
 const rows=scope.parseCSV('referencia;data;tipo;valor;descricao\nTX1;15/12/2026;D;125,50;"Teste; descrição"');
 assert.deepEqual(plain(rows),[{reference:"TX1",date:"2026-12-15",type:"D",amount:12550,description:"Teste; descrição"}]);
 assert.throws(()=>scope.parseCSV("referencia;data;tipo;valor;descricao\nTX1;2026-12-15;D;1.000,00;Teste"));
});
test("central não transmite ordens ou movimenta o ERP",()=>{
 assert.match(backend,/producaoLiberada:false/);
 assert.doesNotMatch(backend,/UPDATE rp_erp_registro|INSERT INTO rp_erp_registro|https\.request|prepararBaixa\(/);
 assert.match(backend,/transmitido:false/);
 assert.match(backend,/baixaGerada:false/);
});
