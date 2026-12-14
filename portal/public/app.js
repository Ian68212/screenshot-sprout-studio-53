window.api = async (url, opts = {}) => {
  let r;
  try { r = await fetch("/colaborador/api/" + url, {
    ...opts, credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Portal": "1" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }); } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("Conexão temporariamente indisponível. Confira sua internet e tente novamente.");
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !["login", "logout", "senha"].includes(url)) {
    // Um serviço integrado também pode devolver 401. Só o portal pode confirmar
    // a perda da sua própria sessão. Não repetir automaticamente uma gravação.
    const loginPage = /^\/colaborador\/(?:index\.html)?$/.test(location.pathname);
    if (!loginPage && url !== "eu") {
      const status = await fetch("/colaborador/api/eu", { credentials: "same-origin", cache: "no-store" })
        .then(res => res.status).catch(() => 0);
      if (status === 401) throw new Error("Sessão não confirmada. Abra o portal em outra aba para recuperar o acesso; seus dados nesta tela foram mantidos.");
      if (!status || status >= 500) throw new Error("Portal temporariamente indisponível. Tente novamente sem fechar esta tela.");
    }
    if (!loginPage && url === "eu") throw new Error("Sessão não confirmada. Entre novamente no portal se o acesso não for restabelecido.");
  }
  if (!r.ok) throw new Error(data.erro || "Erro");
  return data;
};
window.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
window.sair = async () => { await api("logout", { method: "POST" }); location.href = "/colaborador/"; };
document.addEventListener("click", (e) => { if (e.target.id === "sair") { e.preventDefault(); sair(); } });
