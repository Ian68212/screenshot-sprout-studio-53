import test from "node:test";
import assert from "node:assert/strict";
import { relatorioOrdens } from "../src/oficina/ordens.js";

test("relatório identifica plaqueta pelo equipamento e os quatro tipos fiscais", async () => {
  const db = async (sql) => {
    if (sql.includes("FROM of_os")) {
      assert.doesNotMatch(sql.split(" FROM of_os")[0], /\bplaqueta\b/);
      return [{ id: 103, maquina: 100, fase: "Entregue", dados: "{}", entrada: null }];
    }
    if (sql.includes("FROM of_documento")) {
      return [{ os: 103, remessa: 1, produto: 0, servico: 1, retorno: 0 }];
    }
    throw Error("Consulta inesperada");
  };
  const { ordens } = await relatorioOrdens(db);
  assert.equal(ordens[0].plaqueta, "RX-0000100");
  assert.deepEqual(
    [ordens[0].notaRemessa, ordens[0].notaProduto, ordens[0].notaServico, ordens[0].notaRetorno],
    [true, false, true, false],
  );
});
