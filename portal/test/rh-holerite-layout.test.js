import {test} from "node:test";
import assert from "node:assert/strict";
import {PDFDocument,StandardFonts} from "pdf-lib";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
import {readHoleriteOriginal,renderHolerite,stampHolerite,holeriteModeloConferido,HOLERITE_LAYOUT_VERSION} from "../src/rh-holerite-layout.js";

async function sample({mismatch=false,extraRows=0}={}){
  const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]),font=await pdf.embedFont(StandardFonts.Helvetica);
  const d=(str,x,y)=>page.drawText(str,{x,y,size:8,font});
  for(const o of [0,-400]){
    const t=(str,x,y)=>d(str,x,y+o);
    // Deliberately draw the text in a different order from its visual arrangement.
    t("RECIBO DE PAGAMENTO DE SALÁRIO",420,796);t("EMPRESA TESTE LTDA",103,796);t("00001",78,796);
    t("CBO: 7244-40",62,729);t("Função: FUNÇÃO DE TESTE COM NOME LONGO",122,729);
    t("RODOVIA DE TESTE, 123",69,782);t("CEP 12345-678",315,782);t("JUNDIAÍ/SP",380,782);t("CNPJ: 00.000.000/0001-00",69,769);
    t("Código",34,755);t("Nome do Colaborador",62,755);t("Admissão: 01/01/2020",490,743);t("000002",33,743);t("COLABORADOR TESTE COM NOME EXTENSO",62,743);
    t("CPF: 000.000.000-00",286,729);t("PIS: 123",372,729);t("CTPS: 456",464,729);t("Série: 789",529,729);
    t("CÓDIGOS",25,714);t("DESCRIÇÕES",65,714);t("REFERÊNCIAS",340,714);t("PROVENTOS",436,714);t("DESCONTOS",526,714);
    t("1.000,00",448,702);t("10,00",370,702);t("13° salário",65,702);t("50005",35,702);
    t("200,00",540,689);t("13º desconto",65,689);t("50831",35,689);
    for(let i=0;i<extraRows;i++){const y=676-i*6.6;t("1,00",448,y);t("Verba adicional "+(i+1),65,y);t(String(60000+i),35,y);}
    const brl=n=>n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
    t("200,00",540,535);t(brl(1000+extraRows+Number(mismatch)),448,535);t("Totais",369,535);
    t("R$ "+brl(800+extraRows),520,515);t("SALÁRIO LÍQUIDO",399,515);
    for(const [l,v,x] of [["Salário base","1.000,00",63],["Base INSS","1.000,00",173],["Base FGTS","1.000,00",275],["Valor FGTS","80,00",380],["Base IRRF","800,00",488]]){t(l,x,496);t(v,x+7,485);}
  }
  return Buffer.from(await pdf.save());
}
async function getTexts(buffer){
  const doc=await getDocument({data:new Uint8Array(buffer),useSystemFonts:true,isEvalSupported:false}).promise;
  try{
    const result=[];
    for(let i=1;i<=doc.numPages;i++){
      const p=await doc.getPage(i),content=await p.getTextContent();
      result.push({text:content.items.map(x=>x.str||"").join(" "),items:content.items,width:p.view[2],height:p.view[3]});
    }
    return result;
  }finally{await doc.destroy();}
}

test("extracts visually ordered rubrics, values, bases and ignores the duplicate receipt",async()=>{
  const originalPdf=await sample(),dados=await readHoleriteOriginal(originalPdf);
  assert.equal(dados.rubricas.length,2);
  assert.deepEqual(dados.rubricas.map(({codigo,referencia,provento,desconto})=>({codigo,referencia,provento,desconto})),[
    {codigo:"50005",referencia:"10,00",provento:"1.000,00",desconto:""},
    {codigo:"50831",referencia:"",provento:"",desconto:"200,00"}
  ]);
  assert.equal(dados.liquido,"800,00");assert.equal(dados.baseFgts,"1.000,00");assert.equal(dados.valorFgts,"80,00");
  const pdf=await renderHolerite({originalPdf,nome:"COLABORADOR TESTE",competencia:"2026-12",tipo:"decimo_terceiro",liquido:80000});
  const pages=await getTexts(pdf);
  assert.equal(pages.length,1);assert.equal(HOLERITE_LAYOUT_VERSION,11);assert.match(pages[0].text,/HOLERITE/);assert.doesNotMatch(pages[0].text,/CONTRA.?CHEQUE/i);const heading=pages[0].items.find(x=>x.str==="HOLERITE");assert.ok(heading.transform[4]>499&&heading.transform[5]>pages[0].height-84);assert.ok(pages[0].height<760);assert.match(pages[0].text,/13º salário/);assert.match(pages[0].text,/R\$ 800,00/);assert.match(pages[0].text,/50005/);assert.match(pages[0].text,/50831/);
  assert.ok(pages[0].items.filter(x=>x.str?.trim()).every(x=>x.transform[4]>=29&&x.transform[4]+x.width<=871&&x.transform[5]>=19&&x.transform[5]+x.height<=760));
  assert.match(pages[0].text,/COLABORADOR TESTE COM NOME EXTENSO/);
  const stamped=await stampHolerite(pdf,"COLABORADOR TESTE",new Date("2026-12-19T08:00:00Z"),"abcdef0123456789abcdef");
  assert.match((await getTexts(stamped))[0].text,/Assinado eletronicamente por COLABORADOR TESTE/);assert.equal(await holeriteModeloConferido(stamped),true);
  const legacy=await PDFDocument.load(stamped);legacy.setSubject("");assert.equal(await holeriteModeloConferido(await legacy.save()),true);
});

test("unreconciled values never expose original pages or a signable model",async()=>{
  const originalPdf=await sample({mismatch:true});
  const pdf=await renderHolerite({originalPdf,nome:"COLABORADOR TESTE",competencia:"2026-12",liquido:80000});
  const pages=await getTexts(pdf);
  assert.equal(pages.length,1);assert.match(pages[0].text,/HOLERITE/);assert.match(pages[0].text,/não puderam ser conferidos/);assert.doesNotMatch(pages[0].text,/RECIBO DE PAGAMENTO|CIÊNCIA E ASSINATURA/);
  assert.equal(await holeriteModeloConferido(pdf),false);assert.equal(await holeriteModeloConferido(originalPdf),false);
  assert.match((await getTexts(originalPdf))[0].text,/RECIBO DE PAGAMENTO/);
  const legacy=await PDFDocument.load(pdf);legacy.setSubject("");const original=await PDFDocument.load(originalPdf);
  for(const page of await legacy.copyPages(original,original.getPageIndices()))legacy.addPage(page);
  assert.equal(await holeriteModeloConferido(await legacy.save()),false);
});


test("continuation follows the same HOLERITE header and preserves every rubric",async()=>{
 const originalPdf=await sample({extraRows:20});const dados=await readHoleriteOriginal(originalPdf);assert.equal(dados.rubricas.length,22);
 const out=await renderHolerite({originalPdf,nome:"COLABORADOR TESTE",competencia:"2026-12",liquido:82000});const pages=await getTexts(out);
 assert.ok(pages.length>1);for(const page of pages){assert.match(page.text,/HOLERITE/);assert.doesNotMatch(page.text,/CONTRA.?CHEQUE/i);const heading=page.items.find(x=>x.str==="HOLERITE");assert.ok(heading.transform[4]>499&&heading.transform[5]>page.height-84);}
 assert.match(pages[0].text,/R\$ 820,00/);assert.match(pages.at(-1).text,/60019/);
});