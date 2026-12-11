import { imagensSst } from './sst-imagens.mjs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const navy = rgb(.025, .13, .25);
const orange = rgb(.97, .43, .025);
const white = rgb(1, 1, 1);
const pale = rgb(.94, .96, .98);
const margin = 28, width = 595, height = 842;
const available = width - 2 * margin;

export async function gerarPdfInstitucional(via, prova, codigo) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(via.titulo);
  const [regular, bold] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold].map(font => pdf.embedFont(font))
  );
  const [header, footer, icon] = await Promise.all(
    imagensSst.map(base64 => pdf.embedJpg(Uint8Array.from(Buffer.from(base64, 'base64'))))
  );
  const charset = new Set(regular.getCharacterSet());
  let page, y, section = 0;
  function newPage() {
    page = pdf.addPage([width, height]);
    const h = header.height * width / header.width;
    page.drawImage(header, { x: 0, y: height-h, width, height: h });
    y = height-h-12;
  }
  function space(h) { if (y-h < 50) newPage(); }
  function lines(value, font, size, max) {
    const output = [];
    for (const paragraph of String(value).split(/\r?\n/)) {
      let line = '';
      for (const raw of paragraph.trim().split(/\s+/)) {
        const word = Array.from(raw, c => charset.has(c.codePointAt(0)) ? c : '?').join('');
        if (line && font.widthOfTextAtSize(line+' '+word, size) > max) {
          output.push(line); line = '';
        }
        if (line) line += ' ';
        for (const c of word) {
          if (font.widthOfTextAtSize(line+c, size) > max) { output.push(line); line = ''; }
          line += c;
        }
      }
      output.push(line);
    }
    return output;
  }
  function write(value, { font=regular, size=11, align='esquerda', left=margin, max=available }={}) {
    for (const line of lines(value, font, size, max)) {
      space(size+5);
      const extra = max-font.widthOfTextAtSize(line,size);
      const x = left+(align==='centro' ? extra/2 : align==='direita' ? extra : 0);
      page.drawText(line, { x, y:y-size, font, size, color:navy });
      y -= size+5;
    }
  }
  function heading(label, align='esquerda') {
    section++;
    const wrapped = lines(label,bold,12,available-56);
    let first = true;
    for (const line of wrapped) {
      space(46);
      page.drawRectangle({ x:margin,y:y-22,width:available,height:22,color:navy });
      page.drawRectangle({ x:margin,y:y-22,width:35,height:22,color:orange });
      if (first) page.drawText(String(section)+'.',{x:margin+7,y:y-15,font:bold,size:12,color:white});
      const extra = available-56-bold.widthOfTextAtSize(line,12);
      const x = margin+44+(align==='centro'?extra/2:align==='direita'?extra:0);
      page.drawText(line,{x,y:y-15,font:bold,size:12,color:white});
      first=false; y-=22;
    }
    y-=8;
  }
  async function signature(label, evidence) {
    space(evidence ? 142 : 62);
    heading(label);
    if (!evidence) {
      write('Aguardando assinatura do colaborador.',{size:10});
      return;
    }
    const photo = await pdf.embedJpg(Uint8Array.from(Buffer.from(evidence.foto,'base64')));
    const stroke = await pdf.embedPng(Uint8Array.from(Buffer.from(evidence.assinatura,'base64')));
    for (const [img,x,w] of [[photo,margin,78],[stroke,margin+98,230]]) {
      page.drawImage(img,{x,y:y-58,...img.scaleToFit(w,58)});
    }
    y-=66;
    const date = new Date(evidence.instante).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
    write(evidence.nome+' · '+date+' (Brasília)',{size:10}); y-=6;
  }

  newPage();
  const titleTop=y;
  page.drawImage(icon,{x:margin,y:y-42,width:33,height:42});
  page.drawRectangle({x:margin+43,y:y-42,width:2,height:42,color:orange});
  write(via.titulo,{font:bold,size:21,left:margin+57,max:available-57});
  y=Math.min(y,titleTop-42)-12;
  const identity=via.layout==='sst-institucional-v2'?via.identificacao.map(x=>x.rotulo+': '+x.valor).join('   |   '):'Colaborador: '+via.nome+'   |   CPF: '+via.cpf;
  if(identity){
  const identityHeight=lines(identity,bold,10,available-16).length*15+12;
  space(identityHeight);
  page.drawRectangle({x:margin,y:y-identityHeight,width:available,height:identityHeight,color:pale});
  y-=6; write(identity,{font:bold,size:10,left:margin+8,max:available-16}); y-=18;
  }
  for (const block of via.blocos) {
    if (block.estilo==='titulo') heading(block.texto,block.alinhar);
    else {
      write((block.estilo==='lista'?'• ':'')+block.texto,{font:block.estilo==='negrito'?bold:regular,align:block.alinhar});
      y-=5;
    }
  }
  if (via.instrutor) await signature('Identificação do instrutor',via.instrutor);
  await signature('Ciência do colaborador',prova);
  if (prova) write('Código de verificação: '+codigo,{size:9});
  const pages=pdf.getPages();
  pages.forEach((p,i)=>{
    p.drawRectangle({x:0,y:0,width,height:34,color:navy});
    p.drawImage(footer,{x:0,y:0,width,height:12});
    p.drawText('RODRINOXPRO',{x:margin,y:18,font:bold,size:8,color:white});
    const suffix=(i+1)+' / '+pages.length;
    p.drawText(suffix,{x:width-margin-regular.widthOfTextAtSize(suffix,8),y:18,font:regular,size:8,color:white});
    const summary=lines(via.titulo,regular,8,available-145);
    let caption=summary[0];
    if(summary.length>1) caption+='…';
    p.drawText(caption,{x:margin+85,y:18,font:regular,size:8,color:white});
  });
  return Buffer.from(await pdf.save());
}
