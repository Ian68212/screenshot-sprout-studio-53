import { Inviter, Registerer, RegistererState, SessionState, UserAgent, Web } from "./telefonia-sip-0.21.2.js";

const DIGITOS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const LETRAS = ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ", "", "+", ""];
const FILTRO_NUMERO = /^\+?[0-9*#]{1,32}$/;
const SIGNATURA_FICTICIA = "00000000000000000000000000000000";

class TransporteUserVoz extends Web.Transport {
  async send(mensagem) {
    const fim = mensagem.indexOf("\r\n\r\n");
    const cabecalho = mensagem.slice(0, fim);
    const auth = /^(?:Proxy-)?Authorization: Digest ([^\r\n]+)$/im.exec(cabecalho);
    if (!auth) return super.send(mensagem);

    const campos = Object.fromEntries([...auth[1].matchAll(/(?:^|,\s*)([\w]+)=(?:"([^"]*)"|([^,\s]+))/g)]
      .map(([, chave, entreAspas, simples]) => [chave.toLowerCase(), entreAspas ?? simples]));
    const metodo = cabecalho.match(/^([A-Z]+) /)?.[1];
    const resposta = await fetch("/colaborador/api/telefonia/assinar", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Portal": "1" },
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        metodo, uri: campos.uri, realm: campos.realm, nonce: campos.nonce, algoritmo: campos.algorithm,
        qop: campos.qop, nc: campos.nc, cnonce: campos.cnonce,
      }),
    });
    if (!resposta.ok) throw new Error("O servidor recusou a autenticação SIP.");
    const { assinatura } = await resposta.json();
    if (!/^[a-f0-9]{32}$/.test(assinatura)) throw new Error("Autenticação SIP inválida.");
    const assinada = auth[0].replace(/\bresponse="[a-f0-9]{32}"/i, `response="${assinatura}"`);
    if (assinada === auth[0]) throw new Error("Cabeçalho de autenticação SIP inválido.");
    return super.send(cabecalho.replace(auth[0], assinada) + mensagem.slice(fim));
  }
}

