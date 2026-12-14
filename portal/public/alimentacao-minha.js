"use strict";
const $=id=>document.getElementById(id),icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const api=new URL("api/alimentacao/",location.href);
const zone="America/Sao_Paulo",fmt=new Intl.DateTimeFormat("pt-BR",{timeZone:zone,weekday:"long",day:"numeric",month:"long"});
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1),dateFromKey=k=>new Date(k+"T12:00:00-03:00");
const same=(a,b)=>String(a)===String(b),safeId=v=>/^[1-9][0-9]{0,18}$/.test(String(v))?String(v):"";
const labels={registrado:"Confirmado",visualizado:"Visualizado",producao:"Em produção",pronto:"Pronto",transporte:"Em transporte",entregue:"Entregue",cancelado:"Cancelado"};
let data=null,meals=[],chosen=null,confirmed=null,busy=false,historyRows=[],historyPage=1,historySequence=0,historyBusy=false,historyFailed=false;
function message(text="",error=false){$("message").textContent=text;$("message").hidden=!text;$("message").classList.toggle("error",error);$("announce").textContent=text;}
async function request(path,body){const res=await fetch(new URL(path,api),{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})});const d=await res.json().catch(()=>({}));if(!res.ok)throw Error(d.erro||(res.status===401||res.status===403?"Acesse novamente o portal com sua conta de colaborador.":"Não foi possível concluir a operação."));return d;}
const getMeal=id=>meals.find(m=>same(m.id,id));
const label=m=>m.option?m.name+" – Opção "+m.option:m.name;
function illustrative(name){const k=String(name||"").trim().toLocaleLowerCase("pt-BR");return Object.hasOwn(referenceMealPhotos,k)?referenceMealPhotos[k]:null;}
function photoFor(m,history=false){if(Number(m.tem_foto)){const id=safeId(history?m.id:m.refeicao_id);if(id)return new URL(history?"minha/historico/foto/"+id:"minha/foto/"+id,api).href;}return illustrative(m.name||m.nome);}
function photoPlaceholder(){const p=document.createElement("span");p.className="meal-photo meal-photo-placeholder";p.setAttribute("aria-label","Sem foto cadastrada");p.innerHTML=icon("food");return p;}
function renderMeals(){const host=$("meals");host.replaceChildren();if(!meals.length){const p=document.createElement("p");p.className="empty";p.textContent=!data?"Consultando o cardápio...":data.escala?.habilitado===false?"Hoje você não está escalado para receber marmita.":data.escala?.automatico?"O prazo de escolha das 8h terminou. Consulte o pedido automático.":"Nenhum cardápio publicado para hoje.";host.append(p);return;}
 for(const m of meals){const selected=same(confirmed?.id??chosen,m.id),b=document.createElement("button");b.type="button";b.className="meal";b.setAttribute("aria-pressed",String(selected));b.setAttribute("aria-label","Opção "+m.option+": "+m.name+". "+m.description);b.disabled=busy||!!confirmed||!m.available;b.classList.toggle("selected",selected);
 b.innerHTML='<img class="meal-photo" alt=""/><span class="meal-info">'+icon("food")+'<span class="option"></span><h3></h3><p></p></span><span class="choice">'+icon("check")+'</span>';
 const img=b.querySelector("img"),src=photoFor(m);if(src){img.src=src;img.alt=m.name;img.onerror=()=>img.replaceWith(photoPlaceholder());}else img.replaceWith(photoPlaceholder());
 if(same(m.id,data?.padraoCardapioId)){
  const tag=document.createElement("small");tag.className="meal-default-note";tag.textContent="Marmita padrão do dia";
  b.querySelector(".meal-info").append(tag);
 }
 b.querySelector(".option").textContent="Opção "+m.option;b.querySelector("h3").textContent=m.name;b.querySelector("p").textContent=m.description;
 if(!Number(m.tem_foto)&&src){const n=document.createElement("small");n.className="illustrative";n.textContent="Imagem ilustrativa";b.querySelector(".meal-info").append(n);}
 if(!m.available&&!confirmed){const n=document.createElement("small");n.className="deadline";n.textContent="Prazo encerrado"+(m.hora_limite?" às "+m.hora_limite:"");b.querySelector(".meal-info").append(n);}
 b.onclick=()=>{if(busy||confirmed||!m.available)return;chosen=m.id;renderMeals();renderConfirm();$("announce").textContent=m.name+" selecionado. Confirme seu pedido.";$("confirm").focus({preventScroll:true});if(innerWidth<=700)$("confirm-panel").scrollIntoView({block:"nearest",behavior:"smooth"});};host.append(b);
 }}
