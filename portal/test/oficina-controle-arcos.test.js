import test from "node:test";
import assert from "node:assert/strict";
import { controleDaOrdem, maisDias } from "../src/oficina/controle-arcos.js";
import { gerarControleExcel } from "../src/oficina/controle-arcos-xlsx.js";
import { unzipSync, strFromU8 } from "fflate";
const base={dados:{destino:{documento:"42591651237666",sigla:"PIL",pedido:{numero:"6308973"}}},ordem:{value:0,paid:0},documentos:[],titulos:[],ultimoOrcamento:{preco:2668965,situacao:"Aprovado"},hoje:"2026-12-15"};
const nota={tipo:"NF-e",estado:"Autorizado",dados:{numero:"17",data:"2026-08-19",total:2668965,destinatario:"42591651237666"}};
test("sem nota: identifica destino e orçamento, sem emissão fictícia",()=>{
 const c=controleDaOrdem(base);assert.equal(c.nota,"Nota fiscal não emitida");assert.equal(c.cnpjRestaurante,"42.591.651/2376-66");assert.equal(c.sigla,"PIL");assert.equal(c.valor,2668965);assert.deepEqual(c.emissoes,[]);assert.deepEqual(c.vencimentos,[]);assert.equal(c.status,"SEM NOTA FISCAL");
});
test("45 dias, vencimento financeiro ajustado e pagamento",()=>{
 const input={...base,documentos:[nota]};const c=controleDaOrdem(input);
 assert.equal(maisDias("2026-08-19",45),"2026-10-03");assert.deepEqual(c.vencimentos,["2026-10-03"]);assert.equal(c.status,"VENCIDA");
 const ajustado={...input,ordem:{value:2668965,paid:0},titulos:[{saldo:2668965,vencimento:"2027-01-04",situacao:"Aberta"}]};
 assert.equal(controleDaOrdem(ajustado).status,"A VENCER");assert.deepEqual(controleDaOrdem(ajustado).vencimentos,["2027-01-04"]);
 assert.equal(controleDaOrdem({...ajustado,ordem:{value:2668965,paid:2668965},titulos:[{saldo:0,vencimento:"2027-01-04",situacao:"Recebida"}]}).status,"PAGA");
});
test("desconsidera canceladas e sinaliza divergência de destinatário",()=>{
 assert.equal(controleDaOrdem({...base,documentos:[{...nota,estado:"Cancelado"}]}).nota,"Nota fiscal não emitida");
 assert.equal(controleDaOrdem({...base,documentos:[{...nota,dados:{...nota.dados,destinatario:"00000000000000"}}]}).status,"CONFERIR");
});
test("XLSX com datas, valor numérico, total e texto seguro",()=>{
 const c=controleDaOrdem({...base,documentos:[nota]});
 const zip=unzipSync(gerarControleExcel([{controle:c},{controle:{...c,pedido:"=2+2"}}],{nome:"Rodrinoxpro",cnpj:"26764054000117"}));
 const sheet=strFromU8(zip["xl/worksheets/sheet1.xml"]);
 assert.match(sheet,/<f>SUM\(I2:I3\)<\/f><v>53379\.30<\/v>/);
 assert.match(sheet,/<c r="I2" s="3"><v>26689\.65<\/v>/);
 assert.match(sheet,/<c r="G2" s="2"><v>\d+<\/v>/);
 assert.match(sheet,/<c r="E3" t="inlineStr"[^>]*><is><t xml:space="preserve">=2\+2<\/t>/);
});

test("OS importada com destino preparado exporta CNPJ, sigla e pedido antes da emissão",()=>{
 const preparado={documento:"42591651237666",sigla:"PIL",numero:"6482974",pedido:null};
 const c=controleDaOrdem({...base,dados:{destinoPreparado:preparado},ordem:{value:0,paid:0,order:"6482974"}});
 assert.equal(c.cnpjRestaurante,"42.591.651/2376-66");
 assert.equal(c.sigla,"PIL");assert.equal(c.pedido,"6482974");assert.equal(c.status,"SEM NOTA FISCAL");
 const zip=unzipSync(gerarControleExcel([{controle:c}],{nome:"Rodrinoxpro",cnpj:"26764054000117"}));
 const sheet=strFromU8(zip["xl/worksheets/sheet1.xml"]);
 assert.match(sheet,/<c r="C2"[^>]*><is><t[^>]*>42\.591\.651\/2376-66<\/t>/);
 assert.match(sheet,/<c r="D2"[^>]*><is><t[^>]*>PIL<\/t>/);
 assert.match(sheet,/<c r="E2"[^>]*><is><t[^>]*>6482974<\/t>/);
});
test("destino confirmado tem prioridade sobre preparação antiga ou origem",()=>{
 const c=controleDaOrdem({...base,dados:{...base.dados,destinoPreparado:{documento:"11111111111111",sigla:"ABC"},cnpj:"99999999999999",sigla:"XYZ"}});
 assert.equal(c.cnpjRestaurante,"42.591.651/2376-66");assert.equal(c.sigla,"PIL");
 const semDestino=controleDaOrdem({...base,dados:{cnpj:"99999999999999",sigla:"XYZ"}});
 assert.equal(semDestino.cnpjRestaurante,"");assert.equal(semDestino.sigla,"");
});
