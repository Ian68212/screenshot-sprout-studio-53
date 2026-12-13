import test from "node:test";
import assert from "node:assert/strict";
import { digitoChave } from "../src/nfe-producao.js";
import { parseXml } from "../src/nfe-homologacao.js";
import { gerarVendaTeste, referenciaFiscal } from "../src/nfe-venda-teste.js";
import { danfeConferencia, lerDanfe, barcode128 } from "../src/nfe-danfe.js";
import { eventoXml, respostaEvento } from "../src/nfe-eventos-central.js";
import { PDFDocument } from "pdf-lib";

const cnpj="11111111000191",dest="22222222000191",ns="http://www.portalfiscal.inf.br/nfe";
const base="352609"+cnpj+"55001000000404180620965",key=base+digitoChave(base);
const source='<nfeProc xmlns="'+ns+'" versao="4.00"><NFe><infNFe versao="4.00" Id="NFe'+key+'"><ide><cUF>35</cUF><cNF>80620965</cNF><natOp>Venda de Mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>404</nNF><dhEmi>2026-09-15T17:02:31-03:00</dhEmi><tpNF>1</tpNF><idDest>2</idDest><cMunFG>3525904</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>'+key.at(-1)+'</cDV><tpAmb>1</tpAmb><finNFe>1</finNFe><indFinal>0</indFinal><indPres>9</indPres><procEmi>0</procEmi><verProc>Teste</verProc></ide><emit><CNPJ>'+cnpj+'</CNPJ><xNome>EMITENTE FICTICIO</xNome><enderEmit><xLgr>Rua Teste</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3525904</cMun><xMun>Jundiai</xMun><UF>SP</UF><CEP>13200000</CEP></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit><dest><CNPJ>'+dest+'</CNPJ><xNome>DESTINATARIO FICTICIO</xNome><enderDest><xLgr>Rua Teste</xLgr><nro>2</nro><xBairro>Centro</xBairro><cMun>3302403</cMun><xMun>Macae</xMun><UF>RJ</UF><CEP>27900000</CEP></enderDest><indIEDest>1</indIEDest><IE>12345678</IE></dest><det nItem="1"><prod><cProd>SKU-TESTE</cProd><cEAN>SEM GTIN</cEAN><xProd>PRODUTO FICTICIO</xProd><NCM>94038900</NCM><CEST>2806100</CEST><CFOP>6101</CFOP><uCom>Pc</uCom><qCom>1.0000</qCom><vUnCom>379.23</vUnCom><vProd>379.23</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>Pc</uTrib><qTrib>1.0000</qTrib><vUnTrib>379.23</vUnTrib><indTot>1</indTot></prod><imposto><vTotTrib>97.96</vTotTrib><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>0</modBC><vBC>379.23</vBC><pICMS>12.0000</pICMS><vICMS>45.51</vICMS></ICMS00></ICMS><IPI><cEnq>999</cEnq><IPITrib><CST>99</CST><vBC>379.23</vBC><pIPI>0.0000</pIPI><vIPI>0.00</vIPI></IPITrib></IPI><PIS><PISOutr><CST>49</CST><vBC>0.00</vBC><pPIS>0.6500</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSAliq><CST>01</CST><vBC>0.00</vBC><pCOFINS>3.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSAliq></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>333.72</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.33</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.33</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>3.00</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><total><ICMSTot><vBC>379.23</vBC><vICMS>45.51</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>379.23</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>379.23</vNF><vTotTrib>97.96</vTotTrib></ICMSTot><IBSCBSTot><vBCIBSCBS>333.72</vBCIBSCBS><gIBS><gIBSUF><vIBSUF>0.33</vIBSUF></gIBSUF><gIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.33</vIBS></gIBS><gCBS><vCBS>3.00</vCBS></gCBS></IBSCBSTot><vNFTot>379.23</vNFTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>379.23</vPag></detPag></pag></infNFe></NFe><protNFe><infProt><tpAmb>1</tpAmb><chNFe>'+key+'</chNFe><dhRecbto>2026-09-15T17:02:32-03:00</dhRecbto><nProt>135260000000001</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
const product={sku:"SKU-TESTE",unidade:"UN",ficha:{ncm:"9403.89.00",cest:"28.061.00"}},body={sku:"SKU-TESTE",documento:dest,quantidade:"1",preco:"379,23",confirmar:true};
test("venda de teste reproduz valores, cria chave nova e separa ambiente",()=>{
 assert.equal(key.length,44);assert.equal(referenciaFiscal(source,cnpj).sku,"SKU-TESTE");
 const d=gerarVendaTeste(source,cnpj,product,body,991,new Date("2026-12-12T12:00:00Z"),"12345678");
 assert.equal(d.valor,"379.23");assert.deepEqual(d.tributos,{icms:"45.51",baseIBSCBS:"333.72",ibs:"0.33",cbs:"3.00"});
 assert.notEqual(d.key,key);assert.match(d.xml,/<tpAmb>2<\/tpAmb>/);assert.doesNotMatch(d.xml,/<protNFe/);
 assert.equal(parseXml(d.xml).documentElement.localName,"NFe");
 const d2=gerarVendaTeste(source,cnpj,product,{...body,quantidade:"2"},992,new Date("2026-12-12T12:00:00Z"),"12345678");
 assert.equal(d2.valor,"758.46");assert.equal(d2.tributos.icms,"91.02");
});
test("bloqueia divergências fiscais e troca de destinatário",()=>{
 assert.throws(()=>gerarVendaTeste(source,cnpj,{...product,ficha:{ncm:"12345678"}},body,1),/NCM divergente/);
 assert.throws(()=>gerarVendaTeste(source,cnpj,product,{...body,documento:cnpj},1),/destinatário/);
 assert.throws(()=>gerarVendaTeste(source,cnpj,product,{...body,confirmar:false},1),/Confirme/);
 assert.throws(()=>gerarVendaTeste(source.replace("<vFrete>0.00","<vFrete>10.00"),cnpj,product,body,1),/frete/);
});
test("DANFE de conferência exige protocolo e produz PDF A4",async()=>{
 assert.equal(lerDanfe(source,cnpj).key,key);
 assert.throws(()=>lerDanfe(source.replace("<cStat>100","<cStat>999"),cnpj),/protocolo/);
 const code=barcode128(key);assert.match(code,/^[1-4]+$/);assert.equal([...code].reduce((s,x)=>s+Number(x),0),277);
 const bytes=await danfeConferencia(source,cnpj);assert.equal(bytes.subarray(0,5).toString(),"%PDF-");
 const doc=await PDFDocument.load(bytes);assert.ok(doc.getPageCount()>=1);assert.ok(Math.abs(doc.getPage(0).getWidth()-595.28)<.01);
});
test("evento fiscal exige protocolo, identifica ambiente e valida retorno",()=>{
 const d=eventoXml({chave:key,cnpj,ambiente:"2",tipo:"110111",sequencia:1,protocolo:"135260000000001",justificativa:"Operacao ficticia cancelada para teste"},new Date("2026-12-12T12:00:00Z"));
 assert.match(d.id,/^ID110111\d{46}$/);assert.match(d.xml,/<tpAmb>2<\/tpAmb>/);
 assert.throws(()=>eventoXml({chave:key,cnpj,ambiente:"2",tipo:"110111",sequencia:1,protocolo:"",justificativa:"Operacao ficticia cancelada"}),/protocolo/);
 const ret='<retEnvEvento xmlns="'+ns+'"><cStat>128</cStat><retEvento><infEvento><tpAmb>2</tpAmb><chNFe>'+key+'</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><cStat>135</cStat><nProt>135260000000002</nProt><xMotivo>Registrado</xMotivo></infEvento></retEvento></retEnvEvento>';
 assert.equal(respostaEvento(parseXml(ret).documentElement,{chave:key,ambiente:"2",tipo:"110111",sequencia:1}).aceito,true);
 assert.throws(()=>respostaEvento(parseXml(ret).documentElement,{chave:key,ambiente:"1",tipo:"110111",sequencia:1}),/não vinculada/);
});
