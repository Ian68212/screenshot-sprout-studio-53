import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { servicoEnvioPreparacoes, mountEnvioPreparacoes } from "../src/nfe-preparacao-routes.js";
import { aplicarNaturezaNaFicha } from "../src/fiscal-naturezas.js";
import { naturezaPadrao, regraNaturezaPadrao, ErroNaturezaFiscal } from "../src/fiscal-naturezas-model.js";
import { gerarXmlPreparacao } from "../src/nfe-preparacao-xml.js";
import { parseXml } from "../src/nfe-homologacao.js";

const NS = "http://www.portalfiscal.inf.br/nfe", company = "12345678000195", actor = { id: 7, ip: "127.0.0.1" };
const issuer = `<emit xmlns="${NS}"><CNPJ>${company}</CNPJ><xNome>Indústria de Teste</xNome><enderEmit><xLgr>Rua Teste</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit>`;
const val = (xml, tag) => parseXml(xml).getElementsByTagNameNS(NS, tag)[0]?.textContent;
function fixture() {
  const config = naturezaPadrao(); Object.assign(config, { descricao: "Natureza da revisão um", crt: "3", presenca: "1", informacoesFisco: "Informação fiscal da natureza [NUMERO_NF].", informacoesComplementares: "Operação [NATUREZA_OPERACAO]." });
  const rule = (id, changes) => ({ ...regraNaturezaPadrao(id), situacao: "01", composicaoBase: "produto", base: "100", aliquota: "0", ...changes });
  config.regras.icms = [rule("icms", { cfop: "5101", situacao: "00", aliquota: "18", modalidadeBase: "3" })];
  config.regras.pis = [rule("pis", { aliquota: "0.65" })]; config.regras.cofins = [rule("cofins", { aliquota: "3" })];
  const dados = { natureza: "Texto adulterado pelo navegador", naturezaId: "10", naturezaVersao: "1", naturezaSnapshot: '{"id":999,"versao":99,"descricao":"Não confiar"}',
    serie: "1", numero: "478", emissao: "2026-12-13", horaEmissao: "10:25:30", finalidade: "1", presenca: "9", crt: "3 - Regime normal", consumidorFinal: "Não", intermediador: "Não",
    cliente: "Cliente de Teste", pessoa: "Jurídica", documento: "00000000000191", indicadorIE: "1", ie: "123456789", cep: "01001000", uf: "SP", municipio: "São Paulo", codigoMunicipio: "3550308", bairro: "Centro", endereco: "Rua Destino", numeroEndereco: "10",
    itens: JSON.stringify([{ codigo: "KIT", descricao: "Kit industrial", tipo: "Produto", unidade: "UN", quantidade: "1", preco: "100.00", ncm: "94038900", origem: "0", detalhes: { versao: 1, dados: { faturado: true, gtin: "SEM GTIN" }, icms: { base: "0", aliquota: "0", valor: "0" } } }]),
    frete: "0", seguro: "0", outras: "0", desconto: "0", modalidadeFrete: "9", pagamento: "PIX", compraGov: "Não", tributosInformados: '{"Valor ICMS":"0"}', retencoesInformadas: "{}", parcelas: "[]",
    obsFisco: "Informação fiscal manual da nota.", obsFiscoNatureza: "Camada forjada." };
  let state = { pre: { id: 1, chave: "98bd5169-1db0-440e-a4b3-310e9ba4547a", tipo: "Venda", ambiente: "producao", versao: 2, dados: JSON.stringify(dados), atualizado_em: new Date("2026-12-13T13:25:30Z") },
    reservation: { cnpj: company, numero: 478, chave_fiscal: null }, production: null, link: null,
    revisions: [{ natureza: 10, versao: 1, cnpj: company, dados: JSON.stringify(config) }], currentNature: { ...config, descricao: "Nova configuração que não pertence à ficha", ativa: false }, reads: [], generated: [], audits: [] };
  const db = async (sql, args) => {
    if (sql.startsWith("SELECT id,chave,tipo")) return [structuredClone(state.pre)];
    if (sql.startsWith("SELECT cnpj,numero,chave_fiscal")) return [structuredClone(state.reservation)];
    if (sql.startsWith("SELECT natureza,versao,dados")) { state.reads.push(structuredClone(args)); return structuredClone(state.revisions.filter(x => x.cnpj === args[0] && x.natureza === args[1] && x.versao === args[2])); }
    if (sql.startsWith("SELECT chave,hash,numero,serie")) return state.production ? [structuredClone(state.production)] : [];
    if (sql.startsWith("SELECT versao,revisao,chave")) return state.link ? [structuredClone(state.link)] : [];
    if (sql.startsWith("INSERT INTO rp_nfe_producao(")) state.production = { chave: args[0], cnpj: args[1], serie: args[2], numero: args[3], hash: args[4], xml: args[5], destinatario: args[6], valor: args[7], estado: "rascunho" };
    else if (sql.startsWith("INSERT INTO rp_nfe_preparacao_envio")) state.link = { preparacao: args[0], versao: args[1], revisao: args[2], chave: args[3], xml_hash: args[4] };
    else if (sql.startsWith("UPDATE rp_nfe_reserva_manual SET chave_fiscal=?")) state.reservation.chave_fiscal = args[0];
    else throw Error("SQL inesperado: " + sql);
    return { affectedRows: 1 };
  };
  const deps = { q: db, preparar: async () => {}, emitente: async () => company, historico: async () => ({ usadas: new Set() }), ultimoExterno: 477, bloquearSequencia: async () => {}, proximoManual: async () => 479,
    perfil: async () => ({ xml: issuer, resumo: { nome: "Emitente", cnpj: company } }),
    transaction: async fn => { const before = structuredClone(state); try { return await fn(db); } catch (error) { state = before; throw error; } },
    auditar: async (...args) => state.audits.push(args.slice(0, 4)),
    gerar: params => { const result = gerarXmlPreparacao(params); state.generated.push(result.xml); return result; } };
  return { state: () => state, deps, service: servicoEnvioPreparacoes(deps), edit: change => { const d = JSON.parse(state.pre.dados); change(d); state.pre.dados = JSON.stringify(d); } };
}

