import https from "node:https";
import { createHash, X509Certificate } from "node:crypto";
import forge from "node-forge";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";

const nfe = "http://www.portalfiscal.inf.br/nfe";
const ds = "http://www.w3.org/2000/09/xmldsig#";
const c14n = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const testName = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const serializer = new XMLSerializer();
const serialize = node => serializer.serializeToString(node);
const children = (p,name) => Array.from(p?.childNodes||[]).filter(n=>n.nodeType===1 && n.namespaceURI===nfe && n.localName===name);
const only = (p,name) => {const a=children(p,name);return a.length===1?a[0]:null;};
const field = (p,name) => only(p,name)?.textContent;
export function parseXml(xml) {
  if(typeof xml!=="string" || !xml.length || Buffer.byteLength(xml)>900000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("XML inválido.");
  return new DOMParser({onError(){throw Error("XML inválido.");}}).parseFromString(xml,"application/xml");
}
export function testInvoice(xml,company) {
  const document=parseXml(xml),root=document.documentElement;
  const info=only(root,"infNFe"),ide=only(info,"ide"),emit=only(info,"emit"),dest=only(info,"dest");
  const key=info?.getAttribute("Id")?.match(/^NFe(\d{44})$/)?.[1];
  const ids=Array.from(document.getElementsByTagName("*")).filter(e=>e.hasAttribute("Id"));
  if(root.localName!=="NFe" || root.namespaceURI!==nfe || ids.length!==1 || ids[0]!==info || !key ||
    info.getAttribute("versao")!=="4.00" || field(ide,"tpAmb")!=="2" || field(ide,"mod")!=="55" || field(ide,"cUF")!=="35" ||
    key.slice(0,2)!=="35" || key.slice(20,22)!=="55" || key.slice(6,20)!==company ||
    field(emit,"CNPJ")!==company || field(dest,"xNome")!==testName || document.getElementsByTagNameNS(ds,"Signature").length) {
    throw Error("Selecione uma NF-e de teste sem assinatura, modelo 55 de SP, emitida pela Rodrinox no ambiente 2 e com o destinatário de homologação.");
  }
  return { key,xml:serialize(root) };
}
export function signInvoice(invoice,pfx,passphrase) {
  const pkcs=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(pfx.toString("binary")),false,passphrase);
  const bags=type=>pkcs.getBags({bagType:type})[type]||[];
  const keys=[...bags(forge.pki.oids.pkcs8ShroudedKeyBag),...bags(forge.pki.oids.keyBag)].filter(b=>b.key);
  if(keys.length!==1)throw Error("Certificado inválido.");
  const key=keys[0].key;
  const cert=bags(forge.pki.oids.certBag).map(b=>b.cert).find(c=>c?.publicKey.n?.compareTo(key.n)===0);
  if(!cert || new Date()<cert.validity.notBefore || new Date()>cert.validity.notAfter)throw Error("Certificado inválido ou fora da validade.");
  const pem=forge.pki.certificateToPem(cert);
  const sig=new SignedXml({privateKey:forge.pki.privateKeyToPem(key),publicCert:pem,signatureAlgorithm:ds+"rsa-sha1",canonicalizationAlgorithm:c14n});
  sig.addReference({xpath:"/*[local-name()='NFe']/*[local-name()='infNFe']",transforms:[ds+"enveloped-signature",c14n],digestAlgorithm:ds+"sha1"});
  sig.computeSignature(invoice.xml,{location:{reference:"/*[local-name()='NFe']/*[local-name()='infNFe']",action:"after"}});
  const result=sig.getSignedXml(), doc=parseXml(result),signature=doc.getElementsByTagNameNS(ds,"Signature")[0];
  const verifier=new SignedXml({publicCert:new X509Certificate(pem).toString(),getCertFromKeyInfo:()=>null});
  verifier.loadSignature(signature);
  if(!verifier.checkSignature(result))throw Error("Não foi possível validar a assinatura.");
  return result;
}
const services={
  consulta:["NFeConsultaProtocolo4","nfeConsultaNF","retConsSitNFe"],
  autorizar:["NFeAutorizacao4","nfeAutorizacaoLote","retEnviNFe"],
  status:["NFeStatusServico4","nfeStatusServicoNF","retConsStatServ"],
};
export async function exchange(op,xml,pfx,passphrase) {
  const [service,method,expected]=services[op];
  const ns=nfe+"/wsdl/"+service;
  const soap='<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDadosMsg xmlns="'+ns+'">'+xml+'</nfeDadosMsg></soap:Body></soap:Envelope>';
  const received=await new Promise((resolve,reject)=>{
    const url="https://homologacao.nfe.fazenda.sp.gov.br/ws/"+service.toLowerCase()+".asmx";
    const req=https.request(url,{method:"POST",pfx,passphrase,signal:AbortSignal.timeout(20000),
      headers:{"Content-Type":'application/soap+xml; charset=utf-8; action="'+ns+'/'+method+'"'}},res=>{
      if(res.statusCode!==200){res.resume();reject(Error());return;}
      const chunks=[];let bytes=0;res.on("data",chunk=>{bytes+=chunk.length;if(bytes>900000)res.destroy(Error());else chunks.push(chunk);});
      res.on("error",reject).on("end",()=>resolve(Buffer.concat(chunks).toString("utf8")));
    });req.on("error",reject);req.end(soap);
  });
  const response=parseXml(received).getElementsByTagNameNS(nfe,expected);
  if(response.length!==1 || field(response[0],"tpAmb")!=="2" || !/^\d{3}$/.test(field(response[0],"cStat")||""))throw Error("Resposta de homologação inválida.");
  return response[0];
}
export const statusXml='<consStatServ xmlns="'+nfe+'" versao="4.00"><tpAmb>2</tpAmb><cUF>35</cUF><xServ>STATUS</xServ></consStatServ>';
export async function sendTest(signed,key,pfx,passphrase,call=exchange) {
  const query='<consSitNFe xmlns="'+nfe+'" versao="4.00"><tpAmb>2</tpAmb><xServ>CONSULTAR</xServ><chNFe>'+key+'</chNFe></consSitNFe>';
  let received=await call("consulta",query,pfx,passphrase);
  if(field(received,"cStat")==="217") {
    const lot=BigInt("0x"+createHash("sha256").update(signed).digest("hex").slice(0,12)).toString();
    const xml='<enviNFe xmlns="'+nfe+'" versao="4.00"><idLote>'+lot+'</idLote><indSinc>1</indSinc>'+signed+'</enviNFe>';
    received=await call("autorizar",xml,pfx,passphrase);
  }
  const protocol=only(received,"protNFe"), info=only(protocol,"infProt");
  const code=field(info||received,"cStat"),motivo=field(info||received,"xMotivo");
  if(!info || !["100","150"].includes(code))return {codigo:code,mensagem:motivo,autorizada:false};
  const digest=parseXml(signed).getElementsByTagNameNS(ds,"DigestValue")[0]?.textContent;
  if(field(info,"tpAmb")!=="2" || field(info,"chNFe")!==key || !/^\d{15}$/.test(field(info,"nProt")||"") || !digest ||
    field(info,"digVal")!==digest || !["100","150","104"].includes(field(received,"cStat"))) throw Error("Protocolo divergente.");
  return {codigo:code,mensagem:motivo,autorizada:true,protocolo:field(info,"nProt"),
    xml:'<nfeProc xmlns="'+nfe+'" versao="4.00">'+signed+serialize(protocol)+'</nfeProc>'};
}
export const statusResult = node=>({codigo:field(node,"cStat"),mensagem:field(node,"xMotivo"),uf:field(node,"cUF")});
