"use strict";
(() => {
  let pending = false;
  async function verificar() {
    if (pending) return;
    pending = true;
    try {
      const response = await fetch("/colaborador/api/eu", {cache:"no-store",credentials:"same-origin"});
      if (response.ok && (await response.json()).semModulos) {
        location.replace("/colaborador/sem-modulos.html");
      }
    } catch {
      // A aplicação continua sujeita à verificação do servidor em cada operação.
    } finally {
      pending = false;
    }
  }
  verificar();
  window.addEventListener("focus", verificar);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) verificar(); });
  setInterval(() => { if (!document.hidden) verificar(); }, 15000);
})();
