import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runInNewContext} from "node:vm";
import {lerComprovanteMunicipal,pdfMunicipal,validarPedido,pedidoCancelamento,lerCancelamento,montarNfseOficial} from "../src/oficina/nfse-oficial.js";

const n={os:8,numero:"41",codigo:"ABC",im:"1234",cnpj:"11222333000181",estado:"Autorizado",valor:"100.00"};
const b={os:"8",numero:"41",codigo:"ABC",motivo:"2",justificativa:"O serviço não foi prestado.",confirmar:true};
const nota={...n,cancelamento:validarPedido(n,b)};
test("o Giss precisa confirmar número, verificação, cidade e valor antes de baixar o PDF",async()=>{
 const conteudo={idCliente:3525904,numeroNota:41,codigoVerificador:"ABC",valorServico:100,id:27};
 const fetchPdf=async(url,opts)=>{
   assert.equal(opts.redirect,"error");
   if(opts.method==="POST"){
     assert.equal(JSON.parse(opts.body).documento,n.cnpj);
     return Response.json({conteudo});
   }
   assert.match(url,/pdf\/3525904\/27\/codigo-verificacao\/ABC$/);
   return new Response("%PDF-1.4\n%%EOF",{headers:{"content-type":"application/pdf"}});
 };
 assert.equal((await pdfMunicipal(n,fetchPdf)).toString(),"%PDF-1.4\n%%EOF");
 for(const dados of [{numero:"42"},{codigo:"ZXY"},{valor:"100.01"}])
   await assert.rejects(pdfMunicipal({...n,...dados},fetchPdf),{status:502});
 await assert.rejects(pdfMunicipal(n,async(url,opts)=>opts.method?fetchPdf(url,opts):new Response("falha")),{status:502});
});
test("cancelamento exige confirmação exata, motivo e documento ativo sem pedido pendente",()=>{
 for(const dados of [{os:"7"},{numero:"40"},{codigo:"AB"},{confirmar:"true"},{motivo:""},{justificativa:"erro"}])
   assert.throws(()=>validarPedido(n,{...b,...dados}),{status:422});
 assert.throws(()=>validarPedido({...n,estado:"Cancelado"},b));
 assert.throws(()=>validarPedido(nota,b),{status:409});
});
test("as rotas impedem cancelamento por emissor sem permissão de administração",async()=>{
 const routes={};
 montarNfseOficial({get(){},post(path,handler){routes[path]=handler;}},fn=>fn,"/test");
 assert.equal(Object.keys(routes).length,3);
 for(const handler of Object.values(routes)){
  let code;
  await handler({fiscalAccess:{emitir:true},usuario:{perfil:"colaborador"}},{status(c){code=c;return this;},json(){}});
  assert.equal(code,403);
 }
});
test("pedido assinado e confirmação municipal inequívoca do mesmo documento",t=>{
 const dir=mkdtempSync(join(tmpdir(),"nfse-oficial-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=Simulador","-keyout","key","-out","cert"],{cwd:dir,stdio:"ignore"});
 const xml=pedidoCancelamento(n,"2",{key:readFileSync(join(dir,"key")),leaf:readFileSync(join(dir,"cert"),"utf8")});
 assert.match(xml,/Reference URI="#C41"/);
 const inf=xml.match(/<t:InfPedidoCancelamento .*?<\/t:InfPedidoCancelamento>/s)[0];
 const conf='<t:NfseCancelamento><t:Confirmacao><t:Pedido>'+inf+'</t:Pedido><t:DataHora>2026-11-17T09:10:00-03:00</t:DataHora></t:Confirmacao></t:NfseCancelamento>';
 const resposta=x=>'<p:CancelarNfseResposta xmlns:p="http://www.giss.com.br/cancelar-nfse-resposta-v2_04.xsd" xmlns:t="http://www.giss.com.br/tipos-v2_04.xsd">'+x+'</p:CancelarNfseResposta>';
 const ok=resposta('<p:RetCancelamento>'+conf+'</p:RetCancelamento>');
 assert.equal(lerCancelamento(ok,nota).estado,"confirmado");
 assert.equal(lerCancelamento(resposta("<t:MensagemRetorno><t:Codigo>E123</t:Codigo><t:Mensagem>Prazo encerrado</t:Mensagem></t:MensagemRetorno>"),nota).estado,"recusado");
 for(const x of [resposta(""),ok.replace(">41<",">42<"),ok.replace(n.cnpj,"00000000000000"),ok.replace("3525904","3304557"),ok.replace("2026-11-17","invalido")])
   assert.throws(()=>lerCancelamento(x,nota),{status:502});
 const consulta='<p:ConsultarNfseRpsResposta xmlns:p="http://www.giss.com.br/consultar-nfse-rps-resposta-v2_04.xsd" xmlns:t="http://www.giss.com.br/tipos-v2_04.xsd"><t:CompNfse>'+conf+'</t:CompNfse></p:ConsultarNfseRpsResposta>';
 assert.equal(lerCancelamento(consulta,nota,true).estado,"confirmado");
});
test("a linha da OS alterna entre revisão, consulta e arquivos, sem botão para reemitir nota autorizada",()=>{
 const js=readFileSync(new URL("../public/emissao-notas.js",import.meta.url),"utf8");
 const ctx={env:"producao",root:"/api",fiscalAccess:{emitir:true,administrar:true},esc:String,normalize:x=>x.toLowerCase()};
 const render=runInNewContext(js.slice(js.indexOf("function stateOf"),js.indexOf("function allFiscalRows"))+
  js.slice(js.indexOf("function osRow"),js.indexOf("function resumoNfse"))+";x=>nfseControles(osRow(x))",ctx);
 const doc={id:77,tipo:"NFS-e",os:8,solicitacao:{origem:"contas-receber"},temGiss:true};
 assert.match(render({...doc,estado:"Rascunho"}),/Revisar e emitir/);
 assert.match(render({...doc,estado:"Em processamento"}),/Consultar RPS/);
 const autorizada={...doc,estado:"Autorizado",protocolo:"ABC"};
 assert.match(render(autorizada),/77\/pdf.*Baixar PDF.*77\/xml.*Cancelar NFS-e/);
 assert.doesNotMatch(render(autorizada),/Revisar e emitir/);
 assert.match(render({...autorizada,giss:{cancelamento:{estado:"pendente"}}}),/Consultar cancelamento/);
 assert.doesNotMatch(render({...autorizada,estado:"Cancelado"}),/Cancelar NFS-e/);
 ctx.fiscalAccess.administrar=false;
 assert.doesNotMatch(render(autorizada),/Cancelar NFS-e/);
});

