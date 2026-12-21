import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { situacaoFolha, pdfFolhaColaborador, viaFolhaColaborador, FOLHA_MODELO_VERSAO } from "../src/rh-ponto-folha.js";
import { readFile } from "node:fs/promises";

const calc=(values={})=>Object.entries({"Faltas":"—","Atras.":"—","Adian.":"—","Carga":"09:00","DSR":"—","Folga":"—","Ex50%":"—",...values}).map(([nome,valor])=>({nome,valor}));
const row=(dia,marcacoes,values)=>({dia,marcacoes,calculos:calc(values)});
const marks=["07:00","12:00","13:00","17:00","","","","","",""];
const none=Array(10).fill("");
test("uses official deviations and confirmed absence, never assumes weekend equals rest",()=>{
 assert.equal(situacaoFolha(row("2026-12-01",marks)),"regular");
 assert.equal(situacaoFolha(row("2026-12-01",marks,{"Atras.":"00:15"})),"diferenca");
 assert.equal(situacaoFolha(row("2026-12-01",marks,{"Adian.":"00:15"})),"diferenca");
 assert.equal(situacaoFolha(row("2026-12-01",marks,{"Ex50%":"00:15"})),"diferenca");
 assert.equal(situacaoFolha(row("2026-12-02",none,{"Faltas":"09:00"})),"falta");
 assert.equal(situacaoFolha(row("2026-12-05",none,{"Carga":"00:00"})),"folga");
 assert.equal(situacaoFolha(row("2026-12-05",none,{"Faltas":"09:00"}),[{inicio:"2026-12-05",fim:"2026-12-06"}]),"afastamento");
 assert.equal(situacaoFolha(row("2026-12-05",none)),"semMarcacoes");
 assert.equal(situacaoFolha(row("2026-12-01",["07:00","","","","","","","","",""])),"conferir");
 assert.equal(situacaoFolha({dia:"2026-12-01",marcacoes:marks,calculos:[]}),"conferir");
 assert.equal(situacaoFolha(row("2026-12-01",marks,{"Atras.":"Indisponível"})),"conferir");
});
const v={nome:"COLABORADOR TESTE",inicio:"2026-12-01",fim:"2026-12-10",linhas:[
 row("2026-12-01",marks),row("2026-12-02",["07:15","12:00","13:00","17:00"],{"Atras.":"00:15"}),row("2026-12-03",none,{"Faltas":"09:00"}),row("2026-12-05",none,{"Carga":"00:00"})],afastamentos:[],totais:[{nome:"CARGA INTERNA",valor:"32:00"}]};
async function texts(buf){const doc=await getDocument({data:new Uint8Array(buf),isEvalSupported:false,useSystemFonts:true}).promise;try{const out=[];for(let n=1;n<=doc.numPages;n++){const p=await doc.getPage(n);const c=await p.getTextContent();out.push(c.items.map(i=>i.str).join(" "));}return out;}finally{await doc.destroy();}}
test("employee PDF contains only punch times and readable day statuses, no internal totals",async()=>{
 const pages=await texts(await pdfFolhaColaborador(v));assert.equal(pages.length,1);
 const s=pages.join(" ");for(const x of ["FOLHA DE PONTO","Entrada 1","Saída 2","07:15","No horário","Horário diferente","Falta","Folga / descanso","Aguardando assinatura"])assert.ok(s.includes(x),x);
 assert.doesNotMatch(s,/CARGA INTERNA|Atras\.|Totais do período|Ex50%|09:00/);
});
test("all recorded extra pairs are shown, including late columns and multiple pages",async()=>{
 const linhas=Array.from({length:30},(_,i)=>row("2026-12-"+String(i+1).padStart(2,"0"),["06:00","07:00","08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00"]));
 const pages=await texts(await pdfFolhaColaborador({...v,fim:"2026-12-30",linhas}));
 assert.ok(pages.length>=2);for(const s of pages.filter(s=>s.includes("15:00")))assert.ok(s.includes("S5"));assert.ok(pages.join(" ").includes("30/12"));
});
test("employee and admin routes keep signed evidence unchanged and detail restricted",async()=>{
 const source=await readFile(new URL("../src/rh.js",import.meta.url),"utf8");
 assert.match(source,/admin&&req.query.detalhado==="1"/);
 assert.match(source,/admin&&a.assinado_em\?Buffer.from\(JSON.parse\(String\(a.provas\)\).pdf,"base64"\):await viaFolhaColaborador/);
 assert.match(source,/pdf=await pdfFolhaColaborador\(JSON.parse\(a.via\),prova,evidencia\)/);
});

test("legacy signed employee views are labeled simplified copies, originals stay unchanged",async()=>{
 const legacy=Buffer.from("immutable archived pdf");
 const registro={via:JSON.stringify(v),assinado_em:"2026-12-14",evidencia:"abcdef123456",provas:JSON.stringify({nome:v.nome,instante:"2026-12-14T11:00:00Z",pdf:legacy.toString("base64")})};
 const before=JSON.stringify(registro);const pdf=await viaFolhaColaborador(registro);const s=(await texts(pdf)).join(" ");
 for(const word of ["CÓPIA SIMPLIFICADA","FOLHA JÁ ASSINADA","No horário","Horário diferente","Falta","Código da assinatura original: abcdef123456"])assert.ok(s.includes(word),word);
 assert.doesNotMatch(s,/Aguardando assinatura|CARGA INTERNA/);assert.equal(JSON.stringify(registro),before);
 const original=await pdfFolhaColaborador(v);
 const signed={...registro,provas:JSON.stringify({modeloFolha:FOLHA_MODELO_VERSAO,pdf:original.toString("base64")})};
 assert.deepEqual(await viaFolhaColaborador(signed),original);
 const unsigned=await viaFolhaColaborador({...registro,assinado_em:null});assert.match((await texts(unsigned)).join(" "),/Aguardando assinatura/);
});
