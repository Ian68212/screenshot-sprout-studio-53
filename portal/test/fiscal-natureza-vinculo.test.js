import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { naturezaPadrao, regraNaturezaPadrao } from "../src/fiscal-naturezas-model.js";
import { aplicarNatureza } from "../src/fiscal-naturezas-aplicacao.js";

const source = await readFile(new URL("../public/emissao-notas-natureza-vinculo.js", import.meta.url), "utf8");
const ROOT = "/fiscal/central/naturezas";
const clone = value => JSON.parse(JSON.stringify(value));
const baseItems = () => [{ codigo: "P-01", descricao: "Produto de teste", quantidade: "2", preco: "50.00", unidade: "UN", ncm: "12345678", origem: "0", detalhes: { versao: 1, dados: {}, outros: {} } }];
const record = () => {
  const dados = naturezaPadrao();
  dados.descricao = "Venda configurada"; dados.crt = "3"; dados.presenca = "9";
  dados.regras.icms = [{ ...regraNaturezaPadrao("regra-icms"), destinos: ["SP"], situacao: "00", cfop: "5101", aliquota: "18.0000", base: "100.0000", modalidadeBase: "3", composicaoBase: "produto-ajustes" }];
  dados.informacoesComplementares = "Venda da NF [NUMERO_NF]"; dados.informacoesFisco = "Fisco da natureza [NATUREZA_OPERACAO]";
  return { id: 7, versao: 3, dados };
};
const defaultMap = { Venda: 7, Remessa: null, Retorno: null, "Devolução": null, Complementar: null, Entrada: null };
const fields = { tipo: "Venda", ambiente: "producao", natureza: "Natureza manual original", uf: "SP", serie: "1", numero: "478", crt: "3 - Regime normal", presenca: "1", consumidorFinal: "Não", finalidade: "1", frete: "0.00", seguro: "0.00", outras: "0.00", desconto: "0.00", cliente: "Cliente de teste", documento: "12345678909", os: "OS 42", vencimento: "2026-12-20", endereco: "Rua de teste, 10", email: "teste@example.invalid", observacoes: "Observação manual", obsNatureza: "", obsFisco: "Informação manual do fisco", obsFiscoNatureza: "" };

