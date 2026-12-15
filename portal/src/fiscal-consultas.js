import { createHash } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { q, transaction, auditar } from "./db.js";
import { emitenteProducao } from "./emitente-producao.js";

const NS = "http://www.portalfiscal.inf.br/nfe";
const TYPES = ["correcoes", "inutilizacoes"];
const ORIGINS = ["portal", "importado", "arquivo"];
const UFS = new Set("11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53".split(" "));
const IMPORT_LIMIT = 80000;
const XML_LIMIT = 900000;
const CANDIDATES = 150;
const PAGE = 50;
const sha = value => createHash("sha256").update(value).digest("hex");
const fail = (message, status = 422) => Object.assign(new Error(message), { status });
const need = (condition, message) => { if (!condition) throw fail(message); };
const elements = node => Array.from(node?.childNodes || []).filter(n => n.nodeType === 1);
function one(node, name, optional = false) {
  const found = elements(node).filter(n => n.localName === name);
  if (optional && !found.length) return null;
  need(found.length === 1 && found[0].namespaceURI === NS, "XML com campo ausente, duplicado ou namespace divergente: " + name + ".");
  return found[0];
}
function value(node, name, optional = false) {
  const item = one(node, name, optional);
  if (!item) return "";
  need(elements(item).length === 0, "Campo XML não pode conter outros elementos: " + name + ".");
  return item.textContent.trim();
}
function parseXml(xml, maximum = XML_LIMIT) {
  need(typeof xml === "string" && xml.length > 0 && Buffer.byteLength(xml, "utf8") <= maximum, "O XML está vazio ou excede o limite permitido.");
  need(!/<!DOCTYPE|<!ENTITY/i.test(xml), "XML com DTD ou entidade externa não é permitido.");
  let doc;
  try { doc = new DOMParser({ onError() { throw fail("XML malformado."); } }).parseFromString(xml, "application/xml"); }
  catch { throw fail("XML malformado."); }
  const roots = elements(doc);
  need(roots.length === 1 && roots[0].namespaceURI === NS, "Selecione um XML fiscal original com namespace da NF-e.");
  need(!Array.from(doc.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()), "Conteúdo fora da raiz XML.");
  return roots[0];
}
function strictDate(date) {
  const m = String(date).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/);
  if (!m) return false;
  const [, y, mo, d, h, mi, s, zone] = m;
  const year = Number(y), month = Number(mo), day = Number(d);
  return year >= 2006 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate() &&
    Number(h) < 24 && Number(mi) < 60 && Number(s) < 60 && (zone === "Z" || Number(zone.slice(1, 3)) <= 14 && Number(zone.slice(4)) < 60 && (Number(zone.slice(1, 3)) < 14 || zone.slice(4) === "00")) && Number.isFinite(Date.parse(date));
}
const protocol = text => /^\d{15}(?:\d{2})?$/.test(text);
function integer(text, min, max) {
  return /^\d+$/.test(String(text)) && String(text).length <= String(max).length && Number.isSafeInteger(Number(text)) && Number(text) >= min && Number(text) <= max;
}
function validKey(key, company) {
  if (!/^\d{44}$/.test(key) || !UFS.has(key.slice(0, 2)) || key.slice(6, 20) !== company || key.slice(20, 22) !== "55" || !integer(key.slice(4, 6), 1, 12)) return false;
  let sum = 0, weight = 2;
  for (let i = 42; i >= 0; i--) { sum += Number(key[i]) * weight; weight = weight === 9 ? 2 : weight + 1; }
  const digit = 11 - sum % 11;
  return Number(key[43]) === (digit >= 10 ? 0 : digit);
}
function textField(text, min, max, label) {
  need(text.length >= min && text.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text), label + " inválida.");
  return text;
}
function eventRequest(root, company) {
  need(root.localName === "evento" && root.namespaceURI === NS, "XML não contém o pedido de carta de correção.");
  const info = one(root, "infEvento"), details = one(info, "detEvento");
  const chave = value(info, "chNFe"), ambiente = value(info, "tpAmb"), seq = value(info, "nSeqEvento"), date = value(info, "dhEvento");
  need(validKey(chave, company) && value(info, "CNPJ") === company, "A carta não pertence ao CNPJ emitente configurado ou sua chave é inválida.");
  need(value(info, "tpEvento") === "110110" && ["1", "2"].includes(ambiente) && integer(seq, 1, 20), "Tipo, ambiente ou sequência de CC-e inválidos.");
  need(root.getAttribute("versao") === "1.00" && details.getAttribute("versao") === "1.00" && value(info, "verEvento") === "1.00" && ["Carta de Correção", "Carta de Correcao"].includes(value(details, "descEvento")), "Versão ou descrição da carta de correção inválida.");
  need([chave.slice(0, 2), "91"].includes(value(info, "cOrgao")), "Órgão da carta de correção divergente da chave.");
  need(strictDate(date), "Data da carta de correção inválida.");
  need(info.getAttribute("Id") === "ID110110" + chave + String(Number(seq)).padStart(2, "0"), "Identificador do evento divergente.");
  const correcao = textField(value(details, "xCorrecao"), 15, 1000, "Correção");
  return { tipo: "correcoes", cnpj: company, chave, ambiente, sequencia: Number(seq), correcao, dataPedido: date,
    serie: String(Number(chave.slice(22, 25))), numero: String(Number(chave.slice(25, 34))), modelo: "55", orgao: value(info, "cOrgao") };
}
function eventResponse(root, request) {
  if (root.localName === "retEnvEvento") {
    need(value(root, "cStat") === "128" && value(root, "tpAmb") === request.ambiente, "O lote não contém confirmação do evento no ambiente solicitado.");
    root = one(root, "retEvento");
  }
  need(root.localName === "retEvento" && root.namespaceURI === NS, "XML não contém o retorno da carta de correção.");
  const r = one(root, "infEvento"), date = value(r, "dhRegEvento"), p = value(r, "nProt");
  need(value(r, "cStat") === "135" && protocol(p), "O XML não contém protocolo de CC-e registrada e vinculada à NF-e (código 135).");
  const seq = value(r, "nSeqEvento");
  need(value(r, "chNFe") === request.chave && value(r, "tpEvento") === "110110" && value(r, "tpAmb") === request.ambiente && integer(seq, 1, 20) && Number(seq) === request.sequencia, "Pedido e retorno da CC-e não correspondem.");
  const orgao = value(r, "cOrgao", true);
  need(!orgao || orgao === request.orgao, "Órgão do retorno divergente.");
  need(strictDate(date) && Date.parse(date) >= Date.parse(request.dataPedido) - 300000, "Data do protocolo de CC-e inválida ou anterior ao pedido.");
  return { ...request, data: date, dataCivil: date.slice(0, 10), protocolo: p, codigo: "135", mensagem: value(r, "xMotivo", true),
    identidade: `cce:${request.ambiente}:${request.chave}:${request.sequencia}`, estado: "protocolo_arquivado" };
}
function inutilization(root, company) {
  let request = null;
  if (root.localName === "procInutNFe") {
    request = one(one(root, "inutNFe"), "infInut");
    root = one(root, "retInutNFe");
  }
  need(root.localName === "retInutNFe" && root.namespaceURI === NS, "Selecione o XML de protocolo de inutilização (procInutNFe ou retInutNFe).");
  const r = one(root, "infInut"), p = value(r, "nProt"), date = value(r, "dhRecbto");
  const fields = Object.fromEntries(["tpAmb", "cUF", "ano", "CNPJ", "mod", "serie", "nNFIni", "nNFFin"].map(n => [n, value(r, n)]));
  need(value(r, "cStat") === "102" && protocol(p), "O XML não contém protocolo de inutilização homologada (código 102).");
  need(fields.CNPJ === company && /^\d{14}$/.test(company), "A inutilização não pertence ao CNPJ emitente configurado.");
  need(["1", "2"].includes(fields.tpAmb) && UFS.has(fields.cUF) && ["55", "65"].includes(fields.mod) && /^\d{2}$/.test(fields.ano), "Ambiente, UF, modelo ou ano inválidos.");
  need(integer(fields.serie, 0, 999) && integer(fields.nNFIni, 1, 999999999) && integer(fields.nNFFin, 1, 999999999) && Number(fields.nNFFin) >= Number(fields.nNFIni) && Number(fields.nNFFin) - Number(fields.nNFIni) < 10000, "Série ou faixa de inutilização inválida.");
  need(strictDate(date), "Data do protocolo de inutilização inválida.");
  let justificativa = "";
  if (request) {
    for (const [name, expected] of Object.entries(fields)) {
      const actual = value(request, name);
      const numeric = ["serie", "nNFIni", "nNFFin"].includes(name);
      need(numeric ? Number(actual) === Number(expected) && integer(actual, name === "serie" ? 0 : 1, name === "serie" ? 999 : 999999999) : actual === expected, "Pedido e retorno da inutilização não correspondem: " + name + ".");
    }
    need(value(request, "xServ") === "INUTILIZAR", "Serviço do pedido de inutilização inválido.");
    const id = "ID" + fields.cUF + fields.ano + fields.CNPJ + fields.mod + fields.serie.padStart(3, "0") + fields.nNFIni.padStart(9, "0") + fields.nNFFin.padStart(9, "0");
    need(request.getAttribute("Id") === id, "Identificador da inutilização divergente.");
    justificativa = textField(value(request, "xJust"), 15, 255, "Justificativa");
  }
  const ambiente = fields.tpAmb, serie = String(Number(fields.serie)), inicio = String(Number(fields.nNFIni)), fim = String(Number(fields.nNFFin)), ano = "20" + fields.ano;
  need(Number(ano) >= 2006 && Number(ano) <= Number(date.slice(0, 4)), "Ano de inutilização incompatível com o protocolo.");
  return { tipo: "inutilizacoes", cnpj: company, ambiente, uf: fields.cUF, modelo: fields.mod, ano, serie, inicio, fim,
    numero: inicio === fim ? inicio : `${inicio}–${fim}`, justificativa, data: date, dataCivil: date.slice(0, 10), protocolo: p, codigo: "102",
    mensagem: value(r, "xMotivo", true), estado: "protocolo_arquivado", identidade: `inut:${ambiente}:${company}:${fields.mod}:${serie}:${ano}:${inicio}:${fim}` };
}

