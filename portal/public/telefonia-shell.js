(async () => {
  const dock = document.querySelector("#sidebarAttendance #rp-attendance-dock");
  const main = document.querySelector("main");
  if (!main) return;
  if (!document.documentElement.hasAttribute("data-ligacao-liberada")) {
    await new Promise(resolve => window.addEventListener("rp-ligacao-liberada", resolve, {once:true}));
  }
  const atalho = document.createElement("button");
  atalho.type = "button";
  atalho.className = "telefonia-atalho";
  atalho.innerHTML = '<span class="rp-dock-icon" aria-hidden="true">☎</span><span>Ligação telefônica</span>';
  if (dock) dock.append(atalho);
  else document.getElementById("sidebarAttendance")?.append(atalho);

  const cadastro = document.getElementById("telefoniaAdminNav");
  const painel = document.createElement("section");
  painel.className = "telefonia-conteudo";
  painel.id = "telefonia-conteudo";
  painel.hidden = true;
  painel.innerHTML = `
    <div class="telefonia-status" hidden>
      <header class="telefonia-cabecalho">
        <div class="telefonia-titulo">
          <span class="telefonia-icone" aria-hidden="true">☎</span>
          <h2>Ligação telefônica</h2>
        </div>
        <details class="telefonia-opcoes">
          <summary aria-label="Opções da telefonia">⋮</summary>
          <div class="telefonia-menu">
            <button type="button" data-voltar-portal>Voltar ao portal</button><button type="button" data-reconectar-menu>Reconectar ramal</button>
            <button type="button" data-ativar-uservoz hidden>Usar Webphone da UserVoz</button>
            <a data-webphone hidden href="/colaborador/api/telefonia/discador" target="_blank" rel="noopener noreferrer">Abrir em outra aba ↗</a>
          </div>
        </details>
      </header>
      <a class="telefonia-browser" data-webphone hidden href="/colaborador/api/telefonia/discador" target="_blank" rel="noopener noreferrer">Ligar pelo navegador ↗</a>
      <div class="telefonia-corpo">
        <div class="telefonia-ramal">
          <p data-ramal-label hidden>Seu ramal</p>
          <p role="status"></p>
          <p data-webphone-aviso></p><p data-modo-telefonia hidden role="status"></p><button type="button" data-reconectar><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/></svg><span>Reconectar ramal</span></button>
        </div>
        <section data-painel-teclado aria-labelledby="telefonia-discador-titulo" hidden>
          <header><h3 id="telefonia-discador-titulo">Discador</h3></header>
          <div data-discador-fixo hidden></div>
          <div class="telefonia-teclado" data-webphone-embutido hidden>
            <p data-webphone-recolhido hidden>Para abrir o teclado, clique no telefone verde abaixo.</p>
          </div>
        </section>
        <section data-lista-ramais aria-labelledby="telefonia-ramais-titulo" hidden>
          <header><h3 id="telefonia-ramais-titulo">Ramais internos</h3><span data-ramais-total></span></header>
          <input type="search" placeholder="Buscar nome, cargo ou ramal" aria-label="Buscar por nome, cargo ou ramal">
          <ul></ul><p data-ramais-feedback role="status"></p>
        </section>
      </div>
    </div>`;
  const reconnectStyle = document.createElement("style");
  reconnectStyle.textContent = `#telefonia-conteudo button[data-reconectar]{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:0 0 auto;max-width:100%;padding:10px 14px;border:1px solid #575775;border-radius:10px;background:#292e48;color:#e0d8f8;font:600 13px system-ui,sans-serif;white-space:nowrap;cursor:pointer;transition:background .18s,border-color .18s}#telefonia-conteudo button[data-reconectar] svg{width:18px;height:18px;flex:none;color:#c5b8f2}#telefonia-conteudo button[data-reconectar]:hover:not(:disabled){background:#373d59;border-color:#8276a6}#telefonia-conteudo button[data-reconectar]:focus-visible{outline:2px solid #b6a7e8;outline-offset:3px}#telefonia-conteudo button[data-reconectar]:disabled{opacity:.65;cursor:wait}#telefonia-conteudo button[data-reconectar]:disabled svg{animation:rpReconnectSpin 1s linear infinite}@keyframes rpReconnectSpin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){#telefonia-conteudo button[data-reconectar]{transition:none}#telefonia-conteudo button[data-reconectar]:disabled svg{animation:none}}`;
  document.head.append(reconnectStyle);
  main.append(painel);

  const status = painel.querySelector(".telefonia-status");
  const opcoes = status.querySelector(".telefonia-opcoes");
  const dicaRecolhido = status.querySelector("[data-webphone-recolhido]");
  const tecladoFixo = status.querySelector("[data-discador-fixo]");
  const tecladoUserVoz = status.querySelector("[data-webphone-embutido]");
  const ativarUserVoz = status.querySelector("[data-ativar-uservoz]");
  const telaMovel = matchMedia("(max-width: 780px)");
  const larguraWebphone = 288;
  const alturaMinimaWebphone = 480;
  status.querySelector("[data-voltar-portal]").addEventListener("click", () => fechar());
  const botoes = [atalho, cadastro].filter(Boolean);
  let frame;
  let aberto;
  let anterior;
  let consulta;
  const androidPortal = /RodrinoxAndroid\//i.test(navigator.userAgent);
  let recuperarRamal = false;
  let consultandoRamal = false;
  let webphone;
  let origemWebphone;
  let discador;
  let origemAlternativa;
  let ajusteWebphone;
  let diretorio = [], consultaHabilitada = false, origemTocando, alertaCentral, contextoToque;
  function prepararToque() {
    if (typeof AudioContext !== "function") return;
    contextoToque ??= new AudioContext();
    contextoToque.resume().catch(() => {});
  }
  document.addEventListener("click", prepararToque, {once:true});
  async function verificarChamada() {
    try {
      if (!webphone || !consultaHabilitada) return;
      const resposta = await fetch("/colaborador/api/telefonia/meu-ramal?consulta=chamada", {cache:"no-store",signal:AbortSignal.timeout(10500)});
      if (!resposta.ok || !webphone) return;
      const { origem } = await resposta.json();
      if (origem && contextoToque?.state === "running") {
        const tom = contextoToque.createOscillator(), ganho = contextoToque.createGain();
        const agora = contextoToque.currentTime;
        tom.frequency.value = 440;
        ganho.gain.setValueAtTime(.075, agora);
        ganho.gain.exponentialRampToValueAtTime(.001, agora+.45);
        tom.connect(ganho).connect(contextoToque.destination); tom.start(); tom.stop(agora+.46);
      }
      if (origem === origemTocando || (!origem && !origemTocando)) return;
      origemTocando = origem;
      alertaCentral?.close();
      const pessoa = diretorio.find(p => p.identificadorSip === origem || String(p.numero) === origem);
      const nome = pessoa?.nome || origem;
      const foto = pessoa?.foto_url?.startsWith("/colaborador/api/perfil/foto/") ? pessoa.foto_url : undefined;
      sinalizar(nome, foto);
      if (nome && !document.hasFocus() && window.Notification?.permission === "granted") {
        alertaCentral = new Notification("Ligação recebida", {body:nome, icon:foto, tag:"telefone-portal"});
        alertaCentral.onclick = () => {window.focus(); if (aberto !== atalho) abrir(atalho);};
      }
    } catch {} finally { setTimeout(verificarChamada, 3000); }
  }

  function ajustarWebphone() {
    if (ajusteWebphone) return;
    ajusteWebphone = requestAnimationFrame(() => {
      ajusteWebphone = null;
      if (!webphone || !tecladoUserVoz.clientWidth) return;
      const padding = getComputedStyle(tecladoUserVoz);
      const larguraUtil = tecladoUserVoz.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
      const rolagem = telaMovel.matches ? status.scrollTop : main.scrollTop + window.scrollY;
      const topo = tecladoUserVoz.getBoundingClientRect().top + rolagem;
      const alturaUtil = telaMovel.matches ? window.innerHeight - topo - 44 : tecladoUserVoz.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom);
      // Em janelas muito baixas, preserve o tamanho dos controles e permita rolar a página.
      const escala = Math.min(webphone.hasAttribute("data-expandido") ? 1.6 : 1,
        larguraUtil / larguraWebphone, Math.max(.1, alturaUtil / webphone.height));
      tecladoUserVoz.style.setProperty("--webphone-escala", escala.toFixed(3));
    });
  }

  if (typeof ResizeObserver === "function") {
    const observarLayout = new ResizeObserver(ajustarWebphone);
    for (const elemento of [tecladoUserVoz, status.querySelector(".telefonia-ramal")]) observarLayout.observe(elemento);
  }
  window.addEventListener("resize", ajustarWebphone);

  ativarUserVoz.addEventListener("click", async () => {
    if (!discador || !origemAlternativa) return;
    const atual = discador;
    ativarUserVoz.disabled = true;
    await atual.componente?.parar();
    if (discador === atual) {
      atual.alternativo = true;
      mostrarWebphone(origemAlternativa);
      opcoes.open = false;
    }
    ativarUserVoz.disabled = false;
  });

  function fechar(restaurar = true) {
    if (!aberto) return;
    opcoes.open = false;
    painel.hidden = true;
    main.classList.remove("telefonia-aberta");
    aberto.setAttribute("aria-expanded", "false");
    aberto.classList.remove("active");
    if (restaurar && anterior?.isConnected) anterior.classList.add("active");
    aberto = null;
    anterior = null;
  }

  function montarWebphone(origem) {
    if (webphone && origem === origemWebphone) return;
    webphone?.remove();
    webphone = null;
    origemWebphone = origem;
    dicaRecolhido.hidden = true;
    if (!origem) return;

    const discador = document.createElement("iframe");
    discador.title = "Discador UserVoz";
    discador.width = larguraWebphone;
    discador.height = alturaMinimaWebphone;
    discador.allow = "microphone " + origem;
    discador.referrerPolicy = "no-referrer";
    discador.src = "/colaborador/api/telefonia/discador";
    discador.addEventListener("load", () => {
      discador.contentWindow.postMessage(location.origin, origem);
      discador.contentWindow.postMessage({ type: "suite-softphone-host", v: 1 }, origem);
    });
    webphone = discador;
    status.querySelector("[data-webphone-embutido]").append(discador);
  }

  const reconectar = status.querySelector("[data-reconectar]");
  async function reconectarManual() {
    if (reconectar.disabled) return;
    if (!window.confirm("Reconectar o ramal? Uma ligação em andamento poderá ser interrompida.")) return;
    reconectar.disabled = true;
    opcoes.open = false;
    try {
      consulta?.abort();
      const anterior = discador;
      discador = null;
      await anterior?.componente?.parar();
      montarWebphone(null);
      await atualizarRamal();
    } finally { reconectar.disabled = false; }
  }
  reconectar.onclick = reconectarManual;
  status.querySelector("[data-reconectar-menu]").onclick = reconectarManual;
  function mostrarWebphone(origem) {
    tecladoFixo.hidden = true;
    const avisoModo = status.querySelector("[data-modo-telefonia]");
    avisoModo.hidden = !origem;
    reconectar.hidden = false;
    const motivo = tecladoFixo.dataset.registroSip;
    avisoModo.textContent = origem ? "Webphone UserVoz ativo. " +
      (motivo && motivo !== "registrado" ? "Registro do discador do portal: " + motivo + "." : "") : "";
    tecladoUserVoz.hidden = !origem;
    ativarUserVoz.hidden = true;
    montarWebphone(origem);
    ajustarWebphone();
    for (const link of status.querySelectorAll("[data-webphone]")) link.hidden = !origem;
  }

  function mostrarDiscador(configuracao, origem, ramais) {
    origemAlternativa = origem;
    if (!configuracao || !window.WebSocket || !window.RTCPeerConnection) {
      discador?.componente?.parar();
      discador = null;
      mostrarWebphone(origem);
      return;
    }
    if (discador?.login === configuracao.login) {
      if (discador.alternativo) mostrarWebphone(origem);
      else {
        tecladoFixo.hidden = false;
        ativarUserVoz.hidden = !discador.componente;
        discador.componente?.atualizarRamais(ramais);
      }
      return;
    }
    discador?.componente?.parar();
    delete tecladoFixo.dataset.registroSip;
    const atual = { login: configuracao.login };
    discador = atual;
    montarWebphone(null);
    tecladoUserVoz.hidden = true;
    status.querySelector("[data-modo-telefonia]").hidden = true;
    tecladoFixo.hidden = false;
    tecladoFixo.textContent = "Carregando discador…";
    for (const link of status.querySelectorAll("[data-webphone]")) link.hidden = true;
    const exibirAlternativa = () => {
      if (discador !== atual) return;
      atual.alternativo = true;
      mostrarWebphone(origem);
    };
    import("./telefonia-discador.js?v=reconexao-android-20261202").then(async ({ montarDiscadorFixo }) => {
      if (discador !== atual) return;
      atual.componente = montarDiscadorFixo(tecladoFixo, configuracao, ramais, () => {
        if (aberto !== atalho) abrir(atalho);
      }, sinalizar);
      ativarUserVoz.hidden = !origem;
      if (!await atual.componente.conectar()) exibirAlternativa();
    }).catch(exibirAlternativa);
  }

  window.addEventListener("message", evento => {
    if (!webphone || evento.source !== webphone.contentWindow || evento.origin !== origemWebphone) return;
    let altura;
    if (evento.data === "abrir") altura = alturaMinimaWebphone;
    else if (evento.data === "fechar" || evento.data === "close") altura = 48;
    else if (evento.data?.type === "suite-softphone-resize") altura = Number(evento.data.height);
    if (!Number.isFinite(altura) || altura <= 0) return;
    const expandido = altura > 60;
    dicaRecolhido.hidden = expandido;
    webphone.toggleAttribute("data-expandido", expandido);
    webphone.height = Math.min(1000, Math.max(alturaMinimaWebphone, altura));
    ajustarWebphone();
  });

  async function atualizarRamal() {
    consulta?.abort();
    const requisicao = new AbortController();
    consulta = requisicao;
    consultandoRamal = true;
    const saida = status.querySelector(".telefonia-ramal [role=status]");
    const aviso = status.querySelector("[data-webphone-aviso]");
    const rotulo = status.querySelector("[data-ramal-label]");
    const painelTeclado = status.querySelector("[data-painel-teclado]");
    const listaRamais = status.querySelector("[data-lista-ramais]");
    listaRamais.hidden = true;
    painelTeclado.hidden = true;
    rotulo.hidden = true;
    aviso.textContent = "";
    saida.textContent = "Consultando seu ramal…";
    try {
      const resposta = await fetch("/colaborador/api/telefonia/meu-ramal?discador=fixo", { signal: requisicao.signal, cache: "no-store" });
      if (!resposta.ok) throw new Error();
      const { consultaChamadas, ramal, webphoneDisponivel, webphoneOrigem, discadorFixo, ramais = [] } = await resposta.json();
      if (requisicao.signal.aborted) return;
      recuperarRamal = !ramal || (!webphoneDisponivel && !discadorFixo);
      diretorio = ramais;
      consultaHabilitada = Boolean(consultaChamadas);
      mostrarDiscador(discadorFixo, webphoneDisponivel ? webphoneOrigem : null, ramais);
      painelTeclado.hidden = !webphoneDisponivel && !discadorFixo;
      const busca = listaRamais.querySelector("input");
      const feedback = listaRamais.querySelector("[data-ramais-feedback]");
      const normalizar = texto => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
      const render = () => {
        const termo = normalizar(busca.value.trim());
        const filtrados = ramais.filter(x => normalizar([x.nome, x.cargo, x.numero].join(" ")).includes(termo));
        listaRamais.querySelector("[data-ramais-total]").textContent = filtrados.length === 1 ? "1 ramal" : `${filtrados.length} ramais`;
        listaRamais.querySelector("ul").replaceChildren(...filtrados.map(({numero,nome,foto_url,cargo}) => {
          const item = document.createElement("li");
          const avatar = document.createElement("span"); avatar.className="telefonia-avatar";
          avatar.textContent=nome.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
          if(typeof foto_url==="string" && foto_url.startsWith("/colaborador/api/perfil/foto/")){
            const img=document.createElement("img");img.src=foto_url;img.alt="";img.loading="lazy";img.onerror=()=>img.remove();avatar.append(img);
          }
          const info=document.createElement("div");info.className="telefonia-pessoa";
          const title=document.createElement("strong");title.textContent=nome;
          const sub=document.createElement("small");sub.textContent=(cargo?cargo+" · ":"")+"Ramal "+numero+(String(numero)===String(ramal)?" · Você":"");
          info.append(title,sub);
          const btn=document.createElement("button");btn.type="button";btn.className="telefonia-copiar";btn.textContent="Usar "+numero;btn.title="Usar número no discador";
          btn.onclick=async()=>{
            if (discador?.componente && !discador.alternativo) {
              discador.componente.selecionar(String(numero));
              return;
            }
            try { await navigator.clipboard.writeText(String(numero)); feedback.textContent = "Ramal " + numero + " copiado. Cole no discador."; }
            catch { feedback.textContent = "Digite " + numero + " no discador."; }
          };
          item.append(avatar,info,btn);return item;
        }));
        feedback.textContent = filtrados.length ? "" : "Nenhum ramal encontrado.";
      };
      busca.value="";feedback.textContent="";busca.oninput=render;render();
      listaRamais.hidden = !ramal;
      rotulo.hidden = !ramal;
      if (ramal) aviso.textContent = webphoneDisponivel
        ? "Digite um número ou ramal no discador. Permita o acesso ao microfone se o navegador solicitar."
        : "O discador web ainda não está configurado para este ramal.";
      saida.textContent = ramal || "Nenhum ramal ativo está vinculado à sua conta.";
    } catch (erro) {
      if (!requisicao.signal.aborted && erro.name !== "AbortError") {
        recuperarRamal = true;
        saida.textContent = "Não foi possível consultar seu ramal.";
      }
    } finally {
      if (consulta === requisicao) consultandoRamal = false;
    }
  }

  function abrir(botao) {
    if (aberto === botao) return fechar();
    fechar();
    document.dispatchEvent(new CustomEvent("rp-portal-module-opening", { detail: "telefonia" }));
    anterior = document.querySelector("#menu .active");
    anterior?.classList.remove("active");
    aberto = botao;
    botao.setAttribute("aria-expanded", "true");
    botao.classList.add("active");
    if (botao === cadastro && !frame) {
      frame = document.createElement("iframe");
      frame.title = "Telefonia UserVoz · Administração";
      frame.src = "/colaborador/telefonia-admin.html?embedded=1";
      painel.append(frame);
    }
    if (frame) frame.hidden = botao !== cadastro;
    status.hidden = botao !== atalho;
    painel.hidden = false;
    main.classList.add("telefonia-aberta");
    if (telaMovel.matches) {
      document.querySelector(".side")?.classList.remove("open");
      document.getElementById("menuToggle")?.setAttribute("aria-expanded", "false");
    }
    if (botao === atalho && !discador && !webphone) atualizarRamal();
    ajustarWebphone();
  }

  const chamada = document.createElement("button");
  chamada.type = "button";
  chamada.className = "telefonia-aviso-global";
  chamada.hidden = true;
  chamada.setAttribute("aria-live", "polite");
  chamada.onclick = () => { if (aberto !== atalho) abrir(atalho); };
  document.body.append(chamada);
  const legenda = atalho.lastElementChild;
  const nomeAtalho = legenda.textContent;
  let tituloAnterior;
  function sinalizar(nome, foto) {
    if (!nome && chamada.hidden) return;
    if (nome && chamada.hidden) tituloAnterior = document.title;
    atalho.classList.toggle("telefonia-tocando", Boolean(nome));
    legenda.textContent = nome ? "Recebendo ligação…" : nomeAtalho;
    chamada.hidden = !nome;
    chamada.textContent = nome ? "☎ " + nome + " está ligando · Ver chamada" : "";
    if (nome && foto) {
      const avatar = document.createElement("img");
      avatar.src = foto; avatar.alt = ""; avatar.width = 36; avatar.height = 36;
      avatar.style.cssText = "border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px";
      avatar.onerror = () => avatar.remove();
      chamada.prepend(avatar);
    }
    document.title = nome ? "☎ " + nome + " está ligando" : tituloAnterior;
  }
  const avisos = document.createElement("button");
  avisos.type = "button";
  avisos.textContent = "Ativar notificações de chamadas";
  avisos.hidden = window.Notification?.permission !== "default";
  avisos.onclick = async () => {
    const permissao = await Notification.requestPermission();
    avisos.hidden = permissao !== "default";
  };
  status.querySelector(".telefonia-cabecalho").insertBefore(avisos, opcoes);
  atualizarRamal();
  verificarChamada();
  window.addEventListener("online", () => { if (!discador || discador.alternativo) atualizarRamal(); });
  if (androidPortal) {
    const recuperar = () => {
      if (document.hidden || navigator.onLine === false || consultandoRamal) return;
      if (recuperarRamal || (!discador && !webphone)) atualizarRamal();
    };
    document.addEventListener("visibilitychange", recuperar);
    window.addEventListener("focus", recuperar);
    window.addEventListener("pageshow", recuperar);
    setInterval(recuperar, 15000);
  }

  for (const botao of botoes) {
    botao.setAttribute("aria-controls", painel.id);
    botao.setAttribute("aria-expanded", "false");
    botao.addEventListener("click", event => { event.preventDefault(); abrir(botao); });
  }
  document.addEventListener("rp-portal-module-opening", evento => {
    if (evento.detail !== "telefonia") fechar(false);
  });
  document.addEventListener("click", evento => {
    const outro = evento.target.closest("#menu button, #menu a, #rp-attendance-dock button, #rp-attendance-dock a");
    if (outro && !botoes.includes(outro) && outro.id !== "contractsNav") fechar(false);
    if (outro?.id === "contractsNav") fechar();
  }, true);
})();
