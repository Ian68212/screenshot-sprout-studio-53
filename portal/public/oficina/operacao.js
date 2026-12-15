import { abrirOrcamento } from "./orcamento-modal.js?v=multiservicos-1";
import { anexarNota, resumoFiscal } from "./anexar-nota.js?v=agenda-financeira-20261215";
import { emitirRetorno, emitirServico, faturamentoDaColeta, prepararNfe, revisarNfe } from "./finalizacao-fiscal.js?v=previsao-recebimento-20261215";
import { camposPrazo } from "./prazo.js";
import { painelServicos } from "./cadastro-servicos.js?v=protecao-cadastro-20261214";
import {
  api,
  raiz,
  el,
  btn,
  campo,
  sel,
  bloco,
  sec,
  tabela,
  moeda,
  acao,
  modal,
  fecha,
  link,
} from "./ui.js";
async function escolherMat(p) {
  const busca = campo(p, "Buscar peça, código ou depósito"),
    lista = sel(p, "Saldo no depósito", []);
  lista.saldos=new Map();
  async function consultar() {
    const rows = await api("/materiais?busca=" + encodeURIComponent(busca.value));
    for(const r of rows)lista.saldos.set(Number(r.id),r.livre);
    lista.replaceChildren(
      ...rows.map(
        (r) => new Option(r.codigo + " · " + r.nome + " · " + r.deposito + " · físico " + r.saldo + " · livre " + (r.livre??"—"), r.id),
      ),
    );
  }
  p.append(btn("Buscar material", consultar));
  await consultar();
  return lista;
}
async function editorServico(o, g, enviar, modelo = false) {
      const m = modal(modelo ? "Cadastrar serviços" : "Orçamento"),
        modelos = await api("/modelos"),
        mod = sel(m, "Usar composição", [
          ["", "Personalizado"],
          ...modelos.filter(r=>r.config?.ativo!==false).map((r) => [r.id, r.nome]),
        ]);
      const nome = campo(m, "Serviço"),
        preco = campo(m, "Preço comercial (R$)"),
        sit = sel(
          m,
          "Situação",
          g.aprovar ? ["Em orçamento", "Aprovado", "Recusado"] : ["Em orçamento", "Recusado"],
        ),
        linhas = el("div");
      const prazo = modelo ? null : camposPrazo(m, o);
      const mostrarPrazo = () => {
        if (prazo) prazo.box.hidden = sit.value !== "Aprovado";
      };
      sit.onchange = mostrarPrazo;
      mostrarPrazo();
      const modo=modelo?null:sel(m,"Estoque compartilhado",[
       ["aprovar","Reservar ao aprovar e planejar faltas"],
       ["antecipar","Reservar já no orçamento"],
       ["manual","Somente previsão • controle manual"]
      ]);
      const validade=modelo?null:campo(m,"Validade da reserva antecipada","date");
      if(modo){const atualizar=()=>{validade.disabled=modo.value!=="antecipar";};modo.onchange=atualizar;atualizar();}
      m.append(linhas);
      const mat = await escolherMat(m);
      const rows = [];
      function projetar(){
        for(const x of rows){
          const saldo=mat.saldos.get(Number(x.r.estoque));
          const uso=rows.filter(y=>y.r.estoque==x.r.estoque).reduce((n,y)=>n+Number(y.quant.value.replace(",",".")),0);
          const restante=saldo-uso;
          x.previsao.textContent=saldo==null||!Number.isFinite(uso)?"Conferir saldo no depósito":(restante<0?"Falta prevista de ":"Saldo após previsão de ")+Math.abs(restante).toLocaleString("pt-BR",{maximumFractionDigits:4});
        }
      }
      function add(r) {
        const d = el("div", null, "linha");
        d.append(el("b", r.nome || r.codigo || "Material"));
        linhas.append(d);
        const quant = campo(d, "Quantidade", "text", r.quantidade || "1"),
          custo = campo(d, "Custo unitário (R$)", "text", r.custo || "");
        const previsao=el("small");
        d.append(previsao);
        const item = { r, quant, custo, d, previsao };
        rows.push(item);
        quant.oninput=projetar;
        projetar();
        d.append(
          btn("Remover", () => {
            rows.splice(rows.indexOf(item), 1);
            d.remove();projetar();
          }),
        );
      }
      mod.onchange = () => {
        const t = modelos.find((r) => r.id == mod.value);
        rows.splice(0);
        linhas.replaceChildren();
        if (t) {
          nome.value = t.nome;
          if(t.config)preco.value=(t.config.preco/100).toFixed(2);
          t.materiais.forEach(x=>add({...x,custo:""}));
        }
      };
      m.append(
        btn(modelo ? "Adicionar material" : "Adicionar ao orçamento", () => {
          if (mat.value)
            add({ estoque: Number(mat.value), nome: mat.selectedOptions[0].textContent });
        }),
        btn(
          modelo ? "Salvar serviço" : "Salvar versão",
          async () => {
            const b = {
              nome: nome.value,
              modelo: mod.value || null,
              preco: preco.value,
              situacao: sit.value,
              planejar: !!modo && rows.length>0 && (modo.value==="antecipar" || (modo.value==="aprovar" && sit.value==="Aprovado")),
              validade: validade?.value,
              ...(!modelo && sit.value === "Aprovado" ? prazo.valores() : {}),
              materiais: rows.map((x) => ({
                estoque: x.r.estoque,
                quantidade: x.quant.value,
                custo: x.custo.value,
              })),
            };
            if (modelo) {
              await api("/modelos", b);
              fecha();
            } else await enviar("orcamento", b);
          },
          true,
        ),
      );
}

