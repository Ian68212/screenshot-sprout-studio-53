
(()=>{"use strict";
const base="/colaborador/api/menu/ordem", menu=document.getElementById("menu");
if(!menu)return;
const labels={"inicio":"Início","central-pedidos":"Central de Pedidos","monitoramento":"Monitoramento","documentos":"Documentos","pcp":"PCP","tarefas":"Gestão de Tarefas","projetos-patentes":"Projetos e Patentes","marketing":"Marketing","gestao-empresarial":"Gestão Empresarial","contratos":"Contratos","almoxarifado":"Almoxarifado","qualidade":"Setor Teste de Qualidade","rh":"Meu RH","rh.gerenciar":"Painel do RH","seguranca":"Segurança do Trabalho","comunicados":"Comunicados","treinamentos":"Treinamentos","ferramentas":"Ferramentas","aplicativos":"Aplicativos","contatos":"Contatos","suporte":"Suporte / TI","propostas":"Propostas Comerciais","admin.visao":"Administração","admin.telefonia":"Telefonia UserVoz","admin.permissoes":"Permissões de Acesso","admin.ordem":"Organização do Menu","admin.organograma":"Organograma","admin.pessoas":"Colaboradores","admin.candidaturas":"Recrutamento","admin.site":"Gerenciador do Site","admin.drive":"Gestão de Arquivos","admin.email":"Gerenciar Caixas de E-mail","shortcut.whatsapp":"Central de Atendimento","shortcut.chat":"Chat Interno","shortcut.email":"Minha caixa de e-mails","shortcut.phone":"Ligação telefônica"};
Object.assign(labels,{"ambiente-virtual":"Ambiente Virtual","utility.admin":"Administração (atalho)","utility.site":"Gerenciar site","utility.portal":"Portal atual"});
const defaults=[...Object.keys(labels).filter(k=>k.startsWith("shortcut.")),...Object.keys(labels).filter(k=>!k.startsWith("shortcut."))];
const key=e=>e.id==="adminLink"?"utility.admin":e.id==="siteLink"?"utility.site":e.matches(".sidebar-utility-links a[href*=\"painel.html\"]")?"utility.portal":e.hasAttribute("data-sidebar-email")?"shortcut.email":e.id==="contractsNav"?"contratos":e.id==="telefoniaAdminNav"?"admin.telefonia":e.id==="menuOrderNav"?"admin.ordem":e.dataset.adminTab?"admin."+e.dataset.adminTab:e.dataset.menuPermissao||e.dataset.tab||e.dataset.module||e.dataset.matriz||(e.matches("a[href*='gestao-arquivos']")?"admin.drive":e.matches("a[href*='email-caixas']")?"admin.email":e.matches("a[href*='propostas-comerciais']")?"propostas":null);
const shortcut=e=>e.dataset.open==="whatsapp"?"shortcut.whatsapp":e.dataset.open==="chat"?"shortcut.chat":e.hasAttribute("data-sidebar-email")?"shortcut.email":/ligaç|telefon/i.test(e.textContent)?"shortcut.phone":null;
function discover(){for(const e of menu.querySelectorAll("button,a")){const k=key(e);if(k&&!["atendimento","chat-interno"].includes(k)&&!labels[k]&&/^[a-z0-9.:-]{1,80}$/.test(k)){labels[k]=e.textContent.trim().replace(/^[^\\p{L}\\p{N}]+/u,"").trim()||k;defaults.push(k);}}}
const complete=a=>[...new Set([...a.filter(k=>defaults.includes(k)),...defaults])];
discover();let current=[...defaults], hiddenKeys=new Set();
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
 discover();current=complete(current);
 for(const e of menu.querySelectorAll("button,a")){
  const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);
  const i=current.indexOf(k);
  if(i>=0)e.style.order=String(i);e.classList.toggle("rp-order-hidden",k!=="admin.ordem"&&hiddenKeys.has(k));
 }
}
async function api(path="",options={}){const r=await fetch(base+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json","X-Portal":"1","Accept":"application/json"}});if(!r.ok){const detail=await r.json().catch(()=>({}));throw Error((detail.erro||"Falha na operação")+" ("+r.status+")");}return r.json();}
async function refresh(){try{const data=await api();current=complete(data.ordem);hiddenKeys=new Set(data.ocultos||[]);apply()}catch(e){console.warn("Organização do menu",e)}}
refresh();window.addEventListener("focus",refresh);setInterval(refresh,60000);
const observer=new MutationObserver(apply);observer.observe(menu,{childList:true,subtree:true});const dock=document.getElementById("sidebarAttendance");if(dock)observer.observe(dock,{childList:true,subtree:true});
const trigger=document.getElementById("menuOrderNav");if(!trigger)return;
trigger.hidden=true;fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(u=>{trigger.hidden=u?.perfil!=="admin";}).catch(()=>{});

trigger.addEventListener("click",()=>{
if(trigger.hidden||document.getElementById("menuOrderFrame"))return;
const d=document.createElement("dialog");d.id="menuOrderFrame";d.style.cssText="width:98vw;height:96vh;max-width:none;max-height:none;padding:0;border:1px solid #476785;border-radius:12px;background:#041222;overflow:hidden";
const frame=document.createElement("iframe");frame.src="/colaborador/menu-organizacao-editor.html?v=1";frame.title="Organização do Menu";frame.style.cssText="width:100%;height:100%;border:0";d.append(frame);document.body.append(d);d.showModal();
const listener=e=>{if(e.origin!==location.origin||e.source!==frame.contentWindow)return;if(e.data?.type==="rp-menu-close")d.close();if(e.data?.type==="rp-menu-saved")refresh();if(e.data?.type==="rp-menu-catalog"){discover();frame.contentWindow.postMessage({type:"rp-menu-catalog",labels,defaults},location.origin)}};
window.addEventListener("message",listener);d.addEventListener("close",()=>{window.removeEventListener("message",listener);d.remove()});
});
})();
