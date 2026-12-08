async function render() {
  const {ativa,mensagem} = await chrome.storage.local.get(["ativa","mensagem"]);
  document.querySelector("#estado").textContent = mensagem || "Use este perfil do Chrome com a Rodrinox e o Bling conectados.";
  const action = document.querySelector("#ativar");
  action.textContent = ativa ? "Pausar" : "Ativar sincronização";
  action.onclick = () => chrome.runtime.sendMessage({acao:ativa ? "pausar":"ativar"});
  document.querySelector("#agora").hidden = !ativa;
}
document.querySelector("#agora").onclick = () => chrome.runtime.sendMessage({acao:"agora"});
chrome.storage.onChanged.addListener(render); render();
