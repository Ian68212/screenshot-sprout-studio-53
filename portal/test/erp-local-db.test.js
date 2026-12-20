import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import express from "express";
import { baseLocal, mountLocal, testeBaseLocal } from "../src/erp-local.js";
import { ensureHistory, saveBackup } from "../src/erp-historico-db.js";
import { pool, q } from "../src/db.js";
import { sections } from "../src/erp-backup.js";

test("base operacional confere o lote, preserva edições e grava baixa e caixa na mesma transação",{
  skip:process.env.DB_NAME!=="rodrinox_erp_test"||process.env.ERP_TESTE_DESCARTAVEL!=="1",
},async t=>{
  t.after(()=>pool.end());
  await ensureHistory();
  await q("CREATE TABLE IF NOT EXISTS auditoria (usuario_id BIGINT,acao VARCHAR(80),detalhe TEXT,ip VARCHAR(80))");
  const tables=Object.keys(sections).filter(k=>!["nfe","guiasPagamento"].includes(k)).map(module=>{
    if(module==="contas_pagar")return {module,columns:["Fornecedor","Valor documento","Valor pago","Situação","Data liquidação","Conta financeira"],rows:[["Exemplo","12,50","0,00","aberto","",""]]};
    if(module==="caixa_bancos")return {module,columns:["Data","Tipo","Valor","Histórico"],rows:[]};
    return {module,columns:["Código","Nome"],rows:[["001","Exemplo"]]};
  });
  await saveBackup({tables,documents:[],digest:"a".repeat(64)},"teste.zip",1,"127.0.0.1");
  assert.ok(await baseLocal());assert.ok((await testeBaseLocal()).ok);
  const [cr]=await q("SELECT COUNT(*) total FROM rp_erp_registro WHERE modulo='contas_receber'");assert.equal(Number(cr.total),0);
  const app=express();app.use(express.json(),(req,_res,next)=>{req.usuario={id:1};next();});
  mountLocal(app,fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next));
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>new Promise(r=>server.close(r)));
  const url="http://127.0.0.1:"+server.address().port;
  const post=(path,body)=>fetch(url+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const {registros}=await (await fetch(url+"/local/registros/contas_pagar")).json();
  const body={id:registros[0].id,versao:1,operacao:randomUUID(),valor:"12,50",conta:"Teste",data:"2026-12-09"};
  const duas=await Promise.all([post("/local/baixas/contas_pagar",body),post("/local/baixas/contas_pagar",body)]);
  assert.deepEqual(duas.map(x=>x.status).sort(),[200,409]);
  const caixa=await (await fetch(url+"/local/registros/caixa_bancos")).json();assert.equal(caixa.registros.length,1);
  const nova={operacao:randomUUID(),dados:["002","Cadastro de teste"]};
  const a=await (await post("/local/registros/contatos",nova)).json(),b=await (await post("/local/registros/contatos",nova)).json();assert.equal(a.id,b.id);
  const u={...nova,id:a.id,versao:1,dados:["002","Cadastro revisado"]};
  assert.equal((await post("/local/registros/contatos",u)).status,200);assert.equal((await post("/local/registros/contatos",u)).status,409);
  assert.equal((await testeBaseLocal()).ok,true);
});
