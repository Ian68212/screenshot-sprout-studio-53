import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { descricao } from "../../public/oficina/termo-retirada.js";


const azul = rgb(.035,.16,.29), destaque = rgb(.06,.35,.56), claro = rgb(.93,.96,.98);
const branco = rgb(1,1,1), cinza = rgb(.32,.38,.44);

export async function gerarTermo(nome, cpf, itens, assinatura, protocolo, operador, foto, previa = false, publicDir) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Termo de retirada de equipamentos");
  pdf.setAuthor("Rodrinox Pro");
  const page = pdf.addPage([595.28,841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const chars = new Set(regular.getCharacterSet());
  const clean = v => Array.from(String(v || "—"), c => chars.has(c.codePointAt(0)) ? c : " ").join("");
  function text(v,x,y,size=10,font=regular,color=azul) {
    page.drawText(clean(v), {x,y,size,font,color});
  }
  function box(x,y,width,height,color) { page.drawRectangle({x,y,width,height,color}); }
  function fit(v,width,size,font=regular) {
    const str=clean(v);
    if (font.widthOfTextAtSize(str,size)<=width) return str;
    let end=str.length;
    while(end && font.widthOfTextAtSize(str.slice(0,end)+"…",size)>width) end--;
    return str.slice(0,end)+"…";
  }
  box(0,745,596,97,azul);
  try {
    const caminho = publicDir ? join(publicDir,"assistencia","previa","logo.png") : new URL("../../public/assistencia/previa/logo.png",import.meta.url);
    const miniatura = await sharp(await readFile(caminho)).resize({width:360,withoutEnlargement:true}).png().toBuffer();
    const marca = await pdf.embedPng(miniatura);
    const dim = marca.scaleToFit(124,55);
    page.drawImage(marca,{x:32,y:792-dim.height/2,...dim});
  } catch (erro) {
    console.warn("Marca do termo de retirada indisponível:", erro.code || erro.name);
    text("Rodrinox",32,784,22,bold,branco);
    text("pro",120,784,18,bold,rgb(.96,.47,.09));
  }
  text("ORDEM DE SERVIÇO",181,805,10,bold,branco);
  text("Retirada de equipamentos",181,776,22,bold,branco);
  box(0,742,596,3,rgb(.96,.47,.09));
  text(previa ? "PRÉVIA DA RETIRADA" : "COMPROVANTE DE RETIRADA",32,716,12,bold,destaque);
  text("Protocolo  "+protocolo,32,695,10);
  text(new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" · Horário de Brasília",32,678,9,regular,cinza);
  const documento = cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,"$1.$2.$3-$4");
  box(32,586,531,75,claro);
  text("RESPONSÁVEL PELA RETIRADA",44,641,9,bold,destaque);
  text(fit(nome,500,13,bold),44,619,13,bold);
  text("CPF   "+documento,44,598);
  text("Equipamentos retirados",32,560,15,bold);
  text(String(itens.length)+" equipamento(s)",460,561,10,regular,cinza);
  const cols = Math.max(1,Math.ceil(itens.length/35));
  const linhas=Math.ceil(itens.length/cols);
  const altura=Math.min(49,326/Math.max(1,linhas));
  const largura=531/cols;
  const compacto=altura<25 || cols>1;
  const ficha=itens.map(descricao).join("\n");
  for (const [i,item] of itens.entries()) {
    const row=i%linhas, x=32+Math.floor(i/linhas)*largura, y=542-(row+1)*altura;
    if(row%2===0) box(x,y,largura-2,altura,claro);
    const os="OS RX-"+String(item.id).padStart(6,"0");
    if (compacto) {
      const size=Math.min(9,altura*.77);
      text(fit([os,item.plaqueta,item.tipo,item.serie,item.cliente].filter(Boolean).join(" · "),largura-8,size),x+4,y+(altura-size)/2+1,size);
    } else {
      text(fit(os+"   ·   "+(item.tipo || "Equipamento"),largura-16,11,bold),x+8,y+altura-13,11,bold);
      text(fit([item.plaqueta,item.serie && "Série "+item.serie,item.cliente].filter(Boolean).join(" · "),largura-16,9),x+8,y+4,9,regular,cinza);
    }
  }
  if(itens.length) await pdf.attach(Buffer.from(ficha),"equipamentos.txt",{mimeType:"text/plain",description:"Identificação completa dos equipamentos"});
  text("Termo de retirada",32,194,13,bold);
  text("Confirmo a retirada, da Rodrinox Pro, dos equipamentos identificados neste documento.",32,176,10);
  box(32,55,531,104,claro);
  text("ASSINATURA DO MOTORISTA OU RESPONSÁVEL",43,142,9,bold,destaque);
  const ponto=([x,y])=>({x:46+x*.39,y:132-y*.39});
  for(const linha of assinatura) for(let i=1;i<linha.length;i++)
    page.drawLine({start:ponto(linha[i-1]),end:ponto(linha[i]),thickness:1.25,color:azul});
  if(foto?.length) {
    const imagem=await pdf.embedJpg(foto), d=imagem.scaleToFit(84,87);
    page.drawImage(imagem,{x:551-d.width,y:62,...d});
  }
  text("Registrado por "+fit(operador,385,9),32,32,9,regular,cinza);
  text("1 / 1",535,32,9,regular,cinza);
  return Buffer.from(await pdf.save());
}
