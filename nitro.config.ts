import { defineConfig } from "nitro";

export default defineConfig({
  // Hostinger executa o servidor Node.js persistente.
  preset: "node_server",
  serveStatic: "node",
  // Inclui explicitamente os arquivos do portal no pacote .output/public.
  publicAssets: [
    {
      dir: "./portal/public",
      baseURL: "colaborador",
      maxAge: 0,
      fallthrough: true,
    },
  ],
  serverDir: "./server",
  plugins: ["./portal/src/central-pedidos-worker.js"],
  // O validador XSD roda em worker e resolve o motor em tempo de execução.
  // Inclui o pacote completo também na distribuição isolada da Hostinger.
  traceDeps: ["libxml2-wasm*"],

  // O Portal do Colaborador é um handler Node/Express, não um handler H3.
  // Registrar explicitamente como format "node" preserva req/res originais
  // e evita respostas 200 vazias na conversão entre H3 e Express.
  routes: {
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
