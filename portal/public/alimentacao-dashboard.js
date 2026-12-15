"use strict";
const $=id=>document.getElementById(id), val=id=>$(id).value;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const dateKey=v=>String(v||"").slice(0,10),dateBR=v=>dateKey(v).split("-").reverse().join("/");
const api=new URL("api/alimentacao/gestao",location.href), external=new URL("api/alimentacao-fornecedor",location.href);
const ico=n=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[n]||paths.file)+'</svg>';
const labels={registrado:"Recebido",visualizado:"Visualizado",producao:"Em produção",pronto:"Pronto",transporte:"Aguardando entrega",entregue:"Entregue",cancelado:"Cancelado",revisao:"Documentos pendentes",aguardando_nf:"Documentos pendentes",aguardando_pagamento:"Aguardando pagamento",pago:"Pago",estornado:"Estornado"};
const groups=[["registrado","Recebidos","#0879e2"],["visualizado","Visualizados","#6689bd"],["producao","Em produção","#ff8300"],["pronto","Prontos","#a3a7ac"],["transporte","Aguardando entrega","#7763bf"],["entregue","Entregues","#00a746"],["cancelado","Cancelados","#ed3838"]];
const next={registrado:"visualizado",visualizado:"producao",producao:"pronto",pronto:"transporte",transporte:"entregue"};
const classes={registrado:"receb",visualizado:"analysis",producao:"prod",pronto:"analysis",transporte:"receb",entregue:"done",cancelado:"late",pago:"done",revisao:"wait",estornado:"late"};
const perms=["Ver pedidos e atualizar produção","Ver financeiro, notas e comprovantes","Gerar fechamento"];
let state={restaurantes:[],refeicoes:[],cardapios:[],pedidos:[],mimos:[],fechamentos:[]},stats={status:[],custos:[]},selected="",busy=false,loaded=false,sequence=0,toastTimer,orders=[],supplierList=[],supplierPage=1,supplierMore=false;
const same=(a,b)=>String(a)===String(b), id=v=>/^\d+$/.test(String(v))?String(v):"";
const attr=(action,arg="")=>' data-action="'+esc(action)+'" data-arg="'+esc(arg)+'"';
const btn=(name,action,arg="",cls="",icon="")=>'<button type="button" class="'+esc(cls)+'"'+attr(action,arg)+'>'+(icon?ico(icon):"")+esc(name)+'</button>';
const field=(label,html)=>'<div class="field"><label>'+esc(label)+'</label>'+html+'</div>';
const empty=(text)=>'<p class="muted">'+esc(text)+'</p>';
const opt=(v,label,selectedValue)=>'<option value="'+esc(v)+'"'+(same(v,selectedValue)?" selected":"")+'>'+esc(label)+'</option>';
function options(arr,chosen="",label="nome"){return opt("","Selecione",chosen)+arr.map(r=>opt(r.id,r[label],chosen)).join("");}
function updateSelect(key,arr,label="nome"){const s=$(key),old=s.value;s.innerHTML=options(arr,old,label);}
function icons(root=document){root.querySelectorAll("[data-icon]").forEach(e=>e.innerHTML=ico(e.dataset.icon));root.querySelectorAll("[data-i]").forEach(e=>{if(!e.querySelector("svg"))e.insertAdjacentHTML("afterbegin",ico(e.dataset.i));});}
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),4500);}
let mealPreviewUrl=null;
function clearMealPreview(){if(mealPreviewUrl){URL.revokeObjectURL(mealPreviewUrl);mealPreviewUrl=null;}}
function modal(title,html,wide=false){clearMealPreview();$("modalBack").classList.remove("orders-modal-wide","schedule-editor-wide","daily-operations-wide");$("modalBack").classList.toggle("meal-editor-wide",wide);$("modalTitle").textContent=title;$("modalBody").innerHTML=html;$("modalBack").classList.add("open");icons($("modalBody"));$("modalBody").querySelector("input,select,button")?.focus();}
function closeModal(){clearMealPreview();$("modalBack").classList.remove("open","meal-editor-wide","orders-modal-wide","schedule-editor-wide","daily-operations-wide");$("modalBody").replaceChildren();}
function focusPanel(key){const p=$(key);p.scrollIntoView({behavior:"smooth",block:"nearest"});p.classList.remove("flash");void p.offsetWidth;p.classList.add("flash");}
function pill(s){return '<span class="pill '+(classes[s]||"wait")+'">'+ico(["producao","revisao","aguardando_pagamento","aguardando_nf"].includes(s)?"clock":"check")+esc(labels[s]||s)+'</span>';}
const linked=()=>state.restaurantes.filter(r=>Number(r.ativo));
const activeMeals=()=>state.refeicoes.filter(r=>Number(r.ativo));
const restName=i=>state.restaurantes.find(r=>same(r.id,i))?.nome||"Não vinculado";
const mealBy=i=>state.refeicoes.find(r=>same(r.id,i));
const currentRest=()=>linked().find(r=>same(r.id,selected));
let historyClosings=[];let historyRequest=0;
const closeBy=i=>state.fechamentos.find(r=>same(r.id,i))||historyClosings.find(r=>same(r.id,i));
function imgMeal(m){return Number(m?.tem_foto)?'<img src="'+esc(api.href+"/refeicoes/"+id(m.id)+"/foto")+'" alt="'+esc(m.nome)+'"'+attr("viewMeal",id(m.id))+'>':'<span class="mini-icon" style="width:48px;height:48px;border-radius:8px" title="Sem foto">'+ico("image")+'</span>';}
async function request(path="",body,root=api,query={}){
 const u=new URL(root.href+(path?"/"+path:""));for(const [k,v] of Object.entries(query))u.searchParams.set(k,v);
 const form=body instanceof FormData;
 const res=await fetch(u,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"X-Portal":"1",...(form?{}:{"Content-Type":"application/json"})},body:form?body:JSON.stringify(body)})});
 const d=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(d.erro||"Não foi possível concluir a operação ("+res.status+")."),{status:res.status,code:d.codigo});return d;
}
async function refresh(){
 const run=++sequence,dia=val("opDate");document.querySelector("main").classList.add("loading");
 try{const [d,s]=await Promise.all([request("",undefined,api,{dia}),request("indicadores",undefined,api,{dia})]);if(run!==sequence)return false;state=d;stats=s;orders=[];historyClosings=[];loaded=true;render();loadDailySummary();return true;}
 catch(e){if(run===sequence){toast(e.message);if(!loaded){$("orderRows").innerHTML='<tr><td colspan="6">'+esc(e.message)+'</td></tr>';$("accessContent").textContent="Não foi possível carregar os dados.";}}return false;}
 finally{if(run===sequence)document.querySelector("main").classList.remove("loading");}
}
async function mutate(fn,message,after=closeModal){
 if(busy)return;busy=true;
 try{const result=await fn();const ok=await refresh();if(after)await after(result);toast(message+(ok?"":" · Atualize o painel para conferir."));}
 catch(e){toast(e.message);}finally{busy=false;}
}
let daySelection=new Set(), selectionDate="";
function visibleDayOrders(){return state.pedidos.filter(o=>o.status!=="cancelado").slice(0,30);}
function selectedDayOrders(){return visibleDayOrders().filter(o=>!o.fechamento_id&&daySelection.has(id(o.id)));}
function syncDayBulk(){
 const eligible=visibleDayOrders().filter(o=>!o.fechamento_id), chosen=selectedDayOrders();
 daySelection=new Set(chosen.map(o=>id(o.id)));
 const all=$("selectDayOrders");all.disabled=!eligible.length;all.checked=eligible.length>0&&chosen.length===eligible.length;all.indeterminate=chosen.length>0&&chosen.length<eligible.length;
 $("orderRows").querySelectorAll("[data-day-select]").forEach(c=>{c.checked=daySelection.has(c.dataset.daySelect);});
 $("dayBulkBar").hidden=!chosen.length;
 $("dayBulkCount").textContent=chosen.length+" selecionado(s) · "+money(chosen.reduce((a,o)=>a+Number(o.preco),0));
 $("cancelDayBulk").disabled=!chosen.length||chosen.some(o=>!["registrado","visualizado"].includes(o.status));
}
function clearDayBulk(){daySelection.clear();syncDayBulk();}
function cancelDayBulk(){
 const chosen=selectedDayOrders();if(busy||!chosen.length||chosen.some(o=>!["registrado","visualizado"].includes(o.status)))return;
 if(confirm("Cancelar "+chosen.length+" pedido(s)? O histórico será preservado."))mutate(()=>request("pedidos/lote/cancelar",{ids:chosen.map(o=>id(o.id))}),"Pedidos cancelados.");
}
function excludeDayBulk(){
 const chosen=selectedDayOrders();if(busy||!chosen.length)return;
 modal("Excluir "+chosen.length+" pedido(s)",'<p>Valor selecionado: <b>'+money(chosen.reduce((a,o)=>a+Number(o.preco),0))+'</b>. Os pedidos serão retirados dos painéis e cálculos; a auditoria será preservada. Confirme com o restaurante se o preparo já começou.</p><ul>'+chosen.map(o=>'<li>'+esc(o.colaborador||"Colaborador #"+o.usuario_id)+' · '+esc(o.refeicao)+' · '+money(o.preco)+'</li>').join("")+'</ul><form id="dayExcludeForm">'+field("Motivo obrigatório",'<textarea id="dayExcludeReason" required maxlength="500" rows="3"></textarea>')+'<div class="actions-row"><button type="submit" class="danger">Confirmar exclusão</button>'+btn("Voltar","closeModal")+'</div></form>');
 $("dayExcludeForm").onsubmit=e=>{e.preventDefault();const motivo=val("dayExcludeReason").trim();if(!motivo)return toast("Informe o motivo da exclusão.");mutate(()=>request("pedidos/lote/excluir",{ids:chosen.map(o=>id(o.id)),motivo}),"Pedidos excluídos com sucesso.");};
}
$("selectDayOrders").onchange=e=>{daySelection=new Set(e.target.checked?visibleDayOrders().filter(o=>!o.fechamento_id).map(o=>id(o.id)):[]);syncDayBulk();};
$("orderRows").addEventListener("change",e=>{const c=e.target.closest("[data-day-select]");if(!c)return;c.checked?daySelection.add(c.dataset.daySelect):daySelection.delete(c.dataset.daySelect);syncDayBulk();});
$("orderRows").addEventListener("click",e=>{if(e.target.closest(".order-select-cell"))e.stopPropagation();});
function orderDeleteButton(o){return o.fechamento_id?'<button type="button" class="danger order-delete" disabled title="Pedido vinculado a fechamento financeiro" aria-label="Exclusão bloqueada: pedido vinculado a fechamento financeiro">'+ico("trash")+'</button>':'<button type="button" class="danger order-delete" title="Excluir pedido" aria-label="Excluir pedido #'+esc(o.id)+'"'+attr("excludeOrder",id(o.id))+'>'+ico("trash")+'</button>';}
let weeklyUnmount=null,weeklyOpenEditor=null;
function mountWeekly(){
 weeklyUnmount?.();
 weeklyOpenEditor=null;
 const r=val("weekRest"),host=$("weeklyAdmin");
 if(!r){host.textContent="Selecione um restaurante.";return;}
 weeklyUnmount=window.AlimentacaoSemanal.mount(host,{
  request:(path,body)=>request("catalogo/"+r+(path?"/"+path:""),body),
  photoUrl:m=>api.href+"/refeicoes/"+id(m.id)+"/foto",
  restaurantName:restName(r),
  compact:true,
  manualMenu:document.querySelector("#menu .manual-menu")
 });
 weeklyOpenEditor=weeklyUnmount.openEditor;
}
const WEEK_DAYS=["Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"];
let escalaCurrent=null;
async function openMealSchedule(){
 modal("Escala semanal e pedidos automáticos",'<div id="mealSchedule" class="meal-schedule"><p>Carregando escalas e refeições padrão…</p></div>',true);
 $("modalBack").classList.add("schedule-editor-wide");
 await renderMealSchedule();
}
async function renderMealSchedule(){
 const host=$("mealSchedule");if(!host)return;
 try{
  const data=await request("escalas");
  if(!$("mealSchedule"))return;
  escalaCurrent=data;
  const defaults=new Map(data.padroes.map(x=>[Number(x.semana),String(x.refeicao_id)]));
  const styles='<p class="schedule-note">Marque os dias em que cada colaborador recebe marmita. O prato padrão aparece pré-selecionado, mas pode ser alterado antes das <b>08h00</b>. Quem não confirmar até esse horário terá o pedido padrão efetivado automaticamente. O restaurante fecha pedidos somente a partir das <b>09h00</b>. A regra só é ativada para quem tiver escala salva e a opção automática habilitada.</p>';
  const defaultRows=WEEK_DAYS.map((day,i)=>{
   const meals=(data.opcoesSemana||[]).filter(x=>Number(x.semana)===i);
   return '<div class="schedule-default-day"><strong>'+day+'</strong><select data-week-default="'+i+'" aria-label="Refeição padrão de '+day+'"><option value="">Selecione a refeição padrão</option>'
      +meals.map(m=>'<option value="'+esc(m.refeicao_id)+'"'+(defaults.get(i)===String(m.refeicao_id)?" selected":"")+'>'+esc(m.refeicao)+" · "+esc(m.restaurante)+'</option>').join("")
      +'</select><button type="button" data-save-week="'+i+'">Salvar</button></div>';
  }).join("");
  const people=data.colaboradores.map(p=>{
   const mask=Number(p.dias_mask);
   const days=WEEK_DAYS.map((d,i)=>'<label class="schedule-day"><input type="checkbox" name="dia" value="'+i+'"'+(mask&(1<<i)?" checked":"")+'><span>'+d.slice(0,3)+'</span></label>').join("");
   return '<form class="schedule-person" data-person="'+esc(p.id)+'" data-search="'+esc(p.nome.toLocaleLowerCase("pt-BR"))+'">'
     +'<div class="schedule-person-head"><strong>'+esc(p.nome)+'</strong><span>'+ (Number(p.configurado)?"Escala configurada":"Sem restrição cadastrada") +'</span></div>'
     +'<div class="schedule-person-controls"><div class="schedule-days">'+days+'</div>'
     +'<label class="schedule-auto"><input type="checkbox" name="automatico"'+(Number(p.automatico)?" checked":"")+'>Pedido automático às 8h</label>'
     +'<button type="submit" class="primary">Salvar escala</button></div><small role="status"></small></form>';
  }).join("");
  host.innerHTML=styles+'<section class="schedule-section"><div class="schedule-section-head"><h3>1. Refeição padrão por dia</h3><span>Selecione um prato existente no cardápio semanal.</span></div>'
    +'<div class="schedule-default-grid">'+defaultRows+'</div><div class="schedule-actions"><button type="button" id="runAutoOrders">Verificar pedidos automáticos agora</button><span id="scheduleRunStatus" role="status"></span></div></section>'
    +'<section class="schedule-section"><div class="schedule-section-head"><h3>2. Dias permitidos por colaborador</h3><span>Escalas sem cadastro não são incluídas em pedidos automáticos.</span></div>'
    +'<input id="scheduleSearch" type="search" autocomplete="off" placeholder="Pesquisar colaborador pelo nome" aria-label="Pesquisar colaboradores">'
    +'<div id="schedulePeople">'+people+'</div></section>';
  host.querySelectorAll("[data-save-week]").forEach(b=>b.onclick=async()=>{
    const dia=Number(b.dataset.saveWeek),ref=host.querySelector('[data-week-default="'+dia+'"]').value;
    b.disabled=true;
    try{await request("padrao-semana/"+dia,{refeicaoId:ref||null});toast("Refeição padrão de "+WEEK_DAYS[dia]+" salva.");await renderMealSchedule();}
    catch(e){toast(e.message);b.disabled=false;}
  });
  const search=host.querySelector("#scheduleSearch");
  search.oninput=()=>{
   const query=search.value.toLocaleLowerCase("pt-BR").trim();
   host.querySelectorAll(".schedule-person").forEach(el=>el.hidden=!el.dataset.search.includes(query));
  };
  host.querySelectorAll(".schedule-person").forEach(form=>{
   form.onsubmit=async e=>{
    e.preventDefault();
    const ids=[...form.querySelectorAll('[name="dia"]:checked')].map(x=>Number(x.value));
    const auto=form.elements.automatico.checked,button=form.querySelector('[type="submit"]'),message=form.querySelector('[role="status"]');
    button.disabled=true;
    try{
     await request("escalas/"+form.dataset.person,{dias:ids,automatico:auto});
     message.textContent="Escala salva.";message.style.color="#087b48";
     const note=form.querySelector(".schedule-person-head span");note.textContent="Escala configurada";
     toast("Escala atualizada.");
    }catch(err){message.textContent=err.message;message.style.color="#c13a35";}
    finally{button.disabled=false;}
   };
  });
  host.querySelector("#runAutoOrders").onclick=async()=>{
   const b=host.querySelector("#runAutoOrders"),status=host.querySelector("#scheduleRunStatus");
   b.disabled=true;
   try{
    if(!confirm("A conferência manual pode criar pedidos depois das 8h. Confirme com o restaurante se ainda aceita pedidos atrasados. Continuar?")){b.disabled=false;return;}
    const out=await request("pedidos-automaticos/executar",{forcar:true});
    status.textContent=out.ignorado?"A geração automática começa às 8h.":out.executados+" pedidos automáticos gerados; "+(out.jaExistentes||0)+" já existentes; "+(out.semPadrao||0)+" pendências de cardápio.";
    await refresh();
   }catch(e){status.textContent=e.message;}finally{b.disabled=false;}
  };
 }catch(err){if(host.isConnected)host.textContent=err.message;}
}
let operacaoDia=null;
function presenceLabel(k){return {escolhido:"Escolha manual",automatico:"Pedido automático",pendente:"Ainda não pediu",ausente:"Ausente — não solicitar"}[k]||k;}
function presenceCounts(rows){
 const stats={escolhido:0,automatico:0,pendente:0,ausente:0};
 for(const p of rows||[])if(Object.hasOwn(stats,p.situacao))stats[p.situacao]++;
 return stats;
}
async function loadDailySummary(){
 try{
  const data=await request("operacao-dia");
  operacaoDia=data;
  const host=$("attendanceStrip");
  if(!host)return;
  const stats=presenceCounts(data.pessoas);
  host.innerHTML='<div class="attendance-summary-head"><strong>Presença e pedidos dos colaboradores</strong><span>Hoje · '+dateBR(data.dia)+' · Ausências até 08h30</span></div>'
  +'<div class="attendance-summary-grid">'
  +[["escolhido","Já escolheram","check"],["automatico","Automáticos","clock"],["pendente","Ainda não pediram","user"],["ausente","Ausentes","x"]].map(([k,label,icon])=>'<button type="button" class="attendance-summary-item '+k+'" data-action="openDailyOperations" data-arg="'+k+'"><span>'+ico(icon)+esc(label)+'</span><strong>'+stats[k]+'</strong></button>').join("")
  +'</div>';
 }catch(e){const host=$("attendanceStrip");if(host)host.textContent="Presença indisponível. Abra o painel de operação diária para consultar."; }
}
async function openDailyOperations(filtro=""){
 modal("Operação diária · Presença, extras e fechamento",'<div id="dailyOperations" class="daily-operations">Consultando colaboradores e restaurantes…</div>',true);
 $("modalBack").classList.add("daily-operations-wide");
 await renderDailyOperations(filtro);
}
async function renderDailyOperations(filtro=""){
 const host=$("dailyOperations");if(!host)return;
 try{
  const data=await request("operacao-dia");operacaoDia=data;
  if(!$("dailyOperations"))return;
  const summary=presenceCounts(data.pessoas);
  const absenceAvailable=data.agora<=data.ausenciaLimite;
  const defaults=data.restaurantes.map(r=>{
   const ativo=r.fecharHorarioAtivo==null||Number(r.fecharHorarioAtivo)===1;
   return '<form class="daily-close-row" data-restaurante="'+esc(r.id)+'"><strong>'+esc(r.nome)+'</strong><label>Fechar pedidos a partir das <input name="hora" type="time" min="09:00" required value="'+esc(r.fecharHora)+'"></label><button type="submit">Salvar horário</button><button type="button" class="daily-cutoff-toggle" role="switch" aria-label="Restrição de horário de '+esc(r.nome)+'" aria-checked="'+ativo+'"><span class="daily-cutoff-track" aria-hidden="true"></span><span class="daily-cutoff-label">'+(ativo?"Habilitado":"Desabilitado")+'</span></button><small role="status">'+(ativo?"":"Fechamento livre")+'</small></form>';
  }).join("");
  const meals=state.cardapios.filter(c=>dateKey(c.dia||c.data)===data.dia).map(c=>{
   const meal=mealBy(c.refeicao_id);
   return '<option value="'+esc(c.id)+'">'+esc(meal?.nome||"Refeição")+' · '+esc(restName(meal?.restaurante_id))+' · '+money(c.preco)+'</option>';
  }).join("");
  const rows=data.pessoas.filter(p=>!filtro||filtro==="todos"||p.situacao===filtro);
  const people=rows.map(p=>{
   const canUndo=absenceAvailable&&p.situacao==="ausente";
   const canMark=absenceAvailable&&p.situacao!=="ausente";
   const foto=typeof p.foto_url==="string"&&/^\/colaborador\/api\/perfil\/foto\/[1-9][0-9]*\/arquivo\/(?:[a-f0-9-]{36}|gdrive-[A-Za-z0-9_-]+)\.(?:jpg|png|webp)$/i.test(p.foto_url)?p.foto_url:"";
   const avatar='<span class="daily-person-avatar" aria-hidden="true">'+ico("user")+(foto?'<img loading="lazy" decoding="async" src="'+esc(foto)+'" alt="">':"")+'</span>';
   return '<div class="daily-person"><div class="daily-person-identity">'+avatar+'<div class="daily-person-name"><strong>'+esc(p.nome)+'</strong><small>'+esc(p.refeicao||"Sem refeição registrada")+'</small></div></div>'
    +'<span class="daily-presence-status '+esc(p.situacao)+'">'+esc(presenceLabel(p.situacao))+'</span>'
    +'<div class="daily-person-actions">'+(canMark?'<button type="button" class="danger" data-absence="'+esc(p.id)+'" data-value="true">Não compareceu</button>':canUndo?'<button type="button" data-absence="'+esc(p.id)+'" data-value="false">Desfazer ausência</button>':'<small>'+(absenceAvailable?"":"Prazo de ausência encerrado")+'</small>')+'</div></div>';
  }).join("");
  host.innerHTML='<div class="daily-info"><strong>Operação de '+dateBR(data.dia)+'</strong><p>O pedido padrão é efetivado às 8h. Ausências podem ser marcadas até 8h30, desde que o restaurante não tenha iniciado o preparo. Com a restrição habilitada, o restaurante só pode fechar pedidos após o horário configurado. Desabilite para permitir o fechamento a qualquer horário.</p></div>'
   +'<div class="daily-tabs">'+[["todos","Todos",data.pessoas.length],["escolhido","Escolha manual",summary.escolhido],["automatico","Automáticos",summary.automatico],["pendente","Pendentes",summary.pendente],["ausente","Ausentes",summary.ausente]].map(([key,name,count])=>'<button type="button" class="'+(filtro===key||!filtro&&key==="todos"?"selected":"")+'" data-presence-filter="'+key+'">'+esc(name)+' <b>'+count+'</b></button>').join("")+'</div>'
   +'<section class="daily-panel"><div class="daily-panel-heading"><h3>Colaboradores escalados</h3><span>'+data.pessoas.length+' previstos para hoje</span></div><input id="dailySearchPerson" type="search" placeholder="Pesquisar colaborador" aria-label="Pesquisar colaborador"><div id="dailyPeopleList">'+(people||empty("Nenhum colaborador nesta situação."))+'</div></section>'
   +'<section class="daily-panel"><div class="daily-panel-heading"><h3>Marmitas extras avulsas</h3><span>Sem vínculo com colaborador</span></div><form id="dailyExtraForm"><label>Refeição<select id="dailyExtraMeal" required><option value="">Selecione o prato do dia</option>'+meals+'</select></label><label>Quantidade<input id="dailyExtraQty" type="number" min="1" max="30" value="1" required></label><button type="submit" class="primary">Adicionar marmita extra</button></form><p class="muted">Cada unidade será registrada como Marmita extra avulsa, aparecerá no restaurante e no fechamento financeiro.</p></section>'
   +'<section class="daily-panel"><div class="daily-panel-heading"><h3>Horário do restaurante</h3><span>Escolha o limite de cada estabelecimento</span></div><div class="daily-closing-grid">'+defaults+'</div></section>';
  host.querySelectorAll(".daily-person-avatar img").forEach(img=>img.addEventListener("error",()=>img.remove(),{once:true}));
  host.querySelectorAll("[data-presence-filter]").forEach(b=>b.onclick=()=>renderDailyOperations(b.dataset.presenceFilter));
  const search=host.querySelector("#dailySearchPerson");
  search.oninput=()=>host.querySelectorAll(".daily-person").forEach(row=>{row.hidden=!row.querySelector("strong").textContent.toLocaleLowerCase("pt-BR").includes(search.value.trim().toLocaleLowerCase("pt-BR"));});
  host.querySelectorAll("[data-absence]").forEach(button=>button.onclick=async()=>{
   const absent=button.dataset.value==="true";
   if(!confirm(absent?"Confirmar que o colaborador não compareceu? Pedidos ainda não iniciados serão retirados do restaurante e registrados no histórico.":"Retirar a marcação de ausência deste colaborador?"))return;
   button.disabled=true;
   try{
    const result=await request("operacao-dia/ausencias/"+button.dataset.absence,{ausente:absent});
    toast(result.pedidoRemovido?"Ausência registrada. Pedido retirado do restaurante.":absent?"Ausência registrada. Nenhuma marmita será solicitada.":"Ausência desfeita.");
    await refresh();await renderDailyOperations(filtro);
   }catch(e){toast(e.message);button.disabled=false;}
  });
  host.querySelectorAll(".daily-close-row").forEach(form=>{
   const save=form.querySelector('[type="submit"]'),toggle=form.querySelector(".daily-cutoff-toggle"),msg=form.querySelector('[role="status"]');
   const renderConfig=result=>{
    toggle.setAttribute("aria-checked",String(result.ativo!==false));
    toggle.querySelector(".daily-cutoff-label").textContent=result.ativo===false?"Desabilitado":"Habilitado";
    msg.textContent=result.ativo===false?"Fechamento livre":"Liberação às "+result.hora+".";
   };
   const persist=async data=>{
    save.disabled=toggle.disabled=true;
    try{
     const result=await request("operacao-dia/horario/"+form.dataset.restaurante,data);
     renderConfig(result);
     toast(result.ativo===false?"Restrição desabilitada. O restaurante pode fechar a qualquer horário.":data.ativo===true?"Restrição habilitada.":"Horário salvo para "+form.querySelector("strong").textContent+".");
    }catch(e){msg.textContent=e.message;toast(e.message);}finally{save.disabled=toggle.disabled=false;}
   };
   form.onsubmit=event=>{event.preventDefault();persist({hora:form.elements.hora.value});};
   toggle.onclick=()=>persist({ativo:toggle.getAttribute("aria-checked")!=="true"});
  });
  host.querySelector("#dailyExtraForm").onsubmit=async event=>{
   event.preventDefault();
   const form=event.currentTarget,id=host.querySelector("#dailyExtraMeal").value,quantidade=Number(host.querySelector("#dailyExtraQty").value);
   if(!id||!quantidade)return;
   if(!confirm("Adicionar "+quantidade+" marmita(s) extra(s) avulsa(s), sem colaborador vinculado?"))return;
   const button=form.querySelector('[type="submit"]');button.disabled=true;
   try{
    const result=await request("pedidos-avulsos",{cardapioId:id,quantidade});
    toast(result.quantidade+" marmita(s) extra(s) registrada(s).");await refresh();await renderDailyOperations(filtro);
   }catch(e){toast(e.message);button.disabled=false;}
  };
 }catch(e){if(host.isConnected)host.textContent=e.message;}
}
function openWeeklyEditor(){
 if(typeof weeklyOpenEditor==="function")weeklyOpenEditor();
 else toast("Selecione um restaurante e carregue o cardápio semanal.");
}
$("weekRest").onchange=mountWeekly;
function render(){
 $("privateHistory").hidden=$("privateHistoryFinance").hidden=state.podeHistoricoPrivado!==true;
 const p=state.pedidos.filter(x=>x.status!=="cancelado"),r=linked(),m=activeMeals();
 const k=[["Pedidos do dia",p.length,"openOrders",""],["Em produção",p.filter(x=>x.status==="producao").length,"openOrders","producao"],["Entregues",p.filter(x=>x.status==="entregue").length,"openOrders","entregue"],["Restaurantes vinculados",r.length,"openSuppliers",""],["Refeições cadastradas",m.length,"openMeals",""],["Custo previsto",money(p.reduce((a,b)=>a+Number(b.preco),0)),"focusPanel","finance"]];
 $("kpis").innerHTML=k.map((x,i)=>'<button class="kpi"'+attr(x[2],x[3])+'><img src="'+ASSETS["k"+i]+'" alt=""><span class="kv"><small>'+esc(x[0])+'</small><strong>'+esc(x[1])+'</strong></span></button>').join("");
 const pedidosDia=state.pedidos.filter(o=>o.status!=="cancelado");
 if(selectionDate!==val("opDate")){daySelection.clear();selectionDate=val("opDate");}
 $("orderRows").innerHTML=pedidosDia.slice(0,30).map((o,i)=>'<tr data-click tabindex="0"'+attr("editOrder",id(o.id))+' title="Abrir pedido #'+esc(o.id)+'"><td class="order-select-cell"><input type="checkbox" data-day-select="'+id(o.id)+'" aria-label="Selecionar pedido '+String(i+1)+'" '+(o.fechamento_id?'disabled title="Vinculado a fechamento financeiro"':'')+'></td><td class="order-meal-cell"><span class="order-row-number">'+String(i+1).padStart(2,"0")+'</span><span class="order-meal-name">'+esc(o.refeicao)+'</span></td><td class="order-person-cell" title="'+esc(o.colaborador||"Colaborador #"+o.usuario_id)+'">'+esc(o.colaborador||"Colaborador #"+o.usuario_id)+'</td><td>'+pill(o.status)+'</td><td class="order-price-cell">'+money(o.preco)+'</td><td>'+orderDeleteButton(o)+'</td></tr>').join("")||'<tr><td colspan="6" class="muted">Nenhum pedido nesta data.</td></tr>';
 syncDayBulk();
 const extra=pedidosDia.length>30?pedidosDia.length-30:0;
 $("ordersMore").textContent=extra?"+"+extra+" pedidos — ver todos":pedidosDia.length+" pedido"+(pedidosDia.length===1?"":"s")+" listado"+(pedidosDia.length===1?"":"s");
 $("ordersMore").setAttribute("aria-label","Abrir todos os pedidos do dia: "+pedidosDia.length+" pedidos");
 $("restaurantRows").innerHTML=r.map((x,i)=>'<div class="restaurant" role="button" tabindex="0"'+attr("selectRest",id(x.id))+'><span class="rest-icon">'+ico("utensils")+'</span><div class="details"><strong>'+esc(x.nome)+'</strong>'+(i===0?'<small>'+esc(x.cnpj||"")+'</small><small>Fornecedor central #'+esc(x.contato_id||"Não vinculado")+'</small>':"")+'</div><span class="pill">'+ico("check")+' Vinculado</span>'+ico("chevron")+'</div>').join("")||empty("Nenhum restaurante vinculado.");
 if(!currentRest())selected=String(r[0]?.id||"");renderAccess();updateSelect("finRest",r);updateSelect("weekRest",r);if(!$("weekRest").value&&r.length)$("weekRest").value=String(r[0].id);mountWeekly();updateSelect("menuMeal",m.filter(x=>r.some(t=>same(t.id,x.restaurante_id))));
 $("mealRows").innerHTML=m.map(x=>'<div class="meal">'+imgMeal(x)+'<div class="text"><strong>'+esc(x.nome)+'</strong><b>'+money(x.preco)+'</b></div><div class="opts">'+btn("","editMeal",id(x.id),"iconbtn","edit")+btn("","deleteMeal",id(x.id),"iconbtn danger","trash")+'</div></div>').join("")||empty("Nenhuma refeição cadastrada.");
 $("menuRows").innerHTML=state.cardapios.map(x=>{const m=mealBy(x.refeicao_id);return '<div class="menuitem">'+imgMeal(m)+'<div class="desc"><strong>'+esc(m?.nome||"Refeição")+'</strong><b>'+money(x.preco)+'</b></div><div class="time">'+ico("clock")+' <span>Horário limite<br>'+dateBR(x.data||x.dia)+' '+esc(x.hora||"")+'</span></div>'+btn("•••","menuOptions",id(x.id),"link")+'</div>';}).join("")||empty("Nenhuma opção publicada nesta data.");
 $("giftRows").innerHTML=state.mimos.map(x=>'<div class="restaurant"><span class="rest-icon">'+ico("gift")+'</span><div class="details"><strong>'+esc(x.nome)+'</strong><small>'+esc(x.descricao)+' • '+esc(x.aceitos)+' de '+esc(x.quantidade)+' aceitos</small></div>'+btn("","deleteGift",id(x.id),"iconbtn danger","trash")+'</div>').join("")||'<div class="empty">'+ico("gift")+'<strong>Nenhuma cortesia publicada</strong><span>Cadastre uma cortesia ou mimo para esta data.</span></div>';
 $("closingRows").innerHTML=state.fechamentos.map(x=>'<div class="closing"><div class="close-info" role="button" tabindex="0"'+attr("closingDetails",id(x.id))+'><span class="symbol">'+ico("file")+'</span><div class="who"><strong>Fechamento #'+esc(x.id)+'</strong><small>'+esc(restName(x.restaurante_id))+'</small></div><div class="money"><b>'+money(x.total)+'</b>'+pill(x.status)+'</div></div><div class="close-buttons">'+closingActions(x)+'</div></div>').join("")||empty("Nenhum fechamento registrado.");
 renderCharts();document.querySelectorAll(".opts button,.restaurant button.iconbtn").forEach(b=>{const label={editMeal:"Editar refeição",deleteMeal:"Desativar refeição",deleteGift:"Remover cortesia"}[b.dataset.action];if(label){b.title=label;b.setAttribute("aria-label",label);}});
}
function renderAccess(){
 const r=currentRest();if(!r){$("accessContent").innerHTML=empty("Nenhum restaurante vinculado.");return;}
 const enabled=Boolean(Number(r.acesso_ativo)),p=[r.pode_pedidos,r.pode_financeiro,r.pode_fechar];
 $("accessContent").innerHTML='<div class="access-head"><span class="mini-icon">'+ico("utensils")+'</span><div class="details"><strong>'+esc(r.nome.toUpperCase())+'</strong><small>'+(enabled?"Acesso ativo até "+esc(new Date(r.expira_em).toLocaleString("pt-BR")):"Link não habilitado")+'</small><small>'+(r.conta_login?esc(r.conta_login)+" · "+(Number(r.conta_ativa)?"Conta ativa":"Conta desativada"):"Sem conta de usuário")+'</small></div><span class="pill '+(enabled?"":"wait")+'">'+ico(enabled?"check":"clock")+(enabled?"Link ativo":"Sem link")+'</span></div><div class="access-layout"><div class="permissions"><strong>'+ico("shield")+' Permissões liberadas (salvas)</strong>'+perms.map((t,i)=>'<label><input type="checkbox" id="perm'+i+'" '+(Number(p[i])?"checked":"")+'>'+esc(t)+'</label>').join("")+'</div><div class="access-actions">'+btn("Salvar permissões","savePerms","","primary","save")+btn("Visualizar como restaurante","previewRest","","","monitor")+btn("Visualizar link e credencial","viewLink","","","link")+btn("Gerar novo link de acesso","newLink","","","plus")+btn("Revogar link","revoke","","danger","trash")+btn("Conta do restaurante","restaurantAccount","","primary","user")+btn("Consultar contato / comunicação","contact","","","message")+'</div></div>';
 $("perm1").onchange=()=>{if(!$("perm1").checked)$("perm2").checked=false;$("perm2").disabled=!$("perm1").checked;};$("perm1").onchange();
}
function selectRest(i){selected=i;renderAccess();focusPanel("access");}
function savePerms(){const r=currentRest();if(r)mutate(()=>request("restaurantes/"+id(r.id)+"/visibilidade",{pedidos:$("perm0").checked,financeiro:$("perm1").checked,fechar:$("perm2").checked}),"Permissões salvas.",null);}
async function restaurantAccount(){
 const r=currentRest();if(!r)return;
 try{
 const d=await request("conta/"+id(r.id),undefined,external),c=d.conta;

 modal("Conta do restaurante · "+r.nome,'<p class="muted">Usuário externo exclusivo deste restaurante. Não dá acesso ao portal interno da Rodrinox.</p><form id="restaurantAccountForm">'+field("Usuário",'<input id="restaurantLogin" autocomplete="username" required maxlength="100" value="'+esc(c?.login||"")+'">')+field(c?"Nova senha de seis dígitos (em branco mantém a atual)":"Senha inicial (seis dígitos numéricos)",'<input id="restaurantPassword" type="password" autocomplete="new-password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" '+(c?"":"required")+'>')+'<label><input type="checkbox" id="restaurantActive" '+(!c||Number(c.ativo)?"checked":"")+'> Conta ativa</label><label><input type="checkbox" id="restaurantMenu" '+(Number(c?.pode_cardapio)?"checked":"")+'> Permitir administrar refeições e cardápio semanal</label><p class="muted">A senha precisa ter exatamente seis números. Em branco, mantém a senha anterior. Salvar encerra sessões de acesso anteriores.</p><div class="actions"><button class="primary" type="submit">Salvar e conferir acesso</button><button type="button" id="restaurantTestLogin">Testar credencial salva</button></div><p id="restaurantAccountStatus" role="status" class="muted" aria-live="polite">Digite a senha para verificar o acesso sem revelar a credencial.</p></form>');
 const values=()=>({login:val("restaurantLogin").trim().toLowerCase(),senha:val("restaurantPassword")});
 const verify=input=>request("conta/"+id(r.id)+"/testar",input,external);
 $("restaurantTestLogin").onclick=async()=>{
  if(busy)return;
  const input=values(),status=$("restaurantAccountStatus");
  if(!/^[0-9]{6}$/.test(input.senha)){status.textContent="Informe uma senha de seis números para conferir.";return;}
  $("restaurantTestLogin").disabled=true;
  try{const d=await verify(input);status.textContent=d.motivo;}
  catch(e){status.textContent=e.message;}
  finally{if($("restaurantTestLogin"))$("restaurantTestLogin").disabled=false;}
 };
 $("restaurantAccountForm").onsubmit=e=>{
  e.preventDefault();
  const input=values(),ativo=$("restaurantActive").checked,podeCardapio=$("restaurantMenu").checked;
  mutate(async()=>{
   await request("conta/"+id(r.id),{...input,ativo,podeCardapio},external);
   if(input.senha&&ativo){const d=await verify(input);if(!d.valido)throw Error("Conta salva, porém o teste de acesso falhou: "+d.motivo);}
  },input.senha&&ativo?"Conta salva e acesso validado.":input.senha?"Conta salva; acesso desativado.":"Conta atualizada; senha anterior mantida.");
 };

 }catch(e){toast(e.message);}
}
function openAccess(){modal("Central de Acessos dos Restaurantes",linked().map(r=>'<div class="list-row"><span><b>'+esc(r.nome)+'</b><small>'+(Number(r.acesso_ativo)?"Acesso ativo":"Sem acesso")+'</small></span>'+btn("Gerenciar","selectRestModal",id(r.id),"primary")+'</div>').join("")||empty("Nenhum restaurante vinculado."));}
function selectRestModal(i){closeModal();selectRest(i);}
function credentialDialog(token){const u=new URL("alimentacao-restaurante.html",location.href);u.hash="acesso="+encodeURIComponent(token);modal("Link e credencial de acesso",'<p class="muted">Compartilhe somente com o restaurante autorizado. O link atual não é substituído pela consulta.</p>'+field("Link privado",'<input readonly id="accessLink" value="'+esc(u.href)+'">')+field("Credencial de acesso",'<input readonly id="accessCredential" value="'+esc(token)+'">')+'<div class="actions-row">'+btn("Copiar link","copyValue","accessLink","primary","copy")+btn("Copiar credencial","copyValue","accessCredential","","copy")+'</div>');}
async function viewLink(){const r=currentRest();if(!r)return;try{const d=await request("credencial/"+id(r.id),undefined,external);credentialDialog(d.token);}catch(e){if(e.code==="LINK_ANTIGO"){modal("Registrar link anterior",'<p>'+esc(e.message)+'</p><form id="recoverForm">'+field("Link original ou credencial",'<input id="oldLink" required autocomplete="off">')+'<button class="primary">Registrar sem substituir</button></form>');$("recoverForm").onsubmit=ev=>{ev.preventDefault();let token=val("oldLink").trim();try{const u=new URL(token);if(u.origin!==location.origin||!u.pathname.endsWith("/alimentacao-restaurante.html"))throw Error();token=new URLSearchParams(u.hash.slice(1)).get("acesso")||"";}catch{}if(!/^[a-f0-9]{64}$/.test(token))return toast("Informe o link original ou a credencial de 64 caracteres.");mutate(()=>request("credencial/"+id(r.id)+"/recuperar",{token},external),"Link registrado.",()=>credentialDialog(token));};}else toast(e.message);}}
function newLink(){const r=currentRest();if(r&&(!Number(r.acesso_ativo)||confirm("Gerar novo acesso invalida o link anterior. Continuar?")))mutate(()=>request("credencial/"+id(r.id),{},external),"Link gerado.",d=>credentialDialog(d.token));}
function revoke(){const r=currentRest();if(r&&confirm("Revogar o acesso deste restaurante?"))mutate(()=>request("revogar/"+id(r.id),{},external),"Acesso revogado.");}
async function copyValue(i){const e=$(i);if(!e)return;try{await navigator.clipboard.writeText(e.value);toast("Copiado.");}catch{e.select();toast("Selecione e copie manualmente.");}}
async function contact(){const r=currentRest();if(!r)return;try{const d=await request("restaurantes/"+id(r.id)+"/contato");let ph=String(d.celular||d.telefone||"").replace(/\D/g,"");if(ph.length===10||ph.length===11)ph="55"+ph;const links=(/^55\d{10,11}$/.test(ph)?'<a target="_blank" rel="noopener noreferrer" href="https://wa.me/'+ph+'">Abrir WhatsApp</a> ':"")+( /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email||"")?'<a href="mailto:'+esc(encodeURIComponent(d.email))+'">Enviar e-mail</a>':"");modal("Contato / Comunicação",'<p><b>'+esc(d.nome)+'</b></p><p>'+esc([d.telefone,d.celular,d.email].filter(Boolean).join(" · ")||"Nenhum contato informado.")+'</p>'+links+'<p class="muted">Dados mantidos no cadastro central de fornecedores.</p>'+btn("Abrir cadastro central","supplierDirectory"));}catch(e){toast(e.message);}}
async function previewRest(){const r=currentRest();if(!r)return;try{const d=await request("restaurantes/"+id(r.id)+"/previa");modal("Portal do restaurante — "+d.restaurante,'<p class="muted">Prévia somente leitura com as permissões salvas. '+(d.acessoAtivo?"Link ativo.":"Link inativo.")+'</p>'+perms.map((p,i)=>'<p>'+([d.podePedidos,d.podeFinanceiro,d.podeFechar][i]?"Liberado: ":"Bloqueado: ")+esc(p)+'</p>').join("")+(d.podePedidos?'<h3>Pedidos e produção</h3>'+d.pedidos.map(o=>'<div class="list-row"><span>'+esc(o.refeicao)+'<small>'+esc(o.colaborador)+'</small></span>'+pill(o.status)+'</div>').join(""):"")+(d.podeFinanceiro?'<h3>Financeiro e documentos</h3>'+d.fechamentos.map(f=>'<div class="list-row"><span>Fechamento #'+esc(f.id)+'</span>'+money(f.total)+pill(f.status)+'</div>').join(""):""));}catch(e){toast(e.message);}}
function newSupplier(){supplierForm(null);}
function editSupplier(i){const f=supplierList.find(x=>same(x.id,i));if(f)supplierForm(f);}
function supplierForm(f){
 const v=k=>esc(f?.[k]||"");
 modal(f?"Editar fornecedor":"Cadastrar fornecedor",'<form id="supForm">'+field("Nome / razão social",'<input name="nome" required maxlength="350" value="'+v("nome")+'">')+field("Nome fantasia",'<input name="fantasia" value="'+v("fantasia")+'">')+field("Tipo de pessoa",'<select name="pessoa" '+(f?"disabled":"")+'>'+opt("Pessoa Jurídica","Pessoa Jurídica",f?.pessoa||"Pessoa Jurídica")+opt("Pessoa Física","Pessoa Física",f?.pessoa)+'</select>')+field("CPF/CNPJ",'<input name="documento" required '+(f?"readonly":"")+' value="'+v("documento")+'">')+field("E-mail",'<input type="email" name="email" value="'+v("email")+'">')+field("Telefone",'<input name="telefone" value="'+v("telefone")+'">')+field("Celular / WhatsApp",'<input name="celular" value="'+v("celular")+'">')+(!f?'<label><input type="checkbox" name="vincularExistente" style="width:auto;min-height:0"> Adicionar o papel Fornecedor ao contato existente, se houver.</label>':'<p class="muted">Documento original preservado. A edição altera o cadastro central.</p>')+'<div class="actions-row"><button class="primary">Salvar fornecedor</button>'+btn("Voltar","openSuppliers")+'</div></form>');
 $("supForm").onsubmit=e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));data.vincularExistente=Boolean(e.target.elements.vincularExistente?.checked);if(f)data.versao=f.versao;mutate(()=>request(f?id(f.id)+"/editar":"",data,new URL("api/fornecedores",location.href)),"Fornecedor salvo.",openSuppliers);};
}
function supplierDirectory(){window.open(new URL("fornecedores.html",location.href).href,"_blank","noopener");}
function openSuppliers(){supplierPage=1;modal("Cadastro de Fornecedores e Restaurantes",'<div class="formline">'+field("Pesquisar nome ou CPF/CNPJ",'<input id="supplierSearch" placeholder="Pesquisar fornecedor">')+btn("Pesquisar","searchSuppliers","","","search")+btn("Cadastrar","newSupplier","","primary","plus")+'</div><div id="supList"></div><div class="actions-row">'+btn("Anterior","supplierPrev")+btn("Próxima","supplierNext")+'</div>');$("supplierSearch").onkeydown=e=>{if(e.key==="Enter")searchSuppliers();};renderSuppliers();}
function searchSuppliers(){supplierPage=1;renderSuppliers();}
async function renderSuppliers(){try{const term=val("supplierSearch"),page=supplierPage;const d=await request("fornecedores",undefined,api,{busca:term,pagina:page});if(!$("supList")||page!==supplierPage||term!==val("supplierSearch"))return;supplierList=d.registros;supplierMore=d.mais;$("supList").innerHTML=supplierList.map(f=>{const r=linked().find(x=>same(x.contato_id,f.id));return '<div class="list-row"><span><b>'+esc(f.nome)+'</b><small>'+esc(f.documento||"CPF/CNPJ não informado")+' • Fornecedor #'+esc(f.id)+'</small></span>'+btn("Editar cadastro","editSupplier",id(f.id),"","edit")+(r?btn("Desvincular","unlinkSupplier",id(r.id)):btn("Vincular restaurante","linkSupplier",id(f.id),"primary"))+'</div>';}).join("")||empty("Nenhum fornecedor encontrado.");}catch(e){toast(e.message);}}
function supplierPrev(){if(supplierPage>1){supplierPage--;renderSuppliers();}}function supplierNext(){if(supplierMore){supplierPage++;renderSuppliers();}}
function linkSupplier(i){mutate(()=>request("restaurantes",{contatoId:i}),"Restaurante vinculado.",()=>renderSuppliers());}
function unlinkSupplier(i){if(confirm("Desvincular restaurante e revogar seu acesso? O histórico será preservado."))mutate(()=>request("restaurantes/"+i+"/desvincular",{}),"Restaurante desvinculado.",()=>renderSuppliers());}
async function openOrders(filter="",period="today"){
 const day=val("opDate");
 modal("Pedidos do dia · "+dateBR(day),
  '<div class="orders-modal-toolbar">'+field("Pesquisar colaborador ou refeição",'<input id="orderSearch" type="search" autocomplete="off" placeholder="Digite o nome, prato ou nº do pedido">')
  +field("Situação",'<select id="orderFilter">'+opt("","Todos os status",filter)+groups.map(x=>opt(x[0],labels[x[0]],filter)).join("")+'</select>')
  +btn("Novo pedido","newOrder","","primary","plus")+'</div>'
  +'<div class="orders-modal-meta"><strong id="ordersModalCount">Carregando pedidos…</strong><span>Selecione uma linha para consultar os detalhes.</span></div>'
  +'<div id="orderList" class="orders-modal-list" role="region" aria-label="Lista completa dos pedidos do dia">Consultando…</div>',true);
 $("modalBack").classList.add("orders-modal-wide");
 $("orderSearch").oninput=renderOrderModal;
 $("orderFilter").onchange=renderOrderModal;
 try{
  const d=await request("pedidos",undefined,api,{dia:day,periodo:period});
  if(!$("orderList"))return;
  orders=Array.isArray(d.pedidos)?d.pedidos:[];
  renderOrderModal();
  if(d.mais)$("ordersModalCount").insertAdjacentHTML("afterend",'<small class="muted">Exibindo até 500 registros mais recentes.</small>');
 }catch(e){if($("orderList"))$("orderList").textContent=e.message;toast(e.message);}
}
function renderOrderModal(){
 const list=$("orderList");if(!list)return;
 const q=val("orderSearch").trim().toLocaleLowerCase("pt-BR"),f=val("orderFilter");
 const visible=orders.filter(o=>(!f||o.status===f)&&[o.id,o.refeicao,o.colaborador,restName(o.restaurante_id)].some(v=>String(v??"").toLocaleLowerCase("pt-BR").includes(q)));
 $("ordersModalCount").textContent=visible.length+" pedido"+(visible.length===1?"":"s")+" encontrado"+(visible.length===1?"":"s")+" · "+orders.length+" no período";
 list.innerHTML='<table class="orders-full-table"><thead><tr><th>Pedido</th><th>Colaborador</th><th>Refeição</th><th>Restaurante</th><th>Estado</th><th>Valor</th><th>Ações</th></tr></thead><tbody>'
 +visible.map(o=>'<tr data-click tabindex="0"'+attr("editOrder",id(o.id))+'><td class="orders-full-id">#'+esc(o.id)+'</td><td><strong>'+esc(o.colaborador||"Colaborador #"+o.usuario_id)+'</strong></td><td>'+esc(o.refeicao)+(Number(o.automatico)?'<small class="auto-order-tag">Automático · 8h</small>':'')+'</td><td>'+esc(restName(o.restaurante_id))+'</td><td>'+pill(o.status)+'</td><td class="order-price-cell">'+money(o.preco)+'</td><td>'+btn("Consultar","editOrder",id(o.id),"order-consult-btn")+orderDeleteButton(o)+'</td></tr>').join("")
 +'</tbody></table>';
 if(!visible.length)list.innerHTML=empty("Nenhum pedido encontrado para esses filtros.");
}
async function openReceipts(){
 modal("Receber marmitas na empresa",'<div id="receiptDashboard" class="receipt-dashboard"><p class="muted">Consultando entregas…</p></div>',true);
 $("modalBack").classList.add("orders-modal-wide");
 await renderReceipts();
}
async function renderReceipts(){
 const root=$("receiptDashboard");if(!root)return;
 try{
  const payload=await request("recebimentos");
  if(!$("receiptDashboard"))return;
  const pending=payload.pedidos||[],history=payload.historico||[],groups=new Map();
  for(const p of pending){
   const k=p.restaurante_id+"|"+p.dia;
   if(!groups.has(k))groups.set(k,[]);
   groups.get(k).push(p);
  }
  root.innerHTML='<div class="receipt-intro"><strong>'+pending.length+' marmita(s) aguardando confirmação</strong><p>Confirme somente as marmitas que realmente chegaram à empresa. Registros em preparo ou ainda não enviados não podem ser recebidos.</p></div><div id="receiptGroups"></div><h3>Últimas entregas registradas</h3><div id="receiptHistory"></div>';
  const area=$("receiptGroups");
  if(!groups.size)area.innerHTML=empty("Nenhum pedido aguardando recebimento.");
  for(const list of groups.values()){
   const rest=list[0],form=document.createElement("form");
   form.className="receipt-group";
   form.innerHTML='<div class="receipt-group-head"><strong>'+esc(rest.restaurante)+' · '+dateBR(rest.dia)+'</strong><span>'+list.length+' pedido(s)</span></div>'
    +'<label class="receipt-select-all"><input type="checkbox" data-select-all checked> Selecionar todos</label>'
    +'<div class="receipt-rows">'+list.map(p=>'<label class="receipt-row"><input type="checkbox" name="pedido" value="'+esc(p.id)+'" checked><span><strong>'+esc(p.colaborador||"Colaborador #"+p.id)+'</strong><small>#'+esc(p.id)+' · '+esc(p.refeicao)+'</small></span></label>').join("")+'</div>'
    +'<label class="receipt-driver">Nome de quem entregou as marmitas <input name="entregador" required maxlength="180" placeholder="Ex.: motorista ou motoboy" autocomplete="off"></label>'
    +'<div class="receipt-submit-row"><span role="status">0 selecionados</span><button type="submit" class="primary">Confirmar entrega realizada</button></div>';
   const checks=[...form.querySelectorAll('[name="pedido"]')],all=form.querySelector("[data-select-all]"),send=form.querySelector('button[type="submit"]'),counter=form.querySelector('[role="status"]');
   const count=()=>{const n=checks.filter(c=>c.checked).length;counter.textContent=n+" de "+checks.length+" selecionado(s)";send.disabled=n===0;all.checked=n===checks.length;all.indeterminate=n>0&&n<checks.length;};
   all.onchange=()=>{checks.forEach(c=>c.checked=all.checked);count();};checks.forEach(c=>c.onchange=count);count();
   form.onsubmit=async ev=>{
    ev.preventDefault();const ids=checks.filter(c=>c.checked).map(c=>Number(c.value)),entregador=form.elements.entregador.value.trim();
    if(!ids.length||!entregador)return;
    if(!confirm("Confirmar a chegada de "+ids.length+" marmita(s) entregues por "+entregador+"?"))return;
    send.disabled=true;
    try{
     const r=await request("recebimentos",{restauranteId:rest.restaurante_id,ids,entregador});
     toast(r.quantidade+" marmita(s) recebida(s) em "+r.recebidoEm+" por "+r.entregador+".");
     await refresh();await renderReceipts();
    }catch(e){counter.textContent=e.message;send.disabled=false;}
   };
   area.append(form);
  }
  const hist=$("receiptHistory");
  if(!history.length)hist.innerHTML=empty("Nenhum recebimento registrado.");
  else hist.innerHTML=history.map(h=>'<div class="receipt-history-row"><strong>'+esc(h.restaurante)+'</strong><span>'+esc(h.quantidade)+' marmita(s) · '+esc(h.recebidoEm||"")+'</span><small>Entregador: '+esc(h.entregador)+' · Confirmado por: '+esc(h.confirmadoPor||"RH")+'</small></div>').join("");
 }catch(e){if(root.isConnected)root.textContent=e.message;}
}
function editOrder(i){const o=orders.find(x=>same(x.id,i))||state.pedidos.find(x=>same(x.id,i));if(!o)return;const n=next[o.status];modal("Detalhes do pedido #"+o.id,'<p><b>'+esc(o.refeicao)+'</b> · '+esc(o.colaborador)+'</p><p>'+esc(restName(o.restaurante_id))+' · '+money(o.preco)+'</p>'+pill(o.status)+'<p class="muted">Valor original e colaborador preservados no histórico.</p><div class="actions-row">'+(!o.fechamento_id&&n?btn("Marcar: "+labels[n],"advanceOrder",i,"primary"):"")+(!o.fechamento_id&&["registrado","visualizado"].includes(o.status)?btn("Cancelar pedido","deleteOrder",i,"danger"):"")+(!o.fechamento_id?btn("Excluir pedido","excludeOrder",i,"danger","trash"):'<small class="muted">Exclusão bloqueada: pedido vinculado a fechamento financeiro.</small>')+btn("Ver todos","openOrders")+'</div>');}
function advanceOrder(i){const o=orders.find(x=>same(x.id,i))||state.pedidos.find(x=>same(x.id,i));if(o&&next[o.status])mutate(()=>request("pedidos/"+i+"/status",{status:next[o.status]}),"Pedido atualizado.");}
function excludeOrder(i){
 const o=orders.find(x=>same(x.id,i))||state.pedidos.find(x=>same(x.id,i));
 if(!o||busy)return;
 if(o.fechamento_id)return toast("Pedido vinculado a fechamento financeiro.");
 const warning=o.status==="entregue"?" Este pedido consta como entregue; confirme se o lançamento está incorreto.":o.status==="cancelado"?"":" Se o restaurante já iniciou o preparo, confirme o cancelamento com ele.";
 modal("Excluir pedido #"+o.id,'<p><b>'+esc(o.refeicao)+'</b> · '+esc(o.colaborador)+' · '+money(o.preco)+'</p><p>O pedido será retirado dos painéis e dos cálculos financeiros. O registro ficará preservado na auditoria.'+esc(warning)+'</p><form id="excludeOrderForm">'+field("Motivo obrigatório",'<textarea id="excludeReason" required maxlength="500" rows="3" placeholder="Ex.: Pedido duplicado ou registrado por engano"></textarea>')+'<div class="actions-row"><button type="submit" class="danger">Confirmar exclusão</button>'+btn("Voltar","editOrder",i)+'</div></form>');
 $("excludeOrderForm").onsubmit=e=>{e.preventDefault();const motivo=val("excludeReason").trim();if(!motivo)return toast("Informe o motivo da exclusão.");mutate(()=>request("pedidos/"+id(i)+"/excluir",{motivo}),"Pedido excluído com sucesso.");};
}
function deleteOrder(i){if(confirm("Cancelar este pedido? O histórico será preservado."))mutate(()=>request("pedidos/"+i+"/status",{status:"cancelado"}),"Pedido cancelado.");}
async function newOrder(){if(val("opDate")!==today())return toast("Selecione a data de hoje para cadastrar um pedido.");modal("Novo pedido",'<p class="muted">Registro administrativo de uma opção publicada hoje, respeitando o horário limite.</p><form id="newOrderForm">'+field("Pesquisar colaborador",'<input id="personSearch">')+btn("Pesquisar","searchPeople") +field("Colaborador",'<select id="orderPerson" required></select>')+field("Refeição",'<select id="orderMeal" required>'+opt("","Selecione","")+state.cardapios.map(c=>opt(c.id,(mealBy(c.refeicao_id)?.nome||"Refeição")+" · "+money(c.preco),"")).join("")+'</select>')+'<button class="primary">Salvar pedido</button></form>');$("newOrderForm").onsubmit=e=>{e.preventDefault();mutate(()=>request("pedidos",{usuarioId:val("orderPerson"),cardapioId:val("orderMeal")}),"Pedido cadastrado.");};searchPeople();}
async function searchPeople(){try{const d=await request("colaboradores",undefined,api,{busca:val("personSearch")});if($("orderPerson"))$("orderPerson").innerHTML=options(d.registros);}catch(e){toast(e.message);}}
function mealFormData(prefix){const f=new FormData();f.append("restauranteId",val(prefix+"Rest"));f.append("nome",val(prefix+"Name"));f.append("descricao",val(prefix+"Desc"));f.append("preco",val(prefix+"Price"));const photo=$(prefix+"Photo").files[0];if(photo){if(photo.size>5*1024*1024)throw Error("Foto acima de 5 MB.");f.append("foto",photo);}return f;}
function viewMeal(i){const m=mealBy(i);if(!m)return;modal(m.nome,(Number(m.tem_foto)?'<img class="preview" src="'+esc(api.href+"/refeicoes/"+i+"/foto")+'" alt="'+esc(m.nome)+'">':"")+'<p>'+esc(m.descricao)+'</p><p><b>'+money(m.preco)+'</b> • '+esc(restName(m.restaurante_id))+'</p>'+btn("Editar ou anexar foto","editMeal",i,"primary","edit"));}
function openMeals(){modal("Refeições cadastradas",'<div class="formline">'+field("Pesquisar",'<input id="mealSearch" placeholder="Nome da refeição">')+btn("Cadastrar","focusMeals","","primary")+'</div><div id="mealList"></div>');$("mealSearch").oninput=renderMealModal;renderMealModal();}
function renderMealModal(){$("mealList").innerHTML=activeMeals().filter(m=>m.nome.toLowerCase().includes(val("mealSearch").toLowerCase())).map(m=>'<div class="list-row">'+imgMeal(m)+'<span><b>'+esc(m.nome)+'</b><small>'+money(m.preco)+' • '+esc(restName(m.restaurante_id))+'</small></span>'+btn("Editar","editMeal",id(m.id))+'</div>').join("")||empty("Nenhuma refeição encontrada.");}
function focusMeals(){openMealEditor(null);}
function editMeal(i){const m=mealBy(i);if(m)openMealEditor(m);}
function openMealEditor(m){
 const p=m?"editMeal":"meal",i=m?id(m.id):"",rest=m?.restaurante_id||val("weekRest")||currentRest()?.id||"";
 const oldPhoto=m&&Number(m.tem_foto)?'<img src="'+esc(api.href+"/refeicoes/"+i+"/foto")+'" alt="'+esc(m.nome)+'">':'<span>Sem foto cadastrada</span>';
 modal(m?"Editar refeição":"Cadastrar refeição",'<form id="'+p+'Form" class="meal-expanded-form"><div class="meal-editor-grid"><div class="meal-editor-image"><div id="mealEditorPreview" class="meal-editor-preview">'+oldPhoto+'</div>'+field("Foto do prato (opcional)",'<input id="'+p+'Photo" type="file" accept="image/jpeg,image/png,image/webp">')+'<small class="muted">JPG, PNG ou WebP · até 5 MB</small></div><div class="meal-editor-fields">'+field("Restaurante",'<select id="'+p+'Rest" required>'+options(linked(),rest)+'</select>')+field("Nome do prato",'<input id="'+p+'Name" required maxlength="180" value="'+esc(m?.nome||"")+'" placeholder="Ex.: Buchada">')+field("Descrição",'<textarea id="'+p+'Desc" rows="5" maxlength="4000" placeholder="Ingredientes e acompanhamentos">'+esc(m?.descricao||"")+'</textarea>')+field("Preço (R$)",'<input id="'+p+'Price" type="number" min="0" step=".01" required value="'+esc(m?.preco??"")+'">')+'</div></div><div class="meal-editor-footer">'+(m?btn("Desativar refeição","deleteMeal",i,"danger","trash"):"")+'<div class="meal-editor-save">'+btn("Cancelar","closeModal","")+'<button class="primary" type="submit">Salvar refeição</button></div></div></form>',true);
 $(p+"Photo").onchange=()=>{clearMealPreview();const file=$(p+"Photo").files[0],host=$("mealEditorPreview");if(!file){host.innerHTML=oldPhoto;return;}if(file.size>5*1024*1024){toast("Foto acima de 5 MB.");$(p+"Photo").value="";host.innerHTML=oldPhoto;return;}mealPreviewUrl=URL.createObjectURL(file);const img=document.createElement("img");img.src=mealPreviewUrl;img.alt="Prévia da foto";host.replaceChildren(img);};
 $(p+"Form").onsubmit=e=>{e.preventDefault();mutate(()=>request(m?"refeicoes/"+i+"/editar":"refeicoes",mealFormData(p)),m?"Refeição atualizada.":"Refeição cadastrada.");};
}
function deleteMeal(i){if(confirm("Desativar refeição e retirar opções futuras? O histórico será preservado."))mutate(()=>request("refeicoes/"+i+"/excluir",{}),"Refeição desativada.");}
function menuOptions(i){const m=state.cardapios.find(x=>same(x.id,i));if(!m)return;modal("Opção do cardápio",'<form id="menuEdit"><p><b>'+esc(mealBy(m.refeicao_id)?.nome)+'</b></p><div class="formline">'+field("Data",'<input id="menuEditDate" type="date" required value="'+esc(m.data||dateKey(m.dia))+'">')+field("Horário limite",'<input id="menuEditTime" type="time" required value="'+esc(m.hora||"09:30")+'">')+'</div><div class="actions-row"><button class="primary">Salvar</button>'+btn("Remover publicação","removeMenu",i,"danger")+'</div></form>');$("menuEdit").onsubmit=e=>{e.preventDefault();const dia=val("menuEditDate"),hora=val("menuEditTime");mutate(async()=>{await request("cardapios/"+i+"/editar",{dia,hora});$("opDate").value=dia;},"Cardápio atualizado.");};}
function removeMenu(i){if(confirm("Remover esta publicação?"))mutate(()=>request("cardapios/"+i+"/remover",{}),"Publicação removida.");}
function deleteGift(i){if(confirm("Remover esta cortesia?"))mutate(()=>request("mimos/"+i+"/excluir",{}),"Cortesia removida.");}
function closingActions(c){
 const i=id(c.id);
 let buttons=["revisao","aguardando_nf"].includes(c.status)?'<div class="closing-awaiting-documents" role="status">Aguardando nota fiscal e boleto para efetuar o pagamento</div>':"";
 const active=["revisao","aguardando_nf","aguardando_pagamento"].includes(c.status);
 if(Number(c.tem_nf)===1||c.tem_nf==null&&["aguardando_pagamento","pago"].includes(c.status))buttons+=btn("Baixar nota fiscal","downloadNote",i,"primary","download");
 else if(active)buttons+=btn("Anexar nota fiscal","attachNote",i,"primary","clip");
 if(Number(c.tem_boleto)===1)buttons+=btn("Baixar boleto","downloadBoleto",i,"primary","download");else if(active)buttons+=btn("Anexar boleto","attachBoleto",i,"primary","clip");
 if(c.status==="aguardando_pagamento"&&Number(c.tem_boleto)===1&&Number(c.tem_nf)===1)buttons+=btn("Anexar comprovante de pagamento","attachProof",i,"primary","clip");
 if(c.status==="pago")buttons+=btn("Baixar comprovante","getProof",i,"primary","download");
 if(["revisao","aguardando_nf","aguardando_pagamento"].includes(c.status))buttons+=btn("Estornar fechamento","reverseClosing",i,"danger");
 if(c.status==="estornado"){buttons+=btn("Ver estorno","closingDetails",i);if(state.podeHistoricoPrivado)buttons+=btn("Excluir do painel","archiveClosing",i,"danger","trash");}
 return buttons;
}
function closingDetails(i){const c=closeBy(i);if(!c)return;modal("Fechamento #"+i,'<p><b>'+esc(restName(c.restaurante_id))+'</b></p><p>Período: '+dateBR(c.inicio)+' a '+dateBR(c.fim)+' • Total original: <b>'+money(c.total)+'</b></p>'+pill(c.status)+(c.status==="estornado"?'<p>Motivo: '+esc(c.motivo_estorno)+'</p><p>Estornado em '+dateBR(c.estornado_em)+' · Responsável #'+esc(c.estornado_por)+'</p>':"")+'<div class="actions-row">'+closingActions(c)+'</div>');}
function reverseClosing(i){
 const c=closeBy(i);if(!c||busy||!["revisao","aguardando_nf","aguardando_pagamento"].includes(c.status))return;
 const nf=c.status==="aguardando_pagamento";
 modal("Estornar fechamento #"+i,'<p><b>'+esc(restName(c.restaurante_id))+'</b> · '+money(c.total)+'</p><p>O título em aberto será cancelado, os pedidos serão liberados para correção e o histórico ficará preservado. Pagamentos totais ou parciais bloqueiam esta operação.</p><form id="reverseForm">'+field("Motivo obrigatório",'<textarea id="reverseReason" required maxlength="500" rows="3"></textarea>')+(nf?'<label><input type="checkbox" id="nfRegularizada" required> Confirmo que a nota fiscal foi regularizada com o fornecedor. Este estorno interno não cancela a nota fiscal.</label>':"")+'<div class="actions-row"><button type="submit" class="danger">Confirmar estorno</button>'+btn("Voltar","closingDetails",i)+'</div></form>');
 $("reverseForm").onsubmit=e=>{e.preventDefault();const motivo=val("reverseReason").trim();if(!motivo)return toast("Informe o motivo do estorno.");mutate(()=>request("fechamentos/"+id(i)+"/estornar",{motivo,notaRegularizada:!!$("nfRegularizada")?.checked}),"Fechamento estornado. Pedidos liberados.");};
}
const historyLabels={pedidos:"Pedidos",fechamentos:"Fechamentos",estornos:"Estornos",excluidos:"Excluídos"};
let historyPage=1,historyKind="excluidos";
async function privateHistory(kind="excluidos",page=1){
 if(!state.podeHistoricoPrivado)return;
 historyKind=historyLabels[kind]?kind:"excluidos";historyPage=page;
 const token=++historyRequest;
 modal("Histórico da gestão",'<p class="muted">Área privada do administrador geral. Excluídos não aparecem nos painéis operacionais nem no portal do restaurante. Documentos e auditoria são preservados.</p><div class="actions-row">'+Object.entries(historyLabels).map(([k,t])=>btn(t,"historyTab",k,k===historyKind?"primary":"")).join("")+'</div><div id="privateHistoryRows">Consultando...</div>');
 try{
  const d=await request("historico",undefined,api,{tipo:historyKind,pagina:page});
  if(token!==historyRequest||!$("privateHistoryRows"))return;
  if(historyKind==="pedidos")orders=d.registros;
  if(historyKind==="fechamentos")historyClosings=d.registros;
  const rows=d.registros.map(r=>{
   if(historyKind==="pedidos")return '<div class="list-row"><span><b>Pedido #'+esc(r.id)+' · '+esc(r.refeicao)+'</b><small>'+esc(r.colaborador)+' · '+dateBR(r.data)+'</small></span>'+money(r.preco)+pill(r.status)+btn("Detalhes","editOrder",id(r.id))+orderDeleteButton(r)+'</div>';
   if(historyKind==="fechamentos")return '<div class="list-row"><span><b>Fechamento #'+esc(r.id)+' · '+esc(r.restaurante)+'</b><small>'+dateBR(r.inicio)+' a '+dateBR(r.fim)+'</small></span>'+money(r.total)+pill(r.status)+btn("Detalhes","closingDetails",id(r.id))+(r.status==="estornado"?btn("Excluir","archiveClosing",id(r.id),"danger","trash"):"")+'</div>';
   if(historyKind==="estornos")return '<div class="list-row"><span><b>Fechamento #'+esc(r.fechamento_id)+' · '+esc(r.restaurante)+'</b><small>'+esc(r.motivo)+' · '+dateBR(r.criado_em)+' · '+esc(r.responsavel||"Usuário #"+r.usuario_id)+'</small></span>'+money(r.total)+btn("Excluir","archiveClosing",id(r.fechamento_id),"danger","trash")+'</div>';
   return '<div class="list-row"><span><b>'+esc(r.tipo==="pedido"?"Pedido":"Fechamento")+' #'+esc(r.id)+' · '+esc(r.item)+'</b><small>'+esc(r.descricao)+' · '+dateBR(r.data)+' · '+money(r.valor)+'</small><small>Motivo: '+esc(r.motivo)+'</small><small>Excluído em '+dateBR(r.excluido_em)+' · '+esc(r.responsavel||"Usuário #"+r.excluido_por)+'</small></span><span class="pill late">Excluído</span>'+(r.tipo==="fechamento"?btn("Nota fiscal arquivada","archivedNote",id(r.id),"","download"):"")+'</div>';
  }).join("");
  $("privateHistoryRows").innerHTML=(rows||empty("Nenhum registro encontrado."))+'<div class="actions-row">'+(page>1?btn("Anterior","historyPrev"):"")+'<small>Página '+page+'</small>'+(d.mais?btn("Próxima","historyNext"):"")+'</div>';
 }catch(e){if(token===historyRequest&&$("privateHistoryRows"))$("privateHistoryRows").textContent=e.message;}
}
function historyTab(k){privateHistory(k,1);}
function historyPrev(){privateHistory(historyKind,Math.max(1,historyPage-1));}
function historyNext(){privateHistory(historyKind,historyPage+1);}
function reversalHistory(){privateHistory("estornos");}
function archiveClosing(i){
 if(!state.podeHistoricoPrivado||busy)return;
 modal("Excluir fechamento #"+i,'<p>O fechamento estornado desaparecerá da gestão e do portal do restaurante. O registro e documentos ficarão somente no histórico privado. Esta operação não altera pagamentos.</p><form id="archiveClosingForm">'+field("Motivo obrigatório",'<textarea id="archiveReason" required maxlength="500" rows="3"></textarea>')+'<div class="actions-row"><button type="submit" class="danger">Confirmar exclusão</button>'+btn("Voltar","reversalHistory")+'</div></form>');
 $("archiveClosingForm").onsubmit=e=>{e.preventDefault();const motivo=val("archiveReason").trim();if(!motivo)return toast("Informe o motivo da exclusão.");mutate(()=>request("fechamentos/"+id(i)+"/excluir",{motivo}),"Fechamento excluído dos painéis.",()=>privateHistory("excluidos"));};
}
async function archivedNote(i){try{const r=await fetch(api.href+"/historico/fechamentos/"+id(i)+"/nf",{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Não há nota fiscal arquivada.");const url=URL.createObjectURL(await r.blob()),a=document.createElement("a");a.href=url;a.download="nf-arquivada-"+id(i)+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(e){toast(e.message);}}
function approve(i){if(confirm("Aprovar fechamento? O vencimento será no dia 15, conforme a data final do período. O título será liberado para pagamento após receber a NF e o boleto."))mutate(()=>request("fechamentos/"+i+"/aprovar",{}),"Fechamento aprovado. Aguardando NF e boleto.");}
function downloadBoleto(i){return download(i,"boleto");}
function attachBoleto(i){return attachDocument(i,"boleto");}
async function download(i,t){try{const r=await fetch(api.href+"/fechamentos/"+i+"/"+t,{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Documento indisponível.");const url=URL.createObjectURL(await r.blob()),a=document.createElement("a");a.href=url;a.download=t+"-"+i+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(e){toast(e.message);}}
function downloadNote(i){download(i,"nf");}function getProof(i){download(i,"pagamento");}
function attachDocument(i,t){const input=$("attachment");input.value="";input.accept="application/pdf";input.onchange=()=>{const file=input.files[0];if(!file)return;if(file.size>5*1024*1024)return toast("Limite de 5 MB.");const form=new FormData();form.append("arquivo",file);if(t==="pagamento"){if(!confirm("Confirma que o pagamento foi efetivamente realizado?"))return;for(const [key,label] of [["data","Data do pagamento (AAAA-MM-DD)"],["conta","Conta financeira utilizada"],["valor","Valor efetivamente pago (ex.: 150,00)"]]){const v=prompt(label+" — deixe em branco se já baixado integralmente no financeiro.","");if(v===null)return;form.append(key,v);}}mutate(()=>request("fechamentos/"+i+"/"+t,form),t==="nf"?"Nota fiscal anexada.":t==="boleto"?"Boleto anexado.":"Pagamento registrado.");};input.click();}
function attachNote(i){attachDocument(i,"nf");}function attachProof(i){attachDocument(i,"pagamento");}
function renderCharts(){
 const period=val("statusPeriod"),col=period==="all"?"total":period==="week"?"semana":"hoje";
 const counts=groups.map(g=>Number(stats.status.find(x=>x.status===g[0])?.[col]||0)),total=counts.reduce((a,b)=>a+b,0);let at=0;
 const seg=counts.map((n,i)=>{const a=at;at+=total?n/total*100:0;return groups[i][2]+" "+a+"% "+at+"%";});
 $("donut").style.background=total?"conic-gradient("+seg.join(",")+")":"#dce6f0";$("donutTotal").textContent=total;
 $("legend").innerHTML=groups.map((g,i)=>'<button'+attr("chartOrders",g[0])+'><span class="dot" style="background:'+g[2]+'"></span><span>'+esc(g[1])+'</span><b>'+counts[i]+'</b><span>'+(total?Math.round(counts[i]/total*100):0)+'%</span></button>').join("");
 const days=Number(val("costPeriod")),dates=[],values=[];for(let i=days-1;i>=0;i--){const d=new Date(val("opDate")+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-i);const key=d.toISOString().slice(0,10);dates.push(key);values.push(Number(stats.custos.find(x=>x.dia===key)?.total||0));}
 const max=Math.max(100,Math.ceil(Math.max(...values)/100)*100);
 $("chart").innerHTML='<div class="axis">'+[4,3,2,1,0].map(i=>'<span>'+Math.round(max*i/4).toLocaleString("pt-BR")+'</span>').join("")+'</div>'+values.map((v,i)=>'<button class="bar" style="--h:'+Math.max(2,v/max*100)+'%" title="'+esc(dateBR(dates[i])+": "+money(v))+'"'+attr("costDetails",dates[i])+'><em>'+money(v)+'</em>'+((days<=7||i%Math.ceil(days/7)===0||i===days-1)?'<small>'+dateBR(dates[i]).slice(0,5)+'</small>':"")+'</button>').join("");
}
function chartOrders(s){openOrders(s,val("statusPeriod"));}function costDetails(d){const v=stats.custos.find(x=>x.dia===d)?.total||0;modal("Evolução de custos",'<p>Data: '+dateBR(d)+'</p><p>Custo previsto: <b>'+money(v)+'</b></p>'+btn("Ver pedidos da data","openCostDay",d,"primary"));}
function openCostDay(d){$("opDate").value=d;closeModal();refresh();}
const actions={openDailyOperations,restaurantAccount,newSupplier,editSupplier,openAccess,openSuppliers,openOrders,openMealSchedule,openReceipts,openMeals,openWeeklyEditor,focusPanel,closeModal,refresh,selectRest,selectRestModal,savePerms,viewLink,newLink,revoke,contact,previewRest,copyValue,supplierDirectory,searchSuppliers,supplierPrev,supplierNext,linkSupplier,unlinkSupplier,newOrder,searchPeople,editOrder,advanceOrder,deleteOrder,excludeOrder,cancelDayBulk,excludeDayBulk,clearDayBulk,viewMeal,editMeal,deleteMeal,focusMeals,menuOptions,removeMenu,deleteGift,closingDetails,reverseClosing,reversalHistory,privateHistory,historyTab,historyPrev,historyNext,archiveClosing,archivedNote,approve,downloadNote,downloadBoleto,getProof,attachNote,attachBoleto,attachProof,chartOrders,costDetails,openCostDay};
document.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(!b||b.disabled)return;const fn=actions[b.dataset.action];if(fn){e.preventDefault();fn(b.dataset.arg||"");}});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal();if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-action]:not(button)")){e.preventDefault();actions[e.target.dataset.action]?.(e.target.dataset.arg||"");}});
$("modalBack").addEventListener("click",e=>{if(e.target===$("modalBack"))closeModal();});
$("statusPeriod").onchange=$("costPeriod").onchange=renderCharts;$("opDate").onchange=refresh;

$("menuForm").onsubmit=e=>{e.preventDefault();const dia=val("menuDate");mutate(async()=>{await request("cardapios",{refeicaoId:val("menuMeal"),dia,hora:val("menuTime")});$("opDate").value=dia;},"Opção publicada.",null);};
$("giftForm").onsubmit=e=>{e.preventDefault();const dia=val("giftDate");mutate(async()=>{await request("mimos",{dia,nome:val("giftName"),descricao:val("giftDesc"),quantidade:Number(val("giftQty"))});$("giftName").value="";$("giftDesc").value="";$("opDate").value=dia;},"Cortesia publicada.",null);};
$("financeForm").onsubmit=e=>{e.preventDefault();const inicio=val("finStart"),fim=val("finEnd");if(inicio>fim)return toast("Período inválido.");if(confirm("Gerar fechamento das refeições entregues neste período?"))mutate(()=>request("fechamentos",{restauranteId:val("finRest"),inicio,fim}),"Fechamento gerado.",null);};
for(const i of ["opDate","menuDate","giftDate","finStart","finEnd"])$(i).value=today();
$("hero").src=ASSETS.hero;icons();refresh();
