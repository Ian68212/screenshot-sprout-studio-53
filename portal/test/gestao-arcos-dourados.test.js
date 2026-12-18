import test from "node:test";
import assert from "node:assert/strict";
import {filtrarArcos,financeiro,gestaoArcos,titulosEfetivosPorFase,projetarNotasFiscais} from "../src/oficina/gestao-arcos-dourados.js";
const row=(id,extra={})=>({id,os:"OS RX-"+id,date:"2026-12-10",origin:"JDI",dest:"CPS",equipment:"Cilindro",order:String(id),status:"Entregue",nf:"",remessa:"",retorno:"",value:0,paid:0,saldo:0,ativos:0,conferir:false,situacaoFinanceira:"Sem lançamento",...extra});
const data=[row(1),row(2,{value:10000,saldo:10000,ativos:1,situacaoFinanceira:"A receber",remessa:"12"}),row(3,{value:20000,paid:20000,ativos:1,situacaoFinanceira:"Pago",nf:"34",retorno:"56"}),row(4,{value:10000,paid:3000,saldo:7000,ativos:1,situacaoFinanceira:"Parcial"})];
test("indicadores reconciliam sem duplicar categorias fiscais",()=>{const r=filtrarArcos(data,{period:0},"2026-12-14");assert.deepEqual(r.indicadores.map(x=>x.quantidade),[4,2,1,3,1,1,1]);assert.equal(r.resumo.valor,40000);assert.equal(r.resumo.recebido,23000);assert.equal(r.resumo.saldo,17000);assert.equal(r.resumo.pendenteNF,17000);});
test("sem lançamento não é paga",()=>{assert.equal(filtrarArcos(data,{period:0,category:2}).total,1);assert.equal(financeiro([],[],{}).situacaoFinanceira,"Sem lançamento");});
test("vínculo duplicado ou ausente exige conferência",()=>{const r=financeiro([{id:1,vinculos:2,modulo:"contas_receber"},{id:null}],[],{});assert.equal(r.situacaoFinanceira,"Conferir");assert.equal(r.value,0);});
test("busca e filtros combinados",()=>{assert.equal(filtrarArcos(data,{period:0,origin:"JDI",search:"cilindro",category:1}).total,2);assert.equal(filtrarArcos(data,{period:0,dest:"ITU"}).total,0);});
test("paginação e exportação integral",()=>{const rows=Array.from({length:14},(_,i)=>row(i+1));const r=filtrarArcos(rows,{period:0,page:2,pageSize:6});assert.equal(r.ordens.length,6);assert.equal(r.paginas,3);assert.equal(r.pageSize,6);assert.equal(filtrarArcos(rows,{period:0,export:"1"}).ordens.length,14);});
test("período exclui datas antigas",()=>{assert.equal(filtrarArcos([row(1,{date:"2025-01-01"}),row(2)],{period:30},"2026-12-14").total,1);});

test("sem acesso financeiro não consulta títulos nem expõe valores",async()=>{
 const queries=[];
 const db=async sql=>{
  queries.push(sql);
  if(sql.startsWith("SELECT o.id"))return [{id:64,fase:"Concluída",sigla:"NIM",dados:JSON.stringify({canal:"rede",tipo:"Evaporador"}),entrada:JSON.stringify({horario:"2026-12-15"}),maquina:null,pedido:null,token:null}];
  return [];
 };
 const r=await gestaoArcos(db,{period:0},{financeiroPermitido:false});
 assert.equal(r.financeiroPermitido,false);
 assert.equal(r.ordens.length,1);
 assert.equal(r.ordens[0].situacaoFinanceira,"Restrito");
 assert.equal(r.ordens[0].value,0);
 assert.equal(queries.some(sql=>sql.includes("of_titulo")),false);
});

