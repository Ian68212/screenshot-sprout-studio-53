import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb, PDFArray, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { descricao } from "../../public/oficina/termo-retirada.js";

const navy=rgb(.025,.13,.27), blue=rgb(.045,.24,.46), ink=rgb(.06,.15,.28), white=rgb(1,1,1);
const gray=rgb(.32,.40,.51), line=rgb(.77,.82,.88), pale=rgb(.94,.96,.99), orange=rgb(.97,.41,.035);
const green=rgb(.02,.49,.20), greenBg=rgb(.89,.97,.93), greenLine=rgb(.49,.76,.61);

export async function gerarTermo(nome, cpf, itens, assinatura, protocolo, operador, foto, previa=false, publicDir, historico=null) {
  const pdf=await PDFDocument.create();
  pdf.setTitle("Termo de retirada de equipamentos");
  pdf.setAuthor("Rodrinox Pro");
  pdf.setSubject("Rodrinox Pro | retirada-layout-v2");
  const regular=await pdf.embedFont(StandardFonts.Helvetica), bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const chars=new Set(regular.getCharacterSet()), W=595.28,H=841.89,M=18,CW=W-2*M;
  const clean=v=>Array.from(String(v??"").replace(/[\r\n\t]/g," "),c=>chars.has(c.codePointAt(0))?c:" ").join("");
  const when=new Date(historico?.data||Date.now()).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
  const documento=String(cpf||"").replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,"$1.$2.$3-$4")||"Não informado";
  let page,y;
  function text(v,x,yy,size=10,font=regular,color=ink){page.drawText(clean(v),{x,y:yy,size,font,color});}
  function rect(x,yy,width,height,color,borderColor){page.drawRectangle({x,y:yy,width,height,color,...(borderColor?{borderColor,borderWidth:.8}:{})});}
  function stroke(x1,y1,x2,y2,color=blue,thickness=1.5){page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},color,thickness});}
  function round(x,yy,w,h,r,fill,border){const d="M "+r+" 0 H "+(w-r)+" Q "+w+" 0 "+w+" "+r+" V "+(h-r)+" Q "+w+" "+h+" "+(w-r)+" "+h+" H "+r+" Q 0 "+h+" 0 "+(h-r)+" V "+r+" Q 0 0 "+r+" 0 Z";page.drawSvgPath(d,{x,y:yy+h,color:fill,borderColor:border||fill,borderWidth:border?1:0});}
  function lines(v,width,size,font=regular){const out=[];let s="";for(const c of clean(v)){if(font.widthOfTextAtSize(s+c,size)>width&&s){const cut=s.lastIndexOf(" ");if(cut>0){out.push(s.slice(0,cut));s=s.slice(cut+1);}else{out.push(s);s="";}}s+=c;}if(s)out.push(s);return out.length?out:["—"];}
  function fit(v,width,size,font=regular){let s=clean(v);if(font.widthOfTextAtSize(s,size)<=width)return s;while(s&&font.widthOfTextAtSize(s+"...",size)>width)s=s.slice(0,-1);return s+"...";}
  function glyph(type,x,yy,s,color=white){
    const P=(a,b,c,d)=>stroke(x+a*s,yy+b*s,x+c*s,yy+d*s,color,1.5);
    if(type==="check"){P(.2,.5,.42,.28);P(.42,.28,.82,.78);}
    if(type==="person"){page.drawCircle({x:x+s*.5,y:yy+s*.72,size:s*.19,color});page.drawEllipse({x:x+s*.5,y:yy+s*.23,xScale:s*.32,yScale:s*.19,color});}
    if(type==="box"){P(.1,.7,.5,.92);P(.5,.92,.9,.7);P(.9,.7,.9,.25);P(.9,.25,.5,.04);P(.5,.04,.1,.25);P(.1,.25,.1,.7);P(.1,.7,.5,.46);P(.9,.7,.5,.46);P(.5,.46,.5,.04);}
    if(type==="file"){P(.2,.05,.2,.95);P(.2,.95,.65,.95);P(.65,.95,.85,.75);P(.85,.75,.85,.05);P(.85,.05,.2,.05);P(.65,.95,.65,.75);P(.65,.75,.85,.75);P(.35,.5,.7,.5);P(.35,.3,.7,.3);}
    if(type==="calendar"){P(.1,.15,.9,.15);P(.9,.15,.9,.82);P(.9,.82,.1,.82);P(.1,.82,.1,.15);P(.1,.62,.9,.62);P(.3,.72,.3,.95);P(.7,.72,.7,.95);P(.3,.4,.4,.4);P(.6,.4,.7,.4);}
    if(type==="pen"){P(.15,.15,.23,.43);P(.23,.43,.75,.95);P(.75,.95,.95,.75);P(.95,.75,.43,.23);P(.43,.23,.15,.15);P(.61,.81,.81,.61);}
  }
  let logo,industrial,photo,cpfOriginal,assinaturaOriginal;
  if(historico?.pagina){
    cpfOriginal=await pdf.embedPage(historico.pagina,{left:43,bottom:593,right:550,top:612});
    assinaturaOriginal=await pdf.embedPage(historico.pagina,{left:43,bottom:59,right:554,top:136});
  }
  try{const file=publicDir?join(publicDir,"assistencia","previa","logo.png"):new URL("../../public/assistencia/previa/logo.png",import.meta.url);logo=await pdf.embedPng(await sharp(await readFile(file)).resize({width:480,withoutEnlargement:true}).png().toBuffer());}catch(err){console.warn("Marca do termo indisponível:",err.code||err.name);}
  try {
    const file=publicDir?join(publicDir,"assets","retirada-logistica.png"):new URL("../../public/assets/retirada-logistica.png",import.meta.url);
    const width=1500,height=560;
    const mask=Buffer.from('<svg width="1500" height="560"><defs><linearGradient id="fade"><stop offset="0" stop-color="white" stop-opacity="0"/><stop offset=".25" stop-color="white" stop-opacity="0.13"/><stop offset=".57" stop-color="white" stop-opacity=".78"/><stop offset="1" stop-color="white"/></linearGradient></defs><rect width="1500" height="560" fill="url(#fade)"/></svg>');
    const pixels=await sharp(await readFile(file)).resize(width,height,{fit:"cover",position:"right"}).ensureAlpha().png().toBuffer();
    industrial=await pdf.embedPng(await sharp(pixels).composite([{input:mask,blend:"dest-in"}]).png().toBuffer());
  } catch(err){console.warn("Imagem de logística indisponível:",err.code||err.name);}
  if(foto?.length&&!assinaturaOriginal)photo=await pdf.embedJpg(Uint8Array.from(foto));
  function folha(){
    page=pdf.addPage([W,H]);rect(0,H-112,W,112,navy);
    if(industrial){page.drawImage(industrial,{x:W-300,y:H-112,width:300,height:112});}
    if(logo){const d=logo.scaleToFit(166,65);page.drawImage(logo,{x:23,y:H-56-d.height/2,...d});}
    else{text("Rodrinox",24,H-60,24,bold,white);text("pro",130,H-60,19,bold,orange);}
    stroke(207,H-92,207,H-22,rgb(.79,.86,.94),.8);
    text("ORDEM DE SERVIÇO",225,H-33,10,bold,rgb(.72,.80,.89));
    text("Retirada de",225,H-57,22,bold,white);
    text("Equipamentos",225,H-82,22,bold,white);
    rect(0,H-117,W,5,orange);
    const top=H-137;
    round(M,top-66,CW,66,10,previa?pale:greenBg,previa?line:greenLine);
    page.drawCircle({x:M+25,y:top-33,size:17,color:previa?blue:green});
    glyph(previa?"file":"check",M+14,top-44,22);
    text(previa?"Prévia da retirada":"Comprovante de Retirada",M+49,top-25,17,bold,previa?blue:green);
    text("Protocolo: "+fit(protocolo,275,9),M+49,top-44,9);
    stroke(384,top-49,384,top-16,line,.8);
    glyph("calendar",397,top-43,17,navy);
    text(when,420,top-28,10,bold);
    text("Horário de Brasília",420,top-43,8.5,regular,gray);
    y=top-87;
  }
  function heading(label,icon,top,tag){
    const w=Math.min(328,Math.max(208,bold.widthOfTextAtSize(label,14)+61));
    round(M,top-30,w,30,9,blue);
    glyph(icon,M+12,top-24,18);
    text(label,M+40,top-20,14,bold,white);
    if(tag){const tw=bold.widthOfTextAtSize(tag,10)+24;round(W-M-tw,top-27,tw,24,12,rgb(.85,.92,.99));text(tag,W-M-tw+12,top-18,10,bold,blue);}
  }
  function responsavel(){
    const n=lines(nome||"Não informado",CW-111,17,bold),h=72+Math.max(0,n.length-1)*20;
    round(M,y-h,CW,h-8,10,white,line);
    heading("Responsável pela Retirada","person",y);
    page.drawCircle({x:M+32,y:y-52,size:19,color:rgb(.88,.93,.98)});
    glyph("person",M+20,y-64,24,navy);
    n.forEach((v,i)=>text(v,M+64,y-51-i*20,17,bold));
    if(cpfOriginal){const d=cpfOriginal.scale(.86);page.drawPage(cpfOriginal,{x:M+64,y:y-73-(n.length-1)*20,...d});}
    else text("CPF: "+documento,M+64,y-67-(n.length-1)*20,11,regular,gray);
    y-=h+18;
  }
  function itemHeight(item){return 53+Math.max(0,lines(item.tipo||"Equipamento não identificado",CW-90,13,bold).length-1)*15+Math.max(0,lines([item.plaqueta,item.serie&&"Série "+item.serie,item.cliente].filter(Boolean).join(" · "),CW-90,10).length-1)*13;}
  function equipmentHeading(){heading("Equipamentos Retirados","box",y,itens.length+" equipamento(s)");y-=38;}
  function itemCard(item){
    const h=itemHeight(item), xx=M+12, top=y;
    round(xx,top-h,CW-24,h,8,pale);
    round(xx+9,top-h+8,44,Math.min(43,h-16),7,rgb(.85,.91,.98));
    glyph("box",xx+21,top-h+19,20,blue);
    stroke(xx+61,top-h+8,xx+61,top-8,line,.8);
    const tx=xx+72, width=CW-100;
    text("OS RX-"+String(item.id).padStart(6,"0"),tx,top-15,13,bold);
    let ty=top-30;
    for(const l of lines(item.tipo||"Equipamento não identificado",width,13,bold)){text(l,tx,ty,13,bold,blue);ty-=15;}
    for(const l of lines([item.plaqueta,item.serie&&"Série "+item.serie,item.cliente].filter(Boolean).join(" · "),width,10)){text(l,tx,ty,10,regular,gray);ty-=13;}
    y-=h+7;
  }
  function termo(){
    const h=178;
    round(M,y-h,CW,h-10,10,white,line);
    heading("Termo de Retirada","file",y);
    text("Confirmo a retirada, da Rodrinox Pro, dos equipamentos identificados neste documento.",M+13,y-50,10);
    const bx=M+13,by=y-h+13,bw=CW-26,bh=105;
    round(bx,by,bw,bh,8,rgb(.95,.97,1),rgb(.55,.72,.9));
    round(bx,by+bh-26,bw,26,8,rgb(.83,.90,.98));
    glyph("pen",bx+10,by+bh-21,15,navy);
    text("ASSINATURA DO MOTORISTA OU RESPONSÁVEL",bx+33,by+bh-17,10,bold);
    const scale=Math.min((bw-(photo?109:28))/640,64/180),sx=bx+16,sy=by+71;
    if(assinaturaOriginal){const d=assinaturaOriginal.scale(Math.min((bw-24)/assinaturaOriginal.width,67/assinaturaOriginal.height));page.drawPage(assinaturaOriginal,{x:bx+12,y:by+6,...d});}
    for(const l of assinatura||[])for(let i=1;i<l.length;i++){
      const p=l[i-1],q=l[i];stroke(sx+p[0]*scale,sy-p[1]*scale,sx+q[0]*scale,sy-q[1]*scale,navy,1.3);
    }
    if(photo&&!assinaturaOriginal){const d=photo.scaleToFit(80,68);page.drawImage(photo,{x:bx+bw-12-d.width,y:by+7,...d});}
    y-=h+10;
  }
  folha();responsavel();equipmentHeading();
  for(const item of itens){
    if(y-itemHeight(item)<77){folha();equipmentHeading();}
    itemCard(item);
  }
  if(!itens.length){text("Nenhum equipamento selecionado.",M+12,y-15,11,regular,gray);y-=35;}
  y-=10;
  if(y<235){folha();}
  termo();
  if(historico?.original){await pdf.attach(Uint8Array.from(historico.original),"comprovante-original.pdf",{mimeType:"application/pdf",description:"Documento original preservado, com assinatura registrada"});}
  if(itens.length)await pdf.attach(Buffer.from(itens.map(descricao).join("\n")),"equipamentos.txt",{mimeType:"text/plain",description:"Identificação completa dos equipamentos"});
  const pages=pdf.getPages();
  for(const [i,p] of pages.entries()){
    page=p;rect(0,0,W,9,navy);rect(0,9,W,3,orange);rect(0,12,W,48,pale);
    stroke(0,60,W,60,line,.8);
    page.drawCircle({x:36,y:36,size:13,color:navy});glyph("check",27,27,18);
    text(historico?"Segunda via visual · original preservado":"Registrado por",57,42,8.5,regular,gray);text(fit(operador||"Não informado",365,11,bold),57,26,11,bold);
    page.drawSvgPath("M 34 0 H 124 V 48 H 0 Z",{x:W-124,y:60,color:navy});
    text((i+1)+" / "+pages.length,W-62,31,12,bold,white);
  }
  return Buffer.from(await pdf.save());
}

// Reconhece apenas o modelo antigo conhecido, pelos textos e geometria originais.
// Não tenta reconstruir traços, CPF ou provas que não estejam disponíveis no PDF.
export function paginaTermoAntigo(pdf){
  if(pdf.getTitle()!=="Termo de retirada de equipamentos"||pdf.getPageCount()!==1)return null;
  const page=pdf.getPage(0),{width,height}=page.getSize();
  if(Math.abs(width-595.28)>.1||Math.abs(height-841.89)>.1)return null;
  const contents=page.node.Contents(), streams=contents instanceof PDFArray?contents.asArray().map(ref=>pdf.context.lookup(ref)): [contents];
  const raw=streams.filter(s=>s instanceof PDFRawStream).map(s=>Buffer.from(decodePDFRawStream(s).decode()).toString("latin1")).join("\n");
  const has=t=>raw.toUpperCase().includes(Buffer.from(t,"latin1").toString("hex").toUpperCase());
  return has("RESPONSÁVEL PELA RETIRADA")&&has("ASSINATURA DO MOTORISTA OU RESPONSÁVEL")&&has("COMPROVANTE DE RETIRADA")&&has("CPF   ")?page:null;
}
