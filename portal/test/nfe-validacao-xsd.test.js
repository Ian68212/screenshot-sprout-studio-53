import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import forge from "node-forge";
import { signInvoice } from "../src/nfe-homologacao.js";
import { validarNfeXsd } from "../src/nfe-validacao-xsd.js";
import { pacoteNfeXsd } from "../src/nfe-xsd-pacote.js";

// Dados e certificado inteiramente sintéticos. Não existe chamada à SEFAZ,
// credencial real, PFX do usuário ou dependência de openssl neste teste.
const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const cert = forge.pki.createCertificate();
cert.publicKey = forge.pki.publicKeyFromPem(keyPair.publicKey);
cert.serialNumber = "01";
cert.validity.notBefore = new Date("2026-01-01T00:00:00Z");
cert.validity.notAfter = new Date("2027-01-01T00:00:00Z");
cert.setSubject([{ name: "commonName", value: "APENAS TESTE XSD" }]);
cert.setIssuer(cert.subject.attributes);
cert.sign(forge.pki.privateKeyFromPem(keyPair.privateKey), forge.md.sha256.create());
const identity = { key: Buffer.from(keyPair.privateKey), leaf: forge.pki.certificateToPem(cert) };

export const xmlNfeTeste = '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">' +
  '<infNFe Id="NFe35261212345678000195550010000000011234567890" versao="4.00">' +
  '<ide><cUF>35</cUF><cNF>23456789</cNF><natOp>VENDA DE MERCADORIA</natOp><mod>55</mod>' +
  '<serie>1</serie><nNF>1</nNF><dhEmi>2026-12-13T10:00:00-03:00</dhEmi><tpNF>1</tpNF>' +
  '<idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV>' +
  '<tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>' +
  '<procEmi>0</procEmi><verProc>TESTE-XSD</verProc></ide>' +
  '<emit><CNPJ>12345678000195</CNPJ><xNome>EMITENTE SOMENTE TESTE</xNome>' +
  '<enderEmit><xLgr>RUA DE TESTE</xLgr><nro>100</nro><xBairro>BAIRRO TESTE</xBairro>' +
  '<cMun>3550308</cMun><xMun>SAO PAULO</xMun><UF>SP</UF><CEP>01001000</CEP>' +
  '<cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>110042490114</IE><CRT>3</CRT></emit>' +
  '<dest><CNPJ>00000000000191</CNPJ><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome>' +
  '<indIEDest>9</indIEDest></dest><det nItem="1"><prod><cProd>TESTE01</cProd>' +
  '<cEAN>SEM GTIN</cEAN><xProd>PRODUTO EXCLUSIVO DE TESTE</xProd><NCM>73269090</NCM>' +
  '<CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>100.0000000000</vUnCom>' +
  '<vProd>100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib>' +
  '<vUnTrib>100.0000000000</vUnTrib><indTot>1</indTot></prod><imposto>' +
  '<ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>100.00</vBC>' +
  '<pICMS>18.0000</pICMS><vICMS>18.00</vICMS></ICMS00></ICMS>' +
  '<PIS><PISAliq><CST>01</CST><vBC>100.00</vBC><pPIS>1.6500</pPIS><vPIS>1.65</vPIS></PISAliq></PIS>' +
  '<COFINS><COFINSAliq><CST>01</CST><vBC>100.00</vBC><pCOFINS>7.6000</pCOFINS>' +
  '<vCOFINS>7.60</vCOFINS></COFINSAliq></COFINS></imposto></det>' +
  '<total><ICMSTot><vBC>100.00</vBC><vICMS>18.00</vICMS><vICMSDeson>0.00</vICMSDeson>' +
  '<vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST>' +
  '<vFCPSTRet>0.00</vFCPSTRet><vProd>100.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg>' +
  '<vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol>' +
  '<vPIS>1.65</vPIS><vCOFINS>7.60</vCOFINS><vOutro>0.00</vOutro><vNF>100.00</vNF>' +
  '</ICMSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag>' +
  '<tPag>01</tPag><vPag>100.00</vPag></detPag></pag></infNFe></NFe>';
const signed = xml => signInvoice({ xml }, identity);

