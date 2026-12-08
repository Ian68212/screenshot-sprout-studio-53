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
  const android = /\bRodrinoxAndroid\//.test(navigator.userAgent);
  const direct = /\bRodrinoxOSFoto\/3\b/.test(navigator.userAgent);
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
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const data = await request("ordens-servico/fotos-resumo?ids=" + ids.slice(i, i + 100).join(","));
        for (const row of data.ordens || []) {
          const parts = [];
          if (+row.pendentes) parts.push(+row.pendentes === 1 ? "1 foto pendente de envio" : row.pendentes + " fotos pendentes de envio");
          if (+row.anexadas) parts.push(+row.anexadas === 1 ? "1 foto anexada no Bling" : row.anexadas + " fotos anexadas no Bling");
          if (+row.conferir) parts.push("Aguardando conferência no Chrome");
          for (const item of notices) if (item.id === String(row.ordem_id)) item.node.textContent = (android && parts.length ? "Fila do Chrome · " : "") + parts.join(" · ");
        }
      }
    } catch { /* A pending photo remains stored when the status cannot be refreshed. */ }
    schedule(20000);
  }
  function addSummary(actions, id) {
    const node = element("small", undefined, actions, "ge-os-photo-status");
    notices.add({ id, node });
    schedule(100);
    return node;
  }
  return function addPhotoButtons(parent, row) {
    const actions = element("div", undefined, parent, "ge-os-photo-actions");
    const notice = element("span", undefined, actions, "ge-os-photo-status");
    notice.setAttribute("role", "status");
    let busy = false;
    let pendingPhoto;
    const inputs = [];
    const controls = [];
    const number = String(row.numero), id = String(row.id);
    if (android) {
      for (const [source, label] of [["camera", "Anexar foto"], ["galeria", "Escolher da galeria"]]) {
        if (direct) {
          const link = element("a", label, actions, source === "camera" ? "ge-os-link ge-os-primary" : "ge-os-link");
          link.href = "rodrinox-os://foto?" + new URLSearchParams({ id, numero: number, origem: source });
          link.setAttribute("aria-label", label + " na OS " + number);
        } else {
          const control = button(actions, label, () => {
            notice.textContent = "Atualize o aplicativo para enviar a foto direto ao Bling. ";
            const download = element("a", "Baixar Rodrinox Pro 1.0.40", notice, "ge-os-link");
            download.href = "/colaborador/assets/Rodrinox-Pro-1.0.40-100.apk";
          }, source === "camera");
          control.setAttribute("aria-label", label + " na OS " + number);
        }
      }
      actions.append(notice);
      addSummary(actions, id);
      return actions;
    }
    async function send(file) {
      if (busy || !file) return;
      busy = true;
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
          : "Foto recebida na OS " + number + ".";
        if (result.pendente) summary.textContent = "Pendente de envio ao Bling.";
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
    const summary = addSummary(actions, id);
    return actions;
  };
}
