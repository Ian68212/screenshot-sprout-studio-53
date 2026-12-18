import { VISTAS_ETR } from "../../public/oficina/evidencias.js";
// Renderiza as mesmas instruções de diagramação do laudo em páginas SVG dentro do HTML.
import { PDFDocument } from "pdf-lib";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const cor = c => c ? "rgb("+[c.red,c.green,c.blue].map(v=>Math.round(v*255)).join(",")+")" : "none";

export async function criarLaudoHtml(url,numero,miniatura=false) {
 const recursos = await PDFDocument.create(), paginas = [];
 const paginasPorRef = new Map();
 async function imagem(bytes,tipo) {
  const img = tipo==="png" ? await recursos.embedPng(bytes) : await recursos.embedJpg(bytes);
  img.origemHtml = "data:image/"+tipo+";base64,"+Buffer.from(bytes).toString("base64");
  return img;
 }
 function addPage([w,h]) {
  const partes=[], ref=paginas.length+1;
  const pagina = {
   ref, partes, w, h, getWidth:()=>w,getHeight:()=>h,
   drawText(valor,{x,y,font,size,color}) {
    partes.push(`<text x="${x}" y="${h-y}" textLength="${font.widthOfTextAtSize(valor,size)}" lengthAdjust="spacingAndGlyphs" font-size="${size}" font-family="Helvetica,Arial,sans-serif" font-weight="${font.name.includes("Bold")?"bold":"normal"}" font-style="${font.name.includes("Oblique")?"italic":"normal"}" fill="${cor(color)}" xml:space="preserve">${esc(valor)}</text>`);
   },
   drawRectangle({x,y,width,height,color}) {partes.push(`<rect x="${x}" y="${h-y-height}" width="${width}" height="${height}" fill="${cor(color)}"/>`);},
   drawSvgPath(d,{x,y,scale,color}) {partes.push(`<path d="${esc(d)}" transform="translate(${x} ${h-y}) scale(${scale})" fill="${cor(color)}"/>`);},
   drawCircle({x,y,size,color,borderColor,borderWidth=0}) {partes.push(`<circle cx="${x}" cy="${h-y}" r="${size}" fill="${cor(color)}" stroke="${cor(borderColor)}" stroke-width="${borderWidth}"/>`);},
   drawLine({start,end,color,thickness}) {partes.push(`<line x1="${start.x}" y1="${h-start.y}" x2="${end.x}" y2="${h-end.y}" stroke="${cor(color)}" stroke-width="${thickness}"/>`);},
   drawImage(img,{x,y,width,height}) {
    const src=esc(img.origemHtml);
    const tag=`<image href="${src}" x="${x}" y="${h-y-height}" width="${width}" height="${height}"/>`;
    partes.push(img.fotoHtml ? `<a href="${src}" class="foto" aria-label="${esc(img.fotoHtml)}"><title>${esc(img.fotoHtml)}</title>${tag}</a>` : tag);
   },
   pushOperators(...ops) {
    for(const op of ops) {
     if(op.name==="q") partes.push("<g>");
     if(op.name==="cm") partes[partes.length-1]=`<g transform="matrix(${op.args.map(String).join(" ")})">`;
     if(op.name==="Q") partes.push("</g>");
    }
   },
   node:{addAnnot(a) {
    const [l,b,r,t]=a.Rect;
    const href=a.A?.URI?.decodeText() || "#pagina-"+paginasPorRef.get(a.Dest?.[0]);
    partes.push(`<a href="${esc(href)}" aria-label="Abrir referência"><rect x="${l}" y="${h-t}" width="${r-l}" height="${t-b}" fill="transparent"/></a>`);
   }}
  };
  paginas.push(pagina);paginasPorRef.set(ref,ref);return pagina;
 }
 return {
  marcarFoto(img,id,indice,dados){
   if(miniatura)return;
   img.origemHtml=url+"?foto="+encodeURIComponent(id);
   img.fotoHtml=dados.fotoVistasETR?.[indice]===id
     ? ["Foto "+String(indice+1).padStart(2,"0")+" — "+VISTAS_ETR[indice],dados.fotoVistasLegadas?.[indice]?"Vista não verificada":null].filter(Boolean).join(" · ")
     : ["Foto "+(indice+1),dados.fotoLegendas?.[id]].filter(Boolean).join(" · ");
  },
  addPage,getPages:()=>paginas,embedFont:font=>recursos.embedFont(font),
  embedPng:b=>imagem(b,"png"),embedJpg:b=>imagem(b,"jpeg"),
  context:{register:a=>a,obj:a=>a},setTitle(){},setAuthor(){},setCreationDate(){},setModificationDate(){},
  save(){
   if(miniatura){
    const {w,h,partes}=paginas[0];
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="white"/>${partes.join("")}</svg>`);
   }
   const folhas=paginas.map((p,i)=>`<svg id="pagina-${i+1}" role="group" aria-label="Página ${i+1}" viewBox="0 0 ${p.w} ${p.h}" xmlns="http://www.w3.org/2000/svg">${p.partes.join("")}</svg>`).join("");
   return Buffer.from(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Laudo ${esc(numero)} | Rodrinox Pro</title><link rel="stylesheet" href="/colaborador/assistencia/laudo.css"><header><strong>${esc(numero)}</strong><button id="imprimir" type="button">Imprimir</button><a href="${esc(url)}?baixar=1">Baixar PDF completo</a></header><main>${folhas}</main><dialog aria-label="Fotografia ampliada"><div class="navegacao"><button id="anterior" type="button">Anterior</button><span id="posicao" aria-live="polite"></span><button id="proxima" type="button">Próxima</button><button id="fechar" type="button" autofocus>Fechar</button></div><img alt="Fotografia do laudo ampliada"></dialog><script src="/colaborador/assistencia/laudo.js" defer></script></html>`);
  }
 };
}
