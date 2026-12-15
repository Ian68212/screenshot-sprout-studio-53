import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const ui=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const server=await readFile(new URL("../src/oficina/notas-anexadas.js",import.meta.url),"utf8");
const finance=await readFile(new URL("../src/oficina/financeiro.js",import.meta.url),"utf8");
const dom=new JSDOM("");
const start=server.indexOf("export function conferirServico"),end=server.indexOf("export async function arquivoDaNota",start);
const conferir=runInNewContext(server.slice(start,end).replace("export function","function")+";conferirServico",{
 parseXml:xml=>new dom.window.DOMParser().parseFromString(xml,"application/xml"),
 falhar:(_status,msg)=>{throw Error(msg);}, texto:(v)=>String(v??"").trim(),
 codigoDocumento:v=>String(v).replace(/\D/g,""), numero:v=>Math.round(Number(v)*100),
});
const b={externa:"1",documentoExterno:"9",conferida:"1",emissor:"giss",numero:"123",codigo:"ABC123",data:"2026-12-15",valor:"100.00",prestador:"11111111000191",tomador:"22222222000191"};
const xml='<CompNfse><Nfse><InfNfse><Numero>123</Numero><CodigoVerificacao>ABC123</CodigoVerificacao><DataEmissao>2026-12-15T12:00:00</DataEmissao><PrestadorServico><Cnpj>11111111000191</Cnpj></PrestadorServico><TomadorServico><Cnpj>22222222000191</Cnpj></TomadorServico><Servico><Valores><ValorServicos>100.00</ValorServicos></Valores></Servico></InfNfse></Nfse></CompNfse>';
test("importação externa confere dados do XML selecionado",()=>{
 assert.equal(conferir(Buffer.from(xml),b).codigo,"ABC123");
 for (const changes of [{numero:"124"},{tomador:"33333333000191"},{valor:"200.00"},{data:"2026-12-16"},{codigo:"OUTRO"}]) {
  assert.throws(()=>conferir(Buffer.from(xml),{...b,...changes}),/não correspondem/);
 }
 assert.throws(()=>conferir(Buffer.from(xml.replace("</InfNfse>","<tpAmb>2</tpAmb></InfNfse>")),b),/produção/);
 assert.throws(()=>conferir(Buffer.from(xml.replace(/<InfNfse>[\s\S]*?<\/InfNfse>/,"")),b),/única NFS-e/);
});
test("opção externa só é liberada para rascunho de serviço da OS em produção",()=>{
 const can=runInNewContext(ui.slice(ui.indexOf("function canImportExternal"),ui.indexOf("function rowActions"))+";canImportExternal",{env:"producao",tab:"nfse"});
 const row={source:"os",raw:{tipo:"NFS-e"},state:"rascunho"};
 assert.equal(can(row),true);
 for(const rec of [{...row,state:"autorizada"},{...row,protocol:"123"},{...row,key:"123"},{...row,raw:{tipo:"NFS-e",temGiss:true}},{...row,source:"avulsa"}])assert.equal(can(rec),false);
});
test("rascunho selecionado é bloqueado por OS, id e ausência de protocolo",()=>{
 assert.match(finance,/WHERE os=\? AND id=\? AND tipo='NFS-e' AND chave_oficial IS NULL AND protocolo IS NULL FOR UPDATE/);
 assert.match(finance,/O rascunho selecionado não está mais disponível/);
 assert.match(finance,/await aplicarAgendaDaNota/);
 assert.match(ui,/Nota fiscal emitida\*/);
});
