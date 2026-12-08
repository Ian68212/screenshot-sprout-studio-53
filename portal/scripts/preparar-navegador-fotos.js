// Keep server tooling and the vendor browser outside the website's public directory.
import { spawnSync } from "node:child_process";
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
      cpSync(join(tool, ".local-browsers"), join(outputPackage, ".local-browsers"), { recursive: true, verbatimSymlinks: true });
      console.log("[fotos-os] Navegador incluído no pacote privado do servidor.");
    } catch (error) {
      console.warn("[fotos-os] Falha ao incluir o navegador no pacote:", error.code || "erro de cópia");
    }
  } else {
    console.warn("[fotos-os] O navegador precisa ser disponibilizado no ambiente de execução.");
  }
}
