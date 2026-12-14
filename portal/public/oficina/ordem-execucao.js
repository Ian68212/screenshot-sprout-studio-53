import { el, btn, campo, acao, modal, fecha, sel } from "./ui.js";
import { galeria } from "./fotos.js?v=etr-desmontagem-1";
import { equipe } from "./processos.js?v=equipe-2";

export function execucao(p, o, g, usuario, atualizar, itemLote, v4=null) {
  let cronometro;
  const anda = g.executar && !["Entregue", "Concluída"].includes(o.fase);
  const lista = o.itens,
    grid = el("div", null, "execution"),
    esq = el("div", null, "subcard"),
    dir = el("div", null, "subcard");
  const carregado = performance.now();
  grid.append(esq, dir);
  p.append(grid);
  const completos = lista.filter((i) => ["Concluído", "Dispensado"].includes(i.situacao)).length;
  const pct = lista.length ? Math.round((100 * completos) / lista.length) : 0;
  const prog = el("h3", "Progresso da execução"),
    valor = el("span", pct + "%");
  valor.style.float = "right";
  prog.append(valor);
  const barra = el("div", null, "progress"),
    marca = el("i");
  marca.style.width = pct + "%";
  barra.append(marca);
  esq.append(prog, barra, el("p", completos + " de " + lista.length + " etapas concluídas"));
  let local = new URL(location.href);
  function focar(id) {
    if (itemLote) return;
    local = new URL(location.href);
    local.searchParams.set("item", id);
    history.replaceState(null, "", local);
  }
  esq.append(el("h3", "Etapas de execução (" + lista.length + ")"));
  if(v4){v4.overview.append(esq);esq.classList.add("rx-v4-overview-inner");const legend=el("div",null,"rx-v4-legend");for(const [nome,cor] of [["Pendente","#a5b1be"],["Em execução","#43b8e7"],["Pausada","#e6b665"],["Concluída","#56c29b"]]){const span=el("span",nome);span.style.borderLeft="7px solid "+cor;legend.append(span);}v4.overview.append(legend);}
  if (!lista.length) {
    dir.append(el("p", "Nenhuma etapa de execução registrada."));
    return;
  }
  const botoes = new Map();
  function selecionar(i) {
    clearInterval(cronometro);
    dir.replaceChildren();
    for (const [id, b] of botoes) b.classList.toggle("sel", id === i.id);
    dir.append(el("h3", "Etapa atual: " + i.etapa), el("span", i.situacao, "tag"));
    if(v4){v4.metricas.replaceChildren();v4.fotosCard.replaceChildren(el("h3","Evidências fotográficas"));v4.ocorrencias.replaceChildren(el("h3","Registro de ocorrências"));v4.rodapeExec.replaceChildren(el("small","Registros vinculados à ordem de serviço oficial."));}
    const descricao = campo(dir, "Descrição da atividade", "area", i.descricao);
    if(!v4)dir.append(el("h3", "Registro de execução"));
    const fotos = el("div");
    (v4?v4.fotosCard:dir).append(fotos);
    galeria(fotos, o, anda, { etapa: i.id });
    const obs = campo(v4?v4.ocorrencias:dir, "Observações", "area", i.obs);
    const processo = i.processo || {passos: [], responsaveis: []};
    const responsaveis = equipe(dir, processo.responsaveis, i.executor, anda);
    const checks = [];
    if (processo.passos.length) dir.append(el("h3","Checklist da etapa"));
    for (const passo of processo.passos) {
      const linha = el("label", null, "processo-opcao"), check = el("input");
      check.type = "checkbox"; check.checked = passo.feito; check.disabled = !anda;
      const texto = el("span", passo.nome), autor = el("small");
      function exibirMarca() {
        linha.classList.toggle("passo-feito",check.checked);
        autor.textContent = check.checked ? (passo.feito ? passo.autor?.nome || "Autoria não registrada" : usuario + " · salvar alterações") : "";
      }
      check.addEventListener("change",exibirMarca);
      exibirMarca();
      linha.append(check, texto, autor); dir.append(linha); checks.push(check);
    }
    for (const f of [descricao, obs]) f.readOnly = !anda;
    const tempo = el("p", "Tempo de execução: "),
      relogio = el("b");
    tempo.append(relogio);
    if(v4){for(const [label,value] of [["Etapa atual",i.etapa],["Tempo previsto",i.processo?.minutos?i.processo.minutos+" min":"Não definido"],["Tempo registrado",relogio],["Material retirado líquido",String(o.materiais.filter(m=>String(m.item)===String(i.id)&&["Entrega","Consumo","Devolução"].includes(m.tipo)).reduce((n,m)=>n+Number(m.qtd)/10000*(m.tipo==="Devolução"?-1:1),0))]]){const card=el("div",null,"rx-v4-metric");card.append(el("small",label),typeof value==="string"?el("strong",value):value);v4.metricas.append(card);}}else dir.append(tempo);
    const tick = () => {
      if (!relogio.isConnected) {
        clearInterval(cronometro);
        return;
      }
      const s =
        Number(i.segundos || 0) +
        (i.situacao === "Em execução" ? Math.floor((performance.now() - carregado) / 1000) : 0);
      relogio.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
        .map((t) => String(t).padStart(2, "0"))
        .join(":");
    };
    tick();
    if (i.situacao === "Em execução") cronometro = setInterval(tick, 1000);
    if (!anda) return;
    const salvar = async (estado) => {
      await acao(o.id, "item", {
        id: i.id,
        etapa: i.etapa,
        descricao: descricao.value,
        obs: obs.value,
        executor: i.executor || usuario,
        ...responsaveis(),
        feitos: checks.map(check => check.checked),
        situacao: estado,
        versao: o.versao,
      });
      focar(i.id);
      await atualizar();
    };
    const a = el("div", null, "actions");
    if (i.situacao !== "Em execução")
      a.append(btn("▶ Iniciar / retomar", () => salvar("Em execução"), true));
    else a.append(btn("Ⅱ Pausar", () => salvar("Pausada")));
    if (i.situacao !== "Concluído") {
      const fim = btn("✓ Concluir etapa", () => salvar("Concluído"));
      fim.className = "green";
      const validar = () => { fim.disabled = checks.some(c => !c.checked); };
      checks.forEach(c => c.addEventListener("change", validar));
      validar();
      (v4?v4.rodapeExec:a).append(fim);
    }
    a.append(btn("Salvar alterações", () => salvar(i.situacao)));
    if(v4)v4.ocorrencias.append(btn("Registrar ocorrência",()=>salvar(i.situacao)));
    if (!["Concluído", "Dispensado"].includes(i.situacao))
      a.append(btn("Dispensar", () => salvar("Dispensado")));
    dir.append(a);
  }
  if (itemLote) {
    esq.remove(); grid.style.gridTemplateColumns = "1fr"; selecionar(itemLote); return;
  }
  lista.forEach((i, n) => {
    const b = btn("", () => {
      focar(i.id);
      selecionar(i);
    });
    b.className = v4?"stepRow rx-v4-step":"stepRow";
    b.dataset.status=i.situacao;
    b.append(
      el("span", i.situacao === "Concluído" ? "🟢" : i.situacao === "Em execução" ? "🔵" : "○"),
      el("b", n + 1 + ". " + i.etapa),
      el("span", i.situacao, "tag"),
    );
    esq.append(b);
    botoes.set(i.id, b);
  });
  selecionar(
    lista.find((i) => i.id == local.searchParams.get("item")) ||
      lista.find((i) => i.situacao === "Em execução") ||
      lista[0],
  );
}
