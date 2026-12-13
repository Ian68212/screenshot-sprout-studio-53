import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { servicoEnvioPreparacoes, codigoNumericoPreparacao, fichaFiscalEditavel } from "../src/nfe-preparacao-routes.js";
import { credencialProducao, certificadoProducaoConfigurado } from "../src/nfe-certificado-producao.js";
import { extrairEmitenteAutorizado, carregarEmitenteFiscal } from "../src/nfe-emitente-fiscal.js";

const company = "11111111000191", actor = { id: 7, ip: "127.0.0.1" };
const sha = value => createHash("sha256").update(value).digest("hex");
function fixture(number = 478) {
  let state = {
    pre: { id: 1, chave: "98bd5169-1db0-440e-a4b3-310e9ba4547a", tipo: "Venda", ambiente: "producao", versao: 2,
      dados: JSON.stringify({ numero: String(number), serie: "1", documento: "22222222000191" }),
      atualizado_em: new Date("2026-12-13T05:10:00Z") },
    reservation: { cnpj: company, numero: number, chave_fiscal: null }, production: null, link: null, audit: [],
  };
  let issuer = "<emit>cadastro atual</emit>", generated = 0, tail = Promise.resolve();
  const hist = { usadas: new Set(), series: new Map() };
  const db = async (sql, args) => {
    if (sql.startsWith("SELECT id,chave,tipo")) return [structuredClone(state.pre)];
    if (sql.startsWith("SELECT cnpj,numero,chave_fiscal")) return [structuredClone(state.reservation)];
    if (sql.startsWith("SELECT chave,hash,numero,serie")) return state.production ? [structuredClone(state.production)] : [];
    if (sql.startsWith("SELECT chave FROM rp_nfe_producao")) return state.production ? [{ chave: state.production.chave }] : [];
    if (sql.startsWith("SELECT versao,revisao,chave") || sql.startsWith("SELECT preparacao,versao")) return state.link ? [structuredClone(state.link)] : [];
    if (sql.startsWith("INSERT INTO rp_nfe_producao(")) {
      assert.equal(state.production, null, "não cria outra NF-e para a mesma reserva");
      state.production = { chave: args[0], cnpj: args[1], serie: args[2], numero: args[3], hash: args[4], xml: args[5], destinatario: args[6], valor: args[7], estado: "rascunho", assinada: null };
    } else if (sql.startsWith("INSERT INTO rp_nfe_preparacao_envio")) state.link = { preparacao: args[0], versao: args[1], revisao: args[2], chave: args[3], xml_hash: args[4] };
    else if (sql.startsWith("UPDATE rp_nfe_reserva_manual SET chave_fiscal=?")) state.reservation.chave_fiscal = args[0];
    else if (sql.startsWith("UPDATE rp_nfe_reserva_manual SET chave_fiscal=NULL")) state.reservation.chave_fiscal = null;
    else if (sql.startsWith("UPDATE rp_nfe_reserva_manual SET numero")) state.reservation.numero = args[0];
    else if (sql.startsWith("UPDATE rp_fiscal_preparacao SET dados")) { state.pre.dados = args[0]; state.pre.versao++; }
    else if (sql.startsWith("UPDATE rp_fiscal_preparacao SET versao")) state.pre.versao++;
    else if (sql.startsWith("DELETE FROM rp_nfe_preparacao_envio")) state.link = null;
    else if (sql.startsWith("DELETE FROM rp_nfe_producao")) state.production = null;
    else if (sql.startsWith("INSERT INTO rp_nfe_producao_revisao")) state.audit.push("assinada arquivada");
    else throw Error("SQL inesperado: " + sql);
    return { affectedRows: 1 };
  };
  const service = servicoEnvioPreparacoes({
    q: db, preparar: async () => {}, emitente: async () => company, historico: async () => hist,
    ultimoExterno: 477, bloquearSequencia: async () => {}, proximoManual: async () => Math.max(477, state.reservation.numero, ...hist.series.values()) + 1,
    perfil: async () => ({ xml: issuer, resumo: { nome: "Emitente", cnpj: company } }),
    auditar: async (...args) => state.audit.push(args.slice(0, 4)),
    transaction: fn => {
      const next = tail.then(async () => { const before = structuredClone(state); try { return await fn(db); } catch (error) { state = before; throw error; } });
      tail = next.catch(() => {}); return next;
    },
    gerar: ({ preparacao, emitenteXml, codigoNumerico, agora }) => {
      generated++; assert.equal(codigoNumerico.length, 8); assert.equal(new Date(agora).toISOString(), "2026-12-13T05:10:00.000Z");
      const xml = JSON.stringify({ dados: preparacao.dados, emitenteXml, codigoNumerico });
      return { xml, hash: sha(xml), chave: "35" + "0".repeat(33) + String(preparacao.dados.numero).padStart(9, "0"), numero: Number(preparacao.dados.numero), serie: 1,
        documento: preparacao.dados.documento, destinatario: "Destinatário", valor: "354.42", itens: ["Produto"] };
    },
  });
  return { service, hist, state: () => state, issuer: value => { issuer = value; }, generated: () => generated };
}

