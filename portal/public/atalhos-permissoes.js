(() => {
  const root = document.documentElement;
  let pending;
  function refresh() {
    if (pending) return pending;
    pending = (async () => {
      let grants = {};
      try {
        const response = await fetch("/colaborador/api/menu/minhas", {cache:"no-store", credentials:"same-origin"});
        if (response.ok) grants = (await response.json()).botoes || {};
      } catch {}
      root.toggleAttribute("data-caixa-liberada", grants["link.email"] === true);
      root.toggleAttribute("data-ligacao-liberada", grants["ligacao-telefonica"] === true);
      if (grants["ligacao-telefonica"] === true) window.dispatchEvent(new Event("rp-ligacao-liberada"));
      return grants;
    })().finally(() => { pending = null; });
    return pending;
  }
  window.addEventListener("pageshow", refresh);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  refresh();
})();