import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { interpretarMcd } from "../src/pedidos-mcd.js";

const header = [
  "RESTAURANTE".padEnd(20), "PEDIDO".padEnd(12), "DATA".padEnd(13), "ITEM".padEnd(15), "QTDE".padEnd(10),
  "DESCRIÇÃO".padEnd(53), "PREÇO UNIT R$".padEnd(20), "PREÇO UNIT US$".padEnd(20),
  "RESPONSVEL".padEnd(24), "OBSERVAÇÃO".padEnd(254), "OC CNPJ RESTAURANTE",
].join("");
const fixtureRow = (values = {}) => {
  const widths = [20, 10, 15, 15, 10, 53, 20, 20, 24, 254, 4, 18];
  const keys = ["restaurante", "numero", "emissao", "codigo", "quantidade", "descricao", "reais", "dolares", "responsavel", "observacao", "oc", "cnpj"];
  return keys.map((key, i) => String(values[key] ?? "").padEnd(widths[i])).join("");
};
const order = {
  restaurante: "LOJA A", numero: "000100", emissao: "19/11/2026", cnpj: "00.000.000/0000-00",
  codigo: "001", quantidade: "1", descricao: "AVALIAÇÃO TÉCNICA", reais: "1,00", responsavel: "SOLICITANTE", oc: "N",
};
const file = (...rows) => Buffer.from([header, ...rows.map(fixtureRow)].join("\r\n") + "\r\n", "latin1");

test("interpreta a largura fixa, caracteres acentuados e campos vazios", () => {
  assert.deepEqual(interpretarMcd(file(order)), [{
    restaurante: order.restaurante, cnpj: order.cnpj, numero: order.numero, emissao: "2026-11-19",
    itens: [{ codigo: "001", quantidade: "1", descricao: "AVALIAÇÃO TÉCNICA", reais: "1.00",
      dolares: null, responsavel: "SOLICITANTE", observacao: null, oc: "N" }],
  }]);
});

test("agrupa vários pedidos e itens e incorpora linhas de continuação", () => {
  const contents = file(order, { descricao: "DO CONJUNTO", observacao: "Primeira observação." },
    { codigo: "002", quantidade: "2,50", dolares: "1,25", descricao: "SERVIÇO" },
    { ...order, numero: "000101", codigo: "005" });
  const [a, b] = interpretarMcd(contents);
  assert.equal(a.itens.length, 2);
  assert.equal(a.itens[0].descricao, "AVALIAÇÃO TÉCNICA DO CONJUNTO");
  assert.equal(a.itens[0].observacao, "Primeira observação.");
  assert.equal(a.itens[1].dolares, "1.25");
  assert.equal(b.numero, "000101");
  assert.equal(b.itens[0].codigo, "005");
});

test("recusa cabeçalho divergente, data impossível e continuação sem pedido", () => {
  assert.throws(() => interpretarMcd(Buffer.from("Pedido;001")), /cabeçalho/);
  assert.throws(() => interpretarMcd(file({ ...order, emissao: "31/02/2026" })), /data/);
  assert.throws(() => interpretarMcd(file({ descricao: "texto" })), /continuação/);
});