test("a conferência não grava XML, e a geração confirmada é idempotente mesmo após mudança do cadastro do emitente", async () => {
  const f = fixture(), preview = await f.service.validar(1, { versao: 2 });
  assert.equal(f.state().production, null); assert.equal(f.state().audit.length, 0);
  const body = { versao: 2, revisao: preview.revisao, confirmar: true };
  const first = await f.service.gerar(1, body, actor);
  f.issuer("<emit>cadastro posteriormente atualizado</emit>");
  const replay = await f.service.gerar(1, body, actor);
  assert.deepEqual(replay, first); assert.equal(f.generated(), 2); assert.equal(f.state().audit.length, 1);
});

test("requisições simultâneas da mesma confirmação criam uma única nota", async () => {
  const f = fixture(), p = await f.service.validar(1, { versao: 2 });
  const body = { versao: 2, revisao: p.revisao, confirmar: true };
  const [a, b] = await Promise.all([f.service.gerar(1, body, actor), f.service.gerar(1, body, actor)]);
  assert.deepEqual(a, b); assert.equal(f.state().audit.length, 1);
});

test("confirmação antiga não aceita XML substituído fora da ficha", async () => {
  const f = fixture(), preview = await f.service.validar(1, { versao: 2 });
  const body = { versao: 2, revisao: preview.revisao, confirmar: true };
  await f.service.gerar(1, body, actor);
  f.state().production.hash = sha("conteúdo alterado");
  await assert.rejects(f.service.gerar(1, body, actor), { codigo: "NOTA_JA_PREPARADA" });
});

test("exige confirmação e a versão exata, e bloqueia alterações entre conferência e geração", async () => {
  const f = fixture(), p = await f.service.validar(1, { versao: 2 });
  await assert.rejects(f.service.gerar(1, { versao: 2, revisao: p.revisao }, actor), { codigo: "CONFIRMACAO" });
  await assert.rejects(f.service.validar(1, { versao: 1 }), { codigo: "VERSAO_ALTERADA" });
  f.issuer("<emit>outro cadastro</emit>");
  await assert.rejects(f.service.gerar(1, { versao: 2, revisao: p.revisao, confirmar: true }, actor), { codigo: "REVISAO_ALTERADA" });
  assert.equal(f.state().production, null); assert.equal(f.state().reservation.chave_fiscal, null);
});

test("477 externo exige renumeração explícita, mantém a ficha e requer nova conferência", async () => {
  const f = fixture(477);
  await assert.rejects(f.service.validar(1, { versao: 2 }), { codigo: "NUMERACAO_EXTERNA" });
  assert.equal(f.state().reservation.numero, 477);
  await assert.rejects(f.service.renumerar(1, { versao: 2 }, actor), { codigo: "CONFIRMACAO" });
  const updated = await f.service.renumerar(1, { versao: 2, confirmar: true }, actor);
  assert.deepEqual(updated, { id: 1, numeroAnterior: 477, numero: 478, serie: 1, versao: 3 });
  assert.equal(f.state().production, null); assert.equal(f.state().pre.chave, "98bd5169-1db0-440e-a4b3-310e9ba4547a");
  await assert.rejects(f.service.validar(1, { versao: 2 }), { codigo: "VERSAO_ALTERADA" });
  assert.equal((await f.service.validar(1, { versao: 3 })).resumo.numero, 478);
  await assert.rejects(f.service.renumerar(1, { versao: 3, confirmar: true }, actor), { codigo: "NUMERO_DISPONIVEL" });
});

test("número ocupado pelo arquivo e reserva de outro CNPJ não geram notas", async () => {
  const f = fixture(); f.hist.usadas.add("1/478");
  await assert.rejects(f.service.validar(1, { versao: 2 }), { codigo: "NUMERO_OCUPADO" });
  f.hist.usadas.clear(); f.state().reservation.cnpj = "99999999000100";
  await assert.rejects(f.service.validar(1, { versao: 2 }), { codigo: "RESERVA_MANUAL" });
  assert.equal(f.generated(), 0);
});

