import { api, el, btn, campo, sel, modal, fecha, acao } from "./ui.js";

export const linhas = texto => texto.split("\n").map(s => s.trim()).filter(Boolean);

export async function configurarExecucao(os, atualizar) {
  const modelo = await api("/processos/modelo");
  const painel = modal("Configurar etapas de execução");
  if (os && !["Concluída","Entregue"].includes(os.fase)) {
    painel.append(btn("Editar etapas desta OS", () => {
      const m = modal("Etapas da OS RX-" + String(os.id).padStart(6,"0"));
      const abertas = os.itens.filter(i => !["Concluído","Dispensado"].includes(i.situacao));
      const etapa = sel(m,"Etapa", [["","Criar nova etapa"],...abertas.map(i => [i.id,i.etapa])]);
      const nome = campo(m,"Nome da nova etapa"), passos = campo(m,"Checklist (um passo por linha)","area");
      etapa.onchange = () => {
        nome.parentElement.hidden = !!etapa.value;
        const item = abertas.find(i => String(i.id)===etapa.value);
        passos.value = (item?.processo?.passos || []).map(p => p.nome).join("\n");
      };
      m.append(btn("Salvar etapa",async () => {
        const dados = {versao:os.versao,passos:linhas(passos.value)};
        if (etapa.value) await acao(os.id,"configurar-checklist",{...dados,id:Number(etapa.value)});
        else await acao(os.id,"item",{...dados,etapa:nome.value});
        fecha(); await atualizar(os.id);
      },true));
    }));
  }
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
  const caixa = el("section", null, "equipe-etapa"), resumo = el("div", null, "equipe-selecionada");
  const selecionados = new Map(atuais.map(p => [Number(p.id),p]));
  let mudou = false, pessoas;
  function identidade(p) {
    const chip = el("span", null, "pessoa-chip");
    if (p.foto_url) {
      const img = el("img"); img.src = p.foto_url; img.alt = ""; chip.append(img);
    } else {
      const partes = p.nome.trim().split(/\s+/);
      chip.append(el("i", partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : "")));
    }
    chip.append(el("span",p.nome));
    return chip;
  }
  function mostrar() {
    resumo.replaceChildren(...Array.from(selecionados.values(),identidade));
    if (!selecionados.size) resumo.textContent = (!mudou && legado) || "Nenhum selecionado";
  }
  caixa.append(el("h3","Responsáveis"),resumo); painel.append(caixa); mostrar();
  if (editar) {
    const lista = el("div",null,"equipe-lista");
    lista.hidden = true;
    const alternar = btn("Selecionar responsáveis", async () => {
      if (lista.hidden) {
        pessoas ??= await api("/processos/equipe");
        lista.replaceChildren();
        for (const [id,p] of new Map([...selecionados,...pessoas.map(p=>[Number(p.id),p])])) {
          const l = el("label",null,"processo-opcao"), c = el("input");
          c.type = "checkbox"; c.checked = selecionados.has(id);
          l.append(c,identidade(p)); lista.append(l);
          c.onchange = () => {
            mudou = true;
            if (c.checked) selecionados.set(id,p); else selecionados.delete(id);
            mostrar(); lista.hidden = true;
            alternar.setAttribute("aria-expanded","false"); alternar.focus();
          };
        }
      }
      lista.hidden = !lista.hidden; alternar.setAttribute("aria-expanded",String(!lista.hidden));
    });
    alternar.setAttribute("aria-expanded","false"); caixa.append(alternar,lista);
  }
  return () => mudou ? {responsaveis:[...selecionados.keys()]} : {};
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
