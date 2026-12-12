
(()=>{"use strict";
const base="/colaborador/api/menu/ordem", menu=document.getElementById("menu");
if(!menu)return;
const labels={"gestao-alimentacao":"Gestão de Alimentação","cadastro-clientes":"Cadastro de clientes","emissao-notas":"Emissão de Notas","contas-pagar":"Contas a Pagar","contas-receber":"Contas a Receber","estoque-local":"Estoque","inicio":"Início","central-pedidos":"Central de Pedidos","assistencia-tecnica":"Assistência Técnica","monitoramento":"Monitoramento","documentos":"Documentos","pcp":"PCP","tarefas":"Gestão de Tarefas","projetos-patentes":"Projetos e Patentes","marketing":"Marketing","gestao-empresarial":"Gestão Empresarial","ordem-servico":"Ordem de Serviço","contratos":"Contratos","almoxarifado":"Almoxarifado","qualidade":"Setor Teste de Qualidade","rh":"Meu RH","rh.gerenciar":"Painel do RH","seguranca":"Segurança do Trabalho","comunicados":"Comunicados","treinamentos":"Treinamentos","ferramentas":"Ferramentas","aplicativos":"Aplicativos","contatos":"Contatos","suporte":"Suporte / TI","propostas":"Propostas Comerciais","admin.visao":"Administração","admin.telefonia":"Telefonia UserVoz","admin.permissoes":"Permissões de Acesso","admin.ordem":"Organização do Menu","admin.organograma":"Organograma","admin.pessoas":"Colaboradores","admin.candidaturas":"Recrutamento","admin.site":"Gerenciador do Site","admin.drive":"Gestão de Arquivos","admin.email":"Gerenciar Caixas de E-mail","shortcut.whatsapp":"Central de Atendimento","shortcut.chat":"Chat Interno","shortcut.email":"Minha caixa de e-mails","shortcut.phone":"Ligação telefônica"};
Object.assign(labels,{"ambiente-virtual":"Ambiente Virtual","utility.admin":"Administração (atalho)","utility.site":"Gerenciar site"});
const defaults=[...Object.keys(labels).filter(k=>k.startsWith("shortcut.")),...Object.keys(labels).filter(k=>!k.startsWith("shortcut."))];
const key=e=>e.id==="adminLink"?"utility.admin":e.id==="siteLink"?"utility.site":e.hasAttribute("data-sidebar-email")?"shortcut.email":e.id==="contractsNav"?"contratos":e.id==="telefoniaAdminNav"?"admin.telefonia":e.id==="menuOrderNav"?"admin.ordem":e.dataset.adminTab?"admin."+e.dataset.adminTab:e.dataset.menuOrderKey||e.dataset.menuPermissao||e.dataset.tab||e.dataset.module||e.dataset.matriz||(e.matches("a[href*='gestao-arquivos']")?"admin.drive":e.matches("a[href*='email-caixas']")?"admin.email":e.matches("a[href*='propostas-comerciais']")?"propostas":e.id?"nav."+e.id.toLowerCase():e.matches("a[href]")?"link."+e.getAttribute("href").split(/[?#]/)[0].toLowerCase().replace(/[^a-z0-9.:-]+/g,"-"):null);
const shortcut=e=>e.dataset.rpShortcutKey||(e.dataset.open==="whatsapp"?"shortcut.whatsapp":e.dataset.open==="chat"?"shortcut.chat":e.hasAttribute("data-sidebar-email")?"shortcut.email":/ligaç|telefon/i.test(e.textContent)?"shortcut.phone":null);
function discover(){for(const e of menu.querySelectorAll(".sidebar-utility-links a")){if(e.textContent.includes("Portal atual"))e.remove();}for(const e of menu.querySelectorAll("button,a")){const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);if(k&&!["atendimento","chat-interno"].includes(k)&&!labels[k]&&/^[a-z0-9.:-]{1,80}$/.test(k)){labels[k]=e.textContent.trim().replace(/^[^\p{L}\p{N}]+/u,"").trim()||k;defaults.push(k);}}}
const complete=a=>[...new Set([...a.filter(k=>defaults.includes(k)),...defaults])];
discover();let current=[...defaults], hiddenKeys=new Set(), customNames={}, originalText=new WeakMap();
// Keep original DOM ancestry and event handlers; flatten only the layout boxes.
const attendance=document.getElementById("sidebarAttendance");
const style=document.createElement("style");
style.textContent=`
#menu.rp-unified-order{display:flex!important;flex-direction:column!important}
#menu.rp-unified-order #sidebarAttendance,
#menu.rp-unified-order #rp-attendance-dock,
#menu.rp-unified-order #portalAdminMenu:not([hidden]),
#menu.rp-unified-order .sidebar-utility-links{display:contents!important}
#menu.rp-unified-order #portalAdminMenu[hidden]{display:none!important}
#menu.rp-unified-order .portal-admin-label{display:none!important}
#menu.rp-unified-order .rp-order-hidden{display:none!important}
#menu.rp-unified-order [hidden]{display:none!important}
#menu.rp-unified-order :is(button,a){flex-shrink:0}
#menu.rp-unified-order #rp-attendance-dock :is(button,a){margin:2px 4px;width:auto}
`;
document.head.append(style);
menu.classList.add("rp-unified-order");
if(attendance&&attendance.parentElement!==menu)menu.prepend(attendance);
function apply(){
 const before=defaults.length;discover();current=complete(current);
 if(defaults.length!==before)document.getElementById("menuOrderFrame")?.querySelector("iframe")?.contentWindow?.postMessage({type:"rp-menu-catalog",labels,defaults},location.origin);
 // Saved order is authoritative; no module may override its position.
 for(const e of menu.querySelectorAll("button,a")){
  const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);
  if(k&&e.closest("#sidebarAttendance"))e.dataset.rpShortcutKey=k;
  if(k){const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=walker.nextNode()){if(n.parentElement.closest("svg,i,.badge,[class*=count],[class*=badge]")||!/[\p{L}]/u.test(n.nodeValue))continue;if(!originalText.has(n))originalText.set(n,n.nodeValue);const original=originalText.get(n);const next=Object.hasOwn(customNames,k)?original.replace(/[\p{L}].*$/u,()=>customNames[k]):original;if(n.nodeValue!==next)n.nodeValue=next;break;}}
  const i=current.indexOf(k);
  if(i>=0)e.style.setProperty("order",String(i),"important");e.classList.toggle("rp-order-hidden",k!=="admin.ordem"&&hiddenKeys.has(k));
 }
}
async function api(path="",options={}){const r=await fetch(base+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json","X-Portal":"1","Accept":"application/json"}});if(!r.ok){const detail=await r.json().catch(()=>({}));throw Error((detail.erro||"Falha na operação")+" ("+r.status+")");}return r.json();}
async function refresh(){try{const data=await api();current=complete(data.ordem);hiddenKeys=new Set(data.ocultos||[]);customNames=data.nomes||{};apply()}catch(e){console.warn("Organização do menu",e)}}
refresh();window.addEventListener("focus",refresh);setInterval(refresh,60000);
const observer=new MutationObserver(apply);observer.observe(menu,{childList:true,subtree:true});const dock=document.getElementById("sidebarAttendance");if(dock)observer.observe(dock,{childList:true,subtree:true});
const trigger=document.getElementById("menuOrderNav");if(!trigger)return;
trigger.hidden=true;fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(u=>{trigger.hidden=u?.perfil!=="admin";}).catch(()=>{});


trigger.addEventListener("click",()=>{
if(trigger.hidden||document.getElementById("menuOrderFrame"))return;
const main=document.querySelector(".shell > .work > main, .shell > main");if(!main){console.error("Área de conteúdo do portal não encontrada");return;}
const d=document.createElement("section");d.id="menuOrderFrame";d.style.cssText="display:block;flex:none;min-height:0;min-width:0;width:100%;overflow:hidden;background:#041222";
const frame=document.createElement("iframe");frame.src="/colaborador/menu-organizacao-editor.html?v=unified-order-20261211";frame.title="Organização do Menu";frame.style.cssText="display:block;width:100%;height:100%;min-height:0;border:0";d.append(frame);
const css=document.createElement("style");css.textContent="main.rp-menu-editor-open > :not(#menuOrderFrame){display:none!important}main.rp-menu-editor-open{display:flex!important;flex-direction:column;min-width:0;min-height:var(--rp-editor-height, 70vh)!important;height:var(--rp-editor-height, 70vh)!important;flex:1 0 auto!important;overflow:hidden!important;padding:0!important}";document.head.append(css);
main.append(d);main.classList.add("rp-menu-editor-open");
function fit(){const top=d.getBoundingClientRect().top;const h=Math.max(240,Math.floor(window.innerHeight-Math.max(0,top)));d.style.height=h+"px";main.style.setProperty("--rp-editor-height",h+"px");}
fit();requestAnimationFrame(fit);window.addEventListener("resize",fit);
const previous=[...menu.querySelectorAll(".active")];previous.forEach(e=>e.classList.remove("active"));trigger.classList.add("active");
function close(restore){window.removeEventListener("resize",fit);main.style.removeProperty("--rp-editor-height");window.removeEventListener("message",listener);menu.removeEventListener("click",navigate,true);main.classList.remove("rp-menu-editor-open");d.remove();css.remove();trigger.classList.remove("active");if(restore)previous.forEach(e=>e.classList.add("active"))}
function navigate(e){const target=e.target.closest("button,a");if(target&&target!==trigger)close(true)}
function listener(e){if(e.origin!==location.origin||e.source!==frame.contentWindow)return;if(e.data?.type==="rp-menu-close")close(true);if(e.data?.type==="rp-menu-saved")refresh();if(e.data?.type==="rp-menu-catalog"){discover();frame.contentWindow.postMessage({type:"rp-menu-catalog",labels,defaults},location.origin)}}
window.addEventListener("message",listener);menu.addEventListener("click",navigate,true);
});
})();
