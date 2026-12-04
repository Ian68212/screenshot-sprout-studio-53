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
        return;
      }
      const controls=document.querySelectorAll("[data-matriz]");
      if(!response.ok || !controls.length)return;
      const menu=await fetch("/colaborador/api/menu/minhas",{cache:"no-store",credentials:"same-origin"});
      const policy=menu.ok?(await menu.json()).botoes:{};
      for(const el of controls){
        const allowed=policy?.[el.dataset.matriz]===true;
        el.toggleAttribute("data-liberado",allowed);
        el.hidden=!allowed;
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
