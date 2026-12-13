import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { parseXml } from "./nfe-homologacao.js";
const ns="http://www.portalfiscal.inf.br/nfe";
const children=(n,t)=>Array.from(n?.childNodes||[]).filter(x=>x.namespaceURI===ns&&x.localName===t);
const one=(n,t)=>children(n,t)[0];
const v=(n,t)=>one(n,t)?.textContent||"";
const nested=(n,...tags)=>tags.reduce((x,t)=>one(x,t),n);
const patterns="212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ");
export function barcode128(key){
 if(!/^\d{44}$/.test(key))throw Error("Chave inválida.");
 const values=[105,...key.match(/../g).map(Number)];
 const check=values.reduce((s,n,i)=>s+n*(i||1),0)%103;
 return [...values,check,106].map(n=>patterns[n]).join("");
}
export function lerDanfe(source,company){
 const root=parseXml(source).documentElement,inf=one(one(root,"NFe"),"infNFe"),ide=one(inf,"ide"),emit=one(inf,"emit"),prot=nested(root,"protNFe","infProt"),key=v(prot,"chNFe");
 if(root.localName!=="nfeProc"||!inf||v(emit,"CNPJ")!==company||!["1","2"].includes(v(ide,"tpAmb"))||v(ide,"mod")!=="55"||v(prot,"tpAmb")!==v(ide,"tpAmb")||!["100","150"].includes(v(prot,"cStat"))||!/^\d{44}$/.test(key)||inf.getAttribute("Id")!=="NFe"+key||!/^\d{15}$/.test(v(prot,"nProt")))throw Error("O DANFE exige o XML processado com protocolo de autorização.");
 return {inf,ide,emit,prot,key,amb:v(ide,"tpAmb"),dest:one(inf,"dest"),total:one(inf,"total"),items:children(inf,"det")};
}
const brl=x=>x===""?"":Number.isFinite(Number(x))?Number(x).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):x;
const date=x=>x?x.slice(0,10).split("-").reverse().join("/"):"";
const address=n=>[v(n,"xLgr"),v(n,"nro"),v(n,"xCpl"),v(n,"xBairro"),v(n,"xMun"),v(n,"UF"),v(n,"CEP")].filter(Boolean).join(" - ");
const safe=s=>String(s??"").replace(/[^\x20-\x7e\u00a0-\u00ff\u20ac]/g," ").replace(/\s+/g," ").trim();
export async function danfeConferencia(source,company,{cancelada=false,primeira=0,demais=0,canhoto=true}={}){
 const d=lerDanfe(source,company),pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=595.28,H=841.89,M=24,content=W-M*2,black=rgb(0,0,0),gray=rgb(.35,.35,.35);
 const wrap=(s,max,size,f=font)=>{let out=[],line="";for(const word of safe(s).split(" ")){let w=word;while(f.widthOfTextAtSize(w,size)>max&&w.length>1){let i=1;while(i<w.length&&f.widthOfTextAtSize(w.slice(0,i+1),size)<=max)i++;if(line){out.push(line);line="";}out.push(w.slice(0,i));w=w.slice(i);}const t=(line+" "+w).trim();if(line&&f.widthOfTextAtSize(t,size)>max){out.push(line);line=w;}else line=t;}if(line)out.push(line);return out.length?out:[""];};
 let page,y,itemsOnPage=0;
 const text=(s,x,top,size=8,f=font,color=black)=>page.drawText(safe(s),{x,y:H-top-size,size,font:f,color});
 const rect=(x,top,w,h)=>page.drawRectangle({x,y:H-top-h,width:w,height:h,borderColor:black,borderWidth:.6});
 const field=(label,value,x,top,w,h=29)=>{rect(x,top,w,h);text(label,x+3,top+3,6,font,gray);const lines=wrap(value,w-6,8);lines.slice(0,Math.max(1,Math.floor((h-13)/9))).forEach((s,i)=>text(s,x+3,top+12+i*9,8,bold));};
 const group=(arr,top,h=29)=>{let x=M;for(const [label,value,fraction] of arr){const w=content*fraction;field(label,value,x,top,w,h);x+=w;}return top+h;};
 const title=s=>{text(s,M,y,8,bold);y+=12;};
 function header(){
  page=pdf.addPage([W,H]);y=M;itemsOnPage=0;
  const flag=cancelada?(d.amb==="2"?"HOMOLOGACAO - NF-e CANCELADA - SEM VALOR FISCAL":"NF-e CANCELADA - NAO UTILIZAR NO TRANSPORTE"):d.amb==="2"?"HOMOLOGACAO - SEM VALOR FISCAL":"MODELO EM VALIDACAO - NAO UTILIZAR NO TRANSPORTE";
  text(flag,M,y,10,bold);y+=17;
  if(canhoto){y=group([["RECEBEMOS DE",v(d.emit,"xNome"),.72],["NF-e / SERIE",v(d.ide,"nNF")+" / "+v(d.ide,"serie"),.28]],y,31);y+=5;}
  const w1=content*.39,w2=content*.20,w3=content-w1-w2;
  field("IDENTIFICACAO DO EMITENTE",v(d.emit,"xNome")+" - "+address(one(d.emit,"enderEmit")),M,y,w1,89);
  rect(M+w1,y,w2,89);text("DANFE",M+w1+8,y+8,16,bold);wrap("Documento Auxiliar da Nota Fiscal Eletronica",w2-12,8).forEach((s,i)=>text(s,M+w1+6,y+30+i*9,8));text((v(d.ide,"tpNF")==="1"?"1 - Saida":"0 - Entrada"),M+w1+6,y+52,8,bold);text("N. "+v(d.ide,"nNF")+"  Serie "+v(d.ide,"serie"),M+w1+6,y+64,8,bold);
  rect(M+w1+w2,y,w3,89);const bx=M+w1+w2+5,pat=barcode128(d.key),units=[...pat].reduce((s,n)=>s+Number(n),0)+20,scale=(w3-10)/units;let at=bx+10*scale;
  [...pat].forEach((n,i)=>{const width=Number(n)*scale;if(i%2===0)page.drawRectangle({x:at,y:H-y-42,width,height:31,color:black});at+=width;});
  text("CHAVE DE ACESSO",bx,y+46,6,font,gray);text(d.key.match(/.{1,4}/g).join(" "),bx,y+57,6,bold);text("Consulta em www.nfe.fazenda.gov.br",bx,y+72,7);
  y+=89;y=group([["NATUREZA DA OPERACAO",v(d.ide,"natOp"),.45],["PROTOCOLO DE AUTORIZACAO",v(d.prot,"nProt")+" - "+v(d.prot,"dhRecbto"),.55]],y);
  y=group([["INSCRICAO ESTADUAL",v(d.emit,"IE"),.33],["IE SUBSTITUTO TRIBUTARIO",v(d.emit,"IEST"),.34],["CNPJ / CRT",v(d.emit,"CNPJ")+" / "+v(d.emit,"CRT"),.33]],y);
 }
 header();y+=6;title("DESTINATARIO / REMETENTE");
 const addr=one(d.dest,"enderDest");
 y=group([["NOME / RAZAO SOCIAL",v(d.dest,"xNome"),.57],["CNPJ / CPF",v(d.dest,"CNPJ")||v(d.dest,"CPF"),.25],["DATA EMISSAO",date(v(d.ide,"dhEmi")),.18]],y,36);
 y=group([["ENDERECO", [v(addr,"xLgr"),v(addr,"nro"),v(addr,"xCpl")].filter(Boolean).join(", "),.57],["BAIRRO",v(addr,"xBairro"),.25],["CEP",v(addr,"CEP"),.18]],y,36);
 y=group([["MUNICIPIO",v(addr,"xMun"),.32],["UF",v(addr,"UF"),.08],["FONE",v(addr,"fone"),.20],["INSCRICAO ESTADUAL",v(d.dest,"IE"),.22],["DATA SAIDA",date(v(d.ide,"dhSaiEnt")),.18]],y);
 const cobr=one(d.inf,"cobr"),dups=children(cobr,"dup");if(dups.length){y+=6;title("FATURA / DUPLICATAS");for(let i=0;i<dups.length;i+=3){if(y>700){header();}const a=dups.slice(i,i+3);y=group(a.map(x=>["DUPLICATA "+v(x,"nDup"),date(v(x,"dVenc"))+" - R$ "+brl(v(x,"vDup")),1/3]),y);}}
 y+=6;title("CALCULO DO IMPOSTO / TOTAIS");
 const tax=one(d.total,"ICMSTot"),ib=one(d.total,"IBSCBSTot"),gib=one(ib,"gIBS");
 for(const arr of [[["BASE ICMS","vBC"],["VALOR ICMS","vICMS"],["BASE ICMS ST","vBCST"],["ICMS ST","vST"],["TOTAL PRODUTOS","vProd"]],[["FRETE","vFrete"],["SEGURO","vSeg"],["DESCONTO","vDesc"],["OUTRAS DESPESAS","vOutro"],["IPI","vIPI"]],[["PIS","vPIS"],["COFINS","vCOFINS"],["FCP","vFCP"],["TOTAL TRIBUTOS","vTotTrib"],["TOTAL DA NF-e","vNF"]]])y=group(arr.map(([l,k])=>[l,brl(v(tax,k)),.2]),y);
 if(ib||one(d.total,"ISTot")){y+=5;title("TOTAL DO IBS / CBS / IS");y=group([["VALOR CBS",brl(v(one(ib,"gCBS"),"vCBS")),.2],["IBS UF",brl(v(one(gib,"gIBSUF"),"vIBSUF")),.2],["IBS MUNICIPIO",brl(v(one(gib,"gIBSMun"),"vIBSMun")),.2],["IMPOSTO SELETIVO",brl(v(one(d.total,"ISTot"),"vIS")),.2],["TOTAL NF-e RTC",brl(v(d.total,"vNFTot")),.2]],y);const mono=one(ib,"gMono");if(mono&&["vIBSMono","vCBSMono","vIBSMonoReten","vCBSMonoReten"].some(k=>Number(v(mono,k))))y=group([["IBS MONOFASICO",brl(v(mono,"vIBSMono")),.25],["CBS MONOFASICA",brl(v(mono,"vCBSMono")),.25],["IBS MONO RETENCAO",brl(v(mono,"vIBSMonoReten")),.25],["CBS MONO RETENCAO",brl(v(mono,"vCBSMonoReten")),.25]],y);}
 y+=6;title("TRANSPORTADOR / VOLUMES TRANSPORTADOS");const tr=one(d.inf,"transp"),transport=one(tr,"transporta"),vol=one(tr,"vol"),veic=one(tr,"veicTransp");
 y=group([["NOME",v(transport,"xNome"),.42],["FRETE POR CONTA",v(tr,"modFrete"),.15],["CNPJ/CPF",v(transport,"CNPJ")||v(transport,"CPF"),.25],["PLACA / UF",v(veic,"placa")+" "+v(veic,"UF"),.18]],y);
 y=group([["QUANTIDADE",v(vol,"qVol"),.2],["ESPECIE",v(vol,"esp"),.2],["MARCA",v(vol,"marca"),.2],["PESO BRUTO",v(vol,"pesoB"),.2],["PESO LIQUIDO",v(vol,"pesoL"),.2]],y);
 function itemHead(){y+=6;title("DADOS DOS PRODUTOS / SERVICOS");const widths=[.12,.29,.105,.075,.065,.075,.10,.085,.085];const cols=["CODIGO","DESCRICAO","NCM","CFOP","UN","QTD","V. UNIT.","V. TOTAL","ICMS"];let x=M;cols.forEach((c,i)=>{rect(x,y,content*widths[i],16);text(c,x+2,y+4,6,bold);x+=content*widths[i];});y+=16;return widths;}
 if(y>H-140)header();let widths=itemHead();
 for(const det of d.items){const p=one(det,"prod"),im=one(det,"imposto"),ic=Array.from(one(im,"ICMS")?.childNodes||[]).find(x=>x.nodeType===1),descr=wrap(v(p,"xProd"),content*widths[1]-6,7),h=Math.max(26,descr.length*9+8);
  const limit=pdf.getPageCount()===1?primeira:demais;
  if(y+h>H-70||Number.isInteger(limit)&&limit>0&&itemsOnPage>=limit){header();widths=itemHead();}
  itemsOnPage++;
  const vals=[v(p,"cProd"),v(p,"xProd"),v(p,"NCM"),v(p,"CFOP"),v(p,"uCom"),v(p,"qCom"),brl(v(p,"vUnCom")),brl(v(p,"vProd")),brl(v(ic,"vICMS"))];let x=M;vals.forEach((s,i)=>{const w=content*widths[i];rect(x,y,w,h);wrap(s,w-5,7).slice(0,Math.floor((h-5)/9)).forEach((l,j)=>text(l,x+2,y+4+j*9,7));x+=w;});y+=h;
  const rtc=one(im,"IBSCBS"),g=one(rtc,"gIBSCBS");const detail=["CST ICMS "+(v(ic,"CST")||v(ic,"CSOSN")),v(p,"CEST")&&"CEST "+v(p,"CEST"),v(ic,"vBC")&&"BC ICMS "+brl(v(ic,"vBC")),v(ic,"pICMS")&&"Aliq ICMS "+v(ic,"pICMS")+"%",rtc&&"IBS/CBS CST "+v(rtc,"CST")+" / "+v(rtc,"cClassTrib"),g&&"BC IBS/CBS "+brl(v(g,"vBC")),g&&"IBS UF "+brl(v(one(g,"gIBSUF"),"vIBSUF"))+" ("+(v(nested(g,"gIBSUF","gRed"),"pAliqEfet")||v(one(g,"gIBSUF"),"pIBSUF"))+"%)",g&&"IBS Mun "+brl(v(one(g,"gIBSMun"),"vIBSMun"))+" ("+(v(nested(g,"gIBSMun","gRed"),"pAliqEfet")||v(one(g,"gIBSMun"),"pIBSMun"))+"%)",g&&"CBS "+brl(v(one(g,"gCBS"),"vCBS"))+" ("+(v(nested(g,"gCBS","gRed"),"pAliqEfet")||v(one(g,"gCBS"),"pCBS"))+"%)",one(im,"IS")&&"IS BC "+brl(v(one(im,"IS"),"vBCIS"))+" / "+v(one(im,"IS"),"pIS")+"% / "+brl(v(one(im,"IS"),"vIS"))].filter(Boolean).join(" | ");
  const lines=wrap(detail,content-6,7);if(y+lines.length*9+7>H-60){header();}rect(M,y,content,lines.length*9+7);lines.forEach((l,j)=>text(l,M+3,y+3+j*9,7));y+=lines.length*9+7;
 }
 const additional=v(one(d.inf,"infAdic"),"infCpl");const fiscal=v(one(d.inf,"infAdic"),"infAdFisco");for(const [heading,s] of [["INFORMACOES COMPLEMENTARES",additional],["RESERVADO AO FISCO",fiscal]]){if(y>H-95)header();y+=8;title(heading);for(const l of wrap(s,content-8,8)){if(y>H-55)header();text(l,M+3,y,8);y+=10;}}
 const pages=pdf.getPages();for(let i=0;i<pages.length;i++){const p=pages[i];p.drawText("Folha "+(i+1)+"/"+pages.length+" | Rodrinox Pro | versao de conferencia", {x:M,y:17,size:7,font,color:gray});}
 return Buffer.from(await pdf.save());
}
