// Interact only with the visible service-order form opened for the current job.
(() => {
  const text = el => (el?.innerText || el?.textContent || "").trim().replace(/\s+/g, " ");
  const visible = el => !!el?.getClientRects().length;
  const exactCell = (root, name) => [...root.querySelectorAll("tbody td")].find(td => text(td) === name);
  const buttons = (root, label) => [...root.querySelectorAll("button,a,[role=button]")].find(el => visible(el) && text(el) === label);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(fn, timeout = 12000) {
    const end = Date.now() + timeout;
    do { const result = fn(); if (result) return result; await sleep(150); } while (Date.now() < end);
    throw Error("O Bling ainda não confirmou a operação.");
  }
  function correct(o) {
    return location.hash === "#edit/" + o.id && /^\d+$/.test(o.numero) &&
      [...document.querySelectorAll("h1")].some(h => visible(h) && new RegExp("^Ordem de serviço\\s*[-–#]\\s*" + o.numero + "$", "i").test(text(h))) &&
      [...document.querySelectorAll(".Profile-name")].some(el => visible(el) && text(el) === "RODRINOXPRO");
  }
  async function panel(o) {
    await until(() => correct(o));
    const link = await until(() => [...document.querySelectorAll('a[href$="#attachments"]')].find(visible));
    const block = document.querySelector("#attachments");
    if (!visible(block)) link.click();
    return until(() => visible(block) && buttons(block,"Anexar arquivo") && block.querySelector("tbody td") && block);
  }
  const picker = () => [...document.querySelectorAll('[role="dialog"],.ui-dialog')].find(d =>
    visible(d) && text(d.querySelector(".ui-dialog-title")) === "Anexar" && d.querySelector('input[type="file"]'));
  async function process(msg) {
    const o = msg.ordem;
    if (!o || !/^[1-9]\d{0,17}$/.test(o.id) || !/^[1-9]\d{0,17}$/.test(o.numero) ||
        !(new RegExp("^OS-" + o.numero + "-[a-f0-9]{32}\\.(jpg|png)$")).test(o.nome)) throw Error("Ordem de serviço inválida.");
    const area = await panel(o);
    const found = !!exactCell(area, o.nome);
    if (msg.acao === "conferir") return { presente: found };
    if (msg.acao === "salvar") {
      const save = document.querySelector("#botaoSalvar");
      if (!correct(o) || !found || !visible(save) || save.disabled) throw Error("A OS não está pronta para salvar.");
      save.click(); return { salvando: true };
    }
    if (msg.acao !== "vincular") throw Error("Ação inválida.");
    if (found) return { existente: true };
    buttons(area,"Anexar arquivo").click();
    const dialog = await until(picker);
    let uploadNew = !o.tentou;
    if (o.tentou) {
      const search = dialog.querySelector('input[type=text]');
      if (search) {
        search.value = o.nome;
        search.dispatchEvent(new Event("input", { bubbles: true }));
        for (const kind of ["keydown","keyup"]) search.dispatchEvent(new KeyboardEvent(kind,{key:"Enter",code:"Enter",keyCode:13,which:13,bubbles:true}));
      }
      // The native list displays this message only after an empty search completes.
      await sleep(1000);
      const result = await until(() => exactCell(dialog, o.nome) || (search?.value === o.nome &&
        !dialog.querySelector("tbody tr") && /Nenhum arquivo encontrado/i.test(dialog.innerText) && "vazio"), 8000)
        .catch(() => { throw Error("Conferir o envio anterior na biblioteca do Bling."); });
      if (result === "vazio") uploadNew = true;
      else {
        const action = buttons(result.closest("tr"), "Anexar");
        if (!action) throw Error("Conferir o arquivo selecionado na biblioteca do Bling.");
        action.click();
      }
    }
    if (uploadNew) {
      if (!correct(o) || !["image/jpeg","image/png"].includes(o.mime) || typeof msg.imagem !== "string" || msg.imagem.length > 6990508)
        throw Error("Foto inválida.");
      const bytes = Uint8Array.from(atob(msg.imagem), c => c.charCodeAt(0));
      const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(n => n.toString(16).padStart(2,"0")).join("");
      if (o.nome !== "OS-" + o.numero + "-" + digest.slice(0,32) + (o.mime === "image/png" ? ".png" : ".jpg")) throw Error("A foto não corresponde à ordem.");
      const file = new File([bytes], o.nome, { type: o.mime });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = dialog.querySelector('input[type=file]');
      input.files = transfer.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await until(() => exactCell(area,o.nome), 30000);
    if (visible(dialog)) dialog.querySelector(".ui-dialog-titlebar-close")?.click();
    return { vinculada: true };
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id || msg?.tipo !== "bling") return;
    if (msg.acao === "pronto") { respond({ ok:true }); return; }
    process(msg).then(data => respond({ ok:true, data })).catch(err => respond({ ok:false, erro:err.message }));
    return true;
  });
})();