test("tamanho de página configurável até 1000",()=>{
 const rows=Array.from({length:1205},(_,i)=>row(i+1));
 const r200=filtrarArcos(rows,{period:0,page:2,pageSize:200});
 assert.equal(r200.ordens.length,200);assert.equal(r200.paginas,7);assert.equal(r200.pageSize,200);
 const r1000=filtrarArcos(rows,{period:0,page:1,pageSize:1000});
 assert.equal(r1000.ordens.length,1000);assert.equal(r1000.paginas,2);assert.equal(r1000.pageSize,1000);
 const limitado=filtrarArcos(rows,{period:0,pageSize:5000});
 assert.equal(limitado.pageSize,1000);assert.equal(limitado.ordens.length,1000);
});

test("títulos só são efetivos após conclusão da OS",()=>{
 const titulos=[{id:1,saldo:2668965,situacao:"Em aberto"}];
 assert.deepEqual(titulosEfetivosPorFase("Rascunho",titulos),[]);
 assert.deepEqual(titulosEfetivosPorFase("Em execução",titulos),[]);
 assert.deepEqual(titulosEfetivosPorFase("Concluída",titulos),titulos);
 assert.deepEqual(titulosEfetivosPorFase("Entregue",titulos),titulos);
});

test("normaliza fase antes de aceitar título efetivo",()=>{
 const t=[{id:1}];
 assert.deepEqual(titulosEfetivosPorFase(" Rascunho ",t),[]);
 assert.deepEqual(titulosEfetivosPorFase("CONCLUÍDA",t),t);
 assert.deepEqual(titulosEfetivosPorFase(" entregue ",t),t);
});

test("quatro situações fiscais independentes, dispensa do produto e documentos válidos",()=>{
 const docs=[{tipo:"Remessa",estado:"Registrado",dados:{numero:"101"}},{tipo:"Retorno",estado:"Autorizado",protocolo:"P",dados:{numero:"102"}},{tipo:"NFS-e",estado:"Cancelado",protocolo:"P",dados:{numero:"103"}},{tipo:"NF-e",estado:"Rascunho",dados:{numero:"104"}}];
 const r=projetarNotasFiscais({notaProdutoNaoNecessaria:true},docs);
 assert.equal(r.nfse.status,"pendente");assert.equal(r.nfe.status,"nao_necessaria");assert.equal(r.remessa.status,"emitida");assert.equal(r.retorno.status,"emitida");
 const rev=projetarNotasFiscais({notaProdutoNaoNecessaria:true},docs,[{tipo:"dispensa-fiscal-item",dados:{item:"nfe",dispensado:true}},{tipo:"dispensa-fiscal-item",dados:{item:"nfe",dispensado:false}}]);
 assert.equal(rev.nfe.status,"pendente");
 const emit=projetarNotasFiscais({notaProdutoNaoNecessaria:true},[{tipo:"NF-e",estado:"Autorizado",protocolo:"P",dados:{numero:"105",externa:1}},{tipo:"NFS-e",estado:"Autorizado",dados:{numero:"106"}}]);
 assert.equal(emit.nfe.status,"emitida");assert.equal(emit.nfe.externa,true);assert.equal(emit.nfse.status,"pendente");
});

// Regressão: 33 OS recentes não podem ocultar as restantes no painel inicial.
test("todos os períodos por padrão, inclusive OS sem data, e paginação sem perda",()=>{
 const rows=Array.from({length:55},(_,i)=>row(i+1,{date:i<33?"2026-12-10":i===54?"":"2025-12-10",value:100,saldo:100,ativos:1}));
 const hoje="2026-12-18";
 const padrao=filtrarArcos(rows,{},hoje),recente=filtrarArcos(rows,{period:"90"},hoje);
 assert.equal(padrao.total,55);assert.equal(padrao.indicadores[0].quantidade,55);assert.equal(padrao.resumo.valor,5500);
 assert.equal(recente.total,33);assert.equal(padrao.paginas,3);
 const ids=[1,2,3].flatMap(page=>filtrarArcos(rows,{page},hoje).ordens.map(o=>o.id));
 assert.equal(new Set(ids).size,55);
 assert.deepEqual(filtrarArcos(rows,{period:"0"},hoje),padrao);
 assert.equal(filtrarArcos(rows,{period:"0",export:"1"},hoje).ordens.length,55);
});
