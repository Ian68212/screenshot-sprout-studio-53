const formulario = document.getElementById("ramal");
const tabela = document.getElementById("ramais");
const status = document.getElementById("status");
const campos = formulario.elements;
const endpoint = "/colaborador/api/admin/telefonia/ramais";

async function requisitar(url, opcoes) {
  const resposta = await fetch(url, opcoes);
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || "Não foi possível acessar o cadastro de ramais.");
  return dados;
}

async function carregarRamais() {
  const { ramais, pessoas, credenciaisConfiguradas } = await requisitar(endpoint);
  document.getElementById("configuracao").hidden = credenciaisConfiguradas;
  campos.senha.disabled = !credenciaisConfiguradas;
  campos.usuarioId.replaceChildren(new Option("Sem vínculo", ""));
  const nomes = new Map();
  const vinculados = new Set(ramais.map(ramal => String(ramal.usuario_id)));
  for (const pessoa of pessoas) {
    const id = String(pessoa.id);
    const nome = pessoa.nome + (pessoa.ativo ? "" : " (inativo)");
    nomes.set(id, nome);
    if (pessoa.ativo || vinculados.has(id)) campos.usuarioId.add(new Option(nome, id));
  }

  tabela.replaceChildren();
  for (const ramal of ramais) {
    const linha = tabela.insertRow();
    linha.insertCell().textContent = ramal.numero;
    linha.insertCell().textContent = nomes.get(String(ramal.usuario_id)) || "Sem vínculo";
    linha.insertCell().textContent = ramal.ativo ? "Ativo" : "Inativo";
    const editar = document.createElement("button");
    editar.type = "button";
    editar.className = "sec";
    editar.textContent = "Editar";
    editar.setAttribute("aria-label", "Editar ramal " + ramal.numero);
    editar.onclick = () => {
      campos.numero.value = ramal.numero;
      campos.numero.readOnly = true;
      campos.usuarioId.value = nomes.has(String(ramal.usuario_id)) ? String(ramal.usuario_id) : "";
      campos.usuarioSip.value = ramal.usuario_sip;
      campos.ativo.checked = Boolean(ramal.ativo);
      campos.senha.value = "";
      campos.senha.placeholder = ramal.tem_senha ? "Senha cadastrada" : "";
      campos.usuarioId.focus();
    };
    linha.insertCell().append(editar);
  }
  formulario.hidden = false;
}

formulario.addEventListener("reset", () => {
  campos.numero.readOnly = false;
  campos.senha.placeholder = "";
});

formulario.addEventListener("submit", async event => {
  event.preventDefault();
  const botao = event.submitter || formulario.querySelector("[type=submit]");
  botao.disabled = true;
  status.textContent = "";
  try {
    await requisitar(endpoint + "/" + encodeURIComponent(campos.numero.value), {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Portal": "1" },
      body: JSON.stringify({
        usuarioId: campos.usuarioId.value ? Number(campos.usuarioId.value) : null,
        usuarioSip: campos.usuarioSip.value,
        senha: campos.senha.value,
        ativo: campos.ativo.checked,
      }),
    });
    formulario.reset();
    try {
      await carregarRamais();
      status.textContent = "Ramal salvo.";
    } catch {
      status.textContent = "Ramal salvo. Recarregue a página para atualizar a lista.";
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    botao.disabled = false;
  }
});

carregarRamais().catch(error => { status.textContent = error.message; });
