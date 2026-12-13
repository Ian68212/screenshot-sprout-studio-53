(function (global) {
  "use strict";
  const base = "/fiscal/central/naturezas";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const metadata = ["naturezaId", "naturezaVersao", "naturezaSnapshot"];
  function attach({ form, api, saved = {}, items, replaceItems, changed, useDefault = false }) {
    const panel = document.createElement("section"); panel.className = "nfn-binding";
    panel.innerHTML = '<div class="nfn-controls"><label>Natureza cadastrada<select data-nfn-select aria-label="Selecionar natureza de operação"><option value="">Preenchimento manual</option></select></label><button type="button" data-nfn-apply>Aplicar natureza aos itens</button><button type="button" data-nfn-manage>Gerenciar naturezas</button></div><p role="status" class="nfn-status">Consultando as naturezas da empresa…</p><details class="nfn-search"><summary>Pesquisar no cadastro</summary><div><input type="search" placeholder="Descrição da natureza" maxlength="120" aria-label="Pesquisar natureza"><button type="button" data-nfn-search>Pesquisar</button><button type="button" data-nfn-more hidden>Mais naturezas</button></div></details>';
    form.firstElementChild?.after(panel);
    for (const key of metadata) { const input = document.createElement("input"); input.type = "hidden"; input.name = key; input.value = saved[key] || ""; panel.append(input); }
    const select = panel.querySelector("select"), status = panel.querySelector("[role=status]"), applyButton = panel.querySelector("[data-nfn-apply]");
    const state = { records: new Map(), options: [], defaults: {}, busy: false, seq: 0, page: 1, total: 0, selected: String(saved.naturezaId || ""), applied: !!saved.naturezaId, signature: null, userSelected: false };
    function info(message, error = false) { status.textContent = message; status.classList.toggle("nfn-error", error); }
    function data() {
      const { tipo, ambiente, ...dados } = Object.fromEntries(new FormData(form));
      dados.itens = JSON.stringify(items());
      for (const [key, id] of [["tributosInformados", "nfTaxes"], ["retencoesInformadas", "nfRetentions"]]) {
        const box = form.querySelector("#" + id); if (box) dados[key] = JSON.stringify(Object.fromEntries([...box.querySelectorAll("[data-nf-tax]")].map(x => [x.dataset.nfTax, x.value])));
      }
      return { tipo, ambiente, dados };
    }
    function signature() {
      const current = data(), d = current.dados;
      // The nature governs product rules and fiscal identity, not payment dates.
      return JSON.stringify({ tipo: current.tipo, ambiente: current.ambiente, fields: Object.fromEntries(["uf", "natureza", "serie", "numero", "crt", "presenca", "consumidorFinal", "finalidade", "frete", "seguro", "outras", "desconto", "cliente", "documento", "os", "obsNatureza", "obsFisco", "obsFiscoNatureza"].map(k => [k, d[k] || ""])), itens: d.itens, tributos: d.tributosInformados, retencoes: d.retencoesInformadas });
    }
    function selectedNote() {
      if (state.applied) return "Natureza vinculada: versão " + form.elements.naturezaVersao.value + ". As regras serão conferidas novamente ao salvar e gerar o XML.";
      return state.selected ? "Preencha o destinatário e os itens, depois aplique a natureza para conferir os campos e tributos." : "Selecione uma natureza cadastrada para aplicar suas regras à ficha.";
    }
    function renderOptions() {
      const records = [...state.options];
      if (state.selected && !records.some(x => String(x.id) === state.selected) && state.records.has(state.selected)) records.unshift(state.records.get(state.selected));
      select.innerHTML = '<option value="">Preenchimento manual</option>' + records.map(r => '<option value="' + esc(r.id) + '">' + esc(r.dados.descricao) + (r.dados.ativa ? "" : " · Inativa") + '</option>').join("");
      if (state.selected && !records.some(x => String(x.id) === state.selected)) select.insertAdjacentHTML("beforeend", '<option value="' + esc(state.selected) + '">Natureza #' + esc(state.selected) + '</option>');
      select.value = state.selected;
      applyButton.disabled = state.busy || !state.selected;
      form.elements.natureza.readOnly = state.applied;
      if(form.elements.obsFiscoNatureza)form.elements.obsFiscoNatureza.readOnly = state.applied;
      panel.querySelector("[data-nfn-more]").hidden = state.page * 50 >= state.total;
    }
    async function choices(append = false) {
      const seq = ++state.seq, page = append ? state.page + 1 : 1, term = panel.querySelector('input[type="search"]').value.trim();
      try {
        const [result, defaults] = await Promise.all([api(base + "?situacao=ativas&limite=50&pagina=" + page + "&busca=" + encodeURIComponent(term)), api(base + "/padroes")]);
        if (!form.isConnected || seq !== state.seq) return;
        state.page = page; state.total = Number(result.total || 0); state.defaults = defaults.padroes || {};
        state.options = append ? [...state.options, ...result.registros] : result.registros;
        for (const r of result.registros) state.records.set(String(r.id), r);
        if (useDefault && !state.userSelected && !state.applied) state.selected = String(state.defaults[form.elements.tipo.value] || "");
        if (state.selected && !state.records.has(state.selected)) {
          const r = await api(base + "/" + encodeURIComponent(state.selected));
          if (!form.isConnected || seq !== state.seq) return;
          state.records.set(String(r.id), r);
        }
        renderOptions(); info(selectedNote());
      } catch (error) { if (form.isConnected && seq === state.seq) info("Não foi possível carregar as naturezas: " + error.message, true); }
    }
    function clearLink() {
      metadata.forEach(k => { form.elements[k].value = ""; }); state.applied = false; state.signature = null; form.elements.natureza.readOnly = false;
    }
    function onChange(event) {
      if (state.busy || panel.contains(event.target)) return;
      if (state.applied && state.signature !== signature()) info("A ficha mudou. Clique em Aplicar natureza aos itens para atualizar e conferir as regras.");
    }
    select.addEventListener("change", () => {
      if (state.busy) return;
      state.userSelected = true; state.selected = select.value; clearLink(); renderOptions(); info(selectedNote());
    });
    form.addEventListener("input", onChange); form.addEventListener("change", onChange);
    form.elements.tipo.addEventListener("change", () => {
      if (!state.applied && !state.userSelected && useDefault) { state.selected = String(state.defaults[form.elements.tipo.value] || ""); choices(); }
    });
    async function apply() {
      if (state.busy || !state.selected) return;
      const record = state.records.get(state.selected); if (!record) { info("Reabra a seleção da natureza antes de aplicar.", true); return; }
      const before = data(), fingerprint = signature();
      state.busy = true; renderOptions(); select.disabled = true;
      const submitButtons = [...form.querySelectorAll('[type="submit"]'), ...document.querySelectorAll('[type="submit"][form="' + form.id + '"]')];
      const disabled = submitButtons.map(b => b.disabled); submitButtons.forEach(b => b.disabled = true);
      info("Aplicando a versão " + record.versao + " e conferindo as regras dos itens…");
      try {
        const result = await api(base + "/aplicar", { id: Number(record.id), versao: Number(record.versao), tipo: before.tipo, dados: before.dados });
        if (!form.isConnected) return;
        if (signature() !== fingerprint) throw Error("A ficha mudou durante a aplicação. Confira os dados e aplique novamente.");
        const d = result.dados;
        if (!d || !d.naturezaId || !d.itens) throw Error("Não foi possível conferir a aplicação da natureza.");
        if (form.dataset.reserved && (String(Number(d.serie)) !== String(Number(form.elements.serie.value)) || String(Number(d.numero)) !== String(Number(form.elements.numero.value)))) throw Error("A série ou o número da natureza diverge da reserva desta nota. Selecione uma natureza compatível.");
        const appliedItems = JSON.parse(d.itens); if (!Array.isArray(appliedItems)) throw Error("Os itens retornados precisam ser revisados.");
        for (const name of ["natureza", "serie", "crt", "presenca", "consumidorFinal", "finalidade", "uf", "obsNatureza", "obsFiscoNatureza", ...metadata]) {
          const value=d[name],control=form.elements.namedItem(name);
          if(control&&typeof value==="string")control.value=value;
        }
        replaceItems(appliedItems);
        for (const [key, id] of [["tributosInformados", "nfTaxes"], ["retencoesInformadas", "nfRetentions"]]) {
          const values = JSON.parse(d[key] || "{}"), box = form.querySelector("#" + id);
          if (box) for (const input of box.querySelectorAll("[data-nf-tax]")) input.value = values[input.dataset.nfTax] ?? "";
        }
        state.applied = true; state.selected = String(d.naturezaId); state.signature = signature(); renderOptions(); changed?.();
        info("Natureza aplicada. Confira os valores dos itens e salve a ficha. Versão utilizada: " + d.naturezaVersao + ".");
      } catch (error) { if (form.isConnected) info(error.message, true); }
      finally { state.busy = false; select.disabled = false; renderOptions(); submitButtons.forEach((b, i) => b.disabled = disabled[i]); }
    }
    panel.addEventListener("click", event => {
      if (event.target.closest("[data-nfn-apply]")) apply();
      if (event.target.closest("[data-nfn-search]")) choices();
      if (event.target.closest("[data-nfn-more]")) choices(true);
      if (event.target.closest("[data-nfn-manage]")) global.RodrinoxNaturezas.open({ api, onSaved: () => choices() });
    });
    panel.querySelector('input[type="search"]').addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); choices(); } });
    state.signature = state.applied ? signature() : null;
    renderOptions(); choices();
    return Object.freeze({ validateForSave() {
      if (state.busy) throw Error("Aguarde a aplicação da natureza de operação.");
      if (state.selected && (!state.applied || signature() !== state.signature)) throw Error("Aplique a natureza de operação aos itens e confira os valores antes de salvar.");
    } });
  }
  global.RodrinoxNaturezaVinculo = Object.freeze({ attach });
})(globalThis);
