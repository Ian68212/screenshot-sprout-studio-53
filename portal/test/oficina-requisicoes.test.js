import test from "node:test";
import assert from "node:assert/strict";
import { atenderMaterial } from "../src/oficina/requisicoes.js";

function fixture({tipo="Adicional", saldo=100000, planejado=false, estado="Aguardando"}={}){
 const os={id:8,fase:"Em execução"}, u={id:7,nome:"Almoxarife"};
 const r={id:21,os:8,item:3,estoque:5,quantidade:20000,tipo,nome_solicitante:"Operador",estado,reserva:null,plano:null,entrega:null};
 let fisico=saldo,reservado=0,seq=100;const movimentos=[];
 const db=async(sql,args)=>{
  if(sql.startsWith("SELECT * FROM of_requisicao_material"))return args[0]===r.id&&args[1]===r.os?[{...r}]:[];
  if(sql.startsWith("SELECT COALESCE(SUM(quantidade)"))return [{n:0}];
  if(sql.startsWith("UPDATE of_requisicao_material")){[r.estado,r.reserva,r.plano,r.entrega,r.atendente]=args;return {affectedRows:1};}
  if(sql.startsWith("UPDATE of_movimento"))return {affectedRows:1};
  throw Error(sql);
 };
 const plano={id:4,os:8,status:"Liberada",linhas:[{item:5,reserva:20000,saidas:[]}]};
 const deps={
  carregarEstado:async()=>({ordens:planejado?{4:plano}:{}}),
  salvarEstado:async()=>{},
  operarEstado:async(_db,s,_u,b)=>{for(const l of b.linhas){const n=Math.round(Number(l.quantidade.replace(",","."))*10000);const linha=s.ordens[b.id].linhas[l.linha-1];linha.reserva-=n;fisico-=n;linha.saidas.push({origem:++seq});movimentos.push("Entrega planejada");}},
  movimentarEstado:async(_db,_o,b,_u,_fn,opts)=>{
   if(tipo==="Adicional")assert.equal(opts.adicionalRmp,true);
   const n=Math.round(Number(b.quantidade.replace(",","."))*10000);
   if(b.tipo==="Reserva"){if(n>fisico-reservado)throw Error("Saldo insuficiente");reservado+=n;}
   if(b.tipo==="Entrega"){assert.equal(b.origem,r.reserva);assert.ok(reservado>=n);fisico-=n;reservado-=n;}
   if(b.tipo==="Liberar reserva"){assert.equal(b.origem,r.reserva);reservado-=n;}
   movimentos.push(b.tipo);return {id:++seq};
  }
 };
 return {r,os,movimentos,saldo:()=>fisico,reservado:()=>reservado,cmd:(comando,id=r.id)=>atenderMaterial(db,os,{id,comando,chave:"teste"},u,deps)};
}
test("requisição adicional reserva, libera e baixa somente na entrega",async()=>{
 const f=fixture({planejado:true});
 await f.cmd("separar");assert.equal(f.r.estado,"Em separação");assert.equal(f.saldo(),100000);assert.equal(f.reservado(),20000);
 await f.cmd("liberar");assert.equal(f.saldo(),100000);
 await f.cmd("entregar");assert.equal(f.r.estado,"Entregue");assert.equal(f.saldo(),80000);assert.equal(f.reservado(),0);
 await assert.rejects(f.cmd("entregar"));assert.equal(f.saldo(),80000);assert.deepEqual(f.movimentos,["Reserva","Entrega"]);
});
test("cancelamento libera reserva sem baixar saldo",async()=>{
 const f=fixture();await f.cmd("separar");await f.cmd("cancelar");assert.equal(f.r.estado,"Cancelada");assert.equal(f.saldo(),100000);assert.equal(f.reservado(),0);await assert.rejects(f.cmd("entregar"));
});
test("previsto usa reserva do planejamento sem duplicá-la",async()=>{
 const f=fixture({tipo:"Previsto",planejado:true});await f.cmd("separar");assert.equal(f.r.plano,4);assert.equal(f.reservado(),0);await f.cmd("liberar");await f.cmd("entregar");assert.deepEqual(f.movimentos,["Entrega planejada"]);assert.equal(f.saldo(),80000);
});
test("saldo insuficiente não altera estado da solicitação",async()=>{
 const f=fixture({saldo:10000});await assert.rejects(f.cmd("separar"),/Saldo insuficiente/);assert.equal(f.r.estado,"Aguardando");assert.equal(f.saldo(),10000);
});
test("rejeita entrega antecipada, OS encerrada e requisição inexistente",async()=>{
 const f=fixture();await assert.rejects(f.cmd("entregar"));await assert.rejects(f.cmd("liberar"));await assert.rejects(f.cmd("separar",99));f.os.fase="Entregue";await assert.rejects(f.cmd("separar"));assert.equal(f.saldo(),100000);assert.deepEqual(f.movimentos,[]);
});
