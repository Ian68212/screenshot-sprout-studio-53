import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mountManualNfe } from "../src/bling-nfe-manual.js";

const document = {
  confirmar: true, natureza: "7", finalidade: "1", data: "2026-12-08", hora: "09:35", fretePorConta: "9",
  contato: { nome: "Exemplo", tipoPessoa: "J", numeroDocumento: "12345678000101", contribuinte: "9",
    endereco: { endereco: "Rua A", numero: "1", bairro: "Centro", municipio: "Jundiaí", uf: "SP", cep: "13200000" } },
  itens: [{ codigo: "A", descricao: "Peça", unidade: "UN", tipo: "P", quantidade: "1", valor: "1",
    classificacaoFiscal: "84189900", origem: "0" }],
};

function setup(create, detail = () => { throw Error("Indisponível"); }) {
  const rows = new Map(), calls = [];
  let submit;
  mountManualNfe({ get() {}, post(path, action) { submit = action; } }, {
    guard: (_, handler) => handler, configured: () => true, officialOrigin: () => true,
    lock: (_, run) => run(), getJson: detail, audit: async () => {},
    request: async (path, options) => {
      assert.equal(path, "nfe");
      calls.push(options.body);
      return new Response(JSON.stringify({ data: await create(calls.length) }), { status: 201 });
    },
    q: async (sql, args) => {
      if (sql.includes("CREATE TABLE")) return;
      if (sql.startsWith("SELECT")) return [rows.get(args[0])];
      if (sql.startsWith("INSERT")) {
        assert.equal(rows.has(args[0]), false);
        rows.set(args[0], { user_id: args[1], payload_hash: args[2] });
      } else if (sql.includes("SET nfe_id")) rows.get(args[1]).nfe_id = args[0];
      else if (sql.includes("SET numero")) Object.assign(rows.get(args[2]), { numero: args[0], serie: args[1] });
      else throw Error(sql);
    },
  });
  async function save(tentativa, extra) {
    const res = { code: 200, status(n) { this.code = n; return this; }, json(body) { return { code: this.code, body }; } };
    return submit({ body: { ...document, tentativa, ...extra }, usuario: { id: 1 } }, res);
  }
  return { save, calls };
}

test("inclusões e clones usam o número e a série atribuídos pelo ERP", async () => {
  const { save, calls } = setup(n => ({ id: 100 + n, numero: String(700 + n), serie: "003" }));
  const key = randomUUID(), first = await save(key);
  assert.deepEqual(first, { code: 201, body: { id: "101", numero: "701", serie: "003" } });
  assert.deepEqual((await save(key)).body, first.body);
  assert.equal((await save(randomUUID(), { serieOrigem: "9" })).body.numero, "702");
  assert.equal(calls.length, 2);
  for (const payload of calls) {
    assert.equal(Object.hasOwn(payload, "numero"), false);
    assert.equal(Object.hasOwn(payload, "serie"), false);
    assert.deepEqual(payload.naturezaOperacao, { id: 7 });
  }
});

test("se o POST retorna só o ID, repetir consulta a mesma nota", async () => {
  let reads = 0;
  const session = setup(() => ({ id: 19 }), path => {
    assert.equal(path, "nfe/19");
    if (++reads === 1) throw Error("Tente novamente");
    return { id: 19, numero: "00421", serie: "2" };
  });
  const key = randomUUID();
  assert.equal((await session.save(key)).code, 503);
  assert.deepEqual((await session.save(key)).body, { id: "19", numero: "00421", serie: "2" });
  assert.equal(session.calls.length, 1);
});

test("interrupção após solicitar inclusão não repete o POST", async () => {
  const { save, calls } = setup(() => { throw Error("Conexão interrompida"); });
  const key = randomUUID();
  assert.equal((await save(key)).code, 502);
  assert.equal((await save(key)).code, 409);
  assert.equal(calls.length, 1);
});

test("requisição automática rejeita número imposto pelo cliente", async () => {
  const { save, calls } = setup(() => {});
  assert.equal((await save(randomUUID(), { numero: "461" })).code, 400);
  assert.equal(calls.length, 0);
});

test("a gravação leva CFOP corrigido, dados do frete, volumes e intermediador ao ERP", async () => {
  const { save, calls } = setup(() => ({ id: 22, numero: "650", serie: "1" }));
  const data = {
    itens: [{ ...document.itens[0], cfop: "6.916", numeroPedidoCompra: "P123", pesoBruto: "1,25" }],
    transportadora: { nome: "Transportadora", municipio: "Jundiaí", uf: "sp", placa: "ABC1D23", ufVeiculo: "sp" },
    volume: { quantidade: "1", especie: "4", pesoBruto: "3,450", numero: "cx1" },
    intermediador: { cnpj: "12.345.678/0001-01", nomeUsuario: "loja" },
    parcelas: [{ data: "2026-12-20", valor: "1,00", formaPagamento: "8", observacoes: "Parcela única" }]
  };
  assert.equal((await save(randomUUID(), data)).code, 201);
  const payload = calls[0];
  assert.equal(payload.itens[0].cfop, "6916");
  assert.equal(payload.itens[0].numeroPedidoCompra, "P123");
  assert.equal(payload.itens[0].pesoBruto, 1.25);
  assert.equal(payload.transporte.transportador.endereco.uf, "SP");
  assert.equal(payload.transporte.veiculo.placa, "ABC1D23");
  assert.deepEqual(payload.transporte.volume, { quantidade: 1, pesoBruto: 3.45, numero: "cx1", especie: 4 });
  assert.deepEqual(payload.intermediador, { cnpj: "12345678000101", nomeUsuario: "loja" });
  assert.equal(payload.parcelas[0].observacoes, "Parcela única");
  assert.equal((await save(randomUUID(), { ...data, volume: { quantidade: "1,4" } })).code, 400);
  assert.equal(calls.length, 1);
});
