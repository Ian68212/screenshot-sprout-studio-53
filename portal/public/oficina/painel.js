import { galeria } from "./fotos.js?v=camera-recebimento-1";
import { ETPM } from "./evidencias.js";
import { comprovantes, retirar } from "./entregas.js?v=retirada-cabecalho-1";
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
import { mapear, publicacao, recebimento } from "./ficha.js?v=recebimento-rapido-catalogo-20261217";
import { coleta } from "./destino.js?v=reabrir-coleta-1";
import { operacao } from "./operacao.js?v=remessa-pdf-20261215";
import { catalogoEstoque } from "./catalogo.js?v=recebimento-rapido-catalogo-20261217";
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
  if (!window.confirm("Deseja abrir uma nova OS?")) return null;
  const r = await api("/ordens", { ...b, chave: crypto.randomUUID() });
  if (document.querySelector("#modal").open) fecha();
  return abrir(r.id);
}
function receber() {
  const m = modal("Receber equipamento");
  const plaqueta = campo(m, "Plaqueta Rodrinox, se a máquina já passou pela oficina");
  m.append(btn("Abrir recebimento", () => novo({ plaqueta: plaqueta.value }), true));
}
async function lista() {
  rota(null);
  root.replaceChildren();
  nav.replaceChildren();
  if(["contas-pagar","contas-receber","estoque-local","almoxarifado","emissao-notas"].includes(mod)){
    const estoque=["estoque-local","almoxarifado"].includes(mod);
    const atalho=link(estoque?"Estoque industrial e compras":"Financeiro de produção","/colaborador/industrial/index.html#"+(estoque?"Materiais":"Financeiro"));
    atalho.href="/colaborador/oficial/?abrir=industrial&secao="+encodeURIComponent(estoque?"Materiais":"Financeiro");
    atalho.onclick=event=>{
      event.preventDefault();
      const secao=estoque?"Materiais":"Financeiro";
      try{if(window.top!==window&&window.top.rpOpenIndustrial?.(secao))return;}catch{}
      let dest="/colaborador/oficial/";
      try{const p=window.top.location.pathname.replace(/\/$/,"")+"/";if(["/colaborador/oficial/","/colaborador/homologacao/","/colaborador/painel/oficial/","/colaborador/painel/homologacao/"].includes(p))dest=p;}catch{}
      window.top.location.href=dest+"?abrir=industrial&secao="+encodeURIComponent(secao);
    };
    nav.append(atalho);
  }
  if (g.receber)
    nav.append(
      btn("Receber equipamento", () => novo({}), true),
      btn("Receber máquina com plaqueta existente", receber),
    );
  if (g.configurar) nav.append(btn("Importar siglas", mapear));
  if (mod === "emissao-notas" && g.emitir && g.emissorAdministrativo)
    nav.append(
      link("Testar NFS-e de Jundiaí", "/colaborador/historico-empresarial.html#nfse-homologacao"),
    );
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
  if(mod==="contas-pagar"){
    const s=sec(root,"Contas a Pagar · Gestão de Alimentação");
    s.append(el("p","Fechamentos com nota fiscal e boleto recebidos. Registre aqui o pagamento efetivamente realizado; o portal do restaurante será atualizado."));
    try{
      const ts=await api("/titulos-alimentacao");
      const doc=(t,tipo,rotulo)=>{const a=link(rotulo,raiz+"/titulos-alimentacao/"+encodeURIComponent(t.id)+"/"+tipo);a.target="_blank";a.rel="noopener";return a;};
      const pagar=t=>{
        const m=modal("Registrar pagamento · "+t.numero);
        m.append(el("p",t.pessoa+" · Saldo: "+moeda(t.saldo)+" · Vencimento: "+t.data));
        const dia=campo(m,"Data efetiva do pagamento","date",new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
        const conta=campo(m,"Conta financeira utilizada");
        const valor=campo(m,"Valor pago (R$)","text",(Number(t.saldo)/100).toFixed(2).replace(".",","));
        const comprovante=campo(m,"Comprovante de pagamento (PDF)","file");comprovante.accept="application/pdf";
        m.append(btn("Confirmar pagamento",async()=>{
          const f=comprovante.files[0];if(!f||!dia.value||!conta.value.trim()||!valor.value.trim())throw Error("Informe data, conta, valor e comprovante em PDF.");
          if(f.size>5*1024*1024)throw Error("Limite de 5 MB.");
          if(!confirm("Confirma o pagamento efetivamente realizado?"))return;
          const form=new FormData();form.append("arquivo",f);form.append("data",dia.value);form.append("conta",conta.value.trim());form.append("valor",valor.value.trim());
          await api("/titulos-alimentacao/"+t.id+"/pagar",form);fecha();await lista();aviso("Pagamento registrado e sincronizado com o restaurante.");
        },true));
      };
      tabela(s,["Fornecedor","Documento","Vencimento","Valor total","Saldo","Situação","Nota fiscal","Boleto","Comprovante / ação"],ts.map(t=>[t.pessoa,t.numero,t.data,moeda(t.total),moeda(t.saldo),t.status==="pago"?"Pagamento comprovado":t.saldo===0?"Baixado · falta comprovante":"Aguardando pagamento",t.tem_nf?doc(t,"nf","Visualizar NF"):"—",t.tem_boleto?doc(t,"boleto","Visualizar boleto"):"—",t.tem_comprovante?doc(t,"pagamento","Ver comprovante"):g.pagar?btn(t.saldo===0?"Anexar comprovante":"Registrar pagamento",()=>pagar(t),true):"—"]));
    }catch(e){s.append(el("p","Financeiro de alimentação indisponível: "+e.message));}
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
    nav.prepend(btn("Catálogo de EPIs", () =>
      window.fichasEpi.abrirEstoque(() => carregar().catch(e => aviso(e.message))), true));
    p.append(btn("Buscar saldo", carregar), box);
    await carregar();
    await catalogoEstoque(sec(root, "Catálogo de equipamentos"));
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
  if (o.pedido)
    s.append(el("p", "Pedido que originou a OS · " + (o.dados.pedidoNumero || o.pedido)));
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
    coleta(root, o, g, abrir);
    await recebimento(root, o, g, abrir);
  }
  comprovantes(root, o);
  if (o.fase === ETPM) {
    const fotosFinais = el("section");
    fotosFinais.append(el("h3", ETPM));
    root.append(fotosFinais);
    galeria(fotosFinais, o, g.executar && o.fase===ETPM, { pos:true });
  }
  if (g.executar && o.fase === "Concluída")
    root.append(btn("Finalizar entrega", () => retirar(o, abrir), true));
  if (g.executar && !["Entregue", "Rascunho", "Concluída"].includes(o.fase)) {
    const t = bloco(root, "Atualizar etapa da oficina"),
      p = sel(t, "Etapa", [o.fase, roteiro[roteiro.indexOf(o.fase) + 1]].filter(Boolean)),
      esp = sel(
        t,
        "Espera",
        [["", "Em andamento"], "Aguardando peça", "Aguardando aprovação"],
        o.espera,
      );
    const opcoes = [["","Selecione"], "Aprovado", "Reprovado"];
    const result = sel(t, "Resultado do teste (na conclusão)", opcoes, o.dados.resultado),
      cond = sel(t, "Condição final", opcoes, o.dados.condicao);
    t.append(
      btn(
        "Registrar andamento",
        async () => {
          await acao(o.id, "etapa", {
            fase: p.value,
            espera: esp.value,
            resultado: result.value,
            condicao: cond.value,
          });
          await abrir(o.id);
        },
        true,
      ),
    );
  }
  await operacao(root, o, g, () => abrir(o.id));
  if (g.publicar) publicacao(root, o);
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
async function iniciar() {
  const a = await api("/acesso");
  g = a.acoes;
  roteiro = a.fases;
  document.querySelector("#titulo").textContent = nomes[mod] || "Oficina";
  if (!g[mod]) throw Error("Acesso a este módulo não autorizado.");
  if(mod==="emissao-notas" && g["emissao-notas"] && params.get("classic")!=="1" && !params.has("os") && !params.has("pedido") && !params.has("chamado")){location.replace("../emissao-notas.html");return;}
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
  await lista();
  if (mod === "estoque-local" && params.get("classic")==="1") {
    const action=params.get("painelAcao");
    if (action==="receive" && g.receber) {
      const m=modal("Receber equipamento");
      m.append(el("p","Confirme a criação de uma ordem de recebimento na base oficial."),btn("Abrir recebimento",()=>novo({}),true));
    } else if (action==="plate" && g.receber) receber();
    else if (action==="import" && g.configurar) await mapear();
    else if (action==="epi") {
      if(window.fichasEpi?.abrirEstoque) window.fichasEpi.abrirEstoque(()=>lista().catch(e=>aviso(e.message)));
    } else if (action==="history" || action==="settings") {
      const target=action==="history"?"Ordens anteriores importadas":"Configurar acompanhamento";
      const detail=[...root.querySelectorAll("details")].find(d=>d.querySelector("summary")?.textContent===target);
      if(detail){detail.open=true;detail.scrollIntoView({block:"start"});}
    }
  }
}
if (mod === "contas-pagar" && params.get("classic") !== "1" && !params.has("os") && !params.has("pedido") && !params.has("chamado")) {
  location.replace("./contas-pagar.html?v=20261213.1");
} else if (mod === "estoque-local" && params.get("classic")!=="1" && !params.has("os") && !params.has("pedido") && !params.has("chamado")) {
  location.replace("./estoque-dashboard.html");
} else if (mod === "ordem-servico") {
  location.replace("./ordens.html" + location.search + location.hash);
} else iniciar().catch((e) => aviso(e.message));
