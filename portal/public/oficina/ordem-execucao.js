import { el, btn, campo, acao, modal, fecha, sel } from "./ui.js";
import { galeria } from "./fotos.js?v=etr-desmontagem-1";
import { equipe, linhas } from "./processos.js";
let cronometro;
export function execucao(p, o, g, usuario, atualizar) {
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
    local = new URL(location.href);
    local.searchParams.set("item", id);
    history.replaceState(null, "", local);
  }
  if (anda)
    esq.append(
      btn(
        "＋ Nova etapa",
        () => {
          const m = modal("Nova etapa"),
            t = campo(m, "Nome da etapa"),
            d = campo(m, "Descrição da atividade (opcional)", "area"),
            passos = campo(m, "Checklist obrigatório (um passo por linha)", "area"),
            responsaveis = equipe(m, [], usuario, true);
          m.append(
            btn(
              "Criar etapa",
              async () => {
                const x = await acao(o.id, "item", {
                  etapa: t.value,
                  descricao: d.value || t.value,
                  executor: usuario,
                  passos: linhas(passos.value),
                  ...responsaveis(),
                  versao: o.versao,
                });
                fecha();
                focar(x.id);
                await atualizar();
              },
              true,
            ),
          );
        },
        true,
      ),
    );
  esq.append(el("h3", "Etapas de execução (" + lista.length + ")"));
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
    const descricao = campo(dir, "Descrição da atividade", "area", i.descricao);
    dir.append(el("h3", "Registro de execução"));
    const fotos = el("div");
    dir.append(fotos);
    galeria(fotos, o, anda, { etapa: i.id });
    const obs = campo(dir, "Observações", "area", i.obs);
    const processo = i.processo || {passos: [], responsaveis: []};
    const responsaveis = equipe(dir, processo.responsaveis, i.executor, anda);
    if (g.configurar && !["Concluído","Dispensado"].includes(i.situacao) && !["Concluída","Entregue"].includes(o.fase))
      dir.append(btn("Configurar checklist desta etapa", () => {
        const m = modal("Checklist · " + i.etapa);
        const editor = campo(m,"Um passo obrigatório por linha","area",processo.passos.map(p => p.nome).join("\n"));
        m.append(btn("Salvar checklist",async () => {
          await acao(o.id,"configurar-checklist",{id:i.id,versao:o.versao,passos:linhas(editor.value)});
          fecha(); focar(i.id); await atualizar();
        },true));
      }));
    const checks = [];
    if (processo.passos.length) dir.append(el("h3","Checklist da etapa"));
    for (const passo of processo.passos) {
      const linha = el("label", null, "processo-opcao"), check = el("input");
      check.type = "checkbox"; check.checked = passo.feito; check.disabled = !anda;
      linha.append(check, el("span", passo.nome)); dir.append(linha); checks.push(check);
    }
    for (const f of [descricao, obs]) f.readOnly = !anda;
    const tempo = el("p", "Tempo de execução: "),
      relogio = el("b");
    tempo.append(relogio);
    dir.append(tempo);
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
      a.append(fim);
    }
    a.append(btn("Salvar alterações", () => salvar(i.situacao)));
    if (!["Concluído", "Dispensado"].includes(i.situacao))
      a.append(btn("Dispensar", () => salvar("Dispensado")));
    dir.append(a);
  }
  lista.forEach((i, n) => {
    const b = btn("", () => {
      focar(i.id);
      selecionar(i);
    });
    b.className = "stepRow";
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
