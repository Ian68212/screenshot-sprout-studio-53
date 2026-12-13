import test from "node:test";
import assert from "node:assert/strict";
import { criarServicoConsultasFiscais, lerProtocoloConsulta, filtrosConsultaFiscal, correspondeConsultaFiscal, mountConsultasFiscais } from "../src/fiscal-consultas.js";

const company = "12345678000195", ns = "http://www.portalfiscal.inf.br/nfe";
function key(number = 477, model = "55", cnpj = company) {
  const stem = "352612" + cnpj + model + "001" + String(number).padStart(9, "0") + "1" + "12345678";
  let sum = 0, weight = 2;
  for (let i = 42; i >= 0; i--) { sum += Number(stem[i]) * weight; weight = weight === 9 ? 2 : weight + 1; }
  const result = 11 - sum % 11;
  return stem + (result >= 10 ? 0 : result);
}
function cce({ number = 477, ambiente = "1", seq = 1, cnpj = company, model = "55", protocolo = "135260000000001", correcao = "Corrigir a descrição complementar do transporte.", code = "135", date = "2026-12-13T02:48:00-03:00" } = {}) {
  const k = key(number, model, cnpj);
  const request = `<evento xmlns="${ns}" versao="1.00"><infEvento Id="ID110110${k}${String(seq).padStart(2, "0")}"><cOrgao>35</cOrgao><tpAmb>${ambiente}</tpAmb><CNPJ>${cnpj}</CNPJ><chNFe>${k}</chNFe><dhEvento>2026-12-13T02:47:00-03:00</dhEvento><tpEvento>110110</tpEvento><nSeqEvento>${seq}</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Carta de Correcao</descEvento><xCorrecao>${correcao}</xCorrecao><xCondUso>Condições legais do evento.</xCondUso></detEvento></infEvento></evento>`;
  const response = `<retEvento xmlns="${ns}" versao="1.00"><infEvento><tpAmb>${ambiente}</tpAmb><cOrgao>35</cOrgao><cStat>${code}</cStat><xMotivo>Evento registrado e vinculado a NF-e</xMotivo><chNFe>${k}</chNFe><tpEvento>110110</tpEvento><nSeqEvento>${seq}</nSeqEvento><dhRegEvento>${date}</dhRegEvento><nProt>${protocolo}</nProt></infEvento></retEvento>`;
  return { xml: `<procEventoNFe xmlns="${ns}" versao="1.00">${request}${response}</procEventoNFe>`, request, response, key: k, protocolo };
}
function inut({ ambiente = "1", cnpj = company, modelo = "55", inicio = "475", fim = "476", protocolo = "135260000000001", code = "102" } = {}) {
  const common = `<tpAmb>${ambiente}</tpAmb><cUF>35</cUF><ano>26</ano><CNPJ>${cnpj}</CNPJ><mod>${modelo}</mod><serie>1</serie><nNFIni>${inicio}</nNFIni><nNFFin>${fim}</nNFFin>`;
  const request = `<inutNFe xmlns="${ns}" versao="4.00"><infInut Id="ID3526${cnpj}${modelo}001${inicio.padStart(9, "0")}${fim.padStart(9, "0")}">${common}<xServ>INUTILIZAR</xServ><xJust>Falha operacional de emissão anterior.</xJust></infInut></inutNFe>`;
  const response = `<retInutNFe xmlns="${ns}" versao="4.00"><infInut>${common}<cStat>${code}</cStat><xMotivo>Inutilização de número homologado</xMotivo><dhRecbto>2026-12-13T02:48:00-03:00</dhRecbto><nProt>${protocolo}</nProt></infInut></retInutNFe>`;
  return { xml: `<procInutNFe xmlns="${ns}" versao="4.00">${request}${response}</procInutNFe>`, response };
}
const notFiscalXml = `<nfeProc xmlns="${ns}" versao="4.00"><NFe/></nfeProc>`;
const noTable = () => Object.assign(new Error("Table missing"), { code: "ER_NO_SUCH_TABLE" });

test("CC-e preserves original timestamp, event identity, text, and 15/17 digit protocol", () => {
  for (const protocolo of ["135260000000001", "13526000000000123"]) {
    const record = lerProtocoloConsulta(cce({ protocolo }).xml, "correcoes", company);
    assert.equal(record.numero, "477"); assert.equal(record.serie, "1");
    assert.equal(record.sequencia, 1); assert.equal(record.protocolo, protocolo);
    assert.equal(record.data, "2026-12-13T02:48:00-03:00"); assert.equal(record.estado, "protocolo_arquivado");
    assert.match(record.correcao, /transporte/); assert.match(record.identidade, /^cce:1:/);
    assert.equal(record.codigo, "135");
  }
});

