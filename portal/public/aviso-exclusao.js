(() => {
  // A manutenção é uma pausa de acesso, não um encerramento de sessão.
  // A mesma página fica por trás da tela integral, mantendo o formulário e a navegação.
  let overlay = null;
  let pending = false;
  let previousOverflow = "";
  let previousFocus = null;
  let observer = null;
  let scheduled = false;
  const blocked = new Map();
  function setInert(el) {
    if (el === overlay || blocked.has(el)) return;
    blocked.set(el, el.hasAttribute("inert"));
    el.setAttribute("inert", "");
  }
  function showMaintenance() {
    if (overlay || location.pathname.endsWith("/manutencao.html")) return;
    if (!document.body) {
      if (!scheduled) {
        scheduled = true;
        document.addEventListener("DOMContentLoaded", () => { scheduled = false; checkMaintenance(); }, { once: true });
      }
      return;
    }
    const dialog = document.createElement("dialog");
    dialog.id = "rp-maintenance-overlay";
    dialog.setAttribute("aria-label", "Servidor em processo de atualização");
    dialog.setAttribute("aria-modal", "true");
    dialog.style.cssText = "position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#071226;z-index:2147483647;overflow:hidden;color:#f5f8ff";
    const fallback = document.createElement("p");
    fallback.style.cssText = "position:absolute;inset:0;display:grid;place-content:center;margin:0;text-align:center;padding:24px;font:600 18px system-ui";
    fallback.textContent = "Servidor em processo de atualização. Por favor, aguarde.";
    const frame = document.createElement("iframe");
    frame.title = "Rodrinox Pro — atualização do servidor";
    frame.src = "/colaborador/manutencao.html?modo=overlay";
    frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;background:#071226";
    dialog.append(fallback, frame);
    overlay = dialog;
    previousFocus = document.activeElement;
    previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") document.exitFullscreen().catch(() => {});
    Array.from(document.body.children).forEach(setInert);
    document.body.append(dialog);
    observer = new MutationObserver(() => Array.from(document.body.children).forEach(setInert));
    observer.observe(document.body, {childList: true});
    dialog.addEventListener("cancel", event => event.preventDefault());
    try { dialog.showModal(); }
    catch { dialog.setAttribute("open", ""); }
    frame.focus();
  }
  function hideMaintenance() {
    if (!overlay) return;
    observer?.disconnect();
    observer = null;
    const dialog = overlay;
    overlay = null;
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    dialog.remove();
    for (const [el, wasInert] of blocked) {
      if (!wasInert) el.removeAttribute("inert");
    }
    blocked.clear();
    document.documentElement.style.overflow = previousOverflow;
    if (previousFocus?.isConnected && typeof previousFocus.focus === "function") previousFocus.focus({preventScroll: true});
    previousFocus = null;
    window.dispatchEvent(new Event("rp-maintenance-ended"));
  }
  function maintenance() {
    if (location.pathname.endsWith("/manutencao.html")) return;
    if (window.top === window) { showMaintenance(); return; }
    try {
      if (typeof window.top.rpMaintenanceShow === "function") window.top.rpMaintenanceShow();
      else {
        const origin = window.top.location.pathname + window.top.location.search + window.top.location.hash;
        window.top.location.replace("/colaborador/manutencao.html?retorno=" + encodeURIComponent(origin));
      }
    } catch { location.replace("/colaborador/manutencao.html"); }
  }
  window.rpMaintenanceShow = showMaintenance;
  async function checkMaintenance() {
    if (pending || location.pathname.endsWith("/manutencao.html")) return;
    pending = true;
    try {
      const r = await fetchOriginal("/colaborador/api/manutencao/status", {
        cache: "no-store", credentials: "same-origin",
        ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? {signal: AbortSignal.timeout(8000)} : {})
      });
      if (!r.ok) return;
      const v = await r.json();
      if (typeof v.ativo !== "boolean") return;
      if (v.ativo && !v.admin) maintenance();
      else hideMaintenance();
    } catch { /* mantém a tela de espera se a conexão não estiver confirmada */ }
    finally { pending = false; }
  }
  const message = "Você não tem permissão para excluir esse documento.";
  function notify(method, url, status, denied) {
    if (status !== 403 || !url) return;
    const target = new URL(url, location.href);
    if (target.origin !== location.origin || !target.pathname.startsWith("/colaborador/api/")) return;
    if (!denied && method.toUpperCase() !== "DELETE" &&
        !(method.toUpperCase() === "POST" && /\/(excluir|delete|remover|lixeira|trash)(\/|$)/i.test(target.pathname))) return;
    if (document.getElementById("aviso-exclusao-negada")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "aviso-exclusao-negada";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-label", message);
    const text = document.createElement("p");
    text.textContent = message;
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Entendi";
    close.onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), {once:true});
    dialog.append(text, close);
    document.body.append(dialog);
    dialog.showModal();
  }
  const fetchOriginal = window.fetch;
  window.fetch = async function(input, options) {
    const response = await fetchOriginal.call(this, input, options);
    if(response.status===503 && response.headers.get("X-Portal-Maintenance")==="1")maintenance();
    notify(options?.method || input?.method || "GET", response.url, response.status,
      response.headers.get("X-Permissao-Negada") === "excluir");
    return response;
  };
  const open = XMLHttpRequest.prototype.open;
  const methods = new WeakMap();
  XMLHttpRequest.prototype.open = function(method, ...args) {
    if (!methods.has(this)) this.addEventListener("load", () => {if(this.status===503&&this.getResponseHeader("X-Portal-Maintenance")==="1")maintenance();notify(methods.get(this),this.responseURL,this.status,this.getResponseHeader("X-Permissao-Negada")==="excluir");});
    methods.set(this, method);
    return open.call(this, method, ...args);
  };

  if (window.top === window) {
    checkMaintenance();
    setInterval(checkMaintenance, 5000);
    window.addEventListener("focus", checkMaintenance);
    window.addEventListener("pageshow", checkMaintenance);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkMaintenance(); });
    window.addEventListener("message", event => {
      if (event.origin === location.origin && overlay && event.source === overlay.querySelector("iframe")?.contentWindow && event.data?.type === "rp-maintenance-available") checkMaintenance();
    });
  }
})();