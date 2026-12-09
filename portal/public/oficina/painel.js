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
import { galeria } from "./fotos.js";
import { operacao } from "./operacao.js";
const params = new URLSearchParams(location.search),
  mod = params.get("modulo") || "ordem-servico",
  root = document.querySelector("#tela"),
  nav = document.querySelector("#atalhos");
const nomes = {
  "ordem-servico": "Ordem de Serviço",
  "emissao-notas": "Emissão de Notas",
  "contas-pagar": "Contas a Pagar",
  "contas-receber": "Contas a Receber",
  "estoque-local": "Estoque",
  almoxarifado: "Almoxarifado",
};
let g,
  roteiro,
  pagina = 1,
  busca = "",
  fase = "",
  resp = "";
const rotulo = (id) => "RX-" + String(id).padStart(7, "0");
function rota(id) {
  const url = new URL(location.href);
  url.searchParams.delete("pedido");
  url.searchParams.delete("chamado");
  if (id) url.searchParams.set("os", id);
  else url.searchParams.delete("os");
  history.replaceState(null, "", url);
}
async function novo(b) {
  const r = await api("/ordens", { ...b, chave: crypto.randomUUID() });
  if (document.querySelector("#modal").open) fecha();
  return abrir(r.id);
}
function receber() {
  const m = modal("Receber equipamento");
  const plaqueta = campo(m, "Plaqueta Rodrinox, se a máquina já passou pela oficina");
  m.append(btn("Abrir recebimento", () => novo({ plaqueta: plaqueta.value }), true));
}
function mapear() {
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
async function lista() {
  rota(null);
  root.replaceChildren();
  nav.replaceChildren();
  if (g.receber)
    nav.append(
      btn("Receber equipamento", () => novo({}), true),
      btn("Receber máquina com plaqueta existente", receber),
    );
  if (g.configurar) nav.append(btn("Importar siglas", mapear));
  if (mod === "emissao-notas" && g.emitir && g.emissorAdministrativo)
    nav.append(link("Testar NFS-e de Jundiaí", "/colaborador/historico-empresarial.html#nfse-homologacao"));
  if (mod === "contas-pagar" || mod === "contas-receber") {
    const s = sec(root, nomes[mod] + " por OS"),
      ts = await api("/titulos/" + mod);
    tabela(
      s,
      ["OS", "Cliente / fornecedor", "Documento", "Vencimento", "Saldo"],
      ts.map((t) => [
        btn("RX-" + t.os, () => abrir(t.os)),
        t.pessoa,
        t.numero,
        t.data,
        moeda(t.saldo),
      ]),
    );
  }
  if (mod === "estoque-local") {
    const p = sec(root, "Saldos por depósito"),
      termo = campo(p, "Produto ou código"),
      box = el("div");
    async function carregar() {
      const saldos = await api("/materiais?busca=" + encodeURIComponent(termo.value));
      box.replaceChildren();
      tabela(
        box,
        ["Código", "Produto", "Depósito", "Saldo"],
        saldos.map((x) => [x.codigo, x.nome, x.deposito, x.saldo]),
      );
    }
    p.append(btn("Buscar saldo", carregar), box);
    await carregar();
  }
  const filtro = sec(root, "Ordens da oficina"),
    l = el("div", null, "linha");
  filtro.append(l);
  const b = campo(l, "OS, plaqueta, sigla ou unidade", "search", busca),
    f = sel(l, "Etapa", [["", "Todas"], ...roteiro], fase),
    r = campo(l, "Responsável", "search", resp);
  l.append(
    btn("Buscar", () => {
      busca = b.value;
      fase = f.value;
      resp = r.value;
      pagina = 1;
      return lista();
    }),
  );
  const rows = await api(
    "/ordens?" + new URLSearchParams({ busca, fase, responsavel: resp, pagina }),
  );
  const grid = el("div", null, "grade");
  filtro.append(grid);
  for (const o of rows) {
    const c = el("article");
    c.append(
      btn("OS RX-" + o.id, () => abrir(o.id), true),
      el(
        "p",
        [o.modelo, o.unidade || o.sigla || "Origem ainda não identificada"]
          .filter(Boolean)
          .join(" · "),
      ),
      el("b", rotulo(o.maquina), "etiqueta"),
      el("p", [o.fase, o.espera, o.responsavel].filter(Boolean).join(" · ")),
    );
    grid.append(c);
  }
  if (!rows.length) filtro.append(el("p", "Nenhuma OS da oficina nesta consulta."));
  if (pagina > 1)
    filtro.append(
      btn("Anterior", () => {
        pagina--;
        return lista();
      }),
    );
  if (rows.length === 50)
    filtro.append(
      btn("Próxima", () => {
        pagina++;
        return lista();
      }),
    );
  if (g["ordem-servico"]) {
    const hist = bloco(root, "Ordens anteriores importadas"),
      input = campo(hist, "Número da OS anterior"),
      out = el("div");
    hist.append(
      btn("Buscar no histórico", async () => {
        const rows = await api("/historico?busca=" + encodeURIComponent(input.value));
        out.replaceChildren();
        for (const x of rows) out.append(btn("OS " + x.numero, () => verHistorica(x)));
        if (!rows.length) out.textContent = "Nenhuma OS importada encontrada.";
      }),
      out,
    );
  }
  if (g.configurar) {
    const s = bloco(root, "Configurar acompanhamento"),
      f = campo(s, "Etapas em ordem, uma por linha", "area", roteiro.join("\n"));
    s.append(
      btn("Salvar etapas", async () => {
        const r = await api("/roteiro", {
          fases: f.value
            .split(/\n/)
            .map((s) => s.trim())
            .filter(Boolean),
        });
        roteiro = r.fases;
        await lista();
      }),
    );
  }
}
async function verHistorica(x) {
  const m = modal("OS anterior " + x.numero),
    d = await api("/historico/" + x.id);
  m.append(el("p", [d.equipamento, d.serie, d.cliente].filter(Boolean).join(" · ")));
  for (const a of d.anexos)
    m.append(link(a.nome, raiz + "/historico/" + x.id + "/anexos/" + a.id), el("br"));
  if (g.receber) m.append(btn("Acompanhar esta OS na oficina", () => novo({ origem: x.id }), true));
}
async function abrir(id) {
  const o = await api("/ordens/" + Number(id));
  rota(o.id);
  nav.replaceChildren(btn("Voltar às ordens", lista));
  root.replaceChildren();
  const s = sec(root, "OS RX-" + o.id);
  s.append(
    el("b", o.plaqueta, "etiqueta"),
    el(
      "p",
      [
        o.fase,
        o.espera,
        o.sigla,
        o.dados.unidade || o.dados.cliente || "Origem ainda não identificada",
        o.responsavel,
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  );
  if (o.pedido) s.append(el("p", "Pedido " + (o.dados.pedidoNumero || o.pedido)));
  if (o.chamado)
    s.append(
      link(
        "Abrir chamado " + (o.dados.chamadoProtocolo || o.chamado),
        "/colaborador/assistencia-tecnica?chamado=" + o.chamado,
      ),
    );
  if (o.origem_id)
    s.append(
      btn("Ver registro original", () =>
        verHistorica({ id: o.origem_id, numero: o.dados.numeroOrigem }),
      ),
    );
  if (g["ordem-servico"]) {
    const ent = sec(root, "Recebimento");
    const sigla = campo(ent, "Sigla da unidade", "text", o.sigla);
    const fotos = el("div");
    ent.append(fotos);
    galeria(fotos, o, g.receber || g.executar);
    if (g.receber) {
      const op = bloco(ent, "Identificação e condições de chegada", o.fase === "Rascunho"),
        unidades = sel(op, "Unidade para conferência", [["", "Origem ainda não identificada"]]);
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
          op,
          n,
          ["estado", "avarias", "observacoes"].includes(k) ? "area" : "text",
          o.dados[k],
        );
      const resp = campo(op, "Responsável atual", "text", o.responsavel),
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
        if (o.unidade_id && matches.some((u) => u.id === o.unidade_id))
          unidades.value = o.unidade_id;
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
          sigla: sigla.value,
          unidadeId: unidades.value || null,
          conferido: conferido.checked,
          responsavel: resp.value,
          versao: o.versao,
        });
      op.append(
        btn(
          "Salvar identificação",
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
    if (o.entrada) ent.append(el("p", "Recebimento confirmado."));
  }
  if (g.executar && o.fase !== "Entregue" && o.fase !== "Rascunho") {
    const t = bloco(root, "Atualizar etapa da oficina"),
      p = sel(t, "Etapa", [o.fase, roteiro[roteiro.indexOf(o.fase) + 1]].filter(Boolean)),
      esp = sel(
        t,
        "Espera",
        [["", "Em andamento"], "Aguardando peça", "Aguardando aprovação"],
        o.espera,
      );
    const result = campo(t, "Resultado do teste (na conclusão)"),
      cond = campo(t, "Condição final"),
      valor = campo(t, "Preço final a cobrar (R$)");
    t.append(
      btn(
        "Registrar andamento",
        async () => {
          await acao(o.id, "etapa", {
            fase: p.value,
            espera: esp.value,
            resultado: result.value,
            condicao: cond.value,
            precoFinal: valor.value,
          });
          await abrir(o.id);
        },
        true,
      ),
    );
  }
  await operacao(root, o, g, () => abrir(o.id));
  if (g.publicar) publicacao(o);
  if (g["ordem-servico"]) {
    const hist = bloco(root, "Histórico da máquina");
    for (const v of o.visitas)
      hist.append(btn("OS RX-" + v.id + " · " + v.fase, () => abrir(v.id)));
    tabela(
      hist,
      ["Data", "Ação", "Registrado por"],
      o.historico.map((e) => [e.criado_em, e.tipo, e.nome]),
    );
  }
}
function publicacao(o) {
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
async function iniciar() {
  const a = await api("/acesso");
  g = a.acoes;
  roteiro = a.fases;
  document.querySelector("#titulo").textContent = nomes[mod] || "Oficina";
  if (!g[mod]) throw Error("Acesso a este módulo não autorizado.");
  if (params.get("os")) return abrir(params.get("os"));
  for (const origem of ["pedido", "chamado"])
    if (params.get(origem)) {
      const id = Number(params.get(origem));
      const r = await api("/vinculo/" + origem + "/" + id);
      if (r.id) return abrir(r.id);
      const s = sec(root, "Vincular " + origem + " #" + id);
      if (g.receber)
        s.append(btn("Receber equipamento deste " + origem, () => novo({ [origem]: id }), true));
      return;
    }
  return lista();
}
iniciar().catch((e) => aviso(e.message));
