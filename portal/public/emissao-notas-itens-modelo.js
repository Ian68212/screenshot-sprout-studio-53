/* Modelo comercial dos itens: valores decimais e preservação dos dados da ficha. */
(function (scope) {
  "use strict";
  function decimal(value, precision = 10) {
    let text = String(value ?? "").trim();
    if (!text || text.length > 40) return null;
    if (text.includes(",")) {
      if (!/^\d+(?:,\d+)?$/.test(text) && !/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text)) return null;
      text = text.replaceAll(".", "").replace(",", ".");
    }
    if (!/^\d{1,12}(?:\.\d+)?$/.test(text)) return null;
    const [whole, fraction = ""] = text.split(".");
    if (fraction.length > precision) return null;
    return { units: BigInt(whole + fraction), scale: fraction.length, text };
  }
  function number(value, precision = 10) {
    const d = decimal(value, precision);
    return d ? Number(d.text) : NaN;
  }
  function rounded(units, scale) {
    const result = scale <= 2 ? units * (10n ** BigInt(2 - scale)) :
      (units + 5n * 10n ** BigInt(scale - 3)) / (10n ** BigInt(scale - 2));
    return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : NaN;
  }
  function cents(value, optional = false) {
    if (optional && (value == null || String(value).trim() === "")) return 0;
    const d = decimal(value);
    return d ? rounded(d.units, d.scale) : NaN;
  }
  function line(item) {
    const q = decimal(item.quantidade, 4), p = decimal(item.preco, 10);
    const gross = q && p && q.units > 0n ? rounded(q.units * p.units, q.scale + p.scale) : NaN;
    const freight = cents(item.detalhes?.dados?.frete, true);
    const discount = cents(item.detalhes?.dados?.desconto, true);
    const expenses = cents(item.detalhes?.outros?.valorOutrasDespesas, true);
    const total = gross + freight + expenses - discount;
    return { gross, freight, discount, expenses, total,
      valid: [gross, freight, discount, expenses, total].every(Number.isSafeInteger) && total >= 0 };
  }
  function totals(items, extra = {}) {
    const result = { gross: 0, freight: 0, discount: 0, expenses: 0, total: 0, valid: true };
    for (const item of items) {
      const l = line(item);
      result.valid &&= l.valid;
      for (const key of ["gross", "freight", "discount", "expenses", "total"]) result[key] += l[key];
    }
    const changes = [cents(extra.frete, true), cents(extra.seguro, true), cents(extra.outras, true), cents(extra.desconto, true)];
    result.total += changes[0] + changes[1] + changes[2] - changes[3];
    result.valid &&= changes.every(Number.isSafeInteger) && result.total >= 0 &&
      [result.gross, result.freight, result.discount, result.expenses, result.total].every(Number.isSafeInteger);
    return result;
  }
  function merge(item, edits) {
    const next = { ...structuredClone(item || {}), ...edits };
    // Product identity must never stay attached to a different edited SKU.
    if (next.codigoVinculado && String(next.codigo).trim() !== String(next.codigoVinculado).trim()) {
      delete next.productId;
      delete next.codigoVinculado;
    }
    return next;
  }
  function taxTotals(items) {
    const paths = { "Base ICMS": ["icms.base"], "Valor ICMS": ["icms.valor"], "Base ICMS ST": ["icms.baseST"], "Valor ICMS ST": ["icms.valorST"], "Valor IPI": ["ipi.valor"], "Total IS": ["is.valor"], "Total IBS": ["ibs.valorUF", "ibs.valorMunicipal"], "Total CBS": ["cbs.valor"], "Valor ISSQN": ["iss.valor"], "Total A. Tributos": ["outros.valorAproximadoTributos"], PIS: ["pis.valor"], COFINS: ["cofins.valor"] };
    const retentions = { "CSLL retida": ["retencoes.valorCSLL"], "Base IRRF": ["retencoes.baseIRCSLL"], IRRF: ["retencoes.valorIR"] };
    const sum = mapping => Object.fromEntries(Object.entries(mapping).flatMap(([label, fields]) => {
      const values = items.flatMap(item => fields.map(path => path.split(".").reduce((data, k) => data?.[k], item.detalhes))).filter(v => v != null && String(v).trim() !== "");
      if (!values.length) return [];
      const result = values.map(v => cents(v));
      if (!result.every(Number.isSafeInteger) || !Number.isSafeInteger(result.reduce((a, b) => a + b, 0))) throw Error("Confira os valores de " + label + " nos itens.");
      return [[label, result.reduce((a, b) => a + b, 0)]];
    }));
    return { taxes: sum(paths), retentions: sum(retentions) };
  }
  scope.RodrinoxFiscalItemModel = Object.freeze({ decimal, number, cents, line, totals, merge, taxTotals });
})(globalThis);
