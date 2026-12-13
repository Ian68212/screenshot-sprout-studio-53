import { createHash } from "node:crypto";
import { validarNaturezaFiscal, validarIdNatureza, validarVersaoNatureza, escolherRegraNatureza, exigirNatureza, GRUPOS_NATUREZA, UFS_NATUREZA } from "./fiscal-naturezas-model.js";

const object = v => v && typeof v === "object" && !Array.isArray(v);
const supplied = value => value !== null && value !== undefined && String(value).trim() !== "";
const str = value => String(value ?? "").trim();
const power = n => 10n ** BigInt(n);
const fixed = (n, p = 2) => { const s = String(n).padStart(p + 1, "0"); return s.slice(0, -p) + "." + s.slice(-p); };
function decimal(value, field, precision = 10, item) {
  let s = str(value);
  if (s.includes(",")) {
    exigirNatureza(/^\d+(?:,\d+)?$/.test(s) || /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s), field, "Confira o decimal de " + field + ".", 422, item);
    s = s.replaceAll(".", "").replace(",", ".");
  }
  const match = s.match(/^(\d{1,13})(?:\.(\d+))?$/);
  exigirNatureza(!!match && (match[2] || "").length <= precision, field, "Confira " + field + " (até " + precision + " casas decimais).", 422, item);
  return { units: BigInt(match[1] + (match[2] || "")), scale: (match[2] || "").length };
}
const scaled = (d, p = 2) => d.scale <= p ? d.units * power(p - d.scale) : (d.units + 5n * power(d.scale - p - 1)) / power(d.scale - p);
function cents(value, field, item, optional = true) { if (!supplied(value) && optional) return 0n; return scaled(decimal(value, field, 2, item)); }
function percent(value, field, item) { const p = decimal(value, field, 4, item); exigirNatureza(p.units <= 100n * power(p.scale), field, "O percentual deve estar entre 0 e 100.", 422, item); return p; }
function byRate(base, value, field, item) { const p = percent(value, field, item); return (base * p.units + 50n * power(p.scale)) / (100n * power(p.scale)); }
function json(value, field, fallback) {
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string") { exigirNatureza(false, field, "Os dados de " + field + " precisam vir do formulário fiscal."); }
  try { return JSON.parse(value); } catch { exigirNatureza(false, field, "Converta " + field + " para os campos da ficha antes de aplicar a natureza."); }
}
function allocate(total, weights) {
  if (!total) return weights.map(() => 0n);
  const sum = weights.reduce((a, b) => a + b, 0n); exigirNatureza(sum > 0n, "itens", "Informe o valor dos produtos antes de ratear ajustes.");
  const parts = weights.map(w => total * w / sum), ranks = weights.map((w, i) => ({ i, rest: total * w % sum })).sort((a, b) => a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1);
  let remainder = total - parts.reduce((a, b) => a + b, 0n); for (let i = 0; remainder > 0n; i++, remainder--) parts[ranks[i].i]++;
  return parts;
}
function commercial(d) {
  const items = json(d.itens, "itens", []);
  exigirNatureza(Array.isArray(items) && items.length > 0 && items.length <= 100, "itens", "Inclua de 1 a 100 itens antes de aplicar as regras da natureza.");
  const rows = items.map((item, i) => {
    const index = i + 1; exigirNatureza(object(item) && str(item.codigo), "itens", "Informe o código de cada produto antes de aplicar a natureza.", 422, index);
    const q = decimal(item.quantidade, "quantidade", 4, index), p = decimal(item.preco, "preco", 10, index); exigirNatureza(q.units > 0n, "quantidade", "A quantidade deve ser positiva.", 422, index);
    const gross = scaled({ units: q.units * p.units, scale: q.scale + p.scale }); exigirNatureza(gross <= 999999999999999n, "preco", "O valor do produto excede o limite fiscal.", 422, index);
    exigirNatureza(item.detalhes == null || object(item.detalhes), "detalhes", "Confira a ficha fiscal do item.", 422, index);
    item.detalhes ??= { versao: 1 };
    for (const [key, group] of Object.entries(item.detalhes)) if (key !== "versao") exigirNatureza(object(group), "detalhes." + key, "Confira os campos do grupo fiscal.", 422, index);
    item.detalhes.dados ??= {}; item.detalhes.outros ??= {};
    return { item, index, gross, freight: cents(item.detalhes.dados.frete, "frete do item", index), discount: cents(item.detalhes.dados.desconto, "desconto do item", index), expenses: cents(item.detalhes.outros.valorOutrasDespesas, "despesas do item", index), insurance: 0n };
  });
  for (const [field, key] of [["frete", "freight"], ["seguro", "insurance"], ["outras", "expenses"], ["desconto", "discount"]]) {
    const parts = allocate(cents(d[field], field), rows.map(r => r.gross)); rows.forEach((r, i) => { r[key] += parts[i]; });
  }
  for (const row of rows) exigirNatureza(row.discount <= row.gross, "desconto", "O desconto do item, incluindo o rateio, supera o valor do produto.", 422, row.index);
  return rows;
}
function calculatedBase(rule, row, group, config, old) {
  if (rule.composicaoBase === "manual") return cents(old.base, "base de " + group.toUpperCase() + " em reais", row.index, false);
  exigirNatureza(supplied(rule.base), "regras." + group + ".base", "Informe o percentual da base de " + group.toUpperCase() + " na natureza.", 422, row.index);
  let base = row.gross;
  const includesFreight = group === "ipi" ? config.ipiIncluirFrete : rule.composicaoBase !== "produto", includesExpenses = rule.composicaoBase.startsWith("produto-ajustes");
  if (includesFreight) base += row.freight;
  if (includesExpenses) base += row.insurance + row.expenses - row.discount;
  if (config.outros.somarOutrasDespesas && !includesExpenses) base += row.expenses;
  if (group === "ipi" && config.ipiIncluirFrete && !includesFreight) base += row.freight;
  if (rule.composicaoBase === "produto-ajustes-menos-icms") {
    exigirNatureza(group !== "icms", "regras.icms.composicaoBase", "O ICMS não pode usar uma base calculada subtraindo seu próprio valor.", 422, row.index);
    const icms = row.item.detalhes.icms || {};
    exigirNatureza(supplied(icms.valor) || ["40", "41", "50", "60", "102", "103", "300", "400", "500"].includes(row.item.cst), "detalhes.icms.valor", "Informe ou calcule o ICMS antes de usar uma base que o exclua.", 422, row.index);
    base -= cents(icms.valor, "valor do ICMS", row.index);
  }
  exigirNatureza(base >= 0n, "regras." + group + ".base", "A composição produziu base negativa. Confira os valores da nota e a regra.", 422, row.index);
  return byRate(base, rule.base, "percentual da base de " + group.toUpperCase(), row.index);
}
function fiscalGroup(rule, row, group, config) {
  const old = row.item.detalhes[group] || {}, next = { ...old };
  // Conserva FCP, ST, valores por unidade e campos específicos que o cadastro
  // ainda não administra. O validador do emissor deverá conferi-los; não é
  // permitido apagar um imposto existente apenas para fazer o XML passar.
  for (const key of ["base", "aliquota", "valor", "percentualBase", "cst", "modalidadeBase", "reducaoBase", "codigoEnquadramento", "classificacao", "aliquotaUF", "valorUF", "aliquotaMunicipal", "valorMunicipal"]) delete next[key];
  const nonTax = group === "icms" ? ["40", "41", "50", "60", "102", "103", "300", "400", "500"].includes(rule.situacao) : group === "ipi" ? ["01", "02", "03", "04", "05", "51", "52", "53", "54", "55"].includes(rule.situacao) : ["pis", "cofins"].includes(group) && ["04", "05", "06", "07", "08", "09"].includes(rule.situacao);
  if (group === "icms") {
    exigirNatureza(rule.cfop, "regras.icms.cfop", "Informe o CFOP da regra ICMS aplicada.", 422, row.index); row.item.cfop = rule.cfop; row.item.cst = rule.situacao;
    if (config.crt) exigirNatureza(["1", "4"].includes(config.crt) ? rule.situacao.length === 3 : rule.situacao.length === 2, "regras.icms.situacao", "O CST/CSOSN não corresponde ao regime tributário da natureza.", 422, row.index);
  } else next.cst = rule.situacao;
  if (group === "ipi") { next.codigoEnquadramento = rule.codigoEnquadramento; exigirNatureza(next.codigoEnquadramento, "regras.ipi.codigoEnquadramento", "Informe o enquadramento do IPI na regra.", 422, row.index); }
  if (nonTax) {
    exigirNatureza(!supplied(rule.aliquota) || Number(rule.aliquota) === 0, "regras." + group + ".aliquota", "A situação tributária selecionada não admite alíquota destacada neste perfil.", 422, row.index);
    row.item.detalhes[group] = next; return;
  }
  const base = calculatedBase(rule, row, group, config, old);
  exigirNatureza(supplied(rule.aliquota), "regras." + group + ".aliquota", "Informe a alíquota de " + group.toUpperCase() + " na natureza.", 422, row.index);
  const amount = byRate(base, rule.aliquota, "alíquota de " + group.toUpperCase(), row.index);
  if (group === "icms") {
    exigirNatureza(rule.modalidadeBase !== "", "regras.icms.modalidadeBase", "Escolha a modalidade da base de ICMS na regra.", 422, row.index);
    next.modalidadeBase = rule.modalidadeBase;
    if (["20", "90", "900"].includes(rule.situacao) && rule.composicaoBase !== "manual" && supplied(rule.base)) next.reducaoBase = fixed(1000000n - scaled(decimal(rule.base, "percentual base", 4), 4), 4);
    if (rule.situacao === "20" && rule.composicaoBase === "manual") { exigirNatureza(supplied(old.reducaoBase), "detalhes.icms.reducaoBase", "Informe a redução de base do CST 20 no item quando usar base manual.", 422, row.index); next.reducaoBase = old.reducaoBase; }
  }
  if (["ipi", "pis", "cofins"].includes(group) && supplied(rule.base)) next.percentualBase = rule.base;
  next.base = fixed(base);
  if (group === "ibs") {
    exigirNatureza(supplied(rule.aliquotaMunicipal), "regras.ibs.aliquotaMunicipal", "Informe a alíquota municipal do IBS, inclusive zero quando aplicável.", 422, row.index);
    next.aliquotaUF = rule.aliquota; next.valorUF = fixed(amount); next.aliquotaMunicipal = rule.aliquotaMunicipal; next.valorMunicipal = fixed(byRate(base, rule.aliquotaMunicipal, "IBS municipal", row.index)); next.classificacao = rule.classificacao;
  } else { next.aliquota = rule.aliquota; next.valor = fixed(amount); if (group === "cbs") next.classificacao = rule.classificacao; }
  if (["ibs", "cbs"].includes(group)) exigirNatureza(next.classificacao, "regras." + group + ".classificacao", "Informe a classificação tributária de " + group.toUpperCase() + ".", 422, row.index);
  row.item.detalhes[group] = next;
}
function expanded(source, d) {
  const vars = { NUMERO_NF: d.numero || "", SERIE: d.serie || "", NOME_DESTINATARIO: d.cliente || "", DOCUMENTO_DESTINATARIO: d.documento || "", NATUREZA_OPERACAO: d.natureza, PEDIDO_OS: d.os || "" };
  return source.replace(/\[([A-Z][A-Z_]+)\]/g, (match, key) => Object.hasOwn(vars, key) ? vars[key] : match);
}
function sums(rows, d, config) {
  const raw = json(d.tributosInformados, "tributosInformados", {}); exigirNatureza(object(raw), "tributosInformados", "Confira os totais de impostos.");
  const mappings = { icms: { "Base ICMS": ["base"], "Valor ICMS": ["valor"] }, ipi: { "Valor IPI": ["valor"] }, pis: { PIS: ["valor"] }, cofins: { COFINS: ["valor"] }, ibs: { "Total IBS": ["valorUF", "valorMunicipal"], "Base IBS/CBS": ["base"] }, cbs: { "Total CBS": ["valor"] } };
  for (const [group, mapping] of Object.entries(mappings)) if (config.regras[group].length) for (const [label, fields] of Object.entries(mapping)) raw[label] = fixed(rows.reduce((total, row) => total + fields.reduce((sub, key) => sub + cents(row.item.detalhes[group]?.[key], label, row.index), 0n), 0n));
  d.tributosInformados = JSON.stringify(raw);
  if (config.retencoes.ir) {
    const retained = json(d.retencoesInformadas, "retencoesInformadas", {}); exigirNatureza(object(retained), "retencoesInformadas", "Confira as retenções.");
    retained["Base IRRF"] = fixed(rows.reduce((total, row) => total + cents(row.item.detalhes.retencoes?.baseIRCSLL, "Base IRRF", row.index), 0n));
    retained.IRRF = fixed(rows.reduce((total, row) => total + cents(row.item.detalhes.retencoes?.valorIR, "IRRF", row.index), 0n)); d.retencoesInformadas = JSON.stringify(retained);
  }
}

