import test from "node:test";
import assert from "node:assert/strict";
import { digitoChave, notaProducao, modeloDeVenda, concluirModelo } from "../src/nfe-producao.js";
import { parseXml, processProduction, testInvoice } from "../src/nfe-homologacao.js";
import { prepararBaixa } from "../src/erp-baixas.js";

const ns="http://www.portalfiscal.inf.br/nfe",cnpj="11111111000191";
const base="352612"+cnpj+"55001000000001112345678",dv=digitoChave(base),key=base+dv;
const invoice='<NFe xmlns="'+ns+'"><infNFe Id="NFe'+key+'" versao="4.00"><ide><cUF>35</cUF><cNF>12345678</cNF><natOp>VENDA</natOp><mod>55</mod><serie>1</serie><nNF>1</nNF><dhEmi>2026-12-09T10:00:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><tpEmis>1</tpEmis><cDV>'+dv+'</cDV><tpAmb>1</tpAmb><finNFe>1</finNFe><procEmi>0</procEmi><verProc>teste</verProc></ide><emit><CNPJ>'+cnpj+'</CNPJ><enderEmit><UF>SP</UF></enderEmit></emit><dest><CNPJ>'+cnpj+'</CNPJ><xNome>Cliente fictício</xNome></dest><det><prod><xProd>Item fictício</xProd></prod></det><total><ICMSTot><vNF>10.00</vNF></ICMSTot></total><transp/><pag/><cobr><fat/></cobr></infNFe></NFe>';
const src='<nfeProc xmlns="'+ns+'">'+invoice+'<protNFe><infProt><chNFe>'+key+'</chNFe><tpAmb>1</tpAmb><cStat>100</cStat></infProt></protNFe></nfeProc>';
test("produção revisa a nota e rejeita outro ambiente, emitente ou número",()=>{
  assert.equal(notaProducao(invoice,cnpj).valor,"10.00");
  assert.throws(()=>notaProducao(invoice.replace("<tpAmb>1","<tpAmb>2"),cnpj));
  assert.throws(()=>notaProducao(invoice.replace("<nNF>1","<nNF>3"),cnpj));
  assert.throws(()=>notaProducao(invoice,"22222222000100"));
  assert.throws(()=>testInvoice(invoice,cnpj));
  const nova=concluirModelo(modeloDeVenda(src,cnpj,1,2,"87654321","2026-12-10T10:00:00-03:00"),cnpj,"9","01","entrega combinada");
  assert.equal(notaProducao(nova,cnpj).numero,2);assert.match(nova,/entrega combinada/);assert.doesNotMatch(nova,/protNFe|<cobr>/);
});
test("consulta em produção nunca transmite, envio exige o retorno 217", async()=>{
  for(const [enviar,codigo,esperado] of [[false,"217",["consulta"]],[true,"108",["consulta"]],[true,"217",["consulta","autorizar"]]]){
    const calls=[];
    const result=await processProduction(invoice,key,null,enviar,async(op,xml)=>{
      calls.push(op);assert.match(xml,/<tpAmb>1<\/tpAmb>/);
      return parseXml('<ret xmlns="'+ns+'"><tpAmb>1</tpAmb><cStat>'+(op==="consulta"?codigo:"225")+'</cStat></ret>').documentElement;
    });
    assert.deepEqual(calls,esperado);assert.equal(result.autorizada,false);
  }
});
test("baixa parcial e total usam centavos e registram D/C sem exceder o saldo",()=>{
  const c=["Situação","Valor documento","Valor pago","Data liquidação","Conta financeira","Fornecedor"], b=["Data","Tipo","Valor","Histórico"];
  const row=["aberto","1.000,01","0,00","","","Fornecedor"];
  const p=prepararBaixa("contas_pagar",c,row,"900,00","2026-12-09","Banco",b);
  assert.deepEqual(p.dados.slice(0,3),["parcial","1.000,01","900,00"]);assert.equal(p.caixa[1],"D");
  assert.equal(prepararBaixa("contas_pagar",c,p.dados,"100,02","2026-12-09","Banco",b),null);
  assert.equal(prepararBaixa("contas_pagar",c,p.dados,"100,01","2026-12-09","Banco",b).dados[0],"pago");
});


test("cancelamento consultado exige evento oficial da mesma chave e ambiente", async () => {
  const {cancelamentoConsultado} = await import("../src/nfe-producao.js");
  const {parseXml} = await import("../src/nfe-homologacao.js");
  const key = "1".repeat(44);
  const xml = `<retConsSitNFe xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>1</tpAmb><cStat>101</cStat><chNFe>${key}</chNFe><xMotivo>Cancelada</xMotivo><procEventoNFe><retEvento><infEvento><chNFe>${key}</chNFe><tpAmb>1</tpAmb><tpEvento>110111</tpEvento><cStat>135</cStat><nProt>100000000000001</nProt></infEvento></retEvento></procEventoNFe></retConsSitNFe>`;
  const verifica = (x, k=key) => cancelamentoConsultado(parseXml(x).documentElement,k);
  assert.equal(verifica(xml).protocolo,"100000000000001");
  assert.equal(verifica(xml,"2".repeat(44)),null);
  assert.equal(verifica(xml.replace("110111","110110")),null);
  assert.equal(verifica(xml.replace("<tpAmb>1","<tpAmb>2")),null);
});
