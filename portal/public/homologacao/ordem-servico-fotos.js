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
          for (const item of notices) if (item.id === String(row.ordem_id)) {
            item.node.textContent = (android && parts.length ? "Fila anterior · " : "") + parts.join(" · ");
            if (item.recover) item.recover.hidden = !Number(row.pendentes);
          }
        }
      }
    } catch { /* A pending photo remains stored when the status cannot be refreshed. */ }
    schedule(20000);
  }
  function addSummary(actions, id, recover) {
    const node = element("small", undefined, actions, "ge-os-photo-status");
    notices.add({ id, node, recover });
    schedule(100);
    return node;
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
        element("p", "Baixe as fotos que faltam. Use Anexar foto para abrir a OS " + numero + " no Bling. Depois de salvar, reabra a ordem e confira cada nome em Anexos.", panel);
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
    const link = element("a", "Anexar foto", actions, "ge-os-link ge-os-primary");
    link.href = "https://www.bling.com.br/ordem.servicos.php#edit/" + id;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", "Anexar foto na OS " + number + " no Bling");
    link.onclick = () => {
      notice.textContent = "Na OS " + number + ", abra Anexos, selecione o arquivo e salve. Se o login abrir a página inicial do Bling, clique aqui em Anexar foto novamente.";
    };
    actions.append(notice);
    const recover = window.rpGlobalAdmin ? recoveryPanel(actions, id, number, notice) : null;
    addSummary(actions, id, recover);
    return actions;
  };
}
