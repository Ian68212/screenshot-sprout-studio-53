import { constants } from "node:fs";
import { access, lstat, readFile, unlink } from "node:fs/promises";
import os from "node:os";
import { createRequire } from "node:module";
import path from "node:path";

export const photoDirectory = path.join(os.homedir(), ".rodrinox-bling-fotos");
export const readyFile = path.join(photoDirectory, "conexao.json");
const profile = path.join(photoDirectory, "perfil");
const origin = "https://www.bling.com.br";
const company = "RODRINOXPRO";
const idPattern = /^[1-9]\d{0,17}$/;

export function orderURL(id) {
  if (!idPattern.test(String(id))) throw new Error("Ordem inválida.");
  return origin + "/ordem.servicos.php#edit/" + id;
}

export class PhotoError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const expired = () => new PhotoError(503, "A conexão de fotos da empresa com o Bling precisa ser renovada pela administração.");

export async function browserExecutable() {
  const { chromium } = await import("playwright-core");
  const installed = chromium.executablePath();
  const suffix = installed.match(/(?:^|[/\\])(chromium-[^/\\]+[/\\].+)$/)?.[1];
  const pkg = path.dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));
  const bundled = suffix ? path.join(pkg, ".local-browsers", suffix) : "";
  const paths = process.env.BLING_FOTOS_CHROME ? [process.env.BLING_FOTOS_CHROME] :
    [bundled, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome-stable", installed];
  for (const candidate of paths) {
    if (path.isAbsolute(candidate) && await access(candidate, constants.X_OK).then(() => true, () => false)) return candidate;
  }
  return null;
}

