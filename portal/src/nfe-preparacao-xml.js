import { DOMImplementation, XMLSerializer } from "@xmldom/xmldom";
import { parseXml } from "./nfe-homologacao.js";
import { digitoChave, notaProducao } from "./nfe-producao.js";

const NS = "http://www.portalfiscal.inf.br/nfe";
const UFS = { RO: "11", AC: "12", AM: "13", RR: "14", PA: "15", AP: "16", TO: "17", MA: "21", PI: "22", CE: "23", RN: "24", PB: "25", PE: "26", AL: "27", SE: "28", BA: "29", MG: "31", ES: "32", RJ: "33", SP: "35", PR: "41", SC: "42", RS: "43", MS: "50", MT: "51", GO: "52", DF: "53" };
const object = v => v && typeof v === "object" && !Array.isArray(v);
const supplied = v => v !== undefined && v !== null && String(v).trim() !== "";
const str = v => String(v ?? "").trim();
const digits = v => str(v).replace(/\D/g, "");
const children = (node, tag) => Array.from(node?.childNodes || []).filter(x => x.namespaceURI === NS && x.localName === tag);
const one = (node, tag) => { const c = children(node, tag); return c.length === 1 ? c[0] : null; };
const value = (node, tag) => one(node, tag)?.textContent || "";