function renderConfirm(){const m=getMeal(chosen);$("confirm-panel").hidden=!!confirmed;$("success").hidden=!confirmed;$("cancel").disabled=!m||busy||!!confirmed;$("confirm").disabled=!m||!m.available||busy||!!confirmed;
 $("instruction").textContent=confirmed?confirmed.status==="cancelado"?"Seu pedido foi cancelado pela administração.":confirmed.automatico?"Sua marmita foi escolhida automaticamente às 8h.":"Sua refeição de hoje já foi confirmada.":!data?"Consultando o cardápio...":data.escala?.habilitado===false?"Você não está escalado para receber marmita hoje.":data.escala?.automatico&&meals.every(x=>!x.available)?"Prazo encerrado às 8h. O pedido automático, quando disponível, pode estar sendo registrado.":meals.some(x=>x.available)?"Selecione uma opção de refeição abaixo.":"Nenhuma opção disponível para confirmação.";
 if(confirmed){$("confirmed-name").textContent=label(confirmed);$("success").querySelector("h2").textContent=confirmed.status==="cancelado"?"Pedido cancelado":confirmed.status==="entregue"?"Refeição entregue!":confirmed.automatico?"Pedido automático confirmado!":"Pedido confirmado!";$("success").classList.toggle("cancelled-banner",confirmed.status==="cancelado");return;}
 $("confirm-title").textContent=m?"Confirmar pedido?":"Escolha sua refeição";const d=$("confirm-description");d.replaceChildren();if(m){d.append("Você está escolhendo: ");const strong=document.createElement("strong");strong.textContent=label(m);d.append(strong);const hint=document.createElement("span");hint.textContent=same(m.id,data?.padraoCardapioId)
 ? " • Prato padrão pré-selecionado. Você pode escolher outro antes do prazo; após confirmar, não será possível alterar."
 : " • Após confirmar, não será possível alterar.";hint.style.fontSize=".72em";d.append(hint);}else d.textContent="Toque em uma das opções disponíveis para continuar.";
}
function renderHistory(){const host=$("history-body");host.replaceChildren();if(!historyRows.length){const tr=document.createElement("tr");const td=document.createElement("td");td.className="empty";td.colSpan=3;td.textContent=historyBusy?"Consultando histórico...":historyFailed?"Histórico temporariamente indisponível.":"Nenhuma refeição neste período.";tr.append(td);host.append(tr);return;}
 for(const r of historyRows){const tr=document.createElement("tr");const kind=r.status==="cancelado"?"cancelled":r.status==="entregue"||r.status==="registrado"?"":"pending";tr.innerHTML='<td><span class="row-date">'+icon("calendar")+'<span></span></span></td><td><span class="row-meal"><img alt=""><span></span></span></td><td><span class="status '+kind+'">'+icon(r.status==="cancelado"?"x":"check")+'<span></span></span></td>';
 const dt=dateFromKey(r.dia);const weekday=cap(new Intl.DateTimeFormat("pt-BR",{weekday:"short",timeZone:zone}).format(dt).replace(".","")),day=new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"short",timeZone:zone}).format(dt).replace(" de ","/").replace(".","");
 tr.querySelector(".row-date span").textContent=weekday+", "+day;const pic=tr.querySelector("img"),src=photoFor(r,true);if(src){pic.src=src;pic.loading="lazy";pic.onerror=()=>{pic.hidden=true;};}else pic.hidden=true;
 const meal=getMeal(r.cardapio_id);tr.querySelector(".row-meal span").textContent=meal?label(meal):r.nome;tr.querySelector(".status span").textContent=labels[r.status]||"Pedido registrado";host.append(tr);
 }}
