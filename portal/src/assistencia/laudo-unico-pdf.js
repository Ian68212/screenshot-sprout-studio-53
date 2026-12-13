import {PDFDocument,StandardFonts,rgb} from "pdf-lib";

export async function gerarLaudoUnico(relatorio,carregarFoto){
 const pdf=await PDFDocument.create(),normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const allowed=new Set(normal.getCharacterSet()),clean=v=>Array.from(String(v??"")).map(c=>allowed.has(c.codePointAt(0))?c:" ").join("");
 const azul=rgb(0.07,0.22,0.35),cinza=rgb(0.32,0.4,0.46),laranja=rgb(0.87,0.44,0.09);
 let pagina,y,numero=0;
 function nova(){
  pagina=pdf.addPage([595.28,841.89]);numero++;y=795;
  pagina.drawRectangle({x:32,y:807,width:531,height:5,color:laranja});
  pagina.drawText("RODRINOX PRO  |  ASSISTÊNCIA TÉCNICA",{x:35,y:779,font:bold,size:12,color:azul});
  pagina.drawText(clean(relatorio.protocolo),{x:35,y:756,font:bold,size:10,color:cinza});
  pagina.drawLine({start:{x:35,y:746},end:{x:560,y:746},thickness:1,color:rgb(.82,.86,.89)});
  y=729;
 }
 function paragraph(value,font=normal,size=9,color=azul,after=4){
  const words=clean(value).replace(/\s+/g," ").split(" ");let line="";
  const flush=()=>{if(!line)return;if(y<66)nova();pagina.drawText(line,{x:39,y,font,size,color});y-=size*1.45;line="";};
  for(const word of words){let part=word;while(part){
   const capacity=word.length+line.length>200?200:word.length+line.length;
   const candidate=line?line+" "+part:part;
   if(font.widthOfTextAtSize(candidate,size)<=510){line=candidate;part="";continue;}
   if(line){flush();continue;}
   let n=part.length;while(n>1&&font.widthOfTextAtSize(part.slice(0,n),size)>505)n--;
   line=part.slice(0,n);part=part.slice(n);flush();
  }}
  flush();y-=after;
 }
 nova();paragraph("RELATÓRIO CONSOLIDADO DO ATENDIMENTO",bold,14,azul,5);
 paragraph("Documento atualizado automaticamente a cada novo registro técnico. Situação: "+relatorio.status+" | Atualizado em: "+new Date(relatorio.atualizadoEm).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),normal,9,cinza,12);
 for(const s of relatorio.secoes){
  if(y<115)nova();
  pagina.drawRectangle({x:35,y:y-5,width:525,height:20,color:rgb(.91,.95,.98)});
  pagina.drawText(clean(s.titulo).slice(0,90),{x:42,y:y+1,font:bold,size:11,color:azul});y-=30;
  for(const [key,val] of s.linhas){paragraph(key+":",bold,8,cinza,0);paragraph(val,normal,9,azul,4);}
  y-=8;
 }
 if(relatorio.videos?.length){
  paragraph("VÍDEO DA AVALIAÇÃO TÉCNICA",bold,11,azul,5);
  paragraph("Existe uma evidência em vídeo disponível no painel privativo do cliente. Acesse seu link do atendimento e selecione Assistir vídeo.",normal,9,cinza,12);
 }
 if(relatorio.fotos?.length){
  if(y<145)nova();paragraph("EVIDÊNCIAS FOTOGRÁFICAS",bold,11,azul,5);
  for(const id of relatorio.fotos.slice(0,6)){
   try{
    const item=await carregarFoto(id);
    if(!item||!["image/jpeg","image/png"].includes(item.mime)||item.buffer.length>8*1024*1024)continue;
    const image=item.mime==="image/jpeg"?await pdf.embedJpg(item.buffer):await pdf.embedPng(item.buffer);
    const height=Math.min(190,Math.max(85,image.height*235/image.width)),width=Math.min(235,image.width*height/image.height);
    if(y-height<65)nova();
    pagina.drawImage(image,{x:38,y:y-height,width,height});y-=height+17;
   }catch{ /* Anexo antigo inválido não interrompe as descrições do laudo. */ }
  }
 }
 const all=pdf.getPages();all.forEach((p,i)=>p.drawText("Relatório consolidado · "+clean(relatorio.protocolo)+" · Página "+(i+1)+" de "+all.length,{x:35,y:29,font:normal,size:8,color:cinza}));
 return Buffer.from(await pdf.save());
}
