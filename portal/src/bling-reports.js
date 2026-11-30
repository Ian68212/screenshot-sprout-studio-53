import { cents, isBlingDate, isBlingId, isFinancePeriod } from "./bling-finance.js";

export function salesPeriods(from, to, maxSlices) {
  if (!isBlingDate(from) || !isBlingDate(to) || from > to) return null;
  const periods = [];
  let start = from;
  for (let slice = 0; slice < maxSlices; slice++) {
    if (isFinancePeriod(start, to)) return [...periods, [start, to]];
    const next = new Date(start);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    const end = new Date(next);
    end.setUTCDate(end.getUTCDate() - 1);
    const lastDay = end.toISOString().slice(0, 10);
    if (!isFinancePeriod(start, lastDay)) return null;
    periods.push([start, lastDay]);
    start = next.toISOString().slice(0, 10);
  }
  return null;
}

export function summarizeSales(rows, grouping) {
  const groups = new Map();
  for (const row of rows) {
    const id = grouping === "canal" ? String(row.loja?.id || "") :
      grouping === "dia" ? row.data : row.data.slice(0, 7);
    if (!groups.has(id)) {
      groups.set(id, { periodo: id || "Sem canal informado", pedidos: 0, total: 0, semValor: 0 });
    }
    const group = groups.get(id);
    const value = cents(row.total);
    group.pedidos++;
    if (value === null) group.semValor++;
    else group.total += value;
  }
  return [...groups.values()]
    .sort((a, b) => a.periodo.localeCompare(b.periodo, "pt-BR", { numeric: true }))
    .map(group => ({ ...group, total: group.semValor ? null : group.total / 100 }));
}

export function summarizeCashMovements(rows) {
  const accounts = new Map();
  for (const row of rows) {
    if (row.situacao !== "R" || !isBlingDate(row.data)) continue;
    const id = isBlingId(row.contaFinanceira?.id) ? String(row.contaFinanceira.id) : "";
    if (!accounts.has(id)) {
      accounts.set(id, {
        contaFinanceira: row.contaFinanceira?.descricao || row.contaFinanceira?.nome || id || "Sem conta informada",
        lancamentos: 0, creditos: 0, debitos: 0, incompletos: 0,
      });
    }
    const group = accounts.get(id);
    const value = cents(row.valor);
    group.lancamentos++;
    if (value === null || value < 0 || !["C", "D"].includes(row.debCred)) group.incompletos++;
    else if (row.debCred === "C") group.creditos += value;
    else group.debitos += value;
  }
  return [...accounts.values()]
    .sort((a, b) => a.contaFinanceira.localeCompare(b.contaFinanceira, "pt-BR"))
    .map(group => ({
      ...group,
      creditos: group.incompletos ? null : group.creditos / 100,
      debitos: group.incompletos ? null : group.debitos / 100,
      movimentoLiquido: group.incompletos ? null : (group.creditos - group.debitos) / 100,
    }));
}
