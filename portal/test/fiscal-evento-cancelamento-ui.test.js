import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const begin=source.indexOf('function eventSend(');
const end=source.indexOf('async function eventConsult(',begin);
const fragment=source.slice(begin,end);

test("cancelamento em produção não exibe seleção de arquivo nem senha A1",()=>{
 assert(begin>=0&&end>begin);
 assert.match(fragment,/production\?'':certFields\(\)/);
 assert.match(fragment,/certificado digital A1 configurado/);
 assert.match(fragment,/data-form="eventSend"/);
 assert.match(fragment,/semCirculacao/);
 assert.match(fragment,/cienciaForaPrazo/);
});
test("outras operações que usam o campo de certificado continuam preservadas",()=>{
 assert.match(source,/const certFields=\(\)=>/);
 assert.match(source,/async function eventConsult/);
 assert.match(source,/multipart\(form,production\?/);
});
