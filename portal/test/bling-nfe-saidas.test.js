import assert from "node:assert/strict";
import { once } from "node:events";
import { gzipSync } from "node:zlib";
import test from "node:test";
import express from "express";
import mysql from "mysql2/promise";
import { createNfeOpsTable } from "../migrations/20261201-bling-nfe-ops.js";
import { createNfeManualTable } from "../migrations/20261201-bling-nfe-manual.js";
import { manualNfePayload } from "../src/bling-nfe-manual.js";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { mountBlingOutgoingNfe } from "../src/bling-nfe-routes.js";
import { filterOutgoing, nfeOutFilters, nfeOutRow, NFE_STATUS } from "../src/bling-nfe-saidas.js";

const key = "3".repeat(44);
const invoice = { id: 20, tipo: 1, numero: "000456", dataEmissao: "2026-11-25 15:00:00",
  situacao: 6, contato: { nome: "Oficina São José", numeroDocumento: "01.234.567/0001-89" }, loja: { id: 10 }, chaveAcesso: key };
const cancelled = { ...invoice, id: 21, numero: "000448", situacao: 2, dataEmissao: "2026-11-19 08:00:00" };
const range = "de=2026-10-31&ate=2026-11-30";

test("mapeia situações e pesquisa registros por nome, documento e número com zeros", () => {
  assert.equal(NFE_STATUS[6], "Emitida DANFE");
  assert.equal(nfeOutRow(invoice).valorCentavos, null);
  assert.equal(nfeOutRow({ ...invoice, valorNota: 1234.56 }).valorCentavos, 123456);
  assert.equal(nfeOutRow({ ...invoice, tipo: 0 }), null);
  const source = [nfeOutRow(invoice), nfeOutRow(cancelled)];
  for (const q of ["456", "000456"]) assert.deepEqual(filterOutgoing(source, { q }).map(row => row.id), ["20"]);
  for (const q of ["sao josé", "01.234.567/0001-89"]) assert.equal(filterOutgoing(source, { q, canal: "10" }).length, 2);
  assert.equal(nfeOutFilters({ situacao: "1" }).pagina, 1);
  assert.equal(nfeOutFilters({ situacao: "2" }), null);
  assert.equal(nfeOutFilters({ de: "2020-01-01", ate: "2026-11-30" }), null);
});

