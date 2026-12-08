// Keep server tooling and the vendor browser outside the website's public directory.
import { spawnSync } from "node:child_process";
import { preparePhotoLibraries } from "./bibliotecas-fotos.js";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { copyFileSync, cpSync, existsSync, mkdirSync } from "node:fs";

const server = ".output/server";
if (existsSync(server)) {
  for (const source of ["portal/scripts/conectar-fotos-bling.js", "portal/src/bling-photo-browser.js"]) {
    const destination = join(server, source);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
}
if (process.platform === "linux" && process.env.BLING_FOTOS_INSTALAR_CHROMIUM === "1") {
  const require = createRequire(import.meta.url);
  const tool = dirname(require.resolve("playwright-core/package.json"));
  const outputPackage = join(server, "node_modules/playwright-core");
  const result = spawnSync(process.execPath, [join(tool, "cli.js"), "install", "--no-shell", "chromium"], {
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: "0" }, stdio: "inherit", timeout: 180000,
  });
  if (result.status === 0 && existsSync(outputPackage)) {
    try {
      const { browserExecutable } = await import("../src/bling-photo-browser.js");
      const executable = await browserExecutable();
      if (executable?.startsWith(join(tool, ".local-browsers") + "/") && process.arch === "x64") {
        try {
          await preparePhotoLibraries(join(dirname(executable), "rodrinox-libs"));
          console.log("[fotos-os] Bibliotecas privadas do Chromium verificadas.");
        } catch (error) {
          console.warn("[fotos-os] Não foi possível preparar as bibliotecas do navegador:", error.message.split("\n")[0]);
        }
      }
      cpSync(join(tool, ".local-browsers"), join(outputPackage, ".local-browsers"), { recursive: true, verbatimSymlinks: true });
      console.log("[fotos-os] Navegador incluído no pacote privado do servidor.");
    } catch (error) {
      console.warn("[fotos-os] Falha ao incluir o navegador no pacote:", error.code || "erro de cópia");
    }
  } else {
    console.warn("[fotos-os] O navegador precisa ser disponibilizado no ambiente de execução.");
  }
}
if (process.platform === "linux" && process.env.BLING_FOTOS_INSTALAR_CHROMIUM === "1") {
  try {
    const { browserExecutable, photoSetupStatus, photoBrowserEnv } = await import("../src/bling-photo-browser.js");
    const executable = await browserExecutable();
    if (executable) {
      const status = await photoSetupStatus({ testar: true });
      console.log("[fotos-os]", status.execucao ? "Navegador iniciado com isolamento." : status.motivo);
      if (!status.execucao) {
        const links = spawnSync("ldd", [executable], { encoding: "utf8", timeout: 4000, env: photoBrowserEnv(executable) });
        const missing = [...(links.stdout || "").matchAll(/(lib[\w.+-]+\.so(?:\.\d+)*)\s*=>\s*not found/g)].map(m => m[1]);
        if (missing.length) console.log("[fotos-os] Bibliotecas ausentes:", [...new Set(missing)].join(", "));
      }
    }
  } catch { console.warn("[fotos-os] Consulte o diagnóstico do navegador no portal."); }
}