test("Jundiaí: evento resumido só confirma com XML municipal completo e RPS cancelado",()=>{
 const fiscal={...nota,rps:{numero:"7",serie:"NFSe"},tomador:"00000000000191"};
 const xml=`<CompNfse xmlns="http://www.giss.com.br/tipos-v2_04.xsd"><Nfse><InfNfse>
 <Numero>41</Numero><CodigoVerificacao>ABC</CodigoVerificacao>
 <OrgaoGerador><CodigoMunicipio>3525904</CodigoMunicipio></OrgaoGerador>
 <DeclaracaoPrestacaoServico><InfDeclaracaoPrestacaoServico>
 <Rps><IdentificacaoRps><Numero>7</Numero><Serie>NFSe</Serie><Tipo>1</Tipo></IdentificacaoRps><Status>2</Status></Rps>
 <Servico><Valores><ValorServicos>100.00</ValorServicos></Valores></Servico>
 <Prestador><CpfCnpj><Cnpj>11222333000181</Cnpj></CpfCnpj><InscricaoMunicipal>1234</InscricaoMunicipal></Prestador>
 <TomadorServico><IdentificacaoTomador><CpfCnpj><Cnpj>00000000000191</Cnpj></CpfCnpj></IdentificacaoTomador></TomadorServico>
 </InfDeclaracaoPrestacaoServico></DeclaracaoPrestacaoServico></InfNfse></Nfse>
 <NfseCancelamento><Confirmacao><Pedido><InfPedidoCancelamento>
 <IdentificacaoNfse><Numero>41</Numero><CpfCnpj><Cnpj>11222333000181</Cnpj></CpfCnpj><CodigoMunicipio>0</CodigoMunicipio></IdentificacaoNfse>
 <CodigoCancelamento>0</CodigoCancelamento></InfPedidoCancelamento></Pedido>
 <DataHora>2026-12-20T07:25:56.756-03:00</DataHora></Confirmacao></NfseCancelamento></CompNfse>`;
 assert.equal(lerComprovanteMunicipal(xml,fiscal).estado,"confirmado");
 for(const campo of ["ABC","3525904","100.00","1234",fiscal.tomador,fiscal.cnpj,"<Status>2","<Numero>7","<Serie>NFSe","<Numero>41","<IdentificacaoNfse><Numero>41","<CodigoMunicipio>0","<CodigoCancelamento>0","<DataHora>","<NfseCancelamento>"]){
   assert.throws(()=>lerComprovanteMunicipal(xml.replace(campo,campo==="<NfseCancelamento>"?"<NfseCancelamento><Confirmacao/>":campo+"9"),fiscal),campo);
 }
 assert.throws(()=>lerCancelamento('<p:ConsultarNfseRpsResposta xmlns:p="http://www.giss.com.br/consultar-nfse-rps-resposta-v2_04.xsd">'+xml+'</p:ConsultarNfseRpsResposta>',fiscal,true));
});