async function history(reset=true){if(reset){historySequence++;historyPage=1;historyRows=[];historyFailed=false;$("history-more").hidden=true;}else if(historyBusy)return;const seq=historySequence,page=historyPage,period=$("period").value;historyBusy=true;renderHistory();$("more").disabled=true;try{const r=await request("minha/historico?periodo="+encodeURIComponent(period)+"&pagina="+page);if(seq!==historySequence)return;historyRows=historyRows.concat(r.registros);historyPage=page+1;$("history-more").hidden=!r.mais;}catch(e){if(seq!==historySequence)return;historyFailed=true;message(e.message,true);$("refresh").hidden=false;}finally{if(seq===historySequence){historyBusy=false;$("more").disabled=false;renderHistory();}}}
function renderGifts(){const host=$("mimos");host.replaceChildren();$("cortesias").hidden=!data?.mimos?.length;for(const g of data?.mimos||[]){const row=document.createElement("div");row.className="gift";const copy=document.createElement("div");copy.className="gift-copy";for(const [tag,text] of [["h3",g.nome],["p",g.descricao||""],["p",g.aceitou==null?"Você aceita?":Number(g.aceitou)?"Você aceitou.":"Você recusou."]]){const n=document.createElement(tag);n.textContent=text;copy.append(n);}row.append(copy);
 for(const [yes,title] of [[true,"Sim, quero"],[false,"Não, obrigado"]]){const b=document.createElement("button");b.type="button";b.className="btn"+(yes?" btn-primary":"");b.textContent=title;b.disabled=busy;b.onclick=()=>mutate("minha/mimos/"+safeId(g.id),{aceitou:yes},"Resposta registrada.");row.append(b);}host.append(row);
 }}
function render(){renderMeals();renderConfirm();renderGifts();}
async function load(){const d=await request("minha");data=d;$("today-label").textContent=cap(fmt.format(dateFromKey(d.dia)));meals=d.cardapio.map((m,i)=>({...m,id:String(m.id),option:i+1,name:m.nome,description:m.descricao||"",available:Boolean(Number(m.disponivel))}));const m=d.pedido&&getMeal(d.pedido.cardapio_id);confirmed=d.pedido?{...(m||{id:String(d.pedido.cardapio_id),name:d.pedido.nome||"Refeição registrada"}),status:d.pedido.status,automatico:!!Number(d.pedido.automatico)}:null;if(confirmed)chosen=null;
 else if(!getMeal(chosen)?.available){
  // Destaque visual do prato padrão antes do pedido efetivo às 08h.
  const padrao=getMeal(d.padraoCardapioId);
  chosen=padrao?.id||null;
 }
 render();}
async function mutate(path,body,success){if(busy)return;busy=true;render();message("Registrando...");let saved=false;try{await request(path,body);saved=true;await load();await history();if(!historyFailed){message(success);$("refresh").hidden=true;}}catch(e){message(saved?"Registro salvo. Atualize o painel para consultar a confirmação.":e.message,true);$("refresh").hidden=false;try{await load();}catch{if(saved){data=null;meals=[];chosen=null;confirmed=null;}}}finally{busy=false;render();}}
async function refresh(){if(busy)return;busy=true;render();message("Consultando dados...");try{await load();message();$("refresh").hidden=true;await history();}catch(e){data=null;meals=[];chosen=null;confirmed=null;message(e.message,true);$("refresh").hidden=false;}finally{busy=false;render();}}
$("cancel").onclick=()=>{if(confirmed||busy)return;chosen=null;renderMeals();renderConfirm();$("announce").textContent="Seleção cancelada.";$("meals").querySelector("button:not(:disabled)")?.focus({preventScroll:true});};
$("confirm").onclick=()=>{if(confirmed||busy||!getMeal(chosen)?.available)return;mutate("minha/pedido",{cardapioId:chosen},"Pedido confirmado.");};
// A versão do aplicativo usa a própria WebView como tela do cardápio.
// Não redirecionar ?app=1 ao Meu RH: isso causava um ciclo de abrir/fechar.
$("period").onchange=()=>history();
$("more").onclick=()=>history(false);
$("refresh").onclick=refresh;
refresh();
