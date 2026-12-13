import test from "node:test";
import assert from "node:assert/strict";
import { naturezaPadrao, regraNaturezaPadrao, validarNaturezaFiscal, escolherRegraNatureza, ErroNaturezaFiscal } from "../src/fiscal-naturezas-model.js";
import { aplicarNatureza } from "../src/fiscal-naturezas-aplicacao.js";
import { gerarXmlPreparacao } from "../src/nfe-preparacao-xml.js";
import { parseXml } from "../src/nfe-homologacao.js";

const NS = "http://www.portalfiscal.inf.br/nfe", company = "12345678000195";
const issuer = `<emit xmlns="${NS}"><CNPJ>${company}</CNPJ><xNome>Indústria de Teste</xNome><enderEmit><xLgr>Rua Teste</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit>`;
function rule(id, changes = {}) { return { ...regraNaturezaPadrao(id), situacao: "01", aliquota: "1", base: "100", composicaoBase: "produto-ajustes", ...changes }; }
function fixture() {
  const config = naturezaPadrao(); Object.assign(config, { descricao: "Venda de produção", crt: "3", presenca: "1" });
  config.regras.icms = [rule("icms-sp", { destinos: ["SP"], cfop: "5101", situacao: "00", aliquota: "18", modalidadeBase: "3" })];
  config.regras.pis = [rule("pis", { aliquota: "0.65", composicaoBase: "produto-ajustes-menos-icms" })];
  config.regras.cofins = [rule("cofins", { aliquota: "3", composicaoBase: "produto-ajustes-menos-icms" })];
  const dados = { natureza: "Rascunho", serie: "1", numero: "478", emissao: "2026-12-13", horaEmissao: "10:25:30", finalidade: "1", presenca: "9", crt: "3 - Regime normal", consumidorFinal: "Não", intermediador: "Não",
    cliente: "Cliente de Teste", pessoa: "Jurídica", documento: "00000000000191", indicadorIE: "1", ie: "123456789", cep: "01001000", uf: "SP", municipio: "São Paulo", codigoMunicipio: "3550308", bairro: "Centro", endereco: "Rua Destino", numeroEndereco: "10",
    itens: JSON.stringify([{ codigo: "KIT", descricao: "Kit industrial", tipo: "Produto", unidade: "UN", quantidade: "1", preco: "100.00", ncm: "94038900", origem: "0", detalhes: { versao: 1, dados: { faturado: true, gtin: "SEM GTIN" } } }]),
    frete: "10.00", seguro: "2.00", outras: "3.00", desconto: "5.00", modalidadeFrete: "0", pagamento: "PIX", compraGov: "Não", tributosInformados: "{}", retencoesInformadas: "{}", parcelas: "[]" };
  return { natureza: { id: 1, versao: 1, dados: config }, tipo: "Venda", dados };
}
const pending = (fn, field) => assert.throws(fn, error => error instanceof ErroNaturezaFiscal && error.pendencias.some(p => p.campo === field), field);
const value = (xml, tag) => parseXml(xml).getElementsByTagNameNS(NS, tag)[0]?.textContent;

test("cadastro não cria regras nem alíquotas por conta própria e valida limites", () => {
  const d = naturezaPadrao(); d.descricao = "Remessa";
  const normalized = validarNaturezaFiscal(d); assert.deepEqual(normalized.regras, { icms: [], ipi: [], pis: [], cofins: [], iss: [], is: [], cbs: [], ibs: [] });
  pending(() => validarNaturezaFiscal({ ...d, faturada: "true" }), "faturada");
  pending(() => validarNaturezaFiscal({ ...d, descricao: "X".repeat(61) }), "descrição da natureza");
  pending(() => validarNaturezaFiscal({ ...d, serie: "890" }), "serie");
  pending(() => validarNaturezaFiscal({ ...d, campoNaoReconhecido: 1 }), "natureza");
  d.regras.icms = [rule("r", { situacao: "00", cfop: "1101" })]; pending(() => validarNaturezaFiscal(d), "regras.icms.1.cfop");
  d.regras.icms = [rule("r", { situacao: "00", cfop: "5101", aliquota: "100.0001" })]; pending(() => validarNaturezaFiscal(d), "regras.icms.1.aliquota");
});

