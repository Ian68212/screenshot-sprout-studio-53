import assert from "node:assert/strict";
import test from "node:test";
import { mergeServiceOrderHistory, parseServiceOrderHistory } from "../src/service-order-history.js";

const header = "id_ordem;tipo;base;nome;valor\n";

test("lê texto entre aspas, percentual com vírgula e IDs sem arredondamento", () => {
  const id = "123456789012345678";
  const data = parseServiceOrderHistory("\uFEFF" + header +
    id + ';campo;;Observação;"primeira; linha\r\nsegunda ""linha"""\r\n' +
    id + ";comissao;servicos;Equipe;2,75\n");
  assert.deepEqual(data.get(id), {
    campos: [{ nome: "Observação", valor: 'primeira; linha\nsegunda "linha"' }],
    comissoes: [{ tipo: "servicos", responsavel: "Equipe", percentual: 2.75 }],
  });
  assert.throws(() => parseServiceOrderHistory(header + '3;campo;;Observação;"incompleta'));
  assert.throws(() => parseServiceOrderHistory(header + "3;comissao;servicos;Equipe;101"));
});

test("preserva o cadastro atual e omite dados contraditórios e repetidos", () => {
  const current = { campos: [{ nome: "Lote", valor: "Atual" }], comissoes: [] };
  const incoming = parseServiceOrderHistory(header + [
    "3;campo;;LOTE;Histórico",
    "3;campo;;Série;XYZ",
    "3;campo;;série;XYZ",
    "3;campo;;Cor;Azul",
    "3;campo;;Cor;Amarelo",
    "3;comissao;pecas;Equipe;5",
  ].join("\n")).get("3");
  const result = mergeServiceOrderHistory(current, incoming);
  assert.equal(result.novos, 2);
  assert.equal(result.repetidos, 1);
  assert.equal(result.conflitos.length, 2);
  assert.deepEqual(result.dados.campos, [{ nome: "Lote", valor: "Atual" }, { nome: "Série", valor: "XYZ" }]);
  assert.equal(mergeServiceOrderHistory(result.dados, incoming).novos, 0);
});
