import { api, el, raiz } from "./ui.js";
import { grupos, camposCliente, controlados, limite } from "./campos-cliente.js?v=3";
const $ = (id) => document.getElementById(id);
let direitos = {},
  pagina = 1,
  sequencia = 0,
  abertura = 0,
  timer,
  selecionado,
  operacao;
let ocupado = false,
  foto = null,
  removerFoto = false,
  previa = "",
  salvo = {};
const iniciais = (nome) =>
  (nome || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join("")
    .toUpperCase() || "•";
const nomeGrupo = (n, grupo) =>
  grupo === "revisao"
    ? n === 1
      ? "contato sem classificação"
      : "contatos sem classificação"
    : n === 1
      ? "cliente"
      : "clientes";

async function listar(p = 1) {
  const rodada = ++sequencia;
  ++abertura;
  const grupo = $("grupo").value;
  $("status").textContent = "Consultando o cadastro…";
  $("lista").replaceChildren();
  $("anterior").hidden = $("proxima").hidden = true;
  $("pagina").textContent = "";
  try {
    const r = await api(
      "/clientes?" + new URLSearchParams({ busca: $("busca").value.trim(), pagina: p, grupo }),
    );
    if (rodada !== sequencia) return;
    if (!r.registros.length && p > 1) return listar(p - 1);
    pagina = p;
    $("anterior").hidden = p === 1;
    $("proxima").hidden = !r.mais;
    $("pagina").textContent = "Página " + p + (r.total ? " de " + Math.ceil(r.total / 25) : "");
    $("status").textContent = r.registros.length
      ? r.total === undefined
        ? ""
        : r.total + " " + nomeGrupo(r.total, grupo)
      : "Nenhum cadastro encontrado.";
    if (!$("busca").value.trim() && r.total !== undefined) { const k = $(grupo === "clientes" ? "k-clientes" : "k-revisao"); if(k) k.textContent = r.total; }
    if (!r.registros.length) return;
    const tabela = el("table"),
      head = tabela.createTHead().insertRow(),
      body = tabela.createTBody();
    for (const t of ["Cliente", "CPF / CNPJ", "IE / RG", "Cidade / UF", "Contato", ""])
      head.append(el("th", t));
    for (const c of r.registros) {
      const row = body.insertRow(),
        n = row.insertCell(),
        ident = el("div", null, "nome-lista"),
        texto = el("div");
      texto.append(el("strong", c.nome));
      if ((c.fantasia && c.fantasia !== c.nome) || c.codigo || c.siglaRestaurante)
        texto.append(
          el(
            "small",
            [
              c.fantasia !== c.nome && c.fantasia,
              c.siglaRestaurante && "Sigla " + c.siglaRestaurante,
              c.codigo && c.codigo !== c.siglaRestaurante && "Código / sigla " + c.codigo,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        );
      ident.append(el("span", iniciais(c.nome), "iniciais"), texto);
      n.append(ident);
      for (const valor of [
        c.documento,
        c.ie,
        [c.cidade, c.uf].filter(Boolean).join(" / "),
        c.email || c.telefone,
      ])
        row.insertCell().textContent = valor || "—";
      const abrir = el("button", "Abrir", "abrir");
      abrir.type = "button";
      abrir.setAttribute("aria-label", "Abrir " + c.nome);
      abrir.onclick = async () => {
        const chamada = ++abertura;
        abrir.disabled = true;
        try {
          const dados = await api("/clientes/" + c.id);
          if (rodada === sequencia && chamada === abertura) editor(dados);
        } catch (e) {
          if (chamada === abertura) $("status").textContent = e.message;
        } finally {
          abrir.disabled = false;
        }
      };
      row.insertCell().append(abrir);
    }
    $("lista").append(tabela);
    $("lista").scrollTop = 0;
  } catch (e) {
    if (rodada === sequencia) $("status").textContent = e.message;
  }
}

const escolhas = {
  papel: [["Cliente","Cliente"],["Fornecedor","Fornecedor"],["Cliente, Fornecedor","Cliente e fornecedor"]],
  pessoa: [
    ["Pessoa Jurídica", "Pessoa Jurídica"],
    ["Pessoa Física", "Pessoa Física"],
  ],
  ieIsento: [
    ["", "Não informado"],
    ["S", "Sim"],
    ["N", "Não"],
  ],
  regime: [
    ["", "Não informado"],
    ["RN", "Regime normal (RN)"],
    ["SN", "Simples Nacional (SN)"],
    ["SIMEI", "SIMEI"],
  ],
};
function entrada(chave, nome, dado, editar) {
  const l = el("label"),
    rotulo = el("span", nome);
  const f = el(
    escolhas[chave]
      ? "select"
      : ["observacoes", "informacoesContato", "contatos"].includes(chave)
        ? "textarea"
        : "input",
  );
  f.name = chave;
  if (escolhas[chave]) {
    for (const [v, s] of escolhas[chave]) f.add(new Option(s, v));
    if (chave==="papel") {
      const roles=String(dado||"").split(/[,;/|]+/).map(p=>p.trim().toLowerCase());
      dado=roles.includes("cliente")&&roles.includes("fornecedor")?"Cliente, Fornecedor":roles.includes("fornecedor")?"Fornecedor":roles.includes("cliente")?"Cliente":"";
      if(!dado)f.add(new Option("Sem classificação",""));
    } else if (dado && !escolhas[chave].some(([v]) => v === dado)) f.add(new Option(dado, dado));
  } else {
    f.maxLength = limite(chave);
    if (f.tagName === "TEXTAREA") {
      l.className = "largo";
      f.rows = chave === "observacoes" ? 5 : 2;
    }
  }
  f.value = dado || (chave === "pessoa" ? "Pessoa Jurídica" : "");
  if (chave === "siglaRestaurante") {
    f.autocapitalize = "characters";
    f.onchange = () => {
      f.value = f.value.toUpperCase();
    };
  }
  f.required = chave === "nome";
  f.disabled = !editar || (controlados.includes(chave)&&chave!=="papel");
  l.append(rotulo, f);
  return l;
}
function secao(guia) {
  for (const [k] of Object.entries(grupos)) {
    const vis = k === guia;
    $("p-" + k).hidden = !vis;
    $("a-" + k).setAttribute("aria-selected", String(vis));
    $("a-" + k).tabIndex = vis ? 0 : -1;
  }
  $("campos").scrollTop = 0;
}
function redefinirPrevia() {
  if (previa) URL.revokeObjectURL(previa);
  previa = "";
}
function urlArquivo(f) {
  return raiz + "/clientes/" + selecionado.id + "/arquivos/" + encodeURIComponent(f.id);
}
function exibirFoto() {
  const anterior = selecionado?.arquivos?.find((a) => a.tipo === "foto");
  const src = previa || (!removerFoto && anterior ? urlArquivo(anterior) : "");
  for (const id of ["retrato", "foto-atual"]) {
    const box = $(id);
    if (!box) continue;
    box.textContent = iniciais($("formulario").elements.nome.value);
    if (src) {
      const img = el("img");
      img.alt = id === "retrato" ? "" : "Foto ou logo do cliente";
      img.src = src;
      img.onerror = () => {
        box.textContent = iniciais($("formulario").elements.nome.value);
      };
      box.replaceChildren(img);
    }
  }
  if ($("retirar")) $("retirar").hidden = !src;
}
function arquivos(p, editar, dados) {
  const bloco = el("section", null, "arquivo-bloco"),
    titulo = el("h3", "Foto ou logo");
  const box = el("span", null, "avatar grande");
  box.id = "foto-atual";
  const linha = el("div", null, "foto-linha"),
    acoes = el("div");
  linha.append(box, acoes);
  bloco.append(titulo, linha);
  p.append(bloco);
  if (editar) {
    const l = el("label", "Escolher imagem"),
      f = el("input");
    f.type = "file";
    f.accept = "image/jpeg,image/png,image/webp";
    f.id = "imagem-cliente";
    const info = el("small", "JPG, PNG ou WebP, até 5 MB.");
    const retirar = el("button", "Remover foto");
    retirar.type = "button";
    retirar.id = "retirar";
    f.onchange = () => {
      const nova = f.files[0];
      if (!nova) return;
      if (nova.size > 5 * 1024 * 1024 || !nova.size) {
        $("mensagem").textContent = "Escolha uma imagem de até 5 MB.";
        f.value = "";
        return;
      }
      redefinirPrevia();
      foto = nova;
      removerFoto = false;
      previa = URL.createObjectURL(nova);
      $("mensagem").textContent = "";
      exibirFoto();
    };
    retirar.onclick = () => {
      redefinirPrevia();
      foto = null;
      removerFoto = true;
      f.value = "";
      exibirFoto();
    };
    l.append(f);
    acoes.append(l, info, retirar);
  }
  const docs = dados?.arquivos?.filter((a) => a.tipo !== "foto") || [];
  if (docs.length) {
    p.append(el("h3", "Arquivos do cadastro"));
    for (const a of docs) {
      const link = el("a", a.nome);
      link.href = urlArquivo(a);
      link.download = "";
      p.append(link);
    }
  }
  if (dados?.adicionais?.length) {
    const det = el("details"),
      dl = el("dl");
    det.append(el("summary", "Outros dados do cadastro"), dl);
    for (const a of dados.adicionais) dl.append(el("dt", a.nome), el("dd", a.valor || "—"));
    p.append(det);
  }
}
function editor(dados) {
  ++abertura;
  selecionado = dados;
  operacao = crypto.randomUUID();
  salvo = {};
  redefinirPrevia();
  foto = null;
  removerFoto = false;
  const editar = dados ? direitos.editarCliente : direitos.criarCliente;
  $("titulo").textContent = dados ? dados.nome : "Novo cliente";
  $("identidade").textContent = dados
    ? [dados.pessoa, dados.documento].filter(Boolean).join(" · ")
    : "Dados do cliente";
  $("abas").replaceChildren();
  $("campos").replaceChildren();
  $("mensagem").textContent = "";
  $("salvar").hidden = !editar;
  $("salvar").textContent = dados && !dados.papel ? "Cadastrar como cliente" : "Salvar";
  $("excluir").hidden = !dados?.papel || !direitos.excluirCliente;
  const keys = Object.keys(grupos);
  for (const [k, nome] of Object.entries(grupos)) {
    const b = el("button", nome),
      p = el("section", null, "painel");
    b.type = "button";
    b.id = "a-" + k;
    p.id = "p-" + k;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", p.id);
    p.setAttribute("role", "tabpanel");
    p.setAttribute("aria-labelledby", b.id);
    b.onclick = () => secao(k);
    b.onkeydown = (e) => {
      let i = keys.indexOf(k);
      if (e.key === "ArrowRight") i = (i + 1) % keys.length;
      else if (e.key === "ArrowLeft") i = (i + keys.length - 1) % keys.length;
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = keys.length - 1;
      else return;
      e.preventDefault();
      secao(keys[i]);
      $("a-" + keys[i]).focus();
    };
    $("abas").append(b);
    $("campos").append(p);
    for (const [c, , label, g] of camposCliente) {
      if (g !== k || (!dados && controlados.includes(c))) continue;
      const l = entrada(c, label, dados?.[c], editar);
      p.append(l);
      salvo[c] = l.lastElementChild.value;
    }
    if (k === "notas") arquivos(p, editar, dados);
  }
  const f = $("formulario").elements;
  const rotular = () => {
    const pf = f.pessoa.value === "Pessoa Física";
    f.ie.parentElement.firstElementChild.textContent = pf ? "RG" : "Inscrição estadual";
    f.ieIsento.parentElement.hidden = pf && !f.ieIsento.value;
  };
  f.pessoa.onchange = rotular;
  rotular();
  exibirFoto();
  secao("geral");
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
  const papel=$("formulario").elements.papel;
  if(!excluir&&selecionado?.id&&papel&&!papel.disabled&&papel.value!==salvo.papel&&papel.value==="Fornecedor"&&!confirm("Reclassificar "+selecionado.nome+" como fornecedor? Ele deixará a lista de clientes e aparecerá no Cadastro de Fornecedores. Os dados e o histórico serão preservados."))return;
  ocupado = true;
  $("salvar").disabled = $("excluir").disabled = $("fechar").disabled = true;
  const form = $("formulario");
  form.inert = true;
  try {
    const id = selecionado?.id,
      b = { versao: selecionado?.versao, operacao };
    for (const [c] of camposCliente) {
      const f = form.elements[c];
      if (f && !f.disabled && (!id || f.value !== salvo[c])) {
        if(c==="papel"){if(id&&f.value)b.classificacao=f.value;}else b[c]=f.value;
      }
    }
    if (removerFoto) b.removerFoto = true;
    let payload = b;
    if (foto && !excluir) {
      payload = new FormData();
      payload.append("cadastro", JSON.stringify(b));
      payload.append("foto", foto, foto.name);
    }
    const buscaNome = b.nome || selecionado?.nome;
    await api("/clientes" + (id ? "/" + id : "") + (excluir ? "/excluir" : ""), payload);
    $("editor").close();
    if (!excluir && (!id || !selecionado.papel)) {
      $("busca").value = buscaNome;
      $("grupo").value = "clientes";
    }
    await listar(id && selecionado.papel ? pagina : 1);
    $("status").textContent = [
      excluir ? "Cliente excluído." : b.classificacao==="Fornecedor"?"Contato reclassificado como fornecedor. Consulte Cadastro de Fornecedores.":"Cadastro salvo.",
      $("status").textContent,
    ]
      .filter(Boolean)
      .join(" ");
  } catch (e) {
    $("mensagem").textContent = e.message;
  } finally {
    ocupado = false;
    form.inert = false;
    $("salvar").disabled = $("excluir").disabled = $("fechar").disabled = false;
  }
}
$("filtros").onsubmit = (e) => {
  e.preventDefault();
  clearTimeout(timer);
  listar();
};
$("busca").oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(() => listar(), 240);
};
$("grupo").onchange = () => {
  clearTimeout(timer);
  listar();
};
$("anterior").onclick = () => listar(pagina - 1);
$("proxima").onclick = () => listar(pagina + 1);
$("novo").onclick = () => editor(null);
$("fechar").onclick = () => $("editor").close();
$("formulario").onsubmit = (e) => {
  e.preventDefault();
  gravar(false);
};
$("formulario").addEventListener(
  "invalid",
  (e) => {
    const p = e.target.closest('[role="tabpanel"]');
    if (p) secao(p.id.slice(2));
  },
  true,
);
$("excluir").onclick = () => gravar(true);
$("editor").onclose = redefinirPrevia;
$("editor").oncancel = (e) => {
  if (ocupado) e.preventDefault();
};
const modalImportacao = $("importacao"),
  entradaPlanilha = $("planilha"),
  botaoImportacao = $("confirmar-importacao"),
  statusImportacao = $("status-importacao");
let previaImportacao = "",
  importando = false;

function redefinirImportacao() {
  previaImportacao = "";
  statusImportacao.textContent = "";
  botaoImportacao.textContent = "Gerar prévia";
  botaoImportacao.hidden = true;
  $("amostra-importacao").hidden = true;
  $("pendencias-importacao").hidden = true;
}
function mostrarPendencias(pendencias) {
  $("pendencias-importacao").hidden = !pendencias.length;
  $("total-pendencias").textContent = pendencias.length + " linhas com pendências";
  $("linhas-pendentes").replaceChildren(
    ...pendencias.map(({ linha, motivo }) => el("li", "Linha " + linha + " · " + motivo)),
  );
}
$("importar").onclick = () => {
  $("form-importacao").reset();
  redefinirImportacao();
  modalImportacao.showModal();
};
$("fechar-importacao").onclick = () => modalImportacao.close();
modalImportacao.oncancel = (e) => {
  if (importando) e.preventDefault();
};
entradaPlanilha.onchange = () => {
  redefinirImportacao();
  botaoImportacao.hidden = !entradaPlanilha.files.length;
};
$("form-importacao").onsubmit = async (e) => {
  e.preventDefault();
  if (importando || !entradaPlanilha.files.length) return;
  const arquivo = entradaPlanilha.files[0];
  if (!/\.xlsx$/i.test(arquivo.name) || !arquivo.size || arquivo.size > 8 * 1024 * 1024) {
    statusImportacao.textContent = "Escolha um arquivo .xlsx de até 8 MB.";
    return;
  }
  importando = true;
  entradaPlanilha.disabled = botaoImportacao.disabled = $("fechar-importacao").disabled = true;
  statusImportacao.textContent = previaImportacao ? "Gravando clientes…" : "Conferindo a planilha…";
  try {
    const form = new FormData();
    form.append("arquivo", arquivo);
    if (previaImportacao) form.append("confirmar", previaImportacao);
    const resposta = await api("/clientes/importar", form);
    mostrarPendencias(resposta.pendencias);
    if (previaImportacao) {
      previaImportacao = "";
      botaoImportacao.hidden = true;
      entradaPlanilha.value = "";
      $("amostra-importacao").hidden = true;
      statusImportacao.textContent =
        resposta.inseridos +
        " novos · " +
        resposta.atualizados +
        " atualizados · " +
        resposta.iguais +
        " já conferidos.";
      clearTimeout(timer);
      $("busca").value = "";
      $("grupo").value = "clientes";
      await listar();
    } else {
      statusImportacao.textContent = resposta.validas + " cadastros identificados na planilha.";
      const amostra = $("amostra-importacao");
      amostra.replaceChildren(
        ...resposta.amostra.map(({ sigla, nome, cidade, uf }) =>
          el(
            "li",
            [sigla, nome, [cidade, uf].filter(Boolean).join(" / ")].filter(Boolean).join(" · "),
          ),
        ),
      );
      amostra.hidden = !resposta.amostra.length;
      if (resposta.validas) {
        previaImportacao = resposta.hash;
        botaoImportacao.textContent = "Confirmar importação";
      } else botaoImportacao.hidden = true;
    }
  } catch (erro) {
    statusImportacao.textContent = erro.message;
  } finally {
    importando = false;
    entradaPlanilha.disabled = botaoImportacao.disabled = $("fechar-importacao").disabled = false;
  }
};
try {
  direitos = (await api("/acesso")).acoes;
  if (!direitos["cadastro-clientes"])
    throw Error("Seu perfil precisa de acesso ao Cadastro de clientes.");
  $("novo").hidden = !direitos.criarCliente;
  $("importar").hidden = !direitos.criarCliente || !direitos.editarCliente;
  await listar();
  if ($("k-clientes")) {
    for (const grupo of ["clientes","revisao"]) {
      api("/clientes?" + new URLSearchParams({busca:"",pagina:1,grupo})).then(r=>{
        if(r.total!==undefined) $("k-"+grupo).textContent=r.total;
      }).catch(()=>{});
    }
    document.querySelectorAll("[data-cl-view]").forEach(b=>b.onclick=()=>{
      $("lista").classList.toggle("cards",b.dataset.clView==="cards");
      document.querySelectorAll("[data-cl-view]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
    });
    document.querySelectorAll("[data-cl-group]").forEach(b=>b.onclick=()=>{
      $("grupo").value=b.dataset.clGroup;$("grupo").dispatchEvent(new Event("change"));
    });
  }
} catch (e) {
  $("status").textContent = e.message;
}
