import assert from "node:assert/strict";
import test from "node:test";
import {pool} from "../src/db.js";
import {MODULE_KEYS,NEW_MENU_MODULES} from "../src/module-access.js";
import {podeAcessarMenu} from "../src/menu-permissoes.js";

test("somente Início, incluindo conta configurada antes da ampliação do catálogo",async t=>{
 const user={id:42,ativo:true,perfil:"colaborador",setor:"SST"};
 const levels={inicio:"colaborador",seguranca:"none",propostas:"none"};
 t.mock.method(pool,"execute",async(sql,params)=>{
   if(sql.startsWith("CREATE")||sql.includes("FROM menu_permissoes"))return [[]];
   return [params.slice(1).filter(modulo=>levels[modulo]).map(modulo=>({modulo,nivel:levels[modulo]}))];
 });
 assert.equal(await podeAcessarMenu(user,"inicio"),true);
 for(const key of ["seguranca","propostas",...NEW_MENU_MODULES.filter(k=>k!=="monitoramento-os")]){
   assert.ok(MODULE_KEYS.includes(key));
   assert.equal(await podeAcessarMenu(user,key),false);
   levels[key]="colaborador";
   assert.equal(await podeAcessarMenu(user,key),true);
   levels[key]="none";
   assert.equal(await podeAcessarMenu(user,key),false);
 }
 assert.ok(MODULE_KEYS.includes("monitoramento-os"));
 assert.equal(await podeAcessarMenu(user,"monitoramento-os"),false);
 levels["ordem-servico"]="colaborador";
 assert.equal(await podeAcessarMenu(user,"monitoramento-os"),true);
 levels["monitoramento-os"]="none";
 assert.equal(await podeAcessarMenu(user,"monitoramento-os"),false);
 levels["monitoramento-os"]="colaborador";
 assert.equal(await podeAcessarMenu(user,"monitoramento-os"),true);
 levels["ordem-servico"]="none";
 assert.equal(await podeAcessarMenu(user,"monitoramento-os"),false);
});
