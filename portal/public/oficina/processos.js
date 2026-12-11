import { api, el, btn, campo, sel, modal, fecha, acao } from "./ui.js";

export const linhas = texto => texto.split("\n").map(s => s.trim()).filter(Boolean);

export async function configurarExecucao(os) {
  const modelo = await api("/processos/modelo");
  const painel = modal("Configurar etapas de execução");
  painel.append(el("p", "O roteiro salvo será aplicado às novas ordens de serviço."));
  const lista = el("div");
  painel.append(lista);
  function adicionar(nome = "", passos = []) {
    const card = el("section", null, "subcard");
    const titulo = campo(card, "Nome da etapa", "text", nome);
    const checklist = campo(card, "Checklist obrigatório (um passo por linha)", "area", passos.join("\n"));
    card.append(btn("Remover do modelo", () => card.remove()));
    card.ler = () => ({nome: titulo.value, passos: linhas(checklist.value)});
    lista.append(card);
  }
  modelo.etapas.forEach(e => adicionar(e.nome, e.passos));
  if (!modelo.etapas.length && os?.itens?.length)
    painel.append(btn("Usar etapas desta OS", () => {
      if (lista.children.length) throw Error("O roteiro já contém etapas.");
      os.itens.forEach(i => adicionar(i.etapa, i.processo.passos.map(p => p.nome)));
    }));
  painel.append(btn("Adicionar etapa", () => adicionar()), btn("Salvar roteiro", async () => {
    await api("/processos/modelo", {revisao: modelo.revisao, etapas: Array.from(lista.children, c => c.ler())});
    fecha();
  }, true));
}

export function equipe(painel, atuais, legado, editar) {
  const resumo = el("p");
  const selecionados = new Map(atuais.map(p => [Number(p.id), p]));
  let mudou = false;
  function mostrar() {
    resumo.textContent = "Responsáveis · " + ([...selecionados.values()].map(p => p.nome).join(", ") || (!mudou && legado) || "Nenhum selecionado");
  }
  mostrar();
  painel.append(resumo);
  if (editar) {
    const lista = el("div");
    painel.append(btn("Selecionar responsáveis", async () => {
      if (lista.childElementCount) { lista.hidden = !lista.hidden; return; }
      const pessoas = await api("/processos/equipe");
      const opcoes = new Map([...selecionados]);
      pessoas.forEach(p => opcoes.set(Number(p.id), p));
      for (const [id, pessoa] of opcoes) {
        const label = el("label", null, "processo-opcao");
        const check = el("input");
        check.type = "checkbox";
        check.checked = selecionados.has(id);
        if (pessoa.foto_url) {
          const foto = el("img");
          foto.alt = ""; foto.src = pessoa.foto_url; foto.loading = "lazy";
          label.append(foto);
        }
        label.prepend(check);
        label.append(el("span", pessoa.nome));
        check.onchange = () => {
          mudou = true;
          if (check.checked) selecionados.set(id,pessoa);
          else selecionados.delete(id);
          mostrar();
        };
        lista.append(label);
      }
    }), lista);
  }
  return () => mudou ? {responsaveis: [...selecionados.keys()]} : {};
}

export async function escolherProcessos(abrir, atualizar) {
  const ordens = [];
  for (let pagina = 1; ; pagina++) {
    const rows = await api("/ordens?fase=" + encodeURIComponent("Em execução") + "&pagina=" + pagina);
    ordens.push(...rows);
    if (rows.length < 50) break;
  }
  const m = modal(abrir ? "Progresso da execução" : "Execução em lote");
  if (!ordens.length) { m.append(el("p","Nenhuma OS em execução.")); return; }
  const titulo = os => "OS RX-" + String(os.id).padStart(6,"0") + " · " + [os.modelo,os.sigla].filter(Boolean).join(" · ");
  if (abrir) {
    for (const os of ordens) m.append(btn(titulo(os), async () => { fecha(); await abrir(os.id); }));
    return;
  }
  const nomes = await api("/processos/etapas");
  if (!nomes.length) { m.append(el("p","Cadastre uma etapa no roteiro ou em uma OS em execução.")); return; }
  const etapa = sel(m,"Etapa a iniciar",nomes);
  const escolhas = ordens.map(os => {
    const linha = el("label", null, "processo-opcao"), check = el("input"), resultado = el("small");
    check.type = "checkbox";
    linha.append(check,el("span",titulo(os)),resultado); m.append(linha);
    return {os,check,resultado};
  });
  m.append(btn("Iniciar nas OS selecionadas",async () => {
    const lote = escolhas.filter(x => x.check.checked && !x.check.disabled);
    if (!lote.length) throw Error("Selecione pelo menos uma OS.");
    const nome = etapa.value, chave = crypto.randomUUID();
    etapa.disabled = true;
    try {
      for (const {os,check,resultado} of lote) {
        try {
          const r = await acao(os.id,"iniciar-processo",{etapa:nome,chave});
          resultado.textContent = r.estado || "Em execução";
          check.checked = false; check.disabled = true;
        } catch (e) { resultado.textContent = e.message; }
      }
      await atualizar();
    } finally { etapa.disabled = false; }
  },true));
}
