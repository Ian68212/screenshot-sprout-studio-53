import { api, acao, el, btn, campo, sel, bloco, modal, fecha } from "./ui.js";
import { instalarBuscaCliente } from "./busca-cliente.js?v=1";

export function coleta(root, o, g, atualizar) {
  if (!["Concluída", "Entregue"].includes(o.fase)) return;
  const d = o.dados.destino,
    arcos = ["rede", "franquia"].includes(o.dados.canal);
  const box = bloco(root, "Destino da coleta e faturamento", true);
  if (o.sigla && arcos)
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
    box.append(el("p", "Faturar para · " + d.cliente + " · " + d.documento));
    if (d.pedido)
      box.append(
        el(
          "p",
          "Pedido do McDonald’s · " +
            d.pedido.numero +
            (d.pedido.baixado ? " · Baixado na Central" : ""),
        ),
      );
  } else
    box.append(
      el(
        "p",
        arcos
          ? "Aguardando definição do restaurante, do pedido e da empresa adquirente."
          : "Adquirente do atendimento · " + (o.dados.cliente || "A definir"),
      ),
    );
  if (!(g.receber || g.executar) || (o.fase === "Entregue" && d)) return;
  const temNota = o.documentos?.some(
    (v) => ["NF-e", "NFS-e"].includes(v.tipo) && v.estado !== "Cancelado",
  );
  if (temNota && d) return;
  box.append(btn(d ? "Conferir destino e pedido" : "Definir destino da coleta", abrir, !d));

  function abrir() {
    const m = modal("Destino da coleta e faturamento");
    const dados = el("div");
    m.append(dados);
    let unidade = null,
      cliente = null,
      pedido = null,
      consultada = false,
      consulta = 0;
    let busca, restaurantes, numero, conferir, situacao, emissao, baixar;
    if (arcos) {
      busca = campo(dados, "Sigla do restaurante de destino", "text", d?.sigla || "");
      restaurantes = sel(dados, "Restaurante de destino", [["", "Selecione o restaurante"]]);
    }
    const alternativa = sel(
      dados,
      "Empresa ou pessoa a faturar",
      [
        [
          "padrao",
          arcos ? "Usar o cadastro do restaurante de destino" : "Usar o cliente do atendimento",
        ],
        ["cadastro", "Escolher outro cliente cadastrado"],
      ],
      d?.clienteId ? "cadastro" : "padrao",
    );
    const area = el("div");
    dados.append(area);
    const adquirente = campo(
      area,
      "Buscar adquirente no cadastro",
      "text",
      d?.clienteId ? d.cliente : "",
    );
    adquirente.id = "adquirente-da-coleta";
    if (d?.clienteId) cliente = { id: d.clienteId, nome: d.cliente, documento: d.documento };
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
      exibirAdquirente();
    });
    adquirente.addEventListener("input", () => {
      cliente = null;
      exibirAdquirente();
    });
    alternativa.onchange = exibirAdquirente;
    exibirAdquirente();
    if (arcos) {
      numero = campo(
        dados,
        "Número do pedido informado pela Arcos Dourados",
        "text",
        d?.pedido?.numero || "",
      );
      numero.inputMode = "numeric";
      situacao = el("p");
      situacao.setAttribute("role", "status");
      conferir = btn("Consultar pedido na Central", async () => {
        if (!unidade || !numero.value.trim())
          throw Error("Selecione o restaurante e informe o número do pedido.");
        invalidar();
        const rodada = consulta;
        const r = await api(
          "/ordens/" +
            o.id +
            "/pedido-destino?" +
            new URLSearchParams({ unidadeId: unidade.id, numero: numero.value.trim() }),
        );
        if (rodada !== consulta) return;
        pedido = r.pedido;
        consultada = true;
        situacao.textContent = pedido
          ? "Pedido " + pedido.numero + " · " + (pedido.restaurante || "") + " · " + pedido.status
          : "Pedido não encontrado para este restaurante. Informe a data de emissão para cadastrá-lo na Central ao confirmar.";
        emissao.parentElement.hidden = !!pedido;
        baixar.parentElement.hidden = pedido?.status === "concluido";
      });
      dados.append(conferir, situacao);
      emissao = campo(dados, "Data de emissão do pedido informado", "date");
      baixar = campo(dados, "Dar baixa no pedido inteiro na Central", "checkbox");
      function invalidar() {
        consulta++;
        pedido = null;
        consultada = false;
        situacao.textContent = "";
        emissao.parentElement.hidden = true;
        baixar.parentElement.hidden = true;
        baixar.checked = false;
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
        else if (rows.some((u) => u.id === d?.unidadeId)) restaurantes.value = d.unidadeId;
        restaurantes.onchange();
      }
      restaurantes.onchange = () => {
        unidade = opcoes.find((u) => u.id == restaurantes.value);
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
      if (d?.sigla) buscarRestaurantes().catch((e) => (situacao.textContent = e.message));
    }
    m.append(
      btn(
        "Confirmar destino e faturamento",
        async () => {
          if (arcos && (!unidade || !consultada))
            throw Error("Consulte o pedido do restaurante de destino antes de confirmar.");
          if (alternativa.value === "cadastro" && !cliente)
            throw Error("Selecione o adquirente nos resultados da busca.");
          if (arcos && !pedido && !emissao.value)
            throw Error("Informe a data de emissão do pedido para cadastrá-lo na Central.");
          await acao(o.id, "destino", {
            versao: o.versao,
            unidadeId: unidade?.id,
            clienteId: alternativa.value === "cadastro" ? cliente.id : null,
            numero: numero?.value.trim(),
            pedidoId: pedido?.id,
            cadastrar: arcos && !pedido,
            emissao: emissao?.value,
            baixar: baixar?.checked,
          });
          fecha();
          await atualizar(o.id);
        },
        true,
      ),
    );
  }
}
