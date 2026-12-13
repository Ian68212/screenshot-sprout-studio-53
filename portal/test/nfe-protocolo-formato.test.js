import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import test from "node:test";
import { exchangeProduction, parseXml, processProduction, statusResult } from "../src/nfe-homologacao.js";
import { cancelamentoConsultado } from "../src/nfe-producao.js";

const ns = "http://www.portalfiscal.inf.br/nfe";
const key = "35261212345678000195550010000000011234567890";

test("parser da resposta SOAP aceita cStat de três/quatro dígitos e recusa formatos incorretos sem rede", async t => {
  let code = "1187", ambiente = "1", requests = 0;
  t.mock.method(https, "request", (_url, _options, callback) => {
    requests++;
    const req = new EventEmitter();
    req.end = () => queueMicrotask(() => {
      const response = new EventEmitter(); response.statusCode = 200;
      response.resume = () => {}; response.destroy = error => response.emit("error", error);
      callback(response);
      response.emit("data", Buffer.from('<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>' +
        '<retEnviNFe xmlns="' + ns + '"><tpAmb>' + ambiente + '</tpAmb><cStat>' + code + '</cStat>' +
        '<xMotivo>Retorno exclusivamente sintético</xMotivo></retEnviNFe></soap:Body></soap:Envelope>'));
      response.emit("end");
    });
    return req;
  });
  const request = () => exchangeProduction("autorizar", "<enviNFe/>", { key: "fixture", cert: "fixture" });
  assert.equal(statusResult(await request()).codigo, "1187");
  code = "225"; assert.equal(statusResult(await request()).codigo, "225");
  for (code of ["12", "12345", "10X", "100 "]) await assert.rejects(request(), { codigo: "RESPOSTA_INVALIDA" });
  code = "100"; ambiente = "2"; await assert.rejects(request(), { codigo: "RESPOSTA_INVALIDA" });
  assert.equal(requests, 7);
});

test("correlação do protocolo aceita 15/17 dígitos e mantém validação de chave, ambiente e digest", async () => {
  // Este teste cobre somente a correlação do retorno. Assinatura criptográfica
  // e XSD do documento completo são exercitados em nfe-validacao-xsd.test.js.
  const signed = '<NFe xmlns="' + ns + '"><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><DigestValue>dGVzdGU=</DigestValue></Signature></NFe>';
  const response = (nProt, overrides = {}) => parseXml('<retConsSitNFe xmlns="' + ns + '"><tpAmb>1</tpAmb><cStat>100</cStat>' +
    '<protNFe><infProt><tpAmb>' + (overrides.ambiente || "1") + '</tpAmb><chNFe>' + (overrides.chave || key) + '</chNFe>' +
    '<nProt>' + nProt + '</nProt><digVal>' + (overrides.digest || "dGVzdGU=") + '</digVal><cStat>100</cStat>' +
    '</infProt></protNFe></retConsSitNFe>').documentElement;
  for (const nProt of ["135260000000001", "13526000000000001"]) {
    const result = await processProduction(signed, key, null, false, async operation => {
      assert.equal(operation, "consulta"); return response(nProt);
    });
    assert.equal(result.protocolo, nProt); assert.equal(result.autorizada, true);
  }
  for (const [nProt, overrides] of [["1352600000000001", {}], ["135260000000000001", {}],
    ["13526000000000001", { ambiente: "2" }], ["13526000000000001", { chave: "3".repeat(44) }],
    ["13526000000000001", { digest: "b3V0cm8=" }]]) {
    await assert.rejects(processProduction(signed, key, null, false, async () => response(nProt, overrides)),
      { codigo: "PROTOCOLO_DIVERGENTE" });
  }
});

test("cancelamento consultado preserva protocolos 15/17 e rejeita tamanho 16", () => {
  const response = nProt => parseXml('<retConsSitNFe xmlns="' + ns + '"><tpAmb>1</tpAmb><chNFe>' + key + '</chNFe>' +
    '<cStat>101</cStat><procEventoNFe><retEvento><infEvento><tpAmb>1</tpAmb><chNFe>' + key + '</chNFe>' +
    '<tpEvento>110111</tpEvento><cStat>135</cStat><nProt>' + nProt + '</nProt></infEvento></retEvento></procEventoNFe></retConsSitNFe>').documentElement;
  for (const protocol of ["135260000000001", "13526000000000001"]) {
    assert.equal(cancelamentoConsultado(response(protocol), key).protocolo, protocol);
  }
  assert.equal(cancelamentoConsultado(response("1352600000000001"), key), null);
});