export class ErroFiscalPreparacao extends Error {
  constructor(pendencias) {
    super(pendencias.map(x => (x.item ? "Item " + x.item + ": " : "") + x.mensagem).join(" "));
    this.name = "ErroFiscalPreparacao";
    this.status = 422;
    this.codigo = "PREPARACAO_INVALIDA";
    this.pendencias = pendencias;
  }
}
function invalid(campo, mensagem, item) { throw new ErroFiscalPreparacao([{ campo, ...(item ? { item } : {}), mensagem }]); }
function context(item) {
  return {
    item,
    need(ok, campo, mensagem) { if (!ok) invalid(campo, mensagem, item); },
    text(raw, campo, max, required = true) {
      const s = str(raw); this.need((!required && !s) || (s && s.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)), campo, "Confira " + campo + (required ? "; campo obrigatório" : "") + " (até " + max + " caracteres)."); return s;
    },
    code(raw, campo, pattern, required = true) { const s = str(raw); this.need(!required && !s || pattern.test(s), campo, "Informe um código válido em " + campo + "."); return s; },
    decimal(raw, campo, precision = 2, required = true) {
      if (!supplied(raw)) { this.need(!required, campo, "Informe " + campo + "."); return null; }
      const parsed = parseDecimal(raw, precision); this.need(parsed !== null, campo, "Confira o valor de " + campo + "; utilize até " + precision + " casas decimais."); return parsed;
    }
  };
}
function parseDecimal(raw, precision = 10) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  let s = str(raw); if (!s || s.length > 40) return null;
  if (s.includes(",")) {
    if (!/^\d+(?:,\d+)?$/.test(s) && !/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) return null;
    s = s.replaceAll(".", "").replace(",", ".");
  }
  const match = s.match(/^(\d{1,13})(?:\.(\d+))?$/); if (!match || (match[2] || "").length > precision) return null;
  const fraction = match[2] || "";
  return { units: BigInt(match[1] + fraction), scale: fraction.length, text: s };
}
const power = n => 10n ** BigInt(n);
const scaled = (d, p) => d.scale <= p ? d.units * power(p - d.scale) : (d.units + 5n * power(d.scale - p - 1)) / power(d.scale - p);
const fixed = (n, precision = 2) => { const s = String(n).padStart(precision + 1, "0"); return precision ? s.slice(0, -precision) + "." + s.slice(-precision) : s; };
const multiplyCents = (a, b) => scaled({ units: a.units * b.units, scale: a.scale + b.scale }, 2);
const money = (c, raw, field, required = true) => { const d = c.decimal(raw, field, 2, required); return d ? scaled(d, 2) : null; };
const rate = (c, raw, field, required = true) => { const d = c.decimal(raw, field, 4, required); if (d) c.need(Number(d.text) <= 100, field, "A alíquota deve estar entre 0 e 100."); return d; };
const calcRate = (base, r) => (base * r.units + 50n * power(r.scale)) / (100n * power(r.scale));
const abs = n => n < 0n ? -n : n;
function amountTax(c, base, percentage, informed, field) {
  const calculated = calcRate(base, percentage), given = money(c, informed, field, false);
  c.need(given === null || abs(given - calculated) <= 1n && (given !== 0n || calculated === 0n), field, "O valor informado em " + field + " diverge da base e da alíquota.");
  return given ?? calculated;
}
function nonzero(v) { const d = parseDecimal(v); return d ? d.units !== 0n : supplied(v) && !["Não", "Nao", "false", "Não tributado"].includes(str(v)); }
function rejectValues(c, group, prefix, fields, explanation) {
  for (const key of fields) if (nonzero(group?.[key])) invalid("detalhes." + prefix + "." + key, explanation, c.item);
}
function rejectUnknown(c, group, prefix, allowed) {
  if (!group) return;
  c.need(object(group), "detalhes." + prefix, "Grupo fiscal inválido: " + prefix + ".");
  for (const [key, val] of Object.entries(group)) if (!allowed.has(key) && nonzero(val)) invalid("detalhes." + prefix + "." + key, "O campo " + key + " não possui geração fiscal neste perfil. Confira a tributação antes de enviar.", c.item);
}
function date(c, raw, field, required = true) {
  if (!supplied(raw) && !required) return "";
  const s = c.code(raw, field, /^\d{4}-\d{2}-\d{2}$/);
  const parsed = new Date(s + "T12:00:00Z");
  c.need(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === s, field, "Data inválida em " + field + "."); return s;
}
function stamp(c, d, agora) {
  const day = date(c, d.emissao, "emissao");
  let time = str(d.horaEmissao);
  if (!time && agora != null) {
    const now = new Date(agora); c.need(Number.isFinite(now.getTime()), "horaEmissao", "Hora de emissão indisponível.");
    time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(now);
  }
  c.need(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time), "horaEmissao", "Informe a hora de emissão.");
  return day + "T" + (time.length === 5 ? time + ":00" : time) + "-03:00";
}
function nationalDocument(c, raw, field) {
  c.need(/^[\d.\-/\s]+$/.test(str(raw)), field, "Informe um CPF ou CNPJ numérico, com ou sem pontuação, em " + field + ".");
  const d = digits(raw); c.need(/^\d{11}$|^\d{14}$/.test(d) && !/^(\d)\1+$/.test(d), field, "Informe CPF ou CNPJ nacional válido em " + field + ".");
  const weights = d.length === 14 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [10, 9, 8, 7, 6, 5, 4, 3, 2];
  const check = (body, w) => { const mod = [...body].reduce((sum, n, i) => sum + Number(n) * w[i], 0) % 11; return String(mod < 2 ? 0 : 11 - mod); };
  const first = check(d.slice(0, -2), weights), nextWeights = d.length === 14 ? [6, ...weights] : [11, ...weights];
  c.need(d.slice(-2) === first + check(d.slice(0, -2) + first, nextWeights), field, "Dígitos verificadores inválidos em " + field + "."); return d;
}
function xmlWriter() {
  const doc = new DOMImplementation().createDocument(NS, "NFe", null), root = doc.documentElement;
  const add = (parent, name, text) => { const e = doc.createElementNS(NS, name); if (text != null) e.appendChild(doc.createTextNode(String(text))); parent.appendChild(e); return e; };
  const opt = (parent, name, text) => supplied(text) ? add(parent, name, text) : null;
  return { doc, root, add, opt };
}
function parseJSON(c, raw, campo, fallback) {
  if (raw == null || raw === "") return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { invalid(campo, "Converta os dados de " + campo + " para os campos do formulário antes de emitir.", c.item); }
}
export function ratearCentavos(total, pesos) {
  if (typeof total !== "bigint" || total < 0n || !pesos.length || pesos.some(n => typeof n !== "bigint" || n < 0n)) throw Error("Rateio inválido.");
  const sum = pesos.reduce((a, b) => a + b, 0n);
  if (!total) return pesos.map(() => 0n);
  if (!sum) throw Error("Não é possível distribuir ajustes sem valor de produtos.");
  const amounts = pesos.map(p => total * p / sum);
  let remainder = total - amounts.reduce((a, b) => a + b, 0n);
  const ranking = pesos.map((p, i) => ({ i, remainder: total * p % sum })).sort((a, b) => a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; remainder > 0n; i++, remainder--) amounts[ranking[i].i]++;
  return amounts;
}
function notes(group) { return [str(group?.complemento)].filter(Boolean); }
const ICMS_FIELDS = new Set(["modalidadeBase", "presumido", "aliquota", "valor", "posicaoAliquota", "fcpAliquota", "fcpValor", "creditoPresumido", "base", "reducaoBase", "baseST", "aliquotaST", "valorST", "mva", "fcpSTAliquota", "fcpSTValor", "complemento", "fisco"]);
function icmsXml(w, parent, item, crt, c) {
  const g = item.detalhes?.icms || {}, tax = { base: 0n, valor: 0n, stBase: 0n, st: 0n, fcp: 0n, fcpST: 0n, desonerado: 0n };
  rejectUnknown(c, g, "icms", ICMS_FIELDS);
  rejectValues(c, g, "icms", ["presumido", "posicaoAliquota", "creditoPresumido"], "O crédito presumido ou a posição de alíquota exigem um perfil fiscal específico antes do envio.");
  const origin = c.code(item.origem, "origem", /^[0-8]$/), cst = c.code(item.cst, "cst", /^\d{2,3}$/), simple = ["1", "4"].includes(crt);
  c.need(simple ? cst.length === 3 : cst.length === 2, "cst", "A situação tributária do ICMS não corresponde ao regime tributário do emitente.");
  const supported = simple ? ["102", "103", "300", "400", "500", "900"] : ["00", "20", "40", "41", "50", "60", "90"];
  c.need(supported.includes(cst), "cst", "O CST/CSOSN " + cst + " exige campos específicos ainda não preenchidos neste perfil de emissão. Confira a tributação do item.");
  rejectValues(c, g, "icms", ["baseST", "aliquotaST", "valorST", "mva", "fcpSTAliquota", "fcpSTValor"], "ICMS por substituição tributária exige modalidade e bases próprias. Complete esse perfil antes do envio.");
  const name = simple ? (["102", "103", "300", "400"].includes(cst) ? "ICMSSN102" : "ICMSSN" + cst) : (["40", "41", "50"].includes(cst) ? "ICMS40" : "ICMS" + cst);
  const node = w.add(w.add(parent, "ICMS"), name);
  w.add(node, "orig", origin); w.add(node, simple ? "CSOSN" : "CST", cst);
  const taxed = ["00", "20"].includes(cst) || ["90", "900"].includes(cst) && ["base", "aliquota", "valor", "modalidadeBase"].some(k => supplied(g[k]));
  if (!taxed) {
    rejectValues(c, g, "icms", ["base", "aliquota", "valor", "reducaoBase", "fcpAliquota", "fcpValor"], "Há ICMS destacado em um CST/CSOSN sem destaque neste perfil. Confira os valores do item.");
    return tax;
  }
  const mode = c.code(g.modalidadeBase, "detalhes.icms.modalidadeBase", /^[0-3]$/);
  const bc = money(c, g.base, "detalhes.icms.base"), r = rate(c, g.aliquota, "detalhes.icms.aliquota"), val = amountTax(c, bc, r, g.valor, "detalhes.icms.valor");
  w.add(node, "modBC", mode);
  if (cst === "20") w.add(node, "pRedBC", fixed(scaled(rate(c, g.reducaoBase, "detalhes.icms.reducaoBase"), 4), 4));
  else if (!["90", "900"].includes(cst)) rejectValues(c, g, "icms", ["reducaoBase"], "Redução de base incompatível com o CST selecionado.");
  w.add(node, "vBC", fixed(bc));
  if (["90", "900"].includes(cst) && supplied(g.reducaoBase)) w.add(node, "pRedBC", fixed(scaled(rate(c, g.reducaoBase, "detalhes.icms.reducaoBase"), 4), 4));
  w.add(node, "pICMS", fixed(scaled(r, 4), 4)); w.add(node, "vICMS", fixed(val));
  tax.base = bc; tax.valor = val;
  if (["fcpAliquota", "fcpValor"].some(k => nonzero(g[k]))) {
    c.need(cst === "00", "detalhes.icms.fcpAliquota", "FCP neste CST exige base própria, ainda não informada no item.");
    const fcpR = rate(c, g.fcpAliquota, "detalhes.icms.fcpAliquota"), fcpV = amountTax(c, bc, fcpR, g.fcpValor, "detalhes.icms.fcpValor");
    w.add(node, "pFCP", fixed(scaled(fcpR, 4), 4)); w.add(node, "vFCP", fixed(fcpV)); tax.fcp = fcpV;
  }
  return tax;
}
function ipiXml(w, parent, item, tributary, c) {
  const g = item.detalhes?.ipi || {};
  rejectUnknown(c, g, "ipi", new Set(["cst", "percentualBase", "base", "aliquota", "valor", "valorFixoUnitario", "classeEnquadramento", "codigoEnquadramento", "excecaoTIPI", "complemento", "fisco"]));
  // percentualBase é memória do editor, sem tag própria na NF-e. A base fiscal
  // explícita é a autoridade; não se presume sua composição ou suas exclusões.
  if (supplied(g.percentualBase)) rate(c, g.percentualBase, "detalhes.ipi.percentualBase");
  if (!supplied(g.cst)) { rejectValues(c, g, "ipi", ["base", "aliquota", "valor", "valorFixoUnitario", "percentualBase", "classeEnquadramento", "codigoEnquadramento"], "Informe o CST e o enquadramento do IPI antes de destacar valores."); return 0n; }
  const cst = c.code(g.cst, "detalhes.ipi.cst", /^(?:50|51|52|53|54|55|99)$/), enq = c.code(g.codigoEnquadramento, "detalhes.ipi.codigoEnquadramento", /^\d{3}$/);
  c.need(!supplied(g.classeEnquadramento), "detalhes.ipi.classeEnquadramento", "Classe de enquadramento de IPI exige perfil específico; utilize o código de enquadramento aplicável.");
  const group = w.add(parent, "IPI"); w.add(group, "cEnq", enq);
  const taxable = ["50", "99"].includes(cst), node = w.add(group, taxable ? "IPITrib" : "IPINT"); w.add(node, "CST", cst);
  if (!taxable) { rejectValues(c, g, "ipi", ["base", "aliquota", "valor", "valorFixoUnitario"], "Há valor de IPI em uma situação sem destaque de IPI."); return 0n; }
  let val;
  if (nonzero(g.valorFixoUnitario)) {
    rejectValues(c, g, "ipi", ["base", "aliquota"], "Selecione uma única modalidade de cálculo do IPI: percentual ou valor por unidade.");
    const unit = c.decimal(g.valorFixoUnitario, "detalhes.ipi.valorFixoUnitario", 4), expected = multiplyCents(tributary.qty, unit);
    val = money(c, g.valor, "detalhes.ipi.valor", false) ?? expected; c.need(abs(val - expected) <= 1n && (val !== 0n || expected === 0n), "detalhes.ipi.valor", "O IPI diverge da quantidade tributável e do valor por unidade.");
    w.add(node, "qUnid", fixed(scaled(tributary.qty, 4), 4)); w.add(node, "vUnid", fixed(scaled(unit, 4), 4));
  } else {
    const bc = money(c, g.base, "detalhes.ipi.base"), r = rate(c, g.aliquota, "detalhes.ipi.aliquota"); val = amountTax(c, bc, r, g.valor, "detalhes.ipi.valor");
    w.add(node, "vBC", fixed(bc)); w.add(node, "pIPI", fixed(scaled(r, 4), 4));
  }
  w.add(node, "vIPI", fixed(val)); return val;
}
function contributionXml(w, parent, item, key, tributary, c) {
  const g = item.detalhes?.[key] || {}, label = key.toUpperCase();
  rejectUnknown(c, g, key, new Set(["cst", "percentualBase", "base", "aliquota", "valor", "valorFixo", "complemento", "fisco"]));
  // Também não transforma o percentual-base/presumido da interface em uma
  // base legal: somente a base em reais, confirmada no item, entra no XML.
  if (supplied(g.percentualBase)) rate(c, g.percentualBase, "detalhes." + key + ".percentualBase");
  const cst = c.code(g.cst, "detalhes." + key + ".cst", /^(?:01|02|03|04|05|06|07|08|09|49|99)$/);
  const group = w.add(parent, label), nt = ["04", "05", "06", "07", "08", "09"].includes(cst), fixedMode = cst === "03" || ["49", "99"].includes(cst) && nonzero(g.valorFixo);
  const node = w.add(group, label + (nt ? "NT" : ["01", "02"].includes(cst) ? "Aliq" : cst === "03" ? "Qtde" : "Outr")); w.add(node, "CST", cst);
  if (nt) { rejectValues(c, g, key, ["base", "aliquota", "valor", "valorFixo"], "Há contribuição destacada em uma situação sem destaque de " + label + "."); return 0n; }
  let val;
  if (fixedMode) {
    rejectValues(c, g, key, ["base", "aliquota"], "Informe somente a modalidade por quantidade para " + label + ".");
    const unit = c.decimal(g.valorFixo, "detalhes." + key + ".valorFixo", 4), expected = multiplyCents(tributary.qty, unit);
    val = money(c, g.valor, "detalhes." + key + ".valor", false) ?? expected;
    c.need(abs(val - expected) <= 1n && (val !== 0n || expected === 0n), "detalhes." + key + ".valor", "O valor de " + label + " diverge da quantidade tributável e do valor fixo.");
    w.add(node, "qBCProd", fixed(scaled(tributary.qty, 4), 4)); w.add(node, "vAliqProd", fixed(scaled(unit, 4), 4));
  } else {
    c.need(!nonzero(g.valorFixo), "detalhes." + key + ".valorFixo", "Valor fixo incompatível com o CST de " + label + ".");
    const bc = money(c, g.base, "detalhes." + key + ".base"), r = rate(c, g.aliquota, "detalhes." + key + ".aliquota"); val = amountTax(c, bc, r, g.valor, "detalhes." + key + ".valor");
    w.add(node, "vBC", fixed(bc)); w.add(node, "p" + label, fixed(scaled(r, 4), 4));
  }
  w.add(node, "v" + label, fixed(val)); return val;
}
function rtcXml(w, parent, item, c) {
  const ib = item.detalhes?.ibs || {}, cb = item.detalhes?.cbs || {}, selective = item.detalhes?.is || {};
  rejectUnknown(c, ib, "ibs", new Set(["cst", "classificacao", "base", "aliquotaUF", "valorUF", "percentualCashbackUF", "valorCashbackUF", "aliquotaMunicipal", "valorMunicipal", "percentualCashbackMunicipal", "valorCashbackMunicipal", "complemento", "fisco"]));
  rejectUnknown(c, cb, "cbs", new Set(["cst", "classificacao", "base", "aliquota", "valor", "percentualCashback", "valorCashback", "complemento", "fisco"]));
  for (const [key, v] of Object.entries(selective)) if (!["complemento", "fisco"].includes(key) && (nonzero(v) || ["cst", "classificacao"].includes(key) && supplied(v))) invalid("detalhes.is." + key, "Imposto Seletivo exige perfil e enquadramento específicos. Complete a configuração fiscal antes de emitir.", c.item);
  rejectValues(c, ib, "ibs", ["percentualCashbackUF", "valorCashbackUF", "percentualCashbackMunicipal", "valorCashbackMunicipal"], "Cashback de IBS não pode ser convertido automaticamente em diferimento ou devolução de tributos no XML.");
  rejectValues(c, cb, "cbs", ["percentualCashback", "valorCashback"], "Cashback de CBS não pode ser enviado como devolução ou diferimento neste modelo de NF-e.");
  const any = [ib, cb].some(g => Object.entries(g).some(([k, v]) => !["complemento", "fisco"].includes(k) && (nonzero(v) || ["cst", "classificacao"].includes(k) && supplied(v))));
  if (!any) return null;
  const cst = c.code(ib.cst, "detalhes.ibs.cst", /^\d{3}$/), classification = c.code(ib.classificacao, "detalhes.ibs.classificacao", /^\d{6}$/);
  c.need(cst === str(cb.cst) && classification === str(cb.classificacao), "detalhes.cbs.cst", "IBS e CBS precisam ter o mesmo CST e a mesma classificação tributária.");
  c.need(cst === "000" && classification === "000001", "detalhes.ibs.classificacao", "Esta classificação de IBS/CBS exige grupos específicos ainda não configurados. O perfil atual atende 000/000001 com tributação integral explicitada.");
  const base = money(c, ib.base, "detalhes.ibs.base"), cbsBase = money(c, cb.base, "detalhes.cbs.base");
  c.need(base === cbsBase, "detalhes.cbs.base", "A base de IBS e CBS deve ser a mesma.");
  const ufRate = rate(c, ib.aliquotaUF, "detalhes.ibs.aliquotaUF"), municipalRate = rate(c, ib.aliquotaMunicipal, "detalhes.ibs.aliquotaMunicipal"), cbsRate = rate(c, cb.aliquota, "detalhes.cbs.aliquota");
  const uf = amountTax(c, base, ufRate, ib.valorUF, "detalhes.ibs.valorUF"), municipal = amountTax(c, base, municipalRate, ib.valorMunicipal, "detalhes.ibs.valorMunicipal"), cbs = amountTax(c, base, cbsRate, cb.valor, "detalhes.cbs.valor");
  const node = w.add(parent, "IBSCBS"); w.add(node, "CST", cst); w.add(node, "cClassTrib", classification);
  const main = w.add(node, "gIBSCBS"); w.add(main, "vBC", fixed(base));
  const ufNode = w.add(main, "gIBSUF"); w.add(ufNode, "pIBSUF", fixed(scaled(ufRate, 4), 4)); w.add(ufNode, "vIBSUF", fixed(uf));
  const munNode = w.add(main, "gIBSMun"); w.add(munNode, "pIBSMun", fixed(scaled(municipalRate, 4), 4)); w.add(munNode, "vIBSMun", fixed(municipal));
  w.add(main, "vIBS", fixed(uf + municipal));
  const cbsNode = w.add(main, "gCBS"); w.add(cbsNode, "pCBS", fixed(scaled(cbsRate, 4), 4)); w.add(cbsNode, "vCBS", fixed(cbs));
  return { base, uf, municipal, cbs, ibs: uf + municipal };
}
function emitter(c, raw, cnpj, regime) {
  let doc;
  try { doc = parseXml(raw); } catch { invalid("emitente", "Cadastro fiscal do emitente indisponível. Confira o perfil da empresa antes de emitir."); }
  const node = doc.documentElement, address = one(node, "enderEmit");
  c.need(node.localName === "emit" && node.namespaceURI === NS && value(node, "CNPJ") === cnpj && value(address, "UF") === "SP", "emitente", "O perfil do emitente precisa pertencer ao CNPJ configurado em São Paulo.");
  for (const key of ["xNome", "IE", "CRT"]) c.need(supplied(value(node, key)), "emitente." + key, "Complete " + key + " no cadastro fiscal do emitente.");
  for (const key of ["xLgr", "nro", "xBairro", "cMun", "xMun", "UF", "CEP"]) c.need(supplied(value(address, key)), "emitente." + key, "Complete o endereço fiscal do emitente (" + key + ").");
  const crt = c.code(value(node, "CRT"), "emitente.CRT", /^[1-4]$/);
  c.need(!supplied(regime) || str(regime).match(/^([1-4])(?:\s|\s*-|$)/)?.[1] === crt, "crt", "O regime tributário da nota diverge do cadastro fiscal do emitente.");
  c.need(/^35\d{5}$/.test(value(address, "cMun")), "emitente.cMun", "O município do emitente deve ser um código IBGE de São Paulo.");
  return { node, crt, municipality: value(address, "cMun") };
}
function recipient(w, inf, d, c) {
  c.need(!/estrangeir/i.test(str(d.pessoa)), "pessoa", "Destinatário estrangeiro exige o perfil de exportação, ainda não configurado neste fluxo.");
  const document = nationalDocument(c, d.documento, "documento"), name = c.text(d.cliente, "cliente", 60), uf = c.code(d.uf, "uf", /^[A-Z]{2}$/);
  c.need(Object.hasOwn(UFS, uf), "uf", "Selecione a UF do destinatário.");
  c.need(/^\d{7}$/.test(digits(d.codigoMunicipio)), "codigoMunicipio", "Informe o código IBGE de 7 dígitos do município do destinatário. Consulte pelo CEP na ficha da nota fiscal.");
   const city = c.code(digits(d.codigoMunicipio), "codigoMunicipio", /^\d{7}$/);
  c.need(city.startsWith(UFS[uf]), "codigoMunicipio", "O código IBGE não corresponde à UF do destinatário.");
  const node = w.add(inf, "dest"); w.add(node, document.length === 14 ? "CNPJ" : "CPF", document); w.add(node, "xNome", name);
  const address = w.add(node, "enderDest");
  w.add(address, "xLgr", c.text(d.endereco, "endereco", 60)); w.add(address, "nro", c.text(d.numeroEndereco, "numeroEndereco", 60));
  w.opt(address, "xCpl", c.text(d.complemento, "complemento", 60, false)); w.add(address, "xBairro", c.text(d.bairro, "bairro", 60));
  w.add(address, "cMun", city); w.add(address, "xMun", c.text(d.municipio, "municipio", 60)); w.add(address, "UF", uf);
  if (supplied(d.cep)) w.add(address, "CEP", c.code(digits(d.cep), "cep", /^\d{8}$/));
  w.add(address, "cPais", "1058"); w.add(address, "xPais", "BRASIL");
  if (supplied(d.fone)) w.add(address, "fone", c.code(digits(d.fone), "fone", /^\d{6,14}$/));
  const indicator = c.code(d.indicadorIE, "indicadorIE", /^[129]$/); w.add(node, "indIEDest", indicator);
  if (indicator === "1") w.add(node, "IE", c.code(digits(d.ie), "ie", /^\d{2,14}$/));
  else if (supplied(d.ie) && str(d.ie).toUpperCase() !== "ISENTO") w.add(node, "IE", c.code(digits(d.ie), "ie", /^\d{2,14}$/));
  if (supplied(d.im)) w.add(node, "IM", c.text(d.im, "im", 15));
  if (supplied(d.email)) { const email = c.text(d.email, "email", 60); c.need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "email", "Confira o e-mail do destinatário."); w.add(node, "email", email); }
  return { document, name, uf, indicator };
}
function commercialRows(c, d) {
  const items = parseJSON(c, d.itens, "itens", []);
  c.need(Array.isArray(items) && items.length > 0 && items.length <= 100, "itens", "Inclua de 1 a 100 itens estruturados para emitir a nota.");
  const rows = items.map((item, i) => {
    const x = context(i + 1); x.need(object(item), "itens", "Item inválido.");
    if (supplied(item.detalhes)) {
      x.need(object(item.detalhes), "detalhes", "Dados fiscais do item inválidos.");
      const groups = new Set(["versao", "dados", "icms", "ipi", "pis", "cofins", "importacao", "outros", "estoque", "retencoes", "is", "ibs", "cbs", "iss"]);
      for (const [key, group] of Object.entries(item.detalhes)) {
        x.need(groups.has(key) || !nonzero(group), "detalhes." + key, "Grupo fiscal ainda não suportado para geração: " + key + ".");
        if (groups.has(key) && key !== "versao") x.need(object(group), "detalhes." + key, "Dados do grupo " + key + " inválidos.");
      }
    }
    x.need(!/servi[cç]o/i.test(str(item.tipo)), "tipo", "Serviços devem seguir o emissor de NFS-e; este fluxo gera NF-e de produtos.");
    x.need(item.detalhes?.dados?.faturado !== false && item.detalhes?.dados?.faturado !== "false", "detalhes.dados.faturado", "Este item está marcado como não faturado. Confira sua inclusão no total antes de emitir.");
    const quantity = x.decimal(item.quantidade, "quantidade", 4), price = x.decimal(item.preco, "preco", 10);
    x.need(quantity.units > 0n && quantity.text.split(".")[0].length <= 11, "quantidade", "A quantidade precisa ser positiva e ter até 11 dígitos inteiros.");
    x.need(price.text.split(".")[0].length <= 11, "preco", "O preço unitário excede o limite fiscal.");
    const gross = multiplyCents(quantity, price); x.need(gross <= 999999999999999n, "preco", "O total do item excede o limite fiscal.");
    const storedGross = money(x, item.detalhes?.dados?.valorTotal, "detalhes.dados.valorTotal", false);
    x.need(storedGross === null || storedGross === gross, "detalhes.dados.valorTotal", "O total do item não corresponde à quantidade e ao preço unitário. Reabra o item para recalcular.");
    return { item, c: x, quantity, price, gross, freight: money(x, item.detalhes?.dados?.frete, "detalhes.dados.frete", false) ?? 0n,
      discount: money(x, item.detalhes?.dados?.desconto, "detalhes.dados.desconto", false) ?? 0n, expenses: money(x, item.detalhes?.outros?.valorOutrasDespesas, "detalhes.outros.valorOutrasDespesas", false) ?? 0n, insurance: 0n };
  });
  const allocations = [["frete", "freight"], ["seguro", "insurance"], ["outras", "expenses"], ["desconto", "discount"]];
  for (const [field, key] of allocations) {
    const additional = money(c, d[field], field, false) ?? 0n;
    c.need(!additional || rows.some(r => r.gross > 0n), field, "Não é possível ratear ajustes sem valor de produtos.");
    const parts = ratearCentavos(additional, rows.map(r => r.gross)); rows.forEach((r, i) => { r[key] += parts[i]; });
  }
  for (const r of rows) {
    r.c.need(r.discount <= r.gross, "detalhes.dados.desconto", "O desconto do item, incluindo o rateio, supera o valor do produto.");
    if (r.discount > 0n) r.c.need(!supplied(r.item.detalhes?.dados?.tipoDesconto) || r.item.detalhes.dados.tipoDesconto === "Incondicional", "detalhes.dados.tipoDesconto", "Desconto condicional não pode ser enviado como desconto incondicional no XML.");
  }
  return rows;
}
function tributary(item, row) {
  const c = row.c, g = item.detalhes?.outros || {}, has = ["unidadeTributaria", "quantidadeTributaria", "valorUnitarioTributario"].some(k => supplied(g[k]));
  if (!has) return { unit: c.text(item.unidade, "unidade", 6), qty: row.quantity, price: row.price };
  for (const [key, label] of [["unidadeTributaria", "unidade tributária"], ["quantidadeTributaria", "quantidade tributária"], ["valorUnitarioTributario", "valor unitário tributário"]]) {
    c.need(supplied(g[key]), "detalhes.outros." + key, "Informe " + label + " na aba Outros do item, ou limpe os três campos tributários para utilizar a unidade e os valores comerciais.");
  }
  const unit = c.text(g.unidadeTributaria, "detalhes.outros.unidadeTributaria", 6), qty = c.decimal(g.quantidadeTributaria, "detalhes.outros.quantidadeTributaria", 4), price = c.decimal(g.valorUnitarioTributario, "detalhes.outros.valorUnitarioTributario", 10);
  c.need(qty.units > 0n && qty.text.split(".")[0].length <= 11 && price.text.split(".")[0].length <= 11, "detalhes.outros.quantidadeTributaria", "Confira os limites da unidade tributária.");
  c.need(abs(multiplyCents(qty, price) - row.gross) <= 1n, "detalhes.outros.valorUnitarioTributario", "A quantidade e o valor unitário tributáveis divergem do valor comercial do produto.");
  return { unit, qty, price };
}
function gtin(c, v, field) {
  if (!supplied(v)) return "SEM GTIN";
  const s = str(v).toUpperCase(); c.need(s === "SEM GTIN" || /^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(s), field, "Informe um GTIN válido ou SEM GTIN."); return s;
}
function productXml(w, inf, row, index, uf, d) {
  const { item, c } = row, details = item.detalhes || {}, basic = details.dados || {}, other = details.outros || {}, stock = details.estoque || {}, imp = details.importacao || {};
  rejectUnknown(c, basic, "dados", new Set(["valorTotal", "frete", "desconto", "tipoDesconto", "natureza", "gtin", "gtinTributario", "codigoBarras", "codigoBarrasTributario", "volumes", "faturado", "informacoes", "complemento", "fisco"]));
  rejectUnknown(c, other, "outros", new Set(["presumidoPisCofins", "aliquotaFunrural", "tipoItem", "baseComissao", "aliquotaComissao", "valorComissao", "numeroPedidoCompra", "itemPedidoCompra", "percentualIBPT", "valorAproximadoTributos", "unidadeTributaria", "quantidadeTributaria", "valorUnitarioTributario", "valorOutrasDespesas", "chaveReferencia", "numeroReferencia", "serieReferencia", "itemReferencia"]));
  rejectUnknown(c, stock, "estoque", new Set(["codigoFornecedor", "escalaRelevante", "lote", "fabricacao", "validade", "agregacao"]));
  for (const [key, v] of Object.entries(imp)) if ((key === "situacao" && str(v) === "Tributado") || key !== "situacao" && nonzero(v)) invalid("detalhes.importacao." + key, "A operação de importação exige o grupo DI/DUIMP completo. Use um perfil de importação antes de transmitir.", c.item);
  rejectValues(c, other, "outros", ["aliquotaFunrural", "chaveReferencia", "numeroReferencia", "serieReferencia", "itemReferencia"], "Este campo exige um grupo fiscal específico ainda não configurado para geração direta.");
  c.need(!Object.entries(details.iss || {}).some(([k, v]) => !["complemento", "fisco"].includes(k) && nonzero(v)), "detalhes.iss", "ISS não pode ser misturado ao perfil de NF-e de produtos.");
  const desc = c.text(item.descricao, "descricao", 120), code = c.text(item.codigo, "codigo", 60), unit = c.text(item.unidade, "unidade", 6);
  const ncm = c.code(digits(item.ncm), "ncm", /^\d{8}$/), cfop = c.code(item.cfop, "cfop", /^[56]\d{3}$/);
  c.need(!/^0+$/.test(ncm), "ncm", "Informe o NCM do produto.");
  c.need(cfop[0] === (uf === "SP" ? "5" : "6"), "cfop", "O CFOP não corresponde à operação interna ou interestadual deste destinatário.");
  const det = w.add(inf, "det"); det.setAttribute("nItem", String(index + 1));
  const prod = w.add(det, "prod"); w.add(prod, "cProd", code); w.add(prod, "cEAN", gtin(c, basic.gtin, "detalhes.dados.gtin"));
  if (supplied(basic.codigoBarras)) w.add(prod, "cBarra", c.text(basic.codigoBarras, "detalhes.dados.codigoBarras", 30));
  w.add(prod, "xProd", desc); w.add(prod, "NCM", ncm);
  if (supplied(item.cest)) w.add(prod, "CEST", c.code(digits(item.cest), "cest", /^\d{7}$/));
  if (supplied(stock.escalaRelevante)) {
    c.need(stock.escalaRelevante === "S", "detalhes.estoque.escalaRelevante", "Escala não relevante exige o CNPJ do fabricante, ainda não informado neste item.");
    c.need(supplied(item.cest), "cest", "Informe o CEST antes de indicar a escala relevante."); w.add(prod, "indEscala", "S");
  }
  if (nonzero(details.ipi?.excecaoTIPI)) w.add(prod, "EXTIPI", c.code(details.ipi.excecaoTIPI, "detalhes.ipi.excecaoTIPI", /^\d{2,3}$/));
  w.add(prod, "CFOP", cfop); w.add(prod, "uCom", unit); w.add(prod, "qCom", fixed(scaled(row.quantity, 4), 4)); w.add(prod, "vUnCom", fixed(scaled(row.price, 10), 10)); w.add(prod, "vProd", fixed(row.gross));
  const tr = tributary(item, row); w.add(prod, "cEANTrib", gtin(c, basic.gtinTributario || basic.gtin, "detalhes.dados.gtinTributario"));
  if (supplied(basic.codigoBarrasTributario)) w.add(prod, "cBarraTrib", c.text(basic.codigoBarrasTributario, "detalhes.dados.codigoBarrasTributario", 30));
  w.add(prod, "uTrib", tr.unit); w.add(prod, "qTrib", fixed(scaled(tr.qty, 4), 4)); w.add(prod, "vUnTrib", fixed(scaled(tr.price, 10), 10));
  for (const [key, tag] of [["freight", "vFrete"], ["insurance", "vSeg"], ["discount", "vDesc"], ["expenses", "vOutro"]]) if (row[key] > 0n) w.add(prod, tag, fixed(row[key]));
  w.add(prod, "indTot", "1");
  if (supplied(other.numeroPedidoCompra)) w.add(prod, "xPed", c.text(other.numeroPedidoCompra, "detalhes.outros.numeroPedidoCompra", 15));
  if (supplied(other.itemPedidoCompra)) w.add(prod, "nItemPed", c.code(other.itemPedidoCompra, "detalhes.outros.itemPedidoCompra", /^\d{1,6}$/));
  if (["lote", "fabricacao", "validade", "agregacao"].some(k => supplied(stock[k]))) {
    c.need(row.quantity.text.split(".")[0].length <= 8 && (row.quantity.scale <= 3 || row.quantity.units % power(row.quantity.scale - 3) === 0n), "detalhes.estoque.lote", "O lote aceita quantidade com até 8 dígitos inteiros e 3 casas decimais; confira a quantidade do item.");
    const trace = w.add(prod, "rastro"); w.add(trace, "nLote", c.text(stock.lote, "detalhes.estoque.lote", 20)); w.add(trace, "qLote", fixed(scaled(row.quantity, 3), 3));
    const made = date(c, stock.fabricacao, "detalhes.estoque.fabricacao"), expires = date(c, stock.validade, "detalhes.estoque.validade");
    c.need(made <= expires, "detalhes.estoque.validade", "A validade do lote não pode ser anterior à fabricação.");
    w.add(trace, "dFab", made); w.add(trace, "dVal", expires); if (supplied(stock.agregacao)) w.add(trace, "cAgreg", c.text(stock.agregacao, "detalhes.estoque.agregacao", 20));
  }
  const tax = w.add(det, "imposto");
  const ibpt = money(c, other.valorAproximadoTributos, "detalhes.outros.valorAproximadoTributos", false);
  c.need(ibpt !== null || !nonzero(other.percentualIBPT), "detalhes.outros.valorAproximadoTributos", "Informe o valor aproximado dos tributos correspondente ao percentual IBPT.");
  if (ibpt !== null) w.add(tax, "vTotTrib", fixed(ibpt));
  return { det, tax, tributary: tr, ibpt: ibpt ?? 0n, desc, code, unit, cfop };
}
function itemNotes(w, det, item, c, d) {
  const ds = item.detalhes || {}, pieces = [str(ds.dados?.informacoes), str(ds.dados?.complemento)];
  if (nonzero(ds.dados?.volumes)) pieces.push("Volumes do item: " + c.code(ds.dados.volumes, "detalhes.dados.volumes", /^\d{1,15}$/));
  if (supplied(ds.dados?.natureza) && str(ds.dados.natureza).toLocaleLowerCase() !== str(d.natureza).toLocaleLowerCase()) pieces.push("Natureza do item: " + str(ds.dados.natureza));
  for (const group of ["icms", "ipi", "pis", "cofins", "retencoes", "is", "ibs", "cbs"]) pieces.push(...notes(ds[group]));
  const note = pieces.filter(Boolean).join("; "); if (note) w.add(det, "infAdProd", c.text(note, "informacoesDoItem", 500));
}
function retentions(c, d, rows) {
  const header = parseJSON(c, d.retencoesInformadas, "retencoesInformadas", {}); c.need(object(header), "retencoesInformadas", "Totais de retenções inválidos.");
  const values = {}, mapping = { "PIS retido": "vRetPIS", "COFINS retido": "vRetCOFINS", "CSLL retida": "vRetCSLL", "Base IRRF": "vBCIRRF", IRRF: "vIRRF", "Base Previdência": "vBCRetPrev", "Previdência retida": "vRetPrev" };
  for (const [key, field] of Object.entries(mapping)) values[field] = money(c, header[key], "retencoesInformadas." + key, false);
  const sums = { vRetCSLL: null, vBCIRRF: null, vIRRF: null };
  for (const row of rows) {
    const g = row.item.detalhes?.retencoes || {}, x = row.c;
    rejectUnknown(x, g, "retencoes", new Set(["reterCSRF", "aliquotaCSLL", "valorCSLL", "reterIR", "baseIRCSLL", "aliquotaIR", "valorIR", "complemento", "fisco"]));
    let csll = money(x, g.valorCSLL, "detalhes.retencoes.valorCSLL", false);
    const base = money(x, g.baseIRCSLL, "detalhes.retencoes.baseIRCSLL", false), ir = money(x, g.valorIR, "detalhes.retencoes.valorIR", false);
    if (nonzero(g.aliquotaCSLL) || g.reterCSRF === "Sim" && supplied(g.aliquotaCSLL)) {
      x.need(base !== null && g.reterCSRF === "Sim", "detalhes.retencoes.baseIRCSLL", "Informe a base e marque a retenção de CSRF para calcular CSLL.");
      csll = amountTax(x, base, rate(x, g.aliquotaCSLL, "detalhes.retencoes.aliquotaCSLL"), g.valorCSLL, "detalhes.retencoes.valorCSLL");
    }
    x.need(g.reterCSRF !== "Sim" || csll !== null, "detalhes.retencoes.valorCSLL", "Confira o valor da CSLL ou informe base e alíquota ao selecionar retenção de CSRF.");
    if (csll !== null) { x.need(!csll || g.reterCSRF === "Sim", "detalhes.retencoes.reterCSRF", "Marque a retenção de CSRF para informar CSLL retida."); sums.vRetCSLL = (sums.vRetCSLL ?? 0n) + csll; }
    if (ir > 0n || nonzero(g.aliquotaIR) || g.reterIR === "Sim") {
      x.need(base !== null && g.reterIR === "Sim", "detalhes.retencoes.baseIRCSLL", "Informe a base e marque a retenção de IR.");
      const r = rate(x, g.aliquotaIR, "detalhes.retencoes.aliquotaIR"), amount = amountTax(x, base, r, g.valorIR, "detalhes.retencoes.valorIR");
      sums.vBCIRRF = (sums.vBCIRRF ?? 0n) + base; sums.vIRRF = (sums.vIRRF ?? 0n) + amount;
    }
  }
  for (const key of Object.keys(sums)) if (sums[key] !== null) { c.need(values[key] === null || values[key] === sums[key], "retencoesInformadas", "As retenções do cabeçalho divergem da soma dos itens."); values[key] = sums[key]; }
  c.need(!(values.vIRRF > 0n) || values.vBCIRRF > 0n, "retencoesInformadas.Base IRRF", "Informe a base do IRRF destacado.");
  c.need(!(values.vRetPrev > 0n) || values.vBCRetPrev > 0n, "retencoesInformadas.Base Previdência", "Informe a base da Previdência retida.");
  for (const [k, v] of Object.entries(header)) if (!Object.hasOwn(mapping, k) && nonzero(v)) invalid("retencoesInformadas." + k, "Retenção não suportada neste perfil: " + k + ".");
  return values;
}
function transport(w, inf, d, c) {
  const node = w.add(inf, "transp"), mode = c.code(d.modalidadeFrete, "modalidadeFrete", /^[012349]$/); w.add(node, "modFrete", mode);
  if (["nomeTransportadora", "documentoTransportadora", "ieTransportadora", "enderecoTransportadora", "municipioTransportadora", "ufTransportadora"].some(k => supplied(d[k]))) {
    c.need(mode !== "9", "modalidadeFrete", "Há dados de transportadora, mas a modalidade indica ausência de transporte.");
    const carrier = w.add(node, "transporta");
    if (supplied(d.documentoTransportadora)) { const doc = nationalDocument(c, d.documentoTransportadora, "documentoTransportadora"); w.add(carrier, doc.length === 14 ? "CNPJ" : "CPF", doc); }
    if (supplied(d.nomeTransportadora)) w.add(carrier, "xNome", c.text(d.nomeTransportadora, "nomeTransportadora", 60));
    if (supplied(d.ieTransportadora)) w.add(carrier, "IE", str(d.ieTransportadora).toUpperCase() === "ISENTO" ? "ISENTO" : c.code(digits(d.ieTransportadora), "ieTransportadora", /^\d{2,14}$/));
    w.opt(carrier, "xEnder", c.text(d.enderecoTransportadora, "enderecoTransportadora", 60, false)); w.opt(carrier, "xMun", c.text(d.municipioTransportadora, "municipioTransportadora", 60, false));
    if (supplied(d.ufTransportadora)) { const uf = c.code(d.ufTransportadora, "ufTransportadora", /^[A-Z]{2}$/); c.need(Object.hasOwn(UFS, uf), "ufTransportadora", "UF da transportadora inválida."); w.add(carrier, "UF", uf); }
  }
  if (supplied(d.placa) || supplied(d.ufVeiculo) || supplied(d.rntc)) {
    c.need(mode !== "9", "modalidadeFrete", "Há veículo informado para uma operação sem transporte.");
    const vehicle = w.add(node, "veicTransp"); w.add(vehicle, "placa", c.code(str(d.placa).replace(/[^A-Za-z0-9]/g, "").toUpperCase(), "placa", /^[A-Z]{3}\d[A-Z0-9]\d{2}$/));
    const uf = c.code(d.ufVeiculo, "ufVeiculo", /^[A-Z]{2}$/); c.need(Object.hasOwn(UFS, uf), "ufVeiculo", "UF do veículo inválida."); w.add(vehicle, "UF", uf); if (supplied(d.rntc)) w.add(vehicle, "RNTC", c.text(d.rntc, "rntc", 20));
  }
  if (["volumeQuantidade", "especie", "marcaVolume", "volumeNumero", "pesoLiquido", "pesoBruto"].some(k => supplied(d[k]))) {
    const vol = w.add(node, "vol"); if (supplied(d.volumeQuantidade)) w.add(vol, "qVol", c.code(d.volumeQuantidade, "volumeQuantidade", /^\d{1,15}$/));
    w.opt(vol, "esp", c.text(d.especie, "especie", 60, false)); w.opt(vol, "marca", c.text(d.marcaVolume, "marcaVolume", 60, false)); w.opt(vol, "nVol", c.text(d.volumeNumero, "volumeNumero", 60, false));
    if (supplied(d.pesoLiquido)) w.add(vol, "pesoL", fixed(scaled(c.decimal(d.pesoLiquido, "pesoLiquido", 3), 3), 3));
    if (supplied(d.pesoBruto)) w.add(vol, "pesoB", fixed(scaled(c.decimal(d.pesoBruto, "pesoBruto", 3), 3), 3));
  }
}
function paymentCode(c, value, field) {
  const name = str(value).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const names = { "cartao de credito": "03", "cartao de debito": "04", dinheiro: "01", cheque: "02", boleto: "15", "boleto bancario": "15", deposito: "16", "deposito bancario": "16", pix: "17", transferencia: "18", "transferencia bancaria": "18", "sem pagamento": "90" };
  const code = names[name] || name.match(/^(01|02|15|16|17|18|90)(?:\s*-.*)?$/)?.[1];
  c.need(!!code, field, "Selecione uma forma de pagamento suportada: dinheiro, cheque, boleto, depósito, PIX, transferência ou sem pagamento."); return code;
}
function payments(w, inf, d, c, total, emissao, numero) {
  const raw = parseJSON(c, d.parcelas, "parcelas", []); c.need(Array.isArray(raw) && raw.length <= 120, "parcelas", "Confira as parcelas da nota.");
  const rows = raw.length ? raw.map((p, i) => {
    c.need(object(p), "parcelas", "Parcela inválida."); const val = money(c, p.valor, "parcelas." + (i + 1) + ".valor"), code = paymentCode(c, p.forma || d.pagamento, "parcelas." + (i + 1) + ".forma");
    const due = date(c, p.data || (raw.length === 1 ? d.vencimento : ""), "parcelas." + (i + 1) + ".data");
    c.need(due >= emissao.slice(0, 10), "parcelas." + (i + 1) + ".data", "O vencimento da parcela é anterior à emissão."); c.need(code !== "90", "parcelas", "Operação sem pagamento não deve possuir parcelas.");
    return { val, code, due, observation: str(p.observacao) };
  }) : [{ val: total, code: paymentCode(c, d.pagamento, "pagamento"), due: date(c, d.vencimento, "vencimento", false) }];
  const noPay = rows.length === 1 && rows[0].code === "90";
  c.need(rows.every(p => !p.due || p.due >= emissao.slice(0, 10)), "vencimento", "O vencimento é anterior à emissão.");
  c.need(noPay || rows.reduce((sum, p) => sum + p.val, 0n) === total, "parcelas", "A soma dos pagamentos precisa corresponder ao total da nota.");
  if (raw.length) {
    const cobr = w.add(inf, "cobr"), fat = w.add(cobr, "fat"); w.add(fat, "nFat", String(numero)); w.add(fat, "vOrig", fixed(total)); w.add(fat, "vDesc", "0.00"); w.add(fat, "vLiq", fixed(total));
    rows.forEach((p, i) => { const dup = w.add(cobr, "dup"); w.add(dup, "nDup", String(i + 1).padStart(3, "0")); w.add(dup, "dVenc", p.due); w.add(dup, "vDup", fixed(p.val)); });
  }
  const pag = w.add(inf, "pag");
  for (const p of rows) { const det = w.add(pag, "detPag"); if (!noPay) w.add(det, "indPag", p.due && p.due > emissao.slice(0, 10) ? "1" : "0"); w.add(det, "tPag", p.code); w.add(det, "vPag", noPay ? "0.00" : fixed(p.val)); if(["03","04"].includes(p.code))w.add(w.add(det,"card"),"tpIntegra","2"); }
  return rows.map(p => p.observation).filter(Boolean);
}

