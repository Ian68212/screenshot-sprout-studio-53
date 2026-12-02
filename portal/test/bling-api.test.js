import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { cepAddress, contactPayload, normalizeCnpj, productPayload } from "../src/bling-catalog.js";
import { readBlingFiscalDocument } from "../src/bling-fiscal.js";
import { compareFinanceRows, financeOpenTotals, reuseClosedFinanceDetails } from "../src/bling-finance.js";
import { salesPeriods, summarizeCashMovements, summarizeSales } from "../src/bling-reports.js";

test("valida documentos no cadastro sem alterar a identidade de registros existentes", () => {
  assert.equal(normalizeCnpj("12.ABC.345/01DE-35"), "12ABC34501DE35");
  assert.equal(normalizeCnpj("12.ABC.345/01DE-36"), null);
  assert.equal(normalizeCnpj("04.252.011/0001-10"), "04252011000110");
  assert.equal(normalizeCnpj("00.000.000/0000-00"), null);
  assert.deepEqual(contactPayload({ nome: " Teste ", tipo: "F", numeroDocumento: "529.982.247-25" }, true), {
    nome: "Teste", tipo: "F", numeroDocumento: "52998224725", situacao: "A",
  });
  assert.equal(contactPayload({ numeroDocumento: "52998224725" }), null);
  assert.equal(productPayload({ codigo: "XYZ" }), null);
  assert.equal(productPayload({ nome: "Material", codigo: "M-01", tipo: "V" }, true), null);
  assert.deepEqual(productPayload({ nome: "Material", codigo: "M-01", tipo: "P" }, true), {
    nome: "Material", codigo: "M-01", tipo: "P", formato: "S", situacao: "A",
  });
});

test("grava os dados completos do cliente sem alterar o contrato de edição genérica", () => {
  const contact = {
    nome: " Cliente da OS ", codigo: "C017", tipo: "F", numeroDocumento: "529.982.247-25", situacao: "S",
    rg: "123", indicadorIe: 9, emailNotaFiscal: "fiscal@example.test",
    informacoesContato: "Recepção", observacoes: "Agendar antes da visita",
    endereco: { geral: { cep: "13201-000", uf: "SP", bairro: "Centro", municipio: "Jundiaí", endereco: "Rua A", numero: "55" }},
    dadosAdicionais: { dataNascimento: "1998-04-05" }, tiposContato: [{ id: 11 }, { id: 12 }, { id: 11 }],
  };
  const result = contactPayload(contact, true);
  assert.equal(result.situacao, "S");
  assert.equal(result.numeroDocumento, "52998224725");
  assert.equal(result.endereco.geral.cep, "13201000");
  assert.deepEqual(result.dadosAdicionais, { dataNascimento: "1998-04-05" });
  assert.deepEqual(result.tiposContato, [{ id: 11 }, { id: 12 }]);
  assert.match(result.informacoesContato, /Recepção[\s\S]*Observações[\s\S]*Agendar/);
  assert.equal(result.observacoes, undefined);
  assert.equal(contactPayload({ ...contact, indicadorIe: 1 }, true), null);
  assert.equal(contactPayload({ ...contact, endereco: { geral: { uf: "XX" } } }, true), null);
  assert.equal(contactPayload({ ...contact, dadosAdicionais: { dataNascimento: "1998-02-30" } }, true), null);
  assert.equal(contactPayload({ endereco: contact.endereco }), null);
});

test("consulta CEP válido, devolve apenas endereço e trata CEP não encontrado", async () => {
  const result = await cepAddress("13201000", async url => {
    assert.equal(url, "https://viacep.com.br/ws/13201000/json/");
    return Response.json({ uf: "SP", localidade: "Jundiaí", bairro: "Centro", logradouro: "Rua A", ibge: "3525904" });
  });
  assert.deepEqual(result, { uf: "SP", municipio: "Jundiaí", bairro: "Centro", endereco: "Rua A" });
  await assert.rejects(cepAddress("../../url"), RangeError);
  assert.equal(await cepAddress("99999999", async () => Response.json({ erro: true })), null);
});

