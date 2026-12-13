import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source=await readFile(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
const start=source.indexOf("const nfPaymentOptions=");
const end=source.indexOf("function manual(row){",start);
assert(start>=0&&end>start,"Funções de pagamento não encontradas");
const js=source.slice(start,end);
const normalize=v=>String(v??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const {options,selection,markup}=runInNewContext(js+";({options:nfPaymentOptions,selection:nfPaymentSelection,markup:nfPaymentOptionMarkup})",{normalize,esc});

test("as formas de pagamento fiscais são selecionáveis sem digitar texto",()=>{
 const entries=options.map(x=>x[0]);
 for(const mode of ["Dinheiro","Cheque","Boleto","Depósito bancário","PIX","Transferência bancária","Sem pagamento"])
  assert(entries.includes(mode),mode);
 assert.equal(entries[0],"");
});

test("notas antigas preservam forma de pagamento reconhecida ou mostram revisão",()=>{
 for(const [raw,expected] of [["15","Boleto"],["17","PIX"],["18","Transferência bancária"],["Boleto bancário","Boleto"],["Depósito","Depósito bancário"],["90","Sem pagamento"]])
  assert.equal(selection(raw),expected);
 assert.match(markup("17"),/value="PIX" selected/);
 assert.match(markup("Modalidade antiga"),/Valor anterior: Modalidade antiga \(revise\)/);
});

test("parcelas não oferecem a modalidade fiscal sem pagamento",()=>{
 assert.doesNotMatch(markup("",false),/value="Sem pagamento"/);
 assert.match(markup("",false),/value="Boleto"/);
 assert.match(markup("",false),/value="PIX"/);
 assert.match(markup("",false),/value="Transferência bancária"/);
});

test("tela principal e parcelas usam os seletores e não campo livre",()=>{
 assert.match(source,/f\("pagamento","Forma de pagamento",6,"",nfPaymentOptions\)/);
 assert.match(source,/nfPaymentOptionMarkup\(item\.forma\|\|"",false\)/);
 assert.match(source,/select data-nf-pay="forma"/);
});
