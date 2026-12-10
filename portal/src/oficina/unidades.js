import { unzipSync, strFromU8 } from "fflate";
import { DOMParser } from "@xmldom/xmldom";
import { normalizeCnpj } from "../bling-catalog.js";
import { falhar, texto } from "./base.js";
const norm = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
const elements = (el, k) => Array.from(el.getElementsByTagNameNS("*", k));
export function lerPlanilha(bytes) {
  if (!bytes?.length || bytes.length > 8 * 1024 * 1024)
    falhar(422, "Envie uma planilha XLSX de até 8 MB.");
  let total = 0;
  const files = unzipSync(bytes, {
    filter: (e) => {
      if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet1\.xml)$/.test(e.name)) return false;
      total += e.originalSize;
      if (total > 16 * 1024 * 1024) falhar(422, "Planilha extensa demais.");
      return true;
    },
  });
  function xml(name) {
    const s = files["xl/" + name];
    if (!s) return null;
    const t = strFromU8(s);
    if (/<!DOCTYPE/i.test(t)) falhar(422, "Estrutura de planilha inválida.");
    return new DOMParser().parseFromString(t, "application/xml");
  }
  const plan = xml("worksheets/sheet1.xml");
  if (!plan) falhar(422, "Primeira aba indisponível.");
  const shared = xml("sharedStrings.xml"),
    strings = shared
      ? elements(shared, "si").map((n) =>
          elements(n, "t")
            .map((t) => t.textContent)
            .join(""),
        )
      : [];
  const linhas = [];
  const rows = elements(plan, "row")
    .map((row, i) => {
      const cells = [];
      for (const c of elements(row, "c")) {
        const ref = /^[A-Z]+/.exec(c.getAttribute("r"))?.[0];
        if (!ref) continue;
        const index = [...ref].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1;
        if (index > 150) continue;
        const v = elements(c, "v")[0]?.textContent ?? "",
          tipo = c.getAttribute("t");
        cells[index] = norm(
          tipo === "s"
            ? strings[Number(v)]
            : tipo === "inlineStr"
              ? elements(c, "t")
                  .map((t) => t.textContent)
                  .join("")
              : v,
        );
      }
      if (cells.some(Boolean)) linhas.push(Number(row.getAttribute("r")) || i + 1);
      return cells;
    })
    .filter((r) => r.some(Boolean));
  if (rows.length < 2 || rows.length > 8001)
    falhar(422, "Confira a primeira aba e o limite de 8.000 linhas.");
  linhas.shift();
  return { colunas: rows.shift(), rows, linhas };
}
export function mapear({ colunas, rows }, mapa = {}) {
  const nomes = colunas.map((s) => norm(s).toUpperCase()),
    idx = (k, defaults) => {
      if (mapa[k] != null && Number(mapa[k]) >= 0) return Number(mapa[k]);
      if (mapa[k] === -1) return -1;
      return nomes.findIndex((n) => defaults.includes(n));
    };
  const cols = {
    sigla: idx("sigla", ["SIGLA"]),
    unidade: idx("unidade", ["NOME DO RESTAURANTE", "UNIDADE"]),
    cnpj: idx("cnpj", ["CNPJ"]),
    cliente: idx("cliente", ["RAZÃO SOCIAL", "RAZAO SOCIAL"]),
  };
  if (
    [cols.sigla, cols.unidade, cols.cnpj].some(
      (i) => !Number.isInteger(i) || i < 0 || i >= colunas.length,
    )
  )
    falhar(422, "Mapeie as colunas sigla, unidade e CNPJ.");
  const encontrados = new Map(),
    pendencias = [],
    vistos = new Set();
  for (const [i, r] of rows.entries()) {
    const sigla = norm(r[cols.sigla]).toUpperCase(),
      unidade = norm(r[cols.unidade]),
      cliente = norm(r[cols.cliente]),
      raw = norm(r[cols.cnpj]);
    const dig = raw.replace(/[.\/\s-]/g, ""),
      cnpj = normalizeCnpj(/^\d{1,14}$/.test(dig) ? dig.padStart(14, "0") : dig) || "";
    if (
      !sigla ||
      sigla.length > 80 ||
      !unidade ||
      unidade.length > 180 ||
      !cnpj ||
      cliente.length > 200
    ) {
      pendencias.push({ linha: i + 2, motivo: "Identificação incompleta" });
      continue;
    }
    const key = sigla + "|" + cnpj;
    const atual = { sigla, unidade, cliente, cnpj };
    if (vistos.has(key)) {
      if (JSON.stringify(encontrados.get(key)) !== JSON.stringify(atual)) {
        encontrados.delete(key);
        pendencias.push({ linha: i + 2, motivo: "Dados conflitantes para a mesma unidade" });
      } else pendencias.push({ linha: i + 2, motivo: "Linha repetida" });
      continue;
    }
    vistos.add(key);
    encontrados.set(key, atual);
  }
  const registros = [...encontrados.values()],
    counts = new Map();
  for (const r of registros) counts.set(r.sigla, (counts.get(r.sigla) || 0) + 1);
  return {
    cols,
    registros,
    pendencias,
    ambiguas: [...counts].filter(([, n]) => n > 1).map(([k]) => k),
  };
}
export async function importar(db, registros) {
  let inseridos = 0,
    atualizados = 0,
    iguais = 0;
  for (const r of registros) {
    const [old] = await db("SELECT * FROM of_unidade WHERE sigla=? AND identidade=? FOR UPDATE", [
      r.sigla,
      r.cnpj,
    ]);
    if (!old) {
      await db("INSERT INTO of_unidade(sigla,identidade,unidade,cliente,cnpj) VALUES(?,?,?,?,?)", [
        r.sigla,
        r.cnpj,
        r.unidade,
        r.cliente,
        r.cnpj,
      ]);
      inseridos++;
    } else if (old.unidade !== r.unidade || old.cliente !== r.cliente) {
      await db("UPDATE of_unidade SET unidade=?,cliente=? WHERE id=?", [
        r.unidade,
        r.cliente,
        old.id,
      ]);
      atualizados++;
    } else iguais++;
  }
  return { inseridos, atualizados, iguais };
}
export async function unidades(db, busca, exata = false) {
  const s = texto(busca, 80).toUpperCase();
  return db(
    "SELECT id,sigla,unidade,cliente,cnpj FROM of_unidade WHERE " +
      (exata ? "sigla=?" : "(sigla LIKE CONCAT(?,'%') OR unidade LIKE CONCAT('%',?,'%'))") +
      " ORDER BY sigla,unidade LIMIT 50",
    exata ? [s] : [s, s],
  );
}
