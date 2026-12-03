"use strict";
if (navigator.userAgent.includes("RodrinoxAndroid/")) document.body.classList.add("android-app");
if(new URLSearchParams(location.search).get("embedded")==="1")document.body.classList.add("embedded");
const $=id=>document.getElementById(id);
function fit(){$("stage").style.transform="translate(-50%,-50%) scale("+Math.min(innerWidth/1920,innerHeight/1080)+")"}addEventListener("resize",fit);fit();
function clock(){const d=new Date();$("clock").textContent=d.toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo"});$("date").textContent=d.toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo",weekday:"short",day:"numeric",month:"short",year:"numeric"})}clock();setInterval(clock,1000);
$("full").onclick=()=>document.documentElement.requestFullscreen?.().catch(()=>{});
$("kpis").innerHTML=["Ordens em produção","Total de equipamentos ligados","Pedidos ativos","Equipe ativa","E-mails recebidos","Mensagens WhatsApp"].map(x=>'<div class="card kpi"><small>'+x+'</small><strong>—</strong><small>Aguardando dados</small></div>').join("");
const salesKpi=$("kpis").children[2];
salesKpi.hidden=true;
const whatsappKpi=$("kpis").children[5];
whatsappKpi.classList.add("whatsapp-kpi");
function rows(id,labels,bars=false){$(id).innerHTML=labels.map(x=>'<div class="row"><span>'+x+'</span><b>—</b></div>'+(bars?'<div class="track"></div>':'')).join("")}
rows("production",["Corte a laser","Dobra","Soldagem TIG / laser","Montagem"],true);rows("stock",["Chapas inox 304","Chapas inox 430","Consumíveis de solda","Peças acabadas"]);rows("projects",["Cuba + cilindro do evaporador","Engenharia e documentação","Projetos especiais"],true);rows("orders",["Produção","Separação","Expedição"]);$("chart").innerHTML=["S","T","Q","Q","S","S","Hoje"].map(x=>"<div>—<i></i>"+x+"</div>").join("");
const ticker=["Rodrinoxpro · Soluções, inovação e resultados","Projeto internacional · cuba e cilindro do evaporador","Indicadores operacionais · aguardando integração"];for(const x of [...ticker,...ticker]){const e=document.createElement("span");e.textContent="• "+x;$("strip").append(e)}
let headlines=[],headlineIndex=0;
const news=document.querySelector(".bottom .news:last-child strong");
function showHeadline(){if(headlines.length)news.textContent=headlines[headlineIndex++%headlines.length];}
async function refreshExternal(){try{
 const r=await fetch("/colaborador/api/monitoramento/externos",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error();const d=await r.json();
 $("weather").textContent=d.weather.value==null?"Clima indisponível":Math.round(d.weather.value)+"°C · Open-Meteo"+(d.weather.stale?" · anterior":"");
 $("fx").textContent=d.fx.value==null?"Cotação indisponível":"US$ 1 = "+Number(d.fx.value).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:4})+" BRL"+(d.fx.stale?" · anterior":"");
 headlines=[...(d.economia.value||[]).map(x=>"G1 Economia"+(d.economia.stale?" (anterior)":"")+" · "+x.title),...(d.regional.value||[]).map(x=>"G1 Região"+(d.regional.stale?" (anterior)":"")+" · "+x.title)];headlineIndex=0;
 if(headlines.length)showHeadline();else news.textContent="G1 · notícias indisponíveis";
 $("strip").replaceChildren();const items=[...ticker,...headlines];for(const x of [...items,...items]){const e=document.createElement("span");e.textContent="• "+x;$("strip").append(e)}
 $("strip").style.animationDuration=Math.max(90,$("strip").scrollWidth/2/35)+"s";
}catch{$("weather").textContent="Clima indisponível";$("fx").textContent="Cotação indisponível";news.textContent="G1 · conexão indisponível";headlines=[]}}
refreshExternal();setInterval(refreshExternal,300000);setInterval(showHeadline,14000);
/* Galeria institucional: somente imagens publicadas no site. */
(()=>{const layers=[...document.querySelectorAll(".hero-photo")];if(layers.length!==2)return;
const fallback="/colaborador/assets/hero-laser-homologacao.jpg";let photos=[fallback],current=-1,active=0,busy=false;
function preload(url){return new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(true);img.onerror=()=>resolve(false);img.src=url})}
async function advance(){if(busy)return;busy=true;try{for(let i=0;i<photos.length;i++){current=(current+1)%photos.length;const url=photos[current];if(!await preload(url))continue;const next=1-active;layers[next].style.backgroundImage="url("+JSON.stringify(url)+")";layers[next].classList.add("active");layers[active].classList.remove("active");active=next;break}}finally{busy=false}}
async function refresh(){try{const r=await fetch("/colaborador/api/public/site",{cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok)return;const d=await r.json();const ids=(d.itens||[]).filter(x=>/^(image\/)(jpeg|png|webp)$/.test(x.imagem_mime||"")&&Number.isSafeInteger(Number(x.imagem_id))&&Number(x.imagem_id)>0&&!/vaga|recrut|noticia/i.test(x.tipo||"")).map(x=>Number(x.imagem_id));photos=[fallback,...[...new Set(ids)].slice(0,20).map(id=>"/colaborador/api/public/site/midias/"+id)];}catch{}}
advance();refresh();setInterval(()=>{if(photos.length>1)advance()},8000);setInterval(refresh,300000);
})();

