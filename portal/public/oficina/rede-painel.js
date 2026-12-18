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
function olho() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z");
  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx","12"); circle.setAttribute("cy","12"); circle.setAttribute("r","3");
  svg.append(path, circle);
  return svg;
}
function equipamento(o, visualizar = true) {
  const nome = [o.tipo, o.modelo, o.plaqueta].filter(Boolean).join(" · ");
  if (!o.documento) return nome;
  const grupo = el("div", null, "rede-equipamento");
  const titulo = link(nome, o.documento);
  titulo.target = "_blank";
  titulo.rel = "noopener noreferrer";
  titulo.title = "Visualizar relatório da ordem em PDF";
  titulo.className = "rede-documento";
  if (!visualizar) return titulo;
  titulo.prepend(olho());
  const acao = link("", o.documento);
  acao.target = "_blank";
  acao.rel = "noopener noreferrer";
  acao.className = "rede-visualizar";
  acao.setAttribute("aria-label", "Visualizar este documento · " + nome + " (abre em nova aba)");
  acao.append(olho(), document.createTextNode("Visualizar este documento"));
  grupo.append(titulo, acao);
  return grupo;
}
function chegada(o) {
  const grupo = el("div", null, "rede-chegada");
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d","M5 27V12l7 4V9l7 4V5h5l2 22H5Zm3-7h4v4H8Zm8 0h4v4h-4Z");
  svg.append(path);
  const icone = el("span", null, "rede-chegada-icone");
  icone.append(svg);
  grupo.append(icone, el("span", o.recebimentoConfirmado ? diaLocal(o.recebido) : "Cadastro · " + diaLocal(o.cadastro)));
  return grupo;
}
function abrirNota(n, titulo) {
  const dialog = el("dialog", null, "rede-modal-nota");
  const cab = el("div", null, "rede-modal-cab");
  const nome = el("h2", titulo + (n.numero ? " · Nº " + n.numero : ""));
  nome.id = "rede-modal-nota-titulo";
  dialog.setAttribute("aria-labelledby", nome.id);
  const fechar = el("button", "Fechar");
  fechar.type = "button";
  fechar.onclick = () => dialog.close();
  cab.append(nome, fechar);
  const acoes = el("div", null, "rede-modal-acoes");
  const baixar = link("Baixar " + n.formato, n.arquivo + "?baixar=1");
  baixar.download = "";
  const novaAba = link("Abrir em nova aba", n.arquivo);
  novaAba.target = "_blank";
  novaAba.rel = "noopener noreferrer";
  acoes.append(baixar, novaAba);
  const frame = el("iframe", null, "rede-nota-preview");
  frame.title = "Visualização de " + titulo;
  frame.referrerPolicy = "no-referrer";
  frame.src = n.arquivo;
  dialog.append(cab, acoes, frame);
  dialog.addEventListener("close", () => dialog.remove(), {once:true});
  document.body.append(dialog);
  dialog.showModal();
}
function notaFiscal(notas, vazio, titulo = "") {
  const wrap=el("div",null,"rede-notas");
  const itens=Array.isArray(notas)&&notas.length?notas:[{status:vazio,tom:"pendente"}];
  for(const n of itens){
    const item=el("div",null,"rede-nota");
    const tom=["ok","pendente","parcial","cancelada","neutro"].includes(n.tom)?n.tom:"neutro";
    if(n.arquivo){
      const b=el("button",n.status,"rede-nota-status rede-nota-link "+tom);
      b.type="button";
      b.prepend(olho());
      b.setAttribute("aria-label", "Visualizar " + titulo + (n.numero ? " número " + n.numero : ""));
      b.onclick=()=>abrirNota(n,titulo);
      item.append(b);
    }else item.append(el("span",n.status,"rede-nota-status "+tom));
    if(n.numero)item.append(el("strong","Nº "+n.numero,"rede-nota-numero"));
    wrap.append(item);
  }
  return wrap;
}
function pagamento(status) {
  const vazio="Sem lançamento no contas a receber";
  const itens=[status || {status:vazio,tom:"neutro"}];
  if(itens[0].status.toLocaleLowerCase("pt-BR")===vazio.toLocaleLowerCase("pt-BR"))
    itens.push({status:"Aguardando pagamento do cliente",tom:"cancelada"});
  return notaFiscal(itens,vazio);
}
function abrirEnvioRemessa(o, enviar, aoConcluir) {
  const dialog = el("dialog", null, "rede-modal-nota rede-modal-upload");
  const cab = el("div", null, "rede-modal-cab");
  const titulo = el("h2", "Anexar nota fiscal de remessa");
  titulo.id = "rede-modal-upload-titulo";
  dialog.setAttribute("aria-labelledby", titulo.id);
  const fechar = el("button", "Fechar");
  fechar.type = "button";
  fechar.onclick = () => dialog.close();
  cab.append(titulo, fechar);

  const form = el("form", null, "rede-upload-form");
  const info = el("p", "O PDF é obrigatório para validar a nota de remessa. O XML é opcional e pode ser enviado junto.");
  const pdfLabel = el("label", "Arquivo PDF da nota de remessa");
  const pdf = document.createElement("input");
  pdf.type = "file";
  pdf.name = "pdf";
  pdf.accept = "application/pdf,.pdf";
  pdf.required = true;
  pdfLabel.append(pdf);
  const xmlLabel = el("label", "Arquivo XML (opcional)");
  const xml = document.createElement("input");
  xml.type = "file";
  xml.name = "arquivo";
  xml.accept = "application/xml,text/xml,.xml";
  xmlLabel.append(xml);
  const status = el("p", "", "rede-upload-status");
  status.setAttribute("role", "status");
  const acoes = el("div", null, "rede-modal-acoes");
  const enviarBtn = el("button", "Anexar e validar");
  enviarBtn.type = "submit";
  acoes.append(enviarBtn);
  form.append(info, pdfLabel, xmlLabel, status, acoes);

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!pdf.files?.[0]) {
      status.textContent = "Selecione o arquivo PDF da nota de remessa.";
      return;
    }
    enviarBtn.disabled = true;
    status.textContent = "Enviando nota de remessa…";
    try {
      const dados = new FormData();
      dados.append("pdf", pdf.files[0]);
      if (xml.files?.[0]) dados.append("arquivo", xml.files[0]);
      await enviar(o.id, dados);
      status.textContent = "Nota de remessa anexada com sucesso.";
      await aoConcluir();
      dialog.close();
    } catch (erro) {
      status.textContent = erro.message || "Não foi possível anexar a nota de remessa.";
    } finally {
      enviarBtn.disabled = false;
    }
  };
  dialog.append(cab, form);
  dialog.addEventListener("close", () => dialog.remove(), {once:true});
  document.body.append(dialog);
  dialog.showModal();
}
export function montarPainel(root, consultar, interno = false, enviarRemessa = null) {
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
    visao = interno ? "todos" : "hoje",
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
            ...(!interno?["Nota fiscal de remessa","Nota fiscal de retorno","Nota fiscal do serviço realizado","Status do pagamento"]:[]),
          ],
          r.ordens.map((o) => [
            chegada(o),
            [o.sigla, o.unidade].filter(Boolean).join(" · ") || "Origem não identificada",
            equipamento(o, !interno),
            "OS RX-" +
              String(o.id).padStart(6, "0") +
              (interno && o.canal ? " · " + canais[o.canal] : ""),
            o.destino || "—",
            o.pedido || "—",
            !o.recebimentoConfirmado && o.fase === "Rascunho" ? "Rascunho · recebimento pendente" : o.fase,
            o.previsao ? o.previsao.split("-").reverse().join("/") : "A definir",
            diaLocal(o.entregue),
            ...(!interno?[
              (() => {
                const grupo = el("div", null, "rede-remessa-cliente");
                grupo.append(notaFiscal(o.notas?.remessa,"Status indisponível","Nota fiscal de remessa"));
                if (enviarRemessa) {
                  const b = el("button", "Anexar nota de remessa", "rede-upload-remessa");
                  b.type = "button";
                  b.onclick = () => abrirEnvioRemessa(o, enviarRemessa, carregar);
                  grupo.append(b);
                }
                return grupo;
              })(),
              notaFiscal(o.notas?.retorno,"Status indisponível","Nota fiscal de retorno"),
              notaFiscal(o.notas?.servico,"Status indisponível","Nota fiscal de serviço"),
              pagamento(o.pagamento),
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
