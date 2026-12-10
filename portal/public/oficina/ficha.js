import {
  api,
  raiz,
  el,
  btn,
  link,
  campo,
  sel,
  bloco,
  sec,
  tabela,
  moeda,
  acao,
  modal,
  fecha,
  aviso,
} from "./ui.js";
import { galeria } from "./fotos.js?v=os-painel-3d";
import { instalarBuscaCliente } from "./busca-cliente.js?v=1";
import { canais } from "./rede-painel.js?v=1";
export function mapear() {
  const m = modal("Importar unidades por sigla"),
    arq = campo(m, "Planilha XLSX", "file");
  arq.accept = ".xlsx";
  const box = el("div");
  m.append(box);
  let mapa = {},
    assinatura = null;
  async function executar(confirmar = false) {
    if (!arq.files[0]) throw Error("Selecione uma planilha.");
    const f = new FormData();
    f.append("arquivo", arq.files[0]);
    f.append("mapa", JSON.stringify(mapa));
    if (confirmar) f.append("confirmar", assinatura);
    const r = await api("/unidades/importar", f);
    assinatura = r.hash;
    box.replaceChildren();
    if (r.resultado) {
      const x = r.resultado;
      box.append(
        el(
          "p",
          x.inseridos +
            " inseridos · " +
            x.atualizados +
            " atualizados · " +
            x.iguais +
            " inalterados.",
        ),
      );
      return;
    }
    const opts = r.colunas.map((v, i) => [i, String.fromCharCode(65 + i) + " · " + v]);
    mapa = { ...r.mapa };
    for (const [k, n] of Object.entries({
      sigla: "Sigla",
      unidade: "Unidade",
      cnpj: "CNPJ",
      cliente: "Razão social (opcional)",
    })) {
      const s = sel(box, n, k === "cliente" ? [[-1, "Ausente"], ...opts] : opts, r.mapa[k]);
      s.onchange = () => {
        mapa[k] = Number(s.value);
        pendente.disabled = true;
      };
    }
    box.append(
      el(
        "p",
        r.validas +
          " unidades · " +
          r.pendencias.length +
          " linhas para conferência · " +
          r.ambiguas.length +
          " siglas ambíguas",
      ),
      btn("Atualizar prévia", () => executar()),
    );
    tabela(
      box,
      ["Sigla", "Unidade", "CNPJ"],
      r.amostra.map((x) => [x.sigla, x.unidade, x.cnpj]),
    );
    if (r.pendencias.length)
      tabela(
        box,
        ["Linha", "Conferência"],
        r.pendencias.slice(0, 60).map((x) => [x.linha, x.motivo]),
      );
    const pendente = btn("Confirmar importação", () => executar(true), true);
    box.append(pendente);
  }
  arq.onchange = () => {
    assinatura = null;
    mapa = {};
    box.replaceChildren();
  };
  m.insertBefore(
    btn("Ver prévia", () => executar()),
    box,
  );
}
export async function recebimento(root, o, g, abrir) {
  const ent = sec(root, "Recebimento");
  const sigla = campo(ent, "Sigla da unidade", "text", o.sigla);
  const fotos = el("div");
  fotos.append(el("h3", "Registro fotográfico"));
  ent.append(fotos);
  galeria(fotos, o, g.receber || g.executar);
  if (g.receber) {
    const op = bloco(ent, "Identificação e condições de chegada", o.fase === "Rascunho"),
      campos = el("div", null, "recepcao-campos"),
      unidades = sel(campos, "Unidade para conferência", [["", "Origem ainda não identificada"]]);
    ent.insertBefore(op, fotos);
    op.append(campos);
    const canal = sel(
      campos,
      "Tipo de atendimento",
      [["", "Selecione"], ...Object.entries(canais)],
      o.dados.canal,
    );
    const romaneio = campo(campos, "Número do romaneio", "text", o.dados.romaneio);
    const plaqueta = campo(campos, "Plaqueta Rodrinox", "text", o.plaqueta);
    plaqueta.readOnly = true;
    campos.prepend(sigla.parentElement);
    const inputs = {};
    const nomes = {
      cliente: "Cliente / razão social",
      unidade: "Unidade",
      cnpj: "CPF / CNPJ",
      tipo: "Tipo de equipamento",
      modelo: "Marca e modelo",
      serieFabricante: "Número de série do fabricante",
      acessorios: "Acessórios",
      estado: "Estado de chegada",
      avarias: "Avarias",
      observacoes: "Observações internas",
    };
    for (const [k, n] of Object.entries(nomes))
      inputs[k] = campo(
        campos,
        n,
        ["estado", "avarias", "observacoes"].includes(k) ? "area" : "text",
        o.dados[k],
      );
    const prioridade = sel(
      campos,
      "Prioridade",
      ["Normal", "Alta"],
      o.dados.prioridade || "Normal",
    );
    const prazo = campo(campos, "Previsão de entrega", "date", o.dados.prazo);
    const resp = campo(campos, "Responsável atual", "text", o.responsavel),
      conferido = campo(op, "Conferi o cliente e o CPF ou CNPJ", "checkbox");
    conferido.checked = !!o.dados.conferido;
    let clienteId = o.dados.clienteId || null;
    const doc = (v) =>
      String(v || "")
        .replace(/[.\s/-]/g, "")
        .toUpperCase();
    function desvincular() {
      clienteId = null;
      conferido.checked = false;
    }
    inputs.cliente.addEventListener("input", desvincular);
    inputs.cnpj.addEventListener("input", desvincular);
    instalarBuscaCliente(inputs.cliente, (c) => {
      const u = matches.find((u) => u.id == unidades.value);
      if (u && doc(u.cnpj) !== doc(c.documento)) {
        aviso("O documento do cliente difere da unidade. Confira a unidade selecionada.");
        return false;
      }
      clienteId = c.id;
      inputs.cliente.value = c.nome;
      inputs.cnpj.value = c.documento;
      conferido.checked = false;
      aviso("");
      return true;
    });
    const pedidos = sel(campos, "Pedido conferido no romaneio", [["", "Sem pedido confirmado"]]);
    const notaPedido = el("p");
    pedidos.parentElement.append(notaPedido);
    let matches = [],
      rodada = 0;
    function mostrarPedidos() {
      pedidos.parentElement.hidden = canal.value !== "rede";
      const confirmado = o.dados.pedidoRomaneio;
      const mesma = String(o.unidade_id || "") === unidades.value;
      pedidos.replaceChildren(new Option("Sem pedido confirmado", ""));
      if (mesma && confirmado)
        pedidos.add(new Option("Confirmado · " + confirmado.numero, confirmado.id, true, true));
      if (o.pedido) {
        pedidos.disabled = true;
        notaPedido.textContent = "Pedido de origem da Central: " + o.dados.pedidoNumero;
        return;
      }
      const id = unidades.value;
      const n = ++rodada;
      notaPedido.textContent = id ? "" : "Selecione a unidade da sigla do romaneio.";
      if (canal.value !== "rede" || !id) return;
      notaPedido.textContent = "Consultando pedidos possíveis…";
      api("/pedidos-da-unidade?unidade=" + encodeURIComponent(id))
        .then((rows) => {
          if (n !== rodada || unidades.value !== id) return;
          for (const p of rows)
            if (!mesma || p.id != confirmado?.id)
              pedidos.add(new Option("Confirmar pedido " + p.numero, p.id));
          notaPedido.textContent = rows.length
            ? "Possíveis pedidos: " +
              rows.map((p) => p.numero).join(", ") +
              ". Selecione somente após conferir o romaneio."
            : "Nenhum pedido sugerido para esta unidade.";
        })
        .catch((e) => {
          if (n === rodada) notaPedido.textContent = e.message;
        });
    }
    canal.onchange = () => {
      conferido.checked = false;
      mostrarPedidos();
    };
    async function buscar() {
      const consulta = sigla.value.trim();
      const resultados = consulta
        ? await api("/unidades?exata=1&busca=" + encodeURIComponent(sigla.value))
        : [];
      if (consulta !== sigla.value.trim()) return;
      matches = resultados;
      unidades.replaceChildren(
        new Option("Origem ainda não identificada", ""),
        ...matches.map((u) => new Option(u.unidade + " · " + u.cnpj, u.id)),
      );
      if (o.unidade_id && matches.some((u) => u.id === o.unidade_id)) unidades.value = o.unidade_id;
      else if (matches.length === 1) unidades.value = matches[0].id;
      aplicar();
      mostrarPedidos();
    }
    function aplicar() {
      const u = matches.find((u) => u.id == unidades.value);
      if (u) {
        inputs.unidade.value = u.unidade;
        if (doc(inputs.cnpj.value) !== doc(u.cnpj)) clienteId = null;
        if (!clienteId) inputs.cliente.value = u.cliente || u.unidade;
        inputs.cnpj.value = u.cnpj;
      }
    }
    unidades.onchange = () => {
      conferido.checked = false;
      aplicar();
    };
    unidades.addEventListener("change", mostrarPedidos);
    sigla.oninput = () => {
      conferido.checked = false;
      unidades.replaceChildren(new Option("Confira a sigla", ""));
      mostrarPedidos();
    };
    sigla.onchange = () => {
      conferido.checked = false;
      buscar().catch((e) => aviso(e.message));
    };
    if (o.sigla) await buscar();
    else mostrarPedidos();
    const gravar = () =>
      acao(o.id, "ficha", {
        ...Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value])),
        clienteId,
        canal: canal.value,
        romaneio: romaneio.value,
        pedidoRomaneio: pedidos.value || null,
        prioridade: prioridade.value,
        prazo: prazo.value,
        sigla: sigla.value,
        unidadeId: unidades.value || null,
        conferido: conferido.checked,
        responsavel: resp.value,
        versao: o.versao,
      });
    op.append(
      btn(
        "Salvar alterações",
        async () => {
          await gravar();
          await abrir(o.id);
        },
        true,
      ),
    );
    if (o.fase === "Rascunho")
      op.append(
        btn(
          "Confirmar recebimento",
          async () => {
            await gravar();
            await acao(o.id, "etapa", { fase: "Recebida" });
            await abrir(o.id);
          },
          true,
        ),
      );
  }
  if (!g.receber) {
    sigla.readOnly = true;
    for (const [nome, valor] of [
      ["Plaqueta", o.plaqueta],
      ["Acessórios", o.dados.acessorios],
      ["Estado de chegada", o.dados.estado],
      ["Avarias", o.dados.avarias],
      ["Observações", o.dados.observacoes],
    ])
      if (valor) ent.append(el("p", nome + " · " + valor));
  }
  if (o.entrada) ent.append(el("p", "Recebimento confirmado."));
}
export function publicacao(root, o) {
  const anterior = o.publicacao || {};
  const p = bloco(root, "Relatório para o cliente"),
    equip = campo(p, "Equipamento a publicar", "text", anterior.equipamento ?? o.dados.modelo),
    chegada = campo(p, "Como chegou", "area", anterior.chegada ?? o.dados.estado),
    etapa = campo(p, "Etapa pública", "text", anterior.etapa ?? o.fase),
    prox = campo(p, "Diagnóstico e próximos serviços", "area", anterior.proximos),
    fim = campo(p, "Conclusão a publicar", "area", anterior.conclusao);
  const fotos = o.fotos.map((f) => [
    f,
    campo(p, "Publicar foto · " + (f.legenda || f.categoria) + " #" + f.id, "checkbox"),
  ]);
  for (const [f, controle] of fotos)
    controle.checked = anterior.fotos?.some((v) => v.id === f.id) || false;
  const dados = () => ({
    equipamento: equip.value,
    chegada: chegada.value,
    etapa: etapa.value,
    proximos: prox.value,
    conclusao: fim.value,
    fotos: fotos.filter(([, c]) => c.checked).map(([f]) => f.id),
  });
  const endpoint = raiz + "/ordens/" + o.id;
  const previa = async (conteudo, baixar = false) => {
    const r = await fetch(endpoint + "/previa-laudo" + (baixar ? "?baixar=1" : ""), {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Portal": "1" },
      body: JSON.stringify(conteudo),
    });
    if (!r.ok)
      throw Error((await r.json().catch(() => ({}))).erro || "O laudo não pôde ser gerado.");
    return baixar ? r.blob() : r.text();
  };
  p.append(
    btn("Pré-visualizar como cliente", async () => {
      const conteudo = dados(),
        html = await previa(conteudo);
      const m = modal("Prévia do cliente"),
        quadro = el("iframe");
      quadro.className = "previa-laudo-os";
      quadro.title = "Laudo da ordem de serviço";
      quadro.onload = () => {
        const baixar = quadro.contentDocument.querySelector("header a");
        if (!baixar) return;
        baixar.onclick = async (e) => {
          e.preventDefault();
          try {
            const arquivo = URL.createObjectURL(await previa(conteudo, true));
            const a = link("Baixar PDF", arquivo);
            a.download = "OS-RX-" + String(o.id).padStart(6, "0") + ".pdf";
            a.click();
            setTimeout(() => URL.revokeObjectURL(arquivo), 60000);
          } catch (erro) {
            m.querySelector(".erro").textContent = erro.message;
          }
        };
      };
      quadro.srcdoc = html;
      m.append(quadro);
    }),
  );
  function mostrarLink(href) {
    const m = modal("Compartilhar acompanhamento"),
      input = campo(m, "Endereço do cliente", "text", href);
    input.readOnly = true;
    const abrir = link("Ver acompanhamento e baixar PDF", href);
    abrir.target = "_blank";
    abrir.rel = "noopener noreferrer";
    m.append(
      abrir,
      btn("Copiar endereço", () => navigator.clipboard.writeText(href)),
    );
  }
  const publicado = btn("Ver link do cliente", () => mostrarLink(o.publicacao.url));
  publicado.hidden = !o.publicacao?.url;
  const pub = async (substituir = false) => {
    const r = await acao(o.id, "publicacao", { ...dados(), substituir });
    o.publicacao = { ...r.dados, url: r.url };
    publicado.hidden = false;
    mostrarLink(r.url);
  };
  p.append(
    btn("Compartilhar ou atualizar acompanhamento", () => pub(), true),
    publicado,
    btn("Substituir link", () => pub(true)),
    btn("Revogar acesso", async () => {
      await acao(o.id, "publicacao", { revogar: true });
      o.publicacao = null;
      publicado.hidden = true;
      aviso("Acesso do cliente revogado.");
    }),
  );
  p.append(link("Baixar último PDF publicado", raiz + "/ordens/" + o.id + "/pdf"));
}
