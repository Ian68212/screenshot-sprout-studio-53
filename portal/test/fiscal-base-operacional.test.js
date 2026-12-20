import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";
const source=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const code=source.slice(source.indexOf("function operationalFiscalRows("),source.indexOf("function rows(){"));
const ctx=vm.createContext({osRow:d=>({id:"os:"+d.id,source:"os",key:d.chave,state:"pendente",raw:d})});
vm.runInContext(code,ctx);
const corte="2026-12-20T08:43:00Z",chave="1".repeat(44);
const old={id:"pre:1",source:"pre",raw:{criado_em:"2026-12-19T10:00:00Z"}};
const fresh={id:"pre:2",source:"pre",raw:{criado_em:"2026-12-20T09:00:00Z"}};
const os={id:7,tipo:"Retorno",estado:"Registrado",chave};
const data={corte,rows:[os]};
test("base nova não inclui históricos e mantém os registros posteriores",()=>{
 const rows=ctx.operationalFiscalRows([old,fresh],data,"novas","nfe");
 assert.equal(rows.length,1);assert.equal(rows[0].id,fresh.id);
});
test("base Arcos preserva registros oficiais, sem repetir chave",()=>{
 const archived={id:"archive:"+chave,source:"archive",key:chave,state:"arquivo",raw:{criado_em:"2026-12-19T10:00:00Z"}};
 const rows=ctx.operationalFiscalRows([old,fresh,archived],data,"operacional","nfe");
 assert.equal(rows.length,2);assert.equal(rows[0].id,archived.id);
 assert.equal(ctx.operationalFiscalRows([old,fresh],data,"operacional","nfe")[0].state,"registrada");
});
test("histórico permanece intacto e fonte indisponível não inventa documentos",()=>{
 assert.equal(ctx.operationalFiscalRows([old,fresh],data,"historico","nfe").length,2);
 assert.equal(ctx.operationalFiscalRows([old,fresh],null,"operacional","nfe").length,0);
});
