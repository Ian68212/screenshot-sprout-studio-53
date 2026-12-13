import { createHash } from "node:crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { ErroHomologacao } from "./nfe-a1.js";
import { parseXml } from "./nfe-homologacao.js";

const ns = "http://www.portalfiscal.inf.br/nfe";
const filhos = (node,tag) => Array.from(node?.childNodes || []).filter(e => e.namespaceURI===ns && e.localName===tag);
function unico(node,tag) {
  const list=filhos(node,tag);
  return list.length===1 ? list[0] : null;
}
const campo=(node,tag)=>unico(node,tag)?.textContent;
const invalido = msg => { throw new ErroHomologacao("XML_PRODUCAO",msg); };

export function notaProducao(source, cnpj) {
  let doc;
  try { doc=parseXml(source); } catch { invalido("O arquivo precisa conter uma NF-e em XML válido de até 900 KB."); }
  const root=doc.documentElement, info=unico(root,"infNFe"), ide=unico(info,"ide"), emit=unico(info,"emit"), dest=unico(info,"dest");
  const key=info?.getAttribute("Id")?.match(/^NFe(\d{44})$/)?.[1];
  if(root.namespaceURI!==ns || root.localName!=="NFe" || info?.getAttribute("versao")!=="4.00" || !key ||
     doc.getElementsByTagNameNS(ns,"NFe").length!==1 || doc.getElementsByTagNameNS(ns,"infNFe").length!==1 ||
     Array.from(doc.getElementsByTagName("*")).filter(n=>n.hasAttribute("Id")).length!==1 ||
     doc.getElementsByTagNameNS("*","Signature").length) invalido("Selecione o XML de uma NF-e 4.00 sem assinatura e sem protocolo.");
  if(campo(ide,"tpAmb")!=="1" || campo(ide,"mod")!=="55" || campo(ide,"cUF")!=="35" ||
     campo(ide,"tpEmis")!=="1" || campo(emit,"CNPJ")!==cnpj || campo(unico(emit,"enderEmit"),"UF")!=="SP") {
    invalido("Confira o emitente da Rodrinox, o modelo 55, a emissão normal e o ambiente de produção de São Paulo.");
  }
  const serie=campo(ide,"serie"), numero=campo(ide,"nNF"), data=campo(ide,"dhEmi"), aleatorio=campo(ide,"cNF");
  if (!/^\d{1,3}$/.test(serie || "") || !/^[1-9]\d{0,8}$/.test(numero || "") || !/^\d{8}$/.test(aleatorio || "") ||
      !/^\d{4}-\d{2}-\d{2}T/.test(data || "") || !Number.isFinite(Date.parse(data))) invalido("Confira os campos de data, série, número e código numérico.");
  const base="35"+data.slice(2,4)+data.slice(5,7)+cnpj+"55"+serie.padStart(3,"0")+numero.padStart(9,"0")+"1"+aleatorio;
  const digito=digitoChave(base);
  if(key!==base+digito || campo(ide,"cDV")!==digito) invalido("A chave de acesso diverge da data, emitente, série, número ou dígito do XML.");
  const nome=campo(dest,"xNome"), documento=campo(dest,"CNPJ") || campo(dest,"CPF") || campo(dest,"idEstrangeiro");
  const total=unico(info,"total");
  const valor=campo(total,"vNFTot") || campo(unico(total,"ICMSTot"),"vNF");
  const itens=filhos(info,"det").map(det=>campo(unico(det,"prod"),"xProd"));
  if(!nome || !documento || /SEM VALOR FISCAL|AMBIENTE DE HOMOLOGACAO/i.test(nome) || !/^\d{1,13}\.\d{2}$/.test(valor||"") ||
     !itens.length || itens.some(x=>!x)) invalido("Confira o destinatário, o total e os itens da operação real.");
  const xml=new XMLSerializer().serializeToString(root);
  return {xml,hash:createHash("sha256").update(xml).digest("hex"),chave:key,serie:Number(serie),numero:Number(numero),
    cnpj,data:data.slice(0,10),destinatario:nome,documento,valor,natureza:campo(ide,"natOp"),itens};
}

export function chaveArquivada(xml,cnpj) {
  const root=parseXml(xml).documentElement;
  if(root.localName!=="nfeProc" || root.namespaceURI!==ns) return null;
  const p=unico(unico(root,"protNFe"),"infProt"), key=campo(p,"chNFe");
  const info=unico(unico(root,"NFe"),"infNFe");
  if(!/^35\d{42}$/.test(key||"") || key.slice(6,20)!==cnpj || key.slice(20,22)!=="55" ||
     campo(p,"tpAmb")!=="1" || info?.getAttribute("Id")!=="NFe"+key || campo(unico(info,"ide"),"tpAmb")!=="1") return null;
  return {serie:Number(key.slice(22,25)),numero:Number(key.slice(25,34)),chave:key};
}

