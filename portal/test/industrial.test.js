import test from "node:test";
import assert from "node:assert/strict";
import { Q, ficha, prever, cortar, planejar, disponivel } from "../src/industrial/plano.js";
function exemplo(metros = 6, cilindros = 0, perda = 0) {
  const s = { seq: 0, itens: {}, ordens: {}, compras: {}, series: {} };
  for (const [k, n] of [0, cilindros, metros, 100].entries()) {
    const id = k + 1;
    s.itens[id] = {
      id,
      nome: "Item " + id,
      inteiro: id !== 3,
      fabricar: id < 3,
      externo: 0,
      bloqueio: 0,
      fisico: n * Q,
      barras: id === 3 && metros ? [metros * Q] : [],
      barra: id === 3,
      fator: [1, 1, 6, 100][k] * Q,
      multiplo: 1,
      minimoCompra: 1,
      custo: 35,
    };
  }
  const linha = (item, uso, perda = 0) => ({ item, uso, perda, etapa: "Montagem" });
  s.itens[2].ficha = ficha(s.itens, 2, { teste: "Verificar", linhas: [linha(3, 1, perda)] });
  s.itens[1].ficha = ficha(s.itens, 1, { teste: "Verificar", linhas: [linha(2, 2), linha(4, 10)] });
  return s;
}
const b = { item: 1, quantidade: 3, prazo: "2027-01-10", responsavel: "PCP" };
test("MRP multinível preserva a simulação e desconta componentes prontos", () => {
  const s = exemplo(6, 2);
  const r = prever(s, b);
  assert.equal(s.seq, 0);
  assert.equal(r.ordens[1].quantidade, 4);
  assert.equal(r.ordens[1].linhas[0].reserva, 4 * Q);
  assert.equal(r.compras.length, 0);
  assert.equal(disponivel(r.copia)[4].livre, 70 * Q);
  assert.throws(
    () => ficha(s.itens, 2, { linhas: [{ item: 1, uso: 1, etapa: "Teste" }], teste: "OK" }) && 0,
    /circular/,
  );
});
test("compra barra ausente ou insuficiente sem duplicar SC", () => {
  for (const s of [exemplo(0), exemplo(6, 0, 0.003)]) {
    const r = prever(s, b);
    assert.equal(r.compras[0].quantidade, 6 * Q);
    planejar(r.copia);
    assert.equal(Object.values(r.copia.compras).length, 1);
  }
  assert.equal(cortar([5000, 5000], Q, 1), 1);
});
