import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,mkdir,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument, degrees } from "pdf-lib";
import { renderPropostaPdf } from "../src/proposta-documento.js";
import { prepararAnexos,sincronizarAnexos,obterToken,convite,tokenValido } from "../src/proposta-anexos.js";

const arquivo=(nome,buffer)=>({originalname:nome,buffer,size:buffer.length});
async function fixtures(){
 const foto=await sharp({create:{width:100,height:80,channels:3,background:"#144d78"}}).png().toBuffer();
 const pdf=await PDFDocument.create();pdf.addPage([400,500]).drawText("Documento de teste");const rotated=pdf.addPage([300,400]);rotated.drawText("Página girada");rotated.setRotation(degrees(90));
 return {foto,documento:Buffer.from(await pdf.save())};
}
test("PDF reúne proposta, índice, foto e todas as páginas do documento",async()=>{
 const {foto,documento}=await fixtures();
 const dir=await mkdtemp(path.join(tmpdir(),"proposta-pdf-"));
 try{
  await mkdir(path.join(dir,"assets"));await writeFile(path.join(dir,"assets","logo-horizontal-oficial-colorida.png"),foto);
  const anexos=await prepararAnexos([arquivo("foto.png",foto),arquivo("documento.pdf",documento)]);
  assert.deepEqual(anexos.map(a=>[a.mime,a.paginas]),[["image/jpeg",1],["application/pdf",2]]);
  const p={oficial:"2026/PC-000123",data_proposta:"2026-12-18",status:"finalizada",titulo:"Serviço de fabricação",introducao:"Conforme solicitado.",cliente_json:{nome:"Cliente teste"},itens_json:[{descricao:"Soldagem",quantidade:2,valor:120}],prazo:"Imediato",pagamento:"Pix",garantia:"12 meses"};
  const result=await renderPropostaPdf(p,anexos,dir),parsed=await PDFDocument.load(result);
  assert.equal(parsed.getPageCount(),5);assert.equal(parsed.getTitle(),"Proposta comercial 2026/PC-000123");
  assert.ok(result.length>2000);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test("rejeita arquivo disfarçado, arquivos demais e anexo de outra proposta",async()=>{
 await assert.rejects(prepararAnexos([arquivo("falso.pdf",Buffer.from("<script>bad</script>"))]),{status:422});
 await assert.rejects(prepararAnexos(Array.from({length:9},()=>arquivo("x.pdf",Buffer.from("x")))),{status:422});
 await assert.rejects(sincronizarAnexos(async()=>[{id:2,tamanho:10,paginas:1}],1,["3"],[]),{status:422});
});
test("link individual imprevisível, estável e rotacionável na troca de cliente",async()=>{
 let row;const run=async(sql,args)=>{
  if(sql.startsWith("INSERT IGNORE")){if(!row)row={token:args[1]};return {}}
  if(sql.startsWith("INSERT INTO")){row={token:args[1]};return {}}
  return [row];
 };
 const first=await obterToken(run,12);assert.ok(tokenValido(first));assert.equal(await obterToken(run,12),first);
 const second=await obterToken(run,12,{rotacionar:true});assert.notEqual(first,second);
 assert.equal(convite(second),"/colaborador/api/public/proposta-comercial/"+second+"/proposta.pdf");
 assert.equal(tokenValido("12"),false);
});
