if (window.parent !== window && new URLSearchParams(location.search).get("embedded") === "1") {
  document.body.classList.add("telefonia-embedded");
}

const elemento = id => document.getElementById(id);
const formulario = elemento("ramal");
const editor = elemento("editor");
const campos = formulario.elements;
const status = elemento("status");
const erroEditor = elemento("erro-editor");
const novo = elemento("novo");
const endpoint = "/colaborador/api/admin/telefonia/ramais";
let ramais = [];
let pessoas = new Map();
let carregado = false;
let salvando = false;

async function requisitar(url, opcoes) {
  const resposta = await fetch(url, opcoes);
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || "Não foi possível acessar o cadastro de ramais.");
  return dados;
}

const normalizar = valor => String(valor ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const responsavel = ramal => pessoas.get(String(ramal.usuario_id));
const prontoParaAtribuir = ramal => Boolean(ramal.ativo && ramal.usuario_id === null && ramal.tem_webphone);

function celula(linha, rotulo, texto, classe) {
  const campo = linha.insertCell();
  campo.dataset.label = rotulo;
  if (!classe) {
    campo.textContent = texto;
    return campo;
  }
  const selo = document.createElement("span");
  selo.className = classe;
  selo.textContent = texto;
  campo.append(selo);
  return campo;
}

function renderizar() {
  if (!carregado) return;
  const consulta = normalizar(elemento("busca").value);
  const filtros = {
    ativos: ramal => Boolean(ramal.ativo),
    prontos: prontoParaAtribuir,
    inativos: ramal => !ramal.ativo,
    "sem-vinculo": ramal => !responsavel(ramal),
    "sem-senha": ramal => !ramal.tem_senha,
  };
  const filtrar = filtros[elemento("filtro").value];
  const visiveis = ramais.filter(ramal =>
    (!filtrar || filtrar(ramal)) &&
    normalizar([ramal.numero, ramal.usuario_sip, responsavel(ramal)?.nome].join(" ")).includes(consulta)
  );
  const tabela = elemento("ramais");
  tabela.replaceChildren();
  for (const ramal of visiveis) {
    const linha = tabela.insertRow();
    const pessoa = responsavel(ramal);
    const pronto = prontoParaAtribuir(ramal);
    celula(linha, "Ramal", ramal.numero);
    celula(linha, "Colaborador", pessoa ? pessoa.nome + (pessoa.ativo ? "" : " (inativo)") : "Sem vínculo");
    celula(linha, "Usuário SIP", ramal.usuario_sip || "—");
    celula(linha, "Senha SIP", ramal.tem_senha ? "Cadastrada" : "Pendente", ramal.tem_senha ? "badge positive" : "badge");
    celula(linha, "Discador web", ramal.tem_webphone ? "Configurado" : "Pendente", ramal.tem_webphone ? "badge positive" : "badge");
    celula(linha, "Situação", pronto ? "Pronto para atribuição" : ramal.ativo ? "Ativo" : "Inativo",
      pronto ? "badge ready" : ramal.ativo ? "badge positive" : "badge");
    const editar = document.createElement("button");
    editar.type = "button";
    editar.textContent = pronto ? "Atribuir" : "Editar";
    editar.setAttribute("aria-label", editar.textContent + " ramal " + ramal.numero);
    editar.onclick = () => abrirEditor(ramal);
    celula(linha, "Ações", "").append(editar);
  }
  elemento("resultado").textContent = !ramais.length ? "Nenhum ramal cadastrado." :
    !visiveis.length ? "Nenhum ramal corresponde aos filtros." : visiveis.length + " de " + ramais.length + " ramais";
}

async function carregarRamais() {
  const dados = await requisitar(endpoint);
  ramais = dados.ramais;
  pessoas = new Map(dados.pessoas.map(pessoa => [String(pessoa.id), pessoa]));
  elemento("configuracao").hidden = dados.credenciaisConfiguradas;
  campos.senha.disabled = !dados.credenciaisConfiguradas;
  campos.linkWebphone.disabled = !dados.credenciaisConfiguradas;
  elemento("total").textContent = ramais.length;
  elemento("ativos").textContent = ramais.filter(ramal => ramal.ativo).length;
  elemento("prontos").textContent = ramais.filter(prontoParaAtribuir).length;
  elemento("credenciais").textContent = ramais.filter(ramal => ramal.tem_senha).length;
  carregado = true;
  novo.disabled = false;
  renderizar();
}

function abrirEditor(ramal) {
  formulario.reset();
  erroEditor.textContent = "";
  elemento("editor-titulo").textContent = ramal ? "Editar ramal " + ramal.numero : "Novo ramal";
  campos.numero.readOnly = Boolean(ramal);
  campos.numero.value = ramal?.numero ?? "";
  const vinculo = String(ramal?.usuario_id ?? "");
  campos.usuarioId.replaceChildren(new Option("Sem vínculo", ""));
  for (const [id, pessoa] of pessoas) {
    if (pessoa.ativo || id === vinculo) campos.usuarioId.add(new Option(pessoa.nome + (pessoa.ativo ? "" : " (inativo)"), id));
  }
  campos.usuarioId.value = responsavel(ramal ?? {}) ? vinculo : "";
  campos.usuarioSip.value = ramal?.usuario_sip ?? "";
  campos.ativo.checked = Boolean(ramal?.ativo);
  campos.senha.placeholder = ramal?.tem_senha ? "Senha cadastrada" : "";
  elemento("senha-ajuda").textContent = ramal?.tem_senha
    ? "Deixe a senha em branco para mantê-la com o mesmo usuário SIP."
    : "Informe o usuário e a senha SIP para ativar o ramal.";
  campos.linkWebphone.placeholder = ramal?.tem_webphone ? "Link configurado" : "";
  elemento("webphone-ajuda").textContent = ramal?.tem_webphone
    ? "Deixe em branco para manter o discador configurado para o mesmo usuário SIP."
    : "Cole o endereço HTTPS do discador fornecido pela UserVoz para este usuário SIP.";
  editor.showModal();
  (ramal ? campos.usuarioId : campos.numero).focus();
}

novo.onclick = () => abrirEditor();
for (const id of ["fechar", "cancelar"]) elemento(id).onclick = () => editor.close();
editor.addEventListener("close", () => {
  campos.senha.value = "";
  campos.linkWebphone.value = "";
});
editor.addEventListener("cancel", event => { if (salvando) event.preventDefault(); });
elemento("busca").addEventListener("input", renderizar);
elemento("filtro").addEventListener("change", renderizar);

formulario.addEventListener("submit", async event => {
  event.preventDefault();
  if (salvando) return;
  erroEditor.textContent = "";
  if (!campos.numero.readOnly && ramais.some(ramal => ramal.numero === campos.numero.value)) {
    erroEditor.textContent = "Esse ramal já existe. Abra-o pela opção Editar.";
    return;
  }
  salvando = true;
  const botoes = [...formulario.querySelectorAll("button")];
  botoes.forEach(botao => { botao.disabled = true; });
  status.textContent = "";
  const numero = campos.numero.value;
  try {
    await requisitar(endpoint + "/" + encodeURIComponent(numero), {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Portal": "1" },
      body: JSON.stringify({
        usuarioId: campos.usuarioId.value ? Number(campos.usuarioId.value) : null,
        usuarioSip: campos.usuarioSip.value,
        senha: campos.senha.value,
        linkWebphone: campos.linkWebphone.value,
        ativo: campos.ativo.checked,
      }),
    });
    editor.close();
    try {
      await carregarRamais();
      status.textContent = "Ramal " + numero + " salvo.";
      const editar = [...elemento("ramais").querySelectorAll("button")].find(botao => botao.getAttribute("aria-label").endsWith(" ramal " + numero));
      (editar || novo).focus();
    } catch {
      status.textContent = "Ramal salvo. Recarregue a página para atualizar a lista.";
    }
  } catch (error) {
    erroEditor.textContent = error.message;
  } finally {
    salvando = false;
    botoes.forEach(botao => { botao.disabled = false; });
  }
});

carregarRamais().catch(error => {
  status.textContent = error.message;
  elemento("resultado").textContent = "Lista indisponível.";
});
