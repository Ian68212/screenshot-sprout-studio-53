import test from "node:test";
import assert from "node:assert/strict";
import {etapasFluxo,consultarFluxo,validarConclusaoFluxo} from "../src/assistencia/fluxo.js";
const rows=(osFase="Em execução",withFlow=true)=>[
 {id:1,tipo:"abertura",dados:"{}",autor:"Teste",criado_em:"2026-12-13"},
 {id:2,tipo:"recebimento",dados:"{}",autor:"Teste",criado_em:"2026-12-13"},
 {id:3,tipo:"diagnostico",dados:"{}",autor:"Teste",criado_em:"2026-12-13"},
 ...(withFlow?[{id:4,tipo:"fluxo_at",dados:JSON.stringify({roteiro:{versao:2,iniciado:true,sequencial:true,etapas:[{id:"teste1",nome:"Teste de segurança",status:"Concluída",checklist:[],historico:[]}]}}),autor:"Teste",criado_em:"2026-12-13"}]:[]),
];
function fake(fase="Em execução",withFlow=true){
 const registros=rows(fase,withFlow);
 return async(sql,params=[])=>{
  if(sql.startsWith("SELECT * FROM at_chamados"))return [{id:12,protocolo:"AT-2026-000012",status:"Em manutenção",versao:7,dados:"{}",chave:"secret"}];
  if(sql.startsWith("SELECT id,tipo,numero,dados,autor,criado_em FROM at_registros"))return registros.slice().reverse();
  if(sql.startsWith("SELECT id,fase,espera,excluida_em FROM of_os"))return [{id:57,fase,espera:"",excluida_em:null}];
  throw new Error("Consulta inesperada: "+sql);
 };
}
test("Fluxo enumera seis fases e mantém o recebimento independente da abertura",()=>{
 assert.deepEqual(etapasFluxo,["Chamado","Recebimento","Avaliação","Testes","Ordem de Serviço","Finalização"]);
});
test("OS em andamento impede finalização do chamado",async()=>{
 const f=await consultarFluxo(12,fake("Em execução"));
 assert.equal(f.recebido,true);
 assert.equal(f.avaliado,true);
 assert.equal(f.testesConcluidos,true);
 assert.equal(f.osConcluidas,false);
 assert.equal(f.podeFinalizar,false);
 assert.equal(f.roteiro.progresso,100);
 await assert.rejects(validarConclusaoFluxo(12,fake("Em execução")),/Conclua/);
});
test("Concluir OS devolve o controle à Assistência Técnica",async()=>{
 const f=await consultarFluxo(12,fake("Concluída"));
 assert.equal(f.os[0].concluida,true);
 assert.equal(f.osConcluidas,true);
 assert.equal(f.etapas[4].concluida,true);
 await validarConclusaoFluxo(12,fake("Concluída"));
});
test("Histórico antigo mantém compatibilidade sem roteiro iniciado",async()=>{
 await validarConclusaoFluxo(12,fake("Em execução",false));
});
