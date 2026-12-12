import test from "node:test";
import assert from "node:assert/strict";
import { MENU_CATEGORIES, categoryVisibility } from "../src/menu-permissoes.js";
import { resolveModuleLevel, MODULE_KEYS } from "../src/module-access.js";

test("categorias novas preservam visibilidade herdada e não concedem acesso a módulos",()=>{
 const user={id:1,ativo:true,perfil:"colaborador"};
 const visibility=categoryVisibility(user,{});
 assert.equal(MENU_CATEGORIES.length,13);
 assert.ok(Object.values(visibility).every(Boolean));
 assert.ok(MENU_CATEGORIES.every(c=>!MODULE_KEYS.includes(c.key)));
 assert.equal(resolveModuleLevel(user,"cadastro-clientes",[]),"none");
});
test("ocultar categoria preserva regra individual e reativação restaura visibilidade",()=>{
 const user={id:1,ativo:true,perfil:"colaborador"};
 const levels={"categoria.cadastros":"none","cadastro-clientes":"admin"};
 assert.equal(categoryVisibility(user,levels)["categoria.cadastros"],false);
 assert.equal(categoryVisibility(user,levels)["categoria.rh"],true);
 assert.equal(resolveModuleLevel(user,"cadastro-clientes",[{modulo:"cadastro-clientes",nivel:"admin"}]),"admin");
 assert.equal(categoryVisibility(user,{...levels,"categoria.cadastros":"colaborador"})["categoria.cadastros"],true);
});
test("administrador geral conserva todas as categorias",()=>{
 assert.ok(Object.values(categoryVisibility({perfil:"admin"},{"categoria.cadastros":"none"})).every(Boolean));
});
test("categorias usam módulos válidos, chaves únicas e não se sobrepõem",()=>{
 const keys=MENU_CATEGORIES.map(c=>c.key);
 const modules=MENU_CATEGORIES.flatMap(c=>c.modules);
 assert.equal(new Set(keys).size,keys.length);
 assert.equal(new Set(modules).size,modules.length);
 assert.ok(modules.every(k=>MODULE_KEYS.includes(k)));
});
