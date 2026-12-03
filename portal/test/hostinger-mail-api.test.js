import test from "node:test";
import assert from "node:assert/strict";
import {apiCaixas,senhaCorporativaValida} from "../src/hostinger-mail-api.js";

const page = (data,n=1,total=data.length)=>Response.json({data,meta:{current_page:n,total,per_page:1}});
const email="teste@example.invalid";
const order={id:"ord",domain:{name:"example.invalid"},status:"active"};
test("localiza somente a caixa exata, inclusive na segunda página",async()=>{
  const pages=[page([order]),page([{address:"x"+email,status:"active",id:"outra"}],1,2),page([{address:email,status:"active",id:"certa"}],2,2)];
  const api=apiCaixas("mock",async()=>pages.shift());
  assert.equal(await api.localizar(email),"certa");
});
test("caixa ausente ou suspensa bloqueia a alteração",async()=>{
  for (const boxes of [[],[{address:email,id:"id",status:"suspended"}]]) {
    const pages=[page([order]),page(boxes)];
    await assert.rejects(apiCaixas("mock",async()=>pages.shift()).localizar(email),{status:409});
  }
});
test("token ausente, token recusado e paginação inválida",async()=>{
  for(const api of [apiCaixas("",()=>assert.fail()),apiCaixas("mock",async()=>new Response(null,{status:401})),apiCaixas("mock",async()=>Response.json({data:[]}))])
    await assert.rejects(api.localizar(email),{status:503});
});
test("PATCH exige confirmação e nunca é repetido",async()=>{
  for(const [ok,resposta] of [[true,()=>Response.json({message:"ok"})],[false,()=>Response.json({})],[false,()=>{throw Error("offline");}]]){
    let chamadas=0;
    const api=apiCaixas("mock",async(url,options)=>{
      chamadas++;assert.equal(new URL(url).pathname,"/api/mail/v1/mailboxes/id/password");assert.equal(options.method,"PATCH");assert.deepEqual(JSON.parse(options.body),{password:"mock"});return resposta();
    });
    if(ok) await api.alterar("id","mock");
    else await assert.rejects(api.alterar("id","mock"),{status:503});
    assert.equal(chamadas,1);
  }
});
test("política da senha corporativa",()=>{
  for(const s of [null,"Curta1!","a".repeat(51)+"A1!","Aa1234567890"])assert.equal(senhaCorporativaValida(s),false);
  assert.equal(senhaCorporativaValida("Teste-Sintetico42!"),true);
});
