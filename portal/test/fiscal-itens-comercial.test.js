import test from "node:test";
import assert from "node:assert/strict";
import "../public/emissao-notas-itens-modelo.js";
const model = globalThis.RodrinoxFiscalItemModel;

test("valores monetários não perdem um centavo no limite do arredondamento", () => {
  assert.equal(model.line({ quantidade: "1", preco: "1,005" }).gross, 101);
  assert.equal(model.line({ quantidade: "0,5", preco: "2.01" }).gross, 101);
  assert.equal(model.line({ quantidade: "3", preco: "396,95" }).gross, 119085);
  assert.equal(model.line({ quantidade: "1", preco: "0,9999999999" }).gross, 100);
  assert.equal(model.number("1.234,56"), 1234.56);
  assert.ok(Number.isNaN(model.number("1e6")));
  assert.equal(model.line({ quantidade: "0", preco: "2" }).valid, false);
  assert.equal(model.line({ quantidade: "1", preco: "-2" }).valid, false);
});

test("ajustes por item e da nota entram uma vez no total comercial", () => {
  const item = { quantidade: "2", preco: "100,00", detalhes: { dados: { frete: "10,00", desconto: "15,00" }, outros: { valorOutrasDespesas: "5,00" } } };
  assert.deepEqual(model.totals([item], { frete: "8,00", seguro: "2,00", outras: "3,00", desconto: "1,00" }), { gross: 20000, freight: 1000, discount: 1500, expenses: 500, total: 21200, valid: true });
  assert.equal(model.totals([item], { desconto: "900,00" }).valid, false);
  assert.equal(model.totals([{ quantidade: "999999999999", preco: "999999999999" }]).valid, false);
});

test("alterações da linha preservam tributos, componentes, campos antigos e zeros iniciais", () => {
  const source = { codigo: "RDX01", codigoVinculado: "RDX01", productId: "57", cst: "00", origem: "0", descricao: "Kit", quantidade: "1", preco: "10,00", detalhes: { cbs: { cst: "000", classificacao: "000001", valor: "0,00" }, desconhecido: { campo: "preservar" } }, componentes: [{ codigo: "A", quantidade: "2" }], campoAntigo: false };
  const edited = model.merge(source, { quantidade: "3", preco: "11,50" });
  assert.deepEqual(edited.detalhes, source.detalhes);
  assert.deepEqual(edited.componentes, source.componentes);
  assert.equal(edited.campoAntigo, false);
  edited.detalhes.cbs.valor = "9,00";
  assert.equal(source.detalhes.cbs.valor, "0,00");
  const renamed = model.merge(source, { codigo: "RDX02" });
  assert.equal(renamed.productId, undefined);
  assert.equal(renamed.codigoVinculado, undefined);
  assert.equal(renamed.detalhes.cbs.classificacao, "000001");
});

test("soma de tributos usa somente valores preenchidos e não aplica alíquotas implícitas", () => {
  const result = model.taxTotals([{ detalhes: { icms: { valor: "10,10" }, ibs: { valorUF: "0,33", valorMunicipal: "0,00" }, cbs: { aliquota: "0,90" } } }, { detalhes: { icms: { valor: "20,20" }, ibs: { valorUF: "0,66" }, ipi: { valor: "0,00" } } }]);
  assert.deepEqual(result.taxes, { "Valor ICMS": 3030, "Valor IPI": 0, "Total IBS": 99 });
  assert.deepEqual(result.retentions, {});
  assert.deepEqual(model.taxTotals([]), { taxes: {}, retentions: {} });
});
