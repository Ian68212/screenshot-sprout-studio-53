import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const base = new URL("../schemas/nfe/PL_010i_v1.02/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", base), "utf8"));
const nomes = new Set([
  "DFeTiposBasicos_v1.00.xsd", "leiauteNFe_v4.00.xsd", "nfe_v4.00.xsd",
  "tiposBasico_v4.00.xsd", "xmldsig-core-schema_v1.01.xsd",
]);
if (manifest.id !== "PL_010i_v1.02" || manifest.arquivos.length !== nomes.size) {
  throw Error("Manifesto de schemas inesperado.");
}
const arquivos = [];
for (const file of manifest.arquivos) {
  if (!nomes.delete(file.nome)) throw Error("Arquivo de schema inesperado.");
  const bytes = await readFile(new URL(file.nome, base));
  if (bytes.length !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
    throw Error("Schema diverge do manifesto oficial: " + file.nome);
  }
  arquivos.push({ ...file, gzip: gzipSync(bytes, { level: 9 }).toString("base64") });
}
const pacote = { id: manifest.id, publicacao: manifest.publicacao, arquivos };
const output = "// Gerado por portal/scripts/empacotar-schemas-nfe.mjs. Não editar.\n" +
  "// Conteúdo oficial inalterado, comprimido para acompanhar o bundle Nitro.\n" +
  "export const pacoteNfeXsd = " + JSON.stringify(pacote, null, 2) + ";\n";
await writeFile(new URL("../src/nfe-xsd-pacote.js", import.meta.url), output);
console.log("Schemas NF-e empacotados e conferidos pelo SHA-256 do manifesto.");
