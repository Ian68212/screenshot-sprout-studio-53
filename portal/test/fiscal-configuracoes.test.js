import test from "node:test";
import assert from "node:assert/strict";
import { fiscalDefaults, validarConfiguracaoFiscal } from "../src/fiscal-configuracoes.js";
test("padrões fiscais permitem apenas campos de preenchimento e naturezas conhecidas",()=>{
 const dados=fiscalDefaults();dados.frete="1";dados.presenca="2";dados.naturezas.Venda="  Venda de produtos  ";
 assert.equal(validarConfiguracaoFiscal(dados).naturezas.Venda,"Venda de produtos");
 assert.equal(validarConfiguracaoFiscal({...dados,serie:"2"}),null);
 assert.equal(validarConfiguracaoFiscal({...dados,frete:"99"}),null);
 assert.equal(validarConfiguracaoFiscal({...dados,naturezas:{...dados.naturezas,Venda:"x".repeat(61)}}),null);
 assert.equal(validarConfiguracaoFiscal({...dados,naturezas:{...dados.naturezas,Venda:"a\nb"}}),null);
 assert.equal(validarConfiguracaoFiscal({...dados,naturezas:{Venda:"Venda"}}),null);
});
