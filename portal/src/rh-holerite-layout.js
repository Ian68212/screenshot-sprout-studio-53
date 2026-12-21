import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export const HOLERITE_LAYOUT_VERSION = 11;
const moneyPattern = /^(?:R\$\s*)?([\d.]+,\d{2})$/;
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const amount = s => moneyPattern.exec(String(s || "").trim())?.[1] || "";
const cents = s => s ? Math.round(Number(s.replace(/\./g, "").replace(",", "."))*100) : 0;
const brl = v => (v/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const text = row => row?.items.map(x=>x.str).join(" ").replace(/\s+/g," ").trim() || "";
const ntext = row => norm(text(row));
const labelValue = (str, label, next) => new RegExp(label+"\\s*:?\\s*(.+?)"+(next?"(?=\\s+"+next+"\\s*:|$)":"$"),"i").exec(str)?.[1]?.trim() || "";

function visualRows(items) {
  const rows = [];
  for (const item of items.filter(x=>typeof x.str==="string"&&x.str.trim()&&x.transform).map(x=>({str:x.str.trim(),x:x.transform[4],y:x.transform[5],right:x.transform[4]+x.width})).sort((a,b)=>b.y-a.y||a.x-b.x)) {
    const row=rows.at(-1);
    if(row&&Math.abs(row.y-item.y)<=2.2) row.items.push(item);
    else rows.push({y:item.y,items:[item]});
  }
  for(const row of rows)row.items.sort((a,b)=>a.x-b.x);
  return rows;
}
function parseReceipt(rows) {
  const index = rows.findIndex(r=>/CODIGOS?\s+DESCRICOES?/.test(ntext(r))&&/PROVENTOS/.test(ntext(r))&&/DESCONTOS/.test(ntext(r)));
  if (index<0) return null;
  const headers=rows[index].items;
  const heading = re => headers.find(x=>re.test(norm(x.str)));
  let code=heading(/^CODIGOS?$/),desc=heading(/^DESCRICOES?$/);
  const combined=heading(/^CODIGOS?\s+DESCRICOES?$/);
  if(combined&&!code&&!desc){const split=combined.x+(combined.right-combined.x)*0.42;code={...combined,right:split};desc={...combined,x:split};}
  const ref=heading(/^REFERENCIAS?$/),pro=heading(/^PROVENTOS$/),des=heading(/^DESCONTOS$/);
  if(!code||!desc||!ref||!pro||!des)return null;
  const above=rows.slice(0,index),below=rows.slice(index+1);
  const titleRow=above.find(r=>/RECIBO DE PAGAMENTO/.test(ntext(r)));
  const titleItems=titleRow?.items.filter(x=>!/RECIBO DE PAGAMENTO/.test(norm(x.str)))||[];
  const companyCode=titleItems.find(x=>/^\d+$/.test(x.str))?.str||"";
  const companyName=titleItems.filter(x=>!/^\d+$/.test(x.str)).map(x=>x.str).join(" ");
  const addressRow=above.find(r=>/\bCEP\b/.test(ntext(r)));
  const companyAddress=text(addressRow);
  const taxRow=above.find(r=>/CNPJ/.test(ntext(r)));
  const cnpj=/CNPJ\s*:\s*([\d./-]+)/i.exec(text(taxRow))?.[1]||"";
  const employeeHeader=above.findIndex(r=>/CODIGO\s+NOME DO COLABORADOR/.test(ntext(r)));
  const employeeRow=employeeHeader>=0?above[employeeHeader+1]:null;
  const employeeLine=text(employeeRow);
  const matricula=/^([0-9]{4,8})\b/.exec(employeeLine)?.[1]||"";
  const colaborador=employeeLine.replace(/^\d{4,8}\s+/,"").replace(/\s+Admiss[aã]o\s*:.*$/i,"").trim();
  const admissao=/Admiss[aã]o\s*:\s*(\d{2}\/\d{2}\/\d{4})/i.exec(text(employeeRow))?.[1]||"";
  const personal=above.find(r=>/CBO\s*:/.test(ntext(r))&&/CPF\s*:/.test(ntext(r)));
  const p=text(personal);
  const cbo=labelValue(p,"CBO","Funç[aã]o"),funcao=labelValue(p,"Funç[aã]o","CPF"),cpf=labelValue(p,"CPF","PIS"),pis=labelValue(p,"PIS","CTPS"),ctps=labelValue(p,"CTPS","S[eé]rie"),serieCtps=labelValue(p,"S[eé]rie");
  const rubricas=[];
  let totalProventos="",totalDescontos="",liquido="",salarioBase="",baseInss="",baseFgts="",valorFgts="",baseIrrf="";
  const footerStart=below.findIndex(r=>/\bTOTAIS\b|SALARIO LIQUIDO|CONTINUA NA PROXIMA PAGINA/.test(ntext(r)));
  const body=footerStart<0?below:below.slice(0,footerStart);
  const leftRef=(desc.x+desc.right+ref.x)/2; // classify descriptions by left edge; amounts by the right edge.
  const byCol=cells=>{
    const values=["","",""];
    for(const c of cells){
      const target=[ref,pro,des].map(h=>Math.abs(c.right-h.right));
      const k=target.indexOf(Math.min(...target));
      values[k]=[values[k],c.str].filter(Boolean).join(" ");
    }
    return values;
  };
  for(const row of body){
    const cd=row.items.find(x=>x.x<desc.x&&/^\d{1,8}(?:$|\s)/.test(x.str));
    if(!cd)continue;
    const codeText=/^\d{1,8}/.exec(cd.str)[0],inlineDesc=cd.str.slice(codeText.length).trim();
    const detail=row.items.filter(x=>x!==cd&&x.x>=desc.x-2&&x.x<leftRef);
    const numeric=row.items.filter(x=>x!==cd&&x.x>=leftRef);
    const [referencia,prov,ded]=byCol(numeric);
    const descricao=[inlineDesc,...detail.map(x=>x.str)].filter(Boolean).join(" ");
    if(descricao)rubricas.push({codigo:codeText,descricao,referencia,provento:amount(prov),desconto:amount(ded)});
  }
  const footer=footerStart<0?[]:below.slice(footerStart);
  const totals=footer.find(r=>/\bTOTAIS\b/.test(ntext(r)));
  if(totals){
    const slots=byCol(totals.items.filter(x=>amount(x.str)));
    totalProventos=amount(slots[1]);totalDescontos=amount(slots[2]);
  }
  const netrow=footer.find(r=>/SALARIO LIQUIDO/.test(ntext(r)));
  if(netrow)liquido=amount(netrow.items.filter(x=>amount(x.str)).at(-1)?.str);
  const baseIdx=footer.findIndex(r=>/SALARIO BASE/.test(ntext(r))&&/BASE INSS/.test(ntext(r)));
  if(baseIdx>=0){
    const baseLabels=footer[baseIdx].items,baseValues=footer[baseIdx+1]?.items.filter(x=>amount(x.str))||[];
    const get=regex=>{
      const h=baseLabels.find(x=>regex.test(norm(x.str)));if(!h)return "";
      const nearest=baseValues.slice().sort((a,b)=>Math.abs((a.x+a.right-h.x-h.right)/2)-Math.abs((b.x+b.right-h.x-h.right)/2))[0];
      return nearest&&Math.abs((nearest.x+nearest.right-h.x-h.right)/2)<45?amount(nearest.str):"";
    };
    salarioBase=get(/SALARIO BASE/);baseInss=get(/BASE INSS/);baseFgts=get(/BASE FGTS/);valorFgts=get(/VALOR FGTS/);baseIrrf=get(/BASE IRRF/);
  }
  return {empresa:companyName,codigoEmpresa:companyCode,cnpj,endereco:companyAddress,matricula,colaborador,admissao,cbo,funcao,cpf,pis,ctps,serieCtps,salarioBase,baseInss,baseFgts,valorFgts,baseIrrf,liquido,totalProventos,totalDescontos,rubricas};
}

export async function readHoleriteOriginal(originalPdf) {
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf=await getDocument({data:new Uint8Array(originalPdf),useSystemFonts:true,isEvalSupported:false}).promise;
  const receipts=[];
  try {
    for(let p=1;p<=pdf.numPages;p++){
      const content=await (await pdf.getPage(p)).getTextContent({includeMarkedContent:false});
      const rows=visualRows(content.items);
      // The accounting PDF prints two identical receipts per sheet. Parse the first only.
      const starts=rows.map((r,i)=>/RECIBO DE PAGAMENTO DE SALARIO/.test(ntext(r))?i:-1).filter(i=>i>=0);
      const section=starts.length>1?rows.slice(0,starts[1]):rows;
      const data=parseReceipt(section);
      if(data)receipts.push(data);
    }
  } finally {await pdf.destroy();}
  if(!receipts.length)return null;
  const unique=receipts.filter((r,i)=>receipts.findIndex(x=>JSON.stringify(x)===JSON.stringify(r))===i);
  const first=unique[0],last=unique.at(-1);
  if(unique.some(r=>r.matricula&&first.matricula&&r.matricula!==first.matricula))return null;
  const result={...first,...Object.fromEntries(Object.entries(last).filter(([k,v])=>k!=="rubricas"&&v)),rubricas:unique.flatMap(r=>r.rubricas)};
  return result;
}

function verified(d, expected) {
  if(!d||!d.rubricas.length||!d.liquido||!d.totalProventos||!d.totalDescontos)return false;
  if(d.rubricas.some(r=>!r.provento&&!r.desconto))return false;
  const p=d.rubricas.reduce((n,r)=>n+cents(r.provento),0),s=d.rubricas.reduce((n,r)=>n+cents(r.desconto),0);
  return p===cents(d.totalProventos)&&s===cents(d.totalDescontos)&&p-s===cents(d.liquido)&&(!expected||cents(d.liquido)===Number(expected));
}

const W=900,MAX_H=760, M=30, CW=W-2*M;
const cols=[30,100,490,620,745,870],headers=["Cód.","Descrição","Referência","Proventos (R$)","Descontos (R$)"];
const navy=rgb(.025,.13,.23), blue=rgb(.02,.32,.55), pale=rgb(.95,.97,.985), line=rgb(.82,.87,.91), white=rgb(1,1,1), orange=rgb(1,.39,.02), gray=rgb(.28,.35,.42);
const titles={mensal:"Folha mensal",decimo_terceiro:"13º salário",ferias:"Férias",adiantamento:"Adiantamento salarial",rescisao:"Rescisão",outros:"Outros"};
const signatureY=20,signatureH=47;
const money=v=>v?"R$ "+v:"—";
function writer(page,font,bold){
  const chars=new Set(font.getCharacterSet());
  const clean=s=>Array.from(String(s??""),c=>chars.has(c.codePointAt(0))?c:(c.normalize("NFD").replace(/[\u0300-\u036f]/g,"")||"")).filter(c=>chars.has(c.codePointAt(0))).join("");
  const rect=(x,y,w,h,fill=white,border=line)=>page.drawRectangle({x,y,width:w,height:h,color:fill,borderColor:border,borderWidth:.75});
  const width=(s,size,f=font)=>f.widthOfTextAtSize(clean(s),size);
  function wrap(s,w,size,f){
    const words=clean(s).split(/\s+/).filter(Boolean), result=[];let l="";
    for(const word of words){
      if(width(word,size,f)>w){if(l){result.push(l);l="";}let part="";for(const c of word){if(part&&width(part+c,size,f)>w){result.push(part);part="";}part+=c;}l=part;continue;}
      const next=l?l+" "+word:word;
      if(l&&width(next,size,f)>w){result.push(l);l=word;}else l=next;
    }
    if(l)result.push(l);return result;
  }
  const draw=(s,x,y,size=10,f=font,color=navy)=>page.drawText(clean(s),{x,y,size,font:f,color});
  // Fit every label/value to its actual rectangle, never to a character count.
  function fit(s,x,top,w,h,size=10,f=font,color=navy,align="left") {
    let lines=wrap(s,w,size,f);
    while(lines.length*size*1.18>h&&size>4){size-=.25;lines=wrap(s,w,size,f);}
    if(lines.length*size*1.18>h)throw Error("Texto excede a área do holerite");
    lines.forEach((str,i)=>draw(str,align==="right"?x+w-width(str,size,f):x,top-size-i*size*1.18,size,f,color));
  }
  const label=(s,x,top,w)=>fit(s,x,top,w,12,8,bold,gray);
  const field=(labelText,value,x,top,w,h=34)=>{label(labelText,x,top,w);fit(value||"—",x,top-13,w,h-13,10,bold);};
  return {rect,draw,fit,label,field,wrap,width};
}

export async function renderHolerite({originalPdf,nome,competencia,liquido,tipo="mensal",logo}) {
  let dados=null;try{dados=await readHoleriteOriginal(originalPdf);}catch{}
  const ok=verified(dados,liquido);
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setSubject(ok ? "Rodrinox Pro | Holerite conferido" : "Rodrinox Pro | Holerite aguardando conferência");
  const page=pdf.addPage([W,MAX_H]),w=writer(page,font,bold);
  const rowHeight=(writer,r)=>Math.max(21,...[r.codigo,r.descricao,r.referencia,r.provento,r.desconto].map((v,i)=>writer.wrap(v,cols[i+1]-cols[i]-16,10,font).length*12+7));
  const H=ok?Math.min(MAX_H,Math.max(590,483+dados.rubricas.reduce((n,r)=>n+rowHeight(w,r),0))):MAX_H;
  page.setSize(W,H);
  let logoImage=null;
  if(logo?.length){try{logoImage=await pdf.embedPng(logo);}catch{}}
  const month=String(competencia).split("-").reverse().join("/");
  function header(pg,wr,height,continued=false){
    wr.rect(0,height-84,W,84,navy,navy);wr.rect(485,height-84,14,84,orange,orange);
    if(logoImage){const scale=Math.min(310/logoImage.width,62/logoImage.height),h=logoImage.height*scale;pg.drawImage(logoImage,{x:M,y:height-42-h/2,width:logoImage.width*scale,height:h});}
    else wr.fit("Rodrinoxpro",M,height-20,430,55,28,bold,white);
    wr.fit("HOLERITE",520,height-13,340,36,30,bold,white);
    wr.fit(continued?"Continuação":(titles[tipo]||titles.mensal),521,height-49,210,23,13,bold,white);
    wr.fit("Competência",746,height-45,124,13,9,font,rgb(.76,.85,.92),"right");
    wr.fit(month,746,height-59,124,18,14,bold,white,"right");
  }
  header(page,w,H);
  const signature=()=>{w.rect(M,signatureY,CW,signatureH,pale,line);w.fit("CIÊNCIA E ASSINATURA ELETRÔNICA",M+12,signatureY+signatureH-8,440,14,10,bold);w.fit("Declaro que tive acesso ao demonstrativo desta competência.",M+12,signatureY+24,480,17,8,font,gray);w.fit("Aguardando assinatura do colaborador",551,signatureY+25,307,17,9,bold,orange);};
  if(!ok){
    w.rect(M,460,CW,135,pale,line);
    w.fit("Holerite em conferência",M+18,574,CW-36,32,20,bold);
    w.fit("Colaborador: "+nome,M+18,538,CW-36,32,13,bold);
    w.fit("Os dados não puderam ser conferidos automaticamente. Solicite a revisão à Central de RH.",M+18,506,CW-36,35,12,font);
    return Buffer.from(await pdf.save());
  }
  const top=H-100,bottom=top-131;
  w.rect(M,bottom,315,top-bottom,white,line);w.rect(355,bottom,515,top-bottom,white,line);
  w.rect(M,top-24,315,24,pale,line);w.rect(355,top-24,515,24,pale,line);
  w.fit("Dados da Empresa",M+11,top-5,293,19,12,bold,blue);w.fit("Dados do Colaborador",366,top-5,493,19,12,bold,blue);
  w.field("Razão social",dados.empresa,M+11,top-31,293,35);
  w.field("CNPJ / Código", [dados.cnpj,dados.codigoEmpresa].filter(Boolean).join(" · "),M+11,top-66,293,30);
  w.field("Endereço",dados.endereco,M+11,top-96,293,32);
  w.field("Nome",dados.colaborador||nome,366,top-31,306,33);
  w.field("Matrícula",dados.matricula,685,top-31,82,33);w.field("Admissão",dados.admissao,778,top-31,81,33);
  w.field("Cargo / Função",dados.funcao,366,top-66,305,33);
  w.field("CPF",dados.cpf,685,top-66,174,33);
  w.field("CBO",dados.cbo,366,top-101,82,30);w.field("PIS",dados.pis,459,top-101,140,30);
  w.field("CTPS",dados.ctps,610,top-101,125,30);w.field("Série",dados.serieCtps,746,top-101,113,30);
  function tableHead(pageWriter,top){pageWriter.rect(M,top-26,CW,26,blue,blue);headers.forEach((s,i)=>pageWriter.fit(s,cols[i]+8,top-6,cols[i+1]-cols[i]-16,17,10,bold,white));return top-26;}
  function tableRows(pageWriter,rows,top,minY){
    let y=tableHead(pageWriter,top),count=0;
    for(const r of rows){
      const vals=[r.codigo,r.descricao,r.referencia,r.provento,r.desconto];
      const h=rowHeight(pageWriter,r);
      if(y-h<minY)break;
      const bg=count%2?pale:white;
      vals.forEach((v,i)=>{pageWriter.rect(cols[i],y-h,cols[i+1]-cols[i],h,bg,line);pageWriter.fit(v,cols[i]+8,y-4,cols[i+1]-cols[i]-16,h-5,10,font,navy,i>=2?"right":"left");});
      y-=h;count++;
    }
    return {count,y};
  }
  const firstRows=tableRows(w,dados.rubricas,bottom-12,210);
  w.rect(M,firstRows.y-25,CW,25,pale,line);
  w.fit(firstRows.count<dados.rubricas.length?"Totais do recibo (todas as páginas)":"Totais do recibo",M+9,firstRows.y-6,580,19,11,bold);
  w.fit(money(dados.totalProventos),628,firstRows.y-6,109,20,11,bold,navy,"right");
  w.fit(money(dados.totalDescontos),753,firstRows.y-6,109,20,11,bold,navy,"right");
  const summaryY=126;
  const summary=[["Salário-base",money(dados.salarioBase)],["Total de proventos",money(dados.totalProventos)],["Total de descontos",money(dados.totalDescontos)],["Salário líquido",money(dados.liquido)]];
  summary.forEach(([label,value],i)=>{const x=M+i*210;w.rect(x,summaryY,210,50,i===3?navy:pale,line);w.fit(label,x+10,summaryY+42,190,17,10,bold,i===3?white:gray);w.fit(value,x+10,summaryY+25,190,22,16,bold,i===3?white:navy);});
  w.rect(M,78,CW,40,white,line);w.rect(M,78,160,40,navy,navy);w.fit("Bases de Cálculo",M+10,105,140,20,11,bold,white);
  [["Base INSS",dados.baseInss],["Base FGTS",dados.baseFgts],["Valor FGTS",dados.valorFgts],["Base IRRF",dados.baseIrrf]].forEach(([l,v],i)=>w.field(l,money(v),200+i*170,111,157,31));
  signature();
  let offset=firstRows.count;
  while(offset<dados.rubricas.length){
    const remaining=dados.rubricas.slice(offset);
    const height=Math.min(MAX_H,Math.max(330,210+remaining.reduce((n,r)=>n+rowHeight(w,r),0)));
    const pg=pdf.addPage([W,height]),cw=writer(pg,font,bold);
    header(pg,cw,height,true);
    cw.fit(dados.colaborador||nome,M,height-98,CW,22,12,bold,navy);
    const next=tableRows(cw,remaining,height-125,55);if(!next.count)throw Error("Rubrica excede a área disponível");
    offset+=next.count;
  }
  return Buffer.from(await pdf.save());
}

export async function stampHolerite(base, nome, instante, evidencia) {
  const pdf=await PDFDocument.load(base),page=pdf.getPage(0);
  const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold),w=writer(page,font,bold),green=rgb(.03,.48,.28);
  w.rect(M,signatureY,CW,signatureH,rgb(.93,.97,.95),green);
  w.fit("CIÊNCIA E ASSINATURA ELETRÔNICA",M+12,signatureY+signatureH-8,400,15,10,bold,navy);
  w.fit("Assinado eletronicamente por "+nome,M+12,signatureY+25,475,21,9,bold,green);
  w.fit("Data: "+instante.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" | Evidência: "+evidencia.slice(0,20),530,signatureY+26,325,22,8,font,navy);
  return Buffer.from(await pdf.save());
}

