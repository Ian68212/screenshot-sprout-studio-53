import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gerarXmlPreparacao, ErroFiscalPreparacao, ratearCentavos } from "../src/nfe-preparacao-xml.js";
import { parseXml, signInvoice } from "../src/nfe-homologacao.js";
import { validarNfeXsd } from "../src/nfe-validacao-xsd.js";

const NS = "http://www.portalfiscal.inf.br/nfe";
const company = "12345678000195";
const profile = `<emit xmlns="${NS}"><CNPJ>${company}</CNPJ><xNome>Indústria &amp; Comércio de Teste</xNome><xFant>Teste</xFant><enderEmit><xLgr>Rua de Teste</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit>`;
function fixture() {
  const item = {
    codigo: "KIT-01", descricao: "Kit de teste", tipo: "Produto", unidade: "Pç", quantidade: "1", preco: "100,00", ncm: "9403.89.00", cfop: "5101", cest: "28.061.00", origem: "0", cst: "00",
    detalhes: { versao: 1, dados: { faturado: true, gtin: "SEM GTIN" }, icms: { modalidadeBase: "3", base: "100,00", aliquota: "18,0000", valor: "18,00" },
      ipi: { cst: "99", codigoEnquadramento: "999", base: "100,00", aliquota: "0", valor: "0,00" },
      pis: { cst: "01", base: "100,00", aliquota: "0,65", valor: "0,65" }, cofins: { cst: "01", base: "100,00", aliquota: "3", valor: "3,00" } }
  };
  return { preparacao: { id: "TESTE-SEM-EMISSAO", tipo: "Venda", ambiente: "producao", dados: {
    natureza: "Venda de mercadoria", serie: "1", numero: "478", emissao: "2026-12-13", horaEmissao: "10:25:30", finalidade: "1", presenca: "1", crt: "3 - Regime normal", consumidorFinal: "Não", intermediador: "Não",
    cliente: "Cliente de Teste", pessoa: "Jurídica", documento: "00000000000191", indicadorIE: "1", ie: "123456789", cep: "01001000", uf: "SP", municipio: "São Paulo", codigoMunicipio: "3550308", bairro: "Centro", endereco: "Rua Destino", numeroEndereco: "10", email: "teste@example.com",
    itens: JSON.stringify([item]), frete: "0", seguro: "0", desconto: "0", outras: "0", modalidadeFrete: "9", pagamento: "PIX", compraGov: "Não", tributosInformados: "{}", retencoesInformadas: "{}", parcelas: "[]"
  } }, emitenteXml: profile, cnpj: company, codigoNumerico: "12345678", ambiente: "1" };
}
const items = input => JSON.parse(input.preparacao.dados.itens);
function editItems(input, change) { const list = items(input); change(list); input.preparacao.dados.itens = JSON.stringify(list); return input; }
const elements = (xml, tag) => [...parseXml(xml).getElementsByTagNameNS(NS, tag)];
const vals = (xml, tag) => elements(xml, tag).map(n => n.textContent);
const val = (xml, tag) => vals(xml, tag)[0];
function pending(input, field, item) {
  assert.throws(() => gerarXmlPreparacao(input), error => {
    assert(error instanceof ErroFiscalPreparacao); assert.equal(error.status, 422); assert.equal(error.codigo, "PREPARACAO_INVALIDA");
    assert(error.pendencias.some(p => p.campo === field && (item === undefined || p.item === item)), JSON.stringify(error.pendencias)); return true;
  });
}
function addRtc(item) {
  item.detalhes.ibs = { cst: "000", classificacao: "000001", base: "82,00", aliquotaUF: "0,1000", aliquotaMunicipal: "0", valorUF: "0,08", valorMunicipal: "0,00" };
  item.detalhes.cbs = { cst: "000", classificacao: "000001", base: "82,00", aliquota: "0,9000", valor: "0,74" };
}

