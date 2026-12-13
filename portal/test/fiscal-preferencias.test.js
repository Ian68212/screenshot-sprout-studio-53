import test from "node:test";
import assert from "node:assert/strict";
import { fiscalDefaults, validarConfiguracaoFiscal, validarCsc } from "../src/fiscal-configuracoes.js";
test("migra as configurações antigas mantendo os padrões de NF-e",()=>{
 const d=fiscalDefaults(),old={frete:"1",presenca:"2",naturezas:d.naturezas};
 const result=validarConfiguracaoFiscal(old);
 assert.equal(result.frete,"1");assert.equal(result.nfe.ambiente,"producao");assert.equal(result.nfce.ambiente,"homologacao");
});
test("validação de preferências e contatos",()=>{
 const d=fiscalDefaults();d.nfe.exibirTotais=false;d.nfe.impressao.primeira=7;d.nfe.email.cc="teste@example.com";d.nfe.autorizados=[{nome:"Contato teste",documento:"123.456.789-09"}];
 assert.equal(validarConfiguracaoFiscal(d).nfe.autorizados[0].documento,"12345678909");
 assert.equal(validarConfiguracaoFiscal({...d,nfe:{...d.nfe,exibirTotais:"true"}}),null);
 assert.equal(validarConfiguracaoFiscal({...d,nfe:{...d.nfe,impressao:{primeira:-1,demais:0,canhoto:true}}}),null);
 assert.equal(validarConfiguracaoFiscal({...d,nfe:{...d.nfe,autorizados:[...d.nfe.autorizados,...d.nfe.autorizados]}}),null);
 assert.equal(validarConfiguracaoFiscal({...d,serie:2}),null);
 assert.equal(validarConfiguracaoFiscal({...d,nfe:{...d.nfe,email:{assunto:"ok",cc:"abc",mensagem:"ok"}}}),null);
});
test("CSC separado por UF e ambiente com identificador normalizado",()=>{
 const b={uf:"SP",ambiente:"homologacao",identificador:"000001",csc:"test-only"};
 assert.equal(validarCsc(b).identificador,"1");
 assert.equal(validarCsc({...b,uf:"XX"}),null);
 assert.equal(validarCsc({...b,ambiente:"outro"}),null);
});