// New PDFs carry a subject; legacy signed PDFs must never pass if they contain original pages.
export async function holeriteModeloConferido(buffer){
  if(!buffer?.length)return false;
  try{
    const pdf=await PDFDocument.load(buffer,{updateMetadata:false});
    const subject=pdf.getSubject();
    if(subject==="Rodrinox Pro | Holerite conferido")return true;
    if(subject==="Rodrinox Pro | Holerite aguardando conferência")return false;
    const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc=await getDocument({data:new Uint8Array(buffer),useSystemFonts:true,isEvalSupported:false}).promise;
    try{
      for(let i=1;i<=doc.numPages;i++){
        const content=await (await doc.getPage(i)).getTextContent();
        const t=norm(content.items.map(x=>x.str||"").join(" ")).replace(/\s+/g," ");
        if(/DOCUMENTO ORIGINAL DE PAGAMENTO|PAGINAS SEGUINTES PRESERVAM|RECIBO DE PAGAMENTO DE SALARIO/.test(t))return false;
        if(i===1&&!["DADOS DA EMPRESA","DADOS DO COLABORADOR","SALARIO LIQUIDO","CIENCIA E ASSINATURA ELETRONICA"].every(x=>t.includes(x)))return false;
        if(i>1&&!/HOLERITE|CONTRA-CHEQUE/.test(t))return false;
      }
      return doc.numPages>0;
    }finally{await doc.destroy();}
  }catch{return false;}
}
