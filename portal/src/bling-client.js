import { setTimeout as delay } from "node:timers/promises";

export const BLING_API = "https://api.bling.com.br/Api/v3/";
const REQUEST_INTERVAL_MS = 400;

export function createBlingClient({ accessToken, request = fetch, now = Date.now, wait = delay }) {
  let lastStart = -Infinity;
  let blockedUntil = 0;
  let queue = Promise.resolve();

  function reserveRequest() {
    const slot = queue.then(async () => {
      while (true) {
        const remaining = Math.max(lastStart + REQUEST_INTERVAL_MS, blockedUntil) - now();
        if (remaining <= 0) break;
        if (blockedUntil - now() > 1500) return false;
        await wait(remaining);
      }
      lastStart = now();
      return true;
    });
    queue = slot.catch(() => {});
    return slot;
  }

  async function send(url, method, body, token) {
    if (!await reserveRequest()) {
      return Response.json({ error: { type: "TOO_MANY_REQUESTS" } }, {
        status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((blockedUntil - now()) / 1000))) },
      });
    }
    const response = await request(url, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (response.status === 429) {
      const retry = response.headers.get("Retry-After");
      const time = retry && /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry);
      blockedUntil = Math.max(blockedUntil, now() + 1000, Number.isFinite(time) ? time : 0);
    }
    return response;
  }

  return async function blingRequest(path, { method = "GET", body } = {}) {
    const url = new URL(path, BLING_API);
    if (!url.href.startsWith(BLING_API)) throw new Error("invalid_bling_resource");
    const token = await accessToken();
    let response = await send(url, method, body, token);
    if (method !== "GET") return response;
    let activeToken = token;
    if (response.status === 401) {
      await response.body?.cancel();
      activeToken = await accessToken(token);
      response = await send(url, method, body, activeToken);
    }
    const backoff = blockedUntil - now();
    if (response.status !== 429 || backoff > 2000) return response;
    await response.body?.cancel();
    if (backoff > 0) await wait(backoff);
    return send(url, method, body, activeToken);
  };
}
