import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../src/menu-permissoes.js";
import { acoesDisponiveisRh, dataRhValida, transicaoRh } from "../src/rh-politicas.js";

test("RH libera pedidos próprios e protege a fila por permissão específica", () => {
  const admin = { id: 1, perfil: "admin", setor: "Financeiro" };
  const colaborador = { id: 2, perfil: "colaborador", setor: "Produção" };
  const analista = { id: 3, perfil: "colaborador", setor: "Recursos Humanos", setor_id: 4 };
  assert.equal(resolve(admin, []).rh, true);
  assert.equal(resolve(admin, [])["rh.gerenciar"], true);
  assert.equal(resolve(colaborador, []).rh, true);
  assert.equal(resolve(colaborador, [])["rh.gerenciar"], false);
  assert.equal(resolve(analista, [])["rh.gerenciar"], true);
  const allow = { escopo: "setor", alvo: 4, botao: "rh.gerenciar", permitido: 1 };
  const deny = { escopo: "usuario", alvo: 3, botao: "rh.gerenciar", permitido: 0 };
  assert.equal(resolve(analista, [allow, deny])["rh.gerenciar"], false);
  assert.equal(resolve(admin, [{ ...deny, alvo: 1 }])["rh.gerenciar"], false);
  const hideOwn = { escopo: "usuario", alvo: 2, botao: "rh", permitido: 0 };
  const allowManager = { ...deny, alvo: 2, permitido: 1 };
  const delegado = resolve(colaborador, [hideOwn, allowManager]);
  assert.equal(delegado.rh, false);
  assert.equal(delegado["rh.gerenciar"], true);
});

test("RH exige avaliação antes de autorizar, negar ou concluir", () => {
  assert.equal(transicaoRh("recebido", "assumir", true), "em_analise");
  assert.equal(transicaoRh("recebido", "avaliar", true), null);
  assert.equal(transicaoRh("em_analise", "autorizar", true), null);
  assert.equal(transicaoRh("em_analise", "concluir", true), null);
  assert.equal(transicaoRh("em_analise", "avaliar", false), null);
  assert.equal(transicaoRh("em_analise", "avaliar", true), "avaliado");
  assert.equal(transicaoRh("avaliado", "autorizar", false), null);
  assert.equal(transicaoRh("avaliado", "autorizar", true), "autorizado");
  assert.equal(transicaoRh("avaliado", "nao_autorizar", true), "nao_autorizado");
  assert.equal(transicaoRh("avaliado", "concluir", true), "concluido");
  for (const status of ["autorizado", "nao_autorizado", "concluido"]) {
    assert.deepEqual(acoesDisponiveisRh({ status }, true), []);
  }
});

test("RH pede complementos e volta a analisar quando o colaborador responde", () => {
  assert.equal(transicaoRh("avaliado", "pedir_complemento", true), "aguardando");
  assert.deepEqual(acoesDisponiveisRh({ status: "aguardando" }, false), ["complementar"]);
  assert.equal(transicaoRh("aguardando", "complementar", false), "em_analise");
  assert.equal(transicaoRh("aguardando", "autorizar", true), null);
  assert.equal(acoesDisponiveisRh({ status: "em_analise", responsavel_id: 1 }, true).includes("assumir"), false);
  assert.equal(transicaoRh("recebido", "toString", true), null);
  assert.equal(dataRhValida("2024-02-29"), true);
  assert.equal(dataRhValida("2026-02-29"), false);
});

test("RH valida diretamente um protocolo disponível para análise", () => {
  for (const status of ["recebido", "em_analise", "avaliado"]) {
    assert.equal(transicaoRh(status, "validar", true), "validado");
    assert.equal(transicaoRh(status, "validar", false), null);
  }
  assert.equal(transicaoRh("aguardando", "validar", true), null);
  assert.deepEqual(acoesDisponiveisRh({ status: "validado" }, true), []);
});
