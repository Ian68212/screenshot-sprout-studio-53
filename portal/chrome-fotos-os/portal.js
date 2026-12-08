chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id || msg?.tipo !== "portal") return;
  if (msg.acao === "pronto") { respond({ ok: true }); return; }
  const actions = ["registrar","revisar","adiar","confirmar"];
  if (msg.acao !== "proxima" && (!actions.includes(msg.acao) || !/^[1-9]\d{0,17}$/.test(msg.tarefa))) return;
  const path = msg.acao === "proxima" ? "proxima" : msg.tarefa + "/" + msg.acao;
  fetch("/colaborador/api/bling/ordens-servico/fotos-chrome/" + path, {
    method: "POST", cache: "no-store", credentials: "same-origin", redirect: "error",
    headers: { "Content-Type": "application/json", "X-Portal": "1" }, body: JSON.stringify(msg.dados || {}),
  }).then(async res => {
    if ([401,403].includes(res.status)) throw Error("Acesse o portal como administrador com permissão de editar OS neste Chrome.");
    const data = await res.json();
    if (!res.ok) throw Error(data.erro || "O portal está indisponível.");
    respond({ ok: true, data });
  }).catch(err => respond({ ok: false, erro: err.message }));
  return true;
});

// A wake-up contains no file or order data. The worker still claims every photo through the authenticated queue.
let avisos;
function acompanhar(ativa) {
  if (!ativa) { avisos?.close(); avisos = undefined; return; }
  if (avisos && avisos.readyState !== EventSource.CLOSED) return;
  avisos = new EventSource("/colaborador/api/bling/ordens-servico/fotos-chrome/avisos");
  avisos.addEventListener("fila", () => chrome.runtime.sendMessage({ acao: "fila" }).catch(() => {}));
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.ativa) acompanhar(changes.ativa.newValue);
});
chrome.storage.local.get("ativa").then(({ ativa }) => acompanhar(ativa));
