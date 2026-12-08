const portalUrl = "https://rodrinoxpro.com.br/colaborador/fotos-os/conexao.html";
const orderUrl = "https://www.bling.com.br/ordem.servicos.php";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const notice = mensagem => chrome.storage.local.set({ mensagem });
const busyTabs = new Set();
let running;

async function call(tab, message) {
  const res = await chrome.tabs.sendMessage(tab, message);
  if (!res?.ok) throw Error(res?.erro || "O Chrome não recebeu a confirmação.");
  return res.data;
}
async function ready(tab, tipo) {
  for (let i = 0; i < 40; i++) {
    try { await call(tab, { tipo, acao:"pronto" }); return; } catch { await sleep(350); }
  }
  throw Error(tipo === "bling" ? "Entre no Bling da Rodrinox neste Chrome." : "Abra o portal da Rodrinox neste Chrome.");
}
async function bridge() {
  const tabs = await chrome.tabs.query({ url: portalUrl });
  const tab = tabs[0] || await chrome.tabs.create({ url: portalUrl, active:false });
  await ready(tab.id, "portal");
  return tab.id;
}
async function orderTab(order) {
  const tab = await chrome.tabs.create({ url: orderUrl + "#edit/" + order.id, active:false });
  busyTabs.add(tab.id);
  await chrome.storage.session.set({ abas: [...busyTabs] });
  await ready(tab.id, "bling"); return tab.id;
}
async function closeOwned() {
  for (const id of busyTabs) {
    try {
      const tab = await chrome.tabs.get(id);
      if (!tab.url || new URL(tab.url).hostname.endsWith(".bling.com.br")) await chrome.tabs.remove(id);
    } catch {}
  }
  busyTabs.clear(); await chrome.storage.session.remove("abas");
}
async function sync() {
  if (!(await chrome.storage.local.get("ativa")).ativa) return;
  for (const id of (await chrome.storage.session.get("abas")).abas || []) busyTabs.add(id);
  await closeOwned();
  const portal = await bridge();
  const api = (acao, tarefa, dados) => call(portal,{tipo:"portal",acao,tarefa,dados});
  const { foto } = await api("proxima");
  if (!foto) { await notice("Conectado. Aguardando a próxima foto."); return; }
  const { imagem, reserva, tarefa, ...ordem } = foto;
  const step = (acao, dados = {}) => api(acao, tarefa, { reserva, ...dados });
  const bling = (tab, acao, extra = {}) => call(tab,{tipo:"bling",acao,ordem,...extra});
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000);
  try {
    await notice("Conferindo a OS " + ordem.numero + " no Bling…");
    const tab = await orderTab(ordem);
    if (!(await bling(tab, "conferir")).presente) {
      await step("registrar");
      const linked = await bling(tab, "vincular", { imagem });
      if (!linked.existente) {
        await step("revisar");
        await bling(tab,"salvar").catch(() => {}); // Full-page navigation may close the message port.
        for (let i = 0; i < 60; i++) {
          const current = await chrome.tabs.get(tab);
          if (current.url?.startsWith(orderUrl + "#list")) break;
          await sleep(250);
        }
      }
    }
    const reopened = await orderTab(ordem);
    if (!(await bling(reopened, "conferir")).presente) throw Error("Conferir o anexo na ordem reaberta.");
    await step("confirmar", { ordem: ordem.id, numero: ordem.numero, nome: ordem.nome });
    await notice("Foto anexada e conferida na OS " + ordem.numero + ".");
    return true;
  } catch (err) {
    await step("adiar", { motivo: /conferir/i.test(err.message) ? "conferir" : "aguardando" }).catch(() => {});
    throw err;
  } finally { clearInterval(keepAlive); await closeOwned(); }
}
let requested = false;
function tick() {
  requested = true;
  if (!running) running = (async () => {
    do {
      requested = false;
      if (await sync()) requested = true;
    } while (requested);
  })().catch(err => notice(err.message || "Aguardando a conexão com o portal.")).finally(() => { running = undefined; });
  return running;
}
async function schedule() {
  if ((await chrome.storage.local.get("ativa")).ativa) {
    await chrome.alarms.create("fotos-os", { periodInMinutes:1 }); await tick();
  } else await chrome.alarms.clear("fotos-os");
}
chrome.runtime.onStartup.addListener(schedule);
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("painel.html") });
  }
  await schedule();
});
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === "fotos-os") return tick(); });
chrome.runtime.onMessage.addListener((msg,sender,respond) => {
  if (sender.id === chrome.runtime.id && sender.url === portalUrl && msg?.acao === "fila") {
    void tick(); respond({ ok:true }); return;
  }
  if (sender.url !== chrome.runtime.getURL("painel.html") || !["ativar","pausar","agora"].includes(msg?.acao)) return;
  (async () => {
    if (msg.acao === "agora") await tick();
    else {
      await chrome.storage.local.set({ ativa:msg.acao === "ativar", mensagem:msg.acao === "ativar" ? "Verificando conexão…" : "Sincronização pausada." });
      await schedule();
    }
  })().then(() => respond({ ok:true })).catch(() => respond({ok:false})); return true;
});
