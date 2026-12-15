(() => {
  "use strict";
  const nav = document.getElementById("cp-nav");
  if (!nav) return;
  const mode = location.pathname.includes("/oficial") ? "oficial" : "homologacao";
  const apiBase = "/colaborador/api/central-pedidos/" + mode;
  const statusNames = {
    novo: "Novo pedido recebido", em_analise: "Em análise", planejamento: "Aguardando planejamento", previsao_os: "Enviado para previsão de ordem de serviço (OS)", pcp: "Encaminhado ao PCP",
    producao: "Em produção", expedicao: "Aguardando expedição", enviado_os: "Enviado para ordem de serviço",
    concluido: "Concluído", cancelado: "Cancelado",
  };
  const workflowNames = {...statusNames, excluidos:"Excluídos"};
  const typeNames = { fabricacao: "Fabricação", manutencao: "Manutenção", avaliacao: "Avaliação técnica", assistencia: "Assistência", outros: "Outros serviços" };
  const metricNames = { hoje: "Recebidos hoje", mes: "Recebidos no mês", ano: "Recebidos no ano", nao_vistos: "Ainda não vi",
    atrasados: "Atrasados" };
  const iconPaths = {
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
    more: "M12 5v.01M12 12v.01M12 19v.01",
    restore: "M3 12a9 9 0 1 0 3-7M3 3v6h6",
    package: "m3 7 9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10 M7.5 5l9 4v3",
    calendar: "M5 6h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M7 3v6 M17 3v6 M3 11h18 M8 15h2 M14 15h2 M8 18h2",
    chart: "M3 20h18 M6 16v-4 M12 16V8 M18 16V4",
    eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z M14.5 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0z",
    alert: "M10.4 4.8a1.8 1.8 0 0 1 3.2 0l7.3 13a1.6 1.6 0 0 1-1.4 2.4h-15a1.6 1.6 0 0 1-1.4-2.4z M12 9v4 M12 16.5h.01",
    search: "M16 10.5a5.5 5.5 0 1 0-11 0 5.5 5.5 0 0 0 11 0z M15 15l5 5",
    clock: "M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0z M12 7v5l3 2",
    forward: "M3 12h17 M14 6l6 6-6 6",
    production: "M3 21V8l6 4V8l6 4V4h4l2 17z M7 17h2 M12 17h2 M17 17h1",
    truck: "M2 6h12v10H2z M14 9h4l3 3v4h-7 M8 18a2 2 0 1 0-4 0 2 2 0 0 0 4 0z M19 18a2 2 0 1 0-4 0 2 2 0 0 0 4 0z",
    check: "M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0z M8 12l2.5 2.5L16 9",
    cancel: "M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0z M9 9l6 6 M15 9l-6 6",
    filter: "M3 5h18l-7 8v5l-4 2v-7z",
  };
  const statusIcons = { novo: "package", em_analise: "search", planejamento: "clock", previsao_os: "calendar", pcp: "forward",
    producao: "production", expedicao: "truck", enviado_os: "forward", concluido: "check", cancelado: "cancel" };
  const metricIcons = { hoje: "package", mes: "calendar", ano: "chart", nao_vistos: "eye", atrasados: "alert", excluidos:"trash", ...statusIcons };
  const icon = key => `<svg class="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${iconPaths[key]}"></path></svg>`;
  const metricCards = labels => Object.entries(labels).map(([key, label]) => `<button type="button" data-metric="${key}" aria-pressed="false">
    <span class="cp-metric-icon">${icon(metricIcons[key])}</span><span class="cp-metric-label">${label}</span><strong>—</strong>
    </button>`).join("");
  const fieldNames = { cliente: "Cliente", restaurante: "Restaurante", cnpj: "CNPJ", numero: "Número do pedido",
    responsavel: "Responsável", descricao: "Descrição", inicio: "Recebidos a partir de", fim: "Recebidos até" };
  const eventNames = { pedido_recebido: "Pedido recebido", pedido_excluido:"Pedido enviado à lixeira", pedido_restaurado:"Pedido restaurado da lixeira", versao_importada: "Nova versão recebida", pedido_alterado: "Dados operacionais alterados",
    ordem_servico_enviada: "Ordem de serviço confirmada no ERP", ordem_servico_local:"OS aberta na oficina", os_historica_cancelada: "OS e pedido cancelados no portal", pedido_reativado_na_coleta: "Pedido reativado e integrado à nova OS", previsao_os_enviada: "Enviado para previsão de ordem de serviço (OS)", previsao_os_convertida: "Previsão convertida em OS oficial",
    pedido_cadastrado_na_coleta: "Pedido cadastrado na coleta", destino_os_confirmado: "Destino da OS confirmado",
    destino_os_desvinculado: "Pedido desvinculado da coleta", pedido_baixado_na_coleta: "Pedido baixado na coleta",
    pedido_cancelado_na_coleta: "Pedido cancelado na coleta", baixa_coleta_desfeita: "Baixa da coleta desfeita",
    encaminhado_pcp: "Encaminhado ao PCP", op_vinculada: "Ordem de produção vinculada", tarefa_criada: "Tarefa criada", anexo_adicionado: "Anexo incluído", comentario: "Comentário", ocorrencia: "Ocorrência" };
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const show = value => escape(value ?? "—");
  const searchText = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const photoUrl = value => /^(?:\/(?!\/)|https:\/\/)/i.test(value || "") ? value : "";
  function personCard(person, full = false) {
    if (!person?.nome) return '<span class="cp-unassigned">Sem responsável</span>';
    const initials = person.nome.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toUpperCase();
    const photo = photoUrl(person.foto_url);
    const position = [person.cargo, person.departamento].filter(Boolean).join(" · ");
    return `<span class="cp-person"><span class="cp-avatar" aria-hidden="true">${escape(initials)}
      ${photo ? `<img src="${escape(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
      <span class="cp-person-info"><strong>${escape(person.nome)}</strong>${full ? `
      ${position ? `<span>${escape(position)}</span>` : ""}<span class="cp-person-email">${escape(person.email || "Sem e-mail cadastrado")}</span>` : ""}</span></span>`;
  }

  function orderPerson(order) {
    return { nome: order.responsavel_interno, foto_url: order.responsavel_foto };
  }

  function participantsCard(order) {
    const pessoas=order.participantes;
    if(!pessoas?.length)return personCard(orderPerson(order));
    return `<div style="display:grid;gap:8px">${pessoas.map(p=>`<div>${personCard(p)}<small style="display:block;margin-left:37px;line-height:1.35;overflow-wrap:anywhere">${escape(p.papeis.join(" · "))}</small></div>`).join("")}</div>`;
  }

  document.addEventListener("error", event => {
    if (event.target.matches?.(".cp-avatar img")) event.target.remove();
  }, true);
  const stamp = value => value ? new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
  }).format(new Date(value)) : "—";
  const day = value => value ? value.split("-").reverse().join("/") : "—";
  const money = (value, currency) => value == null ? "—" : Number(value).toLocaleString("pt-BR", { style: "currency", currency, maximumFractionDigits: 6 });
  const qty = value => value == null ? "—" : Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
  const select = (name, label, values, current, emptyLabel) => `<label>${label}<select name="${name}">${emptyLabel ? `<option value="">${emptyLabel}</option>` : ""}
    ${Object.entries(values).map(([key, value]) => `<option value="${escape(key)}"${String(current) === key ? " selected" : ""}>${escape(value)}</option>`).join("")}
    </select></label>`;
  const title = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const attachment = (path, label, preview) => `<li><strong>${show(label)}</strong><div class="cp-actions">
    ${preview ? `<a href="${path}?ver=1" target="_blank" rel="noopener">Visualizar TXT</a>` : ""}
    <a href="${path}" download>Baixar</a></div></li>`;
  let summary, activeRoot, navRequest;
  let state = new URLSearchParams();
  let newestList = 0;

  async function api(path, method = "GET", body) {
    const multipart = body instanceof FormData;
    const response = await fetch(apiBase + path, {
      method, credentials: "same-origin", cache: "no-store",
      headers: { Accept: "application/json", "X-Portal": "1", ...(body && !multipart ? { "Content-Type": "application/json" } : {}) },
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.erro || "Não foi possível acessar a Central de Pedidos."),
      { status: response.status, codigo: data.codigo });
    return data;
  }

  function navigateOrder(id) {
    if (!id || nav.hidden) return;
    navRequest = String(id);
    window.dispatchEvent(new Event("rp-pedidos-open"));
  }

  function publishAlerts() {
    const area = document.querySelector("#rp-mobile-notifications");
    if (!area) return;
    area.closest(".top")?.classList.toggle("cp-notifications-enabled", Boolean(summary?.permissions.notificacoes));
    area.querySelector(".cp-alerts")?.remove();
    if (summary?.permissions.notificacoes && summary.avisos.length) {
      const group = document.createElement("div");
      group.className = "cp-alerts";
      const label = document.createElement("strong");
      label.textContent = "Central de Pedidos";
      group.append(label);
      for (const order of summary.avisos) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${order.cliente} · ${order.restaurante} · #${order.numero} · ${(order.descricao || "Novo pedido").slice(0, 85)}`;
        button.onclick = () => {
          area.classList.remove("open");
          document.querySelector("#rp-mobile-bell")?.setAttribute("aria-expanded", "false");
          navigateOrder(order.id);
        };
        group.append(button);
      }
      area.append(group);
    }
    window.dispatchEvent(new CustomEvent("rp-notification-state", { detail: { source: "pedidos", count: summary?.totalAvisos || 0 } }));
  }

  async function refreshSummary() {
    try {
      summary = await api("/resumo");
      nav.hidden = false;
      const counter = nav.querySelector(".cp-count");
      counter.hidden = !summary.counts.nao_vistos;
      counter.textContent = summary.counts.nao_vistos > 99 ? "99+" : summary.counts.nao_vistos;
      publishAlerts();
      if (activeRoot?.isConnected && !activeRoot.closest("[hidden]")) drawMetrics(activeRoot);
      return summary;
    } catch (error) {
      if ([401, 403, 404].includes(error.status)) {
        summary = null;
        nav.hidden = true;
        publishAlerts();
      }
      return null;
    }
  }

  function drawMetrics(root) {
    if (!summary) return;
    for (const button of root.querySelectorAll("[data-metric]")) {
      const key = button.dataset.metric;
      button.querySelector("strong").textContent = summary.counts[key] ?? "—";
    }
  }

  function paramsFromForm(form) {
    return new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
  }

  function syncForm(form, params) {
    for (const field of form.elements) if (field.name) field.value = params.get(field.name) || "";
  }

  function applyMetric(root, metric) {
    if (!summary) return;
    const now = summary.counts.data;
    state = new URLSearchParams();
    if (["hoje", "mes", "ano"].includes(metric)) {
      const start = { hoje: now, mes: now.slice(0, 8) + "01", ano: now.slice(0, 4) + "-01-01" };
      state.set("inicio", start[metric]);
      state.set("fim", now);
    } else if (metric === "nao_vistos") state.set("visualizacao", "minha");
    else if (metric === "atrasados") state.set("atrasados", "1");
    else if (metric === "excluidos") state.set("excluidos", "1");
    else state.set("status", metric);
    syncForm(root.querySelector("form"), state);
    root.querySelectorAll("[data-metric]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.metric === metric)));
    loadList(root);
  }

  async function loadList(root) {
    const token = ++newestList;
    const list = root.querySelector(".cp-results");
    const exporter = root.querySelector(".cp-export");
    if (exporter) exporter.href = apiBase + "/exportar?" + state;
    root.querySelector(".cp-results-head h3").textContent=state.get("excluidos")==="1"?"Excluídos · Lixeira":"Pedidos";
    list.textContent = "Carregando pedidos…";
    try {
      const { rows, total, page } = await api("/pedidos?" + state);
      if (token !== newestList || !root.isConnected) return;
      root.querySelector(".cp-result-count").textContent = `${total} ${total === 1 ? "pedido" : "pedidos"}`;
      list.innerHTML = rows.length ? `<div class="cp-table cp-order-table"><table><thead><tr><th>Pedido e descrição</th><th>Restaurante</th><th>Recebimento</th><th>Status</th><th>Responsável interno</th><th>Ações</th></tr></thead><tbody>
        ${rows.map(order => `<tr><td><div class="cp-order-label">${icon("package")}<button type="button" class="cp-link" data-order="${order.id}">#${show(order.numero)}</button>
          ${order.nao_visto ? '<span class="cp-unread">Ainda não vi</span>' : ""}${order.nunca_visto ? '<span class="cp-unread">Ninguém abriu</span>' : ""}</div>
          <small class="cp-order-client">${show(order.cliente)}</small><span class="cp-order-description">${show(order.descricao)}</span></td>
          <td>${show(order.restaurante)}<small>${show(order.cnpj)}</small></td>
          <td><span class="cp-received">${icon("calendar")}<time datetime="${escape(order.recebido_em)}">${stamp(order.recebido_em)}</time></span></td>
          <td>${order.excluido_em ? `<span class="cp-status" data-status="excluido">${icon("trash")}Excluído</span><small>${stamp(order.excluido_em)} · ${show(order.excluido_por_nome)}</small><small>Status anterior: ${show(statusNames[order.status])}</small>` : `<span class="cp-status" data-status="${escape(order.status)}">${icon(statusIcons[order.status] || "package")}${show(statusNames[order.status])}</span>`}</td>
          <td>${participantsCard(order)}${order.prazo ? `<small>Prazo ${day(order.prazo)}</small>` : ""}</td>
          <td><div class="cp-row-actions"><button type="button" class="cp-view-order" data-order="${order.id}" aria-label="Visualizar pedido #${show(order.numero)}"
            title="Visualizar pedido">${icon("eye")}</button>${summary?.permissions.excluir ? `<button type="button" class="cp-view-order cp-more-order" data-order-menu="${order.id}" data-numero="${escape(order.numero)}" data-excluido="${order.excluido_em?"1":"0"}" aria-label="Ações do pedido #${show(order.numero)}" aria-haspopup="menu" title="Mais ações">${icon("more")}</button>` : ""}</div></td></tr>`).join("")}</tbody></table></div>`
        : (state.get('excluidos')==='1' ? '<p class="cp-empty">Nenhum pedido na lixeira.</p>' : '<p class="cp-empty">Nenhum pedido encontrado nesse recorte.</p>');
      if (total > 40) list.insertAdjacentHTML("beforeend", `<div class="cp-pagination"><button type="button" data-page="${page - 1}" ${page === 1 ? "disabled" : ""}>Anterior</button>
        <span>Página ${page} de ${Math.ceil(total / 40)}</span><button type="button" data-page="${page + 1}" ${page * 40 >= total ? "disabled" : ""}>Próxima</button></div>`);
    } catch (error) {
      if (token === newestList) list.textContent = error.message;
    }
  }

  function openRowMenu(root,button){
    document.querySelector(".cp-row-menu")?.remove();
    const restaurar=button.dataset.excluido==="1", id=button.dataset.orderMenu, numero=button.dataset.numero;
    const menu=document.createElement("div");
    menu.className="cp cp-row-menu";
    menu.setAttribute("popover","auto");menu.setAttribute("role","menu");
    const action=document.createElement("button");action.type="button";action.setAttribute("role","menuitem");
    action.innerHTML=icon(restaurar?"restore":"trash")+(restaurar?"Restaurar pedido":"Excluir pedido");
    menu.append(action);document.body.append(menu);
    const rect=button.getBoundingClientRect();
    if(typeof menu.showPopover==="function")menu.showPopover();
    menu.style.left=Math.max(8,Math.min(rect.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+"px";
    menu.style.top=Math.max(8,Math.min(rect.bottom+5,innerHeight-menu.offsetHeight-8))+"px";
    menu.addEventListener("toggle",e=>{if(e.newState==="closed")menu.remove();});
    action.focus();
    action.onclick=async()=>{
      menu.remove();
      if(!confirm(restaurar?"Restaurar o pedido #"+numero+"?":"Mover o pedido #"+numero+" para a lixeira? Os documentos e vínculos existentes serão preservados."))return;
      button.disabled=true;
      try{
        await api("/pedidos/"+id+"/lixeira","POST",{restaurar});
        state.delete("pagina");
        await refreshSummary();
        if(root.isConnected)await loadList(root);
      }catch(e){alert(e.message);button.disabled=false;}
    };
  }

  function renderAssignees(form, users, pedido) {
    if (!form.isConnected) return;
    const current = String(pedido.responsavel_id ?? "");
    const search = form.querySelector('input[type="search"]');
    const emailFilter = form.querySelector("select");
    const input = form.elements.responsavel_id;
    const preview = form.querySelector(".cp-assignee-current");
    const save = form.querySelector('button[type="submit"]');
    const results = form.querySelector(".cp-assignee-options");
    const byName = new Intl.Collator("pt-BR", { sensitivity: "base" });
    const people = users.slice().sort((a, b) => byName.compare(a.nome, b.nome));
    const directory = new Map(people.map(user => [String(user.id), user]));
    const indexes = people.map(user => searchText([user.nome, user.cargo, user.departamento, user.email].filter(Boolean).join(" ")));

    function updatePreview(value) {
      preview.innerHTML = personCard(directory.get(value), true);
      if (value === current && value && !directory.has(value)) {
        preview.innerHTML = `${personCard(orderPerson(pedido))}<small>Colaborador inativo ou indisponível.</small>`;
      }
      save.disabled = value === current;
    }

    results.innerHTML = [{ id: "" }, ...people].map(user => `<label class="cp-assignee-option">
      <input type="radio" name="candidato" value="${escape(user.id)}" ${String(user.id) === current ? "checked" : ""}>
      ${personCard(user, true)}</label>`).join("");
    const rows = [...results.querySelectorAll(".cp-assignee-option")].slice(1);
    const empty = form.querySelector(".cp-assignee-empty");

    function filterPeople() {
      const terms = searchText(search.value.trim()).split(/\s+/);
      const email = emailFilter.value;
      let shown = 0;
      rows.forEach((row, index) => {
        const user = people[index];
        row.hidden = Boolean(email && Boolean(user.email) !== (email === "com")) || !terms.every(term => indexes[index].includes(term));
        if (!row.hidden) shown++;
      });
      empty.hidden = shown !== 0;
    }

    search.oninput = filterPeople;
    search.onkeydown = event => { if (event.key === "Enter") event.preventDefault(); };
    emailFilter.onchange = filterPeople;
    results.onchange = event => {
      input.value = event.target.value;
      updatePreview(input.value);
    };
    form.querySelector(".cp-assignee-picker").hidden = false;
    form.querySelector(".cp-assignee-loading").hidden = true;
    updatePreview(current);
    filterPeople();
  }

  function itemsTable(items) {
    return `<div class="cp-table"><table><thead><tr><th>Código</th><th>Descrição e observação</th><th>Quantidade</th><th>Unitário (R$)</th><th>Unitário (US$)</th><th>Responsável</th><th>OC</th></tr></thead>
      <tbody>${items.map(item => `<tr><td>${show(item.codigo)}</td><td>${show(item.descricao)}<small>${escape(item.observacao)}</small></td>
        <td>${qty(item.quantidade)}</td><td>${money(item.reais,"BRL")}</td><td>${money(item.dolares,"USD")}</td>
        <td>${show(item.responsavel)}</td><td>${show(item.oc)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function createDialog(label) {
    const dialog = document.createElement("dialog");
    dialog.className = "cp-dialog";
    dialog.innerHTML = `<div class="cp-dialog-head"><h2>${escape(label)}</h2><button type="button" class="cp-close" aria-label="Fechar">×</button></div><div class="cp-dialog-body"></div>`;
    document.body.append(dialog);
    dialog.querySelector(".cp-close").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
    return dialog.querySelector(".cp-dialog-body");
  }

  async function openVersion(id, versionId) {
    const body = createDialog("Versão do pedido");
    try {
      const { versao, itens, arquivos } = await api(`/pedidos/${id}/versoes/${versionId}`);
      body.innerHTML = `<dl class="cp-facts">${title("Restaurante", show(versao.restaurante))}${title("CNPJ", show(versao.cnpj_formatado))}
        ${title("Emissão", day(versao.emissao))}${title("Recebimento", stamp(versao.recebido_em))}</dl>
        ${itemsTable(itens)}<ul class="cp-files">${arquivos.map(file => attachment(`${apiBase}/pedidos/${id}/originais/${file.id}`, file.nome, true)).join("")}</ul>`;
    } catch (error) { body.textContent = error.message; }
  }

  function eventDetail(event) {
    const data = typeof event.detalhe === "string" ? JSON.parse(event.detalhe) : event.detalhe;
    if (data.texto) return data.texto;
    if(event.acao==="pedido_reativado_na_coleta") return ["Nova OS RX-"+String(data.os).padStart(6,"0"),"Cancelado → Concluído",data.osHistorica && "OS anterior #"+data.osHistorica].filter(Boolean).join(" · ");
    if (event.acao === "os_historica_cancelada") return ["OS #" + data.numero, data.oficinaId && "OS RX-" + data.oficinaId, data.motivo, "Cancelamento local"].filter(Boolean).join(" · ");
    if (event.acao === "ordem_servico_enviada") {
      return [data.numero ? "OS #" + data.numero : "ID do registro " + data.referencia, data.op && "OP #" + data.op].filter(Boolean).join(" · ");
    }
    if (["destino_os_confirmado","destino_os_desvinculado","pedido_cadastrado_na_coleta","pedido_baixado_na_coleta"].includes(event.acao)) {
      return ["OS RX-" + String(data.os).padStart(6,"0"), data.sigla, data.plaqueta].filter(Boolean).join(" · ");
    }
    if (["pedido_cancelado_na_coleta","baixa_coleta_desfeita"].includes(event.acao)) {
      return "OS RX-" + String(data.os).padStart(6,"0") + " · " + statusNames[data.status.de] + " → " + statusNames[data.status.para];
    }
    if (event.acao === "pedido_alterado") {
      const keys = { status:"Status", tipo:"Classificação", prazo:"Prazo", responsavel_id:"Responsável", arquivado:"Arquivado" };
      const render = (key, value) => (key === "status" ? statusNames[value] : key === "tipo" ? typeNames[value] : value) ?? "—";
      return Object.entries(data).map(([key, value]) => `${keys[key] || key} · ${render(key, value.de)} → ${render(key, value.para)}`).join("\n");
    }
    return data.nome || (data.referencia ? "#" + data.referencia : "");
  }

  function eventsHtml(events) {
    return events.length ? `<ul class="cp-timeline">${events.map(event => `<li><strong>${show(eventNames[event.acao])}</strong>
      <small>${escape(event.autor || "Integração automática")} · ${stamp(event.criado_em)}</small>
      ${eventDetail(event) ? `<p>${escape(eventDetail(event))}</p>` : ""}</li>`).join("")}</ul>` : '<p class="cp-empty">Nenhum registro.</p>';
  }

  async function drawOrder(body, id) {
    const path = "/pedidos/" + id;
    let p = summary?.permissions || {};
    const data = await api(path);
    if (!body.isConnected) return;
    const { pedido, itens, origens, comentarios, anexos, vinculos, eventos, visualizacoes, versoes, ordemServico } = data;
    if(pedido.excluido_em)p={...p,enviarOS:false,status:false,delegar:false,pcp:false,arquivar:false,tarefas:false,comentar:false,verificarEnvioAnterior:false};
    body.closest("dialog").querySelector("h2").textContent = `Pedido #${pedido.numero} · ${pedido.restaurante}`;
    const hasPCP = vinculos.some(link => link.tipo === "pcp");
    const op = vinculos.find(link => link.tipo === "op");
    const hasTask = vinculos.some(link => link.tipo === "tarefa");
    const terminal = pedido.arquivado || ["cancelado","concluido","enviado_os","previsao_os"].includes(pedido.status);
    const podeEnviar = p.enviarOS && !pedido.arquivado && !["novo","cancelado","enviado_os","previsao_os"].includes(pedido.status);
    const pendente = ordemServico && !ordemServico.bling_id;
    const statusOptions = Object.fromEntries(Object.entries(statusNames).filter(([key]) =>
      !["enviado_os","previsao_os"].includes(key) && (hasPCP || !["pcp","producao"].includes(key))));
    if (podeEnviar) statusOptions.enviar_os = "Enviar para ordem de serviço";
    const geMenu = document.querySelector('nav button[data-tab="gestao-empresarial"]');
    body.innerHTML = `<dl class="cp-facts">
      ${title("Cliente", show(pedido.cliente))}${title("Restaurante", show(pedido.restaurante))}${title("CNPJ", show(pedido.cnpj))}
      ${title("Emissão", day(pedido.emissao))}${title("Recebimento", stamp(pedido.recebido_em))}
      ${title("Status", pedido.excluido_em ? "Excluído · "+show(statusNames[pedido.status]) : show(statusNames[pedido.status]))}${title("Classificação", show(typeNames[pedido.tipo]))}
      ${title("Responsáveis internos e ações", participantsCard(pedido))}${title("Prazo", day(pedido.prazo))}
    </dl>
    ${pedido.excluido_em ? `<p>Pedido na lixeira desde ${stamp(pedido.excluido_em)} · ${show(pedido.excluido_por_nome)}. Restaure para alterar.</p>` : ""}
    ${data.oficinaId ? `<p><a href="/colaborador/oficina/index.html?os=${encodeURIComponent(data.oficinaId)}">Abrir OS RX-${show(data.oficinaId)}</a></p>` : podeEnviar && !ordemServico ? `<p><a href="/colaborador/oficina/index.html?pedido=${encodeURIComponent(id)}">Enviar para OS</a></p>` : ""}<h3>Itens do pedido</h3>${itemsTable(itens)}
    <section class="cp-panel"><h3>Acompanhamento</h3><p role="status" class="cp-feedback"></p>
    ${data.previsao ? `<p><strong>${data.previsao.convertida_em ? "Previsão convertida em OS" : "Pedido enviado para previsão de ordem de serviço (OS)"}</strong> · <a href="/colaborador/oficina/previsoes.html?pedido=${encodeURIComponent(id)}">Abrir previsão</a></p>` : p.enviarOS && !terminal && !ordemServico && !data.oficinaId ? '<button type="button" data-command="forecast">Pedido visualizado · Enviar para previsão de OS</button>' : ""}
    ${ordemServico?.bling_id ? `<div class="cp-transfer">
      <strong>${ordemServico.cancelada_em ? (pedido.status==="cancelado" ? "OS e pedido cancelados no portal" : "OS anterior cancelada · histórico preservado") : icon("check") + " Ordem de serviço confirmada no ERP"}</strong>
      <p>${ordemServico.op_numero ? "OP #" + show(ordemServico.op_numero) + " · " : ""}${ordemServico.bling_numero ? "OS #" + show(ordemServico.bling_numero) : "ID do registro " + show(ordemServico.bling_id)}</p>
      ${data.oficinaHistorica ? `<p>OS operacional RX-${show(data.oficinaHistorica.id)} · ${show(data.oficinaHistorica.fase)}${!ordemServico.cancelada_em ? ` · <a href="/colaborador/oficina/index.html?os=${encodeURIComponent(data.oficinaHistorica.id)}">Conferir OS</a>` : ""}</p>` : ""}
      ${ordemServico.cancelada_em ? `<p>Motivo: ${escape(ordemServico.cancelamento_motivo)} · ${stamp(ordemServico.cancelada_em)}</p><p>Cancelamento local; o registro original do ERP foi preservado.</p>` : ""}
      ${geMenu && !geMenu.hidden && !ordemServico.cancelada_em ? '<button type="button" data-command="open-os">Abrir na Gestão Empresarial</button>' : ""}
      ${data.cancelarOS && !ordemServico.cancelada_em ? `<details><summary>Cancelar OS e pedido</summary><form data-operation="cancel-os" class="cp-form"><label>Motivo do cancelamento<textarea name="motivo" required maxlength="1000"></textarea></label><p>A OS histórica, a OS operacional vinculada (se existir) e o pedido serão cancelados no portal. O ERP externo não será alterado. Não serão estornados lançamentos fiscais, financeiros ou de estoque.</p><label style="display:flex;align-items:center;gap:8px;flex-direction:row"><input style="width:18px;height:18px;min-width:18px;margin:0" type="checkbox" name="confirmar" required> Confirmo o cancelamento local da OS e do pedido</label><button type="submit">Cancelar OS e pedido</button></form></details>` : ""}
    </div>` : pendente ? `<div class="cp-transfer"><strong>Confirmação pendente no ERP</strong>
      <p>Consulte o envio antes de tentar criar outra ordem de serviço para este pedido.</p>
      ${p.verificarEnvioAnterior ? '<button type="button" data-command="verify-os">Verificar envio</button>' : ""}</div>` : ""}
    ${p.status && !ordemServico && !data.oficinaId && pedido.status !== "previsao_os" ? `<form data-operation="status" class="cp-form">
      ${select("status", "Status operacional", statusOptions, pedido.status)}
      ${select("tipo", "Classificação", typeNames, pedido.tipo, "Selecione")}
      <label>Prazo<input type="date" name="prazo" value="${escape(pedido.prazo)}"></label><button type="submit">Salvar andamento</button>
      ${podeEnviar ? `<div class="cp-transfer" data-transfer hidden>
        <strong>${icon("forward")} Receber este pedido na oficina da Rodrinox</strong>
      </div>` : ""}
    </form>` : ""}
    ${p.delegar ? `<form data-operation="delegate" class="cp-form cp-assignee">
      <input type="hidden" name="responsavel_id" value="${escape(pedido.responsavel_id)}">
      <div class="cp-assignee-header"><h4>Responsável interno</h4><div class="cp-assignee-current" aria-live="polite">${personCard(orderPerson(pedido))}</div>
        <span class="cp-assignee-loading" role="status">Carregando colaboradores…</span></div>
      <details class="cp-assignee-picker" hidden><summary>Escolher colaborador</summary>
        <div class="cp-assignee-filters"><label>Buscar colaborador<input type="search" autocomplete="off" placeholder="Nome, cargo, setor ou e-mail"></label>
          <label>Conta de e-mail<select><option value="">Todos</option><option value="com">Com e-mail</option><option value="sem">Sem e-mail</option></select></label></div>
        <fieldset class="cp-assignee-options" aria-label="Colaboradores ativos"></fieldset>
        <p class="cp-assignee-empty" role="status" hidden>Nenhum colaborador corresponde aos filtros.</p>
      </details><button type="submit" disabled>Salvar responsável</button></form>` : ""}
    <div class="cp-actions">
    ${p.pcp && !hasPCP && !pendente && (!terminal || podeEnviar) ? '<button type="button" data-command="pcp">Encaminhar ao PCP</button>' : ""}
    ${p.arquivar && !pendente && pedido.status !== "previsao_os" ? `<button type="button" data-command="archive">${pedido.arquivado ? "Desarquivar" : "Arquivar"}</button>` : ""}</div>
    ${p.tarefas && !hasTask && !terminal ? `<form data-operation="task" class="cp-form"><label>Projeto de equipe<select name="projeto" required disabled><option value="">Carregando…</option></select></label>
      ${select("prioridade", "Prioridade", { baixa:"Baixa", normal:"Normal", alta:"Alta", urgente:"Urgente" }, "normal")}
      <button type="submit" disabled>Criar tarefa vinculada</button><small data-project-status></small></form>` : ""}
    ${p.pcp && hasPCP && !ordemServico && ((!op && !terminal) || podeEnviar) ? `
      ${op ? "<details><summary>Corrigir número da ordem de produção</summary>" : ""}
      <form data-operation="op" class="cp-form">
      <label>Número da OP já emitida<input name="referencia" type="text" inputmode="numeric" pattern="[1-9][0-9]*" maxlength="16" value="${escape(op?.referencia)}" required></label>
      <button type="submit">${op ? "Corrigir vínculo" : "Vincular ordem de produção"}</button></form>${op ? "</details>" : ""}` : ""}
    ${vinculos.length ? `<ul class="cp-timeline">${vinculos.map(link => link.tipo === "pcp"
      ? `<li>Encaminhamento PCP #${show(link.referencia)} · ${stamp(link.criado_em)}</li>`
      : link.tipo === "op" ? `<li>Ordem de produção #${show(link.referencia)} · Registrada pelo PCP</li>`
      : `<li>${link.tarefa ? `Tarefa · ${show(link.tarefa.title)} · ${show({a_fazer:"A fazer",andamento:"Em andamento",revisao:"Em revisão",concluida:"Concluída"}[link.tarefa.status])}
        ${link.tarefa.arquivada ? " · Na lixeira" : '<button type="button" class="cp-link" data-command="task">Abrir Gestão de Tarefas</button>'}` : "Tarefa indisponível"}</li>`).join("")}</ul>` : ""}</section>
    <h3>Arquivos de transmissão</h3><ul class="cp-files">${origens.map(file => attachment(`${apiBase}${path}/originais/${file.id}`, file.nome, true)).join("")}</ul>
    <details><summary>Dados dos e-mails de origem</summary><ul class="cp-timeline">${origens.map(file => `<li><strong>${show(file.assunto)}</strong>
      <small>${show(file.remetente)} · ${show(file.origem)} · ${show(file.pasta)} · ${stamp(file.recebido_em)}</small>
      <small>Message-ID · ${show(file.mensagem_id)}</small></li>`).join("")}</ul></details>
    <h3>Anexos complementares</h3><ul class="cp-files">${anexos.map(file => attachment(`${apiBase}${path}/anexos/${file.id}`, file.nome, false)).join("")}</ul>
    ${p.comentar ? '<form data-operation="attach" class="cp-form"><label>Arquivo<input type="file" name="arquivo" required></label><button type="submit">Anexar</button></form>' : ""}
    <h3>Comentários e ocorrências</h3>${eventsHtml(comentarios)}
    ${p.comentar ? `<form data-operation="comment" class="cp-form"><label>Mensagem<textarea name="texto" rows="3" maxlength="4000" required></textarea></label>
      ${select("categoria", "Tipo do registro", { comentario:"Comentário", ocorrencia:"Ocorrência" }, "comentario")}
      <button type="submit">Registrar</button></form>` : ""}
    ${eventos ? `<details><summary>Histórico de alterações</summary>${eventsHtml(eventos)}</details>
      <details><summary>Versões importadas (${versoes.length})</summary><ul class="cp-timeline">${versoes.map(version => `<li>
      <button type="button" class="cp-link" data-version="${version.id}">${stamp(version.recebido_em)}</button>${version.id === pedido.versao_id ? " · Atual" : ""}
      </li>`).join("")}</ul></details>
      <details><summary>Visualizações (${visualizacoes.length})</summary><ul class="cp-timeline">${visualizacoes.map(view => `<li class="cp-viewer">
      ${/^\/(?!\/)|^https:\/\//i.test(view.foto_url || "") ? `<img alt="" loading="lazy" src="${escape(view.foto_url)}">` : ""}
      <span><strong>${show(view.nome)}</strong><small>Primeira ${stamp(view.primeira)} · Última ${stamp(view.ultima)}</small></span></li>`).join("")}</ul></details>` : ""}`;

    function options(selector, choices, blank, selected) {
      const form = body.querySelector(selector);
      if (!form) return;
      const control = form.querySelector("select");
      control.replaceChildren(new Option(blank, ""), ...choices.map(([value, label]) => new Option(label, value, false, String(value) === String(selected))));
      control.disabled = false;
      form.querySelector("button").disabled = false;
    }

    const assigneeForm = body.querySelector(".cp-assignee");
    if (assigneeForm) api("/responsaveis").then(users => renderAssignees(assigneeForm, users, pedido)).catch(error => {
      assigneeForm.querySelector(".cp-assignee-loading").textContent = error.message;
    });
    if (p.tarefas && !hasTask && !terminal) api("/projetos").then(projects => {
      if (projects.length) options('[data-operation="task"]', projects.map(project => [project.id, project.name]), "Selecione um projeto", "");
      else body.querySelector("[data-project-status]").textContent = "Crie um projeto de equipe na Gestão de Tarefas.";
    }).catch(error => { const hint = body.querySelector("[data-project-status]"); if (hint) hint.textContent = error.message; });

    function report(message) {
      const output = body.querySelector(".cp-feedback");
      output.textContent = message;
      output.scrollIntoView({ block: "nearest" });
    }

    async function change(button, target, method, payload) {
      button.disabled = true;
      try {
        await api(path + target, method, payload);
        await drawOrder(body, id);
        refreshSummary();
        if (activeRoot?.isConnected) loadList(activeRoot);
      } catch (error) {
        if (error.codigo === "ordem_pendente") await drawOrder(body, id).catch(() => {});
        report(error.message);
        button.disabled = false;
        return error;
      }
    }

    const statusForm = body.querySelector('[data-operation="status"]');
    const transferPanel = statusForm?.querySelector("[data-transfer]");
    if (transferPanel) {
      statusForm.elements.status.addEventListener("change", () => {
        const sending = statusForm.elements.status.value === "enviar_os";
        transferPanel.hidden = !sending;
        const button = statusForm.querySelector('button[type="submit"]');
        button.textContent = sending ? "Enviar para ordem de serviço" : "Salvar andamento";
      });
    }

    async function updateStatus(button, fields) {
      const changes = { status: fields.status, tipo: fields.tipo || null, prazo: fields.prazo || null };
      if (fields.status !== "enviar_os") return change(button, "", "PATCH", changes);
      window.location.assign("/colaborador/oficina/index.html?pedido=" + encodeURIComponent(id));
    }

    body.onsubmit = event => {
      event.preventDefault();
      const form = event.target;
      const fields = Object.fromEntries(new FormData(form));
      const button = event.submitter || form.querySelector("button");
      if (button?.disabled) return;
      const operations = {
        status: () => updateStatus(button, fields),
        "cancel-os": () => change(button, "/cancelar-os", "POST", { motivo: fields.motivo, confirmar: fields.confirmar === "on" }),
        delegate: () => change(button, "", "PATCH", { responsavel_id: fields.responsavel_id || null }),
        comment: () => change(button, "/comentarios", "POST", { texto: fields.texto, ocorrencia: fields.categoria === "ocorrencia" }),
        attach: () => change(button, "/anexos", "POST", new FormData(form)),
        op: () => change(button, "/op", "POST", { ...fields, corrigir: !!op }),
        task: () => change(button, "/tarefa", "POST", fields),
      };
      operations[form.dataset.operation]?.();
    };
    body.onclick = event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.version) openVersion(id, button.dataset.version);
      if (button.dataset.command === "forecast") change(button, "/previsao-os", "POST", {});
      if (button.dataset.command === "pcp") change(button, "/pcp", "POST", { paraOrdemServico: pedido.status === "concluido" });
      if (button.dataset.command === "archive") change(button, "", "PATCH", { arquivado: !pedido.arquivado });
      if (button.dataset.command === "verify-os") change(button, "/ordem-servico", "POST", {});
      if (button.dataset.command === "open-os" && ordemServico?.bling_id) {
        body.closest("dialog").close();
        window.dispatchEvent(new CustomEvent("rp-pedidos-ordem-servico", { detail: ordemServico.bling_id }));
      }
      if (button.dataset.command === "task") {
        body.closest("dialog").close();
        const link = vinculos.find(link => link.tipo === "tarefa");
        if (link?.referencia) window.dispatchEvent(new CustomEvent("rp-pedidos-tarefa", { detail: link.referencia }));
      }
    };
  }

  async function openOrder(id) {
    if (!/^[1-9]\d*$/.test(id)) return;
    const body = createDialog("Pedido");
    body.textContent = "Carregando pedido…";
    try {
      await api(`/pedidos/${id}/visualizar`, "POST");
      await drawOrder(body, id);
      refreshSummary();
      if (activeRoot?.isConnected) loadList(activeRoot);
    } catch (error) { body.textContent = error.message; }
  }

  function openIntegration() {
    const body = createDialog("Sincronização de e-mails");
    async function fill() {
      try {
        const data = await api("/integracao");
        if (!body.isConnected) return;
        body.innerHTML = `<div class="cp-actions"><button type="button" data-sync ${data.ativo ? "" : "disabled"}>Sincronizar agora</button>
          <button type="button" data-refresh>Atualizar relatório</button></div><p>Última sincronização concluída · ${stamp(data.ultima)}</p>
          ${data.ativo ? "" : '<p>A leitura IMAP está desativada neste ambiente.</p>'}
          <h3>Execuções recentes</h3><ul class="cp-timeline">${data.runs.map(run => {
            const totals = typeof run.totais === "string" ? JSON.parse(run.totais) : run.totais;
            return `<li><strong>${show({concluida:"Concluída",falha:"Falha",executando:"Em execução",interrompida:"Interrompida"}[run.status])}</strong> · ${stamp(run.inicio)}
              ${run.historico ? " · Histórico" : ""}${run.erro ? `<small>${show(run.erro)}</small>` : ""}
              ${totals ? `<small>${totals.mensagens} mensagens analisadas · ${totals.importados} pedidos importados · ${totals.duplicados} duplicidades · ${totals.atualizados} versões · ${totals.erros} erros</small>` : ""}</li>`;
          }).join("") || "<li>Nenhuma execução.</li>"}</ul>
          <h3>Arquivos para revisão</h3><ul class="cp-timeline">${data.erros.map(error => `<li><strong>${show(error.nome)}</strong><small>${show(error.pasta)} · ${stamp(error.recebido_em)}</small>
            <p>${show(error.erro)}</p><a href="${apiBase}/integracao/erros/${error.id}" download>Baixar arquivo</a></li>`).join("") || "<li>Nenhum erro de importação.</li>"}</ul>`;
        body.querySelector("[data-refresh]").onclick = fill;
        body.querySelector("[data-sync]").onclick = async event => {
          event.target.disabled = true;
          try { await api("/integracao", "POST"); await fill(); }
          catch (error) { body.insertAdjacentHTML("afterbegin", `<p role="alert">${escape(error.message)}</p>`); event.target.disabled = false; }
        };
      } catch (error) { body.textContent = error.message; }
    }
    fill();
  }

  window.renderCentralPedidos = async function renderCentralPedidos(container) {
    const root = document.createElement("section");
    root.className = "cp cp-dashboard";
    container.replaceChildren(root);
    activeRoot = root;
    root.textContent = "Carregando Central de Pedidos…";
    if (!summary && !await refreshSummary()) { root.textContent = "Central de Pedidos indisponível."; return; }
    if (!root.isConnected) return;
    const p = summary.permissions;
    root.innerHTML = `<header class="cp-motion-header"><iframe sandbox tabindex="-1" title="Central de Pedidos" src="/colaborador/assets/central-de-pedidos-motion.html?v=2"></iframe></header><div class="cp-indicators">
        <div class="cp-metrics cp-metrics-overview" role="group" aria-label="Recebimentos e atenção">${metricCards(metricNames)}</div>
        <div class="cp-metrics cp-metrics-workflow" role="group" aria-label="Etapas dos pedidos">${metricCards(workflowNames)}</div>
      </div>
      <details class="cp-surface cp-filter-surface" ${root.clientWidth >= 1250 && window.innerHeight >= 860 ? "open" : ""}><summary class="cp-filter-title">${icon("filter")}Filtros</summary><form class="cp-form cp-filters">
        ${Object.entries(fieldNames).map(([key, label]) => `<label>${label}<input name="${key}" type="${["inicio","fim"].includes(key) ? "date" : "search"}"></label>`).join("")}
        ${select("status", "Status", statusNames, "", "Todos")}
        ${select("visualizacao", "Visualização", { minha:"Ainda não vi", nenhuma:"Ninguém abriu", visualizado:"Já aberto por alguém" }, "", "Todas")}
        ${select("arquivado", "Arquivamento", { 1:"Arquivados" }, "", "Ativos")}
        ${select("excluidos", "Lixeira", {1:"Excluídos"}, "", "Não excluídos")}
        <div class="cp-actions"><button type="submit">${icon("search")}Filtrar</button><button type="button" data-clear>Limpar</button>
          ${p.exportar ? '<a class="cp-export" download>Exportar CSV</a>' : ""}
          ${p.integracao ? '<button type="button" data-integration>Sincronização</button>' : ""}
        </div></form></details>
      <section class="cp-list-surface" aria-label="Lista de pedidos"><div class="cp-results-head"><h3>Pedidos</h3>
        <span class="cp-result-count" aria-live="polite"></span></div><div class="cp-results" aria-live="polite"></div></section>`;
    drawMetrics(root);
    syncForm(root.querySelector("form"), state);
    const active = navRequest;
    navRequest = null;
    if (active) openOrder(active);
    root.querySelector("form").onsubmit = event => {
      event.preventDefault();
      state = paramsFromForm(event.target);
      root.querySelectorAll("[data-metric]").forEach(button => button.setAttribute("aria-pressed", "false"));
      loadList(root);
    };
    root.onclick = event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.metric) applyMetric(root, button.dataset.metric);
      if (button.dataset.page) { state.set("pagina", button.dataset.page); loadList(root); }
      if (button.dataset.order) openOrder(button.dataset.order);
      if (button.dataset.orderMenu) openRowMenu(root,button);
      if (button.hasAttribute("data-clear")) {
        state = new URLSearchParams();
        root.querySelectorAll("[data-metric]").forEach(button => button.setAttribute("aria-pressed", "false"));
        syncForm(root.querySelector("form"), state);
        loadList(root);
      }
      if (button.hasAttribute("data-integration")) openIntegration();
    };
    loadList(root);
  };

  window.renderPedidosPCP = async function renderPedidosPCP(container) {
    if (!summary) return;
    const queue = document.createElement("section");
    queue.className = "cp cp-pcp";
    container.prepend(queue);
    try {
      const rows = await api("/pcp");
      if (!queue.isConnected || !rows.length) return queue.remove();
      queue.innerHTML = `<h3>Pedidos encaminhados ao PCP</h3><div class="cp-table"><table><thead><tr>
        <th>Pedido</th><th>Classificação</th><th>Status</th><th>Prazo</th></tr></thead><tbody>
        ${rows.map(order => `<tr><td><button class="cp-link" type="button" data-cp-id="${order.id}">#${show(order.numero)} · ${show(order.restaurante)}</button> <a href="/colaborador/industrial/index.html?pedido=${encodeURIComponent(order.numero || order.id)}" target="_blank" rel="noopener">Prever produção</a></td>
          <td>${show(typeNames[order.tipo])}</td><td>${show(statusNames[order.status])}</td><td>${day(order.prazo)}</td></tr>`).join("")}</tbody></table></div>`;
      queue.onclick = event => {
        const id = event.target.closest("[data-cp-id]")?.dataset.cpId;
        if (id) navigateOrder(id);
      };
    } catch { queue.remove(); }
  };

  const initial = new URLSearchParams(location.search).get("pedido");
  function openInitial() {
    if (window.__rpPedidosNavReady && !nav.hidden && new URLSearchParams(location.search).get("centralPedidos")==="1") nav.click();
    if (window.__rpPedidosNavReady && initial && /^[1-9]\d*$/.test(initial)) navigateOrder(initial);
  }
  window.addEventListener("rp-pedidos-nav-ready", openInitial);
  refreshSummary().then(openInitial);
  setInterval(() => { if (!document.hidden) refreshSummary(); }, 45000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshSummary(); });
})();



