import { el, tabela, link } from "./ui.js";
import { instalarImpressao } from "./rede-impressao.js?v=dashboard-20261218";

export const canais = {
  rede: "Rede Arcos Dourados",
  franquia: "Franqueadora independente da Arcos Dourados",
  direto: "Atendimento direto · empresa ou pessoa física",
};
const visoes = {
  hoje: "Recebidos hoje",
  enviados_hoje: "Enviados hoje",
  entregues_hoje: "Entregues hoje",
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
function equipamento(o, visualizar = true, dashboard = false) {
  const nome = [o.tipo, o.modelo, o.plaqueta].filter(Boolean).join(" · ");
  if (!o.documento) return nome;
  const grupo = el("div", null, "rede-equipamento");
  const titulo = link(nome, o.documento);
  titulo.target = "_blank";
  titulo.rel = "noopener noreferrer";
  titulo.title = "Visualizar relatório da ordem em PDF";
  titulo.className = "rede-documento";
  if (!visualizar) return titulo;
  if (!dashboard) titulo.prepend(olho());
  const acao = link("", o.documento);
  acao.target = "_blank";
  acao.rel = "noopener noreferrer";
  acao.className = "rede-visualizar";
  acao.setAttribute("aria-label", "Visualizar este documento · " + nome + " (abre em nova aba)");
  acao.append(olho(), document.createTextNode(dashboard ? "Ver documento" : "Visualizar este documento"));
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
function clipe() {
  const svg = olho();
  svg.replaceChildren();
  const path = document.createElementNS("http://www.w3.org/2000/svg","path");
  path.setAttribute("d","M21 11.5 12 20.5a6 6 0 0 1-8.5-8.5l9.8-9.8a4 4 0 0 1 5.7 5.7l-9.8 9.8a2 2 0 0 1-2.8-2.8l9-9");
  path.setAttribute("stroke-linecap","round");
  path.setAttribute("stroke-linejoin","round");
  svg.append(path);
  return svg;
}
function notaFiscal(notas, vazio, titulo = "", prefixo = "", upload = null) {
  const wrap=el("div",null,"rede-notas");
  const itens=Array.isArray(notas)&&notas.length?notas:[{status:vazio,tom:"pendente"}];
  for(const [i,n] of itens.entries()){
    const item=el("div",null,"rede-nota");
    const full = (prefixo ? prefixo+" – " : "") + n.status + (n.numero ? " · Nº "+n.numero : "");
    const curto = prefixo && n.status === "Aguardando o cliente enviar a nota de remessa" ? "Aguardando envio do cliente" :
      prefixo && n.status === "Nota de retorno anexada" ? "Anexada" :
      prefixo && n.status === "Nota de serviço anexada" ? "Anexada" : n.status;
    const texto = (prefixo ? prefixo+" – " : "") + curto + (n.numero ? " · Nº "+n.numero : "");
    const tom=["ok","pendente","parcial","cancelada","neutro"].includes(n.tom)?n.tom:"neutro";
    const caixa=el("div",null,"rede-nota-status rede-nota-caixa "+tom);
    caixa.title=full;
    const podeEnviar=i===0 && upload?.permitido;
    const label=el(n.arquivo||podeEnviar?"button":"span",texto,"rede-nota-texto");
    if(n.arquivo){
      label.type="button";
      label.classList.add("rede-nota-link");
      label.setAttribute("aria-label", "Visualizar " + titulo + (n.numero ? " número " + n.numero : ""));
      label.onclick=()=>abrirNota(n,titulo);
    } else if(podeEnviar) {
      label.type="button";
      label.onclick=upload.abrir;
      label.classList.add("rede-nota-enviavel");
    }
    caixa.append(label);
    if(titulo){
      const ver=el("button",null,"rede-nota-icone rede-nota-olho");
      ver.type="button";ver.append(olho());ver.disabled=!n.arquivo;
      ver.title=n.arquivo?"Visualizar "+titulo:"Nenhum arquivo disponível para visualização";
      ver.setAttribute("aria-label",ver.title);
      if(n.arquivo)ver.onclick=()=>abrirNota(n,titulo);
      caixa.append(ver);
    }
    if(i===0 && upload){
      const anexar=el("button",null,"rede-nota-icone rede-nota-clipe");
      anexar.type="button";anexar.append(clipe());anexar.disabled=!upload.permitido;
      anexar.title=upload.permitido?"Anexar nota fiscal de remessa (uma única vez)":"Envio indisponível: nota já anexada ou sem autorização";
      anexar.setAttribute("aria-label",anexar.title);
      if(upload.permitido)anexar.onclick=upload.abrir;
      caixa.append(anexar);
    }
    item.append(caixa);wrap.append(item);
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
  const info = el("p", "O PDF é obrigatório e o XML é opcional. Confira os arquivos antes de enviar: o cliente só pode anexar uma vez por OS e não pode excluir ou substituir a nota.");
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
function situacao(o, dashboard) {
  const fase = !o.recebimentoConfirmado && o.fase === "Rascunho" ? "Rascunho · recebimento pendente" : (o.fase || "—");
  if (!dashboard) return fase;
  const tom = /entregue/i.test(fase) ? "entregue" : /concluída|coleta/i.test(fase) ? "coleta" : /rascunho|pendente/i.test(fase) ? "pendente" : "andamento";
  return el("span", fase, "rede-situacao "+tom);
}
export function montarPainel(root, consultar, interno = false, enviarRemessa = null) {
  const dashboard = !interno && root.closest(".rede-dashboard");
  const filtros = el("div", null, "rede-filtros"),
    paginas = el("div", null, "rede-filtros rede-paginacao");
  const tabs = el("div", null, "rede-filtros rede-tabs"),
    estado = el("p", null, "rede-estado"),
    lista = el("div", null, "rede-lista");
  estado.setAttribute("role", "status");
  const sigla = el("input");
  sigla.type = "search";
  sigla.placeholder = "Filtrar por sigla";
  sigla.setAttribute("aria-label", "Filtrar por sigla");

  const pesquisa = el("input");
  pesquisa.type = "search";
  pesquisa.placeholder = dashboard ? "Filtrar por OS, equipamento, plaqueta, restaurante..." : "Pesquisar...";
  pesquisa.setAttribute("aria-label", "Pesquisar equipamentos da rede");

  const campo = el("select");
  campo.setAttribute("aria-label", "Categoria da pesquisa");
  [
    ["todos","Todas as categorias"],
    ["chegada","Data de chegada"],
    ["origem","Restaurante de origem"],
    ["equipamento","Equipamento / plaqueta"],
    ["os","Ordem de serviço"],
    ["destino","Restaurante de destino"],
    ["pedido","Pedido de destino"],
    ["situacao","Situação"],
    ...(!dashboard?[["previsao","Previsão para coleta"]]:[]),
    ["entrega","Entrega realizada"],
    ["remessa","Nota fiscal de remessa"],
    ["retorno","Nota fiscal de retorno"],
    ["servico","Nota fiscal do serviço"],
    ["pagamento","Status do pagamento"],
  ].forEach(([v,n])=>campo.add(new Option(n,v)));
  if (dashboard) campo.add(new Option("Sigla exata", "sigla_exata"));

  const dataInicial = el("input");
  dataInicial.type = "date";
  dataInicial.setAttribute("aria-label", "Data inicial da chegada");
  dataInicial.title = "Data inicial da chegada";
  const dataFinal = el("input");
  dataFinal.type = "date";
  dataFinal.setAttribute("aria-label", "Data final da chegada");
  dataFinal.title = "Data final da chegada";

  const ordenacao = el("select");
  ordenacao.setAttribute("aria-label", "Ordenar por data de chegada");
  ordenacao.add(new Option("Chegada: mais recente","chegada_desc"));
  ordenacao.add(new Option("Chegada: mais antiga","chegada_asc"));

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
  const buscaAvancada = el("div", null, "rede-busca-avancada");
  const periodo = el("div", null, "rede-periodo");
  const rotIni = el("label", "De");
  rotIni.append(dataInicial);
  const rotFim = el("label", "Até");
  rotFim.append(dataFinal);
  periodo.append(rotIni, rotFim);
  if (dashboard) {
    buscaAvancada.append(pesquisa, campo, ordenacao, periodo);
    filtros.classList.add("rede-toolbar");
    filtros.append(buscaAvancada);
  } else {
    buscaAvancada.append(campo, pesquisa, periodo, ordenacao);
    filtros.append(sigla, buscaAvancada);
  }
  if (interno) filtros.append(canal);
  const atualizar = botao(filtros, "Atualizar", () => {
    pagina = 1;
    carregar();
  });
  atualizar.classList.add("rede-atualizar");
  const filtrar = () => {
    pagina = 1;
    carregar();
  };
  sigla.onsearch = filtrar;
  canal.onchange = filtrar;
  campo.onchange = filtrar;
  ordenacao.onchange = filtrar;
  dataInicial.onchange = filtrar;
  dataFinal.onchange = filtrar;
  pesquisa.onsearch = filtrar;
  for (const input of [sigla,pesquisa]) input.onkeydown = (e) => {
    if (e.key === "Enter") filtrar();
  };
  const obterFiltros = () => ({
    visao, sigla:dashboard && campo.value==="sigla_exata" ? pesquisa.value.trim() : sigla.value.trim(),
    busca:campo.value==="sigla_exata" ? "" : pesquisa.value.trim(),
    campo:campo.value==="sigla_exata" ? "todos" : campo.value,
    dataInicial:dataInicial.value, dataFinal:dataFinal.value, ordem:ordenacao.value,
  });
  const imprimir = !interno ? instalarImpressao(filtros, consultar, obterFiltros) : null;
  if (imprimir) imprimir.classList.add("rede-imprimir");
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
  if (dashboard) {
    const mudarVisao = k => {visao=k;pagina=1;carregar();};
    for (const b of dashboard.querySelectorAll("[data-rede-visao]")) b.onclick=()=>mudarVisao(b.dataset.redeVisao);

  }
  async function carregar() {
    const atual = ++sequencia;
    estado.textContent = "Consultando recebimentos…";
    if(dashboard){const c=dashboard.querySelector("[data-rede-conexao]");c.textContent="Consultando sistema";c.dataset.estado="carregando";}
    lista.replaceChildren();
    paginas.replaceChildren();
    try {
      const params = new URLSearchParams({...obterFiltros(), pagina});
      if (interno && canal.value) params.set("canal", canal.value);
      const r = await consultar(params);
      if (atual !== sequencia || !root.isConnected) return;
      if (dashboard) {
        for (const n of dashboard.querySelectorAll("[data-rede-contagem]")) n.textContent = r.resumo[n.dataset.redeContagem] ?? "—";
        const c=dashboard.querySelector("[data-rede-conexao]");c.textContent="Sistema online";c.dataset.estado="online";
        dashboard.querySelector("[data-rede-atualizacao]").textContent="Última atualização: "+new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
      }
      for (const [k, n, b] of opcoes) {
        b.textContent = n + " (" + (r.resumo[k] ?? "—") + ")";
        b.setAttribute("aria-pressed", String(k === visao));
      }
      estado.textContent = r.ordens.length
        ? visoes[visao] + " · Página " + pagina
        : "Nenhum equipamento nesta consulta.";
      if (r.ordens.length) {
        const tabelaRede = tabela(
          lista,
          [
            "Chegada",
            "Restaurante de origem",
            "Equipamento / plaqueta",
            "Ordem de serviço",
            "Restaurante de destino",
            "Pedido de destino",
            "Situação",
            ...(!dashboard?["Previsão para coleta"]:[]),
            "Entrega realizada",
            ...(!interno?(dashboard?["Notas fiscais e status","Status do pagamento"]:["Nota fiscal de remessa","Nota fiscal de retorno","Nota fiscal do serviço realizado","Status do pagamento"]):[]),
          ],
          r.ordens.map((o) => [
            chegada(o),
            [o.sigla, o.unidade].filter(Boolean).join(" · ") || "Origem não identificada",
            equipamento(o, !interno, dashboard),
            "OS RX-" +
              String(o.id).padStart(6, "0") +
              (interno && o.canal ? " · " + canais[o.canal] : ""),
            o.destino || "—",
            o.pedido || "—",
            situacao(o,dashboard),
            ...(!dashboard?[o.previsao ? o.previsao.split("-").reverse().join("/") : "A definir"]:[]),
            diaLocal(o.entregue),
            ...(!interno?[
              (() => {
                const grupo = el("div", null, "rede-remessa-cliente");
                const upload = enviarRemessa ? {
                  permitido:o.podeAnexarRemessa === true,
                  abrir:()=>abrirEnvioRemessa(o, enviarRemessa, carregar),
                } : null;
                grupo.append(notaFiscal(o.notas?.remessa,"Status indisponível","Nota fiscal de remessa",dashboard?"Remessa":"",upload));
                if(dashboard) grupo.append(
                  notaFiscal(o.notas?.retorno,"Status indisponível","Nota fiscal de retorno","Retorno"),
                  notaFiscal(o.notas?.servico,"Status indisponível","Nota fiscal de serviço","Serviço"));
                return grupo;
              })(),
              ...(!dashboard?[
                notaFiscal(o.notas?.retorno,"Status indisponível","Nota fiscal de retorno"),
                notaFiscal(o.notas?.servico,"Status indisponível","Nota fiscal de serviço"),
              ]:[]),
              pagamento(o.pagamento),
            ]:[]),
          ]),
        );
        if(dashboard){
          const compactos=["Chegada","Restaurante de origem","Equipamento / plaqueta","OS","Restaurante de destino","Pedido","Situação","Entrega","Notas fiscais e status","Pagamento"];
          // Preserve semantic table and headings even when CSS lays out records as cards.
          tabelaRede.setAttribute("role","table");
          tabelaRede.setAttribute("aria-label","Equipamentos da Rede");
          for(const grupo of tabelaRede.querySelectorAll("thead,tbody"))grupo.setAttribute("role","rowgroup");
          for(const tr of tabelaRede.querySelectorAll("tr"))tr.setAttribute("role","row");
          const titulos=[...tabelaRede.querySelectorAll("thead th")].map(th=>th.textContent);
          [...tabelaRede.querySelectorAll("thead th")].forEach((th,i)=>{th.title=titulos[i];th.setAttribute("aria-label",titulos[i]);th.setAttribute("scope","col");th.setAttribute("role","columnheader");th.textContent=compactos[i];});
          for(const tr of tabelaRede.querySelectorAll("tbody tr")){
            [...tr.cells].forEach((td,i)=>{
              td.setAttribute("role","cell");
              td.dataset.campo=compactos[i];
              if(!td.children.length)td.title=td.textContent;
              for(const e of td.querySelectorAll(".rede-documento,.rede-situacao,.rede-chegada span:last-child"))if(!e.title||e.classList.contains("rede-documento"))e.title=e.textContent;
              const valor=el("div",null,"rede-campo-valor");
              valor.append(...td.childNodes);
              const rotulo=el("span",titulos[i],"rede-campo-label");
              rotulo.setAttribute("aria-hidden","true");
              td.append(rotulo,valor);
            });
          }
        }
      }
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
      if (atual === sequencia) {
        estado.textContent = e.message;
        if(dashboard){const c=dashboard.querySelector("[data-rede-conexao]");c.textContent="Consulta indisponível";c.dataset.estado="erro";}
      }
    }
  }
  return carregar();
}
