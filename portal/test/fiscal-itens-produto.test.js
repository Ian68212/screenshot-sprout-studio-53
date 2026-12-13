import test from "node:test";
import assert from "node:assert/strict";
import { validarItensPreparacao, LIMITE_ITENS_BYTES } from "../src/fiscal-itens-validacao.js";
import { decimalEstoque, projetarDepositos, validarAtualizacaoProduto, atualizarProdutoDaNota, historicoProdutoXml, validarConsultaHistorico, mountFiscalItemProdutos } from "../src/fiscal-item-produto.js";

const pc = ["ID", "Código", "Descrição", "Unidade", "Preço", "NCM", "Estoque mínimo", "Estoque máximo", "Situação"];
const sc = ["ID Produto", "Código SKU*", "Nome do Produto", "Depósito*", "Movimentação de Estoque*"];
const base = { pc, sc };
const key = "00000000-0000-4000-8000-000000000001";
const user = { id: 42, perfil: "admin", ativo: 1, senha_provisoria: 0 };
const item = { codigo: "KIT-01", descricao: "Kit", unidade: "UN", quantidade: "1,0000", preco: "0,00", productId: "2", detalhes: { versao: 1, dados: { gtin: "SEM GTIN", faturado: false }, icms: { cst: "00", aliq: "0", valor: "" }, ibs: { classificacao: "000001", futuro: "preservar" } }, componentes: [{ codigo: "P-1", quantidade: "0,50" }], desconhecido: "manter" };