test("a ficha gerada e nunca transmitida pode ser corrigida sem alterar a reserva", async () => {
  const f = fixture(), p = await f.service.validar(1, { versao: 2 });
  const n = await f.service.gerar(1, { versao: 2, revisao: p.revisao, confirmar: true }, actor);
  const reopened = await f.service.revisar(n.chave, { hash: n.hash, confirmar: true }, actor);
  assert.equal(reopened.reservado, 478); assert.equal(reopened.versao, 3);
  assert.equal(f.state().production, null); assert.equal(f.state().link, null); assert.equal(f.state().reservation.chave_fiscal, null);
});

test("não libera nem renumera XML em processamento, autorizado ou com resposta incerta", async () => {
  for (const change of [{ estado: "em_consulta", assinada: "assinada" }, { estado: "pendente", assinada: "assinada", codigo: "204" }, { estado: "autorizada", protocolo: "1".repeat(15), codigo: "100" }]) {
    const f = fixture(), p = await f.service.validar(1, { versao: 2 });
    const n = await f.service.gerar(1, { versao: 2, revisao: p.revisao, confirmar: true }, actor);
    Object.assign(f.state().production, change);
    await assert.rejects(f.service.revisar(n.chave, { hash: n.hash, confirmar: true }, actor), { codigo: "REVISAO_BLOQUEADA" });
    await assert.rejects(f.service.renumerar(1, { versao: 2, confirmar: true }, actor), { codigo: "NOTA_JA_PREPARADA" });
    assert.equal(f.state().production.chave, n.chave);
  }
  assert.equal(fichaFiscalEditavel({ preparacao: 1, estado: "rejeitada", codigo: "225", assinada: "xml" }), true);
  assert.equal(fichaFiscalEditavel({ preparacao: 1, estado: "rejeitada", codigo: "204", assinada: "xml" }), false);
});

test("código numérico determinístico distingue emitente e preparação", () => {
  const a = codigoNumericoPreparacao(company, "id-1");
  assert.match(a, /^\d{8}$/); assert.equal(codigoNumericoPreparacao(company, "id-1"), a);
  assert.notEqual(codigoNumericoPreparacao(company, "id-2"), a);
  assert.notEqual(codigoNumericoPreparacao("99999999000100", "id-1"), a);
});

test("A1 configurado é copiado e upload parcial nunca aproveita senha de outro certificado", () => {
  const env = { SEFAZ_PFX_BASE64: Buffer.from("fixture-pfx").toString("base64"), SEFAZ_PFX_PASSWORD: "fixture-password" };
  assert.equal(certificadoProducaoConfigurado(env), true);
  const a = credencialProducao(null, {}, env), b = credencialProducao(null, {}, env);
  a.pfx.fill(0); assert.equal(b.pfx.toString(), "fixture-pfx");
  assert.throws(() => credencialProducao(Buffer.from("upload"), {}, env), { codigo: "A1" });
  assert.throws(() => credencialProducao(null, { senha: "upload-password" }, env), { codigo: "A1" });
  const upload = Buffer.from("upload");
  assert.equal(credencialProducao(upload, { senha: "upload-password" }, env).pfx, upload);
  assert.throws(() => credencialProducao(null, {}, {}), { codigo: "A1" });
});

