import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mountManualNfe } from "../src/bling-nfe-manual.js";

import { readSourceItem } from "../public/homologacao/bling-nfe-itens.js";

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

test("os campos do editor de item chegam ao contrato fiscal, inclusive valores zero", async () => {
  const { save, calls } = setup(() => ({ id: 20, numero: "10", serie: "1" }));
  const key = "1".repeat(44);
  const item = { ...document.itens[0], cfop: "6.916", icmsSt: "00", icmsOrigem: "0", icmsModalidade: "3",
    icmsAliquota: "17,5", icmsValor: "0,00", tributosAproximados: "0", unidadeTributaria: "KG", quantidadeTributaria: "0,125",
    chaveItem: key, numeroItemOrigem: "2", registroExportacao: "A01", chaveExportacao: key };
  assert.equal((await save(randomUUID(), { itens: [item] })).code, 201);
  const [actual] = calls[0].itens;
  assert.deepEqual(actual.impostos, { valorAproximadoTotalTributos: 0, icms: { st: 0, origem: 0, modalidade: 3, aliquota: 17.5, valor: 0 } });
  assert.deepEqual(actual.unidadeTributavel, { unidade: "KG", quantidade: 0.125 });
  assert.deepEqual(actual.documentoReferenciado, { chaveAcesso: key, numeroItem: "2" });
  assert.deepEqual(actual.exportacao, { registroExportacao: "A01", chaveAcessoNFe: key });
  assert.equal(actual.cfop, "6916");
});

test("campos fiscais inválidos são recusados antes da gravação", async () => {
  const { save, calls } = setup(() => { throw Error("POST inesperado"); });
  for (const bad of [{ icmsAliquota: "101" }, { icmsModalidade: "9" }, { icmsValor: "-1" }, { unidadeTributaria: "KG" },
    { numeroItemOrigem: "1" }, { chaveExportacao: "abc" }]) {
    const result = await save(randomUUID(), { itens: [{ ...document.itens[0], ...bad }] });
    assert.equal(result.code, 400);
  }
  assert.equal(calls.length, 0);
});

test("histórico pagina pedidos, filtra o SKU e exige acesso a vendas", async () => {
  let handler;
  const paths = [];
  const getJson = async path => {
    paths.push(path);
    if (path.startsWith("pedidos/vendas?")) return [{ id: 4, contato: { id: 7 } }, { id: 5, contato: { id: 9 } }];
    assert.equal(path, "pedidos/vendas/4");
    return { numero: "42", data: "2026-12-08", contato: { id: 7 }, itens: [
      { codigo: "A", quantidade: 2, valor: 10, unidade: "UN" }, { codigo: "B", quantidade: 3, valor: 20 }] };
  };
  mountManualNfe({ post() {}, get(path, run) { if (path.endsWith("/historico-item")) handler = run; } },
    { guard: (_, fn) => fn, getJson, configured: () => true });
  const req = { query: { contato: "7", codigo: "A", pagina: "2" }, blingAccess: { permissions: {} } };
  const res = { sendStatus: n => n, json: data => data };
  assert.equal(await handler(req, res), 403);
  assert.equal(paths.length, 0);
  req.blingAccess.permissions["bling.vendas.ver"] = true;
  const result = await handler(req, res);
  assert.deepEqual(result.data, [{ pedido: "42", data: "2026-12-08", unidade: "UN", quantidade: 2, valor: 10 }]);
  assert.equal(result.mais, false);
  assert.match(paths[0], /idContato=7&pagina=2&limite=5/);
  assert.equal(paths.length, 2);
});

test("confere os campos fiscais após salvar sem repetir o POST ao receber divergência", async () => {
  const item = { ...document.itens[0], cfop: "6.916", icmsValor: "0" };
  const confirmed = { id: 22, numero: "15", serie: "1" };
  const session = setup(() => confirmed, () => ({ ...confirmed, itens: [{ codigo: "A", cfop: "5916" }] }));
  const key = randomUUID();
  for (let i = 0; i < 2; i++) {
    const { body } = await session.save(key, { itens: [item] });
    assert.equal(body.id, "22");
    assert.match(body.conferenciaFiscal[0], /6916.*5916/);
    assert.match(body.conferenciaFiscal[1], /ICMS.*0.*não informado/);
  }
  assert.equal(session.calls.length, 1);
});

test("uma conferência fiscal indisponível preserva a identidade da nota já salva", async () => {
  const session = setup(() => ({ id: 22, numero: "15", serie: "1" }));
  const { body } = await session.save(randomUUID(), { itens: [{ ...document.itens[0], cfop: "6916" }] });
  assert.equal(body.numero, "15");
  assert.match(body.conferenciaFiscal[0], /ainda não devolveu/);
});

test("a UF de conferência pertence ao CNPJ emitente da conexão e só usa NF-e de saída emitida", async () => {
  let route;
  const cnpj = "12345678000101";
  const key = (uf, issuer) => uf + "2612" + issuer + "55" + "0".repeat(22);
  const data = {
    "empresas/me/dados-basicos": { cnpj },
    "nfe?tipo=1&pagina=1&limite=100": [
      { situacao: 1, chaveAcesso: key("12", cnpj) },
      { situacao: 6, chaveAcesso: key("50", "99999999000100") },
      { situacao: 6, id: 41 },
    ],
    "nfe/41": { chaveAcesso: key("35", cnpj) },
  };
  mountManualNfe({ post() {}, get(path, fn) { if (path.endsWith("/emitente")) route = fn; } }, {
    configured: () => true, guard: (_, fn) => fn, getJson: async path => data[path],
  });
  const res = { json: body => body };
  assert.deepEqual(await route({}, res), { codigoUf: "35" });
  data["empresas/me/dados-basicos"] = { cnpj: "66666666000100" };
  assert.deepEqual(await route({}, res), { codigoUf: null });
});

test("o lápis aceita estrutura tributável vazia do ERP e preserva pares realmente informados", () => {
  const origem = { cfop: "6916", unidadeTributavel: { unidade: "", quantidade: 0 },
    documentoReferenciado: { chaveAcesso: "", numeroItem: "0" }, impostos: { icms: { valor: 0 } } };
  const draft = readSourceItem(origem, false);
  assert.equal(draft.cfop, "6916");
  assert.equal(draft.quantidadeTributaria, "");
  assert.equal(draft.numeroItemOrigem, "");
  assert.equal(draft.icmsValor, "0");
  const annotated = readSourceItem({ unidadeTributavel: { unidade: "KG", quantidade: "0.25" },
    documentoReferenciado: { chaveAcesso: "1".repeat(44), numeroItem: 2 } }, false);
  assert.equal(annotated.unidadeTributaria, "KG");
  assert.equal(annotated.quantidadeTributaria, "0.25");
  assert.equal(annotated.numeroItemOrigem, "2");
});
