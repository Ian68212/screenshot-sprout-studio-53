import assert from "node:assert/strict";
import test from "node:test";
import { applyTaskAction, legacyMarks, recoverMarks, workflowWriteError } from "../src/task-workflow.js";
import { mergeTaskBoard } from "../src/task-board-privacy.js";

const executor={id:1,nome:"Arraian Mota",email:"a@example.test"};
const reviewer={id:2,nome:"Eduardo Lazaretti",email:"e@example.test"};
const admin={id:3,nome:"Admin",perfil:"admin"};
const project={id:100,name:"EPIs",createdById:2};
const policy={scope:"all",grants:{"projects.view":true,"tasks.assign":true,"tasks.status":true,"tasks.checklist":true}};
const makeTask=()=>({id:101,projectId:100,ownerId:1,createdById:2,owner:executor.nome,status:"a_fazer",checklist:[{text:"Ficha de EPI",done:false}],history:[]});
const board=task=>({projects:[project],tasks:[task],trash:[]});
const act=(task,user,action,person)=>applyTaskAction({task,project,user,policy,action,person});

test("autoria acompanha cada marcação e o quadro inteiro não pode removê-la",()=>{
 const task=makeTask();
 act(task,executor,{kind:"check",index:0,done:true});
 assert.equal(task.checklist[0].mark.by,executor.id);
 for(const user of [reviewer,admin]){
   assert.throws(()=>act(task,user,{kind:"check",index:0,done:false}),/Somente quem marcou/);
 }
 for(const change of [t=>t.checklist.splice(0,1), t=>t.checklist[0].mark.by=3, t=>t.checklist[0].done=false]){
   const copy=structuredClone(task);change(copy);
   assert.match(mergeTaskBoard(board(task),board(copy),admin).error,/marcação/);
 }
 act(task,executor,{kind:"check",index:0,done:false});
 assert.equal(task.checklist[0].mark,undefined);
 act(task,reviewer,{kind:"check",index:0,done:true});
 assert.equal(task.checklist[0].mark.by,reviewer.id);
});

test("entrega, pedido de ajuste, reenvio e aprovação mantêm sua mensagem e seu histórico",()=>{
 const task=makeTask(), message="Eduardo, confira a ficha.\nPode registrar os ajustes aqui.";
 act(task,executor,{kind:"submit",message},reviewer);
 assert.equal(task.ownerId,reviewer.id);
 assert.equal(task.status,"revisao");
 assert.equal(task.review.message,message);
 const pending=structuredClone(task);
 for(const change of [t=>t.status="concluida", t=>t.ownerId=3, t=>delete t.review]){
   const copy=structuredClone(task);change(copy);
   assert.ok(workflowWriteError(pending,copy));
 }
 assert.throws(()=>act(task,executor,{kind:"approve"}),/responsável/);
 assert.throws(()=>act(task,admin,{kind:"approve"}),/responsável/);
 assert.throws(()=>act(task,reviewer,{kind:"return",message:" "}),/Descreva/);
 // The reviewer needs status access. Returning the task is part of the review.
 applyTaskAction({task,project,user:reviewer,policy:{scope:"own",grants:{"projects.view":true,"tasks.status":true}},action:{kind:"return",message:"Corrigir o título"}});
 assert.equal(task.status,"andamento");assert.equal(task.ownerId,executor.id);
 assert.equal(task.review.feedback,"Corrigir o título");
 act(task,executor,{kind:"submit",message:"Título corrigido."},reviewer);
 act(task,reviewer,{kind:"approve"});
 assert.equal(task.status,"concluida");assert.equal(task.review.state,"approved");
 assert.ok(task.history[0].details.includes(message));
 assert.deepEqual(task.history.map(h=>h.actorId),[1,2,1,2]);
});

test("checklists antigos ficam protegidos e só recebem ID quando a autoria é inequívoca",()=>{
 const task=makeTask(), item=task.checklist[0];item.done=true;
 task.history.push({event:"Checklist atualizado",actor:executor.nome,details:"Concluiu: "+item.text});
 recoverMarks(legacyMarks(board(task)),[executor,reviewer]);
 assert.equal(item.mark.by,executor.id);
 delete item.mark;
 recoverMarks(legacyMarks(board(task)),[executor,{...reviewer,nome:executor.nome}]);
 assert.equal(item.mark.by,null);
 assert.throws(()=>act(task,executor,{kind:"check",index:0,done:false}),/Somente/);
 delete item.mark;task.checklist.push({...item});
 assert.equal(legacyMarks(board(task)).length,0);
});
