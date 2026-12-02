import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { mountServiceOperations, serviceAccountPlan, serviceFiscalPlan, serviceStockPlan } from "../src/service-order-operations.js";

const contact = {
  id: 12, nome: "Cliente teste", tipo: "F", numeroDocumento: "52998224725", indicadorIe: 9,
  endereco: { geral: { endereco: "Rua A", numero: "1", bairro: "Centro", municipio: "Jundiaí", uf: "SP", cep: "13201001" } },
};
const product = { id: 98, nome: "Peça X", codigo: "X", tipo: "P", situacao: "A", formato: "S", unidade: "UN",
  tributacao: { ncm: "84195090", origem: 0 } };
const products = new Map([[product.id, product]]);
const installment = (day, valor) => ({ dataVencimento: "2026-12-" + day, valor, formaPagamento: { id: 9 } });
const order = (id, changes = {}) => ({
  id, numero: id + 100, contato: { id: contact.id, nome: contact.nome }, loja: { id: 3 },
  pecas: [{ produto: { id: product.id }, quantidade: 1, valorUnitario: 100, desconto: 10 }],
  servicos: [], totalPecas: 90, totalServicos: 0, total: 90,
  parcelas: [installment("10", 30), installment("20", 60)], ...changes,
});
const fields = { numero: "128", data: "2026-12-02", hora: "14:30", natureza: "7" };

