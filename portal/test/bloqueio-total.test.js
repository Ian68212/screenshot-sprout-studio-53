import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../src/db.js";
import { MODULE_KEYS, NEW_MENU_MODULES, todosModulosBloqueados } from "../src/module-access.js";

test("bloqueio total exige negativa explícita nos módulos editáveis e respeita a liberação posterior", async t => {
  const user = {id:12,perfil:"colaborador"};
  let denied = [], optionalGranted = false;
  t.mock.method(pool, "execute", async (sql, params) => {
    if (sql.startsWith("CREATE TABLE")) return [{}];
    if(sql.includes("modulo IN (")){assert.deepEqual(params,[user.id,...NEW_MENU_MODULES,"alimentacao.receber"]);return [optionalGranted?[{modulo:"alimentacao.receber"}]:[]];}
    assert.match(sql, /nivel='none'/);
    assert.deepEqual(params,[user.id]);
    return [denied.map(modulo=>({modulo}))];
  });
  assert.equal(await todosModulosBloqueados(user),false);
  denied=MODULE_KEYS.filter(key=>key!=="admin.permissoes" && !key.startsWith("pedidos."));
  assert.equal(await todosModulosBloqueados(user),true);
  optionalGranted=true;assert.equal(await todosModulosBloqueados(user),false);optionalGranted=false;
  assert.equal(await todosModulosBloqueados({...user,perfil:"admin"}),false);
  denied=denied.filter(key=>key!=="pcp");
  assert.equal(await todosModulosBloqueados(user),false);
});
