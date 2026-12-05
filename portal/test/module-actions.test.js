import test from "node:test";
import assert from "node:assert/strict";
import {pool} from "../src/db.js";
import {moduleActions,validActionKey} from "../src/module-actions.js";
test("marketing permite acrescentar sem editar ou excluir e a revogação prevalece",async t=>{
 let parent="colaborador";
 const user={id:1,perfil:"colaborador",ativo:true};
 t.mock.method(pool,"execute",async sql=>sql.startsWith("CREATE")?[{}]:[[{modulo:"marketing",nivel:parent},{modulo:"acao.marketing.criar",nivel:"colaborador"}]]);
 assert.deepEqual(await moduleActions(user,"marketing"),{criar:true,editar:false,excluir:false});
 parent="none";
 assert.deepEqual(await moduleActions(user,"marketing"),{criar:false,editar:false,excluir:false});
 assert.equal(validActionKey("acao.marketing.excluir"),true);
 assert.ok(!validActionKey("acao.inicio.excluir"));
});
test("ações de RH respeitam bloqueio, leitura, operação delegada e administração",async t=>{
 const user={id:10,perfil:"colaborador",ativo:true};
 let rows=[];
 t.mock.method(pool,"execute",async sql=>sql.startsWith("CREATE")?[{}]:[rows]);
 for(const [nivel,delegado,esperado] of [
   ["none",true,[false,false,false]],["colaborador",false,[false,false,false]],
   ["colaborador",true,[false,true,false]],["admin",false,[true,true,true]]
 ]){
   rows=[{modulo:"rh.gerenciar",nivel}];
   if(delegado)rows.push({modulo:"acao.rh.gerenciar.editar",nivel:"colaborador"});
   assert.deepEqual(Object.values(await moduleActions(user,"rh.gerenciar")),esperado);
 }
 assert.deepEqual(Object.values(await moduleActions({...user,perfil:"admin"},"rh.gerenciar")),[true,true,true]);
});