test("geração pura conserva chave, horário, códigos e valores sem mutar a preparação", () => {
  const input = fixture(), before = structuredClone(input), a = gerarXmlPreparacao(input), b = gerarXmlPreparacao(input);
  assert.deepEqual(input, before); assert.equal(a.xml, b.xml); assert.equal(a.hash, b.hash); assert.match(a.chave, /^3526121234567800019555001000000478112345678\d$/);
  assert.equal(a.valor, "100.00"); assert.equal(val(a.xml, "CST"), "00"); assert.equal(val(a.xml, "orig"), "0"); assert.equal(val(a.xml, "dhEmi"), "2026-12-13T10:25:30-03:00");
  assert.equal(val(a.xml, "vICMS"), "18.00"); assert.equal(val(a.xml, "vPIS"), "0.65"); assert.equal(val(a.xml, "vCOFINS"), "3.00"); assert.equal(val(a.xml, "vUnCom"), "100.0000000000");
  assert.equal(elements(a.xml, "Signature").length, 0); assert.equal(a.resumo.quantidadeItens, 1); assert.equal(a.totais.vNF, "100.00");
});

test("hora ausente usa somente timestamp explícito e estável convertido para São Paulo", () => {
  const input = fixture(); input.preparacao.dados.horaEmissao = ""; pending(input, "horaEmissao");
  input.agora = "2026-12-13T13:45:20Z"; assert.equal(val(gerarXmlPreparacao(input).xml, "dhEmi"), "2026-12-13T10:45:20-03:00");
  input.preparacao.dados.emissao = "2026-99-13"; pending(input, "emissao");
});

test("data de saída exige hora de emissão explícita e compara os horários reais", () => {
  const missing=fixture();Object.assign(missing.preparacao.dados,{saida:"2026-12-13",horaSaida:"01:34:26",horaEmissao:""});
  missing.agora="2026-12-13T07:05:00Z";
  pending(missing,"horaEmissao");
  const earlier=fixture();Object.assign(earlier.preparacao.dados,{saida:"2026-12-13",horaSaida:"01:34:26",horaEmissao:"04:05:00"});
  pending(earlier,"horaSaida");
  const valid=fixture();Object.assign(valid.preparacao.dados,{saida:"2026-12-13",horaSaida:"04:05:00",horaEmissao:"04:05:00"});
  const xml=gerarXmlPreparacao(valid).xml;
  assert.equal(val(xml,"dhSaiEnt"),"2026-12-13T04:05:00-03:00");
  const previousDay=fixture();Object.assign(previousDay.preparacao.dados,{saida:"2026-12-12",horaSaida:"23:59:00",horaEmissao:"00:01:00"});
  pending(previousDay,"saida");
});

test("unidade tributária parcialmente preenchida identifica o campo faltante sem presumir conversão", () => {
 const input=fixture();
 editItems(input, items=>{items[0].detalhes.outros={quantidadeTributaria:"1"};});
 pending(input,"detalhes.outros.unidadeTributaria",1);
 editItems(input, items=>{items[0].detalhes.outros.unidadeTributaria="Pç";});
 pending(input,"detalhes.outros.valorUnitarioTributario",1);
 editItems(input, items=>{items[0].detalhes.outros={};});
 const xml=gerarXmlPreparacao(input).xml;
 assert.equal(val(xml,"uTrib"),"Pç");
 assert.equal(val(xml,"qTrib"),"1.0000");
 assert.equal(val(xml,"vUnTrib"),"100.0000000000");
});

test("serialização DOM escapa textos sem permitir injeção de elementos fiscais", () => {
  const input = fixture(); input.preparacao.dados.cliente = 'Cliente & <Outro>'; input.preparacao.dados.observacoes = 'Dados <total><vNF>0</vNF></total> & texto';
  editItems(input, list => { list[0].descricao = 'Kit "A" & <peça>'; });
  const result = gerarXmlPreparacao(input);
  assert.equal(val(result.xml, "xProd"), 'Kit "A" & <peça>'); assert.equal(elements(result.xml, "total").length, 1); assert.equal(result.valor, "100.00");
  assert.match(result.xml, /&lt;Outro&gt;/); assert.equal(val(result.xml, "infCpl"), input.preparacao.dados.observacoes);
});

