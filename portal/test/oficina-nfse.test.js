import test from "node:test";
import assert from "node:assert/strict";
import { testarGiss } from "../src/nfse-giss-homologacao.js";

const ns = "http://schemas.xmlsoap.org/wsdl/";
const definicoes = (xml) => '<definitions xmlns="'+ns+'">'+xml+'</definitions>';
const contrato = definicoes('<portType name="Nfse"><operation name="RecepcionarLoteRps"/><operation name="ConsultarLoteRps"/><operation name="ConsultarNfsePorRps"/></portType>');

test("consulta municipal confere operações do WSDL inclusive com importação local", async () => {
  const chamadas = [];
  const r = await testarGiss({}, async url => {
    chamadas.push(url.search);
    return chamadas.length === 1 ? definicoes('<import location="?wsdl=1"/>') : contrato;
  });
  assert.deepEqual(chamadas,["?wsdl", "?wsdl=1"]);
  assert.equal(r.operacoes.length, 3);
});

test("contrato incompleto, resposta HTML e importação externa não confirmam o teste", async () => {
  for (const doc of ["<html/>", definicoes(""), definicoes('<import location="https://example.org/x"/>')]) {
    let chamadas=0;
    await assert.rejects(testarGiss({},async()=>{chamadas++;return doc}), {codigo:"GISS_WSDL"});
    assert.equal(chamadas,1);
  }
});