async function startApp(t, upstream, detail = async (_resource, id) => ({ data: { ...invoice, id: Number(id), valorNota: 1234.56 } })) {
  const app = express();
  app.use(express.json());
  const cache = new Map();
  const operations = new Map();
  const manual = new Map();
  const movements = new Map();
  const requestLog = [];
  mountBlingOutgoingNfe(app, {
    guard: (permission, handler) => (req, res, next) => {
      if (req.get("x-test-permission") !== permission) return res.sendStatus(403);
      req.usuario = { id: 4 };
      Promise.resolve(handler(req, res)).catch(next);
    },
    request: async (path, options) => {
      requestLog.push([path, options]);
      return upstream(path, options);
    },
    cachedDetail: detail,
    readStored: async key => cache.get(key),
    saveStored: async (key, result) => cache.set(key, result),
    q: async (sql, args = []) => {
      if (sql.includes("CREATE TABLE")) return;
      if (sql.includes("rp_bling_nfe_movimentos")) {
        if (sql.startsWith("SELECT")) {
          const row = movements.get(args.join("/"));
          return row ? [{ ...row }] : [];
        }
        if (sql.startsWith("INSERT")) {
          movements.set(args.slice(0, 2).join("/"), { acao: args[2], estado: "pendente", deposito: args[3], usuario_id: args[4] });
        } else if (sql.startsWith("DELETE")) movements.delete(args.join("/"));
        else if (args.length === 3) movements.get(args.slice(1).join("/")).estado = args[0];
        else if (args.length === 6) {
          movements.set(args.slice(4).join("/"), { acao: args[0], estado: args[1], deposito: args[2], usuario_id: args[3] });
        } else assert.fail(sql);
        return;
      }
      if (sql.includes("rp_bling_nfe_manual")) {
        if (sql.startsWith("SELECT")) return manual.has(args[0]) ? [manual.get(args[0])] : [];
        if (sql.startsWith("INSERT")) manual.set(args[0], { state: "pending", payload_hash: args[1], user_id: args[2] });
        else if (sql.startsWith("UPDATE")) Object.assign(manual.get(args[2]), { state: args[0], nfe_id: args[1] });
        else if (sql.startsWith("DELETE")) manual.delete(args[0]);
        else assert.fail(sql);
        return;
      }
      if (sql.startsWith("SELECT")) {
        return [...operations.values()].filter(row => row.record === args[0] &&
          (args[1] === "gerar" ? row.operation === "gerar" : row.operation !== "gerar"));
      }
      if (sql.startsWith("INSERT")) {
        operations.set(args[0] + args[1], { operation: args[0], record: args[1], state: "pending" });
      } else if (sql.startsWith("UPDATE")) {
        Object.assign(operations.get(args[2] + args[3]), { state: args[0], nfe_id: args[1] });
      } else if (sql.startsWith("DELETE")) operations.delete(args[0] + args[1]);
      else assert.fail(sql);
    },
    lock: async (_id, run) => run(),
    configured: () => true,
    audit: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {
    requestLog,
    call: (path = "", { permission = "ver", body, origin = "https://rodrinoxpro.com.br" } = {}) =>
      fetch("http://127.0.0.1:" + server.address().port + "/fiscal/saidas" + path, {
        method: body ? "POST" : "GET",
        headers: { "x-test-permission": "bling.fiscal." + permission, Origin: origin, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

test("a listagem do período busca canceladas separadamente, reaproveita cache e preenche valores pelos detalhes", async t => {
  const api = await startApp(t, path => Response.json({ data: path.includes("situacao=2") ? [cancelled] : [invoice] }));
  const list = await (await api.call("?" + range)).json();
  assert.equal(list.quantidade, 2);
  assert.deepEqual(list.data.map(row => row.situacao), [6, 2]);
  assert.deepEqual(list.valores, { 20: null, 21: null });
  assert.equal((await (await api.call("?" + range + "&q=448")).json()).quantidade, 1);
  assert.equal(api.requestLog.length, 2);
  assert.equal((await (await api.call("/valores?ids=20,21")).json()).data[20], 123456);
  assert.equal((await api.call("/valores?ids=externo")).status, 400);
});

test("consolida DANFEs e exporta XML em lote pelo identificador oficial da NF-e", async t => {
  const example = await PDFDocument.create();
  example.addPage();
  const pdf = Buffer.from(await example.save());
  const api = await startApp(t, path => {
    if (path.startsWith("nfe/documento/")) {
      const content = path.endsWith("pdf") ? pdf : Buffer.from('<?xml version="1.0"?><nfeProc/>');
      return Response.json({ data: [{ conteudo: gzipSync(content).toString("base64") }] });
    }
    return Response.json({ data: path.endsWith("/20") ? invoice : { ...cancelled, chaveAcesso: "2".repeat(44) } });
  });
  const get = (formato, permission = "exportar") => api.call("/documentos", { permission, body: { ids: ["20", "21"], formato } });
  assert.equal((await get("pdf", "ver")).status, 403);
  const combined = await get("pdf");
  assert.equal(combined.status, 200);
  assert.equal((await PDFDocument.load(new Uint8Array(await combined.arrayBuffer()))).getPageCount(), 2);
  const zipped = await get("xml");
  assert.equal(zipped.status, 200);
  assert.equal(Object.keys(unzipSync(new Uint8Array(await zipped.arrayBuffer()))).length, 2);
});

test("transmissão exige origem, permissão e nota de saída pendente e bloqueia reenvio incerto", async t => {
  const api = await startApp(t, (path, options) => {
    if (options?.method === "POST") throw new Error("timeout");
    return Response.json({ data: { ...invoice, situacao: 1 } });
  });
  const send = (permission, origin) => api.call("/enviar/20", { permission, origin, body: { confirmar: true } });
  assert.equal((await send("ver")).status, 403);
  assert.equal((await send("enviar", "https://external.test")).status, 403);
  assert.equal((await send("enviar")).status, 502);
  assert.equal((await send("enviar")).status, 409);
  assert.equal((await api.call("/excluir/20", { permission: "excluir", body: { confirmar: true } })).status, 409);
  assert.deepEqual(api.requestLog.filter(call => call[1]?.method === "POST").map(call => call[0]), ["nfe/20/enviar?enviarEmail=false"]);
});

test("gerar a partir de pedido reaproveita o registro da operação e não chama a SEFAZ", async t => {
  const api = await startApp(t, (path, options) => options?.method
    ? Response.json({ idNotaFiscal: 43 }, { status: 201 })
    : Response.json({ data: { id: 32, numero: "7", notaFiscal: { id: 0 } } }));
  const generate = () => api.call("/gerar/32", { permission: "incluir", body: { confirmar: true } });
  assert.deepEqual(await (await generate()).json(), { estado: "confirmado", id: "43" });
  assert.deepEqual(await (await generate()).json(), { estado: "confirmado", id: "43", repetido: true });
  assert.deepEqual(api.requestLog.map(call => call[0]), ["pedidos/vendas/32", "pedidos/vendas/32/gerar-nfe"]);
});

const mysqlUrl = process.env.BLING_TEST_MYSQL_URL;
test("a migração fiscal é reexecutável e mantém uma única tentativa por operação e documento", { skip: !mysqlUrl }, async t => {
  const url = new URL(mysqlUrl);
  assert.equal(url.pathname, "/rodrinox_bling_test");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  const db = await mysql.createConnection(mysqlUrl);
  t.after(() => db.end());
  const record = String(Date.now());
  await db.execute(createNfeOpsTable);
  await db.execute("INSERT INTO rp_bling_nfe_ops(operation,record_id,user_id) VALUES ('enviar',?,7)", [record]);
  await db.execute(createNfeOpsTable);
  const [[row]] = await db.execute("SELECT operation,state FROM rp_bling_nfe_ops WHERE record_id=? AND operation IN ('enviar','excluir') ORDER BY operation=? DESC LIMIT 1", [record, "enviar"]);
  assert.deepEqual(row, { operation: "enviar", state: "pending" });
  await assert.rejects(db.execute("INSERT INTO rp_bling_nfe_ops(operation,record_id,user_id) VALUES ('enviar',?,9)", [record]), { code: "ER_DUP_ENTRY" });
});

const manualForm = {
  numero: "000570", data: "2026-11-30", hora: "21:20", natureza: "27", finalidade: "1", fretePorConta: "9",
  contato: { nome: "Cliente de teste", tipoPessoa: "F", numeroDocumento: "529.982.247-25", contribuinte: "9",
    endereco: { endereco: "Rua de teste", numero: "10", municipio: "Jundiaí", bairro: "Centro", uf: "SP", cep: "13200-000" } },
  itens: [{ codigo: "P-1", descricao: "Produto de teste", unidade: "UN", quantidade: "2", valor: "180,20",
    tipo: "P", classificacaoFiscal: "7326.90.90", origem: "0" }], confirmar: true,
};

test("formulário usa somente campos oficiais e valida os dados sem inventar numeração, emissão ou tributação", () => {
  const { payload } = manualNfePayload({ ...manualForm, tipo: 0, situacao: 5, serie: 9, dataEmissao: "2027-02-01" });
  assert.equal(payload.tipo, 1);
  assert.equal(payload.numero, "570");
  assert.equal(payload.dataOperacao, "2026-11-30 21:20:00");
  for (const key of ["situacao", "serie", "dataEmissao"]) assert.equal(payload[key], undefined);
  assert.equal(payload.itens[0].valor, 180.2);
  assert.equal(payload.itens[0].origem, 0);
  assert.equal(payload.contato.numeroDocumento, "52998224725");
  assert.ok(manualNfePayload({ ...manualForm, itens: [{ ...manualForm.itens[0], origem: "" }] }).erro);
  assert.ok(manualNfePayload({ ...manualForm, finalidade: "4" }).erro);
  assert.ok(manualNfePayload({ ...manualForm, data: "2026-11-31" }).erro);
});

test("grava a inclusão manual no Bling uma vez e nunca solicita a transmissão", async t => {
  const api = await startApp(t, (path, options) => {
    if (options?.method === "POST") {
      assert.equal(path, "nfe");
      assert.equal(options.body.contato.nome, manualForm.contato.nome);
      return Response.json({ data: { id: 40, numero: "570" } }, { status: 201 });
    }
    return Response.json({ data: [] });
  });
  assert.equal((await api.call("/manual", { body: manualForm })).status, 403);
  assert.equal((await api.call("/manual", { permission: "incluir", origin: "https://externo.example", body: manualForm })).status, 403);
  const create = body => api.call("/manual", { permission: "incluir", body });
  const result = await create(manualForm);
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { id: "40", numero: "570" });
  assert.equal((await create(manualForm)).status, 200);
  assert.equal((await create({ ...manualForm, observacoes: "Outro conteúdo" })).status, 409);
  assert.equal(api.requestLog.filter(([, options]) => options?.method === "POST").length, 1);
  assert.ok(api.requestLog.some(([path]) => path.includes("situacao=2")));
});

test("bloqueia numeração cancelada e impede repetição quando a gravação manual fica incerta", async t => {
  const api = await startApp(t, (path, options) => {
    if (options?.method === "POST") throw new Error("connection closed");
    return Response.json({ data: path.includes("numero=570") && path.includes("situacao=2") ? [{ numero: "000570" }] : [] });
  });
  const create = body => api.call("/manual", { permission: "incluir", body });
  assert.equal((await create(manualForm)).status, 409);
  const other = { ...manualForm, numero: "571" };
  assert.equal((await create(other)).status, 502);
  assert.equal((await create(other)).status, 409);
  assert.equal(api.requestLog.filter(([, options]) => options?.method === "POST").length, 1);
});

test("a chave única da inclusão manual protege o número fiscal entre sessões", {
  skip: !process.env.BLING_TEST_MYSQL_URL,
}, async () => {
  const connection = await mysql.createConnection(process.env.BLING_TEST_MYSQL_URL);
  try {
    await connection.query(createNfeManualTable);
    await connection.query(createNfeManualTable);
    const params = ["950000001", "a".repeat(64), 5];
    await connection.beginTransaction();
    await connection.execute("INSERT INTO rp_bling_nfe_manual (numero,payload_hash,user_id) VALUES (?,?,?)", params);
    await assert.rejects(connection.execute("INSERT INTO rp_bling_nfe_manual (numero,payload_hash,user_id) VALUES (?,?,?)", params), { code: "ER_DUP_ENTRY" });
    const [[row]] = await connection.execute("SELECT state,user_id FROM rp_bling_nfe_manual WHERE numero=?", [params[0]]);
    assert.equal(row.state, "pending");
    assert.equal(row.user_id, 5);
  } finally {
    await connection.rollback();
    await connection.end();
  }
});

test("lança e estorna estoque em depósito ativo com permissão específica e sem duplicar o movimento", async t => {
  const api = await startApp(t, (path, options) => {
    if (options?.method === "POST") return new Response(null, { status: 204 });
    if (path === "depositos/44") return Response.json({ data: { id: 44, situacao: 1 } });
    return Response.json({ data: invoice });
  });
  const path = "/movimentos/estoque/20";
  const body = { acao: "lancar", deposito: "44", confirmar: true };
  assert.equal((await api.call(path, { permission: "contas", body })).status, 403);
  const send = payload => api.call(path, { permission: "estoque", body: payload });
  assert.equal((await send(body)).status, 200);
  assert.equal((await (await send(body)).json()).repetido, true);
  assert.equal((await send({ acao: "estornar", confirmar: true })).status, 200);
  assert.deepEqual(api.requestLog.filter(([, options]) => options?.method === "POST").map(([path]) => path),
    ["nfe/20/lancar-estoque/44", "nfe/20/estornar-estoque"]);
});

test("recusa estorno financeiro repetido após resultado incerto", async t => {
  const api = await startApp(t, (_path, options) => {
    if (options?.method === "POST") throw new Error("connection lost");
    return Response.json({ data: invoice });
  });
  const send = acao => api.call("/movimentos/contas/20", { permission: "contas", body: { acao, confirmar: true } });
  assert.equal((await send("estornar")).status, 502);
  assert.equal((await send("estornar")).status, 409);
  assert.equal((await send("lancar")).status, 409);
  assert.equal(api.requestLog.filter(([, options]) => options?.method === "POST").length, 1);
});
