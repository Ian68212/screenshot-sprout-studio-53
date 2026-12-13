import { randomInt } from "node:crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { parseXml, testInvoice } from "./nfe-homologacao.js";
import { modeloDeVenda, concluirModelo } from "./nfe-producao.js";
import { baseLocal } from "./erp-local.js";
import { prepararCadastroEstoque, camposCadastro } from "./industrial/estoque-cadastro.js";
const ns="http://www.portalfiscal.inf.br/nfe";
const kids=(p,t)=>Array.from(p?.childNodes||[]).filter(n=>n.namespaceURI===ns&&n.localName===t);
const one=(p,t)=>kids(p,t)[0];
const v=(p,t)=>one(p,t)?.textContent||"";
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const norm=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const digits=x=>String(x??"").replace(/\D/g,"");
function scaled(x,places){
 const s=String(x??"").replace(",",".");
 need(new RegExp("^\\d{1,9}(?:\\.\\d{1,"+places+"})?$").test(s),"Valor ou quantidade inválida.");
 const [a,b=""]=s.split(".");return BigInt(a)*10n**BigInt(places)+BigInt(b.padEnd(places,"0")||0);
}
const round=(n,d)=>(n+d/2n)/d;
const dec=(n,p=2)=>{const s=String(n).padStart(p+1,"0");return s.slice(0,-p)+"."+s.slice(-p);};
const cents=x=>scaled(x,2);
const rate=(n,r)=>round(n*scaled(r,4),1000000n);
const put=(p,t,x)=>{const a=one(p,t);need(a,"Modelo não contém "+t);a.textContent=String(x);};
const del=(p,t)=>kids(p,t).forEach(n=>p.removeChild(n));
function reference(source,company){
 const root=parseXml(source).documentElement,inf=one(one(root,"NFe"),"infNFe"),ide=one(inf,"ide"),emit=one(inf,"emit"),dest=one(inf,"dest"),prot=one(one(root,"protNFe"),"infProt"),det=kids(inf,"det"),p=one(det[0],"prod");
 need(root.localName==="nfeProc"&&v(emit,"CNPJ")===company&&v(ide,"tpAmb")==="1"&&["100","150"].includes(v(prot,"cStat"))&&det.length===1,"Escolha uma venda autorizada de um único item do emitente.");
 return {inf,ide,emit,dest,p,det:det[0],key:v(prot,"chNFe"),sku:v(p,"cProd"),ncm:v(p,"NCM"),cest:v(p,"CEST"),unit:v(p,"uCom"),price:v(p,"vUnCom"),nome:v(p,"xProd"),documento:v(dest,"CNPJ")||v(dest,"CPF"),cliente:v(dest,"xNome"),uf:v(one(dest,"enderDest"),"UF"),cfop:v(p,"CFOP")};
}
export async function produtoFiscal(db,sku){
 const base=await baseLocal();need(base,"Base de produtos indisponível.");
 await prepararCadastroEstoque();
 const cols=base.resumo.produtos.colunas,i=cols.indexOf("Código");
 need(i>=0,"Cadastro de SKU indisponível.");
 const rows=await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? LIMIT 2",["$["+i+"]",sku]);
 need(rows.length===1,"SKU não localizado de forma única no cadastro. Confira o código antes de emitir.");
 const row=rows[0],line=JSON.parse(row.dados),[supp]=await db("SELECT dados FROM ind_produto_ficha WHERE produto=?",[row.id]),ficha=supp?JSON.parse(supp.dados):{};
 for(const [key,aliases] of Object.entries(camposCadastro)){const idx=cols.findIndex(c=>aliases.some(a=>norm(a)===norm(c)));if(idx>=0&&String(line[idx]??"").trim())ficha[key]=String(line[idx]);}
 return {id:Number(row.id),sku,nome:String(line[cols.indexOf("Descrição")]||""),unidade:String(line[cols.indexOf("Unidade")]||""),ficha};
}
export function referenciaFiscal(source,company){
 const r=reference(source,company);
 return {chave:r.key,sku:r.sku,ncm:r.ncm,cest:r.cest,unidade:r.unit,preco:r.price,nome:r.nome,documento:r.documento,cliente:r.cliente,uf:r.uf,cfop:r.cfop,quantidade:v(r.p,"qCom")};
}
// Narrow, explicitly reviewed test profile: normal sale, ICMS00, zero IPI/PIS/COFINS
// and standard IBS/CBS. Reject every unsupported combination rather than guessing.
export function gerarVendaTeste(source,company,product,body,number,date=new Date(),random=String(randomInt(10000000,100000000))){
 const ref=reference(source,company);
 need(body.confirmar===true&&body.sku===ref.sku&&product.sku===ref.sku,"Confirme o SKU e o modelo fiscal.");
 need(digits(body.documento)===ref.documento,"O destinatário deve ser o mesmo da operação de referência.");
 const f=product.ficha||{};
 need(!f.ncm||digits(f.ncm)===ref.ncm,"NCM divergente entre produto e modelo.");
 need(!f.cest||digits(f.cest)===ref.cest,"CEST divergente entre produto e modelo.");
 const u=x=>norm(x).replace(/[ç]/g,"c").replace(/^(un|und|unid|unidade|pc|peca|pecas)$/,"un");
 need(product.unidade&&u(product.unidade)===u(ref.unit),"Unidade comercial divergente. Confira o cadastro.");
 need(v(ref.emit,"CRT")==="3"&&v(ref.ide,"finNFe")==="1"&&v(ref.ide,"tpNF")==="1"&&["1","2"].includes(v(ref.ide,"idDest"))&&v(ref.p,"indTot")==="1","Perfil de venda normal não suportado.");
 const imp=one(ref.det,"imposto"),ic=one(one(imp,"ICMS"),"ICMS00"),ipi=one(one(imp,"IPI"),"IPITrib"),pis=one(one(imp,"PIS"),"PISOutr"),cof=one(one(imp,"COFINS"),"COFINSAliq"),rtc=one(imp,"IBSCBS"),g=one(rtc,"gIBSCBS"),uf=one(g,"gIBSUF"),mun=one(g,"gIBSMun"),cbs=one(g,"gCBS"),total=one(ref.inf,"total"),t=one(total,"ICMSTot");
 need(ic&&ipi&&pis&&cof&&g&&uf&&mun&&cbs&&v(rtc,"CST")==="000"&&v(rtc,"cClassTrib")==="000001","Modelo tributário não suportado por este cálculo.");
 need(!kids(imp,"ICMSUFDest").length&&!kids(imp,"II").length&&!kids(imp,"ISSQN").length&&!kids(imp,"IS").length,"Tributação especial não suportada.");
 for(const k of ["vFrete","vSeg","vDesc","vOutro","vII","vIPI","vPIS","vCOFINS","vST","vFCP","vICMSDeson","vFCPST","vFCPSTRet","vIPIDevol"])need(!v(t,k)||cents(v(t,k))===0n,"Modelo com frete, descontos ou tributos especiais não suportado.");
 need(cents(v(pis,"vBC"))===0n&&cents(v(cof,"vBC"))===0n&&scaled(v(ipi,"pIPI"),4)===0n,"Base PIS/COFINS ou IPI não suportada.");
 need(!kids(g,"gRed").length&&!kids(uf,"gRed").length&&!kids(mun,"gRed").length&&!kids(cbs,"gRed").length&&!kids(uf,"gDif").length&&!kids(mun,"gDif").length&&!kids(cbs,"gDif").length,"Redução ou diferimento não suportado.");
 const orig=cents(v(ref.p,"vProd")),oldIC=rate(orig,v(ic,"pICMS")),oldBase=orig-oldIC;
 need(cents(v(ic,"vBC"))===orig&&cents(v(ic,"vICMS"))===oldIC&&cents(v(g,"vBC"))===oldBase&&cents(v(uf,"vIBSUF"))===rate(oldBase,v(uf,"pIBSUF"))&&cents(v(mun,"vIBSMun"))===rate(oldBase,v(mun,"pIBSMun"))&&cents(v(cbs,"vCBS"))===rate(oldBase,v(cbs,"pCBS")),"O cálculo não reproduz a nota de origem.");
 need(v(ref.p,"uTrib")===ref.unit&&scaled(v(ref.p,"qTrib"),4)===scaled(v(ref.p,"qCom"),4),"Conversão de unidade tributária não suportada.");
 const qty=scaled(body.quantidade,4),price=cents(body.preco);
 need(qty>0n&&price>0n,"Quantidade e preço devem ser positivos.");
 const gross=round(qty*price,10000n),icms=rate(gross,v(ic,"pICMS")),bc=gross-icms,ibuf=rate(bc,v(uf,"pIBSUF")),ibmun=rate(bc,v(mun,"pIBSMun")),ib=ibuf+ibmun,cb=rate(bc,v(cbs,"pCBS"));
 need(gross>0n&&bc>=0n&&gross<100000000000000n,"Valor fora do limite.");
 const stamp=new Date(date.getTime()-10800000).toISOString().slice(0,19)+"-03:00";
 const raw=concluirModelo(modeloDeVenda(source,company,888,number,random,stamp),company,"9","01","");
 const doc=parseXml(raw),root=doc.documentElement,inf=one(root,"infNFe"),ide=one(inf,"ide"),dest=one(inf,"dest"),det=one(inf,"det"),p=one(det,"prod"),im=one(det,"imposto"),tot=one(inf,"total"),tax=one(tot,"ICMSTot"),gg=one(one(im,"IBSCBS"),"gIBSCBS"),itt=one(tot,"IBSCBSTot"),ig=one(itt,"gIBS");
 put(ide,"tpAmb","2");put(ide,"verProc","Rodrinox 1");put(dest,"xNome","NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL");
 put(p,"xProd","NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL");
 for(const k of ["qCom","qTrib"])put(p,k,dec(qty,4));
 for(const k of ["vUnCom","vUnTrib"])put(p,k,dec(price));put(p,"vProd",dec(gross));
 // Approximate IBPT is not a computed tax; remove obsolete historical value in test.
 del(im,"vTotTrib");del(tax,"vTotTrib");
 const ii=one(one(im,"ICMS"),"ICMS00");put(ii,"vBC",dec(gross));put(ii,"vICMS",dec(icms));put(one(one(im,"IPI"),"IPITrib"),"vBC",dec(gross));
 put(gg,"vBC",dec(bc));put(one(gg,"gIBSUF"),"vIBSUF",dec(ibuf));put(one(gg,"gIBSMun"),"vIBSMun",dec(ibmun));put(gg,"vIBS",dec(ib));put(one(gg,"gCBS"),"vCBS",dec(cb));
 for(const [k,val] of [["vBC",gross],["vICMS",icms],["vProd",gross],["vNF",gross]])put(tax,k,dec(val));
 put(itt,"vBCIBSCBS",dec(bc));put(one(ig,"gIBSUF"),"vIBSUF",dec(ibuf));put(one(ig,"gIBSMun"),"vIBSMun",dec(ibmun));put(ig,"vIBS",dec(ib));put(one(itt,"gCBS"),"vCBS",dec(cb));put(tot,"vNFTot",dec(gross));
 put(one(one(inf,"pag"),"detPag"),"vPag",dec(gross));
 const result=testInvoice(new XMLSerializer().serializeToString(root),company);
 return {...result,numero:number,valor:dec(gross),tributos:{icms:dec(icms),baseIBSCBS:dec(bc),ibs:dec(ib),cbs:dec(cb)},sku:ref.sku};
}