test("decimais exatos e rateio de centavos são determinísticos e adicionados uma vez", () => {
  assert.deepEqual(ratearCentavos(5n, [1n, 1n, 1n]), [2n, 2n, 1n]); assert.deepEqual(ratearCentavos(0n, [0n, 0n]), [0n, 0n]);
  assert.throws(() => ratearCentavos(1n, [0n]), /Rateio|distribuir/);
  const input = fixture();
  editItems(input, list => {
    const a = list[0]; a.quantidade = "0,1234"; a.preco = "0,1234567890"; a.detalhes.icms = {}; a.cst = "40"; a.detalhes.ipi = {}; a.detalhes.pis = { cst: "07" }; a.detalhes.cofins = { cst: "07" };
    list.push(structuredClone(a), structuredClone(a)); list[0].detalhes.dados.frete = "0,01";
  });
  Object.assign(input.preparacao.dados, { frete: "0,05", seguro: "0,02", outras: "0,01", desconto: "0,02" });
  const result = gerarXmlPreparacao(input);
  assert.equal(result.totais.vProd, "0.06"); assert.equal(result.totais.vFrete, "0.06"); assert.equal(result.totais.vSeg, "0.02"); assert.equal(result.totais.vOutro, "0.01"); assert.equal(result.totais.vDesc, "0.02"); assert.equal(result.valor, "0.13");
  assert.deepEqual(result.resumo.rateio.map(r => r.frete), ["0.03", "0.02", "0.01"]); assert.deepEqual(vals(result.xml, "vUnCom"), ["0.1234567890", "0.1234567890", "0.1234567890"]);
});

test("taxas e bases explícitas calculam imposto faltante mas rejeitam zero incompatível", () => {
  const input = fixture(); editItems(input, list => { delete list[0].detalhes.icms.valor; });
  assert.equal(val(gerarXmlPreparacao(input).xml, "vICMS"), "18.00");
  editItems(input, list => { list[0].detalhes.icms.valor = "0,00"; }); pending(input, "detalhes.icms.valor", 1);
  editItems(input, list => { list[0].detalhes.icms = { modalidadeBase: "3", base: "0,05", aliquota: "18", valor: "0,00" }; }); pending(input, "detalhes.icms.valor", 1);
});

test("CST, CFOP, origem, alíquota e dados cadastrais não recebem presunção tributária", () => {
  for (const field of ["cst", "cfop", "origem"]) { const input = fixture(); editItems(input, list => { delete list[0][field]; }); pending(input, field, 1); }
  const noRate = fixture(); editItems(noRate, list => { delete list[0].detalhes.icms.aliquota; }); pending(noRate, "detalhes.icms.aliquota", 1);
  const missingCity = fixture(); missingCity.preparacao.dados.codigoMunicipio = ""; pending(missingCity, "codigoMunicipio");
  const wrongCpf = fixture(); wrongCpf.preparacao.dados.documento = "11111111111"; pending(wrongCpf, "documento");
  const wrongEnvironment = fixture(); wrongEnvironment.preparacao.ambiente = "homologacao"; pending(wrongEnvironment, "ambiente");
});

