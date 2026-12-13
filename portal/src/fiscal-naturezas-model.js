// Cadastro de regras escolhido pela empresa. Nenhuma alíquota ou enquadramento
// fiscal é inferido a partir de descrições, imagens de referência ou CFOP.
export const TIPOS_NATUREZA = Object.freeze(["Venda", "Remessa", "Retorno", "Devolução", "Complementar", "Entrada"]);
export const PERFIS_PADRAO_NATUREZA=Object.freeze({"Compra":{"label":"Padrão compra","tipo":"entrada","devolucao":false},"VendaPessoaFisica":{"label":"Padrão venda física","tipo":"saida","devolucao":false},"VendaPessoaJuridica":{"label":"Padrão venda jurídica","tipo":"saida","devolucao":false},"CompraPessoaFisica":{"label":"Padrão compra física","tipo":"entrada","devolucao":false},"CompraPessoaJuridica":{"label":"Padrão compra jurídica","tipo":"entrada","devolucao":false},"VendaCupom":{"label":"Padrão venda cupom","tipo":"saida","devolucao":false},"DevolucaoEntrada":{"label":"Padrão devolução (entrada)","tipo":"entrada","devolucao":true},"DevolucaoSaida":{"label":"Padrão devolução (saída)","tipo":"saida","devolucao":true}});
export const GRUPOS_NATUREZA = Object.freeze(["icms", "ipi", "pis", "cofins", "iss", "is", "cbs", "ibs"]);
export const UFS_NATUREZA = Object.freeze("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO EX".split(" "));
export const COMPOSICOES_BASE = Object.freeze(["manual", "produto", "produto-frete", "produto-ajustes", "produto-ajustes-menos-icms"]);
export const VARIAVEIS_NATUREZA = Object.freeze(["NUMERO_NF", "SERIE", "NOME_DESTINATARIO", "DOCUMENTO_DESTINATARIO", "NATUREZA_OPERACAO", "PEDIDO_OS"]);
const own = (value, key) => Object.hasOwn(value, key);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

