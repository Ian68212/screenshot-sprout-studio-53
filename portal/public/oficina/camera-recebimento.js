export function fotografar() {
  return new Promise((resolve, reject) => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Câmera do recebimento");
    const video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = "display:block;width:100%;max-height:65dvh;background:#111;object-fit:contain";
    const captura = document.createElement("button");
    captura.type = "button";
    captura.textContent = "Capturar foto";
    captura.disabled = true;
    const cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.textContent = "Cancelar";
    const status = document.createElement("p");
    status.textContent = "Abrindo a câmera…";
    dialog.append(video, status, captura, cancelar);
    document.body.append(dialog);
    let stream, terminou = false;
    const sair = (foto, erro) => {
      if (terminou) return;
      terminou = true;
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      window.removeEventListener("pagehide", cancelarFoto);
      dialog.remove();
      if (erro) reject(erro); else resolve(foto);
    };
    const cancelarFoto = () => sair(null);
    dialog.oncancel = cancelarFoto;
    cancelar.onclick = cancelarFoto;
    window.addEventListener("pagehide", cancelarFoto);
    dialog.showModal();
    video.onloadeddata = () => {
      status.textContent = "Enquadre o equipamento.";
      captura.disabled = false;
    };
    captura.onclick = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      captura.disabled = true;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0);
        canvas.toBlob(blob => blob
          ? sair(new File([blob], "recebimento.jpg", {type:"image/jpeg"}))
          : sair(null, Error("Falha ao capturar a foto.")), "image/jpeg", 0.92);
      } catch { sair(null, Error("Falha ao capturar a foto.")); }
    };
    (async () => {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1440}},audio:false});
        if (terminou) { camera.getTracks().forEach(track => track.stop()); return; }
        stream = camera;
        video.srcObject = stream;
        await video.play();
      } catch (e) {
        sair(null, Error(e.name === "NotAllowedError"
          ? "Permita o acesso à câmera nas configurações do aplicativo para tirar a foto."
          : "Não foi possível abrir a câmera. Confira se ela está disponível e tente novamente."));
      }
    })();
  });
}
