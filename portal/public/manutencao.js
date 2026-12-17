(() => {
  const status = document.getElementById("maintenance-status");
  const detail = document.getElementById("maintenance-detail");
  let checking = false;
  let restoring = false;
  function render(state, message, description) {
    document.body.dataset.state = state;
    if (status && status.textContent !== message) status.textContent = message;
    if (detail && detail.textContent !== description) detail.textContent = description;
  }
  async function check() {
    if (checking || restoring) return;
    checking = true;
    try {
      const r = await fetch("/colaborador/api/manutencao/status", {
        cache: "no-store",
        credentials: "same-origin",
        ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(8000) } : {})
      });
      if (!r.ok) throw new Error("Status indisponível");
      const s = await r.json();
      if (typeof s.ativo !== "boolean") throw new Error("Resposta inválida");
      if (s.ativo) {
        render("waiting", "Aguardando liberação do servidor", "O acesso será restabelecido automaticamente quando a atualização for concluída.");
        return;
      }
      restoring = true;
      render("online", "Servidor disponível", "Restabelecendo o acesso ao portal…");
      const params = new URLSearchParams(location.search);
      // Quando incorporada por cima do portal, só sinaliza disponibilidade.
      // A página principal confirma o estado no servidor e retira a tela, sem sair da sessão.
      if (params.get("modo") === "overlay" && window.parent !== window) {
        window.parent.postMessage({type: "rp-maintenance-available"}, location.origin);
        return;
      }
      const target = params.get("retorno");
      if (location.pathname.endsWith("/manutencao.html")) {
        let dest = "/colaborador/";
        if (target && target.startsWith("/") && !target.startsWith("//") && !target.includes("\\") && !target.startsWith("/colaborador/manutencao.html")) dest = target;
        location.replace(dest);
      } else location.reload();
    } catch {
      render("offline", "Verificando conexão com o servidor", "Tentaremos novamente em instantes. Não é necessário recarregar.");
    } finally {
      checking = false;
    }
  }
  // Preserva o tempo de espera e o retorno automático da versão anterior.
  setInterval(check, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  check();
})();