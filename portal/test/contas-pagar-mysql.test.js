import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import mysql from "mysql2/promise";
import { createContasPagarService, loadPayableOrigins, mountContasPagar } from "../src/oficina/contas-pagar.js";

// Este arquivo nunca usa DB_HOST/DB_NAME nem as conexões da aplicação. O único
// destino permitido é o MariaDB local e descartável criado pelo workflow de CI.
function disposableDatabase(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "mysql:" && ["127.0.0.1", "localhost"].includes(url.hostname)
      && url.pathname === "/rodrinox_bling_test" && !url.search && !url.hash ? value : null;
  } catch { return null; }
}
const mysqlUrl = disposableDatabase(process.env.BLING_TEST_MYSQL_URL);
const columns = ["Fornecedor", "Data emissão", "Data vencimento", "Valor documento", "Valor pago", "Situação", "Número documento", "Data liquidação", "Conta financeira", "Histórico", "Categoria", "Forma pagamento", "Competência", "Desconto", "Tipo de pagamento", "CNPJ/CPF", "E-mail", "Observações", "Campo legado"];
const cashColumns = ["Data", "Cliente", "Categoria", "Histórico", "Tipo", "Valor"];
const userId = 7001;
const form = (overrides = {}) => ({ supplier: "Fornecedor integração", history: "Lançamento da fixture MariaDB", method: "Boleto", bank: "Banco de teste", category: "Manutenção", due: "2026-12-20", competence: "2026-12-01", discount: 500, amount: 10000, type: "Única", document: "TESTE-MYSQL", taxId: "", email: "financeiro@example.test", notes: "Somente dados descartáveis de teste", ...overrides });
const payment = (version, value, overrides = {}) => ({ operation: randomUUID(), version, value, date: "2026-12-12", bank: "Banco de teste", ...overrides });