// Puro e determinístico: o chamador carrega a revisão imutável da base. Nunca
// interpreta uma cópia do cadastro enviada pelo navegador como regra oficial.
export function aplicarNatureza({ natureza, tipo, dados }) {
  exigirNatureza(object(natureza) && object(dados), "natureza", "Informe a natureza e a ficha da nota.");
  const id = validarIdNatureza(natureza.id), versao = validarVersaoNatureza(Number(natureza.versao)), config = validarNaturezaFiscal(natureza.dados);
  exigirNatureza(Object.values(dados).every(v => typeof v === "string") && Buffer.byteLength(JSON.stringify(dados), "utf8") <= 1100000, "dados", "Confira os campos e o tamanho da ficha fiscal.");
  const d = structuredClone(dados);
  exigirNatureza(config.tipo === (tipo === "Entrada" ? "entrada" : "saida"), "tipo", "O tipo de entrada ou saída da natureza não corresponde à ficha da nota.");
  exigirNatureza(config.devolucao === (tipo === "Devolução"), "devolucao", "A opção de devolução da natureza não corresponde ao tipo da nota.");
  exigirNatureza(config.atividadeSimples === "produto", "atividadeSimples", "A atividade específica do Simples Nacional exige classificação por produto antes da aplicação no emissor.");
  exigirNatureza(!config.outros.presumidoPisCofins, "outros.presumidoPisCofins", "O cálculo presumido de PIS/COFINS exige uma fórmula fiscal específica. Configure as bases explícitas antes de aplicar.");
  exigirNatureza(!config.outros.compraProdutorRural && Number(config.outros.aliquotaFunrural) === 0, "outros.aliquotaFunrural", "As regras de produtor rural e Funrural precisam de um perfil próprio antes de serem aplicadas à nota.");
  exigirNatureza(!config.retencoes.csrf, "retencoes.csrf", "A retenção agregada de CSRF precisa ser discriminada entre PIS, COFINS e CSLL. Preencha esse perfil antes de aplicar; o total não será tratado como CSLL.");
  if (!config.retencoes.ir) {
    const retained = json(d.retencoesInformadas, "retencoesInformadas", {}); exigirNatureza(object(retained), "retencoesInformadas", "Confira os totais de retenções.");
    exigirNatureza(cents(retained.IRRF, "IRRF") === 0n, "retencoes.ir", "A natureza não prevê retenção de IR, mas a ficha possui IRRF informado. Confira os valores ou selecione uma natureza com retenção de IR.");
  }
  d.natureza = config.descricao; d.serie = config.serie;
  if (config.crt) d.crt = ({ "1": "1 - Simples Nacional", "2": "2 - Excesso de sublimite", "3": "3 - Regime normal", "4": "4 - MEI" })[config.crt];
  if (config.presenca) d.presenca = config.presenca;
  d.consumidorFinal = config.consumidorFinal ? "Sim" : "Não"; if (config.devolucao) d.finalidade = "4";
  const uf = str(d.uf).toUpperCase(); exigirNatureza(UFS_NATUREZA.includes(uf), "uf", "Informe a UF do destinatário para selecionar as regras da natureza."); d.uf = uf;
  const rows = commercial(d), selected = [];
  for (const row of rows) {
    row.item.detalhes.dados.faturado = config.faturada; row.item.detalhes.dados.tipoDesconto = config.outros.tipoDesconto;
    for (const group of ["icms", "ipi", "pis", "cofins", "iss", "is", "cbs", "ibs"]) {
      const rules = config.regras[group]; if (!rules.length) continue;
      const rule = escolherRegraNatureza(rules, uf, str(row.item.codigo), group, row.index);
      exigirNatureza(rule, "regras." + group, "Nenhuma regra de " + group.toUpperCase() + " da natureza atende " + uf + " / " + str(row.item.codigo) + ".", 422, row.index);
      exigirNatureza(!["iss", "is"].includes(group), "regras." + group, "A regra de " + (group === "iss" ? "ISSQN" : "Imposto Seletivo") + " foi cadastrada, mas exige um perfil específico do emissor antes da aplicação.", 422, row.index);
      fiscalGroup(rule, row, group, config); selected.push({ item: row.index, grupo: group, regra: rule.id });
      if (group === "icms") {
        const prefix = config.tipo === "entrada" ? uf === "EX" ? "3" : uf === "SP" ? "1" : "2" : uf === "EX" ? "7" : uf === "SP" ? "5" : "6";
        exigirNatureza(rule.cfop[0] === prefix, "regras.icms.cfop", "O CFOP da regra não corresponde à UF do destinatário e ao tipo da operação.", 422, row.index);
      }
    }
    if (config.retencoes.ir) {
      const ret = row.item.detalhes.retencoes ??= {}, base = cents(ret.baseIRCSLL, "base IR em reais", row.index, false);
      ret.reterIR = "Sim"; ret.aliquotaIR = config.retencoes.aliquotaIR; ret.valorIR = fixed(byRate(base, ret.aliquotaIR, "alíquota IR", row.index));
    } else {
      const ret = row.item.detalhes.retencoes || {};
      exigirNatureza(ret.reterIR !== "Sim" && (!supplied(ret.aliquotaIR) || percent(ret.aliquotaIR, "alíquota IR", row.index).units === 0n) && cents(ret.valorIR, "IRRF do item", row.index) === 0n,
        "retencoes.ir", "A natureza não prevê retenção de IR, mas o item possui IR informado. Confira o item ou selecione uma natureza com retenção de IR.", 422, row.index);
    }
    if (config.outros.tipoAproximadoTributos === "manual") exigirNatureza(supplied(row.item.detalhes.outros.valorAproximadoTributos), "detalhes.outros.valorAproximadoTributos", "Informe o valor aproximado dos tributos no item para usar a opção manual.", 422, row.index);
  }
  sums(rows, d, config); d.itens = JSON.stringify(rows.map(r => r.item));
  d.obsNatureza = expanded(config.informacoesComplementares, d); d.obsFiscoNatureza = expanded(config.informacoesFisco, d);
  exigirNatureza(d.obsNatureza.length <= 5000 && d.obsFiscoNatureza.length <= 2000, "informacoesComplementares", "As informações adicionais excederam o limite após substituir as variáveis.");
  const snapshot = { id, versao, descricao: config.descricao, hash: createHash("sha256").update(JSON.stringify(config)).digest("hex"), regras: selected };
  d.naturezaId = String(id); d.naturezaVersao = String(versao); d.naturezaSnapshot = JSON.stringify(snapshot);
  return { dados: d, natureza: { id, versao, descricao: config.descricao }, snapshot };
}
