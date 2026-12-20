import test from "node:test";
import assert from "node:assert/strict";
import { criarLote, consultaXml } from "../src/nfse-rps-teste.js";
import { lerLote } from "../src/oficina/servico-giss.js";

const prestador = {cnpj:"11222333000181", im:"123456", numero:"27", dia:"2026-12-10"};
const tomador = "<t:TomadorServico><t:IdentificacaoTomador><t:CpfCnpj><t:Cnpj>98765432000110</t:Cnpj></t:CpfCnpj></t:IdentificacaoTomador></t:TomadorServico>";
const xml = criarLote(prestador).replace("<t:OptanteSimplesNacional>",tomador+"<t:OptanteSimplesNacional>").replace("<t:Serie>HML","<t:Serie>RX");
test("extrai identificação do lote e consulta o mesmo RPS de produção",()=>{
  const {r,ids}=lerLote(xml);
  assert.equal(r.tomador,"98765432000110");
  assert.equal(r.numero,"27");
  assert.deepEqual(ids,["RPS27","LT27"]);
  assert.match(consultaXml(r),/<t:Serie>RX<\/t:Serie>/);
});
test("recusa lotes com vários RPS ou sem tomador",()=>{
  assert.throws(()=>lerLote(xml.replace("QuantidadeRps>1","QuantidadeRps>2")));
  assert.throws(()=>lerLote(xml.replace(tomador,"")));
});

import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assinarXmlLote } from "../src/nfse-rps-teste.js";
import { parseXml } from "../src/nfe-homologacao.js";

test("o RPS e o lote enviados possuem assinaturas individuais sobre os IDs corretos",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"giss-teste-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=Teste",
    "-keyout","key","-out","cert"],{cwd:dir,stdio:"ignore"});
  const {ids}=lerLote(xml);
  const signed=assinarXmlLote(xml,ids,{key:await readFile(join(dir,"key")),leaf:await readFile(join(dir,"cert"),"utf8")});
  const ds="http://www.w3.org/2000/09/xmldsig#";
  const assinaturas=Array.from(parseXml(signed).getElementsByTagNameNS(ds,"Signature"));
  assert.deepEqual(assinaturas.map(sig=>[sig.parentNode.localName,sig.getElementsByTagNameNS(ds,"Reference")[0].getAttribute("URI")]),
    [["Rps","#RPS27"],["EnviarLoteRpsEnvio","#LT27"]]);
});
