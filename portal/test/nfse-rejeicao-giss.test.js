import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loteRpsGiss } from "../src/oficina/rps-servico.js";

const central=fs.readFileSync(new URL("../src/erp-fiscal-central.js",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const lote=fs.readFileSync(new URL("../src/oficina/nfse-lote.js",import.meta.url),"utf8");
const financeiro=fs.readFileSync(new URL("../src/oficina/financeiro.js",import.meta.url),"utf8");
const giss=fs.readFileSync(new URL("../src/oficina/servico-giss.js",import.meta.url),"utf8");

test("RPS Giss usa os formatos XSD exigidos para alíquota, item LC116 e NBS",()=>{
  const xml=loteRpsGiss({
    numero:"2",serie:"NFSe",emissao:"2026-12-20",competencia:"2026-12-20",
    tomador:{documento:"42591651123456",nome:"PIL TESTE",endereco:"Rua A",numero:"1",bairro:"Centro",codigoMunicipio:"3525904",uf:"SP",cep:"13205005"},
    descricao:"MANUTENÇÃO CORRETIVA E RECUPERAÇÃO TÉCNICA DO CILINDRO N3 DE MÁQUINA PARA PRODUÇÃO DE SORVETES.",
    valor:"26689.65",prestador:{cnpj:"26764054000117",im:"168294"},
    config:{aliquotaIss:"4.00",itemListaServico:"14.05",codigoTributacaoMunicipio:"449",codigoNbs:"120029000"}
  });
  assert.match(xml,/<t:Aliquota>0\.0400<\/t:Aliquota>/);
  assert.match(xml,/<t:ItemListaServico>14\.05<\/t:ItemListaServico>/);
  assert.match(xml,/<t:CodigoNbs>120029000<\/t:CodigoNbs>/);
  const legacy=loteRpsGiss({
    numero:"2",serie:"NFSe",emissao:"2026-12-20",competencia:"2026-12-20",
    tomador:{documento:"42591651123456",nome:"PIL TESTE",endereco:"Rua A",numero:"1",bairro:"Centro",codigoMunicipio:"3525904",uf:"SP",cep:"13205005"},
    descricao:"MANUTENÇÃO CORRETIVA E RECUPERAÇÃO TÉCNICA DO CILINDRO N3 DE MÁQUINA PARA PRODUÇÃO DE SORVETES.",
    valor:"26689.65",prestador:{cnpj:"26764054000117",im:"168294"},
    config:{aliquotaIss:"4.00",itemListaServico:"14.05",codigoTributacaoMunicipio:"449",codigoNbs:"120029000"},incluirRtc:false
  });
  assert.doesNotMatch(legacy,/<t:IBSCBS>/);
  assert.doesNotMatch(legacy,/<t:trib>/);
});

test("Central Fiscal expõe mensagem municipal e diferencia RPS de número da NFS-e",()=>{
  assert.match(central,/mensagem:d\.giss\.mensagem/);
  assert.match(central,/rps:d\.giss\?\.numero/);
  assert.match(ui,/Retorno GissOnline:/);
  assert.match(ui,/RPS "\+x\.rps/);
});

test("NFS-e rejeitada pode ser corrigida e reenviada com o mesmo RPS",()=>{
  assert.match(lote,/\["Rascunho","Rejeitado"\]\.includes\(doc\.estado\)/);
  assert.match(lote,/rejeitado\?Number\(dados\.giss\.numero\):await reservarRps/);
  assert.match(financeiro,/reenvioRejeitado/);
  assert.match(giss,/Este RPS já está vinculado a outro documento fiscal/);
  assert.match(ui,/Corrigir e reenviar NFS-e/);
});


test("lote faz fallback de compatibilidade após E160 sem trocar o RPS",()=>{
  assert.match(lote,/retorno\?\.estado==="Recusado"&&\/\\bE160\\b\/i/);
  assert.match(lote,/criarXml\(false\)/);
  assert.match(lote,/compatibilidade="ABRASF 2\.04 sem grupos RTC"/);
});
