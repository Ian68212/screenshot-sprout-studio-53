// Used by the Linux build. Browser binaries go into Playwright's per-user cache, outside public assets.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";

if (process.platform === "linux" && process.env.BLING_FOTOS_INSTALAR_CHROMIUM === "1") {
  const systemBrowser = [process.env.BLING_FOTOS_CHROME, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome-stable"]
    .some(file => file && existsSync(file));
  if (!systemBrowser) {
    const require = createRequire(import.meta.url);
    const cli = join(dirname(require.resolve("playwright-core/package.json")), "cli.js");
    const result = spawnSync(process.execPath, [cli, "install", "--no-shell", "chromium"], { stdio: "inherit", timeout: 180000 });
    if (result.status !== 0) console.warn("[fotos-os] A instalação do navegador precisa ser concluída pelo administrador do servidor.");
  }
}