test("CC-e rejects unsupported, malformed, duplicate and inconsistent XML without inferring authorization", () => {
  const source = cce().xml;
  const invalid = [
    source.replace("<procEventoNFe", '<!DOCTYPE doc [<!ENTITY remote SYSTEM "file:///etc/passwd">]><procEventoNFe'),
    source.replace("<xCorrecao>", "<xCorrecao><b>"),
    source.replace("<nProt>", "<nProt>99</nProt><nProt>"),
    source.replace("<retEvento xmlns=", "<retEvento xmlns=\"urn:evil\" other="),
    source.replace("<chNFe>", "<chNFe>123</chNFe><chNFe>"),
    source.replace("<dhRegEvento>2026-12-13", "<dhRegEvento>2026-02-31"),
    source.replace("<dhRegEvento>2026-12-13", "<dhRegEvento>2026-12-12"),
    source.replace("<nProt>135260000000001</nProt>", "<nProt>1234</nProt>"),
    source.replace(/(<retEvento[\s\S]*?<tpAmb>)1/, "$12"),
    source.replace(/(<retEvento[\s\S]*?<nSeqEvento>)1/, "$12"),
    source.replace(/(<retEvento[\s\S]*?<nSeqEvento>)1/, "$11e0"),
    source.replace(/(<retEvento[\s\S]*?<tpEvento>)110110/, "$1110111"),
    source.replace('Id="ID110110', 'Id="ID110111'),
    source.replace(/(Id="ID110110\d{43})\d/, "$10"),
    cce({ code: "136" }).xml,
    cce({ code: "128" }).xml,
    cce({ code: "155" }).xml,
    cce({ seq: 21 }).xml,
    cce({ model: "65" }).xml,
    cce({ cnpj: "98765432000198" }).xml,
    cce({ correcao: "Curto" }).xml,
    cce().request,
    cce().response,
    notFiscalXml,
  ];
  for (const xml of invalid) assert.throws(() => lerProtocoloConsulta(xml, "correcoes", company));
  assert.throws(() => lerProtocoloConsulta(source, "qualquer", company));
});

test("inutilization accepts a coherent processed request and a standalone original successful return", () => {
  const source = inut();
  const full = lerProtocoloConsulta(source.xml, "inutilizacoes", company);
  const returned = lerProtocoloConsulta(source.response, "inutilizacoes", company);
  assert.equal(full.ano, "2026"); assert.equal(full.serie, "1");
  assert.equal(full.inicio, "475"); assert.equal(full.fim, "476"); assert.equal(full.codigo, "102");
  assert.match(full.justificativa, /Falha operacional/);
  assert.equal(returned.justificativa, ""); assert.equal(returned.identidade, full.identidade);
  assert.equal(lerProtocoloConsulta(inut({ protocolo: "13526000000000123" }).xml, "inutilizacoes", company).protocolo.length, 17);
});

test("inutilization validates response identity, numeric interval, company, year and protocol", () => {
  const source = inut().xml;
  for (const xml of [
    inut({ code: "563" }).xml,
    inut({ code: "998" }).xml,
    inut({ cnpj: "98765432000198" }).xml,
    inut({ inicio: "477", fim: "476" }).xml,
    inut({ inicio: "1", fim: "10001" }).xml,
    source.replace(/(<retInutNFe[\s\S]*?<nNFFin>)476/, "$1477"),
    source.replace(/(<retInutNFe[\s\S]*?<serie>)1/, "$12"),
    source.replace(/(<retInutNFe[\s\S]*?<tpAmb>)1/, "$12"),
    source.replace("<nProt>", "<nProt>1</nProt><nProt>"),
    source.replace(/<ano>26<\/ano>/g, "<ano>27</ano>"),
    source.replace('Id="ID35', 'Id="ID33'),
  ]) assert.throws(() => lerProtocoloConsulta(xml, "inutilizacoes", company));
});

test("filters use the original fiscal date and accent-insensitive search", () => {
  const record = lerProtocoloConsulta(cce().xml, "correcoes", company);
  assert.ok(correspondeConsultaFiscal(record, filtrosConsultaFiscal({ busca: "DESCRICAO", dataInicial: "2026-12-13", dataFinal: "2026-12-13" })));
  assert.ok(!correspondeConsultaFiscal(record, filtrosConsultaFiscal({ dataFinal: "2026-12-12" })));
  assert.ok(!correspondeConsultaFiscal(record, filtrosConsultaFiscal({ ambiente: "2" })));
  assert.ok(!correspondeConsultaFiscal({ ...record, data: "", dataCivil: "" }, filtrosConsultaFiscal({ dataFinal: "2026-12-13" })));
  for (const filters of [{ ambiente: "3" }, { busca: ["x"] }, { busca: "a\u0000" }, { dataInicial: "2026-02-31" }, { dataInicial: "2026-12-13", dataFinal: "2026-12-12" }, { limite: 51 }, { limite: ["2"] }]) assert.throws(() => filtrosConsultaFiscal(filters));
});

function sourceQuery({ portal = [], arquivo = [], importado = [], missing = [] } = {}) {
  return async (sql, args = []) => {
    let origin;
    if (sql.includes("FROM rp_fiscal_evento_nfe")) origin = "portal";
    else if (sql.includes("FROM rp_fiscal_consulta_xml")) origin = "importado";
    else if (sql.includes("FROM rp_hist_documento")) origin = "arquivo";
    else throw Error("Unexpected SQL: " + sql);
    if (missing.includes(origin)) throw noTable();
    const rows = { portal, arquivo, importado }[origin];
    if (!sql.includes(" LIMIT ")) return rows.filter(r => String(r.id) === String(args[0]));
    const hasCursor = /(?:d\.)?id<\?/.test(sql);
    const after = hasCursor ? args.at(-1) : null;
    return [...rows].filter(r => !after || BigInt(r.id) < BigInt(after))
      .sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1).slice(0, Number(sql.match(/LIMIT (\d+)/)[1]));
  };
}

test("history scanning remains resumable after pages with no matching XML", async () => {
  const arquivo = Array.from({ length: 201 }, (_, i) => ({ id: String(i + 1), nome: `${i + 1}.xml`, arquivo: Buffer.from(i === 0 ? cce().xml : notFiscalXml) }));
  const service = criarServicoConsultasFiscais({ query: sourceQuery({ arquivo, missing: ["portal", "importado"] }), company: async () => company });
  const first = await service.listar("correcoes", { busca: "477" });
  assert.deepEqual(first.registros, []); assert.equal(first.examinados, 150); assert.ok(first.proximo); assert.equal(first.mais, true);
  const second = await service.listar("correcoes", { busca: "477", cursor: first.proximo });
  assert.equal(second.registros.length, 1); assert.equal(second.registros[0].numero, "477"); assert.equal(second.proximo, null);
  assert.equal(second.registros[0].confirmacao, "Protocolo no arquivo histórico"); assert.equal(second.consultaSefaz, false);
  await assert.rejects(service.listar("correcoes", { ambiente: "2", busca: "477", cursor: first.proximo }), /filtros/);
  await assert.rejects(service.listar("correcoes", { cursor: "bad-cursor" }), /Cursor/);
});

test("pagination never skips unconsumed candidates when the requested match limit is reached", async () => {
  const arquivo = Array.from({ length: 7 }, (_, i) => ({ id: String(i + 1), nome: `${i + 1}.xml`, arquivo: cce({ number: 477 + i }).xml }));
  const service = criarServicoConsultasFiscais({ query: sourceQuery({ arquivo }), company: async () => company });
  const all = []; let cursor;
  do {
    const page = await service.listar("correcoes", { limite: 2, ...(cursor ? { cursor } : {}) });
    all.push(...page.registros.map(r => r.numero)); cursor = page.proximo;
  } while (cursor);
  assert.equal(all.length, 7); assert.equal(new Set(all).size, 7);
});

test("duplicate XMLs from different sources are collapsed within a page by fiscal identity", async () => {
  const xml = cce().xml;
  const query = sourceQuery({ importado: [{ id: "9", nome: "import.xml", xml }], arquivo: [{ id: "4", nome: "archive.xml", arquivo: xml }] });
  const service = criarServicoConsultasFiscais({ query, company: async () => company });
  const page = await service.listar("correcoes");
  assert.equal(page.registros.length, 1); assert.equal(page.registros[0].origem, "importado");
});

test("only a consistent saved response can display a locally registered CC-e", async () => {
  const doc = cce();
  const row = { id: "1", chave: doc.key, ambiente: "1", tipo: "110110", sequencia: 1, justificativa: "Texto legado", xml: doc.request, assinada: doc.request,
    retorno: `<retEnvEvento xmlns="${ns}" versao="1.00"><tpAmb>1</tpAmb><cStat>128</cStat>${doc.response}</retEnvEvento>`, estado: "registrado", codigo: "135", protocolo: doc.protocolo, criado_em: new Date("2026-12-13T05:48:00Z") };
  const service = criarServicoConsultasFiscais({ query: sourceQuery({ portal: [row] }), company: async () => company });
  const page = await service.listar("correcoes");
  assert.equal(page.registros[0].estado, "registrado"); assert.equal(page.registros[0].correcao, lerProtocoloConsulta(doc.xml, "correcoes", company).correcao);
  const downloaded = await service.obter("correcoes", "portal", "1");
  assert.equal(lerProtocoloConsulta(downloaded.xml, "correcoes", company).protocolo, doc.protocolo);
  row.retorno = row.retorno.replace("<cStat>135</cStat>", "<cStat>136</cStat>");
  const invalid = await service.listar("correcoes");
  assert.equal(invalid.registros[0].estado, "inconsistente"); assert.equal(invalid.registros[0].protocolo, null);
});

test("missing legacy tables are empty sources; database errors remain errors", async () => {
  const empty = criarServicoConsultasFiscais({ query: async () => { throw noTable(); }, company: async () => company });
  assert.equal((await empty.listar("correcoes")).proximo, null);
  const denied = criarServicoConsultasFiscais({ query: async () => { throw Object.assign(new Error("DB unavailable"), { code: "ER_ACCESS_DENIED_ERROR" }); }, company: async () => company });
  await assert.rejects(denied.listar("correcoes"), /DB unavailable/);
});

test("XML download revalidates emitent ownership and denies unrelated historical XML", async () => {
  const service = criarServicoConsultasFiscais({ query: sourceQuery({ arquivo: [{ id: "1", nome: "wrong.xml", arquivo: cce({ cnpj: "98765432000198" }).xml }] }), company: async () => company });
  await assert.rejects(service.obter("correcoes", "arquivo", "1"), { status: 404 });
  await assert.rejects(service.obter("correcoes", "arquivo", "1 OR 1=1"), { status: 422 });
});

test("manual imports are audited and idempotent without overwriting a conflicting protocol document", async () => {
  const rows = [], audited = [];
  const run = async (sql, args) => {
    if (sql.startsWith("INSERT INTO rp_fiscal_consulta_xml")) {
      if (rows.some(r => r.identidade === args[3])) throw Object.assign(new Error("Duplicate"), { code: "ER_DUP_ENTRY" });
      rows.push({ id: String(rows.length + 1), identidade: args[3], hash: args[5], resumo: args[7], nome: args[6] });
      return { insertId: rows.length };
    }
    if (sql.includes("FOR UPDATE")) return rows.filter(r => r.identidade === args[3]);
    throw Error("Unexpected mutation SQL");
  };
  const service = criarServicoConsultasFiscais({ query: async sql => { assert.match(sql, /^CREATE TABLE/); return []; }, transact: fn => fn(run), audit: async (...args) => { audited.push(args); }, company: async () => company });
  const input = { tipo: "correcoes", nome: "CCe.xml", xml: cce().xml };
  const first = await service.importar(input, 10, "127.0.0.1");
  assert.equal(first.repetido, false); assert.equal(first.registro.confirmacao, "Protocolo no XML importado"); assert.equal(first.consultaSefaz, false);
  assert.equal((await service.importar(input, 10, "127.0.0.1")).repetido, true);
  assert.equal((await service.importar({ ...input, xml: input.xml.replace("><evento", ">\n<evento") }, 10, "127.0.0.1")).repetido, true);
  assert.equal(rows.length, 1); assert.equal(audited.length, 3);
  await assert.rejects(service.importar({ ...input, xml: cce({ correcao: "Correção conflitante para a mesma sequência." }).xml }, 10, "127.0.0.1"), { status: 409 });
  assert.equal(rows.length, 1);
  await assert.rejects(service.importar({ ...input, xml: cce({ cnpj: "98765432000198" }).xml }, 10, "127.0.0.1"), { status: 422 });
  await assert.rejects(service.importar({ ...input, xml: input.xml + " ".repeat(80000) }, 10, "127.0.0.1"), { status: 422 });
  await assert.rejects(service.importar({ ...input, numero: 9 }, 10, "127.0.0.1"), { status: 422 });
});

test("all query endpoints enforce admin, active user, and permanent credentials", async () => {
  const routes = [];
  mountConsultasFiscais({ get: (path, handler) => routes.push({ path, handler }), post: (path, handler) => routes.push({ path, handler }) }, fn => fn, {
    query: async () => { throw Error("Database must not be reached"); }, company: async () => company,
  });
  assert.equal(routes.length, 4);
  for (const { handler } of routes) {
    for (const usuario of [undefined, { ativo: false, perfil: "admin" }, { ativo: true, perfil: "colaborador" }, { ativo: true, perfil: "admin", senha_provisoria: true }]) {
      let status;
      await handler({ usuario }, { sendStatus: value => { status = value; } });
      assert.equal(status, 403);
    }
  }
});
