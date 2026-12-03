(() => {
  if (location.origin !== "https://suite.uservoz.com.br"
      || location.pathname !== "/suite/softphone_web.php"
      || !document.body || document.getElementById("rp-app-dialer")) return;

  const panel = document.createElement("main");
  panel.id = "rp-app-dialer";
  panel.setAttribute("aria-label", "Ligação telefônica");
  panel.innerHTML = `
    <header>
      <button type="button" class="rp-back" aria-label="Voltar ao portal">‹</button>
      <h1>Ligação telefônica</h1>
      <button type="button" class="rp-menu" aria-label="Mais opções" aria-expanded="false" aria-controls="rp-dialer-menu">⋮</button>
      <div id="rp-dialer-menu" hidden>
        <button type="button" class="rp-directory">Ramais</button>
        <button type="button" class="rp-reconnect">Reconectar ramal</button>
      </div>
    </header>
    <div class="rp-line">
      <span class="rp-ramal"></span>
      <span class="rp-number" aria-label="Número digitado"></span>
      <span class="rp-state" role="status">Conectando ao ramal…</span>
    </div>
    <div class="rp-grid" aria-label="Teclado numérico"></div>
    <div class="rp-actions">
      <button type="button" class="rp-action rp-speaker" aria-pressed="false" hidden>Viva-voz</button>
      <button type="button" class="rp-action rp-call" disabled>Ligar</button>
      <button type="button" class="rp-action rp-erase" aria-label="Apagar dígito">⌫</button>
      <button type="button" class="rp-action rp-mute" aria-pressed="false" hidden>Microfone</button>
      <button type="button" class="rp-action rp-end rp-reject" hidden>Recusar</button>
    </div>
    <footer class="rp-footer">
      <button type="button" class="rp-contacts">Contatos</button>
      <button type="button" class="rp-transfer" hidden>Transferir</button>
      <p class="rp-feedback" role="status" hidden></p>
    </footer>`;
  const style = document.createElement("style");
  style.textContent = panelCss;
  const viewport = document.querySelector('meta[name="viewport"]') || document.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
  if (!viewport.isConnected) document.head.append(viewport);
  document.head.append(style);
  document.body.append(panel);
  document.activeElement?.blur();

  const pick = (name) => panel.querySelector(".rp-" + name);
  const vendor = (id) => document.getElementById(id);
  const control = (id) => {
    const element = vendor(id);
    return element && element.style.display !== "none" ? element : null;
  };
  const letters = { 2: "ABC", 3: "DEF", 4: "GHI", 5: "JKL", 6: "MNO", 7: "PQRS", 8: "TUV", 9: "WXYZ" };
  let number = "";
  let speaker = false;
  let returning = false;
  let activeAudio = false;
  let nextAction = 0;
  let feedbackTimer;
  let transferSession;
  let incomingSession = null;
  let incomingCallId = 0;
  let incomingCallerLabel = "";
  const digits = [];

  function captureFocus(event) {
    if (event.target === vendor("telefone-numero-discar")) event.target.blur();
  }
  document.addEventListener("focusin", captureFocus, true);

  const readState = () => {
    const phone = window.softphone;
    const state = phone?.statusChamada;
    const active = state === "emChamada";
    const ringing = state === "iniciando" && phone.tipoChamada === "recebida";
    const dialing = state === "disponivel" && Boolean(phone.outgoingSession);
    return { phone, state, active, ringing, dialing, busy: dialing || active || state === "iniciando" || state === "cancelando" };
  };

  function syncIncomingCall(phone, busy) {
    const session = busy && phone?.tipoChamada === "recebida" ? phone.incomingSession ?? null : null;
    if (session !== incomingSession) {
      incomingSession = session;
      incomingCallId++;
      incomingCallerLabel = "";
    }
    return session ? incomingCallId : 0;
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function refresh() {
    const originalInput = vendor("telefone-numero-discar");
    const originalPanel = vendor("telefone");
    if (originalPanel && !originalPanel.inert) originalPanel.inert = true;
    if (originalInput && !originalInput.readOnly) {
      originalInput.readOnly = true;
      originalInput.inputMode = "none";
      originalInput.tabIndex = -1;
    }
    const { phone, state, active, ringing, dialing, busy } = readState();
    if (!active) transferSession = null;
    activeAudio = busy && !ringing;
    if (!activeAudio && !ringing) speaker = false;
    const extension = String(phone?.softphoneConfig?.ramal_number || "").match(/^\d{1,16}$/)?.[0];
    const incoming = syncIncomingCall(phone, busy);
    const target = busy ? (incoming && incomingCallerLabel) || String(phone?.numeroDestino || "") : number;
    const providerStatus = vendor("telefone-call-status")?.textContent?.trim();
    const terminal = ["Falhou", "Ocupado", "Cancelada"].includes(providerStatus) ? providerStatus : "";
    const duration = active && /^(?:\d{2}:){1,2}\d{2}$/.test(providerStatus || "") ? providerStatus : "";
    setText(pick("ramal"), extension ? "Ramal " + extension : "");
    setText(pick("number"), target);
    setText(pick("state"), active ? "Em chamada" + (duration ? " · " + duration : "")
      : ringing ? "Chamada recebida" : state === "cancelando" ? "Encerrando…"
      : busy ? "Ligando…" : terminal || (state === "disponivel" ? "Pronto para ligar"
      : state === "indisponivel" && phone?.registerer ? "Ramal indisponível" : "Conectando ao ramal…"));
    const call = pick("call");
    setText(call, ringing ? "Atender" : busy ? "Encerrar" : "Ligar");
    call.classList.toggle("rp-end", busy && !ringing);
    call.disabled = dialing || state === "cancelando"
      || (ringing ? !control("btnAnswer") : busy ? !control("btnHangup")
      : state !== "disponivel" || !number || !originalInput || !control("btnCall"));
    pick("speaker").hidden = !activeAudio;
    pick("speaker").setAttribute("aria-pressed", String(speaker));
    pick("erase").hidden = busy;
    pick("erase").disabled = !number;
    pick("mute").hidden = !active || !vendor("btnMute");
    pick("mute").setAttribute("aria-pressed", String(Boolean(vendor("btnMute")?.classList.contains("unable"))));
    pick("reject").hidden = !ringing || !control("btnReject");
    pick("contacts").hidden = busy;
    pick("transfer").hidden = !canTransfer(phone, active);
    for (const digit of digits) digit.disabled = busy && !active;
    if (returning && !busy) {
      returning = false;
      nextAction = 4;
    }
  }

  function addDigit(digit) {
    const { phone, active, busy } = readState();
    if (active) phone.enviaDTMF(digit);
    else if (!busy && number.length < 30) number += digit;
    refresh();
  }

  for (const digit of "123456789*0#") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "rp-digit";
    button.setAttribute("aria-label", digit);
    button.append(digit);
    if (letters[digit]) {
      const label = document.createElement("small");
      label.textContent = letters[digit];
      label.setAttribute("aria-hidden", "true");
      button.append(label);
    }
    button.addEventListener("click", () => addDigit(digit));
    pick("grid").append(button);
    digits.push(button);
  }

  function erase() {
    number = number.slice(0, -1);
    refresh();
  }
  function canTransfer(phone, active) {
    return active && Boolean(control("btnTransfer")) && typeof phone.transfer === "function"
      && Boolean(callSession(phone));
  }

  function callSession(phone) {
    return phone.tipoChamada === "recebida" ? phone.incomingSession : phone.outgoingSession;
  }

  function feedback(message) {
    const status = pick("feedback");
    clearTimeout(feedbackTimer);
    setText(status, message);
    status.hidden = !message;
    if (message) feedbackTimer = setTimeout(() => { status.hidden = true; }, 5500);
  }

  function showMenu(open) {
    vendor("rp-dialer-menu").hidden = !open;
    pick("menu").setAttribute("aria-expanded", String(open));
  }

  pick("erase").addEventListener("click", erase);
  pick("call").addEventListener("click", () => {
    const { state, ringing, busy } = readState();
    if (ringing) control("btnAnswer")?.click();
    else if (busy) control("btnHangup")?.click();
    else if (state === "disponivel" && /^\+?[0-9*#]{1,30}$/.test(number)) {
      const input = vendor("telefone-numero-discar");
      const call = control("btnCall");
      if (!input || !call) return;
      input.value = number;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      feedback("");
      call.click();
    }
    refresh();
  });
  pick("speaker").addEventListener("click", () => { speaker = !speaker; refresh(); });
  pick("mute").addEventListener("click", () => { vendor("btnMute")?.click(); refresh(); });
  pick("reject").addEventListener("click", () => control("btnReject")?.click());
  pick("menu").addEventListener("click", () => showMenu(vendor("rp-dialer-menu").hidden));
  pick("contacts").addEventListener("click", () => { nextAction = 1; });
  pick("directory").addEventListener("click", () => {
    showMenu(false);
    nextAction = 2;
  });
  pick("reconnect").addEventListener("click", () => {
    showMenu(false);
    nextAction = 5;
  });
  pick("transfer").addEventListener("click", () => {
    const { phone, active } = readState();
    if (canTransfer(phone, active)) {
      transferSession = callSession(phone);
      nextAction = 3;
    }
  });
  panel.addEventListener("click", (event) => {
    if (!event.target.closest("#rp-dialer-menu, .rp-menu")) showMenu(false);
  });
  pick("back").addEventListener("click", () => {
    const { busy, ringing } = readState();
    if (!busy) { nextAction = 4; return; }
    if (!confirm("Encerrar a chamada e voltar ao portal?")) return;
    const action = control(ringing ? "btnReject" : "btnHangup");
    if (action) {
      returning = true;
      action.click();
    } else nextAction = 4;
  });
  document.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (/^[0-9*#]$/.test(event.key)) {
      event.preventDefault();
      addDigit(event.key);
    } else if (event.key === "Backspace" && !pick("erase").disabled && !pick("erase").hidden) {
      event.preventDefault();
      erase();
    }
  });
  function incomingExtension(caller, config) {
    if (/^[0-9]{1,16}$/.test(caller)) return caller;
    const ownExtension = String(config?.ramal_number ?? "");
    const username = String(config?.username ?? "");
    if (!/^[0-9]{1,16}$/.test(ownExtension) || !username.endsWith(ownExtension)) return "";
    // UserVoz pode entregar o login SIP completo, como rodrigo-104.
    const prefix = username.slice(0, -ownExtension.length);
    if (!/^[a-z0-9_.-]{1,63}[-_.]$/i.test(prefix) || !caller.toLowerCase().startsWith(prefix.toLowerCase())) return "";
    const extension = caller.slice(prefix.length);
    return /^[0-9]{1,16}$/.test(extension) ? extension : "";
  }

  // Both the activity and the foreground service poll this same phone view.
  let nextLineCheck = Date.now() + 10000;
  let missedChecks = 0;
  let probing = false;
  let retryAfter = Number(sessionStorage.getItem("rpLineRetryAfter")) || 0;
  let retryDelay = Number(sessionStorage.getItem("rpLineRetryDelay")) || 20000;

  function callInProgress(phone, state) {
    const live = session => session && session.state !== "Terminated";
    return !["disponivel", "indisponivel"].includes(state) ||
      live(phone?.incomingSession) || live(phone?.outgoingSession);
  }

  function lineReady(phone, state) {
    const transport = phone?.registerer?.userAgent?.transport?.state;
    return phone?.registerer?.state === "Registered" && state === "disponivel" &&
      (transport == null || transport === "Connected");
  }

  async function checkRegistration() {
    const now = Date.now();
    if (now < nextLineCheck || probing) return;
    nextLineCheck = now + 10000;
    const { phone, state } = readState();
    if (!navigator.onLine || !phone || callInProgress(phone, state)) {
      missedChecks = 0;
      return;
    }
    if (lineReady(phone, state)) {
      missedChecks = 0;
      if (retryAfter) {
        retryAfter = 0;
        retryDelay = 20000;
        sessionStorage.removeItem("rpLineRetryAfter");
        sessionStorage.removeItem("rpLineRetryDelay");
      }
      return;
    }
    if (++missedChecks < 2 || now < retryAfter) return;
    probing = true;
    try {
      // Check that the dialer page is reachable before reloading a working view.
      const response = await fetch(location.href, {
        method: "HEAD", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000)
      });
      const latest = readState();
      if (!response.ok || !navigator.onLine || latest.phone !== phone ||
          callInProgress(phone, latest.state) || lineReady(phone, latest.state)) return;
      retryAfter = Date.now() + retryDelay;
      retryDelay = Math.min(120000, retryDelay * 2);
      sessionStorage.setItem("rpLineRetryAfter", String(retryAfter));
      sessionStorage.setItem("rpLineRetryDelay", String(retryDelay));
      location.reload();
    } catch {
      // Keep the dialer in place while the provider is unreachable.
    } finally {
      probing = false;
    }
  }
  window.addEventListener("online", () => { nextLineCheck = 0; });
  window.rpAndroidAudioRoute = () => activeAudio ? (speaker ? 2 : 1) : 0;
  window.rpAndroidDialerState = () => {
    void checkRegistration();
    const { phone, ringing, state, busy } = readState();
    const incoming = syncIncomingCall(phone, busy);
    const caller = String(incomingSession?.remoteIdentity?.uri?.user ?? "");
    const result = {
      route: window.rpAndroidAudioRoute(), action: nextAction, ringing,
      registered: phone?.registerer?.state === "Registered",
      online: Boolean(phone?.registerer && ["disponivel", "iniciando", "emChamada", "cancelando"].includes(state)),
      incomingCallId: incoming,
      incomingCallerLabel,
      caller: caller.slice(0, 64),
      callerExtension: incomingExtension(caller, phone?.softphoneConfig),
    };
    nextAction = 0;
    return result;
  };
  window.rpAndroidIdentifyCaller = (callId, label) => {
    const { phone, busy } = readState();
    const currentCallId = syncIncomingCall(phone, busy);
    if (!currentCallId || currentCallId !== callId) return;
    incomingCallerLabel = String(label ?? "");
    refresh();
  };
  window.rpAndroidChooseNumber = (destination, transfer) => {
    const { phone, active, busy } = readState();
    if (transfer) {
      const selectedSession = transferSession;
      transferSession = null;
      if (!canTransfer(phone, active) || callSession(phone) !== selectedSession) {
        feedback("A ligação precisa estar ativa para transferir.");
      } else if (/^\d{1,16}$/.test(destination)) {
        try {
          phone.transfer(destination);
          feedback("Transferência solicitada para o ramal " + destination + ".");
        } catch {
          feedback("Não foi possível solicitar a transferência.");
        }
      }
    } else if (busy) {
      feedback("Encerre a ligação antes de discar outro número.");
    } else if (/^\+?[0-9*#]{1,30}$/.test(destination)) {
      number = destination;
      feedback("");
      refresh();
    }
  };
  window.rpAndroidAnswer = () => { if (readState().ringing) control("btnAnswer")?.click(); };
  window.rpAndroidDecline = () => { if (readState().ringing) control("btnReject")?.click(); };
  window.rpAndroidTransferFailed = () => feedback("A central não concluiu a transferência.");
  refresh();
  setInterval(refresh, 240);
})();
