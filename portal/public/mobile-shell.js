(()=>{"use strict";if(window.__rpMobileShell)return;window.__rpMobileShell=true;
const header=document.querySelector(".top");if(!header)return;
const logo=document.createElement("img");logo.className="rp-mobile-brand";logo.alt="Rodrinox Pro";logo.src="/colaborador/assets/Logo%20Horizontal%20Rodrinoxpro%20Solu%C3%A7%C3%B5es%20Inova%C3%A7%C3%A3o%20Resultados%20Branca%20PNG.png";
const bell=document.createElement("button");bell.id="rp-mobile-bell";bell.type="button";bell.setAttribute("aria-label","Notificações");bell.setAttribute("aria-expanded","false");bell.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="rp-bell-count">0</span>';
const panel=document.createElement("div");panel.id="rp-mobile-notifications";panel.innerHTML='<button type="button" data-notice="email"><span>E-mail corporativo</span><span class="rp-notice-count" data-count="email">0</span></button><button type="button" data-notice="whatsapp"><span>Central de Atendimento · WhatsApp</span><span class="rp-notice-count" data-count="whatsapp">0</span></button><button type="button" data-notice="chat"><span>Chat interno</span><span class="rp-notice-count" data-count="chat">0</span></button>';
const menuButton=header.querySelector("#menuToggle");if(menuButton)menuButton.insertAdjacentElement("afterend",logo);else header.prepend(logo);
header.append(bell,panel);

/* Keep the real, permission-filtered drawer when a directly linked internal
   module is opened on a phone. Do not change external links or form back actions. */
const work=header.closest(".work"), sidebar=document.querySelector(".shell > .side");
const narrow=window.matchMedia("(max-width:780px)");
const standaloneRoutes=new Set([
 "/colaborador/oficina/monitoramento-os.html",
 "/colaborador/oficina/acessos-externos.html",
 "/colaborador/gestao-arquivos.html",
 "/colaborador/manutencao-admin.html",
 "/colaborador/telefonia-admin.html",
 "/colaborador/painel/oficial/email-caixas.html",
 "/colaborador/painel/homologacao/email-caixas.html"
]);
if(work&&sidebar&&menuButton){
 const page=document.createElement("section");page.id="rp-mobile-page";page.hidden=true;page.setAttribute("aria-label","Módulo interno");
 const frame=document.createElement("iframe");frame.title="Módulo interno";page.append(frame);work.append(page);
 function closePage(){if(page.hidden)return;page.hidden=true;work.classList.remove("rp-mobile-page-open");frame.removeAttribute("src");}
 function openPage(url,title){
   frame.title=title||"Módulo interno";frame.src=url.href;page.hidden=false;work.classList.add("rp-mobile-page-open");
   sidebar.classList.remove("open");menuButton.setAttribute("aria-expanded","false");
 }
 const shellPaths=new Set(["/colaborador/oficial/","/colaborador/homologacao/","/colaborador/painel/oficial/","/colaborador/painel/homologacao/"]);
 frame.addEventListener("load",()=>{
   if(page.hidden)return;
   try{
     const inner=new URL(frame.contentWindow.location.href);
     if(inner.origin!==location.origin)return;
     if(shellPaths.has(inner.pathname)){closePage();const home=sidebar.querySelector('[data-tab="inicio"]');home?.click();return;}
     // Hide redundant exits to the portal, but not contextual back buttons.
     for(const a of frame.contentDocument.querySelectorAll("a[href]")){
       const dest=new URL(a.href,inner.href);
       if(dest.origin===location.origin&&shellPaths.has(dest.pathname)&&!dest.search&&!dest.hash&&/voltar|painel administrativo|administração/i.test(a.textContent||""))a.style.setProperty("display","none","important");
     }
   }catch{}
 });
 document.addEventListener("click",event=>{
   if(!narrow.matches||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const anchor=event.target.closest?.("a[href]");
   if(anchor&&!event.defaultPrevented&&!anchor.hasAttribute("download")&&(!anchor.target||anchor.target==="_self")){
     let url;try{url=new URL(anchor.href,location.href);}catch{}
     if(url?.origin===location.origin&&standaloneRoutes.has(url.pathname)&&!anchor.hasAttribute("data-module")&&sidebar.contains(anchor)){
       event.preventDefault();openPage(url,anchor.textContent.trim());return;
     }
   }
   if(event.target.closest?.("#menu [data-tab], #menu a[href], #portalAdminMenu [data-tab], #portalAdminMenu a[href]"))closePage();
 });
 document.addEventListener("rp-portal-module-opening",closePage);
 narrow.addEventListener("change",()=>{if(!narrow.matches)closePage()});
}

const counts={email:0,whatsapp:0,chat:0,pedidos:0,almoxarifado:0,retirada:0,comprasCotacao:0,comprasAprovacao:0,comprasEmissao:0,comprasRecebimento:0,comprasFinanceiro:0};
let materiaisProntos=[];
for(const [key,title] of [["almoxarifado","Solicitações ao almoxarifado"],["retirada","Materiais disponíveis para retirada"]]){
 const row=document.createElement("button");row.type="button";row.dataset.notice=key;row.hidden=true;row.style.display="none";
 const label=document.createElement("span");label.textContent=title;
 const count=document.createElement("span");count.className="rp-notice-count";count.dataset.count=key;count.textContent="0";row.append(label,count);panel.append(row);
}
const compraAvisos=[["cotacao","comprasCotacao","Compras · Solicitações e cotações","cotacao"],["aprovacao","comprasAprovacao","Compras · Aguardando aprovação","aprovacao"],["emissao","comprasEmissao","Compras · Emitir ordem de compra","emissao"],["recebimento","comprasRecebimento","Compras · Aguardando recebimento","recebimento"],["financeiro","comprasFinanceiro","Compras · Documento financeiro pendente","financeiro"]];
for(const [,key,label] of compraAvisos){
 const row=document.createElement("button");row.type="button";row.dataset.notice=key;row.hidden=true;row.style.display="none";
 const title=document.createElement("span");title.textContent=label;
 const count=document.createElement("span");count.className="rp-notice-count";count.dataset.count=key;count.textContent="0";row.append(title,count);panel.append(row);
}
let comprasConsultando=false;
async function checkCompras(){
 if(comprasConsultando)return;comprasConsultando=true;
 try{
 const r=await fetch("/colaborador/api/oficina/industrial/avisos-compras",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Portal":"1"}});
 if(!r.ok&&![401,403].includes(r.status))return;
 const d=r.ok?await r.json():{};
 for(const [k,key] of compraAvisos){const allowed=!!d.allowed?.[k];counts[key]=allowed?Math.max(0,Number(d.counts?.[k])||0):0;const row=panel.querySelector('[data-notice="'+key+'"]');row.hidden=!allowed;row.style.display=allowed?"":"none";}
 render();
 }catch{}finally{comprasConsultando=false;}
}
const detalhes=document.createElement("div");detalhes.hidden=true;detalhes.style.cssText="max-height:260px;overflow:auto;padding:6px;";panel.append(detalhes);
async function checkMateriais(){
 try{
 const r=await fetch("/colaborador/api/oficina/avisos-materiais",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json","X-Portal":"1"}});
 if(!r.ok){if([401,403].includes(r.status)){counts.almoxarifado=counts.retirada=0;materiaisProntos=[];for(const k of ["almoxarifado","retirada"]){const el=panel.querySelector('[data-notice="'+k+'"]');el.hidden=true;el.style.display="none";}detalhes.hidden=true;detalhes.replaceChildren();render();}return;}
 const d=await r.json();counts.almoxarifado=Math.max(0,Number(d.aguardando)||0);counts.retirada=Math.max(0,Number(d.prontos)||0);materiaisProntos=Array.isArray(d.materiais)?d.materiais:[];
 for(const [k,allowed] of [["almoxarifado",d.estoque],["retirada",d.producao]]){const el=panel.querySelector('[data-notice="'+k+'"]');el.hidden=!allowed;el.style.display=allowed?"":"none";}
 render();if(!detalhes.hidden)mostrarRetiradas();
 }catch{}
}
function mostrarRetiradas(){
 detalhes.replaceChildren();
 if(!materiaisProntos.length){const p=document.createElement("p");p.textContent="Nenhum material disponível para retirada.";detalhes.append(p);}
 for(const m of materiaisProntos){const a=document.createElement("a");a.style.cssText="display:block;padding:8px;color:inherit;border-bottom:1px solid #b5c5d2";a.href="/colaborador/oficina/ordens.html?os="+encodeURIComponent(m.os)+"&aba=execucao";a.textContent="OS RX-"+String(m.os).padStart(6,"0")+" · "+m.material+" · "+Number(m.quantidade)/10000+" "+m.unidade;detalhes.append(a);}
 detalhes.hidden=false;
}
function render(){window.dispatchEvent(new CustomEvent("rp-central-source",{detail:{counts:{...counts},materiais:materiaisProntos}}));const total=Object.values(counts).reduce((a,b)=>a+b,0);if(!window.__rpUnifiedNotices){bell.querySelector(".rp-bell-count").textContent=total>99?"99+":String(total);bell.classList.toggle("has-unread",total>0);bell.setAttribute("aria-label",total?total+" notificações não lidas":"Notificações");}panel.querySelectorAll("[data-count]").forEach(el=>{const n=counts[el.dataset.count];el.textContent=n>99?"99+":String(n);el.style.display=n?"inline-block":"none"})}
window.addEventListener("rp-central-total",e=>{const n=Math.max(0,Number(e.detail?.total)||0);bell.querySelector(".rp-bell-count").textContent=n>99?"99+":String(n);bell.classList.toggle("has-unread",n>0);bell.setAttribute("aria-label",n+" notificações");});
window.addEventListener("rp-notification-state",e=>{const d=e.detail||{};if(Object.hasOwn(counts,d.source)){counts[d.source]=Math.max(0,Number(d.count)||0);render()}});
async function checkEmail(){try{const r=await fetch("/colaborador/api/email-corporativo/notificacoes",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}});if(!r.ok)return;const d=await r.json();counts.email=Math.max(0,Number(d.naoLidas)||0);render()}catch{}}
bell.addEventListener("click",()=>{if(window.__rpUnifiedNotices){window.dispatchEvent(new CustomEvent("rp-open-notices",{detail:{anchor:bell}}));return;}panel.classList.toggle("open");bell.setAttribute("aria-expanded",String(panel.classList.contains("open")))});
document.addEventListener("click",e=>{if(window.__rpUnifiedNotices)return;if(!panel.contains(e.target)&&!bell.contains(e.target)){panel.classList.remove("open");bell.setAttribute("aria-expanded","false")}});
panel.addEventListener("click",e=>{const b=e.target.closest("[data-notice]");if(!b)return;const k=b.dataset.notice;if(k==="retirada"){mostrarRetiradas();return;}panel.classList.remove("open");bell.setAttribute("aria-expanded","false");const compra=compraAvisos.find(x=>x[1]===k);if(compra){location.assign("/colaborador/industrial/index.html?contexto=compras&pendencia="+encodeURIComponent(compra[3]));return;}if(k==="almoxarifado"){location.assign("/colaborador/oficina/estoque-dashboard.html?solicitacoes=1");return;}if(k==="email")location.assign("/colaborador/"+(location.pathname.includes("/homologacao/")?"homologacao":"oficial")+"/email-corporativo.html");else if(k==="whatsapp"){const t=document.getElementById("ca-global-alert");if(t)t.click();else location.assign((location.pathname.includes("/painel/")?"/colaborador/painel/oficial/":"/colaborador/oficial/")+"?abrir=atendimento")}else if(window.__rpChatNavReady)window.dispatchEvent(new Event("rp-open-internal-chat"));else location.assign("/colaborador/chat-interno.html")});
checkEmail();setInterval(checkEmail,60000);checkMateriais();setInterval(()=>{if(!document.hidden)checkMateriais();},15000);window.addEventListener("focus",checkMateriais);checkCompras();setInterval(()=>{if(!document.hidden)checkCompras();},15000);window.addEventListener("focus",checkCompras);
})();