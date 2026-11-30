import assert from "node:assert/strict";
import test from "node:test";
import { blingAccess, blingResourcePermission } from "../src/bling-access.js";
import { financeCsv } from "../src/bling-finance.js";

const collaborator = { id: 21, perfil: "colaborador", setor_id: 5, cargo_id: 4 };
const rule = (escopo, alvo, key, permitido = 1) => ({ escopo, alvo, botao: "bling." + key, permitido });

test("ERP bloqueia colaboradores por padrão e limita a concessão à seção e operação", () => {
  assert.deepEqual(blingAccess(collaborator, []).resources, []);
  const read = rule("setor", "5", "financeiro.ver");
  const edit = rule("usuario", "21", "financeiro.editar");
  const scoped = blingAccess(collaborator, [read, edit]);
  assert.ok(scoped.resources.includes("pagar"));
  assert.ok(!scoped.resources.includes("contatos"));
  assert.ok(!scoped.resources.includes("integracaoBling"));
  assert.equal(scoped.permissions["bling.financeiro.editar"], true);
  assert.equal(scoped.permissions["bling.financeiro.baixar"], false);
  assert.equal(blingAccess(collaborator, [edit]).permissions["bling.financeiro.editar"], false);
});

test("usuário pode negar um direito herdado do setor e a consulta fiscal não concede download", () => {
  const policy = blingAccess(collaborator, [
    rule("setor", 5, "financeiro.ver"),
    rule("usuario", 21, "financeiro.ver", 0),
    rule("perfil", "colaborador", "fiscal.ver"),
    rule("cargo", 4, "relatorios.ver"),
  ]);
  assert.equal(policy.permissions["bling.fiscal.exportar"], false);
  assert.ok(policy.resources.includes("nfce"));
  assert.ok(policy.resources.includes("relatorioDiario"));
  assert.ok(!policy.resources.includes("relatorioCaixas"));
  assert.ok(!policy.resources.includes("pagar"));
  assert.equal(blingResourcePermission("funcionarios"), "bling.colaboradores.ver");
  assert.equal(blingResourcePermission("constructor"), null);
});

test("CSV do portal preserva o saldo e protege campos que podem virar fórmulas", () => {
  const csv = financeCsv([{ id: 1, contato: { nome: 'Fab "R"' }, historico: "=1+1", saldo: 15.67 }], "conciliacao");
  assert.ok(csv.startsWith("\uFEFFid;contato;historico;"));
  assert.ok(csv.includes('"Fab ""R"""'));
  assert.ok(csv.includes('"\'=1+1"'));
  assert.ok(csv.includes('"15.67"'));
});
