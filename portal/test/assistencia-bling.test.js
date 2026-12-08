import test from "node:test";
import assert from "node:assert/strict";
import {dadosContato,dadosOrdem} from "../src/assistencia/cadastros-bling.js";
import {registrarNaOs} from "../public/assistencia/cadastros.js";

test("preenchimento usa o cadastro detalhado do Bling, inclusive quando faltam dados",()=>{
 const cliente=dadosContato({id:21,codigo:"C21",nome:"Empresa exemplo",tipo:"J",numeroDocumento:"12.ABC.345/0001-01",
   fantasia:"Exemplo",celular:"123",telefone:"456",email:"contato@example.test",endereco:{geral:{endereco:"Rua A",numero:"4",municipio:"Jundiaí",uf:"SP"}},
   pessoasContato:[{descricao:"Pessoa"}]});
 assert.equal(cliente.documento,"12ABC345000101");assert.equal(cliente.bling,"C21");assert.equal(cliente.telefone,"123");
 assert.equal(cliente.solicitante,"Pessoa");assert.equal(cliente.local,"Rua A, 4, Jundiaí/SP");
 assert.equal(dadosContato({id:4,nome:"Empresa"}).solicitante,"");
});

test("a mesma série vincula ordens sem confundir pontuação, zeros, fabricação e conclusão",()=>{
 const os={id:10,numero:42,numeroSerieEquipamento:"abc-0001",equipamento:"Modelo A",dataConclusao:"0000-00-00",descricaoProblema:"Avaliar fábrica",observacoesServico:"Inspeção",idOrigem:99};
 assert.equal(dadosOrdem(os,"ABC0001"),null);assert.equal(dadosOrdem(os,"ABC-1"),null);
 const d=dadosOrdem(os," ABC-0001 ");
 assert.deepEqual(d.fabricacao,[]);assert.equal(d.conclusao,"");assert.equal(d.relato,os.descricaoProblema);
 assert.deepEqual(dadosOrdem({...os,observacoes:"Fabricante: Empresa A"},"abc-0001",[{nome:"OP de produção",valor:"234"}]).fabricacao,["OP de produção: 234","Fabricante: Empresa A"]);
});

test("registra no ERP com versão, preserva anotações, impede duplicação e troca de série",async()=>{
 let obs="Anotação existente", serie="S-02", writes=0;
 const http=async(path,method,body)=>{
   if(!method)return {versao:"v1",data:{numeroSerieEquipamento:serie,observacoesInternas:obs}};
   assert.equal(method,"PATCH");assert.deepEqual(Object.keys(body.dados),["observacoesInternas"]);assert.equal(body.versao,"v1");
   obs=body.dados.observacoesInternas;writes++;
 };
 const chamado={serie:"s-02",protocolo:"AT-2026-000001"}, ordem={id:3,numero:19};
 await registrarNaOs(http,ordem,chamado,"Inspeção concluída");
 assert.equal(obs,"Anotação existente\n[AT-2026-000001] Inspeção concluída");
 await registrarNaOs(http,ordem,chamado,"Inspeção concluída");assert.equal(writes,1);
 serie="S-20";await assert.rejects(registrarNaOs(http,ordem,chamado,"Outro texto"),/série/);assert.equal(writes,1);
});
