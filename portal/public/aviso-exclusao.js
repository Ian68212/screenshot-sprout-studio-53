(() => {
  function maintenance() {
    if (location.pathname.endsWith("/manutencao.html")) return;
    try { const target=window.top; const original=target.location.pathname+target.location.search+target.location.hash; target.location.replace("/colaborador/manutencao.html?retorno="+encodeURIComponent(original)); } catch { location.replace("/colaborador/manutencao.html"); }
  }
  async function checkMaintenance(){try{const r=await fetchOriginal("/colaborador/api/manutencao/status",{cache:"no-store",credentials:"same-origin"});if(r.ok){const v=await r.json();if(v.ativo&&!v.admin)maintenance();}}catch{}}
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
  checkMaintenance(); setInterval(checkMaintenance,10000); window.addEventListener("focus",checkMaintenance); document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkMaintenance()});
})();