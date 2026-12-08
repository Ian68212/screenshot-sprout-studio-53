// Run as the portal service user, in an interactive desktop on the server.
// The dedicated profile is created here. Staff and HTTP requests never receive its credentials.
import { chmod, lstat, mkdir, writeFile } from "node:fs/promises";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { photoDirectory, readyFile, openPhotoBrowser, orderURL, verifyOrderPage } from "../src/bling-photo-browser.js";

const [id, numero] = process.argv.slice(2);
if (!/^[1-9]\d{0,17}$/.test(id || "") || !/^[1-9]\d{0,17}$/.test(numero || "")) {
  throw Error("Uso: node scripts/conectar-fotos-bling.js ID_DA_OS NUMERO_DA_OS");
}
await mkdir(photoDirectory, { mode: 0o700, recursive: true });
const dir = await lstat(photoDirectory);
if (!dir.isDirectory() || dir.uid !== process.getuid()) throw Error("Diretório de conexão inválido.");
await chmod(photoDirectory, 0o700);
const context = await openPhotoBrowser(false);
const prompt = createInterface({ input: stdin, output: stdout });
try {
  const page = await context.newPage();
  await page.goto(orderURL(id));
  await prompt.question("Entre na conta corporativa de integração no site oficial do Bling. Depois, pressione Enter aqui. ");
  await page.goto(orderURL(id));
  await verifyOrderPage(page, id, numero);
  await writeFile(readyFile, JSON.stringify({ empresa: "RODRINOXPRO" }), { mode: 0o600 });
  console.log("A conexão de fotos foi validada para a Rodrinox.");
} finally { prompt.close(); await context.close(); }
