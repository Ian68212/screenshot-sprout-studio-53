import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { iniciar, simular, painel } from "../src/industrial/evaporador.js";
import { Q } from "../src/industrial/plano.js";
function sessao() {
  const s = iniciar(),
    u = { id: 1, nome: "Teste" };
  const run = (acao, dados = {}) =>
    simular(s, u, { acao, chave: randomUUID(), versao: s.versao, ...dados }, async (tipo, id) => ({ tipo, id, arquivo: "teste.pdf" }));
  return { s, run };
}
const dados = { item: 1, quantidade: 3, prazo: "2035-01-01", responsavel: "PCP" };
test("Piloto • previsão de uma peça, consumo ajustável e saldo individual", async () => {
  const { s, run } = sessao();
  const r = await run("prever", { ...dados, quantidade: 1 });
  assert.equal(r.ordens[0].previsto, 63180);
  assert.equal(r.compras.length, 1);
  assert.equal(r.compras[0].quantidade, 6 * Q);
  assert.equal(Object.keys(s.itens).length, 28);
  await run("gas", { vazao: "10,5", minutos: 10 });
  const nova = await run("prever", dados);
  assert.equal(nova.ordens[2].linhas.find((l) => l.item === 8).total, 315 * Q);
  assert.equal(s.itens[8].fisico, 500 * Q);
  assert.equal(iniciar().gas.vazao, 12);
});
test("Piloto • três evaporadores, cotação, recebimento, produção, financeiro e expedição sem ERP", async () => {
  const { s, run } = sessao(),
    r = await run("prever", dados);
  assert.equal(r.ordens[0].previsto, 189540);
  assert.deepEqual(
    r.compras.map((c) => [c.item, c.quantidade / Q]),
    [
      [4, 4],
      [5, 6],
      [6, 6],
      [8, 6000],
    ],
  );
  await run("confirmar", { ...dados, assinatura: r.assinatura });
  const doc = { forma: "Pix", data: "2030-01-02", vencimentos: "2030-01-12" };
  for (const { id, quantidade, fator } of Object.values(s.compras)) {
    await run("exemplos", { id });
    await run("enviar", { id, quantidadePropostas: 1 });
    await run("decidir", { id, rev: s.compras[id].rev, decisao: "Aprovada", escolha: 1, motivo: "Valor" });
    await run("pedido", { id, obs: "Teste" });
    await run("receber", {
      id,
      caixas: quantidade / fator,
      documento: "NF" + id,
      conferencia: "C" + id,
    });
    await run("pagar", { ...doc, id, numero: "NF" + id });
  }
  for (const o of [...r.ordens].reverse()) {
    const id = o.id;
    await run("retirar", {
      id,
      retirada: "Teste",
      linhas: o.linhas.map((l, i) => ({ linha: i + 1, quantidade: l.total / Q })),
    });
    for (const comando of ["Iniciar", "Concluir"]) await run("etapa", { id, etapa: 1, comando });
    for (let i = 1; i <= 3; i++)
      await run("qualidade", {
        id,
        serie: id + "-" + i,
        obs: "Teste",
        aprovado: true,
        respostas: [{ criterio: o.teste, conforme: true }],
        local: "A",
        horas: 0,
      });
  }
  assert.equal(painel(s).itens[1].livre, 3 * Q);
  assert.equal(s.itens[8].fisico, 5780 * Q);
  assert.equal(s.itens[6].fisico, 0);
  await run("faturar", { ...doc, id: 1, valor: 2800, cliente: "Piloto", numero: "B" });
  for (const t of Object.values(s.titulos))
    await run("baixa", { id: t.id, rev: 1, valor: t.total / 100, conta: "Teste", data: doc.data });
  assert.equal(Object.keys(s.titulos).length, 5);
  await run("expedir", {
    id: Object.values(s.series).at(-1).id,
    retirada: "Teste",
    destino: "Cliente",
  });
  assert.equal(s.itens[1].fisico, 2 * Q);
});