export class ErroNaturezaFiscal extends Error {
  constructor(campo, mensagem, status = 422, item) {
    super(mensagem); this.name = "ErroNaturezaFiscal"; this.status = status; this.codigo = "NATUREZA_INVALIDA";
    this.pendencias = [{ campo, mensagem, ...(item ? { item } : {}) }];
  }
}
export function exigirNatureza(ok, campo, mensagem, status = 422, item) { if (!ok) throw new ErroNaturezaFiscal(campo, mensagem, status, item); }
function keys(value, allowed, campo) {
  exigirNatureza(object(value), campo, "Confira os dados de " + campo + ".");
  exigirNatureza(Object.keys(value).every(key => allowed.includes(key)), campo, "Há um campo desconhecido em " + campo + ". Atualize a página.");
}
function text(value, max, campo, required = false, multiline = false) {
  exigirNatureza(typeof value === "string" && value.length <= max && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value), campo, "Confira " + campo + " (até " + max + " caracteres).");
  const result = value.trim(); exigirNatureza(!required || result.length > 0, campo, "Preencha " + campo + "."); return result;
}
function bool(value, campo) { exigirNatureza(typeof value === "boolean", campo, "Confira a opção de " + campo + "."); return value; }
function choice(value, values, campo) { exigirNatureza(values.includes(value), campo, "Escolha uma opção válida em " + campo + "."); return value; }
export function percentualNatureza(value, campo, optional = true) {
  exigirNatureza(typeof value === "string", campo, "Informe " + campo + " com até quatro casas decimais.");
  const s = value.trim().replace(",", "."); if (optional && !s) return "";
  exigirNatureza(/^\d{1,3}(?:\.\d{1,4})?$/.test(s) && Number(s) <= 100, campo, "Informe " + campo + " entre 0 e 100, com até quatro casas decimais.");
  const [whole, fraction = ""] = s.split("."); return Number(whole) + "." + fraction.padEnd(4, "0");
}
export function naturezaPadrao() {
  return { descricao: "", serie: "1", tipo: "saida", crt: "", atividadeSimples: "produto", presenca: "", faturada: true, consumidorFinal: false, devolucao: false, ativa: true,
    regras: Object.fromEntries(GRUPOS_NATUREZA.map(key => [key, []])), ipiIncluirFrete: false,
    outros: { presumidoPisCofins: false, somarOutrasDespesas: false, aliquotaFunrural: "0.0000", compraProdutorRural: false, descontarFunrural: false, tipoAproximadoTributos: "tabela", tipoDesconto: "Incondicional" },
    retencoes: { csrf: false, aliquotaCSRF: "0.0000", ir: false, aliquotaIR: "0.0000" }, informacoesComplementares: "", informacoesFisco: "" };
}
export function regraNaturezaPadrao(id = "") {
  return { id, destinos: ["*"], produtos: ["*"], cfop: "", aliquota: "", base: "", situacao: "", composicaoBase: "manual", modalidadeBase: "", codigoEnquadramento: "", classificacao: "", aliquotaMunicipal: "" };
}
function selection(value, campo, destination) {
  exigirNatureza(Array.isArray(value) && value.length >= 1 && value.length <= (destination ? 28 : 100), campo, "Informe ao menos um " + (destination ? "destino" : "produto") + " ou selecione Qualquer.");
  const list = value.map(v => text(v, destination ? 2 : 60, campo, true));
  exigirNatureza(new Set(list).size === list.length && (!list.includes("*") || list.length === 1), campo, "Não misture Qualquer com outras opções ou repita valores em " + campo + ".");
  exigirNatureza(!destination || list.every(v => v === "*" || UFS_NATUREZA.includes(v)), campo, "Informe UFs válidas em " + campo + ".");
  return list.sort();
}
const contains = (set, value) => set.includes("*") || set.includes(value);
const overlaps = (a, b) => a.includes("*") || b.includes("*") || a.some(v => b.includes(v));
const subset = (a, b) => b.includes("*") || !a.includes("*") && a.every(v => b.includes(v));
const same = (a, b) => a.length === b.length && a.every(v => b.includes(v));
function dominates(a, b) { return subset(a.destinos, b.destinos) && subset(a.produtos, b.produtos) && !(same(a.destinos, b.destinos) && same(a.produtos, b.produtos)); }
export function escolherRegraNatureza(rules, uf, sku, group = "tributação", item) {
  const matches = rules.filter(rule => contains(rule.destinos, uf) && contains(rule.produtos, sku));
  const best = matches.filter(rule => !matches.some(other => other !== rule && dominates(other, rule)));
  exigirNatureza(best.length <= 1, "regras." + group, "As regras de " + group.toUpperCase() + " se sobrepõem para " + uf + " / " + sku + ". Defina uma regra mais específica.", 422, item);
  return best[0] ?? null;
}
function validateRule(raw, group, index, tipo) {
  const path = "regras." + group + "." + (index + 1), base = regraNaturezaPadrao(); keys(raw, Object.keys(base), path);
  const r = { ...base, ...raw };
  r.id = text(r.id, 80, path + ".id", true); exigirNatureza(/^[A-Za-z0-9_-]+$/.test(r.id), path + ".id", "Identificador de regra inválido.");
  r.destinos = selection(r.destinos, path + ".destinos", true); r.produtos = selection(r.produtos, path + ".produtos", false);
  r.cfop = text(r.cfop, 4, path + ".cfop"); exigirNatureza(!r.cfop || group === "icms" && (tipo === "entrada" ? /^[123]\d{3}$/ : /^[567]\d{3}$/).test(r.cfop), path + ".cfop", "O CFOP precisa corresponder ao tipo de entrada ou saída e pertence à aba ICMS.");
  r.aliquota = percentualNatureza(r.aliquota, path + ".aliquota"); r.base = percentualNatureza(r.base, path + ".base");
  r.situacao = text(r.situacao, group === "iss" ? 30 : 3, path + ".situacao", true);
  exigirNatureza(group === "iss" || (group === "icms" ? /^\d{2,3}$/ : ["is", "cbs", "ibs"].includes(group) ? /^\d{3}$/ : /^\d{2}$/).test(r.situacao), path + ".situacao", "Informe o CST/CSOSN da regra de " + group.toUpperCase() + ".");
  r.composicaoBase = choice(r.composicaoBase, COMPOSICOES_BASE, path + ".composicaoBase");
  exigirNatureza(r.composicaoBase !== "manual" || !r.base || r.base === "100.0000", path + ".base", "Para reduzir ou zerar a base por percentual, escolha a composição da base. No modo manual, informe a base final em reais no item.");
  r.modalidadeBase = text(r.modalidadeBase, 1, path + ".modalidadeBase"); exigirNatureza(!r.modalidadeBase || group === "icms" && /^[0-3]$/.test(r.modalidadeBase), path + ".modalidadeBase", "Modalidade da base inválida para esta regra.");
  r.codigoEnquadramento = text(r.codigoEnquadramento, 3, path + ".codigoEnquadramento"); exigirNatureza(!r.codigoEnquadramento || group === "ipi" && /^\d{3}$/.test(r.codigoEnquadramento), path + ".codigoEnquadramento", "Informe o código de enquadramento do IPI com três dígitos.");
  r.classificacao = text(r.classificacao, 6, path + ".classificacao"); exigirNatureza(!r.classificacao || ["is", "cbs", "ibs"].includes(group) && /^\d{6}$/.test(r.classificacao), path + ".classificacao", "Classificação tributária inválida para esta regra.");
  r.aliquotaMunicipal = percentualNatureza(r.aliquotaMunicipal, path + ".aliquotaMunicipal"); exigirNatureza(!r.aliquotaMunicipal || group === "ibs", path + ".aliquotaMunicipal", "A alíquota municipal pertence à aba IBS.");
  return r;
}
function templates(raw, max, field) {
  const result = text(raw, max, field, false, true);
  for (const variable of result.matchAll(/\[([A-Z][A-Z_]+)\]/g)) exigirNatureza(VARIAVEIS_NATUREZA.includes(variable[1]), field, "Variável não disponível: [" + variable[1] + "].");
  return result;
}
export function validarNaturezaFiscal(raw) {
  const base = naturezaPadrao(); keys(raw, Object.keys(base), "natureza"); const d = { ...base, ...raw };
  d.descricao = text(d.descricao, 60, "descrição da natureza", true);
  d.serie = text(d.serie, 3, "série", true); exigirNatureza(/^\d{1,3}$/.test(d.serie) && Number(d.serie) <= 889, "serie", "Informe a série de emissão própria entre 0 e 889."); d.serie = String(Number(d.serie));
  d.tipo = choice(d.tipo, ["entrada", "saida"], "tipo"); d.crt = choice(d.crt, ["", "1", "2", "3", "4"], "regime tributário");
  d.atividadeSimples = choice(d.atividadeSimples, ["produto", "industria", "comercio", "servicos"], "atividade do Simples Nacional");
  d.presenca = choice(d.presenca, ["", "0", "1", "2", "3", "4", "5", "9"], "indicador de presença");
  for (const field of ["faturada", "consumidorFinal", "devolucao", "ativa", "ipiIncluirFrete"]) d[field] = bool(d[field], field);
  keys(d.regras, GRUPOS_NATUREZA, "regras"); const groups = {}, ids = new Set();
  for (const group of GRUPOS_NATUREZA) {
    const source = d.regras[group] ?? []; exigirNatureza(Array.isArray(source) && source.length <= 100, "regras." + group, "Cada tributo aceita até 100 regras.");
    groups[group] = source.map((r, i) => validateRule(r, group, i, d.tipo));
    for (let i = 0; i < groups[group].length; i++) {
      const a = groups[group][i]; exigirNatureza(!ids.has(a.id), "regras." + group, "O identificador de cada regra precisa ser único."); ids.add(a.id);
      for (const b of groups[group].slice(i + 1)) exigirNatureza(!overlaps(a.destinos, b.destinos) || !overlaps(a.produtos, b.produtos) || dominates(a, b) || dominates(b, a), "regras." + group, "As regras " + (i + 1) + " e " + (groups[group].indexOf(b) + 1) + " de " + group.toUpperCase() + " têm destinos e produtos sobrepostos sem prioridade definida.");
    }
  }
  d.regras = groups;
  keys(d.outros, Object.keys(base.outros), "outros"); d.outros = { ...base.outros, ...d.outros };
  for (const field of ["presumidoPisCofins", "somarOutrasDespesas", "compraProdutorRural", "descontarFunrural"]) d.outros[field] = bool(d.outros[field], "outros." + field);
  d.outros.aliquotaFunrural = percentualNatureza(d.outros.aliquotaFunrural, "alíquota Funrural", false);
  d.outros.tipoAproximadoTributos = choice(d.outros.tipoAproximadoTributos, ["tabela", "manual"], "tipo de tributos aproximados"); d.outros.tipoDesconto = choice(d.outros.tipoDesconto, ["Incondicional", "Condicional"], "tipo de desconto");
  keys(d.retencoes, Object.keys(base.retencoes), "retencoes"); d.retencoes = { ...base.retencoes, ...d.retencoes };
  for (const field of ["csrf", "ir"]) d.retencoes[field] = bool(d.retencoes[field], "retenção de " + field.toUpperCase());
  d.retencoes.aliquotaCSRF = percentualNatureza(d.retencoes.aliquotaCSRF, "alíquota CSRF", false); d.retencoes.aliquotaIR = percentualNatureza(d.retencoes.aliquotaIR, "alíquota IR", false);
  exigirNatureza(d.retencoes.csrf || d.retencoes.aliquotaCSRF === "0.0000", "retencoes.csrf", "Marque a retenção de CSRF antes de preencher sua alíquota.");
  exigirNatureza(d.retencoes.ir || d.retencoes.aliquotaIR === "0.0000", "retencoes.ir", "Marque a retenção de IR antes de preencher sua alíquota.");
  d.informacoesComplementares = templates(d.informacoesComplementares, 5000, "informações complementares"); d.informacoesFisco = templates(d.informacoesFisco, 2000, "informações do fisco");
  exigirNatureza(Buffer.byteLength(JSON.stringify(d), "utf8") <= 250000, "natureza", "As regras excedem o tamanho permitido para uma natureza.");
  return d;
}

export function validarIdNatureza(raw, field = "natureza") { const id = Number(raw); exigirNatureza(typeof raw === "number" || typeof raw === "string" && /^[1-9]\d{0,15}$/.test(raw), field, "Identificador inválido.", 400); exigirNatureza(Number.isSafeInteger(id) && id > 0, field, "Identificador inválido.", 400); return id; }
export function validarVersaoNatureza(raw) { exigirNatureza(Number.isSafeInteger(raw) && raw >= 1, "versao", "Reabra o cadastro para conferir sua versão.", 409); return raw; }
export function validarChaveNatureza(raw) { exigirNatureza(typeof raw === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(raw), "chave", "Atualize a página para iniciar uma operação válida.", 400); return raw.toLowerCase(); }
export function validarPadroesNatureza(raw) {
  keys(raw, [...TIPOS_NATUREZA,...Object.keys(PERFIS_PADRAO_NATUREZA)], "naturezas padrão"); exigirNatureza(TIPOS_NATUREZA.every(k => own(raw, k)), "padroes", "Confira todos os tipos de natureza padrão.");
  return Object.fromEntries(Object.keys(raw).map(k => [k, raw[k] === null || raw[k] === "" ? null : validarIdNatureza(raw[k], k)]));
}
