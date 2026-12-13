import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { danfePadrao } from "../src/nfe-danfe-padrao.js";
import { validarInformacoesEmpresa } from "../src/fiscal-danfe-empresa.js";

const key="35261212345678000195550010000004781123456789";
const company="12345678000195";
function fixture(){
return ('<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe__KEY__" versao="4.00">'+
'<ide><tpAmb>1</tpAmb><tpNF>1</tpNF><mod>55</mod><nNF>478</nNF><serie>1</serie><natOp>Venda de Mercadoria</natOp><dhEmi>2026-12-13T09:15:00-03:00</dhEmi><dhSaiEnt>2026-12-13T09:16:00-03:00</dhSaiEnt></ide>'+
'<emit><CNPJ>'+company+'</CNPJ><xNome>INDUSTRIA TESTE</xNome><xFant>EMPRESA TESTE</xFant><IE>123456789012</IE><CRT>3</CRT><enderEmit><xLgr>Rua Industrial</xLgr><nro>10</nro><xBairro>Centro</xBairro><xMun>Jundiai</xMun><UF>SP</UF><CEP>13205005</CEP></enderEmit></emit>'+
'<dest><CNPJ>00000000000191</CNPJ><xNome>DESTINATARIO TESTE</xNome><enderDest><xLgr>Rua Cliente</xLgr><nro>33</nro><xBairro>Centro</xBairro><xMun>Caruaru</xMun><UF>PE</UF><CEP>55014000</CEP></enderDest></dest>'+
'<det><prod><cProd>ABC1</cProd><xProd>Produto de teste para DANFE com descricao extensa</xProd><NCM>94038900</NCM><CFOP>6101</CFOP><uCom>Pc</uCom><qCom>1.0000</qCom><vUnCom>354.42</vUnCom><vProd>354.42</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>354.42</vBC><pICMS>7.0000</pICMS><vICMS>24.81</vICMS></ICMS00></ICMS></imposto></det>'+
'<total><ICMSTot><vBC>354.42</vBC><vICMS>24.81</vICMS><vBCST>0.00</vBCST><vST>0.00</vST><vProd>354.42</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vOutro>0.00</vOutro><vIPI>0.00</vIPI><vNF>354.42</vNF></ICMSTot></total>'+
'<cobr><dup><nDup>001</nDup><dVenc>2026-12-30</dVenc><vDup>354.42</vDup></dup></cobr>'+
'<transp><modFrete>9</modFrete></transp><infAdic><infCpl>Informacoes complementares de teste.</infCpl></infAdic></infNFe></NFe>'+
'<protNFe><infProt><tpAmb>1</tpAmb><chNFe>__KEY__</chNFe><cStat>100</cStat><nProt>135265503876103</nProt><dhRecbto>2026-12-13T09:17:00-03:00</dhRecbto></infProt></protNFe></nfeProc>').replaceAll("__KEY__",key);
}
test("perfil de apresentação não aceita alterações de documentos fiscais",()=>{
 const good=validarInformacoesEmpresa({nomeExibicao:"Rodrinox",telefone:"(11) 4000-0000",email:"contato@example.com",site:"example.com",rodape:"Atendimento industrial"});
 assert.equal(good.nomeExibicao,"Rodrinox");
 assert.equal(validarInformacoesEmpresa({...good,cnpj:"99999999999999"}),null);
 assert.equal(validarInformacoesEmpresa({...good,email:"sem-email"}),null);
 assert.equal(validarInformacoesEmpresa({...good,rodape:"x".repeat(301)}),null);
});
test("DANFE de protocolo autorizado usa dimensões do PDF mestre e modelo personalizado",async()=>{
 const bytes=await danfePadrao(fixture(),company,{informacoes:{nomeExibicao:"EMPRESA TESTE",telefone:"(11) 4000-0000",rodape:"Contato comercial"},canhoto:true});
 assert.equal(bytes.subarray(0,5).toString(),"%PDF-");
 const pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),1);
 const {width,height}=pdf.getPage(0).getSize();assert.equal(width,612);assert.equal(height,792);
 assert(bytes.length>3000);
});
test("DANFE preserva itens em páginas adicionais com numeração de folhas",async()=>{
 const original=fixture();
 const item=original.match(/<det>.*?<\/det>/)?.[0];assert(item);
 const xml=original.replace(item,item.repeat(24));
 const bytes=await danfePadrao(xml,company,{informacoes:{nomeExibicao:"TESTE MULTIPAGINA"},primeira:0,demais:0});
 const pdf=await PDFDocument.load(bytes);
 assert(pdf.getPageCount()>1);
 for(const p of pdf.getPages()){const {width,height}=p.getSize();assert.equal(width,612);assert.equal(height,792);}
});
test("DANFE exige XML autorizado correspondente ao emitente",async()=>{
 await assert.rejects(danfePadrao(fixture(),"99999999000199"),/DANFE exige/);
});
