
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
discover();let current=[...defaults];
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
  if(i>=0)e.style.order=String(i);
 }
}
async function api(path="",options={}){const r=await fetch(base+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json","X-Portal":"1","Accept":"application/json"}});if(!r.ok){const detail=await r.json().catch(()=>({}));throw Error((detail.erro||"Falha na operação")+" ("+r.status+")");}return r.json();}
async function refresh(){try{current=complete((await api()).ordem);apply()}catch(e){console.warn("Organização do menu",e)}}
refresh();window.addEventListener("focus",refresh);setInterval(refresh,60000);
const observer=new MutationObserver(apply);observer.observe(menu,{childList:true,subtree:true});const dock=document.getElementById("sidebarAttendance");if(dock)observer.observe(dock,{childList:true,subtree:true});
const trigger=document.getElementById("menuOrderNav");if(!trigger)return;
trigger.hidden=true;fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(u=>{trigger.hidden=u?.perfil!=="admin";}).catch(()=>{});
trigger.addEventListener("click",async()=>{
if(trigger.hidden||document.getElementById("menuOrderDialog"))return;
const d=document.createElement("dialog");d.id="menuOrderDialog";d.style.cssText="width:min(760px,92vw);max-height:88vh;background:#10283f;color:#eef5ff;border:1px solid #41617c;border-radius:16px;padding:22px;font:14px system-ui;overflow:auto";
d.innerHTML='<h2 style="margin:0 0 8px">Organização do Menu</h2><p>Arraste os módulos ou use as setas. As permissões não serão alteradas.</p><label>Aplicar para <select id="moScope" style="padding:9px;margin:8px;background:#193a55;color:white"><option value="all">Todos os colaboradores</option><option value="admin">Administradores</option></select></label><label style="display:block;margin:8px 0">Buscar módulo <input id="moSearch" type="search" placeholder="Digite o nome do módulo" style="display:block;width:100%;box-sizing:border-box;padding:10px;background:#193a55;color:white;border:1px solid #41617c;border-radius:7px"></label><p id="moStatus" role="status"></p><div id="moRows" style="max-height:48vh;overflow:auto"></div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><button id="moReset">Restaurar padrão</button><button id="moSave" style="background:#ff902e;color:#102030">Salvar organização</button><button id="moClose">Fechar</button></div>';
document.body.append(d);d.showModal();d.addEventListener("close",()=>d.remove());const $=id=>d.querySelector("#"+id),scope=$("moScope"),status=$("moStatus"),rows=$("moRows");let order=[],drag=null,reset=false,seq=0;
const normalize=s=>s.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();$("moSearch").oninput=()=>draw();
function draw(){rows.replaceChildren();const query=normalize($("moSearch").value.trim());order.forEach((k,i)=>{if(!normalize(labels[k]||k).includes(query))return;const row=document.createElement("div");row.draggable=true;row.style.cssText="display:flex;align-items:center;gap:8px;padding:8px;margin:4px 0;background:#19364f;border-radius:7px";const label=document.createElement("span");label.style.flex="1";label.textContent="☰  "+(i+1)+". "+labels[k];row.append(label);for(const [delta,symbol] of [[-1,"↑"],[1,"↓"]]){const b=document.createElement("button");b.textContent=symbol;b.disabled=i+delta<0||i+delta>=order.length;b.setAttribute("aria-label",(delta<0?"Subir ":"Descer ")+labels[k]);b.onclick=()=>{[order[i],order[i+delta]]=[order[i+delta],order[i]];reset=false;draw()};row.append(b)}row.ondragstart=e=>{drag=k;e.dataTransfer.setData("text/plain",k)};row.ondragover=e=>e.preventDefault();row.ondrop=e=>{e.preventDefault();if(!drag||drag===k)return;order.splice(order.indexOf(drag),1);order.splice(i,0,drag);drag=null;reset=false;draw()};rows.append(row)});if(!rows.children.length)rows.textContent="Nenhum módulo encontrado.";}
async function load(){const n=++seq;status.textContent="Carregando...";$("moSave").disabled=true;try{const data=await api("/config/"+encodeURIComponent(scope.value));if(n!==seq)return;discover();order=complete(data.ordem);reset=false;draw();status.textContent="";$("moSave").disabled=false}catch(e){status.textContent=e.message}}
scope.onchange=load;$("moClose").onclick=()=>d.close();$("moReset").onclick=()=>{order=[...defaults];reset=true;draw();status.textContent="Padrão selecionado. Salve para aplicar."};$("moSave").onclick=async()=>{const target=scope.value;$("moSave").disabled=true;scope.disabled=true;try{await api("/config/"+encodeURIComponent(target),{method:"PUT",body:JSON.stringify({ordem:reset?null:order})});await refresh();status.textContent="Organização salva com sucesso."}catch(e){status.textContent=e.message}finally{$("moSave").disabled=false;scope.disabled=false}};
try{for(const u of await api("/usuarios")){const o=document.createElement("option");o.value="user:"+u.id;o.textContent=u.nome;scope.append(o)}}catch(e){status.textContent=e.message}await load();
});
})();