// Lista fechada, filhos antes dos pais. As tabelas rp_bling_* utilizadas pelos
// outros arquivos de teste não são consultadas, alteradas nem removidas aqui.
const fixtureTables = ["rp_cp_anexo", "rp_conta_pagar_meta", "rp_conta_pagar_operacao", "of_documento_arquivo", "of_titulo", "alimentacao_comprovantes", "alimentacao_erp_vinculos", "alimentacao_fechamentos", "ind_arquivo", "ind_registro", "rp_erp_registro", "auditoria"];
const fixtureSchema = [
  `CREATE TABLE rp_erp_registro (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, modulo VARCHAR(32) NOT NULL,
    linha_origem INT UNSIGNED, dados LONGTEXT NOT NULL,
    versao INT UNSIGNED NOT NULL DEFAULT 1, operacao CHAR(36) CHARACTER SET ascii,
    UNIQUE KEY origem(modulo,linha_origem), UNIQUE KEY operacao(operacao), KEY busca(modulo,id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE auditoria (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id BIGINT,
    acao VARCHAR(80), detalhe TEXT, ip VARCHAR(80)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE of_titulo (
    id BIGINT UNSIGNED PRIMARY KEY, registro BIGINT UNSIGNED NOT NULL,
    os BIGINT UNSIGNED NOT NULL, doc BIGINT UNSIGNED NULL, parcela INT NOT NULL,
    tipo VARCHAR(32) NOT NULL, KEY registro(registro)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE of_documento_arquivo (
    doc BIGINT UNSIGNED PRIMARY KEY, nome VARCHAR(255) NOT NULL, mime VARCHAR(100) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE alimentacao_fechamentos (
    id BIGINT UNSIGNED PRIMARY KEY, status VARCHAR(40) NOT NULL, restaurante_id BIGINT UNSIGNED
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE alimentacao_erp_vinculos (
    fechamento_id BIGINT UNSIGNED PRIMARY KEY, registro_id BIGINT UNSIGNED NOT NULL UNIQUE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE alimentacao_comprovantes (
    fechamento_id BIGINT UNSIGNED NOT NULL, tipo VARCHAR(30) NOT NULL,
    PRIMARY KEY(fechamento_id,tipo)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE ind_registro (
    grupo VARCHAR(20) NOT NULL, id BIGINT UNSIGNED NOT NULL, dados LONGTEXT NOT NULL,
    PRIMARY KEY(grupo,id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE ind_arquivo (
    id BIGINT UNSIGNED PRIMARY KEY, nome VARCHAR(255) NOT NULL, mime VARCHAR(100) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE rp_cp_anexo (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, registro_id BIGINT UNSIGNED NOT NULL,
    nome VARCHAR(255) NOT NULL, mime VARCHAR(100) NOT NULL, tamanho INT UNSIGNED NOT NULL,
    corpo MEDIUMBLOB NOT NULL, autor BIGINT UNSIGNED NOT NULL,
    criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(registro_id) REFERENCES rp_erp_registro(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

test("Contas a pagar: HTTP, transações e concorrência no MariaDB descartável", {
  skip: !mysqlUrl && "Requer BLING_TEST_MYSQL_URL local com schema rodrinox_bling_test",
  timeout: 120000,
}, async t => {
  const pool = mysql.createPool(mysqlUrl);
  const q = async (sql, parameters = []) => (await pool.execute(sql, parameters))[0];
  let verifiedDatabase = false, server, transactionGate;
  const unexpectedErrors = [];
  async function dropFixtures() {
    assert.equal(verifiedDatabase, true, "Reset exige verificação do banco descartável");
    for (const table of fixtureTables) await q("DROP TABLE IF EXISTS `" + table + "`");
  }
  t.after(async () => {
    try {
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
    } finally {
      try { if (verifiedDatabase) await dropFixtures(); }
      finally { await pool.end(); }
    }
  });
  const [database] = await q("SELECT DATABASE() AS nome");
  assert.equal(database.nome, "rodrinox_bling_test", "Nenhuma fixture pode tocar outro schema");
  verifiedDatabase = true;
  await dropFixtures();
  for (const sql of fixtureSchema) await q(sql);

  const transaction = async callback => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const gate = transactionGate;
      if (gate) {
        gate.connections.add(connection.threadId);
        if (gate.connections.size === 2) { transactionGate = null; gate.release(); }
        await gate.ready;
      }
      const result = await callback(async (sql, parameters = []) => (await connection.execute(sql, parameters))[0]);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  };
  const audit = (user, action, detail, ip, run = q) => run(
    "INSERT INTO auditoria(usuario_id,acao,detalhe,ip) VALUES(?,?,?,?)",
    [user, action, detail ? String(detail).slice(0, 500) : null, ip ?? null],
  );
  const service = createContasPagarService({ q, transaction, audit,
    baseLocal: async () => ({ resumo: { contas_pagar: { colunas: columns }, caixa_bancos: { colunas: cashColumns } } }),
    today: () => "2026-12-12",
  });
  await service.ready();
  const app = express();
  app.use(express.json());
  // Autenticação sintética exclusivamente neste servidor de teste. O serviço e
  // as rotas reais continuam responsáveis por verificar cada permissão.
  app.use((req, res, next) => {
    const role = req.get("x-test-role") || "admin";
    req.usuario = role === "anonymous" ? null : { id: userId, ativo: 1, perfil: role === "admin" ? "admin" : "colaborador", senha_provisoria: false };
    req.of = { "contas-pagar": role !== "blocked", comprar: role === "admin", pagar: role === "admin", "emissao-notas": role === "admin" };
    next();
  });
  const router = express.Router();
  mountContasPagar(router, service);
  app.use("/colaborador/api/oficina", router);
  app.use((error, req, res, next) => {
    unexpectedErrors.push({ message: error.message, code: error.code });
    res.status(500).json({ erro: error.code || error.message });
  });
  server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  const base = "http://127.0.0.1:" + server.address().port + "/colaborador/api/oficina/contas-pagar";
  async function api(path = "", body, role = "admin") {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-test-role": role, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    const json = await response.json();
    return { status: response.status, body: json, cache: response.headers.get("cache-control") };
  }
  function expectStatus(result, expected = 200) {
    assert.equal(result.status, expected, JSON.stringify(result.body));
    return result.body;
  }
  async function create(overrides = {}) {
    return expectStatus(await api("/salvar", { operation: randomUUID(), record: form(overrides) }));
  }
  async function listing(role = "admin") {
    const result = await api("", undefined, role);
    assert.equal(result.cache, "private, no-store");
    return expectStatus(result).records;
  }
  async function stored(id) {
    const [row] = await q("SELECT r.*,m.dados AS meta,m.criado_por,m.atualizado_por FROM rp_erp_registro r LEFT JOIN rp_conta_pagar_meta m ON m.registro_id=r.id WHERE r.id=?", [id]);
    assert.ok(row);
    return { ...row, values: Object.fromEntries(columns.map((name, index) => [name, JSON.parse(row.dados)[index]])), meta: row.meta == null ? null : JSON.parse(row.meta) };
  }
  async function operations(keys) {
    return q("SELECT * FROM rp_conta_pagar_operacao WHERE operacao IN (" + keys.map(() => "?").join(",") + ")", keys);
  }
  async function cash(keys) {
    const rows = await q("SELECT id,dados,operacao FROM rp_erp_registro WHERE modulo='caixa_bancos' AND operacao IN (" + keys.map(() => "?").join(",") + ") ORDER BY id", keys);
    return rows.map(row => ({ ...row, values: Object.fromEntries(cashColumns.map((name, index) => [name, JSON.parse(row.dados)[index]])) }));
  }
  async function audits(key) {
    const rows = await q("SELECT usuario_id,acao,detalhe FROM auditoria ORDER BY id");
    return rows.filter(row => JSON.parse(row.detalhe).operation === key);
  }
  async function concurrent(requests) {
    let release, reject;
    const ready = new Promise((resolve, fail) => { release = resolve; reject = fail; });
    const gate = { ready, release, connections: new Set() };
    transactionGate = gate;
    const timer = setTimeout(() => reject(Error("As duas transações não chegaram à barreira")), 10000);
    try {
      const results = await Promise.all(requests.map(request => request()));
      assert.equal(gate.connections.size, 2, "A corrida deve usar duas conexões MariaDB distintas");
      return results;
    } finally { clearTimeout(timer); transactionGate = null; release(); }
  }

  await t.test("criação, metadados, edição preservada e conflito de versão", async () => {
    expectStatus(await api("", undefined, "anonymous"), 401);
    expectStatus(await api("", undefined, "blocked"), 403);
    const body = { operation: randomUUID(), record: form({ amount: 123456, discount: 1000 }) };
    const created = expectStatus(await api("/salvar", body));
    assert.equal(created.version, 1);
    const original = await stored(created.id);
    assert.equal(original.values["Valor documento"], "1234,56");
    assert.equal(original.values["Desconto"], "10,00");
    assert.equal(original.meta.criadoNoModulo, true);
    assert.equal(original.meta.notes, body.record.notes);
    assert.equal(original.criado_por, userId);
    assert.equal(original.atualizado_por, userId);
    const item = (await listing()).find(row => row.id === created.id);
    assert.equal(item.amount, 123456);
    assert.equal(item.balance, 123456, "Desconto já discriminado não deve ser subtraído novamente");
    assert.equal(item.origin.createdInModule, true);
    assert.equal(expectStatus(await api("/salvar", body)).replayed, true);
    assert.equal((await audits(body.operation)).length, 1);

    const raw = JSON.parse(original.dados);
    raw[columns.indexOf("Campo legado")] = "Conteúdo de importação preservado";
    await q("UPDATE rp_erp_registro SET dados=?,linha_origem=9001 WHERE id=?", [JSON.stringify(raw), created.id]);
    const edit = { operation: randomUUID(), id: created.id, version: 1, record: form({ supplier: "Fornecedor atualizado", amount: 120000 }) };
    assert.equal(expectStatus(await api("/salvar", edit)).version, 2);
    const edited = await stored(created.id);
    assert.equal(edited.values["Campo legado"], "Conteúdo de importação preservado");
    assert.equal(edited.values["Fornecedor"], "Fornecedor atualizado");
    assert.equal(edited.values["Valor pago"], "0,00");
    assert.equal(edited.linha_origem, 9001);
    assert.equal(edited.criado_por, userId);
    const stale = { ...edit, operation: randomUUID(), record: form({ amount: 1 }) };
    expectStatus(await api("/salvar", stale), 409);
    assert.equal((await stored(created.id)).versao, 2);
    assert.equal((await operations([stale.operation])).length, 0, "Operação rejeitada deve sofrer rollback");
    assert.equal((await audits(stale.operation)).length, 0);
    expectStatus(await api("/salvar", { ...edit, operation: randomUUID(), version: 2 }, "reader"), 403);
  });

  let paidId;
  await t.test("baixa parcial e integral geram caixa e auditoria exatamente uma vez", async () => {
    const created = await create({ amount: 10000 });
    paidId = created.id;
    const partial = payment(1, "33,33");
    assert.deepEqual(expectStatus(await api("/" + created.id + "/baixar", partial)), { ok: true, id: created.id, version: 2, paidAmount: 3333, balance: 6667 });
    assert.equal(expectStatus(await api("/" + created.id + "/baixar", partial)).replayed, true);
    expectStatus(await api("/" + created.id + "/baixar", { ...partial, value: "33,34" }), 409);
    assert.equal((await cash([partial.operation])).length, 1);
    assert.equal((await audits(partial.operation)).length, 1);
    assert.equal((await stored(created.id)).values["Situação"], "parcial");
    const complete = payment(2, "66,67");
    assert.deepEqual(expectStatus(await api("/" + created.id + "/baixar", complete)), { ok: true, id: created.id, version: 3, paidAmount: 10000, balance: 0 });
    assert.equal(expectStatus(await api("/" + created.id + "/baixar", complete)).replayed, true);
    const movements = await cash([partial.operation, complete.operation]);
    assert.deepEqual(movements.map(row => row.values.Valor), ["33,33", "66,67"]);
    assert(movements.every(row => row.values.Tipo === "D" && row.values.Data === "12/12/2026"));
    assert.equal((await audits(complete.operation)).length, 1);
    const item = (await listing()).find(row => row.id === created.id);
    assert.equal(item.status, "paid");
    assert.equal(item.paidAmount, 10000);
    assert.equal(item.balance, 0);
    assert.equal(item.paidDate, "2026-12-12");
    assert.equal(item.canPay, false);
  });

  await t.test("duas baixas concorrentes com operações diferentes não pagam duas vezes", async () => {
    const created = await create({ amount: 5000 });
    const attempts = [payment(1, "50,00"), payment(1, "50,00")];
    const responses = await concurrent(attempts.map(body => () => api("/" + created.id + "/baixar", body)));
    assert.deepEqual(responses.map(result => result.status).sort(), [200, 409], JSON.stringify(responses));
    const keys = attempts.map(body => body.operation);
    assert.equal((await cash(keys)).length, 1);
    assert.equal((await operations(keys)).length, 1, "Operação perdedora não pode deixar registro concluído");
    assert.equal((await stored(created.id)).values["Valor pago"], "50,00");
    assert.equal((await stored(created.id)).versao, 2);
    assert.equal((await Promise.all(keys.map(audits))).flat().length, 1);
  });

  await t.test("repetição concorrente do mesmo identificador retorna o resultado sem novo caixa", async () => {
    const created = await create({ amount: 1500 });
    const body = payment(1, "15,00");
    const results = await concurrent([() => api("/" + created.id + "/baixar", body), () => api("/" + created.id + "/baixar", body)]);
    for (const result of results) expectStatus(result);
    assert.equal(results.filter(result => result.body.replayed === true).length, 1);
    assert.equal((await cash([body.operation])).length, 1);
    assert.equal((await operations([body.operation])).length, 1);
    assert.equal((await audits(body.operation)).length, 1);
    assert.equal((await stored(created.id)).versao, 2);
  });

  await t.test("categoria em lote é atômica, versionada e exige administração", async () => {
    const first = await create(), second = await create();
    const body = { operation: randomUUID(), items: [{ id: second.id, version: 1 }, { id: first.id, version: 1 }], category: "Serviços contábeis" };
    expectStatus(await api("/categorias", body, "reader"), 403);
    const result = expectStatus(await api("/categorias", body));
    assert.deepEqual(result.items, [{ id: first.id, version: 2 }, { id: second.id, version: 2 }]);
    assert.equal(expectStatus(await api("/categorias", body)).replayed, true);
    for (const id of [first.id, second.id]) {
      const row = await stored(id);
      assert.equal(row.values.Categoria, body.category);
      assert.equal(row.meta.category, body.category);
      assert.equal(row.versao, 2);
    }
    assert.equal((await audits(body.operation)).length, 2);
    const conflict = { operation: randomUUID(), items: [{ id: first.id, version: 2 }, { id: second.id, version: 1 }], category: "Não gravar" };
    expectStatus(await api("/categorias", conflict), 409);
    assert.equal((await stored(first.id)).values.Categoria, body.category);
    assert.equal((await stored(first.id)).versao, 2);
    assert.equal((await operations([conflict.operation])).length, 0);
  });

  await t.test("SQL de origens e evidências preserva vínculos e bloqueia alterações genéricas", async () => {
    const os = await create(), meal = await create(), industry = await create(), manual = await create();
    await q("INSERT INTO of_titulo(id,registro,os,doc,parcela,tipo) VALUES(?,?,?,?,?,?)", [301, os.id, 71, 701, 1, "contas_pagar"]);
    await q("INSERT INTO of_documento_arquivo(doc,nome,mime) VALUES(?,?,?)", [701, "nota-os.pdf", "application/pdf"]);
    await q("INSERT INTO alimentacao_fechamentos(id,status,restaurante_id) VALUES(?,?,?)", [801, "aguardando_pagamento", 90]);
    await q("INSERT INTO alimentacao_erp_vinculos(fechamento_id,registro_id) VALUES(?,?)", [801, meal.id]);
    await q("INSERT INTO alimentacao_comprovantes(fechamento_id,tipo) VALUES(?,?),(?,?)", [801, "nf", 801, "boleto"]);
    await q("INSERT INTO ind_registro(grupo,id,dados) VALUES('titulos',?,?)", [401, JSON.stringify({ registro: Number(industry.id), tipo: "contas_pagar", origem: 14, arquivo: 901, baixas: [{ arquivo: 902 }] })]);
    await q("INSERT INTO ind_arquivo(id,nome,mime) VALUES(?,?,?),(?,?,?)", [901, "nota-industrial.pdf", "application/pdf", 902, "comprovante.png", "image/png"]);
    const file = await q("INSERT INTO rp_cp_anexo(registro_id,nome,mime,tamanho,corpo,autor) VALUES(?,?,?,?,?,?)", [manual.id, "comprovante-manual.pdf", "application/pdf", 7, Buffer.from("fixture"), userId]);
    const records = new Map((await listing()).map(row => [row.id, row]));
    assert.deepEqual([os, meal, industry, manual].map(row => records.get(row.id).origin.type), ["os", "alimentacao", "industrial", "manual"]);
    assert.equal(records.get(os.id).attachments[0].url, "/colaborador/api/oficina/ordens/71/notas/701/arquivo");
    assert.deepEqual(records.get(meal.id).attachments.map(row => row.url).sort(), ["/colaborador/api/oficina/titulos-alimentacao/801/boleto", "/colaborador/api/oficina/titulos-alimentacao/801/nf"]);
    assert.equal(records.get(meal.id).canPay, true);
    assert.deepEqual(records.get(industry.id).attachments.map(row => row.url).sort(), ["/colaborador/api/oficina/industrial/arquivos/901", "/colaborador/api/oficina/industrial/arquivos/902"]);
    assert.equal(records.get(industry.id).canPay, false);
    assert.equal(records.get(manual.id).attachments[0].url, "/colaborador/api/oficina/contas-pagar/" + manual.id + "/anexos/" + file.insertId);
    assert.equal((await listing("reader")).find(row => row.id === os.id).attachments.length, 0, "Arquivo de OS exige a permissão original de emissão de notas");
    for (const account of [os, meal, industry]) {
      assert.equal(records.get(account.id).canEdit, false);
      assert.equal(records.get(account.id).canDelete, false);
      assert.equal(records.get(account.id).canManageAttachments, false);
      const items = [{ id: account.id, version: 1 }];
      const attempts = [
        ["/salvar", { operation: randomUUID(), id: account.id, version: 1, record: form() }],
        ["/" + account.id + "/baixar", payment(1, "100,00")],
        ["/categorias", { operation: randomUUID(), items, category: "Não gravar" }],
        ["/excluir", { operation: randomUUID(), items }],
      ];
      for (const [path, body] of attempts) expectStatus(await api(path, body), 409);
      assert.equal((await stored(account.id)).versao, 1);
      assert.equal((await operations(attempts.map(([, body]) => body.operation))).length, 0);
    }
    await q("UPDATE of_titulo SET doc=NULL WHERE id=301");
    assert.equal((await listing()).find(row => row.id === os.id).origin.documentId, null);
    await q("INSERT INTO ind_registro(grupo,id,dados) VALUES('titulos',?,?)", [402, JSON.stringify({ registro: Number(os.id), tipo: "contas_pagar" })]);
    await assert.rejects(loadPayableOrigins(q, [os.id]), error => error.status === 409);
    await q("DELETE FROM ind_registro WHERE grupo='titulos' AND id=402");
  });

  await t.test("arquivamento mantém registro, metadados e anexos; contas pagas são preservadas", async () => {
    const created = await create();
    const file = await q("INSERT INTO rp_cp_anexo(registro_id,nome,mime,tamanho,corpo,autor) VALUES(?,?,?,?,?,?)", [created.id, "documento.pdf", "application/pdf", 7, Buffer.from("fixture"), userId]);
    const body = { operation: randomUUID(), items: [{ id: created.id, version: 1 }] };
    assert.deepEqual(expectStatus(await api("/excluir", body)), { ok: true, archived: [created.id] });
    assert.equal(expectStatus(await api("/excluir", body)).replayed, true);
    const row = await stored(created.id);
    assert.equal(row.modulo, "contas_pagar_arquivada");
    assert.equal(row.versao, 2);
    assert.equal(row.meta.arquivadoPor, userId);
    assert.match(row.meta.arquivadoEm, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(row.meta.criadoNoModulo, true);
    assert.equal((await q("SELECT id FROM rp_cp_anexo WHERE id=? AND registro_id=?", [file.insertId, created.id])).length, 1);
    assert.equal((await listing()).some(item => item.id === created.id), false);
    assert.equal((await audits(body.operation)).length, 1);
    assert.ok(paidId);
    const forbidden = { operation: randomUUID(), items: [{ id: paidId, version: 3 }] };
    expectStatus(await api("/excluir", forbidden), 409);
    assert.equal((await stored(paidId)).modulo, "contas_pagar");
    assert.equal((await operations([forbidden.operation])).length, 0);
  });
  assert.deepEqual(unexpectedErrors, [], "A API não pode ocultar erros SQL ou retornar 500 nos fluxos verificados");
});
