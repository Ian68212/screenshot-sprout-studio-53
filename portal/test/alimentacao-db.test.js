import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { once } from "node:events";
import alimentacaoRouter from "../src/alimentacao.js";
import {pool,q} from "../src/db.js";
import {ensureAlimentacaoSchema} from "../src/alimentacao-schema.js";
import {confirmarPedido,avancarPedido,criarFechamento,responderMimo} from "../src/alimentacao-service.js";
import {aprovar,anexar} from "../src/alimentacao-financeiro.js";
import {titulosAlimentacao} from "../src/alimentacao-erp.js";
import {ensureHistory,saveBackup} from "../src/erp-historico-db.js";
import {sections} from "../src/erp-backup.js";
test("pedidos, permissões, fechamento e baixa única de alimentação",{skip:process.env.DB_NAME!=="rodrinox_alimentacao_test"||process.env.ALIMENTACAO_TESTE!=="1"},async t=>{
 t.after(()=>pool.end());
 await ensureHistory();
 await q("CREATE TABLE IF NOT EXISTS auditoria (usuario_id BIGINT,acao VARCHAR(80),detalhe TEXT,ip VARCHAR(80))");
 const tables=Object.keys(sections).filter(k=>!["nfe","guiasPagamento"].includes(k)).map(module=>{
  if(module==="contas_pagar")return {module,columns:["Fornecedor","Data emissão","Data vencimento","Valor documento","Valor pago","Situação","Número documento","Data liquidação","Conta financeira"],rows:[]};
  if(module==="caixa_bancos")return {module,columns:["Data","Tipo","Valor","Histórico"],rows:[]};
  return {module,columns:["Código","Nome"],rows:[["001","Exemplo"]]};
 });
 await saveBackup({tables,documents:[],digest:"b".repeat(64)},"teste.zip",1,"127.0.0.1");
 await ensureAlimentacaoSchema();
 await q("CREATE TABLE IF NOT EXISTS usuarios (id BIGINT PRIMARY KEY,nome VARCHAR(180) NOT NULL)");
 const app=express();
 app.use(express.json(),(req,res,next)=>{req.usuario={id:1,ativo:true,perfil:"admin"};next();});
 app.use("/api/alimentacao",alimentacaoRouter);
 app.use((err,req,res,next)=>res.status(500).json({erro:err.message}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const url="http://127.0.0.1:"+server.address().port+"/api/alimentacao";
  for(const route of ["/gestao","/minha"]){
   const response=await fetch(url+route,{signal:AbortSignal.timeout(10000)});
   const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));
   assert.ok(Array.isArray(route==="/gestao"?data.restaurantes:data.cardapio));
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const f=(await q("INSERT INTO alimentacao_restaurantes(nome) VALUES('Fornecedor A')")).insertId;
 const outro=(await q("INSERT INTO alimentacao_restaurantes(nome) VALUES('Fornecedor B')")).insertId;
 const r=(await q("INSERT INTO alimentacao_refeicoes(restaurante_id,nome,preco) VALUES(?,'Refeição',22.50)",[f])).insertId;
 const c=(await q("INSERT INTO alimentacao_cardapios(refeicao_id,dia,limite,publicado,preco) VALUES(?,?,?,1,22.50)",[r,dia,dia+" 23:59:59"])).insertId;
 const p=await confirmarPedido(1,c,"127.0.0.1");
 assert.equal((await confirmarPedido(1,c,"127.0.0.1")).id,p.id);
 await assert.rejects(avancarPedido({id:p.id,status:"visualizado",ator:"teste",restauranteId:outro}),e=>e.status===404);
 for(const status of ["visualizado","producao","pronto","transporte"])await avancarPedido({id:p.id,status,ator:"teste",restauranteId:f});
 await assert.rejects(avancarPedido({id:p.id,status:"entregue",ator:"teste",restauranteId:f}),e=>e.status===403);
 await avancarPedido({id:p.id,status:"entregue",ator:"admin"});
 const mimo=(await q("INSERT INTO alimentacao_mimos(dia,nome,quantidade) VALUES(?,'Chocolate',1)",[dia])).insertId;
 await responderMimo(1,mimo,true);await assert.rejects(responderMimo(2,mimo,true),e=>e.status===409);
 const input={restauranteId:f,inicio:dia,fim:dia,fornecedor:true,ip:"127.0.0.1"};
 await assert.rejects(criarFechamento(input),e=>e.status===403);
 await q("INSERT INTO alimentacao_permissoes_fornecedor(restaurante_id,fechar) VALUES(?,1)",[f]);
 const fechamento=await criarFechamento(input);assert.equal(fechamento.total,"22.50");
 await assert.rejects(criarFechamento(input),e=>e.status===409);
 const a=await aprovar(fechamento.id,1,"127.0.0.1",dia);assert.ok(a.registroId);
 await assert.rejects(aprovar(fechamento.id,1,"127.0.0.1",dia),e=>e.status===409);
 const file={buffer:Buffer.from("%PDF-1.4\n%%EOF"),mimetype:"application/pdf"};
 await assert.rejects(anexar({id:fechamento.id,tipo:"nf",file,restaurante:outro}),e=>e.status===404);
 await anexar({id:fechamento.id,tipo:"nf",file,restaurante:f});
 const pagamento={id:fechamento.id,tipo:"pagamento",file,usuario:1,info:{data:dia,conta:"Teste",valor:"22,50"}};
 await assert.rejects(anexar({...pagamento,info:{...pagamento.info,valor:"20,00"}}),e=>e.status===400);
 const results=await Promise.allSettled([anexar(pagamento),anexar(pagamento)]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(Number((await q("SELECT COUNT(*) n FROM rp_erp_registro WHERE modulo='caixa_bancos'"))[0].n),1);
 const titulos=await titulosAlimentacao();assert.equal(titulos.length,1);assert.equal(titulos[0].saldo,0);assert.equal(titulos[0].status,"pago");
});