export function photoBrowserEnv(executablePath) {
  const env = {};
  for (const name of ["PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR", "DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR",
    "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "DBUS_SESSION_BUS_ADDRESS", "SSL_CERT_FILE", "SSL_CERT_DIR", "TZ"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  env.LD_LIBRARY_PATH = path.join(path.dirname(executablePath), "rodrinox-libs");
  return env;
}

let probe;
let probeTime = 0;
async function canStart(executablePath) {
  if (!probe || Date.now() - probeTime > 120000) {
    probeTime = Date.now();
    probe = (async () => {
      let browser;
      try {
        const { chromium } = await import("playwright-core");
        browser = await chromium.launch({ executablePath, env: photoBrowserEnv(executablePath), headless: true, chromiumSandbox: true, timeout: 8000 });
        return { ok: true };
      } catch (error) {
        // Derive a bounded diagnostic from a launch of an empty, temporary profile.
        const message = String(error.message);
        const library = message.match(/error while loading shared libraries:\s*(lib[\w.+-]+\.so(?:\.\d+)*)/i)?.[1];
        let reason = "Não foi possível iniciar o navegador de fotos no servidor.";
        const symbol = message.match(/undefined symbol:\s*([\w.]+)/i)?.[1];
        if (symbol) reason = "As bibliotecas da hospedagem não fornecem a função " + symbol + " necessária ao navegador.";
        else if (library) reason = "O servidor precisa da biblioteca " + library + " para iniciar o navegador de fotos.";
        else if (/no usable sandbox|failed to move to new namespace|namespace sandbox|without --no-sandbox|zygote_host_impl_linux|operation not permitted/i.test(message))
          reason = "A hospedagem impede a inicialização do navegador de fotos com o isolamento do sistema.";
        else if (/GLIBC[\w.]+.{0,16}not found/.test(message))
          reason = "A versão das bibliotecas do sistema da hospedagem é incompatível com o navegador de fotos.";
        else if (/spawn.*EACCES|spawn.*EPERM|permission denied/i.test(message))
          reason = "O serviço do portal está sem permissão de execução para o navegador de fotos.";
        return { ok: false, reason };
      }
      finally { if (browser) await browser.close().catch(() => {}); }
    })();
  }
  return probe;
}

export async function photoSetupStatus({ testar = false } = {}) {
  const executable = await browserExecutable().catch(() => null);
  let authorized = false;
  try {
    const dir = await lstat(photoDirectory);
    if (dir.isDirectory() && dir.uid === process.getuid() && !(dir.mode & 0o077)) {
      const marker = JSON.parse(await readFile(readyFile, "utf8"));
      authorized = marker.empresa === company;
    }
  } catch { /* A fresh installation has no authorized profile. */ }
  const result = executable && (testar || authorized) ? await canStart(executable) : { ok: false };
  return { navegador: Boolean(executable), execucao: result.ok, motivo: result.reason,
    perfil: authorized, disponivel: result.ok && authorized };
}

export async function openPhotoBrowser(headless) {
  const executablePath = await browserExecutable();
  if (!executablePath) throw new PhotoError(503, "O navegador de fotos da empresa está indisponível no servidor.");
  const { chromium } = await import("playwright-core");
  return chromium.launchPersistentContext(profile, {
    executablePath, env: photoBrowserEnv(executablePath),
    headless, chromiumSandbox: true, acceptDownloads: false, timeout: 12000,
  });
}

export async function verifyOrderPage(page, id, number) {
  if (!idPattern.test(String(number))) throw new PhotoError(400, "Número da OS inválido.");
  const title = page.getByRole("heading", { level: 1, name: new RegExp("^Ordem de serviço\\s*[-–#]\\s*" + number + "$", "i") });
  const login = page.getByRole("heading", { name: /Acesse sua conta|Entrar na sua conta/i });
  await title.or(login).first().waitFor({ timeout: 12000 }).catch(() => {});
  if (new URL(page.url()).origin !== origin || /\/login(?:[./?#]|$)/i.test(page.url()) || await login.isVisible()) throw expired();
  if (page.url() !== orderURL(id) || !await title.isVisible() ||
      !await page.getByText(company, { exact: true }).filter({ visible: true }).count()) {
    throw new PhotoError(409, "O Bling não confirmou a empresa e a OS selecionadas.");
  }
}

async function attachments(page, order) {
  await page.goto(orderURL(order.id), { waitUntil: "domcontentloaded" });
  await verifyOrderPage(page, order.id, order.numero);
  await page.getByRole("link", { name: "Anexos", exact: true }).click();
  const panel = page.locator("#attachments");
  await panel.getByRole("button", { name: "Anexar arquivo", exact: true }).waitFor();
  await panel.locator("tbody tr td").first().waitFor();
  return panel;
}

export async function sendPhotoThroughEditor(page, { order, file, attempted, markAttempt, checkRevision }) {
  const cell = area => area.getByRole("cell", { name: file.name, exact: true });
  const panel = await attachments(page, order);
  if (await cell(panel).count() === 1) return;
  await panel.getByRole("button", { name: "Anexar arquivo", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Anexar", exact: true });
  await dialog.waitFor();
  if (attempted) {
    // A previous response may have been lost after the upload. Reuse the file already in Bling.
    const search = dialog.getByRole("textbox");
    if (await search.count() === 1) { await search.fill(file.name); await search.press("Enter"); }
    const stored = cell(dialog);
    try { await stored.waitFor({ timeout: 6500 }); } catch {
      throw new PhotoError(409, "O envio anterior ainda não foi confirmado no Bling. Confira a OS antes de repetir.");
    }
    await stored.click();
  } else {
    await markAttempt();
    await dialog.locator('input[type="file"]').setInputFiles(file);
  }
  // The native upload links the file while its picker can still be open.
  await panel.getByText(file.name, { exact: true }).waitFor({ state: "attached", timeout: 25000 });
  if (await dialog.isVisible()) await dialog.locator(".ui-dialog-titlebar-close").click();
  await cell(panel).waitFor();
  await verifyOrderPage(page, order.id, order.numero);
  await checkRevision();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await page.getByRole("button", { name: /Incluir ordem/i }).waitFor({ timeout: 12000 });
  await page.goto("about:blank");
  const saved = await attachments(page, order);
  await cell(saved).waitFor({ timeout: 8000 });
}

export async function withPhotoBrowser(action) {
  if (!(await photoSetupStatus()).disponivel) throw expired();
  let context;
  let deadline;
  try {
    context = await openPhotoBrowser(true);
    deadline = setTimeout(() => { context.close().catch(() => {}); }, 83000);
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.setDefaultNavigationTimeout(10000);
    return await action(page);
  } catch (error) {
    if (error instanceof PhotoError) {
      if (context && error.status === 503) await unlink(readyFile).catch(() => {});
      throw error;
    }
    throw new PhotoError(502, "O Bling não confirmou a foto. Você pode conferir o envio novamente com a mesma imagem.");
  } finally {
    clearTimeout(deadline);
    if (context) await context.close().catch(() => {});
  }
}
