"use strict";
const $=id=>document.getElementById(id);
const api=new URL("api/alimentacao-fornecedor",location.href);
const storageKey="rp.alimentacao.restaurante.token";
const fragment=new URLSearchParams(location.hash.slice(1));
let closingDetailSequence=0;
let summarySequence=0,financialSummary=null,summaryPage=1,summaryRange=null,closingTab='aberto';
let token="",busy=false,generation=0,state=null,filter="all",mealFilter="",search="",toastTimer,photoVersion=0;
let lastDashboardSnapshot=null, autoRefreshRunning=false;
const AUTO_REFRESH_INTERVAL_MS=10000;
try{token=fragment.has("acesso")?fragment.get("acesso"):(sessionStorage.getItem(storageKey)||"");}catch{token=fragment.get("acesso")||"";}
const states={
 reg:{label:"Registrado",icon:"chef",action:"Marcar como visualizado",next:"visualizado",event:"Pedido registrado"},
 seen:{label:"Visualizado",icon:"eye",action:"Iniciar produção",next:"producao",event:"Pedido visualizado"},
 prep:{label:"Em preparo",icon:"chef",action:"Marcar como pronto",next:"pronto",event:"Produção iniciada"},
 ready:{label:"Pronto",icon:"check-circle",action:"Marcar em transporte",next:"transporte",event:"Pedido pronto"},
 trans:{label:"Aguardando entrega",icon:"truck",action:"Ver detalhes",event:"Aguardando entrega"},
 del:{label:"Entregue",icon:"truck",action:"Ver detalhes",event:"Pedido entregue"}
};
const statusMap={registrado:"reg",visualizado:"seen",producao:"prep",pronto:"ready",transporte:"trans",entregue:"del"};
const finLabels={revisao:"Em revisão",aguardando_nf:"Aguardando nota fiscal do restaurante",aguardando_pagamento:"Aguardando pagamento",pago:"Pagamento realizado",estornado:"Estornado"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const id=v=>/^[1-9][0-9]{0,18}$/.test(String(v))?String(v):"";
const money=v=>Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const dateBr=v=>String(v||"").slice(0,10).split("-").reverse().join("/");
const timeBr=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"—":d.toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit"});};
const same=(a,b)=>String(a)===String(b);
const shortName=v=>{const a=String(v??'').trim().split(/\s+/).filter(Boolean);return a.length>1?a[0]+' '+a.at(-1):a[0]||'—';};
const empty=t=>'<p class="empty">'+esc(t)+'</p>';
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),5000);}
function sync(text,kind=""){ $("syncStatus").textContent=text;document.querySelector(".sync").className="sync "+kind;}
function preserve(){try{sessionStorage.setItem(storageKey,token);history.replaceState(null,"",location.pathname+location.search);}catch{}}
let catalogUnmount=null;
function signedOut(message=""){catalogUnmount?.();catalogUnmount=null;$("restaurantCatalog").replaceChildren();$("restaurantCatalogPanel").hidden=true;generation++;photoVersion++;summarySequence++;financialSummary=null;summaryPage=1;summaryRange=null;closingTab="aberto";state=null;lastDashboardSnapshot=null;token="";busy=false;try{sessionStorage.removeItem(storageKey);}catch{}history.replaceState(null,"",location.pathname+location.search);closeModal();$("dashboard").classList.add("hidden");$("heroBottom").classList.add("hidden");$("signedOut").classList.remove("hidden");$("restaurantName").textContent="Rodrinox Pro";$("operationDate").textContent="—";document.title="Portal do Restaurante | Rodrinox Pro";$("credential").value="";$("loginMessage").textContent=message;for(const i of ["metrics","legend","steps","mealList","orderRows","activities","closingList","dailyList","periodOrderRows"])$(i).replaceChildren();}
async function request(path="",body,raw=false){
 const current=token,g=generation,form=body instanceof FormData;
 const r=await fetch(api.href+(path?"/"+path:""),{credentials:"omit",cache:"no-store",headers:{Authorization:"Bearer "+current,"X-Portal":"1",...(body===undefined||form?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{method:"POST",body:form?body:JSON.stringify(body)})});
 if(g!==generation)throw Error("Sessão alterada.");
 if(r.status===401){signedOut("Credencial inválida ou expirada. Solicite o link completo à Rodrinox Pro.");throw Error("Acesso expirado.");}
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.erro||(r.status===403?"Operação não liberada para este restaurante.":"Não foi possível concluir a operação ("+r.status+")."));}
 return raw?r.blob():r.json();
}
async function load(preloaded){
 const g=generation,d=preloaded||await request();if(g!==generation)return;
 lastDashboardSnapshot=JSON.stringify(d);
 state={...d,orders:(d.pedidos||[]).filter(o=>statusMap[o.status]).map(o=>({id:o.id,name:o.colaborador,meal:o.refeicao,mealId:o.refeicao_id,photo:Boolean(Number(o.tem_foto)),status:statusMap[o.status],date:o.dia||d.dia,price:o.preco,created:o.criado_em,automatico:!!Number(o.automatico)})),activities:(d.eventos||[]).filter(e=>statusMap[e.status]),closings:d.fechamentos||[]};
 preserve();$("signedOut").classList.add("hidden");$("dashboard").classList.remove("hidden");$("heroBottom").classList.remove("hidden");
 $("restaurantName").textContent=d.restaurante.toLocaleUpperCase("pt-BR");$("operationDate").textContent=dateBr(d.dia);document.title="Portal do Restaurante | "+d.restaurante;
 if(!$("start").value)$("start").value=d.dia;if(!$("end").value)$("end").value=d.dia;$("start").max=$("end").max=d.dia;
 $("lastUpdate").textContent="Última atualização: "+new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
 catalogUnmount?.();catalogUnmount=null;financialSummary=null;render();loadSummary(summaryPage);sync("Dados atualizados.");
}
async function autoRefresh(){
 // Pausa em abas ocultas e durante edições/pagamentos. Nunca recarrega o documento.
 if(!token||!state||busy||autoRefreshRunning||document.hidden||$("modal")?.open)return;
 const g=generation;
 autoRefreshRunning=true;
 try{
  const updated=await request();
  if(g!==generation||!state||busy)return;
  const snapshot=JSON.stringify(updated);
  if(snapshot!==lastDashboardSnapshot){
   await load(updated);
  }else{
   $("lastUpdate").textContent="Última atualização: "+new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
   sync("Dados atualizados.");
  }
 }catch(e){
  if(g===generation&&state)sync("Sem conexão. Nova tentativa automática em 10 segundos.","error");
 }finally{autoRefreshRunning=false;}
}
setInterval(autoRefresh,AUTO_REFRESH_INTERVAL_MS);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)autoRefresh();});
async function operate(fn=async()=>{},message="Dados atualizados.",close=false){if(busy)return;busy=true;const g=generation;sync("Atualizando...","loading");$("refresh").disabled=true;try{await fn();if(g!==generation)return;if(close)closeModal();await load();if(g===generation)toast(message);}catch(e){if(g===generation){sync("Falha na atualização","error");if(!state)$("loginMessage").textContent=e.message;toast(e.message);}}finally{if(g===generation)busy=false;$("refresh").disabled=false;}}
function statusHTML(s){const st=states[s];return st?'<span class="status '+s+'">'+icon(st.icon)+esc(st.label)+'</span>':"";}
function cutoffLabel(){const [h,m]=String(state?.fechamentoHorario||"09:00").split(":");return Number(h)+"h"+(m&&m!=="00"?m:"");}
function count(s){return state.orders.filter(o=>o.status===s).length;}
function setFilter(s="all",meal=""){if(!state?.podePedidos)return;filter=s;mealFilter=meal;search="";$("search").value="";$("statusFilter").value=["all","reg","seen","prep","ready","trans","del"].includes(s)?s:"all";$("tools").classList.add("visible");renderOrders();renderMetrics();$("ordersPanel").scrollIntoView({behavior:"smooth",block:"nearest"});}
function renderMetrics(){
 const total=state.orders.length,del=count("del"),prep=count("prep"),ready=count("ready"),reg=count("reg")+count("seen"),trans=count("trans");
 const metrics=[["Pedidos do dia",total,"cart","#ff8500","#def1ff","#0067bf","all"],["Em produção",prep,"chef","#ff8500","#fff0df","#ff8500","prep"],["Prontos",ready,"check-circle","#119c24","#dff5df","#008b13","ready"],["Entregues",del,"truck","#0077c5","#dcefff","#0069b8","del"]];
 $("metrics").innerHTML=metrics.map(([label,val,ic,ac,tint,col,f])=>'<button class="metric '+(filter===f&&f!=="all"?"filter-active":"")+'" style="--accent:'+ac+';--tint:'+tint+';--iconcolor:'+col+'" data-filter="'+f+'"><span class="metric-icon">'+icon(ic)+'</span><span><span class="metric-label">'+label+'</span><span class="metric-num">'+val+'</span></span></button>').join("");
 const percent=n=>total?Math.round(n/total*100):0,p=percent(del);$("pct").textContent=p+"%";$("donut").style.background="conic-gradient(#0078c5 0% "+p+"%,#d3dce7 "+p+"% 100%)";$("donut").setAttribute("aria-label",p+"% dos pedidos entregues");
 const legends=[["Registrado",reg,"#a5b3c7","pending"],["Em preparo",prep,"#ff8300","prep"],["Pronto",ready,"#139c23","ready"],...(trans?[["Aguardando entrega",trans,"#7763bf","trans"]]:[]),["Entregue",del,"#0067bd","del"]];
 $("legend").innerHTML=legends.map(([t,n,c,f])=>'<button data-filter="'+f+'"><span class="legend-name"><span class="dot" style="background:'+c+'"></span>'+t+'</span><small>'+n+' ('+percent(n)+'%)</small></button>').join("");
 const outstanding=state.orders.filter(o=>o.status!=="del"),stage=outstanding.length?Math.min(...outstanding.map(o=>({reg:0,seen:0,prep:1,ready:2,trans:2}[o.status]))):total?3:-1;
 const steps=[["Registrado","Pedido recebido","check","pending"],["Em preparo","Em produção","chef","prep"],["Pronto","Aguardando entrega","check","ready"],["Entregue","Finalizado","truck","del"]];
 $("steps").innerHTML=steps.map(([t,sub,ic,f],i)=>'<button data-filter="'+f+'" class="step '+(i<stage?"done":i===stage?(stage===3||stage===0?"done":"active"):"")+'"><span class="step-icon">'+icon(ic)+'</span><strong>'+t+'</strong><small>'+sub+'</small></button>').join("");
}
function renderOrders(){
 const rows=state.orders.filter(o=>(filter==="all"||(filter==="pending"?["reg","seen"].includes(o.status):o.status===filter))&&(!mealFilter||same(o.mealId||o.meal,mealFilter))&&(!search||(o.name+" "+o.meal).toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"))));
 $("filterNote").textContent=mealFilter?state.orders.find(o=>same(o.mealId||o.meal,mealFilter))?.meal||"":filter==="pending"?"Registrados / visualizados":filter!=="all"?states[filter]?.label||"":"";
 $("orderRows").innerHTML=rows.length?rows.map(o=>'<tr><td><span class="person"><span class="avatar">'+icon("user")+'</span>'+esc(o.name)+'</span></td><td><span class="food-cell">'+icon("utensils")+esc(o.meal)+'</span>'+(o.automatico?'<small class="auto-order-marker">Padrão automático · 8h</small>':"")+'</td><td>1</td>'+(state.podeFinanceiro?'<td>'+money(o.price)+'</td>':'')+'<td>'+esc(timeBr(o.created))+'</td><td>'+statusHTML(o.status)+'</td><td><button class="action-btn '+(states[o.status].next?"primary":"")+'" data-action="'+(states[o.status].next?"advance":"details")+'" data-id="'+id(o.id)+'">'+icon(states[o.status].next?"check":"eye")+states[o.status].action+'</button></td></tr>').join(""):'<tr><td colspan="'+(state.podeFinanceiro?7:6)+'" class="empty">Nenhum pedido encontrado.</td></tr>';
}
function renderMeals(){
 const groups=new Map();for(const o of state.orders){const k=String(o.mealId||o.meal),g=groups.get(k);if(g)g.n++;else groups.set(k,{...o,n:1});}
 const ver=++photoVersion;
 $("mealList").innerHTML=[...groups].map(([k,m])=>'<button class="meal" data-meal="'+esc(k)+'">'+(m.photo?'<span class="photo-empty" data-photo="'+id(m.mealId)+'">'+icon("utensils")+'</span>':(Object.hasOwn(photos,m.meal)?'<img src="'+photos[m.meal]+'" alt="Imagem ilustrativa de '+esc(m.meal)+'">':'<span class="photo-empty">'+icon("utensils")+'</span>'))+'<span><strong>'+esc(m.meal)+'</strong><span class="count-pill">'+m.n+' '+(m.n===1?"unidade":"unidades")+'</span>'+(!m.photo&&Object.hasOwn(photos,m.meal)?'<small class="meal-photo-note">Imagem ilustrativa</small>':"")+'</span></button>').join("")||empty("Nenhum pedido nesta data.");
 for(const m of groups.values())if(m.photo&&id(m.mealId))request("pedidos/foto/"+id(m.mealId),undefined,true).then(blob=>{if(ver!==photoVersion)return;const reader=new FileReader();reader.onload=()=>{if(ver!==photoVersion)return;const el=$("mealList").querySelector('[data-photo="'+id(m.mealId)+'"]');if(el){const image=document.createElement("img");image.src=String(reader.result);image.alt=m.meal;el.replaceWith(image);}};reader.readAsDataURL(blob);}).catch(()=>{});
}
function renderActivities(){
 $("activities").innerHTML=state.activities.slice(0,4).map(a=>{const o=state.orders.find(o=>same(o.id,a.pedido_id)),s=statusMap[a.status],col=["prep","ready"].includes(s)?"#ff8300":"#0078c5",tint=col==="#ff8300"?"#fff0df":"#e1f1fe";if(!o)return "";return '<div class="activity" role="button" tabindex="0" data-action="details" data-id="'+id(o.id)+'" style="--ac:'+col+';--at:'+tint+'"><span class="activity-icon">'+icon(s==="reg"?"file":states[s].icon)+'</span><div class="activity-main"><strong>'+states[s].event+'</strong><p>'+esc(o.name)+' — '+esc(o.meal)+'</p></div><time>'+esc(timeBr(a.criado_em))+'</time></div>';}).join("")||empty("Nenhuma atividade registrada.");
}
function documentButton(label,t,i,action){return '<button class="primary invoice-btn" data-action="'+action+'" data-id="'+id(i)+'" data-tipo="'+t+'">'+icon(action==="upload"?"file":"download")+label+'</button>';}
function closingPresentation(c,p){
 const estornado=c.status==="estornado",pago=c.status==="pago";
 const temNf=Number(c.tem_nf)===1,temBoleto=Number(c.tem_boleto)===1;
 const temComprovante=Number(c.tem_comprovante)===1;
 const due=p?.vencimento||null;
 const result=(label,message,kind,anexar=false)=>({label,message,kind,temNf,temBoleto,temComprovante,anexar,due});
 if(estornado)return result("Estornado","Este fechamento foi estornado.","estornado");
 if(pago)return result("Pagamento realizado","Pagamento concluído pela Rodrinox.","pago");
 // Fechamentos legados em revisão já podem enviar documentos diretamente.
 if(!temNf&&!temBoleto)return result("Aguardando nota fiscal e boleto","Para a Rodrinox efetuar o pagamento, envie a nota fiscal e o boleto bancário.","nf",true);
 if(!temNf)return result("Aguardando nota fiscal do restaurante","Para a Rodrinox efetuar o pagamento, envie a nota fiscal.","nf",true);
 if(!temBoleto)return result("Aguardando boleto","Nota fiscal recebida. Envie o boleto bancário para a Rodrinox efetuar o pagamento.","nf",true);
 if(p?.quitado)return result("Aguardando comprovante","Baixa financeira registrada. Aguardando o comprovante da Rodrinox.","aberto");
 const prazo=due?"Aguarde. O pagamento será realizado até "+due+".":"Aguarde o pagamento da Rodrinox até o dia 15, conforme o vencimento do fechamento.";
 return result(p?.valor>0?"Pagamento parcial":"Aguardando pagamento","Nota fiscal e boleto recebidos. "+prazo,"aberto");
}
function closingDocuments(c,v){
 const doc=(sent,kind,label,confirmation)=>sent?'<div class="nf-document-stack"><span class="nf-sent-status">'+icon("check-circle")+'<span>'+confirmation+'</span></span>'+documentButton("Baixar "+label,kind,c.id,"download")+'</div>':v.anexar?'<div class="nf-document-stack"><span class="nf-waiting-status">'+icon("clock")+'<span>'+(kind==='nf'?'Nota fiscal ainda não enviada':'Boleto ainda não enviado')+'</span></span>'+documentButton("Anexar "+label,kind,c.id,"upload")+'</div>':"—";
 const nf=doc(v.temNf,"nf","nota fiscal","Nota fiscal já enviada para Rodrinox");
 const boleto=doc(v.temBoleto,"boleto","boleto","Boleto já enviado para Rodrinox");
 const comprovante=v.temComprovante?documentButton("Baixar comprovante","pagamento",c.id,"download"):"—";
 return {nf,boleto,comprovante};
}
function closingStatusHtml(v){return '<span class="pay '+(v.kind==="pago"?"paid":v.kind==="revisao"?"review":v.kind==="nf"?"nf-pending":"")+'">'+esc(v.label)+'</span><small class="closing-guidance '+(v.kind==="nf"?"nf-guidance":"")+'">'+esc(v.message)+'</small>';}
function renderClosings(){
 if(!state?.podeFinanceiro)return;
 const data=financialSummary,totals=data?.fechamentoTotais;
 $("countPaid").textContent=totals?String(totals.pagos):"—";$("countOpen").textContent=totals?String(totals.abertos):"—";
 const status=c=>c.status==="estornado"?"estornado":c.status==="pago"?"pago":"aberto";
 for(const [key,tab] of [["pago","tabPaid"],["aberto","tabOpen"],["estornado","tabReversed"],["todos","tabAll"]])$(tab).setAttribute("aria-pressed",String(closingTab===key));
 const rows=state.closings.filter(c=>closingTab==="todos"||status(c)===closingTab);
 $("closingList").innerHTML=rows.map(c=>{
  const p=data?.pagamentos?.[c.id],v=closingPresentation(c,p),docs=closingDocuments(c,v);
  const number=state.podePedidos?'<button type="button" class="closing-detail-link" data-action="closing-details" data-id="'+id(c.id)+'" aria-label="Ver marmitas do fechamento '+esc(c.id)+'">Fechamento #'+esc(c.id)+' '+icon("eye")+'</button>':'<strong>Fechamento #'+esc(c.id)+'</strong>';
  return '<tr><td>'+number+'<small>'+dateBr(c.inicio)+' a '+dateBr(c.fim)+'</small>'+(state.podePedidos?'<small>Clique para ver as marmitas</small>':"")+'</td><td>'+esc(c.quantidade??p?.quantidade??"—")+'</td><td><strong>'+money(c.total)+'</strong></td><td>'+(p?'<span class="finance-label paid">Pago: '+money(p.valor)+'</span><small>Saldo: '+money(p.aberto)+'</small>':"—")+'</td><td>'+closingStatusHtml(v)+(p?.vencimento?'<small>Vencimento: '+esc(p.vencimento)+'</small>':"")+(p?.data?'<small>Pagamento: '+esc(p.data)+'</small>':"")+'</td><td>'+docs.nf+'</td><td>'+docs.boleto+'</td><td>'+docs.comprovante+'</td></tr>';
 }).join("")||'<tr><td colspan="8" class="empty">Nenhum fechamento nesta aba.</td></tr>';
}
async function closingDetails(i,page=1){
 if(!state?.podeFinanceiro||!state.podePedidos||!id(i))return;
 const c=state.closings.find(x=>same(x.id,i));if(!c)return;
 const seq=++closingDetailSequence,g=generation;
 modal('<h2>Fechamento #'+esc(i)+'</h2><p id="closingDetailLoading" role="status">Consultando as marmitas vinculadas…</p><div class="modal-buttons"><button data-close>Fechar</button></div>');
 try{
  const d=await request("fechamentos/"+id(i)+"/detalhes?"+new URLSearchParams({pagina:page}));
  if(g!==generation||seq!==closingDetailSequence||!$("modal").open||!$("closingDetailLoading"))return;
  const f={...c,...d.fechamento},p=financialSummary?.pagamentos?.[i],v=closingPresentation(f,p),docs=closingDocuments(f,v);
  const items=d.pedidos.map(o=>'<tr><td>'+dateBr(o.dia)+'</td><td>'+esc(shortName(o.colaborador))+'</td><td>'+esc(o.refeicao)+'</td><td>1</td><td>'+money(o.preco)+'</td></tr>').join("");
  const body=f.status==="estornado"?'<p>Os pedidos foram desvinculados neste estorno. Não há marmitas atualmente vinculadas.</p>':'<div class="table-wrap closing-detail-table"><table><thead><tr><th>Data</th><th>Colaborador</th><th>Prato</th><th>Qtd.</th><th>Valor</th></tr></thead><tbody>'+(items||'<tr><td colspan="5" class="empty">Nenhuma marmita vinculada.</td></tr>')+'</tbody></table></div>';
  modal('<div class="closing-detail-view"><h2>Fechamento #'+esc(i)+'</h2><p>'+dateBr(f.inicio)+' a '+dateBr(f.fim)+'</p><div class="closing-detail-summary"><div><small>Marmitas vinculadas</small><strong>'+esc(d.quantidade)+'</strong></div><div><small>Valor total do fechamento</small><strong>'+money(f.total)+'</strong></div></div><div class="closing-detail-status">'+closingStatusHtml(v)+'</div>'+body+'<div class="period-page">'+(page>1?'<button type="button" data-action="closing-details" data-id="'+id(i)+'" data-page="'+(page-1)+'">Anterior</button>':"")+'<span>Página '+page+'</span>'+(d.mais?'<button type="button" data-action="closing-details" data-id="'+id(i)+'" data-page="'+(page+1)+'">Próxima</button>':"")+'</div><div class="modal-buttons">'+(docs.nf==="—"?"":docs.nf)+(docs.boleto==="—"?"":docs.boleto)+(docs.comprovante==="—"?"":docs.comprovante)+'<button data-close>Fechar</button></div></div>');
 }catch(e){if(g===generation&&seq===closingDetailSequence&&$("modal").open&&$("closingDetailLoading"))$("closingDetailLoading").textContent=e.message;}
}
for(const [key,tab] of [["pago","tabPaid"],["aberto","tabOpen"],["estornado","tabReversed"],["todos","tabAll"]])$(tab).onclick=()=>{closingTab=key;renderClosings();};
function render(){
 if(state){const panel=$("restaurantCatalogPanel");panel.hidden=!state.podeCardapio;if(state.podeCardapio){if(!catalogUnmount)catalogUnmount=window.AlimentacaoSemanal.mount($("restaurantCatalog"),{request:(path,body,raw)=>request("catalogo"+(path?"/"+path:""),body,raw),editar:true,restaurantName:state.restaurante});}else{catalogUnmount?.();catalogUnmount=null;$("restaurantCatalog").replaceChildren();}}
 renderQuickSummary();
 if(!state)return;const p=Boolean(state.podePedidos),f=Boolean(state.podeFinanceiro);
 $("metrics").hidden=!p;document.querySelector(".upper").hidden=!p;$("ordersPanel").hidden=!p;document.querySelector(".activities").hidden=!p;$("allOrders").hidden=!p;document.querySelector(".finance").hidden=!f;$("closingForm").hidden=!f||!state.podeFechar;document.querySelector(".lower").hidden=!p;document.querySelectorAll("[data-fin-col]").forEach(el=>el.hidden=!f);
 if(p){renderMetrics();renderOrders();renderMeals();renderActivities();}else for(const i of ["metrics","legend","steps","mealList","orderRows","activities"])$(i).replaceChildren();
 if(f)renderClosings();else $("closingList").replaceChildren();
}
function renderQuickSummary(){
 if(!state)return;
 const p=!!state.podePedidos,f=!!state.podeFinanceiro;
 $("summaryPanel").hidden=!p&&!f;$("periodPanel").hidden=!p&&!f;
 for(const id of ["dailyListPanel","summaryToday","summaryDelivered","summaryPeriod","closeDaily","batchText"])$(id).hidden=!p;
 for(const id of ["summaryTodayOpen","summaryPaidCount","summaryOpenCount","summaryOpen","summaryPaid"])$(id).hidden=!f;
 $("summaryForm").hidden=!p&&!f;
 $("summaryTodayValue").textContent=String(state.orders.length);
 $("summaryDeliveredValue").textContent=String(count("del"));
 $("dailyList").innerHTML=state.orders.map(o=>'<div class="daily-line"><span><b>'+esc(shortName(o.name))+'</b> — '+esc(o.meal)+'</span><small>1 un. · '+esc(states[o.status]?.label||"")+'</small></div>').join("")||empty("Nenhum pedido hoje.");
 const pending=state.orders.filter(o=>["reg","seen","prep","ready"].includes(o.status));
 const antesDasNove=state.fechamentoHorarioAtivo!==false&&state.fechamentoLiberado===false;
 const aviso=state.avisoFechamento||"Você pode fechar os pedidos a partir das 9h da manhã. Os colaboradores ainda estão escolhendo suas marmitas.";
 $("batchText").textContent=antesDasNove?aviso:pending.length?pending.length+" pedido(s) para confirmar em lote. Após fechar, ficarão aguardando entrega.":count("trans")?count("trans")+" pedido(s) aguardando confirmação da Rodrinox.":"Nenhum pedido pendente de fechamento operacional.";
 $("closeDaily").disabled=!pending.length&&!antesDasNove;
 $("closeDaily").classList.toggle("cutoff-locked",antesDasNove);
 $("closeDaily").removeAttribute("aria-disabled");
 $("closeDaily").dataset.locked=String(antesDasNove);
 $("closeDaily").setAttribute("aria-describedby","closeScheduleNote");
 $("closeDaily").title=antesDasNove?aviso:"Fechar os pedidos para entrega";
 if($("closeScheduleNote")){
   $("closeScheduleNote").textContent=state.fechamentoHorarioAtivo===false?"✓ Fechamento livre · sem restrição de horário.":antesDasNove?"🔒 Fechamento liberado a partir das "+cutoffLabel()+". A lista ainda está recebendo as escolhas dos colaboradores.":"✓ Horário de fechamento liberado (a partir das "+cutoffLabel()+").";
   $("closeScheduleNote").classList.toggle("locked",antesDasNove);
 }

 if(!f||!p){$("periodOrders").hidden=true;$("periodOrderRows").replaceChildren();}
}
async function loadSummary(page=1){
 if(!state||!state.podePedidos&&!state.podeFinanceiro)return;
 const g=generation,seq=++summarySequence,start=$("summaryStart"),end=$("summaryEnd");
 if(!start.value)start.value=state.dia.slice(0,7)+"-01";
 if(!end.value)end.value=state.dia;
 start.max=end.max=state.dia;
 const range=start.value+"|"+end.value;
 if(range!==summaryRange)page=1;
 summaryRange=range;summaryPage=page;
 for(const id of ["summaryPeriodValue","summaryOpenValue","summaryPaidValue","summaryPaidCountValue","summaryOpenCountValue","summaryTodayOpenValue"])$(id).textContent="—";
 $("summaryTodayOpenCount").textContent="";$("periodOrderRows").replaceChildren();$("periodOrders").hidden=true;$("allocationNote").hidden=true;
 financialSummary=null;renderClosings();
 if(!start.value||!end.value||start.value>end.value||end.value>state.dia){$("summaryError").textContent="Período inválido.";return;}
 $("summaryError").textContent="Consultando resumo…";
 try{
  const d=await request("resumo?"+new URLSearchParams({inicio:start.value,fim:end.value,pagina:page}));
  if(g!==generation||seq!==summarySequence||!state)return;
  if(state.podePedidos)$("summaryPeriodValue").textContent=String(d.quantidade??"—");
  if(state.podeFinanceiro&&d.financeiro){
   financialSummary=d.financeiro;const period=d.financeiro.periodo,day=d.financeiro.hoje;
   if(period){$("summaryOpenValue").textContent=money(period.valorAberto);$("summaryPaidValue").textContent=money(period.valorPago);$("summaryPaidCountValue").textContent=String(period.pagos);$("summaryOpenCountValue").textContent=String(period.abertos);}
   if(day){$("summaryTodayOpenValue").textContent=money(day.valorAberto);$("summaryTodayOpenCount").textContent=day.abertos+" marmita(s) com pagamento pendente";}
   $("allocationNote").hidden=!(period?.rateio||day?.rateio);
   if(state.podePedidos&&Array.isArray(d.financeiro.pedidos)){
    $("periodOrders").hidden=false;
    $("periodOrderRows").innerHTML=d.financeiro.pedidos.map(p=>'<tr><td>'+dateBr(p.dia)+'</td><td>'+esc(shortName(p.colaborador))+' — '+esc(p.refeicao)+'</td><td>1</td><td>'+money(p.preco)+'</td><td><span class="finance-label '+(p.situacao==="pago"?"paid":"open")+'">'+(p.situacao==="pago"?"Pago":p.situacao==="parcial"?"Fechamento parcialmente pago":"Em aberto")+'</span></td></tr>').join("")||'<tr><td colspan="5" class="empty">Nenhum pedido entregue neste período.</td></tr>';
    $("periodPage").textContent="Página "+page;$("periodPrev").disabled=page===1;$("periodNext").disabled=!d.financeiro.mais;
   }
   renderClosings();
  }
  $("summaryError").textContent="";
 }catch(e){if(g===generation&&seq===summarySequence)$("summaryError").textContent="Resumo indisponível: "+e.message;}
}
$("summaryForm").onsubmit=e=>{e.preventDefault();loadSummary(1);};
$("periodPrev").onclick=()=>loadSummary(Math.max(1,summaryPage-1));
$("periodNext").onclick=()=>loadSummary(summaryPage+1);
$("closeDaily").onclick=()=>{
 if(busy||!state?.podePedidos)return;
 if(state.fechamentoHorarioAtivo!==false&&state.fechamentoLiberado===false){
   modal('<h2>Fechamento ainda bloqueado</h2><p>'+esc(state.avisoFechamento||"Você pode fechar os pedidos a partir das 9h da manhã. Os colaboradores ainda estão escolhendo suas marmitas.")+'</p><p>Horário de liberação: <strong>'+esc(cutoffLabel())+' (São Paulo)</strong>.</p><div class="modal-buttons"><button data-close>Entendi</button></div>');
   return;
 }
 const pending=state.orders.filter(o=>["reg","seen","prep","ready"].includes(o.status));
 if(!pending.length)return;
 if(pending.length>500)return toast("Limite de 500 pedidos por operação.");
 modal('<h2>Fechar pedidos do dia</h2><p>Confirmar '+pending.length+' marmita(s) para preparo e entrega? A Rodrinox registrará o recebimento físico. Novos pedidos poderão ser fechados separadamente.</p><div class="modal-buttons"><button data-close>Cancelar</button><button class="primary" id="confirmDaily">Confirmar pedidos</button></div>');
 $("confirmDaily").onclick=()=>operate(()=>request("pedidos/fechar-dia",{ids:pending.map(o=>o.id)}),"Pedidos fechados. Aguardando entrega.",true);
};
function modal(html){$("modalContent").innerHTML=html;if(!$("modal").open)$("modal").showModal();}
function closeModal(){closingDetailSequence++;if($("modal").open)$("modal").close();$("modalContent").replaceChildren();}
function details(i){const o=state?.orders.find(x=>same(x.id,i));if(!o)return;const h=state.activities.filter(x=>same(x.pedido_id,i)).slice().reverse();modal('<h2>Detalhes do pedido #'+esc(i)+'</h2><div class="modal-row"><span>Colaborador</span><strong>'+esc(o.name)+'</strong></div><div class="modal-row"><span>Refeição</span><strong>'+esc(o.meal)+'</strong></div><div class="modal-row"><span>Data</span><strong>'+dateBr(o.date)+'</strong></div>'+(state.podeFinanceiro&&o.price!=null?'<div class="modal-row"><span>Valor</span><strong>'+money(o.price)+'</strong></div>':'')+'<div class="modal-row"><span>Status</span>'+statusHTML(o.status)+'</div><h3>Histórico de evolução</h3><div class="modal-history">'+(h.map(x=>'<div>'+icon("clock")+' <strong>'+esc(timeBr(x.criado_em))+'</strong> — '+states[statusMap[x.status]].event+'</div>').join("")||empty("Nenhum evento registrado."))+'</div>'+(o.status==="trans"?'<p>A confirmação de entrega é feita pela Rodrinox Pro.</p>':"")+'<div class="modal-buttons"><button data-close>Fechar</button>'+(states[o.status].next?'<button class="primary" data-action="advance" data-id="'+id(i)+'">'+states[o.status].action+'</button>':"")+'</div>');}
function advance(i){
 const o=state?.orders.find(x=>same(x.id,i)),next=states[o?.status]?.next;
 if(!next||!state.podePedidos)return;
 if(next==="transporte"&&state.fechamentoHorarioAtivo!==false&&state.fechamentoLiberado===false){
  modal('<h2>Fechamento ainda bloqueado</h2><p>'+esc(state.avisoFechamento||"Você pode fechar os pedidos a partir das 9h da manhã. Os colaboradores ainda estão escolhendo suas marmitas.")+'</p><div class="modal-buttons"><button data-close>Entendi</button></div>');
  return;
 }
 operate(()=>request("pedidos/"+id(i)+"/status",{status:next}),"Pedido atualizado.",true);
}
async function download(i,t){if(!state?.podeFinanceiro||!["nf","boleto","pagamento"].includes(t))return;try{const blob=await request("fechamentos/"+id(i)+"/"+t,undefined,true),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=t+"-"+id(i)+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);toast("Documento baixado.");}catch(e){toast(e.message);}}
function upload(i,t="nf"){if(!state?.podeFinanceiro||!["nf","boleto"].includes(t))return;const input=document.createElement("input");input.type="file";input.accept="application/pdf";input.onchange=()=>{const f=input.files[0];if(!f)return;if(f.size>5*1024*1024)return toast("Limite de 5 MB.");const form=new FormData();form.append("arquivo",f);operate(()=>request("fechamentos/"+id(i)+"/"+t,form),t==="nf"?"Nota fiscal recebida.":"Boleto recebido.",true);};input.click();}
document.addEventListener("click",e=>{const el=e.target.closest("[data-filter],[data-meal],[data-action],[data-close],[data-confirm-logout]");if(!el)return;if(el.hasAttribute("data-close"))return closeModal();if(el.hasAttribute("data-confirm-logout")){request("logout",{}).catch(()=>{}).finally(()=>signedOut("Sessão encerrada neste navegador."));return;}if(el.dataset.filter)return setFilter(el.dataset.filter);if(el.dataset.meal)return setFilter("all",el.dataset.meal);const i=el.dataset.id;if(el.dataset.action==="closing-details")closingDetails(i,Number(el.dataset.page)||1);if(el.dataset.action==="details")details(i);if(el.dataset.action==="advance")advance(i);if(el.dataset.action==="download")download(i,el.dataset.tipo);if(el.dataset.action==="upload")upload(i,el.dataset.tipo);});
document.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches(".activity")){e.preventDefault();e.target.click();}});
$("search").oninput=e=>{search=e.target.value;if(state)renderOrders();};$("statusFilter").onchange=e=>{filter=e.target.value;mealFilter="";if(state){renderOrders();renderMetrics();}};
$("clearFilter").onclick=$("allOrders").onclick=()=>setFilter();$("refresh").onclick=()=>operate();
$("logout").onclick=()=>modal('<h2>Sair do portal?</h2><p>O acesso será encerrado nesta aba. Você poderá entrar novamente usando o link ou a credencial.</p><div class="modal-buttons"><button data-close>Cancelar</button><button class="primary" data-confirm-logout>Sair</button></div>');
$("accountLoginForm").onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;const login=$("accountLogin").value.trim(),senha=$("accountPassword").value;
 try{const r=await fetch(api.href+"/login",{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({login,senha})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||"Não foi possível entrar.");generation++;token=d.token;$("accountPassword").value="";$("loginMessage").textContent="";busy=false;await operate();}
 catch(err){$("loginMessage").textContent=err.message;$("accountPassword").value="";}finally{busy=false;}
};
$("loginForm").onsubmit=e=>{e.preventDefault();if(busy)return;const value=$("credential").value.trim();if(!/^[a-f0-9]{64}$/.test(value)){$("loginMessage").textContent="Informe a credencial de 64 caracteres.";return;}generation++;token=value;$("credential").value="";operate();};
$("closingForm").onsubmit=async e=>{e.preventDefault();if(busy||!state?.podeFechar)return;const inicio=$("start").value,fim=$("end").value;if(!inicio||!fim||inicio>fim||fim>state.dia)return toast("Período inválido.");try{const d=await request("fechamentos/previa",{inicio,fim});if(!Number(d.quantidade))return toast("Não há novos pedidos entregues para fechar neste período.");modal('<h2>Gerar fechamento financeiro</h2><p>Período: <strong>'+dateBr(inicio)+' a '+dateBr(fim)+'</strong></p><div class="modal-row"><span>Pedidos entregues ainda não fechados</span><strong>'+esc(d.quantidade)+'</strong></div><div class="modal-row"><span>Valor total previsto</span><strong>'+money(d.total)+'</strong></div><p>O servidor recalcula os valores na confirmação. O fechamento ficará aguardando nota fiscal e boleto, sem necessidade de aprovação.</p><div class="modal-buttons"><button data-close>Cancelar</button><button class="primary" id="confirmClosing">Confirmar fechamento</button></div>');$("confirmClosing").onclick=()=>operate(()=>request("fechamentos",{inicio,fim}),"Fechamento criado. Envie a nota fiscal e o boleto.",true);}catch(err){toast(err.message);}};
$("modal").onclick=e=>{if(e.target===$("modal")){const r=$("modal").getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}};$("modal").addEventListener("close",()=>$("modalContent").replaceChildren());
if(token&&/^[a-f0-9]{64}$/.test(token)){operate();}else if(token){signedOut("Link inválido. Informe a credencial ou solicite o link completo.");}
