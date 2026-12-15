import {test} from "node:test";
import assert from "node:assert/strict";
import {extrairDadosRemessaPdf,chaveDanfeRemessa} from "../src/oficina/leitura-remessa-pdf.js";
const chave="2926 1242 5916 5105 3506 5500 2000 0000 0318 4554 8804";
const cnpj="26764054000117";
const linha=(codigo,qtd)=> codigo+" Cilindro N3 PARA REST 159070-159001 73269090 050 6.915 UN "+qtd+" 26.689,6500 0,00 26.689,65 0,00 0,00 0,00 0,00 0,00";
const danfe=(itens)=> "RECEBEMOS DE (ARCOS DOURADOS COMERCIO DE ALIMENTOS SA) OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO. Emissão : 03/12/2026 Dest/Reme: RODRIGO BATISTA DO NASCIMENTO CHAVE DE ACESSO "+chave+" REMESSA PARA CONSERTO DESTINATÁRIO / REMETENTE NOME / RAZÃO SOCIAL CPF / CNPJ DATA DA EMISSÃO RODRIGO BATISTA DO NASCIMENTO 26.764.054/0001-17 03/12/2026 FATURA CÁLCULO DO IMPOSTO DADOS DOS PRODUTOS / SERVIÇOS CÓDIGO DESCRIÇÃO DO PRODUTOS / SERVIÇOS NCM / SH CST CFOP UNID QTDE VLR UNITÁRIO DESC. VLR TOTAL B. CALC. ICM VLR ICMS VLR IPI ICMS IPI "+itens+" CÁLCULO DO ISSQN";
test("Extrai DANFE de remessa, incluindo quantidades reais e múltiplos itens",()=>{
 const d=extrairDadosRemessaPdf(danfe(linha("6400015443","1,0000")+" "+linha("ABC-2","2,5000")),cnpj);
 assert.equal(d.numero,"3");assert.equal(d.data,"2026-12-03");
 assert.equal(d.pessoa,"ARCOS DOURADOS COMERCIO DE ALIMENTOS SA");
 assert.equal(d.chaveEntrada,chave.replace(/ /g,""));
 assert.equal(d.itensRemessa,"6400015443;1.0000\nABC-2;2.5000");
});
test("Recusa leitura incompleta, destinatário incorreto, chave inválida e item não reconhecido",()=>{
 assert.throws(()=>extrairDadosRemessaPdf("",cnpj));
 assert.throws(()=>extrairDadosRemessaPdf(danfe(linha("ABC","1,0000")),"00000000000000"));
 assert.equal(chaveDanfeRemessa(chave.slice(0,-1)+"9"),"");
 assert.throws(()=>extrairDadosRemessaPdf(danfe(linha("ABC","1,0000")+" ITEM SEM QUANTIDADE"),cnpj));
 assert.throws(()=>extrairDadosRemessaPdf(danfe(linha("ABC","1,0000").replace("6.915","6.102")),cnpj));
});
