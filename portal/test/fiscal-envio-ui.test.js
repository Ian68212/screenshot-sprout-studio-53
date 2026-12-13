import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");
const source = await readFile(new URL("../public/emissao-notas-envio.js", import.meta.url), "utf8");
const itemSource = await readFile(new URL("../public/emissao-notas-item-editor.js", import.meta.url), "utf8");
const modelSource = await readFile(new URL("../public/emissao-notas-itens-modelo.js", import.meta.url), "utf8");
const key = "35" + "1".repeat(42), hash = "a".repeat(64);
const context = { certificadoConfigurado: true, ultimoExterno: 477, emitente: { cnpj: "00000000000000", nome: "Emitente de teste", ie: "000000000", endereco: "Rua de teste, 10", numeroOrigem: 477, serieOrigem: 1 } };
const row = (id = 9) => ({ id: "pre:" + id, source: "pre", numero: 478 + id - 9, serie: 1, name: "Cliente de teste", doc: "00000000000000", raw: { id, versao: 2, reservado: 478 + id - 9, tipo: "Venda", ambiente: "producao", dados: { numero: String(478 + id - 9), serie: "1", cliente: "Cliente de teste", documento: "00000000000000" } } });
const summary = (numero = 478) => ({ numero, serie: 1, destinatario: "Cliente de teste", documento: "00000000000000", valor: "100.00", itens: [{ descricao: "Produto de teste" }] });
const valid = (versao = 2, numero = 478) => ({ valida: true, resumo: summary(numero), revisao: "review-test-" + versao, versao });
const generated = { ...summary(), chave: key, hash };
const approved = { codigo: "100", protocolo: "135000000000001", mensagem: "Autorizado o uso da NF-e", autorizada: true };

function environment() {
  const dom = new JSDOM("<!doctype html><body><button id='opener'>Abrir</button></body>", { runScripts: "outside-only", url: "https://fiscal.invalid/" });
  const { window } = dom;
  window.structuredClone = structuredClone;
  window.fetch = () => { throw Error("Acesso à rede proibido neste teste."); };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event("close")); };
  window.eval(source);
  return { dom, window };
}
async function until(predicate, label = "condição do teste") {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail("Não foi concluída: " + label);
}
function fixture(t, custom, items = [row()], customContext = context, callbacks = {}) {
  const env = environment(); t.after(() => env.dom.window.close());
  const calls = [], api = async (path, body) => {
    calls.push({ path, body });
    if (path.endsWith("/envio/contexto")) return structuredClone(customContext);
    if (custom) { const result = await custom(path, body, calls); if (result !== undefined) return result; }
    if (path.endsWith("/validar")) return valid();
    if (path.endsWith("/gerar")) return generated;
    if (path.endsWith("/operar/autorizar")) return approved;
    if (/\/notas\/\d{44}$/.test(path)) return { ...generated, estado: "pendente", fichaEditavel: false };
    throw Error("Endpoint inesperado no teste: " + path);
  };
  const dialog = env.window.RodrinoxNFeEnvio.open({ items, api, onRefresh: async () => {}, ...callbacks });
  return { ...env, calls, dialog, submit() {
    const checkbox = dialog.querySelector('[name="confirmarEnvio"]'); checkbox.checked = true; checkbox.dispatchEvent(new env.window.Event("change", { bubbles: true }));
    dialog.querySelector("form").dispatchEvent(new env.window.Event("submit", { bubbles: true, cancelable: true }));
  } };
}

test("abrir a conferência consulta contexto e valida dados, sem gerar nem transmitir", async t => {
  const f = fixture(t);
  await until(() => f.dialog.querySelector(".state-ready"), "conferência inicial");
  assert.deepEqual(f.calls.map(x => x.path), ["/fiscal/producao/envio/contexto", "/fiscal/producao/preparacoes/9/validar"]);
  assert.equal(f.dialog.querySelector('input[name="nota"]'), null);
  assert.equal(f.dialog.querySelector('input[name="certificado"]'), null);
  assert.match(f.dialog.textContent, /Rua de teste, 10/);
  assert.match(f.dialog.textContent, /Cadastro do emitente conferido com a NF-e 477/);
  assert.equal(f.dialog.querySelector(".nfe-send-primary").disabled, true);
});