test("pacote embutido preserva exatamente os cinco schemas oficiais e o manifesto", async () => {
  const base = new URL("../schemas/nfe/PL_010i_v1.02/", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("manifest.json", base), "utf8"));
  assert.equal(pacoteNfeXsd.id, manifest.id);
  assert.equal(pacoteNfeXsd.arquivos.length, 5);
  for (const file of pacoteNfeXsd.arquivos) {
    const bytes = gunzipSync(Buffer.from(file.gzip, "base64"));
    assert.deepEqual(bytes, await readFile(new URL(file.nome, base)));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
    assert.deepEqual(manifest.arquivos.find(a => a.nome === file.nome), {
      nome: file.nome, bytes: bytes.length, sha256: file.sha256,
    });
  }
});

test("validação XSD real aceita NF-e sintética assinada sem modificar seus bytes", async () => {
  const xml = signed(xmlNfeTeste), digest = createHash("sha256").update(xml).digest("hex");
  assert.deepEqual(await validarNfeXsd(xml), { valido: true, schema: "PL_010i_v1.02",
    entrada: "nfe_v4.00.xsd", publicacao: "2026-12-07" });
  assert.equal(createHash("sha256").update(xml).digest("hex"), digest);
});

test("XSD rejeita assinatura ausente, ordem errada, campo tributário obrigatório e formato inválido", async () => {
  const casos = [
    xmlNfeTeste,
    signed(xmlNfeTeste.replace("<cUF>35</cUF><cNF>23456789</cNF>", "<cNF>23456789</cNF><cUF>35</cUF>")),
    signed(xmlNfeTeste.replace("<vBC>100.00</vBC>", "")),
    signed(xmlNfeTeste.replace("<qCom>1.0000</qCom>", "<qCom>VALOR-PESSOAL-NAO-EXIBIR</qCom>")),
    signed(xmlNfeTeste.replace("<cProd>TESTE01</cProd>", "<cProd segredo=\"VALOR-PESSOAL-NAO-EXIBIR\">TESTE01</cProd>")),
  ];
  for (const xml of casos) {
    await assert.rejects(validarNfeXsd(xml), error => {
      assert.equal(error.codigo, "NFEXSD_INVALIDO");
      assert.equal(error.status, 422);
      assert.ok(error.detalhes.length);
      assert.doesNotMatch(JSON.stringify({ message: error.message, detalhes: error.detalhes }),
        /VALOR-PESSOAL-NAO-EXIBIR|12345678000195|BEGIN CERTIFICATE|<NFe/);
      return true;
    });
  }
});

test("documentos externos e entradas excessivas são rejeitados antes de abrir o parser", async () => {
  for (const xml of [
    '<!DOCTYPE NFe SYSTEM "file:///etc/passwd"><NFe/>',
    '<!DOCTYPE NFe [<!ENTITY x SYSTEM "https://example.invalid/nfe">]><NFe>&x;</NFe>',
    "x".repeat(900001), "\0<NFe/>", "", null,
  ]) {
    await assert.rejects(validarNfeXsd(xml), { codigo: "NFEXSD_INVALIDO", status: 422 });
  }
  await assert.rejects(validarNfeXsd('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="file:///etc/passwd"/></NFe>'),
    { codigo: "NFEXSD_INVALIDO" });
});

test("concorrência limitada libera os workers após validações rejeitadas", async () => {
  const primeiro = validarNfeXsd("<NFe/>"), segundo = validarNfeXsd("<NFe/>");
  await assert.rejects(validarNfeXsd("<NFe/>"), { codigo: "NFEXSD_LIMITE", status: 503 });
  const results = await Promise.allSettled([primeiro, segundo]);
  assert.ok(results.every(r => r.status === "rejected" && r.reason.codigo === "NFEXSD_INVALIDO"));
  assert.equal((await validarNfeXsd(signed(xmlNfeTeste))).valido, true);
});

test("timeout termina o worker real e libera o próximo documento", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pendente = validarNfeXsd(signed(xmlNfeTeste));
  const rejeitado = assert.rejects(pendente, { codigo: "NFEXSD_TEMPO", status: 503 });
  t.mock.timers.tick(8000);
  await rejeitado;
  t.mock.timers.reset();
  assert.equal((await validarNfeXsd(signed(xmlNfeTeste))).valido, true);
});
