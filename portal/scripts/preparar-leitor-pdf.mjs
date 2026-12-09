// Nitro empacota a pasta pública. O leitor e seu worker precisam da mesma versão em produção.
import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const resolver = createRequire(import.meta.url);
const destino = new URL("../public/assistencia/leitor/", import.meta.url);
await mkdir(destino, { recursive: true });
for (const nome of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  await copyFile(resolver.resolve("pdfjs-dist/build/" + nome), new URL(nome, destino));
}