test("preparação gera XML internamente e envia uma única vez mesmo com duplo submit", async t => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const f = fixture(t, async path => path.endsWith("/operar/autorizar") ? pending : undefined);
  await until(() => f.dialog.querySelector(".state-ready"));
  f.submit(); f.submit();
  await until(() => f.calls.some(c => c.path.endsWith("/operar/autorizar")), "início do envio");
  assert.equal(f.calls.filter(c => c.path.endsWith("/gerar")).length, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith("/operar/autorizar")).length, 1);
  const generation = f.calls.find(c => c.path.endsWith("/gerar"));
  assert.deepEqual(JSON.parse(JSON.stringify(generation.body)), { versao: 2, revisao: "review-test-2", confirmar: true });
  const transmission = f.calls.find(c => c.path.endsWith("/operar/autorizar"));
  assert.equal(transmission.body.get("chave"), key); assert.equal(transmission.body.get("hash"), hash); assert.equal(transmission.body.get("confirmar"), "1");
  assert.equal(transmission.body.get("certificado"), null);
  assert.equal(f.dialog.querySelector('[data-nfe-send-close]').disabled, true);
  finish(approved);
  await until(() => f.dialog.querySelector(".state-authorized"), "autorização");
  assert.match(f.dialog.querySelector(".nfe-send-notice").textContent, /autorizada com sucesso/);
});

test("versão desatualizada exibe pendências e não permite geração", async t => {
  const f = fixture(t, path => {
    if (path.endsWith("/validar")) throw Object.assign(Error("A nota foi alterada em outra sessão."), { status: 409, codigo: "VERSAO_ALTERADA", pendencias: [{ campo: "versao", mensagem: "Reabra a nota para conferir as alterações." }] });
  });
  await until(() => f.dialog.querySelector(".state-invalid")); f.submit(); await new Promise(resolve => setImmediate(resolve));
  assert.match(f.dialog.querySelector(".nfe-send-issues").textContent, /Reabra a nota/);
  assert.equal(f.calls.some(c => c.path.endsWith("/gerar")), false);
  assert.equal(f.calls.some(c => c.path.includes("/operar/")), false);
});

test("reserva ocupada 477 somente muda após ação explícita e exige nova conferência", async t => {
  let reserved = false;
  const initial = row(); initial.numero = initial.raw.reservado = 477; initial.raw.dados.numero = "477";
  const f = fixture(t, (path, body) => {
    if (path.endsWith("/validar")) {
      if (!reserved) throw Object.assign(Error("O número 477 já foi utilizado fora do portal."), { status: 409, codigo: "NUMERACAO_EXTERNA" });
      assert.equal(body.versao, 3); return valid(3, 481);
    }
    if (path.endsWith("/renumerar")) { assert.equal(body.versao, 2); assert.equal(body.confirmar, true); reserved = true; return { id: 9, numero: 481, serie: 1, versao: 3, numeroAnterior: 477 }; }
  }, [initial]);
  await until(() => f.dialog.querySelector(".nfe-send-reserve"));
  assert.equal(f.calls.some(c => c.path.endsWith("/renumerar")), false);
  f.dialog.querySelector('[name="confirmarEnvio"]').checked = true;
  f.dialog.querySelector(".nfe-send-reserve").click();
  await until(() => f.dialog.querySelector(".state-ready"), "nova reserva conferida");
  assert.match(f.dialog.querySelector(".nfe-send-entry-top").textContent, /481/);
  assert.equal(f.dialog.querySelector('[name="confirmarEnvio"]').checked, false);
  assert.equal(f.calls.filter(c => c.path.endsWith("/renumerar")).length, 1);
  assert.equal(f.calls.some(c => c.path.endsWith("/gerar")), false);
  assert.equal(initial.raw.reservado, 477, "A seleção original não é alterada em memória pelo drawer.");
});

test("retorno 217 interrompe lote e consulta a mesma chave sem retransmitir", async t => {
  let consultations = 0;
  const uncertain = { codigo: "217", mensagem: "NF-e não consta na base de dados", autorizada: false };
  const f = fixture(t, path => {
    if (path.endsWith("/operar/autorizar")) return uncertain;
    if (path.endsWith("/operar/consultar")) return ++consultations === 1 ? uncertain : approved;
  }, [row(), row(10)]);
  await until(() => f.dialog.querySelectorAll(".state-ready").length === 2); f.submit();
  await until(() => f.dialog.querySelector(".state-waiting"), "interrupção do lote");
  assert.equal(f.calls.filter(c => c.path.endsWith("/gerar")).length, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith("/operar/autorizar")).length, 1);
  assert.equal(f.dialog.querySelectorAll(".state-authorized").length, 0);
  f.dialog.querySelector(".nfe-send-consult").click();
  await until(() => consultations === 1 && !f.dialog.querySelector(".nfe-send-consult").disabled);
  assert.equal(f.dialog.querySelectorAll(".state-authorized").length, 0);
  f.dialog.querySelector(".nfe-send-consult").click();
  await until(() => f.dialog.querySelector(".state-authorized"));
  assert.equal(f.calls.filter(c => c.path.endsWith("/operar/autorizar")).length, 1);
  assert.ok(f.calls.filter(c => c.path.endsWith("/operar/consultar")).every(c => c.body.get("chave") === key && c.body.get("hash") === hash));
  assert.match(f.dialog.querySelector(".nfe-send-progress span").textContent, /1 de 2 autorizada\(s\) · 1 não enviada\(s\)/);
  assert.equal(f.dialog.querySelector("progress").value, 1);
  assert.equal(f.dialog.querySelector("progress").max, 2);
});

