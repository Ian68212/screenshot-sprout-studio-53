import { anexarNota } from "./anexar-nota.js?v=2";
import { acao, api, btn, campo, el, fecha, link, modal, moeda, tabela } from "./ui.js";

const emissor = "/colaborador/api/erp-historico/fiscal/producao";
const notas = (o) =>
  o.documentos.filter((d) => ["NF-e", "NFS-e"].includes(d.tipo) && d.estado !== "Cancelado");
const autorizada = (d) => d.estado === "Autorizado" && !!d.protocolo;
const arcos = (o) => ["rede", "franquia"].includes(o.dados.canal);

async function nfe(path, body) {
  const r = await fetch(emissor + path, {
    method: body ? "POST" : "GET",
    body,
    cache: "no-store",
    credentials: "same-origin",
    headers: { "X-Portal": "1" },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.erro || "O emissor fiscal respondeu com HTTP " + r.status + ".");
  return d;
}

export function finalizarEntrega(o, abrirFinanceiro, atualizar) {
  const m = modal("Finalizar entrega"),
    docs = notas(o);
  const concluir = async (finalizacao, motivo = "") => {
    await acao(o.id, "etapa", { fase: "Entregue", finalizacao, motivo });
    fecha();
    await atualizar(o.id);
  };
  if (arcos(o) && !o.dados.destino?.pedido) {
    m.append(el("p", "Confirme o destino, o adquirente e o pedido antes de finalizar a entrega."));
    return m.append(
      btn(
        "Conferir destino da coleta",
        () => {
          fecha();
          return abrirFinanceiro();
        },
        true,
      ),
    );
  }
  if (docs.some(autorizada) && docs.filter((d) => d.chave_oficial).every(autorizada)) {
    m.append(el("p", "Nota fiscal autorizada. Confirme a saída do equipamento."));
    m.append(btn("Registrar entrega com nota", () => concluir("com-nota"), true));
    return;
  }
  m.append(
    btn(
      docs.some((d) => d.chave_oficial) ? "Conferir nota fiscal" : "Emitir nota fiscal",
      () => {
        fecha();
        return abrirFinanceiro();
      },
      true,
    ),
  );
  if (docs.some((d) => d.chave_oficial || autorizada(d))) {
    m.append(el("p", "Consulte a autorização da nota vinculada antes de registrar a saída."));
    return;
  }
  const motivo = campo(m, "Motivo da finalização sem nota", "area");
  motivo.maxLength = 500;
  m.append(
    btn("Finalizar sem emitir nota", async () => {
      if (!motivo.value.trim()) throw Error("Informe o motivo da finalização sem nota.");
      await concluir("sem-nota", motivo.value.trim());
    }),
  );
}

export function faturamentoDaColeta(parent, o, g, atualizar) {
  if (!g.emitir) return;
  if (!["Concluída", "Entregue"].includes(o.fase)) {
    parent.append(
      el("p", "A emissão e a vinculação da nota principal ficam disponíveis em Aguardando coleta."),
    );
    return;
  }
  if (arcos(o) && !o.dados.destino?.pedido) {
    parent.append(
      el("p", "Confirme o adquirente e o pedido na seção Destino da coleta e faturamento."),
    );
    return;
  }
  parent.append(btn("Anexar nota principal já emitida", () => anexarNota(o, atualizar)));


  if (!g.emissorAdministrativo) {
    parent.append(el("p", "Um administrador com permissão de emissão pode autorizar a NF-e."));
    return;
  }
  const saldo = new Map(
    o.documentos
      .filter((d) => d.tipo === "Remessa" && d.estado !== "Cancelado")
      .map((d) => [d.id, new Map(d.dados.itens.map((i) => [i.codigo, i.qtd]))]),
  );
  for (const d of o.documentos.filter((d) => d.tipo === "Retorno" && autorizada(d))) {
    const rem = saldo.get(d.dados.origem);
    if (rem)
      for (const item of d.dados.itens)
        rem.set(item.codigo, (rem.get(item.codigo) || 0) - item.qtd);
  }
  if ([...saldo.values()].some((rem) => [...rem.values()].some((qtd) => qtd > 0)))
    parent.append(
      el("p", "Autorize o retorno das remessas registradas antes de emitir a nota principal."),
    );
  else
    parent.append(
      btn("Emitir nota de serviço (NFS-e)", () => emitirServico(o, atualizar), true),
      btn("Emitir nota de produto (NF-e)", () => prepararNfe(o, atualizar), true),
    );
}

export function prepararNfe(o, atualizar, anterior, retorno) {
  const m = modal(
      anterior
        ? "Corrigir XML da NF-e"
        : retorno
          ? "Emitir NF-e de retorno"
          : "Preparar NF-e oficial",
    ),
    adquirente = o.dados.destino || { cliente: o.dados.cliente, documento: o.dados.cnpj };
  if (retorno) {
    const r = o.documentos.find((doc) => doc.id === retorno);
    const entrada = o.documentos.find((doc) => doc.id === r?.dados.origem);
    m.append(
      el(
        "p",
        ["Remessa", entrada?.dados.numero, entrada?.dados.pessoa, entrada?.dados.remetente]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    if (entrada?.dados.chaveEntrada)
      m.append(el("p", "Chave da remessa " + entrada.dados.chaveEntrada));
  } else m.append(el("p", [adquirente.cliente, adquirente.documento].filter(Boolean).join(" · ")));
  const produtos = new Map(),
    chave = crypto.randomUUID();
  if (!anterior && !retorno) {
    const grupo = el("div"),
      escolhidos = el("ul");
    m.append(grupo);
    const termo = campo(grupo, "Buscar produto cadastrado", "search");
    const resultados = el("div");
    grupo.append(
      btn("Buscar produtos", async () => {
        const busca = termo.value.trim();
        if (!busca) throw Error("Informe o nome ou código do produto.");
        const rows = await api("/equipamentos/produtos?busca=" + encodeURIComponent(busca));
        resultados.replaceChildren(
          ...rows.map((p) =>
            btn(p.codigo + " · " + p.nome, () => {
              if (produtos.has(p.id)) return;
              produtos.set(p.id, p);
              const li = el("li", p.codigo + " · " + p.nome + " ");
              li.append(
                btn("Remover", () => {
                  produtos.delete(p.id);
                  li.remove();
                }),
              );
              escolhidos.append(li);
            }),
          ),
        );
        if (!rows.length) resultados.textContent = "Nenhum produto localizado.";
      }),
      resultados,
      escolhidos,
    );
  }
  const xml = campo(m, "XML fiscal da operação (NF-e 4.00 sem assinatura)", "file");
  xml.accept = ".xml";
  const forma = anterior || retorno ? null : campo(m, "Forma de pagamento");
  const datas =
    anterior || retorno ? null : campo(m, "Vencimentos (um por linha, AAAA-MM-DD)", "area");
  m.append(
    btn(
      "Salvar rascunho e revisar",
      async () => {
        if (!xml.files[0]) throw Error("Selecione o XML fiscal conferido da operação.");
        const body = new FormData();
        body.append("nota", xml.files[0]);
        const pedido = { os: o.id, chave, retorno };
        if (anterior) body.append("substituir", anterior.hash);
        else if (!retorno) {
          pedido.forma = forma.value;
          pedido.parcelas = datas.value
            .split(/\n/)
            .map((data) => data.trim())
            .filter(Boolean)
            .map((data) => ({ data }));
          pedido.produtos = [...produtos.keys()];
        }
        body.append("oficina", JSON.stringify(pedido));
        const r = await nfe("/rascunhos", body);
        const nota = await nfe("/notas/" + r.chave);
        await atualizar(o.id);
        revisarNfe(
          o,
          { id: r.documentoOficina, chave_oficial: r.chave, tipo: retorno ? "Retorno" : "NF-e" },
          atualizar,
          nota,
        );
      },
      true,
    ),
  );
}

export async function revisarNfe(o, doc, atualizar, nota) {
  const n = nota || (await nfe("/notas/" + doc.chave_oficial)),
    m = modal("NF-e · produção SEFAZ-SP");
  m.append(
    el(
      "p",
      "Nº " + n.numero + " · série " + n.serie + " · " + n.destinatario + " · " + n.documento,
    ),
    el("p", n.natureza + " · " + moeda(Math.round(Number(n.valor) * 100))),
    el("p", "Chave " + n.chave),
  );
  tabela(
    m,
    ["Itens do XML"],
    n.itens.map((nome) => [nome]),
  );
  const retorno = el(
    "p",
    [n.estado, n.motivo, n.protocolo && "Protocolo " + n.protocolo].filter(Boolean).join(" · "),
  );
  retorno.setAttribute("role", "status");
  const arquivo = link(
    n.protocolo ? "Baixar XML com protocolo" : "Baixar XML para conferir tributos e itens",
    emissor + "/notas/" + n.chave + "/xml",
  );
  m.append(retorno, arquivo);
  if (n.estado === "cancelada") {
    m.append(
      btn("Atualizar cancelamento na OS", async () => {
        await acao(o.id, "conciliar", { doc: doc.id, chaveFiscal: n.chave });
        fecha();
        await atualizar(o.id);
      }),
    );
    return;
  }
  if (n.protocolo && ["100", "150"].includes(n.codigo)) {
    m.append(
      btn(
        "Confirmar autorização na OS",
        async () => {
          await acao(o.id, "conciliar", { doc: doc.id, chaveFiscal: n.chave });
          fecha();
          await atualizar(o.id);
        },
        true,
      ),
    );
    return;
  }
  if (o.fase !== "Concluída" && !(o.fase === "Entregue" && doc.tipo === "NF-e")) return;
  if (["rascunho", "rejeitada"].includes(n.estado))
    m.append(
      btn("Corrigir XML", () =>
        prepararNfe(o, atualizar, n, doc.tipo === "Retorno" ? doc.id : undefined),
      ),
    );
  const cert = campo(m, "Certificado A1", "file"),
    senha = campo(m, "Senha do A1", "password");
  cert.accept = ".pfx,.p12";
  senha.autocomplete = "off";
  async function autorizar(op) {
    if (!cert.files[0] || !senha.value)
      throw Error("Selecione o certificado A1 e informe a senha.");
    if (
      op === "autorizar" &&
      !confirm("Autorizar uma NF-e real na SEFAZ-SP para " + n.destinatario + "?")
    )
      return;
    const body = new FormData();
    body.append("certificado", cert.files[0]);
    body.append("senha", senha.value);
    body.append("chave", n.chave);
    body.append("hash", n.hash);
    senha.value = "";
    const r = await nfe("/operar/" + op, body);
    retorno.textContent = [r.codigo, r.mensagem, r.protocolo].filter(Boolean).join(" · ");
    await acao(o.id, "conciliar", { doc: doc.id, chaveFiscal: n.chave });
    await atualizar(o.id);
    await revisarNfe(o, doc, atualizar);
  }
  if (n.estado !== "rascunho")
    m.append(btn("Consultar protocolo na SEFAZ", () => autorizar("consultar")));
  if (["rascunho", "pendente", "em_consulta"].includes(n.estado))
    m.append(btn("Autorizar NF-e em produção", () => autorizar("autorizar"), true));
}

export function emitirServico(o, atualizar, doc) {
  const m = modal(doc ? "Consultar NFS-e no GissOnline" : "Emitir NFS-e pelo GissOnline de Jundiaí");
  const destino = o.dados.destino || {cliente:o.dados.cliente,documento:o.dados.cnpj};
  m.append(el("p", [o.protocolo, destino.cliente,destino.documento].filter(Boolean).join(" · ")));
  let lote, forma, datas;
  if (!doc) {
    lote = campo(m,"Lote GissOnline 2.04 com um RPS (XML sem assinatura)","file");
    lote.accept=".xml";
    forma=campo(m,"Forma de pagamento");
    datas=campo(m,"Vencimentos (um por linha, AAAA-MM-DD)","area");
  }
  const cert=campo(m,"Certificado A1","file"), senha=campo(m,"Senha do A1","password");
  cert.accept=".pfx,.p12";
  senha.autocomplete="off";
  const mensagem=el("p");
  mensagem.setAttribute("role","status");
  const enviar = btn(doc ? "Consultar NFS-e" : "Autorizar NFS-e em produção",async()=>{
    if (!cert.files[0] || !senha.value || (!doc && !lote.files[0])) throw Error("Preencha o certificado, a senha e os arquivos solicitados.");
    if (!doc && !confirm("Emitir uma NFS-e real em Jundiaí para "+destino.cliente+"?")) return;
    const consultar = async documento => {
      const dados=new FormData();
      dados.append("certificado",cert.files[0]);
      dados.append("senha",senha.value);
      if (documento) dados.append("doc",documento);
      else {
        dados.append("arquivo",lote.files[0]);
        dados.append("forma",forma.value);
        dados.append("vencimentos",datas.value);
      }
      return api("/ordens/"+o.id+"/giss",dados);
    };
    enviar.disabled=true;
    try {
      let resultado=await consultar(doc);
      if (!doc && resultado.doc && ["Recebido","Aguardando confirmação"].includes(resultado.estado)) {
        mensagem.textContent="Lote recebido. Consultando a autorização em Jundiaí…";
        resultado=await consultar(resultado.doc);
      }
      mensagem.textContent=resultado.mensagem || resultado.estado;
      if (resultado.estado!=="Autorizado" && resultado.estado!=="Recusado") mensagem.append(" Consulte este RPS novamente na OS.");
    } finally {
      senha.value="";
      await atualizar(o.id);
      if (doc) enviar.disabled=false;
    }
  },true);
  m.append(enviar,mensagem);
}
