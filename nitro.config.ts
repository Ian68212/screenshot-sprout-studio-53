import { defineConfig } from "nitro";
import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const resolveBuildDependency = createRequire(import.meta.url);

export default defineConfig({
  // Hostinger executa o servidor Node.js persistente.
  preset: "node_server",
  serveStatic: "node",
  // O leitor de DANFE depende do worker e dos binários do canvas em runtime.
  // Mantê-los externos ao bundle e copiar o pacote completo evita que o Nitro
  // gere um chunk pdfjs sem o pdf.worker.mjs correspondente.
  traceDeps: ["pdfjs-dist*", "@napi-rs/canvas*"],
  // Os arquivos do portal ficam fora da camada estática pública: Express aplica autenticação e manutenção.
  serverDir: "./server",
  plugins: ["./portal/src/central-pedidos-worker.js"],
  // O worker resolve esta dependência em tempo de execução. Copiá-la de forma
  // explícita evita um import artificial no bootstrap só para induzir tracing.
  hooks: {
    compiled: async (nitro) => {
      const source = dirname(resolveBuildDependency.resolve("libxml2-wasm/package.json"));
      const target = join(nitro.options.output.serverDir, "node_modules", "libxml2-wasm");
      await mkdir(dirname(target), { recursive: true });
      await cp(source, target, { recursive: true, dereference: true, force: true });
      await cp(join(process.cwd(), "portal", "public"), join(nitro.options.output.serverDir, "portal-public"), { recursive: true, dereference: true, force: true });
    },
  },

  // O Portal do Colaborador é um handler Node/Express, não um handler H3.
  // Registrar explicitamente como format "node" preserva req/res originais
  // e evita respostas 200 vazias na conversão entre H3 e Express.
  routes: {
    "/admin": { handler: "./portal/src/server.js", format: "node" },
    "/admin/": { handler: "./portal/src/server.js", format: "node" },
    "/adm": { handler: "./portal/src/server.js", format: "node" },
    "/adm/": { handler: "./portal/src/server.js", format: "node" },
    "/tvapp": { handler: "./portal/src/tvapp-entry.js", format: "node" },
    "/tvapp/": { handler: "./portal/src/tvapp-entry.js", format: "node" },
    "/tv": { handler: "./portal/src/tv-entry.js", format: "node" },
    "/tv/": { handler: "./portal/src/tv-entry.js", format: "node" },
    "/colaborador": {
      handler: "./portal/src/server.js",
      format: "node",
    },
    "/colaborador/**": {
      handler: "./portal/src/server.js",
      format: "node",
    },
  },
});
