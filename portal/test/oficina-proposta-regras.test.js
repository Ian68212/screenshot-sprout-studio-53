import test from "node:test";
import assert from "node:assert/strict";
import {numeroOficial,totalServicos,idValido,dataValida,descricaoFiscal,confirmarRecebimentoProposta} from "../src/proposta-regras.js";
test("numeração oficial global, determinística e sem reutilizar identificadores",()=>{
 assert.equal(numeroOficial(21,"2026-12-18"),"2026/PC-000021");
 assert.notEqual(numeroOficial(22,"2026-12-18"),numeroOficial(21,"2026-12-18"));
});
test("total em centavos arredondado por serviço",()=>{
 assert.equal(totalServicos([{descricao:"Soldagem",quantidade:3,valor:0.1},{descricao:"Fabricação",quantidade:1.5,valor:99.99}]),15029);
 for(const itens of [[],[{descricao:"",quantidade:1,valor:2}],[{descricao:"S",quantidade:0,valor:2}],[{descricao:"S",quantidade:1,valor:0}],[{descricao:"S",quantidade:1,valor:1.001}]])assert.throws(()=>totalServicos(itens));
});
test("datas e IDs válidos, descrição específica de serviços preservada",()=>{
 assert.equal(dataValida("2026-02-30"),false);assert.equal(dataValida("2026-12-18"),true);assert.equal(idValido("123"),123);assert.throws(()=>idValido("1 OR 1=1"));
 assert.equal(descricaoFiscal([{descricao:"Soldagem\n TIG",quantidade:2}]),"Soldagem\n TIG — quantidade: 2");
});

test("ciência do financeiro é idempotente e não altera o título ou a liquidação",async()=>{
 const calls=[],audits=[];let receipt=null;
 const stamp="2026-12-18 17:05:00";
 const run=async(sql,args)=>{
  calls.push([sql,args]);
  if(sql.startsWith("SELECT id FROM rp_erp_registro"))return [{id:9}];
  if(sql.startsWith("SELECT o.proposta_id"))return [{proposta_id:4,numero:"2026/PC-000004"}];
  if(sql.startsWith("SELECT recebido_em"))return receipt?[receipt]:[];
  if(sql.startsWith("INSERT INTO rp_proposta_recebimento_financeiro")){assert.deepEqual(args,[4,9,12]);receipt={recebido_em:stamp};return {insertId:4};}
  assert.fail("Consulta inesperada: "+sql);
 };
 const audit=async(...args)=>audits.push(args);
 assert.deepEqual(await confirmarRecebimentoProposta(run,9,12,"local",audit),{recebidoFinanceiro:true,recebidoFinanceiroEm:stamp,existente:false});
 assert.deepEqual(await confirmarRecebimentoProposta(run,9,13,"local",audit),{recebidoFinanceiro:true,recebidoFinanceiroEm:stamp,existente:true});
 assert.equal(calls.filter(([q])=>q.startsWith("INSERT")).length,1);
 assert.equal(calls.filter(([q])=>/^(UPDATE|DELETE)/.test(q)).length,0);
 assert.equal(audits.length,1);assert.equal(audits[0][0],12);assert.equal(audits[0][1],"proposta_recebida_financeiro");
});
test("recusa títulos inexistentes e não vinculados à proposta",async()=>{
 const noAudit=async()=>assert.fail("não deve registrar ciência");
 await assert.rejects(confirmarRecebimentoProposta(async()=>[],9,12,"local",noAudit),{status:404});
 let queries=0;
 await assert.rejects(confirmarRecebimentoProposta(async()=>++queries===1?[{id:9}]:[],9,12,"local",noAudit),{status:404});
 assert.equal(queries,2);
});
