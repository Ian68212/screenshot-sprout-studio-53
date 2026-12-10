import test from "node:test";
import assert from "node:assert/strict";
import {conferir} from "../src/rh-secullum-conferencia.js";

const f={Id:1}, data="2026-06-01", coluna="Entrada1";
function cliente(batidas=[],fontes=[],afastamentos=[]){
  return {listarBatidasSecullum:async()=>batidas, fontesMarcacoes:async()=>fontes,
    listarAfastamentosSecullum:async()=>afastamentos};
}
const linha=campos=>({FuncionarioId:1,Data:data,...campos});
test("reconexão preserva inclusão já aplicada e detecta edição concorrente",async()=>{
  const p={data,coluna,anterior:null,hora:"08:00"};
  assert.equal(await conferir(cliente(),"manual",f,p),"aplicar");
  assert.equal(await conferir(cliente([linha({Entrada1:"08:00"})]),"manual",f,p),"pronto");
  assert.equal(await conferir(cliente([linha({Entrada1:"09:00"})]),"manual",f,p),"conflito");
});
test("exclusão exige origem manual inequívoca e tolera confirmação perdida",async()=>{
  const p={data,coluna,anterior:"08:00"}, batidas=[linha({Entrada1:"08:00"})];
  for(const [tipo,resultado] of [[0,"conflito"],[1,"aplicar"]]){
    assert.equal(await conferir(cliente(batidas,[linha({Tipo:tipo,Hora:"08:00"})]),"excluir",f,p),resultado);
  }
  assert.equal(await conferir(cliente(),"excluir",f,p),"pronto");
});
test("troca e justificativa conferem as duas células",async()=>{
  const p={dia:data,diaDestino:data,coluna,destino:"Entrada2",origem:"08:00"};
  assert.equal(await conferir(cliente([linha({Entrada1:"08:00",Entrada2:"09:00"})]),"mover",f,p),"conflito");
  assert.equal(await conferir(cliente([linha({Entrada2:"08:00"})]),"mover",f,p),"pronto");
  const j={data,grupo:1,anterior:"[]",codigo:"ATEST"};
  assert.equal(await conferir(cliente([linha({Saida1:"12:00"})]),"justificar",f,j),"conflito");
  assert.equal(await conferir(cliente([linha({Entrada1:"ATEST",Saida1:"ATEST"})]),"justificar",f,j),"pronto");
});
test("afastamento confirmado não é duplicado e alteração externa impede exclusão",async()=>{
  const p={inicio:data,fim:data,codigo:"A",motivo:"teste",anterior:{motivo:"outro",justificativaNome:"A"}};
  const api=cliente([],[],[{Inicio:data,Fim:data,Motivo:"teste",JustificativaNome:"A"}]);
  assert.equal(await conferir(api,"afastar",f,p),"pronto");
  assert.equal(await conferir(api,"remover",f,p),"conflito");
});
test("indisponibilidade de leitura não autoriza transmissão",async()=>{
  const api={listarBatidasSecullum:async()=>{throw new Error("indisponível");}};
  await assert.rejects(conferir(api,"manual",f,{data,coluna}),/indisponível/);
});
