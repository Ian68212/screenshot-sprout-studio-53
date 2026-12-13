import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const frontend=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const backend=await readFile(new URL("../src/erp-fiscal-central.js",import.meta.url),"utf8");
const start=frontend.indexOf("function danfeLink(row){");
const end=frontend.indexOf("function danfeSelected()",start);
assert(start>=0&&end>start,"Função de link da DANFE não encontrada");
const root="/colaborador/api/erp-historico";
const link=runInNewContext(frontend.slice(start,end)+";danfeLink",{root,encodeURIComponent});

test("a DANFE de nota histórica como a 454 usa origem arquivo e identificador numérico",()=>{
 const row={source:"archive",protocol:"135260000000001",key:"3".repeat(44),raw:{arquivo:454}};
 assert.equal(link(row),root+"/fiscal/central/danfe/arquivo/454");
});

test("o link original do XML autorizado em produção e homologação permanece válido",()=>{
 for(const kind of ["prod","test"]){
  const key="3".repeat(44);
  assert.equal(link({source:kind,protocol:"135260000000001",key}),root+"/fiscal/central/danfe/"+kind+"/"+key);
 }
});

test("uma DANFE histórica sem arquivo ou sem protocolo não produz link inválido",()=>{
 assert.equal(link({source:"archive",protocol:"135260000000001",raw:{arquivo:"454.xml"}}),"");
 assert.equal(link({source:"archive",protocol:null,raw:{arquivo:454}}),"");
 assert.equal(link({source:"pre",protocol:"135260000000001"}),"");
});

test("rota de servidor aceita alias legado archive mas restringe o identificador de arquivo",()=>{
 assert.match(backend,/req\.params\.origem==="archive"\?"arquivo":req\.params\.origem/);
 assert.match(backend,/if\(origem==="arquivo"\)\{\s*if\(!\/\^\[1-9\]\\d\{0,15\}\$\/\.test\(id\)\)/);
});
