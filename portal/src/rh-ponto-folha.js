import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const normal = v => String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const hour = v => /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(String(v??"").trim());
const blank = v => /^(?:[-—–]+)?$/.test(String(v??"").trim());
const duration = v => {if(blank(v))return 0;const m=/^(-?)(\d+):([0-5]\d)(?::[0-5]\d)?$/.exec(String(v).trim());return m?(m[1]?-1:1)*(Number(m[2])*60+Number(m[3])):null;};
const day = v => String(v??"").slice(0,10);
const dateBR = v => day(v).split("-").reverse().join("/");
const days=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];

// Classify the frozen official calculation, not the current shift or day of week.
// The Secullum totals are daily: the colour applies to the day, never guesses which punch was late.
export const TOLERANCIA_VISUAL_PADRAO=5;
export const TOLERANCIA_VISUAL_MAXIMA=30;
export function toleranciaVisualValida(v){return Number.isInteger(v)&&v>=0&&v<=TOLERANCIA_VISUAL_MAXIMA;}
export function situacaoFolha(linha,afastamentos=[],tolerancia=TOLERANCIA_VISUAL_PADRAO){
  if(!toleranciaVisualValida(tolerancia))tolerancia=TOLERANCIA_VISUAL_PADRAO;
  const marks=Array.isArray(linha.marcacoes)?linha.marcacoes:[];
  const hasHour=marks.some(hour),other=marks.some(v=>!blank(v)&&!hour(v));
  const incomplete=marks.some((v,i)=>i%2===0&&hour(v)!==hour(marks[i+1]));
  const fields=new Map((linha.calculos||[]).map(x=>[normal(x.nome),duration(x.valor)]));
  const get=names=>{for(const name of names){if(fields.has(name))return fields.get(name);}return null;};
  const faltas=get(["FALTAS","FALTA"]),atraso=get(["ATRAS","ATRASO","ATRASOS"]),adiant=get(["ADIAN","ADIANT","ADIANTAMENTO","ADIANTAMENTOS","SAIDAANTECIPADA","SAIDASANTECIPADAS"]),carga=get(["CARGA","CARGAHORARIA"]);
  const folga=get(["FOLGA","FOLGAS"]),dsr=get(["DSR"]);
  const extras=[...fields].filter(([key])=>/^(?:EX|EXTRA|EXTRAS)\d+$/.test(key)).map(([,min])=>min);
  const afastado=afastamentos.some(a=>day(a.inicio)&&day(a.fim)&&day(a.inicio)<=linha.dia&&day(a.fim)>=linha.dia);
  if(!hasHour){
    if(afastado)return "afastamento";
    if(faltas>0&&!other)return "falta";
    if(other)return "conferir";
    if(faltas===0&&((carga===0)||folga>0||dsr>0))return "folga";
    return "semMarcacoes";
  }
  if(incomplete||other||afastado)return "conferir";
  if(faltas>0)return "diferenca";
  if(faltas!==0||atraso===null||adiant===null||extras.some(min=>min===null))return "conferir";
  const diferenca=Math.abs(atraso)+Math.abs(adiant)+extras.reduce((total,min)=>total+Math.abs(min),0);
  if(diferenca===0)return "regular";
  return diferenca<=tolerancia?"tolerancia":"diferenca";
}
const theme={
 regular:{text:"No horário",bg:[.88,.96,.90],ink:[.08,.36,.19]},
 tolerancia:{text:"Dentro da tolerância",bg:[.88,.96,.90],ink:[.08,.36,.19]},
 diferenca:{text:"Horário diferente",bg:[1,.95,.78],ink:[.48,.30,.04]},
 falta:{text:"Falta",bg:[1,.88,.88],ink:[.61,.12,.15]},
 conferir:{text:"Conferir",bg:[1,.95,.78],ink:[.48,.30,.04]},
 folga:{text:"Folga / descanso",bg:[.94,.96,.98],ink:[.29,.37,.44]},
 afastamento:{text:"Afastamento",bg:[.94,.96,.98],ink:[.29,.37,.44]},
 semMarcacoes:{text:"Sem marcações",bg:[.94,.96,.98],ink:[.29,.37,.44]}
};
export const FOLHA_MODELO_VERSAO=3;
export async function pdfFolhaColaborador(v,prova,codigo,{copiaAssinada=false,tolerancia=TOLERANCIA_VISUAL_PADRAO}={}){
  if(!toleranciaVisualValida(tolerancia))tolerancia=TOLERANCIA_VISUAL_PADRAO;
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setSubject("Rodrinox Pro | Folha de ponto simplificada v3");
  const W=595,H=842,M=28,CW=W-2*M,navy=rgb(.035,.14,.23),orange=rgb(.98,.43,.09),white=rgb(1,1,1),muted=rgb(.29,.37,.44),line=rgb(.85,.89,.92);
  const chars=new Set(font.getCharacterSet()),clean=s=>Array.from(String(s??""),x=>chars.has(x.codePointAt(0))?x:"?").join("");
  const rows=Array.isArray(v.linhas)?v.linhas:[];
  let punches=2;
  for(const r of rows)for(const [i,m] of (r.marcacoes||[]).entries())if(hour(m))punches=Math.max(punches,2*Math.ceil((i+1)/2));
  // Always show the first two pairs when used, plus every additional recorded pair.
  punches=Math.min(10,punches);
  const dateW=77,statusW=106,markW=(CW-dateW-statusW)/punches,markSize=punches<=4?12:punches<=6?10:9,ROW=26;
  let page,y;
  function text(s,x,yy,sz=10,f=font,c=navy,width=null,align="left"){
    s=clean(s);if(width!=null){while(sz>7&&f.widthOfTextAtSize(s,sz)>width)sz-=.5;if(f.widthOfTextAtSize(s,sz)>width){while(s.length&&f.widthOfTextAtSize(s+"...",sz)>width)s=s.slice(0,-1);s+="...";}}
    if(align==="center"&&width!=null)x+=(width-f.widthOfTextAtSize(s,sz))/2;
    page.drawText(s,{x,y:yy,size:sz,font:f,color:c});
  }
  function rect(x,y,width,height,color){page.drawRectangle({x,y,width,height,color});}
  function header(){
    page=pdf.addPage([W,H]);rect(0,H-76,W,76,navy);rect(277,H-76,6,76,orange);
    text("Rodrinoxpro",M,H-34,22,bold,white,240);text("RECURSOS HUMANOS",M,H-52,9,font,white,240);
    text("FOLHA DE PONTO",299,H-34,18,bold,white,270);text(dateBR(v.inicio)+" a "+dateBR(v.fim),299,H-52,10,font,white,270);
    text(v.nome,M,H-100,15,bold,navy,CW-(copiaAssinada?155:0));
    if(copiaAssinada)text("CÓPIA SIMPLIFICADA",W-M-150,H-100,10,bold,muted,150);
    let x=M;
    for(const [key,label] of [["regular","No horário"],["diferenca","Horário diferente / conferir"],["falta","Falta"],["folga","Folga / outros"]]){
      const t=theme[key];rect(x,H-127,9,9,rgb(...t.ink));text(label,x+13,H-126,9,font,muted);
      x+=13+font.widthOfTextAtSize(label,9)+15;
    }
    text("Tolerância visual: "+tolerancia+" min/dia (somente cores; sem alterar o cálculo de ponto).",M,H-143,9,font,muted,CW);
    y=H-153;
  }
  function tableHeader(){
    rect(M,y-23,CW,23,navy);text("DATA",M+8,y-15,9,bold,white,dateW-12);
    for(let j=0;j<punches;j++){const label=(j%2?"Saída":"Entrada")+" "+(Math.floor(j/2)+1),short=(j%2?"S":"E")+(Math.floor(j/2)+1);text(punches>6?short:label,M+dateW+j*markW+1,y-15,9,bold,white,markW-2,"center");}
    text("SITUAÇÃO",M+CW-statusW,y-15,9,bold,white,statusW,"center");y-=23;
  }
  header();tableHeader();
  for(const r of rows){
    if(y-ROW<48){header();tableHeader();}
    const t=theme[situacaoFolha(r,v.afastamentos||[],tolerancia)],bg=rgb(...t.bg),ink=rgb(...t.ink);
    rect(M,y-ROW,CW,ROW,bg);rect(M,y-ROW,3,ROW,ink);
    const d=new Date(r.dia+"T12:00:00Z"),weekday=days[d.getUTCDay()]||"";
    text(dateBR(r.dia).slice(0,5)+"  "+weekday,M+8,y-17,10,bold,navy,dateW-13);
    for(let j=0;j<punches;j++){const mark=r.marcacoes?.[j];text(hour(mark)?String(mark).trim().slice(0,5):"—",M+dateW+j*markW+1,y-17,markSize,bold,ink,markW-2,"center");}
    text(t.text,M+CW-statusW+1,y-17,9,bold,ink,statusW-2,"center");
    page.drawLine({start:{x:M,y:y-ROW},end:{x:M+CW,y:y-ROW},thickness:.4,color:line});y-=ROW;
  }
  const signatureHeight=copiaAssinada?86:prova?126:63;
  const needed=signatureHeight+24;
  if(y-needed<34)header();
  y-=12;rect(M,y-signatureHeight,CW,signatureHeight,rgb(.94,.96,.98));
  text(copiaAssinada?"FOLHA JÁ ASSINADA":"CIÊNCIA E ASSINATURA ELETRÔNICA",M+10,y-17,10,bold,navy,CW-20);
  text(copiaAssinada?"Cópia para consulta. A assinatura e o PDF original foram preservados no RH.":"Declaro que tive acesso aos registros de jornada deste período.",M+10,y-33,9,font,muted,CW-20);
  if(copiaAssinada){
    text("Assinatura registrada: "+(prova?.nome||v.nome),M+10,y-49,10,bold,navy,CW-20);
    text("Data: "+(prova?.instante||"—"),M+10,y-62,9,font,muted,CW-20);
    if(codigo)text("Código da assinatura original: "+codigo,M+10,y-76,8,font,muted,CW-20);
  }else if(prova){
    const foto=await pdf.embedJpg(Buffer.from(prova.foto,"base64")),sig=await pdf.embedPng(Buffer.from(prova.assinatura,"base64"));
    page.drawImage(foto,{x:M+10,y:y-93,...foto.scaleToFit(64,53)});page.drawImage(sig,{x:M+86,y:y-93,...sig.scaleToFit(190,53)});
    text(prova.nome,M+292,y-55,10,bold,navy,CW-302);
    text(prova.instante,M+292,y-70,8,font,muted,CW-302);
    text("Código: "+codigo,M+10,y-111,8,font,muted,CW-20);
  }else{text("Aguardando assinatura do colaborador",M+10,y-49,10,bold,rgb(.48,.30,.04),CW-20);}
  // Compact the final page for short periods while keeping every row and the signature visible.
  const delta=Math.max(0,Math.min(H-440,y-signatureHeight-46));
  for(const [i,p] of pdf.getPages().entries()){p.drawText("Rodrinoxpro  |  "+(i+1)+"/"+pdf.getPageCount(),{x:M,y:18+(p===page?delta:0),size:8,font,color:muted});}
  if(delta>0){page.translateContent(0,-delta);page.setSize(W,H-delta);}
  return Buffer.from(await pdf.save());
}

// Preserve signed originals byte-for-byte. Historical employee views are explicitly labeled
// copies of the frozen records, not newly signed documents.
export async function viaFolhaColaborador(registro,tolerancia=TOLERANCIA_VISUAL_PADRAO){
  const via=JSON.parse(registro.via);
  if(!registro.assinado_em)return pdfFolhaColaborador(via,null,null,{tolerancia});
  const prova=JSON.parse(String(registro.provas||"{}"));
  if(prova.modeloFolha===FOLHA_MODELO_VERSAO&&prova.toleranciaVisual===tolerancia&&prova.pdf)return Buffer.from(prova.pdf,"base64");
  return pdfFolhaColaborador(via,{nome:prova.nome||via.nome,instante:prova.instante||String(registro.assinado_em)},registro.evidencia,{copiaAssinada:true,tolerancia});
}