function totalsXml(w, inf, c, d, rows) {
  const sum = field => rows.reduce((total, row) => total + (row[field] ?? 0n), 0n);
  const icms = field => rows.reduce((total, row) => total + row.icms[field], 0n);
  const rtc = field => rows.reduce((total, row) => total + (row.rtc?.[field] ?? 0n), 0n);
  const totals = {
    vBC: icms("base"), vICMS: icms("valor"), vICMSDeson: icms("desonerado"),
    vFCP: icms("fcp"), vBCST: icms("stBase"), vST: icms("st"), vFCPST: icms("fcpST"), vFCPSTRet: 0n,
    vProd: sum("gross"), vFrete: sum("freight"), vSeg: sum("insurance"), vDesc: sum("discount"),
    vII: 0n, vIPI: sum("ipi"), vIPIDevol: 0n, vPIS: sum("pis"), vCOFINS: sum("cofins"), vOutro: sum("expenses")
  };
  totals.vNF = totals.vProd + totals.vFrete + totals.vSeg + totals.vOutro + totals.vST + totals.vFCPST + totals.vII + totals.vIPI + totals.vIPIDevol - totals.vDesc - totals.vICMSDeson;
  totals.vTotTrib = sum("ibpt");
  c.need(Object.values(totals).every(n => n >= 0n && n <= 999999999999999n), "tributosInformados", "Os totais excedem os limites do leiaute da NF-e.");
  const rtcTotals = { base: rtc("base"), uf: rtc("uf"), municipal: rtc("municipal"), ibs: rtc("ibs"), cbs: rtc("cbs") };
  const expected = {
    "Base ICMS": totals.vBC, "Valor ICMS": totals.vICMS, "Base ICMS ST": totals.vBCST, "Valor ICMS ST": totals.vST,
    "Valor IPI": totals.vIPI, "Total IS": 0n, "Total IBS": rtcTotals.ibs, "Total CBS": rtcTotals.cbs,
    "Total dos serviços": 0n, "Valor ISSQN": 0n, "Valor Funrural": 0n, "Total faturado": totals.vNF,
    "Total A. Tributos": totals.vTotTrib, "Base IBS/CBS": rtcTotals.base, PIS: totals.vPIS, COFINS: totals.vCOFINS
  };
  const suppliedTotals = parseJSON(c, d.tributosInformados, "tributosInformados", {});
  c.need(object(suppliedTotals), "tributosInformados", "Totais de impostos inválidos.");
  for (const [key, val] of Object.entries(suppliedTotals)) {
    if (!supplied(val)) continue;
    c.need(Object.hasOwn(expected, key) || !nonzero(val), "tributosInformados." + key, "Total tributário não suportado: " + key + ".");
    if (Object.hasOwn(expected, key)) c.need(money(c, val, "tributosInformados." + key) === expected[key], "tributosInformados." + key, "O total informado em " + key + " diverge da soma dos itens. Confira o cabeçalho e a tributação de cada item.");
  }
  const total = w.add(inf, "total"), icmsNode = w.add(total, "ICMSTot");
  for (const [field, amount] of Object.entries(totals)) {
    if (field !== "vTotTrib" || amount !== 0n) w.add(icmsNode, field, fixed(amount));
  }
  const retained = retentions(c, d, rows);
  // Os elementos opcionais de retTrib usam TDec_1302Opc: valores iguais a
  // 0.00 não são permitidos no leiaute. Não criar o grupo se não houver
  // nenhuma retenção positiva; preservar os valores informados na ficha.
  const positiveRetained = Object.entries(retained).filter(([, amount]) => amount !== null && amount > 0n);
  if (positiveRetained.length) {
    const ret = w.add(total, "retTrib");
    for (const [field, amount] of positiveRetained) w.add(ret, field, fixed(amount));
  }
  if (rows.some(row => row.rtc)) {
    const node = w.add(total, "IBSCBSTot"); w.add(node, "vBCIBSCBS", fixed(rtcTotals.base));
    const ibs = w.add(node, "gIBS");
    for (const [tag, amount, valueTag] of [["gIBSUF", rtcTotals.uf, "vIBSUF"], ["gIBSMun", rtcTotals.municipal, "vIBSMun"]]) {
      const region = w.add(ibs, tag); w.add(region, "vDif", "0.00"); w.add(region, "vDevTrib", "0.00"); w.add(region, valueTag, fixed(amount));
    }
    w.add(ibs, "vIBS", fixed(rtcTotals.ibs)); w.add(ibs, "vCredPres", "0.00"); w.add(ibs, "vCredPresCondSus", "0.00");
    const cbs = w.add(node, "gCBS"); w.add(cbs, "vDif", "0.00"); w.add(cbs, "vDevTrib", "0.00"); w.add(cbs, "vCBS", fixed(rtcTotals.cbs)); w.add(cbs, "vCredPres", "0.00"); w.add(cbs, "vCredPresCondSus", "0.00");
  }
  return { fiscal: totals, rtc: rtcTotals, retained };
}
function authorizedReaders(w, inf, d, c) {
  if (!supplied(d.autorizadosXml)) return;
  const values = str(d.autorizadosXml).split(/[\n;,]+/).map(str).filter(Boolean);
  c.need(values.length <= 10, "autorizadosXml", "Informe até 10 pessoas autorizadas, uma por linha.");
  const unique = new Set();
  for (const raw of values) {
    const document = nationalDocument(c, raw, "autorizadosXml");
    c.need(!unique.has(document), "autorizadosXml", "Há CPF/CNPJ repetido na autorização de acesso ao XML."); unique.add(document);
    w.add(w.add(inf, "autXML"), document.length === 14 ? "CNPJ" : "CPF", document);
  }
}
function additionalInfo(w, inf, d, c, rows, paymentNotes) {
  const fiscal = [str(d.obsFisco), str(d.obsFiscoNatureza)];
  for (const row of rows) {
    for (const key of ["dados", "icms", "ipi", "pis", "cofins", "retencoes", "is", "ibs", "cbs"]) {
      const note = str(row.item.detalhes?.[key]?.fisco); if (note) fiscal.push("Item " + row.c.item + ": " + note);
    }
  }
  const business = [str(d.observacoes), str(d.obsNatureza), ...paymentNotes].filter(Boolean);
  if (supplied(d.os)) business.push("Ordem de serviço: " + str(d.os));
  if (supplied(d.transportador) && str(d.transportador) !== str(d.nomeTransportadora)) business.push("Transporte: " + str(d.transportador));
  const fisco = fiscal.filter(Boolean).join("; "), complement = business.join("; ");
  if (fisco || complement) {
    const adic = w.add(inf, "infAdic");
    if (fisco) w.add(adic, "infAdFisco", c.text(fisco, "obsFisco", 2000));
    if (complement) w.add(adic, "infCpl", c.text(complement, "observacoes", 5000));
  }
}
function intermediary(w, inf, d, c) {
  if (str(d.intermediador) === "Sim") {
    const doc = nationalDocument(c, d.cnpjIntermediador, "cnpjIntermediador"); c.need(doc.length === 14, "cnpjIntermediador", "O intermediador precisa de um CNPJ válido.");
    const node = w.add(inf, "infIntermed"); w.add(node, "CNPJ", doc); w.add(node, "idCadIntTran", c.text(d.idIntermediador, "idIntermediador", 60));
  } else c.need(!supplied(d.cnpjIntermediador) && !supplied(d.idIntermediador), "intermediador", "Há dados de intermediador, mas a operação está marcada sem intermediador.");
}

