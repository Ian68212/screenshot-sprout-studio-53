import {laudoIlustrado} from "./laudo-ilustrado.js";
import QRCode from "qrcode";
import {PDFDocument,StandardFonts,rgb,PDFName,PDFString} from "pdf-lib";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {operacoes} from "./modelo.js";
import {arquivo} from "./repositorio.js";

const azul=rgb(.035,.19,.36),cinza=rgb(.28,.34,.40),branco=rgb(1,1,1);
export async function documento(id,reg,publicDir,linkCliente){
 if(["recebimento","final"].includes(reg.tipo))return laudoIlustrado(id,reg,publicDir,linkCliente);
 const pdf=await PDFDocument.create(),regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const logo=await pdf.embedPng(await readFile(path.join(publicDir,"assets/logo-horizontal-oficial-colorida.png")));
 const d=reg.dados,c=d.cabecalho,def=operacoes[reg.tipo],titulo=def.nome;
 const destino="https://rodrinoxpro.com.br/colaborador/assistencia-tecnica?chamado="+encodeURIComponent(id);
 const qr=await pdf.embedPng(await QRCode.toBuffer(destino,{width:160,margin:1}));
 pdf.setTitle(titulo+" | "+c.protocolo);pdf.setAuthor("Rodrinox Pro");
 let page,y;
 const chars=new Set(regular.getCharacterSet());
 const clean=t=>Array.from(String(t??"").replace(/[\t\r]/g," ")).map(ch=>chars.has(ch.codePointAt(0))?ch:" ").join("");
 function folha(){
  page=pdf.addPage([595.28,841.89]);const scaled=logo.scaleToFit(137,43);
  page.drawRectangle({x:0,y:779,width:596,height:64,color:azul});
  page.drawImage(logo,{x:30,y:789,width:scaled.width,height:scaled.height});
  page.drawText("ASSISTÊNCIA TÉCNICA",{x:369,y:802,font:bold,size:14,color:branco});
  page.drawRectangle({x:0,y:750,width:596,height:29,color:rgb(.07,.32,.56)});
  page.drawText(clean(titulo.toUpperCase()),{x:30,y:762,font:bold,size:13,color:branco});
  page.drawText(clean(reg.numero||c.protocolo),{x:414,y:762,font:bold,size:12,color:branco});
  page.drawText(clean(c.protocolo+"   |   "+(reg.numero||titulo)+"   |   Revisão "+d.revisao),{x:30,y:25,font:regular,size:8,color:cinza});y=735;
 }
 function lines(val,font,size,width){
  const out=[];for (const para of String(val).split(/\r?\n/)){
   let line="";for(const word of clean(para).split(/\s+/)){
    const next=line?line+" "+word:word;
    if(font.widthOfTextAtSize(next,size)<=width){line=next;continue;}
    if(line)out.push(line);line="";
    for(const ch of word){if(font.widthOfTextAtSize(line+ch,size)>width){out.push(line);line="";}line+=ch;}
   }out.push(line);
  }return out;
 }
 function secao(label){
  if(y<108)folha();
  page.drawRectangle({x:28,y:y-6,width:539,height:20,color:rgb(.89,.93,.97)});
  page.drawText(label,{x:36,y,font:bold,size:10,color:azul});y-=24;
 }
 function bloco(label,val){
  if(!val)return;
  if(y<84)folha();
  page.drawText(clean(label),{x:30,y,font:bold,size:9,color:azul});y-=13;
  for(const line of lines(val,regular,10,535)){if(y<54)folha();page.drawText(line,{x:30,y,font:regular,size:10,color:cinza});y-=13;}
  y-=5;
 }
 folha();secao("IDENTIFICAÇÃO DO ATENDIMENTO");bloco("Cliente e solicitante",[c.empresa,c.documento,c.solicitante,c.telefone,c.email].filter(Boolean).join("  |  "));
 bloco("Equipamento",[c.modelo,c.serie||"Identificação pendente",c.local].filter(Boolean).join("  |  "));
 bloco("Relato do cliente",c.problema);
 secao(titulo.toUpperCase());
 if(reg.tipo==="recebimento")bloco("Situação na chegada","Equipamento recebido para avaliação. O diagnóstico e os serviços executados serão registrados após a análise técnica.");
 for(const [k,label] of Object.entries(def.campos))bloco(label.replace(/\*$/,""),d[k]);
 if(d.checklist?.length){
  const preenchidos=d.checklist.filter(i=>i.resultado!=="Não verificado"||i.obs||i.foto);
  if(preenchidos.length)bloco("Checklist do recebimento",preenchidos.map(i=>i.item+" · "+i.resultado+(i.obs?" · "+i.obs:"")+(i.foto?" · Foto #"+i.foto:"")).join("\n"));
 }
 if(d.itens?.length){const reais=v=>(v/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  for(const i of d.itens)bloco(i.nome,i.quantidade+" × "+reais(i.unitario)+" = "+reais(i.quantidade*i.unitario));
  bloco("Composição do total","Deslocamento "+reais(d.deslocamento)+"   |   Tributos "+reais(d.tributos)+"   |   Desconto "+reais(d.desconto));
 }
 if(d.fotos?.length){
  if(y<200)folha();secao("REGISTRO FOTOGRÁFICO");const top=y;
  for(const [i,f] of d.fotos.entries()){
   const a=await arquivo(id,f),img=a.mime==="image/png"?await pdf.embedPng(a.buffer):await pdf.embedJpg(Uint8Array.from(a.buffer));
   const w=(535-8*(d.fotos.length-1))/d.fotos.length,x=30+i*(w+8),size=img.scaleToFit(w,95);
   page.drawImage(img,{x:x+(w-size.width)/2,y:top-100,width:size.width,height:size.height});
   const cap=lines(d.fotoLegendas?.[f]||a.legenda||a.categoria,regular,8,w);for(const [j,l] of cap.slice(0,3).entries())page.drawText(l,{x,y:top-114-j*10,font:regular,size:8,color:cinza});
  }y=top-150;
  for(const [i,f] of d.fotos.entries()){const a=await arquivo(id,f);const caption=d.fotoLegendas?.[f]||a.legenda||a.categoria;if(caption.length>36)bloco("Foto "+(i+1),caption);}
 }
 if(y<135)folha();secao("EMISSÃO DO DOCUMENTO");bloco("Responsável pelo registro",reg.autor+"   |   "+new Date(reg.criado_em).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}));
 const qrY=Math.max(38,y-52);
 page.drawImage(qr,{x:30,y:qrY,width:46,height:46});
 page.drawText("Consultar protocolo",{x:85,y:qrY+25,font:bold,size:10,color:azul});
 page.drawText("Acesso da equipe pelo portal Rodrinox Pro",{x:85,y:qrY+10,font:regular,size:9,color:cinza});
 const annotation=pdf.context.register(pdf.context.obj({Type:"Annot",Subtype:"Link",Rect:[28,qrY,300,qrY+48],Border:[0,0,0],A:{Type:"Action",S:"URI",URI:PDFString.of(destino)}}));
 page.node.set(PDFName.of("Annots"),pdf.context.obj([annotation]));
 for(const [i,p] of pdf.getPages().entries())p.drawText((i+1)+" / "+pdf.getPageCount(),{x:530,y:25,font:regular,size:8,color:cinza});
 return Buffer.from(await pdf.save());
}
