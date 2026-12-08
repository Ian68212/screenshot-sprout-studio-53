import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mysql from "mysql2/promise";
import { mountBlingPhotos } from "../src/bling-photo-routes.js";

import { mountServiceOrderDocuments } from "../src/service-order-documents.js";

const origin = "https://rodrinoxpro.com.br";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/T1sAAAAASUVORK5CYII=", "base64");
async function fixture(t, q) {
  let role = "operador", revision = 1;
  const app = express(); app.use(express.json());
  const options = {
    guard: (permission, handler) => [(req, res, next) => {
      assert.ok(["bling.vendas.editar_os","bling.vendas.ver"].includes(permission)); req.usuario = { id: 7, perfil: role }; next();
    }, handler],
    request: async () => Response.json({ data: { id: 23, numero: 131, observacoes: String(revision) } }),
    lock: async (_, action) => action(), q, audit: async () => {},
  };
  const queuePhoto = mountBlingPhotos(app, options);
  mountServiceOrderDocuments(app, { ...options, queuePhoto, cachedDetail: async () => ({ data: {id:23,numero:131} }) });
  const server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(() => { server.closeAllConnections(); return new Promise(r => server.close(r)); });
  const base = "http://127.0.0.1:" + server.address().port + "/ordens-servico/";
  return {
    base, admin: () => { role = "admin"; }, change: () => { revision++; },
    post: (op, data = {}) => fetch(base + "fotos-chrome/" + op, { method:"POST", headers: { Origin: origin, "Content-Type":"application/json" }, body:JSON.stringify(data) }),
    upload: (number, source = origin, bytes = png) => {
      const body = new FormData(); body.append("arquivo", new Blob([bytes],{type:"image/png"}), "teste.png");
      return fetch(base + "23/fotos-bling?numero=" + number,{method:"POST",headers:{Origin:source},body});
    },
  };
}
test("apenas o administrador acessa a fila, o celular valida origem, ordem e conteúdo",async t => {
  const f = await fixture(t, async () => []);
  assert.equal((await (await fetch(f.base+"conexao-fotos")).json()).modo,"fila-chrome");
  assert.equal((await f.post("proxima")).status,403);
  assert.equal((await f.upload("131","https://example.org")).status,403);
  assert.equal((await f.upload("132")).status,409);
  assert.equal((await f.upload("131",origin,Buffer.from("abc"))).status,400);
});
test("fila do Chrome persiste, deduplica, recupera a reserva e confirma após a releitura", {
  skip: !process.env.FOTOS_TEST_PORT && "Requer MariaDB local descartável",
}, async t => {
  const db = await mysql.createConnection({host:"127.0.0.1",port:Number(process.env.FOTOS_TEST_PORT),user:"root",database:"rodrinox_fotos_test"});
  t.after(() => db.end());
  const q = async (sql,args) => (await db.execute(sql,args))[0];
  await q("DROP TABLE IF EXISTS rp_os_fotos_fila");
  const f = await fixture(t,q);
  await (await fetch(f.base+"conexao-fotos")).json();
  await q("DELETE FROM rp_os_fotos_estacao");
  assert.equal((await (await fetch(f.base+"conexao-fotos")).json()).estacaoRecente,false);
  const first = await f.upload("131"); assert.equal(first.status,202);
  const queued = await first.json(); assert.equal(queued.pendente,true);
  assert.equal((await (await f.upload("131")).json()).foto,queued.foto);
  f.admin(); const claim = async () => (await (await f.post("proxima")).json()).foto;
  let job = await claim(); assert.equal(job.id,"23"); assert.equal(job.imagem,png.toString("base64")); assert.equal(await claim(),null);
  const action = (a,extra={}) => f.post(job.tarefa+"/"+a,{reserva:job.reserva,...extra});
  assert.equal((await action("registrar")).status,200);
  assert.equal((await action("revisar")).status,200); f.change(); assert.equal((await action("revisar")).status,409);
  const previous = job.reserva;
  await q("UPDATE rp_os_fotos_fila SET validade=DATE_SUB(NOW(),INTERVAL 1 MINUTE)");
  job = await claim(); assert.equal(job.tentou,true); assert.notEqual(job.reserva,previous);
  assert.equal((await action("confirmar",{reserva:previous})).status,409);
  assert.equal((await action("confirmar",{nome:job.nome,ordem:"24",numero:"131"})).status,409);
  assert.equal((await action("revisar")).status,200);
  assert.equal((await action("confirmar",{nome:job.nome,ordem:job.id,numero:job.numero})).status,200);
  assert.equal(await claim(),null); assert.equal((await (await f.upload("131")).json()).confirmado,true);
  const [row] = await q("SELECT arquivo,confirmado_em FROM rp_os_fotos_fila"); assert.equal(row.arquivo,null); assert.ok(row.confirmado_em);
  const summary = await (await fetch(f.base+"fotos-resumo?ids=23&fotos="+queued.foto)).json();
  assert.equal(summary.estacaoRecente,true);
  assert.equal(+summary.recibos[0].confirmado,1);
  assert.deepEqual((await (await fetch(f.base+"fotos-resumo?ids=24&fotos="+queued.foto)).json()).recibos,[]);
  await q("UPDATE rp_os_fotos_estacao SET consulta=DATE_SUB(NOW(), INTERVAL 10 MINUTE)");
  assert.equal((await (await fetch(f.base+"conexao-fotos")).json()).estacaoRecente,false);
  const stats = summary.ordens[0];
  assert.equal(+stats.anexadas,1); assert.equal(+stats.pendentes,0);
});