test("destino/produto específico prevalece, mas cruzamento ambíguo não é escolhido", () => {
  const d = naturezaPadrao(); d.descricao = "Venda";
  d.regras.pis = [rule("geral"), rule("uf", { destinos: ["SP", "MG"] }), rule("produto", { destinos: ["SP"], produtos: ["KIT"] })];
  const normalized = validarNaturezaFiscal(d);
  assert.equal(escolherRegraNatureza(normalized.regras.pis, "SP", "KIT").id, "produto");
  assert.equal(escolherRegraNatureza(normalized.regras.pis, "MG", "OUTRO").id, "uf");
  assert.equal(escolherRegraNatureza(normalized.regras.pis, "RJ", "KIT").id, "geral");
  d.regras.pis = [rule("uf", { destinos: ["SP"] }), rule("produto", { produtos: ["KIT"] })];
  pending(() => validarNaturezaFiscal(d), "regras.pis");
  pending(() => escolherRegraNatureza(d.regras.pis, "SP", "KIT", "pis"), "regras.pis");
  d.regras.pis = [rule("a", { destinos: ["*", "SP"] })]; pending(() => validarNaturezaFiscal(d), "regras.pis.1.destinos");
});

test("percentual da base exige fórmula explícita e não se reaplica a base manual", () => {
  const input = fixture(), r = input.natureza.dados.regras.icms[0]; r.composicaoBase = "manual"; r.base = "50";
  pending(() => aplicarNatureza(input), "regras.icms.1.base");
  r.base = "100";
  pending(() => aplicarNatureza(input), "base de ICMS em reais");
  const items = JSON.parse(input.dados.itens); items[0].detalhes.icms = { base: "50.00" }; input.dados.itens = JSON.stringify(items);
  const once = aplicarNatureza(input), twice = aplicarNatureza({ ...input, dados: once.dados });
  assert.equal(JSON.parse(once.dados.itens)[0].detalhes.icms.valor, "9.00"); assert.deepEqual(twice, once);
});

test("cálculo decimal, rateio, abatimento ICMS e XML usam a revisão da natureza", () => {
  const input = fixture(), before = structuredClone(input); input.natureza.dados.informacoesComplementares = "NF [NUMERO_NF], [NOME_DESTINATARIO], [NATUREZA_OPERACAO]";
  const result = aplicarNatureza(input), item = JSON.parse(result.dados.itens)[0];
  assert.equal(item.cfop, "5101"); assert.equal(item.cst, "00"); assert.equal(item.detalhes.icms.base, "110.00"); assert.equal(item.detalhes.icms.valor, "19.80");
  assert.equal(item.detalhes.pis.base, "90.20"); assert.equal(item.detalhes.pis.valor, "0.59"); assert.equal(item.detalhes.cofins.valor, "2.71");
  assert.equal(result.dados.obsNatureza, "NF 478, Cliente de Teste, Venda de produção");
  assert.deepEqual(input.dados, before.dados); assert.equal(result.dados.naturezaId, "1"); assert.equal(result.snapshot.versao, 1);
  const emitted = gerarXmlPreparacao({ preparacao: { tipo: input.tipo, ambiente: "producao", dados: result.dados }, emitenteXml: issuer, cnpj: company, codigoNumerico: "12345678" });
  assert.equal(value(emitted.xml, "natOp"), "Venda de produção"); assert.equal(value(emitted.xml, "vICMS"), "19.80"); assert.equal(value(emitted.xml, "vPIS"), "0.59"); assert.equal(emitted.valor, "110.00");
  assert.deepEqual(aplicarNatureza({ ...input, dados: result.dados }), result);
});

test("mudança de quantidade refaz valores e totais sem manter cálculo antigo", () => {
  const input = fixture(), first = aplicarNatureza(input); const items = JSON.parse(first.dados.itens); items[0].quantidade = "2";
  const next = aplicarNatureza({ ...input, dados: { ...first.dados, itens: JSON.stringify(items) } });
  assert.equal(JSON.parse(next.dados.itens)[0].detalhes.icms.base, "210.00");
  assert.equal(JSON.parse(next.dados.tributosInformados)["Valor ICMS"], "37.80");
});

test("não apaga FCP/ST ou imposto manual ao aplicar uma regra simples", () => {
  const input = fixture(), items = JSON.parse(input.dados.itens); items[0].detalhes.icms = { baseST: "100.00", valorST: "18.00", fcpAliquota: "2.0000" }; input.dados.itens = JSON.stringify(items);
  const result = aplicarNatureza(input), item = JSON.parse(result.dados.itens)[0];
  assert.equal(item.detalhes.icms.baseST, "100.00"); assert.equal(item.detalhes.icms.valorST, "18.00"); assert.equal(item.detalhes.icms.fcpAliquota, "2.0000");
  assert.throws(() => gerarXmlPreparacao({ preparacao: { tipo: "Venda", ambiente: "producao", dados: result.dados }, emitenteXml: issuer, cnpj: company, codigoNumerico: "12345678" }), /substituição tributária/);
});

