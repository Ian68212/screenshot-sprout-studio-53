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
  let pendingCheck;
  let active = false;
  let inactiveMessage = "O envio ao Bling aguarda a ativação da conexão de fotos da Rodrinox.";
  function check() {
    return pendingCheck ??= request("ordens-servico/conexao-fotos")
      .then(data => {
        if (data?.navegador === false) inactiveMessage = "A administração precisa configurar o navegador da integração de fotos no servidor.";
        else if (data?.execucao === false) inactiveMessage = data.motivo || "O navegador de fotos está instalado, mas a hospedagem ainda não conseguiu iniciá-lo.";
        else if (data?.perfil === false) inactiveMessage = "A administração precisa conectar o perfil de fotos da empresa ao Bling.";
        return active = data?.disponivel === true;
      }, () => { inactiveMessage = "Não foi possível consultar a conexão de fotos. Tente novamente."; return active = false; })
      .finally(() => { pendingCheck = undefined; });
  }
  let checked = false;
  return function addPhotoButtons(parent, row) {
    if (!checked) { checked = true; void check(); }
    const actions = element("div", undefined, parent, "ge-os-photo-actions");
    const notice = element("span", undefined, actions, "ge-os-photo-status");
    notice.setAttribute("role", "status");
    let busy = false;
    let pendingPhoto;
    const inputs = [];
    const controls = [];
    const number = String(row.numero), id = String(row.id);
    const obsolete = /RodrinoxAndroid/i.test(navigator.userAgent) && !/\bRodrinoxOSFoto\/2\b/.test(navigator.userAgent);
    async function send(file) {
      if (busy || !file) return;
      busy = true;
      controls.forEach(b => b.disabled = true);
      retry.hidden = true;
      notice.textContent = "Enviando foto para a OS " + number + "…";
      try {
        pendingPhoto = await prepareImage(file);
        const body = new FormData();
        body.append("arquivo", pendingPhoto, pendingPhoto.name);
        const result = await request("ordens-servico/" + id + "/fotos-bling?numero=" + number, { method: "POST", body });
        if (result.confirmado !== true || String(result.id) !== id || String(result.numero) !== number) {
          throw Error("O Bling ainda não confirmou a foto nesta ordem.");
        }
        pendingPhoto = undefined;
        notice.textContent = "Foto anexada e conferida no Bling · OS " + number + ".";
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
        if (!active) {
          notice.textContent = "Conferindo conexão da empresa…";
          const ready = await check();
          notice.textContent = ready ? "Conexão disponível. Toque novamente para selecionar a foto."
            : inactiveMessage;
          return;
        }
        if (useCamera && obsolete) {
          notice.textContent = "Atualize o aplicativo para tirar a foto. ";
          const download = element("a", "Baixar Rodrinox Pro 1.0.39", notice, "ge-os-link");
          download.href = "/colaborador/assets/Rodrinox-Pro-1.0.39-99.apk";
          download.download = "Rodrinox-Pro-1.0.39-99.apk";
          return;
        }
        picker.click();
      }, useCamera);
      control.setAttribute("aria-label", label + " na OS " + number);
      controls.push(control);
    }
    const retry = button(actions, "Conferir e tentar novamente", () => send(pendingPhoto));
    retry.hidden = true;
    actions.append(notice);
    return actions;
  };
}