test("IBS/CBS compartilham códigos e base, mantendo impostos fora do total transitório2026", () => {
  const input = fixture(); editItems(input, list => addRtc(list[0]));
  const result = gerarXmlPreparacao(input); assert.equal(result.valor, "100.00"); assert.equal(result.totais.ibs.ibs, "0.08"); assert.equal(result.totais.ibs.cbs, "0.74");
  assert.deepEqual(vals(result.xml, "vBCIBSCBS"), ["82.00"]); assert.equal(elements(result.xml, "vItem").length, 0); assert.equal(elements(result.xml, "vNFTot").length, 0);
  const different = structuredClone(input); editItems(different, list => { list[0].detalhes.cbs.base = "80"; }); pending(different, "detalhes.cbs.base", 1);
  editItems(different, list => { list[0].detalhes.cbs.cst = "410"; }); pending(different, "detalhes.cbs.cst", 1);
  const otherYear = structuredClone(input); otherYear.preparacao.dados.emissao = "2027-01-02"; pending(otherYear, "emissao", 1);
});

test("cashback, imposto seletivo, ST, importação, serviço e campos fiscais novos não são descartados", () => {
  const cases = [
    [item => { addRtc(item); item.detalhes.cbs.percentualCashback = "1"; }, "detalhes.cbs.percentualCashback"],
    [item => { addRtc(item); item.detalhes.ibs.valorCashbackUF = "0,01"; }, "detalhes.ibs.valorCashbackUF"],
    [item => { item.detalhes.is = { cst: "000" }; }, "detalhes.is.cst"],
    [item => { item.cst = "10"; }, "cst"],
    [item => { item.detalhes.icms.valorST = "20"; }, "detalhes.icms.valorST"],
    [item => { item.detalhes.importacao = { situacao: "Tributado" }; }, "detalhes.importacao.situacao"],
    [item => { item.tipo = "Serviço"; }, "tipo"],
    [item => { item.detalhes.dados.faturado = false; }, "detalhes.dados.faturado"],
    [item => { item.detalhes.icms.novoBeneficio = "123"; }, "detalhes.icms.novoBeneficio"],
    [item => { item.detalhes.grupoFiscalDesconhecido = { base: "1" }; }, "detalhes.grupoFiscalDesconhecido"]
  ];
  for (const [change, field] of cases) { const input = fixture(); editItems(input, list => change(list[0])); pending(input, field, 1); }
});

test("totais informados e parcelas precisam fechar com itens e impostos", () => {
  const input = fixture(); input.preparacao.dados.tributosInformados = JSON.stringify({ "Valor ICMS": "19" }); pending(input, "tributosInformados.Valor ICMS");
  input.preparacao.dados.tributosInformados = JSON.stringify({ "Valor ICMS": "18", "Total faturado": "100" });
  input.preparacao.dados.parcelas = JSON.stringify([{ data: "2026-12-20", valor: "60", forma: "Boleto" }, { data: "2027-01-20", valor: "40", forma: "Boleto" }]);
  const result = gerarXmlPreparacao(input); assert.deepEqual(vals(result.xml, "vDup"), ["60.00", "40.00"]); assert.deepEqual(vals(result.xml, "vPag"), ["60.00", "40.00"]);
  input.preparacao.dados.parcelas = JSON.stringify([{ data: "2026-12-20", valor: "99", forma: "Boleto" }]); pending(input, "parcelas");
});

test("controles de lote não arredondam quantidade e campos tributários alternativos não mudam o total", () => {
  const input = fixture();
  editItems(input, list => { Object.assign(list[0].detalhes, { estoque: { lote: "L-01", fabricacao: "2026-12-01", validade: "2027-12-01", agregacao: "AG01" }, outros: { unidadeTributaria: "UN", quantidadeTributaria: "2", valorUnitarioTributario: "50" } }); });
  const result = gerarXmlPreparacao(input); assert.equal(val(result.xml, "qLote"), "1.000"); assert.equal(val(result.xml, "qTrib"), "2.0000"); assert.equal(result.valor, "100.00");
  editItems(input, list => { list[0].quantidade = "1.0001"; list[0].detalhes.outros = {}; }); pending(input, "detalhes.estoque.lote", 1);
});

