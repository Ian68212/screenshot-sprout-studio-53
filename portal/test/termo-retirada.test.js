import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { gerarTermo, paginaTermoAntigo } from "../src/oficina/termo-pdf.js";
test("segunda via de retirada reproduz páginas incorporadas e preserva original",async()=>{
  const old=await PDFDocument.create();old.setTitle("Termo de retirada de equipamentos");
  const page=old.addPage([595.28,841.89]),font=await old.embedFont(StandardFonts.Helvetica);
  for(const [text,y] of [["RESPONSÁVEL PELA RETIRADA",641],["CPF   123.456.789-09",598],["ASSINATURA DO MOTORISTA OU RESPONSÁVEL",142],["COMPROVANTE DE RETIRADA",716]])page.drawText(text,{x:44,y,font,size:9});
  page.drawLine({start:{x:50,y:110},end:{x:110,y:80},thickness:2});
  const original=await old.save(),loaded=await PDFDocument.load(original);
  const legacy=paginaTermoAntigo(loaded);assert.ok(legacy);
  const bytes=await gerarTermo("Motorista de teste","",[{id:52,tipo:"Equipamento"}],[],"protocolo-teste","Operador",null,false,undefined,{pagina:legacy,original,data:"2026-12-11T07:02:32Z"});
  const modern=await PDFDocument.load(bytes);
  assert.equal(modern.getSubject(),"Rodrinox Pro | retirada-layout-v2");
  assert.equal(modern.getPageCount(),1);
  assert.equal(paginaTermoAntigo(modern),null);
  assert.ok(bytes.length>original.length);
});
