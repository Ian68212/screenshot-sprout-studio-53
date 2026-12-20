import { confirmarRetorno } from "./reabrir-etapa.js";
import { api, acao, el, btn, campo, sel, bloco, modal, fecha } from "./ui.js";
import { instalarBuscaCliente } from "./busca-cliente.js?v=1";

export function coleta(root, o, g, atualizar, { visualizarAntes = false } = {}) {
  const antecipado = !["Concluída", "Entregue"].includes(o.fase);
  if (antecipado && !visualizarAntes) return;
  const d = o.dados.destinoPreparado || o.dados.destino,
    arcosOrigem = ["rede", "franquia"].includes(o.dados.canal);
  const tipoInicial = d?.tipoDestino || (d?.unidadeId ? "rede" : arcosOrigem ? o.dados.canal : /arcos dourados|mcdonald/i.test(d?.cliente || "") ? "rede" : "outros");
  const arcos = ["rede","franquia"].includes(tipoInicial);
  const compacto = visualizarAntes;
  if (compacto && !document.querySelector("link[data-iud-resumo]")) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = new URL("destino-resumo.css?v=iud-fit-perfeito-20261215", import.meta.url).href;
    css.dataset.iudResumo = "1";
    document.head.append(css);
  }
  const box = bloco(root, "Identificação da Unidade Destinatária (IUD)", true);

  const svgIud = (nome) => {
    const paths = {
      pin: "M12 21C10.5 19.4 5 14.3 5 9.5A7 7 0 1 1 19 9.5C19 14.3 13.5 19.4 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
      loja: "M4 9h16l-1.5-5h-13L4 9Zm1 0v10h14V9M8 19v-5h4v5M4 9c0 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0 1 2 4 2 4 0",
      pessoa: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 21a7 7 0 0 1 14 0",
      pedido: "M7 4h10v17H7zM9 2h6v4H9zM10 10h4M10 14h4M10 18h3",
      abrir: "M14 4h6v6M20 4l-9 9M18 13v7H4V6h7",
      lixeira: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6",
      check: "M20 6 9 17l-5-5",
    };
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[nome] || paths.pin);
    svg.append(path);
    return svg;
  };
  const unidadeComSigla = (sigla, nome) => {
    const s = String(sigla || "").trim();
    const n = String(nome || "").trim();
    if (!s) return n || "A definir";
    if (!n) return s;
    return n.toUpperCase().startsWith(s.toUpperCase() + " ") ||
      n.toUpperCase().startsWith(s.toUpperCase() + "-")
      ? n
      : s + " - " + n;
  };
  const linhaIud = (icone, rotulo, conteudo, { sigla = "", documento = "", status = "" } = {}) => {
    const linha = el("div", null, "iud-linha");
    const label = el("div", null, "iud-label");
    const iconeBox = el("span", null, "iud-icone");
    iconeBox.append(svgIud(icone));
    label.append(iconeBox, el("strong", rotulo));
    const valor = el("div", null, "iud-valor");
    if (sigla) valor.append(el("span", sigla, "iud-sigla"));
    valor.append(el("span", conteudo || "A definir", "iud-texto"));
    if (documento) {
      valor.append(el("span", "", "iud-separador"), el("span", documento, "iud-documento"));
    }
    if (status) {
      const badge = el("span", status, "iud-status");
      const check = el("span", null, "iud-status-check");
      check.append(svgIud("check"));
      badge.prepend(check);
      valor.append(badge);
    }
    linha.append(label, valor);
    return linha;
  };

  if (compacto) {
    box.classList.add("iud-card-resumo");
    const summary = box.querySelector(":scope > summary");
    if (summary) {
      summary.classList.add("iud-cabecalho");
      const headIcon = el("span", null, "iud-cabecalho-icone");
      headIcon.append(svgIud("pin"));
      summary.replaceChildren(headIcon, el("span", "Identificação da Unidade Destinatária (IUD)"));
    }
    const resumo = el("div", null, "iud-resumo");
    const origemNome = o.entrada?.unidade || o.dados.unidade || "";
    resumo.append(
      linhaIud(
        "loja",
        "Restaurante de origem",
        unidadeComSigla(o.sigla, origemNome),
        { sigla: o.sigla || "" },
      ),
    );
    if (d?.unidade || d?.sigla) {
      resumo.append(
        linhaIud(
          "loja",
          "Restaurante de destino",
          unidadeComSigla(d?.sigla, d?.unidade || d?.cliente),
          { sigla: d?.sigla || "" },
        ),
      );
    } else {
      resumo.append(
        linhaIud(
          "loja",
          "Restaurante de destino",
          arcos ? "Aguardando identificação da unidade" : (d?.cliente || o.dados.cliente || "A definir"),
        ),
      );
    }
    resumo.append(
      linhaIud(
        "pessoa",
        "Destinatário",
        d?.cliente || (arcos ? "Aguardando identificação" : o.dados.cliente || "A definir"),
        { documento: d?.documento || "" },
      ),
    );
    if (d?.pedido) {
      const statusPedido = d.pedido.baixado
        ? "Baixado na Central"
        : d.pedido.reativado
          ? "Reativado após cancelamento"
          : "Vinculado à Central";
      resumo.append(
        linhaIud(
          "pedido",
          "Pedido do McDonald’s",
          d.pedido.numero || "—",
          { status: statusPedido },
        ),
      );
    } else {
      resumo.append(
        linhaIud(
          "pedido",
          "Pedido do McDonald’s",
          arcos ? "Nenhum pedido vinculado" : "Não se aplica",
        ),
      );
    }
    box.append(resumo);
  } else {
    if (o.sigla && arcosOrigem)
      box.append(
        el(
          "p",
          "Restaurante de origem · " +
            o.sigla +
            " · " +
            (o.entrada?.unidade || o.dados.unidade || ""),
        ),
      );
    if (d) {
      if (d.unidade) box.append(el("p", "Restaurante de destino · " + d.sigla + " · " + d.unidade));
      box.append(el("p", "Destinatário · " + d.cliente + " · " + d.documento));
      if (d.pedido)
        box.append(
          el(
            "p",
            "Pedido do McDonald’s · " +
              d.pedido.numero +
              (d.pedido.baixado ? " · Baixado na Central" : "") +
              (d.pedido.reativado ? " · Reativado após cancelamento" : ""),
          ),
        );
    } else
      box.append(
        el(
          "p",
          arcos
            ? "Aguardando identificação da unidade que receberá o equipamento."
            : "Destino da coleta · " + (o.dados.cliente || "A definir"),
        ),
      );
  }
  if (o.dados.destinoPreparado) {
    const preparado = el("p", "Destino preparado — aguardando confirmação definitiva.");
    if (compacto) preparado.classList.add("iud-preparado");
    box.append(preparado);
  }
  function areaAcoesIud() {
    let area = box.querySelector(":scope > .iud-acoes");
    if (!area) {
      area = el("div", null, "iud-acoes");
      box.append(area);
    }
    return area;
  }
  function botaoDestino(fn) {
    const b = btn("Abrir destino", fn, true);
    b.setAttribute("aria-haspopup", "dialog");
    if (compacto) {
      b.classList.add("iud-abrir");
      b.prepend(svgIud("abrir"));
      areaAcoesIud().append(b);
    } else {
      b.style.cssText = "display:block;width:100%;margin:14px 0 0;padding:15px;font-size:1.1rem;font-weight:600";
      box.append(b);
    }
  }
  if (antecipado) {
    if (compacto) botaoDestino(() => abrir(!(g.receber || g.executar), true));
    else {
      box.append(el("p", "Prévia do formulário de destino. A confirmação estará disponível após a ETPM. Nenhum dado será gravado nesta prévia."));
      abrir(true);
    }
    return;
  }
  if (!(g.receber || g.executar)) { if (compacto) botaoDestino(() => abrir(true, true)); return; }
  if (o.fase === "Entregue" && o.dados.destino && !o.dados.destinoPreparado) {
    if (compacto) botaoDestino(() => abrir(true, true));
    if (g.executar)
      box.append(
        btn("Reabrir coleta para editar destino", () =>
          confirmarRetorno(o, "Concluída", "Aguardando coleta", atualizar),
        ),
      );
    return;
  }
  if (compacto) botaoDestino(() => abrir(false, true));
  else box.append(btn(d ? "Editar destino e pedido" : "Definir destino da coleta", abrir, !d));
  if (o.dados.destino?.pedido && !o.dados.destinoPreparado) {
    const remover = btn("Remover pedido vinculado", () => {
      const m = modal("Remover pedido " + d.pedido.numero + " do destino");
      const cancelar = campo(m, "Cancelar na Central se foi cadastrado nesta coleta", "checkbox");
      m.append(
        btn(
          "Confirmar remoção do vínculo",
          async () => {
            await acao(o.id, "retirar-pedido-destino", {
              versao: o.versao,
              cancelarAnterior: cancelar.checked,
            });
            fecha();
            await atualizar(o.id);
          },
          true,
        ),
      );
    });
    if (compacto) {
      remover.classList.add("iud-remover");
      remover.prepend(svgIud("lixeira"));
    }
    if (compacto) areaAcoesIud().append(remover);
    else box.append(remover);
  }

  function abrir(previa = false, emJanela = false, tipoAtual = tipoInicial, rascunho = null) {
    const arcos = ["rede","franquia"].includes(tipoAtual);
    const inicial = rascunho || d;
    const painel = emJanela ? modal("Identificação da Unidade Destinatária (IUD)") : null;
    if (painel) {
      painel.append(el("p", "OS RX-" + String(o.id).padStart(6,"0")));
      if (previa === true) painel.append(el("p", "Consulta do destino. Alterações indisponíveis para este perfil ou situação."));
      else if (antecipado) painel.append(el("p","Prepare e salve o destino agora. A confirmação e a baixa na Central ficam para a etapa de coleta."));
      painel.append(el("p","Restaurante de origem · "+([o.sigla,o.dados.unidade].filter(Boolean).join(" · ")||"Ainda não identificado")));
      painel.append(el("p","O tipo de destinatário é independente da origem do equipamento."));
    }
    const m = previa === true ? el("fieldset") : (painel || modal("Destino da coleta"));
    if (previa === true) {
      m.disabled = true;
      m.style.cssText = "border:0;padding:0;margin:8px 0;min-width:0";
      (painel || box).append(m);
      m.append(el("legend","Campos do destino"));
    }
    const dados = el("div");
    m.append(dados);
    const tipo = sel(dados,"Tipo de destinatário",[["rede","Rede Arcos Dourados"],["franquia","Franquia"],["outros","Outros clientes"]],tipoAtual);
    let unidade = null,
      cliente = null,
      pedido = null,
      consultada = false,
      consulta = 0;
    let busca, restaurantes, numero, conferir, situacao, emissao, baixar, cancelar;
    if (arcos) {
      busca = campo(dados, "Sigla do restaurante de destino", "text", inicial?.sigla || "");
      restaurantes = sel(dados, "Restaurante de destino", [["", "Selecione o restaurante"]]);
    }
    const alternativa = sel(
      dados,
      "Unidade ou pessoa destinatária",
      [
        [
          "padrao",
          arcos ? "Usar o cadastro do restaurante de destino" : "Usar o cliente do atendimento",
        ],
        ["cadastro", "Escolher outro cliente cadastrado"],
      ],
      inicial?.clienteId ? "cadastro" : "padrao",
    );
    const area = el("div");
    dados.append(area);
    const adquirente = campo(
      area,
      "Buscar destinatário no cadastro",
      "text",
      inicial?.clienteId ? inicial.cliente : "",
    );
    adquirente.id = "adquirente-da-coleta";
    if (inicial?.clienteId) cliente = { id: inicial.clienteId, nome: inicial.cliente, documento: inicial.documento };
    const identidade = el("p");
    identidade.setAttribute("role", "status");
    dados.append(identidade);
    function exibirAdquirente() {
      area.hidden = alternativa.value !== "cadastro";
      const contato = area.hidden ? (arcos ? unidade : o.dados) : cliente;
      identidade.textContent = contato
        ? [contato.nome || contato.cliente || contato.unidade, contato.documento || contato.cnpj]
            .filter(Boolean)
            .join(" · ")
        : "";
    }
    instalarBuscaCliente(adquirente, (c) => {
      cliente = c;
      adquirente.value = c.nome;
      if (!arcos && /arcos dourados|mcdonald/i.test(c.nome || "")) {
        abrir(previa,true,"rede",{clienteId:c.id,cliente:c.nome,documento:c.documento});
        return;
      }
      exibirAdquirente();
    });
    tipo.onchange = () => abrir(previa,true,tipo.value,{clienteId:cliente?.id,cliente:cliente?.nome,documento:cliente?.documento,sigla:busca?.value,unidadeId:unidade?.id,numero:numero?.value,emissao:emissao?.value});
    adquirente.addEventListener("input", () => {
      cliente = null;
      exibirAdquirente();
    });
    alternativa.onchange = exibirAdquirente;
    exibirAdquirente();
    if (previa === true) area.hidden = false;
    if (arcos) {
      numero = campo(
        dados,
        "Número do pedido informado pela Arcos Dourados",
        "text",
        inicial?.pedido?.numero || inicial?.numero || "",
      );
      numero.inputMode = "numeric";
      situacao = el("p");
      situacao.setAttribute("role", "status");
      const existentes = sel(dados, "Pedidos existentes na Central", [["", "Selecione um pedido"]]);
      const opcoesPedido = new Map();
      function selecionado(p) {
        pedido = p;
        consultada = true;
        situacao.textContent = p
          ? "Pedido " +
            p.numero + " · Central #" + p.id +
            " · " +
            (p.restaurante || "") +
            (p.arquivado || p.excluido_em ? " · Arquivado ou excluído. Restaure na Central antes de vincular."
              : p.status === "cancelado" ? " · Este pedido havia sido cancelado. Ao confirmar o destino, será solicitada a autorização para reativá-lo e integrá-lo a esta OS."
              : p.status === "concluido" ? " · Concluído" : " · Será concluído na Central ao confirmar.")
          : "Pedido não encontrado para este restaurante. Informe a data de emissão para cadastrá-lo na Central ao confirmar.";
        emissao.parentElement.hidden = !!p;
        baixar.parentElement.hidden = antecipado || !!p;
        if (cancelar) {
          cancelar.parentElement.hidden = o.dados.destino?.pedido?.id === p?.id;
          cancelar.checked = false;
        }
      }
      async function consultar(termo) {
        if (!unidade) throw Error("Selecione o restaurante de destino.");
        const rodada = ++consulta;
        const params = new URLSearchParams({ unidadeId: unidade.id, tipoDestino:tipoAtual });
        if (termo) params.set("numero", termo);
        const r = await api("/ordens/" + o.id + "/pedido-destino?" + params);
        return rodada === consulta ? r : null;
      }
      async function listarPedidos() {
        const r = await consultar();
        if (!r) return;
        opcoesPedido.clear();
        for (const p of r.pedidos) opcoesPedido.set(String(p.id), p);
        existentes.replaceChildren(
          new Option(
            r.pedidos.length ? "Selecione um pedido" : "Nenhum pedido ativo para este restaurante",
            "",
          ),
          ...r.pedidos.map((p) => new Option(p.numero + " · Central #" + p.id + " · " + (p.restaurante || ""), p.id)),
        );
      }
      existentes.onchange = () => {
        consulta++;
        const p = opcoesPedido.get(existentes.value);
        if (p) {
          numero.value = p.numero;
          selecionado(p);
        } else invalidar();
      };
      conferir = btn("Consultar pedido na Central", async () => {
        if (!numero.value.trim()) throw Error("Informe o número do pedido.");
        invalidar();
        const r = await consultar(numero.value.trim());
        if (r) selecionado(r.pedido);
      });
      dados.append(btn("Listar pedidos do restaurante", listarPedidos), conferir, situacao);
      emissao = campo(dados, "Data de emissão do pedido informado", "date", inicial?.emissao || "");
      baixar = campo(dados, "Concluir o novo pedido também na Central", "checkbox");
      if (o.dados.destino?.pedido && !antecipado)
        cancelar = campo(
          dados,
          "Cancelar o pedido anterior nº " + o.dados.destino.pedido.numero + " se cadastrado nesta coleta",
          "checkbox",
        );
      function invalidar() {
        consulta++;
        pedido = null;
        consultada = false;
        situacao.textContent = "";
        emissao.parentElement.hidden = !antecipado;
        baixar.parentElement.hidden = true;
        baixar.checked = false;
        existentes.value = "";
        if (cancelar) {
          cancelar.checked = false;
          cancelar.parentElement.hidden = true;
        }
      }
      numero.oninput = invalidar;
      let opcoes = [],
        rodadaBusca = 0,
        timer;
      function limparUnidade() {
        rodadaBusca++;
        unidade = null;
        opcoes = [];
        restaurantes.replaceChildren(new Option("Selecione o restaurante", ""));
        existentes.replaceChildren(new Option("Selecione um pedido", ""));
        invalidar();
        exibirAdquirente();
      }
      async function buscarRestaurantes() {
        const rodada = ++rodadaBusca;
        const rows = await api("/unidades?exata=1&busca=" + encodeURIComponent(busca.value.trim()));
        if (rodada !== rodadaBusca || !m.isConnected) return;
        opcoes = rows;
        restaurantes.replaceChildren(
          new Option(rows.length ? "Selecione o restaurante" : "Nenhum restaurante encontrado", ""),
          ...rows.map((u) => new Option(u.unidade + " · " + u.cnpj, u.id)),
        );
        if (rows.length === 1) restaurantes.value = rows[0].id;
        else if (rows.some((u) => u.id === inicial?.unidadeId)) restaurantes.value = inicial.unidadeId;
        restaurantes.onchange();
      }
      restaurantes.onchange = () => {
        unidade = opcoes.find((u) => u.id == restaurantes.value);
        existentes.replaceChildren(new Option("Selecione um pedido", ""));
        invalidar();
        exibirAdquirente();
      };
      busca.oninput = () => {
        clearTimeout(timer);
        limparUnidade();
        if (busca.value.trim())
          timer = setTimeout(
            () => buscarRestaurantes().catch((e) => (situacao.textContent = e.message)),
            220,
          );
      };
      invalidar();
      if (previa === true || antecipado) { emissao.parentElement.hidden = false; baixar.parentElement.hidden = antecipado; if (cancelar) cancelar.parentElement.hidden = false; }
      if (inicial?.sigla && (previa !== true || emJanela)) buscarRestaurantes().catch((e) => (situacao.textContent = e.message));
    }
    m.append(
      btn(
        antecipado ? "Salvar preparação do destino" : "Confirmar destino",
        async () => {
          if (previa === true) return;
          if (arcos && !unidade) throw Error("Selecione o restaurante de destino.");
          const manterPedido = o.dados.destino?.pedido && d?.pedido && String(d.unidadeId) === String(unidade?.id) && numero?.value.trim() === d.pedido.numero;
          if (!antecipado && numero?.value.trim() && !consultada && !manterPedido) {
            const r = await consultar(numero.value.trim());
            if (r) selecionado(r.pedido);
          }
          if (alternativa.value === "cadastro" && !cliente)
            throw Error("Selecione o destinatário nos resultados da busca.");
          if (!antecipado && numero?.value.trim() && !pedido && !manterPedido && !emissao.value)
            throw Error("Informe a data de emissão do pedido para cadastrá-lo na Central.");
          const reativar = !antecipado && pedido?.status === "cancelado";
          if(!antecipado && (pedido?.arquivado || pedido?.excluido_em))throw Error("Restaure o pedido na Central antes de vinculá-lo.");
          if(reativar && !window.confirm("Este pedido #"+pedido.numero+" havia sido cancelado. Deseja reativá-lo e integrá-lo à OS RX-"+o.id+"? O histórico anterior será preservado."))return;
          await acao(o.id, "destino", {
            reativar,
            versao: o.versao,
            preparar: antecipado,
            tipoDestino:tipoAtual,
            unidadeId: unidade?.id,
            clienteId: alternativa.value === "cadastro" ? cliente.id : null,
            numero: arcos ? numero?.value.trim() : undefined,
            pedidoId: pedido?.id || (manterPedido ? d.pedido.id : undefined),
            cadastrar: !!numero?.value.trim() && !pedido && !manterPedido,
            emissao: emissao?.value,
            baixar: !antecipado && (pedido ? pedido.status !== "concluido" : baixar?.checked),
            cancelarAnterior: !antecipado && cancelar?.checked,
          });
          fecha();
          await atualizar(o.id);
        },
        true,
      ),
    );
  }
}

