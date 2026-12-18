import { api, el, btn, campo, sel, modal, link } from "./ui.js";
import { montarPainel } from "./rede-painel.js?v=busca-avancada-20261218";
export function recebidos(configurar) {
  const m = modal("Recebimentos de equipamentos");
  if (configurar) m.append(btn("Gerenciar acessos da rede", acessos));
  const root = el("div");
  m.append(root);
  return montarPainel(root, (params) => api("/recebimentos?" + params), true);
}
async function acessos() {
  const m = modal("Acessos de acompanhamento");
  const nome = campo(m, "Identificação do acesso");
  const tipo = sel(m, "Tipo de acesso", [
    ["cliente","Cliente"],
    ["fornecedor","Fornecedor"],
    ["parceiro","Parceiro"],
    ["prestador","Prestador de serviço"],
    ["gestor_rede","Gestor de rede"],
    ["unidade_rede","Unidade da rede"],
  ]);
  const usuario = campo(m, "Usuário de acesso");
  usuario.placeholder = "Ex.: gestor.arcos";
  const senha = campo(m, "Senha inicial", "password");
  senha.placeholder = "6 dígitos";
  senha.inputMode = "numeric";
  senha.maxLength = 6;
  senha.pattern = "\\d{6}";
  const escopo = sel(m, "Abrangência", [
    ["unidade", "Somente uma unidade da rede"],
    ["rede", "Gestor · toda a rede Arcos Dourados"],
  ]);
  const busca = campo(m, "Sigla da unidade"),
    unidade = sel(m, "Unidade", [["", "Selecione a unidade"]]);
  const pesquisar = btn("Buscar unidade", async () => {
    const sigla = busca.value.trim();
    if (!sigla) throw Error("Informe a sigla.");
    const rows = await api("/unidades?exata=1&busca=" + encodeURIComponent(sigla));
    if (busca.value.trim() !== sigla) return;
    unidade.replaceChildren(
      new Option("Selecione a unidade", ""),
      ...rows.map((u) => new Option(u.sigla + " · " + u.unidade + " · " + u.cnpj, u.id)),
    );
    if (rows.length === 1) unidade.value = rows[0].id;
  });
  busca.oninput = () => unidade.replaceChildren(new Option("Selecione a unidade", ""));
  escopo.onchange = () => {
    for (const campo of [busca.parentElement, unidade.parentElement, pesquisar])
      campo.hidden = escopo.value !== "unidade";
  };
  m.append(pesquisar);
  const central = link("Abrir Central de Acessos Externos", "/colaborador/oficina/acessos-externos.html");
  central.target = "_blank";
  central.rel = "noopener noreferrer";
  m.append(central);
  const saida = el("div"),
    lista = el("div");
  const avisoCopia = el("p");
  avisoCopia.setAttribute("role", "status");
  function acoesLink(caminho) {
    const url = new URL(caminho, location.origin).href;
    const abrir = link("Acessar link", url);
    abrir.target = "_blank";
    abrir.rel = "noopener noreferrer";
    const copiar = btn("Copiar link", async () => {
      try {
        await navigator.clipboard.writeText(url);
        avisoCopia.textContent = "Link copiado.";
      } catch {
        saida.replaceChildren();
        const input = campo(saida, "Link para copiar", "text", url);
        input.readOnly = true;
        input.focus();
        input.select();
        avisoCopia.textContent = "Copie o endereço selecionado.";
      }
    });
    return [abrir, copiar];
  }
  const carregar = async () => {
    const rows = await api("/rede/acessos");
    lista.replaceChildren(el("h3", "Acessos ativos"));
    for (const a of rows) {
      const linha = el(
        "p",
        a.nome + " · " + (a.sigla ? a.sigla + " · " + a.unidade : "Toda a rede") + " ",
      );
      linha.className = "rede-acesso";
      if (a.usuario) linha.append(el("span", "Usuário: " + a.usuario + " · "));
      linha.append(
        ...acoesLink(a.caminho),
        btn("Revogar", async () => {
          await api("/rede/acessos/" + a.id + "/revogar", {});
          saida.replaceChildren();
          avisoCopia.textContent = "";
          await carregar();
        }),
      );
      lista.append(linha);
    }
    if (!rows.length) lista.append(el("p", "Nenhum acesso ativo."));
  };
  m.append(
    btn(
      "Criar acesso externo",
      async () => {
        if (!nome.value.trim() || !usuario.value.trim() || !/^\\d{6}$/.test(senha.value) || (escopo.value === "unidade" && !unidade.value))
          throw Error("Identifique o acesso, defina o usuário e uma senha de exatamente 6 dígitos.");
        const r = await api("/rede/acessos", {
          nome: nome.value.trim(),
          tipo: tipo.value,
          usuario: usuario.value.trim(),
          senha: senha.value,
          escopo: escopo.value,
          unidade: unidade.value,
        });
        const url = new URL(r.caminho, location.origin).href;
        saida.replaceChildren();
        const endereco = campo(saida, "Link privado para compartilhar", "text", url);
        endereco.readOnly = true;
        avisoCopia.textContent = "Acesso criado. Compartilhe o link, o usuário e a senha inicial.";
        senha.value = "";
        await carregar();
      },
      true,
    ),
    saida,
    avisoCopia,
    lista,
  );
  await carregar();
}
