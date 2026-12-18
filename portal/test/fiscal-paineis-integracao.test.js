import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../public/emissao-notas.html", import.meta.url), "utf8");
const API_ROOT = "/colaborador/api/erp-historico";

async function until(predicate, label) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail("A interface não concluiu: " + label);
}

async function fixture(t) {
  const dom = new JSDOM(html, {
    url: "https://rodrinoxpro.com.br/colaborador/emissao-notas.html",
    runScripts: "outside-only"
  });
  const w = dom.window, doc = w.document, calls = [], errors = [];
  t.after(() => w.close());
  w.crypto.randomUUID = randomUUID;
  w.structuredClone = structuredClone;
  w.confirm = () => true;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.addEventListener("error", event => { errors.push(event.error); event.preventDefault(); });
  w.fetch = async (url, options = {}) => {
    const target = new URL(String(url), w.location.href);
    calls.push({ url: target.pathname + target.search, method: options.method || "GET" });
    assert.ok(target.pathname.startsWith(API_ROOT + "/"), "O módulo utiliza o prefixo da API do portal");
    const path = target.pathname.slice(API_ROOT.length);
    let value;
    if (path === "/fiscal/acesso") value = { acesso: true, emitir: true, administrar: true };
    else if (path === "/fiscal/central/configuracoes") value = { versao: 1, dados: { nfe: { ambiente: "producao" } } };
    else if (path === "/fiscal/producao") value = { notas: [], series: [] };
    else if (path === "/fiscal/central/arquivo") value = { notas: [], proximo: null };
    else if (path === "/fiscal/nfse-teste") value = null;
    else if (["/fiscal/central/preparacoes", "/fiscal/testes", "/fiscal/rascunhos", "/fiscal/central/oficina", "/fiscal/central/nfse-avulsa"].includes(path)) value = [];
    else if (path === "/fiscal/central/certificado-digital") value = { certificado: null, armazenamentoDisponivel: true };
    else if (path === "/fiscal/central/naturezas/padroes") value = { versao: 1, padroes: {} };
    else if (path === "/fiscal/central/naturezas") value = { registros: [], total: 0, pagina: 1, limite: 50 };
    else if (["/fiscal/central/consultas/correcoes", "/fiscal/central/consultas/inutilizacoes"].includes(path)) value = { registros: [], proximo: null, examinados: 0 };
    else throw Error("Endpoint inesperado no teste de integração: " + path);
    return { ok: true, status: 200, json: async () => value };
  };
  // A ordem declarada no HTML faz parte do contrato: os auxiliares precisam
  // estar disponíveis quando emissao-notas.js registra os botões do menu.
  for (const script of doc.querySelectorAll("script[src]")) {
    const name = script.getAttribute("src").split("?")[0];
    const source = await readFile(new URL("../public/" + name, import.meta.url), "utf8");
    w.eval(source);
  }
  await until(() => doc.querySelector("#notice").textContent.startsWith("Base oficial consultada."), "carregamento inicial");
  const open = type => {
    doc.querySelector("#fiscalConfigToggle").click();
    const button = doc.querySelector('[data-config-fiscal="' + type + '"]');
    assert.ok(button, "Botão de configuração presente: " + type);
    button.click();
  };
  return { w, doc, calls, errors, open };
}

test("abas do certificado não alteram a aba fiscal principal nem limpam a pesquisa", async t => {
  const f = await fixture(t);
  const title = f.doc.querySelector("#title").textContent;
  f.doc.querySelector("#search").value = "Pesquisa preservada";
  f.doc.querySelector("#search").dispatchEvent(new f.w.Event("input", { bubbles: true }));
  f.open("certificado");
  await until(() => f.doc.querySelector('#rpCertificatePanel [data-tab="client"]'), "abertura do cofre");
  for (const tab of ["client", "a3", "windows", "server"]) {
    f.doc.querySelector('#rpCertificatePanel [data-tab="' + tab + '"]').click();
    assert.ok(f.doc.querySelector('#rpCertificatePanel [data-tab="' + tab + '"].active'), "A aba interna do certificado foi alterada");
    assert.equal(f.doc.querySelector("#title").textContent, title);
    assert.equal(f.doc.querySelector("#search").value, "Pesquisa preservada");
    assert.equal(f.doc.querySelector("#kindbar").hidden, false);
    assert.ok(f.doc.querySelector('main > nav.tabs [data-tab="nfe"].selected'));
  }
  f.doc.querySelector("#rpCertClose").click();
  f.doc.querySelector('main > nav.tabs [data-tab="nfse"]').click();
  assert.equal(f.doc.querySelector("#title").textContent, "Notas fiscais de serviço");
  assert.equal(f.doc.querySelector("#search").value, "");
  assert.ok(f.doc.querySelector('main > nav.tabs [data-tab="nfse"].selected'));
  assert.deepEqual(f.errors, []);
  assert.ok(f.calls.every(call => call.method === "GET"));
});

test("os três botões abrem os módulos reais e consultas não acionam o submit global", async t => {
  const f = await fixture(t);
  for (const [button, type, heading] of [
    ["inutilizacao", "inutilizacoes", "Inutilizações de NF-e"],
    ["correcoes", "correcoes", "Cartas de correções"]
  ]) {
    f.open(button);
    await until(() => f.doc.querySelector("#fiscalConsultasDialog .fcq-empty h3")?.textContent === "Nenhum resultado encontrado.", "consulta " + type);
    const dialog = f.doc.querySelector("#fiscalConsultasDialog");
    assert.equal(dialog.open, true);
    assert.equal(dialog.querySelector("h2").textContent, heading);
    assert.equal(f.doc.querySelector("#fiscalConfigMenu").hidden, true);
    assert.equal(dialog.querySelector("[data-form]"), null);
    const form = dialog.querySelector("form");
    form.elements.busca.value = "395";
    form.dispatchEvent(new f.w.Event("submit", { bubbles: true, cancelable: true }));
    await until(() => f.calls.some(call => call.url.startsWith(API_ROOT + "/fiscal/central/consultas/" + type + "?") && call.url.includes("busca=395")), "pesquisa da consulta");
    await until(() => !dialog.querySelector('[data-fcq="reload"]').disabled, "fim da pesquisa");
    assert.equal(form.dataset.busy, undefined, "O handler global de pré-cadastros não captura a consulta");
    dialog.querySelector('[data-fcq="close"]').click();
    assert.equal(dialog.open, false);
  }
  f.open("naturezas");
  await until(() => f.doc.querySelector("#fiscalNaturezasDialog .fn-empty strong")?.textContent === "Nenhum resultado encontrado.", "naturezas de operação");
  const dialog = f.doc.querySelector("#fiscalNaturezasDialog");
  assert.equal(dialog.open, true);
  assert.match(dialog.querySelector("h2").textContent, /Naturezas de operação/);
  assert.equal(dialog.querySelector("[data-form]"), null);
  assert.ok(f.calls.some(call => call.url.startsWith(API_ROOT + "/fiscal/central/naturezas?") && call.url.includes("situacao=ativas")));
  assert.equal(f.doc.querySelector("#dialog").open, false, "Os módulos usam seus próprios diálogos");
  assert.deepEqual(f.errors, []);
  assert.ok(f.calls.every(call => call.method === "GET"), "Abrir e consultar não altera configurações nem emite documentos");
  dialog.querySelector('[data-fn-action="close"]').click();
});
