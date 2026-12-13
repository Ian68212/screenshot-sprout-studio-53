import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { lerDanfe, barcode128 } from "./nfe-danfe.js";

const ns="http://www.portalfiscal.inf.br/nfe";
const one=(n,t)=>Array.from(n?.childNodes||[]).find(x=>x.nodeType===1&&x.localName===t&&x.namespaceURI===ns);
const many=(n,t)=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1&&x.localName===t&&x.namespaceURI===ns);
const val=(n,t)=>one(n,t)?.textContent??"";
const at=(n,...p)=>p.reduce((a,k)=>one(a,k),n);
const money=x=>x===""?"":Number(x).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const date=x=>x?x.slice(0,10).split("-").reverse().join("/"):"";
const clock=x=>x?.includes("T")?x.slice(11,19):"";
const clean=x=>String(x??"").replace(/[^\x20-\x7e\u00a0-\u00ff\u20ac\u2013\u2014\u2022]/g," ").replace(/\s+/g," ").trim();
const fmtDoc=x=>/^\d{14}$/.test(x)?x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,"$1.$2.$3/$4-$5"):x;
const widths=(all,parts)=>parts.map(n=>all*n/parts.reduce((a,b)=>a+b,0));
function words(text,font,size,max){
 const list=[],parts=clean(text).split(/\s+/);let line="";
 for(let word of parts){
  if(!word)continue;
  while(font.widthOfTextAtSize(word,size)>max&&word.length>1){
   let i=1;while(i<word.length&&font.widthOfTextAtSize(word.slice(0,i+1),size)<max)i++;
   if(line){list.push(line);line="";}
   list.push(word.slice(0,i));word=word.slice(i);
  }
  const next=line?line+" "+word:word;
  if(line&&font.widthOfTextAtSize(next,size)>max){list.push(line);line=word;}else line=next;
 }
 if(line)list.push(line);return list.length?list:[""];
}
export async function danfePadrao(source,company,{informacoes={},primeira=0,demais=0,canhoto=true,cancelada=false}={}){
 const d=lerDanfe(source,company);
 const pdf=await PDFDocument.create(),regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=612,H=792,M=13,C=W-2*M,K=rgb(0,0,0);
 let logo;
 if(informacoes?.logo?.base64){
  try{const image=Buffer.from(informacoes.logo.base64,"base64");logo=informacoes.logo.mime==="image/png"?await pdf.embedPng(image):await pdf.embedJpg(image);}
  catch{logo=null;}
 }
 if(!logo){
  // Logotipo oficial já distribuído com o portal, usado enquanto o
  // administrador não enviar a imagem de apresentação personalizada.
  for(const candidate of [
   path.resolve(process.cwd(),"portal/public/assets/rodrinox-logo-oficial.png"),
   path.resolve(process.cwd(),"public/colaborador/assets/rodrinox-logo-oficial.png"),
   path.resolve(process.cwd(),".output/public/colaborador/assets/rodrinox-logo-oficial.png"),
   path.resolve(process.cwd(),"public/assets/rodrinox-logo-oficial.png")
  ]){try{logo=await pdf.embedPng(await readFile(candidate));break;}catch{/* sem logo local; não inventar marca */}}
 }
 let page,y=13,printed=0,pageIndex=0;
 const txt=(s,x,t,size=7.3,font=regular)=>{const value=clean(s);if(value)page.drawText(value,{x,y:H-t-size,font,size,color:K});};
 const border=(x,t,w,h,width=.65)=>page.drawRectangle({x,y:H-t-h,width:w,height:h,borderColor:K,borderWidth:width});
 const line=(x,t,x2,t2,width=.65)=>page.drawLine({start:{x,y:H-t},end:{x:x2,y:H-t2},thickness:width,color:K});
 const clipped=(s,x,t,w,size=7.2,font=bold,maxRows=1,step=8.5)=>{words(s,font,size,w-5).slice(0,maxRows).forEach((v,i)=>txt(v,x+3,t+1+i*step,size,font));};
 const cell=(label,value,x,t,w,h=23,opts={})=>{
  border(x,t,w,h);txt(label,x+2,t+1,5.8);
  const rows=opts.rows||Math.max(1,Math.floor((h-11)/8.5));
  clipped(value,x,t+10,w,opts.size||7,bold,rows,8);
 };
 const grid=(top,fields,h=24)=>{
  const w=widths(C,fields.map(f=>f[2]));let x=M;
  for(let i=0;i<fields.length;i++){cell(fields[i][0],fields[i][1],x,top,w[i],h);x+=w[i];}
  return top+h;
 };
 const title=(name)=>{txt(name,M,y,8.2,bold);y+=12;};
 const partDate=v=>date(v);
 const pageStart=({first=false}={})=>{
  page=pdf.addPage([W,H]);pageIndex++;y=M;
  if(!first){txt("DANFE - CONTINUAÇÃO  •  NF-e "+val(d.ide,"nNF")+" / Série "+val(d.ide,"serie"),M,12,9,bold);txt("CHAVE DE ACESSO: "+d.key,M,28,6.5);line(M,44,W-M,44);y=53;}
  if(first){
   if(canhoto){
    const rowh=46,boxw=92;
    border(M,y,C-boxw-2,rowh);border(W-M-boxw,y,boxw,rowh);
    txt("RECEBEMOS DE "+val(d.emit,"xNome")+" OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO",M+3,y+3,6.1,bold);
    line(M,y+22,M+C-boxw-2,y+22);
    line(M+180,y+22,M+180,y+rowh);
    txt("Data de recebimento",M+3,y+25,6);txt("Identificação e assinatura do recebedor",M+184,y+25,6);
    txt("NF-e",W-M-boxw+34,y+6,8,bold);
    txt("Nº "+val(d.ide,"nNF").padStart(6,"0"),W-M-boxw+14,y+21,9,bold);
    txt("Série "+val(d.ide,"serie"),W-M-boxw+30,y+34,7,bold);
    y+=rowh+10;line(M,y,W-M,y,.4);y+=9;
   }
   const headH=105,lc=255,mc=87,rc=C-lc-mc;
   border(M,y,lc,headH);border(M+lc,y,mc,headH);border(M+lc+mc,y,rc,headH);
   if(logo){
    const side=78,ratio=logo.width/logo.height;
    const h=Math.min(70,side/ratio),w=h*ratio;
    page.drawImage(logo,{x:M+6+(side-w)/2,y:H-y-12-h,width:w,height:h});
   }
   const lx=M+(logo?87:9);const lw=lc-(logo?95:16);
   clipped(informacoes?.nomeExibicao||val(d.emit,"xFant")||val(d.emit,"xNome"),lx,y+9,lw,8.7,bold,2,10);
   const e=one(d.emit,"enderEmit");
   const addr=[val(e,"xLgr"),val(e,"nro"),val(e,"xCpl"),val(e,"xBairro"),val(e,"xMun")+" - "+val(e,"UF"),val(e,"CEP")].filter(Boolean).join(", ");
   words(addr,regular,6.6,lw-6).slice(0,4).forEach((v,i)=>txt(v,lx+2,y+29+i*8.3,6.6));
   const contacts=[informacoes?.telefone,informacoes?.email,informacoes?.site].filter(Boolean).join(" • ");
   words(contacts,regular,6.4,lw-6).slice(0,2).forEach((v,i)=>txt(v,lx+2,y+70+i*8,6.4));
   txt("DANFE",M+lc+10,y+9,12,bold);
   ["Documento Auxiliar","da Nota Fiscal","Eletrônica"].forEach((v,i)=>txt(v,M+lc+6,y+29+i*8,6.5));
   txt("0 - Entrada",M+lc+7,y+57,6.4);txt("1 - Saída",M+lc+7,y+67,6.4);
   txt("Nº "+val(d.ide,"nNF").padStart(6,"0"),M+lc+5,y+79,7.3,bold);
   txt("Série "+val(d.ide,"serie")+"  Folha 1/1",M+lc+5,y+90,6);
   const bx=M+lc+mc+3,barcode=barcode128(d.key);
   const units=[...barcode].reduce((a,n)=>a+Number(n),0)+20,scale=(rc-8)/units;let pos=bx+10*scale;
   [...barcode].forEach((n,i)=>{const width=Number(n)*scale;if(i%2===0)page.drawRectangle({x:pos,y:H-y-43,width,height:33,color:K});pos+=width;});
   txt("Controle do Fisco",bx+2,y+2,5.8);
   txt("Chave de acesso",bx+2,y+49,6.2);
   clipped(d.key.match(/.{1,4}/g).join(" "),bx,y+61,rc-5,5.8,regular,2,7);
   words("Consulta de autenticidade em www.nfe.fazenda.gov.br/portal ou na SEFAZ autorizadora",regular,5.9,rc-7).slice(0,3).forEach((v,i)=>txt(v,bx+2,y+79+i*7,5.9));
   y+=headH+3;
   y=grid(y,[["Natureza da operação",val(d.ide,"natOp"),.37],["Protocolo de autorização de uso",val(d.prot,"nProt")+"  "+val(d.prot,"dhRecbto"),.63]],24);
   y=grid(y,[["Inscrição Estadual",val(d.emit,"IE"),.23],["IE Substituto Tributário",val(d.emit,"IEST"),.23],["CNPJ / CPF",fmtDoc(val(d.emit,"CNPJ")),.26],["Código do Regime Tributário",val(d.emit,"CRT"),.28]],24);
  }
 };
 pageStart({first:true});
 const dst=d.dest,ea=one(dst,"enderDest");y+=4;title("Destinatário/Remetente");
 y=grid(y,[["Nome / Razão Social",val(dst,"xNome"),.59],["CNPJ / CPF",fmtDoc(val(dst,"CNPJ")||val(dst,"CPF")),.24],["Data de emissão",partDate(val(d.ide,"dhEmi")),.17]],27);
 y=grid(y,[["Endereço",[val(ea,"xLgr"),val(ea,"nro"),val(ea,"xCpl")].filter(Boolean).join(", "),.43],["Bairro / Distrito",val(ea,"xBairro"),.24],["CEP",val(ea,"CEP"),.16],["Data de entrada / saída",partDate(val(d.ide,"dhSaiEnt")),.17]],26);
 y=grid(y,[["Município",val(ea,"xMun"),.30],["Fone / Fax",val(ea,"fone"),.14],["UF",val(ea,"UF"),.07],["Inscrição Estadual",val(dst,"IE"),.30],["Hora de saída",clock(val(d.ide,"dhSaiEnt")),.19]],25);
 const dups=many(one(d.inf,"cobr"),"dup");y+=4;title("Fatura / Duplicatas");
 if(dups.length){
  for(let i=0;i<dups.length;i+=3){
   const group=dups.slice(i,i+3).flatMap(dup=>[["Fatura/Duplicata",val(dup,"nDup"),.12],["Vencimento",date(val(dup,"dVenc")),.13],["Valor",money(val(dup,"vDup")),.085]]);
   while(group.length<9)group.push(["","",i%3===0?.12:.11]);
   y=grid(y,group,22);
  }
 }else y=grid(y,[["Fatura / Duplicata","",.32],["Vencimento","",.33],["Valor","",.35]],20);
 const tax=one(d.total,"ICMSTot"),ibs=one(d.total,"IBSCBSTot"),g=one(ibs,"gIBS");
 y+=4;title("Total dos produtos e total da nota");
 y=grid(y,[["Valor total dos produtos",money(val(tax,"vProd")),.22],["Valor do frete",money(val(tax,"vFrete")),.13],["Valor do seguro",money(val(tax,"vSeg")),.13],["Desconto",money(val(tax,"vDesc")),.13],["Outras despesas acessórias",money(val(tax,"vOutro")),.19],["Valor total da nota",money(val(tax,"vNF")),.20]],25);
 y+=3;title("Total do ICMS/IPI");
 y=grid(y,[["Base de cálculo do ICMS",money(val(tax,"vBC")),.19],["Valor do ICMS",money(val(tax,"vICMS")),.14],["Base de cálculo do ICMS ST",money(val(tax,"vBCST")),.19],["Valor do ICMS ST",money(val(tax,"vST")),.14],["Valor do IPI",money(val(tax,"vIPI")),.12],["Valor do FCP",money(val(tax,"vFCP")),.11],["Valor do FCP retido por ST",money(val(tax,"vFCPSTRet")),.11]],24);
 if(ibs||one(d.total,"ISTot")){
  y+=3;title("Total do IBS/CBS/IS");
  y=grid(y,[["Valor da CBS",money(val(one(ibs,"gCBS"),"vCBS")),.25],["Valor do IBS UF",money(val(one(g,"gIBSUF"),"vIBSUF")),.25],["Valor do IBS Município",money(val(one(g,"gIBSMun"),"vIBSMun")),.25],["Valor do IS",money(val(one(d.total,"ISTot"),"vIS")),.25]],24);
 }
 const tr=one(d.inf,"transp"),carrier=one(tr,"transporta"),vol=one(tr,"vol"),vehicle=one(tr,"veicTransp");
 y+=3;title("Transportador/Volumes transportados");
 y=grid(y,[["Nome",val(carrier,"xNome"),.30],["Frete por conta",val(tr,"modFrete"),.19],["Código ANTT",val(vehicle,"RNTC"),.13],["Placa do veículo",val(vehicle,"placa"),.13],["UF",val(vehicle,"UF"),.07],["CNPJ/CPF",fmtDoc(val(carrier,"CNPJ")||val(carrier,"CPF")),.18]],24);
 y=grid(y,[["Endereço",val(carrier,"xEnder"),.41],["Município",val(carrier,"xMun"),.29],["UF",val(carrier,"UF"),.08],["Inscrição Estadual",val(carrier,"IE"),.22]],21);
 y=grid(y,[["Quantidade",val(vol,"qVol")||"0",.17],["Espécie",val(vol,"esp"),.17],["Marca",val(vol,"marca"),.17],["Numeração",val(vol,"nVol"),.17],["Peso bruto",val(vol,"pesoB")||"0,000",.16],["Peso líquido",val(vol,"pesoL")||"0,000",.16]],23);
 const itemHeaders=[["Descrição do produto/serviço",.42],["CST/CFOP",.10],["Qtd/UN",.085],["Vlr unit",.075],["Vlr total",.075],["Bases de cálculo",.09],["Alíquotas",.08],["Valor dos tributos",.075]];
 function itemTitle(){y+=3;title("Dados dos produtos / serviços");let x=M;for(const [t,n] of itemHeaders){const w=C*n;border(x,y,w,17);clipped(t,x,y+5,w,5.6,bold,1);x+=w;}y+=17;}
 itemTitle();
 const makeItem=(det)=>{
  const p=one(det,"prod"),ic=Array.from(one(one(det,"imposto"),"ICMS")?.childNodes||[]).find(n=>n.nodeType===1),im=one(det,"imposto"),r=one(im,"IBSCBS"),rg=one(r,"gIBSCBS"),uf=one(rg,"gIBSUF"),mun=one(rg,"gIBSMun"),cbs=one(rg,"gCBS");
  const name=val(p,"xProd")+"\n"+["[Cód "+val(p,"cProd")+"]","[NCM "+val(p,"NCM")+"]",val(r,"cClassTrib")&&"[cClassTrib "+val(r,"cClassTrib")+"]"].filter(Boolean).join(" ");
  return [
   [name,.42],["CST "+(val(ic,"CST")||val(ic,"CSOSN"))+"\nCFOP "+val(p,"CFOP"),.10],
   [val(p,"qCom")+"\n"+val(p,"uCom"),.085],
   [money(val(p,"vUnCom")),.075],[money(val(p,"vProd")),.075],
   ["ICMS "+money(val(ic,"vBC"))+"\nIBS/CBS "+money(val(rg,"vBC")),.09],
   ["ICMS "+val(ic,"pICMS")+"%\nCBS "+val(cbs,"pCBS")+"%\nIBS UF "+val(uf,"pIBSUF")+"%",.08],
   ["ICMS "+money(val(ic,"vICMS"))+"\nCBS "+money(val(cbs,"vCBS"))+"\nIBS UF "+money(val(uf,"vIBSUF")),.075]
  ];
 };
 const drawItem=det=>{
  const data=makeItem(det);let h=40;
  for(const [s,f] of data){let count=0;for(const sub of s.split("\n"))count+=words(sub,regular,5.7,C*f-5).length;h=Math.max(h,8+count*7);}
  if(y+h>H-90||((pageIndex===1?primeira:demais)>0&&printed>=(pageIndex===1?primeira:demais))){pageStart();itemTitle();printed=0;}
  let x=M;for(const [s,f] of data){const w=C*f;border(x,y,w,h);let t=y+4;for(const sub of s.split("\n"))for(const textValue of words(sub,regular,5.7,w-5)){txt(textValue,x+2,t,5.7);t+=7;}x+=w;}
  y+=h;printed++;
 };
 for(const det of d.items)drawItem(det);
 if(y>H-112){pageStart();}
 y+=7;title("Dados adicionais");
 const a=one(d.inf,"infAdic"),left=val(a,"infCpl"),right=val(a,"infAdFisco");
 const note=informacoes?.rodape?.trim()?"\nContato institucional: "+informacoes.rodape.trim():"";
 const h=Math.max(58,Math.min(120,18+Math.ceil((left.length+note.length)/100)*8));
 border(M,y,C*.53,h);border(M+C*.53,y,C*.47,h);
 txt("Observações",M+3,y+2,6.2);
 const lines=words(left+note,regular,6.5,C*.53-8);lines.slice(0,Math.floor((h-13)/7.5)).forEach((s,i)=>txt(s,M+3,y+12+i*7.5,6.5));
 txt("Reservado ao fisco",M+C*.53+3,y+2,6.2);
 words(right,regular,6.5,C*.47-8).slice(0,Math.floor((h-13)/7.5)).forEach((s,i)=>txt(s,M+C*.53+3,y+12+i*7.5,6.5));
 y+=h;
 const pages=pdf.getPages();pages.forEach((p,i)=>{const f=String(i+1)+"/"+pages.length;p.drawText("Folha "+f,{x:W-64,y:8,font:regular,size:6,color:K});});
 if(cancelada){pages.forEach(p=>p.drawText("NF-e CANCELADA",{x:145,y:385,size:35,font:bold,color:rgb(.6,.2,.2),opacity:.18,rotate:{type:"degrees",angle:35}}));}
 return Buffer.from(await pdf.save());
}
