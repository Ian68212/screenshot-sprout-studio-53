import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function relatorioSstCompacto({ pessoa, epis, documentos, treinamentos, cursos, inicio, fim }, publicDir) {
  const pdf=await PDFDocument.create();
  pdf.setTitle("Relatório de Segurança do Trabalho - "+pessoa.nome);
  const regular=await pdf.embedFont(StandardFonts.Helvetica), bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo=await pdf.embedPng(await readFile(path.join(publicDir,"assets","logo-horizontal-oficial-colorida.png")));
  const navy=rgb(.025,.13,.24), blue=rgb(.035,.32,.57), orange=rgb(1,.39,.02), ink=rgb(.09,.15,.20), pale=rgb(.92,.95,.97), border=rgb(.73,.79,.84), white=rgb(1,1,1);
  const chars=new Set(regular.getCharacterSet());
  const safe=v=>[...String(v??"—").normalize("NFC")].map(c=>chars.has(c.codePointAt(0))?c:"?").join("");
  const date=v=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});};
  const W=841.89,H=595.28,M=27,R=W-M;
  let page,y;
  function text(v,x,yy,size=9,font=regular,color=ink){page.drawText(safe(v),{x,y:yy,size,font,color});}
  function box(x,yy,w,h,color){page.drawRectangle({x,y:yy,width:w,height:h,color,borderColor:border,borderWidth:.5});}
  function wrap(v,width,size=9,font=regular){
    const out=[];for(const para of safe(v).split(/\r?\n/)){let line="";
      for(const word of para.split(/\s+/)){if(line&&font.widthOfTextAtSize(line+" "+word,size)>width){out.push(line);line="";}
        if(line)line+=" ";for(const ch of word){if(font.widthOfTextAtSize(line+ch,size)>width){out.push(line);line="";}line+=ch;}}
      out.push(line);}return out;
  }
  function nova(){
    page=pdf.addPage([W,H]);page.drawRectangle({x:0,y:H-62,width:W,height:62,color:navy});
    const l=logo.scaleToFit(155,45);page.drawImage(logo,{x:M,y:H-31-l.height/2,...l});
    text("RELATÓRIO DE SEGURANÇA DO TRABALHO",205,H-26,15,bold,white);
    text("Prontuário do colaborador  |  Rodrinox Pro",205,H-44,9,regular,white);
    page.drawRectangle({x:0,y:H-65,width:W,height:3,color:orange});y=H-83;
  }
  function ensure(h){if(y-h<34)nova();}
  function title(s){ensure(29);box(M,y-20,R-M,20,navy);text(s,M+7,y-14,10,bold,white);y-=25;}
  function paragraph(s){const lines=wrap(s,R-M-12);for(const l of lines){ensure(13);text(l,M+5,y-10);y-=12;}y-=5;}
  nova();title("Identificação");
  paragraph([pessoa.nome,"ID "+pessoa.id,pessoa.matricula&&"Matrícula "+pessoa.matricula,pessoa.setor&&"Setor: "+pessoa.setor,pessoa.funcao&&"Função: "+pessoa.funcao].filter(Boolean).join("  |  "));
  paragraph("Período: "+(inicio?inicio.split("-").reverse().join("/"):"início dos registros")+" a "+(fim?fim.split("-").reverse().join("/"):"hoje / todos")+"  |  Gerado em "+date(new Date()));
  title("Fichas individuais de EPI");
  if(epis===null)paragraph("Fonte de fichas de EPI indisponível.");
  else if(!epis.length)paragraph("Nenhuma ficha no período.");
  else for(const r of epis){
    const f=r.ficha||{},item=f.item||{},p=r.prova;
    const signed=!!(p?.instante&&r.pdf_hash&&r.estado!=="assinatura_excluida");
    const details=wrap(["#"+r.id+" · "+(item.nome||"EPI"),"Entrega: "+date(r.entrega)+"  |  Qtd.: "+(item.quantidade??"—")+" "+(item.unidade||"")+"  |  C.A.: "+(item.ca||"—"),
      [item.fabricante,item.modelo,item.categoria,item.motivo].filter(Boolean).join(" · "),
      f.responsavel?.nome&&"Responsável: "+f.responsavel.nome,f.local&&"Local: "+f.local,
      r.baixa&&"Baixa: "+date(r.baixa),f.observacoes&&"Observações: "+f.observacoes,
      item.anterior&&"Origem: #"+item.anterior,"Estado: "+r.estado].filter(Boolean).join("\n"),R-M-210,8.5);
    let first=true;
    while(details.length){
      ensure(74);const max=Math.max(1,Math.floor((y-45)/11)-2),chunk=details.splice(0,max);
      const h=Math.max(first?62:25,chunk.length*11+10);box(M,y-h,R-M,h,white);box(M,y-h,6,h,blue);
      chunk.forEach((l,i)=>text(l,M+11,y-12-i*11,8.5,i===0&&first?bold:regular));
      const sx=R-194;box(sx,y-h,194,h,pale);
      if(first&&signed){
        text("Assinatura registrada",sx+6,y-11,8,bold);
        if(Array.isArray(p.tracos))for(const stroke of p.tracos)for(let j=1;j<stroke.length;j++){
          const pos=([a,b])=>({x:sx+7+Math.max(0,Math.min(1000,a))*.17,y:y-15-Math.max(0,Math.min(1000,b))*.025});
          page.drawLine({start:pos(stroke[j-1]),end:pos(stroke[j]),thickness:.8,color:navy});
        }
        text(date(p.instante),sx+6,y-48,7.5);text(p.nome||"",sx+6,y-58,7);
      }else text(first?"Sem assinatura ativa":"Continuação",sx+6,y-13,8,bold);
      y-=h+4;first=false;
    }
  }
  const termos=[...new Set((epis||[]).map(r=>r.ficha?.termo).filter(Boolean))];
  if(termos.length){title("Termo de ciência e responsabilidade");for(const t of termos)paragraph(t);}
  title("Documentos de segurança e entregas registradas");
  if(documentos===null)paragraph("Fonte de documentos indisponível.");
  else if(!documentos.length)paragraph("Nenhum documento no período.");
  else for(const d of documentos)paragraph("#"+d.id+" · "+d.titulo+"  |  "+d.categoria+"\nCriado: "+date(d.criado_em)+"  |  "+(d.assinado_em?"Assinado em "+date(d.assinado_em):"Assinatura pendente"));
  title("Treinamentos e cursos");
  for(const [label,rows] of [["Treinamentos SST",treinamentos],["Cursos",cursos]]){
    if(rows===null)paragraph(label+": fonte indisponível.");
    else if(!rows.length)paragraph(label+": nenhum registro no período.");
    else for(const r of rows)paragraph(label+" · "+r.titulo+"  |  "+date(r.inicio||r.criado_em)+"  |  "+(r.local||r.area||"")+"  |  "+(r.status||"Aguardando resposta")+(r.total!=null?" · "+r.etapas+"/"+r.total+" etapas":""));
  }
  const pages=pdf.getPages();pages.forEach((p,i)=>{p.drawLine({start:{x:M,y:25},end:{x:R,y:25},color:border,thickness:.6});p.drawText("Rodrinox Pro · Segurança do Trabalho",{x:M,y:13,font:bold,size:8,color:navy});p.drawText("Página "+(i+1)+" de "+pages.length,{x:R-72,y:13,font:regular,size:8,color:ink});});
  return Buffer.from(await pdf.save());
}