test("erro de transporte mantém consulta disponível e não repete a autorização", async t => {
  const f = fixture(t, path => { if (path.endsWith("/operar/autorizar")) throw Error("Tempo de resposta excedido."); });
  await until(() => f.dialog.querySelector(".state-ready")); f.submit();
  await until(() => f.dialog.querySelector(".state-pending"));
  assert.ok(f.dialog.querySelector(".nfe-send-consult"));
  f.submit(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls.filter(c => c.path.endsWith("/operar/autorizar")).length, 1);
  assert.match(f.dialog.querySelector(".nfe-send-result").textContent, /Tempo de resposta/);
});

test("sucesso exige código 100 ou 150 e protocolo confirmado", async t => {
  for (const [result, success] of [
    [{ codigo: "100", protocolo: "135000000000001" }, true],
    [{ codigo: "150", protocolo: "135000000000002" }, true],
    [{ codigo: "100", autorizada: true }, false],
    [{ codigo: "100", protocolo: "   " }, false],
    [{ codigo: "135", protocolo: "135000000000003" }, false],
    [{ codigo: "103", protocolo: "135000000000004" }, false],
    [{ codigo: "100", protocolo: "135000000000005", autorizada: false }, false]
  ]) {
    const f = fixture(t, path => path.endsWith("/operar/autorizar") ? result : undefined);
    await until(() => f.dialog.querySelector(".state-ready")); f.submit();
    await until(() => f.dialog.querySelector(".state-authorized,.state-pending"));
    assert.equal(!!f.dialog.querySelector(".state-authorized"), success, JSON.stringify(result));
    f.dom.window.close();
  }
});

test("A1 não configurado exige arquivo e senha, enviados apenas na operação e apagados ao concluir", async t => {
  const f = fixture(t, null, [row()], { ...context, certificadoConfigurado: false });
  await until(() => f.dialog.querySelector(".state-ready")); f.submit();
  assert.equal(f.calls.some(c => c.path.endsWith("/gerar")), false);
  const fileInput = f.dialog.querySelector('[name="certificado"]'), password = f.dialog.querySelector('[name="senha"]');
  Object.defineProperty(fileInput, "files", { value: [new f.window.File(["somente fixture"], "teste.pfx", { type: "application/x-pkcs12" })] });
  password.value = "senha-descartavel-de-teste"; f.submit();
  await until(() => f.dialog.querySelector(".state-authorized") && password.value === "");
  const sent = f.calls.find(c => c.path.endsWith("/operar/autorizar"));
  assert.equal(sent.body.get("certificado").name, "teste.pfx"); assert.equal(sent.body.get("senha"), "senha-descartavel-de-teste");
  assert.equal(password.value, "");
});

test("item novo assume faturado sem alterar false explícito nem o objeto original", t => {
  const { dom, window } = environment(); t.after(() => dom.window.close());
  window.eval(modelSource); window.eval(itemSource);
  const original = { descricao: "Produto", codigo: "TESTE", unidade: "UN", quantidade: "1", preco: "10" };
  let dialog = window.RodrinoxFiscalItemEditor.open({ item: original });
  assert.equal(dialog.querySelector('[data-nfi-field="detalhes.dados.faturado"]').checked, true);
  dialog.close(); assert.equal(original.detalhes, undefined);
  dialog = window.RodrinoxFiscalItemEditor.open({ item: { ...original, detalhes: { dados: { faturado: false } } } });
  assert.equal(dialog.querySelector('[data-nfi-field="detalhes.dados.faturado"]').checked, false);
});

