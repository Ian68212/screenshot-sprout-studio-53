import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const js=readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const fn=name=>js.slice(js.indexOf("function "+name+"("),js.indexOf("\n}",js.indexOf("function "+name+"("))+2);
test("NF-e de teste cancelada mantém XML e protocolo original e permite apenas consultar o cancelamento",()=>{
 const chave="0".repeat(22)+"888000000001"+"0".repeat(10);
 const data={pre:[],drafts:[{id:1}],os:[],test:[{chave,protocolo:"123"}]};
 const ctx={data,env:"homologacao",tab:"nfe",root:"",danfeLink:()=>null,fiscalAccess:{administrar:true,emitir:true}};
 vm.runInNewContext(fn("allFiscalRows")+"\n"+fn("rowActions"),ctx);
 const [original]=ctx.allFiscalRows();
 assert.equal(original.state,"autorizada");
 data.test[0].protocoloCancelamento="456";
 const rows=ctx.allFiscalRows();
 assert.equal(rows.length,1);
 const [row]=rows;
 assert.equal(row.state,"cancelada");
 assert.equal(row.protocol,"123");
 assert.equal(row.xml,original.xml);
 const actions=ctx.rowActions(row).filter(a=>a[3]).map(a=>a[1]);
 assert.ok(actions.includes("Ver cancelamento"));
 assert.ok(!actions.includes("Cancelar NF-e")&&!actions.includes("Carta de correção"));
});
