"use strict";
if(new URLSearchParams(location.search).get("embedded")==="1")document.body.classList.add("embedded");
const $=id=>document.getElementById(id);
function fit(){$("stage").style.transform="translate(-50%,-50%) scale("+Math.min(innerWidth/1920,innerHeight/1080)+")"}addEventListener("resize",fit);fit();
function clock(){const d=new Date();$("clock").textContent=d.toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo"});$("date").textContent=d.toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo",weekday:"short",day:"numeric",month:"short",year:"numeric"})}clock();setInterval(clock,1000);
$("full").onclick=()=>document.documentElement.requestFullscreen?.().catch(()=>{});
$("kpis").innerHTML=["Ordens em produção","Peças finalizadas hoje","Pedidos ativos","Movimentos de estoque","E-mails recebidos","Atendimentos WhatsApp"].map(x=>'<div class="card kpi"><small>'+x+'</small><strong>—</strong><small>Aguardando dados</small></div>').join("");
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
}catch{$("weather").textContent="Clima indisponível";$("fx").textContent="Cotação indisponível";news.textContent="G1 · conexão indisponível";headlines=[]}}
refreshExternal();setInterval(refreshExternal,300000);setInterval(showHeadline,14000);