test("agrupa peças do mesmo cliente e loja e conserva preços líquidos e parcelas", () => {
  for (const type of ["nfe", "nfce"]) {
    const plan = serviceFiscalPlan([order(1), order(2)], contact, products, type, fields);
    assert.equal(plan.valor, 180);
    assert.equal(plan.body.itens.length, 2);
    assert.equal(plan.body.itens[0].valor, 90);
    assert.equal(plan.body.parcelas.reduce((sum, p) => sum + p.valor, 0), 180);
    assert.match(plan.body.observacoes, /#101, #102/);
  }
  assert.throws(() => serviceFiscalPlan([order(1), order(2, { contato: { id: 76 } })], contact, products, "nfe", fields), /mesmo cliente/);
  assert.throws(() => serviceFiscalPlan([order(1), order(2, { loja: { id: 76 } })], contact, products, "nfe", fields), /mesma loja/);
  assert.throws(() => serviceFiscalPlan([order(1)], { ...contact, tipo: "J" }, products, "nfce", fields), /pessoa física/);
  const mixed = serviceFiscalPlan([order(1, { total: 160, totalServicos: 70, parcelas: [installment("20", 160)] })], contact, products, "nfe", fields);
  assert.equal(mixed.valor, 90);
  assert.equal(mixed.body.parcelas, undefined);
  assert.equal(mixed.hasServices, true);
});

test("cria títulos por parcela e consolida peças repetidas em uma saída no depósito", () => {
  const accounts = serviceAccountPlan(order(1));
  assert.deepEqual(accounts.map(step => step.body.numeroDocumento), ["OS-1-1", "OS-1-2"]);
  assert.deepEqual(accounts.map(step => step.body.valor), [30, 60]);
  assert.throws(() => serviceAccountPlan(order(1, { total: 91 })), /soma das parcelas/);
  const row = order(1).pecas[0];
  const [step] = serviceStockPlan(order(1, { pecas: [row, { ...row, quantidade: 2.25 }] }), { id: 5 }, products);
  assert.equal(step.body.quantidade, 3.25);
  assert.equal(step.body.operacao, "S");
  assert.equal(step.body.deposito.id, 5);
});

async function fixture(t) {
  const app = express();
  app.use(express.json());
  const jobs = [];
  const writes = [];
  let refuseNext;
  mountServiceOperations(app, {
    guard: (permissions, handler) => [(req, res, next) => {
      const granted = ["bling.vendas.ver", ...String(req.get("X-Permissao") || "").split(" ")];
      if (!permissions.every(permission => granted.includes(permission))) return res.sendStatus(403);
      req.usuario = { id: 1 };
      req.blingAccess = { permissions: Object.fromEntries(granted.map(key => [key, true])) };
      Promise.resolve(handler(req, res)).catch(next);
    }],
    configured: () => true,
    lock: (_keys, action) => action(),
    invalidate: async () => {},
    audit: async () => {},
    async q(sql, args = []) {
      if (sql.startsWith("CREATE TABLE") || sql.includes("rp_bling_nfe_manual")) return [];
      if (sql.includes("WHERE modelo=? AND numero=?")) return jobs.filter(row => row.modelo === args[0] && row.numero === args[1]);
      if (sql.startsWith("SELECT")) return jobs.filter(row => sql.includes("os_id IN") ? row.grupo === args.at(-1) && args.slice(0, -1).includes(row.os_id) : row.os_id === args[0]);
      if (sql.startsWith("INSERT")) {
        for (let i = 0; i < args.length; i += 8) {
          const [os_id, grupo, job, revisao, modelo, usuario_id, resultados, numero] = args.slice(i, i + 8);
          jobs.push({ os_id, grupo, job, revisao, modelo, usuario_id, resultados, numero, estado: "pendente" });
        }
      } else if (sql.startsWith("UPDATE")) {
        for (const row of jobs.filter(job => job.job === args.at(-1))) {
          if (args.length === 1) row.estado = "pendente";
          else {
            [row.estado, row.resultados] = args;
            if (args.length === 4) row.remoto_id = args[2];
          }
        }
      } else if (sql.startsWith("DELETE")) {
        jobs.splice(0, jobs.length, ...jobs.filter(job => job.job !== args[0]));
      } else throw Error(sql);
      return [];
    },
    async request(path, options) {
      if (options?.method === "POST") {
        writes.push([path, options.body]);
        if (refuseNext?.(writes.length, path)) return Response.json({}, { status: 429 });
        return Response.json({ data: { id: 200 + writes.length } }, { status: 201 });
      }
      if (path.startsWith("ordens/servico/")) return Response.json({ data: order(Number(path.split("/").at(-1))) });
      if (path === "produtos/98") return Response.json({ data: product });
      if (path === "depositos/5") return Response.json({ data: { id: 5, situacao: 1, descricao: "Principal" } });
      if (path.startsWith("estoques/saldos/5?")) return Response.json({ data: [{ produto: { id: 98 }, depositos: [{ id: 5, saldoFisico: 10 }] }] });
      if (path === "naturezas-operacoes/7") return Response.json({ data: { id: 7, situacao: 1, padrao: 1 } });
      if (path === "contatos/12") return Response.json({ data: contact });
      if (/^nfce?\?/.test(path)) return Response.json({ data: [] });
      if (path === "contas/receber/boletos?idOrigem=201") return Response.json({ contas: [{ id: 82, valor: 90 }] });
      throw Error(path);
    },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port + "/ordens-servico/operacoes/";
  async function call(path, body, permission) {
    return fetch(url + path, {
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json", Origin: "https://rodrinoxpro.com.br", "X-Permissao": permission },
    });
  }
  return { call, writes, jobs, refuse: value => { refuseNext = value; } };
}

test("grava uma única nota agrupada com revisão e permite consultar seu histórico", async t => {
  const { call, writes } = await fixture(t);
  const body = { ...fields, ordens: [1, 2] };
  assert.equal((await call("nfce", body, "bling.fiscal.incluir")).status, 403);
  const perm = "bling.fiscal.incluir_nfce";
  const preview = await (await call("nfce", body, perm)).json();
  assert.equal(preview.total, 180);
  assert.equal(writes.length, 0);
  assert.equal((await call("nfce", { ...body, confirmar: true, revisao: "incorreta" }, perm)).status, 409);
  const confirmed = await (await call("nfce", { ...body, confirmar: true, revisao: preview.revisao }, perm)).json();
  assert.equal(confirmed.id, "201");
  assert.equal((await (await call("nfce", body, perm)).json()).id, confirmed.id);
  assert.equal((await call("nfe", { ...body, ordens: [2, 3] }, "bling.fiscal.incluir")).status, 409);
  const history = await (await call("2/historico", null, "bling.fiscal.ver")).json();
  assert.equal(history.data[0].id, confirmed.id);
  const boletos = await (await call("2/boletos", null, "bling.financeiro.ver")).json();
  assert.equal(boletos.data[0].id, 82);
  assert.equal(writes.length, 1);
});

test("retoma apenas parcelas recusadas após um lançamento parcial", async t => {
  const { call, writes, refuse } = await fixture(t);
  const body = { ordens: [1] };
  const perm = "bling.financeiro.incluir";
  const preview = await (await call("contas", body, perm)).json();
  refuse(index => index === 2);
  const done = { ...body, confirmar: true, revisao: preview.revisao };
  assert.equal((await call("contas", done, perm)).status, 429);
  const partial = await (await call("contas", body, perm)).json();
  assert.equal(partial.jaConfirmados, 1);
  assert.equal(partial.itens[0].label, "Parcela 2");
  assert.equal((await (await call("contas", done, perm)).json()).estado, "confirmado");
  assert.deepEqual(writes.map(([, payload]) => payload.numeroDocumento), ["OS-1-1", "OS-1-2", "OS-1-2"]);
});