async function until(predicate, label = "estado da ficha") {
  for (let i = 0; i < 160; i++) { if (predicate()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.fail("Não concluiu: " + label);
}
async function fixture(t, options = {}) {
  const dom = new JSDOM('<!doctype html><body><form id="nfManual"><h2>Ficha de teste</h2></form><button type="submit" form="nfManual" id="saveExternal">Salvar</button></body>', { url: "https://rodrinoxpro.com.br/colaborador/", runScripts: "outside-only" });
  const { window } = dom; t.after(() => window.close());
  const form = window.document.querySelector("form"), data = { ...fields, ...(options.values || {}) };
  for (const [key, value] of Object.entries(data)) {
    const input = window.document.createElement("input"); input.name = key; input.value = value; form.append(input);
  }
  for (const [id, labels] of [["nfTaxes", ["Base ICMS", "Valor ICMS", "PIS"]], ["nfRetentions", ["Base IRRF", "IRRF", "CSLL retida"]]]) {
    const box = window.document.createElement("div"); box.id = id;
    for (const label of labels) { const input = window.document.createElement("input"); input.dataset.nfTax = label; input.value = ""; box.append(input); }
    form.append(box);
  }
  const save = window.document.createElement("button"); save.type = "submit"; save.id = "saveInner"; save.textContent = "Salvar"; form.append(save);
  const priorDisabled = window.document.createElement("button"); priorDisabled.type = "submit"; priorDisabled.id = "disabledSave"; priorDisabled.disabled = true; form.append(priorDisabled);
  if (options.reserved) form.dataset.reserved = "1";
  let rows = clone(options.rows || baseItems()), replacements = 0, changes = 0;
  window.eval(source);
  window.RodrinoxNaturezas = { open: () => {} };
  const calls = [], currentRecord = options.record || record();
  const api = async (path, body) => {
    calls.push({ path, body: body ? clone(body) : undefined });
    const custom = await options.api?.(path, body, calls); if (custom !== undefined) return custom;
    if (path.startsWith(ROOT + "?")) return { registros: [clone(currentRecord)], pagina: 1, limite: 50, total: 1 };
    if (path === ROOT + "/padroes") return { versao: 1, padroes: defaultMap };
    if (path === ROOT + "/7") return clone(currentRecord);
    if (path === ROOT + "/aplicar") return aplicarNatureza({ natureza: currentRecord, tipo: body.tipo, dados: clone(body.dados) });
    throw Error("Endpoint inesperado: " + path);
  };
  const link = window.RodrinoxNaturezaVinculo.attach({ form, api, saved: options.saved || {}, items: () => clone(rows), replaceItems: next => { rows = clone(next); replacements++; }, changed: () => { changes++; }, useDefault: !!options.useDefault });
  const panel = form.querySelector(".nfn-binding"), select = panel.querySelector("select");
  await until(() => select.options.length > 1 && !panel.querySelector("[role=status]").textContent.startsWith("Consultando"), "consulta inicial de naturezas");
  const fill = (name, value) => { const input = form.elements.namedItem(name); input.value = value; input.dispatchEvent(new window.Event("input", { bubbles: true })); };
  const choose = (value = "7") => { select.value = value; select.dispatchEvent(new window.Event("change", { bubbles: true })); };
  const apply = () => panel.querySelector("[data-nfn-apply]").click();
  const changeItem = (key, value) => { rows[0][key] = value; form.dispatchEvent(new window.Event("input", { bubbles: true })); };
  return { window, form, panel, select, link, calls, fill, choose, apply, changeItem,
    items: () => clone(rows), replacements: () => replacements, changes: () => changes, status: () => panel.querySelector("[role=status]").textContent };
}

test("padrão sugere natureza sem calcular tributos antes da aplicação explícita", async t => {
  const f = await fixture(t, { useDefault: true });
  assert.equal(f.select.value, "7");
  assert.equal(f.form.elements.natureza.value, fields.natureza);
  assert.equal(f.form.elements.naturezaId.value, "");
  assert.equal(f.form.querySelector('[data-nf-tax="Valor ICMS"]').value, "");
  assert.equal(f.items()[0].detalhes.icms, undefined);
  assert.equal(f.replacements(), 0);
  assert.equal(f.calls.filter(call => call.path.endsWith("/aplicar")).length, 0);
  assert.throws(() => f.link.validateForSave(), /Aplique a natureza/);
});

test("aplicação preenche ficha, itens, totais e metadados conservando observação manual do fisco", async t => {
  const f = await fixture(t); f.choose(); f.apply();
  await until(() => f.status().startsWith("Natureza aplicada."));
  assert.equal(f.form.elements.natureza.value, "Venda configurada");
  assert.equal(f.form.elements.natureza.readOnly, true);
  assert.equal(f.form.elements.presenca.value, "9");
  assert.equal(f.form.elements.naturezaId.value, "7");
  assert.equal(f.form.elements.naturezaVersao.value, "3");
  assert.equal(typeof f.form.elements.naturezaSnapshot.value, "string");
  const snapshot = JSON.parse(f.form.elements.naturezaSnapshot.value);
  assert.equal(snapshot.id, 7); assert.equal(snapshot.versao, 3); assert.match(snapshot.hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(snapshot.regras, [{ item: 1, grupo: "icms", regra: "regra-icms" }]);
  assert.equal(f.form.elements.obsFisco.value, fields.obsFisco);
  assert.equal(f.form.elements.obsFiscoNatureza.value, "Fisco da natureza Venda configurada");
  assert.equal(f.items()[0].cfop, "5101");
  assert.equal(f.items()[0].detalhes.icms.base, "100.00");
  assert.equal(f.items()[0].detalhes.icms.valor, "18.00");
  assert.equal(f.form.querySelector('[data-nf-tax="Base ICMS"]').value, "100.00");
  assert.equal(f.form.querySelector('[data-nf-tax="Valor ICMS"]').value, "18.00");
  assert.equal(f.replacements(), 1); assert.equal(f.changes(), 1);
  assert.doesNotThrow(() => f.link.validateForSave());
  f.choose("");
  assert.equal(f.form.elements.naturezaId.value, "");
  assert.equal(f.form.elements.naturezaSnapshot.value, "");
  assert.equal(f.form.elements.natureza.readOnly, false);
  assert.doesNotThrow(() => f.link.validateForSave());
});

test("mudança de UF ou preço invalida a conferência mesmo sem alterar os metadados", async t => {
  const f = await fixture(t); f.choose(); f.apply(); await until(() => f.status().startsWith("Natureza aplicada."));
  f.fill("uf", "RJ"); assert.throws(() => f.link.validateForSave(), /Aplique/); assert.match(f.status(), /A ficha mudou/);
  f.fill("uf", "SP"); assert.doesNotThrow(() => f.link.validateForSave());
  f.changeItem("preco", "51.00"); assert.throws(() => f.link.validateForSave(), /Aplique/);
  assert.equal(f.form.elements.naturezaVersao.value, "3");
});

test("salvamento aguarda aplicação e os botões recuperam os estados anteriores", async t => {
  let release; const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { api: async path => { if (path.endsWith("/aplicar")) await pending; } });
  f.choose(); f.apply(); f.apply();
  assert.throws(() => f.link.validateForSave(), /Aguarde/);
  assert.equal(f.form.querySelector("#saveInner").disabled, true);
  assert.equal(f.window.document.querySelector("#saveExternal").disabled, true);
  assert.equal(f.select.disabled, true);
  assert.equal(f.calls.filter(call => call.path.endsWith("/aplicar")).length, 1);
  release(); await until(() => f.status().startsWith("Natureza aplicada."));
  assert.equal(f.form.querySelector("#saveInner").disabled, false);
  assert.equal(f.window.document.querySelector("#saveExternal").disabled, false);
  assert.equal(f.form.querySelector("#disabledSave").disabled, true);
  assert.equal(f.select.disabled, false);
});

test("resposta atrasada após alteração do destinatário é descartada sem substituir os itens", async t => {
  let release; const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { api: async path => { if (path.endsWith("/aplicar")) await pending; } });
  f.choose(); f.apply(); f.fill("cliente", "Cliente corrigido enquanto aguardava"); release();
  await until(() => f.status().includes("durante a aplicação"));
  assert.equal(f.form.elements.cliente.value, "Cliente corrigido enquanto aguardava");
  assert.equal(f.form.elements.naturezaId.value, ""); assert.equal(f.replacements(), 0);
  assert.throws(() => f.link.validateForSave(), /Aplique/);
});

test("reabrir ficha mantém versão histórica e snapshot, sem atualizar automaticamente para o cadastro atual", async t => {
  const historical = { naturezaId: "7", naturezaVersao: "1", naturezaSnapshot: JSON.stringify({ id: 7, versao: 1, descricao: "Natureza histórica", hash: "a".repeat(64), regras: [] }) };
  const f = await fixture(t, { saved: historical, values: { natureza: "Natureza histórica" } });
  assert.equal(f.form.elements.naturezaId.value, "7");
  assert.equal(f.form.elements.naturezaVersao.value, "1");
  assert.equal(f.form.elements.naturezaSnapshot.value, historical.naturezaSnapshot);
  assert.equal(f.form.elements.natureza.value, "Natureza histórica");
  assert.equal(f.form.elements.natureza.readOnly, true);
  assert.match(f.status(), /versão 1/);
  assert.equal(f.calls.filter(call => call.path.endsWith("/aplicar")).length, 0);
  assert.doesNotThrow(() => f.link.validateForSave());
});

test("conflito 409 conserva os campos preenchidos e bloqueia salvar natureza ainda não aplicada", async t => {
  const f = await fixture(t, { api: async path => { if (path.endsWith("/aplicar")) throw Object.assign(Error("A natureza foi alterada. Reabra a seleção."), { status: 409 }); } });
  f.choose(); f.apply(); await until(() => f.status().includes("foi alterada"));
  assert.equal(f.form.elements.natureza.value, fields.natureza);
  assert.equal(f.form.elements.obsFisco.value, fields.obsFisco);
  assert.deepEqual(f.items(), baseItems());
  assert.equal(f.replacements(), 0);
  assert.equal(f.form.elements.naturezaId.value, "");
  assert.equal(f.form.querySelector("#saveInner").disabled, false);
  assert.throws(() => f.link.validateForSave(), /Aplique/);
});

test("natureza com série incompatível com a reserva não altera campos ou itens da nota", async t => {
  const other = record(); other.dados.serie = "2";
  const f = await fixture(t, { reserved: true, record: other }); f.choose(); f.apply();
  await until(() => f.status().includes("diverge da reserva"));
  assert.equal(f.form.elements.serie.value, "1"); assert.equal(f.form.elements.numero.value, "478");
  assert.equal(f.form.elements.natureza.value, fields.natureza); assert.equal(f.replacements(), 0);
  assert.equal(f.form.elements.naturezaId.value, "");
  assert.throws(() => f.link.validateForSave(), /Aplique/);
});

test("edição de totais durante aplicação não é apagada por resposta atrasada", async t => {
  let release; const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { api: async path => { if (path.endsWith("/aplicar")) await pending; } });
  f.choose(); f.apply();
  const amount = f.form.querySelector('[data-nf-tax="Valor ICMS"]'); amount.value = "22.00"; amount.dispatchEvent(new f.window.Event("input", { bubbles: true }));
  release(); await until(() => !f.select.disabled);
  assert.equal(amount.value, "22.00");
  assert.equal(f.replacements(), 0);
  assert.match(f.status(), /durante a aplicação/);
});

test("informação do fisco produzida pela natureza integra a conferência da ficha", async t => {
  const f = await fixture(t); f.choose(); f.apply(); await until(() => f.status().startsWith("Natureza aplicada."));
  f.fill("obsFiscoNatureza", "Texto alterado depois de aplicar");
  assert.throws(() => f.link.validateForSave(), /Aplique/);
});

test("aplicação não sobrescreve alterações em vencimento ou endereço feitas enquanto aguarda a resposta", async t => {
  let release; const pending = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { api: async path => { if (path.endsWith("/aplicar")) await pending; } });
  f.choose(); f.apply();
  f.fill("vencimento", "2026-12-30"); f.fill("endereco", "Endereço revisado durante a aplicação");
  release(); await until(() => !f.select.disabled);
  assert.equal(f.form.elements.vencimento.value, "2026-12-30");
  assert.equal(f.form.elements.endereco.value, "Endereço revisado durante a aplicação");
});