test("erro XSD permite reabrir ficha após confirmação explícita, sem upload XML nem reenvio", async t => {
  let edited;
  const reopened = { id: 9, tipo: "Venda", ambiente: "producao", versao: 4, reservado: 478, dados: { serie: "1", numero: "478", cliente: "Cliente de teste", documento: "00000000000000", itens: JSON.stringify([{ descricao: "Produto de teste", detalhes: { icms: { aliquota: "18,0000" } } }]) } };
  const f = fixture(t, (path, body) => {
    if (path.endsWith("/operar/autorizar")) throw Object.assign(Error("A nota precisa de correção nos dados tributários."), { status: 422, codigo: "NFEXSD_INVALIDO" });
    if (/\/notas\/\d{44}$/.test(path)) return { ...generated, estado: "rascunho", fichaEditavel: true, preparacao: 9 };
    if (path.endsWith("/revisar-ficha")) { assert.equal(body.hash, hash); assert.equal(body.confirmar, true); return reopened; }
  }, [row()], context, { onEdit: value => { edited = value; } });
  await until(() => f.dialog.querySelector(".state-ready")); f.submit();
  await until(() => f.dialog.querySelector(".state-invalid .nfe-send-edit"));
  assert.match(f.dialog.querySelector(".nfe-send-notice").textContent, /XML preparado precisa ser recriado/);
  assert.match(f.dialog.querySelector(".state-invalid .nfe-send-number-note").textContent, /O número reservado será mantido/);
  assert.equal(f.dialog.querySelector('input[name="nota"]'), null);
  f.dialog.querySelector(".nfe-send-edit").click();
  assert.equal(f.calls.some(c => c.path.endsWith("/revisar-ficha")), false);
  assert.match(f.dialog.querySelector(".nfe-send-reopen-confirm").textContent, /mantendo o número 478/);
  f.dialog.querySelector(".nfe-send-reopen-confirm button:last-child").click();
  await until(() => !!edited, "ficha reaberta para edição");
  assert.equal(edited.source, "pre"); assert.equal(edited.raw.versao, 4); assert.equal(edited.raw.reservado, 478);
  assert.equal(edited.raw.dados.itens, reopened.dados.itens);
  assert.equal(f.calls.filter(c => c.path.endsWith("/revisar-ficha")).length, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith("/operar/autorizar")).length, 1);
  assert.equal(f.dialog.open, false);
});

test("rascunho fiscal elegível reabre uma única vez; flag ausente impede edição", async t => {
  const production = { ...row(), id: "prod:" + key, source: "prod", state: "rascunho", key, raw: { hash, fichaEditavel: true } };
  let finish, edited;
  const waiting = new Promise(resolve => { finish = resolve; });
  const f = fixture(t, path => {
    if (/\/notas\/\d{44}$/.test(path)) return { ...generated, estado: "rascunho", fichaEditavel: true, preparacao: 9 };
    if (path.endsWith("/revisar-ficha")) return waiting;
  }, [production], context, { onEdit: value => { edited = value; } });
  await until(() => f.dialog.querySelector(".state-ready .nfe-send-edit"));
  f.dialog.querySelector(".nfe-send-edit").click();
  const confirm = f.dialog.querySelector(".nfe-send-reopen-confirm button:last-child"); confirm.click(); confirm.click();
  await until(() => f.calls.some(c => c.path.endsWith("/revisar-ficha")));
  assert.equal(f.calls.filter(c => c.path.endsWith("/revisar-ficha")).length, 1);
  finish({ ...row().raw, versao: 3 }); await until(() => !!edited);
  assert.equal(f.calls.some(c => c.path.endsWith("/gerar") || c.path.includes("/operar/")), false);

  const blocked = fixture(t, path => /\/notas\/\d{44}$/.test(path) ? { ...generated, estado: "rascunho", fichaEditavel: false } : undefined, [production]);
  await until(() => blocked.dialog.querySelector(".state-ready"));
  assert.equal(blocked.dialog.querySelector(".nfe-send-edit"), null);
  assert.equal(blocked.calls.some(c => c.path.endsWith("/revisar-ficha")), false);
});

test("conflito ao reabrir preserva o painel e não abre ficha editável", async t => {
  const production = { ...row(), id: "prod:" + key, source: "prod", state: "rejeitada", key, raw: { hash, fichaEditavel: true } };
  let edited = false;
  const f = fixture(t, path => {
    if (/\/notas\/\d{44}$/.test(path)) return { ...generated, estado: "rejeitada", fichaEditavel: true };
    if (path.endsWith("/revisar-ficha")) throw Object.assign(Error("A nota mudou. Consulte a situação atual."), { status: 409 });
  }, [production], context, { onEdit: () => { edited = true; } });
  await until(() => f.dialog.querySelector(".nfe-send-edit")); f.dialog.querySelector(".nfe-send-edit").click();
  f.dialog.querySelector(".nfe-send-reopen-confirm button:last-child").click();
  await until(() => f.dialog.querySelector(".nfe-send-notice.error"));
  assert.equal(edited, false); assert.equal(f.dialog.open, true);
  assert.equal(f.calls.some(c => c.path.endsWith("/operar/autorizar")), false);
});
