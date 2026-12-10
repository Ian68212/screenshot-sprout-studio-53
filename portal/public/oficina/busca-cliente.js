import { api, el } from "./ui.js";

export function instalarBuscaCliente(input, selecionar) {
  const label = input.parentElement,
    caixa = el("div", null, "busca-cliente");
  label.before(caixa);
  const linha = el("div", null, "busca-cliente-linha"),
    lupa = el("button");
  lupa.type = "button";
  lupa.title = "Buscar cliente cadastrado";
  lupa.setAttribute("aria-label", lupa.title);
  lupa.innerHTML =
    '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>';
  const resultado = el("div", null, "busca-cliente-resultados");
  resultado.hidden = true;
  resultado.setAttribute("aria-label", "Clientes encontrados");
  const estado = el("p");
  estado.setAttribute("role", "status");
  caixa.append(label, resultado);
  label.after(linha);
  if (!input.id) input.id = "cliente-da-ordem";
  label.htmlFor = input.id;
  linha.append(input, lupa);
  let rodada = 0,
    timer;
  function fechar() {
    clearTimeout(timer);
    ++rodada;
    resultado.hidden = true;
    lupa.setAttribute("aria-expanded", "false");
  }
  fechar();
  async function consultar(pagina = 1) {
    clearTimeout(timer);
    const n = ++rodada;
    resultado.hidden = false;
    lupa.setAttribute("aria-expanded", "true");
    estado.textContent = "Buscando clientes…";
    resultado.replaceChildren(estado);
    try {
      const dados = await api(
        "/busca-clientes?" + new URLSearchParams({ busca: input.value.trim(), pagina }),
      );
      if (n !== rodada || !caixa.isConnected) return;
      estado.textContent = dados.registros.length
        ? "Selecione o cliente"
        : "Nenhum cliente encontrado.";
      for (const c of dados.registros) {
        const botao = el("button");
        botao.type = "button";
        botao.append(
          el("strong", c.nome),
          el("small", [c.fantasia, c.documento].filter(Boolean).join(" · ")),
        );
        botao.onclick = () => {
          if (selecionar(c) !== false) {
            fechar();
            input.focus();
          }
        };
        resultado.append(botao);
      }
      for (const [nome, p] of [
        ["Anterior", pagina - 1],
        ["Próxima", dados.mais ? pagina + 1 : 0],
      ])
        if (p > 0) {
          const b = el("button", nome);
          b.type = "button";
          b.onclick = () => consultar(p);
          resultado.append(b);
        }
    } catch (e) {
      if (n === rodada) estado.textContent = e.message;
    }
  }
  lupa.onclick = () => (resultado.hidden ? consultar() : fechar());
  input.addEventListener("input", () => {
    fechar();
    if (input.value.trim().length >= 2) timer = setTimeout(consultar, 220);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (resultado.hidden) consultar().then(() => resultado.querySelector("button")?.focus());
      else resultado.querySelector("button")?.focus();
    }
  });
  caixa.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      fechar();
      input.focus();
    }
  });
  caixa.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !caixa.contains(e.relatedTarget)) fechar();
  });
}
