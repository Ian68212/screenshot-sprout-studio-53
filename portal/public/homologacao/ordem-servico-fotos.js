const limit = 5 * 1024 * 1024;

export async function prepareImage(file) {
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
      controls.forEach(b => b.disabled = true);
      retry.hidden = true;
      notice.textContent = "Salvando foto na OS " + number + "…";
      try {
        pendingPhoto = await prepareImage(file);
        const body = new FormData();
        body.append("arquivo", pendingPhoto, pendingPhoto.name);
        const result = await request("ordens-servico/" + id + "/anexos?destino=portal&numero=" + number, { method: "POST", body });
        if (!result.id || String(result.ordem) !== id || String(result.numero) !== number) {
          throw Error("O portal ainda não confirmou o anexo. Tente novamente com a mesma foto.");
        }
        pendingPhoto = undefined;
        notice.textContent = result.repetido ? "Esta foto já está salva na OS " + number + "." : "Foto salva na OS " + number + ".";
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
    const attachments = element("ul", undefined, actions);
    const show = button(actions, "Ver anexos", async () => {
      show.disabled = true;
      try {
        const data = await request("ordens-servico/" + id + "/complementos");
        attachments.replaceChildren();
        for (const file of data.anexos) {
          const link = element("a", file.nome, element("li", undefined, attachments));
          link.href = "/colaborador/api/bling/ordens-servico/" + id + "/anexos/" + file.id;
        }
        if (!data.anexos.length) attachments.textContent = "Nenhum anexo nesta ordem.";
      } catch (error) { notice.textContent = error.message; }
      finally { show.disabled = false; }
    });
    actions.append(attachments);
    return actions;
  };
}
