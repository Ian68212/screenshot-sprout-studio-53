import { entregaAdministrativa } from "./entrega-administrativa.js?v=20261215-1";
import { ETR, ETPM, VISTAS_ETR, slotsETR } from "./evidencias.js";
import { comprovantes, retirar } from "./entregas.js?v=atalho-assinatura-1";
import { resumoFiscal } from "./anexar-nota.js?v=dispensa-fiscal-2";
import { confirmarRetorno } from "./reabrir-etapa.js";
import {
  api,
  raiz,
  el,
  campo,
  sel,
  btn,
  modal,
  fecha,
  aviso,
  moeda,
  acao,
  link,
  tabela,
} from "./ui.js";
import { mapear, publicacao, recebimento } from "./ficha.js?v=fotos-complementares-20261219";
import { coleta } from "./destino.js?v=iud-fit-perfeito-20261215";
import { operacao, cadastrarServicos } from "./operacao.js?v=validacao-fiscal-pdf-20261217";
import { galeria, fotoAmpliavel, botaoExclusao, excluirFotoOS } from "./fotos.js?v=fotos-complementares-20261219";
import { recebidos } from "./rede-interna.js?v=rascunhos-rede-20261215";
import { canais } from "./rede-painel.js?v=dispensa-fiscal-2";
const etapaVisivel = (fase) => fase === "Concluída" ? "Concluída · aguardando coleta" : fase === "Em diagnóstico" ? "Em orçamento" : fase;
const icones = [
  '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M9 3h6v4H9zM8 11h8M8 15h8"/>',
  '<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',
  '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
  '<circle cx="12" cy="12" r="9"/><path d="M12 6v7l4 2"/>',
  '<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',
];
import { configurarExecucao, escolherProcessos } from "./processos.js?v=estoque-tabela-20261214";
import { execucao } from "./ordem-execucao.js?v=v4-workspace";
const $ = (id) => document.getElementById(id);
const siglaOS = (id) => "OS RX-" + String(id).padStart(6, "0");
const guias = {
  recebimento: "Abertura / Recebimento",
  orcamento: "Orçamentos e serviços",
  execucao: "Produção",
  materiais: "Materiais e ferramentas",
  destino: "Destino",
  financeiro: "Faturamento",
  coleta: "Aguardando Coleta",
  entrega: "Entrega",
  relatorio: "Relatório ao cliente",
  historico: "Histórico da máquina",
};
const guiasPorEtapa = {
  Rascunho: "recebimento",
  Recebida: "recebimento",
  "Em diagnóstico": "orcamento",
  "Em orçamento": "orcamento",
  Concluída: "coleta",
  Entregue: "entrega",
};
const tituloEtapa = (fase) => fase === "Concluída" ? "Aguardando coleta" : fase === "Em diagnóstico" ? "Em orçamento" : fase;
const faseDoCartao = ({ fase, espera }) =>
  ["Concluída", "Entregue"].includes(fase) ? fase : espera || fase;
const indicadores = {
  abertas: "OS em aberto",
  execucao: "Em execução",
  aprovacao: "Aguardando aprovação",
  testes: "Em testes",
  atraso: "Em atraso",
  concluidas: "Concluídas",
};
const marcadas = new Map();
const financeSelecionadas = new Set();
let financeLista = [];
let financePagina = 1;
let financePorPagina = 50;
let selecionando = false;
let ordensDaPagina = [];
let g,
  fases,
  usuario,
  administrador = false,
  pagina = 1,
  grupo = "",
  ordem = null,
  guia = "recebimento",
  inspecionada,
  sequenciaLista = 0,
  sequenciaDetalhe = 0,
  pausaBusca;