test("retenções calculam CSLL e IR somente com bases e alíquotas explícitas", () => {
  const input = fixture(); editItems(input, list => { list[0].detalhes.retencoes = { reterCSRF: "Sim", aliquotaCSLL: "1", reterIR: "Sim", baseIRCSLL: "100", aliquotaIR: "1.5" }; });
  const result = gerarXmlPreparacao(input); assert.equal(val(result.xml, "vRetCSLL"), "1.00"); assert.equal(val(result.xml, "vIRRF"), "1.50"); assert.equal(result.valor, "100.00");
  editItems(input, list => { list[0].detalhes.retencoes.valorCSLL = "0"; }); pending(input, "detalhes.retencoes.valorCSLL", 1);
  editItems(input, list => { list[0].detalhes.retencoes = { reterCSRF: "Sim" }; }); pending(input, "detalhes.retencoes.valorCSLL", 1);
});

test("retenções opcionais zeradas não aparecem como 0.00 no XML", () => {
  const input=fixture();
  input.preparacao.dados.retencoesInformadas=JSON.stringify({
    "PIS retido":"0,00","COFINS retido":"0,00","CSLL retida":"0,00",
    "Base IRRF":"0,00","IRRF":"0,00","Base Previdência":"0,00","Previdência retida":"0,00"
  });
  const xml=gerarXmlPreparacao(input).xml;
  assert.equal(elements(xml,"retTrib").length,0);
  for(const key of ["vRetPIS","vRetCOFINS","vRetCSLL","vBCIRRF","vIRRF","vBCRetPrev","vRetPrev"])
    assert.equal(elements(xml,key).length,0,key);
  input.preparacao.dados.retencoesInformadas=JSON.stringify({
    "PIS retido":"0,00","CSLL retida":"0,00","Base IRRF":"0,00","IRRF":"0,00","COFINS retido":"0,23"
  });
  const partial=gerarXmlPreparacao(input).xml;
  assert.equal(val(partial,"vRetCOFINS"),"0.23");
  assert.equal(elements(partial,"vRetCSLL").length,0);
  assert.equal(elements(partial,"vBCIRRF").length,0);
  assert.equal(elements(partial,"vIRRF").length,0);
});

test("volumes de item ficam identificados sem alterar quantidade do transporte", () => {
  const input = fixture(); input.preparacao.dados.volumeQuantidade = "1";
  editItems(input, list => { list[0].detalhes.dados.volumes = "2"; });
  const result = gerarXmlPreparacao(input); assert.equal(val(result.xml, "qVol"), "1"); assert.match(val(result.xml, "infAdProd"), /Volumes do item: 2/);
});

