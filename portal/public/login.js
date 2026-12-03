const form = document.getElementById("f");
const emailInput = document.getElementById("email");
const senhaInput = document.getElementById("senha");
const erro = document.getElementById("erro");
const submit = document.getElementById("submit");
const toggle = document.getElementById("toggle-password");

const destino = (usuario) => {
  const painel = usuario?.perfil === "admin" ? "/colaborador/painel/oficial/" : "/colaborador/oficial/";
  const pedido = new URLSearchParams(location.search).get("pedido");
  return /^[1-9]\d{0,15}$/.test(pedido || "") ? painel + "?pedido=" + pedido : painel;
};
const dialog = document.getElementById("password-dialog");
const troca = document.getElementById("change-password");
const erroSenha = document.getElementById("password-error");
let usuarioAtual;

function abrirSessao(usuario) {
  usuarioAtual = usuario;
  const solicitada = new URLSearchParams(location.search).get("senha") === "alterar";
  if (usuario.senha_provisoria || (!usuario.email && solicitada)) {
    document.getElementById("password-instructions").textContent = usuario.senha_provisoria
      ? "Troque a senha provisória para continuar. Use pelo menos 12 caracteres."
      : "Use pelo menos 12 caracteres na nova senha.";
    document.getElementById("cancel-password").textContent = usuario.senha_provisoria ? "Sair" : "Cancelar";
    if (!dialog.open) dialog.showModal();
    return;
  }
  location.replace(destino(usuario));
}

api("eu").then(abrirSessao).catch(() => {});
dialog.addEventListener("cancel", event => event.preventDefault());
document.getElementById("cancel-password").addEventListener("click", async () => {
  try {
    if (usuarioAtual.senha_provisoria) {
      await api("logout", { method: "POST" });
      location.replace("/colaborador/");
    } else {
      location.replace(destino(usuarioAtual));
    }
  } catch (error) {
    erroSenha.textContent = error.message;
  }
});
troca.addEventListener("submit", async event => {
  event.preventDefault();
  const { atual, nova, confirmacao } = Object.fromEntries(new FormData(troca));
  if (nova !== confirmacao) {
    erroSenha.textContent = "As novas senhas precisam ser iguais.";
    return;
  }
  const salvar = troca.querySelector('button[type="submit"]');
  salvar.disabled = true;
  try {
    await api("senha", { method: "POST", body: { atual, nova, confirmacao, chaveDispositivo: window.rpAndroidDeviceKey } });
    troca.reset();
    location.replace(destino(usuarioAtual));
  } catch (error) {
    erroSenha.textContent = error.message;
  } finally {
    salvar.disabled = false;
  }
});

toggle?.addEventListener("click", () => {
  const mostrar = senhaInput.type === "password";
  senhaInput.type = mostrar ? "text" : "password";
  toggle.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
  toggle.setAttribute("aria-pressed", String(mostrar));
  toggle.innerHTML = mostrar
    ? '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path d="m3 3 18 18"/></svg>';
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  erro.textContent = "";
  if (!emailInput.value.trim() || !senhaInput.value) {
    erro.textContent = "Informe seu e-mail corporativo ou nome de usuário e a senha.";
    return;
  }
  submit.disabled = true;
  submit.querySelector("span").textContent = "Verificando acesso...";
  try {
    await api("login", {
      method: "POST",
      body: { identificador: emailInput.value.trim(), senha: senhaInput.value, chaveDispositivo: window.rpAndroidDeviceKey }
    });
    senhaInput.value = "";
    abrirSessao(await api("eu"));
  } catch (error) {
    erro.textContent = error.message || "Não foi possível entrar. Confira suas credenciais.";
  } finally {
    submit.disabled = false;
    submit.querySelector("span").textContent = "Entrar com segurança";
  }
});

const forgotPassword = document.getElementById("forgot-password");
forgotPassword?.addEventListener("click", () => {
  erro.textContent = "Se você usa e-mail corporativo, solicite a redefinição da caixa postal ao responsável pela Hostinger. Se você usa nome de usuário, solicite uma senha provisória à administração do portal.";
});