test("separa as janelas de vendas e sinaliza valores não informados", () => {
  assert.deepEqual(salesPeriods("2024-02-29", "2026-02-28", 2), [
    ["2024-02-29", "2025-02-28"], ["2025-03-01", "2026-02-28"],
  ]);
  assert.equal(salesPeriods("2024-01-01", "2026-01-04", 2), null);
  const rows = [
    { data: "2026-01-01", total: 25.15, loja: { id: 3 } },
    { data: "2026-01-04", total: 11.01, loja: { id: 3 } },
    { data: "2026-01-04", total: null, loja: { id: 5 } },
  ];
  assert.deepEqual(summarizeSales(rows, "canal"), [
    { periodo: "3", pedidos: 2, total: 36.16, semValor: 0 },
    { periodo: "5", pedidos: 1, total: null, semValor: 1 },
  ]);
});

test("relatório de caixas distingue créditos, débitos e movimentos sem valor", () => {
  const row = { data: "2026-01-01", situacao: "R", contaFinanceira: { id: 7, descricao: "Caixa" } };
  assert.deepEqual(summarizeCashMovements([
    { ...row, debCred: "C", valor: 40.25 }, { ...row, debCred: "D", valor: 15.30 },
    { ...row, debCred: "C", valor: 1000, situacao: "E" },
  ]), [{ contaFinanceira: "Caixa", lancamentos: 2, creditos: 40.25, debitos: 15.3, movimentoLiquido: 24.95, incompletos: 0 }]);
  assert.equal(summarizeCashMovements([{ ...row, debCred: "D", valor: null }])[0].movimentoLiquido, null);
});

test("conciliação preserva o centavo, identifica saldo alterado, registro removido e saldo desconhecido", () => {
  const row = { id: 4, situacao: 3, vencimento: "2026-12-01", valor: 12.92, saldo: 10.01 };
  const saved = [row, { ...row, id: 5, situacao: 2 }];
  const live = [{ ...row, saldo: 9.99 }, { ...row, id: 6, saldo: null }];
  assert.deepEqual(compareFinanceRows(saved, live).map(({ id, tipo }) => [id, tipo]), [
    ["4", "Saldo em aberto"], ["6", "Somente no Bling"], ["5", "Somente na última sincronização"],
  ]);
  assert.deepEqual(financeOpenTotals(saved), { count: 1, balance: 10.01, missing: 0 });
  assert.deepEqual(financeOpenTotals(live), { count: 2, balance: null, missing: 1 });
});

test("decodifica o documento fiscal da especificação Bling e recusa outro tipo de arquivo", async () => {
  const upstream = contents => Response.json({ data: [{ nome: "exemplo", conteudo: gzipSync(contents).toString("base64") }] });
  const xml = '<?xml version="1.0"?><nfeProc/>';
  assert.equal((await readBlingFiscalDocument(upstream(xml), "xml")).toString(), xml);
  assert.equal((await readBlingFiscalDocument(upstream("%PDF-1.7"), "pdf")).toString(), "%PDF-1.7");
  await assert.rejects(readBlingFiscalDocument(upstream("<html>"), "xml"), /invalid_document_format/);
  await assert.rejects(readBlingFiscalDocument(upstream(xml), "pdf"), /invalid_document_format/);
  await assert.rejects(readBlingFiscalDocument(Response.json({ data: [] }), "xml"), /invalid_document_envelope/);
});


test("reutiliza os detalhes de títulos encerrados que continuam iguais na lista", () => {
  const current = { id: 4, situacao: 2, vencimento: "2026-12-01", valor: 120, contato: { id: 91 } };
  const old = { ...current, saldo: 0, historico: "Descrição", contato: { id: 91, nome: "Teste" }, _geDone: true };
  const same = structuredClone(current);
  reuseClosedFinanceDetails(same, old);
  assert.deepEqual(same, old);
  const different = { ...current, contato: { id: 92 } };
  reuseClosedFinanceDetails(different, old);
  assert.equal(different.historico, undefined);
  const open = { ...current, situacao: 3 };
  reuseClosedFinanceDetails(open, old);
  assert.equal(open.saldo, undefined);
});
