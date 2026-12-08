const limit = 5 * 1024 * 1024;

async function prepareImage(file) {
  if (file.size > 0 && file.size <= limit && ["image/jpeg", "image/png"].includes(file.type)) return file;
  if (!file.size || file.size > 32 * 1024 * 1024 || !file.type.startsWith("image/")) {
    throw Error("Escolha uma foto JPEG ou PNG. A imagem selecionada excede o limite ou tem formato inválido.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size > limit) throw Error();
    return new File([blob], "foto.jpg", { type: "image/jpeg" });
  } catch { throw Error("Não foi possível preparar esta imagem. Escolha uma foto JPEG ou PNG."); }
  finally { URL.revokeObjectURL(url); }
}

export function orderPhotoControls({ element, button, request }) {
  const notices = new Set();
  let refreshTimer;
  function schedule(delay) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, delay);
  }
  async function refresh() {
    for (const item of notices) if (!item.node.isConnected) notices.delete(item);
    if (!notices.size) return;
    const ids = [...new Set([...notices].map(item => item.id))];
    let hasPending = false;
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const items = [...notices].filter(item => batch.includes(item.id));
        const watched = [...new Set(items.map(item => item.receipt).filter(Boolean))].slice(0, 100);
        const query = new URLSearchParams({ ids: batch.join(",") });
        if (watched.length) query.set("fotos", watched.join(","));
        const data = await request("ordens-servico/fotos-resumo?" + query);
        for (const item of items) {
          const row = data.ordens?.find(r => String(r.ordem_id) === item.id);
          const pending = Number(row?.pendentes) || 0;
          const sent = Number(row?.anexadas) || 0;
          hasPending ||= pending > 0;
          const parts = [];
          if (sent) parts.push(sent === 1 ? "1 foto anexada no Bling" : sent + " fotos anexadas no Bling");
          if (pending) {
            parts.push(pending === 1 ? "1 foto aguardando envio" : pending + " fotos aguardando envio");
            if (data.estacaoRecente === false) parts.push("Aguardando conexão do computador de envio");
            else if (+row.aguardando || +row.conferir) parts.push("Aguardando conferência da estação no Bling");
          }
          item.node.textContent = parts.join(" · ");
          if (item.setup) item.setup.hidden = data.estacaoRecente !== false || !(pending || item.detail);
          if (item.recover) item.recover.hidden = !pending;
          if (item.receipt && data.recibos?.some(r => String(r.id) === item.receipt && String(r.ordem_id) === item.id && +r.confirmado === 1)) {
            item.notice.textContent = "Foto anexada e conferida no Bling · OS " + item.number + ".";
            item.receipt = undefined;
          }
        }
      }
    } catch { /* The next poll resumes tracking without resending the file. */ }
    schedule(hasPending ? 5000 : 20000);
  }
  function recoveryPanel(parent, id, numero, notice) {
    const panel = element("div", undefined, parent, "ge-os-recovery");
    panel.hidden = true;
    const control = button(parent, "Recuperar fotos pendentes", async () => {
      control.disabled = true;
      panel.hidden = false;
      panel.textContent = "Buscando as fotos desta ordem…";
      const path = "ordens-servico/" + id + "/fotos-pendentes";
      try {
        const { fotos, reserva } = await request(path, { method: "POST", body: { numero } });
        panel.replaceChildren();
        if (!fotos.length) { panel.textContent = "Nenhuma foto pendente."; schedule(100); return; }
        element("p", "Para conferência manual, baixe as fotos que faltam e confira a OS " + numero + " no Bling. Depois de salvar, reabra a ordem e confira cada nome em Anexos.", panel);
        for (const foto of fotos) {
          const line = element("div", undefined, panel, "ge-os-recovery-file");
          const link = element("a", foto.nome, line);
          link.href = "/colaborador/api/bling/" + path + "/" + encodeURIComponent(foto.tarefa) + "/arquivo";
          link.download = foto.nome;
          const label = element("label", undefined, line);
          const checked = element("input", undefined, label);
          checked.type = "checkbox";
          label.append(" Conferi este arquivo na OS " + numero + " do Bling");
          const done = button(line, "Registrar conferência", async () => {
            if (!checked.checked || done.disabled) return;
            done.disabled = true;
            try {
              await request("ordens-servico/fotos-chrome/" + foto.tarefa + "/confirmar", { method: "POST",
                body: { reserva, ordem: id, numero, nome: foto.nome, conferida: true } });
              line.remove();
              if (!panel.querySelector(".ge-os-recovery-file")) panel.textContent = "Conferência concluída.";
              notice.textContent = "Conferência registrada na OS " + numero + ".";
              schedule(100);
            } catch (error) { notice.textContent = error.message; done.disabled = false; }
          });
          done.disabled = true;
          checked.onchange = () => { done.disabled = !checked.checked; };
        }
      } catch (error) { panel.textContent = error.message || "Não foi possível recuperar as fotos."; }
      finally { control.disabled = false; }
    });
    control.hidden = true;
    parent.append(panel);
    return control;
  }
  return function addPhotoButtons(parent, row) {
    const actions = element("div", undefined, parent, "ge-os-photo-actions");
    const notice = element("span", undefined, actions, "ge-os-photo-status");
    notice.setAttribute("role", "status");
    const number = String(row.numero), id = String(row.id);
    let busy = false;
    let pendingPhoto;
    const inputs = [];
    const controls = [];
    async function send(file) {
      if (busy || !file) return;
      busy = true;
      item.receipt = undefined;
      controls.forEach(b => b.disabled = true);
      retry.hidden = true;
      notice.textContent = "Salvando foto na OS " + number + "…";
      try {
        pendingPhoto = await prepareImage(file);
        const body = new FormData();
        body.append("arquivo", pendingPhoto, pendingPhoto.name);
        const result = await request("ordens-servico/" + id + "/fotos-bling?numero=" + number, { method: "POST", body });
        if (String(result.id) !== id || String(result.numero) !== number || (!result.confirmado && !result.pendente)) {
          throw Error("O portal ainda não confirmou o recebimento. Tente novamente com a mesma foto.");
        }
        pendingPhoto = undefined;
        notice.textContent = result.confirmado ? "Foto anexada no Bling · OS " + number + "."
          : "Foto recebida pela Rodrinox. Aguardando confirmação do Bling para a OS " + number + ".";
        if (result.pendente) item.receipt = String(result.foto);
        schedule(350);
      } catch (error) {
        notice.textContent = error.message || "Envio sem confirmação.";
        retry.hidden = !pendingPhoto;
      } finally {
        busy = false;
        controls.forEach(b => b.disabled = false);
        inputs.forEach(i => i.value = "");
      }
    }
    for (const [useCamera, label] of [[true, "Anexar foto"], [false, "Escolher da galeria"]]) {
      const picker = element("input", undefined, actions);
      picker.type = "file";
      picker.accept = "image/*";
      if (useCamera) picker.setAttribute("capture", "environment");
      picker.hidden = true;
      picker.onchange = () => { if (picker.files[0]) { pendingPhoto = undefined; void send(picker.files[0]); } };
      inputs.push(picker);
      const control = button(actions, label, async () => {
        if (busy) return;
        picker.click();
      }, useCamera);
      control.setAttribute("aria-label", label + " na OS " + number);
      controls.push(control);
    }
    const retry = button(actions, "Conferir e tentar novamente", () => send(pendingPhoto));
    retry.hidden = true;
    actions.append(notice);
    const recover = window.rpGlobalAdmin ? recoveryPanel(actions, id, number, notice) : null;
    const node = element("small", undefined, actions, "ge-os-photo-status");
    const detail = Boolean(actions.closest("header"));
    let setup;
    if (window.rpGlobalAdmin) {
      setup = element("a", "Configurar computador de envio", actions, "ge-os-link");
      setup.href = "/colaborador/fotos-os/instalar.html";
      setup.target = "_blank";
      setup.rel = "noopener";
      setup.hidden = true;
    }
    const item = { id, number, node, notice, recover, setup, detail };
    notices.add(item);
    schedule(100);
    return actions;
  };
}
