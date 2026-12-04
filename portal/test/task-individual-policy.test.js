import assert from "node:assert/strict";
import test from "node:test";
import { pool } from "../src/db.js";
import { taskPolicy } from "../src/access-profiles.js";

test("exceções de tarefas são individuais e o bloqueio do módulo prevalece",async t=>{
  let nivel="colaborador";
  t.mock.method(pool,"execute",async (sql,params)=>{
    if(sql.startsWith("CREATE"))return [{}];
    if(sql.includes("modulo=?"))return [[{modulo:"tarefas",nivel}]];
    if(sql.includes("SELECT p.scope"))return [[{scope:"own",grants_json:'{"projects.view":true,"projects.edit":true}'}]];
    if(sql.includes("LIKE 'tarefa.%'"))return [params[0]===8?[{modulo:"tarefa.projects.edit",nivel:"none"},{modulo:"tarefa.tasks.checklist",nivel:"colaborador"}]:[]];
    throw Error(sql);
  });
  const user={id:8,ativo:true,perfil:"colaborador"};
  const p=await taskPolicy(user);
  assert.equal(p.grants["projects.edit"],false);
  assert.equal(p.grants["tasks.checklist"],true);
  assert.equal((await taskPolicy({...user,id:9})).grants["projects.edit"],true);
  nivel="none";
  assert.equal((await taskPolicy(user)).grants["tasks.checklist"],false);
});
