import {createHash} from "node:crypto";
import {PDFDocument, StandardFonts, rgb, PDFName} from "pdf-lib";

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const empresaNome = "Rodrinoxpro";
// A apresentação profissional não substitui o nome completo da conta na auditoria.
export function companyIdentity(name){
 const full=String(name??"").trim();
 const normalized=full.normalize("NFD").replace(/\p{M}/gu,"").replace(/\s+/g," ").toLowerCase();
 return ["arraian goncalves mota","arraian mota"].includes(normalized)
  ?{name:"Arraian Mota",role:"Administrador Corporativo"}
  :{name:full,role:"Representante da empresa"};
}
export const aceiteEmpresa = "Li o documento e confirmo minha assinatura eletrônica em nome da Rodrinoxpro, como seu representante autorizado.";
export const aceiteColaborador = "Li o documento apresentado e concordo em assiná-lo eletronicamente pelo Portal Rodrinoxpro.";
export const maxOriginal = 20 * 1024 * 1024;
const maxOutput = 25 * 1024 * 1024;
const color = rgb(.06,.19,.31), muted = rgb(.31,.39,.46), orange = rgb(.88,.35,.06);
const safe = value => String(value ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]/g," ").replace(/[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u20ac]/gu,"?");
export const assinaturaDate = iso => new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"medium",timeZone:"America/Sao_Paulo"}).format(new Date(iso))+" (Brasília)";
export async function parseOriginal(bytes){
 if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length>maxOriginal || bytes.subarray(0,5).toString()!=="%PDF-") throw Error("Envie um PDF válido de até 20 MB.");
 let document,count;
 try { document=await PDFDocument.load(bytes,{updateMetadata:false});count=document.getPageCount(); }
 catch { throw Error("PDF inválido, protegido por senha ou incompatível."); }
 if (!count) throw Error("O PDF não contém páginas.");
 // Alterar PDFs com assinatura criptográfica prévia pode invalidá-la.
 const hasSignature = document.context.enumerateIndirectObjects().some(([,obj])=>obj?.get?.(PDFName.of("Type"))?.toString()==="/Sig" || obj?.has?.(PDFName.of("ByteRange")) || obj?.get?.(PDFName.of("FT"))?.toString()==="/Sig");
 if (hasSignature || bytes.includes(Buffer.from("/ByteRange"))) throw Error("O PDF já contém assinatura digital. Envie uma cópia sem assinatura para este fluxo.");
 return document;
}
function lines(font, txt, size, maxWidth){
 const words=safe(txt).split(/\s+/).filter(Boolean), out=[]; let line="";
 for(let word of words){
  while(font.widthOfTextAtSize(word,size)>maxWidth){
   let cut=1;while(cut<word.length&&font.widthOfTextAtSize(word.slice(0,cut+1),size)<=maxWidth)cut++;
   if(line){out.push(line);line="";}out.push(word.slice(0,cut));word=word.slice(cut);
  }
  const next=line?line+" "+word:word;
  if(line&&font.widthOfTextAtSize(next,size)>maxWidth){out.push(line);line=word;}else line=next;
 }
 if(line)out.push(line);
 return out;
}
async function addReceipt(doc, info, logo) {
 const page=doc.addPage([595.28,841.89]), font=await doc.embedFont(StandardFonts.Helvetica), bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const draw=(str,x,y,size=12,f=font,c=color)=>page.drawText(safe(str),{x,y,size,font:f,color:c});
 let y=646;
 const paragraph=(label,value,size=12,role="")=>{
  draw(label,48,y,10,bold,muted);y-=21;
  for(const l of lines(font,value,size,499)){draw(l,48,y,size);y-=size+4;}
  if(role){for(const l of lines(bold,role,12,499)){draw(l,48,y,12,bold);y-=16;}}
  y-=16;
 };
 page.drawRectangle({x:0,y:826,width:595.28,height:16,color:orange});
 if(logo){const image=await doc.embedPng(logo);const d=image.scaleToFit(172,63);page.drawRectangle({x:40,y:730,width:190,height:76,color});page.drawImage(image,{x:49,y:799-d.height,width:d.width,height:d.height});}
 else draw(empresaNome,48,765,22,bold);
 draw("Registro de assinatura eletrônica",48,697,21,bold);
 draw(info.kind==="empresa"?"CARIMBO DA EMPRESA":"ASSINATURA DO COLABORADOR",48,670,11,bold,orange);
 paragraph("DOCUMENTO",info.title);
 paragraph("IDENTIFICAÇÃO DO REGISTRO",info.id);
 if(info.kind==="empresa"){const identity=companyIdentity(info.name);paragraph(empresaNome,identity.name,15,identity.role);}
 else paragraph("COLABORADOR",info.name,15);
 paragraph("DATA E HORA",assinaturaDate(info.at));
 paragraph("DECLARAÇÃO DE ACEITE",info.kind==="empresa"?aceiteEmpresa:aceiteColaborador);
 paragraph(info.kind==="empresa"?"SHA-256 DO PDF ORIGINAL":"SHA-256 DO PDF APRESENTADO PARA ASSINATURA",info.hash,10);
 page.drawLine({start:{x:48,y:105},end:{x:547,y:105},thickness:1,color:muted});
 draw("Assinatura registrada pela conta autenticada no Portal Rodrinoxpro.",48,85,10,font,muted);
 draw("Registro eletrônico interno; não é assinatura digital com certificado ICP-Brasil.",48,69,10,font,muted);
 draw("rodrinoxpro.com.br",48,45,10,bold,color);
}
async function save(doc){
 const bytes=Buffer.from(await doc.save());
 if(bytes.length>maxOutput)throw Error("O documento assinado excede 25 MB. Reduza o PDF e tente novamente.");
 return bytes;
}
export async function signCompany(original, info, logo){
 const doc=await parseOriginal(original);
 await addReceipt(doc,{...info,kind:"empresa",hash:sha256(original)},logo);
 return save(doc);
}
export async function signEmployee(companyPdf, info, logo){
 const doc=await PDFDocument.load(companyPdf,{updateMetadata:false});
 await addReceipt(doc,{...info,kind:"colaborador",hash:sha256(companyPdf)},logo);
 return save(doc);
}
