import { api, el, fecha, link, modal, raiz } from "./ui.js";

import { declaracao, descricao } from "./termo-retirada.js";
export function comprovantes(parent, o) {
  for (const c of o.comprovantes || []) {
    const a = link("Ver comprovante de retirada · " + c.coletor, raiz + "/ordens/" + o.id + "/entregas/" + c.protocolo);
    a.target = "_blank"; a.rel = "noopener";
    const baixar = link("Baixar termo assinado em PDF", a.href + "?baixar=1");
    const original=link("PDF original arquivado",a.href+"?original=1&baixar=1");
    parent.append(a, baixar, original);
  }
}
export async function retirar(o, atualizar) {
  const rows = await api("/entregas/pendentes");
  if (o && !rows.some(r => r.id == o.id)) throw Error("Esta OS já saiu da fila de coleta.");
  const m = modal("Registrar retirada de equipamentos");
  if (!rows.length) {
    m.append(el("p", "Nenhum equipamento aguardando coleta."));
    return;
  }
  const dialog = m.closest("dialog");
  const fecharPadrao = dialog.querySelector("form");
  fecharPadrao.hidden = true;
  const estiloAnterior = dialog.style.cssText;
  const estiloConteudo = m.style.cssText;
  dialog.style.cssText = "width:min(1240px,calc(100vw - 8px));max-width:100vw;max-height:calc(100dvh - 8px);padding:0;border:0;border-radius:16px;overflow:auto";
  m.style.cssText = "display:block;padding:0;margin:0;width:auto;max-width:none";
  dialog.addEventListener("close", () => {
    dialog.style.cssText = estiloAnterior;
    m.style.cssText = estiloConteudo;
    fecharPadrao.hidden = false;
  }, {once:true});
  const host = el("div");
  m.replaceChildren(host);
  const view = host.attachShadow({mode:"open"});
  const folha = el("link");
  folha.rel = "stylesheet";
  folha.href = new URL("./retirada.css?v=retirada-cabecalho-1", import.meta.url);
  view.append(folha);
  const surface = el("div", null, "surface");
  view.append(surface);
  surface.innerHTML = layout;
  const get = id => view.getElementById(id);
  const coletor = get("nome"), cpf = get("cpf"), motorista = get("photo");
  const tela = get("signature"), ctx = tela.getContext("2d");
  const protocolo = crypto.randomUUID();
  const escolhas = rows.map(r => {
    const card = el("label", null, "machine");
    const box = el("input");
    box.type = "checkbox";
    box.checked = r.id == o?.id;
    box.setAttribute("aria-label", descricao(r));
    const info = el("div", null, "machine-info");
    const titulo = "OS RX-" + String(r.id).padStart(6,"0") + " · " + (r.tipo || "Equipamento");
    const detalhe = el("p");
    detalhe.append(el("span", r.plaqueta, "machine-code"), [r.serie && "Série " + r.serie, r.cliente].filter(Boolean).map(v => " · " + v).join(""));
    info.append(el("strong", titulo), detalhe);
    card.append(box, iconeEquipamento(), info, el("span","🟢 Disponível","available"));
    get("machines").append(card);
    return {box, card, r};
  });
  const lista = get("termText").querySelector("ul");
  const selecionados = () => escolhas.filter(v => v.box.checked).map(v => v.r);
  function atualizarTermo() {
    limpar();
    get("termName").textContent = coletor.value.trim() || "__________________";
    get("termCpf").textContent = cpf.value || "______________";
    const selecionadas = selecionados();
    lista.replaceChildren(...selecionadas.map(r => el("li", descricao(r))));
    for (const {card, box} of escolhas) card.classList.toggle("selected", box.checked);
    const valores = view.querySelectorAll(".inforow strong");
    ["tipo","plaqueta","serie","cliente"].forEach((key,i) => {
      valores[i].textContent = selecionadas.map(r => r[key] || "—").join(" · ") || "—";
    });
    view.querySelector(".ready").hidden = !selecionadas.length;
  }
  cpf.addEventListener("input", () => {
    cpf.value = cpf.value.replace(/\D/g,"").slice(0,11).replace(/^(\d{3})(\d)/,"$1.$2").replace(/\.(\d{3})(\d)/,".$1.$2").replace(/\.(\d{3})(\d)/,".$1-$2");
  });
  for (const e of [cpf,coletor,...escolhas.map(v=>v.box)]) e.addEventListener("input",atualizarTermo);
  ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.strokeStyle = "#123f70";
  let tracos = [], ponteiro = null;
  function limpar() {
    ponteiro = null; tracos = []; ctx.clearRect(0,0,tela.width,tela.height);
    get("canvasHint").hidden = false;
  }
  atualizarTermo();
  function ponto(e) {
    const r=tela.getBoundingClientRect();
    return [Math.max(0,Math.min(640,Math.round((e.clientX-r.left)*640/r.width))),
      Math.max(0,Math.min(180,Math.round((e.clientY-r.top)*180/r.height)))];
  }
  tela.onpointerdown = e => {
    if (ponteiro !== null || e.button !== 0) return;
    tela.setPointerCapture(e.pointerId); ponteiro = e.pointerId; tracos.push([ponto(e)]);
  };
  tela.onpointermove = e => {
    if (ponteiro !== e.pointerId) return;
    const linha=tracos.at(-1), anterior=linha.at(-1), atual=ponto(e);
    if (atual[0]===anterior[0] && atual[1]===anterior[1]) return;
    get("canvasHint").hidden = true;
    linha.push(atual); ctx.beginPath(); ctx.moveTo(...anterior); ctx.lineTo(...atual); ctx.stroke();
  };
  tela.onlostpointercapture = () => { ponteiro = null; };
  get("clearSig").onclick = limpar;
  get("closeTop").onclick = get("cancelBtn").onclick = fecha;
  motorista.onchange = () => { get("fileName").textContent = motorista.files[0]?.name || ""; };
  const previa = get("preview");
  let pdfUrl;
  const liberar = () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = null;
    get("previewPage").removeAttribute("src");
  };
  previa.addEventListener("close", liberar);
  dialog.addEventListener("close", liberar, {once:true});
  get("previewTerm").onclick = async () => {
    const botao = get("previewTerm");
    botao.disabled = true;
    get("erro").textContent = "";
    try {
      const form = new FormData();
      form.append("chave",protocolo);
      form.append("coletor",coletor.value.trim());
      form.append("cpf",cpf.value);
      form.append("itens",JSON.stringify(selecionados().map(r=>r.id)));
      form.append("assinatura",JSON.stringify(tracos.filter(l=>l.length>1)));
      if (motorista.files[0]) form.append("motorista",motorista.files[0]);
      const r = await fetch(raiz+"/entregas/previa",{method:"POST",body:form,headers:{"X-Portal":"1"}});
      if (!r.ok) throw Error((await r.json()).erro || "Falha ao gerar o termo.");
      const bytes=await r.blob();
      if (!dialog.open || !previa.isConnected) return;
      pdfUrl = URL.createObjectURL(bytes);
      get("previewPage").src = pdfUrl+"#view=Fit";
      get("previewOpen").href = pdfUrl;
      get("previewDownload").href = pdfUrl;
      previa.showModal();
    } catch (err) {
      get("erro").textContent = err.message;
    } finally { botao.disabled=false; }
  };
  get("closePreview").onclick = () => previa.close();
  const confirmar = get("confirmBtn");
  confirmar.onclick = async () => {
    confirmar.disabled = true;
    get("erro").textContent = "";
    try {
      const itens = selecionados().map(({id,versao})=>({id,versao}));
      const assinatura = tracos.filter(l=>l.length>1);
      if (!coletor.value.trim() || cpf.value.replace(/\D/g,"").length!==11 || !itens.length || !assinatura.length)
        throw Error("Informe nome e CPF, selecione os equipamentos e assine o termo.");
      const form = new FormData();
      for (const [k,v] of Object.entries({ chave:protocolo, coletor:coletor.value.trim(), cpf:cpf.value,
        assinatura:JSON.stringify(assinatura), itens:JSON.stringify(itens) })) form.append(k,v);
      if (motorista.files[0]) form.append("motorista",motorista.files[0]);
      await api("/entregas",form);
      fecha(); await atualizar(itens.find(v=>v.id == o?.id)?.id ?? itens[0].id);
    } catch (err) {
      get("erro").textContent = err.message;
    } finally {
      confirmar.disabled = false;
    }
  };
}

