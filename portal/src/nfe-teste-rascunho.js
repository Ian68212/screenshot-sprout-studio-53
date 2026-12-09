import { randomInt } from "node:crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { parseXml, testInvoice } from "./nfe-homologacao.js";

const ns="http://www.portalfiscal.inf.br/nfe";
const direct=(parent,tag)=>Array.from(parent?.childNodes||[]).find(e=>e.localName===tag && e.namespaceURI===ns);
const val=(parent,tag)=>direct(parent,tag)?.textContent;
const xml=e=>new XMLSerializer().serializeToString(e);
const tag=(name,value)=>"<"+name+">"+String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")+"</"+name+">";
function removePrivateChildren(node,allowed){for(const child of [...Array.from(node.childNodes)])if(child.nodeType===1 && !allowed.includes(child.localName))node.removeChild(child);}
export function exampleDraft(source,number,date=new Date()){
  const doc=parseXml(source),info=doc.getElementsByTagNameNS(ns,"infNFe")[0];
  const old=direct(info,"ide"),emit=direct(info,"emit"),detail=direct(info,"det"),prod=direct(detail,"prod"),imp=direct(detail,"imposto"),total=direct(info,"total");
  const address=direct(emit,"enderEmit"),sums=direct(total,"ICMSTot");
  const issuer=val(emit,"CNPJ"),amount=val(sums,"vNF");
  if(doc.documentElement.localName!=="nfeProc" || doc.getElementsByTagNameNS(ns,"infProt")[0]?.getElementsByTagNameNS(ns,"cStat")[0]?.textContent!=="100" ||
    !/^\d{14}$/.test(issuer)||val(address,"UF")!=="SP"||val(old,"finNFe")!=="1"||val(old,"tpNF")!=="1"||val(old,"idDest")!=="1"||
    doc.getElementsByTagNameNS(ns,"det").length!==1||direct(old,"NFref")||!prod||!imp||!total||Number(val(sums,"vFrete"))!==0||
    !/^5\d{3}$/.test(val(prod,"CFOP")||"")||!(Number(amount)>0)||!val(emit,"IE")||!/^[1-9]\d{0,8}$/.test(String(number))) return null;
  const stamp=new Date(date.getTime()-3*3600000).toISOString().slice(0,19)+"-03:00";
  const random=String(randomInt(10000000,100000000));
  const base="35"+stamp.slice(2,4)+stamp.slice(5,7)+issuer+"55"+"888"+String(number).padStart(9,"0")+"1"+random;
  const sum=[...base].reverse().reduce((v,n,i)=>v+Number(n)*(2+i%8),0);const dv=(11-sum%11)%11;const digit=dv===10?0:dv;
  const key=base+digit;
  const ide="<ide>"+Object.entries({cUF:"35",cNF:random,natOp:"TESTE DE HOMOLOGACAO",mod:"55",serie:"888",nNF:number,dhEmi:stamp,tpNF:"1",idDest:"1",cMunFG:val(address,"cMun"),tpImp:"1",tpEmis:"1",cDV:digit,tpAmb:"2",finNFe:"1",indFinal:val(old,"indFinal")||"0",indPres:"0",procEmi:"0",verProc:"Rodrinox 1"}).map(([k,v])=>tag(k,v)).join("")+"</ide>";
  const destAddr=xml(address).replace(/^<enderEmit(?=[ >])/,"<enderDest").replace(/<\/enderEmit>$/,"</enderDest>");
  const dest="<dest>"+tag("CNPJ",issuer)+tag("xNome","NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL")+destAddr+tag("indIEDest","1")+tag("IE",val(emit,"IE"))+"</dest>";
  removePrivateChildren(prod,["cProd","cEAN","xProd","NCM","CEST","cBenef","CFOP","uCom","qCom","vUnCom","vProd","cEANTrib","uTrib","qTrib","vUnTrib","vFrete","vSeg","vDesc","vOutro","indTot"]);
  direct(prod,"xProd").textContent="ITEM DE TESTE DE HOMOLOGACAO";
  direct(prod,"cProd").textContent="TESTE-01";
  const payment=val(total,"vNFTot")||amount;
  const raw='<NFe xmlns="'+ns+'"><infNFe versao="4.00" Id="NFe'+key+'">'+ide+xml(emit)+dest+'<det nItem="1">'+xml(prod)+xml(imp)+'</det>'+xml(total)+'<transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag>'+tag("vPag",payment)+'</detPag></pag></infNFe></NFe>';
  return {...testInvoice(raw,issuer),numero:number,valor:payment};
}
