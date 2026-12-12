import {PDFDocument, StandardFonts, rgb} from "pdf-lib";
import path from "node:path";
import {readFile} from "node:fs/promises";

const navy=rgb(.025,.13,.24), ink=rgb(.09,.15,.20), pale=rgb(.90,.94,.97), white=rgb(1,1,1), blue=rgb(.035,.32,.57), orange=rgb(1,.39,.02), border=rgb(.78,.84,.89);
const local=iso=>new Date(iso).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
const officialLogo=async(doc,dir)=>doc.embedPng(await readFile(path.join(dir,"assets","logo-horizontal-oficial-colorida.png")));
function header(page,logo,bold,regular,title,subtitle){
  page.drawRectangle({x:0,y:748,width:595.28,height:94,color:navy});
  page.drawSvgPath("M 0 0 L 85 0 L 0 -21 Z",{x:0,y:748,color:blue});
  page.drawSvgPath("M 0 0 L 58 0 L 58 -45 Z",{x:537,y:748,color:blue});
  page.drawSvgPath("M 0 0 L 33 0 L 33 -20 Z",{x:562,y:748,color:orange});
  const d=logo.scaleToFit(172,61);page.drawImage(logo,{x:27,y:795-d.height/2,...d});
  page.drawLine({start:{x:211,y:770},end:{x:211,y:820},color:border,thickness:.7});
  title.split("\n").forEach((l,i)=>page.drawText(l,{x:225,y:810-i*18,font:bold,size:15,color:white}));
  page.drawText(subtitle,{x:225,y:766,font:regular,size:9,color:white});
}
function footer(doc,bold,regular,id){
  doc.getPages().forEach((page,i)=>{
    page.drawLine({start:{x:28,y:39},end:{x:567,y:39},color:border,thickness:.7});
    page.drawText("Rodrinox Pro  |  Gestão de SST e Controle de EPIs",{x:28,y:24,font:bold,size:8,color:navy});
    page.drawText((id?"Registro "+id+"  •  ":"")+"Página "+(i+1)+" de "+doc.getPageCount(),{x:405,y:24,font:regular,size:8,color:ink});
    page.drawRectangle({x:0,y:0,width:595.28,height:7,color:navy});page.drawRectangle({x:0,y:0,width:80,height:7,color:orange});
  });
}
export async function comprovantePDF(ficha,id,prova,publicDir,selfie,opcoes={}){
  const doc=await PDFDocument.create();doc.setTitle("Ficha de EPI "+id+" • "+ficha.pessoa.nome);
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),logo=await officialLogo(doc,publicDir);
  const supported=new Set(regular.getCharacterSet()),safe=s=>[...String(s??"—").normalize("NFC")].map(c=>supported.has(c.codePointAt(0))?c:"?").join("");
  const p=ficha.pessoa,item=ficha.item;let page,y;
  const txt=(s,x,yy,size=9,font=regular,color=ink)=>page.drawText(safe(s),{x,y:yy,size,font,color});
  function nova(){page=doc.addPage([595.28,841.89]);header(page,logo,bold,regular,"FICHA DE ENTREGA E\nCONTROLE DE EPI","Registro individual de equipamento de proteção");y=734;}
  function wrap(v,w,size=9,font=regular){const out=[];for(const par of safe(v).split(/\r?\n/)){let line="";for(const word of par.split(/\s+/)){if(line&&font.widthOfTextAtSize(line+" "+word,size)>w){out.push(line);line="";}if(line)line+=" ";for(const c of word){if(font.widthOfTextAtSize(line+c,size)>w){out.push(line);line="";}line+=c;}}out.push(line);}return out;}
  function ensure(h){if(y-h<52)nova();}
  function section(title,h){ensure(h+24);page.drawRectangle({x:28,y:y-h-24,width:539,height:h+24,borderColor:border,borderWidth:.7,color:white});page.drawRectangle({x:28,y:y-21,width:539,height:21,color:pale});page.drawRectangle({x:35,y:y-16,width:11,height:11,color:blue});txt(title,53,y-14,10,bold,navy);y-=24;}
  function block(title,value){const ls=wrap(value,519);let first=true;while(ls.length){ensure(47);const n=Math.max(1,Math.floor((y-65)/12));const chunk=ls.splice(0,n);section(title+(first?"":" (continuação)"),chunk.length*12+12);chunk.forEach((l,i)=>txt(l,38,y-12-i*12));y-=chunk.length*12+19;first=false;}}
  function signature(x,top,w,h){for(const stroke of prova.tracos||[]){for(let j=1;j<stroke.length;j++){const pos=([a,b])=>({x:x+Math.max(0,Math.min(1000,a))*w/1000,y:top-Math.max(0,Math.min(1000,b))*h/1000});page.drawLine({start:pos(stroke[j-1]),end:pos(stroke[j]),thickness:1,color:navy});}}}
  nova();
  const dt=local(ficha.entrega).split(",");page.drawRectangle({x:28,y:y-36,width:539,height:36,color:pale,borderColor:border,borderWidth:.6});
  [["Registro","EPI #"+id],["Data da entrega",dt[0]],["Hora",(dt[1]||"").trim()],["Aceite","Assinado"]].forEach(([k,v],i)=>{const x=39+i*133;txt(k,x,y-12,8,bold,navy);txt(v,x,y-26,10,bold,i===3?rgb(.06,.39,.23):ink);if(i)page.drawLine({start:{x:x-8,y:y-30},end:{x:x-8,y:y-6},color:border,thickness:.6});});y-=45;
  if(opcoes.segundaVia){txt("Segunda via visual • documento original preservado",30,y-2,8,bold,navy);y-=13;}
  block("Identificação do colaborador",p.nome+"  |  ID "+p.id+"  |  CPF "+(p.cpf||"—")+"\nSetor: "+(p.setor||"—")+"  |  Função: "+(p.funcao||"—")+"\nMatrícula: "+(p.matricula||"—")+"  |  Admissão: "+(p.admissao||"—"));
  block("Termo de recebimento, ciência e responsabilidade",ficha.termo);
  const widths=[65,34,141,48,164,87],headers=["Data","Qtd.","EPI / descrição","C.A.","Assinatura do colaborador","Baixa do aceite"];
  const vals=[dt[0],item.quantidade,item.nome,item.ca||"—","",local(prova.instante)],cols=vals.map((v,i)=>wrap(v,widths[i]-8,8));const h=Math.max(43,...cols.map(l=>l.length*10+8));
  section("Itens de EPI entregues",h+18);let x=28;
  widths.forEach((w,i)=>{page.drawRectangle({x,y:y-17,width:w,height:17,color:navy});txt(headers[i],x+4,y-11,7,bold,white);page.drawRectangle({x,y:y-17-h,width:w,height:h,borderColor:border,borderWidth:.5});if(i===4)signature(x+9,y-20,w-18,h-6);else cols[i].forEach((l,j)=>txt(l,x+4,y-29-j*10,8));x+=w;});y-=h+26;
  block("Entrega e observações",[local(ficha.entrega)+" (Brasília)  |  "+item.motivo,"Responsável: "+ficha.responsavel.nome,[item.fabricante,item.modelo,item.categoria,item.unidade].filter(Boolean).join(" · "),ficha.local&&"Local: "+ficha.local,item.anterior&&"Registro de origem: "+item.anterior,ficha.observacoes].filter(Boolean).join("\n"));
  const meta=["Assinado por: "+prova.nome+"  |  Conta "+prova.usuario,"Data e hora: "+local(prova.instante)+" (Brasília)",prova.coletor&&"Coleta presencial por "+prova.coletor.nome+" (conta "+prova.coletor.id+")","Autenticação individual: "+prova.metodo,"SHA-256 da ficha: "+prova.versao,"Identificador da evidência: "+prova.evidencia,prova.selfie?.sha256&&"SHA-256 da selfie: "+prova.selfie.sha256].filter(Boolean);
  const ls=meta.flatMap(l=>wrap(l,369,8)),sh=Math.max(62,ls.length*10+12);
  section("Assinatura eletrônica",sh);page.drawRectangle({x:36,y:y-sh+6,width:145,height:sh-12,borderColor:border,borderWidth:.6});signature(42,y-10,133,sh-20);ls.forEach((l,i)=>txt(l,189,y-11-i*10,8));y-=sh+9;
  if(selfie){const foto=await doc.embedJpg(selfie);const d=foto.scaleToFit(100,65);section("Evidência fotográfica da assinatura",d.height+10);page.drawImage(foto,{x:38,y:y-d.height-3,...d});y-=d.height+18;}
  footer(doc,bold,regular,id);return Buffer.from(await doc.save());
}

export async function fichaCompleta(dados,assinaturas,publicDir) {
  const doc=await PDFDocument.create(),p=dados.pessoa;
  doc.setTitle("Ficha individual de EPI • "+p.nome);
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const logo=await officialLogo(doc,publicDir);
  const supported=new Set(regular.getCharacterSet());
  const safe=s=>[...String(s??"—").normalize("NFC")].map(c=>supported.has(c.codePointAt(0))?c:"?").join("");
  let page,y;
  function nova(){
    page=doc.addPage([595.28,841.89]);header(page,logo,bold,regular,"FICHA INDIVIDUAL\nDE EPI","Controle de entrega e histórico");y=734;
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
  const cols=[65,36,141,56,167,70 ],tableHeader=["Data","Qtd.","EPI / descrição","C.A.","Assinatura do colaborador","Baixa do aceite"];
  function cabecalho(){let x=30;for(const [i,w] of cols.entries()){page.drawRectangle({x,y:y-5,width:w,height:18,color:navy});page.drawText(tableHeader[i],{x:x+4,y:y+1,font:bold,size:8,color:white});x+=w;}y-=5;}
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
  footer(doc,bold,regular);return Buffer.from(await doc.save());
}