const simboloEquipamento = `<svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 11 6.5v13L16 29 5 22.5v-13Z" fill="#e0effc"/><path d="m5 9.5 11 6.4 11-6.4M16 16v13M10.5 6.2l11 6.4v5"/></svg>`;
function iconeEquipamento() {
  const icone = el("span", null, "machine-thumb");
  icone.innerHTML = simboloEquipamento;
  return icone;
}

const layout = `<div class="page">
  <main class="panel">
    <header class="hero">
      <div class="hero-copy"><div class="hero-icon">♙</div><div><h1>Registrar Retirada de Equipamentos</h1><p>Preencha as informações abaixo para registrar a retirada</p></div></div>
      <button class="close" id="closeTop" aria-label="Fechar">×</button>
    </header>
    <div class="body">
      <div class="layout">
        <section class="maincol">
          <div class="ident">
            <div class="field"><label for="nome"><span class="ico">👤</span> Nome do Motorista ou Responsável <b class="required">*</b></label><input id="nome" aria-label="Nome do motorista ou responsável pela retirada" maxlength="180" type="text" placeholder="Digite o nome completo..." autocomplete="name"></div>
            <div class="field"><label for="cpf"><span class="ico">▤</span> CPF de quem retira <b class="required">*</b></label><input id="cpf" type="tel" inputmode="numeric" maxlength="14" placeholder="000.000.000-00"></div>
          </div>

          <div class="sectionbar"><h2><span>⚙</span> Máquinas Aguardando Coleta</h2><div class="hintpill">🟢 &nbsp; Selecione uma ou mais máquinas</div></div>
          <div id="machines"></div>

          <section class="term">
            <h2><span>🔄</span> Termo de Retirada</h2>
            <div class="termtext" id="termText">Eu, <strong id="termName">__________________</strong>, CPF <strong id="termCpf">______________</strong>, confirmo que estou retirando da Rodrinox Pro os equipamentos relacionados abaixo.
              <ul></ul>
            </div>
          </section>

          <div class="sighead"><label>✍️ &nbsp; Assine abaixo com o dedo, a caneta ou o mouse.</label><button class="clear" id="clearSig">↶ &nbsp; Limpar assinatura</button></div>
          <div class="canvasbox"><canvas id="signature" aria-label="Assinatura de quem retira" width="640" height="180"></canvas><div class="canvas-hint" id="canvasHint"><b>✍</b><strong>Assine aqui</strong><small>Toque, desenhe ou use o mouse</small></div></div>

          <p id="erro" role="alert"></p><div class="actions">
            <label class="btn" for="photo"><span class="big">📷</span><span>Anexar Foto<br><small>(opcional)</small></span></label><input class="fileinput" id="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"><span class="file-name" id="fileName"></span>
            <button class="btn" id="previewTerm"><span class="big">▤</span> Visualizar Termo</button>
            <button class="btn cancel" id="cancelBtn"><span class="big">×</span> Cancelar</button>
            <button class="btn primary" id="confirmBtn" aria-label="Confirmar retirada"><span class="big">✓</span> Confirmar Retirada <span>›</span></button>
          </div>
        </section>

        <aside class="side">
          <div class="infobox">
            <div class="infohead"><span>ⓘ</span> Informações</div>
            <div class="infobody">
              <div class="inforow"><span class="symbol">⚙️</span><div><small>Equipamento</small><strong>—</strong></div></div>
              <div class="inforow"><span class="symbol">▣</span><div><small>Código</small><strong>—</strong></div></div>
              <div class="inforow"><span class="symbol">▥</span><div><small>Série</small><strong>—</strong></div></div>
              <div class="inforow"><span class="symbol" aria-hidden="true">${simboloEquipamento}</span><div><small>Setor</small><strong>—</strong></div></div>
            </div>
          </div>
          <div class="ready"><div class="check">✓</div><div><strong>Disponível para retirada</strong><small>Pronto para coleta</small></div></div>
          <div class="tips"><h3>💡 Dicas Importantes</h3><p><span>🟢</span> Assine corretamente o termo;</p><p><span>🟢</span> Confirme os dados antes de enviar;</p><p><span>🟢</span> Em caso de dúvida, consulte o administrativo.</p></div>

        </aside>
      </div>
    </div>
  </main>
</div>
<dialog id="preview" aria-label="Prévia do termo de retirada"><header><h2>Termo de retirada</h2><button class="btn" id="closePreview">Fechar termo</button></header><iframe id="previewPage" title="Termo de retirada em PDF"></iframe><footer><a class="btn" id="previewOpen" target="_blank" rel="noopener">Abrir para imprimir</a><a class="btn" id="previewDownload" download="Previa-retirada.pdf">Baixar prévia</a></footer></dialog>`;
