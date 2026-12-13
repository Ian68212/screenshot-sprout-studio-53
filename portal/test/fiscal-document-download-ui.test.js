import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const start=source.indexOf("function attachmentLinks(row){");
const end=source.indexOf("async function ",start+1);
assert(start>=0&&end>start,"Render de links fiscais ausente");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const mockLink=row=>row.source==="prod"?"/download.pdf":row.source==="archive"?"/historico.pdf":"";
const render=runInNewContext(source.slice(start,end)+";attachmentLinks",{esc,danfeLink:mockLink});
test("links XML e DANFE são botões de download com ícones e descrição",()=>{
 const html=render({source:"archive",xml:"/arquivo.xml"});
 assert.match(html,/class="nf-document-actions"/);
 assert.match(html,/Baixar XML/);
 assert.match(html,/Baixar DANFE em PDF/);
 assert.match(html,/Documento fiscal eletrônico/);
 assert.match(html,/Original ou versão gerada/);
 assert.match(html,/href="\/arquivo.xml"/);
 assert.match(html,/href="\/historico.pdf"/);
 assert.equal((html.match(/<svg /g)||[]).length,4);
});
test("links de download só são renderizados quando existentes e são escapados",()=>{
 const html=render({source:"pre",xml:'/?a=1&b=2'});
 assert.match(html,/href="\/\?a=1&amp;b=2"/);
 assert.doesNotMatch(html,/nf-document-pdf/);
});