export function cadastrarServicos(g) {
  if (!g.configurar) throw Error("Acesso não autorizado.");
  const d=document.createElement("dialog");d.style.cssText="width:98vw;height:96dvh;max-width:98vw;max-height:96dvh;padding:0;border:0;border-radius:8px;overflow:hidden";d.setAttribute("aria-label","Cadastro de Serviços");
  const frame=document.createElement("iframe");frame.title="Cadastro de Serviços";frame.src="cadastro-servicos-v2.html?v=estoque-lista-2";frame.style.cssText="width:100%;height:100%;border:0;display:block";d.append(frame);document.body.append(d);
  const fechar=e=>{if(e.origin===location.origin&&e.source===frame.contentWindow&&e.data==="fechar-cadastro-servicos")d.close();};
  window.addEventListener("message",fechar);d.addEventListener("close",()=>{window.removeEventListener("message",fechar);d.remove();},{once:true});d.addEventListener("cancel",e=>{e.preventDefault();frame.contentWindow.postMessage("solicitar-fechamento-cadastro",location.origin);});d.showModal();
}

export async function operacao(p, o, g, reabrir, aba = "todas") {
  const planejamento=()=>btn("Ver materiais planejados e retirar em lote",()=>window.open("/colaborador/industrial/index.html?os="+encodeURIComponent(o.id),"_blank","noopener"));
  const mostrar = (a) => aba === "todas" || aba === a;
  const enviar = async (k, b) => {
    await acao(o.id, k, b);
    fecha();
    await reabrir();
  };
  if (mostrar("resumo") && (g["ordem-servico"] || g["contas-pagar"] || g["contas-receber"])) {
    const custos = sec(p, "Resumo da OS"),
      prev = o.orcamentos[0],
      real = o.materiais.reduce(
        (s, m) =>
          s +
          (["Entrega", "Consumo", "Devolução"].includes(m.tipo)
            ? (m.tipo === "Devolução" ? -1 : 1) * Math.round((m.qtd * m.custo) / 10000)
            : 0),
        0,
      );
    custos.append(
      el(
        "p",
        "Custo previsto · " +
          (prev ? moeda(prev.previsto) : "Sem orçamento") +
          "   |   Custo consumido · " +
          moeda(real),
      ),
    );
    if (prev?.previsto != null)
      custos.append(el("p", "Diferença · " + moeda(real - prev.previsto)));
    if (g["contas-receber"])
      custos.append(
        el(
          "p",
          "Faturado · " +
            moeda(
              o.receber.reduce(
                (a, t) => a + (String(t.situacao).startsWith("cancelado") ? 0 : t.total),
                0,
              ),
            ) +
            "   |   Recebido · " +
            moeda(o.receber.reduce((a, t) => a + t.pago, 0)) +
            "   |   A receber · " +
            moeda(o.receber.reduce((a, t) => a + t.saldo, 0)),
        ),
      );
    if (g["contas-pagar"])
      custos.append(
        el(
          "p",
          "Compras associadas · " +
            moeda((o.comprasVinculadas || []).reduce((a, t) => a + Number(t.valor), 0)),
        ),
      );
  }
  if (mostrar("financeiro") && g["contas-pagar"] && o.comprasVinculadas?.length) {
    const c = bloco(p, "Compras vinculadas à OS");
    for (const v of o.comprasVinculadas)
      c.append(
        link(
          "Compra " + v.numero + " · " + moeda(v.valor) + " · OS RX-" + v.principal,
          "?modulo=contas-pagar&os=" + v.principal,
        ),
      );
  }
  if (mostrar("orcamento") && (g.configurar || g.orcamento || g.aprovar || o.orcamentos.length)) {
    const acesso=btn("Acessar orçamento", () => abrirOrcamento(o.id,reabrir),true);
    p.append(acesso);
    const vigente=o.orcamentos[0];
    if(vigente){
      const nomes=(vigente.servicos?.length?vigente.servicos:[vigente]).map(s=>String(s.nome||"").trim()).filter(Boolean);
      if(nomes.length){
        const ref=el("div");
        Object.assign(ref.style,{marginTop:"10px",padding:"12px 14px",border:"1px solid #d0e1ef",borderLeft:"3px solid #1976b8",borderRadius:"8px",background:"#f3f8fd",color:"#183c59",overflowWrap:"anywhere"});
        const cancelado=["Recusado","Reprovado","Cancelado"].includes(vigente.situacao);
        const titulo=el("small",cancelado?"Serviços do orçamento cancelado":nomes.length===1?"Serviço a executar":"Serviços a executar");
        Object.assign(titulo.style,{display:"block",fontSize:"12px",fontWeight:"600",color:"#506b82",marginBottom:"5px"});
        ref.append(titulo);
        const lista=el("ul");
        Object.assign(lista.style,{margin:"0",paddingLeft:nomes.length>1?"18px":"0",listStyle:nomes.length>1?"disc":"none",fontSize:"13px",fontWeight:"600",lineHeight:"1.5"});
        for(const nome of nomes)lista.append(el("li",nome));
        ref.append(lista);
        p.append(ref);
      }
    }
  }

  if (mostrar("execucao")) {
    const exec = bloco(p, "Etapas e itens de execução");
    function editar(i = {}) {
      const m = modal("Item de execução"),
        etapa = campo(m, "Etapa", "text", i.etapa),
        desc = campo(m, "Descrição", "text", i.descricao),
        sit = sel(
          m,
          "Situação",
          ["Pendente", "Em execução", "Pausada", "Concluído", "Dispensado"],
          i.situacao,
        ),
        executor = campo(m, "Executor", "text", i.executor),
        obs = campo(m, "Observações", "area", i.obs);
      m.append(
        btn(
          "Salvar item",
          () =>
            enviar("item", {
              id: i.id,
              etapa: etapa.value,
              descricao: desc.value,
              executor: executor.value,
              situacao: sit.value,
              planejar: !!modo && rows.length>0 && (modo.value==="antecipar" || (modo.value==="aprovar" && sit.value==="Aprovado")),
              validade: validade?.value,
              obs: obs.value,
            }),
          true,
        ),
      );
    }
    if (g.executar) exec.append(btn("Adicionar item", () => editar()));
    for (const i of o.itens) {
      exec.append(
        el(
          "p",
          i.etapa +
            " · " +
            i.descricao +
            " · " +
            i.situacao +
            " · " +
            (i.executor || "Sem executor"),
        ),
      );
      if (g.executar) exec.append(btn("Editar item " + i.id, () => editar(i)));
    }
  }
  if (mostrar("materiais")) {
    const alm = bloco(p, "Materiais e ferramentas");
    alm.append(planejamento());
    tabela(
      alm,
      ["Movimento", "Tipo", "Quantidade", "Retirado por", "Instalado por"],
      o.materiais.map((m) => [
        m.id,
        m.tipo,
        m.qtd / 10000 + " " + m.unidade,
        m.retirada,
        m.executor,
      ]),
    );
    if (g.estoque)
      alm.append(
        btn("Registrar material", async () => {
          const m = modal("Movimentar material"),
            tipo = sel(m, "Operação", [
              "Consumo",
              "Entrega",
              "Reserva",
              "Instalação",
              "Devolução",
              "Liberar reserva",
            ]),
            mat = await escolherMat(m),
            origem = sel(m, "Movimento original", [
              ["", "Nova saída ou reserva"],
              ...o.materiais
                .filter((x) => ["Reserva", "Entrega", "Consumo"].includes(x.tipo))
                .map((x) => [x.id, "#" + x.id + " · " + x.tipo + " · " + x.finalidade]),
            ]),
            qtd = campo(m, "Quantidade", "text", "1"),
            fin = campo(m, "Finalidade ou motivo"),
            ret = campo(m, "Quem retirou"),
            ex = campo(m, "Quem instalou"),
            it = sel(m, "Item da execução", [
              ["", "Sem item"],
              ...o.itens.map((x) => [x.id, x.descricao]),
            ]);
          m.append(
            btn(
              "Confirmar movimento",
              () =>
                enviar("movimento", {
                  tipo: tipo.value,
                  estoque: mat.value,
                  origem: origem.value,
                  quantidade: qtd.value,
                  finalidade: fin.value,
                  retirada: ret.value,
                  executor: ex.value,
                  item: it.value,
                }),
              true,
            ),
          );
        }),
      );
    tabela(
      alm,
      ["Ferramenta", "Quem retirou", "Empréstimo", "Devolução"],
      o.ferramentas.map((f) => [f.codigo, f.retirada, f.inicio, f.fim || "Em uso"]),
    );
    if (g.ferramenta)
      alm.append(
        btn("Retirar ou devolver ferramenta", async () => {
          const m = modal("Ferramentas individuais"),
            fs = await api("/ferramentas"),
            cod = sel(
              m,
              "Ferramenta",
              fs.map((f) => [f.codigo, f.codigo + " · " + f.nome + " · " + f.situacao]),
            ),
            tipo = sel(m, "Operação", ["Emprestar", "Devolver"]),
            pessoa = campo(m, "Quem retira ou devolve"),
            cond = sel(m, "Condição de devolução", ["Disponível", "Em manutenção"]);
          m.append(
            btn(
              "Registrar",
              () =>
                enviar("ferramenta", {
                  codigo: cod.value,
                  tipo: tipo.value,
                  pessoa: pessoa.value,
                  condicao: cond.value,
                }),
              true,
            ),
          );
          const cad = bloco(m, "Cadastrar ferramenta"),
            codigo = campo(cad, "Plaqueta individual"),
            nome = campo(cad, "Descrição");
          cad.append(
            btn("Cadastrar", async () => {
              await api("/ferramentas", { codigo: codigo.value, nome: nome.value });
              cod.add(new Option(codigo.value, codigo.value));
              cod.value = codigo.value;
              cad.open = false;
            }),
          );
        }),
      );
  }
  if (
    mostrar("financeiro") &&
    (g.emitir || g.comprar || g["contas-receber"] || g["contas-pagar"])
  ) {
    const f = bloco(p, "Emissão de notas e financeiro");
    f.classList.add("finalizar-faturamento");
    if (!document.querySelector("link[data-fiscal-compacto]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = new URL("fiscal-compacto.css?v=pendencias-fiscais-20261215", import.meta.url).href;
      css.dataset.fiscalCompacto = "1";
      document.head.append(css);
    }
    const fiscal = o.situacaoFiscal || {};
    const fiscalItens = fiscal.itens || {};
    const percentualFiscal = Number.isFinite(Number(fiscal.percentual))
      ? Math.max(0, Math.min(100, Number(fiscal.percentual)))
      : 0;
    const pendenciasFiscal = Number.isFinite(Number(fiscal.pendenciasTotal))
      ? Math.max(0, Number(fiscal.pendenciasTotal))
      : 4;
    const topo = el("div", null, "fiscal-cabecalho");
    const resumo = el("div", null, "fiscal-resumo");
    const resumoTexto = el("div", null, "fiscal-resumo-texto");
    const resumoStatus = el(
      "span",
      pendenciasFiscal
        ? pendenciasFiscal +
            " pendência" +
            (pendenciasFiscal === 1 ? "" : "s") +
            " fiscal" +
            (pendenciasFiscal === 1 ? "" : "is")
        : "Sem pendências fiscais",
      pendenciasFiscal ? "fiscal-resumo-pendente" : "fiscal-resumo-ok",
    );
    resumoTexto.append(
      el("strong", "Faturamento · " + percentualFiscal + "% concluído"),
      resumoStatus,
    );
    const progresso = el("div", null, "fiscal-progresso");
    progresso.setAttribute("role", "progressbar");
    progresso.setAttribute("aria-label", "Progresso do faturamento");
    progresso.setAttribute("aria-valuemin", "0");
    progresso.setAttribute("aria-valuemax", "100");
    progresso.setAttribute("aria-valuenow", String(percentualFiscal));
    const preenchimento = el("span");
    preenchimento.style.width = percentualFiscal + "%";
    progresso.append(preenchimento);
    resumo.append(resumoTexto, progresso);
    topo.append(resumo);
    if (fiscal.justificativa) {
      const legado = el("div", null, "fiscal-dispensa-legado");
      legado.append(
        el("strong", "Etapa fiscal dispensada anteriormente"),
        el("span", fiscal.justificativa),
      );
      topo.append(legado);
    }
    f.append(topo);
    const grade = el("div", null, "fiscal-categorias");
    f.append(grade);
    const remessas = sec(grade, "1. Remessa recebida"),
      retornos = sec(grade, "2. Nota fiscal de retorno"),
      servicos = sec(grade, "3. Nota fiscal de serviço"),
      produtos = sec(grade, "4. Nota fiscal de produto");
    const configurarObrigacaoFiscal = (chave, grupo) => {
      const item = fiscalItens[chave] || {};
      const estado = item.concluido
        ? ["Concluído", "concluido"]
        : item.dispensado
          ? ["Não necessário", "dispensado"]
          : ["Pendente", "pendente"];
      grupo.dataset.fiscalEstado = estado[1];
      const linha = el("div", null, "fiscal-item-status");
      linha.append(el("span", estado[0], "fiscal-status " + estado[1]));
      const marcar = el("label", null, "fiscal-nao-necessario");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = !!item.dispensado && !item.concluido;
      check.disabled = !g.emitir || !!item.concluido;
      marcar.append(check, el("span", "Não necessário"));
      if (g.emitir && !item.concluido) {
        check.addEventListener("change", async () => {
          if (!check.checked) {
            await enviar("dispensa-fiscal-item", { item: chave, dispensado: false });
            return;
          }
          check.checked = false;
          const m = modal("Marcar como não necessário");
          m.append(
            el(
              "p",
              "Esta obrigação deixará de contar como pendência do faturamento, mas a decisão ficará registrada no histórico da OS.",
            ),
          );
          const campoMotivo = campo(m, "Motivo / justificativa", "area");
          campoMotivo.maxLength = 500;
          campoMotivo.required = true;
          m.append(
            btn(
              "Confirmar como não necessário",
              async () => {
                const justificativa = campoMotivo.value.trim();
                if (!justificativa) {
                  campoMotivo.focus();
                  throw Error("Informe a justificativa.");
                }
                await enviar("dispensa-fiscal-item", {
                  item: chave,
                  dispensado: true,
                  justificativa,
                });
              },
              true,
            ),
          );
          campoMotivo.focus();
        });
      }
      linha.append(marcar);
      const titulo = grupo.querySelector("h2");
      if (titulo) titulo.insertAdjacentElement("afterend", linha);
      else grupo.prepend(linha);
      if (item.dispensado && item.justificativa && !item.concluido) {
        const justificativa = el(
          "small",
          "Justificativa: " + item.justificativa,
          "fiscal-justificativa",
        );
        linha.insertAdjacentElement("afterend", justificativa);
      }
    };
    for (const [chave, grupo] of [
      ["remessa", remessas],
      ["retorno", retornos],
      ["nfse", servicos],
      ["nfe", produtos],
    ])
      configurarObrigacaoFiscal(chave, grupo);
    if (g.emitir)
      remessas.append(
        btn("Importar XML", () => anexarNota(o, reabrir, true), true),
      );
    if (g.emitir) {
      for (const [grupo,tipo] of [[remessas,"Remessa"],[retornos,"Retorno"],[servicos,"NFS-e"],[produtos,"NF-e"]]) {
        const externo = btn("Anexar XML e PDF externos",
          () => anexarNota(o,reabrir,tipo === "Remessa",tipo === "Remessa" ? undefined : tipo,true),true);
        externo.style.backgroundColor="#177245";
        grupo.append(externo);
      }
    }
    if (g.emitir && g.emissorAdministrativo) retornos.append(btn("Emitir nota de retorno (NF-e)", () => emitirRetorno(o, reabrir), true));
    faturamentoDaColeta(servicos, produtos, o, g, reabrir);
    for (const d of o.documentos) {
      const grupo =
        d.tipo === "Remessa"
          ? remessas
          : d.tipo === "Retorno"
            ? retornos
            : d.tipo === "Compra"
              ? f
              : d.tipo === "NFS-e" ? servicos : produtos;
      grupo.append(
        el(
          "p",
          "#" +
            d.id +
            " · " +
            d.tipo +
            " · " +
            d.estado +
            " · " +
            (d.dados.numero || "") +
            " " +
            (d.protocolo || "") +
            (d.dados.conferencia === "GissOnline" ? " · Autorizada pelo GissOnline" : d.dados.conferencia === "manual"
              ? " · Conferida no portal pelo operador"
              : d.dados.conferencia
                ? " · Consulta SEFAZ confirmada"
                : ""),
        ),
      );
      if (d.dados.externa && g["emissao-notas"]) {
        const url=raiz+"/ordens/"+o.id+"/notas/"+d.id+"/externa/";
        grupo.append(el("p","Emissão externa confirmada"),link("Baixar XML",url+"xml"),link("Baixar PDF",url+"pdf"));
        continue;
      }
      if (d.tipo === "Remessa" && g["emissao-notas"]) {
        const path = "/ordens/" + o.id + "/remessas/" + d.id + "/arquivo";
        if (d.arquivo) grupo.append(link("Baixar arquivo da remessa " + d.id, raiz + path));
        else if (g.emitir)
          grupo.append(
            btn("Anexar arquivo da remessa " + d.id, () => {
              const m = modal("Documento de entrada");
              const input = campo(m, "XML ou PDF da remessa", "file");
              input.accept = ".xml,.pdf";
              m.append(
                btn(
                  "Salvar arquivo",
                  async () => {
                    if (!input.files[0]) throw Error("Escolha o documento.");
                    const fd = new FormData();
                    fd.append("arquivo", input.files[0]);
                    fd.append("chave", crypto.randomUUID());
                    await api(path, fd);
                    fecha();
                    await reabrir();
                  },
                  true,
                ),
              );
            }),
          );
      }
      if (d.arquivo && d.tipo !== "Remessa" && g["emissao-notas"])
        grupo.append(
          link(
            "Baixar nota anexada " + d.id,
            raiz + "/ordens/" + o.id + "/notas/" + d.id + "/arquivo",
          ),
        );
      if(d.dados.previsaoFinanceira?.estado==="Conferir no financeiro")grupo.append(el("p","Nota registrada. O vencimento precisa ser conferido em Contas a Receber, pois o título foi alterado, recebido ou possui parcelas diferentes."));
      if (d.dados.conferencia) continue;
      if (d.tipo === "NFS-e" && d.dados.solicitacao?.origem==="contas-receber" && d.estado==="Rascunho") {
        grupo.append(el("p","Aguardando emissão · "+d.dados.solicitacao.servicos.join(" / ")+" · Solicitado por "+d.dados.solicitacao.responsavel));
        continue;
      }
      if (d.tipo === "NFS-e" && d.dados.giss) {
        if (d.dados.giss.mensagem) grupo.append(el("p",d.dados.giss.mensagem));
        if (g.emitir && g.emissorAdministrativo) grupo.append(btn("Consultar RPS " + d.dados.giss.numero, () => emitirServico(o,reabrir,d.id)));
        continue;
      }
      if (
        g.emissorAdministrativo &&
        g.emitir &&
        ["NF-e", "Retorno"].includes(d.tipo) &&
        d.chave_oficial
      ) {
        grupo.append(btn("Revisar NF-e " + d.id, () => revisarNfe(o, d, reabrir)));
        continue;
      }
      if (
        d.tipo === "Retorno" &&
        d.estado === "Rascunho" &&
        !d.chave_oficial &&
        g.emissorAdministrativo &&
        g.emitir &&
        ["Concluída", "Entregue"].includes(o.fase)
      ) {
        grupo.append(
          btn(
            "Emitir NF-e de retorno " + d.id,
            () => prepararNfe(o, reabrir, undefined, d.id),
            true,
          ),
        );
      }
      if (
        g.emissorAdministrativo &&
        g.emitir &&
        ["NF-e", "Retorno"].includes(d.tipo) &&
        d.estado !== "Cancelado"
      ) {
        const acessoFiscal=link("Abrir documento "+d.id+" na central fiscal","/colaborador/emissao-notas.html?os="+o.id+"&documento="+d.id);
        acessoFiscal.onclick=ev=>{try{if(window.top.rpOpenFiscal?.(o.id,d.id))ev.preventDefault();}catch{}};
        grupo.append(acessoFiscal);
      }
      if (g.emitir && ["NF-e", "Retorno", "NFS-e"].includes(d.tipo) && d.estado !== "Cancelado")
        grupo.append(
          btn("Conciliar documento " + d.id, () => {
            const m = modal("Conciliar documento do emissor"),
              key = campo(m, "Chave oficial");
            key.parentElement.hidden = d.estado === "Autorizado";
            m.append(
              btn(
                "Consultar confirmação",
                () => enviar("conciliar", { doc: d.id, chaveFiscal: key.value }),
                true,
              ),
            );
          }),
        );
    }
    function registrar(tipoInicial) {
      const m = modal("Documento da OS"),
        tipo = sel(
          m,
          "Finalidade",
          [...(g.emitir ? ["Remessa", "Retorno"] : []), ...(g.comprar ? ["Compra"] : [])],
          tipoInicial,
        ),
        numero = campo(m, "Número do documento"),
        pessoa = campo(m, "Cliente ou fornecedor", "text", o.dados.cliente),
        data = campo(m, "Data", "date"),
        valor = campo(m, "Valor cobrado ou da compra (R$)"),
        rateio = campo(m, "Rateio da compra entre ordens (opcional, OS;valor por linha)", "area"),
        forma = campo(m, "Forma de pagamento"),
        datas = campo(m, "Vencimentos (um por linha, AAAA-MM-DD)", "area"),
        origem = sel(m, "Remessa de origem", [
          ["", "Selecione"],
          ...o.documentos.filter((d) => d.tipo === "Remessa").map((d) => [d.id, d.dados.numero]),
        ]),
        chaveEntrada = campo(m, "Chave da remessa de entrada"),
        itens = campo(
          m,
          "Itens de remessa ou retorno (código e quantidade separados por ponto e vírgula, um por linha)",
          "area",
        );
      m.prepend(
        el(
          "p",
          [
            o.plaqueta,
            o.dados.modelo,
            o.dados.destino?.pedido && "Pedido de destino " + o.dados.destino.pedido.numero,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
      function campos() {
        const fiscal = ["Remessa", "Retorno"].includes(tipo.value),
          compra = tipo.value === "Compra";
        for (const e of [forma, valor, datas]) e.parentElement.hidden = fiscal;
        rateio.parentElement.hidden = !compra;
        itens.parentElement.hidden = !fiscal;
        origem.parentElement.hidden = tipo.value !== "Retorno";
        chaveEntrada.parentElement.hidden = tipo.value !== "Remessa";
        const adquirente = !compra && !fiscal && o.dados.destino;
        pessoa.value = compra
          ? ""
          : adquirente
            ? adquirente.cliente
            : !fiscal && ["rede", "franquia"].includes(o.dados.canal)
              ? ""
              : o.dados.cliente || "";
        pessoa.readOnly =
          !fiscal && !compra && (!!adquirente || ["rede", "franquia"].includes(o.dados.canal));
        pessoa.placeholder = pessoa.readOnly ? "Defina o adquirente na coleta" : "";
        valor.value = "";
      }
      tipo.onchange = campos;
      campos();
      data.value = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
        new Date(),
      );
      origem.onchange = () => {
        const remessa = o.documentos.find((d) => d.id == origem.value);
        if (!remessa) return;
        const saldo = new Map(remessa.dados.itens.map((i) => [i.codigo, i.qtd]));
        for (const d of o.documentos.filter(
          (v) => v.tipo === "Retorno" && v.estado !== "Cancelado" && v.dados.origem == remessa.id,
        ))
          for (const item of d.dados.itens)
            saldo.set(item.codigo, (saldo.get(item.codigo) || 0) - item.qtd);
        itens.value = [...saldo]
          .filter(([, q]) => q > 0)
          .map(([cod, q]) => cod + ";" + (q / 10000).toString().replace(".", ","))
          .join("\n");
      };
      m.append(
        btn(
          "Gravar documento",
          () =>
            enviar("documento", {
              tipo: tipo.value,
              numero: numero.value,
              pessoa: pessoa.value,
              data: data.value,
              valor: valor.value,
              forma: forma.value,
              parcelas: datas.value
                .split(/\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map((data) => ({ data })),
              origem: origem.value,
              chaveEntrada: chaveEntrada.value,
              rateio:
                tipo.value === "Compra"
                  ? rateio.value
                      .split(/\n/)
                      .filter((v) => v.trim())
                      .map((v) => {
                        const [os, valor] = v.split(";");
                        return { os: os.trim(), valor: valor?.trim() };
                      })
                  : [],
              itens: itens.value
                .split(/\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map((s) => {
                  const [codigo, quantidade] = s.split(";");
                  return { codigo, quantidade };
                }),
            }),
          true,
        ),
      );
    }
    if (g.emitir) {
      remessas.append(btn("Registrar manualmente", () => registrar("Remessa")));
      if (o.documentos.some((d) => d.tipo === "Remessa"))
        retornos.append(btn("Preparar retorno da remessa", () => registrar("Retorno")));
      else retornos.append(el("p", "Cadastre a remessa recebida para preparar o retorno."));
    }
    if (g.comprar) f.append(btn("Registrar compra", () => registrar("Compra")));
    for (const [tipo, lista, aut] of [
      ["recebimento", o.receber, g.receberValor],
      ["pagamento", o.pagar, g.pagar],
    ])
      for (const t of lista) {
        f.append(
          el(
            "p",
            t.pessoa +
              " · " +
              t.numero +
              " · " +
              t.data +
              " · " +
              moeda(t.saldo) +
              " · " +
              t.situacao,
          ),
        );
        if (aut && t.saldo)
          f.append(
            btn("Registrar " + tipo, () => {
              const m = modal("Registrar " + tipo),
                v = campo(m, "Valor (R$)"),
                d = campo(m, "Data efetiva", "date"),
                c = campo(m, "Conta financeira");
              m.append(
                btn(
                  "Registrar baixa",
                  () =>
                    enviar(tipo, {
                      id: t.id,
                      versao: t.versao,
                      valor: v.value,
                      data: d.value,
                      conta: c.value,
                    }),
                  true,
                ),
              );
            }),
          );
      }
  }
}

