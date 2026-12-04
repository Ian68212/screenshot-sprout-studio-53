(() => {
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
    notify(options?.method || input?.method || "GET", response.url, response.status,
      response.headers.get("X-Permissao-Negada") === "excluir");
    return response;
  };
  const open = XMLHttpRequest.prototype.open;
  const methods = new WeakMap();
  XMLHttpRequest.prototype.open = function(method, ...args) {
    if (!methods.has(this)) this.addEventListener("load", () => notify(methods.get(this),
      this.responseURL, this.status, this.getResponseHeader("X-Permissao-Negada") === "excluir"));
    methods.set(this, method);
    return open.call(this, method, ...args);
  };
})();