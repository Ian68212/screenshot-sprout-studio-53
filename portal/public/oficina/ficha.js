import { ETR, ETPM } from "./evidencias.js";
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
import { galeria, fotoAmpliavel, botaoExclusao } from "./fotos.js?v=fotos-complementares-20261219";
import { fotografar } from "./camera-recebimento.js";
import { prepareImage } from "../homologacao/ordem-servico-fotos.js";
import { evidenciasVideo } from "./videos.js?v=evidencia-editar-20261218";
import { instalarBuscaCliente } from "./busca-cliente.js?v=1";
import { camposPrazo } from "./prazo.js";
import { canais } from "./rede-painel.js?v=previsao-lote-1";
import { instalarCatalogo, instalarCatalogoAcabados } from "./catalogo.js?v=acabados-os-20261217-3";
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
function condicaoDeChegada(painel, atual) {
  const opcoes = [
    "Equipamento usado com solicitação de reparo",
    "Equipamento usado para avaliação técnica",
    "Equipamento com avaria aparente",
    "Equipamento novo para teste",
    "Equipamento retornando após reparo",
  ];
  const personalizada = Boolean(atual) && !opcoes.includes(atual);
  const escolha = sel(painel, "Condição de chegada", [
    ["", "Selecione"], ...opcoes, ["descrever", "Descrever"],
  ], personalizada ? "descrever" : atual);
  escolha.setAttribute("aria-label", "Condição de chegada");
  const descricao = campo(painel, "Descrição da condição de chegada", "area", personalizada ? atual : "");
  descricao.maxLength = 1200;
  function atualizar() {
    descricao.parentElement.hidden = escolha.value !== "descrever";
    descricao.required = escolha.value === "descrever";
  }
  escolha.onchange = () => {
    atualizar();
    if (descricao.required) descricao.focus();
  };
  atualizar();
  return () => {
    if (escolha.value !== "descrever") return escolha.value;
    if (!descricao.value.trim()) {
      descricao.focus();
      throw Error("Descreva a condição de chegada do equipamento.");
    }
    return descricao.value.trim();
  };
}
export async function recebimento(root, o, g, abrir, rapido = false) {
  const ent = sec(root, rapido ? "Recebimento rápido" : "Recebimento");
  if (rapido) {
    ent.classList.add("recepcao-rapida");
    ent.tabIndex = -1;
  }
  const fotos = el("div");
  fotos.append(el("h3", "Registro fotográfico"));
  ent.append(fotos);
  const fotosPendentes = galeria(fotos, o, g.receber, { rapido, recebimento:true });
  const videos = evidenciasVideo(ent, o, g.receber, { rapido });
  if (g.receber) {
    const op = bloco(ent, rapido ? "Demais dados e confirmação do recebimento" : "Identificação e condições de chegada", !rapido && o.fase === "Rascunho"),
      campos = el("div", null, "recepcao-campos");
    ent.insertBefore(op, fotos);
    op.append(campos);
    const canal = sel(
      campos,
      "Tipo de atendimento",
      [["", "Selecione"], ...Object.entries(canais)],
      o.dados.canal,
    );
    const sigla = campo(campos, "Sigla do restaurante de origem", "text", (o.sigla || "").toUpperCase());
    const unidades = sel(campos, "Restaurante de origem", [["", "Origem ainda não identificada"]]);
    const origemResolvida = el("small");
    const romaneio = campo(campos, "Número do romaneio", "text", o.dados.romaneio);
    const plaqueta = campo(campos, "Plaqueta número de série", "text", rapido ? (o.dados.numeroSerie || "") : o.plaqueta);
    plaqueta.readOnly = !rapido;
    if (rapido) { plaqueta.required = true; plaqueta.placeholder = "Digite o número de série"; plaqueta.autocomplete = "off"; plaqueta.maxLength = 80; }
    plaqueta.setAttribute("aria-label", "Plaqueta número de série");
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
    const produtoSelecionado = rapido ? instalarCatalogoAcabados(inputs.tipo, o.dados.produto) : instalarCatalogo(inputs.tipo, o.dados.produto);
    const prioridade = sel(
      campos,
      "Prioridade",
      ["Normal", "Alta"],
      o.dados.prioridade || "Normal",
    );
    const prazo = camposPrazo(campos, o);
    const resp = campo(campos, "Responsável atual", "text", o.responsavel),
      conferido = campo(op, "Conferi o cliente e o CPF ou CNPJ", "checkbox");
    // O seletor da abertura grava a identidade do cadastro, não o nome abreviado.
    resp.addEventListener("input", () => { delete resp.dataset.responsavelId; });
    resp.addEventListener("oficina:selecionar-responsavel", event => {
      const pessoa = event.detail;
      if (!pessoa?.id || !pessoa.nome) return;
      resp.value = pessoa.nome;
      resp.dataset.responsavelId = String(pessoa.id);
    });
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
    let matches = [];
    const usaRestaurante = () => ["rede", "franquia"].includes(canal.value);
    function mostrarOrigem() {
      for (const e of [sigla, unidades]) {
        e.parentElement.hidden = !usaRestaurante();
        e.disabled = !usaRestaurante() || Boolean(o.entrada && o.dados.canal && o.unidade_id);
      }
      if (rapido) unidades.parentElement.hidden = !usaRestaurante() || matches.length < 2;
      origemResolvida.textContent = "";
      inputs.unidade.parentElement.hidden = !usaRestaurante();
    }
    canal.disabled = Boolean(o.entrada && o.dados.canal);
    canal.onchange = () => {
      conferido.checked = false;
      if (!usaRestaurante()) {
        if (unidades.value) {
          clienteId = null;
          inputs.cliente.value = inputs.cnpj.value = "";
        }
        inputs.unidade.value = sigla.value = "";
        matches = [];
        unidades.replaceChildren(new Option("Origem ainda não identificada", ""));
      }
      mostrarOrigem();
    };
    async function buscar() {
      const consulta = sigla.value.trim();
      const resultados = consulta
        ? await api("/unidades?exata=1&busca=" + encodeURIComponent(sigla.value))
        : [];
      if (!usaRestaurante() || consulta !== sigla.value.trim()) return;
      matches = resultados;
      mostrarOrigem();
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
        origemResolvida.textContent = [u.cliente || u.unidade, u.unidade, u.cnpj].filter((v,i,a) => v && a.indexOf(v) === i).join(" · ");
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
    sigla.autocapitalize = "characters";
    sigla.spellcheck = false;
    sigla.oninput = () => {
      const inicio = sigla.selectionStart, fim = sigla.selectionEnd;
      const maiuscula = sigla.value.toUpperCase();
      if (sigla.value !== maiuscula) {
        sigla.value = maiuscula;
        sigla.setSelectionRange(inicio, fim);
      }
      conferido.checked = false;
      matches = [];
      mostrarOrigem();
      unidades.replaceChildren(new Option("Confira a sigla", ""));
    };
    let consultaPendente;
    sigla.onchange = () => {
      conferido.checked = false;
      consultaPendente = buscar().then(() => true, (e) => { aviso(e.message); return false; });
    };
    mostrarOrigem();
    if (usaRestaurante() && o.sigla) await buscar();
    let lerCondicao = () => inputs.estado.value;
    const gravar = (confirmar = false) =>
      acao(o.id, confirmar ? "recebimento" : "ficha", {
        ...Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value])),
        estado: lerCondicao(),
        produtoId: produtoSelecionado(),
        clienteId,
        canal: canal.value,
        ...(rapido ? { plaqueta: plaqueta.value, recebimentoRapido: true } : { romaneio: romaneio.value }),
        prioridade: prioridade.value,
        ...prazo.valores(),
        sigla: usaRestaurante() ? sigla.value : "",
        unidadeId: usaRestaurante() ? unidades.value || null : null,
        conferido: conferido.checked,
        responsavel: resp.value,
        ...(resp.dataset.responsavelId ? { responsavelId: Number(resp.dataset.responsavelId) } : {}),
        versao: o.versao,
      });
    let transporteEnviando = false;
    const salvar = btn(
        rapido ? "Confirmar recebimento" : "Salvar alterações",
        async () => {
          if (rapido) {
            mensagem.textContent = "";
            if (fotosPendentes?.()) {
              mensagem.textContent = "Há fotos pendentes. Aguarde o envio ou use Tentar novamente na foto.";
              return;
            }
            if (usaRestaurante() && consultaPendente && !(await consultaPendente)) {
              try { await buscar(); }
              catch (erro) { mensagem.textContent = erro.message; return; }
            }
            if (videos.dataset.enviando === "true") { mensagem.textContent = "Aguarde o envio das evidências em vídeo."; return; }
            if (transporteEnviando) { mensagem.textContent = "Aguarde o envio do documento do transporte."; return; }
            if (!plaqueta.value.trim().replace(/^RX[\s-]*/i,"").trim()) { mensagem.textContent = "Informe o número de série da plaqueta."; plaqueta.focus(); return; }
            if (!canal.value) { mensagem.textContent = "Selecione o tipo de atendimento."; canal.focus(); return; }
            if (usaRestaurante() && !unidades.value) {
              mensagem.textContent = matches.length > 1 ? "Escolha o restaurante correspondente à sigla." : "Informe uma sigla cadastrada de restaurante.";
              (matches.length > 1 ? unidades : sigla).focus(); return;
            }
            conferido.checked = usaRestaurante() && Boolean(unidades.value);
          }
          try { await gravar(rapido); }
          catch (erro) { if (rapido) mensagem.textContent = erro.message; throw erro; }
          await abrir(o.id);
        },
        true,
      );
    const mensagem = el("p");
    if (rapido) {
      const transporte = el("div", null, "documento-transporte-rapido");
      const transporteLabel = el("label", "Documento do transporte · opcional");
      const transporteStatus = el("small", "", "documento-transporte-status");
      transporteStatus.setAttribute("role", "status");
      const baseDoc = raiz + "/ordens/" + o.id + "/transporte-documento";
      let versaoDoc = o.transporteDocumento?.atualizado_em || Date.now();
      const urlDoc = () => baseDoc + "?v=" + encodeURIComponent(versaoDoc);
      const quadro = btn("", async () => {
        if (transporteEnviando) return;
        if (!o.transporteDocumento) return fotografarDocumento();
        if (o.transporteDocumento.mime?.startsWith("image/")) {
          const p = modal("Documento do transporte");
          fotoAmpliavel(p,urlDoc(),"Documento do transporte");
          botaoExclusao(p,"Excluir documento",async()=>{await excluirTransporte();fecha();});
          p.append(link("Abrir documento", urlDoc()));
        } else window.open(urlDoc(), "_blank", "noopener");
      });
      quadro.className = "vista-rapida transporte-quadro";
      const tela = el("span", null, "vista-preview");
      const nome = el("strong", "Documento do transporte");
      const estado = el("span", "", "vista-status");
      quadro.append(tela, nome, estado);
      async function excluirTransporte(){
        if(transporteEnviando)throw Error("Aguarde o envio do documento.");
        transporteEnviando=true;try{await acao(o.id,"transporte-documento/excluir",{});o.transporteDocumento=null;o.versao=Number(o.versao||0)+1;atualizarQuadro();}finally{transporteEnviando=false;}
      }
      function atualizarQuadro() {
        const meta = o.transporteDocumento;
        tela.replaceChildren();
        if (meta?.mime?.startsWith("image/")) {
          const img = el("img"); img.src = urlDoc(); img.alt = "Foto do documento do transporte";
          img.onerror = () => { tela.replaceChildren(el("span", "📄", "vista-camera-icone")); estado.textContent = "Documento anexado · toque para abrir"; };
          tela.append(img);
        } else tela.append(el("span", meta ? "PDF" : "📷", "vista-camera-icone"));
        quadro.classList.toggle("vista-registrada", Boolean(meta));
        estado.textContent = meta ? "Documento anexado · toque para visualizar" : "Toque para fotografar · opcional";
        quadro.setAttribute("aria-label", meta ? "Visualizar documento do transporte" : "Fotografar documento do transporte");
        transporteStatus.textContent = meta ? (meta.nome || "Documento salvo na OS.") : "Nenhum documento anexado.";
        removerDoc.hidden=!meta;
        if(!meta){const cancelar=removerDoc.querySelectorAll("button")[2];if(cancelar&&!cancelar.hidden)cancelar.click();}
      }
      async function enviarTransporte(arquivo) {
        if (!arquivo || transporteEnviando) return;
        transporteEnviando = true; quadro.disabled = true;
        transporteStatus.textContent = "Enviando documento…";
        estado.textContent = "Enviando documento…";
        quadro.classList.remove("vista-registrada");
        try {
          const form = new FormData();
          form.append("arquivo", arquivo.type.startsWith("image/") ? await prepareImage(arquivo) : arquivo);
          form.append("chave", crypto.randomUUID());
          const dados = await api("/ordens/" + o.id + "/transporte-documento", form);
          o.transporteDocumento = dados;
          versaoDoc = dados.atualizado_em || Date.now();
          o.versao = Number(o.versao || 0) + 1;
          atualizarQuadro();
        } catch (erro) {
          atualizarQuadro();
          transporteStatus.textContent = "Não foi possível anexar: " + erro.message;
        } finally { transporteEnviando = false; quadro.disabled = false; }
      }
      function escolherDocumento(camera=false) {
        if (transporteEnviando) return;
        const input = el("input");
        input.type = "file";
        input.accept = camera ? "image/*" : "image/*,.pdf,application/pdf";
        if(camera) input.setAttribute("capture","environment");
        input.onchange = () => enviarTransporte(input.files?.[0]);
        input.click();
      }
      async function fotografarDocumento() {
        if (transporteEnviando) return;
        if (navigator.mediaDevices?.getUserMedia) {
          try { await enviarTransporte(await fotografar()); }
          catch(erro) { transporteStatus.textContent = erro.message + " Use a opção Câmera do celular se necessário."; }
        } else escolherDocumento(true);
      }
      const acoesTransporte = el("div",null,"acoes transporte-acoes");
      acoesTransporte.append(btn("Câmera do celular",()=>escolherDocumento(true)),btn("Anexar arquivo ou PDF",()=>escolherDocumento()));
      const removerDoc=botaoExclusao(transporte,"Excluir documento",async()=>{await excluirTransporte();});
      atualizarQuadro();
      transporte.append(transporteLabel, quadro, acoesTransporte, transporteStatus, removerDoc);
      romaneio.parentElement.hidden = true;
      inputs.serieFabricante.parentElement.hidden = true;
      const principais = el("div", null, "recepcao-principal");
      principais.append(canal.parentElement, sigla.parentElement, unidades.parentElement, origemResolvida,
        transporte, inputs.tipo.closest(".catalogo-equipamento"), plaqueta.parentElement);
      lerCondicao = condicaoDeChegada(principais, o.dados.estado || "");
      inputs.serieFabricante.autocomplete = "off";
      mensagem.setAttribute("role", "status");
      op.remove();
      ent.append(principais, fotos, salvar, mensagem);
    } else op.append(salvar);
    if (o.fase === "Rascunho")
      op.append(
        btn(
          "Confirmar recebimento",
          async () => {
            await gravar(true);
            await abrir(o.id);
          },
          true,
        ),
      );
  }
  if (!g.receber) {
    if (o.sigla && ["rede", "franquia"].includes(o.dados.canal))
      ent.append(el("p", "Sigla do restaurante de origem · " + o.sigla));
    for (const [nome, valor] of [
      ["Plaqueta", o.plaqueta],
      ["Acessórios", o.dados.acessorios],
      ["Estado de chegada", o.dados.estado],
      ["Avarias", o.dados.avarias],
      ["Previsão para coleta", o.dados.prazo?.split("-").reverse().join("/")],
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
  const entrada = new Set(o.fotos.filter(f=>f.categoria===ETR).slice(0,4).map(f=>f.id));
  for (const [f, controle] of fotos) {
    controle.disabled = entrada.has(f.id) || f.categoria === ETPM;
    controle.checked = controle.disabled || !!anterior.fotos?.some(v=>v.id===f.id);
  }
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