/* Indicadores agregados de projetos compartilhados. */
async function refreshProjects(){
 const area=$("projects");if(!area)return;
 try{const r=await fetch("/colaborador/api/monitoramento/projetos",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const d=await r.json();
 area.replaceChildren();
 for(const [label,value] of [["Projetos empresariais",d.projetos],["Tarefas concluídas",d.tarefas==null?null:d.concluidas+" / "+d.tarefas],["Progresso geral",d.progresso==null?null:d.progresso+"%"]]){const row=document.createElement("div");row.className="row";const name=document.createElement("span"),val=document.createElement("b");name.textContent=label;val.textContent=value??"—";row.append(name,val);area.append(row)}
 const track=document.createElement("div");track.className="track";const fill=document.createElement("div");fill.style.cssText="height:100%;background:#f89b50;transition:width 1s ease;width:"+Math.max(0,Math.min(100,Number(d.progresso)||0))+"%";track.append(fill);area.append(track);
 }catch{area.textContent="Projetos · dados indisponíveis";}
}
refreshProjects();setInterval(refreshProjects,15000);

function recordKpiSuccess(value){value.dataset.lastSuccess=String(Date.now());}
function recordKpiFailure(value,label,message, daily=false){
 const last=Number(value.dataset.lastSuccess||0);
 const day=t=>new Date(t).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 if(last&&Date.now()-last<3600000&&(!daily||day(last)===day(Date.now()))){label.textContent="Anterior · "+new Date(last).toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit"});}
 else{value.textContent="—";label.textContent=message;delete value.dataset.lastSuccess;}
}

async function refreshProductionOrders(){
 const card=document.querySelector("#kpis .kpi:first-child");if(!card)return;
 const labels=card.querySelectorAll("small"),value=card.querySelector("strong");if(!value||labels.length<2)return;
 labels[0].textContent="Ordens de produção";
 try{const r=await fetch("/colaborador/api/bling/monitoramento/producao",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error();const d=await r.json();if(!Number.isSafeInteger(d.total)||d.total<0)throw Error();value.textContent=d.total.toLocaleString("pt-BR");recordKpiSuccess(value);const chart=$("chart");if(chart&&d.ordensPorDia&&/^\d{4}-\d{2}$/.test(d.mes)){const groups=Array.from({length:Math.ceil(new Date(Number(d.mes.slice(0,4)),Number(d.mes.slice(5)),0).getDate()/7)},()=>0);for(const [day,count] of Object.entries(d.ordensPorDia)){const i=Math.floor((Number(day.slice(-2))-1)/7);if(i>=0&&i<groups.length)groups[i]+=count}const max=Math.max(1,...groups);chart.replaceChildren();groups.forEach((n,i)=>{const col=document.createElement("div"),bar=document.createElement("i");bar.style.cssText="height:"+Math.max(3,70*n/max)+"px;background:#f89b50;transition:height 1s";col.append(document.createTextNode(String(n)),bar,document.createTextNode((i*7+1)+"–"+Math.min(i*7+7,new Date(Number(d.mes.slice(0,4)),Number(d.mes.slice(5)),0).getDate())));chart.append(col)});const section=chart.closest("section");section.querySelector("h2").textContent="Ordens de produção no mês";const line=section.querySelector(".line");if(line)line.textContent="Ordens cadastradas no mês: "+groups.reduce((a,b)=>a+b,0);}labels[1].textContent="";}catch{recordKpiFailure(value,labels[1],"Bling · indisponível");}
}
refreshProductionOrders();setInterval(refreshProductionOrders,300000);

async function refreshStockAvailability(){
 const section=document.querySelector(".main>section:nth-child(3)");if(!section)return;
 section.querySelector("h2").textContent="Disponibilidade de materiais";
 const ring=section.querySelector(".ring"),label=section.querySelector(".ringbox small"),line=section.querySelector(".line");
 try{const r=await fetch("/colaborador/api/bling/monitoramento/estoque",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error();const d=await r.json();if(d.percentual==null)throw Error();ring.textContent=d.percentual+"%";ring.style.borderColor="#2c3c4d";ring.style.background="radial-gradient(circle,#17283a 60%,transparent 61%),conic-gradient(#67c9a3 "+d.percentual+"%,#2c3c4d 0)";label.textContent="Produtos com saldo positivo";line.textContent=d.positivos+" de "+d.conhecidos+" produtos com saldo informado";
 const stock=$("stock");
 if(stock&&Number.isSafeInteger(d.positivos)&&Number.isSafeInteger(d.conhecidos)&&d.positivos>=0&&d.conhecidos>=d.positivos){
 stock.replaceChildren();
 for(const [name,count] of [["Produtos com saldo informado",d.conhecidos],["Com saldo positivo",d.positivos],...(Number.isSafeInteger(d.zerados)&&Number.isSafeInteger(d.negativos)&&d.zerados>=0&&d.negativos>=0&&d.zerados+d.negativos===d.conhecidos-d.positivos?[["Com saldo zerado",d.zerados],["Com saldo negativo",d.negativos]]:[["Com saldo zero ou negativo",d.conhecidos-d.positivos]])]){
 const row=document.createElement("div");row.className="row";const label=document.createElement("span"),value=document.createElement("b");label.textContent=name;value.textContent=count.toLocaleString("pt-BR");row.append(label,value);stock.append(row);
 }
 const groups=Array.isArray(d.categorias)?d.categorias.filter(g=>typeof g.nome==="string"&&g.id!=="sem_categoria_informada"&&Number.isSafeInteger(g.conhecidos)&&g.conhecidos>0&&Number.isSafeInteger(g.positivos)&&g.positivos>=0&&g.positivos<=g.conhecidos).sort((a,b)=>b.conhecidos-a.conhecidos):[];
 const note=document.createElement("small");note.textContent=groups.length?"Disponibilidade · maiores categorias":"Categorias ainda não identificadas no Bling";stock.append(note);
 for(const g of groups.slice(0,3)){
 const item=document.createElement("div");item.style.marginTop="5px";
 const row=document.createElement("div");row.style.cssText="display:flex;justify-content:space-between;gap:6px;font-size:.75em";
 const name=document.createElement("span");name.style.cssText="overflow:hidden;text-overflow:ellipsis;white-space:nowrap";name.textContent=g.nome;name.title=g.nome;
 const value=document.createElement("b");value.textContent=g.positivos+"/"+g.conhecidos;row.append(name,value);
 const track=document.createElement("div");track.className="track";track.style.height="5px";const fill=document.createElement("div");fill.style.cssText="height:100%;background:#67c9a3;width:"+Math.round(100*g.positivos/g.conhecidos)+"%";track.append(fill);item.append(row,track);stock.append(item);
 }
 }

 }catch{ring.textContent="—";ring.style.background="";label.textContent="Dados indisponíveis";line.textContent="Aguardando saldos do Bling";if($("stock"))$("stock").textContent="Dados de estoque indisponíveis";}
}
refreshStockAvailability();setInterval(refreshStockAvailability,300000);

async function refreshWhatsapp(){
 const card=document.querySelector("#kpis .kpi:nth-child(6)");if(!card)return;
 const labels=card.querySelectorAll("small"),value=card.querySelector("strong");
 try{const r=await fetch("/colaborador/api/monitoramento/whatsapp",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error();const d=await r.json();if(!Number.isSafeInteger(d.total)||d.total<0)throw Error();value.textContent=d.total.toLocaleString("pt-BR");recordKpiSuccess(value);labels[1].textContent="Recebidas no dia de hoje";}catch{recordKpiFailure(value,labels[1],"Dados indisponíveis",true);}
}
refreshWhatsapp();setInterval(refreshWhatsapp,60000);

async function refreshEmailInbox(){
 const card=$("kpis").children[4],labels=card.querySelectorAll("small"),value=card.querySelector("strong");
 labels[0].textContent="E-mails recebidos hoje";
 try{const r=await fetch("/colaborador/api/monitoramento/entrada-contato",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error();const d=await r.json();if(!Number.isSafeInteger(d.total)||d.total<0)throw Error();value.textContent=d.total.toLocaleString("pt-BR");recordKpiSuccess(value);labels[1].textContent="contato@rodrinoxpro.com.br";}catch{recordKpiFailure(value,labels[1],"Dados indisponíveis",true);}
}
refreshEmailInbox();setInterval(refreshEmailInbox,60000);

function renderSalesDistribution(d){
 const orders=$("orders"),section=orders?.closest("section");if(!section)return;
 section.querySelector("h2").textContent="Pedidos por situação";
 const ring=section.querySelector(".ring"),line=section.querySelector(".line");
 orders.replaceChildren();
 const groups=Object.entries(d?.situacoes||{}).filter(([id,n])=>/^\d+$/.test(id)&&Number.isSafeInteger(n)&&n>=0).sort((a,b)=>b[1]-a[1]);
 if(!d||groups.reduce((sum,g)=>sum+g[1],0)!==d.total){ring.textContent="—";orders.textContent="Dados indisponíveis";line.textContent="Aguardando pedidos do Bling";return;}
 ring.textContent=d.total.toLocaleString("pt-BR");ring.style.fontSize="clamp(16px,2vw,30px)";
 for(const [id,n] of groups.slice(0,3)){const row=document.createElement("div");row.className="row";const name=document.createElement("span"),count=document.createElement("b");name.textContent=typeof d.nomesSituacoes?.[id]==="string"&&d.nomesSituacoes[id].trim()?d.nomesSituacoes[id]:"Situação "+id;count.textContent=n.toLocaleString("pt-BR");row.append(name,count);orders.append(row);}
 if(groups.length>3){const note=document.createElement("small");note.textContent="+"+(groups.length-3)+" outras situações";orders.append(note);}
 line.replaceChildren();line.style.cssText="display:block;font-size:.72em;margin:5px 0;padding:4px 0";
 const priorities=d.prioridades;
 if(priorities&&["ativos","atrasados","hoje","proximos7","semData"].every(k=>Number.isSafeInteger(priorities[k])&&priorities[k]>=0)&&priorities.ativos<=d.total&&priorities.atrasados+priorities.hoje+priorities.proximos7+priorities.semData<=priorities.ativos){
 const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:4px 8px";
 for(const [label,key,color] of [["Ativos","ativos","#60a5fa"],["Atrasados","atrasados","#ef7777"],["Para hoje","hoje","#f4c45d"],["Próximos 7 dias","proximos7","#60a5fa"],["Sem previsão","semData","#aab9c8"]]){
 const cell=document.createElement("div");cell.style.cssText="display:flex;justify-content:space-between;gap:4px";const name=document.createElement("span"),value=document.createElement("b");name.textContent=label;value.textContent=priorities[key].toLocaleString("pt-BR");value.style.color=color;cell.append(name,value);grid.append(cell);}
 const heading=document.createElement("small");heading.textContent="Prioridades · pedidos ativos configurados";line.append(heading,grid);return;
 }
 const p=d.previsoes,keys=["hoje","proximos7","anteriores","posteriores","semData"];
 const heading=document.createElement("small");heading.textContent="Previsões gerais · prioridades não configuradas";line.append(heading);
 if(!p||!keys.every(k=>Number.isSafeInteger(p[k])&&p[k]>=0)||keys.reduce((s,k)=>s+p[k],0)!==d.total){const note=document.createElement("div");note.textContent="Datas previstas indisponíveis";line.append(note);return;}
 const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;margin-top:4px";
 for(const [label,key] of [["Hoje","hoje"],["Próximos 7 dias","proximos7"],["Datas anteriores","anteriores"],["Sem data","semData"],["Após 7 dias","posteriores"]]){const cell=document.createElement("div");cell.style.cssText="display:flex;justify-content:space-between;gap:4px";const name=document.createElement("span"),n=document.createElement("b");name.textContent=label;n.textContent=p[key].toLocaleString("pt-BR");cell.append(name,n);grid.append(cell);}line.append(grid);
}
async function refreshSalesOrders(){
 const card=$("kpis").children[2],labels=card.querySelectorAll("small"),value=card.querySelector("strong");
 labels[0].textContent="Pedidos de venda";
 try{const r=await fetch("/colaborador/api/bling/monitoramento/pedidos",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error();const d=await r.json();if(!Number.isSafeInteger(d.total)||d.total<0)throw Error();value.textContent=d.total.toLocaleString("pt-BR");recordKpiSuccess(value);labels[1].textContent="Todas as situações";renderSalesDistribution(d);}catch{recordKpiFailure(value,labels[1],"Dados indisponíveis");renderSalesDistribution(null);}
}
refreshSalesOrders();setInterval(refreshSalesOrders,300000);

let pedidosCentral;
async function refreshCentralPedidos() {
 const mode = new URLSearchParams(location.search).get("pedidosModo")
   || (location.pathname.includes("/oficial") ? "oficial" : "homologacao");
 const external = $("external");
 if (external) external.href = "./monitoramento-tv.html?pedidosModo=" + encodeURIComponent(mode);
 try {
  const response = await fetch("/colaborador/api/monitoramento/central-pedidos?modo=" + encodeURIComponent(mode), {
   credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000),
  });
  if (response.status === 404 || response.status === 403) pedidosCentral = null;
  else if (response.ok) pedidosCentral = await response.json();
  else if (pedidosCentral) pedidosCentral = {};
 } catch { if (pedidosCentral) pedidosCentral = {}; }
 refreshActivitySummary();
}
refreshCentralPedidos();
setInterval(refreshCentralPedidos,60000);

function refreshActivitySummary(){
 const section=document.querySelector(".main>section:nth-child(7)");
 if(!section)return;
 const labels=["Ordens de produção","E-mails recebidos hoje","Mensagens WhatsApp"];
 const indices=[0,4,5];
 const fragment=document.createDocumentFragment();
 labels.forEach((label,i)=>{
 const card=$("kpis").children[indices[i]],value=card?.querySelector("strong")?.textContent||"—";
 const row=document.createElement("div");row.className="line";
 const name=document.createElement("span");name.textContent=label;
 const number=document.createElement("b");number.textContent=value+(card?.querySelectorAll("small")[1]?.textContent.startsWith("Anterior")?" · anterior":"");
 row.append(name,number);fragment.append(row);
 });
 let content=section.querySelector("[data-activity-summary]");
 if(!content){section.querySelector("small")?.remove();content=document.createElement("div");content.dataset.activitySummary="1";section.append(content);}
 content.replaceChildren(fragment);
 const entry=document.querySelector(".orders-entry");
 if(!entry)return;
 entry.hidden=!pedidosCentral;
 if(!pedidosCentral)return;
 entry.disabled=!pedidosCentral.abrir;
 if(!entry.onclick)entry.onclick=()=>{
     const host=window.parent!==window?window.parent:window.opener;
     try{const nav=host?.document.getElementById("cp-nav");if(nav&&!nav.hidden){nav.click();host.focus();return;}}catch{}
     location.href="/colaborador/"+(new URLSearchParams(location.search).get("pedidosModo")==="oficial"||location.pathname.includes("/oficial")?"oficial":"homologacao")+"/?centralPedidos=1";
 };
 entry.querySelectorAll(".orders-periods b").forEach((value,index)=>{
   const key=["hoje","mes","ano"][index];
   value.textContent=pedidosCentral[key]?.toLocaleString("pt-BR")??"—";
 });

}
refreshActivitySummary();
new MutationObserver(refreshActivitySummary).observe($("kpis"),{subtree:true,childList:true,characterData:true});

async function refreshActiveTeam(){
 const card=$("kpis").children[3], value=card.querySelector("strong"), label=card.querySelectorAll("small")[1];
 try {
   const response=await fetch("/colaborador/api/monitoramento/equipe",{cache:"no-store",signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw Error();
   const {total}=await response.json();
   if(!Number.isSafeInteger(total)||total<0)throw Error();
   value.textContent=total.toLocaleString("pt-BR");recordKpiSuccess(value);label.textContent="Colaboradores ativos";
 }catch{recordKpiFailure(value,label,"Dados indisponíveis",true);}
}
refreshActiveTeam();setInterval(refreshActiveTeam,60000);

const equipmentPage=$("equipmentPage");
if(equipmentPage){
  const endpoint="/colaborador/api/monitoramento/equipamentos";
  const oldCard=$("kpis").children[1];
  const card=document.createElement("button");
  card.type="button";
  card.className=oldCard.className+" equipment-card";
  card.append(...oldCard.childNodes);
  card.insertAdjacentHTML("beforeend", '<svg class="equipment-drive" aria-hidden="true" viewBox="0 0 96 46"><defs><polygon id="drive-cog" points="8.00,0.00 9.88,1.56 9.51,3.09 7.13,3.63 6.47,4.70 7.07,7.07 5.88,8.09 3.63,7.13 2.47,7.61 1.56,9.88 0.00,10.00 -1.25,7.90 -2.47,7.61 -4.54,8.91 -5.88,8.09 -5.66,5.66 -6.47,4.70 -8.91,4.54 -9.51,3.09 -7.90,1.25 -8.00,0.00 -9.88,-1.56 -9.51,-3.09 -7.13,-3.63 -6.47,-4.70 -7.07,-7.07 -5.88,-8.09 -3.63,-7.13 -2.47,-7.61 -1.56,-9.88 -0.00,-10.00 1.25,-7.90 2.47,-7.61 4.54,-8.91 5.88,-8.09 5.66,-5.66 6.47,-4.70 8.91,-4.54 9.51,-3.09 7.90,-1.25" stroke-linejoin="round" stroke-width="1"/></defs><path d="M48 27h10l6-7h9" fill="none" stroke="#588a86" stroke-width="2"/><g transform="translate(15 31) scale(1.12) rotate(0)"><g class="drive-turn gear-0"><use href="#drive-cog" fill="#83d9c1"/><circle r="4" fill="#152e35"/></g></g><g transform="translate(30 20) scale(0.92) rotate(18)"><g class="drive-turn gear-1"><use href="#drive-cog" fill="#58af9f"/><circle r="4" fill="#152e35"/></g></g><g transform="translate(45 27) scale(0.92) rotate(0)"><g class="drive-turn gear-2"><use href="#drive-cog" fill="#83d9c1"/><circle r="4" fill="#152e35"/></g></g><g class="drive-light"><path d="M74 24c0-4-4-5-4-10a8 8 0 1 1 16 0c0 5-4 6-4 10Z" stroke="currentColor" fill="currentColor"/><path d="M74 27h8m-7 3h6" stroke="#bed9ce" stroke-width="2" stroke-linecap="round"/></g></svg>');
  oldCard.replaceWith(card);
  const total=card.querySelector("strong");
  const caption=card.querySelector("small:last-of-type");
  let revision=0;
  let saving=false;
  async function refreshEquipment(){
    const current=++revision;
    try{
      const response=await fetch(endpoint,{cache:"no-store"});
      if(!response.ok)throw Error();
      const items=await response.json();
      if(current!==revision)return;
      const count=items.filter(item=>Number(item.ligado)===1).length;
      total.textContent=count;
      card.classList.toggle("is-running",count>0);
      caption.textContent="Ver equipamentos ↗";
      if(equipmentPage.hidden)return;
      $("equipmentStatus").textContent=count+" ligados de "+items.length+" cadastrados";
      const list=$("equipmentList");
      const focused=document.activeElement?.dataset.eq;
      list.replaceChildren();
      for(const item of items){
        const row=document.createElement("div");
        row.className="eq-row";
        const name=document.createElement("span");
        name.textContent=item.nome;
        const toggle=document.createElement("button");
        const on=Number(item.ligado)===1;
        toggle.dataset.eq=item.id;
        toggle.setAttribute("role","switch");
        toggle.setAttribute("aria-checked",String(on));
        toggle.setAttribute("aria-label",item.nome);
        toggle.textContent=on?"Ligado":"Desligado";
        toggle.onclick=()=>saveEquipment(endpoint+"/"+item.id,"PATCH",{ligado:!on});
        row.append(name,toggle);
        list.append(row);
        if(focused===String(item.id))toggle.focus();
      }
    }catch{
      if(current!==revision)return;
      card.classList.remove("is-running");
      total.textContent="—";
      caption.textContent="Dados indisponíveis";
      $("equipmentStatus").textContent="Falha ao consultar os equipamentos.";
    }
  }
  async function saveEquipment(url,method,body){
    if(saving)return;
    saving=true;
    ++revision;
    try{
      const response=await fetch(url,{method,headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)});
      if(!response.ok)throw Error();
      if(method==="POST")$("equipmentForm").reset();
      await refreshEquipment();
    }catch{ $("equipmentStatus").textContent="Falha ao salvar. Confira o estado e tente novamente."; }
    finally{saving=false;}
  }
  $("equipmentForm").onsubmit=event=>{
    event.preventDefault();
    const nome=$("equipmentName").value.trim();
    if(nome)saveEquipment(endpoint,"POST",{nome});
  };
  card.onclick=()=>{location.hash="equipamentos";};
  function showEquipmentPage(){
    equipmentPage.hidden=location.hash!=="#equipamentos";
    $("stage").inert=!equipmentPage.hidden;
    refreshEquipment();
  }
  addEventListener("hashchange",showEquipmentPage);
  showEquipmentPage();
  setInterval(()=>{if(!saving)refreshEquipment();},30000);
}
