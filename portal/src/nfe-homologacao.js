import https from "node:https";
import { hostHomologacaoSP, tlsHomologacaoSP } from "./nfe-sefaz-sp-tls.js";
import { createHash, X509Certificate } from "node:crypto";
import { ErroHomologacao } from "./nfe-a1.js";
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
export function signInvoice(invoice, identity) {
  const pem = identity.leaf;
  const sig=new SignedXml({privateKey:identity.key,publicCert:pem,signatureAlgorithm:ds+"rsa-sha1",canonicalizationAlgorithm:c14n});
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
  evento:["NFeRecepcaoEvento4","nfeRecepcaoEvento","retEnvEvento"],
};
export function transportError(error) {
  if (error instanceof ErroHomologacao) return error;
  const code = error?.code;
  const reasons = {
    ENOTFOUND: "A hospedagem não conseguiu localizar o endereço da SEFAZ-SP.",
    EAI_AGAIN: "A consulta DNS ao endereço da SEFAZ-SP falhou temporariamente.",
    ECONNRESET: "A conexão com a SEFAZ-SP foi interrompida.",
    ECONNREFUSED: "O serviço da SEFAZ-SP recusou a conexão.",
    ENETUNREACH: "A hospedagem está sem rota de rede até a SEFAZ-SP.",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "A hospedagem não conseguiu validar a cadeia do certificado do servidor da SEFAZ-SP.",
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "A hospedagem não reconheceu a autoridade do certificado do servidor da SEFAZ-SP.",
    CERT_HAS_EXPIRED: "A conexão falhou na verificação de validade do certificado apresentado pelo servidor da SEFAZ-SP.",
    ERR_TLS_CERT_ALTNAME_INVALID: "O certificado do servidor não corresponde ao endereço da SEFAZ-SP.",
    ERR_SSL_TLSV1_ALERT_UNKNOWN_CA: "O serviço remoto não reconheceu a autoridade certificadora do A1 apresentado.",
    ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE: "O serviço remoto recusou o certificado apresentado.",
    ABORT_ERR: "A SEFAZ-SP não respondeu dentro do prazo da consulta.",
    ETIMEDOUT: "A conexão com a SEFAZ-SP excedeu o tempo de espera.",
  };
  return new ErroHomologacao(Object.hasOwn(reasons,code) ? code : "TRANSPORTE", reasons[code] || "A conexão segura entre a hospedagem e a SEFAZ-SP não foi concluída.", 502);
}
export const exchange = (op, xml, identity) => exchangeSP("2", op, xml, identity);
export const exchangeProduction = (op, xml, identity) => exchangeSP("1", op, xml, identity);
async function exchangeSP(ambiente, op, xml, identity) {
  const host = ambiente === "1" ? "nfe.fazenda.sp.gov.br" : hostHomologacaoSP;
  const [service,method,expected]=services[op];
  const ns=nfe+"/wsdl/"+service;
  const soap='<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDadosMsg xmlns="'+ns+'">'+xml+'</nfeDadosMsg></soap:Body></soap:Envelope>';
  const received=await new Promise((resolve,reject)=>{
    const url=`https://${host}/ws/${service.toLowerCase()}.asmx`;
    const req=https.request(url,{...tlsHomologacaoSP,method:"POST",key:identity.key,cert:identity.cert,agent:false,signal:AbortSignal.timeout(20000),
      headers:{"Content-Type":'application/soap+xml; charset=utf-8; action="'+ns+'/'+method+'"'}},res=>{
      if(res.statusCode!==200){
        res.resume();
        const hint = res.statusCode===403 ? " A autorização de acesso ao web service foi recusada." : "";
        reject(new ErroHomologacao("HTTP_"+res.statusCode, "A SEFAZ-SP respondeu HTTP "+res.statusCode+"."+hint,502));
        return;
      }
      const chunks=[];let bytes=0;res.on("data",chunk=>{bytes+=chunk.length;if(bytes>900000)res.destroy(Error());else chunks.push(chunk);});
      res.on("error",reject).on("end",()=>resolve(Buffer.concat(chunks).toString("utf8")));
    });req.on("error",reject);req.end(soap);
  });
  let response;
  try { response=parseXml(received).getElementsByTagNameNS(nfe,expected); } catch { /* classified below */ }
  if(response?.length!==1 || field(response[0],"tpAmb")!==ambiente || !/^\d{3,4}$/.test(field(response[0],"cStat")||""))
    throw new ErroHomologacao("RESPOSTA_INVALIDA","O retorno recebido não é uma resposta válida da SEFAZ-SP para o ambiente solicitado.",502);
  return response[0];
}
export const statusXml='<consStatServ xmlns="'+nfe+'" versao="4.00"><tpAmb>2</tpAmb><cUF>35</cUF><xServ>STATUS</xServ></consStatServ>';
export const sendTest = (signed, key, identity, call = exchange) =>
  consultarEAutorizar(signed, key, identity, "2", true, call);
export const processProduction = (signed, key, identity, transmitir, call = exchangeProduction) =>
  consultarEAutorizar(signed, key, identity, "1", transmitir, call);
async function consultarEAutorizar(signed,key,identity,ambiente,transmitir,call) {
  const query='<consSitNFe xmlns="'+nfe+'" versao="4.00"><tpAmb>'+ambiente+'</tpAmb><xServ>CONSULTAR</xServ><chNFe>'+key+'</chNFe></consSitNFe>';
  let received=await call("consulta",query,identity);
  if(transmitir && field(received,"cStat")==="217") {
    const lot=BigInt("0x"+createHash("sha256").update(signed).digest("hex").slice(0,12)).toString();
    const xml='<enviNFe xmlns="'+nfe+'" versao="4.00"><idLote>'+lot+'</idLote><indSinc>1</indSinc>'+signed+'</enviNFe>';
    received=await call("autorizar",xml,identity);
  }
  const protocol=only(received,"protNFe"), info=only(protocol,"infProt");
  const code=field(info||received,"cStat"),motivo=field(info||received,"xMotivo");
  if(!info && ["100","150"].includes(code))throw new ErroHomologacao("PROTOCOLO_AUSENTE","A SEFAZ informou autorização sem retornar o protocolo.",502);
  if(!info || !["100","150"].includes(code))return {codigo:code,mensagem:motivo,autorizada:false};
  const digest=parseXml(signed).getElementsByTagNameNS(ds,"DigestValue")[0]?.textContent;
  if(field(info,"tpAmb")!==ambiente || field(info,"chNFe")!==key || !/^\d{15}(?:\d{2})?$/.test(field(info,"nProt")||"") || !digest ||
    field(info,"digVal")!==digest || !["100","150","104"].includes(field(received,"cStat"))) throw new ErroHomologacao("PROTOCOLO_DIVERGENTE","O protocolo retornado não corresponde à chave e à assinatura deste XML. A autorização não pôde ser confirmada.",502);
  return {codigo:code,mensagem:motivo,autorizada:true,protocolo:field(info,"nProt"),
    xml:'<nfeProc xmlns="'+nfe+'" versao="4.00">'+signed+serialize(protocol)+'</nfeProc>'};
}
export const statusResult = node=>({codigo:field(node,"cStat"),mensagem:field(node,"xMotivo"),uf:field(node,"cUF")});