// Perfil fiscal: notas sintéticas assinadas, sem certificado da empresa e sem
// contato com a SEFAZ. O certificado propositalmente já venceu hoje, mas cobre
// a data histórica; expiração atual não invalida a integridade do arquivo antigo.
const { generateKeyPairSync } = await import("node:crypto");
const { default: forge } = await import("node-forge");
const { signInvoice, parseXml } = await import("../src/nfe-homologacao.js");
const { digitoChave } = await import("../src/nfe-producao.js");
const issuerNow = Date.now();
const issuerDate = new Date(issuerNow - 180000).toISOString();
const issuerPair = generateKeyPairSync("rsa", { modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const issuerCertificate = forge.pki.createCertificate();
issuerCertificate.publicKey = forge.pki.publicKeyFromPem(issuerPair.publicKey);
issuerCertificate.serialNumber = "02";
issuerCertificate.validity.notBefore = new Date(issuerNow - 366 * 86400000);
issuerCertificate.validity.notAfter = new Date(issuerNow - 120000);
issuerCertificate.setSubject([{ name: "commonName", value: "PERFIL SINTETICO TESTE" }]);
issuerCertificate.setIssuer(issuerCertificate.subject.attributes);
issuerCertificate.sign(forge.pki.privateKeyFromPem(issuerPair.privateKey), forge.md.sha256.create());
const issuerIdentity = { key: Buffer.from(issuerPair.privateKey), leaf: forge.pki.certificateToPem(issuerCertificate) };
const xmlIssuer = (cnpj = company, status = "100", date = issuerDate, nProt = "135260000000001") => {
  const base = "35" + date.slice(2, 4) + date.slice(5, 7) + cnpj + "55001000000477100000000";
  const dv = digitoChave(base), key = base + dv;
  const xml = '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe' + key + '" versao="4.00">' +
    '<ide><cUF>35</cUF><cNF>00000000</cNF><mod>55</mod><serie>1</serie><nNF>477</nNF>' +
    '<dhEmi>' + date + '</dhEmi><tpEmis>1</tpEmis><cDV>' + dv + '</cDV><tpAmb>1</tpAmb></ide>' +
    '<emit><CNPJ>' + cnpj + '</CNPJ><xNome>Emitente</xNome><enderEmit><xLgr>Rua</xLgr><nro>1</nro>' +
    '<xBairro>Centro</xBairro><cMun>3525904</cMun><xMun>Jundiaí</xMun><UF>SP</UF></enderEmit>' +
    '<IE>123456789</IE><CRT>3</CRT></emit><dest><xNome>Não copiar destinatário</xNome></dest></infNFe></NFe>';
  const signed = signInvoice({ xml }, issuerIdentity);
  const digest = parseXml(signed).getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "DigestValue")[0].textContent;
  return '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">' + signed + '<protNFe><infProt><tpAmb>1</tpAmb>' +
    '<chNFe>' + key + '</chNFe><nProt>' + nProt + '</nProt><digVal>' + digest + '</digVal><cStat>' + status + '</cStat></infProt></protNFe></nfeProc>';
};
test("emitente vem somente de NF-e própria com assinatura e protocolo compatíveis, sem copiar outros dados", async () => {
  const extracted = extrairEmitenteAutorizado(xmlIssuer(), company, "Histórico");
  assert.equal(extracted.resumo.nome, "Emitente"); assert.match(extracted.xml, /xmlns=/);
  assert.doesNotMatch(extracted.xml, /dest|Não copiar/);
  assert.equal(extrairEmitenteAutorizado(xmlIssuer("99999999000100"), company, "Histórico"), null);
  assert.equal(extrairEmitenteAutorizado(xmlIssuer(company, "204"), company, "Histórico"), null);
  assert.equal(extrairEmitenteAutorizado(xmlIssuer(company, "100", issuerDate, "13526000000000001"), company, "Histórico").resumo.nome, "Emitente");
  assert.equal(extrairEmitenteAutorizado(xmlIssuer(company, "100", issuerDate, "1352600000000001"), company, "Histórico"), null);
  const current = xmlIssuer(), previousDate = new Date(issuerNow - 30 * 86400000).toISOString();
  const previous = xmlIssuer(company, "100", previousDate);
  const selected = await carregarEmitenteFiscal(async sql => sql.includes("rp_nfe_producao") ? [] : [{ id: 1, arquivo: Buffer.from(current) }, { id: 2, arquivo: Buffer.from(previous) }], company);
  assert.equal(selected.data, issuerDate);
  await assert.rejects(carregarEmitenteFiscal(async () => [], company), { codigo: "EMITENTE_INCOMPLETO" });
});

test("perfil rejeita CRT/endereço alterado, assinatura ausente, digest divergente e data futura", () => {
  const source = xmlIssuer();
  for (const invalid of [
    source.replace("<CRT>3</CRT>", "<CRT>1</CRT>"),
    source.replace("<xLgr>Rua</xLgr>", "<xLgr>Endereço adulterado</xLgr>"),
    source.replace(/<Signature[\s\S]*?<\/Signature>/, ""),
    source.replace(/<digVal>[^<]+<\/digVal>/, "<digVal>AAAA</digVal>"),
    source.replace("<nNF>477</nNF>", "<nNF>478</nNF>"),
    source.replace(/<chNFe>[^<]+<\/chNFe>/, "<chNFe>" + "3".repeat(44) + "</chNFe>"),
    xmlIssuer(company, "100", new Date(issuerNow + 600000).toISOString()),
  ]) assert.equal(extrairEmitenteAutorizado(invalid, company, "Histórico", issuerNow), null);
});