const mysqlUrl = process.env.PEDIDOS_TEST_MYSQL_URL;
test("integra importação, autorização, auditoria, PCP e tarefas com o banco do portal", {
  skip: !mysqlUrl && "Requer banco descartável rodrinox_pedidos_test",
}, async t => {
  const url = new URL(mysqlUrl);
  assert.equal(url.pathname, "/rodrinox_pedidos_test");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  Object.assign(process.env, {
    DB_HOST: url.hostname, DB_PORT: url.port, DB_NAME: url.pathname.slice(1),
    DB_USER: decodeURIComponent(url.username), DB_PASSWORD: decodeURIComponent(url.password), CENTRAL_PEDIDOS_MODE: "homologacao",
  });
  const { q, pool } = await import("../src/db.js");
  const { ensurePedidosSchema } = await import("../migrations/20261201-central-pedidos.js");
  const { importarAnexo, sincronizarPedidos } = await import("../src/central-pedidos-import.js");
  const { ensureTaskBoard } = await import("../src/tasks-official.js");
  const { default: app } = await import("../src/server.js");
  t.after(() => pool.end());
  const ddl = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  for (const statement of ddl.split(";")) if (statement.replace(/^--.*$/mg, "").trim()) await q(statement);
  await ensurePedidosSchema();
  await ensureTaskBoard();
  const run = randomBytes(5).toString("hex");
  const sessions = {};
  const users = {};
  for (const [label, perfil] of [["Admin", "admin"], ["Operador", "colaborador"], ["Leitor", "colaborador"], ["Bloqueado", "colaborador"]]) {
    const user = await q("INSERT INTO usuarios (nome,username,perfil) VALUES (?,?,?)", [label, label.toLowerCase() + run, perfil]);
    users[label] = user.insertId;
    sessions[label] = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(sessions[label]).digest("hex");
    await q("INSERT INTO sessoes (token_hash,usuario_id,expira_em) VALUES (?,?,NOW()+INTERVAL 1 DAY)", [tokenHash, user.insertId]);
  }
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = "http://127.0.0.1:" + server.address().port + "/colaborador";
  const api = async (path, usuario = "Admin", method = "GET", body) => {
    const multipart = body instanceof FormData;
    const reply = await fetch(root + (path.startsWith("/api/") ? path : "/api/central-pedidos/homologacao" + path), {
      method, headers: {
        Cookie: "rp_sessao=" + sessions[usuario], "X-Portal": "1", ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
      }, body: multipart ? body : body ? JSON.stringify(body) : undefined,
    });
    const content = reply.headers.get("Content-Type");
    return [reply.status, content?.includes("application/json") ? await reply.json() : await reply.text()];
  };
  const ok = async (...args) => {
    const [status, response] = await api(...args);
    assert.ok(status >= 200 && status < 300, JSON.stringify([args.slice(0, 3), status, response]));
    return response;
  };
  await ok("/api/menu/niveis/" + users.Operador, "Admin", "PUT", { niveis: {
    "central-pedidos": "colaborador", "pedidos.comentar": "colaborador", "pedidos.notificacoes": "colaborador",
  } });
  await ok("/api/menu/niveis/" + users.Leitor, "Admin", "PUT", { niveis: { "central-pedidos": "colaborador" } });
  assert.equal((await api("/resumo", "Bloqueado"))[0], 403);
  assert.equal((await api("/responsaveis", "Leitor"))[0], 403);
  const inactive = await q("INSERT INTO usuarios (nome,username,perfil,ativo) VALUES (?,?,?,0)", ["Inativo", "inativo" + run, "colaborador"]);
  const candidates = await ok("/responsaveis");
  assert.ok(candidates.some(({ id, email }) => id === users.Bloqueado && email === null));
  assert.ok(!candidates.some(({ id }) => id === inactive.insertId));
  assert.equal((await api("/api/central-pedidos/oficial/resumo"))[0], 404);
  const number = "7" + BigInt("0x" + run).toString().slice(0, 9);
  const item = { ...order, numero: number };
  const origin = {
    remetente: "central.pedidos@centraldepedidosmcd.com", mensagemId: "<" + run + "@example.test>", indice: 0,
    pasta: "ARCOS DOURADOS", recebido: new Date("2026-11-24T02:30:00Z"), assunto: "Transmissão",
  };
  const attachment = { filename: "pedidos.txt", content: file(item) };
  assert.equal((await importarAnexo(attachment, origin, [users.Admin, users.Operador])).importados, 1);
  assert.equal((await importarAnexo(attachment, { ...origin, pasta: "INBOX" })).duplicados, 1);
  assert.equal((await importarAnexo(attachment, { ...origin, mensagemId: "<reenvio-" + run + "@example.test>" })).duplicados, 1);
  const changes = await importarAnexo({ ...attachment, content: file({ ...item, quantidade: "3" }) },
    { ...origin, recebido: new Date("2026-11-25T03:50:00Z") });
  assert.equal(changes.atualizados, 1);
  const [pedido] = (await ok("/pedidos?numero=" + number + "&inicio=2026-11-23&fim=2026-11-23")).rows;
  assert.equal(pedido.numero, number);
  assert.equal(pedido.recebido_em, "2026-11-24T02:30:00Z");
  assert.equal((await ok("/pedidos?numero=" + number + "&inicio=2026-11-24&fim=2026-11-24")).total, 0);
  assert.equal((await ok("/resumo", "Operador")).avisos[0].id, pedido.id);
  const path = "/pedidos/" + pedido.id;
  await ok(path + "/visualizar", "Operador", "POST");
  assert.equal((await ok("/resumo", "Operador")).avisos.length, 0);
  assert.ok((await ok("/resumo")).avisos.some(order => order.id === pedido.id));
  assert.equal((await api(path, "Leitor", "PATCH", { status: "em_analise" }))[0], 403);
  assert.equal((await api(path, "Leitor", "PATCH", { responsavel_id: users.Bloqueado }))[0], 403);
  assert.equal((await api(path, "Admin", "PATCH", { responsavel_id: inactive.insertId }))[0], 400);
  await ok(path, "Admin", "PATCH", { responsavel_id: users.Bloqueado });
  assert.equal((await ok(path)).pedido.responsavel_id, users.Bloqueado);
  assert.equal((await api("/resumo", "Bloqueado"))[0], 403);
  await ok(path, "Admin", "PATCH", { status: "em_analise", tipo: "avaliacao", prazo: "2026-12-14", responsavel_id: users.Operador });
  await ok(path + "/comentarios", "Operador", "POST", { texto: "Análise iniciada." });
  const complementary = new FormData();
  complementary.set("arquivo", new Blob(["projeto de teste"]), "projeto.txt");
  const newFile = await ok(path + "/anexos", "Operador", "POST", complementary);
  assert.equal(await ok(path + "/anexos/" + newFile.id, "Leitor"), "projeto de teste");
  const pcp = await ok(path + "/pcp", "Admin", "POST", {});
  assert.deepEqual(await ok(path + "/pcp", "Admin", "POST", {}), pcp);
  assert.ok((await ok("/pcp")).some(order => order.id === pedido.id));
  const op = await ok(path + "/op", "Admin", "POST", { referencia: Date.now() });
  assert.deepEqual(await ok(path + "/op", "Admin", "POST", op), op);
  const project = Date.now();
  const [board] = await q("SELECT state_json FROM rp_task_board WHERE id=1");
  const state = JSON.parse(board.state_json);
  state.projects.push({ id: project, name: "Projeto de teste", createdById: users.Admin, visibility: "shared" });
  await q("UPDATE rp_task_board SET state_json=? WHERE id=1", [JSON.stringify(state)]);
  const task = await ok(path + "/tarefa", "Admin", "POST", { projeto: project, prioridade: "alta" });
  assert.deepEqual(await ok(path + "/tarefa", "Admin", "POST", { projeto: project }), task);
  const detail = await ok(path);
  assert.equal(detail.itens[0].quantidade, "3.000000");
  assert.equal(detail.versoes.length, 2);
  assert.equal(detail.visualizacoes[0].nome, "Operador");
  assert.equal(detail.vinculos.length, 3);
  assert.equal(detail.comentarios[0].autor, "Operador");
  assert.ok((await ok(path + "/originais/" + detail.origens[0].id + "?ver=1")).includes("AVALIAÇÃO TÉCNICA"));
  const old = await ok(path + "/versoes/" + detail.versoes[1].id);
  assert.equal(old.itens[0].quantidade, "1.000000");
  assert.equal((await api(path + "/versoes/" + old.versao.id, "Leitor"))[0], 403);
  assert.equal((await api("/exportar", "Leitor"))[0], 403);
  assert.ok((await ok("/exportar?numero=" + number)).includes(number));
  assert.ok((await ok("/api/monitoramento/central-pedidos?modo=homologacao")).producao >= 1);
  await ok(path, "Admin", "PATCH", { arquivado: true });
  assert.equal((await ok("/pedidos?numero=" + number)).total, 0);
  assert.equal((await ok("/pedidos?numero=" + number + "&arquivado=1")).total, 1);

  const disconnected = sincronizarPedidos(async () => { throw Object.assign(new Error("offline"), { code: "ECONNRESET" }); });
  await assert.rejects(disconnected.conclusao, { code: "ECONNRESET" });
  const envelope = { from: [{ address: origin.remetente }], subject: "Pedidos", messageId: "<mail-" + run + "@example.test>" };
  const mailNumber = "8" + number.slice(1);
  const raw = Buffer.from([
    "From: " + origin.remetente, "Subject: Pedidos", "Message-ID: " + envelope.messageId,
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="fixture"', '', '--fixture',
    'Content-Type: text/plain; name="pedido.txt"', 'Content-Disposition: attachment; filename="pedido.txt"',
    'Content-Transfer-Encoding: base64', '', file({ ...item, numero: mailNumber }).toString("base64"), '--fixture--', '',
  ].join("\r\n"));
  const fake = {
    connect: async () => {}, close: () => {},
    list: async () => [{ path: "ARCOS DOURADOS", flags: new Set() }],
    mailboxOpen: async (_pasta, options) => { assert.equal(options.readOnly, true); return { uidValidity: 1n, uidNext: 2 }; },
    search: async () => [1],
    fetchOne: async (_uid, options) => options.source ? { source: raw } : { envelope, internalDate: new Date(), size: raw.length },
  };
  const sync = await sincronizarPedidos(async () => fake).conclusao;
  assert.equal(sync.mensagens, 2);
  assert.equal(sync.importados, 1);
  assert.equal(sync.duplicados, 1);
  assert.equal((await sincronizarPedidos(async () => fake).conclusao).mensagens, 0);
  assert.equal((await ok("/pedidos?numero=" + mailNumber)).total, 1);
  const info = await ok("/integracao");
  assert.ok(info.ultima);
  assert.ok(info.runs.some(run => run.status === "falha" && run.erro === "ECONNRESET"));
});