/**
 * Gerador puro de NF-e 55, saída nacional e emissão normal de SP.
 * Não lê certificados, banco, relógio, rede nem cadastro de produtos. Os valores
 * tributários provêm exclusivamente dos campos confirmados na preparação.
 * A assinatura, o XSD oficial e a transmissão são etapas posteriores separadas.
 */
export function gerarXmlPreparacao({ preparacao, emitenteXml, cnpj, codigoNumerico, ambiente = "1", agora } = {}) {
  const c = context();
  c.need(object(preparacao), "preparacao", "Selecione uma preparação fiscal salva.");
  c.need(ambiente === "1" && preparacao.ambiente === "producao", "ambiente", "Selecione uma preparação de produção para gerar esta NF-e.");
  const d = parseJSON(c, preparacao.dados, "dados", {}); c.need(object(d), "dados", "Dados da preparação inválidos.");
  c.need(!["Entrada", "Serviço", "Complementar", "Devolução"].includes(str(preparacao.tipo)), "tipo", "Este tipo de operação exige um perfil fiscal específico. O gerador atual atende saída nacional com finalidade normal.");
  c.need(!/exporta[cç][aã]o/i.test(str(d.tipoSaida)) && !/estrangeir/i.test(str(d.pessoa)), "tipoSaida", "A exportação exige informações específicas ainda não configuradas neste perfil.");
  c.need(!supplied(d.compraGov) || d.compraGov === "Não", "compraGov", "Compra governamental exige o grupo fiscal completo da operação. Confira o enquadramento antes de emitir.");
  c.need(d.finalidade === "1", "finalidade", "Este perfil gera NF-e normal. Complemento, ajuste, devolução, crédito ou débito exigem configuração própria.");
  const company = nationalDocument(c, cnpj, "emitente.CNPJ"); c.need(company.length === 14, "emitente.CNPJ", "Configure o CNPJ do emitente.");
  const profile = emitter(c, emitenteXml, company, d.crt), numeric = c.code(codigoNumerico, "codigoNumerico", /^\d{8}$/);
  const seriesRaw = c.code(d.serie, "serie", /^\d{1,3}$/), numberRaw = c.code(d.numero, "numero", /^\d{1,9}$/);
  const series = String(Number(seriesRaw)), number = String(Number(numberRaw));
  c.need(Number(series) <= 889 && Number(number) > 0, "numero", "Confira a série de emissão própria (0 a 889) e o número positivo reservado para esta nota.");
  if (supplied(d.saida) && !supplied(d.horaEmissao)) invalid("horaEmissao", "Informe a hora de emissão para comparar com a data e a hora de saída. O horário da ficha não será presumido.");
  const issued = stamp(c, d, agora), destination = c.code(d.uf, "uf", /^[A-Z]{2}$/);
  c.need(Object.hasOwn(UFS, destination), "uf", "Informe a UF do destinatário.");
  const presence = c.code(d.presenca, "presenca", /^[0-59]$/);
  const final = ({ Sim: "1", "Não": "0", "0": "0", "1": "1" })[str(d.consumidorFinal)]; c.need(final !== undefined, "consumidorFinal", "Indique se a operação se destina a consumidor final.");
  c.need(["Não", "Sim", ""].includes(str(d.intermediador)), "intermediador", "Confira o indicador de intermediador.");
  const baseKey = "35" + issued.slice(2, 4) + issued.slice(5, 7) + company + "55" + series.padStart(3, "0") + number.padStart(9, "0") + "1" + numeric;
  const dv = digitoChave(baseKey), key = baseKey + dv;
  const w = xmlWriter(), inf = w.add(w.root, "infNFe"); inf.setAttribute("Id", "NFe" + key); inf.setAttribute("versao", "4.00");
  const ide = w.add(inf, "ide");
  const header = { cUF: "35", cNF: numeric, natOp: c.text(d.natureza, "natureza", 60), mod: "55", serie: series, nNF: number, dhEmi: issued };
  for (const [field, val] of Object.entries(header)) w.add(ide, field, val);
  if (supplied(d.saida)) {
    const day = date(c, d.saida, "saida");
    const time = c.code(d.horaSaida, "horaSaida", /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/);
    const stampOut = day + "T" + (time.length === 5 ? time + ":00" : time) + "-03:00";
    c.need(stampOut >= issued, day === issued.slice(0, 10) ? "horaSaida" : "saida", "A saída não pode ser anterior à emissão. Confira a data e os horários informados na ficha."); w.add(ide, "dhSaiEnt", stampOut);
  } else c.need(!supplied(d.horaSaida), "saida", "Informe a data correspondente à hora de saída.");
  const operation = { tpNF: "1", idDest: destination === "SP" ? "1" : "2", cMunFG: profile.municipality, tpImp: "1", tpEmis: "1", cDV: dv, tpAmb: "1", finNFe: "1", indFinal: final, indPres: presence };
  for (const [field, val] of Object.entries(operation)) w.add(ide, field, val);
  if (["2", "3", "4", "9"].includes(presence)) w.add(ide, "indIntermed", d.intermediador === "Sim" ? "1" : "0");
  else c.need(d.intermediador !== "Sim", "intermediador", "O indicador de presença não admite intermediador nesta operação.");
  w.add(ide, "procEmi", "0"); w.add(ide, "verProc", "Rodrinox Pro 1");
  if (supplied(d.referencia)) {
    c.need(!supplied(d.tipoReferencia) || d.tipoReferencia === "NF-e", "tipoReferencia", "Este perfil aceita referência pela chave de uma NF-e.");
    const ref = c.code(digits(d.referencia), "referencia", /^\d{44}$/); c.need(digitoChave(ref.slice(0, 43)) === ref.slice(-1) && ref.slice(20, 22) === "55", "referencia", "A chave referenciada não é uma NF-e válida.");
    w.add(w.add(ide, "NFref"), "refNFe", ref);
  } else c.need(!supplied(d.tipoReferencia) || d.tipoReferencia === "Nenhum", "referencia", "Informe a chave do documento referenciado.");
  inf.appendChild(w.doc.importNode(profile.node, true));
  const recipientInfo = recipient(w, inf, d, c);
  // DIFAL/FCP de destino não está presente no editor. Não emitir uma venda
  // interestadual a não contribuinte com esse grupo silenciosamente ausente.
  c.need(destination === "SP" || !(final === "1" && recipientInfo.indicator === "9" && !["1", "4"].includes(profile.crt)), "indicadorIE", "Venda interestadual a consumidor final não contribuinte exige conferir DIFAL/FCP de destino, ainda não configurados neste item.");
  authorizedReaders(w, inf, d, c);
  const rows = commercialRows(c, d);
  for (const [index, row] of rows.entries()) {
    const product = productXml(w, inf, row, index, destination, d);
    row.ibpt = product.ibpt; row.icms = icmsXml(w, product.tax, row.item, profile.crt, row.c);
    row.ipi = ipiXml(w, product.tax, row.item, product.tributary, row.c);
    row.pis = contributionXml(w, product.tax, row.item, "pis", product.tributary, row.c);
    row.cofins = contributionXml(w, product.tax, row.item, "cofins", product.tributary, row.c);
    row.rtc = rtcXml(w, product.tax, row.item, row.c);
    // Não extrapola a fórmula transitória de 2026 para uma data futura sem
    // revisar os grupos e a soma por fora aplicáveis ao novo exercício.
    row.c.need(!row.rtc || issued.slice(0, 4) === "2026", "emissao", "A geração com IBS/CBS deste perfil foi validada para 2026. Confira a configuração do exercício indicado antes de transmitir.");
    itemNotes(w, product.det, row.item, row.c, d);
  }
  const totals = totalsXml(w, inf, c, d, rows);
  transport(w, inf, d, c);
  const paymentNotes = payments(w, inf, d, c, totals.fiscal.vNF, issued, number);
  intermediary(w, inf, d, c); additionalInfo(w, inf, d, c, rows, paymentNotes);
  const raw = new XMLSerializer().serializeToString(w.root);
  c.need(Buffer.byteLength(raw, "utf8") <= 850000, "itens", "A nota excede o tamanho permitido. Reduza os dados complementares ou a quantidade de itens.");
  let result;
  try { result = notaProducao(raw, company); } catch (cause) { invalid("xml", cause.message || "Confira os dados da NF-e gerada."); }
  const plain = object => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, v === null ? null : fixed(v)]));
  return { ...result, totais: { ...plain(totals.fiscal), ibs: plain(totals.rtc), retencoes: plain(totals.retained) }, resumo: {
    ambiente: "produção", modelo: "55", serie: Number(series), numero: Number(number), dataHora: issued,
    destinatario: recipientInfo.name, documento: recipientInfo.document, quantidadeItens: rows.length, valorTotal: fixed(totals.fiscal.vNF),
    rateio: rows.map((row, index) => ({ item: index + 1, codigo: str(row.item.codigo), produtos: fixed(row.gross), frete: fixed(row.freight), seguro: fixed(row.insurance), desconto: fixed(row.discount), outras: fixed(row.expenses) }))
  } };
}