test("rascunho conserva detalhes, campos desconhecidos, zeros e códigos com zeros à esquerda", () => {
  const original = JSON.stringify([item]);
  assert.equal(validarItensPreparacao(original), true);
  assert.deepEqual(JSON.parse(original)[0], item);
  const large = JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ ...item, descricao: "Produto " + i, detalhes: { ...item.detalhes, dados: { informacoes: "x".repeat(600) } } })));
  assert.ok(large.length > 16000); assert.equal(validarItensPreparacao(large), true);
  assert.equal(validarItensPreparacao("SKU; produto legado; 2; 15,00"), true);
});
test("rascunho rejeita chaves perigosas, profundidade excessiva, JSON inválido e limites", () => {
  for (const key of ["__proto__", "constructor", "prototype"]) assert.equal(validarItensPreparacao('[{"detalhes":{"' + key + '":{}}}]'), false);
  assert.equal(validarItensPreparacao('[{"x":{"x":{"x":{"x":{"x":{"x":{"x":{"x":"1"}}}}}}}}]'), false);
  assert.equal(validarItensPreparacao('[{"x":]'), false);
  assert.equal(validarItensPreparacao(JSON.stringify(Array.from({ length: 101 }, () => item))), false);
  assert.equal(validarItensPreparacao("x".repeat(LIMITE_ITENS_BYTES + 1)), false);
});
test("estoque desconhecido fica nulo; projeção desconta uma vez do total e só do depósito escolhido", () => {
  const product = { line: ["ref", "KIT-01", "Kit", "UN", "", "", "", ""], ficha: {} };
  const rows = [{ id: 8, dados: ["ref", "KIT-01", "Kit", "A", "10,0000"] }, { id: 9, dados: ["ref", "KIT-01", "Kit", "B", "3"] }];
  let p = projetarDepositos(rows, pc, sc, product, new Map(), { unidade: "UN", quantidade: "2", tipo: "Venda" });
  assert.equal(p.resumo.saldo, "13.0000"); assert.equal(p.resumo.depoisVenda, "11.0000");
  for (const unidade of ["", "KG"]) {
    const mismatch = projetarDepositos(rows, pc, sc, product, new Map(), { quantidade: "2", unidade });
    assert.equal(mismatch.resumo.saldo, "13.0000"); assert.equal(mismatch.resumo.depoisVenda, null); assert.equal(mismatch.unidadeDivergente, true);
  }
  assert.equal(p.resumo.minimo, null); assert.equal(p.resumo.maximo, null);
  const overflow = projetarDepositos(rows, pc, sc, product, new Map([["8", { minimo: Number.MAX_SAFE_INTEGER }], ["9", { minimo: Number.MAX_SAFE_INTEGER }]]), { unidade: "UN", quantidade: "2" });
  assert.equal(overflow.resumo.minimo, null);
  assert.ok(p.depositos.every(x => x.depoisVenda === null && x.minimo === null));
  p = projetarDepositos(rows, pc, sc, product, new Map([["8", { minimo: 20000 }]]), { unidade: "UN", quantidade: "2", tipo: "Venda", deposito: "8" });
  assert.equal(p.depositos[0].depoisVenda, "8.0000"); assert.equal(p.depositos[1].depoisVenda, null); assert.equal(p.depositos[0].minimo, "2.0000");
  const unknown = projetarDepositos([{ id: 8, dados: ["ref", "KIT-01", "Kit", "A", ""] }], pc, sc, product, new Map(), { unidade: "UN", quantidade: "2" });
  assert.equal(unknown.resumo.saldo, null); assert.equal(unknown.resumo.depoisVenda, null);
  assert.equal(decimalEstoque("1.234,5000"), 12345000); assert.equal(decimalEstoque(""), null); assert.equal(decimalEstoque("NaN"), null);
  const grouped = projetarDepositos([{ id: 8, dados: ["ref", "KIT-01", "Kit", "A", "1.234"] }], pc, sc, product, new Map(), { unidade: "UN", quantidade: "1.234", tipo: "Venda" });
  assert.equal(grouped.resumo.saldo, "1234.0000"); assert.equal(grouped.resumo.depoisVenda, "1232.7660");
});
test("estoque de SKU divergente é excluído e nenhuma projeção é inventada para devolução", () => {
  const product = { line: ["ref", "KIT-01", "Kit", "UN"], ficha: { maximo: "20" } };
  const rows = [{ id: 8, dados: ["ref", "OUTRO", "Kit", "A", "10"] }];
  let p = projetarDepositos(rows, pc, sc, product, new Map(), { unidade: "UN", quantidade: "2", tipo: "Venda" });
  assert.equal(p.inconsistentes, true); assert.equal(p.resumo.saldo, null);
  p = projetarDepositos([{ id: 8, dados: ["ref", "KIT-01", "Kit", "A", "10"] }], pc, sc, product, new Map(), { unidade: "UN", quantidade: "2", tipo: "Devolução" });
  assert.equal(p.resumo.depoisVenda, null); assert.equal(p.resumo.maximo, "20.0000");
});
function fakeProductDB({ exists = true } = {}) {
  const calls = [], ops = new Map(); let row = exists ? { id: 2, versao: 4, dados: ["ref", "KIT-01", "Kit", "UN", "20", "94038900", "", "", "Ativo"] } : null;
  let ficha = { fotos: [{ id: 10 }], gtin: "12345678", observacoes: "manter", cest: "2806100" };
  const db = async (sql, args = []) => {
    calls.push({ sql, args });
    if (sql.startsWith("INSERT INTO rp_fiscal_produto_operacao")) { if (!ops.has(args[0])) ops.set(args[0], { hash: args[1], autor: args[2], resposta: null }); return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT hash,autor,resposta")) return [ops.get(args[0])];
    if (sql.startsWith("UPDATE rp_fiscal_produto_operacao")) { ops.get(args[1]).resposta = args[0]; return { affectedRows: 1 }; }
    if (sql.startsWith("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='produtos'")) return row ? [{ ...row, dados: JSON.stringify(row.dados) }] : [];
    if (sql.startsWith("SELECT dados FROM ind_produto_ficha")) return row ? [{ dados: JSON.stringify(ficha) }] : [];
    if (sql.startsWith("SELECT id FROM rp_erp_registro WHERE modulo='produtos'")) return row ? [{ id: row.id }] : [];
    if (sql.startsWith("INSERT INTO rp_erp_registro")) { row = { id: 25, versao: 1, dados: JSON.parse(args[0]) }; return { insertId: 25 }; }
    if (sql.startsWith("UPDATE rp_erp_registro")) { row.dados = JSON.parse(args[0]); row.versao++; return { affectedRows: 1 }; }
    if (sql.startsWith("INSERT INTO ind_produto_ficha")) { ficha = JSON.parse(args[1]); return { affectedRows: 1 }; }
    if (sql.startsWith("INSERT INTO auditoria")) return { affectedRows: 1 };
    throw Error("Unexpected SQL: " + sql);
  };
  return { db, calls, get row() { return row; }, get ficha() { return ficha; } };
}
const updateBody = { produto: "2", versao: 4, codigo: "KIT-01", nome: "Kit", unidade: "UN", ficha: { precoVenda: "39,95", ncm: "9403.89.00" }, confirmar: true, chave: key };
test("atualização explícita conserva campos da ficha e exige versão; retry não escreve duas vezes", async () => {
  const f = fakeProductDB(), data = validarAtualizacaoProduto(updateBody);
  const result = await atualizarProdutoDaNota(f.db, base, data, user, "127.0.0.1");
  assert.equal(result.produto.versao, 5); assert.equal(result.produto.preco, "39,95"); assert.equal(f.ficha.observacoes, "manter"); assert.equal(f.ficha.fotos[0].id, 10); assert.equal(f.ficha.cest, "2806100");
  const n = f.calls.filter(x => x.sql.startsWith("UPDATE rp_erp_registro")).length;
  assert.deepEqual(await atualizarProdutoDaNota(f.db, base, data, user, "127.0.0.1"), result);
  assert.equal(f.calls.filter(x => x.sql.startsWith("UPDATE rp_erp_registro")).length, n);
  await assert.rejects(atualizarProdutoDaNota(f.db, base, { ...data, nome: "Outro" }, user, "127.0.0.1"), /outros dados/);
  assert.ok(!f.calls.some(x => /INSERT INTO (?:ind_reserva|of_movimento)|modulo='saldos_estoque'/.test(x.sql)));
});
test("cadastro a partir de item cria somente mestre, nunca saldo ou movimentação", async () => {
  const f = fakeProductDB({ exists: false }), data = validarAtualizacaoProduto({ ...updateBody, produto: null });
  const result = await atualizarProdutoDaNota(f.db, base, data, user, "127.0.0.1");
  assert.equal(result.produto.id, "25"); assert.equal(f.row.dados[0], "KIT-01");
  assert.equal(f.calls.filter(x => x.sql.startsWith("INSERT INTO rp_erp_registro")).length, 1);
  assert.ok(!f.calls.some(x => /saldos_estoque|ind_registro|ind_reserva|of_movimento/.test(x.sql)));
  await atualizarProdutoDaNota(f.db, base, data, user, "127.0.0.1");
  assert.equal(f.calls.filter(x => x.sql.startsWith("INSERT INTO rp_erp_registro")).length, 1);
});
test("produto vinculado exige mesma identidade, unidade, confirmação e versão atual", async () => {
  assert.throws(() => validarAtualizacaoProduto({ ...updateBody, confirmar: false }), /Confirme/);
  assert.throws(() => validarAtualizacaoProduto({ ...updateBody, versao: 0 }), /Identificador/);
  for (const [change, regex] of [[{ versao: 3 }, /alterado por outro/], [{ codigo: "NOVO" }, /código foi alterado/], [{ unidade: "KG" }, /unidade do cadastro/]]) {
    const f = fakeProductDB();
    await assert.rejects(atualizarProdutoDaNota(f.db, base, validarAtualizacaoProduto({ ...updateBody, ...change }), user, "127.0.0.1"), regex);
    assert.ok(!f.calls.some(x => x.sql.startsWith("UPDATE rp_erp_registro")));
  }
});
const company = "11111111000191", documento = "22222222000191", fiscalKey = "35261211111111000191550010000004771000000001";
const xml = `<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${fiscalKey}"><ide><tpAmb>1</tpAmb><tpNF>1</tpNF><mod>55</mod><serie>1</serie><nNF>477</nNF><dhEmi>2026-12-13T01:00:00-03:00</dhEmi></ide><emit><CNPJ>${company}</CNPJ></emit><dest><CNPJ>${documento}</CNPJ><xNome>CLIENTE TESTE</xNome></dest><det nItem="1"><prod><cProd>KIT-01</cProd><xProd>Kit</xProd><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>10.0000000000</vUnCom><vProd>20.00</vProd></prod></det></infNFe></NFe><protNFe><infProt><tpAmb>1</tpAmb><chNFe>${fiscalKey}</chNFe><cStat>100</cStat><nProt>135260000000001</nProt></infProt></protNFe></nfeProc>`;
const historyOptions = { sku: "KIT-01", documento, company, origem: "arquivo", id: 7 };
test("histórico exige destinatário e produto exatos, autorização e ambiente de produção", () => {
  const history = historicoProdutoXml(xml, historyOptions);
  assert.equal(history.length, 1); assert.equal(history[0].situacao, "Autorizada no XML importado"); assert.equal(history[0].quantidade, "2.0000"); assert.equal(history[0].total, "20.00");
  assert.deepEqual(historicoProdutoXml(xml, { ...historyOptions, sku: "KIT" }), []);
  assert.deepEqual(historicoProdutoXml(xml, { ...historyOptions, documento: company }), []);
  assert.deepEqual(historicoProdutoXml(xml.replaceAll("<tpAmb>1", "<tpAmb>2"), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replace('<NFe>', '<NFe/><NFe>'), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replace('<infProt>', '<infProt/><infProt>'), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replaceAll(fiscalKey, fiscalKey.slice(0, 6) + documento + fiscalKey.slice(20)), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replaceAll(fiscalKey, fiscalKey.slice(0, 20) + '65' + fiscalKey.slice(22)), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replace("<cStat>100", "<cStat>999"), historyOptions), []);
  assert.deepEqual(historicoProdutoXml(xml.replace("<nProt>135260000000001</nProt>", ""), historyOptions), []);
  assert.equal(historicoProdutoXml(xml, { ...historyOptions, cancelada: true })[0].situacao, "Cancelada");
  assert.throws(() => validarConsultaHistorico({ sku: "KIT-01", documento: "" }), /CPF ou CNPJ/);
  assert.throws(() => validarConsultaHistorico({ sku: "KIT-01", documento, cursor: '{"arquivo":-1,"producao":null}' }), /Cursor/);
});
test("rotas de atalhos mantêm autenticação, perfil e origem antes de consultar ou escrever", async () => {
  const routes = new Map(), router = { get: (path, fn) => routes.set("GET " + path, fn), post: (path, fn) => routes.set("POST " + path, fn) };
  mountFiscalItemProdutos(router, fn => fn);
  for (const method of ["GET", "POST"]) {
    const handler = routes.get(method + " /fiscal/central/item-produto");
    for (const [usuario, origin, expected] of [[null, "https://rodrinoxpro.com.br", 401], [{ ...user, perfil: "colaborador" }, "https://rodrinoxpro.com.br", 403], [{ ...user, senha_provisoria: true }, "https://rodrinoxpro.com.br", 403], ...(method === "POST" ? [[user, "https://outro.example", 403]] : [])]) {
      let status; const response = { sendStatus: n => { status = n; } };
      await handler({ usuario, method, is: () => true, get: () => origin }, response);
      assert.equal(status, expected);
    }
  }
});