// A operação continua em rascunho até a revisão dos dados e a autorização explícita.
export function modeloDeVenda(xmlBase, cnpj, serie, numero, codigo, stamp) {
  const ref=chaveArquivada(xmlBase,cnpj);
  if(!ref || !Number.isInteger(serie)||serie<0||serie>889 || !Number.isInteger(numero)||numero<1||numero>999999999 ||
      !/^\d{8}$/.test(codigo))invalido("Confira a referência, a série e o novo número.");
  const doc=parseXml(xmlBase), refRoot=doc.documentElement;
  const root=unico(refRoot,"NFe"), info=unico(root,"infNFe"), ide=unico(info,"ide"), protocolo=unico(unico(refRoot,"protNFe"),"infProt");
  if(!["100","150"].includes(campo(protocolo,"cStat")) || campo(ide,"tpNF")!=="1" || campo(ide,"finNFe")!=="1" ||
      campo(ide,"tpEmis")!=="1" || filhos(ide,"NFref").length || campo(ide,"idDest")==="3")invalido("Escolha uma NF-e de venda normal autorizada para usar como modelo.");
  const especificos=["retirada","entrega","exporta","cana","infIntermed","detExport","DI","rastro","nFCI","med","comb","veicProd","arma","DFeReferenciado","agro","gCompraGov","gPagAntecipado","infAdFisco","obsFisco","procRef"];
  if(especificos.some(tag=>info.getElementsByTagNameNS(ns,tag).length))invalido("Essa nota tem dados específicos da operação. Prepare um XML próprio para a nova venda.");
  const set=(node,tag,value)=>{const target=unico(node,tag);if(!target)invalido("O modelo não contém "+tag+".");target.textContent=String(value);};
  // Mantém campos fiscais e comerciais para revisão. Elimina vínculos da transação anterior.
  const remover=(node,tags)=>{for(const tag of tags)for(const e of filhos(node,tag))node.removeChild(e);};
  remover(info,["autXML","retirada","entrega","cobr","pag","transp","infAdic","exporta","compra","cana","infRespTec","infSolicNFF","agro"]);
  remover(ide,["dhSaiEnt","dhCont","xJust","dPrevEntrega"]);
  for(const det of filhos(info,"det")){
    remover(unico(det,"prod"),["xPed","nItemPed","nFCI","rastro","DI","detExport","DFeReferenciado"]);
    remover(det,["infAdProd","obsItem","DFeReferenciado"]);
  }
  for(const child of Array.from(root.childNodes))if(child.nodeType===1 && child!==info)root.removeChild(child);
  set(ide,"dhEmi",stamp);set(ide,"serie",serie);set(ide,"nNF",numero);set(ide,"cNF",codigo);
  set(ide,"procEmi","0");set(ide,"verProc","Rodrinox 1");
  const base="35"+stamp.slice(2,4)+stamp.slice(5,7)+cnpj+"55"+String(serie).padStart(3,"0")+String(numero).padStart(9,"0")+"1"+codigo;
  const dv=digitoChave(base);set(ide,"cDV",dv);info.setAttribute("Id","NFe"+base+dv);
  return new XMLSerializer().serializeToString(root);
}
export function digitoChave(base){
  const soma=Array.from(base).reverse().reduce((s,n,i)=>s+Number(n)*(2+i%8),0);
  return String(soma%11<2 ? 0 : 11-soma%11);
}
export function concluirModelo(source, cnpj, frete, pagamento, complemento){
  const opcoesPagamento=["01","15","16","17","18","90"];
  if(!["0","1","2","3","4","9"].includes(frete)||!opcoesPagamento.includes(pagamento))invalido("Escolha o frete e o pagamento da nova operação.");
  const nota=notaProducao(source,cnpj),doc=parseXml(nota.xml),info=unico(doc.documentElement,"infNFe");
  if(unico(info,"pag") || unico(info,"transp"))invalido("Use o arquivo de XML completo para gravar transporte e pagamento personalizados.");
  const criar=(node,tag,valor)=>{const e=doc.createElementNS(ns,tag);if(valor!=null)e.textContent=valor;node.appendChild(e);return e;};
  criar(criar(info,"transp"),"modFrete",frete);
  const p=criar(criar(info,"pag"),"detPag");
  criar(p,"tPag",pagamento);criar(p,"vPag",pagamento==="90"?"0.00":nota.valor);
  if(complemento)criar(criar(info,"infAdic"),"infCpl",complemento);
  return new XMLSerializer().serializeToString(doc.documentElement);
}

// A consulta é feita no web service autenticado. Vincula o evento à chave e ao ambiente vistos na resposta.
export function cancelamentoConsultado(resposta, chave) {
  if (resposta?.localName !== "retConsSitNFe" || campo(resposta,"tpAmb") !== "1" ||
      campo(resposta,"chNFe") !== chave || !["101","151"].includes(campo(resposta,"cStat"))) return null;
  for (const proc of filhos(resposta,"procEventoNFe")) {
    const info = unico(unico(proc,"retEvento"),"infEvento");
    if (campo(info,"chNFe") === chave && campo(info,"tpAmb") === "1" &&
        campo(info,"tpEvento") === "110111" && ["135","155"].includes(campo(info,"cStat")) &&
        /^\d{15}(?:\d{2})?$/.test(campo(info,"nProt") || "")) {
      return {codigo:campo(resposta,"cStat"), protocolo:campo(info,"nProt"), mensagem:campo(resposta,"xMotivo"),
        xml:new XMLSerializer().serializeToString(proc)};
    }
  }
  return null;
}
