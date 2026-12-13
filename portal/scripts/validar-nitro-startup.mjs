import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Testa o artefato distribuído: não pode depender dos node_modules da árvore
// fonte, de .env local, de banco, de contas de e-mail ou de serviços fiscais.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const temporary = await mkdtemp(join(tmpdir(), "rodrinox-nitro-startup-"));
let child;
let closed;
let output = "";
try {
  await cp(join(root, ".output/server"), join(temporary, "server"), { recursive: true, dereference: true });
  await mkdir(join(temporary, "public"));
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  const env = {
    PATH: process.env.PATH || "",
    LANG: "C.UTF-8",
    TZ: "America/Sao_Paulo",
    NODE_ENV: "production",
    HOST: "127.0.0.1",
    NITRO_HOST: "127.0.0.1",
    PORT: String(port),
    NITRO_PORT: String(port),
    DOTENV_CONFIG_PATH: join(temporary, "nenhum.env"),
    CENTRAL_PEDIDOS_IMAP: "0",
    SITE_UPLOAD_DIR: join(temporary, "uploads"),
    TASK_ATTACHMENTS_DIR: join(temporary, "anexos"),
  };
  child = spawn(process.execPath, [join(temporary, "server/index.mjs")], {
    cwd: temporary, env, stdio: ["ignore", "pipe", "pipe"],
  });
  closed = once(child, "close");
  for (const stream of [child.stdout, child.stderr]) stream.on("data", bytes => {
    output = (output + bytes.toString()).slice(-12000);
  });
  const deadline = Date.now() + 25000;
  let healthy = false;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/colaborador/health`, {
        signal: AbortSignal.timeout(1500),
      });
      const body = await response.json();
      if (response.status === 200 && body.ok === true && body.service === "portal-colaborador") {
        healthy = true;
        break;
      }
    } catch { /* Aguarda somente a inicialização HTTP local. */ }
    await delay(100);
  }
  assert.ok(healthy, `O pacote Nitro não iniciou corretamente.\n${output}`);
  console.log(`Pacote Nitro isolado iniciou em ${process.version}; /colaborador/health respondeu 200.`);
} finally {
  if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  if (closed) {
    const result = await Promise.race([closed.then(() => true), delay(2000).then(() => false)]);
    if (!result) { child.kill("SIGKILL"); await closed; }
  }
  await rm(temporary, { recursive: true, force: true });
}
