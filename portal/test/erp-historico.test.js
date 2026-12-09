import test from "node:test";
import assert from "node:assert/strict";
import { zipSync,strToU8 } from "fflate";
import { parseBackup } from "../src/erp-backup.js";
import { parseXml, testInvoice, sendTest } from "../src/nfe-homologacao.js";

test("guarda linhas repetidas, colunas entre aspas e bytes dos anexos do backup",()=>{
  const doc=strToU8("<fixture/>");
  const archive=zipSync({"contatos.csv":strToU8('ID;Nome\n1;"A; B"\n1;"A; B"\n'),"nfe.zip":zipSync({"nota.xml":doc})});
  const parsed=parseBackup(archive);
  assert.deepEqual(parsed.tables[0].rows,[["1","A; B"],["1","A; B"]]);
  assert.deepEqual(parsed.documents[0].bytes,Buffer.from(doc));
  assert.throws(()=>parseBackup(zipSync({"desconhecido.csv":strToU8("a")})));
});
test("recusa nota de produção ou XML com DTD antes de assinar",()=>{
  assert.throws(()=>parseXml('<!DOCTYPE x><NFe/>'));
  assert.throws(()=>testInvoice('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe><ide><tpAmb>1</tpAmb></ide></infNFe></NFe>',"01234567000199"));
});
test("um protocolo de outra chave nunca confirma uma emissão ou provoca reenvio",async()=>{
  const raw='<retConsSitNFe xmlns="http://www.portalfiscal.inf.br/nfe"><cStat>100</cStat><protNFe><infProt><tpAmb>2</tpAmb><cStat>100</cStat><chNFe>outra</chNFe></infProt></protNFe></retConsSitNFe>';
  const ops=[];
  await assert.rejects(sendTest('<NFe/>',"chave",null,null,async op=>{ops.push(op);return parseXml(raw).documentElement;}));
  assert.deepEqual(ops,["consulta"]);
});