/** Structural checks do not establish a new SEFAZ consultation or certificate trust. */
export function lerProtocoloConsulta(xml, tipo, company, maximum = XML_LIMIT) {
  need(TYPES.includes(tipo), "Tipo de consulta inválido.");
  const root = parseXml(xml, maximum);
  if (tipo === "inutilizacoes") return inutilization(root, company);
  need(root.localName === "procEventoNFe", "Selecione a CC-e processada (procEventoNFe), com pedido e protocolo de registro.");
  return eventResponse(one(root, "retEvento"), eventRequest(one(root, "evento"), company));
}

function dateFilter(text) {
  if (!text) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && strictDate(text + "T00:00:00-03:00");
}
export function filtrosConsultaFiscal(query = {}) {
  const ambiente = query.ambiente === undefined ? "1" : query.ambiente;
  const busca = query.busca === undefined ? "" : query.busca;
  const dataInicial = query.dataInicial === undefined ? "" : query.dataInicial;
  const dataFinal = query.dataFinal === undefined ? "" : query.dataFinal;
  const limite = query.limite === undefined ? PAGE : Number(query.limite);
  need(typeof ambiente === "string" && ["1", "2"].includes(ambiente) && typeof busca === "string" && busca.length <= 180 && !/[\u0000-\u001f]/.test(busca), "Confira o ambiente e o texto da pesquisa.");
  need(typeof dataInicial === "string" && typeof dataFinal === "string" && dateFilter(dataInicial) && dateFilter(dataFinal) && (!dataInicial || !dataFinal || dataInicial <= dataFinal), "Confira o período da consulta.");
  need(Number.isInteger(limite) && limite >= 1 && limite <= PAGE && !Array.isArray(query.limite), "Limite de consulta inválido.");
  return { ambiente, busca: busca.trim(), dataInicial, dataFinal, limite };
}
const fold = text => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
export function correspondeConsultaFiscal(record, filters) {
  const date = record.dataCivil || String(record.data || "").slice(0, 10);
  if ((filters.dataInicial || filters.dataFinal) && (!date || !dateFilter(date))) return false;
  if (record.ambiente !== filters.ambiente || filters.dataInicial && date < filters.dataInicial || filters.dataFinal && date > filters.dataFinal) return false;
  const searchable = [record.serie, record.numero, record.correcao, record.justificativa, record.chave, record.protocolo, record.ano, record.modelo, record.inicio, record.fim, record.estado, record.mensagem].join(" ");
  return !filters.busca || fold(searchable).includes(fold(filters.busca));
}
const validId = id => typeof id === "string" && /^[1-9]\d{0,19}$/.test(id) && BigInt(id) <= 18446744073709551615n;
const fromBytes = data => Buffer.isBuffer(data) ? data.toString("utf8") : String(data || "");
function originalDate(raw) {
  const date = raw instanceof Date ? raw : new Date(raw);
  if (!Number.isFinite(date.getTime())) return { data: "", dataCivil: "" };
  const dataCivil = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return { data: date.toISOString(), dataCivil };
}
function portalRecord(row, company) {
  if (row.tipo !== "110110" || !validKey(row.chave, company) || !["1", "2"].includes(row.ambiente)) return null;
  const base = { tipo: "correcoes", cnpj: company, chave: row.chave, ambiente: row.ambiente, modelo: "55", serie: String(Number(row.chave.slice(22, 25))),
    numero: String(Number(row.chave.slice(25, 34))), sequencia: Number(row.sequencia), correcao: String(row.justificativa || ""), ...originalDate(row.criado_em),
    estado: ["rascunho", "enviando", "incerto", "rejeitado"].includes(row.estado) ? row.estado : "inconsistente", codigo: row.codigo || null, protocolo: null,
    mensagem: String(row.mensagem || ""), identidade: `cce:${row.ambiente}:${row.chave}:${row.sequencia}`, confirmacao: "Registro local sem confirmação de vínculo pela SEFAZ" };
  try {
    const request = eventRequest(parseXml(fromBytes(row.assinada || row.xml)), company);
    need(request.chave === row.chave && request.ambiente === row.ambiente && request.sequencia === Number(row.sequencia), "Registro local divergente do XML.");
    base.correcao = request.correcao;
    if (row.retorno && row.estado === "registrado") {
      const confirmed = eventResponse(parseXml(fromBytes(row.retorno)), request);
      need(row.protocolo === confirmed.protocolo, "Protocolo do registro local divergente.");
      return { ...confirmed, estado: "registrado", confirmacao: "Protocolo recebido pelo portal" };
    }
  } catch { if (row.estado === "registrado") base.mensagem = "O registro local não possui pedido e retorno coerentes para comprovar o vínculo."; }
  return base;
}
const importDDL = `CREATE TABLE IF NOT EXISTS rp_fiscal_consulta_xml (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cnpj CHAR(14) CHARACTER SET ascii NOT NULL, tipo VARCHAR(16) NOT NULL,
  ambiente CHAR(1) CHARACTER SET ascii NOT NULL, identidade VARCHAR(120) CHARACTER SET ascii NOT NULL,
  protocolo VARCHAR(20) CHARACTER SET ascii NOT NULL, hash CHAR(64) CHARACTER SET ascii NOT NULL,
  nome VARCHAR(180) NOT NULL, resumo LONGTEXT NOT NULL, xml MEDIUMTEXT NOT NULL,
  autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY identidade_fiscal(cnpj,tipo,ambiente,identidade), UNIQUE KEY arquivo(cnpj,hash), KEY consulta(cnpj,tipo,ambiente,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
const jsonStable = record => JSON.stringify(record);

export function criarServicoConsultasFiscais({ query = q, transact = transaction, audit = auditar, company = emitenteProducao } = {}) {
  let ready;
  const ensure = () => ready ??= query(importDDL).catch(error => { ready = undefined; throw error; });
  const optional = async (sql, args) => { try { return await query(sql, args); } catch (error) { if (error.code === "ER_NO_SUCH_TABLE") return []; throw error; } };
  async function companyId() { const id = await company(); need(typeof id === "string" && /^\d{14}$/.test(id), "CNPJ emitente não configurado."); return id; }
  const makeRecord = (row, origin, tipo, cnpj) => {
    let record;
    if (origin === "portal") record = portalRecord(row, cnpj);
    else {
      try { record = lerProtocoloConsulta(fromBytes(origin === "arquivo" ? row.arquivo : row.xml), tipo, cnpj); }
      catch { return null; }
      record.confirmacao = origin === "importado" ? "Protocolo no XML importado" : "Protocolo no arquivo histórico";
    }
    return record ? { ...record, id: String(row.id), origem: origin, nome: origin === "portal" ? `CCe-${record.numero}-${record.sequencia}.xml` : String(row.nome || "documento.xml"),
      verificacao: origin === "portal" && record.estado === "registrado" ? "retorno_recebido" : "estrutura_documental" } : null;
  };
  async function candidates(origin, tipo, cnpj, ambiente, after, limit = PAGE) {
    const idClause = after ? " AND id<?" : "", args = [cnpj, ambiente, ...(after ? [after] : [])];
    if (origin === "portal") {
      if (tipo !== "correcoes") return [];
      return optional(`SELECT CAST(id AS CHAR) id,chave,ambiente,tipo,sequencia,justificativa,xml,assinada,retorno,estado,codigo,protocolo,mensagem,criado_em FROM rp_fiscal_evento_nfe WHERE SUBSTRING(chave,7,14)=? AND ambiente=? AND tipo='110110'${idClause} ORDER BY rp_fiscal_evento_nfe.id DESC LIMIT ${limit}`, args);
    }
    if (origin === "importado") return optional(`SELECT CAST(id AS CHAR) id,nome,xml FROM rp_fiscal_consulta_xml WHERE cnpj=? AND ambiente=? AND tipo=?${idClause} ORDER BY rp_fiscal_consulta_xml.id DESC LIMIT ${limit}`, [cnpj, ambiente, tipo, ...(after ? [after] : [])]);
    // XML semantics are filtered after parsing: filenames and creation dates do not establish fiscal identity/date.
    return optional(`SELECT CAST(d.id AS CHAR) id,d.nome,d.arquivo FROM rp_hist_documento d WHERE d.modulo='nfe' AND LOWER(d.nome) LIKE '%.xml'${after ? " AND d.id<?" : ""} AND NOT EXISTS (SELECT 1 FROM rp_hist_documento newer WHERE newer.modulo='nfe' AND LOWER(newer.nome) LIKE '%.xml' AND newer.hash=d.hash AND newer.id>d.id) ORDER BY d.id DESC LIMIT ${limit}`, after ? [after] : []);
  }
  return {
    async listar(tipo, params = {}) {
      need(TYPES.includes(tipo), "Tipo de consulta inválido.");
      const filters = filtrosConsultaFiscal(params), cnpj = await companyId();
      const fingerprint = sha(JSON.stringify([tipo, cnpj, filters.ambiente, filters.busca, filters.dataInicial, filters.dataFinal]));
      let state = { v: 1, fingerprint, portal: null, importado: null, arquivo: null, done: tipo === "inutilizacoes" ? ["portal"] : [] };
      if (params.cursor !== undefined && params.cursor !== "") {
        need(typeof params.cursor === "string" && /^[A-Za-z0-9_-]{1,2048}$/.test(params.cursor), "Cursor inválido. Reinicie a consulta.");
        try { state = JSON.parse(Buffer.from(params.cursor, "base64url").toString("utf8")); } catch { throw fail("Cursor inválido. Reinicie a consulta."); }
        need(state && state.v === 1 && state.fingerprint === fingerprint && Array.isArray(state.done) && state.done.length <= 3 && state.done.every(o => ORIGINS.includes(o)) && ORIGINS.every(o => state[o] === null || validId(state[o])), "Cursor não corresponde aos filtros atuais. Reinicie a consulta.");
      }
      const records = [], identities = new Set(); let examined = 0, ignored = 0;
      for (const origin of ORIGINS) {
        if (state.done.includes(origin)) continue;
        while (examined < CANDIDATES && records.length < filters.limite) {
          const chunk = Math.min(PAGE, CANDIDATES - examined);
          const rows = await candidates(origin, tipo, cnpj, filters.ambiente, state[origin], chunk);
          if (!rows.length) { state.done.push(origin); break; }
          let processed = 0;
          for (const row of rows) {
            need(validId(String(row.id)), "Identificador inválido na fonte fiscal.");
            state[origin] = String(row.id); examined++; processed++;
            const record = makeRecord(row, origin, tipo, cnpj);
            if (!record) ignored++;
            else if (correspondeConsultaFiscal(record, filters) && !identities.has(record.identidade)) { identities.add(record.identidade); records.push(record); }
            if (records.length >= filters.limite || examined >= CANDIDATES) break;
          }
          if (processed === rows.length && rows.length < chunk) { state.done.push(origin); break; }
        }
        if (examined >= CANDIDATES || records.length >= filters.limite) break;
      }
      const proximo = ORIGINS.every(o => state.done.includes(o)) ? null : Buffer.from(JSON.stringify(state)).toString("base64url");
      return { registros: records, proximo, mais: proximo !== null, examinados: examined, ignorados: ignored, ordem: "origem_id", consultaSefaz: false };
    },
    async obter(tipo, origem, id) {
      need(TYPES.includes(tipo) && ORIGINS.includes(origem) && validId(id), "Documento fiscal inválido.");
      const cnpj = await companyId(); let rows;
      if (origem === "portal") rows = tipo === "correcoes" ? await optional("SELECT CAST(id AS CHAR) id,chave,ambiente,tipo,sequencia,justificativa,xml,assinada,retorno,estado,codigo,protocolo,mensagem,criado_em FROM rp_fiscal_evento_nfe WHERE id=? AND SUBSTRING(chave,7,14)=? AND tipo='110110'", [id, cnpj]) : [];
      else if (origem === "importado") rows = await optional("SELECT CAST(id AS CHAR) id,nome,xml FROM rp_fiscal_consulta_xml WHERE id=? AND cnpj=? AND tipo=?", [id, cnpj, tipo]);
      else rows = await optional("SELECT CAST(id AS CHAR) id,nome,arquivo FROM rp_hist_documento WHERE id=? AND modulo='nfe' AND LOWER(nome) LIKE '%.xml'", [id]);
      const row = rows[0], record = row && makeRecord(row, origem, tipo, cnpj);
      if (!record) throw fail("Documento fiscal não encontrado para o emitente configurado.", 404);
      let xml;
      if (origem !== "portal") xml = fromBytes(origem === "arquivo" ? row.arquivo : row.xml);
      else if (record.estado === "registrado") {
        // Keep both original request and returned protocol in the downloaded processed event.
        const request = fromBytes(row.assinada || row.xml).replace(/^\s*<\?xml[^?]*\?>\s*/i, "");
        const returnRoot = parseXml(fromBytes(row.retorno));
        const returned = returnRoot.localName === "retEnvEvento" ? one(returnRoot, "retEvento") : returnRoot;
        xml = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe xmlns="${NS}" versao="1.00">${request}${returned.toString()}</procEventoNFe>`;
      } else xml = fromBytes(row.assinada || row.xml);
      return { registro: record, xml };
    },
    async importar(body, user, ip) {
      need(body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every(k => ["tipo", "xml", "nome"].includes(k)), "Importação inválida.");
      const { tipo, xml } = body, cnpj = await companyId();
      need(typeof body.nome === "string" && body.nome.trim().length > 0 && body.nome.length <= 180 && !/[\u0000-\u001f]/.test(body.nome), "Nome do arquivo inválido.");
      const name = body.nome.split(/[\\/]/).at(-1).trim();
      need(name.length > 0 && /\.xml$/i.test(name), "Selecione um arquivo com extensão .xml.");
      const record = lerProtocoloConsulta(xml, tipo, cnpj, IMPORT_LIMIT), hash = sha(xml), summary = jsonStable(record);
      await ensure();
      return transact(async run => {
        let id, repeated = false;
        try {
          const inserted = await run("INSERT INTO rp_fiscal_consulta_xml(cnpj,tipo,ambiente,identidade,protocolo,hash,nome,resumo,xml,autor) VALUES(?,?,?,?,?,?,?,?,?,?)", [cnpj, tipo, record.ambiente, record.identidade, record.protocolo, hash, name, summary, xml, user]);
          id = String(inserted.insertId);
        } catch (error) {
          if (error.code !== "ER_DUP_ENTRY") throw error;
          const [existing] = await run("SELECT CAST(id AS CHAR) id,hash,resumo,nome FROM rp_fiscal_consulta_xml WHERE cnpj=? AND tipo=? AND ambiente=? AND identidade=? FOR UPDATE", [cnpj, tipo, record.ambiente, record.identidade]);
          if (!existing || existing.hash !== hash && existing.resumo !== summary) throw fail("Já existe outro XML para este evento ou faixa. O arquivo anterior foi preservado; confira os protocolos.", 409);
          id = String(existing.id); repeated = true;
        }
        await audit(user, repeated ? "fiscal_xml_consulta_repetido" : "fiscal_xml_consulta_importado", tipo + "/" + id + "/" + hash, ip, run);
        return { registro: { ...record, id, origem: "importado", nome: name, confirmacao: "Protocolo no XML importado", verificacao: "estrutura_documental" }, repetido: repeated, consultaSefaz: false };
      });
    },
  };
}