test("IPI inclui ou exclui frete conforme opção e não inclui duas vezes", () => {
  const input = fixture(); input.natureza.dados.regras.ipi = [rule("ipi", { situacao: "99", codigoEnquadramento: "999", aliquota: "10", composicaoBase: "produto-frete" })];
  let item = JSON.parse(aplicarNatureza(input).dados.itens)[0]; assert.equal(item.detalhes.ipi.base, "100.00"); assert.equal(item.detalhes.ipi.valor, "10.00");
  input.natureza.dados.ipiIncluirFrete = true; item = JSON.parse(aplicarNatureza(input).dados.itens)[0]; assert.equal(item.detalhes.ipi.base, "110.00"); assert.equal(item.detalhes.ipi.valor, "11.00");
});

test("CBS/IBS configurados geram valores distintos e grupos coerentes no XML", () => {
  const input = fixture();
  input.natureza.dados.regras.cbs = [rule("cbs", { situacao: "000", classificacao: "000001", aliquota: "0.9", composicaoBase: "produto-ajustes-menos-icms" })];
  input.natureza.dados.regras.ibs = [rule("ibs", { situacao: "000", classificacao: "000001", aliquota: "0.1", aliquotaMunicipal: "0", composicaoBase: "produto-ajustes-menos-icms" })];
  const result = aplicarNatureza(input), item = JSON.parse(result.dados.itens)[0];
  assert.equal(item.detalhes.cbs.valor, "0.81"); assert.equal(item.detalhes.ibs.valorUF, "0.09"); assert.equal(item.detalhes.ibs.valorMunicipal, "0.00");
  const emitted = gerarXmlPreparacao({ preparacao: { tipo: "Venda", ambiente: "producao", dados: result.dados }, emitenteXml: issuer, cnpj: company, codigoNumerico: "12345678" });
  assert.equal(value(emitted.xml, "vCBS"), "0.81"); assert.equal(value(emitted.xml, "vIBS"), "0.09");
});

test("regras não suportadas ficam cadastráveis mas não são omitidas ao emitir", () => {
  const input = fixture(); input.natureza.dados.regras.is = [rule("is", { situacao: "000", classificacao: "000001" })];
  assert(validarNaturezaFiscal(input.natureza.dados)); pending(() => aplicarNatureza(input), "regras.is");
  input.natureza.dados.regras.is = []; input.natureza.dados.retencoes = { csrf: true, aliquotaCSRF: "4.65", ir: false, aliquotaIR: "0" };
  pending(() => aplicarNatureza(input), "retencoes.csrf");
  input.natureza.dados.retencoes.csrf = false; input.natureza.dados.retencoes.aliquotaCSRF = "0"; input.dados.uf = "MG";
  pending(() => aplicarNatureza(input), "regras.icms");
});

test("variáveis desconhecidas e edição de sentido não passam como escolha válida", () => {
  const input = fixture(); input.natureza.dados.informacoesFisco = "[SEGREDO]"; pending(() => aplicarNatureza(input), "informações do fisco");
  input.natureza.dados.informacoesFisco = ""; input.tipo = "Devolução"; pending(() => aplicarNatureza(input), "devolucao");
});

test("texto fiscal manual é preservado e camada da natureza é idempotente", () => {
  const input = fixture(); input.dados.obsFisco = "Observação fiscal específica desta nota.";
  input.natureza.dados.informacoesFisco = "Regra da natureza [NATUREZA_OPERACAO].";
  const first = aplicarNatureza(input), second = aplicarNatureza({ ...input, dados: first.dados });
  assert.equal(first.dados.obsFisco, input.dados.obsFisco); assert.equal(first.dados.obsFiscoNatureza, "Regra da natureza Venda de produção.");
  assert.deepEqual(second, first);
  input.natureza.dados.informacoesFisco = ""; const third = aplicarNatureza({ ...input, dados: second.dados });
  assert.equal(third.dados.obsFisco, input.dados.obsFisco); assert.equal(third.dados.obsFiscoNatureza, "");
});

test("desativar IR na natureza não mantém retenção antiga silenciosamente", () => {
  const input = fixture(); const items = JSON.parse(input.dados.itens); items[0].detalhes.retencoes = { reterIR: "Sim", baseIRCSLL: "100", aliquotaIR: "1.5", valorIR: "1.50" }; input.dados.itens = JSON.stringify(items);
  pending(() => aplicarNatureza(input), "retencoes.ir");
  input.natureza.dados.retencoes.ir = true; input.natureza.dados.retencoes.aliquotaIR = "1.5"; const first = aplicarNatureza(input);
  assert.equal(JSON.parse(first.dados.retencoesInformadas).IRRF, "1.50");
  input.natureza.dados.retencoes.ir = false; input.natureza.dados.retencoes.aliquotaIR = "0";
  pending(() => aplicarNatureza({ ...input, dados: first.dados }), "retencoes.ir");
});
