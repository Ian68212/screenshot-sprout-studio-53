import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { lerJson, totalServicos } from "./proposta-regras.js";

const W=595.28,H=841.89,M=35,R=W-M;
const navy=rgb(.025,.15,.27),blue=rgb(.04,.30,.47),orange=rgb(1,.46,.05),ink=rgb(.08,.15,.22),muted=rgb(.30,.39,.46),pale=rgb(.92,.95,.97),white=rgb(1,1,1);
const money=v=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v);
const qty=v=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:8}).format(v);
const data=v=>{if(!v)return "—";const s=typeof v==="string"?v.slice(0,10):new Date(v).toISOString().slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.split("-").reverse().join("/"):s};

export async function renderPropostaPdf(proposta,anexos,publicDir){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const logo=await doc.embedPng(await readFile(path.join(publicDir,"assets","logo-horizontal-oficial-colorida.png")));
 const chars=new Set(font.getCharacterSet()), safe=v=>Array.from(String(v??"").normalize("NFC").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g," ")).map(c=>c==="\n"||chars.has(c.codePointAt(0))?c:"?").join("");
 const itens=lerJson(proposta.itens_json),cliente=lerJson(proposta.cliente_json)||{};
 const numero=proposta.oficial||proposta.numero,total=totalServicos(itens)/100;
 doc.setTitle("Proposta comercial "+numero);doc.setAuthor("Rodrinoxpro");
 let page,y;
 const t=(v,x,yy,size=10,f=font,c=ink)=>page.drawText(safe(v).replace(/\n/g," "),{x,y:yy,size,font:f,color:c});
 const rect=(x,yy,w,h,c)=>page.drawRectangle({x,y:yy,width:w,height:h,color:c});
 const right=(v,xx,yy,size=10,f=font,c=ink)=>t(v,xx-f.widthOfTextAtSize(safe(v),size),yy,size,f,c);
 function wrap(v,width,size=10,f=font){
  const out=[];
  for(const p of safe(v).split("\n")){
   let line="";
   for(const word of p.split(/\s+/).filter(Boolean)){
    if(line&&f.widthOfTextAtSize(line+" "+word,size)>width){out.push(line);line=""}
    if(line)line+=" ";
    for(const c of word){if(f.widthOfTextAtSize(line+c,size)>width){out.push(line);line=""}line+=c}
   }out.push(line)
  }return out
 }
 function header(extra=""){
  page=doc.addPage([W,H]);rect(0,H-100,W,100,navy);rect(0,H-104,W,4,orange);
  const l=logo.scaleToFit(185,72);page.drawImage(logo,{x:M,y:H-52-l.height/2,...l});
  t("PROPOSTA COMERCIAL",245,H-40,17,bold,white);
  t("Nº "+numero,245,H-60,12,font,white);right(data(proposta.data_proposta),R,H-81,10,bold,white);
  if(proposta.status!=="finalizada")t("RASCUNHO",245,H-81,10,bold,orange);
  rect(0,0,W,48,navy);t("Rodrinoxpro  |  Jundiaí - SP",M,30,9,bold,white);
  t("+55 11 96598-8004  |  contato@rodrinoxpro.com.br  |  rodrinoxpro.com.br",M,15,8,font,white);
  right(String(doc.getPageCount()),R,30,9,font,white);y=H-127;
  if(extra){t(extra,M,y,13,bold,blue);y-=25;}
 }
 function ensure(h,extra="Continuação da proposta"){if(y-h<66)header(extra)}
 function para(v,{size=10,f=font,c=ink,after=7}={}){
  for(const line of wrap(v,R-M,size,f)){ensure(size+5);t(line,M,y,size,f,c);y-=size+5}y-=after
 }
 function tableHeader(){ensure(30);rect(M,y-23,R-M,25,blue);t("Item",M+6,y-14,9,bold,white);t("Descrição do serviço",M+42,y-14,9,bold,white);right("Qtd.",M+331,y-14,9,bold,white);right("Unit. (R$)",M+429,y-14,9,bold,white);right("Subtotal (R$)",R-6,y-14,9,bold,white);y-=27}
 header();
 para("PARA: "+(cliente.nome||proposta.destinatario||"—"),{size:12,f:bold,c:blue});
 const detalhes=[cliente.documento&&"CPF/CNPJ: "+cliente.documento,cliente.email&&"E-mail: "+cliente.email,cliente.telefone&&"Telefone: "+cliente.telefone,cliente.endereco&&"Endereço: "+cliente.endereco].filter(Boolean);
 if(detalhes.length)para(detalhes.join("\n"),{size:10,c:muted});
 para(proposta.titulo,{size:19,f:bold});para(proposta.introducao||"");
 tableHeader();
 itens.forEach((item,i)=>{
  const lines=wrap(item.descricao,244,10),height=Math.max(27,lines.length*13+12);
  if(y-height<66){header("Serviços — continuação");tableHeader()}
  const h=height;rect(M,y-h,R-M,h,i%2===0?pale:white);
  t(String(i+1).padStart(2,"0"),M+6,y-15,10,bold);
  lines.forEach((line,j)=>t(line,M+42,y-15-j*13,10));
  right(qty(item.quantidade),M+331,y-15,9);right(money(item.valor),M+429,y-15,9);right(money(Math.round(Math.round(item.valor*100)*item.quantidade)/100),R-6,y-15,9,bold);
  y-=h+1;
 });
 y-=16;ensure(64);rect(M,y-53,R-M,53,navy);t("VALOR TOTAL DA PROPOSTA",M+12,y-22,11,bold,white);right(money(total),R-12,y-34,21,bold,white);y-=70;
 for(const [k,v] of [["Prazo de execução",proposta.prazo],["Condições de pagamento",proposta.pagamento],["Garantia",proposta.garantia]]){ensure(40);para(k,{size:10,f:bold,c:blue,after:0});para(v||"—")}
 ensure(48);para("Atenciosamente,\nEquipe Rodrinoxpro",{f:bold});
 if(anexos.length){
  header("Anexos da proposta");
  para("Os documentos e fotos anexados integram esta proposta comercial.",{c:muted});
  for(const [i,a] of anexos.entries())para(String(i+1).padStart(2,"0")+" · "+a.nome,{f:bold});
  for(const [i,a] of anexos.entries()){
   if(a.mime==="application/pdf"){
    const src=await PDFDocument.load(a.conteudo,{updateMetadata:false});
    for(let p=0;p<src.getPageCount();p++){
     const original=src.getPage(p);
     header("Anexo "+(i+1)+" · Documento ("+(p+1)+"/"+src.getPageCount()+")");para(a.nome,{size:10,c:muted});
     if(!original.node.Contents())continue;
     const embedded=await doc.embedPage(original);
     // Somente conteúdo visual da página; sem ações, formulários ou anexos do PDF original.
     const angle=((original.getRotation().angle%360)+360)%360,rotated=angle===90||angle===270;
     const width=rotated?embedded.height:embedded.width,height=rotated?embedded.width:embedded.height;
     const scale=Math.min((R-M)/width,(y-65)/height),w=width*scale,h=height*scale;
     const x=M+(R-M-w)/2,yy=65+(y-65-h)/2;
     // O PDF-lib incorpora a página sem a rotação do visualizador; aplicar transformação.
     if(angle===0)page.drawPage(embedded,{x,y:yy,xScale:scale,yScale:scale});
     else {const xy=angle===90?{x,y:yy+h}:angle===180?{x:x+w,y:yy+h}:{x:x+w,y:yy};page.drawPage(embedded,{...xy,xScale:scale,yScale:scale,rotate:degrees(-angle)})}
    }
   }else{
    header("Anexo "+(i+1)+" · Foto");para(a.nome,{size:10,c:muted});
    const img=await doc.embedJpg(a.conteudo),d=img.scaleToFit(R-M,y-65);page.drawImage(img,{x:M+(R-M-d.width)/2,y:65+(y-65-d.height)/2,...d});
   }
  }
 }
 return Buffer.from(await doc.save());
}
