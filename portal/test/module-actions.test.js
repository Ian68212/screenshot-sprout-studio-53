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
