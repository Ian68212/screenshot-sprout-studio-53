import { api, el } from "./ui.js";
const $ = (id) => document.getElementById(id);
const campos = [
  ["nome", "Nome / razão social"],
  ["fantasia", "Nome fantasia"],
  ["pessoa", "Tipo de pessoa"],
  ["documento", "CPF / CNPJ"],
  ["email", "E-mail"],
  ["telefone", "Telefone"],
  ["celular", "Celular"],
  ["cep", "CEP"],
  ["endereco", "Endereço"],
  ["numero", "Número"],
  ["complemento", "Complemento"],
  ["bairro", "Bairro"],
  ["cidade", "Cidade"],
  ["uf", "UF"],
];
let direitos = {},
  pagina = 1,
  sequencia = 0,
  selecionado = null,
  op,
  ocupado = false;
async function listar(p = 1) {
  const rodada = ++sequencia;
  $("status").textContent = "Consultando o cadastro…";
  $("lista").replaceChildren();
  $("anterior").hidden = $("proxima").hidden = true;
  $("pagina").textContent = "";
  try {
    const r = await api(
      "/clientes?" +
        new URLSearchParams({ busca: $("busca").value.trim(), pagina: p, grupo: $("grupo").value }),
    );
    if (rodada !== sequencia) return;
    pagina = p;
    $("anterior").hidden = p <= 1;
    $("proxima").hidden = !r.mais;
    $("pagina").textContent = "Página " + p;
    $("status").textContent = r.registros.length
      ? $("grupo").value === "revisao"
        ? "Abra um contato para conferir e cadastrá-lo como cliente."
        : ""
      : "Nenhum cadastro encontrado.";
    if (!r.registros.length) return;
    const t = el("table"),
      h = t.createTHead().insertRow(),
      body = t.createTBody();
    for (const c of ["Nome / razão social", "CPF / CNPJ", "Código", ""]) h.append(el("th", c));
    for (const c of r.registros) {
      const row = body.insertRow(),
        n = row.insertCell();
      n.append(el("span", c.nome));
      if (c.fantasia && c.fantasia !== c.nome) n.append(el("small", c.fantasia));
      row.insertCell().textContent = c.documento || "—";
      row.insertCell().textContent = c.codigo || "—";
      const abrir = el("button", "Abrir");
      abrir.setAttribute("aria-label", "Abrir " + c.nome);
      abrir.onclick = async () => {
        abrir.disabled = true;
        try {
          const dados = await api("/clientes/" + c.id);
          if (rodada === sequencia) editor(dados);
        } catch (e) {
          $("status").textContent = e.message;
        } finally {
          abrir.disabled = false;
        }
      };
      row.insertCell().append(abrir);
    }
    $("lista").append(t);
  } catch (e) {
    if (rodada === sequencia) $("status").textContent = e.message;
  }
}
function editor(dados) {
  selecionado = dados;
  op = crypto.randomUUID();
  const editar = dados ? direitos.editarCliente : direitos.criarCliente;
  $("titulo").textContent = dados ? "Dados do cliente" : "Novo cliente";
  $("campos").replaceChildren();
  $("mensagem").textContent = "";
  $("salvar").hidden = !editar;
  $("salvar").textContent = dados && !dados.papel ? "Cadastrar como cliente" : "Salvar";
  $("excluir").hidden = !dados?.papel || !direitos.excluirCliente;
  for (const [k, label] of campos) {
    const l = el("label", label),
      f = el(k === "pessoa" ? "select" : "input");
    if (k === "pessoa") {
      for (const v of ["Pessoa Jurídica", "Pessoa Física"]) f.add(new Option(v, v));
      f.value = dados?.pessoa || "Pessoa Jurídica";
    } else {
      f.type = "text";
      f.value = dados?.[k] || "";
      f.maxLength = ["nome", "endereco"].includes(k) ? 350 : 220;
    }
    f.name = k;
    f.required = k === "nome";
    f.disabled = !editar;
    l.append(f);
    $("campos").append(l);
  }
  $("editor").showModal();
}
async function gravar(excluir) {
  if (ocupado) return;
  if (
    excluir &&
    !confirm(
      "Excluir " +
        selecionado.nome +
        " do cadastro de clientes? As ordens já registradas conservarão os dados do recebimento.",
    )
  )
    return;
  ocupado = true;
  $("salvar").disabled = $("excluir").disabled = $("fechar").disabled = true;
  try {
    const id = selecionado?.id,
      b = Object.fromEntries(new FormData($("formulario")));
    await api("/clientes" + (id ? "/" + id : "") + (excluir ? "/excluir" : ""), {
      ...b,
      versao: selecionado?.versao,
      operacao: op,
    });
    $("editor").close();
    if (!excluir && (!id || !selecionado.papel)) {
      $("busca").value = b.nome;
      $("grupo").value = "clientes";
    }
    await listar(1);
  } catch (e) {
    $("mensagem").textContent = e.message;
  } finally {
    ocupado = false;
    $("salvar").disabled = $("excluir").disabled = $("fechar").disabled = false;
  }
}
$("filtros").onsubmit = (e) => {
  e.preventDefault();
  listar();
};
$("grupo").onchange = () => listar();
$("anterior").onclick = () => listar(pagina - 1);
$("proxima").onclick = () => listar(pagina + 1);
$("novo").onclick = () => editor(null);
$("fechar").onclick = () => $("editor").close();
$("formulario").onsubmit = (e) => {
  e.preventDefault();
  gravar(false);
};
$("excluir").onclick = () => gravar(true);
$("editor").oncancel = (e) => {
  if (ocupado) e.preventDefault();
};
try {
  direitos = (await api("/acesso")).acoes;
  if (!direitos["cadastro-clientes"])
    throw Error("Seu perfil precisa de acesso ao Cadastro de clientes.");
  $("novo").hidden = !direitos.criarCliente;
  await listar();
} catch (e) {
  $("status").textContent = e.message;
}
