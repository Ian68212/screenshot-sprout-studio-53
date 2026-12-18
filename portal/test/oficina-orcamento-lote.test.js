import test from "node:test";
import assert from "node:assert/strict";
import { situacaoOrcamentoEmLote } from "../src/oficina/orcamento-lote.js";

const chave = "12345678-1234-4234-a234-123456789012";
const usuario = { id: 1, nome: "Teste" };
function banco() {
  const os = new Map([1,2].map(id=>[id,{id,versao:3,maquina:id,dados:"{}",entrada:null,excluida_em:null}]));
  const orc = new Map([1,2].map(id=>[id,{id:10+id,nome:"Serviço",preco:12345,modelo:null,situacao:"Em orçamento",materiais:"[]",modo:"aprovar",servicos:null}]));
  const eventos=[];
  const db=async(sql,p=[])=>{
    if(sql.startsWith("SELECT id,versao,excluida_em")) return os.has(p[0])?[os.get(p[0])]:[];
    if(sql.startsWith("SELECT o.*")) return orc.has(p[0])?[orc.get(p[0])]:[];
    if(sql.startsWith("SELECT * FROM of_os")) return os.has(p[0])?[os.get(p[0])]:[];
    if(sql.startsWith("SELECT tipo,dados,autor")) return [];
    if(sql.startsWith("INSERT INTO of_evento")) { eventos.push(p); return {}; }
    if(sql.startsWith("UPDATE of_os SET versao")) { os.get(p[0]).versao++; return {}; }
    throw Error("SQL inesperado: "+sql);
  };
  return {db,os,orc,eventos};
}
test("aprovação em lote preserva preços e serviços e usa a rotina individual", async()=>{
  const {db,eventos}=banco(), chamadas=[];
  const r=await situacaoOrcamentoEmLote(db,{chave,situacao:"Aprovado",motivo:"Validado",ordens:[{id:2,versao:3},{id:1,versao:3}]},usuario,{aprovar:true},async(_db,os,b)=>{
    chamadas.push({os:os.id,b});return {id:100+os.id};
  });
  assert.equal(r.alteradas,2);
  assert.equal(chamadas[0].b.servicos[0].preco,"123.45");
  assert.equal(chamadas[0].b.orcamentoAnterior,11);
  assert.notEqual(chamadas[0].b.chave,chamadas[1].b.chave);
  assert.equal(eventos.length,2);
});
test("bloqueia aprovação sem permissão e versões desatualizadas",async()=>{
  const {db}=banco(), b={chave,situacao:"Aprovado",motivo:"Validado",ordens:[{id:1,versao:2}]};
  await assert.rejects(situacaoOrcamentoEmLote(db,b,usuario,{},()=>{}),{status:403});
  await assert.rejects(situacaoOrcamentoEmLote(db,b,usuario,{aprovar:true},()=>{}),{status:409});
});
test("não cria versão quando a situação já coincide",async()=>{
  const {db,orc,eventos}=banco();orc.get(1).situacao="Aprovado";
  const r=await situacaoOrcamentoEmLote(db,{chave,situacao:"Aprovado",motivo:"Validado",ordens:[{id:1,versao:3}]},usuario,{aprovar:true},()=>{throw Error("Não esperado");});
  assert.equal(r.alteradas,0);assert.equal(eventos.length,0);
});
