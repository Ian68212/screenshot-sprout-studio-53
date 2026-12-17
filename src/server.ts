import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let maintenanceSnapshot: {active:boolean; checked:number} | undefined;
async function publicMaintenance(host: string) {
  if (maintenanceSnapshot && Date.now()-maintenanceSnapshot.checked < 2000) return maintenanceSnapshot.active;
  try {
    const status = await fetch("https://" + host + "/colaborador/api/manutencao/gateway", {cache:"no-store",signal:AbortSignal.timeout(3500)});
    const marker = status.headers.get("X-Portal-Maintenance");
    if (status.status === 403 && marker === "1" || status.status === 204 && marker === "0") {
      maintenanceSnapshot = {active:marker === "1",checked:Date.now()};
    }
  } catch (error) { console.warn("Consulta de manutenção indisponível", error); }
  return maintenanceSnapshot?.active ?? false;
}
let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // Integração HTTP independente com o portal; nenhuma importação do código dele.
      const url = new URL(request.url);
      if (["rodrinoxpro.com.br","www.rodrinoxpro.com.br"].includes(url.hostname)) {
        if (/^\/(?:admin|adm)\/?$/.test(url.pathname)) {
          return new Response(null, {status:302,headers:{Location:"/colaborador/admin-acesso.html","Cache-Control":"no-store"}});
        }
        if (!url.pathname.startsWith("/colaborador/")) {
          if (await publicMaintenance(url.hostname)) {
            if (request.method !== "GET" && request.method !== "HEAD") return new Response(JSON.stringify({codigo:"MANUTENCAO",erro:"Servidor em processo de atualização."}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Retry-After":"15"}});
            return new Response(null,{status:302,headers:{Location:"/colaborador/manutencao.html?retorno="+encodeURIComponent(url.pathname+url.search),"Cache-Control":"no-store","Retry-After":"15"}});
          }
        }
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
