import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../src/menu-permissoes.js";
import { dataRhValida, transicaoRh } from "../src/rh-politicas.js";

test("RH libera pedidos próprios e protege a fila por permissão específica", () => {
  const admin = { id: 1, perfil: "admin", setor: "Financeiro" };
  const colaborador = { id: 2, perfil: "colaborador", setor: "Produção" };
  const analista = { id: 3, perfil: "colaborador", setor: "Recursos Humanos", setor_id: 4 };
  for (const usuario of [admin, colaborador]) {
    assert.equal(resolve(usuario, []).rh, true);
    assert.equal(resolve(usuario, [])["rh.gerenciar"], false);
  }
  assert.equal(resolve(analista, [])["rh.gerenciar"], true);
  const allow = { escopo: "setor", alvo: 4, botao: "rh.gerenciar", permitido: 1 };
  const deny = { escopo: "usuario", alvo: 3, botao: "rh.gerenciar", permitido: 0 };
  assert.equal(resolve(analista, [allow, deny])["rh.gerenciar"], false);
  assert.equal(resolve(admin, [{ ...deny, alvo: 1, permitido: 1 }])["rh.gerenciar"], true);
});

test("RH registra o ciclo de análise e preserva pedidos concluídos", () => {
  assert.equal(transicaoRh("recebido", "assumir", true), "em_analise");
  assert.equal(transicaoRh("em_analise", "pedir_complemento", true), "aguardando");
  assert.equal(transicaoRh("aguardando", "complementar", false), "em_analise");
  assert.equal(transicaoRh("em_analise", "concluir", false), null);
  assert.equal(transicaoRh("em_analise", "concluir", true), "concluido");
  assert.equal(transicaoRh("concluido", "responder", true), null);
  assert.equal(dataRhValida("2024-02-29"), true);
  assert.equal(dataRhValida("2026-02-29"), false);
});
