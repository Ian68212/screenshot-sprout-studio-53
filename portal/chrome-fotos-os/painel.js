if (location.protocol === "chrome-extension:" && globalThis.chrome?.runtime?.id) {
  document.querySelector("#instalacao").hidden = true;
  document.querySelector("#sincronizacao").hidden = false;
  const status = document.querySelector("#estado");
  const activate = document.querySelector("#ativar");
  const checkNow = document.querySelector("#agora");

  function showError() {
    status.textContent = "O Chrome não respondeu. Reabra a extensão pelo ícone de quebra-cabeça.";
  }

  async function send(acao) {
    try {
      const result = await chrome.runtime.sendMessage({ acao });
      if (!result?.ok) showError();
    } catch {
      showError();
    }
  }

  async function render() {
    try {
      const { ativa, mensagem } = await chrome.storage.local.get(["ativa", "mensagem"]);
      status.textContent = mensagem || "Mantenha o portal da Rodrinox e o Bling conectados neste perfil do Chrome.";
      activate.textContent = ativa ? "Pausar" : "Ativar sincronização";
      activate.onclick = () => send(ativa ? "pausar" : "ativar");
      activate.hidden = false;
      checkNow.hidden = !ativa;
    } catch {
      showError();
    }
  }

  checkNow.onclick = () => send("agora");
  chrome.storage.onChanged.addListener(render);
  render();
}
