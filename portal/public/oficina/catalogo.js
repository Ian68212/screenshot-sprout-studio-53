import { api, el, btn, campo, sel } from "./ui.js";

export function instalarCatalogo(input, atual) {
  const label = input.parentElement,
    box = el("div", null, "catalogo-equipamento");
  label.before(box);
  box.append(label);
  const lista = el("datalist");
  lista.id = "tipos-" + crypto.randomUUID();
  input.setAttribute("list", lista.id);
  input.placeholder = "Digite ou selecione o tipo";
  const detalhes = el("details"),
    abrir = el("summary", "Consultar catálogo");
  box.append(lista, detalhes);
  detalhes.append(abrir);
  const tipos = sel(detalhes, "Tipos cadastrados", [["", "Selecione um tipo"]]);
  const busca = campo(detalhes, "Buscar produto por nome ou código", "search");
  const resultados = el("div", null, "catalogo-opcoes"),
    info = el("div"),
    estado = el("small");
  estado.setAttribute("role", "status");
  detalhes.append(
    btn("Buscar produto", () => produtos()),
    resultados,
    info,
    estado,
  );
  let produto = atual || null,
    rodada = 0,
    rodadaTipos = 0,
    rodadaSaldo = 0,
    timer;
  function informar(e) {
    estado.textContent = e.message;
  }
  function mudarTipo() {
    produto = null;
    ++rodada;
    ++rodadaSaldo;
    info.replaceChildren();
    resultados.replaceChildren();
    estado.textContent = "";
    clearTimeout(timer);
    timer = setTimeout(() => carregarTipos(input.value.trim()).catch(informar), 180);
  }
  async function carregarTipos(termo = "") {
    const n = ++rodadaTipos;
    const rows = await api("/equipamentos/tipos?busca=" + encodeURIComponent(termo));
    if (n !== rodadaTipos || !box.isConnected) return;
    lista.replaceChildren(...rows.map((t) => new Option(t.nome, t.nome)));
    tipos.replaceChildren(
      new Option("Selecione um tipo", ""),
      ...rows.map((t) => new Option(t.nome, t.nome)),
    );
    tipos.value = rows.some((t) => t.nome === input.value) ? input.value : "";
  }
  async function exibirProduto(id) {
    const n = ++rodadaSaldo;
    const p = await api("/equipamentos/produtos/" + id);
    if (n !== rodadaSaldo || !box.isConnected) return;
    produto = p;
    info.replaceChildren(el("strong", [p.codigo, p.nome].filter(Boolean).join(" · ")));
    for (const d of p.depositos) info.append(el("small", d.nome + " · Saldo " + d.saldo));
    if (!p.depositos.length) info.append(el("small", "Sem saldo cadastrado por depósito."));
    info.append(
      btn("Desvincular da OS", () => {
        produto = null;
        ++rodadaSaldo;
        info.replaceChildren();
      }),
    );
    estado.textContent = "";
  }
  async function produtos() {
    const n = ++rodada,
      tipo = input.value.trim(),
      termo = busca.value.trim();
    resultados.replaceChildren();
    if (!tipo) {
      estado.textContent = "Informe primeiro o tipo de equipamento.";
      return;
    }
    const rows = await api("/equipamentos/produtos?" + new URLSearchParams({ tipo, busca: termo }));
    if (n !== rodada || !box.isConnected) return;
    estado.textContent = !rows.length && termo ? "Nenhum produto encontrado." : "";
    for (const p of rows)
      resultados.append(
        btn([p.codigo, p.nome].filter(Boolean).join(" · "), async () => {
          produto = p;
          await exibirProduto(p.id);
        }),
      );
  }
  tipos.onchange = () => {
    if (!tipos.value) return;
    input.value = tipos.value;
    mudarTipo();
    busca.value = "";
    produtos().catch(informar);
  };
  input.addEventListener("input", mudarTipo);
  input.addEventListener("oficina:selecionar-produto", (event) => {
    const p=event.detail;
    if(!p?.id || !p.nome)return;
    input.value=p.nome;
    mudarTipo();
    produto={id:p.id,nome:p.nome,codigo:p.codigo};
    exibirProduto(p.id).catch(informar);
  });
  input.addEventListener("focus", () => carregarTipos(input.value.trim()).catch(informar));
  busca.oninput = () => {
    ++rodada;
    resultados.replaceChildren();
  };
  busca.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      produtos().catch(informar);
    }
  };
  detalhes.ontoggle = () => {
    if (!detalhes.open) return;
    clearTimeout(timer);
    carregarTipos().catch(informar);
    if (produto) exibirProduto(produto.id).catch(informar);
    if (input.value.trim()) produtos().catch(informar);
  };
  carregarTipos().catch(informar);
  return () => produto?.id || null;
}

