import { createManualInvoice } from "./bling-nfe-manual.js?v=derivadas-19b8cc62";

const statusNames = {
  1: "Pendente", 2: "Cancelada", 3: "Aguardando recibo", 4: "Rejeitada",
  5: "Autorizada", 6: "Emitida DANFE", 7: "Registrada", 8: "Aguardando protocolo",
  9: "Denegada", 10: "Consulta situação", 11: "Bloqueada",
};
export function describeNfeStatus(value) {
  return statusNames[value?.valor ?? value?.id ?? value] ?? "Indefinida";
}
const endpoint = "fiscal/saidas";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function create(tag, text, props = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return Object.assign(node, props);
}
function button(text, action) {
  return create("button", text, { type: "button", onclick: action });
}
function label(text, input) {
  const node = create("label", text);
  node.append(input);
  return node;
}
function todayRange() {
  const end = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const start = new Date(end + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - 30);
  return { de: start.toISOString().slice(0, 10), ate: end };
}
function dateDisplay(value) {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  return day ? day.split("-").reverse().join("/") : "—";
}

function includeFromOrder({ dialog, request, open, refresh }) {
  const modal = dialog("Gerar NF-e a partir de pedido");
  const info = create("p", "Localize um pedido de venda para gerar uma NF-e com os dados do pedido.");
  const input = create("input", null, { type: "text", inputMode: "numeric", pattern: "[0-9]{1,12}", required: true, maxLength: 12 });
  const form = create("form", null, { className: "ge-nfe-filters" });
  form.append(label("Nº do pedido de venda", input), create("button", "Buscar pedido", { type: "submit" }));
  const results = create("div", null, { className: "ge-nfe-order-results" });
  modal.body.append(info, form, results);
  let working = false;
  modal.dialog.addEventListener("cancel", event => { if (working) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    if (working) return;
    results.replaceChildren();
    modal.note.textContent = "Consultando pedidos…";
    try {
      const { data } = await request(endpoint + "/pedidos?numero=" + encodeURIComponent(input.value.trim()));
      if (!modal.dialog.open) return;
      modal.note.textContent = data.length ? "Selecione o pedido de origem." : "Nenhum pedido com esse número.";
      for (const order of data) {
        const row = button([order.numero, order.cliente].filter(Boolean).join(" · "), async () => {
          if (working) return;
          working = row.disabled = modal.close.disabled = true;
          try {
            const current = await request(endpoint + "/pedido/" + order.id);
            if (current.notaId) {
              modal.note.textContent = "Este pedido já tem uma NF-e.";
              results.replaceChildren(button("Abrir nota vinculada", () => { modal.dialog.close(); open(current.notaId); }));
              return;
            }
            if (!confirm("Gerar a NF-e a partir do pedido " + order.numero + "?")) return;
            modal.note.textContent = "Gerando nota no ERP…";
            const invoice = await request(endpoint + "/gerar/" + order.id, { method: "POST", body: { confirmar: true } });
            results.replaceChildren(button("Abrir NF-e gerada", () => { modal.dialog.close(); open(invoice.id); }));
            form.remove();
            modal.note.textContent = "NF-e gerada no ERP. Confira a nota antes de transmitir.";
            refresh();
          } catch (error) {
            modal.note.textContent = error.message;
          } finally {
            working = row.disabled = modal.close.disabled = false;
          }
        });
        results.append(row);
      }
    } catch (error) { modal.note.textContent = error.message; }
  };
}

export function mountOutgoingNfe(root, options) {
  const { request, open, can } = options;
  const filters = create("form", null, { className: "ge-nfe-filters" });
  const search = create("input", null, { type: "search", placeholder: "Nome, CPF/CNPJ ou número", maxLength: 100 });
  const from = create("input", null, { type: "date" });
  const to = create("input", null, { type: "date" });
  const status = create("select");
  status.add(new Option("Todas", ""));
  for (const [code, name] of Object.entries(statusNames)) status.add(new Option(name, code));
  const channel = create("select");
  channel.add(new Option("Todos", ""));
  const period = todayRange();
  from.value = period.de;
  to.value = period.ate;
  const clear = button("Limpar");
  const advanced = create("details", null, { className: "ge-nfe-advanced" });
  advanced.append(create("summary", "Filtros"), label("Emissão de", from), label("Até", to), label("Situação", status),
    create("button", "Aplicar filtros", { type: "submit" }), clear);
  const searchBox = create("div", null, { className: "ge-nfe-search" });
  search.setAttribute("aria-label", "Pesquisar notas fiscais");
  searchBox.append(search, create("button", "Buscar", { type: "submit" }));
  const currentPeriod = button("", () => { advanced.open = !advanced.open; if (advanced.open) from.focus(); });
  currentPeriod.className = "ge-nfe-current-period";
  filters.append(searchBox, currentPeriod, advanced);

  const heading = create("div", null, { className: "ge-nfe-top" });
  const title = create("h4", "Notas Fiscais de Saída");
  channel.options[0].textContent = "Todas as lojas";
  channel.setAttribute("aria-label", "Loja ou canal de venda");
  const topActions = create("div", null, { className: "ge-nfe-top-actions" });
  const resultLine = create("p");
  resultLine.setAttribute("role", "status");
  heading.append(title, channel, topActions);
  const grid = create("div", null, { className: "ge-nfe-grid" });
  const scroll = create("div", null, { className: "ge-nfe-scroll" });
  const sidebar = create("aside", null, { className: "ge-nfe-sidebar" });
  const table = create("table", null, { className: "ge-data-table ge-nfe-table" });
  const header = table.createTHead().insertRow();
  const pageSelect = create("input", null, { type: "checkbox" });
  pageSelect.setAttribute("aria-label", "Selecionar notas desta página");
  const selectCell = create("th");
  selectCell.append(pageSelect);
  header.append(selectCell);
  for (const name of ["Número", "Data emissão", "Nome", "Situação", "Valor (R$)", "Ações"]) {
    header.append(create("th", name, { scope: "col" }));
  }
  const rows = table.createTBody();
  const pagination = create("div", null, { className: "ge-nfe-pagination" });
  const previous = button("Anterior");
  const next = button("Próxima");
  const where = create("span");
  const refresh = button("↻", () => { if (!busy) load(true); });
  refresh.setAttribute("aria-label", "Atualizar notas");
  refresh.title = "Atualizar notas";
  const toolbar = create("div", null, { className: "ge-nfe-toolbar" });
  toolbar.append(refresh, resultLine);
  pagination.append(previous, where, next);
  scroll.append(table);
  grid.append(scroll, sidebar);
  root.replaceChildren(heading, filters, toolbar, grid, pagination);

  const quantity = create("strong");
  const total = create("strong");
  const coverage = create("small");
  const selection = create("small");
  const totalsButton = button("Calcular total do período");
  const actionMessage = create("p");
  actionMessage.setAttribute("role", "status");
  const actions = create("div", null, { className: "ge-nfe-actions" });
  const actionButtons = [];
  function addAction(title, permission, scope, behavior) {
    if (!can(permission)) return;
    const entry = button(title, behavior);
    actionButtons.push({ entry, scope });
    actions.append(entry);
  }
  if (can("fiscal.incluir")) {
    const include = button("+ Incluir nota fiscal", () => {
      const flow = { ...options, refresh: () => load(true) };
      createManualInvoice(options.dialog("Incluir nota fiscal de saída"), {
        ...flow, fromOrder: () => includeFromOrder(flow),
      });
    });
    include.classList.add("ge-nfe-primary");
    topActions.append(include);
  }
  addAction("Enviar NF-es selecionadas", "fiscal.enviar", "pending", () => writeSelection("enviar"));
  if (can("fiscal.enviar")) actions.append(button("Enviar notas pendentes", () => {
    from.value = to.value = search.value = channel.value = "";
    status.value = "1";
    apply();
    actionMessage.textContent = "Selecione as notas pendentes e use Enviar NF-es selecionadas.";
  }));
  addAction("Imprimir NF-es selecionadas", "fiscal.exportar", "docs", () => documents("pdf", true));
  addAction("Gerar PDF DANFE", "fiscal.exportar", "docs", () => documents("pdf"));
  addAction("Exportar XML (ZIP)", "fiscal.exportar", "docs", () => documents("xml"));
  addAction("Excluir pendentes", "fiscal.excluir", "pending", () => writeSelection("excluir"));
  const more = create("details", null, { className: "ge-nfe-more" });
  more.append(create("summary", "Mais ações"), button("Ações por nota", () => {
    if (selected.size !== 1) { actionMessage.textContent = "Selecione apenas uma nota ou use os três pontos ao lado dela."; return; }
    noteActions([...selected.values()][0]);
  }));
  sidebar.append(actions, more, actionMessage, create("h5", "Informações"), create("span", "Quantidade de notas"), quantity,
    create("span", "Valor total"), total, coverage, totalsButton, selection);

  let disposed = false;
  let page = 1;
  let filterParams = new URLSearchParams();
  let data = [];
  let pageCount = 1;
  let count = 0;
  let complete = true;
  let busy = false;
  let generation = 0;
  let calculating = false;
  const selected = new Map();
  let values = new Map();

  function updateSummary() {
    quantity.textContent = String(count) + (complete ? "" : "+");
    const amounts = [...values.values()].filter(Number.isSafeInteger);
    const sum = amounts.reduce((current, amount) => current + amount, 0);
    total.textContent = complete && values.size === amounts.length && Number.isSafeInteger(sum) ? currency.format(sum / 100) : "—";
    coverage.textContent = (!complete ? "Consulta parcial. Reduza o período para obter o total. " : "") +
      (values.size > amounts.length ? amounts.length + " de " + count + " valores conferidos." : "");
    totalsButton.hidden = !complete || amounts.length >= values.size;
    totalsButton.disabled = calculating || busy;
    totalsButton.textContent = calculating ? "Conferindo valores…" : "Calcular total do período";
    selection.textContent = selected.size ? selected.size + " selecionada(s)" + (selected.size > 15 ? " · Limite de 15 por ação." : "") : "";
    const visibleSelections = data.reduce((n, row) => n + Number(selected.has(row.id)), 0);
    pageSelect.checked = data.length > 0 && visibleSelections === data.length;
    pageSelect.indeterminate = visibleSelections > 0 && visibleSelections < data.length;
    pageSelect.disabled = !data.length || busy;
    for (const checkbox of rows.querySelectorAll("input[type=checkbox]")) checkbox.disabled = busy;
    for (const { entry, scope } of actionButtons) {
      entry.disabled = busy || !selected.size || selected.size > 15 ||
        [...selected.values()].some(row => scope === "docs" ? !row.temChave : row.situacao !== 1);
    }
    where.textContent = "Página " + page + " de " + pageCount;
    previous.disabled = busy || page <= 1;
    next.disabled = busy || page >= pageCount;
    refresh.disabled = busy;
  }

  async function sendWhatsapp(note) {
    const modal=options.dialog("Enviar DANFE por WhatsApp · "+note.numero);
    const base="/colaborador/api/atendimento";
    try {
      const response=await fetch(base+"/consultar/contacts");
      if(!response.ok)throw Error("A central não disponibilizou os contatos.");
      const payload=await response.json();
      const contacts=(Array.isArray(payload)?payload:payload.rows??payload.data??payload.items??[]).filter(c=>c.id&&(c.serviceId||c.service?.id));
      if(!contacts.length)throw Error("Nenhum contato com conexão WhatsApp disponível.");
      const form=create("form"),recipient=create("select",null,{required:true});
      recipient.add(new Option("Selecione o destinatário",""));
      contacts.forEach((c,index)=>recipient.add(new Option([c.name,c.number??c.data?.number].filter(Boolean).join(" · "),String(index))));
      const send=create("button","Enviar PDF",{type:"submit"});
      form.append(label("Contato na central",recipient),send);modal.body.append(form);
      form.onsubmit=async event=>{
        event.preventDefault();if(send.disabled||!recipient.value)return;
        const c=contacts[Number(recipient.value)];send.disabled=true;
        let dispatched=false;
        try {
          const pdf=await fetch("/colaborador/api/bling/"+endpoint+"/documentos",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({ids:[note.id],formato:"pdf"})});
          if(!pdf.ok)throw Error("Falha ao preparar o DANFE.");
          const data=new FormData();data.append("arquivo",await pdf.blob(),"DANFE-"+note.numero+".pdf");data.append("contactId",c.id);data.append("serviceId",c.serviceId||c.service.id);data.append("text","NF-e "+note.numero);
          dispatched=true;const result=await fetch(base+"/enviar-anexo",{method:"POST",headers:{"X-Portal":"1"},body:data});
          if(!result.ok)throw Error((await result.json()).erro||"Envio não confirmado.");
          form.remove();modal.note.textContent="DANFE enviado pela central de WhatsApp.";
        }catch(error){modal.note.textContent=error.message+(dispatched?" Confira a conversa antes de repetir.":"");send.disabled=dispatched}
      };
    }catch(error){modal.note.textContent=error.message}
  }

  function fiscalEvent(note,op,title) {
    const modal=options.dialog(title+" · "+note.numero);
    const form=create("form"),text=create("textarea",null,{required:true,minLength:15,maxLength:op==="cancelar"?255:1000,rows:5});
    const send=create("button","Transmitir à SEFAZ",{type:"submit"});
    form.append(label(op==="cancelar"?"Justificativa do cancelamento":"Texto completo da correção",text),send);
    modal.body.append(form);
    form.onsubmit=async event=>{
      event.preventDefault();if(send.disabled||!confirm(title+" da NF-e "+note.numero+"? Confirme a transmissão à SEFAZ."))return;
      send.disabled=true;
      try{const result=await request(endpoint+"/processar/"+op+"/"+note.id,{method:"POST",body:{texto:text.value.trim(),confirmar:true}});
        modal.note.textContent="Evento registrado. Protocolo "+result.protocolo;form.remove();load(true);
      }catch(error){modal.note.textContent=error.message;send.disabled=false}
    };
  }
  async function printSimple(note) {
    const preview=window.open("","_blank");
    if(!preview){actionMessage.textContent="Permita a abertura da prévia para imprimir.";return}
    preview.opener=null;preview.document.body.textContent="Preparando DANFE simplificado…";
    try {
      const result=await fetch("/colaborador/api/bling/"+endpoint+"/processar/simplificado/"+note.id,{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:"{}"});
      if(!result.ok)throw Error((await result.json()).erro||"Documento indisponível.");
      const url=URL.createObjectURL(await result.blob());preview.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),300000);
    }catch(error){preview.close();actionMessage.textContent=error.message}
  }
  function noteActions(note, trigger) {
    const panel = create("dialog");
    panel.setAttribute("aria-label", "Ações da NF-e " + note.numero);
    panel.className = "rp-invoice-actions";
    const style = create("style", `
      dialog.rp-invoice-actions { position:fixed; inset:auto; margin:0; padding:0; width:min(300px,calc(100vw - 16px)); max-height:calc(100dvh - 16px); box-sizing:border-box; border:1px solid #b8c7d2; border-radius:12px; box-shadow:0 12px 38px #182d4340; background:white; color:#233f55; overflow:auto; }
      .rp-invoice-actions::backdrop {background:transparent}
      .rp-invoice-actions header {position:sticky;top:0;background:#193d56;color:white;padding:12px 16px;font-weight:600;z-index:1}
      .rp-invoice-actions h4 {font:600 12px Arial;margin:0;padding:10px 15px 4px;color:#557084}
      .rp-invoice-actions button {display:block;width:100%;border:0;background:white;color:inherit;text-align:left;padding:8px 16px;font:14px Arial;cursor:pointer}
      .rp-invoice-actions button:hover,.rp-invoice-actions button:focus-visible {background:#edf4f8}
      .rp-invoice-actions small {float:right;color:#5b7180}
    `);
    panel.append(style, create("header", "NF-e " + note.numero));
    const group = title => panel.append(create("h4", title));
    const add = (title, action, external = false) => {
      const item = button(title, () => { panel.close(); action(); });
      if (external) item.append(create("small", "No Bling ↗"));
      panel.append(item);
    };
    function unavailable(title,reason) {
      const item=button(title+" · Indisponível");
      item.disabled=true;item.title=reason;panel.append(item);
    }
    async function derive(title,purpose,entrada=false){
      const modal=options.dialog(title+" · Origem "+note.numero);
      modal.note.textContent="Lendo a nota de origem…";
      try{
        const {data}=await request("consulta/notas/"+note.id);
        if(!modal.dialog.open)return;
        modal.note.textContent="Confira a natureza da operação, os itens, as parcelas e a nova numeração antes de salvar.";
        const flow={...options,refresh:()=>load(true)};
        createManualInvoice(modal,{...flow,source:data,purpose,entrada,fromOrder:()=>includeFromOrder(flow)});
      }catch(error){modal.note.textContent=error.message}
    }
    async function compose(format){
      const modal=options.dialog((format==="espelho"?"Enviar espelho NF":"Enviar DANFE")+" · "+note.numero);
      const base="/colaborador/api/email-corporativo";
      try{
        const response=await fetch(base+"/minhas");
        if(!response.ok)throw Error("Caixas corporativas indisponíveis.");
        const {caixas}=await response.json();
        if(!modal.dialog.open)return;
        const select=create("select");
        for(const box of caixas.filter(box=>Number(box.pode_enviar)&&Number(box.conectado)))select.add(new Option(box.endereco,box.id));
        if(!select.length)throw Error("É necessária uma caixa corporativa conectada com permissão de envio.");
        const form=create("form"),to=create("input",null,{type:"email",required:true}),subject=(format==="espelho"?"Espelho NF-e ":"NF-e ")+note.numero;
        const send=create("button","Enviar",{type:"submit"});
        form.append(label("Remetente",select),label("Destinatário",to),create("p","Anexo: "+subject+".pdf"),send);modal.body.append(form);
        form.onsubmit=async event=>{
          event.preventDefault();if(send.disabled)return;send.disabled=true;
          let dispatched=false;
          try{
            const pdf=await fetch("/colaborador/api/bling/"+endpoint+"/documentos",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({ids:[note.id],formato:format})});
            if(!pdf.ok)throw Error("Não foi possível preparar o documento.");
            const message=new FormData();message.append("para",to.value);message.append("assunto",subject);message.append("texto","Segue em anexo "+subject+".");message.append("anexos",await pdf.blob(),subject+".pdf");
            dispatched=true;
            const result=await fetch(base+"/"+select.value+"/enviar",{method:"POST",headers:{"X-Portal":"1"},body:message});
            if(!result.ok)throw Error((await result.json()).erro||"Envio não confirmado.");
            form.remove();modal.note.textContent="Mensagem enviada pela caixa corporativa.";
          }catch(error){modal.note.textContent=dispatched?"Envio não confirmado. Confira a pasta Enviados antes de repetir. "+error.message:error.message;if(!dispatched)send.disabled=false}
        };
      }catch(error){modal.note.textContent=error.message}
    }
    group("Compartilhar");
    if (note.temChave && can("fiscal.exportar")) {
      add("Enviar por e-mail", () => compose("pdf"));
      add("Enviar por WhatsApp", () => sendWhatsapp(note));
    }
    if(note.temChave && can("fiscal.exportar")) add("Enviar espelho NF",()=>compose("espelho"));
    group("Operações fiscais");
    if(note.temChave&&can("fiscal.cancelar")&&[5,6].includes(note.situacao)) add("Cancelar NF-e",()=>fiscalEvent(note,"cancelar","Cancelar NF-e"));
    add("Outras opções de NF-e", () => open(note.id));
    if(note.temChave&&can("fiscal.corrigir")&&[5,6].includes(note.situacao)) add("Carta de correção",()=>fiscalEvent(note,"correcao","Carta de correção"));
    if(can("fiscal.incluir")) add("NF-e complementar",()=>derive("NF-e complementar",2));
    if (note.temChave && can("fiscal.exportar")) add("Gerar PDF DANFE", () => documents("pdf", false, [note.id]));
    for (const key of ["contas", "estoque"]) {
      if (!can("fiscal." + key)) continue;
      if ([1,4,5,6].includes(note.situacao)) add("Lançar " + key, () => noteMovement(note,key,"lancar"));
      if ([1,2,4,5,6,9].includes(note.situacao)) add("Estornar " + key, () => noteMovement(note,key,"estornar"));
    }
    if(can("fiscal.incluir")) add("Gerar devolução de venda",()=>derive("Devolução de venda",4,true));
    if(can("fiscal.incluir")) add("Clonar nota",()=>derive("Clonar nota"));
    if(can("fiscal.incluir")) add("Clonar para entrada",()=>derive("Clonar para entrada",undefined,true));
    group("Documentos");
    if (note.temChave && can("fiscal.exportar")) {
      add("Imprimir DANFE", () => documents("pdf", true, [note.id]));
      add("Imprimir DANFE paisagem",()=>documents("paisagem",true,[note.id]));
      add("Imprimir DANFE simplificado",()=>printSimple(note));
      add("Exportar XML", () => documents("xml", false, [note.id]));
    }
    if(note.temChave && can("fiscal.exportar")) add("Imprimir etiqueta de destinatário",()=>documents("etiqueta",true,[note.id]));
    add("Abrir nota fiscal", () => open(note.id));
    if (note.situacao === 1 && can("fiscal.enviar")) add("Enviar Nota Fiscal", () => writeSelection("enviar",[note]));
    if (note.situacao === 1 && can("fiscal.excluir")) add("Excluir pendente", () => writeSelection("excluir",[note]));
    document.body.append(panel);
    panel.showModal();
    const rect = trigger.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(innerWidth-panel.offsetWidth-8,rect.right-panel.offsetWidth))+"px";
    panel.style.top = Math.max(8, Math.min(innerHeight-panel.offsetHeight-8,rect.bottom+3))+"px";
    trigger.setAttribute("aria-expanded","true");
    panel.addEventListener("click", event => {
      const bounds = panel.getBoundingClientRect();
      if (event.target === panel && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) panel.close();
    });
    panel.addEventListener("close", () => { trigger.setAttribute("aria-expanded","false"); panel.remove(); }, { once:true });
  }

  async function noteMovement(note, group, operation) {
    if (busy) return;
    const title = (operation === "lancar" ? "Lançar " : "Estornar ") + group;
    const modal = options.dialog(title + " · NF-e " + note.numero);
    const confirmButton = button(title);
    let warehouse;
    const requiresWarehouse = group === "estoque" && operation === "lancar";
    if (requiresWarehouse) {
      warehouse = create("select");
      warehouse.add(new Option("Depósito padrão do ERP", ""));
      modal.body.append(label("Depósito", warehouse));
      confirmButton.disabled = true;
      try {
        const { data } = await request(endpoint + "/depositos");
        if (!modal.dialog.open) return;
        for (const deposit of data) warehouse.add(new Option(deposit.descricao, deposit.id));
      } catch (error) { modal.note.textContent = error.message; }
      confirmButton.disabled = false;
    }
    modal.body.append(create("p", "A operação será aplicada no ERP à nota selecionada."), confirmButton);
    let working = false;
    modal.dialog.addEventListener("cancel", event => { if (working) event.preventDefault(); });
    confirmButton.onclick = async () => {
      if (working || !confirm(title + " da nota nº " + note.numero + "?")) return;
      working = confirmButton.disabled = modal.close.disabled = true;
      modal.note.textContent = "Aguardando o ERP…";
      try {
        const result = await request(endpoint + "/movimentos/" + group + "/" + note.id, {
          method: "POST", body: { confirmar: true, acao: operation, deposito: warehouse?.value || null },
        });
        modal.note.textContent = result.repetido ? "A última operação registrada no portal já foi confirmada." : "Operação confirmada pelo ERP.";
        confirmButton.remove();
      } catch (error) { modal.note.textContent = error.message; }
      finally { working = confirmButton.disabled = modal.close.disabled = false; }
    };
  }

  function drawRows() {
    rows.replaceChildren();
    for (const note of data) {
      const tr = rows.insertRow();
      const checkbox = create("input", null, { type: "checkbox", checked: selected.has(note.id), disabled: busy });
      checkbox.setAttribute("aria-label", "Selecionar NF-e " + note.numero);
      checkbox.onchange = () => {
        if (checkbox.checked) selected.set(note.id, note);
        else selected.delete(note.id);
        tr.classList.toggle("ge-nfe-selected", checkbox.checked);
        updateSummary();
      };
      tr.insertCell().append(checkbox);
      tr.insertCell().append(button(note.numero || "—", () => open(note.id)));
      tr.classList.toggle("ge-nfe-selected", checkbox.checked);
      tr.insertCell().textContent = dateDisplay(note.emissao);
      tr.insertCell().textContent = note.cliente || "—";
      const category = [5, 6, 7].includes(note.situacao) ? "issued" : note.situacao === 2 ? "cancelled" : [4, 9, 11].includes(note.situacao) ? "blocked" : "pending";
      tr.insertCell().append(create("span", describeNfeStatus(note.situacao), { className: "ge-nfe-badge " + category }));
      const amount = values.get(note.id);
      tr.insertCell().textContent = Number.isSafeInteger(amount) ? currency.format(amount / 100) : "—";
      const rowActions = button("⋮", () => { if (!busy) noteActions(note,rowActions); });
      rowActions.setAttribute("aria-haspopup","dialog");
      rowActions.setAttribute("aria-expanded","false");
      rowActions.setAttribute("aria-label", "Ações da NF-e " + note.numero);
      tr.insertCell().append(rowActions);
    }
    if (!data.length) {
      const cell = rows.insertRow().insertCell();
      cell.colSpan = 7;
      cell.textContent = "Nenhuma nota correspondente.";
    }
    updateSummary();
  }

  async function fillValues(ids, id) {
    const missing = ids.filter(key => values.get(key) == null);
    for (let offset = 0; offset < missing.length; offset += 8) {
      if (disposed || id !== generation) return;
      const batch = missing.slice(offset, offset + 8);
      try {
        const result = await request(endpoint + "/valores?" + new URLSearchParams({ ids: batch.join(",") }));
        if (disposed || id !== generation) return;
        for (const [key, amount] of Object.entries(result.data)) if (Number.isSafeInteger(amount)) values.set(key, amount);
        const amounts = rows.querySelectorAll("tr td:nth-child(6)");
        data.forEach((note, index) => {
          const total = values.get(note.id);
          if (amounts[index] && Number.isSafeInteger(total)) amounts[index].textContent = currency.format(total / 100);
        });
        updateSummary();
      } catch {
        if (!disposed && id === generation) coverage.textContent = "Consulta de valores interrompida. Tente calcular novamente.";
        break;
      }
    }
  }

  async function load(force = false) {
    const id = ++generation;
    calculating = false;
    resultLine.textContent = "Consultando o ERP…";
    busy = true;
    updateSummary();
    try {
      const params = new URLSearchParams(filterParams);
      params.set("pagina", String(page));
      if (force) params.set("atualizar", "1");
      const result = await request(endpoint + "?" + params);
      if (disposed || id !== generation) return;
      data = result.data;
      count = result.quantidade;
      page = result.pagina;
      pageCount = result.paginas;
      complete = result.completo;
      const known = values;
      values = new Map(Object.entries(result.valores).map(([key, amount]) => [key, amount ?? (force ? null : known.get(key) ?? null)]));
      for (const row of data) if (selected.has(row.id)) selected.set(row.id, row);
      resultLine.textContent = data.length + " nota(s) nesta página";
      busy = false;
      drawRows();
      calculating = true;
      updateSummary();
      await fillValues(complete && count <= 40 ? [...new Set([...data.map(row => row.id), ...values.keys()])] : data.map(row => row.id), id);
    } catch (error) {
      if (disposed || id !== generation) return;
      data = [];
      values = new Map();
      selected.clear();
      count = 0;
      complete = false;
      resultLine.textContent = error.message;
      drawRows();
    } finally {
      if (!disposed && id === generation) {
        calculating = busy = false;
        updateSummary();
      }
    }
  }

  function apply() {
    if (busy) return;
    currentPeriod.textContent = from.value && to.value ? dateDisplay(from.value) + " até " + dateDisplay(to.value) : "Todo o período";
    currentPeriod.setAttribute("aria-label", "Período: " + currentPeriod.textContent);
    advanced.open = false;
    filterParams = new URLSearchParams({ de: from.value, ate: to.value, situacao: status.value, canal: channel.value, q: search.value });
    selected.clear();
    values.clear();
    actionMessage.textContent = "";
    page = 1;
    load();
  }

  async function documents(format, print, ids = [...selected.keys()]) {
    if (!ids.length || busy) return;
    const preview = print ? window.open("", "_blank") : null;
    if (print && !preview) { actionMessage.textContent = "Permita a abertura de uma nova aba para imprimir."; return; }
    if (preview) { preview.opener = null; preview.document.body.textContent = "Preparando DANFE…"; }
    busy = true;
    updateSummary();
    actionMessage.textContent = "Preparando " + ids.length + " documento(s)…";
    try {
      const response = await fetch("/colaborador/api/bling/" + endpoint + "/documentos", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Portal": "1" },
        body: JSON.stringify({ ids, formato: format }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).erro || "O lote não pôde ser preparado.");
      const url = URL.createObjectURL(await response.blob());
      if (preview) preview.location.href = url;
      else create("a", "", { href: url, download: format === "pdf" ? "danfe-saida.pdf" : "nfe-saida-xml.zip" }).click();
      setTimeout(() => URL.revokeObjectURL(url), preview ? 300000 : 30000);
      actionMessage.textContent = print ? "Use o botão Imprimir no visualizador de PDF." : "Arquivo preparado.";
    } catch (error) {
      preview?.close();
      actionMessage.textContent = error.message;
    } finally {
      busy = false;
      updateSummary();
    }
  }

  async function writeSelection(operation, notes = [...selected.values()]) {
    if (busy || !notes.length || notes.length > 15) return;
    if (notes.some(row => row.situacao !== 1)) return;
    const listing = notes.map(row => row.numero || row.id).join(", ");
    if (operation === "excluir") {
      if (prompt("Excluir permanentemente as notas pendentes " + listing + "? Digite EXCLUIR para confirmar.") !== "EXCLUIR") return;
    } else if (!confirm("Transmitir à SEFAZ as notas " + listing + "? Aguarde o retorno e confira a situação de cada nota.")) return;
    busy = true;
    updateSummary();
    let confirmed = 0;
    const errors = [];
    for (const note of notes) {
      if (disposed) break;
      actionMessage.textContent = "Processando " + (confirmed + errors.length + 1) + " de " + notes.length + "…";
      try {
        await request(endpoint + "/" + operation + "/" + note.id, { method: "POST", body: { confirmar: true } });
        confirmed++;
        selected.delete(note.id);
      } catch (error) { errors.push((note.numero || note.id) + " · " + error.message); }
    }
    actionMessage.textContent = confirmed + " de " + notes.length + (operation === "enviar"
      ? " envio(s) aceito(s) pelo ERP. Confira a situação fiscal." : " exclusão(ões) confirmada(s).") +
      (errors.length ? " " + errors.join(" | ") : "");
    busy = false;
    if (!disposed) load(true);
  }

  filters.onsubmit = event => { event.preventDefault(); apply(); };
  clear.onclick = () => {
    from.value = period.de;
    to.value = period.ate;
    search.value = status.value = channel.value = "";
    apply();
  };
  channel.onchange = apply;
  previous.onclick = () => { if (!busy) { page--; load(); } };
  next.onclick = () => { if (!busy) { page++; load(); } };
  totalsButton.onclick = async () => {
    if (calculating) return;
    const id = generation;
    calculating = true;
    updateSummary();
    await fillValues([...values.keys()], id);
    if (!disposed && id === generation) { calculating = false; updateSummary(); }
  };
  pageSelect.onchange = () => {
    for (const note of data) {
      if (pageSelect.checked) selected.set(note.id, note);
      else selected.delete(note.id);
    }
    drawRows();
  };
  request(endpoint + "/canais").then(({ data }) => {
    if (!disposed) for (const item of data) channel.add(new Option(item.descricao, item.id));
  }).catch(() => { if (!disposed) channel.title = "Consulta de canais indisponível."; });
  apply();
  return () => { disposed = true; };
}
