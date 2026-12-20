import test from "node:test";
import assert from "node:assert/strict";
import {dividir,invoice,concluir,stock} from "../src/venda-rapida.js";
import {naturezaPadrao,regraNaturezaPadrao,TIPOS_NATUREZA} from "../src/fiscal-naturezas-model.js";
import {parseXml} from "../src/nfe-homologacao.js";
const NS = "http://www.portalfiscal.inf.br/nfe", company = "12345678000195", actor = { id: 7, ip: "127.0.0.1" };
const issuer = `<emit xmlns="${NS}"><CNPJ>${company}</CNPJ><xNome>Indústria de Teste</xNome><enderEmit><xLgr>Rua Teste</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit>`;
test("parcelas preservam centavos e o último dia de meses curtos",()=>{
 assert.deepEqual(dividir(100,3,"2028-01-31"),[{data:"2028-01-31",valor:34},{data:"2028-02-29",valor:33},{data:"2028-03-31",valor:33}]);
 assert.throws(()=>dividir(1,2,"2026-01-01"));
 assert.throws(()=>dividir(100,1,"2026-02-30"));
});
function sale(){
 return {id:"4b85d90f-99bd-4cda-983b-e6c1862ea240",autor:7,cliente:{nome:"Cliente de Teste",documento:"00000000000191",ie:"123456789",cep:"01001000",uf:"SP",cidade:"São Paulo",codigoMunicipio:"3550308",bairro:"Centro",endereco:"Rua Destino",numero:"10"},
 dia:"2026-12-13",hora:"10:25:30",itens:[{codigo:"KIT",nome:"Kit industrial",unidade:"UN",qtd:2,preco:5000,ncm:"94038900",origem:"0"}],total:9900,desconto:100,forma:"Cartão de crédito",parcelas:dividir(9900,1,"2026-12-13")};
}
test("NF-e de produto usa natureza padrão, desconto, numeração e cartão externo",async()=>{
  const config = naturezaPadrao(); Object.assign(config, { descricao: "Natureza da revisão um", crt: "3", presenca: "1", informacoesFisco: "Informação fiscal da natureza [NUMERO_NF].", informacoesComplementares: "Operação [NATUREZA_OPERACAO]." });
  const rule = (id, changes) => ({ ...regraNaturezaPadrao(id), situacao: "01", composicaoBase: "produto", base: "100", aliquota: "0", ...changes });
  config.regras.icms = [rule("icms", { cfop: "5101", situacao: "00", aliquota: "18", modalidadeBase: "3" })];
  config.regras.pis = [rule("pis", { aliquota: "0.65" })]; config.regras.cofins = [rule("cofins", { aliquota: "3" })];
 let xml;
 const run=async(sql,args)=>{
  if(sql.includes("rp_fiscal_natureza_padroes"))return [{dados:JSON.stringify(Object.fromEntries(TIPOS_NATUREZA.map(k=>[k,k==="Venda"?10:null])))}];
  if(sql.includes("rp_fiscal_natureza"))return [{id:10,natureza:10,versao:1,dados:JSON.stringify(config)}];
  if(sql.startsWith("INSERT INTO rp_nfe_producao"))xml=args[5];
  return [];
 };
 const v=sale();
 const key=await invoice(run,v,company,{series:new Map([[1,500]])},async()=>({xml:issuer}),async()=>{});
 assert.equal(key.length,44);
 const val=t=>parseXml(xml).getElementsByTagNameNS(NS,t)[0]?.textContent;
 assert.equal(val("nNF"),"501");assert.equal(val("vNF"),"99.00");assert.equal(val("tpIntegra"),"2");
});
for(const status of ["Autorizado","Em processamento","Recusado","Sem protocolo"]){
 test("Giss "+status+" · conclusão idempotente",async()=>{
  const v={...sale(),tipo:"servico",pago:true,conta:"Caixa [CB-1]"},row={id:v.id,dados:JSON.stringify(v),estado:"pendente",ref:"1"};
  const cols=["cliente","numero","formaPagamento","emissao","vencimento","valor","recebido","situacao","dataRecebimento"];
  const sch={caixa:["Data","Tipo","Valor","Histórico"],cols:["Cliente","Número documento","Conta financeira","Emissão","Vencimento","Valor documento","Valor recebido","Situação","Data liquidação"],map:Object.fromEntries(cols.map((k,i)=>[k,i]))},titles=[];
  const run=async(sql,args)=>{
   if(sql.includes("FROM rp_fin_conta"))return [{id:1,nome:"Caixa",ativa:1,data_inicial:"2020-01-01"}];
   if(sql.includes("caixa_bancos"))return {};
   if(sql.startsWith("SELECT * FROM rp_venda_rapida"))return [row];
   if(sql.includes("FROM rp_nfse_avulsa"))return [{estado:status==="Sem protocolo"?"Autorizado":status,numero:"99",temXml:true,protocolo:status==="Sem protocolo"?null:"X"}];
   if(sql.includes("INSERT INTO rp_erp_registro")){titles.push(JSON.parse(args[0]));return {insertId:1}}
   if(sql.startsWith("UPDATE rp_venda_rapida"))row.estado=args[0];
   assert.ok(!sql.includes("UPDATE rp_erp_registro"));
  };
  for(let i=0;i<2;i++)await concluir(run,row,sch,{usuario:actor});
  assert.equal(titles.length,status==="Autorizado"?1:0);
  if(titles.length)assert.deepEqual(titles[0].slice(5),["99,00","99,00","pago","13/12/2026"]);
 });
}
test("reserva só o saldo livre, baixa após autorização e mantém os lotes",async()=>{
 const v=sale();v.itens[0].id=12;
 const writes=[];
 const db=async(sql,args)=>{
  if(sql.includes("SELECT dados FROM ind_registro"))return [{dados:JSON.stringify({fontes:[{n:30000}]})}];
  writes.push([sql,args]);return [];
 };
 let saldo=30000;
 const deps={saldo:async()=>({saldo,codigo:"KIT",unidade:"UN"}),reserva:async()=>10000,gravar:async(db,m,n)=>{saldo=n}};
 await stock(db,v,false,deps);
 assert.equal(saldo,30000);
 assert.equal(writes.filter(([s])=>s.includes("INSERT INTO rp_venda_reserva")).length,1);
 await stock(db,v,true,deps);
 assert.equal(saldo,10000);
 assert.equal(v.itens[0].lotes[0].n,20000);
 await assert.rejects(stock(db,v,false,deps),/saldo livre/);
});

test("Venda Rápida no portal usa o controlador fiscal externo e respeita a CSP",async()=>{
 const {readFile}=await import("node:fs/promises");
 const load=file=>readFile(new URL("../public/"+file,import.meta.url),"utf8");
 const [page,controller,shell,menu]=await Promise.all(["venda-rapida.html","venda-rapida.js","homologacao/homologacao.js","menu-organizacao.js"].map(load));
 assert.match(menu,/dataset.module="venda-rapida"/);
 assert.match(shell,/"venda-rapida":\s*\{url:"\/colaborador\/venda-rapida\.html/);
 const admin=await load("painel/homologacao/colaborador-base.js");
 assert.match(admin,/frame.src="\/colaborador\/venda-rapida\.html/);
 assert.match(admin,/addEventListener\("hashchange",sincronizarVendaRapida\)/);
 assert.match(page,/<script defer src="venda-rapida\.js/);
 assert.doesNotMatch(page,/\son\w+=|<script>|localStorage|simulação local/i);
 for(const [,id] of controller.matchAll(/\$\("([\w-]+)"\)/g))assert.ok(page.includes('id="'+id+'"'),id);
});
