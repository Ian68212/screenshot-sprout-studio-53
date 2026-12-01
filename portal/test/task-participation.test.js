import assert from "node:assert/strict";
import {test} from "node:test";
import {mergeTaskBoard,visibleTaskBoard} from "../src/task-board-privacy.js";
const ana={id:1,perfil:"colaborador"}, bia={id:2,perfil:"colaborador"}, admin={id:3,perfil:"admin"};
const project={id:10,createdById:1,name:"Equipe"};
const task={id:20,projectId:10,createdById:1,ownerId:2};
test("former participant survives reassignment",()=>{
 const before={projects:[project],tasks:[task],trash:[]};
 const incoming={...before,tasks:[{...task,ownerId:1}]};
 const merged=mergeTaskBoard(before,incoming,ana);
 assert.ok(merged.state,merged.error);
 assert.deepEqual(visibleTaskBoard(merged.state,bia).participatedProjectIds,[10]);
});
test("client cannot fabricate historical membership",()=>{
 const before={projects:[project],tasks:[],trash:[]};
 const merged=mergeTaskBoard(before,{...before,participation:{"10":["2"]}},ana);
 assert.ok(merged.state,merged.error);
 assert.deepEqual(visibleTaskBoard(merged.state,bia).participatedProjectIds,[]);
});
test("historical membership does not reveal private project",()=>{
 const privateProject={...project,visibility:"private"};
 const state={projects:[privateProject],tasks:[],trash:[],participation:{"10":["1","2"]}};
 assert.deepEqual(visibleTaskBoard(state,bia).projects,[]);
 assert.deepEqual(visibleTaskBoard(state,bia).participatedProjectIds,[]);
 assert.deepEqual(visibleTaskBoard(state,ana).participatedProjectIds,[10]);
 assert.equal(visibleTaskBoard(state,admin).projects.length,1);
});
test("saving a shared board preserves hidden personal projects",()=>{
 const personal={id:11,createdById:2,visibility:"private"};
 const before={projects:[project,personal],tasks:[],trash:[]};
 const merged=mergeTaskBoard(before,{projects:[project],tasks:[],trash:[]},ana);
 assert.ok(merged.state,merged.error);
 assert.deepEqual(merged.state.projects,[project,personal]);
});