const url = new URL(location.href);
function identificacaoNaLista({ tipo, modelo }) {
  const campos = [];
  if (tipo) campos.push("Tipo de equipamento: " + tipo);
  if (modelo) campos.push("Marca e modelo: " + modelo);
  return campos.join(" · ") || "Equipamento não identificado";
}
function etiqueta(v) {
  const t = el("span", etapaVisivel(v), "tag");
  if (/Conclu|Entregue/.test(v)) t.classList.add("concluida");
  if (/diagnóstico|aprovação|orçamento/i.test(v)) t.classList.add("aguardando");
  return t;
}
function botao(nome, fn, classe) {
  const b = btn(nome, fn);
  if (classe) b.className = classe;
  return b;
}
function rota(id) {
  const item = new URL(location.href).searchParams.get("item");
  if (id && guia === "execucao" && item) url.searchParams.set("item", item);
  else url.searchParams.delete("item");
  for (const k of ["pedido", "chamado"]) url.searchParams.delete(k);
  if (id) {
    url.searchParams.set("os", id);
    url.searchParams.set("aba", guia);
  } else {
    url.searchParams.delete("os");
    url.searchParams.delete("aba");
  }
  history.replaceState(null, "", url);
}
let recebimentoExclusivo = false;
let producaoExpandida = null;
function mostrarEntrada(ativa) {
  $("entradaMobile").hidden = !ativa;
  document.body.classList.toggle("os-entrada-mobile", ativa);
}
function escolherEntrada() {
  const opcoes = $("escolhaMobile");
  $("novaMobile").hidden = true;
  opcoes.hidden = false;
  opcoes.replaceChildren(
    ...(g.receber ? [
      btn("Recebimento rápido", () => criar({}, true), true),
      btn("Nova OS completa", () => criar()),
    ] : []),
    btn("Previsão de Ordens de Serviço", () => location.assign("./previsoes.html")),
    btn("Consultar ordens de serviço", async () => {
      await listar(true);
      mostrarEntrada(false);
    }),
    ...(g.executar ? [btn("Progresso da execução", () => escolherProcessos(async id => {
      mostrarEntrada(false);
      await Promise.all([listar(false), selecionar(id, "execucao", true)]);
    })), btn("Entrega com assinatura", () => retirar(null, async id => {
      mostrarEntrada(false);
      await Promise.all([listar(false), selecionar(id, "recebimento")]);
    }))] : [])
  );
}
async function criar(dados = {}, exclusivo = false) {
  const r = await api("/ordens", { chave: crypto.randomUUID(), ...dados, ...(exclusivo ? {recebimentoRapido:true} : {}) });
  recebimentoExclusivo = exclusivo;
  mostrarEntrada(false);
  if ($("modal").open) fecha();
  modoSelecao(false);
  pagina = 1;
  grupo = "";
  $("q").value = "";
  $("filter").value = "";
  $("priority").value = "";
  await Promise.all([selecionar(r.id, "recebimento", true), listar(false)]);
}
function historico() {
  const m = modal("Ordens anteriores importadas"),
    num = campo(m, "Número da OS anterior", "search"),
    out = el("div");
  async function buscar() {
    const rows = await api("/historico?busca=" + encodeURIComponent(num.value));
    out.replaceChildren(
      ...rows.map((v) =>
        btn("OS " + v.numero + (v.cancelada_em ? " · Cancelada no portal" : ""), async () => {
          const d = await api("/historico/" + v.id),
            box = modal("OS anterior " + v.numero);
          box.append(el("p", [d.cliente, d.equipamento, d.serie].filter(Boolean).join(" · ")));
          for (const a of d.anexos)
            box.append(link(a.nome, raiz + "/historico/" + v.id + "/anexos/" + a.id), el("br"));
          if (d.cancelada_em) box.append(el("p", "Cancelada no portal · " + (d.cancelamento_motivo || "")));
          if (g.receber && !d.cancelada_em)
            box.append(btn("Acompanhar esta OS na oficina", () => criar({ origem: v.id }), true));
        }),
      ),
    );
    if (!rows.length) out.textContent = "Nenhuma ordem encontrada.";
  }
  const acoes = el("div", null, "acoes");
  acoes.append(btn("Buscar no histórico", buscar),btn("OS canceladas",()=>canceladas()));
  if (g.excluir) acoes.append(btn("Lixeira de ordens", () => lixeira()));
  m.append(acoes, out);
  return buscar();
}
async function canceladas(pagina=1){
  const m=modal("Ordens de serviço canceladas");
  const r=await api("/canceladas?pagina="+pagina);
  for(const o of r.ordens){
    const linha=el("div",null,"linha-lixeira"),texto=el("div"), c=o.cancelamento||{};
    texto.append(el("strong",siglaOS(o.id)+" · Cancelada"),el("small",[o.cliente,c.em?new Date(c.em).toLocaleString("pt-BR"):"",c.motivo].filter(Boolean).join(" · ")));
    if(c.faseAnterior)texto.append(el("small","Etapa anterior: "+c.faseAnterior));
    linha.append(texto);m.append(linha);
  }
  if(!r.ordens.length)m.append(el("p","Nenhuma OS cancelada."));
  const nav=el("div",null,"acoes");
  if(pagina>1)nav.append(btn("‹ Anterior",()=>canceladas(pagina-1)));
  if(r.proxima)nav.append(btn("Próxima ›",()=>canceladas(pagina+1)));
  m.append(nav);
}
async function lixeira(paginaLixeira = 1) {
  const m = modal("Lixeira de ordens");
  const linhas = el("div", null, "lista-lixeira");
  m.append(linhas);
  const r = await api("/lixeira?pagina=" + paginaLixeira);
  if (!linhas.isConnected) return;
  for (const os of r.ordens) {
    const linha = el("div", null, "linha-lixeira");
    const texto = el("div");
    texto.append(
      el("strong", siglaOS(os.id)),
      el(
        "small",
        [os.cliente, new Date(os.excluida_em).toLocaleDateString("pt-BR")]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    const restaurar = btn("Restaurar", async () => {
      await acao(os.id, "restaurar", { versao: os.versao });
      await listar(!ordem);
      await lixeira(r.ordens.length === 1 && paginaLixeira > 1 ? paginaLixeira - 1 : paginaLixeira);
    });
    restaurar.setAttribute("aria-label", "Restaurar " + siglaOS(os.id));
    linha.append(texto, restaurar);
    linhas.append(linha);
  }
  if (!r.ordens.length) linhas.append(el("p", "Nenhuma ordem na lixeira."));
  const nav = el("div", null, "acoes");
  if (paginaLixeira > 1) nav.append(btn("‹ Anterior", () => lixeira(paginaLixeira - 1)));
  if (r.proxima) nav.append(btn("Próxima ›", () => lixeira(paginaLixeira + 1)));
  m.append(nav);
}

function confirmarExclusao(os) {
  const m = modal("Excluir " + siglaOS(os.id) + "?");
  m.append(
    el(
      "p",
      "A ordem será movida para a Lixeira. Para restaurá-la, abra a Lixeira ao lado de Histórico. Se houver um link de acompanhamento, ele será desativado.",
    ),
  );
  const acoes = el("div", null, "confirmacao-os");
  const cancelar = btn("Cancelar", fecha);
  const chave = crypto.randomUUID();
  acoes.append(
    cancelar,
    botao(
      "Excluir ordem",
      async () => {
        await api("/ordens/" + os.id + "/excluir", { chave, versao: os.versao });
        fecha();
        fechar();
        await listar(true);
        aviso(siglaOS(os.id) + " movida para a lixeira.");
      },
      "confirmar-exclusao",
    ),
  );
  m.append(acoes);
  cancelar.focus();
}
function configurar() {
  const m = modal("Configurar etapas"),
    f = campo(m, "Etapas em ordem, uma por linha", "area", fases.join("\n"));
  f.rows = 12;
  m.append(
    btn(
      "Salvar etapas",
      async () => {
        const r = await api("/roteiro", {
          fases: f.value
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
        });
        fases = r.fases;
        preencherEtapas();
        fecha();
        await listar(false);
        if (ordem) await exibir();
      },
      true,
    ),
  );
}
function preencherEtapas() {
  $("filter").replaceChildren(
    new Option("Todas as etapas", ""),
    ...fases.map((f) => new Option(etapaVisivel(f), f)),
  );
}

const normalizarFinanceiro = (v) =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const dataFinanceiraBr = (v) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? String(v).split("-").reverse().join("/") : "—";
function financeAviso(msg="") {
  const alvo = $("financeFeedback");
  if (alvo) alvo.textContent = msg;
}
function financeStatusLabel(item) {
  if (item.estado === "enviada") return ["Enviada", "sent"];
  if (item.estado === "parcial") return ["Enviada parcialmente", "partial"];
  if (item.estado === "cancelada") return ["Cancelada", "canceled"];
  return ["Não enviada", "pending"];
}
function financeFiscalLabel(item) {
  if (item.notaFiscal === "emitida") return ["Emitida", "sent"];
  if (item.notaFiscal === "cancelada") return ["Cancelada", "canceled"];
  return ["Não emitida", "neutral"];
}
function financeFiltradas() {
  const busca = normalizarFinanceiro($("financeSearch")?.value);
  const situacao = $("financeStatus")?.value || "";
  const fiscal = $("financeFiscal")?.value || "";
  return financeLista.filter((x) => {
    if (situacao === "nao_enviada" && x.estado !== "nao_enviada") return false;
    if (situacao === "enviadas" && !["enviada", "parcial"].includes(x.estado)) return false;
    if (situacao === "cancelada" && x.estado !== "cancelada") return false;
    if (situacao === "prontas" && !x.elegivel) return false;
    if (fiscal && x.notaFiscal !== fiscal) return false;
    if (!busca) return true;
    return normalizarFinanceiro([
      siglaOS(x.id), x.cliente, x.destino, x.destinoNome, x.pedido, x.equipamento, x.numeroSerie, x.fase,
    ].join(" ")).includes(busca);
  });
}
function atualizarResumoFinanceiro() {
  const resumo = $("financeSummary");
  if (!resumo) return;
  const cards = [
    ["Total de OS", financeLista.length],
    ["Não enviadas", financeLista.filter((x) => x.estado === "nao_enviada").length],
    ["Enviadas", financeLista.filter((x) => ["enviada", "parcial"].includes(x.estado)).length],
    ["Canceladas", financeLista.filter((x) => x.estado === "cancelada").length],
  ];
  resumo.replaceChildren(...cards.map(([label,valor]) => {
    const c = el("div", null, "finance-summary-card");
    c.append(el("small", label), el("strong", String(valor)));
    return c;
  }));
}
function atualizarSelecaoFinanceira() {
  const selecionadas = financeLista.filter((x) => financeSelecionadas.has(x.id) && x.elegivel);
  $("financeSelectedCount").textContent =
    selecionadas.length + " " + (selecionadas.length === 1 ? "OS selecionada" : "OS selecionadas");
  $("financeSendSelected").disabled = !selecionadas.length || !g.enviarReceber || !administrador;
  for (const cb of $("financeRows").querySelectorAll("[data-finance-check]")) {
    cb.checked = financeSelecionadas.has(Number(cb.dataset.financeCheck));
    cb.closest("tr")?.classList.toggle("finance-selected", cb.checked);
  }
  const visiveis = financeFiltradas().slice((financePagina - 1) * financePorPagina, financePagina * financePorPagina).filter((x) => x.elegivel);
  const all = $("financeSelectAll");
  const marcadasVisiveis = visiveis.filter((x) => financeSelecionadas.has(x.id)).length;
  all.checked = visiveis.length > 0 && marcadasVisiveis === visiveis.length;
  all.indeterminate = marcadasVisiveis > 0 && marcadasVisiveis < visiveis.length;
  all.disabled = !visiveis.length;
}
function renderFinanceiroOS() {
  const filtradas = financeFiltradas();
  const paginas = Math.max(1, Math.ceil(filtradas.length / financePorPagina));
  financePagina = Math.min(Math.max(1, financePagina), paginas);
  const paginaRows = filtradas.slice((financePagina - 1) * financePorPagina, financePagina * financePorPagina);
  const tbody = $("financeRows");
  tbody.replaceChildren();
  for (const x of paginaRows) {
    const tr = document.createElement("tr");
    const tdCheck = document.createElement("td");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.dataset.financeCheck = x.id;
    check.disabled = !x.elegivel;
    check.setAttribute("aria-label", "Selecionar " + siglaOS(x.id));
    check.onchange = () => {
      if (check.checked) {
        if (financeSelecionadas.size >= 100) {
          check.checked = false;
          return financeAviso("Selecione no máximo 100 OS por envio.");
        }
        financeSelecionadas.add(x.id);
      } else financeSelecionadas.delete(x.id);
      atualizarSelecaoFinanceira();
    };
    tdCheck.append(check);
    tr.append(tdCheck);

    const os = document.createElement("td");
    os.append(el("span", siglaOS(x.id), "finance-os-number"));
    if (x.pedido) os.append(el("small", "Pedido: " + x.pedido, "finance-muted"));
    tr.append(os);

    const cliente = document.createElement("td");
    cliente.append(document.createTextNode(x.cliente || "Cliente não identificado"));
    const destinoTexto=[x.destino,x.destinoNome].filter(Boolean).join(" · ");
    cliente.append(el("small", destinoTexto ? "Destino: " + destinoTexto : "Destino não informado", "finance-muted"));
    if(x.destinoPreparado)
      cliente.append(el("small","Destino preparado · aguardando confirmação definitiva","finance-muted"));
    tr.append(cliente);

    const equip = document.createElement("td");
    equip.append(document.createTextNode(x.equipamento || "—"));
    if (x.numeroSerie) equip.append(el("small", "Série: " + x.numeroSerie, "finance-muted"));
    tr.append(equip);

    tr.append(el("td", etapaVisivel(x.fase)));

    const valor = document.createElement("td");
    valor.append(el("strong", moeda(x.total)));
    if (x.registrado > 0 && x.registrado < x.total)
      valor.append(el("small", "Já enviado: " + moeda(x.registrado), "finance-muted"));
    tr.append(valor);

    const fiscal = document.createElement("td");
    const [fLabel,fClass] = financeFiscalLabel(x);
    fiscal.append(el("span", fLabel, "finance-status " + fClass));
    tr.append(fiscal);

    const cr = document.createElement("td");
    const [cLabel,cClass] = financeStatusLabel(x);
    cr.append(el("span", cLabel, "finance-status " + cClass));
    if (x.saldoEnviar > 0 && x.estado !== "enviada")
      cr.append(el("small", "A enviar: " + moeda(x.saldoEnviar), "finance-muted"));
    if (!x.elegivel && x.motivo) cr.append(el("small", x.motivo, "finance-muted"));
    tr.append(cr);

    const cond = document.createElement("td");
    cond.append(document.createTextNode(x.vencimento ? dataFinanceiraBr(x.vencimento) : "—"));
    cond.append(el("small", x.forma || "Forma não informada", "finance-muted"));
    tr.append(cond);

    const action = document.createElement("td");
    const abrir = btn("Abrir OS", () => {
      fecharListaFinanceiro();
      selecionar(x.id, "financeiro", true).catch((e) => aviso(e.message));
    });
    action.append(abrir);
    if (x.elegivel && g.enviarReceber && administrador) {
      const enviar = btn("Enviar", () => abrirEnvioFinanceiro([x]), true);
      enviar.classList.add("primary");
      action.append(enviar);
    }
    tr.append(action);
    tbody.append(tr);
  }
  if (!paginaRows.length) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 10; td.textContent = "Nenhuma OS encontrada com estes filtros."; tr.append(td); tbody.append(tr);
  }

  const totalFiltradas = filtradas.length;
  const inicio = totalFiltradas ? (financePagina - 1) * financePorPagina + 1 : 0;
  const fim = totalFiltradas ? Math.min(financePagina * financePorPagina, totalFiltradas) : 0;
  const pageSize = $("financePageSize");
  const pageSummary = $("financePageSummary");
  const pageLabel = $("financePageLabel");
  const prevPage = $("financePrevPage");
  const nextPage = $("financeNextPage");
  if (pageSize) pageSize.value = String(financePorPagina);
  if (pageSummary) pageSummary.textContent = totalFiltradas
    ? `Mostrando ${inicio}–${fim} de ${totalFiltradas} OS`
    : "Nenhuma OS para exibir";
  if (pageLabel) pageLabel.textContent = `Página ${financePagina} de ${paginas}`;
  if (prevPage) prevPage.disabled = financePagina <= 1;
  if (nextPage) nextPage.disabled = financePagina >= paginas;
  atualizarResumoFinanceiro();
  atualizarSelecaoFinanceira();
}
async function carregarListaFinanceiro() {
  $("financeRows").replaceChildren();
  const tr = document.createElement("tr"), td = document.createElement("td");
  td.colSpan = 10; td.textContent = "Carregando ordens de serviço..."; tr.append(td); $("financeRows").append(tr);
  const r = await api("/ordens-contas-receber");
  financeLista = Array.isArray(r.ordens) ? r.ordens : [];
  for (const id of [...financeSelecionadas]) if (!financeLista.some((x) => x.id === id && x.elegivel)) financeSelecionadas.delete(id);
  renderFinanceiroOS();
}
function abrirListaFinanceiro() {
  document.body.classList.add("finance-list-active");
  $("financeListView").hidden = false;
  financePagina = 1;
  financeAviso("");
  carregarListaFinanceiro().catch((e) => financeAviso(e.message));
}
function fecharListaFinanceiro() {
  document.body.classList.remove("finance-list-active");
  $("financeListView").hidden = true;
}
function abrirEnvioFinanceiro(itens) {
  const prontas = itens.filter((x) => x.elegivel);
  if (!prontas.length) return financeAviso("Nenhuma das OS selecionadas está pronta para envio.");
  const m = modal("Enviar para Contas a Receber");
  const total = prontas.reduce((n, x) => n + x.saldoEnviar, 0);
  m.append(
    el("p", prontas.length + " " + (prontas.length === 1 ? "OS será enviada" : "OS serão enviadas") + " ao financeiro."),
    el("p", "Valor total previsto para lançamento: " + moeda(total)),
  );
  const hoje = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const prazo = campo(m, "Prazo de pagamento (dias corridos)", "number", "45");
  prazo.min = "0"; prazo.step = "1";
  const venc = campo(m, "Vencimento", "date");
  const calcular = () => {
    const n = Number(prazo.value);
    if (!Number.isSafeInteger(n) || n < 0) return "";
    const d = new Date(hoje() + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0,10);
  };
  venc.value = calcular();
  prazo.oninput = () => { venc.value = calcular(); };
  const forma = sel(m, "Forma de pagamento", [
    ["","Selecione a forma de pagamento"],
    "Boleto bancário","Pix","Transferência bancária","Depósito bancário",
    "Cartão de crédito","Cartão de débito","Dinheiro","Cheque",
  ]);
  forma.required = true;
  forma.options[0].disabled = true;
  const lista = el("div", null, "confirmacao-lista");
  for (const x of prontas.slice(0,20)) lista.append(el("div", siglaOS(x.id) + " · " + moeda(x.saldoEnviar)));
  if (prontas.length > 20) lista.append(el("div", "… e mais " + (prontas.length - 20) + " OS"));
  m.append(lista);
  const confirmar = btn("Confirmar envio", async () => {
    if (!venc.value || !forma.value) throw Error("Informe vencimento e forma de pagamento.");
    confirmar.disabled = true;
    try {
      const r = await api("/ordens/enviar-contas-receber-lote", {
        ordens: prontas.map((x) => ({ id: x.id })),
        vencimento: venc.value,
        forma: forma.value,
      });
      fecha();
      financeSelecionadas.clear();
      await carregarListaFinanceiro();
      const falhas=(r.resultados||[]).filter(x=>!x.ok);
      const detalhe = falhas.length
        ? " " + falhas.length + " OS não puderam ser enviadas: " +
          falhas.slice(0,3).map(x=>siglaOS(x.id)+" · "+(x.erro||"Falha não identificada.")).join(" | ") +
          (falhas.length>3?" | …":"")
        : "";
      financeAviso(r.enviadas + " OS processada(s) para Contas a Receber." + detalhe);
    } catch (e) {
      confirmar.disabled = false;
      financeAviso(e.message);
    }
  }, true);
  m.append(confirmar);
}
function ferramentas() {
  const ferramentas = $("tools");
  $("recebimentos").onclick = () => recebidos(g.configurar);
  $("nova").hidden = !g.receber;
  $("nova").onclick = () => {
    if (!window.confirm("Deseja abrir uma nova OS?")) return;
    if (matchMedia("(max-width:850px)").matches) {
      mostrarEntrada(true);
      escolherEntrada();
    } else ferramentas.querySelector("button[data-receber]").click();
  };
  if (g.receber) {
    const b = botao("＋ Receber equipamento", () => criar(), "primary");
    b.dataset.receber = "";
    b.setAttribute("aria-label", "Receber equipamento");
    ferramentas.append(
      b,
      btn("▣ Receber com plaqueta", () => {
        const m = modal("Receber com plaqueta"),
          p = campo(m, "Plaqueta Rodrinox");
        m.append(
          btn(
            "Abrir recebimento",
            () => {
              if (!p.value.trim()) throw Error("Informe a plaqueta.");
              return criar({ plaqueta: p.value.trim() });
            },
            true,
          ),
        );
      }),
    );
  }
  if (g.configurar)
    ferramentas.append(btn("▤ Importar siglas", mapear), btn("⚙ Configurar etapas", configurar), btn("⚙ Cadastrar serviços", () => cadastrarServicos(g)));
  if (g.configurarExecucao) ferramentas.append(btn("⚙ Configurar execução", () => configurarExecucao(ordem, atualizar)));
  if (g.executar && g.configurar) ferramentas.append(btn("Entrega sem assinatura", entregaAdministrativa(() => ordem ? atualizar() : listar(false))));
  if (g.executar) ferramentas.append(btn("Execução em lote", () => escolherProcessos(null, () => ordem ? atualizar() : listar(false), {g,usuario})));
  if (g["contas-receber"]) {
    const listaFinanceiro = btn("▦ Lista de OS · Contas a Receber", abrirListaFinanceiro);
    listaFinanceiro.classList.add("finance-list-button");
    ferramentas.append(listaFinanceiro);
  }
  ferramentas.append(
    btn("▥ Relatórios", () => abrirCentralRelatorios()),
    btn("◷ Histórico", historico),
  );
  if (g.excluir) {
    const atalho = btn("Lixeira", () => lixeira());
    atalho.setAttribute("aria-haspopup", "dialog");
    atalho.insertAdjacentHTML(
      "afterbegin",
      '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V4h6v2M6 6l1 14h10l1-14M10 10v6m4-6v6"/></svg>',
    );
    ferramentas.append(atalho);
  }
}
const camposRelatorioGeral = [
  ["os","Nº da OS"],
  ["osOrigem","Nº da OS de origem"],
  ["origem","Origem · sigla/código"],
  ["destino","Destino · sigla/código"],
  ["numeroSerie","Plaqueta número de série"],
  ["tipo","Tipo de equipamento"],
  ["clienteOrigem","Cliente de origem"],
  ["clienteDestino","Cliente de destino"],
  ["dataRecebimento","Data do recebimento"],
  ["recebidoPor","Quem recebeu"],
  ["status","Situação"],
  ["pedido","Nº do pedido"],
  ["romaneio","Romaneio"],
  ["dataEntrega","Data da entrega"],
  ["responsavel","Responsável atual"],
  ["notaRemessa","Nota de remessa"],
  ["notaProduto","Nota de produto"],
  ["notaServico","Nota de serviço"],
  ["notaRetorno","Nota de retorno"],
];
const rotuloCampoRelatorio=Object.fromEntries(camposRelatorioGeral);
const presetsRelatorio={
  movimentacao:["os","osOrigem","origem","destino","numeroSerie"],
  operacional:["os","origem","destino","numeroSerie","tipo","clienteOrigem","clienteDestino","dataRecebimento","recebidoPor","status"],
  fiscal:["os","origem","destino","notaRemessa","notaProduto","notaServico","notaRetorno"],
  completo:camposRelatorioGeral.map(([k])=>k),
};
function parametrosRelatorioAtual(){
  return new URLSearchParams({busca:$("q").value.trim(),fase:$("filter").value,prioridade:$("priority").value,grupo});
}
function formatarDataRelatorio(v){
  if(!v)return "—";
  const d=new Date(v);
  return Number.isNaN(d.getTime())?String(v):d.toLocaleString("pt-BR");
}
const camposFiscaisRelatorio=new Set(["notaRemessa","notaProduto","notaServico","notaRetorno"]);
function valorCampoRelatorio(row,k){
  if(camposFiscaisRelatorio.has(k))return row[k]?"Emitida":"Nota ainda não emitida";
  return ["dataRecebimento","dataEntrega"].includes(k)?formatarDataRelatorio(row[k]):String(row[k]||"—");
}
function celulaFiscalRelatorio(valor){
  const span=el("span",valor?"Emitida":"Nota ainda não emitida","rg-fiscal "+(valor?"ok":"pendente"));
  return span;
}
function baixarCsvRelatorio(rows,campos){
  const q=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const linhas=[campos.map(k=>q(rotuloCampoRelatorio[k])).join(";"),...rows.map(r=>campos.map(k=>q(valorCampoRelatorio(r,k))).join(";"))];
  const blob=new Blob(["\ufeff"+linhas.join("\r\n")],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a"),url=URL.createObjectURL(blob);
  a.href=url;a.download="relatorio-ordens-servico-"+new Date().toISOString().slice(0,10)+".csv";
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function escaparRelatorio(v){
  return String(v??"").replace(/[&<>"]/g,c=>c==="&"?"&amp;":c==="<"?"&lt;":c===">"?"&gt;":"&quot;");
}
function imprimirRelatorioGeral(rows,campos,titulo){
  const w=window.open("","_blank");
  if(!w){aviso("Permita pop-ups para gerar o PDF/relatório.");return;}
  const esc=escaparRelatorio;
  const data=new Date().toLocaleString("pt-BR");
  const valor=(r,k)=>esc(valorCampoRelatorio(r,k));
  const cab=campos.map(k=>"<th scope=\"col\">"+esc(rotuloCampoRelatorio[k])+"</th>").join("");
  const corpo=rows.map(r=>"<tr>"+campos.map(k=>camposFiscaisRelatorio.has(k)
    ? "<td class=\"fiscal "+(r[k]?"ok":"pendente")+"\">"+valor(r,k)+"</td>"
    : "<td>"+valor(r,k)+"</td>").join("")+"</tr>").join("");
  const emitidas=k=>rows.filter(r=>!!r[k]).length;
  const entregues=rows.filter(r=>String(r.status||"").toLowerCase()==="entregue").length;
  const pendentes=rows.length-entregues;
  const cartao=(rotulo,numero,classe="")=>"<div class=\"card "+classe+"\"><span>"+esc(rotulo)+"</span><strong>"+esc(numero)+"</strong></div>";
  const doc="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>"+esc(titulo)+"</title><style>"+
    "@page{size:A4 landscape;margin:0}*{box-sizing:border-box}"+
    "html,body{margin:0;background:#fff;color:#132f49;font-family:Arial,Helvetica,sans-serif}body{font-size:10px;padding-bottom:42px}"+
    ".topo{height:92px;background:#092943;border-bottom:4px solid #f27a1a;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:13px 34px 11px 38px}"+
    ".topo img{max-width:230px;max-height:62px;object-fit:contain}.topo h1{margin:0;text-align:right;font-size:22px;letter-spacing:1.2px;font-weight:700}.topo p{margin:7px 0 0;text-align:right;font-size:11px;color:#d8e3ec}"+
    ".conteudo{padding:19px 34px}.titulo{display:flex;justify-content:space-between;align-items:end;border-bottom:1px solid #c9d7e1;padding-bottom:9px;margin-bottom:12px}.titulo h2{margin:0;font-size:18px;letter-spacing:.6px;color:#092943}.titulo p{margin:0;color:#516779;font-size:10px}"+
    ".cards{display:grid;grid-template-columns:repeat(6,1fr);gap:7px;margin:0 0 13px}.card{background:#e9f0f5;min-height:54px;padding:8px 10px}.card span{display:block;font-size:9px;text-transform:uppercase;font-weight:700;letter-spacing:.4px;color:#183b58}.card strong{display:block;margin-top:5px;font-size:18px;color:#0b2943}.card.green strong{color:#16805a}.card.orange strong{color:#e86d17}.card.red strong{color:#ad2d32}"+
    "table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:"+(campos.length>10?"8":"10")+"px}th,td{border:1px solid #c8d5de;padding:6px 7px;vertical-align:middle;overflow-wrap:anywhere}th{background:#092943;color:#fff;text-align:center;font-weight:700;line-height:1.15}td{line-height:1.2;background:#fff}tbody tr:nth-child(even) td{background:#e9f0f5}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}.fiscal{font-weight:700}.fiscal.ok{color:#17683b}.fiscal.pendente{color:#805900}.totais td{background:#092943!important;color:#fff;font-weight:700}.totais td.fiscal.ok{background:#17683b!important;color:#fff}.totais td.fiscal.pendente{background:#ad2d32!important;color:#fff}"+
    ".repeat-head{padding:0!important;border:0!important;background:#fff!important}.repeat-head .topo{margin:-1px -1px 12px}.report-table{margin-top:0}.rodape{position:fixed;bottom:0;left:0;right:0;height:31px;background:#092943;color:#dce8ef;display:flex;align-items:center;justify-content:space-between;padding:0 34px;font-size:9px}"+
    "@media print{html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{padding-top:105px}.topo{height:92px}.fixed-top{display:flex!important;position:fixed;top:0;left:0;right:0;z-index:20}.conteudo{padding:16px 28px}.cards{gap:5px}.card{min-height:48px;padding:6px 8px}.card strong{font-size:15px}th,td{padding:4px 5px}.rodape{height:27px}}"+
    "</style></head><body><header class=\"topo fixed-top\"><img src=\"/colaborador/assets/logo-horizontal-oficial-colorida.png\" alt=\"Rodrinox Pro\"><div><h1>RELATÓRIO DE ORDENS DE SERVIÇO</h1><p>Rodrinox Pro | Controle operacional e fiscal</p></div></header><main class=\"conteudo\"><table class=\"report-table\"><thead><tr><th colspan=\""+Math.max(1,campos.length)+"\" class=\"repeat-head\"><div class=\"titulo\"><div><h2>"+esc(titulo)+"</h2><p>Período e filtros aplicados na Central de Relatórios</p></div><p>"+rows.length+" registro(s) · "+esc(data)+"</p></div><section class=\"cards\">"+cartao("Ordens de serviço",rows.length)+cartao("Entregues",entregues,"green")+cartao("Em acompanhamento",pendentes,"orange")+cartao("NF remessa emitida",emitidas("notaRemessa"),"green")+cartao("NF produto emitida",emitidas("notaProduto"),"green")+cartao("NF serviço emitida",emitidas("notaServico"),"green")+"</section></th></tr><tr>"+cab+"</tr></thead><tbody>"+corpo+"</tbody><tfoot><tr class=\"totais\"><td colspan=\""+Math.max(1,campos.length)+"\">TOTAIS GERAIS · "+emitidas("notaRemessa")+" remessa(s) · "+emitidas("notaProduto")+" produto(s) · "+emitidas("notaServico")+" serviço(s) · "+emitidas("notaRetorno")+" retorno(s) emitido(s)</td></tr></tfoot></table></main><footer class=\"rodape\"><span>rodrinoxpro.com.br | Uso interno e contábil</span><span>Emitido em "+esc(data)+" | Página 1</span></footer></body></html>";
  w.document.open();w.document.write(doc);w.document.close();
  setTimeout(()=>{if(!w.closed){w.focus();w.print();}},250);
}

async function abrirCentralRelatorios(){
  let d=document.getElementById("relatorios-gerais-modal");
  if(!d){
    d=el("dialog");d.id="relatorios-gerais-modal";
    const style=el("style");
    style.textContent="#relatorios-gerais-modal{width:min(930px,94vw);max-height:90dvh;padding:0;border:1px solid #b6cbdc;border-radius:12px;background:#f4f8fb;color:#173b59;overflow:hidden;box-shadow:0 18px 60px #071d3b55}#relatorios-gerais-modal::backdrop{background:#071d3b99}.rg-head{display:flex;justify-content:space-between;align-items:center;background:#123f63;color:white;padding:14px 18px}.rg-head h2{margin:0;font-size:18px}.rg-head button{background:white;color:#123f63;min-width:36px}.rg-body{padding:14px 18px;max-height:calc(90dvh - 62px);overflow:auto}.rg-presets,.rg-actions{display:flex;gap:7px;flex-wrap:wrap;margin:10px 0}.rg-presets button{background:#e8f2fa;color:#144c74;border:1px solid #b7cfe1}.rg-presets button.active{background:#126caf;color:white}.rg-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:12px 0}.rg-fields label{display:flex;align-items:center;gap:7px;background:white;border:1px solid #d2dfe8;border-radius:7px;padding:8px;font-size:12px}.rg-fields input{width:auto}.rg-status{padding:9px 11px;background:#eaf4fb;border-radius:7px;color:#315f7d}.rg-preview{overflow:auto;max-height:260px;border:1px solid #d3e0e9;border-radius:8px;background:white}.rg-preview table{width:100%;border-collapse:collapse;font-size:11px}.rg-preview th,.rg-preview td{padding:6px;border-bottom:1px solid #e3ebf1;white-space:nowrap}.rg-preview th{position:sticky;top:0;background:#edf5fb}.rg-fiscal{display:inline-flex;align-items:center;border-radius:999px;padding:3px 7px;font-size:10px;font-weight:700;white-space:nowrap}.rg-fiscal.ok{background:#dff7e8;color:#17683b;border:1px solid #9bd8b3}.rg-fiscal.pendente{background:#fff2c7;color:#805900;border:1px solid #e7ca70}.rg-actions{justify-content:flex-end;position:sticky;bottom:0;background:#f4f8fb;padding-top:9px}.rg-actions .primary{background:#0e78c7;color:white}@media(max-width:700px){.rg-fields{grid-template-columns:1fr 1fr}}";
    document.head.append(style);document.body.append(d);
  }
  const head=el("div",null,"rg-head"),titulo=el("h2","Central de Relatórios"),fechar=btn("×",()=>d.close());
  fechar.setAttribute("aria-label","Fechar relatórios");head.append(titulo,fechar);
  const body=el("div",null,"rg-body");
  body.append(el("p","Escolha um modelo ou personalize os campos. O relatório usa todas as OS que correspondem aos filtros atuais da tela."));
  const presets=el("div",null,"rg-presets"),fields=el("div",null,"rg-fields"),status=el("div","Carregando registros…","rg-status"),preview=el("div",null,"rg-preview"),actions=el("div",null,"rg-actions");
  let dados=[],selecionados=new Set(presetsRelatorio.movimentacao),presetAtual="movimentacao";
  const botoesPreset={};
  function atualizarPreset(){for(const [k,b] of Object.entries(botoesPreset))b.classList.toggle("active",k===presetAtual);}
  function renderPreview(){
    const cols=[...selecionados];preview.replaceChildren();
    if(!cols.length){preview.append(el("p","Selecione pelo menos um campo."));return;}
    const t=el("table"),thead=t.createTHead().insertRow(),tbody=t.createTBody();
    cols.forEach(k=>thead.append(el("th",rotuloCampoRelatorio[k])));
    for(const row of dados.slice(0,8)){const tr=tbody.insertRow();cols.forEach(k=>{const td=tr.insertCell();if(camposFiscaisRelatorio.has(k))td.append(celulaFiscalRelatorio(!!row[k]));else td.textContent=valorCampoRelatorio(row,k);});}
    preview.append(t);
  }
  function aplicarPreset(nome){
    presetAtual=nome;selecionados=new Set(presetsRelatorio[nome]);
    for(const input of fields.querySelectorAll("input"))input.checked=selecionados.has(input.value);
    atualizarPreset();renderPreview();
  }
  for(const [k,nome] of [["movimentacao","Movimentação de máquinas"],["operacional","Operacional"],["fiscal","Fiscal"],["completo","Completo"]]){
    const b=btn(nome,()=>aplicarPreset(k));botoesPreset[k]=b;presets.append(b);
  }
  for(const [k,nome] of camposRelatorioGeral){
    const l=el("label"),c=el("input");c.type="checkbox";c.value=k;c.checked=selecionados.has(k);
    c.onchange=()=>{presetAtual="";c.checked?selecionados.add(k):selecionados.delete(k);atualizarPreset();renderPreview();};
    l.append(c,document.createTextNode(nome));fields.append(l);
  }
  const pdf=btn("PDF / Imprimir",()=>{const cols=[...selecionados];if(!cols.length)return aviso("Selecione pelo menos um campo.");imprimirRelatorioGeral(dados,cols,"Relatório de Ordens de Serviço");},"primary");
  const csv=btn("Excel / CSV",()=>{const cols=[...selecionados];if(!cols.length)return aviso("Selecione pelo menos um campo.");baixarCsvRelatorio(dados,cols);});
  if(ordem)actions.append(btn("Relatório ao cliente desta OS",()=>{d.close();abrirRelatorioCliente(ordem);}));
  actions.append(csv,pdf);
  body.append(presets,fields,status,preview,actions);d.replaceChildren(head,body);atualizarPreset();if(!d.open)d.showModal();
  try{
    const r=await api("/relatorios/ordens?"+parametrosRelatorioAtual());
    dados=r.ordens||[];status.textContent=dados.length+" OS encontrada(s) com os filtros atuais.";renderPreview();
  }catch(e){status.textContent=e.message;pdf.disabled=csv.disabled=true;}
}

function metricas(d) {
  $("metrics").replaceChildren(
    ...Object.entries(indicadores).map(([k, label], i) => {
      const b = botao(
        "",
        async () => {
          modoSelecao(false);
          expandirLista(true);
          grupo = grupo === k ? "" : k;
          pagina = 1;
          $("filter").value = "";
          await listar(true);
        },
        "metric",
      );
      b.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
        icones[i] +
        "</svg>";
      const s = el("span");
      s.append(el("b", d[k] ?? 0), document.createTextNode(label));
      b.append(s);
      b.setAttribute("aria-pressed", grupo === k);
      return b;
    }),
  );
}
function destacar() {
  for (const b of $("list").querySelectorAll(".ticket")) {
    const ativo = !selecionando && Number(b.dataset.os) === ordem?.id;
    b.classList.toggle("selected", ativo);
    b.setAttribute("aria-current", String(ativo));
  }
}
function modoSelecao(ativo) {
  selecionando = ativo;
  marcadas.clear();
  if (ativo) expandirLista(true);
  const botao = $("selecionarOrdens");
  botao.textContent = ativo ? "Cancelar seleção" : "Selecionar OS";
  botao.setAttribute("aria-pressed", String(ativo));
  $("selecaoOrdens").hidden = !ativo;
  renderizarOrdens();
}
function marcar(os, incluir) {
  if (incluir) {
    if (!marcadas.has(os.id)) marcadas.set(os.id, { id: os.id, versao: os.versao });
  } else marcadas.delete(os.id);
}
function exibirMarcadas() {
  if (!selecionando) return;
  let visiveis = 0;
  for (const check of $("list").querySelectorAll("[data-marcar-os]")) {
    check.checked = marcadas.has(Number(check.dataset.marcarOs));
    check.parentElement.classList.toggle("marcada", check.checked);
    check.nextElementSibling.setAttribute("aria-pressed", String(check.checked));
    if (check.checked) visiveis++;
  }
  const todas = $("marcarPagina");
  todas.disabled = !ordensDaPagina.length;
  todas.checked = visiveis > 0 && visiveis === ordensDaPagina.length;
  todas.indeterminate = visiveis > 0 && !todas.checked;
  $("totalMarcadas").textContent =
    marcadas.size + " " + (marcadas.size === 1 ? "OS selecionada" : "OS selecionadas");
  $("situacaoOrcamentoMarcadas").disabled = !marcadas.size;
  $("receberMarcadas").disabled = !marcadas.size;
  $("aguardandoColetaMarcadas").disabled = !marcadas.size;
  $("excluirMarcadas").disabled = !marcadas.size;
  $("dispensarProdutoMarcadas").disabled = !marcadas.size;
  $("exigirProdutoMarcadas").disabled = !marcadas.size;
}
function alterarSituacaoOrcamentoEmLote() {
  const ordens = [...marcadas.values()];
  if (!ordens.length) return;
  const m = modal("Alterar situação do orçamento em lote");
  m.append(el("p", ordens.length + " OS selecionada(s). A alteração cria uma nova versão do orçamento e mantém os serviços e valores."));
  const opcoes = [];
  if (g.orcamento) opcoes.push("Em orçamento", "Em análise", "Recusado");
  if (g.aprovar) opcoes.push("Aprovado");
  const situacao = sel(m, "Nova situação", [["", "Selecione a situação"], ...opcoes]);
  const motivo = campo(m, "Motivo da alteração", "area");
  motivo.maxLength = 1000;
  m.append(el("p", "As regras de aprovação, reserva de estoque e bloqueios fiscais serão verificadas para todas as OS selecionadas."));
  const acoes = el("div", null, "confirmacao-os");
  const confirmar = btn("Confirmar alteração", async () => {
    if (!situacao.value || !motivo.value.trim()) throw Error("Selecione a situação e informe o motivo.");
    const r = await api("/ordens/orcamento-situacao-lote", {
      chave: crypto.randomUUID(), ordens, situacao: situacao.value, motivo: motivo.value.trim(),
    });
    fecha();
    modoSelecao(false);
    await listar(true);
    if (ordem?.id && ordens.some(x => x.id === ordem.id)) await selecionar(ordem.id, guia);
    aviso(r.alteradas + " orçamento(s) atualizado(s)." + (r.total > r.alteradas ? " " + (r.total-r.alteradas) + " já estavam nessa situação." : ""));
  }, true);
  acoes.append(btn("Cancelar", fecha), confirmar);
  m.append(acoes);
  situacao.focus();
}
function marcarRecebidaEmLote() {
  const ordens=[...marcadas.values()];
  if(!ordens.length)return;
  const m=modal("Marcar ordens como recebidas");
  m.append(
    el("p",ordens.length+" OS selecionada(s). Somente as que ainda estiverem em Rascunho serão marcadas como Recebida."),
    el("p","Fotos, origem e demais dados que ainda faltarem continuarão como pendências e poderão ser preenchidos depois.")
  );
  const lista=el("ul",null,"confirmacao-lista");
  for(const os of ordens)lista.append(el("li",siglaOS(os.id)));
  const acoes=el("div",null,"confirmacao-os");
  const cancelar=btn("Cancelar",fecha);
  const confirmar=botao("Confirmar recebimento",async()=>{
    confirmar.disabled=true;
    try{
      const r=await api("/ordens/recebida-lote",{chave:crypto.randomUUID(),ordens});
      fecha();
      modoSelecao(false);
      await listar(true);
      if(ordem?.id&&ordens.some(x=>x.id===ordem.id))await selecionar(ordem.id,"recebimento");
      aviso(r.alteradas+" OS marcada(s) como recebida(s)."+(r.ignoradas?" "+r.ignoradas+" já estavam recebidas ou em etapa posterior.":""));
    }catch(e){aviso(e.message);confirmar.disabled=false;}
  },"green");
  acoes.append(cancelar,confirmar);
  m.append(lista,acoes);
  cancelar.focus();
}
function disponibilizarColetaEmLote() {
  const ordens=[...marcadas.values()];
  if(!ordens.length)return;
  const m=modal("Disponibilizar máquinas para coleta");
  m.append(
    el("p",ordens.length+" OS selecionada(s). As máquinas serão movidas para Aguardando coleta mesmo que destino, pedido ou faturamento ainda estejam pendentes."),
    el("p","As pendências não serão apagadas: continuarão aparecendo no Monitoramento de OS até serem concluídas.")
  );
  const lista=el("ul",null,"confirmacao-lista");
  for(const os of ordens)lista.append(el("li",siglaOS(os.id)));
  const acoes=el("div",null,"confirmacao-os");
  const cancelar=btn("Cancelar",fecha);
  const confirmar=botao("Confirmar · Aguardando coleta",async()=>{
    confirmar.disabled=true;
    try{
      const r=await api("/ordens/aguardando-coleta-lote",{chave:crypto.randomUUID(),ordens});
      fecha();
      modoSelecao(false);
      await listar(true);
      if(ordem?.id&&ordens.some(x=>x.id===ordem.id))await selecionar(ordem.id,"coleta");
      aviso(r.alteradas+" OS disponibilizada(s) para coleta."+(r.ignoradas?" "+r.ignoradas+" já estavam em coleta/entregues.":""));
    }catch(e){aviso(e.message);confirmar.disabled=false;}
  },"green");
  acoes.append(cancelar,confirmar);
  m.append(lista,acoes);
  cancelar.focus();
}
function alterarProdutoFiscalEmLote(dispensado) {
  const ordens=[...marcadas.values()];
  if(!ordens.length)return;
  const m=modal((dispensado?"Marcar NF de produto como não necessária":"Voltar a exigir NF de produto")+" em "+ordens.length+" OS?");
  m.append(el("p",dispensado
    ?"A obrigação “Nota fiscal de produto” será marcada como Não necessário somente nas OS selecionadas. As demais obrigações fiscais não serão alteradas."
    :"A obrigação “Nota fiscal de produto” voltará a ficar necessária nas OS selecionadas quando ainda não houver NF-e autorizada."));
  let justificativa=null;
  if(dispensado){
    justificativa=el("textarea");
    justificativa.rows=3;
    justificativa.placeholder="Justificativa obrigatória. Ex.: serviço sem fornecimento de produto faturável.";
    justificativa.maxLength=500;
    m.append(justificativa);
  }
  const acoes=el("div",null,"confirmacao-os");
  const cancelar=btn("Cancelar",fecha);
  const confirmar=botao(dispensado?"Confirmar · Não necessário":"Confirmar · Voltar a exigir",async()=>{
    const motivo=justificativa?.value.trim()||"";
    if(dispensado&&!motivo){justificativa.focus();aviso("Informe a justificativa para a dispensa fiscal em lote.");return;}
    confirmar.disabled=true;
    try{
      const r=await api("/ordens/dispensa-produto-lote",{chave:crypto.randomUUID(),ordens,dispensado,justificativa:motivo});
      fecha();
      modoSelecao(false);
      await listar(true);
      if(ordem?.id&&ordens.some(x=>x.id===ordem.id))await selecionar(ordem.id,guia);
      aviso(r.total+" "+(r.total===1?"OS atualizada":"OS atualizadas")+" · NF de produto "+(dispensado?"marcada como não necessária.":"voltou a ser necessária."));
    }catch(e){aviso(e.message);confirmar.disabled=false;}
  });
  acoes.append(cancelar,confirmar);m.append(acoes);cancelar.focus();
}
function confirmarExclusaoEmLote() {
  const ordens = [...marcadas.values()];
  if (!ordens.length) return;
  const m = modal(
    "Mover " + ordens.length + (ordens.length === 1 ? " OS" : " ordens") + " para a lixeira?",
  );
  m.append(
    el(
      "p",
      "Você poderá restaurar estas ordens pela Lixeira. Links de acompanhamento individuais serão desativados.",
    ),
  );
  const lista = el("ul", null, "confirmacao-lista");
  for (const os of ordens) lista.append(el("li", siglaOS(os.id)));
  const acoes = el("div", null, "confirmacao-os");
  const cancelar = btn("Cancelar", fecha);
  const chave = crypto.randomUUID();
  acoes.append(
    cancelar,
    botao(
      "Confirmar envio à lixeira",
      async () => {
        await api("/ordens/excluir-lote", { chave, ordens });
        fecha();
        if (ordens.some((os) => os.id === ordem?.id)) fechar();
        modoSelecao(false);
        await listar(true);
        aviso(
          ordens.length +
            (ordens.length === 1 ? " ordem movida" : " ordens movidas") +
            " para a lixeira.",
        );
      },
      "confirmar-exclusao",
    ),
  );
  m.append(lista, acoes);
  cancelar.focus();
}
function renderizarOrdens() {
  const out = $("list");
  out.replaceChildren();
  for (const x of ordensDaPagina) {
    const b = botao(
      "",
      () => {
        if (!selecionando) return selecionar(x.id, "recebimento", true);
        marcar(x, !marcadas.has(x.id));
        exibirMarcadas();
      },
      "ticket",
    );
    b.dataset.os = x.id;
    if (x.foto) {
      const img = el("img");
      img.src = raiz + "/ordens/" + x.id + "/fotos/" + x.foto;
      img.alt = "";
      img.loading = "lazy";
      b.append(img);
    } else {
      const ic = el("span", null, "sem-foto");
      ic.append(document.querySelector(".headicon svg").cloneNode(true));
      b.append(ic);
    }
    const desc = el("div");
    const equipamento = el("p", identificacaoNaLista(x));
    const origem = el(
      "small",
      [canais[x.canal], x.cliente || x.unidade || "Origem ainda não identificada"]
        .filter(Boolean)
        .join(" · "),
    );
    equipamento.title = equipamento.textContent;
    origem.title = origem.textContent;
    const titulo = el("b", siglaOS(x.id));
    desc.append(titulo);
    if (x.origemAssistencia?.chamado) {
      b.classList.add("ticket-assistencia");
      const identificacao = el("span", null, "os-origem-assistencia");
      identificacao.append(el("span", "AT", "os-origem-assistencia-icone"));
      identificacao.append(el("strong", "ASSISTÊNCIA TÉCNICA"));
      if (x.origemAssistencia.protocolo) identificacao.append(el("span", x.origemAssistencia.protocolo, "os-origem-assistencia-protocolo"));
      else identificacao.append(el("span", "Chamado #" + x.origemAssistencia.chamado, "os-origem-assistencia-protocolo"));
      identificacao.setAttribute("aria-label", "Origem: Assistência Técnica. " + (x.origemAssistencia.protocolo || "Chamado " + x.origemAssistencia.chamado));
      desc.append(identificacao);
    }
    desc.append(equipamento, origem);
    const rodape=el("div",null,"ticket-rodape");
    const origemChip=el("span","Origem: "+(x.origemIdentificador||"—"),"ticket-local ticket-origem");
    const destinoChip=el("span","Destino: "+(x.destinoIdentificador||"—"),"ticket-local ticket-destino");
    origemChip.title="Sigla/código de origem";
    destinoChip.title="Sigla/código de destino";
    rodape.append(origemChip,destinoChip,etiqueta(faseDoCartao(x)));
    if(Array.isArray(x.fotosPendentes)){const n=x.fotosPendentes.length;const p=el("span",n?"📷 "+n+" foto(s) pendente(s)":"📷 Fotos completas","tag");p.style.cssText=n?"color:#ff8f8f;border-color:#a83b44;background:#68232e":"color:#85e5ac;border-color:#36935e;background:#143e2e";p.title=x.fotosPendentes.join(", ");b.classList.toggle("ticket-fotos-pendentes",n>0);const thumb=b.querySelector("img,.sem-foto");if(thumb){thumb.style.outline="2px solid "+(n?"#dc5757":"#3aa76b");thumb.style.outlineOffset="-2px";}rodape.append(p);}
    b.append(desc,rodape);
    if (selecionando) {
      const linha = el("div", null, "ordem-marcavel");
      const check = el("input");
      check.type = "checkbox";
      check.dataset.marcarOs = x.id;
      check.setAttribute("aria-label", "Marcar " + siglaOS(x.id));
      check.onchange = () => {
        marcar(x, check.checked);
        exibirMarcadas();
      };
      linha.append(check, b);
      out.append(linha);
    } else out.append(b);
  }
  if (!ordensDaPagina.length) out.append(el("p", "Nenhuma ordem encontrada."));
  destacar();
  exibirMarcadas();
}
async function listar(automatico = false) {
  const n = ++sequenciaLista;
  const r = await api(
    "/painel?" +
      new URLSearchParams({
        pagina,
        busca: $("q").value.trim(),
        fase: $("filter").value,
        prioridade: $("priority").value,
        grupo,
        limite: "100",
      }),
  );
  if (n !== sequenciaLista) return;
  if (pagina > Math.max(1, r.paginas)) {
    pagina = Math.max(1, r.paginas);
    return listar(automatico);
  }
  metricas(r.indicadores);
  $("count").textContent = "(" + r.total + ")";
  ordensDaPagina = r.ordens;
  renderizarOrdens();
  const p = $("pager");
  p.replaceChildren();
  const mover = async (v) => {
    pagina = v;
    await listar(true);
    $("list").scrollTop = 0;
  };
  if (r.paginas > 1) {
    if (pagina > 1) p.append(btn("‹ Anterior", () => mover(pagina - 1)));
    p.append(el("span", pagina + " / " + r.paginas));
    if (pagina < r.paginas) p.append(btn("Próxima ›", () => mover(pagina + 1)));
  }
  destacar();
  if (automatico && !selecionando && !r.ordens.some((x) => x.id == ordem?.id)) {
    if (r.ordens.length) await selecionar(r.ordens[0].id);
    else fechar();
  }
}
function expandirLista(aberta) {
  const botao = $("alternarLista");
  botao.setAttribute("aria-expanded", String(aberta));
  botao.textContent = aberta ? "Recolher lista" : "Ver lista";
}
function fechar() {
  expandirLista(true);
  sequenciaDetalhe++;
  ordem = null;
  rota(null);
  destacar();
  $("title").textContent = "Ordem de Serviço";
  $("detail").replaceChildren(el("p", "Selecione uma OS na lista ou receba um equipamento."));
}
async function selecionar(id, aba = "recebimento", rolar = false) {
  const n = ++sequenciaDetalhe;
  const o = await api("/ordens/" + Number(id));
  if (n !== sequenciaDetalhe) return;
  ordem = o;
  inspecionada = undefined;
  guia = aba === "relatorio" ? (guiasPorEtapa[o.fase] || "recebimento") : Object.hasOwn(guias, aba) ? aba : "recebimento";
  rota(o.id);
  destacar();
  await exibir();
  if (rolar && matchMedia("(max-width:850px)").matches) {
    expandirLista(false);
    const destino = $("detail").querySelector(".recepcao-rapida") || $("title");
    destino.scrollIntoView({ block: "start" });
    destino.focus({ preventScroll: true });
  }
}
async function atualizar(id = ordem?.id) {
  if (!id) return;
  await Promise.all([selecionar(id, guia), listar(false)]);
}
async function abrirRecebimentoCompleto(o) {
  let d=document.getElementById("recebimento-completo-modal");
  if(!d){
    d=el("dialog");d.id="recebimento-completo-modal";
    d.setAttribute("aria-label","Abertura da OS");
    d.style.cssText="width:min(1500px,96vw);height:94dvh;max-width:none;max-height:none;padding:0;border:1px solid #bdcfdd;border-radius:12px;overflow:hidden;background:#edf3f8";
    document.body.append(d);
    d.addEventListener("close",()=>{d.replaceChildren();if(ordem&&String(ordem.id)===d.dataset.os&&guia==="recebimento")Promise.all([exibir(),listar(false)]).catch(e=>aviso(e.message));});
  }
  d.dataset.os=String(o.id);
  const frame=el("iframe");frame.title="Abertura da OS";frame.style.cssText="width:100%;height:100%;border:0;display:block";
  const loading=el("p","Carregando abertura da OS…");
  d.replaceChildren(loading,frame);if(!d.open)d.showModal();
  try{
    const response=await fetch("/colaborador/oficina/abertura-os-v4.html",{credentials:"same-origin",cache:"no-store"});
    if(!response.ok)throw Error("Não foi possível carregar o modelo V4.");
    const source=new DOMParser().parseFromString(await response.text(),"text/html");
    source.querySelectorAll("script").forEach(x=>x.remove());
    if(!source.querySelector("#form")||!source.querySelector("#slot3"))throw Error("Modelo de recebimento inválido.");
    frame.srcdoc="<!doctype html>"+source.documentElement.outerHTML;
    await new Promise((resolve,reject)=>{frame.onload=resolve;frame.onerror=reject;});
    if(!d.open||!frame.isConnected)return;
    loading.remove();
    const doc=frame.contentDocument,q=s=>doc.querySelector(s);
    const style=doc.createElement("style");style.textContent="[hidden]{display:none!important}.official-source{display:none!important}.busca-cliente,.catalogo-equipamento{position:relative;min-width:0}.busca-cliente-resultados{position:absolute;z-index:10;background:white;border:1px solid #c8d6e2;border-radius:7px;box-shadow:0 5px 15px #1233;padding:8px;max-height:240px;overflow:auto;width:100%}.busca-cliente-resultados button{display:block;width:100%;text-align:left;background:white;border:0;padding:7px;color:#173b59}.busca-cliente-resultados small{display:block}.catalogo-equipamento details{font-size:11px;margin-top:4px}.catalogo-equipamento details input,.catalogo-equipamento details select{width:100%}.extra-oficial{margin-top:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.extra-oficial:not(:has(label:not([hidden]))){display:none}.extra-oficial label{display:grid;gap:4px}.extra-oficial input,.extra-oficial select{min-width:0;width:100%;border:1px solid #c8d6e2;border-radius:6px;padding:7px;background:#fbfdff}.official-gallery{margin-top:8px}.official-gallery figure{display:none}.official-gallery .acoes{display:flex;gap:8px;flex-wrap:wrap}.official-gallery button{border:1px solid #c8d6e2;background:white;color:#075ba4;border-radius:7px;padding:7px}.official-gallery label{display:block}.official-gallery select{border:1px solid #c8d6e2;border-radius:6px;padding:6px}.official-videos{margin-top:12px}.official-videos .videos-recebimento{border:1px solid #c9d9e5;border-radius:9px;background:#fff;padding:10px}.official-videos .videos-recebimento-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.official-videos .videos-recebimento-head h3{margin:0;color:#174b6c;font-size:12px}.official-videos .videos-recebimento-head small{display:block;color:#718596;font-size:9px;margin-top:2px}.official-videos .videos-recebimento-lista{display:grid;gap:7px;margin-top:8px}.official-videos .video-evidencia-card{display:grid;grid-template-columns:110px 1fr;gap:9px;border:1px solid #d7e3eb;border-radius:7px;padding:7px;background:#f8fbfd}.official-videos .video-evidencia-card img{width:110px;height:64px;object-fit:cover;border-radius:5px;background:#eaf0f4}.official-videos .video-evidencia-info strong,.official-videos .video-evidencia-info small{display:block}.official-videos .video-evidencia-info small{font-size:9px;color:#70808d}.official-videos .video-evidencia-info .acoes{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}.official-videos .video-evidencia-info a,.official-videos .video-evidencia-info button,.official-videos .videos-recebimento-head button{border:1px solid #9fc1d8;border-radius:6px;background:#f3f9fd;color:#125c8e;padding:5px 8px;font-size:9px;text-decoration:none}.official-videos .video-upload-status{font-size:9px;color:#44687f;padding:5px}.transport-info{grid-template-columns:1.05fr 1.35fr .82fr!important;gap:12px!important}.transport-field{min-width:0}.transport-box{min-height:38px;border:1px dashed #9bb3c6;border-radius:7px;background:#f8fbfd;display:flex;align-items:center;gap:7px;padding:4px 7px;color:#5f7487;overflow:hidden}.transport-box.has-file{border-style:solid;border-color:#9fc4df;background:#eef7fd}.transport-preview{width:31px;height:28px;flex:0 0 31px;border-radius:5px;overflow:hidden;background:#e4eef6;display:grid;place-items:center;color:#1765a3;font-size:10px;font-weight:800}.transport-preview img{width:100%;height:100%;object-fit:cover}.transport-main{min-width:0;flex:1}.transport-main strong,.transport-main small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.transport-rom-label{display:block;margin-top:3px;padding-top:3px;border-top:1px solid #d9e5ee;color:#536c80;font-size:8px;font-weight:700;line-height:1}.transport-main input{width:100%;margin-top:1px;border:0;background:transparent;padding:2px 0;color:#173b59;font-size:9px;outline:0}.transport-main input::placeholder{color:#93a3b1;font-style:italic}.transport-main strong{font-size:10px;color:#173b59}.transport-main small{font-size:8.5px;color:#6c7e8d;font-style:italic}.transport-actions{display:flex;align-items:center;gap:3px;flex:none}.transport-actions button{border:0;background:transparent;color:#1765a3;padding:4px;border-radius:4px;font-size:11px;min-width:0}.transport-actions button:hover{background:#dcecf8}.erro{color:#a32626;font-size:12px}@media(max-width:1100px){.transport-info{grid-template-columns:1fr 1fr!important}}@media(max-width:700px){.extra-oficial,.transport-info{grid-template-columns:1fr!important}}";
    style.textContent+=".official-videos .videos-rapidos-acoes{display:flex;gap:6px;flex-wrap:wrap}.official-videos .exclusao-evidencia{display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-top:6px}.official-videos .excluir-evidencia{color:#a52832;border-color:#c97a7e;background:#fff4f4}.official-videos .video-salvo{display:block;color:#1d7650}.official-videos .video-evidencia-card{min-width:0}.official-videos .video-sem-miniatura{display:grid;place-items:center;background:#e8eff4;min-height:60px}.official-videos .videos-recebimento-head{flex-wrap:wrap}@media(max-width:650px){.official-videos .videos-recebimento-head{align-items:flex-start;flex-direction:column}}";
    doc.head.append(style);
    const notify=msg=>{const t=q("#toast");t.textContent=msg;t.style.display="block";frame.contentWindow.setTimeout(()=>t.style.display="none",4500);};
    const code=siglaOS(o.id);
    for(const x of [q("#copyOS"),q(".os")]){for(const n of [...x.childNodes])if(n.nodeType===3)n.remove();x.append(" "+code);}
    const meta=doc.querySelectorAll(".meta div");
    if(meta[0]){const value=o.recebidoEm||o.criado_em||o.created_at;meta[0].replaceChildren(el("b","Abertura"),value?new Date(value).toLocaleString("pt-BR"):"—");}
    const nomeCurto=nome=>{const partes=String(nome||"").trim().split(/\s+/).filter(Boolean);return partes.length>1?partes[0]+" "+partes.at(-1):partes[0]||"—";};
    const mostrarResponsavel=nome=>{if(meta[1]){meta[1].replaceChildren(el("b","Responsável"),nomeCurto(nome));meta[1].title=nome||"";}};
    mostrarResponsavel(o.responsavel);
    q("#status").textContent=o.fase||"Em recebimento";
    q("#close").onclick=q("#cancel").onclick=()=>d.close();
    q("#copyOS").onclick=async()=>{try{await navigator.clipboard.writeText(code);notify("Número da OS copiado.");}catch{notify(code);}};
    q(".foot button").onclick=()=>frame.contentWindow.print();
    const sourceForm=doc.createElement("div");sourceForm.className="official-source";doc.body.append(sourceForm);
    // Build in the parent document first: native handlers, API calls and catalog remain intact.
    const host=el("div");host.style.display="none";d.append(host);
    await recebimento(host,o,g,async id=>{await atualizar(id);if(d.open)d.close();});
    if(!d.open||!frame.isConnected)return;
    const secao=host.querySelector("section"),campos=host.querySelector(".recepcao-campos");
    const gal=secao&&Array.from(secao.children).find(e=>e.querySelector(".fotos"));
    const videoSource=secao?.querySelector(".videos-recebimento");
    if(!campos){
      q("#form").hidden=true;q("#save").hidden=true;q("#confirm").hidden=true;
      const read=doc.createElement("div");read.className="panel";read.textContent="Consulta da OS · "+code+" · "+(o.dados.cliente||"");q(".content").prepend(read);
    }else{
      const labels=[...campos.querySelectorAll("label")];
      const find=(name)=>labels.find(l=>[...l.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join("").trim()===name);
      const control=name=>{const l=find(name);return l?.querySelector("input,select,textarea")||(l?.nextElementSibling?.querySelector("input,select,textarea"));};
      // Simplifica a abertura sem eliminar o histórico de marca/modelo da ficha.
      const equipmentRow=q("#equip").closest(".r");
      q("#brand").closest(".field").remove();
      equipmentRow.classList.remove("equal");
      equipmentRow.classList.add("half");
      q('label[for="tag"]').textContent="Plaqueta número de série";
      q("#serial")?.closest(".field")?.remove();
      const map={service:"Tipo de atendimento",rom:"Número do romaneio",client:"Cliente / razão social",cpf:"CPF / CNPJ",access:"Acessórios",condition:"Estado de chegada",damage:"Avarias",notes:"Observações internas",priority:"Prioridade",days:"Prazo em dias corridos",pickup:"Previsão para coleta"};
      const mirrors=[];
      function bind(target,real){
        if(!target||!real)return;
        if(target.tagName==="SELECT"&&real.tagName==="SELECT")target.replaceChildren(...Array.from(real.options,a=>new Option(a.text,a.value)));
        if(target.tagName==="SELECT"&&real.tagName!=="SELECT"){
          const vals=["Regular","Avariado","Inoperante","Bom estado"];
          if(real.value&&!vals.includes(real.value))vals.push(real.value);
          target.replaceChildren(new Option("Selecione a condição",""),...vals.map(v=>new Option(v,v)));
        }
        const sync=()=>{if(target.tagName==="SELECT"&&real.tagName==="SELECT"&&target.options.length!==real.options.length)target.replaceChildren(...Array.from(real.options,a=>new Option(a.text,a.value)));if(target.value!==real.value)target.value=real.value;target.disabled=real.disabled;target.readOnly=real.readOnly;};
        sync();mirrors.push(sync);
        for(const event of ["input","change"])target.addEventListener(event,()=>{real.value=target.value;real.dispatchEvent(new Event(event,{bubbles:true}));});
      }
      for(const [id,name] of Object.entries(map))bind(q("#"+id),control(name));
      const tagTarget=q("#tag");
      if(tagTarget){
        const serialAtual=String(o.dados.numeroSerie || o.maquina || "").replace(/^RX[\s-]*/i,"");
        tagTarget.value=serialAtual;
        tagTarget.readOnly=true;
        tagTarget.placeholder="Informe o número de série";
        const field=tagTarget.closest(".field");
        const btnSerie=doc.createElement("button");
        btnSerie.type="button";
        btnSerie.className="serial-edit-btn";
        btnSerie.textContent="Alterar número de série";
        btnSerie.style.cssText="margin-top:5px;min-height:28px;padding:5px 10px;border:1px solid #8db9d8;border-radius:6px;background:#eef7fd;color:#155f91;font-size:10px;font-weight:700";
        btnSerie.onclick=async()=>{
          const atual=tagTarget.value||"";
          const informado=frame.contentWindow.prompt("Informe o número de série desta máquina:",atual);
          if(informado===null)return;
          const numeroSerie=String(informado).trim().replace(/^RX[\s-]*/i,"").trim();
          if(!numeroSerie){notify("Informe o número de série.");return;}
          try{
            const r=await api("/ordens/"+o.id+"/numero-serie",{chave:crypto.randomUUID(),versao:o.versao,numeroSerie});
            o.dados.numeroSerie=r.numeroSerie;
            o.versao=Number(o.versao||0)+1;
            tagTarget.value=r.numeroSerie;
            notify("Número de série atualizado.");
            await listar(false);
          }catch(e){notify(e.message);}
        };
        field?.append(btnSerie);
      }
      const romTarget=q("#rom");
      if(romTarget){
        romTarget.placeholder="ou informe o número do romaneio aqui";
        const linha=q("#transportField")?.closest(".r");linha?.classList.add("transport-info");
        let campoTransporte=q("#transportField"),boxTransporte=q("#transportBox"),inputArquivo=q("#transportFile"),inputCamera=q("#transportCamera");
        if(!campoTransporte){
          campoTransporte=doc.createElement("div");campoTransporte.className="field transport-field";campoTransporte.id="transportField";
          const tituloTransporte=doc.createElement("label");tituloTransporte.textContent="Documento do transporte · opcional";
          boxTransporte=doc.createElement("div");boxTransporte.className="transport-box";boxTransporte.id="transportBox";
          const mainFallback=doc.createElement("span");mainFallback.className="transport-main";const strongFallback=doc.createElement("strong");strongFallback.textContent="Anexar comprovante ou espelho da transportadora";const smallFallback=doc.createElement("small");smallFallback.textContent="JPG, PNG ou PDF · quando houver";const romLabelFallback=doc.createElement("span");romLabelFallback.className="transport-rom-label";romLabelFallback.textContent="Número do romaneio";const romFallback=doc.createElement("input");romFallback.id="rom";romFallback.className="transport-rom-input";romFallback.type="text";romFallback.placeholder="Informe aqui, quando houver";mainFallback.append(strongFallback,smallFallback,romLabelFallback,romFallback);boxTransporte.append(mainFallback);
          inputArquivo=doc.createElement("input");inputArquivo.id="transportFile";inputArquivo.type="file";inputArquivo.accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf";inputArquivo.hidden=true;
          inputCamera=doc.createElement("input");inputCamera.id="transportCamera";inputCamera.type="file";inputCamera.accept="image/*";inputCamera.setAttribute("capture","environment");inputCamera.hidden=true;
          campoTransporte.append(tituloTransporte,boxTransporte,inputArquivo,inputCamera);
          const plaquetaCampo=q("#tag")?.closest(".field");
          if(linha) linha.insertBefore(campoTransporte,plaquetaCampo||null);
        }
        const urlTransporte=()=>raiz+"/ordens/"+o.id+"/transporte-documento";
        const renderTransporte=()=>{
          const meta=o.transporteDocumento;
          boxTransporte.classList.toggle("has-file",!!meta);
          const preview=doc.createElement("span");preview.className="transport-preview";
          if(meta?.mime?.startsWith("image/")){
            const img=doc.createElement("img");img.alt="Documento do transporte";img.src=urlTransporte()+"?v="+encodeURIComponent(meta.atualizado_em||Date.now());preview.append(img);
          }else preview.textContent=meta?"PDF":"＋";
          const main=doc.createElement("span");main.className="transport-main";
          const strong=doc.createElement("strong");strong.textContent=meta?.nome||"Anexar comprovante ou espelho da transportadora";
          const small=doc.createElement("small");small.textContent=meta?"Documento salvo na OS":"JPG, PNG ou PDF · quando houver";
          const romLabel=doc.createElement("span");romLabel.className="transport-rom-label";romLabel.textContent="Número do romaneio";
          romTarget.classList.add("transport-rom-input");
          romTarget.placeholder="Informe aqui, quando houver";
          main.append(strong,small,romLabel,romTarget);
          const actions=doc.createElement("span");actions.className="transport-actions";
          const anexo=doc.createElement("button");anexo.type="button";anexo.title=meta?"Substituir documento":"Anexar documento";anexo.textContent="📎";anexo.onclick=()=>inputArquivo.click();
          const camera=doc.createElement("button");camera.type="button";camera.title="Tirar foto";camera.textContent="📷";camera.onclick=()=>inputCamera.click();
          actions.append(anexo,camera);
          if(meta){
            const ver=doc.createElement("button");ver.type="button";ver.title="Visualizar";ver.textContent="👁";ver.onclick=()=>{if(meta.mime?.startsWith("image/")){const p=modal("Documento do transporte");fotoAmpliavel(p,urlTransporte()+"?v="+encodeURIComponent(meta.atualizado_em||Date.now()),"Documento do transporte");botaoExclusao(p,"Excluir documento",async()=>{await acao(o.id,"transporte-documento/excluir",{});o.transporteDocumento=null;o.versao=Number(o.versao||0)+1;renderTransporte();fecha();notify("Documento excluído.");});}else window.open(urlTransporte(),"_blank","noopener");};
            const excluir=doc.createElement("button");excluir.type="button";excluir.title="Excluir";excluir.textContent="×";excluir.onclick=async()=>{
              if(!frame.contentWindow.confirm("Excluir o documento do transporte desta OS?"))return;
              try{
                await api("/ordens/"+o.id+"/transporte-documento/excluir",{chave:crypto.randomUUID()});
                o.transporteDocumento=null;o.versao=Number(o.versao||0)+1;renderTransporte();notify("Documento do transporte excluído.");
              }catch(e){notify(e.message);}
            };
            actions.append(ver,excluir);
          }
          boxTransporte.replaceChildren(preview,main,actions);
        };
        const enviarTransporte=async file=>{
          if(!file)return;
          if(file.size>8*1024*1024){notify("O documento deve ter no máximo 8 MB.");return;}
          const form=new FormData();form.append("arquivo",file);form.append("chave",crypto.randomUUID());
          boxTransporte.style.opacity=".55";
          try{
            const meta=await api("/ordens/"+o.id+"/transporte-documento",form);
            o.transporteDocumento={...meta,atualizado_em:new Date().toISOString()};o.versao=Number(o.versao||0)+1;
            renderTransporte();notify("Documento do transporte salvo na OS.");
          }catch(e){notify(e.message);}
          finally{boxTransporte.style.opacity="";}
        };
        inputArquivo.onchange=()=>{const f=inputArquivo.files?.[0];inputArquivo.value="";enviarTransporte(f);};
        inputCamera.onchange=()=>{const f=inputCamera.files?.[0];inputCamera.value="";enviarTransporte(f);};
        renderTransporte();
      }
      const extra=doc.createElement("div");extra.className="extra-oficial";const fields=q(".fields");fields.insertBefore(extra,fields.children[1]);const responsavelExtra=doc.createElement("div");responsavelExtra.className="extra-oficial";fields.append(responsavelExtra);
      for(const name of ["Sigla do restaurante de origem","Restaurante de origem","Unidade"]){
        const real=control(name);if(!real)continue;
        const label=doc.createElement("label");label.textContent=name;
        const target=doc.createElement(real.tagName.toLowerCase());if(real.tagName==="INPUT")target.type=real.type;
        label.append(target);extra.append(label);bind(target,real);mirrors.push(()=>{label.hidden=real.disabled&&real.parentElement.hidden||real.parentElement.hidden;});
      }
      const resp=control("Responsável atual");
      if(resp){
        const field=doc.createElement("div");field.className="resp-field";
        const label=doc.createElement("label");label.textContent="Responsável atual";label.htmlFor="resp-trigger";
        const trigger=doc.createElement("button");trigger.id="resp-trigger";trigger.type="button";trigger.className="resp-trigger";trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-controls","resp-picker");
        const popup=doc.createElement("div");popup.id="resp-picker";popup.className="resp-picker";popup.hidden=true;popup.setAttribute("role","dialog");popup.setAttribute("aria-labelledby","resp-picker-title");
        const heading=doc.createElement("div");heading.className="resp-heading";
        const titulo=doc.createElement("strong");titulo.id="resp-picker-title";titulo.textContent="Selecionar colaborador";
        const close=doc.createElement("button");close.type="button";close.className="resp-close";close.textContent="×";close.setAttribute("aria-label","Fechar seleção");
        heading.append(titulo,close);
        const search=doc.createElement("input");search.type="search";search.className="resp-search";search.placeholder="Pesquisar colaborador…";search.setAttribute("aria-label","Pesquisar colaborador");search.autocomplete="off";
        const status=doc.createElement("div");status.className="resp-status";status.setAttribute("role","status");
        const lista=doc.createElement("div");lista.className="resp-list";
        popup.append(heading,search,status,lista);field.append(label,trigger,popup);responsavelExtra.append(field);
        const css=doc.createElement("style");css.textContent=`
          .resp-field{position:relative;min-width:0}
          .resp-field>label{display:block;margin-bottom:4px}
          .resp-trigger{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;border:1px solid #c8d6e2;background:#fbfdff;border-radius:6px;padding:4px 9px;color:#173b59;font-size:13px;text-align:left}
          .resp-trigger:hover,.resp-trigger[aria-expanded=true]{border-color:#1686d5;background:#f1f7fd}
          .resp-trigger .resp-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
          .resp-caret{font-size:17px;color:#3976a4;flex:none}
          .resp-avatar{display:inline-flex;width:30px;height:30px;align-items:center;justify-content:center;flex:none;overflow:hidden;border-radius:50%;background:#e3eef7;color:#32648a;font-size:11px;font-weight:600}
          .resp-avatar img{width:100%;height:100%;object-fit:cover}
          .resp-picker{position:absolute;top:100%;left:0;width:100%;min-width:240px;max-width:100%;z-index:28;display:flex;flex-direction:column;max-height:330px;background:white;border:1px solid #c2d3e1;border-radius:9px;box-shadow:0 12px 28px #13395730;padding:10px 10px 5px;color:#173b59}
          .resp-picker.above{top:auto;bottom:100%}
          .resp-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 1px 7px;font-size:13px}
          .resp-close{border:0;background:transparent;color:#526d80;font-size:20px;line-height:1;padding:1px 6px;border-radius:4px}
          .resp-close:hover{background:#e8f2fc}
          .resp-picker .resp-search{width:100%;min-width:0;border:1px solid #b8cddd;border-radius:6px;padding:8px 10px;font-size:13px;background:#f8fbfd;color:#102238;flex-shrink:0}
          .resp-search:focus{outline:2px solid #1686d524;border-color:#087fd6}
          .resp-status{padding:7px 3px 5px;font-size:11px;color:#667b8e;flex:none}
          .resp-list{overflow-y:auto;overscroll-behavior:contain;min-height:0;scrollbar-width:thin;scrollbar-color:#b1c5d6 transparent}
          .resp-list button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:white;border:0;border-bottom:1px solid #e5edf3;border-radius:4px;color:#173b59;padding:7px 8px;font-size:13px;min-height:44px}
          .resp-list button:last-child{border-bottom:0}
          .resp-list button:hover,.resp-list button:focus-visible,.resp-list button.selected{background:#eaf4fe;color:#075ba4;outline:none}
          .resp-list button:focus-visible{box-shadow:inset 3px 0 #1979c9}
          .resp-list .resp-name{min-width:0;flex:1;overflow-wrap:anywhere}
          .resp-list .resp-name small{display:block;font-size:10px;color:#63778a}
          .resp-check{color:#147a4a;margin-left:auto;flex:none}
          @media(max-width:700px){.resp-picker{min-width:0;max-height:300px}}
        `;doc.head.append(css);
        let pessoas,selecionado=null,selecionadoId=Number(o.dados.responsavelId)||null,rodada=0,leaveTimer;
        const normalizar=valor=>String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
        function avatar(p){
          const box=doc.createElement("span");box.className="resp-avatar";
          const iniciais=nomeCurto(p.nome).split(" ").map(x=>x[0]).join("").toUpperCase().slice(0,2);
          box.textContent=iniciais;
          if(p.foto_url){const img=doc.createElement("img");img.alt="";img.loading="lazy";img.onerror=()=>{box.textContent=iniciais;};box.replaceChildren(img);img.src=p.foto_url;}
          return box;
        }
        function mostrar(){
          const p=selecionado||{nome:resp.value};
          const name=doc.createElement("span");name.className="resp-name";name.textContent=resp.value?nomeCurto(resp.value):"Selecione o colaborador";
          const caret=doc.createElement("span");caret.className="resp-caret";caret.textContent="⌄";
          trigger.replaceChildren(avatar(p),name,caret);trigger.title=resp.value||"Selecionar colaborador";
          trigger.disabled=resp.disabled||resp.readOnly;
          mostrarResponsavel(resp.value);
        }
        mostrar();
        function posicionar(){
          const rect=field.getBoundingClientRect(),footer=q(".foot")?.getBoundingClientRect(),h=frame.contentWindow.innerHeight;
          const bottom=Math.min(h,footer&&footer.top>rect.bottom?footer.top:h),below=bottom-rect.bottom,above=rect.top;
          const up=below<275&&above>below;popup.classList.toggle("above",up);popup.style.maxHeight=Math.max(135,Math.min(330,(up?above:below)-5))+"px";
        }
        function fechar(focus=false){
          ++rodada;clearTimeout(leaveTimer);popup.hidden=true;trigger.setAttribute("aria-expanded","false");if(focus)trigger.focus({preventScroll:true});
        }
        function render(){
          if(!pessoas)return;
          const termo=normalizar(search.value),rows=pessoas.filter(p=>normalizar(p.nome).includes(termo)||normalizar(nomeCurto(p.nome)).includes(termo));
          const counts=new Map();for(const p of pessoas){const k=normalizar(nomeCurto(p.nome));counts.set(k,(counts.get(k)||0)+1);}
          status.textContent=rows.length?rows.length+(rows.length===1?" colaborador":" colaboradores"):"Nenhum colaborador encontrado.";
          lista.replaceChildren();
          for(const p of rows){
            const b=doc.createElement("button");b.type="button";b.title=p.nome;
            const name=doc.createElement("span");name.className="resp-name";name.textContent=nomeCurto(p.nome);
            if(counts.get(normalizar(nomeCurto(p.nome)))>1){const full=doc.createElement("small");full.textContent=p.nome;name.append(full);}
            b.append(avatar(p),name);
            if(Number(p.id)===selecionadoId){b.classList.add("selected");const tick=doc.createElement("span");tick.className="resp-check";tick.textContent="✓";b.append(tick);}
            b.onclick=()=>{resp.dispatchEvent(new CustomEvent("oficina:selecionar-responsavel",{detail:p}));selecionado=p;selecionadoId=Number(p.id);mostrar();fechar(true);};
            lista.append(b);
          }
          lista.scrollTop=0;
        }
        async function abrir(){
          if(trigger.disabled||!popup.hidden)return;
          const n=++rodada;popup.hidden=false;trigger.setAttribute("aria-expanded","true");search.value="";lista.replaceChildren();status.textContent="Carregando colaboradores…";posicionar();search.focus({preventScroll:true});
          try{
            const rows=pessoas||await api("/responsaveis");
            if(n!==rodada||popup.hidden||!frame.isConnected)return;
            pessoas=rows;
            if(!selecionado){
              selecionado=pessoas.find(p=>Number(p.id)===selecionadoId)||null;
              if(!selecionado&&!selecionadoId){const matches=pessoas.filter(p=>normalizar(p.nome)===normalizar(resp.value));if(matches.length===1){selecionado=matches[0];selecionadoId=Number(selecionado.id);}}
              if(selecionado)mostrar();
            }
            render();
          }catch(e){if(n===rodada&&!popup.hidden)status.textContent="Não foi possível carregar os colaboradores. "+e.message;}
        }
        trigger.onclick=()=>popup.hidden?abrir():fechar(true);
        trigger.addEventListener("keydown",e=>{if(e.key==="ArrowDown"){e.preventDefault();abrir();}if(e.key==="Escape"&&!popup.hidden){e.preventDefault();e.stopPropagation();fechar(true);}});
        close.onclick=()=>fechar(true);search.addEventListener("input",render);
        popup.addEventListener("keydown",e=>{
          if(e.key==="Escape"){e.preventDefault();e.stopPropagation();fechar(true);return;}
          if(e.key==="Enter"&&e.target===search){e.preventDefault();return;}
          if(!["ArrowDown","ArrowUp"].includes(e.key))return;
          const buttons=[...lista.querySelectorAll("button")];if(!buttons.length)return;
          e.preventDefault();const i=buttons.indexOf(doc.activeElement);
          if(e.key==="ArrowUp"&&i===0){search.focus();return;}
          buttons[Math.max(0,Math.min(buttons.length-1,i+(e.key==="ArrowDown"?1:-1)))].focus();
        });
        field.addEventListener("pointerenter",()=>clearTimeout(leaveTimer));
        field.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse"&&!popup.hidden){clearTimeout(leaveTimer);leaveTimer=setTimeout(()=>fechar(),180);}});
        field.addEventListener("focusout",e=>{if(e.relatedTarget&&!field.contains(e.relatedTarget))fechar();});
        doc.addEventListener("pointerdown",e=>{if(!popup.hidden&&!field.contains(e.target))fechar();});
        frame.contentWindow.addEventListener("resize",()=>{if(!popup.hidden)posicionar();});
        d.addEventListener("close",()=>fechar(),{once:true});
      }
      const check=secao.querySelector('input[type="checkbox"]');if(check){const target=q("#checked");target.checked=check.checked;target.onchange=()=>{check.checked=target.checked;};mirrors.push(()=>{target.checked=check.checked;});}
      const client=control("Cliente / razão social");
      const lookup=client?.closest(".busca-cliente");
      if(lookup){
        const result=lookup.querySelector(".busca-cliente-resultados"),button=lookup.querySelector("button");
        if(result&&button){const view=doc.createElement("div");view.className="busca-cliente-resultados";view.hidden=true;q("#client").closest(".field").style.position="relative";q("#client").closest(".field").append(view);
          q("#clientSearch").onclick=()=>button.click();
          function reflect(){view.hidden=result.hidden;if(result.hidden)return;view.replaceChildren(...Array.from(result.children,node=>{const copy=doc.importNode(node,true);if(node.tagName==="BUTTON")copy.onclick=()=>{node.click();mirrors.forEach(fn=>fn());};return copy;}));}
          const observer=new MutationObserver(reflect);observer.observe(result,{attributes:true,childList:true,subtree:true,characterData:true});d.addEventListener("close",()=>observer.disconnect(),{once:true});
        }
      }
      const equip=control("Tipo de equipamento"),catalog=equip?.closest(".catalogo-equipamento");
      if(catalog){
        const target=q("#equip"),field=target.closest(".field"),controlBox=target.closest(".control");
        target.removeAttribute("list");
        q("#types")?.remove();
        target.readOnly=true;
        target.placeholder="Selecione um equipamento";
        target.style.cursor="pointer";
        target.setAttribute("role","combobox");
        target.setAttribute("aria-haspopup","dialog");
        target.setAttribute("aria-expanded","false");
        target.setAttribute("aria-controls","equip-picker");
        field.style.position="relative";
        const toggle=doc.createElement("button");
        toggle.type="button";toggle.className="equip-picker-toggle";toggle.textContent="⌄";
        toggle.setAttribute("aria-label","Pesquisar equipamentos");
        toggle.setAttribute("aria-controls","equip-picker");
        toggle.setAttribute("aria-expanded","false");
        controlBox.append(toggle);
        const view=doc.createElement("div");view.className="equip-picker";view.id="equip-picker";view.hidden=true;
        view.setAttribute("role","dialog");view.setAttribute("aria-labelledby","equip-picker-title");
        const heading=doc.createElement("div");heading.className="equip-picker-heading";
        const title=doc.createElement("strong");title.id="equip-picker-title";title.textContent="Selecionar equipamento";
        const close=doc.createElement("button");close.type="button";close.className="equip-picker-close";close.textContent="×";close.setAttribute("aria-label","Fechar seleção");
        heading.append(title,close);
        const search=doc.createElement("input");search.type="search";search.className="equip-picker-search";search.placeholder="Pesquisar por nome ou código…";search.setAttribute("aria-label","Pesquisar equipamentos cadastrados");search.autocomplete="off";
        const status=doc.createElement("div");status.className="equip-picker-status";status.setAttribute("role","status");
        const list=doc.createElement("div");list.className="equip-picker-list";list.setAttribute("aria-label","Equipamentos cadastrados");
        view.append(heading,search,status,list);field.append(view);
        const pickerStyle=doc.createElement("style");pickerStyle.textContent=`
          .equip-picker-toggle{border:0;background:transparent;color:#3976a4;min-width:34px;align-self:stretch;font-size:20px;line-height:1;cursor:pointer;border-radius:0 6px 6px 0}
          .equip-picker-toggle:hover{background:#e9f3fc;color:#075ba4}
          .equip-picker{position:absolute;top:100%;left:0;right:0;z-index:25;display:flex;flex-direction:column;gap:0;background:#fff;border:1px solid #c2d3e1;border-radius:9px;box-shadow:0 12px 28px #13395730;padding:10px 10px 5px;color:#173b59;max-height:330px;min-width:0}
          .equip-picker.above{top:auto;bottom:100%}
          .equip-picker-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 1px 7px;font-size:13px}
          .equip-picker-close{border:0;background:transparent;color:#526d80;font-size:20px;line-height:1;padding:1px 6px;border-radius:4px}
          .equip-picker-close:hover{background:#e9f3fc}
          .equip-picker-search{width:100%;min-width:0;border:1px solid #b8cddd;border-radius:6px;padding:8px 10px;font-size:13px;background:#f8fbfd;color:#102238;flex-shrink:0}
          .equip-picker-search:focus{outline:2px solid #1686d524;border-color:#087fd6}
          .equip-picker-status{padding:8px 3px 6px;color:#667b8e;font-size:11px;flex-shrink:0}
          .equip-picker-list{overflow-y:auto;overscroll-behavior:contain;min-height:0;scrollbar-width:thin;scrollbar-color:#b1c5d6 transparent}
          .equip-picker-list button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;text-align:left;background:white;border:0;border-bottom:1px solid #e5edf3;border-radius:4px;padding:10px 8px;color:#173b59;font-size:13px;min-height:38px}
          .equip-picker-list button:last-child{border-bottom:0}
          .equip-picker-list button strong{font-weight:600;overflow-wrap:anywhere;min-width:0}
          .equip-picker-list button small{font-size:11px;color:#62798c;text-align:right;overflow-wrap:anywhere;max-width:35%;flex-shrink:0}
          .equip-picker-list button:hover,.equip-picker-list button:focus-visible{background:#eaf4fe;color:#075ba4;outline:none;box-shadow:inset 3px 0 #1979c9}
          .equip-picker-list button.selected{background:#edf6ff}
          @media(max-width:700px){.equip-picker{max-height:300px}}
        `;doc.head.append(pickerStyle);
        let rodada=0,timer,leaveTimer;
        const syncEquip=()=>{target.value=equip.value;target.disabled=equip.disabled;toggle.disabled=equip.disabled;};
        syncEquip();mirrors.push(syncEquip);
        function posicionar(){
          const r=field.getBoundingClientRect(),footer=q(".foot")?.getBoundingClientRect();
          const h=frame.contentWindow.innerHeight;
          const bottom=Math.min(h,footer&&footer.top>r.bottom?footer.top:h);
          const below=bottom-r.bottom,above=r.top;
          const up=below<275&&above>below;
          view.classList.toggle("above",up);
          view.style.maxHeight=Math.max(130,Math.min(330,(up?above:below)-5))+"px";
        }
        function fechar(focus=false){
          clearTimeout(timer);clearTimeout(leaveTimer);++rodada;
          view.hidden=true;target.setAttribute("aria-expanded","false");toggle.setAttribute("aria-expanded","false");
          if(focus)target.focus({preventScroll:true});
        }
        async function consultar(termo=""){
          const n=++rodada;
          list.replaceChildren();status.textContent="Consultando produtos acabados…";
          try{
            const rows=await api("/equipamentos/acabados?busca="+encodeURIComponent(termo));
            if(n!==rodada||view.hidden||!frame.isConnected)return;
            status.textContent=rows.length?rows.length+(rows.length===1?" equipamento":" equipamentos")+(rows.length>=100?" · refine a pesquisa":""):"Nenhum equipamento encontrado.";
            for(const p of rows){
              const b=doc.createElement("button");b.type="button";
              const nome=doc.createElement("strong");nome.textContent=p.nome;
              const codigo=doc.createElement("small");codigo.textContent=p.codigo||"";
              b.classList.toggle("selected",p.nome===equip.value);
              b.append(nome,codigo);
              b.onclick=()=>{
                equip.dispatchEvent(new CustomEvent("oficina:selecionar-produto",{detail:p}));
                syncEquip();fechar(true);
              };
              list.append(b);
            }
            list.scrollTop=0;
          }catch(e){if(n===rodada&&!view.hidden)status.textContent="Não foi possível consultar os equipamentos. "+e.message;}
        }
        function abrir(){
          if(target.disabled||!view.hidden)return;
          search.value="";view.hidden=false;posicionar();
          target.setAttribute("aria-expanded","true");toggle.setAttribute("aria-expanded","true");
          consultar();search.focus({preventScroll:true});
        }
        target.addEventListener("click",abrir);
        toggle.onclick=()=>view.hidden?abrir():fechar(true);
        close.onclick=()=>fechar(true);
        target.addEventListener("keydown",e=>{
          if(["Enter"," ","ArrowDown"].includes(e.key)){e.preventDefault();abrir();if(!view.hidden)search.focus({preventScroll:true});}
          if(e.key==="Escape"&&!view.hidden){e.preventDefault();e.stopPropagation();fechar(true);}
        });
        search.addEventListener("input",()=>{
          clearTimeout(timer);++rodada;list.replaceChildren();status.textContent="Pesquisando…";
          timer=setTimeout(()=>{if(!view.hidden)consultar(search.value.trim());},220);
        });
        view.addEventListener("keydown",e=>{
          if(e.key==="Escape"){e.preventDefault();e.stopPropagation();fechar(true);return;}
          if(e.key==="Enter"&&e.target===search){e.preventDefault();clearTimeout(timer);consultar(search.value.trim());return;}
          if(!["ArrowDown","ArrowUp"].includes(e.key))return;
          const buttons=[...list.querySelectorAll("button")];
          if(!buttons.length)return;
          e.preventDefault();
          const i=buttons.indexOf(doc.activeElement);
          if(e.key==="ArrowUp"&&i===0){search.focus();return;}
          buttons[Math.max(0,Math.min(buttons.length-1,i+(e.key==="ArrowDown"?1:-1)))].focus();
        });
        field.addEventListener("pointerenter",()=>clearTimeout(leaveTimer));
        field.addEventListener("pointerleave",e=>{
          if(e.pointerType==="mouse"&&!view.hidden){
            clearTimeout(leaveTimer);leaveTimer=setTimeout(()=>fechar(),180);
          }
        });
        field.addEventListener("focusout",e=>{if(e.relatedTarget&&!field.contains(e.relatedTarget))fechar();});
        doc.addEventListener("pointerdown",e=>{if(!field.contains(e.target)&&!view.hidden)fechar();});
        frame.contentWindow.addEventListener("resize",()=>{if(!view.hidden)posicionar();});
        d.addEventListener("close",()=>fechar(),{once:true});
      }else bind(q("#equip"),equip);
      const pane=campos.closest("details");const buttons=Array.from(pane.children).filter(x=>x.tagName==="BUTTON");
      const save=buttons.find(x=>x.textContent.trim()==="Salvar alterações"),confirm=buttons.find(x=>x.textContent.trim()==="Confirmar recebimento");
      q("#save").hidden=!save;q("#confirm").hidden=!confirm;
      q("#save").onclick=()=>{save?.click();};
      q("#confirm").onclick=()=>{if(!q("#form").reportValidity())return;if(!q("#equip").value.trim()){q("#equip").focus();return notify("Selecione o tipo de equipamento.");}if(!q("#checked").checked)return notify("Confira os dados do cliente.");confirm?.click();};
      const timer=setInterval(()=>{if(!d.open||!frame.isConnected){clearInterval(timer);return;}mirrors.forEach(fn=>fn());const error=document.querySelector("#aviso")?.textContent;if(error&&error!==sourceForm.dataset.erro){sourceForm.dataset.erro=error;notify(error);}},300);
      d.addEventListener("close",()=>clearInterval(timer),{once:true});
    }
    if(gal){
      const buttons=[...gal.querySelectorAll(".acoes button")],camera=buttons[0],gallery=buttons[1];
      q("#gallery").onclick=()=>gallery?.click();q("#gallery").hidden=!gallery;
      const box=gal.querySelector(".fotos");
       const refresh=()=>{const images=slotsETR(o.fotos),n=images.filter(Boolean).length;for(let i=0;i<4;i++){const slot=q("#slot"+i),img=slot.querySelector("img"),f=images[i];if(f){img.src=raiz+"/ordens/"+o.id+"/fotos/"+f.id;img.hidden=false;slot.classList.add("filled");slot.querySelector("small").textContent=f.legenda===VISTAS_ETR[i]?"Registrada":"Foto anterior • vista não verificada";}else{img.hidden=true;slot.classList.remove("filled");slot.querySelector("small").textContent="Aguardando foto";}slot.style.borderColor=f?"#36935e":"#c74141";slot.style.background=f?"#effaf2":"#fff0f0";const remover=slot.querySelector(".remove");remover.hidden=!(f&&g.receber);remover.setAttribute("aria-label","Excluir "+VISTAS_ETR[i]);remover.onclick=e=>{e.stopPropagation();if(f)box.querySelector('[data-foto="'+Number(f.id)+'"] img')?.click();};slot.onclick=()=>{if(f){box.querySelector('[data-foto="'+Number(f.id)+'"] img')?.click();}else gal.escolherVistaETR?.(i,true);};slot.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();slot.click();}};}q("#count").textContent=n+" de 4 fotos";q("#count").style.background=n===4?"#d9f1dd":"#fbd9d9";q("#count").style.color=n===4?"#18752c":"#b50000";};
      refresh();const observer=new MutationObserver(refresh);observer.observe(box,{childList:true,subtree:true});d.addEventListener("close",()=>observer.disconnect(),{once:true});
      // Keep upload progress and retry actions visible; photo cards use the original V4 appearance.
      const fila=box.previousElementSibling;if(fila){const status=doc.createElement("div");status.className="official-gallery";q(".photos").after(status);const reflect=()=>{status.replaceChildren(...Array.from(fila.children,n=>{const v=doc.importNode(n,true);const orig=n.querySelectorAll("button"),copy=v.querySelectorAll("button");copy.forEach((b,i)=>b.onclick=()=>orig[i].click());if(n.tagName==="BUTTON")v.onclick=()=>n.click();return v;}));};const progressObserver=new MutationObserver(reflect);progressObserver.observe(fila,{childList:true,subtree:true,characterData:true,attributes:true});d.addEventListener("close",()=>progressObserver.disconnect(),{once:true});reflect();}
    }
    if(gal?.querySelector(".fotos-complementares")){
      const original=gal.querySelector(".fotos-complementares"),panel=doc.createElement("div");panel.className="official-complementares";
      q(".photos").parentElement.append(panel);
      const reflect=()=>{const clone=doc.importNode(original,true);const orig=[...original.querySelectorAll("button,img")],copies=[...clone.querySelectorAll("button,img")];copies.forEach((b,i)=>{if(b.tagName==="BUTTON")b.type="button";b.onclick=e=>{e.preventDefault();orig[i]?.click();};if(b.tagName==="IMG")b.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();orig[i]?.click();}};});panel.replaceChildren(clone);};
      const observer=new MutationObserver(reflect);observer.observe(original,{childList:true,subtree:true,attributes:true,characterData:true});d.addEventListener("close",()=>observer.disconnect(),{once:true});reflect();
      style.textContent+=".official-complementares{margin-top:12px}.fotos-complementares{border:1px solid #c9d9e5;border-radius:9px;background:white;padding:10px}.fotos-complementares h3{margin:0;color:#174b6c;font-size:13px}.fotos-complementares p,.fotos-complementares small{display:block;color:#657b8c;font-size:11px;margin:5px 0}.fotos-complementares-acoes{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.fotos-complementares-acoes button{border:1px solid #9fc1d8;border-radius:7px;background:#f3f9fd;color:#125c8e;padding:9px;font-size:12px}.fotos-complementares-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:8px}.fotos-complementares-grid figure{margin:0;min-width:0}.fotos-complementares-grid img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:6px;cursor:pointer}.fotos-complementares-grid figcaption{font-size:10px;color:#536c80;overflow-wrap:anywhere}";
    }
    if(videoSource){
      const videoPanel=doc.createElement("div");videoPanel.className="official-videos";
      const photos=q(".photos");(photos?.parentElement||q("#main")).append(videoPanel);
      const reflectVideos=()=>{
        const clone=doc.importNode(videoSource,true);
        const origButtons=[...videoSource.querySelectorAll("button")], copyButtons=[...clone.querySelectorAll("button")];
        copyButtons.forEach((b,i)=>{b.type="button";b.onclick=e=>{e.preventDefault();origButtons[i]?.click();};});
        clone.querySelectorAll("a").forEach(a=>{a.target="_blank";a.rel="noopener";});
        videoPanel.replaceChildren(clone);
      };
      const videoObserver=new MutationObserver(reflectVideos);
      videoObserver.observe(videoSource,{childList:true,subtree:true,characterData:true,attributes:true});
      d.addEventListener("close",()=>videoObserver.disconnect(),{once:true});
      reflectVideos();
    }
    const steps=["recebimento","orcamento","execucao","destino","financeiro","entrega"];doc.querySelectorAll(".step").forEach((b,i)=>{b.onclick=()=>{if(i===0){q("#main").scrollIntoView();return;}d.close();if(ordem&&String(ordem.id)===String(o.id))mudar(steps[i]);};});
  }catch(e){frame.remove();loading.textContent=e.message;loading.append(btn("Fechar",()=>d.close()));}
}

function abrirRelatorioCliente(o) {
  if (!o) throw Error("Selecione uma OS.");
  let d = document.getElementById("relatorio-cliente-modal");
  if (!d) {
    d = el("dialog");
    d.id = "relatorio-cliente-modal";
    d.setAttribute("aria-labelledby", "relatorio-cliente-titulo");
    const estilo = el("style");
    estilo.textContent = `
      #relatorio-cliente-modal {box-sizing:border-box;width:min(900px,85vw);max-width:calc(100vw - 24px);max-height:90dvh;padding:0;border:1px solid #b9cbd9;border-radius:12px;background:#f5f9fc;color:#173b59;overflow:auto;margin:auto;box-shadow:0 18px 70px #071d3b55}
      #relatorio-cliente-modal::backdrop {background:rgba(9,29,45,.60)}
      #relatorio-cliente-modal .relatorio-header {position:sticky;top:0;z-index:1;background:#123c5a;color:white;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px}
      #relatorio-cliente-modal .relatorio-header h2 {margin:0;color:white;font-size:1.15rem}
      #relatorio-cliente-modal .relatorio-header button {background:white;color:#123c5a;font-size:1.25rem;min-width:36px}
      #relatorio-cliente-modal .relatorio-conteudo {padding:16px 20px}
      #relatorio-cliente-modal details {background:white;border:1px solid #d4e0e9;border-radius:8px;padding:14px}
      #relatorio-cliente-modal details > summary {font-weight:600;margin-bottom:12px}
      #relatorio-cliente-modal label {display:block;margin:8px 0}
      #relatorio-cliente-modal label input:not([type=checkbox]),#relatorio-cliente-modal textarea {display:block;width:100%;box-sizing:border-box;margin-top:5px}
      #relatorio-cliente-modal textarea {min-height:70px}
      #relatorio-cliente-modal details > button,#relatorio-cliente-modal details > a {margin:5px 5px 5px 0;display:inline-block;white-space:normal}
      #relatorio-cliente-modal .erro {color:#a32626}
      @media(max-width:600px){#relatorio-cliente-modal{width:calc(100vw - 16px);max-width:none}#relatorio-cliente-modal .relatorio-conteudo{padding:10px}}
    `;
    document.head.append(estilo);
    document.body.append(d);
  }
  const cab = el("div", null, "relatorio-header");
  const titulo = el("h2", "Relatório ao Cliente");
  titulo.id = "relatorio-cliente-titulo";
  const fecharRelatorio = btn("×", () => d.close());
  fecharRelatorio.setAttribute("aria-label", "Fechar relatório ao cliente");
  cab.append(titulo, fecharRelatorio);
  const conteudo = el("div", null, "relatorio-conteudo");
  conteudo.append(el("p", siglaOS(o.id) + " · " + tituloEtapa(o.fase)), el("p", "", "erro"));
  if (g.publicar) {
    publicacao(conteudo, o);
    const detalhes = conteudo.querySelector("details");
    if (detalhes) detalhes.open = true;
  } else {
    conteudo.append(el("p", "A publicação de relatórios exige permissão para compartilhar o acompanhamento."));
  }
  d.replaceChildren(cab, conteudo);
  if (!d.open) d.showModal();
}
function mudar(aba, etapa) {
  if (aba === "relatorio") return abrirRelatorioCliente(ordem);
  inspecionada = etapa;
  guia = aba;
  rota(ordem.id);
  return exibir();
}
const linha = (p, n, v) => p.append(el("p", n + ": " + (v || "—")));
function mostrarPrevisao(esquerda,o){
    if(o.dados.previsaoOS){
      const plan=o.dados.previsaoOS, prev=card(esquerda,"Planejamento antecipado");
      linha(prev,"Serviço previsto",plan.nome||"A definir");
      linha(prev,"Equipamento",plan.equipamento);
      linha(prev,"Tempo previsto",plan.minutos!=null?plan.minutos+" min":"A definir");
      linha(prev,"Ferramentas e máquinas",plan.ferramentas);
      linha(prev,"Observações",plan.observacoes);
      if(plan.materiais?.length)tabela(prev,["Material","Quantidade"],plan.materiais.map(m=>[m.nome,m.quantidade+" "+m.unidade]));
      if(plan.atividades?.length)tabela(prev,["Atividade","Função","Pessoas","Min."],plan.atividades.map(a=>[a.atividade,a.funcao,a.pessoas,a.minutos]));
    }
}
function card(p, t) {
  const c = el("div", null, "subcard");
  c.append(el("h3", t));
  p.append(c);
  return c;
}
function totalFinanceiro(o) {
  const soma = (k) =>
    o.receber.reduce(
      (a, t) => a + (String(t.situacao).startsWith("cancelado") ? 0 : Number(t[k] || 0)),
      0,
    );
  return { faturado: soma("total"), recebido: soma("pago"), saldo: soma("saldo") };
}
function resumo(p, o) {
  const grade = el("div", null, "overview"),
    esq = el("div"),
    dir = el("div");
  grade.append(esq, dir);
  p.append(grade);
  const info = card(esq, "Informações da OS");
  for (const [n, v] of [
    ["Protocolo", siglaOS(o.id)],
    ["Número de série", o.dados.numeroSerie || String(o.maquina || "")],
    ["Cliente", o.dados.cliente],
    ["Tipo de equipamento", o.dados.tipo],
    ["Marca e modelo", o.dados.modelo],
    ["Responsável", o.responsavel],
  ])
    linha(info, n, v);
  const situ = el("p", "Situação: ");
  situ.append(etiqueta(faseDoCartao(o)));
  info.append(situ);
  if (o.dados.prazo)
    linha(info, "Previsão para coleta", o.dados.prazo.split("-").reverse().join("/"));
  if (o.chamado)
    info.append(
      link(
        "Chamado " + (o.dados.chamadoProtocolo || o.chamado),
        "/colaborador/assistencia-tecnica?chamado=" + o.chamado,
      ),
    );
  if (o.pedido) linha(info, "Pedido que originou a OS", o.dados.pedidoNumero || o.pedido);
  if (o.origem_id) info.append(btn("OS anterior " + o.dados.numeroOrigem, () => verOriginal(o)));
  const f = card(esq, "Resumo financeiro");
  if (g["contas-receber"]) {
    const t = totalFinanceiro(o);
    for (const [l, k] of [
      ["Faturado", "faturado"],
      ["Recebido", "recebido"],
      ["A receber", "saldo"],
    ])
      linha(f, l, moeda(t[k]));
  } else f.append(el("p", "Consulta financeira restrita ao setor autorizado."));
  const fotos = card(dir, "Galeria de fotos");
  galeria(fotos, o, g.receber || g.executar, { compacta: true });
  fotos.append(btn("Gerenciar fotografias", () => mudar("recebimento")));
  const itens = card(dir, "Serviços e materiais"),
    rows = [];
  const v = o.orcamentos[0];
  if (v) rows.push([v.nome, "Serviço", 1, moeda(v.preco), moeda(v.preco)]);
  const custos = o.materiais
    .filter((m) => ["Consumo", "Entrega", "Devolução"].includes(m.tipo))
    .map((m) => {
      const qtd = (m.qtd / 10000) * (m.tipo === "Devolução" ? -1 : 1),
        total = Math.round(qtd * m.custo);
      rows.push([
        m.finalidade || "#" + m.estoque,
        m.tipo,
        qtd.toLocaleString("pt-BR") + " " + m.unidade,
        moeda(m.custo),
        moeda(total),
      ]);
      return total;
    });
  tabela(itens, ["Descrição", "Tipo", "Quant.", "Unit. (R$)", "Total (R$)"], rows);
  if (!rows.length) itens.append(el("p", "Nenhum serviço ou material registrado."));
  const tot = el("div", null, "total");
  if (g.orcamento || g.estoque)
    tot.append(btn("＋ Adicionar item", () => mudar(g.orcamento ? "orcamento" : "materiais")));
  // Orçamento é o preço comercial, que pode já incluir os materiais.
  tot.append(el("b", "Orçamento: " + moeda(v?.preco || 0)));
  itens.append(tot);
  linha(f, "Custo consumido", moeda(custos.reduce((a, x) => a + x, 0)));
}
async function verOriginal(o) {
  const d = await api("/historico/" + o.origem_id),
    m = modal("OS anterior " + d.numero);
  m.append(el("p", [d.equipamento, d.serie, d.cliente].filter(Boolean).join(" · ")));
  if (d.cancelada_em) m.append(el("p", "Cancelada no portal · " + (d.cancelamento_motivo || "")));
  for (const a of d.anexos)
    m.append(link(a.nome, raiz + "/historico/" + o.origem_id + "/anexos/" + a.id), el("br"));
}
function transicao(o) {
  if (o.fase === "Rascunho") return abrirRecebimentoCompleto(o);
  if (o.fase === "Concluída") return retirar(o, atualizar);
  const m = modal("Registrar andamento"),
    i = fases.indexOf(o.fase),
    f = sel(
      m,
      "Etapa",
      [o.fase, ...fases.slice(i + 1, i + 2)].map((v) => [v, etapaVisivel(v)]),
      fases[i + 1] || o.fase,
    ),
    esp = sel(
      m,
      "Espera",
      [["", "Em andamento"], "Aguardando peça", "Aguardando aprovação"],
      o.espera,
    );
  const campos = el("div");
  m.append(campos);
  const opcoes = [["","Selecione"], "Aprovado", "Reprovado"];
  const resultado = sel(campos, "Resultado do teste", opcoes, o.dados.resultado),
    condicao = sel(campos, "Condição final", opcoes, o.dados.condicao);
  const alternar = () => {
    campos.hidden = f.value !== "Concluída";
  };
  f.onchange = alternar;
  alternar();
  m.append(
    btn(
      "Registrar andamento",
      async () => {
        if (f.value === "Concluída" && (!resultado.value || !condicao.value)) throw Error("Selecione o resultado do teste e a condição final.");
        await acao(o.id, "etapa", {
          fase: f.value,
          espera: esp.value,
          resultado: resultado.value,
          condicao: condicao.value,
        });
        fecha();
        await atualizar(o.id);
      },
      true,
    ),
  );
}
function baixarImpressao(id) {
  const arquivo = link("Baixar PDF", raiz + "/ordens/" + id + "/impressao?baixar=1");
  arquivo.download = "";
  arquivo.click();
}
async function exibir() {
  const o = ordem;
  if (!o) return;
  if (recebimentoExclusivo && g.receber && o.fase === "Rascunho") {
    document.body.classList.add("os-rapida-mobile");
    const corpo = el("div");
    corpo.id = "body";
    $("detail").replaceChildren(corpo);
    await recebimento(corpo, o, g, async () => {
      recebimentoExclusivo = false;
      document.body.classList.remove("os-rapida-mobile");
      await Promise.all([selecionar(o.id, "recebimento", true), listar(false)]);
      aviso(siglaOS(o.id) + " · Recebimento confirmado.");
    }, true);
    return;
  }
  document.body.classList.remove("os-rapida-mobile");
  const titulo = $("title"),
    botoes = el("span", null, "barbuttons"),
    leg = el("span", siglaOS(o.id) + " ");
  botoes.setAttribute("role", "group");
  botoes.setAttribute("aria-label", "Ações da ordem");
  leg.append(etiqueta(o.fase));
  if (canais[o.dados.canal]) leg.append(el("span", canais[o.dados.canal], "tag"));
  if (["Concluída", "Entregue"].includes(o.fase)) {
    const sf = o.situacaoFiscal || {};
    const pct = Number(sf.percentual);
    const pend = Number(sf.pendenciasTotal);
    const temResumoNovo = Number.isFinite(pct) && Number.isFinite(pend);
    const textoFiscal = temResumoNovo
      ? "Faturamento " +
        pct +
        "% · " +
        (pend ? pend + " pendência" + (pend === 1 ? "" : "s") : "sem pendências")
      : resumoFiscal(o);
    const tagFiscal = el("span", textoFiscal, "tag");
    tagFiscal.classList.add(temResumoNovo && pend > 0 ? "fiscal-alerta" : "concluida");
    leg.append(tagFiscal);
  }
  titulo.replaceChildren(leg, botoes);
  if (g.receber) botoes.append(btn("Editar", () => abrirRecebimentoCompleto(o)));
  botoes.append(botao("Relatório ao Cliente", () => mudar("relatorio"), "client-report" + (guia==="relatorio"?" report-active":"")), botao("Histórico da máquina", () => mudar("historico"), "machine-history" + (guia==="historico"?" history-active":"")));
  botoes.append(btn("Imprimir", () => baixarImpressao(o.id)));
  if (g.receber)
    botoes.append(
      btn("Duplicar", () => {
        const m = modal("Duplicar ordem de serviço");
        m.append(
          el("p", "Abrir um novo recebimento para esta máquina com a identificação atual?"),
          btn("Criar rascunho", () => criar({ duplicar: o.id }), true),
        );
      }),
    );
  if (g.excluir) botoes.append(botao("Excluir", () => confirmarExclusao(o), "excluir-os"));
  botoes.append(btn("Fechar", fechar));
  const det = $("detail"),
    ident = el("div", null, "identity"),
    meta = el("section", null, "meta"),
    equipamento = el("section", null, "tipo-equipamento"),
    wrap = el("div");
  equipamento.append(el("small", "Tipo de equipamento"), el("h2", o.dados.tipo || "Não informado"));
  meta.append(equipamento);
  wrap.append(meta);
  ident.append(wrap);
  for (const [n, v] of [
    ["Cliente", o.dados.cliente],
    ["CPF / CNPJ", o.dados.cnpj],
    ["Marca e modelo", o.dados.modelo],
    ["Número de série", o.dados.numeroSerie || String(o.maquina || "")],
    ["Prioridade", o.dados.prioridade || "Normal"],
  ]) {
    const s = el("span");
    s.append(el("small", n), el("b", v || "—"));
    meta.append(s);
  }
  const atual = fases.indexOf(o.fase),
    podeAvancar = o.fase === "Rascunho" ? g.receber : g.executar;
  const grupos = [
    ["Abertura", "recebimento", "clipboard"],
    ["Orçamento", "orcamento", "calculator"],
    ["Produção", "execucao", "gear"],
    ["Destino", "destino", "pin"],
    ["Faturamento", "financeiro", "receipt"],
    ["Aguardando Coleta", "coleta", "box"],
    ["Entrega", "entrega", "truck"],
  ];
  const grupoFase = f => ["Rascunho","Recebida"].includes(f)?0:["Em diagnóstico","Em orçamento"].includes(f)?1:f==="Concluída"?(o.dados.destino?5:3):f==="Entregue"?6:2;
  const grupoAtual = grupoFase(o.fase);
  const fiscalPct = Number.isFinite(Number(o.situacaoFiscal?.percentual))
    ? Math.max(0, Math.min(100, Number(o.situacaoFiscal.percentual)))
    : 0;
  const fiscalPendencias = Number.isFinite(Number(o.situacaoFiscal?.pendenciasTotal))
    ? Math.max(0, Number(o.situacaoFiscal.pendenciasTotal))
    : 4;
  const fiscalOk = fiscalPct >= 100 && fiscalPendencias === 0;
  const fiscalParcial = fiscalPct > 0 && !fiscalOk;
  const svgPaths = {"wrench":"M14 6a5 5 0 0 0-6 6L2 18a2 2 0 0 0 4 4l6-6a5 5 0 0 0 6-6l-4 4-4-4z","clipboard":"M8 4H5v18h14V4h-3M8 2h8v5H8zM8 12h8M8 16h8","calculator":"M5 2h14v20H5zM8 5h8v4H8zM8 13h1m3 0h1m3 0h1M8 17h1m3 0h1m3 0h1","gear":"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 2h4l1 3 3 1 3-1 2 4-2 2v2l2 2-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-2L1 9l2-4 3 1 3-1z","pin":"M12 21C10.4 19.3 4 13.5 4 9.5C4 5.1 7.6 2 12 2C16.4 2 20 5.1 20 9.5C20 13.5 13.6 19.3 12 21Z M15 9.5A3 3 0 1 1 9 9.5A3 3 0 1 1 15 9.5Z","receipt":"M5 2h10l4 4v16H5zM15 2v5h4M9 11h6M9 15h6M9 18h4","box":"M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M12 12v10M7 4l10 5","truck":"M1 4h14v14H1zM15 9h5l3 4v5h-8M5 18a2 2 0 1 0 4 0m8 0a2 2 0 1 0 4 0","check":"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM7 12l3 3 7-7","clock":"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 5v7l4 2","flask":"M9 2h6M10 2v8L3 21h18l-7-11V2M7 15h10","plus":"M12 4v16M4 12h16","history":"M3 12a9 9 0 1 1 3 7M3 4v8h8M12 7v6l4 2","trash":"M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7M14 10v7","chart":"M3 20h18M5 17V9h3v8M11 17V4h3v13M17 17v-6h3v6","image":"M4 5h16v14H4zM7 15l3-3 2 2 3-4 3 5M8 9h.01","list":"M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"};
  function desenho(nome) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    const p = document.createElementNS(svg.namespaceURI,"path");
    p.setAttribute("d",svgPaths[nome] || svgPaths.clipboard);
    svg.append(p);
    return svg;
  }
  const estadoGrupo = i => i===4?(fiscalOk?"done":fiscalParcial?"fiscal-parcial":"fiscal-pendente"):(i===3&&o.dados.destino||i<grupoAtual||o.fase==="Entregue")?"done":i===grupoAtual?"active":"";
  const etapas = el("div",null,"v8-timeline"), rodape = el("div",null,"v8-minis");
  grupos.forEach(([nome,aba,icone],i)=>{
    const estado=estadoGrupo(i), ativo=guia===aba||(i===2&&guia==="materiais");
    const b=botao("",()=>mudar(aba), "v8-step "+estado+(ativo?" viewing":""));
    const circulo=el("span",null,"v8-circle");circulo.append(desenho(icone));
    b.append(circulo,el("span",nome));
    if(i===4) {
      b.append(
        el(
          "small",
          fiscalOk
            ? "100% · concluído"
            : fiscalPct +
                "% · " +
                fiscalPendencias +
                " pendência" +
                (fiscalPendencias === 1 ? "" : "s"),
          "v8-fiscal-meta",
        ),
      );
    }
    if(estado==="active")b.append(el("small","Em andamento","v8-sub"));
    b.setAttribute("aria-pressed",String(ativo));
    if(estado==="active")b.setAttribute("aria-current","step");
    etapas.append(b);
    const mini=botao("",()=>mudar(aba),"v8-mini "+estado+(ativo?" viewing":""));
    mini.append(desenho(estado==="done"?"check":icone),el("span",i===5?"Coleta":nome));
    if(i===4 && fiscalPendencias>0) mini.append(el("b",String(fiscalPendencias),"v8-fiscal-badge"));
    mini.setAttribute("aria-label",i===4 ? nome+" · "+fiscalPct+"% · "+fiscalPendencias+" pendências" : nome);rodape.append(mini);
  });
  const abas = el("div",null,"tabs");
  for(const [k,n] of Object.entries(guias)){
    if(!["recebimento","orcamento","execucao","destino","financeiro"].includes(k))continue;
    const ativo=guia===k||(k==="execucao"&&guia==="materiais");
    const b=botao(n,()=>mudar(k),ativo?"active":"");b.setAttribute("aria-pressed",String(ativo));abas.append(b);
  }
  const corpo = el("div");
  corpo.id = "body";
  if (guia === "financeiro") corpo.classList.add("v8-faturamento-fit");
  if (guia === "destino") corpo.classList.add("v8-destino-fit");
  if (guia === "execucao") corpo.classList.add("v8-producao-fit");
  if (guia === "recebimento") corpo.classList.add("v8-recebimento-fit");
  const acoes = el("div", null, "actions");
  const footer = el("div",null,"v8-footer");
  footer.append(rodape,acoes);
  det.replaceChildren(etapas, abas, corpo, footer);
  if (guia==="destino") coleta(corpo,o,g,atualizar,{visualizarAntes:true});
  if (guia==="coleta") { const box=card(corpo,"Aguardando Coleta"); linha(box,"Previsão para coleta",o.dados.prazo); linha(box,"Situação",etapaVisivel(faseDoCartao(o))); if(o.fase==="Concluída"&&g.executar)box.append(botao("Registrar retirada",()=>retirar(o,atualizar),"green")); }
  if(guia==="entrega"){const box=card(corpo,"Entrega / registro de retirada");comprovantes(box,o);if(o.fase==="Concluída"&&g.executar)box.append(botao("Confirmar entrega",()=>retirar(o,atualizar),"green"));else linha(box,"Situação",etapaVisivel(faseDoCartao(o)));}
  if (inspecionada) {
    const painel = card(corpo, tituloEtapa(inspecionada));
    if (g.executar && inspecionada !== "Rascunho")
      painel.append(
        btn("Voltar para " + tituloEtapa(inspecionada), () =>
          confirmarRetorno(o, inspecionada, tituloEtapa(inspecionada), atualizar),
        ),
      );
  }
  if (guia === "recebimento") {
    if (!document.querySelector("link[data-recebimento-resumo]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = new URL("recebimento-resumo.css?v=faixas-celulas-dados-20261215", import.meta.url).href;
      css.dataset.recebimentoResumo = "1";
      document.head.append(css);
    }

    const svgRecebimento = (nome) => {
      const paths = {
        os:"M5 3h14v18H5zM9 3v4h6V3M8 11h8M8 15h8",
        gear:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 12H2M22 12h-2M12 4V2M12 22v-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4",
        rede:"M4 18h16M6 18v-7h4v7M14 18V8h4v10M8 8h.01M16 5h.01",
        pin:"M12 21c-1.5-1.7-6-5.9-6-10a6 6 0 1 1 12 0c0 4.1-4.5 8.3-6 10M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
        barcode:"M4 5v14M7 5v14M10 5v14M14 5v14M17 5v14M20 5v14",
        tag:"M4 4h7l9 9-7 7-9-9zM8 8h.01",
        file:"M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8",
        calendar:"M5 5h14v15H5zM8 3v4M16 3v4M5 9h14",
        person:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M5 21a7 7 0 0 1 14 0",
        camera:"M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
        open:"M14 4h6v6M20 4l-9 9M18 13v7H4V6h7",
        check:"M20 6 9 17l-5-5"
      };
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");
      svg.setAttribute("aria-hidden","true");
      const p=document.createElementNS(svg.namespaceURI,"path");
      p.setAttribute("d",paths[nome]||paths.os);
      svg.append(p);
      return svg;
    };

    const painel = el("section", null, "rx-rec-card");
    const cab = el("div", null, "rx-rec-head");
    const cabIcon=el("span",null,"rx-rec-head-icon");cabIcon.append(svgRecebimento("os"));
    const cabText=el("div",null,"rx-rec-head-text");
    cabText.append(el("strong","Abertura / Recebimento"),el("span","Registro de entrada do equipamento na oficina"));
    const etapa=el("div",null,"rx-rec-step");
    etapa.append(el("strong","Etapa 1 de 7"));
    const dots=el("span",null,"rx-rec-dots");
    for(let n=0;n<7;n++) dots.append(el("i",null,n===0?"active":""));
    etapa.append(dots);
    cab.append(cabIcon,cabText,etapa);
    painel.append(cab);

    const grid=el("div",null,"rx-rec-grid");
    const dadosBox=el("section",null,"rx-rec-data");
    const dadosTitle=el("div",null,"rx-rec-section-title");
    const gear=el("span");gear.append(svgRecebimento("gear"));
    dadosTitle.append(gear,el("strong","Dados da Ordem de Serviço"));
    dadosBox.append(dadosTitle);

    const formatarData=(v)=>{
      if(!v) return "—";
      const d=new Date(v);
      return Number.isFinite(d.getTime())
        ? d.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})
        : String(v);
    };
    const unidadeOrigem=[o.sigla,o.dados.unidade].filter(Boolean).join(" – ")||"—";
    const clienteRede=canais[o.dados.canal]||o.dados.cliente||"—";
    const linhasDados=[
      ["os","OS",siglaOS(o.id)],
      ["gear","Tipo de equipamento",o.dados.tipo||o.dados.modelo||"—"],
      ["rede","Cliente / Rede",clienteRede],
      ["pin","Unidade (Origem)",unidadeOrigem],
      ["barcode","Número de série",o.dados.numeroSerie||String(o.maquina||"")||"—"],
      ["calendar","Data de recebimento",o.dados.aberturaLimpa&&!o.entrada?"—":formatarData(o.recebidoEm||o.criado_em)],
      ["person","Responsável",o.responsavel||"—"],
    ];
    for(const [icone,label,valor] of linhasDados){
      const row=el("div",null,"rx-rec-row");
      const ic=el("span",null,"rx-rec-row-icon");ic.append(svgRecebimento(icone));
      row.append(ic,el("strong",label),el("span",valor));
      dadosBox.append(row);
    }

    const evidBox=el("section",null,"rx-rec-evidence");
    const status=el("div",null,o.entrada?"rx-rec-status done":"rx-rec-status pending");
    const statusIcon=el("span",null,"rx-rec-status-icon");statusIcon.append(svgRecebimento(o.entrada?"check":"os"));
    const statusText=el("div");
    statusText.append(
      el("strong",o.entrada?"Recebimento concluído":"Recebimento pendente"),
      el("span",o.entrada?"Equipamento recebido e registrado no sistema.":"Finalize os dados e evidências para confirmar o recebimento.")
    );
    status.append(statusIcon,statusText);
    evidBox.append(status);

    const evidenceHead=el("div",null,"rx-rec-evidence-head");
    const eicon=el("span",null,"rx-rec-evidence-icon");eicon.append(svgRecebimento("camera"));
    const etext=el("div");
    etext.append(el("strong","Evidência Técnica de Recebimento (ETR)"));
    const fotosRecebimento=slotsETR(o.fotos);
    const nFotos=fotosRecebimento.filter(Boolean).length;
    const counter=el("span",nFotos+" de 4 fotos","rx-rec-counter");counter.style.color=nFotos===4?"#18752c":"#b50000";
    counter.prepend(svgRecebimento("camera"));
    evidenceHead.append(eicon,etext,counter);
    evidBox.append(evidenceHead);

    const fotos=el("div",null,"rx-rec-photos");
    for(let n=0;n<4;n++){
      const foto=fotosRecebimento[n];
      if(foto){
        const fig=el("figure",null,"rx-rec-photo");
        const img=el("img");
        img.src=raiz+"/ordens/"+o.id+"/fotos/"+foto.id;
        img.alt=foto.legenda||"ETR — Foto "+(n+1);
        img.loading="lazy";
        img.tabIndex=0;
        const cap=el("figcaption",VISTAS_ETR[n]+(foto.legenda===VISTAS_ETR[n]?"":" · foto anterior"));
        fig.append(img,cap);
        const abrirFoto=()=>{
          const m=modal("Foto da OS RX-"+o.id);
          fotoAmpliavel(m,img.src,img.alt);
          if(g.receber)botaoExclusao(m,"Excluir foto",async()=>{await excluirFotoOS(o,foto);fecha();await atualizar(o.id);aviso("Foto excluída. Registre uma nova imagem nesta vista.");});
        };
        img.onclick=abrirFoto;
        img.onkeydown=e=>{if(e.key==="Enter")abrirFoto();};
        fotos.append(fig);
      } else {
        const add=btn(VISTAS_ETR[n]+" · Aguardando foto",()=>abrirRecebimentoCompleto(o));
        add.classList.add("rx-rec-add-photo");add.style.cssText="border-color:#d25757;color:#b50000;background:#fff0f0";add.disabled=!g.receber;
        const ic=el("span");ic.append(svgRecebimento("camera"));
        add.prepend(ic);
        fotos.append(add);
      }
    }
    fotos.style.gridTemplateColumns="repeat(2,minmax(0,1fr))";evidBox.append(fotos);

    const note=el("div",null,"rx-rec-note");
    const ni=el("span",null,"rx-rec-note-icon");ni.textContent="i";
    const nt=el("div");
    nt.append(el("strong","ETR — Evidência Técnica de Recebimento"),el("span","Registro fotográfico da condição do equipamento no momento da entrada na oficina."));
    note.append(ni,nt);
    evidBox.append(note);

    grid.append(dadosBox,evidBox);
    painel.append(grid);

    const abrir=btn("Abrir recebimento",()=>abrirRecebimentoCompleto(o),true);
    abrir.classList.add("rx-rec-open");
    const oi=el("span");oi.append(svgRecebimento("open"));abrir.prepend(oi);
    painel.append(abrir);
    corpo.append(painel);
  }
  if (guia === "execucao") {
    if (!document.querySelector("link[data-producao-resumo]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = new URL("producao-resumo.css?v=producao-painel-20261215", import.meta.url).href;
      css.dataset.producaoResumo = "1";
      document.head.append(css);
    }

    const total = o.itens.length;
    const concluidas = o.itens.filter((i) => ["Concluído", "Dispensado"].includes(i.situacao)).length;
    const pct = total ? Math.round((concluidas / total) * 100) : 0;
    const fotosEtpm = o.fotos.filter((f) => f.categoria === ETPM);
    const etpmCompleto = fotosEtpm.length >= 2;
    const execucaoConcluida = pct >= 100;

    const painel = el("section", null, "rx-prod-card");
    const grade = el("div", null, "rx-prod-grid");
    const colunaFotos = el("section", null, "rx-prod-etpm");
    const colunaResumo = el("section", null, "rx-prod-resumo");

    const cabFotos = el("div", null, "rx-prod-etpm-head");
    const iconFotos = el("span", null, "rx-prod-icon");
    iconFotos.append(desenho("image"));
    const textosFotos = el("div", null, "rx-prod-title");
    textosFotos.append(
      el("strong", ETPM),
      el("small", fotosEtpm.length + " de 2 fotos da máquina finalizada"),
    );
    const badgeEtpm = el(
      "span",
      etpmCompleto ? "ETPM completo" : "ETPM pendente",
      etpmCompleto ? "rx-prod-badge done" : "rx-prod-badge pending",
    );
    cabFotos.append(iconFotos, textosFotos, badgeEtpm);
    colunaFotos.append(cabFotos);

    const gal = el("div", null, "rx-prod-gallery");
    colunaFotos.append(gal);
    galeria(gal, {...o, fotos:fotosEtpm}, g.executar && o.fase === ETPM, { pos:true, compacta:true });

    const estado = el("div", null, execucaoConcluida ? "rx-prod-state done" : "rx-prod-state active");
    const stateIcon = el("span", null, "rx-prod-state-icon");
    stateIcon.append(desenho(execucaoConcluida ? "check" : "gear"));
    const stateText = el("div");
    stateText.append(
      el("strong", execucaoConcluida ? "Execução concluída" : "Execução em andamento"),
      el("small", execucaoConcluida ? "Produção finalizada conforme procedimento técnico." : "Existem etapas de execução ainda em andamento."),
    );
    estado.append(stateIcon,stateText);
    colunaResumo.append(estado);

    const etapas = el("div", null, "rx-prod-stages");
    const tituloEtapas = el("div", null, "rx-prod-stages-title");
    const listIcon = el("span");
    listIcon.append(desenho("list"));
    tituloEtapas.append(listIcon, el("strong", "Etapas da execução"));
    etapas.append(tituloEtapas);
    const chips = el("div", null, "rx-prod-chips");
    if (o.itens.length) {
      for (const item of o.itens) {
        const feito = ["Concluído", "Dispensado"].includes(item.situacao);
        const chip = el("span", null, feito ? "rx-prod-chip done" : "rx-prod-chip");
        const ic = el("span", null, "rx-prod-chip-icon");
        ic.append(desenho(feito ? "check" : "clock"));
        chip.append(ic, el("span", item.descricao || item.nome || "Etapa"));
        chips.append(chip);
      }
    } else {
      chips.append(el("span", "Nenhuma etapa cadastrada", "rx-prod-chip muted"));
    }
    if (o.dados.previsaoOS) chips.append(el("span", "Planejamento antecipado disponível", "rx-prod-chip info"));
    etapas.append(chips);
    colunaResumo.append(etapas);

    const progresso = el("div", null, "rx-prod-progress");
    const progressoCab = el("div", null, "rx-prod-progress-head");
    progressoCab.append(el("span", "Progresso da execução"), el("strong", pct + "%"));
    const trilho = el("div", null, "rx-prod-progress-track");
    trilho.setAttribute("role","progressbar");
    trilho.setAttribute("aria-label","Progresso da execução");
    trilho.setAttribute("aria-valuemin","0");
    trilho.setAttribute("aria-valuemax","100");
    trilho.setAttribute("aria-valuenow",String(pct));
    const barra = el("span", null, "rx-prod-progress-fill");
    barra.style.width = pct + "%";
    trilho.append(barra);
    progresso.append(progressoCab,trilho);
    colunaResumo.append(progresso);

    grade.append(colunaFotos,colunaResumo);
    painel.append(grade);

    const abrir = btn("Abrir produção — execução operacional", () => {
      location.href="./producao-v4.html?os="+encodeURIComponent(o.id)+(new URL(location.href).searchParams.get("item")?"&item="+encodeURIComponent(new URL(location.href).searchParams.get("item")):"");
    }, true);
    abrir.classList.add("rx-prod-open");
    const gear = el("span", null, "rx-prod-open-icon");
    gear.append(desenho("gear"));
    abrir.prepend(gear);
    painel.append(abrir);
    corpo.append(painel);
  }

  if (["orcamento", "materiais", "financeiro"].includes(guia)) {
    if(guia==="financeiro" && g["contas-receber"]){
      const f=el("div",null,"subcard");
      Object.assign(f.style,{display:"flex",alignItems:"center",gap:"16px",flexWrap:"wrap"});
      const vigente=o.orcamentos[0];
      const valor=vigente?.modo ? (vigente.situacao==="Recusado"?0:Number(vigente.preco)) : Number(o.dados.precoFinal)>0 ? Number(o.dados.precoFinal) : ["Recusado","Reprovado"].includes(vigente?.situacao)?0:Number(vigente?.preco??0);
      const registrado=totalFinanceiro(o).faturado;
      const v=el("div"); v.style.flex="1";
      v.append(el("small","Valor total a faturar"),el("h3",moeda(valor)));
      const abertas=(o.receber||[]).filter(t=>t.saldo>0&&!String(t.situacao).startsWith("cancelad"));
      const fiscal=o.dados.destinatarioFiscal;
      if(abertas.length){
        const detalhes=el("div",null,"muted");
        detalhes.style.cssText="font-size:11px;line-height:1.45;overflow-wrap:anywhere";
        const condicoes=[...new Set(abertas.map(t=>[t.data,t.forma].filter(Boolean).join(" · ")).filter(Boolean))];
        if(condicoes.length)detalhes.append(el("div","Recebimento: "+condicoes.join(" | ")));
        const contatos=[...new Set([fiscal?.email,fiscal?.telefone,...abertas.flatMap(t=>[t.email,t.telefone])].filter(Boolean))];
        if(fiscal?.cliente)detalhes.append(el("div","Destinatário fiscal: "+fiscal.cliente));
        if(contatos.length)detalhes.append(el("div","Contato para cobrança: "+contatos.join(" · ")));
        v.append(detalhes);
      }

      const status=(texto,ok)=>{const s=el("span",texto,"tag");Object.assign(s.style,{color:ok?"#166534":"#854d0e",background:ok?"#dcfce7":"#fef3c7",padding:"7px 10px",borderRadius:"6px"});return s;};
      const emitida=Number(o.situacaoFiscal?.emitidas||0)>0;
      f.append(v,status(emitida?"Nota fiscal emitida":"Nota fiscal não emitida",emitida));
      if(valor>0 && registrado>=valor) f.append(status("Enviado para Contas a Receber",true));
      else if(g.enviarReceber && g.emissorAdministrativo){
        const enviar=btn("Enviar para Contas a Receber",()=>{
          const m=modal("Enviar para Contas a Receber");
          m.append(el("p","Valor do lançamento: "+moeda(valor-registrado)));
          const baseEmissao=campo(m,"Data de referência (emissão da nota fiscal, se emitida)","date");
          const prazo=campo(m,"Prazo de pagamento (dias corridos)","number","45");
          prazo.min="0";prazo.step="1";prazo.placeholder="Ex.: 45 (0 = à vista)";
          prazo.inputMode="numeric";
          const venc=campo(m,"Vencimento","date");
          venc.required=true;
          const hoje=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
          const emissoes=o.documentos.filter(d=>["NFS-e","NF-e"].includes(d.tipo)&&d.estado==="Autorizado").map(d=>d.dados?.data).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d||"")).sort();
          baseEmissao.value=emissoes.at(-1)||hoje();baseEmissao.required=true;
          const vencimentoPorPrazo=(dias,base=baseEmissao.value)=>{
            const n=Number(dias);
            if(dias===""||!Number.isSafeInteger(n)||n<0)return "";
            const d=new Date(base+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);
            const iso=Number.isFinite(d.getTime())?d.toISOString().split("T")[0]:"";
            return /^\d{4}-\d{2}-\d{2}$/.test(iso)?iso:"";
          };
          venc.value=vencimentoPorPrazo(prazo.value);
          const notasComPrazo=o.documentos.filter(d=>["NFS-e","NF-e"].includes(d.tipo)&&d.estado==="Autorizado");
          const datasNotas=[...new Set(notasComPrazo.flatMap(d=>(d.dados?.parcelas||[]).map(p=>p.data)).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d||"")))].sort();
          if(datasNotas.length===1){
            venc.value=datasNotas[0];
            const n=(Date.parse(venc.value+"T00:00:00Z")-Date.parse(baseEmissao.value+"T00:00:00Z"))/86400000;
            prazo.value=Number.isSafeInteger(n)&&n>=0?String(n):"";
          }else if(datasNotas.length>1){
            prazo.value="";venc.value="";
            m.append(el("p","A nota contém vários vencimentos. Confira o vencimento deste lançamento antes de confirmar."));
          }
          prazo.addEventListener("input",()=>{venc.value=vencimentoPorPrazo(prazo.value);});
          baseEmissao.addEventListener("change",()=>{if(prazo.value!=="")venc.value=vencimentoPorPrazo(prazo.value);});
          venc.addEventListener("change",()=>{
            const n=(Date.parse(venc.value+"T00:00:00Z")-Date.parse(baseEmissao.value+"T00:00:00Z"))/86400000;
            prazo.value=Number.isSafeInteger(n)&&n>=0?String(n):"";
          });
          const forma=sel(m,"Forma de pagamento",[
            ["","Selecione a forma de pagamento"],
            "Boleto bancário","Pix","Transferência bancária","Depósito bancário",
            "Cartão de crédito","Cartão de débito","Dinheiro","Cheque",
          ]);
          forma.required=true;
          forma.options[0].disabled=true;
          forma.value="";
          m.append(btn("Confirmar envio",async()=>{
            if(prazo.validity.badInput||prazo.value!==""&&!vencimentoPorPrazo(prazo.value))throw Error("Informe um prazo válido em dias inteiros, a partir de zero.");
            if(!venc.value||!forma.value.trim())throw Error("Informe vencimento e forma de pagamento.");
            await acao(o.id,"enviar-contas-receber",{vencimento:venc.value,forma:forma.value});
            fecha();await atualizar(o.id);
          },true));
        },true);
        enviar.disabled=valor<=0||!["Concluída","Entregue"].includes(o.fase); if(enviar.disabled) enviar.title="Conclua o serviço e informe um valor positivo antes de enviar.";
        f.append(enviar);
      }
      corpo.append(f);
    }
    await operacao(corpo, o, g, () => atualizar(o.id), guia);
    for (const d of corpo.querySelectorAll(":scope > details")) d.open = true;
    if (!corpo.children.length)
      corpo.append(
        el(
          "p",
          guia === "financeiro"
            ? "Consulta financeira restrita ao setor autorizado."
            : "Nenhum orçamento registrado.",
        ),
      );
  }

  if (guia === "historico") {
    const h = card(corpo, "Histórico da máquina");
    for (const v of o.visitas)
      h.append(btn(siglaOS(v.id) + " · " + v.fase, () => selecionar(v.id, "recebimento")));
    tabela(
      h,
      ["Data", "Ação", "Registrado por"],
      o.historico.map((e) => {
        const r = e.retorno ? JSON.parse(e.retorno) : null;
        const acao = r
          ? tituloEtapa(r.de) + " → " + tituloEtapa(r.para) + " · " + r.motivo
          : e.tipo;
        return [new Date(e.criado_em).toLocaleString("pt-BR"), acao, e.nome];
      }),
    );
  }
  if(g.executar&&atual>0&&o.fase!=="Entregue"&&fases[atual-1]!=="Rascunho")acoes.append(btn("← Etapa anterior",()=>confirmarRetorno(o,fases[atual-1],tituloEtapa(fases[atual-1]),atualizar)));
  if (podeAvancar && atual < fases.length - 1 && !(guia === "recebimento" && o.fase === "Rascunho"))
    acoes.append(
      botao(
        o.fase === "Rascunho"
          ? "Confirmar recebimento →"
          : o.fase === "Concluída"
            ? "Finalizar entrega"
            : "Avançar para "+tituloEtapa(fases[atual+1])+" →",
        () => transicao(o),
        "green",
      ),
    );
  if (g.executar && !["Rascunho", "Entregue"].includes(o.fase) && guia === "execucao")
    acoes.append(btn("Registrar espera", () => transicao(o)));
  acoes.append(btn("Imprimir OS", () => baixarImpressao(o.id)));
}
async function iniciar() {
  const a = await api("/acesso");
  g = a.acoes;
  fases = a.fases;
  usuario = a.usuario;
  administrador = a.administrador === true;
  if (!g["ordem-servico"]) throw Error("Acesso a este módulo não autorizado.");
  $("previsoesOS").onclick = () => location.assign("./previsoes.html");
  $("alternarLista").onclick = () =>
    expandirLista($("alternarLista").getAttribute("aria-expanded") !== "true");
  preencherEtapas();
  ferramentas();
  $("financeClose").onclick = fecharListaFinanceiro;
  $("financeRefresh").onclick = () => { financeAviso(""); carregarListaFinanceiro().catch((e) => financeAviso(e.message)); };
  $("financeSearch").oninput = () => { financePagina = 1; renderFinanceiroOS(); };
  $("financeStatus").onchange = () => { financePagina = 1; renderFinanceiroOS(); };
  $("financeFiscal").onchange = () => { financePagina = 1; renderFinanceiroOS(); };
  $("financePageSize").onchange = (e) => {
    const tamanho = Number(e.target.value);
    financePorPagina = [20, 50, 100, 500, 1000].includes(tamanho) ? tamanho : 50;
    financePagina = 1;
    renderFinanceiroOS();
  };
  $("financePrevPage").onclick = () => {
    if (financePagina > 1) { financePagina--; renderFinanceiroOS(); }
  };
  $("financeNextPage").onclick = () => {
    const paginas = Math.max(1, Math.ceil(financeFiltradas().length / financePorPagina));
    if (financePagina < paginas) { financePagina++; renderFinanceiroOS(); }
  };
  $("financeSelectAll").onchange = (e) => {
    const visiveis = financeFiltradas().slice((financePagina - 1) * financePorPagina, financePagina * financePorPagina).filter((x) => x.elegivel);
    if (e.currentTarget.checked) {
      for (const x of visiveis) {
        if (financeSelecionadas.size >= 100) break;
        financeSelecionadas.add(x.id);
      }
    } else for (const x of visiveis) financeSelecionadas.delete(x.id);
    atualizarSelecaoFinanceira();
  };
  $("financeSendSelected").onclick = () =>
    abrirEnvioFinanceiro(financeLista.filter((x) => financeSelecionadas.has(x.id)));
  $("selecionarOrdens").hidden = !(g.excluir || g.emitir || g.orcamento || g.aprovar || g.executar || g.receber);
  $("selecionarOrdens").onclick = () => modoSelecao(!selecionando);
  $("marcarPagina").onchange = (e) => {
    const incluir = e.currentTarget.checked;
    for (const os of ordensDaPagina) marcar(os, incluir);
    exibirMarcadas();
  };
  $("situacaoOrcamentoMarcadas").hidden = !(g.orcamento || g.aprovar);
  $("situacaoOrcamentoMarcadas").onclick = alterarSituacaoOrcamentoEmLote;
  $("receberMarcadas").hidden = !g.receber;
  $("receberMarcadas").onclick = marcarRecebidaEmLote;
  $("aguardandoColetaMarcadas").hidden = !g.executar;
  $("aguardandoColetaMarcadas").onclick = disponibilizarColetaEmLote;
  $("excluirMarcadas").hidden = !g.excluir;
  $("dispensarProdutoMarcadas").hidden = !g.emitir;
  $("exigirProdutoMarcadas").hidden = !g.emitir;
  $("excluirMarcadas").onclick = confirmarExclusaoEmLote;
  $("dispensarProdutoMarcadas").onclick = () => alterarProdutoFiscalEmLote(true);
  $("exigirProdutoMarcadas").onclick = () => alterarProdutoFiscalEmLote(false);
  const filtrar = () => {
    if (selecionando) modoSelecao(false);
    expandirLista(true);
    pagina = 1;
    listar(true).catch((e) => aviso(e.message));
  };
  $("q").oninput = () => {
    if (selecionando) modoSelecao(false);
    clearTimeout(pausaBusca);
    pausaBusca = setTimeout(filtrar, 220);
  };
  $("filter").onchange = () => {
    grupo = "";
    filtrar();
  };
  $("priority").onchange = filtrar;
  for (const origem of ["pedido", "chamado"])
    if (url.searchParams.has(origem)) {
      const id = Number(url.searchParams.get(origem)),
        v = await api("/vinculo/" + origem + "/" + id);
      await listar(false);
      if (v.id) return selecionar(v.id);
      $("detail").replaceChildren(el("h2", "Vincular " + origem + " #" + id));
      if (g.receber)
        $("detail").append(
          btn("Receber equipamento deste " + origem, () => criar({ [origem]: id }), true),
        );
      return;
    }
  const id = url.searchParams.get("os");
  if (id) {
    await Promise.all([listar(false), selecionar(id, url.searchParams.get("aba"))]);
    if(url.searchParams.get("fotos")==="1"&&ordem){url.searchParams.delete("fotos");history.replaceState(null,"",url);await abrirRecebimentoCompleto(ordem);}
  } else if ((g.receber || g.executar) && matchMedia("(max-width:850px)").matches) {
    if (!g.receber) $("novaMobile").textContent = "Ações da ordem de serviço";
    $("novaMobile").onclick = escolherEntrada;
    mostrarEntrada(true);
  } else await listar(true);
}
iniciar().catch((e) => aviso(e.message));


