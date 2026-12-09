import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { csvRows } from "./service-order-history.js";

export const sections = {
  contatos: "Contatos", produtos: "Produtos", pedidos_compra: "Pedidos de compra",
  pedidos_venda: "Pedidos de venda", caixa_bancos: "Caixa e bancos", contas_receber: "Contas a receber",
  contas_pagar: "Contas a pagar", saldos_estoque: "Saldos de estoque", nfe: "NF-e e eventos", guiasPagamento: "Guias de pagamento",
};
const MiB = 1024 * 1024;
const filename = /^(?:backup_[a-f0-9]{64}(?: \(\d+\))?|Bling-Rodrinox-\d{4}-\d{2}-\d{2})\.zip$/i;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const decode = bytes => new TextDecoder("utf-8", { fatal:true }).decode(bytes);

export function diretoriosDeHistorico() {
  const home = homedir();
  const roots = [process.cwd(), fileURLToPath(import.meta.url)].map(p=>p.match(/^(.+?\/domains\/rodrinoxpro\.com\.br)(?:\/|$)/)?.[1]).filter(Boolean);
  const directories = process.env.RODRINOX_HISTORICO_DIR ? [process.env.RODRINOX_HISTORICO_DIR] : [
    path.join(home, "domains/rodrinoxpro.com.br/storage/historico-bling"),
    path.join(home, "storage/historico-bling"),
    ...roots.map(root=>path.join(root,"storage/historico-bling")),
  ];
  return [...new Set(directories)];
}
export async function backupFiles() {
  const directories = diretoriosDeHistorico();
  const files = [];
  for (const dir of new Set(directories)) {
    let entries;
    try { entries = await readdir(dir, {withFileTypes:true}); }
    catch (err) { if (err.code === "ENOENT") continue; throw err; }
    for (const entry of entries) if (entry.isFile() && filename.test(entry.name)) {
      files.push({ name:entry.name, path:path.join(dir,entry.name) });
    }
  }
  return files;
}
export async function readBackup(name) {
  const matches = (await backupFiles()).filter(item => item.name === name);
  if (matches.length !== 1) throw Error("Selecione um único backup disponível na pasta privada.");
  const fd = await open(matches[0].path,constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size > 48 * MiB) throw Error("O arquivo excede o limite de leitura de 48 MB.");
    return parseBackup(await fd.readFile());
  } finally { await fd.close(); }
}
function unpack(bytes) {
  let total = 0;
  const names = new Set();
  const result = unzipSync(bytes, {filter(entry) {
    if (entry.name.endsWith("/")) return false;
    total += entry.originalSize;
    if (entry.originalSize > 64 * MiB || total > 160 * MiB || names.size >= 25000 ||
        names.has(entry.name) || /(^\/|(^|\/)\.\.(\/|$)|[\\\u0000-\u001f])/.test(entry.name)) throw Error("Estrutura de ZIP inválida.");
    names.add(entry.name);
    return true;
  }});
  return Object.entries(result);
}
export function parseBackup(bytes) {
  const tables = [], documents = [];
  for (const [name, content] of unpack(bytes)) {
    const module = name.replace(/\.(csv|zip)$/i,"");
    if (!Object.hasOwn(sections,module)) throw Error("O backup contém um módulo desconhecido. É necessária revisão antes de importar.");
    if (name === module + ".csv" && !["nfe","guiasPagamento"].includes(module)) {
      const [header,...body] = csvRows(decode(content));
      if (!header || body.some(row => row.cells.length !== header.cells.length)) throw Error("Colunas inconsistentes em " + name);
      tables.push({module,columns:header.cells,rows:body.map(r=>r.cells)});
    } else if (name === module + ".zip" && ["nfe","guiasPagamento"].includes(module)) {
      for (const [original,data] of unpack(content)) {
        if (Buffer.byteLength(original)>240) throw Error("Nome de documento muito longo.");
        documents.push({module,name:original,bytes:Buffer.from(data),digest:sha(data)});
      }
    } else throw Error("Formato inesperado em " + name);
  }
  if (!tables.length && !documents.length) throw Error("Backup vazio.");
  return {digest:sha(bytes), tables, documents};
}