test("recuperação manual exige edição e reserva na OS correta e só confirma a foto conferida", {
  skip: !process.env.FOTOS_TEST_PORT && "Requer MariaDB local descartável",
}, async t => {
  const db = await mysql.createConnection({host:"127.0.0.1",port:Number(process.env.FOTOS_TEST_PORT),user:"root",database:"rodrinox_fotos_test"});
  t.after(() => db.end());
  const q = async (sql,args) => (await db.execute(sql,args))[0];
  await q("DROP TABLE IF EXISTS rp_os_fotos_fila");
  const f = await fixture(t,q);
  const reserve = numero => fetch(f.base+"23/fotos-pendentes",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({numero})});
  for (const bytes of [png,Buffer.concat([png,Buffer.from("2")])]) assert.equal((await f.upload("131",origin,bytes)).status,202);
  assert.equal((await reserve("131")).status,403);
  f.admin();
  assert.equal((await reserve("132")).status,409);
  const batch = await (await reserve("131")).json();
  assert.equal(batch.fotos.length,2);
  assert.equal((await (await f.post("proxima")).json()).foto,null);
  const [first,second] = batch.fotos;
  const file = (order,task) => fetch(f.base+order+"/fotos-pendentes/"+task+"/arquivo");
  assert.equal((await file("24",first.tarefa)).status,404);
  const download = await file("23",first.tarefa);
  assert.equal(download.status,200);
  assert.ok(download.headers.get("content-disposition").includes(first.nome));
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),png);
  const meta = {reserva:batch.reserva,ordem:"23",numero:"131",nome:first.nome};
  assert.equal((await f.post(first.tarefa+"/confirmar",meta)).status,400);
  assert.equal((await f.post(second.tarefa+"/confirmar",{...meta,conferida:true})).status,409);
  assert.equal((await f.post(first.tarefa+"/confirmar",{...meta,conferida:true})).status,200);
  assert.equal((await file("23",first.tarefa)).status,404);
  assert.equal((await file("23",second.tarefa)).status,200);
  await q("UPDATE rp_os_fotos_fila SET validade=DATE_SUB(NOW(),INTERVAL 1 MINUTE)");
  assert.equal((await file("23",second.tarefa)).status,404);
  assert.equal((await (await f.post("proxima")).json()).foto.tarefa,second.tarefa);
});

test("imagens nos complementos entram uma vez na fila e o PDF continua disponível no portal", {
  skip: !process.env.FOTOS_TEST_PORT && "Requer MariaDB local descartável",
}, async t => {
  const db = await mysql.createConnection({host:"127.0.0.1",port:Number(process.env.FOTOS_TEST_PORT),user:"root",database:"rodrinox_fotos_test"});
  t.after(() => db.end());
  const q = async (sql,args) => (await db.execute(sql,args))[0];
  await q("DROP TABLE IF EXISTS rp_os_fotos_fila, rp_os_anexos");
  const f = await fixture(t,q);
  async function attach(bytes,mime,name) {
    const body = new FormData();
    body.append("arquivo",new Blob([bytes],{type:mime}),name);
    const res = await fetch(f.base+"23/anexos",{method:"POST",headers:{Origin:origin},body});
    assert.ok(res.ok);
    return res.json();
  }
  const image = await attach(png,"image/png","maquina.png");
  assert.equal(image.foto.pendente,true);
  assert.equal((await attach(png,"image/png","maquina.png")).foto.foto,image.foto.foto);
  assert.equal((await (await f.upload("131")).json()).foto,image.foto.foto);
  const pdf = await attach(Buffer.from("%PDF-1.4\nregistro"),"application/pdf","recebimento.pdf");
  assert.equal(pdf.foto,undefined);
  const local = await (await fetch(f.base+"23/complementos")).json();
  assert.equal(local.anexos.length,2);
  assert.equal((await q("SELECT COUNT(*) AS total FROM rp_os_fotos_fila"))[0].total,1);
});
