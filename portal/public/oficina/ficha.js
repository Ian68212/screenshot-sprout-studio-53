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
    const plaqueta = campo(campos, "Plaqueta Rodrinox", "text", o.plaqueta);
    plaqueta.readOnly = true;
    campos.prepend(sigla.parentElement);
    const inputs = {};
    const nomes = {
      cliente: "Cliente / razão social",
      unidade: "Unidade",
      cnpj: "CNPJ",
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
      conferido = campo(op, "Conferi o cliente e o CNPJ", "checkbox");
    conferido.checked = !!o.dados.conferido;
    let matches = [];
    async function buscar() {
      matches = sigla.value.trim()
        ? await api("/unidades?exata=1&busca=" + encodeURIComponent(sigla.value))
        : [];
      unidades.replaceChildren(
        new Option("Origem ainda não identificada", ""),
        ...matches.map((u) => new Option(u.unidade + " · " + u.cnpj, u.id)),
      );
      if (o.unidade_id && matches.some((u) => u.id === o.unidade_id)) unidades.value = o.unidade_id;
      else if (matches.length === 1) unidades.value = matches[0].id;
      aplicar();
    }
    function aplicar() {
      const u = matches.find((u) => u.id == unidades.value);
      if (u) {
        inputs.unidade.value = u.unidade;
        inputs.cliente.value = u.cliente || u.unidade;
        inputs.cnpj.value = u.cnpj;
      }
    }
    unidades.onchange = () => {
      conferido.checked = false;
      aplicar();
    };
    sigla.onchange = () => {
      conferido.checked = false;
      buscar().catch((e) => aviso(e.message));
    };
    if (o.sigla) await buscar();
    const gravar = () =>
      acao(o.id, "ficha", {
        ...Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value])),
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
  p.append(
    btn("Pré-visualizar como cliente", () => {
      const m = modal("Prévia do cliente"),
        d = dados();
      for (const v of [
        o.dados.cliente,
        o.plaqueta,
        d.equipamento,
        d.chegada,
        d.etapa,
        d.proximos || "Aguardando diagnóstico técnico",
        d.conclusao,
      ])
        if (v) m.append(el("p", v));
      for (const f of d.fotos) {
        const img = el("img", null, "grande");
        img.src = raiz + "/ordens/" + o.id + "/fotos/" + f;
        m.append(img);
      }
    }),
  );
  const pub = async (substituir = false) => {
    const r = await acao(o.id, "publicacao", { ...dados(), substituir });
    if (r.token) {
      const url = new URL("cliente.html", location.href);
      url.hash = r.token;
      const m = modal("Compartilhar acompanhamento"),
        input = campo(m, "Endereço do cliente", "text", url.href);
      input.readOnly = true;
      m.append(
        link("Ver acompanhamento e baixar PDF", url.href),
        btn("Copiar endereço", () => navigator.clipboard.writeText(url.href)),
      );
    } else aviso("Publicação atualizada no mesmo endereço.");
  };
  p.append(
    btn("Compartilhar ou atualizar acompanhamento", () => pub(), true),
    btn("Substituir link", () => pub(true)),
    btn("Revogar acesso", async () => {
      await acao(o.id, "publicacao", { revogar: true });
      aviso("Acesso do cliente revogado.");
    }),
  );
  p.append(link("Baixar último PDF publicado", raiz + "/ordens/" + o.id + "/pdf"));
}