test("candidate reconstrói revisão imutável e não aceita snapshot ou tributação adulterados", async () => {
  const f = fixture(), before = f.state().pre.dados;
  const preview = await f.service.validar(1, { versao: 2 });
  assert.equal(preview.valida, true); assert.equal(f.state().pre.dados, before, "conferência não modifica silenciosamente a ficha salva");
  assert.deepEqual(f.state().reads, [[company, 10, 1]]);
  assert.equal(val(f.state().generated[0], "natOp"), "Natureza da revisão um"); assert.equal(val(f.state().generated[0], "vICMS"), "18.00");
  assert.doesNotMatch(f.state().generated[0], /Não confiar|Camada forjada|Nova configuração|Texto adulterado/);
  const generated = await f.service.gerar(1, { versao: 2, revisao: preview.revisao, confirmar: true }, actor);
  assert.equal(generated.numero, 478); assert.equal(f.state().production.serie, 1); assert.equal(val(f.state().production.xml, "vICMS"), "18.00");
  assert.deepEqual(f.state().reads, [[company, 10, 1], [company, 10, 1]]);
  assert.equal(f.state().production.estado, "rascunho"); assert.equal(f.state().audits.length, 1);
});

test("XML combina texto manual e da natureza uma única vez em conferência e geração", async () => {
  const f = fixture(), preview = await f.service.validar(1, { versao: 2 });
  await f.service.gerar(1, { versao: 2, revisao: preview.revisao, confirmar: true }, actor);
  assert.equal(f.state().generated[0], f.state().generated[1]);
  const fiscal = val(f.state().production.xml, "infAdFisco");
  assert(fiscal.includes("Informação fiscal manual da nota.")); assert(fiscal.includes("Informação fiscal da natureza 478."));
  assert.equal(fiscal.split("Informação fiscal manual da nota.").length, 2); assert.equal(fiscal.split("Informação fiscal da natureza 478.").length, 2);
  assert.equal(val(f.state().production.xml, "infCpl"), "Operação Natureza da revisão um.");
});

test("candidate bloqueia revisão ausente, outro emitente e snapshot órfão antes do XML", async () => {
  for (const change of [f => { f.state().revisions = []; }, f => { f.state().revisions[0].cnpj = "00000000000191"; }]) {
    const f = fixture(); change(f); await assert.rejects(f.service.validar(1, { versao: 2 }), { status: 404 }); assert.equal(f.state().generated.length, 0);
  }
  const orphan = fixture(); orphan.edit(d => { delete d.naturezaId; delete d.naturezaVersao; });
  await assert.rejects(orphan.service.validar(1, { versao: 2 }), { status: 422 }); assert.equal(orphan.state().generated.length, 0);
});

test("identidade da reserva é reconferida depois da aplicação e perfil de emissão continua restrito", async () => {
  for (const changes of [{ serie: "2" }, { numero: "479" }]) {
    const f = fixture(); const service = servicoEnvioPreparacoes({ ...f.deps, aplicarNatureza: async (run, type, dados, options) => ({ ...await aplicarNaturezaNaFicha(run, type, dados, options), ...changes }) });
    await assert.rejects(service.validar(1, { versao: 2 }), { codigo: "NATUREZA_RESERVA", status: 422 }); assert.equal(f.state().generated.length, 0);
  }
  const f = fixture(); f.state().pre.tipo = "Entrada";
  await assert.rejects(f.service.validar(1, { versao: 2 }), { codigo: "PERFIL_EMISSAO" }); assert.equal(f.state().reads.length, 0); assert.equal(f.state().generated.length, 0);
});

test("rota de conferência devolve pendência de natureza com status útil, sem falso retorno indefinido", async t => {
  const f = fixture(), app = express(); app.use(express.json()); app.use((req, _res, next) => { req.usuario = { id: 7 }; next(); });
  mountEnvioPreparacoes(app, fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next), { ...f.deps, aplicarNatureza: async () => { throw new ErroNaturezaFiscal("regras.icms", "Nenhuma regra atende o destinatário."); } });
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/fiscal/producao/preparacoes/1/validar", { method: "POST", headers: { "content-type": "application/json" }, body: '{"versao":2}' });
  assert.equal(response.status, 422); const body = await response.json(); assert.equal(body.codigo, "NATUREZA_INVALIDA"); assert.equal(body.pendencias[0].campo, "regras.icms"); assert.equal(f.state().generated.length, 0);
});