export function catalogoEstoque(root) {
  const busca = campo(root, "Buscar tipo de equipamento", "search"),
    resultados = el("div"),
    produtos = el("div");
  let rodada = 0;
  async function consultar() {
    const n = ++rodada;
    produtos.replaceChildren();
    resultados.replaceChildren();
    const tipos = await api("/equipamentos/tipos?busca=" + encodeURIComponent(busca.value.trim()));
    if (n !== rodada) return;
    if (!tipos.length) resultados.append(el("p", "Nenhum tipo encontrado."));
    for (const t of tipos)
      resultados.append(
        btn(t.nome, async () => {
          const atual = ++rodada;
          produtos.replaceChildren();
          const rows = await api("/equipamentos/produtos?tipo=" + encodeURIComponent(t.nome));
          if (atual !== rodada) return;
          produtos.append(el("h3", t.nome));
          if (!rows.length) produtos.append(el("p", "Nenhum produto vinculado a este tipo."));
          const saldo = el("div");
          for (const p of rows)
            produtos.append(
              btn([p.codigo, p.nome].filter(Boolean).join(" · "), async () => {
                const versao = ++rodada;
                const d = await api("/equipamentos/produtos/" + p.id);
                if (versao !== rodada) return;
                saldo.replaceChildren(el("strong", p.nome));
                for (const dep of d.depositos)
                  saldo.append(el("p", dep.nome + " · Saldo " + dep.saldo));
                if (!d.depositos.length)
                  saldo.append(el("p", "Sem saldo cadastrado por depósito."));
              }),
            );
          produtos.append(saldo);
        }),
      );
  }
  root.append(btn("Buscar tipo", consultar), resultados, produtos);
  busca.onkeydown = (e) => {
    if (e.key === "Enter") consultar().catch((e) => (resultados.textContent = e.message));
  };
  return consultar();
}

export function instalarCatalogoAcabados(input, atual) {
  const label = input.parentElement,
    box = el("div", null, "catalogo-equipamento");
  label.before(box);
  box.append(label);
  const lista = el("datalist");
  lista.id = "acabados-" + crypto.randomUUID();
  input.setAttribute("list", lista.id);
  input.placeholder = "Digite ou selecione um produto acabado";
  box.append(lista);
  let produto = atual || null, rodada = 0, timer, mapa = new Map();
  async function carregar(termo = "") {
    const n = ++rodada;
    const rows = await api("/equipamentos/acabados?busca=" + encodeURIComponent(termo));
    if (n !== rodada || !box.isConnected) return;
    mapa = new Map(rows.map((p) => [String(p.nome).trim().toUpperCase(), p]));
    lista.replaceChildren(...rows.map((p) => {
      const option = new Option(p.nome, p.nome);
      if (p.codigo) option.label = p.codigo;
      return option;
    }));
    const selecionado = mapa.get(input.value.trim().toUpperCase());
    if (selecionado) produto = selecionado;
  }
  input.addEventListener("focus", () => carregar(input.value.trim()).catch(() => {}));
  input.addEventListener("input", () => {
    produto = mapa.get(input.value.trim().toUpperCase()) || null;
    clearTimeout(timer);
    timer = setTimeout(() => carregar(input.value.trim()).catch(() => {}), 180);
  });
  carregar(input.value.trim()).catch(() => {});
  return () => produto?.id || atual?.id || null;
}