test("NF-e gerada e assinada com certificado sintético atende XSD oficial nas variantes suportadas", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rp-nfe-preparacao-")); t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=fixture.local", "-keyout", "key", "-out", "cert"], { cwd: dir, stdio: "ignore" });
  const key = await readFile(path.join(dir, "key")), cert = await readFile(path.join(dir, "cert"), "utf8"), identity = { key, cert, leaf: cert }; t.after(() => key.fill(0));
  const variants = [];
  const normal = fixture(); variants.push(["ICMS00", normal]);
  const rtc = fixture(); editItems(rtc, list => addRtc(list[0])); variants.push(["IBS/CBS", rtc]);
  const reduced = fixture(); editItems(reduced, list => { list[0].cst = "20"; list[0].detalhes.icms.reducaoBase = "0"; }); variants.push(["ICMS20", reduced]);
  const other = fixture(); editItems(other, list => { list[0].cst = "90"; list[0].detalhes.icms.reducaoBase = "0"; }); variants.push(["ICMS90", other]);
  const simple = fixture(); simple.emitenteXml = profile.replace("<CRT>3</CRT>", "<CRT>1</CRT>"); simple.preparacao.dados.crt = "1 - Simples Nacional";
  editItems(simple, list => { list[0].cst = "102"; list[0].detalhes.icms = {}; list[0].detalhes.ipi = {}; list[0].detalhes.pis = { cst: "07" }; list[0].detalhes.cofins = { cst: "07" }; }); variants.push(["SN102", simple]);
  const simpleOther = fixture(); simpleOther.emitenteXml = simple.emitenteXml; simpleOther.preparacao.dados.crt = simple.preparacao.dados.crt;
  editItems(simpleOther, list => { list[0].cst = "900"; list[0].detalhes.icms.reducaoBase = "0"; }); variants.push(["SN900", simpleOther]);
  for (const cst of ["40", "41", "50", "60"]) {
    const nt = fixture(); editItems(nt, list => { list[0].cst = cst; list[0].detalhes.icms = {}; list[0].detalhes.ipi = { cst: "53", codigoEnquadramento: "999" }; list[0].detalhes.pis = { cst: "07" }; list[0].detalhes.cofins = { cst: "07" }; }); variants.push(["ICMS" + cst, nt]);
  }
  const retainedSimple = structuredClone(simple); editItems(retainedSimple, list => { list[0].cst = "500"; }); variants.push(["SN500", retainedSimple]);
  const fixedTaxes = fixture(); editItems(fixedTaxes, list => {
    list[0].quantidade = "2"; list[0].preco = "50";
    list[0].detalhes.ipi = { cst: "50", codigoEnquadramento: "999", valorFixoUnitario: "1.25", valor: "2.50" };
    list[0].detalhes.pis = { cst: "03", valorFixo: "0.5", valor: "1" };
    list[0].detalhes.cofins = { cst: "99", valorFixo: "1", valor: "2" };
  }); variants.push(["tributos por quantidade", fixedTaxes]);
  const retZero=fixture(); retZero.preparacao.dados.retencoesInformadas=JSON.stringify({ "CSLL retida":"0,00","Base IRRF":"0,00","IRRF":"0,00" }); variants.push(["retenções zeradas",retZero]);
  const retMixed=fixture(); retMixed.preparacao.dados.retencoesInformadas=JSON.stringify({ "PIS retido":"0,00","CSLL retida":"0,00","Base IRRF":"0,00","IRRF":"0,00","COFINS retido":"0,23" }); variants.push(["retenções mistas",retMixed]);
  const rich = fixture(); Object.assign(rich.preparacao.dados, { presenca: "2", intermediador: "Sim", cnpjIntermediador: company, idIntermediador: "teste", autorizadosXml: "00000000000191", parcelas: JSON.stringify([{ data: "2026-12-20", valor: "100", forma: "Boleto" }]), modalidadeFrete: "0", nomeTransportadora: "Transportadora de Teste", documentoTransportadora: company, ieTransportadora: "ISENTO", ufTransportadora: "SP", municipioTransportadora: "São Paulo", enderecoTransportadora: "Rua Teste", placa: "ABC1D23", ufVeiculo: "SP", volumeQuantidade: "1", pesoBruto: "2,100", pesoLiquido: "2", especie: "Caixa", observacoes: "Observação & complemento", obsFisco: "Informação fiscal de teste", retencoesInformadas: JSON.stringify({ "PIS retido": "0.10", "COFINS retido": "0.20" }) });
  editItems(rich, list => { list[0].detalhes.estoque = { escalaRelevante: "S", lote: "L-1", fabricacao: "2026-12-01", validade: "2027-12-01" }; list[0].detalhes.dados.codigoBarras = "INTERNO123"; list[0].detalhes.icms.fcpAliquota = "2"; list[0].detalhes.icms.fcpValor = "2"; list[0].detalhes.retencoes = { reterCSRF: "Sim", valorCSLL: "0.30", reterIR: "Sim", baseIRCSLL: "100", aliquotaIR: "1", valorIR: "1" }; }); variants.push(["completo", rich]);
  for (const [name, input] of variants) await t.test(name, async () => {
    const xml = gerarXmlPreparacao(input).xml, signed = signInvoice({ xml }, identity);
    assert.equal((await validarNfeXsd(signed)).valido, true);
  });
});
