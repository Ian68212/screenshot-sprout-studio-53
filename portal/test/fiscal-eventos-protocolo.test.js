import test from "node:test";
import assert from "node:assert/strict";
import { respostaEvento } from "../src/nfe-eventos-central.js";
import { parseXml } from "../src/nfe-homologacao.js";

const NS = "http://www.portalfiscal.inf.br/nfe";
const chave = "35261212345678000195550010000004771123456780";
const expected = tipo => ({ chave, ambiente: "2", tipo, sequencia: 1 });
function response({ tipo = "110110", codigo = "135", protocolo = "135260000000001", ambiente = "2", sequencia = 1 } = {}) {
  return parseXml(`<retEnvEvento xmlns="${NS}" versao="1.00"><tpAmb>${ambiente}</tpAmb><cStat>128</cStat><retEvento versao="1.00"><infEvento><tpAmb>${ambiente}</tpAmb><chNFe>${chave}</chNFe><tpEvento>${tipo}</tpEvento><nSeqEvento>${sequencia}</nSeqEvento><cStat>${codigo}</cStat><xMotivo>Resultado do evento de teste</xMotivo><nProt>${protocolo}</nProt></infEvento></retEvento></retEnvEvento>`).documentElement;
}

test("cStat 155 nunca registra CC-e, mesmo acompanhado de protocolo válido", () => {
  for (const protocolo of ["135260000000001", "13526000000000123"]) {
    const result = respostaEvento(response({ codigo: "155", protocolo }), expected("110110"));
    assert.equal(result.aceito, false);
    assert.equal(result.protocolo, null);
    assert.equal(result.codigo, "155");
  }
});

test("cStat 135 aceita CC-e/cancelamento e 155 aceita só cancelamento com protocolo de 15 ou 17 dígitos", () => {
  for (const [tipo, codigo] of [["110110", "135"], ["110111", "135"], ["110111", "155"]]) {
    for (const protocolo of ["135260000000001", "13526000000000123"]) {
      const result = respostaEvento(response({ tipo, codigo, protocolo }), expected(tipo));
      assert.equal(result.aceito, true, `${tipo}/${codigo}/${protocolo.length}`);
      assert.equal(result.protocolo, protocolo);
    }
  }
});

test("lote processado, evento não vinculado ou protocolo inválido não se tornam registro confirmado", () => {
  for (const tipo of ["110110", "110111"]) {
    for (const codigo of ["128", "136", "573"]) {
      const result = respostaEvento(response({ tipo, codigo }), expected(tipo));
      assert.equal(result.aceito, false);
      assert.equal(result.protocolo, null);
    }
    for (const protocolo of ["", "12345678901234", "1234567890123456", "123456789012345678", "ABCDEFGHIJKLMNO"]) {
      const result = respostaEvento(response({ tipo, protocolo }), expected(tipo));
      assert.equal(result.aceito, false);
      assert.equal(result.protocolo, null);
    }
  }
});

test("cancelamento em produção só aceita protocolo de evento e lote efetivamente processado", () => {
  const production={...expected("110111"),ambiente:"1"};
  for(const code of ["135","155"]){
    const got=respostaEvento(response({tipo:"110111",ambiente:"1",codigo:code}),production);
    assert.equal(got.aceito,true);assert.equal(got.protocolo,"135260000000001");
  }
  const responseWrongBatch=response({tipo:"110111",ambiente:"1"});
  responseWrongBatch.getElementsByTagNameNS(NS,"cStat")[0].textContent="999";
  assert.throws(()=>respostaEvento(responseWrongBatch,production),/lote do evento não foi processado/);
  const duplicate=respostaEvento(response({tipo:"110111",ambiente:"1",codigo:"573"}),production);
  assert.equal(duplicate.aceito,false);assert.equal(duplicate.protocolo,null);
});

test("protocolo aceito continua vinculado à chave, ambiente, tipo e sequência do pedido", () => {
  const root = response();
  for (const mismatch of [{ chave: "9".repeat(44) }, { ambiente: "1" }, { tipo: "110111" }, { sequencia: 2 }]) {
    assert.throws(() => respostaEvento(root, { ...expected("110110"), ...mismatch }), /não vinculada ao evento/);
  }
});
