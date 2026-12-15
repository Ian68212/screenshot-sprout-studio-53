import { el, tabela, link } from "./ui.js";
import { instalarImpressao } from "./rede-impressao.js?v=1";

export const canais = {
  rede: "Rede Arcos Dourados",
  franquia: "Franqueadora independente da Arcos Dourados",
  direto: "Atendimento direto · empresa ou pessoa física",
};
const visoes = {
  hoje: "Recebidos hoje",
  andamento: "Em andamento",
  coleta: "Aguardando coleta",
  entregues: "Entregues",
  todos: "Todos",
};
const diaLocal = (valor) =>
  valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
function equipamento(o) {
  const nome = [o.tipo, o.modelo, o.plaqueta].filter(Boolean).join(" · ");
  if (!o.documento) return nome;
  const a = link(nome, o.documento);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = "Abrir relatório da ordem em PDF";
  a.className = "rede-documento";
  return a;
}
function notaFiscal(notas, vazio) {
  const wrap=el("div",null,"rede-notas");
  const itens=Array.isArray(notas)&&notas.length?notas:[{status:vazio,tom:"pendente"}];
  for(const n of itens){
    const item=el("div",null,"rede-nota");
    const tom=["ok","pendente","cancelada","neutro"].includes(n.tom)?n.tom:"neutro";
    item.append(el("span",n.status,"rede-nota-status "+tom));
    if(n.numero)item.append(el("strong","Nº "+n.numero,"rede-nota-numero"));
    wrap.append(item);
  }
  return wrap;
}
export function montarPainel(root, consultar, interno = false) {
  const filtros = el("div", null, "rede-filtros"),
    paginas = el("div", null, "rede-filtros");
  const tabs = el("div", null, "rede-filtros"),
    estado = el("p"),
    lista = el("div");
  estado.setAttribute("role", "status");
  const sigla = el("input");
  sigla.type = "search";
  sigla.placeholder = "Filtrar por sigla";
  sigla.setAttribute("aria-label", "Filtrar por sigla");
  const canal = el("select");
  canal.setAttribute("aria-label", "Tipo de atendimento");
  canal.add(new Option("Todos os atendimentos", ""));
  for (const [k, n] of Object.entries(canais)) canal.add(new Option(n, k));
  let pagina = 1,
    visao = "hoje",
    sequencia = 0;
  function botao(p, n, fn) {
    const b = el("button", n);
    b.type = "button";
    b.onclick = fn;
    p.append(b);
    return b;
  }
  filtros.append(sigla);
  if (interno) filtros.append(canal);
  botao(filtros, "Atualizar", () => {
    pagina = 1;
    carregar();
  });
  sigla.onsearch = canal.onchange = () => {
    pagina = 1;
    carregar();
  };
  sigla.onkeydown = (e) => {
    if (e.key === "Enter") {
      pagina = 1;
      carregar();
    }
  };
  if (!interno) instalarImpressao(filtros, consultar, () => ({visao, sigla:sigla.value.trim()}));
  const opcoes = Object.entries(visoes).map(([k, n]) => [
    k,
    n,
    botao(tabs, n, () => {
      visao = k;
      pagina = 1;
      carregar();
    }),
  ]);
  root.append(tabs, filtros, estado, lista, paginas);
  async function carregar() {
    const atual = ++sequencia;
    estado.textContent = "Consultando recebimentos…";
    lista.replaceChildren();
    paginas.replaceChildren();
    try {
      const params = new URLSearchParams({ visao, pagina, sigla: sigla.value.trim() });
      if (interno && canal.value) params.set("canal", canal.value);
      const r = await consultar(params);
      if (atual !== sequencia || !root.isConnected) return;
      for (const [k, n, b] of opcoes) {
        b.textContent = n + " (" + r.resumo[k] + ")";
        b.setAttribute("aria-pressed", String(k === visao));
      }
      estado.textContent = r.ordens.length
        ? visoes[visao] + " · Página " + pagina
        : "Nenhum equipamento nesta consulta.";
      if (r.ordens.length)
        tabela(
          lista,
          [
            "Chegada",
            "Restaurante de origem",
            "Equipamento / plaqueta",
            "Ordem de serviço",
            "Restaurante de destino",
            "Pedido de destino",
            "Situação",
            "Previsão para coleta",
            "Entrega realizada",
            ...(!interno?["Nota fiscal de remessa","Nota fiscal de retorno","Nota fiscal do serviço realizado"]:[]),
          ],
          r.ordens.map((o) => [
            diaLocal(o.recebido),
            [o.sigla, o.unidade].filter(Boolean).join(" · "),
            equipamento(o),
            "OS RX-" +
              String(o.id).padStart(6, "0") +
              (interno && o.canal ? " · " + canais[o.canal] : ""),
            o.destino || "—",
            o.pedido || "—",
            o.fase,
            o.previsao ? o.previsao.split("-").reverse().join("/") : "A definir",
            diaLocal(o.entregue),
            ...(!interno?[
              notaFiscal(o.notas?.remessa,"Status indisponível"),
              notaFiscal(o.notas?.retorno,"Status indisponível"),
              notaFiscal(o.notas?.servico,"Status indisponível"),
            ]:[]),
          ]),
        );
      if (pagina > 1)
        botao(paginas, "Anterior", () => {
          pagina--;
          carregar();
        });
      if (r.proxima)
        botao(paginas, "Próxima", () => {
          pagina++;
          carregar();
        });
    } catch (e) {
      if (atual === sequencia) estado.textContent = e.message;
    }
  }
  return carregar();
}
