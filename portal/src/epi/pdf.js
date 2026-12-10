import {PDFDocument, StandardFonts, rgb} from "pdf-lib";
import path from "node:path";
import {readFile} from "node:fs/promises";

const navy = rgb(.035,.105,.17), ink = rgb(.09,.15,.20), pale = rgb(.95,.97,.98);
const white = rgb(1,1,1);
const local = iso => new Date(iso).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
export async function comprovantePDF(ficha, id, prova, publicDir, selfie) {
  const doc = await PDFDocument.create();
  doc.setTitle("Ficha de EPI "+id+" • "+ficha.pessoa.nome);
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(await readFile(path.join(publicDir,"assets","epi-marca.png")));
  const supported = new Set(regular.getCharacterSet());
  const safe = s => [...String(s ?? "—").normalize("NFC")].map(c=>supported.has(c.codePointAt(0))?c:"?").join("");
  let page, y;
  function novaPagina() {
    page=doc.addPage([595.28,841.89]); y=736;
    page.drawRectangle({x:0,y:763,width:596,height:80,color:navy});
    page.drawImage(logo,{x:32,y:778,width:110,height:44});
    page.drawText("FICHA DE ENTREGA E CONTROLE DE EPI",{x:159,y:804,font:bold,size:15,color:white});
    page.drawText("Registro individual de equipamento de proteção",{x:159,y:782,font:regular,size:10,color:white});
    page.drawText("RodrinoxPro   /   Segurança do Trabalho     •     Ficha individual     •     Registro "+id,{x:32,y:24,size:8,font:regular,color:ink});
  }
  function linhas(value,font,size,width) {
    const out=[];
    for(const par of String(value??"—").split(/\r?\n/)) {
      let line="";
      for(const word of safe(par).split(/\s+/)) {
        if(line && font.widthOfTextAtSize(line+" "+word,size)>width){out.push(line);line="";}
        for(const c of word){if(font.widthOfTextAtSize(line+c,size)>width){out.push(line);line="";}line+=c;}
        line+=" ";
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  function bloco(label,txt) {
    if(y<111)novaPagina();
    page.drawRectangle({x:32,y:y-5,width:531,height:20,color:pale});
    page.drawText(label,{x:39,y,font:bold,size:10,color:navy});y-=23;
    for(const l of linhas(txt,regular,10,517)){if(y<53)novaPagina();page.drawText(l,{x:39,y,size:10,font:regular,color:ink});y-=14;}y-=12;
  }
  novaPagina();
  const p=ficha.pessoa, item=ficha.item;
  bloco("IDENTIFICAÇÃO DO COLABORADOR",p.nome+"   |   ID "+p.id+"   |   CPF "+(p.cpf||"—")+"\nSetor: "+(p.setor||"—")+"   |   Função: "+(p.funcao||"—")+"\nMatrícula: "+(p.matricula||"—")+"   |   Admissão: "+(p.admissao||"—"));
  bloco("TERMO DE RECEBIMENTO, CIÊNCIA E RESPONSABILIDADE",ficha.termo);
  const widths=[65,36,137,55,159,79], headers=["Data","Qtd.","EPI / descrição","C.A.","Assinatura do colaborador","Baixa do aceite"];
  const cells=[local(ficha.entrega).split(",")[0],item.quantidade,item.nome,item.ca||"—","",local(prova.instante)];
  const cols=cells.map((v,i)=>linhas(v,regular,9,widths[i]-10));
  const height=Math.max(61,...cols.map(l=>l.length*12+12));
  if(y<height+80)novaPagina();
  let x=32;
  for(let i=0;i<widths.length;i++){
    page.drawRectangle({x,y:y-4,width:widths[i],height:20,color:navy});
    page.drawText(headers[i],{x:x+5,y:y+2,font:bold,size:8,color:white});
    page.drawRectangle({x,y:y-4-height,width:widths[i],height,borderWidth:.6,borderColor:rgb(.66,.72,.76)});
    if(i===4){for(const stroke of prova.tracos){for(let j=1;j<stroke.length;j++){
      const pos=([px,py])=>({x:x+7+px*.141,y:y-14-py*.038});
      page.drawLine({start:pos(stroke[j-1]),end:pos(stroke[j]),thickness:.95,color:navy});
    }}}else cols[i].forEach((l,j)=>page.drawText(l,{x:x+5,y:y-19-j*12,size:9,font:regular,color:ink}));
    x+=widths[i];
  }
  y-=height+32;
  bloco("ENTREGA E OBSERVAÇÕES",[local(ficha.entrega)+" (Brasília)   |   "+item.motivo,"Responsável: "+ficha.responsavel.nome,
    [item.fabricante,item.modelo,item.categoria,item.unidade].filter(Boolean).join(" · "),ficha.local&&"Local: "+ficha.local,
    item.anterior&&"Registro de origem: "+item.anterior, ficha.observacoes].filter(Boolean).join("\n"));
  bloco("ASSINATURA ELETRÔNICA",prova.nome+"   |   Conta "+prova.usuario+"   |   "+local(prova.instante)+" (Brasília)"+(prova.coletor?"\nColeta presencial por "+prova.coletor.nome+" (conta "+prova.coletor.id+")":"")+"\nAutenticação individual: "+prova.metodo+"\nSHA-256 da ficha: "+prova.versao+"\nIdentificador da evidência: "+prova.evidencia);
  if(selfie){
    const foto=await doc.embedJpg(selfie);
    const tamanho=foto.scaleToFit(150,100);
    if(y-tamanho.height<70)novaPagina();
    page.drawText("Selfie da assinatura",{x:39,y,font:bold,size:10,color:navy});
    page.drawImage(foto,{x:39,y:y-9-tamanho.height,...tamanho});
  }
  return Buffer.from(await doc.save());
}

export async function fichaCompleta(dados,assinaturas,publicDir) {
  const doc=await PDFDocument.create(),p=dados.pessoa;
  doc.setTitle("Ficha individual de EPI • "+p.nome);
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const logo=await doc.embedPng(await readFile(path.join(publicDir,"assets","epi-marca.png")));
  const supported=new Set(regular.getCharacterSet());
  const safe=s=>[...String(s??"—").normalize("NFC")].map(c=>supported.has(c.codePointAt(0))?c:"?").join("");
  let page,y;
  function nova(){
    page=doc.addPage([595.28,841.89]);page.drawRectangle({x:0,y:773,width:596,height:70,color:navy});
    page.drawImage(logo,{x:30,y:784,width:100,height:40});
    page.drawText("Ficha individual de EPI",{x:149,y:806,size:19,font:bold,color:white});
    page.drawText(safe(p.nome).slice(0,65),{x:149,y:784,size:10,font:regular,color:white});
    page.drawText("RodrinoxPro   /   Controle individual de EPI     •     Página "+doc.getPageCount(),{x:30,y:25,size:8,font:regular,color:ink});
    y=747;
  }
  const lines=(s,w,size)=>{const out=[];for(const par of String(s??"—").split(/\r?\n/)){
    let line="";for(const word of safe(par).split(/\s+/)){if(line&&regular.widthOfTextAtSize(line+word,size)>w){out.push(line.trimEnd());line="";}
      for(const c of word){if(regular.widthOfTextAtSize(line+c,size)>w){out.push(line);line="";}line+=c;}line+=" ";}out.push(line.trimEnd());}return out;};
  function text(s,strong=false){
    for(const l of lines(s,530,10)){if(y<53)nova();page.drawText(l,{x:32,y,font:strong?bold:regular,size:10,color:ink});y-=14;}y-=5;
  }
  nova();
  text("IDENTIFICAÇÃO DO COLABORADOR",true);
  text(p.nome+"   |   ID "+p.id+"   |   CPF "+(p.cpf||"—")+"\nÁrea / setor: "+(p.setor||"—")+"   |   Função: "+(p.funcao||"—")+"\nData de início: "+(p.admissao||"—")+"   |   Matrícula: "+(p.matricula||"—"));
  text("TERMO DE RECEBIMENTO, CIÊNCIA E RESPONSABILIDADE",true);text(dados.termo);
  text("REGISTRO DE ENTREGA / SUBSTITUIÇÃO / REPOSIÇÃO / DEVOLUÇÃO",true);
  const cols=[65,36,141,56,167,70],header=["Data","Qtd.","EPI / descrição","C.A.","Assinatura do colaborador","Baixa do aceite"];
  function cabecalho(){let x=30;for(const [i,w] of cols.entries()){page.drawRectangle({x,y:y-5,width:w,height:18,color:navy});page.drawText(header[i],{x:x+4,y:y+1,font:bold,size:8,color:white});x+=w;}y-=5;}
  cabecalho();
  for(const r of dados.registros){
    const proof=r.pdf_hash&&assinaturas.get(String(r.id));const vals=[local(r.entrega),r.item.quantidade+" "+r.item.unidade,"#"+r.id+" · "+r.item.nome+"\n"+r.item.motivo,r.item.ca||"—",dados.situacoes[r.estado],proof?local(proof.instante):"—"];
    const ls=vals.map((v,i)=>lines(v,cols[i]-8,8));
    const h=Math.max(proof?55:26,...ls.map(l=>l.length*10+10));
    if(y-h<49){nova();cabecalho();}
    let x=30;
    for(const [i,w] of cols.entries()){
      page.drawRectangle({x,y:y-h,width:w,height:h,borderColor:rgb(.69,.75,.8),borderWidth:.5});
      ls[i].forEach((l,j)=>page.drawText(l,{x:x+4,y:y-11-j*10,font:regular,size:8,color:ink}));
      if(i===4&&proof){for(const line of proof.tracos){for(let j=1;j<line.length;j++){const pos=([a,b])=>({x:x+5+a*.14,y:y-16-b*.026});page.drawLine({start:pos(line[j-1]),end:pos(line[j]),thickness:.8,color:navy});}}
        page.drawText(local(proof.instante),{x:x+4,y:y-51,font:regular,size:7,color:ink});}
      x+=w;
    }
    y-=h;
  }
  y-=21;if(!dados.registros.length)text("Nenhum lançamento individual registrado.");
  if(dados.registros.length){
    text("ASSINATURAS E OBSERVAÇÕES",true);
    for(const r of dados.registros){
      const f=r.detalhes;
      if(!f)continue;
      if(y<105)nova();
      text("#"+r.id+" · "+r.item.nome+" · "+local(f.entrega),true);
      text(["Responsável pela entrega: "+f.responsavel.nome,f.local&&"Local: "+f.local,r.baixa&&"Devolução do EPI: "+local(r.baixa),
        r.anterior&&"Registro de origem: #"+r.anterior,f.observacoes&&"Observações: "+f.observacoes].filter(Boolean).join("\n"));
    }
  }
  const docs=dados.documentos.filter(d=>["Entrega de EPI","Fichas de EPI","Retirada de EPI"].includes(d.categoria));
  if(docs.length){text("REGISTROS ANTERIORES DO PORTAL",true);
    for(const d of docs){text(d.titulo,true);let anexo=false;try{anexo=JSON.parse(d.corpo).tipo==="sst-anexo-v1";}catch{}
      text(anexo?"Documento original anexado ao portal.":d.corpo);text(d.assinado_em?"Assinatura original em "+local(d.assinado_em)+" · "+d.evidencia:"Aguardando assinatura do documento original.");}}
  return Buffer.from(await doc.save());
}
