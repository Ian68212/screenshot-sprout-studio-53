import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { JSDOM } from "jsdom";
import { naturezaPadrao, validarNaturezaFiscal } from "../src/fiscal-naturezas-model.js";

const source = await readFile(new URL("../public/emissao-notas-naturezas.js", import.meta.url), "utf8");
const ROOT = "/fiscal/central/naturezas";
const clean = value => JSON.parse(JSON.stringify(value));
const row = (id = 7, descricao = "Natureza de teste") => ({ id, versao: 3, dados: { ...naturezaPadrao(), descricao } });
const padroes = () => ({ versao: 2, padroes: { Venda: null, Remessa: null, Retorno: null, "Devolução": null, Complementar: null, Entrada: null } });

async function until(predicate, label = "operação da tela") {
  for (let i = 0; i < 150; i++) { if (predicate()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.fail("Não concluiu: " + label);
}

async function fixture(t, custom, initial = [row()]) {
  const dom = new JSDOM("<!doctype html><body><button id='open'>Abrir</button></body>", { url: "https://rodrinoxpro.com.br/colaborador/", runScripts: "outside-only" });
  const { window } = dom; t.after(() => window.close());
  window.crypto.randomUUID = randomUUID;
  window.confirm = () => true;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  window.eval(source);
  const calls = [], current = initial.map(clean), api = async (path, body) => {
    calls.push({ path, body: body === undefined ? undefined : clean(body) });
    const value = await custom?.(path, body, calls); if (value !== undefined) return value;
    if (path === ROOT + "/padroes" && !body) return padroes();
    if (path === ROOT + "/padroes" && body) return { versao: 3, padroes: clean(body.padroes) };
    if (path.startsWith(ROOT + "?")) return { registros: clean(current), total: current.length, pagina: 1, limite: 50 };
    if (path === ROOT + "/7" && !body) return clean(current[0]);
    if (path === ROOT && body) { const saved = { id: body.id || 8, versao: (body.versao || 0) + 1, dados: validarNaturezaFiscal(clean(body.dados)) }; if (body.id) current[0] = saved; else current.push(saved); return clean(saved); }
    if (path.startsWith("/fiscal/central/catalogo-produtos")) return { total: 1, registros: [{ id: "2", codigo: "PROD-02", nome: "Produto de teste" }] };
    throw Error("Endpoint inesperado: " + path);
  };
  await window.RodrinoxNaturezas.open({ api });
  const dialog = window.document.querySelector("#fiscalNaturezasDialog");
  const click = selector => { const el = dialog.querySelector(selector); assert.ok(el, "Controle existente: " + selector); el.click(); return el; };
  const fill = (selector, value) => { const el = dialog.querySelector(selector); assert.ok(el, "Campo existente: " + selector); if (el.type === "checkbox") el.checked = value; else el.value = value; el.dispatchEvent(new window.Event(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input", { bubbles: true })); return el; };
  return { window, dom, dialog, calls, click, fill, api };
}

test("lista consulta dados centrais, escapa conteúdo e não semeia operações dos prints", async t => {
  const f = await fixture(t, null, [row(7, "<img src=x onerror=alert(1)> Teste")]);
  assert.equal(f.dialog.querySelectorAll("tbody tr").length, 1);
  assert.equal(f.dialog.querySelector("img"), null);
  assert.match(f.dialog.textContent, /<img src=x onerror=alert\(1\)> Teste/);
  assert.equal(f.calls.filter(call => call.body).length, 0);
  assert.ok(f.calls.some(call => call.path.includes("situacao=ativas")));
  f.click('[data-fn-action="filter"]');
  f.fill("#fnSituation", "inativas");
  await until(() => f.calls.some(call => call.path.includes("situacao=inativas")));
  f.click('[data-fn-action="new"]');
  await until(() => f.dialog.querySelector("#fnNaturezaForm"));
  assert.equal(f.dialog.querySelectorAll('[role="tab"]').length, 10);
  assert.equal(f.dialog.querySelectorAll(".fn-rules tbody tr").length, 0);
  assert.equal(f.dialog.querySelector('[data-fn-field="descricao"]').value, "");
  assert.equal(f.dialog.querySelectorAll("[data-form]").length, 0);
});

test("edição mantém dados entre dez abas e salva regras compatíveis com o backend", async t => {
  const f = await fixture(t);
  f.click('[data-fn-action="new"]');
  await until(() => f.dialog.querySelector("#fnNaturezaForm"));
  f.fill('[data-fn-field="descricao"]', "Operação de teste das abas");
  f.fill('[data-fn-field="crt"]', "3");
  f.fill('[data-fn-field="presenca"]', "9");
  f.fill('[data-fn-field="informacoesComplementares"]', "NF [NUMERO_NF]");
  const ruleOptions = { icms: "00", ipi: "99", pis: "01", cofins: "01", iss: "isento", is: "000", cbs: "000", ibs: "000" };
  for (const [group, situation] of Object.entries(ruleOptions)) {
    f.click('[data-fn-tab="' + group + '"]');
    f.click('[data-fn-action="add-rule"]');
    f.fill('[data-fn-rule="situacao"]', situation);
    f.fill('[data-fn-rule="aliquota"]', "0,0000");
    f.fill('[data-fn-rule="base"]', "100,0000");
    f.fill('[data-fn-rule="composicaoBase"]', "produto-ajustes");
    if (group === "icms") {
      f.fill('[data-fn-rule="cfop"]', "5101");
      f.fill('[data-fn-rule="modalidadeBase"]', "3");
      f.fill('[data-fn-any="destinos"]', false);
      f.fill('[data-fn-uf="SP"]', true);
      f.fill('[data-fn-any="produtos"]', false);
      f.fill("#fnProductSearch", "Produto");
      f.click('[data-fn-action="search-products"]');
      await until(() => f.dialog.querySelector('[data-fn-action="pick-product"]'));
      f.click('[data-fn-action="pick-product"]');
    }
    if (group === "ipi") f.fill('[data-fn-rule="codigoEnquadramento"]', "999");
    if (["is", "ibs", "cbs"].includes(group)) f.fill('[data-fn-rule="classificacao"]', "000001");
    if (group === "ibs") f.fill('[data-fn-rule="aliquotaMunicipal"]', "0");
    f.click('[data-fn-action="apply-rule"]');
    assert.equal(f.dialog.querySelectorAll(".fn-rules tbody tr").length, 1, group + " regra concluída");
  }
  f.click('[data-fn-tab="outros"]');
  f.fill('[data-fn-field="outros.somarOutrasDespesas"]', "true");
  f.fill('[data-fn-field="outros.tipoAproximadoTributos"]', "manual");
  f.click('[data-fn-tab="retencoes"]');
  f.fill('[data-fn-field="retencoes.ir"]', "true");
  f.fill('[data-fn-field="retencoes.aliquotaIR"]', "1,0000");
  f.click('[data-fn-action="variables"]');
  f.click('[data-token="[NATUREZA_OPERACAO]"]');
  f.click('[data-fn-action="save"]');
  await until(() => f.calls.some(call => call.path === ROOT && call.body));
  const saved = f.calls.find(call => call.path === ROOT && call.body).body;
  assert.match(saved.chave, /^[0-9a-f-]{36}$/);
  assert.equal(saved.dados.descricao, "Operação de teste das abas");
  assert.equal(saved.dados.outros.tipoAproximadoTributos, "manual");
  assert.equal(saved.dados.retencoes.ir, true);
  assert.equal(saved.dados.retencoes.aliquotaIR, "1.0000");
  assert.match(saved.dados.informacoesComplementares, /\[NATUREZA_OPERACAO\]/);
  assert.deepEqual(saved.dados.regras.icms[0].destinos, ["SP"]);
  assert.deepEqual(saved.dados.regras.icms[0].produtos, ["PROD-02"]);
  for (const group of Object.keys(ruleOptions)) assert.equal(saved.dados.regras[group].length, 1, group + " persiste");
  assert.doesNotThrow(() => validarNaturezaFiscal(clean(saved.dados)));
  await until(() => f.dialog.querySelector(".fn-list-layout"));
  assert.match(f.dialog.textContent, /Natureza de operação salva/);
});

test("conflito de versão conserva formulário e a operação não duplica durante salvamento", async t => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const f = await fixture(t, async (path, body) => {
    if (path === ROOT && body) { await pending; throw Error("A natureza foi alterada por outro usuário. Reabra o cadastro."); }
  });
  f.click('[data-fn-action="edit"][data-id="7"]');
  await until(() => f.dialog.querySelector("#fnNaturezaForm"));
  f.fill('[data-fn-field="descricao"]', "Alteração preservada");
  f.click('[data-fn-action="save"]');
  f.click('[data-fn-action="save"]');
  assert.equal(f.calls.filter(call => call.path === ROOT && call.body).length, 1);
  assert.equal(f.dialog.querySelector('[data-fn-field="descricao"]').disabled, true);
  assert.equal(f.dialog.querySelector('[data-fn-action="cancel-edit"]').disabled, true);
  finish();
  await until(() => f.dialog.querySelector("#fnMessage").classList.contains("fn-error"));
  assert.equal(f.dialog.querySelector('[data-fn-field="descricao"]').value, "Alteração preservada");
  assert.equal(f.dialog.querySelector('[data-fn-field="descricao"]').disabled, false);
  assert.equal(f.calls.find(call => call.path === ROOT && call.body).body.versao, 3);
  f.window.confirm = () => false;
  f.click('[data-fn-action="cancel-edit"]');
  assert.ok(f.dialog.querySelector("#fnNaturezaForm"));
});

test("configurações globais enviam mapa completo com versão e IDs, sem mudar notas existentes", async t => {
  const f = await fixture(t);
  f.click('[data-fn-action="globals"]');
  await until(() => f.dialog.querySelector("#fnGlobalsForm"));
  f.fill('[data-fn-default="Venda"]', "7");
  f.click('[data-fn-action="save"]');
  await until(() => f.calls.some(call => call.path === ROOT + "/padroes" && call.body));
  const saved = f.calls.find(call => call.path === ROOT + "/padroes" && call.body).body;
  assert.equal(saved.versao, 2);
  assert.deepEqual(saved.padroes, { Venda: 7, Remessa: null, Retorno: null, "Devolução": null, Complementar: null, Entrada: null });
  assert.ok(f.calls.filter(call => call.body).every(call => call.path === ROOT + "/padroes"));
});

test("percentual sobre base manual é validado antes de concluir a regra", async t => {
  const f = await fixture(t);
  f.click('[data-fn-action="new"]'); await until(() => f.dialog.querySelector("#fnNaturezaForm"));
  f.click('[data-fn-action="add-rule"]');
  f.fill('[data-fn-rule="situacao"]', "20");
  f.fill('[data-fn-rule="base"]', "50");
  f.click('[data-fn-action="apply-rule"]');
  assert.ok(f.dialog.querySelector(".fn-rule-editor"));
  assert.match(f.dialog.querySelector("#fnRuleError").textContent, /modo manual/);
  assert.equal(f.calls.filter(call => call.body).length, 0);
});

test("resposta antiga da lista não substitui um novo editor", async t => {
  let release, calls = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, async path => { if (path.startsWith(ROOT + "?") && ++calls === 2) return pending; });
  f.click('[data-fn-action="reload"]');
  f.click('[data-fn-action="new"]');
  await until(() => f.dialog.querySelector("#fnNaturezaForm"));
  f.fill('[data-fn-field="descricao"]', "Nova ficha em edição");
  release({ registros: [], total: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.dialog.querySelector('[data-fn-field="descricao"]').value, "Nova ficha em edição");
});
