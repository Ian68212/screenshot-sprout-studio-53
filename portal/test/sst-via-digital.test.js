import test from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "pdf-lib";
import sharp from "sharp";
import {modelo, validarModelo, personalizar, gerarPdf, hash} from "../src/sst-via-digital.js";

const doc={titulo:"Declaração de ciência"};
const m={tipo:"sst-modelo-v1",instrutor:false,blocos:[{texto:"Eu, {{nome}}, CPF {{cpf}}.",estilo:"texto",alinhar:"esquerda"}]};
const pessoa={nome:"Pessoa de Teste",cpf:"12345678901",matricula:"000123"};
test("gera uma via identificada, exige os dados e conserva o modelo original",()=>{
  assert.equal(modelo("documento anterior"),null);
  assert.ok(validarModelo(m));
  const via=personalizar(doc,m,pessoa,null);
  assert.match(via.blocos[0].texto,/Pessoa de Teste, CPF 123\.456\.789-01/);
  assert.match(m.blocos[0].texto,/\{\{nome\}\}/);
  assert.throws(()=>personalizar(doc,m,{nome:"Teste"},null),/CPF/);
  assert.equal(validarModelo({...m,blocos:[{...m.blocos[0],texto:"{{inexistente}}"}]}),false);
});
test("PDF multipágina contém foto e traço para instrutor e empregado",async()=>{
  const imagem=sharp({create:{width:100,height:40,channels:3,background:"white"}});
  const prova={nome:"Pessoa de Teste",instante:"2026-12-10T17:00:00.000Z",foto:(await imagem.clone().jpeg().toBuffer()).toString("base64"),assinatura:(await imagem.clone().png().toBuffer()).toString("base64")};
  const via=personalizar(doc,m,pessoa,prova);
  via.blocos[0].texto+="\n".repeat(90)+"Fim.";
  const bytes=await gerarPdf(via,prova,hash("teste"));
  assert.ok((await PDFDocument.load(bytes)).getPageCount()>=2);
  assert.ok((bytes.toString("latin1").match(/\/Subtype \/Image/g)||[]).length>=4);
});

test("identificação nova preserva matrícula textual e ordem",()=>{const v=personalizar(doc,m,pessoa,null,["matricula","nome"]);assert.equal(v.layout,"sst-institucional-v2");assert.deepEqual(v.identificacao,[{rotulo:"Matrícula",valor:"000123"},{rotulo:"Colaborador",valor:"Pessoa de Teste"}]);});