export function montarDiscadorFixo(elemento, configuracao, ramais, mostrarChamada, sinalizar) {
  elemento.innerHTML = `
    <form class="telefonia-discagem">
      <div class="telefonia-conexao" role="status">Conectando ao ramal…</div>
      <div class="telefonia-chamada-recebida" hidden>
        <span class="telefonia-avatar" data-chamador-avatar aria-hidden="true"></span>
        <div><small>Chamada recebida</small><strong data-chamador-nome></strong><small data-chamador-ramal></small></div>
      </div>
      <label class="telefonia-numero">Número ou ramal
        <input type="text" inputmode="none" autocomplete="off" maxlength="33" placeholder="Digite o número">
      </label>
      <div class="telefonia-digitos" aria-label="Teclado numérico">
        ${DIGITOS.map((digito, i) => `<button type="button" data-digito="${digito}" aria-label="${digito}">
          <strong>${digito}</strong><small aria-hidden="true">${LETRAS[i] || " "}</small></button>`).join("")}
      </div>
      <div class="telefonia-acoes">
        <button type="submit" class="telefonia-ligar" disabled>Ligar</button>
        <button type="button" data-apagar aria-label="Apagar último dígito">⌫</button>
        <button type="button" class="telefonia-ligar" data-atender hidden>Atender</button>
        <button type="button" class="telefonia-desligar" data-desligar hidden>Encerrar</button>
        <button type="button" data-mudo hidden aria-pressed="false">Silenciar</button>
      </div>
      <p class="telefonia-mensagem" role="status"></p>
      <audio autoplay></audio>
    </form>`;
  const form = elemento.querySelector("form");
  const numero = form.querySelector("input");
  const conexao = form.querySelector(".telefonia-conexao");
  const mensagem = form.querySelector(".telefonia-mensagem");
  const ligar = form.querySelector("[type=submit]");
  const apagar = form.querySelector("[data-apagar]");
  const mudo = form.querySelector("[data-mudo]");
  const atender = form.querySelector("[data-atender]");
  const desligar = form.querySelector("[data-desligar]");
  const cartao = form.querySelector(".telefonia-chamada-recebida");
  const audio = form.querySelector("audio");
  let sessao;
  let registrada = false;
  let atendendo = false;
  let iniciadaEm;
  let relogio;
  let encerrar = false;
  let contextoAudio;
  let cadastro;
  let alerta;
  const androidPortal = /RodrinoxAndroid\//i.test(navigator.userAgent);
  let recuperando = false;
  let timerRecuperacao;
  async function recuperarRegistro() {
    if (!androidPortal || encerrar || registrada || sessao || recuperando || !cadastro || navigator.onLine === false || document.hidden) return;
    recuperando = true;
    try {
      if (!cliente.isConnected()) await cliente.reconnect();
      else await cadastro.register();
    } catch { atualizarConexao(false); }
    finally { recuperando = false; }
  }

  const cliente = new UserAgent({
    uri: UserAgent.makeURI(`sip:${configuracao.login}@${configuracao.dominio}`),
    contactName: configuracao.login,
    authorizationUsername: configuracao.login,
    authorizationHa1: SIGNATURA_FICTICIA,
    hackViaTcp: true,
    logBuiltinEnabled: false,
    logConfiguration: false,
    reconnectionAttempts: 3,
    reconnectionDelay: 2,
    transportConstructor: TransporteUserVoz,
    transportOptions: { server: configuracao.servidor, connectionTimeout: 5, traceSip: false },
    sessionDescriptionHandlerFactoryOptions: {
      peerConnectionConfiguration: { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] },
    },
    delegate: {
      onConnect() {
        if (cadastro && !encerrar) cadastro.register().catch(() => atualizarConexao(false));
      },
      onInvite(convite) {
        if (sessao || encerrar) return void convite.reject({ statusCode: 486 }).catch(() => {});
        receber(convite);
      },
      onDisconnect() {
        if (!encerrar) atualizarConexao(false);
      },
    },
  });

  function atualizarConexao(online) {
    registrada = online;
    conexao.dataset.online = String(online);
    conexao.textContent = online ? "Online" : "Discador desconectado";
    controles();
  }

  function controles() {
    const estabelecida = sessao?.state === SessionState.Established;
    ligar.hidden = Boolean(sessao);
    ligar.disabled = !registrada || !FILTRO_NUMERO.test(numero.value);
    apagar.hidden = Boolean(sessao);
    atender.hidden = !atendendo;
    desligar.hidden = !sessao;
    desligar.textContent = atendendo ? "Recusar" : "Encerrar";
    mudo.hidden = !estabelecida;
    numero.readOnly = Boolean(sessao);
  }

  function tocarCampainha() {
    if (!contextoAudio || contextoAudio.state !== "running") return;
    const agora = contextoAudio.currentTime;
    const tom = contextoAudio.createOscillator();
    const volume = contextoAudio.createGain();
    tom.type = "sine";
    tom.frequency.value = 440;
    volume.gain.setValueAtTime(0, agora);
    volume.gain.linearRampToValueAtTime(0.05, agora + 0.025);
    volume.gain.setValueAtTime(0.08, agora + 0.45);
    volume.gain.linearRampToValueAtTime(0, agora + 0.50);
    tom.connect(volume).connect(contextoAudio.destination);
    tom.start(agora);
    tom.stop(agora + 0.51);
  }

  function renderizarChamador(convite) {
    const identidade = convite.remoteIdentity;
    const usuario = identidade.uri.user;
    const login = String(usuario || "").toLowerCase();
    const ramal = ramais.find(pessoa => pessoa.identificadorSip?.toLowerCase() === login) ||
      ramais.find(pessoa => String(pessoa.numero) === usuario);
    const nome = ramal?.nome || usuario || "Número desconhecido";
    cartao.querySelector("[data-chamador-nome]").textContent = nome;
    cartao.querySelector("[data-chamador-ramal]").textContent = ramal ? `Ramal ${ramal.numero}` : "";
    const avatar = cartao.querySelector("[data-chamador-avatar]");
    avatar.textContent = ramal ? nome.split(/\s+/).filter(Boolean).slice(0, 2).map(v => v[0]).join("").toUpperCase() : "☎";
    if (ramal?.foto_url?.startsWith("/colaborador/api/perfil/foto/")) {
      const img = document.createElement("img");
      img.src = ramal.foto_url;
      img.alt = "";
      img.onerror = () => img.remove();
      avatar.append(img);
    }
    cartao.hidden = false;
    return { nome, foto: avatar.querySelector('img')?.src };
  }

  function acompanhar(novaSessao) {
    sessao = novaSessao;
    novaSessao.stateChange.addListener(estado => {
      if (sessao !== novaSessao) return;
      if ([SessionState.Established, SessionState.Terminated].includes(estado)) { alerta?.close(); sinalizar?.(null); }
      if (estado === SessionState.Established) {
        atendendo = false;
        iniciadaEm = Date.now();
        clearInterval(relogio);
        const duracao = () => {
          const segundos = Math.floor((Date.now() - iniciadaEm) / 1000);
          mensagem.textContent = `Em ligação · ${String(Math.floor(segundos / 60)).padStart(2, "0")}:${String(segundos % 60).padStart(2, "0")}`;
        };
        duracao();
        relogio = setInterval(duracao, 1000);
        audio.srcObject = novaSessao.sessionDescriptionHandler?.remoteMediaStream || null;
        audio.play().catch(() => {});
      }
      if (estado === SessionState.Terminated) {
        clearInterval(relogio);
        mensagem.textContent = iniciadaEm ? "Ligação encerrada." : mensagem.textContent;
        iniciadaEm = undefined;
        atendendo = false;
        sessao = null;
        cartao.hidden = true;
        audio.srcObject = null;
        mudo.setAttribute("aria-pressed", "false");
        mudo.textContent = "Silenciar";
      }
      controles();
    });
    controles();
  }

  function receber(convite) {
    atendendo = true;
    const chamador = renderizarChamador(convite);
    mensagem.textContent = "Chamando…";
    acompanhar(convite);
    sinalizar?.(chamador.nome, chamador.foto);
    if ((!document.hasFocus() || document.hidden) && window.Notification?.permission === "granted") {
      try {
        alerta = new Notification("Ligação recebida", { body: chamador.nome, icon: chamador.foto, tag: "chamada-" + convite.id });
        alerta.onclick = () => { window.focus(); mostrarChamada?.(); alerta.close(); };
      } catch {}
    }
    convite.progress({ statusCode: 180 }).catch(() => {});
    tocarCampainha();
    relogio = setInterval(tocarCampainha, 2600);
  }

  function desbloquearAudio() {
    if (typeof AudioContext !== "function") return;
    contextoAudio ??= new AudioContext();
    if (contextoAudio.state === "suspended") contextoAudio.resume().catch(() => {});
  }

  function erroMicrofone() {
    mensagem.textContent = "Não foi possível usar o microfone. Confira a permissão e o dispositivo de áudio.";
  }

  form.addEventListener("submit", async evento => {
    evento.preventDefault();
    if (!registrada || sessao || !FILTRO_NUMERO.test(numero.value)) return;
    desbloquearAudio();
    const destino = UserAgent.makeURI(`sip:${numero.value.replaceAll("#", "%23")}@${configuracao.dominio}`);
    const chamada = new Inviter(cliente, destino, { sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } } });
    mensagem.textContent = "Discando…";
    acompanhar(chamada);
    try {
      await chamada.invite({
        requestDelegate: {
          onReject: () => { mensagem.textContent = "A ligação não foi completada."; },
        },
      });
    } catch {
      erroMicrofone();
      await chamada.cancel().catch(() => {});
      if (sessao === chamada) {
        sessao = null;
        controles();
      }
    }
  });

  form.addEventListener("click", evento => {
    desbloquearAudio();
    const digito = evento.target.closest("[data-digito]")?.dataset.digito;
    if (digito && sessao?.state === SessionState.Established) {
      sessao.sessionDescriptionHandler?.sendDtmf(digito);
    } else if (digito && !sessao && numero.value.length < 33) {
      numero.value += digito;
      controles();
    }
  });
  numero.addEventListener("input", () => {
    numero.value = numero.value.replace(/[^\d*#+]/g, "").replace(/(?!^)\+/g, "");
    controles();
  });
  apagar.addEventListener("click", () => {
    numero.value = numero.value.slice(0, -1);
    controles();
  });
  atender.addEventListener("click", async () => {
    if (!atendendo) return;
    const convite = sessao;
    desbloquearAudio();
    clearInterval(relogio);
    atendendo = false;
    controles();
    try {
      await convite.accept({ sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } } });
    } catch {
      erroMicrofone();
      if (convite.state === SessionState.Initial) await convite.reject({ statusCode: 480 }).catch(() => {});
    }
  });
  desligar.addEventListener("click", () => {
    if (!sessao) return;
    if (sessao.state === SessionState.Established) sessao.bye().catch(() => {});
    else if (sessao instanceof Inviter) sessao.cancel().catch(() => {});
    else if (atendendo) sessao.reject({ statusCode: 486 }).catch(() => {});
    else sessao.bye().catch(() => {});
  });
  mudo.addEventListener("click", () => {
    const silenciar = mudo.getAttribute("aria-pressed") !== "true";
    for (const track of sessao?.sessionDescriptionHandler?.localMediaStream?.getAudioTracks() || []) {
      track.enabled = !silenciar;
    }
    mudo.setAttribute("aria-pressed", String(silenciar));
    mudo.textContent = silenciar ? "Reativar áudio" : "Silenciar";
  });

  const parar = async () => {
    if (encerrar) return;
    encerrar = true;
    sinalizar?.(null);
    clearInterval(relogio);
    clearInterval(timerRecuperacao);
    window.removeEventListener("online", recuperarRegistro);
    document.removeEventListener("visibilitychange", recuperarRegistro);
    document.removeEventListener("pointerdown", desbloquearAudio);
    alerta?.close();
    contextoAudio?.close().catch(() => {});
    await cliente.stop().catch(() => {});
  };
  window.addEventListener("pagehide", parar, { once: true });
  document.addEventListener("pointerdown", desbloquearAudio, { once: true });
  if (navigator.userActivation?.hasBeenActive) desbloquearAudio();

  return {
    atualizarRamais(lista) { ramais = lista; },
    selecionar(digitos) {
      if (sessao || !FILTRO_NUMERO.test(digitos)) return;
      numero.value = digitos;
      numero.focus();
      controles();
    },
    async conectar() {
      try {
        await cliente.start();
        cadastro = new Registerer(cliente, { expires: 600 });
        await new Promise((resolve, reject) => {
          const limite = setTimeout(() => reject(new Error("Tempo de registro SIP excedido.")), 10000);
          const concluir = callback => () => { clearTimeout(limite); callback(); };
          cadastro.stateChange.addListener(estado => {
            if (estado === RegistererState.Registered) {
              elemento.dataset.registroSip = "registrado";
              atualizarConexao(true);
              concluir(resolve)();
            } else if (estado === RegistererState.Unregistered) atualizarConexao(false);
          });
          cadastro.register({ requestDelegate: { onReject: resposta => {
            elemento.dataset.registroSip = String(resposta.message.statusCode);
            concluir(reject)();
          } } }).catch(concluir(reject));
        });
        if (androidPortal && !encerrar) {
          timerRecuperacao = setInterval(recuperarRegistro, 15000);
          window.addEventListener("online", recuperarRegistro);
          document.addEventListener("visibilitychange", recuperarRegistro);
        }
        return true;
      } catch {
        elemento.dataset.registroSip ||= "falhou";
        atualizarConexao(false);
        await parar();
        return false;
      }
    },
    parar,
  };
}
