function referenciaFolha(folha){
 const r=folha?.referencia;
 if(!r?.marcacoesEm)return "";
 const hora=v=>new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
 const data=v=>String(v).split("-").reverse().join("/");
 return "Marcações até "+data(r.marcacoesAte)+", consultadas em "+hora(r.marcacoesEm)+"."+(r.calculosEm?" Cálculos até "+data(r.calculosAte)+", consultados em "+hora(r.calculosEm)+".":"");
}
(() => {
  "use strict";

  const base = "/colaborador/api/rh";
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const icons = {
    seguranca: '<path d="M4 15v-2a8 8 0 0 1 5-7.4M15 5.6a8 8 0 0 1 5 7.4v2M9 11V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6"/><rect x="2" y="15" width="20" height="4" rx="1"/>',
    atestado: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-6 3v6m-3-3h6"/>',
    ponto: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    documento: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
    atendimento: '<path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5z"/>',
    sino: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    adicionar: '<path d="M12 5v14m-7-7h14"/>',
  };
  const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;
  const labels = {
    em_analise: "Em andamento", aguardando: "Aguardando complemento", validado: "Validados", recusado: "Recusados", avaliado: "Avaliadas",
    autorizado: "Autorizadas", nao_autorizado: "Não autorizadas", concluido: "Concluídas",
    enviado: "Solicitação enviada", solicitado_pelo_rh: "Solicitado pelo RH", assumir: "Atendimento assumido",
    responder: "Resposta do RH", pedir_complemento: "Complemento solicitado", concluir: "Solicitação concluída",
    complementar: "Complemento enviado", validar: "Validação registrada", recusar: "Solicitação recusada", avaliar: "Solicitação avaliada",
    autorizar: "Solicitação autorizada", nao_autorizar: "Solicitação não autorizada",
  };
  const timestamp = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
  const date = value => value ? String(value).slice(0, 10).split("-").reverse().join("/") : "";
  const actions = {
    assumir: "Assumir atendimento", responder: "Responder", pedir_complemento: "Pedir complemento",
    validar: "Validado", recusar: "Recusado", avaliar: "Registrar avaliação", autorizar: "Autorizar solicitação", nao_autorizar: "Não autorizar solicitação",
    concluir: "Concluir atendimento", complementar: "Enviar complemento",
  };
  const tituloAcao = (acao, pedido) => acao === "assumir" && pedido.status === "recebido" ? "Iniciar análise" : actions[acao];
  const statusEnviado = "Aguardando validação";
  const camposAcao = { recusar: "Motivo da recusa", avaliar: "Parecer do RH", autorizar: "Decisão do RH", nao_autorizar: "Motivo da decisão", concluir: "Retorno final" };
  const contagem = value => value > 99 ? "99+" : String(value);
  const empty = text => `<p class="rh-empty" role="status">${escape(text)}</p>`;
  const fileInput = required => `<label>Anexo <input name="arquivo" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" ${required ? "required" : ""}><small>PDF, JPG, PNG ou WebP de até 5 MB.</small></label>`;
  const atestadoPeriodo = '<label>Início do afastamento <input type="date" name="data_inicio" required></label><label>Fim do afastamento <input type="date" name="data_fim"></label>';
  const arquivoLink = (id, text) => `<a class="rh-file" href="${base}/arquivos/${Number(id)}" download>${icon("documento")}${escape(text)}</a>`;
  const options = entries => entries.map(([key, label]) => `<option value="${escape(key)}">${escape(label)}</option>`).join("");
  function pessoa({ colaborador, colaborador_foto_url: foto }) {
    const nome = colaborador?.trim() || "Colaborador";
    const iniciais = nome.split(/\s+/).slice(0, 2).map(parte => [...parte][0]).join("").toLocaleUpperCase("pt-BR");
    const fotoCadastrada = typeof foto === "string" && /^\/colaborador\/api\/perfil\/foto\/\d+\/arquivo\/(?:[a-f0-9-]{36}|gdrive-[A-Za-z0-9_-]+)\.(?:jpg|png|webp)$/i.test(foto);
    return `<span class="rh-person"><span class="rh-avatar" aria-hidden="true">${escape(iniciais)}
      ${fotoCadastrada ? `<img src="${escape(foto)}" alt="" loading="lazy" decoding="async" width="32" height="32">` : ""}
      </span><span>${escape(nome)}</span></span>`;
  }

  let counts = { folhas: 0, seguranca: 0, minhas: 0, minhas_revisao: "0", equipe: 0, equipe_exclusoes: 0, documentos: 0, pendentes: 0 };
  let busyNotification = false;
  let atualizarPainelAberto;

  async function api(path, body) {
    const response = await fetch(base + path, {
      credentials: "same-origin", cache: "no-store",
      ...(body ? {
        method: "POST", headers: { "X-Portal": "1", ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
        body: body instanceof FormData ? body : JSON.stringify(body),
      } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.erro || "Não foi possível carregar o RH."), { status: response.status });
    return data;
  }

  async function verificarAvisos() {
    if (busyNotification) return;
    busyNotification = true;
    try {
      const anteriores = counts;
      const notificacoes = await api("/notificacoes");
      counts = { folhas: 0, seguranca: 0, ...notificacoes, pendentes: notificacoes.pendentes ?? notificacoes.equipe };
      const total = counts.minhas + counts.pendentes + counts.documentos + counts.seguranca + counts.folhas;
      atualizarPainelAberto?.(anteriores);
      window.dispatchEvent(new CustomEvent("rp-rh-notificacoes", { detail: { total, counts: {...counts} } }));
      atualizarSinoMenu("rh", "Meu RH", counts.minhas + counts.documentos + counts.seguranca + counts.folhas);
      atualizarSinoMenu("rh.gerenciar", "Painel do RH", counts.pendentes);
    } catch {
      // A sessão pode ter terminado ou o módulo pode estar desabilitado.
    } finally {
      busyNotification = false;
    }
  }

  function atualizarSinoMenu(aba, nome, total) {
    const button = document.querySelector(`#menu [data-tab="${aba}"]`);
    if (!button) return;
    let badge = button.querySelector(".rh-count");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "rh-count";
      badge.innerHTML = `${icon("sino")}<span></span>`;
      badge.setAttribute("aria-hidden", "true");
      button.append(badge);
    }
    badge.lastElementChild.textContent = contagem(total);
    badge.hidden = !total;
    button.setAttribute("aria-label", total ? `${nome}, ${total} atualizações` : nome);
  }

  function abrirAtalho(aba, modo) {
    if (!document.querySelector(`#menu [data-tab="${aba}"]:not([hidden])`) || typeof window.openTab !== "function") return;
    window.openTab(aba, modo);
  }

  window.iniciarAtalhoRh = () => {
    const url = new URL(location.href);
    const modo = url.searchParams.get("rh");
    if (modo === "nova" || modo === "painel" || modo === "minhas" || modo === "refeicao") {
      url.searchParams.delete("rh");
      history.replaceState(history.state, "", url);
      abrirAtalho(modo === "painel" ? "rh.gerenciar" : "rh", modo);
    }
    verificarAvisos();
  };
  window.addEventListener("rp-open-rh", event => {
    const modo=event.detail?.modo;
    if(["folhasAssinar","seguranca","documentos","minhas"].includes(modo)) { abrirAtalho("rh",modo); return; }
    if(modo==="pendentes"&&counts.pendentes){ abrirAtalho("rh.gerenciar",modo); return; }
    if (counts.pendentes) abrirAtalho("rh.gerenciar", "pendentes");
    else if(counts.folhas) abrirAtalho("rh","folhasAssinar");
    else if(counts.seguranca) abrirAtalho("rh","seguranca");
    else abrirAtalho("rh", counts.documentos && !counts.minhas ? "documentos" : "minhas");
  });
  setInterval(() => { if (!document.hidden) verificarAvisos(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) verificarAvisos(); });

  window.renderRh = async (target, painelRh, atalho) => {
    const root = document.createElement("section");
    root.className = painelRh ? "rh-app rh-admin-layout" : "rh-app rh-personal-layout";
    root.addEventListener("error", event => {
      if (event.target instanceof HTMLImageElement && event.target.closest(".rh-avatar")) event.target.remove();
    }, true);
    root.innerHTML = empty("Carregando RH…");
    target.replaceChildren(root);
    let config;
    try {
      config = await api("/configuracao");
    } catch (error) {
      root.innerHTML = empty(error.message);
      return;
    }
    if (!root.isConnected) return;

    const pontoLiberado = painelRh || (await api("/ponto/status").catch(()=>({liberado:false}))).liberado;
    const { assuntos } = config;
    const estados = { ...config.estados, recebido: statusEnviado };
    if (painelRh ? !config.equipe : config.pessoal === false) {
      root.innerHTML = empty("Esta área do RH não está liberada para o seu perfil.");
      return;
    }
    const views = painelRh
      ? { equipe: "Caixa de solicitações", equipeDocs: "Documentos dos colaboradores" }
      : { minhas: "Minhas solicitações", documentos: "Meus documentos", seguranca: "Segurança do Trabalho", holerites:"Holerites", folhasAssinar:"Assinatura de folha de ponto" };
    function badges(value) {
      if (value === "recebido" || value === "validado") {
        const enviado = value === "recebido";
        return `<span class="rh-status rh-status-card" data-status="${value}">${icon(enviado ? "ponto" : "check")}
          <span><strong>${enviado ? "Enviado" : escape(estados.validado)}</strong>${
            enviado ? `<small>${statusEnviado}</small>` : ""
          }</span></span>`;
      }
      return `<span class="rh-status" data-status="${escape(value)}">${escape(estados[value])}</span>`;
    }
    const mostrarHistorico = item => `${item.nao_lido ? '<span class="rh-dot" title="Atualização pendente" aria-label="Atualização pendente"></span>' : ""}`;
    let view = Object.hasOwn(views, atalho) ? atalho : painelRh ? "equipe" : "minhas";
    let pagina = 1;
    let listaEmCurso = 0;
    let detalhesEmCurso = 0;
    let refeicaoObserver;
    let selected = null;
    let pessoas;
    let filter = {};
    let somentePendentes = view === "equipe" && atalho === "pendentes";
    const ativo = () => root.isConnected && !root.closest("#details")?.hidden;
    const telaEquipe = () => view === "equipe" || view === "equipeDocs";
    const telaDocumentos = () => view === "documentos" || view === "equipeDocs";
    const visao = () => telaEquipe() ? "equipe" : "colaborador";
    const carregarPessoas = () => pessoas ??= api("/colaboradores").catch(error => { pessoas = null; throw error; });
    const mensagemNaTela = text => { if (ativo()) root.querySelector(".rh-feedback").textContent = text; };
    const quick = [["refeicao","Minha Refeição"],["cadastro", "Meu cadastro"], ["atestado", "Enviar atestado"], ["ponto", "Ajustar ponto"], ["folha", "Minha folha de ponto"], ["documento", "Enviar documentos"], ["atendimento", "Falar com o RH"], ["seguranca", "Segurança do Trabalho"],["holerites","Meus holerites"],["folhasAssinar","Assinatura de folha de ponto"]];
    const recebimentoUrl="/colaborador/api/alimentacao/recebimentos";
    async function recebimentos(body){
      const r=await fetch(recebimentoUrl,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)}:{})});
      if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Recebimento não autorizado ou indisponível.");
      return r.json();
    }
    async function atalhoReceber(){
      const grid=root.querySelector(".rh-personal-services");if(!grid)return;
      try{
        const d=await recebimentos();if(!ativo()||!grid.isConnected||view!=="minhas")return;
        const b=document.createElement("button");b.type="button";b.className="rh-quick";b.dataset.rhDo="receberRefeicoes";
        b.innerHTML='<span class="rh-service-icon">'+icon("check")+'</span><strong>Receber pedidos</strong><small>'+d.pedidos.length+(d.mais?"+":"")+' marmita(s) aguardando entrega</small>';grid.prepend(b);
      }catch{}
    }
    function importarHoleritesPainel(){
      if(root.querySelector("[data-rh-holerites-dialog]"))return;
      const d=document.createElement("dialog");d.dataset.rhHoleritesDialog="";d.style.cssText="width:min(980px,96vw);max-height:90dvh;overflow:auto;background:#102b40;color:#f3f8fd;border:1px solid #517895;border-radius:14px;padding:18px";
      d.innerHTML='<form enctype="multipart/form-data" style="display:grid;gap:12px"><header style="display:flex;align-items:center;justify-content:space-between;gap:12px"><div><h2 style="margin:0">Carregar holerites</h2><p style="margin:5px 0 0">Envie o PDF original. Antes de criar as contas, confira colaborador e valor líquido de cada página.</p></div><button type="button" data-close aria-label="Fechar">×</button></header><div style="display:grid;grid-template-columns:minmax(180px,1fr) minmax(240px,1.4fr);gap:10px"><label>Competência<input name="competencia" type="month" required style="width:100%;padding:10px"></label><label>Tipo da folha<select name="tipo_folha" style="width:100%;padding:10px"><option value="auto">Detectar automaticamente</option><option value="mensal">Folha mensal</option><option value="decimo_terceiro">13º salário</option><option value="ferias">Férias</option><option value="adiantamento">Adiantamento salarial</option><option value="rescisao">Rescisão</option><option value="outros">Outros</option></select></label></div><label>PDF original<input name="arquivo" type="file" accept=".pdf,application/pdf" required style="width:100%"></label><button class="rh-primary" type="submit">Analisar PDF</button><p role="status"></p><div data-preview></div></form>';
      root.append(d);
      const f=d.querySelector("form"),status=f.querySelector("[role=status]"),preview=f.querySelector("[data-preview]");
      d.querySelector("[data-close]").onclick=()=>d.close();d.addEventListener("close",()=>d.remove(),{once:true});
      f.elements.competencia.value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}).slice(0,7);
      function botaoOriginal(id){
        const b=document.createElement("button");b.type="button";b.textContent="Baixar original";b.onclick=()=>{const a=document.createElement("a");a.href="/colaborador/api/rh/holerites/"+encodeURIComponent(id)+"/via.pdf?original=1";a.download="";document.body.append(a);a.click();a.remove();};return b;
      }
      const history=document.createElement("section");history.style.cssText="margin-top:18px;padding-top:12px;border-top:1px solid #476b85";
      const historyButton=document.createElement("button");historyButton.type="button";historyButton.textContent="Consultar originais da competência";
      const historyList=document.createElement("div");historyList.style.cssText="display:grid;gap:8px;margin-top:10px";
      history.append(historyButton,historyList);d.append(history);
      historyButton.onclick=async()=>{historyButton.disabled=true;historyList.textContent="Consultando…";try{
        const data=await api("/holerites/equipe?competencia="+encodeURIComponent(f.elements.competencia.value));
        historyList.replaceChildren();if(!data.itens.length){historyList.textContent="Nenhum holerite nesta competência.";return;}
        const rotulos={mensal:"Folha mensal",decimo_terceiro:"13º salário",ferias:"Férias",adiantamento:"Adiantamento",rescisao:"Rescisão",outros:"Outros"};
        for(const item of data.itens){const row=document.createElement("div");row.style.cssText="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px;border:1px solid #476b85;border-radius:8px";const name=document.createElement("span");name.textContent=item.nome+" · "+(rotulos[item.tipo_folha]||"Holerite");row.append(name,botaoOriginal(item.id));historyList.append(row);}
      }catch(err){historyList.textContent=err.message;}finally{historyButton.disabled=false;}};
      f.elements.competencia.addEventListener("change",()=>historyList.replaceChildren());
      let colaboradores=null,loteAtual=null,dadosAtuais=null;
      const reais=c=>c==null?"":(Number(c)/100).toFixed(2);
      async function carregarColaboradores(){return colaboradores??=await api("/colaboradores");}
      async function desenhar(data){
        dadosAtuais=data;loteAtual=data.id;preview.replaceChildren();
        const pessoas=await carregarColaboradores();
        const prontos=data.itens.filter(x=>x.status==="pronto"||x.status==="publicado"||x.status==="assinado").length;
        status.textContent=(data.tipo_rotulo?data.tipo_rotulo+" · ":"")+data.itens.length+" holerite(s) encontrado(s) · "+prontos+" pronto(s) · "+(data.itens.length-prontos)+" para conferir.";if(data.tipo_folha)f.elements.tipo_folha.value=data.tipo_folha;
        const wrap=document.createElement("div");wrap.style.cssText="overflow:auto;border:1px solid #476b85;border-radius:10px;max-height:48vh";
        const table=document.createElement("table");table.style.cssText="width:100%;border-collapse:collapse;min-width:820px";
        table.innerHTML='<thead><tr><th>Página</th><th>Colaborador</th><th>Valor líquido</th><th>Situação</th><th>Ação</th></tr></thead><tbody></tbody>';
        const body=table.tBodies[0];
        for(const item of data.itens){
          const tr=document.createElement("tr");
          const tdPage=document.createElement("td");tdPage.textContent=item.pagina;
          const tdPerson=document.createElement("td"),sel=document.createElement("select");sel.style.cssText="width:100%;min-width:260px;padding:7px";
          sel.append(new Option("Selecione o colaborador",""));
          for(const p of pessoas)sel.add(new Option(p.nome,String(p.id)));
          if(item.usuario_id)sel.value=String(item.usuario_id);
          tdPerson.append(sel);
          if(item.nome_extraido&&!item.usuario_id){const hint=document.createElement("small");hint.style.cssText="display:block;margin-top:4px;color:#9fc3df";hint.textContent="Lido no holerite: "+item.nome_extraido;tdPerson.append(hint);}
          const tdValue=document.createElement("td"),value=document.createElement("input");value.type="number";value.min="0.01";value.step="0.01";value.value=reais(item.liquido);value.style.cssText="width:120px;padding:7px";tdValue.append(value);
          const tdStatus=document.createElement("td");tdStatus.textContent=item.status==="pronto"?"Pronto":item.status==="publicado"?"Publicado":item.status==="assinado"?"Assinado":"Conferir";
          const tdAction=document.createElement("td"),save=document.createElement("button");save.type="button";save.textContent=item.status==="pronto"?"Atualizar":"Salvar conferência";save.disabled=!!item.conta;save.onclick=async()=>{const uid=Number(sel.value),amount=Math.round(Number(value.value)*100);if(!uid||!Number.isSafeInteger(amount)||amount<=0){status.textContent="Selecione o colaborador e confira o valor líquido da página "+item.pagina+".";return;}save.disabled=true;status.textContent="Salvando conferência da página "+item.pagina+"…";try{const updated=await api("/holerites/"+loteAtual+"/itens/"+item.id+"/revisar",{usuario_id:uid,liquido:amount});await desenhar(updated);}catch(err){status.textContent=err.message;save.disabled=false;}};
          tdAction.append(save,botaoOriginal(item.id));tr.append(tdPage,tdPerson,tdValue,tdStatus,tdAction);body.append(tr);
        }
        wrap.append(table);preview.append(wrap);
        if(prontos===data.itens.length){
          const row=document.createElement("div");row.style.cssText="display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid #476b85";
          const label=document.createElement("label");label.textContent="Vencimento";const due=document.createElement("input");due.type="date";due.required=true;due.value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});due.style.cssText="display:block;padding:8px;margin-top:4px";label.append(due);
          const confirm=document.createElement("button");confirm.type="button";confirm.className="rh-primary";confirm.textContent="Confirmar e criar "+prontos+" contas a pagar"+(data.tipo_rotulo?" · "+data.tipo_rotulo:"");confirm.onclick=async()=>{if(!due.value)return;confirm.disabled=true;status.textContent="Criando lançamentos individuais e anexando os holerites originais…";try{const out=await api("/holerites/"+loteAtual+"/confirmar",{vencimento:due.value});status.textContent=out.total+" holerite(s) criados e vinculados individualmente ao Contas a Pagar.";confirm.remove();label.remove();}catch(err){status.textContent=err.message;confirm.disabled=false;}};
          row.append(label,confirm);preview.append(row);
        }else{
          const warn=document.createElement("p");warn.style.cssText="padding:10px;border:1px solid #8f6a2a;border-radius:8px;background:#533f1638";warn.textContent="Revise as linhas marcadas como Conferir. Nenhuma conta a pagar será criada até todos os holerites estarem vinculados corretamente.";preview.append(warn);
        }
      }
      f.onsubmit=async e=>{e.preventDefault();const file=f.elements.arquivo.files[0];if(!file)return;const b=f.querySelector('button[type="submit"]');b.disabled=true;status.textContent="Lendo e separando os holerites…";preview.replaceChildren();const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);try{const fd=new FormData();fd.append("arquivo",file);fd.append("competencia",f.elements.competencia.value);fd.append("tipo_folha",f.elements.tipo_folha.value);fd.append("chave",crypto.randomUUID());const resp=await fetch("/colaborador/api/rh/holerites/analisar",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:fd,signal:controller.signal});const data=await resp.json().catch(()=>({}));if(!resp.ok)throw Error(data.erro||"Não foi possível analisar o PDF.");await desenhar(data);}catch(err){status.textContent=err.name==="AbortError"?"A consulta demorou além do esperado. Clique em Analisar PDF novamente para retomar o lote já salvo.":err.message;}finally{clearTimeout(timer);b.disabled=false;}};
      d.showModal();
    }
    async function abrirRecebimentos(){
      const existing=root.querySelector("[data-rh-receber-dialog]");if(existing)return;
      const dialog=document.createElement("dialog");dialog.dataset.rhReceberDialog="";dialog.style.cssText="width:min(540px,94vw);max-height:85dvh;overflow:auto;background:#102b40;color:#f3f8fd;border:1px solid #517895;border-radius:14px;padding:18px";
      root.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      const draw=async()=>{
        dialog.innerHTML='<h2>Receber pedidos</h2><p>Consultando entregas…</p>';
        try{
          const d=await recebimentos();if(!dialog.isConnected)return;
          const groups=new Map();for(const p of d.pedidos){const key=String(p.restaurante_id)+"|"+p.dia;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
          dialog.innerHTML='<h2>Receber pedidos</h2><p>'+d.pedidos.length+(d.mais?"+":"")+' marmita(s) aguardando entrega. Confira a quantidade física antes de confirmar.</p><div data-rh-receber-list></div><button type="button" data-rh-receber-close class="rh-primary">Fechar</button>';
          dialog.querySelector("[data-rh-receber-close]").onclick=()=>dialog.close();
          const list=dialog.querySelector("[data-rh-receber-list]");
          for(const ps of groups.values()){
            const form=document.createElement("form");form.style.cssText="padding:12px;margin:12px 0;border:1px solid #517895;border-radius:10px;display:grid;gap:9px";
            const byMeal=new Map();for(const p of ps)byMeal.set(p.refeicao,(byMeal.get(p.refeicao)||0)+1);
            form.innerHTML='<strong>'+escape(ps[0].restaurante)+' · '+date(ps[0].dia)+'</strong><p>'+ps.length+' marmita(s): '+[...byMeal].map(([m,n])=>escape(m)+" ("+n+")").join(" · ")+'</p>'
              +'<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-all checked> Selecionar todos</label>'
              +'<div class="rh-receipt-rows" style="display:grid;gap:5px;max-height:35vh;overflow:auto">'
              +ps.map(p=>'<label style="display:flex;gap:8px;align-items:center;padding:7px;border:1px solid #52728e;border-radius:6px"><input type="checkbox" name="pedido" value="'+escape(p.id)+'" checked><span>'+escape(p.colaborador||"Colaborador")+'<small style="display:block">'+escape(p.refeicao)+' · #'+escape(p.id)+'</small></span></label>').join("")
              +'</div><label>Nome de quem entregou <input name="entregador" required maxlength="180" style="width:100%;padding:10px" autocomplete="off" placeholder="Motorista ou motoboy"></label>'
              +'<button type="submit" class="rh-primary">Confirmar recebimento de '+ps.length+' marmita(s)</button><small role="status"></small>';
            const marks=[...form.querySelectorAll('[name="pedido"]')],selectAll=form.querySelector("[data-all]"),confirm=form.querySelector('button[type="submit"]');
            function update(){const count=marks.filter(x=>x.checked).length;selectAll.checked=count===marks.length;selectAll.indeterminate=count>0&&count<marks.length;confirm.disabled=count===0;confirm.textContent="Confirmar recebimento de "+count+" marmita(s)";}
            selectAll.onchange=()=>{marks.forEach(x=>x.checked=selectAll.checked);update();};marks.forEach(x=>x.onchange=update);update();
            form.onsubmit=async e=>{e.preventDefault();const nome=form.elements.entregador.value.trim();if(!nome)return;const b=form.querySelector("button");b.disabled=true;try{
              const ids=marks.filter(x=>x.checked).map(x=>Number(x.value));
              if(!ids.length){b.disabled=false;return;}
              const r=await recebimentos({restauranteId:ps[0].restaurante_id,ids,entregador:nome});
              await draw();
              const status=dialog.querySelector("[data-rh-receber-list]");
              if(status){const info=document.createElement("p");info.setAttribute("role","status");info.textContent=r.quantidade+" marmita(s) entregue(s) por "+r.entregador+" em "+r.recebidoEm;status.prepend(info);}
              const quick=root.querySelector('[data-rh-do="receberRefeicoes"]');if(quick){quick.remove();atalhoReceber();}}catch(err){form.querySelector("small").textContent=err.message;b.disabled=false;}};
            list.append(form);
          }
          if(!groups.size)list.textContent="Nenhuma entrega pendente.";
          const historico=dialog.querySelector("[data-rh-receber-history]")||document.createElement("section");
          historico.dataset.rhReceberHistory="";
          historico.style.cssText="margin:12px 0;padding:10px;border:1px solid #476b85;border-radius:9px;font-size:12px";
          historico.innerHTML='<strong>Últimas entregas confirmadas</strong>'+(d.historico||[]).slice(0,8).map(x=>'<p>'+escape(x.restaurante)+' · '+escape(x.quantidade)+' marmitas · '+escape(x.recebidoEm)+'<br>Entregador: '+escape(x.entregador)+'</p>').join("")||'<p>Sem registros recentes.</p>';
          list.after(historico);
        }catch(err){dialog.innerHTML='<h2>Receber pedidos</h2><p>'+escape(err.message)+'</p><button type="button">Fechar</button>';dialog.querySelector("button").onclick=()=>dialog.close();}
      };
      dialog.showModal();draw();
    }
    function atualizarBadgeAssinaturas(chave,nome,total){
      total=Number(total)||0;
      for(const btn of root.querySelectorAll('[data-rh-view="'+chave+'"]')){
        let badge=btn.querySelector("[data-assinaturas-pendentes]");
        if(!badge){
          badge=document.createElement("span");badge.dataset.assinaturasPendentes="";
          badge.style.cssText="display:inline-flex;align-items:center;gap:4px;background:#b42335;color:white;border-radius:12px;padding:3px 7px;font-size:12px;font-weight:700;line-height:1.2;width:max-content;max-width:100%;";
          badge.innerHTML=icon("sino")+"<span></span>";badge.querySelector("svg").style.cssText="width:14px;height:14px;flex:none";
          if(btn.classList.contains("rh-quick"))btn.querySelector("strong").after(badge);else btn.append(badge);
        }
        badge.style.display=total?"inline-flex":"none";badge.lastElementChild.textContent=contagem(total);
        btn.setAttribute("aria-label",nome+(total?", "+total+" pendente(s)":""));
      }
    }
    function atualizarPendenciasSst(){atualizarBadgeAssinaturas("seguranca","Segurança do Trabalho",counts.seguranca);}
    function atualizarSinoFolhas(){atualizarBadgeAssinaturas("folhasAssinar","Assinatura de folha de ponto",counts.folhas);}
    root.addEventListener("epi-pendencias",()=>{verificarAvisos();});
    const head = () => {
      const manage = telaEquipe();
      const docs = telaDocumentos();
      const action = ["seguranca","holerites","folhasAssinar"].includes(view) ? null : manage ? (docs ? "publicar" : "solicitar") : docs ? null : "nova";
      const actionText = { nova: "Nova solicitação", publicar: "Publicar documento", solicitar: "Solicitar documento" };
      root.innerHTML = `
        <header class="rh-heading"><div class="rh-personal-title">${manage ? "" : `<span class="rh-hero-icon">${icon("documento")}</span>`}<div><h2 tabindex="-1">${manage ? "Painel do RH" : "Meu RH"}</h2>${manage ? "" : "<p>Central de serviços do colaborador · Rodrinoxpro</p>"}</div></div>
          <div class="rh-heading-actions">
            ${manage ? `<a class="rh-primary rh-chp-link" href="/colaborador/rh-chp.html" target="_blank" rel="noopener" title="Abrir Composição de Custo Empresarial (CHP)">${icon("documento")}<span>Composição de Custo · CHP</span></a>` : ""}
            ${manage ? `<button type="button" class="rh-primary" data-rh-do="holeritesImportar" title="Carregar PDF com holerites">${icon("documento")}<span>Carregar holerites</span></button>` : ""}
            ${manage && pontoLiberado ? `<button type="button" class="rh-primary rh-ponto-destaque" data-rh-do="folha" style="display:inline-flex;align-items:center;gap:10px;padding:8px 12px;background:#123b57;border:1px solid #397b9f;border-radius:9px;color:#fff;text-align:left"><span style="display:grid;place-items:center;background:#205575;border-radius:7px;width:36px;height:36px">${icon("ponto")}</span><span style="display:flex;flex-direction:column;gap:3px"><strong>Gestão de Folha de Ponto</strong><small data-rh-ponto-status aria-live="polite">Consultando pendências…</small></span><span data-rh-ponto-indicador style="display:inline-flex;align-items:center;gap:5px"></span><span aria-hidden="true">›</span></button>` : ""}
            ${manage ? `<button type="button" class="rh-bell" data-rh-do="pendentes" aria-pressed="${somentePendentes}">
              ${icon("sino")}<span>Para responder</span><strong>${contagem(counts.pendentes)}</strong>
            </button>` : ""}
            ${action ? `<button type="button" class="rh-primary" data-rh-do="${action}">${icon("adicionar")}${actionText[action]}</button>` : ""}
          </div>
        </header>
        <div class="rh-nav" role="group" aria-label="Área de RH">
          ${Object.entries(views).map(([key, label]) => `<button type="button" data-rh-view="${key}" aria-pressed="${key === view}">${label}</button>`).join("")}
        </div>
        <p class="rh-feedback" role="status"></p>
        ${view === "minhas" ? `<h3 class="rh-service-title">Serviços rápidos</h3><div class="rh-grid rh-personal-services">${quick.map(([key,label]) =>
          `<button type="button" class="rh-quick" ${["seguranca","holerites","folhasAssinar"].includes(key) ? 'data-rh-view="'+key+'"' : 'data-rh-do="'+(key === "refeicao" ? "refeicao" : key === "cadastro" ? "cadastro" : key === "folha" ? "folha" : "nova")+'"'} data-rh-subject="${key}"><span class="rh-service-icon">${icon(key === "refeicao" ? "documento" : key === "cadastro" ? "documento" : key === "folha" || key==="folhasAssinar" ? "ponto" : key)}</span><strong>${label}</strong><small>${({refeicao:"Escolha sua refeição e acompanhe o pedido",cadastro:"Consulte seus dados",atestado:"Envie seu comprovante",ponto:"Solicite uma correção",folha:"Consulte seus horários e registros de ponto",documento:"Anexe seus arquivos",atendimento:"Abra uma solicitação",seguranca:"Consulte seus EPIs e assinaturas",holerites:"Confira, assine e baixe seus holerites",folhasAssinar:"Confira e assine sua jornada"})[key]}</small></button>`).join("")}</div>` : ""}
        ${view === "equipe" ? '<div class="rh-grid rh-totals"></div>' : ""}
        ${manage ? '<form class="rh-filters" aria-label="Filtros"></form>' : ""}
        ${manage || ["seguranca","holerites","folhasAssinar"].includes(view) ? "" : `<h3 class="rh-service-title">${docs ? "Documentos disponibilizados" : "Histórico de solicitações"}</h3>`}<div class="rh-workspace"><div class="rh-list" aria-live="polite"></div><aside class="rh-detail" hidden></aside></div>`;
      if(!painelRh){atualizarPendenciasSst();atualizarSinoFolhas();if(view==="minhas")atalhoReceber();}
    };

    function paginacao(next) {
      if (pagina === 1 && !next) return "";
      return `<div class="rh-pagination">
        <button type="button" data-rh-page="-1" ${pagina === 1 ? "disabled" : ""}>Anterior</button>
        <span>Página ${pagina}</span>
        <button type="button" data-rh-page="1" ${!next ? "disabled" : ""}>Próxima</button>
      </div>`;
    }

    function tabelaPedidos(itens) {
      if (!itens.length) return empty(somentePendentes ? "Nenhuma solicitação aguardando resposta." : "Nenhuma solicitação encontrada.");
      const manage = telaEquipe();
      return `<div class="rh-table-wrap"><table class="rh-table rh-requests-table"><thead><tr>
        <th scope="col">Protocolo</th>${manage ? '<th scope="col">Colaborador</th>' : ""}
        <th scope="col">Assunto</th>${manage ? "" : '<th scope="col" class="rh-sent-at">Enviado em</th>'}<th scope="col">Status</th>
        </tr></thead><tbody>
        ${itens.map(item => `<tr class="${item.id === selected?.id ? "rh-selected" : ""}">
          <td><button type="button" class="rh-protocol" data-rh-id="${Number(item.id)}">${mostrarHistorico(item)}${escape(item.protocolo)}</button></td>
          ${manage ? `<td>${pessoa(item)}</td>` : ""}
          <td>${escape(assuntos[item.assunto])}</td>${manage ? "" : `<td class="rh-sent-at">${escape(timestamp.format(new Date(Number(item.criado_em) * 1000)))}</td>`}
          <td>${badges(item.status)}${manage && item.pendente_resposta ? '<small class="rh-pending-label">Para responder</small>' : ""}</td></tr>`).join("")}
      </tbody></table></div>`;
    }

    function tabelaDocumentos(itens) {
      if (!itens.length) return empty("Nenhum documento disponibilizado.");
      return `<div class="rh-table-wrap"><table class="rh-table"><thead><tr>
        <th scope="col">Documento</th>${telaEquipe() ? '<th scope="col">Colaborador</th>' : ""}
        <th scope="col">Publicado em</th><th scope="col">Arquivo</th>
        </tr></thead><tbody>
        ${itens.map(item => `<tr><td>${mostrarHistorico({ nao_lido: !telaEquipe() && !item.lido_em })}${escape(item.titulo)}</td>
          ${telaEquipe() ? `<td>${pessoa(item)}</td>` : ""}
          <td>${escape(timestamp.format(new Date(Number(item.criado_em) * 1000)))}</td>
          <td>${arquivoLink(item.id, "Baixar")}</td></tr>`).join("")}
      </tbody></table></div>`;
    }

    async function carregarLista() {
      if (view === "refeicao") return;
      const seq = ++listaEmCurso;
      const area = root.querySelector(".rh-list");
      if (view === "seguranca") return window.fichasEpi.pessoal(area,{layoutMeuRh:true});
      if(view==="holerites"){try{const {itens}=await api("/holerites/meus");if(!area.isConnected||seq!==listaEmCurso)return;area.replaceChildren();if(!itens.length){area.textContent="Nenhum holerite disponível.";return;}for(const item of itens){const row=document.createElement("article");row.className="rh-quick";const title=document.createElement("strong");title.textContent="Holerite · "+item.competencia.split("-").reverse().join("/");const status=document.createElement("small");status.textContent=item.assinado_em?"Assinado eletronicamente":"Pendente de assinatura";const ver=document.createElement("button");ver.textContent="Visualizar / baixar";const base="/colaborador/api/rh/holerites";ver.onclick=()=>window.abrirDocumentoSst(base+"/"+item.id+"/via.pdf",title.textContent);row.append(title,status,ver);if(!item.assinado_em){const sign=document.createElement("button");sign.textContent="Assinar holerite";sign.onclick=()=>window.assinarDocumentoMeuSst({...item,titulo:title.textContent,corpo:JSON.stringify({tipo:"sst-modelo-v1"})},async()=>{await carregarLista();},base);row.append(sign);}area.append(row);}}catch(e){area.textContent=e.message;}return;}
      if(view==="folhasAssinar"){try{const {itens}=await api("/ponto/assinaturas");if(!area.isConnected||seq!==listaEmCurso)return;area.replaceChildren();if(!itens.length){area.textContent="Nenhuma folha disponível.";return;}for(const item of itens){const row=document.createElement("article");row.className="rh-quick";const title=document.createElement("strong");title.textContent=item.titulo;const status=document.createElement("small");status.textContent=item.assinado_em?"Assinada":"Pendente de assinatura";const ver=document.createElement("button");ver.textContent="Visualizar / baixar";const base="/colaborador/api/rh/ponto/assinaturas";ver.onclick=()=>window.abrirDocumentoSst(base+"/"+item.id+"/folha-v2.pdf?visualizacao="+Date.now(),item.titulo);row.append(title,status,ver);if(!item.assinado_em){const sign=document.createElement("button");sign.textContent="Assinar folha";sign.onclick=()=>window.assinarDocumentoMeuSst({...item,corpo:JSON.stringify({tipo:"sst-modelo-v1"})},async()=>{await verificarAvisos();await carregarLista();},base);row.append(sign);}area.append(row);}}catch(e){area.textContent=e.message;}return;}
      const docs = telaDocumentos();
      const params = new URLSearchParams({ visao: visao(), pagina, ...filter, ...(somentePendentes ? { pendentes: "1" } : {}) });
      area.setAttribute("aria-busy", "true");
      if (!area.firstChild) area.innerHTML = empty("Carregando…");
      try {
        const data = await api(`/${docs ? "documentos" : "solicitacoes"}?${params}`);
        if (!ativo() || seq !== listaEmCurso) return;
        area.innerHTML = (docs ? tabelaDocumentos(data.itens) : tabelaPedidos(data.itens)) + paginacao(data.proxima);
        if (view === "equipe") {
          root.querySelector(".rh-totals").innerHTML = Object.keys(estados).map(key =>
            `<button type="button" class="rh-total" data-rh-status="${key}" aria-pressed="${filter.status === key}">
              <span>${escape(labels[key] || estados[key])}</span><strong>${Number(data.totais[key] || 0)}</strong>
            </button>`).join("");
        }
      } catch (error) {
        if (seq === listaEmCurso) area.innerHTML = empty(error.message);
      } finally {
        if (seq === listaEmCurso) area.removeAttribute("aria-busy");
      }
    }

    async function montarFiltros() {
      const form = root.querySelector(".rh-filters");
      if (!form) return;
      if (view === "equipeDocs") {
        try {
          const list = await carregarPessoas();
          if (!form.isConnected) return;
          form.innerHTML = `<label>Colaborador <select name="usuario_id"><option value="">Todos</option>${options(list.map(p => [p.id, p.nome]))}</select></label>`;
        } catch (error) {
          mensagemNaTela(error.message);
        }
      } else {
        form.innerHTML = `<label>Buscar <input type="search" name="busca" maxlength="160" placeholder="Colaborador ou protocolo"></label>
          <label>Assunto <select name="assunto"><option value="">Todos</option>${options(Object.entries(assuntos))}</select></label>
          <label>Status <select name="status"><option value="">Todos</option>${options(Object.entries(estados))}</select></label>
          <button type="submit">Filtrar</button>${somentePendentes ? '<small class="rh-filter-indicator">Mostrando somente pedidos para responder</small>' : ""}`;
      }
      for (const [key, value] of Object.entries(filter)) form.elements.namedItem(key).value = value;
    }

    function limparSelecao() {
      detalhesEmCurso++;
      selected = null;
      const aside = root.querySelector(".rh-detail");
      aside.replaceChildren();
      aside.hidden = true;
      root.querySelector(".rh-selected")?.classList.remove("rh-selected");
    }

    function pintarPedido(aside, pedido) {
      const manage = telaEquipe();
      const ordem = ["assumir", "avaliar", "autorizar", "complementar", "responder", "pedir_complemento", "validar", "recusar", "nao_autorizar", "concluir"];
      const disponiveis = ordem.filter(acao => pedido.acoes?.includes(acao));
      const principal = disponiveis[0];
      const pares = [
        ["Responsável", pedido.responsavel], ["Data", date(pedido.data_inicio)], ["Fim", date(pedido.data_fim)],
        ["Horário correto", pedido.horario], ["Tipo de documento", pedido.tipo_documento],
      ];
      aside.innerHTML = `<header><h3 tabindex="-1">${escape(assuntos[pedido.assunto])}</h3>
          <button type="button" data-rh-close aria-label="Fechar solicitação">×</button></header>
        ${badges(pedido.status)}
        <dl>
          <div><dt>Protocolo</dt><dd>${escape(pedido.protocolo)}</dd></div>
          ${manage ? `<div><dt>Colaborador</dt><dd>${pessoa(pedido)}</dd></div>` : ""}
          ${pares.filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join("")}
        </dl>
        ${pedido.cadastro?.aplicado_em ? `<p>Campos aplicados: ${escape((pedido.cadastro.aprovadas||[]).join(", "))}</p>` : ""}
        <h4>Histórico</h4>
        <ol class="rh-history">${pedido.eventos.map(evento => `<li><div class="rh-history-title"><strong>${escape(labels[evento.acao])}</strong>${badges(evento.status)}</div>
          <small>${escape(evento.autor)} · ${escape(timestamp.format(new Date(Number(evento.criado_em) * 1000)))}</small>
          ${evento.mensagem ? `<p>${escape(evento.mensagem)}</p>` : ""}
          ${evento.arquivo_id ? arquivoLink(evento.arquivo_id, evento.arquivo_nome) : ""}</li>`).join("")}</ol>
        ${disponiveis.length || manage ? `<footer>
          ${disponiveis.map(acao => `<button type="button" data-rh-action="${acao}" class="${acao === "validar" ? "rh-validar" : acao === principal ? "rh-primary" : ""}">${acao === "validar" ? icon("check") : ""}${escape(tituloAcao(acao, pedido))}</button>`).join("")}
          ${manage ? '<button type="button" data-rh-do="excluir" class="rh-excluir">Excluir protocolo</button>' : ""}
        </footer>` : ""}`;
    }

    async function abrirPedido(id, focar = true) {
      const seq = ++detalhesEmCurso;
      const origem = visao();
      const aside = root.querySelector(".rh-detail");
      aside.hidden = false;
      aside.innerHTML = empty("Carregando protocolo…");
      try {
        const pedido = await api(`/solicitacoes/${id}?visao=${origem}`);
        if (!ativo() || seq !== detalhesEmCurso) return;
        selected = pedido;
        pintarPedido(aside, pedido);
        root.querySelector(".rh-selected")?.classList.remove("rh-selected");
        const rowButton = root.querySelector(`[data-rh-id="${Number(id)}"]`);
        rowButton?.closest("tr").classList.add("rh-selected");
        if (focar) aside.querySelector("h3").focus();
        if (pedido.nao_lido) {
          await api(`/solicitacoes/${id}/leitura`, { visao: origem, versao: pedido.versao });
          rowButton?.querySelector(".rh-dot")?.remove();
          verificarAvisos();
        }
      } catch (error) {
        if (seq === detalhesEmCurso) mensagemNaTela(error.message);
        if (seq === detalhesEmCurso && (error.status === 404 || selected?.id !== id)) limparSelecao();
      }
    }

    function modal(title, content, enviarLabel, onSend, destrutivo = false) {
      const dialog = document.createElement("dialog");
      dialog.className = "rh-dialog";
      dialog.setAttribute("aria-label", title);
      dialog.innerHTML = `<form><h3>${escape(title)}</h3>${content}<p class="rh-form-message" role="alert"></p>
        <footer><button type="button" data-rh-cancel ${destrutivo ? "autofocus" : ""}>Cancelar</button><button type="submit" class="${destrutivo ? "rh-excluir" : "rh-primary"}">${escape(enviarLabel)}</button></footer></form>`;
      root.append(dialog);
      const form = dialog.querySelector("form");
      const submit = form.querySelector('[type="submit"]');
      const cancel = form.querySelector("[data-rh-cancel]");
      const status = form.querySelector(".rh-form-message");
      const chave = crypto.randomUUID();
      const previous = document.activeElement;
      cancel.addEventListener("click", () => dialog.close());
      dialog.addEventListener("close", () => { dialog.remove(); previous?.focus(); }, { once: true });
      dialog.addEventListener("cancel", event => { if (submit.disabled) event.preventDefault(); });
      form.addEventListener("submit", async event => {
        event.preventDefault();
        submit.disabled = cancel.disabled = true;
        status.textContent = "";
        try {
          const body = new FormData(form);
          body.set("chave", chave);
          const callback = await onSend(body);
          dialog.close();
          callback?.();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          submit.disabled = cancel.disabled = false;
        }
      });
      dialog.showModal();
      return form;
    }

    async function abrirCadastro() {
      try {
        const data = await api("/meu-cadastro");
        if (!ativo()) return;
        const fields = [["nome_social","Nome social",150],["cep","CEP",10],["logradouro","Logradouro",200],["numero","Número",20],["complemento","Complemento",100],["bairro","Bairro",100],["cidade","Cidade",100],["uf","UF",2],["celular","Celular",30],["email_pessoal","E-mail pessoal",254]];
        const form = modal("Meu cadastro", `<p><strong>${escape(data.nome)}</strong><br>${escape(data.email_corporativo||"")}</p><p>Altere somente os campos que precisam de correção. O RH analisará a solicitação antes de atualizar seu cadastro oficial.</p>
          <div class="rh-form-fields">${fields.map(([key,label,max])=>`<label>${label}<input name="${key}" maxlength="${max}" value="${escape(data.dados[key]||"")}" ${key==="email_pessoal"?'type="email"':""}></label>`).join("")}</div>${fileInput(false)}`, "Enviar alterações ao RH", async body => {
          const changes=fields.filter(([key])=>String(body.get(key)||"").trim()!==String(data.dados[key]||"").trim()).map(([key,label])=>label+": "+(data.dados[key]||"(não informado)")+" → "+(String(body.get(key)||"").trim()||"(remover)"));
          if(!changes.length)throw Error("Nenhuma alteração informada.");
          const mensagem="Solicitação de atualização cadastral:\\n"+changes.join("\\n");
          if(mensagem.length>2000)throw Error("Envie menos alterações por solicitação.");
          const payload=new FormData();payload.set("assunto","cadastro");payload.set("chave",body.get("chave"));payload.set("mensagem",mensagem);payload.set("alteracoes",JSON.stringify(Object.fromEntries(fields.filter(([key])=>String(body.get(key)||"").trim()!==String(data.dados[key]||"").trim()).map(([key])=>[key,String(body.get(key)||"").trim()]))));const arquivo=body.get("arquivo");if(arquivo?.size)payload.set("arquivo",arquivo);
          const novo=await api("/solicitacoes",payload);
          return ()=>{mensagemNaTela("Solicitação "+novo.protocolo+" enviada. "+statusEnviado+" pelo RH.");pagina=1;carregarLista();abrirPedido(novo.id);verificarAvisos();};
        });
      } catch(error){mensagemNaTela(error.message);}
    }

    function novoPedido(assuntoInicial) {
      const form = modal("Nova solicitação", `
        <label>Assunto <select name="assunto">${options(Object.entries(assuntos))}</select></label>
        <div class="rh-form-fields"></div>
        <label>Descrição <textarea name="mensagem" maxlength="2000" rows="3"></textarea></label>
        ${fileInput(false)}`, "Enviar solicitação", async body => {
        const novo = await api("/solicitacoes", body);
        return () => {
          mensagemNaTela(`Solicitação ${novo.protocolo} enviada. ${statusEnviado} pelo RH.`);
          pagina = 1;
          carregarLista();
          abrirPedido(novo.id);
          verificarAvisos();
        };
      });
      const select = form.elements.assunto;
      select.value = assuntoInicial || "atestado";
      const campos = form.querySelector(".rh-form-fields");
      const preencher = () => {
        const assunto = select.value;
        campos.innerHTML = {
          atestado: atestadoPeriodo,
          ponto: '<label>Data do ajuste <input type="date" name="data_inicio" required></label><label>Horário correto <input type="time" name="horario" required></label>',
          documento: '<label>Tipo de documento <input name="tipo_documento" maxlength="120" required></label>',
        }[assunto] || "";
        form.elements.arquivo.required = ["atestado", "documento"].includes(assunto);
        form.elements.mensagem.required = !["atestado", "documento"].includes(assunto);
        form.elements.mensagem.closest("label").firstChild.textContent = assunto === "ponto" ? "Motivo do ajuste " : "Descrição ";
      };
      preencher();
      select.addEventListener("change", preencher);
    }

    async function documentoEquipe(solicitar) {
      try {
        const list = await carregarPessoas();
        if (!ativo()) return;
        if (!list.length) return mensagemNaTela("Nenhum colaborador ativo encontrado.");
        const campo = solicitar
          ? `<label>Assunto <select name="assunto">${options([["atestado", assuntos.atestado], ["documento", assuntos.documento]])}</select></label>
             <label>Orientação ao colaborador <textarea name="mensagem" required maxlength="2000" rows="3"></textarea></label>`
          : `<label>Título <input name="titulo" required maxlength="160"></label>${fileInput(true)}`;
        modal(solicitar ? "Solicitar documento" : "Publicar documento", `
          <label>Colaborador <select name="usuario_id" required><option value="">Selecionar</option>${options(list.map(p => [p.id, p.nome]))}</select></label>${campo}`,
        solicitar ? "Enviar pedido" : "Publicar", async body => {
          if (solicitar) body.set("visao", "equipe");
          const result = await api(solicitar ? "/solicitacoes" : "/documentos", body);
          return () => {
            mensagemNaTela(solicitar ? `Solicitação ${result.protocolo} enviada ao colaborador.` : "Documento disponibilizado ao colaborador.");
            carregarLista();
            if (solicitar) abrirPedido(result.id);
          };
        });
      } catch (error) {
        mensagemNaTela(error.message);
      }
    }

    function excluirPedido() {
      const pedido = selected;
      if (view !== "equipe" || !pedido) return;
      modal("Excluir protocolo",
        `<p>Excluir <strong>${escape(pedido.protocolo)}</strong> de ${escape(pedido.colaborador)}? O protocolo e seus anexos deixarão de aparecer para o RH e para o colaborador.</p>`,
        "Confirmar exclusão", async () => {
          await api(`/solicitacoes/${pedido.id}/excluir`, { versao: pedido.versao });
          return () => {
            limparSelecao();
            mensagemNaTela(`Protocolo ${pedido.protocolo} excluído.`);
            carregarLista();
            verificarAvisos();
            root.querySelector(".rh-heading h2")?.focus();
          };
        }, true);
    }

    async function atualizarPedido(acao, button) {
      const pedido = selected;
      if (!pedido?.acoes?.includes(acao) || !Object.hasOwn(actions, acao)) return;
      const origem = visao();
      const salvar = async body => {
        body.set("acao", acao);
        body.set("visao", origem);
        body.set("versao", pedido.versao);
        await api(`/solicitacoes/${pedido.id}/respostas`, body);
        return () => {
          if (!ativo() || origem !== visao()) return;
          mensagemNaTela(acao === "validar" ? "Solicitação validada." : "Solicitação atualizada.");
          carregarLista();
          if (selected?.id === pedido.id) abrirPedido(pedido.id);
          verificarAvisos();
        };
      };
      if(acao==="validar"&&pedido.cadastro?.alteracoes){
        const entries=Object.entries(pedido.cadastro.alteracoes);
        const labels={nome_social:"Nome social",cep:"CEP",logradouro:"Logradouro",numero:"Número",complemento:"Complemento",bairro:"Bairro",cidade:"Cidade",uf:"UF",celular:"Celular",email_pessoal:"E-mail pessoal"};
        modal("Validar alterações cadastrais",`<p>Selecione os campos que serão aplicados ao prontuário oficial. Os demais não serão alterados.</p>${entries.map(([k,v])=>`<label><input type="checkbox" name="campo_aprovado" value="${escape(k)}" checked> ${escape(labels[k]||k)}<small>Atual: ${escape(v.anterior||"Não informado")} → Solicitado: ${escape(v.novo||"Remover")}</small></label>`).join("")}`,"Aplicar e validar",async body=>{
          const keys=body.getAll("campo_aprovado");if(!keys.length)throw Error("Selecione ao menos um campo.");
          body.delete("campo_aprovado");body.set("campos_aprovados",JSON.stringify(keys));return salvar(body);
        });return;
      }
      if (acao === "validar") {
        button.disabled = true;
        const body = new FormData();
        body.set("chave", crypto.randomUUID());
        try {
          const atualizar = await salvar(body);
          atualizar();
        } catch (error) {
          mensagemNaTela(error.message);
        } finally {
          button.disabled = false;
        }
        return;
      }
      const assumir = acao === "assumir";
      const requireFile = acao === "complementar" && ["atestado", "documento"].includes(pedido.assunto) &&
        !pedido.eventos.some(evento => evento.origem === "colaborador" && evento.arquivo_id);
      const periodo = acao === "complementar" && pedido.assunto === "atestado" && !pedido.data_inicio ? atestadoPeriodo : "";
      const titulo = tituloAcao(acao, pedido);
      modal(titulo, assumir ? `<p>Você ficará responsável pelo protocolo ${escape(pedido.protocolo)}.</p>`
        : `<label>${camposAcao[acao] || "Mensagem"} <textarea name="mensagem" maxlength="2000" rows="3" ${acao !== "complementar" ? "required" : ""}></textarea></label>${periodo ? `<div class="rh-form-fields">${periodo}</div>` : ""}${fileInput(requireFile)}`,
      acao === "recusar" ? "Confirmar recusa" : assumir || Object.hasOwn(camposAcao, acao) ? titulo : "Enviar", salvar);
    }




    function extratoPeriodoHTML(registros){
      const campos=["Normais","DSR","Carga","EX50%","EX60%","EX80%","EX100%","EX150%","Faltas.D","Atras."];
      const normal=v=>String(v??"").toLowerCase().replace(/[^a-z0-9]/g,"");
      const valor=(r,k)=>{const ts=r.colunas?r.colunas.map((nome,i)=>({nome,valor:r.totais[i]})):r.totais||[];return ts.find(t=>normal(t.nome)===normal(k))?.valor??"—";};
      const linhas=registros.map(r=>[r.numeroFolha??"—",r.nome,...campos.map(k=>valor(r,k))]);
      const soma=(k,i)=>{const vs=linhas.map(l=>String(l[i+2]??"").trim());if(!vs.length)return "—";if(k==="Faltas.D"){if(!vs.every(v=>/^\d+(?:[.,]\d+)?$/.test(v)))return "—";return vs.reduce((a,v)=>a+Number(v.replace(",",".")),0).toFixed(2).replace(".",",");}if(!vs.every(v=>/^-?\d+:[0-5]\d$/.test(v)))return "—";const n=vs.reduce((a,v)=>{const [h,m]=v.replace("-","").split(":").map(Number);return a+(v.startsWith("-")?-1:1)*(h*60+m);},0);return (n<0?"-":"")+Math.floor(Math.abs(n)/60)+":"+String(Math.abs(n)%60).padStart(2,"0");};
      const cells=(l,tag)=>l.map(v=>"<"+tag+">"+escape(v)+"</"+tag+">").join("");
      return '<h2>Extrato do Período</h2><div class="tablewrap rh-table-wrap"><table class="rh-table"><thead><tr>'+cells(["Nº Folha","Nome",...campos],"th")+'</tr></thead><tbody>'+linhas.map(l=>"<tr>"+cells(l,"td")+"</tr>").join("")+'</tbody>'+(linhas.length>1?'<tfoot><tr>'+cells(["","TOTAIS",...campos.map(soma)],"th")+'</tr></tfoot>':"")+'</table></div><p>— Campo não retornado pela Secullum.</p>';
    }
    async function abrirFolhaIndividual(){
      const panel=document.createElement("section");panel.className="rh-workspace";
      root.querySelector(".rh-workspace")?.replaceWith(panel);
      panel.style.display="block";
      const host=document.createElement("div");panel.append(host);const sh=host.attachShadow({mode:"open"});
      sh.innerHTML=`<style>
      :host{display:block;color:#f3f7ff;font:15px 'Segoe UI',Arial,sans-serif}*{box-sizing:border-box}.fp{background:radial-gradient(ellipse at top,#092952,#031326 70%);padding:18px;border-radius:14px;min-height:70vh}header{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:2px solid #20578c;padding:10px 0 18px}h1{font-size:32px;margin:0}h2{font-size:20px;background:#12365c;padding:12px;border-radius:10px;margin:0 0 10px}p{margin:6px 0}.profile{background:#12365d;border-radius:18px;padding:12px 22px}.cards{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin:16px 0}.metric{border:1px solid #315a83;border-radius:13px;background:linear-gradient(120deg,#123b65,#09213e);padding:15px 12px;min-height:92px;display:flex;align-items:center;gap:10px}.metric i{font-size:27px;color:#77c8ff;font-style:normal}.metric strong{display:block;font-size:25px;margin-top:6px;overflow-wrap:anywhere}.metric:last-child strong{font-size:13px}.content{display:grid;grid-template-columns:minmax(0,2.15fr) minmax(260px,1fr);gap:14px}.panel{min-width:0;border:1px solid #24517c;border-radius:15px;padding:13px;background:#041a32aa}.tabs,.filters,.actions{display:flex;gap:8px;flex-wrap:wrap}.tabs{border-bottom:1px solid #244768;padding-bottom:13px}.tabs button,.actions button{flex:1}.filters{align-items:end;padding:14px 0 20px}.filters label{flex:1;min-width:110px;display:grid;gap:7px}button,input,select{font:inherit;color:inherit;border:1px solid #28629c;border-radius:9px;padding:10px;background:#102b48;color-scheme:dark}button{cursor:pointer;font-weight:600}button.active,.blue{background:linear-gradient(120deg,#0098ff,#0046b8)}button:disabled{opacity:.5}.excel{background:linear-gradient(#008b45,#005522)}.tablewrap{overflow:auto;border:1px solid #28527a;border-radius:12px}table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:13px}th{background:linear-gradient(#1251a3,#062e6d);padding:13px 8px;text-align:left}td{padding:10px 8px;border:1px solid #244365}tr.warn{background:#4b401e}tr.absent{background:#50232a}tr.progress{background:#153d65}tr.regular{background:#153d2b}.absent .pill{background:#9e1b2c}.progress .pill{background:#205b96}.regular .pill{background:#17633c}.pill{border-radius:20px;padding:4px 10px;background:#087b23;display:inline-block}.warn .pill{background:#806018}.neutral .pill{background:#3a4b63}.line{display:flex;justify-content:space-between;gap:8px;padding:12px;border-bottom:1px solid #244768}.green{color:#53ed63}.red{color:#ff777e}.yellow{color:#ffdb54}.gauge{position:relative;text-align:center;max-width:300px;margin:15px auto}.gauge svg{width:100%}.gauge strong{position:absolute;top:42%;left:0;width:100%;font-size:36px}.gauge small{position:absolute;top:72%;left:0;width:100%}.notice{border:1px solid #19a9ff;border-radius:10px;padding:14px;margin:18px 0;background:#082b50}.actions b{display:block;font-size:24px} @media(max-width:1200px){.cards{grid-template-columns:repeat(3,1fr)}.content{grid-template-columns:1fr}}@media(max-width:650px){.cards{grid-template-columns:repeat(2,1fr)}h1{font-size:23px}.fp{padding:8px}.profile{padding:8px}} </style>
      <div class="fp"><header><div><h1>◷ Folha de Ponto</h1><p>Acompanhe suas marcações, status e saldo de horas.</p></div><div class="profile" id="nome">Colaborador</div></header><div class="cards" id="cards"></div><div class="content"><section class="panel"><div class="tabs"><button class="active" data-tab="0">▦ Minhas Marcações</button><button data-tab="1">▥ Extrato do Período</button><button data-tab="2">◷ Extrato de Horas</button></div><div class="filters"><label>Período<input type="date" id="inicio"></label><label>Até<input type="date" id="fim"></label><label>Status<select id="status"><option>Todos</option><option>Marcações completas</option><option>Pendência</option><option>Sem marcações</option><option>Ausência</option><option>Em andamento</option><option>Justificado</option></select></label><button class="blue" id="consultar">⌕ Consultar</button></div><p role="status" id="msg"></p><div id="view"></div></section><section class="panel"><h2>▥ Resumo do Período</h2><div id="summary"></div><div class="gauge"><svg viewBox="0 0 300 180"><path d="M25 145 A125 125 0 0 1 275 145" fill="none" stroke="#263c54" stroke-width="20" stroke-linecap="round"/><path id="arc" d="M25 145 A125 125 0 0 1 275 145" fill="none" stroke="#37e74b" stroke-width="20" stroke-linecap="round" stroke-dasharray="330 400" visibility="hidden"/></svg><strong id="balance">—</strong><small>Saldo de Horas</small></div><div class="notice" id="notice">Consulte o período.</div><div class="actions"><button class="blue" id="pdf"><b>▤</b>Relatório PDF</button><button class="excel" id="csv"><b>▧</b>Exportar CSV (Excel)</button><button id="print"><b>▣</b>Imprimir</button></div></section></div></div>`;
      const $=id=>sh.getElementById(id),today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});$("inicio").value=today.slice(0,7)+"-01";$("fim").value=today;
      let folha=null,mode=0,periodo="",rows=[];const keys=Array.from({length:5},(_,i)=>["Entrada"+(i+1),"Saida"+(i+1)]).flat();
      const has=v=>/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(String(v??"").trim());
      const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
      const col=v=>norm(v).replace(/[^a-z0-9]/g,""); const total=names=>folha?.totais?.find(t=>names.map(col).includes(col(t.nome)))?.valor??"—";
      const summary=()=> (folha?.totais||[]).filter(t=>t.valor!=null&&t.valor!=="").map(t=>'<div class="line"><span>'+escape(t.nome)+'</span><b>'+escape(t.valor)+'</b></div>').join("")||"<p>Totais não disponíveis.</p>";
      const filtered=()=>rows.filter(r=>$("status").value==="Todos"||r.status===$("status").value);
      const daily=(day,names)=>folha?.calculosDiarios?.find(l=>l.data===String(day).slice(0,10))?.valores?.find(t=>names.map(col).includes(col(t.nome)))?.valor??"—";
      const extrato=()=>{const ls=folha.calculosDiarios||[];const cs=(folha.totais||[]).map(t=>t.nome).filter(n=>col(n)!=="data");return ls.length?'<div class="tablewrap"><table><thead><tr>'+["Data",...cs].map(n=>'<th>'+escape(n)+'</th>').join("")+'</tr></thead><tbody>'+ls.map(l=>'<tr><td>'+escape(date(l.data))+'</td>'+cs.map(n=>'<td>'+escape(daily(l.data,[n]))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>':'<p>Extrato diário não retornado pela Secullum.</p>';};
      function show(){if(!folha)return;if(mode!==0){$("view").innerHTML=mode===1?extratoPeriodoHTML([folha])+summary():extrato();return;}const extra=keys.slice(4).filter(k=>rows.some(r=>r.b[k]));const cols=[...keys.slice(0,4),...extra];$("view").innerHTML='<div class="tablewrap"><table><thead><tr>'+["Data",...cols.map((k,i)=>i<4?["Entrada","Saída Almoço","Retorno Almoço","Saída"][i]:k),"Jornada prevista","Horas normais","Faltas","Saldo banco","Status"].map(k=>'<th>'+escape(k)+'</th>').join("")+'</tr></thead><tbody>'+filtered().map(r=>'<tr class="'+(r.status==="Pendência"?"warn":r.status==="Ausência"?"absent":r.status==="Em andamento"?"progress":r.status==="Marcações completas"?"regular":"neutral")+'"><td>'+escape(date(r.b.Data))+'</td>'+cols.map(k=>'<td>'+escape(r.b[k]||"—")+'</td>').join("")+[["Carga"],["Normais"],["Faltas"],["BSaldo"]].map(n=>'<td>'+escape(daily(r.b.Data,n))+'</td>').join("")+'<td><span class="pill">'+escape(r.status)+'</span></td></tr>').join("")+'</tbody></table></div>';if(!filtered().length)$("view").innerHTML+="<p>Nenhum registro encontrado.</p>";}
      function render(){rows=(folha.batidas||[]).map(b=>{const n=keys.filter(k=>has(b[k])).length;const incompleto=Array.from({length:5},(_,i)=>has(b["Entrada"+(i+1)])!==has(b["Saida"+(i+1)])).some(Boolean);const dia=String(b.Data).slice(0,10),agora=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});const falta=String(daily(dia,["Faltas"])),ausente=/^\d+:[0-5]\d$/.test(falta)&&falta.split(":").some(v=>Number(v)>0);const just=keys.some(k=>String(b[k]??"").trim()&&!has(b[k]));return {b,n,incompleto,status:just?"Justificado":dia===agora&&n?"Em andamento":n===0&&ausente&&dia<agora?"Ausência":n===0?"Sem marcações":incompleto?"Pendência":"Marcações completas"};});$("nome").textContent=folha.nome;$("summary").innerHTML=summary();const pos=total(["BCred","horas positivas","saldo positivo"]),neg=total(["BDeb","horas negativas","saldo negativo"]),bal=total(["BSaldo","saldo banco de horas","saldo de horas"]);$("cards").innerHTML=[["▦","Dias com marcações",rows.filter(r=>r.n).length,""],["✓","Marcações completas",rows.filter(r=>r.status==="Marcações completas").length,"green"],["!","Ausências e pendências",rows.filter(r=>r.status==="Pendência"||r.status==="Ausência").length,"yellow"],["◷","Horas Positivas",pos,"green"],["◷","Horas Negativas",neg,"red"],["▦","Período Consultado",periodo,""]].map(m=>'<div class="metric"><i>'+m[0]+'</i><div>'+m[1]+'<strong class="'+m[3]+'">'+escape(m[2])+'</strong></div></div>').join("");$("balance").textContent=bal;$("balance").className=String(bal).startsWith("-")?"red":"green";$("arc").setAttribute("visibility",bal==="—"?"hidden":"visible");$("arc").setAttribute("stroke",String(bal).startsWith("-")?"#ff5264":"#37e74b");$("notice").textContent="Status indica pares de marcações, não aprovação da jornada. Créditos, débitos e saldo usam BCred, BDeb e BSaldo oficiais; traço indica coluna não retornada.";show();}
      $("consultar").onclick=async()=>{const inicio=$("inicio").value,fim=$("fim").value;if(!inicio||!fim||fim<inicio){$("msg").textContent="Confira o período.";return;}$("consultar").disabled=true;$("msg").textContent="Consultando…";folha=null;rows=[];for(const id of ["cards","view","summary"])$(id).replaceChildren();$("balance").textContent="—";$("arc").setAttribute("visibility","hidden");try{folha=await api("/ponto/folha?"+new URLSearchParams({inicio,fim}));periodo=date(inicio)+" a "+date(fim);render();$("msg").textContent=referenciaFolha(folha);}catch(e){$("msg").textContent=e.message;}finally{$("consultar").disabled=false;}};
      sh.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{mode=Number(b.dataset.tab);sh.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));show();});$("status").onchange=show;
      $("csv").onclick=()=>{if(!folha)return;const cell=v=>'"'+String(v??"").replace(/^[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"';const data=[["Data",...keys,"Status"],...filtered().map(r=>[r.b.Data,...keys.map(k=>r.b[k]),r.status]),[],["Totais oficiais","Valor"],...folha.totais.map(t=>[t.nome,t.valor])];const url=URL.createObjectURL(new Blob(["\\uFEFF"+data.map(r=>r.map(cell).join(";")).join("\\r\\n")],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="folha-de-ponto.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
      const imprimir=()=>{if(!folha)return;const w=window.open("","_blank");if(!w){$("msg").textContent="Permita a abertura da janela de impressão.";return;}w.opener=null;w.document.write('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Folha de ponto</title><style>body{font:12px Arial}td,th{border:1px solid #aaa;padding:5px}table{border-collapse:collapse}@page{size:landscape}</style><h1>Folha de ponto — '+escape(folha.nome)+'</h1><p>'+escape(periodo)+'</p><table><thead><tr>'+["Data",...keys,"Status"].map(k=>'<th>'+escape(k)+'</th>').join("")+'</tr></thead><tbody>'+filtered().map(r=>'<tr>'+[r.b.Data,...keys.map(k=>r.b[k]),r.status].map(v=>'<td>'+escape(v||"—")+'</td>').join("")+'</tr>').join("")+'</tbody></table>'+summary()+'</html>');w.document.close();w.print();};$("pdf").onclick=imprimir;$("print").onclick=imprimir;
      await $("consultar").onclick();
    }
    async function abrirFolha(gestaoVinculos = false, ajusteManual = false){
      if(!painelRh)return abrirFolhaIndividual();
      const panel=document.createElement("section");
      panel.className="rh-workspace";
      panel.innerHTML='<div class="rh-list"><h3>Folha de ponto</h3><p>Carregando…</p></div>';
      root.querySelector(".rh-workspace")?.replaceWith(panel);
      const area=panel.querySelector(".rh-list");
      try{
        const data=painelRh?await api("/ponto/equipe"):null;
        if(!panel.isConnected)return;
        const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
        area.innerHTML='<h3>Folha de ponto</h3><p>Consulta oficial Secullum. Ajustes manuais disponíveis para o RH autorizado.</p>'+
          (painelRh?'<label>Funcionário Secullum <select data-ponto-f>'+options(data.funcionarios.map(f=>[f.id,f.nome]))+'</select></label><label>Cadastro Rodrinox <select data-ponto-u><option value="">Selecione</option>'+options(data.usuarios.map(u=>[u.id,u.nome]))+'</select></label><label><input type="checkbox" data-ponto-l> Liberar folha individual</label><button type="button" class="rh-primary" data-ponto-save>Salvar vínculo</button>':'')+
          '<label>Início <input type="date" data-ponto-inicio value="'+today.slice(0,7)+'-01"></label><label>Fim <input type="date" data-ponto-fim value="'+today+'"></label><button type="button" class="rh-primary" data-ponto-read>Consultar</button><p role="status" data-ponto-msg></p><div data-ponto-result></div>';
        if (gestaoVinculos) {
          panel.classList.add("rh-vinculos");
          area.innerHTML = `
            <header class="rv-heading"><div><h2>Vínculos e liberação individual</h2>
              <p>Associe o cadastro da Secullum à conta usada pelo colaborador no portal.</p></div>
              <span class="rv-state" data-ponto-state></span></header>
            <div class="rv-grid"><section class="rv-card"><h3>Identificação do colaborador</h3>
              <label>Funcionário Secullum<select data-ponto-f>${options(data.funcionarios.map(f=>[f.id,f.nome]))}</select></label>
              <label>Conta Rodrinox<select data-ponto-u><option value="">Selecione a conta</option>${options(data.usuarios.map(u=>[u.id,u.nome]))}</select></label>
              <div class="rv-access"><label><input type="checkbox" role="switch" data-ponto-l> Liberar folha individual</label>
                <small>Permite consultar a própria folha em Meu RH.</small></div>
              <footer><span data-ponto-draft aria-live="polite"></span><button type="button" class="rh-primary" data-ponto-save>Salvar vínculo</button></footer>
            </section><section class="rv-card"><h3>Consultar folha de ponto</h3>
              <p data-ponto-person></p><div class="rv-dates">
              <label>Início<input type="date" data-ponto-inicio value="${today.slice(0,7)}-01"></label>
              <label>Fim<input type="date" data-ponto-fim value="${today}"></label></div>
              <button type="button" class="rh-primary" data-ponto-read>Consultar folha</button>
            </section></div><p class="rv-msg" role="status" data-ponto-msg></p><div data-ponto-result></div>`;
        }
        if(ajusteManual){
          panel.classList.add("rh-grade-ajuste");
          area.innerHTML='<h3>Ajustes de ponto</h3><div class="rh-grade-filtros"><label>Colaborador<select data-ponto-f>'+options(data.funcionarios.map(f=>[f.id,f.nome]))+'</select></label><label>De<input type="date" data-ponto-inicio></label><label>Até<input type="date" data-ponto-fim></label><button type="button" class="rh-primary" data-ponto-read>Consultar</button></div><p role="status" data-ponto-msg></p><div data-ponto-result></div>';
        }
        const el=k=>area.querySelector("[data-ponto-"+k+"]");
        const msg=t=>el("msg").textContent=t;
        if(ajusteManual){
          area.onchange=e=>{if(e.target.closest(".rh-grade-filtros")){el("result").replaceChildren();msg("Consulte o período selecionado.");}};
        }else if(painelRh){
          let salvando=false;
          const vinculoAtual=()=>data.vinculos.find(v=>Number(v.secullum_id)===Number(el("f").value));
          const atualizar=()=>{
            const v=vinculoAtual(), usuario=el("u").value;
            const alterado=usuario!==String(v?.usuario_id??"") || el("l").checked!==Boolean(Number(v?.liberado));
            el("save").hidden=!data.acoes.editar;
            el("save").disabled=salvando || !usuario || !alterado;
            el("u").disabled=salvando || !data.acoes.editar;
            el("l").disabled=salvando || !data.acoes.editar || !usuario;
            el("f").disabled=salvando;
            if(gestaoVinculos){
              const estado=!v?"Sem vínculo":Number(v.liberado)?"Folha liberada":"Folha bloqueada";
              el("state").textContent=estado;
              el("state").dataset.liberado=String(Boolean(Number(v?.liberado)));
              el("person").textContent=el("f").selectedOptions[0]?.textContent||"Selecione um colaborador.";
              el("draft").textContent=salvando?"Salvando…":alterado?"Alterações por salvar":"";
            }
          };
          const sync=()=>{const v=vinculoAtual();el("u").value=String(v?.usuario_id??"");el("l").checked=Boolean(Number(v?.liberado));atualizar();};
          el("f").onchange=()=>{sync();msg("");el("result").replaceChildren();};
          el("u").onchange=()=>{if(!el("u").value)el("l").checked=false;atualizar();};
          el("l").onchange=atualizar;
          sync();
          el("save").onclick=async()=>{
            if(el("save").disabled)return;
            const uid=Number(el("u").value),sid=Number(el("f").value),liberado=el("l").checked;
            salvando=true;atualizar();
            try{
              await api("/ponto/vinculo",{usuario_id:uid,secullum_id:sid,liberado});
              data.vinculos=data.vinculos.filter(v=>Number(v.usuario_id)!==uid);
              data.vinculos.push({usuario_id:uid,secullum_id:sid,liberado:liberado?1:0});
              msg("Vínculo salvo.");
            }catch(error){msg(error.message);}
            finally{salvando=false;atualizar();}
          };
        }
        el("read").onclick=async()=>{el("read").disabled=true;el("result").replaceChildren();try{const params=new URLSearchParams({inicio:el("inicio").value,fim:el("fim").value,...(painelRh?{visao:"equipe",funcionario:el("f").value,...(ajusteManual?{consulta:"marcacoes"}:{})}:{})});const folha=await api("/ponto/folha?"+params);if(ajusteManual && (params.get("funcionario")!==el("f").value || params.get("inicio")!==el("inicio").value || params.get("fim")!==el("fim").value))return;const keys=["Data",...Array.from({length:5},(_,i)=>["Entrada"+(i+1),"Saida"+(i+1)]).flat()];el("result").innerHTML='<h4>'+escape(folha.nome)+'</h4><small>'+escape(referenciaFolha(folha))+'</small><div class="rh-table-wrap"><table class="rh-table"><thead><tr>'+keys.map(k=>'<th>'+escape(k)+'</th>').join("")+'</tr></thead><tbody>'+folha.batidas.map(b=>'<tr>'+keys.map(k=>'<td>'+escape(k==="Data"?date(b[k]):b[k]||"—")+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+(ajusteManual?'':'<h4>Totais oficiais</h4><div class="rh-table-wrap"><table class="rh-table">'+folha.totais.filter(t=>t.valor!==""&&t.valor!=null).map(t=>'<tr><th>'+escape(t.nome)+'</th><td>'+escape(t.valor)+'</td></tr>').join("")+'</table></div>');if(painelRh){
 const tools=document.createElement("div");tools.style.cssText="display:flex;gap:10px;flex-wrap:wrap;padding:12px 0";
 const add=(label,fn)=>{const b=document.createElement("button");b.type="button";b.className="rh-primary";b.textContent=label;b.onclick=fn;tools.append(b);};
 if(ajusteManual){
   const titulo=k=>k.replace("Entrada","Entrada ").replace("Saida","Saída ");
   const campo=el("result"), linhas=new Map(folha.batidas.map(b=>[String(b.Data).slice(0,10),b]));
   const grade=campo.querySelector("table");
   grade.tBodies[0].replaceChildren();
   [...grade.tHead.rows[0].cells].forEach((cell,i)=>cell.textContent=i?titulo(keys[i]):"Data");
   let catalogoCelula;
   function abrirCelula(dia,k,valor,manual,destinoArrastado){
     const d=document.createElement("dialog");
     d.className="rh-dialog-grade";
     const horario=/^\d{2}:\d{2}(:\d{2})?$/.test(valor);
     const podeEditar=!valor || manual;
     d.innerHTML='<form><h3>'+escape(titulo(k))+' · '+escape(date(dia))+'</h3><p>'+escape(folha.nome)+'</p><p data-atual></p><label>Ação<select name="acao"></select></label><label data-hour>Horário<input type="time" name="hora"></label><label data-target>Destino<select name="destino"></select></label><label>Motivo<textarea name="motivo" required maxlength="150" rows="3"></textarea></label><p role="status"></p><footer><button type="button" data-close>Cancelar</button><button type="submit" class="rh-primary">Confirmar ajuste</button></footer></form>';
     const form=d.querySelector("form"),a=form.elements.acao,dest=form.elements.destino,h=form.elements.hora;
     d.querySelector("[data-atual]").textContent=valor?(manual?"Marcação manual · ":"Horário protegido · ")+valor:"Marcação em branco";
     if(podeEditar)a.add(new Option(valor?"Alterar horário manual":"Incluir horário","editar"));
     if(manual&&horario)a.add(new Option("Excluir horário manual","excluir"));
     if(horario){
       for(const col of keys.slice(1))if(col!==k&&!String(linhas.get(dia)?.[col]??"").trim())dest.add(new Option(titulo(col)+" · "+date(dia),dia+"/"+col));
       for(const offset of [-1,1]){
         const outro=new Date(Date.parse(dia)+offset*86400000).toISOString().slice(0,10);
         if(!String(linhas.get(outro)?.[k]??"").trim())dest.add(new Option(titulo(k)+" · "+date(outro),outro+"/"+k));
       }
       if(dest.length)a.add(new Option("Remanejar mantendo "+valor,"mover"));
     }
     if(destinoArrastado){
       dest.value=destinoArrastado;
       if(!dest.value)return;
       a.value="mover";
     }
     const grupo=Number(k.slice(-1));
     const confirmar=document.createElement("label");
     const aceite=document.createElement("input");
     aceite.type="checkbox";
     aceite.style.width="auto";
     confirmar.append(aceite,"Aplicar à Entrada "+grupo+" e à Saída "+grupo+". Marcações manuais ou pré-assinaladas desse par podem ser substituídas.");
     form.querySelector("footer").before(confirmar);
     const justificando=()=>a.value.startsWith("just:");
     const existente=Boolean(valor) && !horario;
     if(existente)a.add(new Option("Vincular protocolo à justificativa","vincular"));
     const campoPedido=document.createElement("label"),pedido=document.createElement("select");
     campoPedido.append("Deseja vincular a um protocolo?",pedido);
     form.querySelector("label[data-hour]").before(campoPedido);
     const opcoesPedido=async()=>{
       pedido.replaceChildren(new Option(existente?"Selecione um protocolo":"Sem vínculo",""));
       try{
         const r=await api("/ponto/protocolos?"+new URLSearchParams({funcionario:params.get("funcionario"),dia}));
         for(const item of r.itens)pedido.add(new Option([item.protocolo,item.assunto,item.status].filter(Boolean).join(" · "),item.id));
         if(!r.itens.length){const vazio=new Option("Nenhum protocolo disponível para este colaborador","");vazio.disabled=true;pedido.add(vazio);};
       }catch{form.querySelector("[role=status]").textContent="Não foi possível consultar os protocolos.";}
     };
     const update=()=>{
       const editar=a.value==="editar", justificar=justificando(), excluir=a.value==="excluir";
       campoPedido.hidden=excluir;
       d.querySelector("[data-hour]").hidden=!editar;
       d.querySelector("[data-target]").hidden=a.value!=="mover";
       pedido.required=existente&&!excluir;
       if(!pedido.options.length)opcoesPedido();
       form.elements.motivo.closest("label").hidden=existente;form.elements.motivo.required=!existente;
       h.required=editar;confirmar.hidden=!justificar;aceite.required=justificar;aceite.checked=false;
       form.querySelector("[type=submit]").textContent=excluir?"Confirmar exclusão":existente?"Vincular protocolo":justificar?"Aplicar justificativa":"Confirmar ajuste";
     };
     h.value=manual?valor.slice(0,5):"";a.onchange=update;update();
     area.append(d);d.addEventListener("close",()=>d.remove());d.querySelector("[data-close]").onclick=()=>d.close();
     const chave=crypto.randomUUID();
     form.onsubmit=async e=>{
       e.preventDefault();const mover=a.value==="mover",[diaDestino,destino]=dest.value.split("/");
       const payload={pedido:pedido.value?Number(pedido.value):null,funcionario:Number(params.get("funcionario")),coluna:k,chave,anterior:valor,motivo:form.elements.motivo.value};
       form.querySelector("[type=submit]").disabled=true;
       try{
         if(existente){
           await api("/ponto/vincular-justificativa",{funcionario:payload.funcionario,dia,grupo,codigo:valor,pedido:Number(pedido.value)});
           d.close();await el("read").onclick();msg("Protocolo vinculado à justificativa.");return;
         }
         if(justificando()){
           await api("/ponto/justificativa",{funcionario:payload.funcionario,data:dia,grupo,justificativa:a.value.slice(5),pedido:!campoPedido.hidden && pedido.value?Number(pedido.value):null,motivo:payload.motivo,confirmado:aceite.checked,chave});
           d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");
           return;
         }
         if(a.value==="excluir"){
           const r=await api("/ponto/manual/excluir",{funcionario:payload.funcionario,data:dia,coluna:k,anterior:valor,motivo:payload.motivo,chave,confirmado:true});
           d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");return;
         }
         const r=await api(mover?"/ponto/remanejar":"/ponto/manual",mover?{...payload,dia,diaDestino,destino}:{...payload,data:dia,hora:h.value});
         d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");
       }catch(err){form.querySelector("[role=status]").textContent=err.message+" Feche e consulte a grade antes de repetir.";}
     };
     d.showModal();
     if(!valor){
       const status=form.querySelector("[role=status]");
       status.textContent="Carregando justificativas da Secullum…";
       catalogoCelula??=api("/ponto/justificativas").then(r=>r.justificativas).catch(err=>{catalogoCelula=null;throw err;});
       catalogoCelula.then(lista=>{
         if(!d.open)return;
         const opcoes=document.createElement("optgroup");opcoes.label="Justificativas da Secullum";
         for(const item of lista)opcoes.append(new Option(item.descricao+" · "+item.codigo,"just:"+item.codigo));
         a.append(opcoes);status.textContent=lista.length?"":"Nenhuma justificativa cadastrada na Secullum.";
       }).catch(()=>{if(d.open)status.textContent="Justificativas indisponíveis. Feche e abra a célula para consultar novamente.";});
     }
     if(destinoArrastado)form.elements.motivo.focus();
   }
   function ativarArraste(button,dia,coluna,valor,manual){
     let inicio=null, alvo=null, movendo=false, suprimirClique=false;
     function destinoNoPonteiro(e){
       const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest("td");
       if(!cell || !grade.contains(cell))return null;
       const livre=cell.querySelector("button[data-destino]");
       if(!livre)return null;
       const [dataDestino,colunaDestino]=livre.dataset.destino.split("/");
       return dataDestino===dia || (colunaDestino===coluna && Math.abs(Date.parse(dataDestino)-Date.parse(dia))===86400000)?livre:null;
     }
     function limpar(){
       alvo?.classList.remove("rh-destino-ativo");
       button.classList.remove("rh-arrastando");
       inicio=null;alvo=null;movendo=false;
     }
     button.onpointerdown=e=>{
       // Touch gestures scroll the table/page; tap opens the existing adjustment dialog.
       if(e.pointerType==="touch"){suprimirClique=false;return;}
       if(!e.isPrimary || e.button!==0)return;
       suprimirClique=false;inicio={id:e.pointerId,x:e.clientX,y:e.clientY};
       button.setPointerCapture(e.pointerId);
     };
     button.onpointermove=e=>{
       if(inicio?.id!==e.pointerId)return;
       if(!movendo && Math.hypot(e.clientX-inicio.x,e.clientY-inicio.y)<6)return;
       movendo=true;suprimirClique=true;button.classList.add("rh-arrastando");
       alvo?.classList.remove("rh-destino-ativo");
       alvo=destinoNoPonteiro(e);alvo?.classList.add("rh-destino-ativo");
     };
     button.onpointerup=e=>{
       if(inicio?.id!==e.pointerId)return;
       const destino=movendo && destinoNoPonteiro(e)?.dataset.destino;
       limpar();
       if(destino)abrirCelula(dia,coluna,valor,manual,destino);
     };
     button.onlostpointercapture=button.onpointercancel=limpar;
     button.addEventListener("click",e=>{
       if(suprimirClique && e.detail){e.stopImmediatePropagation();e.preventDefault();}
       suprimirClique=false;
     },true);
   }
   // Use official daily workload and absence calculations; never infer a workday from weekday alone.
   const detalhesDia=await api("/ponto/folha?"+new URLSearchParams({visao:"equipe",funcionario:params.get("funcionario"),inicio:params.get("inicio"),fim:params.get("fim")})).catch(()=>null);
   if(!grade.isConnected)return;
   const agora=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
   const diarios=new Map((detalhesDia?.calculosDiarios||[]).map(d=>[d.data,d.valores]));
   const duracao=v=>{const m=/^(\d+):([0-5]\d)$/.exec(String(v??"").trim());return m?Number(m[1])*60+Number(m[2]):null;};
   const ehHora=v=>/^\d{2}:\d{2}(:\d{2})?$/.test(String(v??"").trim());
   grade.tHead.rows[0].insertCell().textContent="Situação";
   grade.createCaption().textContent=referenciaFolha(detalhesDia||folha);
   for(let n=Date.parse(params.get("inicio"));n<=Date.parse(params.get("fim"));n+=86400000){
     const dia=new Date(n).toISOString().slice(0,10),row=grade.tBodies[0].insertRow();
     row.insertCell().textContent=date(dia);
     const valores=keys.slice(1).map(k=>String(linhas.get(dia)?.[k]??"").trim());
     const temHora=valores.some(ehHora),temJust=valores.some(v=>v&&!ehHora(v));
     const incompleto=Array.from({length:5},(_,i)=>ehHora(valores[i*2])!==ehHora(valores[i*2+1])).some(Boolean);
     const diaCalc=diarios.get(dia)||[];
     const carga=duracao(diaCalc.find(t=>String(t.nome).trim().toLowerCase()==="carga")?.valor);
     const falta=duracao(diaCalc.find(t=>String(t.nome).trim().toLowerCase()==="faltas")?.valor);
     let situacao="Dados pendentes",cor="#a9bacb",fundo="";
     if(dia>agora){situacao="Futuro";}
     else if(temJust){situacao="Justificado";}
     else if(!temHora&&(falta>0||carga>0)){situacao="Ausência";cor="#ffb0b7";fundo="#70232e";}
     else if(dia===agora&&temHora){situacao="Em andamento";cor="#a1d3ff";fundo="#164b83";}
     else if(temHora&&!incompleto){situacao="Regular";cor="#8ce9ac";fundo="#145b38";}
     else if(temHora){situacao="Ajuste pendente";cor="#ffd16b";fundo="#614a16";}
     else if(carga===0&&falta===0){situacao="Sem jornada";}
     row.style.backgroundColor=fundo?fundo+"35":"";
     row.style.color=cor;
     for(const k of keys.slice(1)){
       const cell=row.insertCell(),valor=String(linhas.get(dia)?.[k]??"").trim(),manual=folha.editaveis?.includes(dia+"/"+k);
       if(valor && !/^\d{2}:\d{2}(:\d{2})?$/.test(valor)){
         const vinculo=folha.protocolos?.find(p=>p.dia===dia && Number(p.grupo)===Number(k.slice(-1)) && p.codigo===valor);
         if(vinculo || data.acoes.editar){
           const btn=document.createElement("button");btn.type="button";btn.className="rh-slot";
           btn.textContent=vinculo?valor+" · RH-"+String(vinculo.id).padStart(4,"0"):valor;
           btn.title=vinculo?"Abrir protocolo e visualizar o anexo":"Vincular protocolo à justificativa já lançado";
           btn.onclick=()=>{if(vinculo){trocarVisao("equipe");abrirPedido(vinculo.id);}else abrirCelula(dia,k,valor,false);};
           cell.append(btn);continue;
         }
       }
       const associado=folha.protocolos?.find(p=>p.dia===dia && p.coluna===k && p.codigo===valor);
       if(associado){
         const link=document.createElement("button");link.type="button";link.className="rh-slot";
         link.textContent="RH-"+String(associado.id).padStart(4,"0");
         link.onclick=()=>{trocarVisao("equipe");abrirPedido(associado.id);};cell.append(link);
       }
       if(!data.acoes.editar || (valor&&!/^\d{2}:\d{2}(:\d{2})?$/.test(valor))){cell.append(document.createTextNode(valor||"—"));continue;}
       const button=document.createElement("button");
       button.type="button";button.className=valor?"rh-slot":"rh-slot livre";button.textContent=valor||"+";
       button.title=(valor?(manual?"Editar ou remanejar":"Remanejar horário protegido"):"Incluir horário")+" · "+titulo(k)+" · "+date(dia);
       button.setAttribute("aria-label",button.title+(valor?" · "+valor:""));
       if(valor)ativarArraste(button,dia,k,valor,manual);
       else button.dataset.destino=dia+"/"+k;
       button.onclick=()=>abrirCelula(dia,k,valor,manual);cell.append(button);
     }
     const statusCell=row.insertCell();const statusTag=document.createElement("span");statusTag.textContent=situacao;statusTag.style.cssText="display:inline-block;padding:5px 8px;border-radius:5px;white-space:nowrap;font-weight:600;color:"+cor+";background:"+(fundo||"#24394e");statusCell.append(statusTag);
     if(fundo)for(const btn of row.querySelectorAll(".rh-slot")){btn.style.backgroundColor=fundo;btn.style.color=cor;}
   }
   msg(data.acoes.editar?"Arraste um horário até uma célula livre para remanejar. Clique no horário para ver as opções ou em + para incluir.":"Consulta das marcações do período.");
   return;
 }
 if(data.acoes.editar)add("Incluir / ajustar marcação manual",()=>{
 const dialog=document.createElement("dialog");
 dialog.innerHTML='<form method="dialog"><h3>Ajuste manual de ponto</h3><p>'+escape(folha.nome)+'</p><label>Data <input name="dia" type="date" required min="'+escape(params.get("inicio"))+'" max="'+escape(params.get("fim"))+'"></label><label>Marcação <select name="coluna">'+keys.slice(1).map(k=>'<option>'+escape(k)+'</option>').join("")+'</select></label><label>Horário <input name="hora" type="time" required></label><label>Motivo <textarea name="motivo" maxlength="150" required></textarea></label><p>Marcações originais não podem ser sobrescritas por esta operação.</p><p role="status"></p><button type="button" data-cancel>Cancelar</button><button class="rh-primary" type="submit">Salvar na Secullum</button></form>';
 area.append(dialog);dialog.addEventListener("close",()=>dialog.remove());dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();
 const form=dialog.querySelector("form"), chave=crypto.randomUUID();
 form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('[type="submit"]');b.disabled=true;try{const v=new FormData(form);const result=await api("/ponto/manual",{funcionario:Number(params.get("funcionario")),data:v.get("dia"),coluna:v.get("coluna"),hora:v.get("hora"),motivo:v.get("motivo"),chave});dialog.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");}catch(err){form.querySelector('[role="status"]').textContent=err.message+" Feche e consulte a folha antes de tentar novamente.";}};dialog.showModal();
 });
 const hasTime=v=>/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(String(v??"").trim());
 const incomplete=folha.batidas.map((b,i)=>({b,i})).filter(({b})=>keys.slice(1).filter(k=>hasTime(b[k])).length%2===1);
 const rows=Array.from(el("result").querySelectorAll(".rh-table-wrap:first-of-type tbody tr"));
 const pending=new Set(incomplete.map(x=>x.i));
 rows.forEach((row,i)=>{if(pending.has(i)){row.style.background="rgba(217,151,48,.15)";row.title="Quantidade ímpar de marcações: conferir";}});
 const info=document.createElement("p");info.textContent=incomplete.length+" dia(s) com quantidade ímpar de marcações — revisar";tools.append(info);
 let onlyPending=false;
 add("Mostrar somente pendências",()=>{onlyPending=!onlyPending;rows.forEach((row,i)=>{row.hidden=onlyPending&&!pending.has(i);row.style.display=row.hidden?"none":"";});info.textContent=onlyPending?incomplete.length+" registro(s) para conferência — filtro ativo":incomplete.length+" dia(s) com quantidade ímpar de marcações — revisar";});
 add("Imprimir folha / PDF",()=>{const w=window.open("","_blank");if(!w){msg("Permita a abertura de janelas para imprimir.");return;}w.opener=null;const table=el("result").cloneNode(true);table.querySelectorAll("button,dialog").forEach(n=>n.remove());table.querySelectorAll("tr").forEach(n=>{n.hidden=false;n.style.display="";});w.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Folha de ponto</title><style>body{font:12px Arial;padding:20px}table{border-collapse:collapse;width:100%;margin-bottom:20px}td,th{border:1px solid #ccc;padding:5px;text-align:left}@page{size:landscape;margin:12mm}</style></head><body><h1>Folha de ponto — Rodrinoxpro</h1><p>'+escape(params.get("inicio"))+' a '+escape(params.get("fim"))+'</p>'+table.innerHTML+'</body></html>');w.document.close();w.focus();w.print();});
 add("Exportar CSV",()=>{const cell=v=>'"'+String(v??"").replace(/^[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"';const rows=[[folha.nome],[params.get("inicio"),params.get("fim")],keys,...folha.batidas.map(b=>keys.map(k=>b[k])),[],["Totais oficiais","Valor"],...folha.totais.map(t=>[t.nome,t.valor])];const url=URL.createObjectURL(new Blob(["\uFEFF"+rows.map(row=>row.map(cell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="folha-ponto.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});

 if(data.acoes.editar) add("Extrato do Período — colaborador",()=>{const d=document.createElement("dialog");d.className="rh-ponto-history";d.innerHTML=extratoPeriodoHTML([folha])+'<button type="button">Fechar</button>';area.append(d);d.querySelector("button").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());d.showModal();});
 add("Extrato do Período — equipe",async()=>{try{const result=await api("/ponto/consolidado?"+new URLSearchParams({inicio:params.get("inicio"),fim:params.get("fim")}));if(!area.isConnected)return;const d=document.createElement("dialog");d.className="rh-ponto-history";d.style.maxWidth="95vw";d.innerHTML=extratoPeriodoHTML(result.individuais)+'<button type="button">Fechar</button>';area.append(d);d.querySelector("button").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());d.showModal();}catch(e){msg(e.message);}});



 if(data.acoes.editar) add("Justificar ponto",async()=>{
 let catalogo;try{catalogo=(await api("/ponto/justificativas")).justificativas;}catch(e){msg(e.message);return;}if(!area.isConnected)return;if(!catalogo?.length){msg("Nenhuma justificativa cadastrada na Secullum.");return;}
 const d=document.createElement("dialog");
 d.innerHTML='<form method="dialog"><h3>Justificar ponto</h3><p>'+escape(folha.nome)+'</p><label>Data <input name="dia" type="date" required min="'+escape(params.get("inicio"))+'" max="'+escape(params.get("fim"))+'"></label><label>Grupo <select name="grupo">'+[1,2,3,4,5].map(i=>'<option value="'+i+'">Entrada '+i+' / Saída '+i+'</option>').join("")+'</select></label><label>Código cadastrado na Secullum <select name="codigo" required><option value="">Selecione</option>'+catalogo.map(j=>'<option value="'+escape(j.codigo)+'">'+escape(j.codigo+" — "+j.descricao+([j.ajuste,j.abono2,j.abono3,j.abono4].some(Boolean)?" (abono configurado)":""))+'</option>').join("")+'</select></label><label>Motivo para auditoria <textarea name="motivo" maxlength="150" required></textarea></label><label><input type="checkbox" name="confirmado" required> Confirmo que a justificativa pode substituir marcações manuais ou pré-assinaladas deste grupo.</label><p role="status"></p><button type="button" data-cancel>Cancelar</button><button class="rh-primary" type="submit">Salvar justificativa</button></form>';
 area.append(d);d.addEventListener("close",()=>d.remove());d.querySelector("[data-cancel]").onclick=()=>d.close();
 const form=d.querySelector("form"),chave=crypto.randomUUID();
 form.onsubmit=async e=>{e.preventDefault();form.querySelector('[type="submit"]').disabled=true;try{const v=new FormData(form);await api("/ponto/justificativa",{funcionario:Number(params.get("funcionario")),data:v.get("dia"),grupo:Number(v.get("grupo")),justificativa:v.get("codigo"),motivo:v.get("motivo"),confirmado:v.has("confirmado"),chave});d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");}catch(err){form.querySelector('[role="status"]').textContent=err.message+" Feche e consulte a folha antes de repetir.";}};d.showModal();
 });

 const abrirConsultaPonto=async(titulo,rota,chave,campos)=>{
 try{
 const result=await api(rota);
 if(!area.isConnected)return;
 const dados=result[chave];if(!Array.isArray(dados))throw new Error("Resposta inesperada.");
 const d=document.createElement("dialog");d.className="rh-ponto-history";
 const valor=(obj,k)=>{const key=Object.keys(obj||{}).find(x=>x.toLowerCase()===k.toLowerCase());const v=key?obj[key]:null;return v==null?"—":typeof v==="object"?JSON.stringify(v):String(v);};
 d.innerHTML='<h3>'+escape(titulo)+'</h3><p>Consulta oficial Secullum — somente leitura</p><div class="rh-table-wrap"><table class="rh-table"><thead><tr>'+campos.map(c=>'<th>'+escape(c[1])+'</th>').join("")+'</tr></thead><tbody>'+dados.map(a=>'<tr>'+campos.map(c=>'<td>'+escape(valor(a,c[0]))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+(!dados.length?'<p>Nenhum registro encontrado.</p>':'')+'<button type="button" class="rh-primary">Fechar</button>';
 area.append(d);d.querySelector("button").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());d.showModal();
 }catch(e){msg(e.message);}
 };

 if(data.acoes.criar) add("Cadastrar afastamento",async()=>{
 let catalogo;try{catalogo=(await api("/ponto/justificativas")).justificativas;}catch(e){msg(e.message);return;}
 if(!area.isConnected)return;
 if(!catalogo?.length){msg("Nenhuma justificativa cadastrada.");return;}
 const d=document.createElement("dialog");d.className="rh-ponto-history";
 d.innerHTML='<form method="dialog"><h3>Cadastrar afastamento</h3><p>'+escape(folha.nome)+'</p><label>Início <input type="date" name="inicio" required value="'+escape(params.get("inicio"))+'"></label><label>Fim <input type="date" name="fim" required value="'+escape(params.get("fim"))+'"></label><label>Justificativa <select name="codigo" required><option value="">Selecione</option>'+catalogo.map(j=>'<option value="'+escape(j.codigo)+'">'+escape(j.codigo+" — "+j.descricao)+'</option>').join("")+'</select></label><label>Motivo <textarea name="motivo" maxlength="150" required></textarea></label><label><input type="checkbox" name="confirmado" required> Confirmo o envio do afastamento à Secullum.</label><p role="status"></p><button type="button" data-cancel>Cancelar</button><button type="submit" class="rh-primary">Salvar afastamento</button></form>';
 area.append(d);d.addEventListener("close",()=>d.remove());d.querySelector("[data-cancel]").onclick=()=>d.close();
 const form=d.querySelector("form"),chave=crypto.randomUUID();
 form.onsubmit=async e=>{e.preventDefault();const v=new FormData(form);if(v.get("fim")<v.get("inicio")){form.querySelector('[role="status"]').textContent="O fim deve ser igual ou posterior ao início.";return;}form.querySelector('[type="submit"]').disabled=true;try{await api("/ponto/afastamentos",{funcionario:Number(params.get("funcionario")),inicio:v.get("inicio"),fim:v.get("fim"),justificativa:v.get("codigo"),motivo:v.get("motivo"),confirmado:v.has("confirmado"),chave});d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");}catch(err){form.querySelector('[role="status"]').textContent=err.message+" Confira a consulta antes de repetir.";}};d.showModal();
 });
 add("Afastamentos",()=>abrirConsultaPonto("Afastamentos — "+folha.nome,"/ponto/afastamentos?"+new URLSearchParams({funcionario:params.get("funcionario"),inicio:params.get("inicio"),fim:params.get("fim")}),"afastamentos",[["inicio","Início"],["fim","Fim"],["motivo","Motivo"],["justificativaNome","Justificativa"]]));
 if(data.acoes.excluir) add("Excluir afastamento",async()=>{
   try {
     const {afastamentos}=await api("/ponto/afastamentos?"+params);
     if(!afastamentos.length){msg("Nenhum afastamento encontrado neste período.");return;}
     const d=dialogoPonto("Excluir afastamento — "+folha.nome,'<form><label>Afastamento <select name="item">'+
       afastamentos.map((a,i)=>'<option value="'+i+'">'+escape(a.inicio+" a "+a.fim+" · "+a.justificativaNome+" · "+a.motivo)+'</option>').join("")+
       '</select></label><label>Motivo da exclusão <input name="motivo" required maxlength="150"></label><label><input type="checkbox" required> Confirmo a exclusão deste período na Secullum.</label><button>Excluir afastamento selecionado</button><p role="status"></p></form>');
     const form=d.querySelector("form"),chave=crypto.randomUUID();
     form.onsubmit=async event=>{
       event.preventDefault();form.querySelector("button").disabled=true;
       const a=afastamentos[Number(form.elements.item.value)];
       try {
         const r=await api("/ponto/afastamentos/excluir",{funcionario:Number(params.get("funcionario")),inicio:a.inicio,fim:a.fim,anterior:a,motivo:form.elements.motivo.value,chave,confirmado:true});
         d.close();await el("read").onclick();msg("Salvo no portal. Aguardando sincronização com a Secullum.");
       }catch(error){form.querySelector('[role="status"]').textContent=error.message+" Consulte o histórico antes de repetir.";}
     };
   }catch(error){msg(error.message);}
 });
 add("Horários cadastrados",()=>abrirConsultaPonto("Horários cadastrados","/ponto/horarios","horarios",[["numero","Número"],["descricao","Descrição"],["nome","Nome"]]));
 function tabelaPonto(colunas, linhas) {
   return '<div class="rh-table-wrap"><table class="rh-table"><thead><tr>'+
     colunas.map(c=>'<th>'+escape(c)+'</th>').join('')+'</tr></thead><tbody>'+
     linhas.map(row=>'<tr>'+row.map(v=>'<td>'+escape(String(v??"—"))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 }
 function dialogoPonto(titulo,conteudo) {
   const d=document.createElement("dialog");
   d.className="rh-ponto-history";
   d.innerHTML='<h3>'+escape(titulo)+'</h3>'+conteudo+'<button type="button" data-fechar>Fechar</button>';
   area.append(d);
   d.querySelector("[data-fechar]").onclick=()=>d.close();
   d.addEventListener("close",()=>d.remove());
   d.showModal();
   return d;
 }
 add("Banco de horas e cálculos",()=>{
   const r=folha.relatorio;
   dialogoPonto("Banco de horas e cálculos — "+folha.nome,
     '<p>'+escape(params.get("inicio"))+' a '+escape(params.get("fim"))+' · Colunas fornecidas pela Secullum para este colaborador.</p>'+
     tabelaPonto(r.colunas,[...r.linhas,r.totais]));
 });
 add("Consolidar horas da equipe",async()=>{
   const btn=tools.querySelector("[data-consolidar]");
   if(btn)btn.disabled=true;
   msg("Consultando cálculos da equipe na Secullum…");
   try{
     const r=await api("/ponto/consolidado?"+params);
     if(!area.isConnected)return;
     const nomes=[...new Set(r.individuais.flatMap(i=>i.colunas.filter((c,n)=>i.totais[n]!==""&&i.totais[n]!=null)))];
     const linhas=r.individuais.map(i=>[i.nome,...nomes.map(n=>i.totais[i.colunas.indexOf(n)]??"")]);
     const d=dialogoPonto("Relatório de horas da equipe",'<p>'+escape(params.get("inicio"))+' a '+escape(params.get("fim"))+'</p>'+
       tabelaPonto(["Colaborador",...nomes],linhas)+tabelaPonto(["Coluna oficial","Total de horas"],r.consolidado.map(t=>[t.nome,t.valor])));
     exportarTabela(d,"horas-equipe");
     msg("Consulta consolidada concluída.");
   }catch(error){msg(error.message);}
   finally{if(btn)btn.disabled=false;}
 });
 tools.lastElementChild.dataset.consolidar="";
 function exportarTabela(d,nome){
   const b=document.createElement("button");
   b.type="button";b.textContent="Exportar relatório CSV";d.querySelector("[data-fechar]").before(b);
   b.onclick=()=>{
     const linhas=[...d.querySelectorAll("tr")].map(row=>[...row.cells].map(cell=>{
       const texto=cell.textContent;
       return '"'+(/^\s*[=+@-]|^[\t\r]/.test(texto)?"'":"")+texto.replaceAll('"','""')+'"';
     }).join(";"));
     const url=URL.createObjectURL(new Blob(["\uFEFF",linhas.join("\r\n")],{type:"text/csv;charset=utf-8"}));
     const link=document.createElement("a");link.download=nome+".csv";link.href=url;link.click();
     setTimeout(()=>URL.revokeObjectURL(url),1000);
   };
 }
 add("Jornada individual",async()=>{
   try {
     const j=await api("/ponto/jornada?funcionario="+params.get("funcionario"));
     if(!area.isConnected)return;
     dialogoPonto("Jornada — "+folha.nome,'<p>'+escape(j.nome||"Horário sem identificação no cadastro consultado.")+'</p>'+
       tabelaPonto(["Dia da escala","Períodos de trabalho"],j.dias.map(d=>[d.dia,d.intervalos])));
   } catch(error){msg(error.message);}
 });
 add("Escalas e vigências",async()=>{
   try{
     const sid=params.get("funcionario");
     const [{escalas},{horarios}]=await Promise.all([api("/ponto/escalas?funcionario="+sid),api("/ponto/horarios")]);
     const d=dialogoPonto("Escala interna — "+folha.nome,'<p>Cada escala vale até a próxima vigência. O planejamento fica no portal. A jornada oficial segue o cadastro da Secullum.</p>'+
       tabelaPonto(["Vigente a partir de","Horário","Motivo","Responsável"],escalas.map(e=>[e.inicio,e.descricao,e.motivo,e.responsavel])));
     if(!data.acoes.editar)return;
     const form=document.createElement("form");
     form.innerHTML='<label>Início da vigência <input type="date" name="inicio" required></label><label>Horário <select name="horario" required>'+
       horarios.filter(h=>h.Numero!=null).map(h=>'<option value="'+escape(String(h.Numero))+'">'+escape(h.Descricao||String(h.Numero))+'</option>').join("")+
       '</select></label><label>Motivo <input name="motivo" required maxlength="150"></label><label><input type="checkbox" required> Confirmo a programação interna</label><button>Registrar vigência</button><p role="status"></p>';
     d.querySelector("[data-fechar]").before(form);
     form.onsubmit=async event=>{
       event.preventDefault();const btn=form.querySelector("button");btn.disabled=true;
       try{await api("/ponto/escalas",{funcionario:sid,inicio:form.elements.inicio.value,horario:form.elements.horario.value,motivo:form.elements.motivo.value,confirmado:true});d.close();msg("Vigência registrada no portal.");}
       catch(error){form.querySelector('[role="status"]').textContent=error.message;btn.disabled=false;}
     };
   }catch(error){msg(error.message);}
 });
 add("Fechamento mensal",()=>{
   const d=dialogoPonto("Fechamento mensal interno",
     '<p>Conferência do portal por colaborador. Os totais ficam registrados na data do fechamento. A Secullum mantém sua própria competência.</p>'+
     '<label>Competência <input type="month" required></label><button data-consultar>Consultar competência</button><section></section><p role="status"></p>');
   const mes=d.querySelector("input"),section=d.querySelector("section"),status=d.querySelector('[role="status"]'),consultar=d.querySelector("[data-consultar]");
   mes.value=params.get("fim").slice(0,7);
   async function carregar(){
     section.replaceChildren();status.textContent="Consultando…";consultar.disabled=true;mes.disabled=true;
     try{
       const periodo=mes.value, result=await api("/ponto/competencia?mes="+encodeURIComponent(periodo));
       const atual=result.registros.find(r=>String(r.secullum_id)===params.get("funcionario"));
       const fechado=Boolean(Number(atual?.fechado));
       section.innerHTML='<h4>'+escape(folha.nome)+'</h4><p>'+ (fechado?"Fechada":"Aberta")+'</p><h4>Competências por colaborador</h4>'+
         tabelaPonto(["Nome","Situação","Responsável","Atualização"],result.registros.map(r=>[r.nome,Number(r.fechado)?"Fechada":"Aberta",r.responsavel,new Date(r.atualizado_em).toLocaleString("pt-BR")]))+
         '<h4>Horas consolidadas dos fechamentos internos</h4>'+tabelaPonto(["Coluna oficial","Total"],result.consolidado.map(t=>[t.nome,t.valor]));
       if(atual?.resumo) section.insertAdjacentHTML("beforeend",tabelaPonto(atual.resumo.colunas,[atual.resumo.totais]));
       if(data.acoes.editar && (!fechado || data.reabrir)){
         const form=document.createElement("form");
         form.innerHTML='<label>Motivo <input name="motivo" required maxlength="150"></label><label><input type="checkbox" required> Confirmo a operação para '+escape(folha.nome)+' em '+escape(periodo)+'</label><button class="rh-primary">'+(fechado?"Reabrir":"Fechar")+' competência interna</button>';
         section.append(form);
         form.onsubmit=async event=>{
           event.preventDefault();form.querySelector("button").disabled=true;mes.disabled=true;consultar.disabled=true;
           try{await api("/ponto/competencia",{mes:periodo,funcionario:Number(params.get("funcionario")),versao:Number(atual?.versao||0),fechar:!fechado,motivo:form.elements.motivo.value,confirmado:true});await carregar();}
           catch(error){status.textContent=error.message;}
           finally{mes.disabled=false;consultar.disabled=false;}
         };
       }
       status.textContent=result.registros.length+" registro(s) de fechamento ou reabertura.";
     }catch(error){status.textContent=error.message;}
     finally{consultar.disabled=false;mes.disabled=false;}
   }
   exportarTabela(d,"fechamento-interno");mes.onchange=carregar;consultar.onclick=carregar;carregar();
 });

 add("Auditoria do ponto", async () => {
   try {
     const { registros } = await api("/ponto/auditoria?" + params);
     if (!area.isConnected) return;
     const d = document.createElement("dialog");
     d.className = "rh-ponto-history";
     const cols = [["criado_em","Data da operação"],["tipo","Operação"],["campo","Campo ou período"],["anterior","Anterior"],["posterior","Posterior"],["motivo","Motivo"],["responsavel","Responsável"],["estado","Sincronização"]];
     d.innerHTML = '<h3>Auditoria do ponto — '+escape(folha.nome)+'</h3><p>Operações registradas entre '+escape(params.get("inicio"))+' e '+escape(params.get("fim"))+'.</p><label>Pesquisar no histórico <input type="search"></label><div class="rh-table-wrap"><table class="rh-table"><thead><tr>'+cols.map(c=>'<th>'+escape(c[1])+'</th>').join("")+'</tr></thead><tbody></tbody></table></div><p role="status"></p><button type="button" data-export>Exportar CSV</button> <button type="button" data-close>Fechar</button>';
     const alvo = d.querySelector("tbody"), busca = d.querySelector("input");
     let linhas;
     function atualizar() {
       const termo = busca.value.trim().toLocaleLowerCase("pt-BR");
       linhas = registros.map(item => cols.map(([key]) => key === "criado_em" ? new Date(item[key]).toLocaleString("pt-BR") : String(item[key] ?? "—")))
         .filter(row => row.some(value => value.toLocaleLowerCase("pt-BR").includes(termo)));
       alvo.innerHTML = linhas.map(row => "<tr>"+row.map(value=>"<td>"+escape(value)+"</td>").join("")+"</tr>").join("");
       d.querySelector('[role="status"]').textContent = linhas.length+" registro(s).";
     }
     busca.oninput = atualizar;
     d.querySelector("[data-export]").onclick = () => {
       const cells = [["Colaborador", ...cols.map(c=>c[1])], ...linhas.map(row=>[folha.nome,...row])];
       const csv = cells.map(row=>row.map(value=>'"'+String(value).replace(/^(?=\s*[=+@-]|[\t\r])/,"'").replaceAll('"','""')+'"').join(";")).join("\r\n");
       const url = URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
       const link = document.createElement("a"); link.href=url; link.download="auditoria-ponto.csv"; link.click();
       setTimeout(()=>URL.revokeObjectURL(url),1000);
     };
     d.querySelector("[data-close]").onclick=()=>d.close();
     d.addEventListener("close",()=>d.remove());
     area.append(d); atualizar(); d.showModal();
   } catch (error) { msg(error.message); }
 });
 el("result").prepend(tools);
 }msg("Consulta concluída.");}catch(e){msg(e.message);}finally{el("read").disabled=false;}};
      if(!painelRh) el("read").click();
      }catch(e){area.textContent=e.message;}
    }
    function mostrarTopoRh() {
      root.closest("#details")?.scrollTo({ top: 0, left: 0, behavior: "instant" });
      root.closest("main")?.scrollTo({ top: 0, left: 0, behavior: "instant" });
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }

    function abrirMinhaRefeicao() {
      // Preserve the authenticated portal shell (including the Android drawer).
      // The content-sized iframe lets the portal main own the only vertical scroll.
      view = "refeicao";
      listaEmCurso++;
      detalhesEmCurso++;
      selected = null;
      refeicaoObserver?.disconnect();
      root.classList.add("rh-meal-layout");

      const frame = document.createElement("iframe");
      frame.className = "rh-meal-frame";
      frame.title = "Minha Refeição";
      frame.src = "/colaborador/alimentacao-minha.html?v=refeicao-scroll-20261219";
      // The Android WebView can render an iframe before load/ResizeObserver runs.
      // Keep a visible, scrollable viewport instead of the previous 0px height.
      frame.style.height = "max(680px, 82dvh)";
      frame.addEventListener("load", () => {
        refeicaoObserver?.disconnect();
        if (!frame.isConnected) return;
        let app;
        try { app = frame.contentDocument?.querySelector(".app"); } catch { app = null; }
        // Login/temporary error documents can be shown at the fallback height too.
        if (!app) return;
        const resize = () => {
          if (!frame.isConnected || view !== "refeicao") { refeicaoObserver?.disconnect(); return; }
          // Avoid shrinking to zero when WebView momentarily reports empty bounds.
          const h = Math.ceil(Math.max(app.getBoundingClientRect().height, app.scrollHeight || 0));
          if (Number.isFinite(h) && h > 0) frame.style.height = Math.max(680, h + 8) + "px";
        };
        if (typeof ResizeObserver === "function") {
          const observer = new ResizeObserver(resize);
          refeicaoObserver = observer;
          observer.observe(app);
          frame.contentWindow?.addEventListener("pagehide", () => observer.disconnect(), { once: true });
        }
        resize();
        requestAnimationFrame(() => { if (frame.isConnected) resize(); });
        // Do not autofocus the inner title: mobile WebView outlines and scrolls it.
      });
      root.replaceChildren(frame);
      mostrarTopoRh();
    }

    function trocarVisao(next, pendentes = false) {
      const voltandoDaRefeicao = view === "refeicao";
      refeicaoObserver?.disconnect();
      refeicaoObserver = null;
      root.classList.remove("rh-meal-layout");
      view = next;
      somentePendentes = pendentes;
      filter = {};
      pagina = 1;
      detalhesEmCurso++;
      selected = null;
      head();
      montarFiltros();
      carregarLista();
      if (voltandoDaRefeicao) {
        mostrarTopoRh();
        root.querySelector('[data-rh-do="refeicao"]')?.focus({ preventScroll: true });
      }
    }

    root.addEventListener("click", event => {
      const target = event.target.closest("button, .rh-file");
      if (!target) return;
      const { rhView, rhDo, rhSubject, rhId, rhAction, rhStatus, rhPage } = target.dataset;
      if (rhView && rhView !== view) trocarVisao(rhView);
      if (rhDo === "holeritesImportar") { importarHoleritesPainel(); return; }
            if (rhDo === "folha") {
        if (painelRh) window.renderRh(root.parentElement, true, "folha");
        else {
          target.disabled = true;
          api("/ponto/status").then(status => {
            if (!ativo()) return;
            if (status.liberado) { mensagemNaTela(""); abrirFolha(); }
            else mensagemNaTela("Sua folha de ponto ainda não foi liberada neste ambiente. Solicite a conferência do vínculo ao RH.");
          }).catch(error => { if (ativo()) mensagemNaTela("Não foi possível verificar a liberação: " + error.message); })
          .finally(() => { target.disabled = false; });
        }
      }
      if(rhDo==="receberRefeicoes"){abrirRecebimentos();return;}
      if (rhDo === "refeicao") {
        abrirMinhaRefeicao();
        return;
      }
      if (rhDo === "nova") novoPedido(rhSubject);
      if (rhDo === "cadastro") abrirCadastro();
      if (rhDo === "excluir") excluirPedido();
      if (rhDo === "pendentes") {
        trocarVisao("equipe", !somentePendentes);
        root.querySelector(".rh-bell")?.focus();
      }
      if (rhDo === "solicitar" || rhDo === "publicar") documentoEquipe(rhDo === "solicitar");
      if (rhId) abrirPedido(Number(rhId));
      if (rhAction) atualizarPedido(rhAction, target);
      if (target.hasAttribute("data-rh-close")) {
        const id = selected?.id;
        limparSelecao();
        root.querySelector(`[data-rh-id="${Number(id)}"]`)?.focus();
      }
      if (rhStatus) {
        const form = root.querySelector(".rh-filters");
        form.elements.status.value = form.elements.status.value === rhStatus ? "" : rhStatus;
        form.requestSubmit();
      }
      if (rhPage) { pagina += Number(rhPage); limparSelecao(); carregarLista(); }
      if (target.matches(".rh-file")) setTimeout(verificarAvisos, 2000);
    });
    root.addEventListener("submit", event => {
      if (!event.target.matches(".rh-filters")) return;
      event.preventDefault();
      filter = Object.fromEntries(new FormData(event.target));
      pagina = 1;
      limparSelecao();
      carregarLista();
    });
    root.addEventListener("change", event => {
      if (event.target.matches(".rh-filters select")) event.target.form.requestSubmit();
    });

    atualizarPainelAberto = anteriores => {
      if (!ativo()) return;
      const sino = root.querySelector(".rh-bell strong");
      if (sino) sino.textContent = contagem(counts.pendentes);
      if(counts.folhas !== anteriores.folhas){atualizarSinoFolhas();if(view==="folhasAssinar")carregarLista();}
      if(counts.seguranca !== anteriores.seguranca){
        atualizarPendenciasSst();
        if(view === "seguranca") carregarLista();
      }
      const minhasAtualizadas = counts.minhas_revisao !== anteriores.minhas_revisao || counts.minhas > anteriores.minhas;
      const houveExclusaoNaEquipe = counts.equipe_exclusoes !== anteriores.equipe_exclusoes;
      if (view === "equipe" && (houveExclusaoNaEquipe || counts.pendentes !== anteriores.pendentes || counts.equipe > anteriores.equipe) ||
          view === "minhas" && minhasAtualizadas ||
          view === "documentos" && counts.documentos > anteriores.documentos) {
        carregarLista();
      }
      if ((view === "minhas" && minhasAtualizadas || view === "equipe" && houveExclusaoNaEquipe) &&
          selected && !root.querySelector("dialog[open]")) {
        abrirPedido(selected.id, false);
      }
    };
    if (painelRh && atalho === "folha") {
      const frame=document.createElement("iframe");
      frame.title="Painel do RH · Gestão de Ponto e Jornada";
      frame.src="/colaborador/rh-gestao.html?v=pendencias-20261214";
      const mobileFrame = window.matchMedia("(max-width: 780px)");
      frame.style.cssText="width:100%;height:0;border:0;border-radius:10px;display:block";
      frame.setAttribute("scrolling","auto");
      root.replaceChildren(frame);
      let frameObserver;
      frame.addEventListener("load",()=>{
        frameObserver?.disconnect();
        const doc=frame.contentDocument;
        if(!doc?.body)return;
        const resize=()=>{if(!frame.isConnected){frameObserver?.disconnect();return;}if(mobileFrame.matches){const top=Math.max(0,frame.getBoundingClientRect().top);const viewport=window.visualViewport?.height||window.innerHeight;frame.style.height=Math.max(240,Math.floor(viewport-top))+"px";doc.documentElement.style.overflowY="auto";doc.body.style.touchAction="pan-y";}else{doc.documentElement.style.overflowY="";doc.body.style.touchAction="";frame.style.height=Math.ceil(doc.body.getBoundingClientRect().height)+"px";}};
        frameObserver=new ResizeObserver(resize);
        frameObserver.observe(doc.body);
        frameObserver.observe(root);
        resize();
      });
      atualizarPainelAberto=null;
      const navigate=async event=>{
        if(!root.isConnected){window.removeEventListener("message",navigate);return;}
        if(event.origin!==location.origin || event.source!==frame.contentWindow || event.data?.tipo!=="rh-navegar")return;
        const {acao,id,inicio,fim}=event.data;
        const permitidas=["Solicitações","Equipe","Folha de ponto","Incluir / ajustar marcação manual","Auditoria do ponto","Banco de horas e cálculos","Jornada individual","Escalas e vigências","Fechamento mensal","Afastamentos","Cadastrar afastamento"];
        if(!permitidas.includes(acao))return;
        window.removeEventListener("message",navigate);
        frameObserver?.disconnect();
        head();
        if(acao==="Solicitações"){montarFiltros();carregarLista();return;}
        await abrirFolha(acao === "Equipe", acao === "Incluir / ajustar marcação manual");
        const seletor=root.querySelector("[data-ponto-f]");
        if(!seletor)return;
        if(id && [...seletor.options].some(o=>o.value===String(id)))seletor.value=String(id);
        seletor.dispatchEvent(new Event("change"));
        if(acao==="Equipe")return;
        root.querySelector("[data-ponto-inicio]").value=inicio;
        root.querySelector("[data-ponto-fim]").value=fim;
        await root.querySelector("[data-ponto-read]").onclick();
        if(acao!=="Folha de ponto" && acao!=="Incluir / ajustar marcação manual") [...root.querySelectorAll("[data-ponto-result] button")].find(b=>b.textContent===acao)?.click();
      };
      window.addEventListener("message",navigate);
      frame.addEventListener("load",()=>frame.contentWindow?.postMessage({tipo:"rh-pronto"},location.origin));
      return;
    }
    if (!painelRh && atalho === "refeicao") {
      abrirMinhaRefeicao();
      verificarAvisos();
      return;
    }
    head();
    montarFiltros();
    carregarLista();
    verificarAvisos();
    if (atalho === "nova") novoPedido();
  };

  // Global RH badge: reuse the dashboard's shared server cache.
  let rhBadgeCount=null, rhBadgeBusy=false, rhAusencias=0,rhAjustes=0;
  function renderRhBadge(){
    for(const btn of document.querySelectorAll('.rh-ponto-destaque')){
      const status=btn.querySelector('[data-rh-ponto-status]'),indicator=btn.querySelector('[data-rh-ponto-indicador]');
      if(!status||!indicator)continue;
      const n=rhBadgeCount;
      const label=n===null?'Consultando pendências…':n===0?'Nenhuma ocorrência pendente':rhAusencias+' ausência(s) · '+rhAjustes+' ajuste(s)';
      if(status.textContent!==label){status.textContent=label;status.style.color=n===null?'#b4c9dc':n?'#ffd16b':'#75d9a3';indicator.innerHTML=n?icon('sino')+'<b style="background:#d93036;color:white;border-radius:12px;padding:3px 7px">'+contagem(n)+'</b>':n===0?icon('check'):'';indicator.style.color=n?'#ffc547':'#75d9a3';indicator.querySelector('svg')?.setAttribute('style','width:18px;height:18px');}
    }
    const nav=document.querySelector('.side button[data-tab="rh.gerenciar"]');
    if(!nav)return;
    let badge=nav.querySelector("[data-rh-pendencias]");
    if(!rhBadgeCount){badge?.remove();return;}
    if(!badge){
      badge=document.createElement("span");badge.dataset.rhPendencias="1";
      badge.style.cssText="display:inline-flex;align-items:center;gap:4px;margin-left:auto;padding-left:6px;color:#ffc547;white-space:nowrap";
      badge.innerHTML=icon("sino")+'<b style="background:#d93036;color:white;border-radius:12px;padding:2px 6px;font-size:11px"></b>';
      badge.querySelector("svg").style.cssText="width:15px;height:15px;flex:none";
      badge.setAttribute("aria-live","polite");nav.append(badge);
    }
    badge.querySelector("b").textContent=String(rhBadgeCount);
    badge.title=rhBadgeCount+" ocorrências aguardando tratativa, inclusive meses anteriores";
    badge.setAttribute("aria-label",badge.title);
  }
  async function consultarRhBadge(){
    const nav=document.querySelector('.side button[data-tab="rh.gerenciar"]');
    if(rhBadgeBusy||document.hidden||!nav||!nav.getClientRects().length)return;
    rhBadgeBusy=true;
    try{
      const fim=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}),inicio=fim.slice(0,7)+"-01";
      await api("/ponto/consolidado?"+new URLSearchParams({inicio,fim,painel:"1"})).catch(()=>null);
      const data=await api("/ponto/pendencias");
      rhAusencias=Number(data.ausencias)||0;rhAjustes=Number(data.ajustes)||0;
      rhBadgeCount=rhAusencias+rhAjustes;
      renderRhBadge();
    }catch(e){if(e.status===401||e.status===403){rhBadgeCount=null;renderRhBadge();}}finally{rhBadgeBusy=false;}
  }
  setInterval(consultarRhBadge,60000);
  setInterval(renderRhBadge,3000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)consultarRhBadge();});
  setTimeout(consultarRhBadge,5000);
})();
