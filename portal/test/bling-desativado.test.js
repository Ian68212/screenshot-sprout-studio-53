import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import express from "express";
import {normalizeOrder} from "../src/menu-permissoes.js";

test("integração aposentada ignora credenciais e mantém anexos protegidos",async t=>{
  for(const key of ["CLIENT_ID","CLIENT_SECRET","TOKEN_KEY","REDIRECT_URI"]) process.env["BLING_"+key]="teste";
  const {blingRouter,blingServiceOrders}=await import("../src/bling-oauth.js");
  assert.equal(blingServiceOrders.configured(),false);
  await assert.rejects(blingServiceOrders.request("contatos"),/not_configured/);
  const app=express();
  app.use(blingRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await new Promise(resolve=>server.once("listening",resolve));
  const url="http://127.0.0.1:"+server.address().port;
  for(const path of ["/oauth/start","/callback","/status","/consulta/contatos","/monitoramento/estoque"]){
    assert.equal((await fetch(url+path,{redirect:"manual"})).status,410);
  }
  const attachment=url+"/ordens-servico/11/anexos/12";
  assert.equal((await fetch(attachment)).status,401);
  assert.equal((await fetch(attachment,{method:"DELETE"})).status,410);
});
test("ambos os menus e a ordem personalizada excluem a integração",()=>{
  for(const file of ["homologacao/index.html","painel/homologacao/index.html"]){
    assert.doesNotMatch(readFileSync(new URL("../public/"+file,import.meta.url),"utf8"),/data-tab="gestao-empresarial"/);
  }
  const saved=["inicio","gestao-empresarial","cadastro-clientes","ordem-servico"];
  assert.deepEqual(normalizeOrder(saved).ordem,["inicio","cadastro-clientes","ordem-servico"]);
  assert.equal(saved.length,4);
});
