import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const source = await readFile(new URL("../public/emissao-notas-consultas.js", import.meta.url), "utf8");
const row = { id: "7", identidade: "cce:1:teste:1", origem: "portal", tipo: "correcoes", serie: "1", numero: "395", correcao: "Correção <img src=x onerror=alert(1)> para teste", data: "2026-10-30T15:46:42-03:00", protocolo: "135260000000001", estado: "registrado", confirmacao: "Registrada na SEFAZ", ambiente: "1", chave: "3".repeat(44), sequencia: 1, codigo: "135" };
function fixture(t, api, tipo = "correcoes") {
  const dom = new JSDOM("<!doctype html><body><button id='opener'>Configuração</button></body>", { runScripts: "outside-only", url: "https://rodrinoxpro.com.br/colaborador/emissao-notas.html" });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event("close")); };
  w.fetch = () => { throw Error("Sem rede em teste."); };
  w.print = () => w.dispatchEvent(new w.Event("afterprint"));
  w.eval(source);
  const calls = [];
  const dialog = w.RodrinoxConsultas.open(tipo, { api: async (path, body) => { calls.push({ path, body }); return api(path, body); } });
  return { w, dialog, calls };
}
async function until(fn) { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setImmediate(r)); } assert.fail("Atualização de interface não concluída."); }

test("consulta CC-e abre a tabela dos prints, escapando texto e preservando protocolo no detalhe", async t => {
  const f = fixture(t, async path => path.includes("?") ? { registros: [row], proximo: null } : { registro: row });
  await until(() => f.dialog.querySelector("tbody tr"));
  assert.deepEqual([...f.dialog.querySelectorAll("th")].slice(0, 4).map(x => x.textContent), ["Série", "Número", "Correção", "Data"]);
  assert.equal(f.dialog.querySelector("img"), null);
  assert.match(f.dialog.textContent, /30\/10\/2026 15:46:42/);
  f.dialog.querySelector('[data-fcq="detail"]').click();
  await until(() => f.dialog.querySelector(".fcq-detail-grid"));
  assert.match(f.dialog.querySelector(".fcq-overlay").textContent, /135260000000001/);
  assert.match(f.dialog.querySelector(".fcq-overlay a").href, /consultas\/correcoes\/portal\/7\/xml$/);
  assert.ok(f.calls.every(c => c.body === undefined));
});

test("página de candidatos vazia continua a busca sem falso resultado definitivo", async t => {
  let n = 0;
  const f = fixture(t, async () => { n++; return n < 3 ? { registros: [], proximo: "p" + n, examinados: 150 } : { registros: [row], proximo: null }; });
  await until(() => f.dialog.querySelector("tbody tr"));
  assert.equal(f.calls.length, 3);
  assert.doesNotMatch(f.dialog.textContent, /Nenhum resultado encontrado/);
  assert.ok(f.calls[1].path.includes("cursor=p1"));
});

test("histórico extenso mantém Carregar mais e não declara ausência com páginas pendentes", async t => {
  let n = 0;
  const f = fixture(t, async () => ({ registros: [], proximo: "p" + (++n), examinados: 150 }));
  await until(() => f.calls.length === 6 && !f.dialog.querySelector('[data-fcq="more"]').disabled);
  assert.equal(f.dialog.querySelector('[data-fcq="more"]').hidden, false);
  assert.match(f.dialog.querySelector(".fcq-empty").textContent, /pesquisa continua/i);
  assert.doesNotMatch(f.dialog.textContent, /Nenhum resultado encontrado/);
});

test("erro de API permanece distinto de lista vazia", async t => {
  const f = fixture(t, async () => { throw Error("Banco indisponível"); });
  await until(() => !f.dialog.querySelector(".fcq-error").hidden);
  assert.match(f.dialog.querySelector(".fcq-error").textContent, /Banco indisponível/);
  assert.doesNotMatch(f.dialog.querySelector(".fcq-empty").textContent, /Nenhum resultado/);
});

test("filtros enviam busca/período/ambiente reais e impedem intervalo invertido", async t => {
  const f = fixture(t, async () => ({ registros: [], proximo: null }));
  await until(() => /Nenhum resultado/.test(f.dialog.textContent));
  const form = f.dialog.querySelector("form");
  form.elements.busca.value = "395"; form.elements.ambiente.value = "2";
  form.elements.dataInicial.value = "2026-10-31"; form.elements.dataFinal.value = "2026-10-01";
  form.dispatchEvent(new f.w.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(f.calls.length, 1);
  form.elements.dataInicial.value = "2026-10-01"; form.elements.dataFinal.value = "2026-10-31";
  form.dispatchEvent(new f.w.Event("submit", { bubbles: true, cancelable: true }));
  await until(() => f.calls.length === 2);
  const params = new URL("https://f.invalid" + f.calls[1].path).searchParams;
  assert.equal(params.get("ambiente"), "2"); assert.equal(params.get("busca"), "395"); assert.equal(params.get("dataFinal"), "2026-10-31");
});

test("resposta antiga não sobrescreve filtro mais recente", async t => {
  let resolve;
  let first = true;
  const g = fixture(t, async () => first ? (first = false, new Promise(r => { resolve = r; })) : { registros: [{ ...row, numero: "400" }], proximo: null });
  const form = g.dialog.querySelector("form"); form.elements.busca.value = "400";
  form.dispatchEvent(new g.w.Event("submit", { bubbles: true, cancelable: true }));
  await until(() => g.dialog.querySelector("tbody"));
  resolve({ registros: [row], proximo: null });
  await new Promise(r => setImmediate(r));
  assert.equal(g.dialog.querySelector(".fcq-number").textContent, "400");
});

test("documentos duplicados entre fontes aparecem uma vez preservando retorno do portal", async t => {
  let n = 0;
  const f = fixture(t, async () => ++n === 1 ? { registros: [row], proximo: "next" } : { registros: [{ ...row, origem: "arquivo", id: "99", confirmacao: "Protocolo no XML importado" }], proximo: null });
  await until(() => f.dialog.querySelector("tbody tr") && !f.dialog.querySelector('[data-fcq="more"]').disabled);
  f.dialog.querySelector('[data-fcq="more"]').click();
  await until(() => f.calls.length === 2 && f.dialog.querySelector('[data-fcq="more"]').hidden);
  assert.equal(f.dialog.querySelectorAll("tbody tr").length, 1);
  assert.match(f.dialog.querySelector("tbody").textContent, /Registrada na SEFAZ/);
});

test("inutilizações inicia em período de 30 dias e mostra vazio sem inventar protocolos", async t => {
  const f = fixture(t, async () => ({ registros: [], proximo: null }), "inutilizacoes");
  await until(() => /Nenhum resultado encontrado/.test(f.dialog.textContent));
  assert.match(f.dialog.querySelector("h2").textContent, /Inutilizações/);
  assert.equal(f.dialog.querySelector("tbody"), null);
  const params = new URL("https://f.invalid" + f.calls[0].path).searchParams;
  assert.equal((Date.parse(params.get("dataFinal")) - Date.parse(params.get("dataInicial"))) / 86400000, 30);
  assert.match(f.dialog.textContent, /01\/11\/2026/);
  assert.ok(f.calls.every(c => !c.body));
});
