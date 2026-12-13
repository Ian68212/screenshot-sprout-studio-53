import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { randomUUID } from "node:crypto";
import { servicoNaturezasFiscais, aplicarNaturezaNaFicha, mountNaturezasFiscais } from "../src/fiscal-naturezas.js";
import { naturezaPadrao, TIPOS_NATUREZA } from "../src/fiscal-naturezas-model.js";

const company = "12345678000195", actor = { id: 7, ip: "127.0.0.1" };
function database() {
  let data = { rows: [], revisions: [], operations: [], maps: [], next: 1, audits: [] };
  async function q(sql, p = []) {
    if (sql.startsWith("INSERT INTO rp_fiscal_natureza_operacao")) { if (!data.operations.some(x => x.cnpj === p[0] && x.chave === p[1])) data.operations.push({ cnpj: p[0], chave: p[1], hash: p[2], autor: p[3], resposta: null }); return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT hash,autor,resposta")) return data.operations.filter(x => x.cnpj === p[0] && x.chave === p[1]);
    if (sql.startsWith("UPDATE rp_fiscal_natureza_operacao")) { data.operations.find(x => x.cnpj === p[1] && x.chave === p[2]).resposta = p[0]; return { affectedRows: 1 }; }
    if (sql.startsWith("INSERT INTO rp_fiscal_natureza(")) { const id = data.next++; data.rows.push({ id, cnpj: p[0], chave: p[1], descricao: p[2], ativa: p[3], dados: p[4], versao: 1 }); return { insertId: id }; }
    if (sql.startsWith("INSERT INTO rp_fiscal_natureza_revisao")) { assert(!data.revisions.some(x => x.natureza === p[0] && x.versao === p[1])); data.revisions.push({ natureza: p[0], versao: p[1], cnpj: p[2], dados: p[3] }); return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT natureza,versao,dados")) return data.revisions.filter(x => x.cnpj === p[0] && x.natureza === p[1] && x.versao === p[2]);
    if (sql.startsWith("SELECT id,versao,dados") && sql.includes(" AND id=?")) return data.rows.filter(x => x.cnpj === p[0] && x.id === p[1]);
    if (sql.startsWith("UPDATE rp_fiscal_natureza SET descricao")) { const row = data.rows.find(x => x.cnpj === p[4] && x.id === p[5]); Object.assign(row, { descricao: p[0], ativa: p[1], dados: p[2], versao: row.versao + 1 }); return { affectedRows: 1 }; }
    if (sql.startsWith("UPDATE rp_fiscal_natureza SET ativa")) { const row = data.rows.find(x => x.cnpj === p[3] && x.id === p[4]); Object.assign(row, { ativa: p[0], dados: p[1], versao: row.versao + 1 }); return { affectedRows: 1 }; }
    if (sql.startsWith("INSERT IGNORE INTO rp_fiscal_natureza_padroes")) { if (!data.maps.some(x => x.cnpj === p[0])) data.maps.push({ cnpj: p[0], dados: p[1], versao: 1 }); return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT dados,versao FROM rp_fiscal_natureza_padroes")) return data.maps.filter(x => x.cnpj === p[0]);
    if (sql.startsWith("UPDATE rp_fiscal_natureza_padroes")) { const row = data.maps.find(x => x.cnpj === p[2]); row.dados = p[0]; row.versao++; return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT COUNT(*) total") || sql.startsWith("SELECT id,versao,dados")) {
      const rows = data.rows.filter(x => x.cnpj === p[0] && (!sql.includes(" AND ativa=?") || x.ativa === p[1])); return sql.startsWith("SELECT COUNT") ? [{ total: rows.length }] : rows;
    }
    throw Error("SQL inesperado no teste: " + sql);
  }
  return { q, transaction: async fn => { const before = structuredClone(data); try { return await fn(q); } catch (error) { data = before; throw error; } },
    auditar: async (...args) => { data.audits.push(args.slice(0, 4)); }, preparar: async () => {}, emitente: async () => company, state: () => data };
}
const config = (descricao = "Venda") => ({ ...naturezaPadrao(), descricao });
const ficha = () => ({ natureza: "Antes", serie: "1", numero: "478", uf: "SP", cliente: "Teste", itens: JSON.stringify([{ codigo: "KIT", quantidade: "1", preco: "100", detalhes: { dados: {} } }]) });

test("criação idempotente e edição otimista preservam todas as revisões", async () => {
  const db = database(), service = servicoNaturezasFiscais(db), body = { chave: randomUUID(), dados: config() };
  const first = await service.salvar(body, actor), retry = await service.salvar(body, actor);
  assert.deepEqual(retry, first); assert.equal(db.state().rows.length, 1); assert.equal(db.state().revisions.length, 1); assert.equal(db.state().audits.length, 1);
  await assert.rejects(service.salvar({ ...body, dados: config("Outro") }, actor), { status: 409 });
  const second = await service.salvar({ id: first.id, versao: first.versao, chave: randomUUID(), dados: config("Venda nova") }, actor);
  assert.equal(second.versao, 2); assert.equal(db.state().revisions.length, 2); assert.equal(JSON.parse(db.state().revisions[0].dados).descricao, "Venda");
  await assert.rejects(service.salvar({ id: first.id, versao: 1, chave: randomUUID(), dados: config("Perda") }, actor), { status: 409 });
  assert.equal((await service.obter(first.id)).dados.descricao, "Venda nova");
});

test("padrões só aceitam ativo/mesmo emitente/tipo e impedem desativação ou mudança incompatível", async () => {
  const db = database(), service = servicoNaturezasFiscais(db), first = await service.salvar({ chave: randomUUID(), dados: config() }, actor);
  const defaults = await service.padroes(); defaults.padroes.Venda = first.id;
  await service.salvarPadroes({ ...defaults, chave: randomUUID() }, actor);
  await assert.rejects(service.estado(first.id, { versao: 1, ativa: false, chave: randomUUID() }, actor), { status: 409 });
  await assert.rejects(service.salvar({ id: first.id, versao: 1, chave: randomUUID(), dados: { ...config(), tipo: "entrada" } }, actor), { status: 409 });
  const invalid = await service.padroes(); invalid.padroes.Entrada = first.id;
  await assert.rejects(service.salvarPadroes({ ...invalid, chave: randomUUID() }, actor), { status: 422 });
  const other = servicoNaturezasFiscais({ ...db, emitente: async () => "00000000000191" });
  await assert.rejects(other.obter(first.id), { status: 404 });
  const otherDefaults = await other.padroes(); otherDefaults.padroes.Venda = first.id;
  await assert.rejects(other.salvarPadroes({ ...otherDefaults, chave: randomUUID() }, actor), { status: 404 });
  assert.equal(db.state().rows[0].ativa, 1);
});

test("desativação é reversível e versões usadas nas fichas continuam imutáveis", async () => {
  const db = database(), service = servicoNaturezasFiscais(db), first = await service.salvar({ chave: randomUUID(), dados: config("Venda inicial") }, actor);
  await service.estado(first.id, { versao: 1, ativa: false, chave: randomUUID() }, actor);
  assert.equal((await service.listar()).total, 0); assert.equal((await service.listar({ situacao: "inativas" })).total, 1);
  const old = await aplicarNaturezaNaFicha(db.q, "Venda", { ...ficha(), naturezaId: String(first.id), naturezaVersao: "1", naturezaSnapshot: '{"descricao":"forjada"}' }, { cnpj: company });
  assert.equal(old.natureza, "Venda inicial"); assert.equal(JSON.parse(old.naturezaSnapshot).descricao, "Venda inicial");
  await assert.rejects(aplicarNaturezaNaFicha(db.q, "Venda", old, { cnpj: company, exigirAtual: true }), { status: 409 });
  await assert.rejects(service.aplicar({ id: first.id, versao: 1, tipo: "Venda", dados: ficha() }), { status: 409 });
  const activated = await service.estado(first.id, { versao: 2, ativa: true, chave: randomUUID() }, actor); assert.equal(activated.versao, 3);
  await assert.rejects(aplicarNaturezaNaFicha(db.q, "Venda", old, { cnpj: "00000000000191" }), { status: 404 });
});

test("snapshot órfão é recusado e legado sem vínculo não sofre alteração", async () => {
  const db = database(), d = ficha();
  assert.equal(await aplicarNaturezaNaFicha(db.q, "Venda", d), d);
  await assert.rejects(aplicarNaturezaNaFicha(db.q, "Venda", { ...d, naturezaSnapshot: "{}" }), { status: 422 });
});

test("rotas negam usuário não autorizado e POST sem mesma origem/JSON", async t => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.get("x-role")) req.usuario = { id: 1, ativo: true, senha_provisoria: false, perfil: req.get("x-role") }; next(); });
  let calls = 0;
  mountNaturezasFiscais(app, fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next), { listar: async () => { calls++; return { registros: [] }; }, salvar: async () => { calls++; return { id: 1 }; } });
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port + "/fiscal/central/naturezas";
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { "x-role": "colaborador" } })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { "x-role": "admin", "content-type": "application/json", origin: "https://site-invasor.invalid" }, body: "{}" })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { "x-role": "admin", "content-type": "text/plain", origin: "https://rodrinoxpro.com.br" }, body: "{}" })).status, 403);
  const result = await fetch(url, { method: "POST", headers: { "x-role": "admin", "content-type": "application/json", origin: "https://rodrinoxpro.com.br" }, body: "{}" });
  assert.equal(result.status, 200); assert.equal(result.headers.get("cache-control"), "private, no-store"); assert.equal(calls, 1);
});