export function mountConsultasFiscais(router, wrap, options = {}) {
  const service = criarServicoConsultasFiscais(options), root = "/fiscal/central/consultas";
  const handler = fn => wrap(async (req, res) => {
    if (!req.usuario?.ativo || req.usuario.senha_provisoria || (req.usuario.perfil !== "admin" && !(req.fiscalAccess?.acesso && ["GET","HEAD"].includes(req.method)))) return res.sendStatus(403);
    res.set("Cache-Control", "private, no-store");
    try { return await fn(req, res); }
    catch (error) { if ([404, 409, 422].includes(error.status)) return res.status(error.status).json({ erro: error.message }); throw error; }
  });
  router.post(root + "/importar", handler(async (req, res) => res.json(await service.importar(req.body, req.usuario.id, req.ip))));
  router.get(root + "/:tipo", handler(async (req, res) => res.json(await service.listar(req.params.tipo, req.query))));
  router.get(root + "/:tipo/:origem/:id", handler(async (req, res) => {
    const { registro } = await service.obter(req.params.tipo, req.params.origem, req.params.id);
    res.json({ registro, consultaSefaz: false });
  }));
  router.get(root + "/:tipo/:origem/:id/xml", handler(async (req, res) => {
    const { registro, xml } = await service.obter(req.params.tipo, req.params.origem, req.params.id);
    res.set("X-Content-Type-Options", "nosniff");
    res.attachment(`${req.params.tipo}-${registro.serie}-${registro.numero.replace(/[^\d-]/g, "-")}-${registro.id}.xml`).type("application/octet-stream").send(xml);
  }));
}
