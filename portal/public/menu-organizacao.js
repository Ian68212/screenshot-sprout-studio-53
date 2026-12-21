
(()=>{"use strict";
const base="/colaborador/api/menu/ordem", menu=document.getElementById("menu");
if(!menu)return;
const labels={"e-commerce":"E-commerce","venda-rapida":"Venda Rápida","central-demandas":"Central de Demandas","central-vendas":"Central de Vendas","cadastro-fornecedores":"Cadastro de Fornecedores","acessos-externos":"Acessos Externos","gestao-alimentacao":"Gestão de Alimentação","cadastro-clientes":"Cadastro de clientes","emissao-notas":"Emissão de Notas","contas-pagar":"Contas a Pagar","contas-receber":"Contas a Receber","contas-bancarias":"Gestão de Contas Bancárias","estoque-local":"Estoque","gestao-compras":"Gestão de Compras","inicio":"Início","central-pedidos":"Central de Pedidos","assistencia-tecnica":"Assistência Técnica","monitoramento":"Monitoramento","documentos":"Documentos","pcp":"PCP","ordem-producao":"Ordem de Produção","tarefas":"Gestão de Tarefas","projetos-patentes":"Projetos e Patentes","marketing":"Marketing","ordem-servico":"Ordem de Serviço","monitoramento-os":"Monitoramento de OS","gestao-arcos-dourados":"Gestão Arcos Dourados","contratos":"Contratos","almoxarifado":"Almoxarifado","qualidade":"Setor Teste de Qualidade","rh":"Meu RH","rh.gerenciar":"Painel do RH","seguranca":"Segurança do Trabalho","comunicados":"Comunicados","treinamentos":"Treinamentos","ferramentas":"Ferramentas","aplicativos":"Aplicativos","contatos":"Contatos","suporte":"Suporte / TI","propostas":"Propostas Comerciais","admin.visao":"Administração","admin.telefonia":"Telefonia UserVoz","admin.permissoes":"Permissões de Acesso","admin.ordem":"Organização do Menu","admin.organograma":"Organograma","admin.pessoas":"Colaboradores","admin.candidaturas":"Recrutamento","admin.site":"Gerenciador do Site","admin.drive":"Gestão de Arquivos","admin.email":"Gerenciar Caixas de E-mail","shortcut.whatsapp":"Central WhatsApp","shortcut.chat":"Chat Interno","shortcut.email":"Minha caixa de e-mails","shortcut.phone":"Ligação telefônica"};
Object.assign(labels,{"contratos-assinaturas":"Meus contratos para assinatura","admin.controle":"Controle","ambiente-virtual":"Ambiente Virtual","utility.admin":"Administração (atalho)","utility.site":"Gerenciar site"});
const defaults=[...Object.keys(labels).filter(k=>k.startsWith("shortcut.")),...Object.keys(labels).filter(k=>!k.startsWith("shortcut."))];
const key=e=>e.id==="adminLink"?"utility.admin":e.id==="siteLink"?"utility.site":e.hasAttribute("data-sidebar-email")?"shortcut.email":e.id==="contractsNav"?"contratos":e.id==="telefoniaAdminNav"?"admin.telefonia":e.id==="menuOrderNav"?"admin.ordem":e.dataset.adminTab?"admin."+e.dataset.adminTab:e.dataset.menuOrderKey||e.dataset.menuPermissao||e.dataset.tab||e.dataset.module||e.dataset.matriz||(e.matches("a[href*='gestao-arquivos']")?"admin.drive":e.matches("a[href*='email-caixas']")?"admin.email":e.matches("a[href*='propostas-comerciais']")?"propostas":e.id?"nav."+e.id.toLowerCase():e.matches("a[href]")?"link."+e.getAttribute("href").split(/[?#]/)[0].toLowerCase().replace(/[^a-z0-9.:-]+/g,"-"):null);
const shortcut=e=>e.dataset.rpShortcutKey||(e.dataset.open==="whatsapp"?"shortcut.whatsapp":e.dataset.open==="chat"?"shortcut.chat":e.hasAttribute("data-sidebar-email")?"shortcut.email":/ligaç|telefon/i.test(e.textContent)?"shortcut.phone":null);
function discover(){for(const e of menu.querySelectorAll(".sidebar-utility-links a")){if(e.textContent.includes("Portal atual"))e.remove();}for(const e of menu.querySelectorAll("button,a")){const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);if(k&&!(k==="admin.controle"&&e.hidden)&&!["atendimento","chat-interno"].includes(k)&&!labels[k]&&/^[a-z0-9.:-]{1,80}$/.test(k)){labels[k]=e.textContent.trim().replace(/^[^\p{L}\p{N}]+/u,"").trim()||k;defaults.push(k);}}}
const complete=a=>[...new Set([...a.filter(k=>defaults.includes(k)),...defaults])];
discover();let current=[...defaults], hiddenKeys=new Set(), customNames={}, customCategories={}, originalText=new WeakMap();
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

/* Menu visual em categorias — somente apresentação, sem mover os controles reais. */
const categories=[
 ["Cadastros","users",["cadastro-clientes","cadastro-fornecedores","acessos-externos","admin.pessoas","contatos"]],
 ["Pedidos e Serviços","doc",["central-demandas","central-pedidos","venda-rapida","ordem-servico","monitoramento-os","gestao-arcos-dourados","assistencia-tecnica","contratos"]],
 ["Produção e PCP","factory",["pcp","ordem-producao","ordem-de-producao"]],
 ["Estoque e Almoxarifado","box",["almoxarifado","estoque-local","estoque","gestao-compras"]],
 ["Gestão Empresarial","chart",["gestao-empresarial","monitoramento","tarefas"]],
 ["Financeiro","coin",["emissao-notas","contas-pagar","contas-receber","contas-bancarias"]],
 ["Recursos Humanos (RH)","users",["rh","rh.gerenciar","contratos-assinaturas","admin.organograma","admin.candidaturas","gestao-alimentacao","alimentacao","rh.alimentacao"]],
 ["SST – Segurança do Trabalho","shield",["seguranca"]],
 ["Qualidade","shield",["qualidade"]],
 ["Projetos e Patentes","tools",["projetos-patentes"]],
 ["Comercial","users",["e-commerce","central-vendas","propostas","marketing"]],
 ["Documentos e Arquivos","folder",["documentos","comunicados","treinamentos","admin.drive"]],
 ["Administrativo e Sistema","gear",["admin.visao","admin.controle","admin.telefonia","admin.permissoes","admin.ordem","admin.site","admin.email","ambiente-virtual","ferramentas","aplicativos","suporte","utility.admin","utility.site"]]
];
const glyphs={home:"M3 10 12 3 21 10V21H15V14H9V21H3Z",bell:"M18 8A6 6 0 0 0 6 8C6 15 3 15 3 17H21C21 15 18 15 18 8M10 21H14",mail:"M3 5H21V19H3ZM3 6 12 13 21 6",users:"M16 21V18A5 5 0 0 0 11 13H7A5 5 0 0 0 2 18V21M9 4A4 4 0 1 0 9 12A4 4 0 1 0 9 4M17 5A3 3 0 0 1 17 11M18 14Q22 14 22 19V21",doc:"M5 3H14L19 8V21H5ZM14 3V8H19M8 13H16M8 17H16",factory:"M3 21V9L9 13V7L15 12V3H19L21 21ZM7 17H9M13 17H15",box:"M3 7 12 3 21 7V17L12 21 3 17ZM3 7 12 12 21 7M12 12V21",chart:"M3 3V21H21M7 17V12M12 17V8M17 17V4",coin:"M3 6A9 3 0 1 0 21 6A9 3 0 1 0 3 6M3 6V16C3 20 21 20 21 16V6M3 11C3 15 21 15 21 11",shield:"M12 3 21 7V13Q21 19 12 22Q3 19 3 13V7ZM8 12 11 15 16 9",tools:"M14 6 18 2 22 6 18 10 14 9 6 21 3 18 14 6",folder:"M3 6H10L12 9H21V20H3Z",gear:"M12 8A4 4 0 1 0 12 16A4 4 0 1 0 12 8M12 2V6M12 18V22M2 12H6M18 12H22M5 5 8 8M16 16 19 19M5 19 8 16M16 8 19 5"};
function vector(k){return '<svg class="rp-category-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(glyphs[k]||glyphs.doc)+'"/></svg>'}
const categoryKeys=["categoria.cadastros","categoria.pedidos-servicos","categoria.producao-pcp","categoria.estoque-almoxarifado","categoria.gestao-empresarial","categoria.financeiro","categoria.rh","categoria.sst","categoria.qualidade","categoria.projetos-patentes","categoria.comercial","categoria.documentos-arquivos","categoria.administrativo-sistema"];
let categoryPolicy=null, menuPolicy=null, policyPending=false;
function categoryAllowed(i){return categoryPolicy!==null && categoryPolicy[categoryKeys[i]]!==false;}
async function refreshCategoryPolicy(){
 if(policyPending)return;policyPending=true;
 try{
  const response=await fetch("/colaborador/api/menu/minhas",{credentials:"same-origin",cache:"no-store",headers:{"Accept":"application/json"}});
  if(!response.ok)throw Error("Permissões indisponíveis");
  const data=await response.json();
  categoryPolicy=data.categorias||{};menuPolicy=data.botoes||{};
 }catch(error){console.warn("Visibilidade de categorias",error);}
 finally{policyPending=false;renderCategories();}
}
fetch("/colaborador/api/erp-historico/fiscal/acesso").then(r=>r.ok?r.json():null).then(a=>{
 if(!a?.administrar||document.getElementById("vendaRapidaNav"))return;
 const link=document.createElement("a");
 link.id="vendaRapidaNav";link.dataset.menuOrderKey="venda-rapida";link.href="#venda-rapida";
  link.dataset.module="venda-rapida";
 link.textContent="Venda Rápida";menu.append(link);renderCategories();
 document.dispatchEvent(new Event("rp-venda-disponivel"));
}).catch(()=>{});
const categoryIndex=new Map(categories.flatMap((g,i)=>g[2].map(k=>[k,i])));
const fixedPosition=k=>k==="inicio"||k==="agenda"||k.startsWith("shortcut.")||["admin.controle","admin.ordem"].includes(k);
const originalCategory=k=>categoryIndex.get(k)??categories.length-1;
function displayCategory(k){const i=categoryKeys.indexOf(customCategories[k]);return !fixedPosition(k)&&i>=0?i:originalCategory(k)}
function catalog(){return {type:"rp-menu-catalog",labels,defaults,categorias:categories.map(([label],i)=>({id:categoryKeys[i],label})),grupos:Object.fromEntries(defaults.map(k=>[k,k==="inicio"||k==="agenda"||k.startsWith("shortcut.")?"fixos":categoryKeys[originalCategory(k)]]))}}
function focusEditorCategory(i){document.getElementById("menuOrderFrame")?.querySelector("iframe")?.contentWindow?.postMessage({type:"rp-menu-category",category:categoryKeys[i]},location.origin)}
// Uma categoria transitória por vez; as travadas ficam abertas até serem destravadas.
function createCategoryExpansion(){
 const pinned=new Set();
 let current=null;
 return {
  isOpen:i=>pinned.has(i)||current===i,
  isPinned:i=>pinned.has(i),
  open(i){current=pinned.has(i)?null:i;},
  toggle(i){if(pinned.has(i)){current=null;return;}current=current===i?null:i;},
  togglePin(i){
   if(pinned.has(i)){
    pinned.delete(i);
    if(current===null)current=i;
   }else{
    pinned.add(i);
    if(current===i)current=null;
   }
  }
 };
}
const categoryExpansion=createCategoryExpansion();
const activeBefore=new WeakSet();
const lockIcon=locked=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="'+(locked?'M8 11V7a4 4 0 0 1 8 0v4':'M8 11V7a4 4 0 0 1 7.7-1.5')+'M12 15v2"/></svg>';
function categoryControl(name,action){
 const el=document.createElement("span");el.className=name;el.setAttribute("role","button");el.tabIndex=0;
 el.addEventListener("click",e=>{e.stopPropagation();action()});
 el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();action()}});
 return el;
}
const stockCategory=categoryIndex.get("estoque-local");
function stockTarget(){
 if(!categoryAllowed(stockCategory))return null;
 for(const k of ["estoque-local","estoque","almoxarifado"]){
  const target=[...menu.querySelectorAll("button,a")].find(e=>key(e)===k);
  if(eligible(target)&&menuPolicy?.[k]!==false)return target;
 }
 return null;
}
const headers=categories.map(([label,icon],i)=>{
 const h=document.createElement("div");h.className="rp-category-head";h.hidden=true;
 const toggle=categoryControl("rp-category-toggle",()=>{categoryExpansion.toggle(i);renderCategories();focusEditorCategory(i)});
 toggle.setAttribute("aria-label",label);toggle.setAttribute("aria-expanded","false");
 toggle.innerHTML=vector(icon)+"<span class='rp-category-label'>"+label+"</span><span class='rp-category-chevron' aria-hidden='true'>⌄</span>";
 const pin=categoryControl("rp-category-pin",()=>{categoryExpansion.togglePin(i);renderCategories()});
 pin.setAttribute("aria-pressed","false");pin.setAttribute("aria-label","Fixar "+label+" aberto");pin.title="Fixar menu aberto";pin.innerHTML=lockIcon(false);
 h.append(toggle,pin);h.style.order=String(1000+i*1000);
 menu.append(h);return h;
});
const quickTitle=document.createElement("div");quickTitle.className="rp-quick-title";quickTitle.textContent="ϟ  Acesso Rápido";quickTitle.style.order="100";quickTitle.hidden=true;menu.append(quickTitle);
function proxy(label,icon,order,action){
 const node=document.createElement("div");node.className="rp-quick-proxy";node.tabIndex=0;node.setAttribute("role","button");
 node.innerHTML=vector(icon)+"<span>"+label+"</span><span class='rp-quick-count' hidden></span>";node.style.order=String(order);
 node.addEventListener("click",action);node.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();action()}});
 menu.append(node);return node;
}
const notificationPanel=document.createElement("div");notificationPanel.className="rp-quick-notices";notificationPanel.hidden=true;notificationPanel.id="rp-unified-notices";notificationPanel.setAttribute("role","dialog");notificationPanel.setAttribute("tabindex","-1");notificationPanel.setAttribute("aria-label","Central de notificações");document.body.append(notificationPanel);
const realTargets=()=>({email:menu.querySelector("[data-sidebar-email]"),whatsapp:menu.querySelector('[data-open="whatsapp"]'),chat:menu.querySelector('[data-open="chat"]'),pedidos:menu.querySelector("#cp-nav")});
 // Preserve o ambiente de origem ao abrir o e-mail pelo painel administrativo.
 function alignEmailEnvironment(){
  const link=realTargets().email;
  if(!link||!location.pathname.startsWith("/colaborador/painel/"))return;
  const environment=location.pathname.startsWith("/colaborador/painel/oficial")?"oficial":location.pathname.startsWith("/colaborador/painel/homologacao")?"homologacao":null;
  if(!environment)return;
  const url=new URL(link.href,location.origin);
  if(url.origin!==location.origin||!/^\/colaborador\/(oficial|homologacao)\/email-corporativo\.html$/.test(url.pathname))return;
  const expected="/colaborador/"+environment+"/email-corporativo.html";
  if(url.pathname!==expected){url.pathname=expected;link.href=url.pathname+url.search+url.hash;}
 }
const noticeCounts={email:0,whatsapp:0,chat:0,pedidos:0};
let corporateCount=0,corporateAvailable=false,corporateItems=[],noticeFilter="all",noticeAnchor=null,sourceCounts={},rhCounts={},materials=[];
let corporateChecking=false,corporateFailed=false,signaturePending=0,signatureChecking=false;
async function pollSignatures(){if(signatureChecking)return;signatureChecking=true;try{const r=await fetch("/colaborador/api/contratos-assinaturas/avisos",{credentials:"same-origin",cache:"no-store"});if(r.ok)signaturePending=Math.max(0,Number((await r.json()).count)||0);else signaturePending=0;}catch{signaturePending=0;}finally{signatureChecking=false;renderNotices();}}
setTimeout(pollSignatures,1200);setInterval(()=>{if(!document.hidden)pollSignatures()},30000);window.addEventListener("focus",pollSignatures);window.addEventListener("rp-contratos-assinaturas-refresh",pollSignatures);
window.__rpUnifiedNotices=true;
async function pollCorporate(){if(corporateChecking)return;corporateChecking=true;try{const r=await fetch("/colaborador/api/solicitacoes-corporativas/avisos",{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error();const d=await r.json();corporateCount=Math.max(0,Number(d.count)||0);corporateAvailable=d.available===true;corporateItems=Array.isArray(d.pendencias)?d.pendencias:[];corporateFailed=false;}catch{corporateCount=0;corporateAvailable=false;corporateItems=[];corporateFailed=true;}finally{corporateChecking=false;renderNotices();}}
setTimeout(pollCorporate,1000);setInterval(()=>{if(!document.hidden)pollCorporate()},30000);window.addEventListener("focus",pollCorporate);
const notif=proxy("Notificações","bell",2,()=>toggleNotices(notif));
notif.setAttribute("aria-expanded","false");notif.setAttribute("aria-controls",notificationPanel.id);notif.setAttribute("aria-haspopup",window.matchMedia("(max-width:780px)").matches?"false":"dialog");
const email=proxy("E-mails","mail",3,()=>{const target=realTargets().email;if(eligible(target)){if(!notificationPanel.hidden&&mobileNoticesWork())closeNotices();target.click()}});
function eligible(el){
 if(!el||el.closest("[hidden]")||el.classList.contains("rp-order-hidden"))return false;
 if(el.matches("[data-matriz]:not([data-liberado])"))return false;
 if(el.hasAttribute("data-sidebar-email")&&!document.documentElement.hasAttribute("data-caixa-liberada"))return false;
 if(el.classList.contains("telefonia-atalho")&&!document.documentElement.hasAttribute("data-ligacao-liberada"))return false;
 if(el.dataset.open==="chat"||el.dataset.open==="whatsapp"){
  const tab=menu.querySelector('[data-tab="'+(el.dataset.open==="chat"?"chat-interno":"atendimento")+'"]');
  if(!tab||tab.hidden||tab.classList.contains("rp-order-hidden"))return false;
 }
 if(el.dataset.tab==="chat-interno"&&menu.querySelector('[data-open="chat"]'))return false;
 if(el.dataset.tab==="atendimento"&&menu.querySelector('[data-open="whatsapp"]'))return false;
 return true;
}
function setCount(node,n){const b=node.querySelector(".rp-quick-count");const value=n>99?"99+":String(n);if(b.textContent!==value)b.textContent=value;b.hidden=!n}
function mobileNoticesWork(){
  return window.matchMedia("(max-width:780px)").matches?document.querySelector(".shell > .work"):null;
}
function closeNoticeDrawer(){
  document.querySelector(".shell > .side")?.classList.remove("open");
  document.getElementById("menuToggle")?.setAttribute("aria-expanded","false");
}
function syncNoticeLayout(){
  const work=mobileNoticesWork(),previous=notificationPanel.closest(".work");
  if(previous&&previous!==work)previous.classList.remove("rp-notices-page-open");
  if(work&&!notificationPanel.hidden){
   if(notificationPanel.parentElement!==work)work.append(notificationPanel);
   work.classList.add("rp-notices-page-open");
   notificationPanel.setAttribute("role","region");
  }else{
   if(previous)previous.classList.remove("rp-notices-page-open");
   if(notificationPanel.parentElement!==document.body)document.body.append(notificationPanel);
   notificationPanel.setAttribute("role","dialog");
  }
}
function setNoticesExpanded(open){
  for(const trigger of [notif,document.getElementById("rp-mobile-bell")]){
   if(!trigger)continue;
   trigger.setAttribute("aria-expanded",String(open));
   trigger.setAttribute("aria-controls",notificationPanel.id);
   trigger.setAttribute("aria-haspopup",mobileNoticesWork()?"false":"dialog");
  }
}
function closeNotices(restore=false){
  const mobile=!!mobileNoticesWork();
  notificationPanel.hidden=true;syncNoticeLayout();setNoticesExpanded(false);
  const focusTarget=mobile&&noticeAnchor===notif?document.getElementById("rp-mobile-bell"):noticeAnchor;
  if(restore&&focusTarget?.isConnected)focusTarget.focus({preventScroll:true});
  noticeAnchor=null;
}
function focusNotices(){
  const target=mobileNoticesWork()?notificationPanel.querySelector(".rp-n-title strong"):notificationPanel.querySelector(".rp-n-close");
  target?.focus({preventScroll:true});
}
function toggleNotices(anchor){
  if(!notificationPanel.hidden){
   if(mobileNoticesWork()&&anchor===notif){closeNoticeDrawer();focusNotices();return;}
   closeNotices(true);return;
  }
  noticeAnchor=anchor;noticeFilter="all";notificationPanel.hidden=false;
  if(mobileNoticesWork())closeNoticeDrawer();
  syncNoticeLayout();setNoticesExpanded(true);renderNotices();pollCorporate();pollSignatures();focusNotices();
}
window.addEventListener("rp-open-notices",e=>{if(e.detail?.anchor)toggleNotices(e.detail.anchor)});
window.matchMedia("(max-width:780px)").addEventListener("change",()=>{if(!notificationPanel.hidden){syncNoticeLayout();setNoticesExpanded(true);focusNotices()}});
document.addEventListener("pointerdown",e=>{
  if(mobileNoticesWork())return;
  if(!notificationPanel.hidden&&!notificationPanel.contains(e.target)&&!noticeAnchor?.contains(e.target)&&!notif.contains(e.target)&&!document.getElementById("rp-mobile-bell")?.contains(e.target))closeNotices();
});
document.addEventListener("click",e=>{
  if(notificationPanel.hidden||!mobileNoticesWork()||notif.contains(e.target))return;
  if(e.target.closest?.("#menu a[href], #menu button, #menu .rp-quick-proxy, #portalAdminMenu a[href], #portalAdminMenu button"))closeNotices();
},true);
document.addEventListener("rp-portal-module-opening",()=>{if(!notificationPanel.hidden&&mobileNoticesWork())closeNotices()});
document.addEventListener("keydown",e=>{
  if(!notificationPanel.hidden&&e.key==="Escape"){
   if(mobileNoticesWork()&&document.querySelector(".shell > .side")?.classList.contains("open"))return;
   e.preventDefault();closeNotices(true);
  }
});
function nEl(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!=null)el.textContent=value;return el}
function nButton(cls,value,action){const el=nEl("button",cls,value);el.type="button";el.onclick=action;return el}
function renderNotices(){
 const targets=realTargets();email.hidden=!eligible(targets.email);
 const items=[],num=v=>Math.max(0,Number(v)||0),go=url=>()=>window.open(url,"_blank","noopener"),rh=modo=>()=>window.dispatchEvent(new CustomEvent("rp-open-rh",{detail:{modo}}));
 function add(type,module,title,count,action,cta="Abrir"){if(count>0)items.push({type,module,title,count,action,cta});}
 const corpUrl="/colaborador/corporativas.html?modo=pendencias";
 for(const item of corporateItems)add("pending","Solicitações corporativas","SCOR-"+item.id+" · "+item.titulo,1,go(corpUrl+"&id="+encodeURIComponent(item.id)),item.acao);
 add("pending","Solicitações corporativas","Solicitações aguardando sua ação",Math.max(0,corporateCount-corporateItems.length),go(corpUrl),"Ver pendências");
 const purchaseTypes=[["comprasCotacao","Solicitações e cotações","cotacao"],["comprasAprovacao","Aguardando aprovação","aprovacao"],["comprasEmissao","Emitir ordem de compra","emissao"],["comprasRecebimento","Aguardando recebimento","recebimento"],["comprasFinanceiro","Documento financeiro pendente","financeiro"]];
 for(const [key,title,step] of purchaseTypes)add("pending","Gestão de Compras",title,num(sourceCounts[key]),go("/colaborador/industrial/index.html?contexto=compras&pendencia="+step));
 add("pending","Almoxarifado","Solicitações de materiais",num(sourceCounts.almoxarifado),go("/colaborador/oficina/estoque-dashboard.html?solicitacoes=1"));
 for(const m of materials.slice(0,20))add("pending","Produção","OS RX-"+String(m.os).padStart(6,"0")+" · "+m.material,1,go("/colaborador/oficina/ordens.html?os="+encodeURIComponent(m.os)+"&aba=execucao"),"Abrir OS");
 add("pending","Produção","Outros materiais disponíveis para retirada",Math.max(0,num(sourceCounts.retirada)-Math.min(20,materials.length)),go("/colaborador/oficina/estoque-dashboard.html?solicitacoes=1"));
 add("pending","Contratos","Contratos e plenariais para assinar",signaturePending,()=>{const a=menu.querySelector('a[data-module="contratos-assinaturas"]');if(a)a.click();else window.open("/colaborador/contratos-assinaturas.html","_blank","noopener");},"Assinar");
  add("pending","Meu RH","Folhas de ponto para assinar",num(rhCounts.folhas),rh("folhasAssinar"),"Assinar");
 add("pending","Segurança do Trabalho","Documentos ou entregas de EPI pendentes",num(rhCounts.seguranca),rh("seguranca"),"Ver pendências");
 add("pending","Painel do RH","Solicitações na fila da equipe",num(rhCounts.pendentes),rh("pendentes"));
 add("notice","Meu RH","Atualizações de solicitações",num(rhCounts.minhas),rh("minhas"));
 add("notice","Meu RH","Documentos disponíveis",num(rhCounts.documentos),rh("documentos"));
 const titles={email:"E-mail corporativo",whatsapp:"Central de Atendimento",chat:"Chat Interno",pedidos:"Central de Pedidos"};
 const descriptions={email:"Mensagens não lidas",whatsapp:"Conversas com novos avisos",chat:"Novas mensagens",pedidos:"Pedidos com notificações"};
 for(const [k,t] of Object.entries(targets))if(eligible(t))add("notice",titles[k],descriptions[k],num(noticeCounts[k]),()=>{if(eligible(t))t.click()});
 const pending=items.filter(x=>x.type==="pending").reduce((n,x)=>n+x.count,0),news=items.filter(x=>x.type==="notice").reduce((n,x)=>n+x.count,0);
 setCount(notif,pending+news);setCount(email,eligible(targets.email)?noticeCounts.email:0);
 notif.setAttribute("aria-label","Notificações: "+pending+" pendências e "+news+" avisos");
 window.dispatchEvent(new CustomEvent("rp-central-total",{detail:{total:pending+news}}));
 if(notificationPanel.hidden)return;
 const active=document.activeElement,focusKey=notificationPanel.contains(active)?active?.dataset?.focusKey:null,scroll=notificationPanel.querySelector(".rp-n-list")?.scrollTop||0;
 const shortcutsOpen=notificationPanel.querySelector(".rp-n-links")?.open||false;
  const head=nEl("div","rp-n-head"),title=nEl("div","rp-n-title");const heading=nEl("strong","","Notificações");heading.tabIndex=-1;heading.dataset.focusKey="heading";heading.setAttribute("role","heading");heading.setAttribute("aria-level","1");title.append(heading);
  const close=nButton("rp-n-close","×",()=>closeNotices(true));close.setAttribute("aria-label","Fechar notificações");close.dataset.focusKey="close";head.append(title,close);
  function changeFilter(key){
   noticeFilter=key;
   const oldList=notificationPanel.querySelector(".rp-n-list");if(oldList)oldList.scrollTop=0;
   renderNotices();
  }
  const summary=nEl("div","rp-n-summary");
  for(const [key,label,count] of [["pending","Pendências",pending],["notice","Novos avisos",news]]){
   const btn=nButton("rp-n-stat "+key,"",()=>changeFilter(key));btn.dataset.focusKey="stat-"+key;btn.append(nEl("strong","",count),nEl("span","",label));btn.setAttribute("aria-pressed",String(noticeFilter===key));summary.append(btn);
  }
  const filters=nEl("div","rp-n-filters");filters.setAttribute("role","group");filters.setAttribute("aria-label","Filtrar notificações");
  for(const [key,label,count] of [["all","Todas",pending+news],["pending","Pendências",pending],["notice","Avisos",news]]){
   const b=nButton(noticeFilter===key?"active":"",label+" ("+count+")",()=>changeFilter(key));b.dataset.focusKey="tab-"+key;b.setAttribute("aria-pressed",String(noticeFilter===key));filters.append(b);
  }
  const list=nEl("div","rp-n-list");list.setAttribute("aria-label","Lista de notificações");
  const icons={"Solicitações corporativas":"doc","Gestão de Compras":"box","Almoxarifado":"box","Produção":"factory","Contratos":"doc","Meu RH":"users","Painel do RH":"users","Segurança do Trabalho":"shield","E-mail corporativo":"mail","Central de Atendimento":"bell","Chat Interno":"users","Central de Pedidos":"doc"};
  for(const type of ["pending","notice"]){
   if(noticeFilter!=="all"&&noticeFilter!==type)continue;
   const rows=items.filter(x=>x.type===type);
   if(!rows.length)continue;
   list.append(nEl("h3","",type==="pending"?"Aguardando sua ação":"Novos avisos"));
   for(const item of rows){
    const row=nButton("rp-n-item "+type,"",()=>{closeNotices();item.action()});
    row.dataset.focusKey=type+"-"+item.module+"-"+item.title;
    row.setAttribute("aria-label",item.cta+": "+item.module+", "+item.title+", "+item.count);
    const icon=nEl("span","rp-n-icon");icon.innerHTML=vector(icons[item.module]||"bell");
    const body=nEl("span","rp-n-body");body.append(nEl("strong","",item.title),nEl("small","",item.module));
    const count=nEl("span","rp-n-number",item.count),arrow=nEl("span","rp-n-chevron","›");arrow.setAttribute("aria-hidden","true");
    row.append(icon,body,count,arrow);list.append(row);
   }
  }
  if(!list.childElementCount){const empty=nEl("div","rp-n-empty");empty.append(nEl("strong","","Tudo em dia por aqui"),nEl("span","","Nenhum item nesta categoria."));list.append(empty)}
  if(corporateFailed)list.append(nEl("p","rp-n-warning","Não foi possível consultar as solicitações corporativas agora."));
  const links=nEl("details","rp-n-links");links.open=shortcutsOpen;
  const linkTitle=nEl("summary","","Atalhos dos módulos");linkTitle.dataset.focusKey="shortcuts";links.append(linkTitle);
  const linkList=nEl("div","rp-n-links-list");
  if(corporateAvailable)linkList.append(nButton("","Minhas solicitações",()=>{closeNotices();go(corpUrl)()}));
  for(const [k,t] of Object.entries(targets))if(eligible(t))linkList.append(nButton("",titles[k],()=>{closeNotices();t.click()}));
  if(linkList.childElementCount){links.append(linkList);list.append(links)}
  const footer=nEl("div","rp-n-footer","Pendências permanecem até serem resolvidas.");
  notificationPanel.replaceChildren(head,summary,filters,list,footer);list.scrollTop=scroll;
  if(focusKey)[...notificationPanel.querySelectorAll("[data-focus-key]")].find(el=>el.dataset.focusKey===focusKey)?.focus({preventScroll:true});
}
window.addEventListener("rp-notification-state",e=>{const d=e.detail||{};if(Object.hasOwn(noticeCounts,d.source)){noticeCounts[d.source]=Math.max(0,Number(d.count)||0);renderNotices()}});
window.addEventListener("rp-central-source",e=>{sourceCounts=e.detail?.counts||{};materials=Array.isArray(e.detail?.materiais)?e.detail.materiais:[];for(const k of Object.keys(noticeCounts))if(Object.hasOwn(sourceCounts,k))noticeCounts[k]=Math.max(0,Number(sourceCounts[k])||0);renderNotices()});
window.addEventListener("rp-rh-notificacoes",e=>{rhCounts=e.detail?.counts||{};renderNotices()});
// Estado visual exclusivo: não altera as classes de navegação usadas pelos módulos.
function syncSingleSelection(){
 const targets=realTargets();
 const allowed=e=>eligible(e)&&!e.classList.contains("rp-category-closed")&&!e.classList.contains("rp-category-denied");
 const opened=e=>allowed(e)&&(e.classList.contains("active")||e.getAttribute("aria-expanded")==="true");
 const phone=menu.querySelector(".telefonia-atalho");
 const mailOpen=eligible(targets.email)&&(targets.email.getAttribute("aria-current")==="page"||location.hash==="#email");
 const regular=[...menu.querySelectorAll(":is(button,a):is(.rp-category-item,.rp-menu-top)")].filter(e=>allowed(e)&&(e.classList.contains("active")||e.getAttribute("aria-current")==="page"));
 const selected=opened(phone)?phone:opened(targets.chat)?targets.chat:opened(targets.whatsapp)?targets.whatsapp:mailOpen?email:regular.find(e=>e.dataset.tab!=="inicio")||regular[0]||null;
 for(const e of menu.querySelectorAll(".rp-single-selected,.rp-category-item,.rp-menu-top,.rp-menu-communication,.rp-quick-proxy")){
  e.classList.toggle("rp-single-selected",e===selected);
 }
}
// Dois grupos no mesmo nav: preserva IDs, delegação de eventos e permissões.
const fixedArea=document.createElement("div"), moduleArea=document.createElement("div");
fixedArea.className="rp-menu-fixed";fixedArea.setAttribute("role","group");fixedArea.setAttribute("aria-label","Atalhos fixos");
moduleArea.className="rp-menu-modules";moduleArea.setAttribute("role","group");moduleArea.setAttribute("aria-label","Módulos do portal");moduleArea.tabIndex=0;
menu.append(fixedArea,moduleArea);
function partitionMenu(){
 for(const node of [...menu.children]){
  if(node===fixedArea||node===moduleArea)continue;
  const k=node.matches("button,a")?key(node):null;
  const fixed=node===attendance||node===quickTitle||node.classList.contains("rp-quick-proxy")||k==="inicio"||k==="agenda"||k?.startsWith("shortcut.");
  (fixed?fixedArea:moduleArea).append(node);
 }
}
function renderCategories(){
 partitionMenu();
 alignEmailEnvironment();
 const visible=categories.map(()=>false),categoryItems=[];let hasQuick=false,hasAgenda=false,hasHome=false,quickCount=0;
 for(const e of menu.querySelectorAll("button,a")){
  const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);
  if(!k)continue;
  const isQuick=k.startsWith("shortcut.");
  const isTop=k==="inicio"||k==="agenda";
  const g=displayCategory(k);
  const moduleKey=k==="ordem-producao"?"pcp":k;
  const allowed=eligible(e)&&(["admin.controle","admin.ordem"].includes(k)||isTop||isQuick||categoryAllowed(originalCategory(k))&&categoryAllowed(g)&&menuPolicy?.[moduleKey]!==false);
  e.classList.toggle("rp-category-denied",!isTop&&!isQuick&&!allowed);
  e.classList.toggle("rp-category-item",!isTop&&!isQuick);
  e.classList.toggle("rp-menu-top",isTop);
  e.classList.toggle("rp-menu-communication",isQuick&&k!=="shortcut.email");
  if(k==="shortcut.email"){
   // Preserve the original clickable anchor for the upper E-mails proxy and the real unread counter.
   // Inline important also defeats the older high-specificity dock display rules.
   if(e.style.getPropertyValue("display")!=="none"||e.style.getPropertyPriority("display")!=="important")e.style.setProperty("display","none","important");
  }
  if(isTop){
   if(allowed){if(k==="agenda")hasAgenda=true;else hasHome=true;}
   e.style.setProperty("order",k==="inicio"?"1":"4","important");e.classList.remove("rp-category-closed");
   if(k==="inicio"&&!e.querySelector(".rp-category-icon")){
    const node=[...e.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&/[\p{L}]/u.test(n.nodeValue));
    if(node){node.nodeValue=node.nodeValue.replace(/^[^\p{L}\p{N}]+/u,"");originalText.delete(node)}
    e.insertAdjacentHTML("afterbegin",vector("home"));
   }
  }
  else if(isQuick){
   const index=["shortcut.whatsapp","shortcut.chat","shortcut.email","shortcut.phone"].indexOf(k);
   e.style.setProperty("order",String(110+Math.max(0,index)),"important");e.dataset.rpColor=k.split(".")[1];e.classList.remove("rp-category-closed");
   if(k==="shortcut.whatsapp"){
    const label=[...e.children].find(n=>n.tagName==="SPAN"&&!n.matches(".rp-dock-icon,.rp-dock-count,.ca-attention-count"));
    if(label&&label.textContent!=="Central WhatsApp"){label.textContent="Central WhatsApp";if(label.firstChild)originalText.set(label.firstChild,"Central WhatsApp")}
    e.setAttribute("aria-label","Central WhatsApp");
   }
   const dockIcon=e.querySelector(".rp-dock-icon");
   if(dockIcon&&(k==="shortcut.chat"||k==="shortcut.phone")&&!dockIcon.classList.contains("rp-icon-refined")){
    dockIcon.classList.add("rp-icon-refined");
    dockIcon.innerHTML=k==="shortcut.chat"?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11a8 8 0 0 1-8 8H4l2-5a8 8 0 1 1 15-3Z"/><path d="M8 11h.1m4 0h.1m4 0h.1"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 3 4 4-2 3a14 14 0 0 0 7 7l3-2 4 4-2 2C9 21 3 15 3 5Z"/></svg>';
   }
   if(allowed&&k!=="shortcut.email"){hasQuick=true;quickCount++;}
  }else{
   const i=current.indexOf(k);const position=k==="venda-rapida"&&current.includes("central-pedidos")?current.indexOf("central-pedidos")*2+1:i<0?999:i*2;e.style.setProperty("order",String(1001+g*1000+position),"important");
   const active=e.classList.contains("active")||e.getAttribute("aria-current")==="page";
   if(active&&!activeBefore.has(e)&&allowed){categoryExpansion.open(g);activeBefore.add(e)}
   if(!active)activeBefore.delete(e);
   if(allowed)visible[g]=true;
   e.dataset.rpCategory=String(g);
   categoryItems.push([e,g]);
  }
 }
 // Resolve todas as mudanças de expansão antes de pintar os itens, inclusive navegação por atalhos.
 for(const [el,g] of categoryItems)el.classList.toggle("rp-category-closed",(!categoryAllowed(g)&&!["admin.controle","admin.ordem"].includes(key(el)))||!categoryExpansion.isOpen(g));
 headers.forEach((h,i)=>{
  const ownerControl = categoryIndex.get("admin.controle")===i && (eligible(document.getElementById("maintenanceNav"))||eligible(document.getElementById("menuOrderNav")));
  const show=(categoryAllowed(i)||ownerControl)&&visible[i];if(h.hidden===show)h.hidden=!show;
  
  const open=categoryExpansion.isOpen(i),locked=categoryExpansion.isPinned(i),toggle=h.querySelector(".rp-category-toggle"),pin=h.querySelector(".rp-category-pin");
  if(toggle.getAttribute("aria-expanded")!==String(open))toggle.setAttribute("aria-expanded",String(open));
  if(pin.getAttribute("aria-pressed")!==String(locked)){
   pin.setAttribute("aria-pressed",String(locked));pin.innerHTML=lockIcon(locked);
   pin.title=locked?"Destravar menu":"Fixar menu aberto";pin.setAttribute("aria-label",(locked?"Destravar ":"Fixar aberto: ")+categories[i][0]);
  }
  h.classList.toggle("rp-category-expanded",open);h.classList.toggle("rp-category-pinned",locked);h.classList.remove("rp-category-selected");
 });
 if(quickTitle.hidden===hasQuick)quickTitle.hidden=!hasQuick;
 const quickSpan=12/Math.max(1,Math.min(3,quickCount));
 if(menu.style.getPropertyValue("--rp-quick-span")!==String(quickSpan))menu.style.setProperty("--rp-quick-span",String(quickSpan));
 // Keep the live notification panel stable while module observers update the DOM.
 const emailAllowed=eligible(realTargets().email);
 if(email.hidden===emailAllowed)email.hidden=!emailAllowed;
 const topCount=1+Number(emailAllowed)+Number(hasHome)+Number(hasAgenda);
 const topSpan=12/topCount;
 if(menu.style.getPropertyValue("--rp-top-span")!==String(topSpan))menu.style.setProperty("--rp-top-span",String(topSpan));
 syncSingleSelection();
}
menu.classList.add("rp-category-menu");
const notificationStyle=document.createElement("style");notificationStyle.textContent=`
#rp-unified-notices{position:fixed;inset:0 0 0 auto;width:min(440px,100vw);height:100vh;height:100dvh;z-index:2147483000;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:20px;background:#10283c;color:#eaf2fb;border-left:1px solid #2c4b62;box-shadow:-12px 0 44px #00101d88;font:14px/1.4 "Segoe UI",Arial,sans-serif;overflow:hidden}
 #rp-unified-notices[hidden]{display:none!important}
 #rp-unified-notices *{box-sizing:border-box}
 #rp-unified-notices button{font:inherit;cursor:pointer;border:0;color:inherit;background:transparent;border-radius:8px;min-width:0}
 #rp-unified-notices :is(button,summary):focus-visible{outline:2px solid #9acfff;outline-offset:-2px}
 #rp-unified-notices .rp-n-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none}
 #rp-unified-notices .rp-n-title strong{font-size:23px;font-weight:700;letter-spacing:-.5px}
 #rp-unified-notices .rp-n-close{background:#1b374d;width:40px;height:40px;font-size:26px;line-height:1;flex:none}
 #rp-unified-notices .rp-n-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;flex:none}
 #rp-unified-notices .rp-n-stat{display:flex;align-items:center;gap:10px;text-align:left;padding:12px;background:#193951;border-radius:9px;min-height:62px}
 #rp-unified-notices .rp-n-stat.pending{background:#382e24}
 #rp-unified-notices .rp-n-stat strong{font-size:28px;line-height:1;color:#89c5ff;font-variant-numeric:tabular-nums}
 #rp-unified-notices .rp-n-stat.pending strong{color:#ffbc65}
 #rp-unified-notices .rp-n-stat span{font-size:12px;color:#dfebf4}
 #rp-unified-notices .rp-n-stat[aria-pressed="true"]{box-shadow:inset 0 0 0 1px #82b9e6}
 #rp-unified-notices .rp-n-filters{display:flex;gap:3px;padding:3px;background:#091d2c;border-radius:9px;flex:none}
 #rp-unified-notices .rp-n-filters button{flex:1;min-height:39px;padding:6px 3px;font-size:12px;color:#b3c8d9;white-space:normal}
 #rp-unified-notices .rp-n-filters button.active{background:#25567e;color:white;font-weight:650}
 #rp-unified-notices .rp-n-list{flex:1 1 0;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#3a5c76 transparent;padding:0 2px}
 #rp-unified-notices h3{font-size:11px;letter-spacing:.45px;text-transform:uppercase;margin:18px 0 5px;padding:0 4px;color:#a8bbcc;font-weight:650}
 #rp-unified-notices h3:first-child{margin-top:4px}
 #rp-unified-notices .rp-n-item{width:100%;display:flex;gap:10px;align-items:center;min-height:64px;padding:10px 4px;text-align:left;border-bottom:1px solid #284457;border-radius:0}
 #rp-unified-notices .rp-n-item:hover,#rp-unified-notices .rp-n-item:focus-visible{background:#19384e}
 #rp-unified-notices .rp-n-icon{flex:none;display:grid;place-items:center;width:35px;height:35px;background:#1c4566;color:#91ccff;border-radius:9px}
 #rp-unified-notices .rp-n-icon svg{display:block;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
 #rp-unified-notices .pending .rp-n-icon{background:#513b26;color:#ffbf69}
 #rp-unified-notices .rp-n-body{flex:1;min-width:0;display:grid;gap:3px;overflow-wrap:anywhere}
 #rp-unified-notices .rp-n-body strong{font-size:14px;font-weight:650;line-height:1.3}
 #rp-unified-notices .rp-n-body small{color:#aec4d7;font-size:12px;line-height:1.25}
 #rp-unified-notices .rp-n-number{flex:none;background:#234964;color:#b9dcff;font-size:12px;font-weight:700;padding:4px 8px;border-radius:18px;font-variant-numeric:tabular-nums}
 #rp-unified-notices .pending .rp-n-number{background:#493626;color:#ffc77e}
 #rp-unified-notices .rp-n-chevron{color:#9bb5c8;font-size:23px;font-weight:400;line-height:1;flex:none}
 #rp-unified-notices .rp-n-empty{display:grid;gap:5px;text-align:center;padding:32px 6px;color:#d2e1ec}
 #rp-unified-notices .rp-n-empty span{color:#9fb5c6;font-size:12px}
 #rp-unified-notices .rp-n-links{margin:16px 4px 4px;color:#b8d4e9;font-size:12px}
 #rp-unified-notices .rp-n-links summary{padding:8px 0;cursor:pointer}
 #rp-unified-notices .rp-n-links-list{display:flex;flex-wrap:wrap;gap:6px}
 #rp-unified-notices .rp-n-links-list button{font-size:12px;background:#193951;padding:8px 10px}
 #rp-unified-notices .rp-n-footer{flex:none;border-top:1px solid #2c485d;padding:10px 0 0;text-align:center;color:#a7bfd1;font-size:11px}
 #rp-unified-notices .rp-n-warning{font-size:12px;color:#ffc277;margin:8px 4px}
 @media(max-width:780px){
  .shell:has(> .work.rp-notices-page-open){height:100vh!important;height:100dvh!important;min-height:0!important;overflow:hidden!important}
  body:has(.work.rp-notices-page-open){padding-bottom:0!important}
  .shell > .work.rp-notices-page-open{display:flex!important;flex-direction:column!important;height:100vh!important;height:100dvh!important;max-height:100dvh!important;min-height:0!important;overflow:hidden!important;padding-bottom:0!important}
  .work.rp-notices-page-open > .top{position:relative!important;top:auto!important;flex-shrink:0!important}
  .work.rp-notices-page-open > :not(.top):not(#rp-unified-notices){display:none!important}
  .work.rp-notices-page-open > #rp-unified-notices{position:relative;inset:auto;width:100%;height:auto;flex:1 1 0%;min-height:0;min-width:0;z-index:auto;border:0;border-radius:0;box-shadow:none;padding:14px 14px calc(12px + env(safe-area-inset-bottom,0px));gap:10px;background:#091f35}
  .work.rp-notices-page-open #rp-unified-notices .rp-n-close{display:none}
  .work.rp-notices-page-open #rp-unified-notices .rp-n-title strong:focus{outline:none}
  body > #rp-unified-notices{inset:0;width:100%;border:0;border-radius:0;box-shadow:none;padding:14px}
  body:has(.work.rp-notices-page-open) > #rp-attendance-dock{display:none!important}
  #rp-unified-notices .rp-n-stat{padding:10px;gap:8px}
  #rp-unified-notices .rp-n-item{min-height:62px}
 }
`;document.head.append(notificationStyle);
const stockStyle=document.createElement("style");stockStyle.textContent="#menu.rp-category-menu .rp-stock-direct .rp-category-toggle{width:100%;flex:1}#menu.rp-category-menu .rp-stock-direct.rp-category-selected{border-color:#ff9b2d;background:linear-gradient(145deg,#62401c,#231c16);color:#fff}";document.head.append(stockStyle);
const permissionStyle=document.createElement("style");permissionStyle.textContent=".side #menu.rp-unified-order.rp-category-menu .rp-category-head[hidden],.side #menu.rp-unified-order.rp-category-menu :is(button,a).rp-category-denied{display:none!important}";document.head.append(permissionStyle);
const categoryStyle=document.createElement("style");
categoryStyle.textContent=
"#menu.rp-unified-order.rp-category-menu{display:grid!important;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-flow:row;align-content:start;gap:4px 5px;padding:4px 2px 10px;scrollbar-color:#345d7b transparent}"+
"#menu.rp-category-menu :is(.rp-category-head,.rp-category-item,.rp-quick-title,.rp-quick-notices){grid-column:1/-1}"+
"#menu.rp-category-menu [hidden],#menu.rp-category-menu .rp-category-closed{display:none!important}"+
"#menu.rp-category-menu .rp-category-head{display:flex;align-items:center;gap:8px;min-height:35px;padding:8px 8px;background:linear-gradient(100deg,#153d59,#0a2337);border:1px solid #245578;border-left:3px solid #245578;border-radius:8px;font:600 12px/1.2 'Segoe UI',Arial,sans-serif;color:#edf5ff;cursor:pointer}"+
"#menu.rp-category-menu .rp-category-head:is(:hover,.rp-category-expanded){border-left-color:#ff8d22;background:linear-gradient(100deg,#1c4563,#0b263b)}"+
"#menu.rp-category-menu .rp-category-chevron{margin-left:auto;color:#b9d3e5;font-size:15px}#menu.rp-category-menu .rp-category-expanded .rp-category-chevron{transform:rotate(180deg)}"+
"#menu.rp-category-menu .rp-category-icon{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}"+
".side #menu.rp-category-menu :is(button,a).rp-category-item{margin:0!important;width:auto!important;min-width:0;min-height:30px;padding:7px 9px!important;border-radius:6px;color:#d4e4f1;font:400 12px/1.3 'Segoe UI',Arial,sans-serif!important;background-color:#081e30;border:1px solid #173b54}"+
".side #menu.rp-category-menu :is(button,a).rp-category-item:is(:hover,.active,[aria-current=page]){background:#214664;color:#fff}"+
"#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy,.rp-menu-communication){position:relative;min-width:0;grid-column:span 3;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-height:60px;margin:0!important;padding:6px 2px!important;width:100%!important;text-align:center!important;border:1px solid #2d6c99;border-radius:9px;background:linear-gradient(145deg,#174562,#071b2c);font:600 10px/1.15 'Segoe UI',Arial,sans-serif!important;white-space:normal;overflow-wrap:anywhere;color:#edf5ff;cursor:pointer;box-shadow:inset 0 1px #ffffff14}"+
"#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy,.rp-menu-communication)[hidden],#menu.rp-category-menu .rp-order-hidden,#menu.rp-category-menu [data-matriz]:not([data-liberado]){display:none!important}"+
"html:not([data-caixa-liberada]) #menu.rp-category-menu [data-sidebar-email],html:not([data-ligacao-liberada]) #menu.rp-category-menu .telefonia-atalho{display:none!important}"+
".side:not(:has(#menu [data-tab=chat-interno]:not([hidden]):not(.rp-order-hidden))) #menu.rp-category-menu [data-open=chat],.side:not(:has(#menu [data-tab=atendimento]:not([hidden]):not(.rp-order-hidden))) #menu.rp-category-menu [data-open=whatsapp]{display:none!important}"+
"#menu.rp-category-menu .rp-menu-top.active{border-color:#ff9b2d;background:linear-gradient(145deg,#62401c,#231c16)}"+
"#menu.rp-category-menu .rp-quick-title{font:700 12px/1.3 'Segoe UI',Arial,sans-serif;padding:7px 7px 2px;border-top:1px solid #285679;margin-top:5px;color:#eaf5ff}"+
"#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication{min-height:70px;flex-direction:column;justify-content:center;align-items:center;text-align:center;font-size:10px!important;padding:6px 2px!important;margin:0!important}"+
"#menu.rp-category-menu .rp-menu-communication[data-rp-color=whatsapp]{background:linear-gradient(145deg,#166f4b,#092d25)!important;border-color:#36b27b!important}"+
"#menu.rp-category-menu .rp-menu-communication[data-rp-color=chat]{background:linear-gradient(145deg,#815014,#332411)!important;border-color:#b77d32!important}"+
"#menu.rp-category-menu .rp-menu-communication[data-rp-color=email]{background:linear-gradient(145deg,#1261a3,#102f50)!important;border-color:#408dce!important}"+
"#menu.rp-category-menu .rp-menu-communication[data-rp-color=phone]{background:linear-gradient(145deg,#613b92,#302046)!important;border-color:#895fc1!important}"+
"#menu.rp-category-menu #rp-attendance-dock .rp-dock-icon svg{width:19px;height:19px}"+
"#menu.rp-category-menu :is(.rp-quick-count,.rp-dock-count){position:absolute!important;top:3px;right:3px;min-width:16px;padding:2px 4px;background:#e3324b;color:white;border-radius:12px;font-size:10px;text-align:center}"+
"#menu.rp-category-menu .rp-quick-notices{padding:7px;background:#102d43;border:1px solid #285679;border-radius:8px;font-size:12px}"+
"#menu.rp-category-menu .rp-notice-entry{padding:8px;cursor:pointer;border-radius:5px}#menu.rp-category-menu .rp-notice-entry:hover{background:#214664}"+
"#menu.rp-category-menu :is(.rp-category-head,.rp-quick-proxy,.rp-notice-entry):focus-visible{outline:2px solid #ff9c32;outline-offset:-2px}"+
"@media(max-width:780px){#menu.rp-category-menu .rp-category-head{min-height:42px}#menu.rp-category-menu .rp-menu-communication{min-height:72px}}";
categoryStyle.textContent+=
 "#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy){grid-column:span var(--rp-top-span,4);min-height:58px;gap:5px;padding:8px 5px!important}"+
 "#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{position:relative!important;display:flex!important;flex-direction:column!important;justify-content:center!important;align-items:center!important;gap:5px!important;min-height:78px!important;padding:9px 4px!important;box-sizing:border-box;overflow:hidden;line-height:1.18!important;border-radius:9px!important}"+
 "#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication[hidden],#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication.rp-order-hidden,html:not([data-caixa-liberada]) #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock [data-sidebar-email],html:not([data-ligacao-liberada]) #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .telefonia-atalho,.side:not(:has(#menu [data-tab=chat-interno]:not([hidden]):not(.rp-order-hidden))) #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock [data-open=chat],.side:not(:has(#menu [data-tab=atendimento]:not([hidden]):not(.rp-order-hidden))) #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock [data-open=whatsapp]{display:none!important}"+
 "#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication .rp-dock-icon{display:grid;place-items:center;flex:0 0 20px;width:20px;height:20px;margin:0!important;color:#fff;line-height:1}"+
 "#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication .rp-dock-icon svg{display:block;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}"+
 "#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication>span:not(.rp-dock-icon):not(.rp-dock-count):not(.ca-attention-count){display:block;max-width:100%;margin:0!important;text-align:center;line-height:1.18;overflow-wrap:anywhere}"+
 "#menu.rp-category-menu .rp-quick-proxy .rp-quick-count,#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication :is(.rp-dock-count,.ca-attention-count){position:absolute!important;inset:3px 3px auto auto!important;display:grid;place-items:center;min-width:17px;height:17px;line-height:1;margin:0!important;padding:0 4px!important;border:0;border-radius:12px;background:#e3324b;color:#fff;font:700 10px/1 'Segoe UI',Arial,sans-serif;z-index:2}"+
 "#menu.rp-category-menu .rp-quick-proxy .rp-quick-count[hidden],#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication :is(.rp-dock-count,.ca-attention-count)[hidden]{display:none!important}"+
 "#menu.rp-category-menu .rp-category-head{margin-top:2px;min-height:35px}"+
 ".side #menu.rp-category-menu :is(button,a).rp-category-item{margin:0 3px 0 8px!important;width:auto!important;min-height:30px;border-color:#21435d;border-radius:6px}"+
 "#menu.rp-category-menu .rp-quick-title{margin-top:5px;margin-bottom:2px;padding:7px 6px 2px}"+
 "@media(max-width:780px){#menu.rp-category-menu .rp-category-head{min-height:42px}#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{min-height:82px!important}}";
// O atalho superior encaminha ao elemento original, mantido no DOM para navegação, permissões e notificações.
categoryStyle.textContent += "#menu.rp-category-menu [data-sidebar-email],#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a)[data-sidebar-email]{display:none!important}"+
 "#menu.rp-category-menu .rp-menu-communication{grid-column:span var(--rp-quick-span,4)}";
// Mesma largura e tipografia em todos os módulos; não modifica a marca animada.
categoryStyle.textContent += `
.shell > .side:has(> #menu.rp-category-menu){box-sizing:border-box;width:320px!important;min-width:320px!important;max-width:320px!important;flex:0 0 320px!important}
.shell > .side:has(> #menu.rp-category-menu) > #sidebarProfile{margin:5px 9px 9px!important}
#menu.rp-unified-order.rp-category-menu{padding:4px 7px 12px!important;gap:5px 5px;overflow-x:hidden;scrollbar-gutter:stable;box-sizing:border-box}
#menu.rp-category-menu,#menu.rp-category-menu :is(button,a,[role=button]),#sidebarProfile .rp-trigger{font-family:"Segoe UI",Arial,Helvetica,sans-serif;letter-spacing:normal;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy){min-height:60px;overflow:visible;white-space:nowrap;overflow-wrap:normal;font-size:11px!important;line-height:1.25!important;font-weight:600!important;padding:8px 4px!important}
#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy)>span:not(.rp-quick-count){white-space:nowrap;overflow-wrap:normal;word-break:normal}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{min-height:76px!important;font-size:11px!important;line-height:1.25!important;padding:10px 4px!important;overflow:visible}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication>span:not(.rp-dock-icon):not(.rp-dock-count):not(.ca-attention-count){max-width:100%;white-space:normal;overflow-wrap:normal;word-break:normal;line-height:1.25;text-wrap:balance}
#menu.rp-category-menu .rp-category-head{min-height:38px;padding:8px 9px;gap:8px;font-size:12.5px;font-weight:650;line-height:1.25;white-space:normal;overflow-wrap:normal;word-break:normal;color:#f3f8fd}
#menu.rp-category-menu .rp-category-head .rp-category-label{min-width:0;overflow-wrap:normal;word-break:normal}
#menu.rp-category-menu .rp-category-head .rp-category-chevron{flex:none}
#menu.rp-category-menu .rp-category-head.rp-category-expanded{background:linear-gradient(100deg,#61401f,#293849);border-color:#c68645;border-left-color:#ffb35e;color:#fff;box-shadow:inset 2px 0 #ffae50}
#menu.rp-category-menu .rp-category-head.rp-category-selected{background:linear-gradient(100deg,#784817,#3b3029);border-color:#ffb15b;border-left-color:#ffc17a;color:#fff;box-shadow:inset 2px 0 #ffc17a}
#menu.rp-category-menu .rp-category-head:is(.rp-category-expanded,.rp-category-selected)>.rp-category-icon{color:#ffc17a}
.side #menu.rp-category-menu :is(button,a).rp-category-item{min-height:34px;font-size:12px!important;font-weight:500!important;line-height:1.3!important;padding:7px 9px!important;white-space:normal;overflow-wrap:normal;word-break:normal;color:#edf5fc}
.side #menu.rp-category-menu :is(button,a).rp-category-item:is(.active,[aria-current=page]),.side #menu.rp-category-menu .rp-menu-top.active{background:linear-gradient(100deg,#784717,#422e20)!important;border-color:#ffb15b!important;color:#fff!important;box-shadow:inset 3px 0 #ffc17a!important}
#menu.rp-category-menu .rp-category-item>svg{flex:none}
#sidebarProfile #rp-global-profile .rp-trigger{box-sizing:border-box;grid-template-columns:34px minmax(0,1fr) auto 9px!important;grid-template-rows:auto auto;column-gap:6px!important;row-gap:2px!important;min-height:50px!important;padding:6px 7px!important;border:1px solid #456783;border-radius:9px;text-align:left;background:linear-gradient(110deg,#15364f,#0b2538)}
#sidebarProfile #rp-global-profile.rp-has-alert .rp-trigger{border-color:#ffac58}
#sidebarProfile #rp-global-profile .rp-avatar{width:34px;height:34px}
#sidebarProfile #rp-global-profile .rp-sst-identity{display:contents!important}
#sidebarProfile #rp-global-profile .rp-sst-identity strong{display:block;grid-area:1 / 2;min-width:0;align-self:end;font-size:var(--rp-name-size,12.5px)!important;line-height:1.3;font-weight:650;white-space:nowrap;overflow:visible;text-overflow:clip;overflow-wrap:normal;word-break:normal;letter-spacing:normal}
#sidebarProfile #rp-global-profile .rp-sst-identity small{display:block;grid-area:2 / 2;min-width:0;align-self:start;font-size:var(--rp-role-size,11px)!important;white-space:nowrap;overflow:visible;text-overflow:clip;overflow-wrap:normal;word-break:normal;line-height:1.25;color:#d6e6f3}
#sidebarProfile #rp-global-profile .rp-email-bell{padding:0!important;order:0!important;border:0!important}
#sidebarProfile #rp-global-profile .rp-rh-badge:not([hidden]){position:absolute;bottom:2px;left:31px;z-index:1;max-width:24px}
@media(max-width:780px){.shell > .side:has(> #menu.rp-category-menu){width:min(320px,96vw)!important;min-width:0!important;max-width:96vw!important;flex:none!important}#menu.rp-category-menu .rp-category-head{min-height:42px}}
@media(max-width:325px){#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy){font-size:10px!important}#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{font-size:10px!important}}
`;
// Acabamento compacto e seleção laranja exclusiva.
categoryStyle.textContent += `
#menu.rp-category-menu,#menu.rp-category-menu :is(button,a,[role=button]),#sidebarProfile .rp-trigger{text-rendering:optimizeLegibility;-webkit-font-smoothing:auto;-moz-osx-font-smoothing:auto}
#menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy){min-height:60px!important;padding:6px 4px!important;gap:4px!important;line-height:1.2!important}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{min-height:60px!important;height:auto!important;max-height:none!important;padding:6px 4px!important;gap:3px!important;font-size:11px!important;line-height:1.15!important}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication .rp-dock-icon{width:18px!important;height:18px!important;flex:0 0 18px!important}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication .rp-dock-icon svg{width:18px!important;height:18px!important;stroke-width:1.7}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication>span:not(.rp-dock-icon):not(.rp-dock-count):not(.ca-attention-count){font-size:11px;line-height:1.15;white-space:normal;word-break:normal;overflow-wrap:normal}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication[data-rp-color=chat]{--accent:#80caff;--border:#4d94c9;--surface:#133b65;--highlight:#245781;background:linear-gradient(145deg,#175a96,#0d2d4c)!important;border-color:#4d94c9!important}
#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication[data-rp-color=chat] .rp-dock-icon{color:#b6e0ff!important}
#menu.rp-category-menu .rp-category-head,#menu.rp-category-menu .rp-category-head:is(:hover,.rp-category-expanded,.rp-category-selected){background:linear-gradient(100deg,#153d59,#0a2337)!important;border-color:#285879!important;border-left-color:#285879!important;color:#f4f8fc;box-shadow:none!important}
#menu.rp-category-menu .rp-category-head:hover{background:linear-gradient(100deg,#1d4665,#0d2a40)!important}
#menu.rp-category-menu .rp-category-head .rp-category-icon{color:#d5e7f4!important}
.side #menu.rp-category-menu :is(button,a).rp-category-item:not(.rp-single-selected){background:#081e30!important;border-color:#21435d!important;color:#edf5fc!important;box-shadow:none!important}
.side #menu.rp-category-menu :is(button,a).rp-category-item:not(.rp-single-selected):hover{background:#214664!important;border-color:#356487!important}
.side #menu.rp-category-menu .rp-menu-top:not(.rp-single-selected){background:linear-gradient(145deg,#174562,#071b2c)!important;border-color:#2d6c99!important;color:#edf5ff!important;box-shadow:inset 0 1px #ffffff14!important}
.side #menu.rp-category-menu :is(.rp-category-item,.rp-menu-top,.rp-quick-proxy).rp-single-selected,.side #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication.rp-single-selected{background:linear-gradient(105deg,#ffc17c,#f1a34f)!important;border-color:#ffd2a0!important;color:#271b12!important;box-shadow:inset 3px 0 #ffe0b9!important;font-weight:700!important}
.side #menu.rp-category-menu .rp-single-selected :is(.rp-category-icon,.rp-dock-icon,svg):not(.rp-quick-count){color:inherit!important}
#sidebarProfile #rp-global-profile.rp-has-alert .rp-trigger{border-color:#6c9ec3!important}
@media(max-width:325px){#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication,#menu.rp-category-menu #sidebarAttendance #rp-attendance-dock .rp-menu-communication>span:not(.rp-dock-icon):not(.rp-dock-count):not(.ca-attention-count){font-size:10px!important}}
`;
categoryStyle.textContent += `
#menu.rp-category-menu .rp-category-head:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1fr) 27px;grid-template-rows:auto;min-width:0;min-height:38px;padding:0!important;gap:0!important;cursor:default;align-items:stretch}
#menu.rp-category-menu .rp-category-head>.rp-category-toggle{display:grid;grid-template-columns:18px minmax(0,1fr) 12px;min-width:0;align-items:center;gap:6px;padding:6px 4px 6px 8px;cursor:pointer;border-radius:7px 0 0 7px}
#menu.rp-category-menu .rp-category-head .rp-category-toggle>.rp-category-label{display:block;min-width:0;font-size:12px;line-height:1.25;font-weight:600;white-space:nowrap;overflow-wrap:normal;word-break:normal;color:#f3f8fd}
#menu.rp-category-menu .rp-category-toggle .rp-category-chevron{width:12px;margin:0;text-align:center;line-height:1}
#menu.rp-category-menu .rp-category-head>.rp-category-pin{display:grid;box-sizing:border-box;width:24px;min-width:24px;max-width:24px;align-self:center;justify-self:center;place-items:center;height:28px;padding:2px;margin:0;border-radius:5px;color:#91aec4;cursor:pointer}
#menu.rp-category-menu .rp-category-pin svg{display:block;width:15px;height:15px}
#menu.rp-category-menu .rp-category-pin:hover{background:#28516e;color:#e1f3ff}
#menu.rp-category-menu .rp-category-pin[aria-pressed=true]{color:#a8ddff;background:#24587b;box-shadow:inset 0 0 0 1px #69a4d0}
#menu.rp-category-menu :is(.rp-category-toggle,.rp-category-pin):focus-visible{outline:2px solid #a8ddff;outline-offset:-2px}
@media(max-width:780px){#menu.rp-category-menu .rp-category-head{grid-template-columns:minmax(0,1fr) 30px;min-height:42px}#menu.rp-category-menu .rp-category-head>.rp-category-pin{height:34px;width:27px;min-width:27px;max-width:27px}}
@media(max-width:350px){#menu.rp-category-menu .rp-category-head .rp-category-toggle>.rp-category-label{font-size:11px;white-space:normal}}
`;
categoryStyle.textContent += `
/* O menu inteiro fica ancorado na viewport; somente os módulos rolam. */
.shell > .side:has(> #menu.rp-category-menu){
 height:100vh!important;height:100dvh!important;max-height:100dvh!important;
 align-self:flex-start!important;display:flex!important;flex-direction:column!important;
 overflow:hidden!important;overscroll-behavior:none;
}
.shell > .side:has(> #menu.rp-category-menu) > :is(.brand,#sidebarProfile){flex:0 0 auto!important}
.shell > .side > #menu.rp-unified-order.rp-category-menu{
 display:flex!important;flex-direction:column!important;flex:1 1 0!important;
 min-height:0!important;height:auto!important;max-height:none!important;
 overflow:hidden!important;scrollbar-gutter:auto!important;gap:0!important;padding:0!important;
}
#menu.rp-category-menu > :is(.rp-menu-fixed,.rp-menu-modules){
 display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-flow:row;
 align-content:start;gap:5px;min-width:0;box-sizing:border-box;
}
#menu.rp-category-menu > .rp-menu-fixed{
 flex:0 0 auto;padding:4px 7px 5px;overflow:visible;position:relative;z-index:1;
}
#menu.rp-category-menu > .rp-menu-modules{
 flex:1 1 0;min-height:0;padding:4px 7px 12px;
 overflow-y:auto;overflow-x:hidden;overscroll-behavior-y:contain;
 scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:#345d7b transparent;
 -webkit-overflow-scrolling:touch;touch-action:pan-y;
}
#menu.rp-category-menu > .rp-menu-modules:focus-visible{outline:2px solid #a8ddff;outline-offset:-2px}
@media(min-width:781px){
 .shell:has(> .side > #menu.rp-category-menu)::before{content:"";display:block;flex:0 0 320px;width:320px;min-width:320px;height:0}
 .shell > .side:has(> #menu.rp-category-menu){position:fixed!important;inset:0 auto auto 0!important;z-index:10}
}
@media(max-width:780px){
 .shell > .side:has(> #menu.rp-category-menu){position:fixed!important;top:0!important;left:0!important}
}
@media(max-height:540px){
 .shell > .side:has(> #menu.rp-category-menu) > .brand{min-height:38px!important;padding-block:0!important}
 .shell > .side:has(> #menu.rp-category-menu) > .brand iframe{height:42px!important}
 .shell > .side:has(> #menu.rp-category-menu) > #sidebarProfile{margin-block:2px 4px!important}
 #menu.rp-category-menu :is(.rp-menu-top,.rp-quick-proxy),
 #menu.rp-category-menu #sidebarAttendance #rp-attendance-dock :is(button,a).rp-menu-communication{min-height:44px!important;padding:3px!important;gap:2px!important}
 #menu.rp-category-menu .rp-quick-title{margin-block:1px!important;padding-block:3px 1px!important}
}
`;
document.head.append(categoryStyle);
window.addEventListener("hashchange",()=>scheduleCategories());
// Mede a largura real da coluna de identidade, inclusive após atualização do perfil.
const profileBox=document.getElementById("sidebarProfile");
if(profileBox){
 let fitQueued=false;
 const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
 function fitIdentity(){
  fitQueued=false;
  if(!ctx)return;
  for(const [selector,variable,base] of [["strong","--rp-name-size",12.5],["small","--rp-role-size",11]]){
   const el=profileBox.querySelector(".rp-sst-identity "+selector);
   if(!el||!el.clientWidth)continue;
   const css=getComputedStyle(el);
   ctx.font=css.fontWeight+" "+base+"px "+css.fontFamily;
   const width=ctx.measureText(el.textContent.trim()).width;
   if(!width)continue;
   const size=Math.min(base,Math.floor((el.clientWidth-2)/width*base*10)/10);
   const value=Math.max(1,size)+"px";
   if(el.style.getPropertyValue(variable)!==value)el.style.setProperty(variable,value);
  }
 }
 function scheduleFit(){if(!fitQueued){fitQueued=true;requestAnimationFrame(fitIdentity)}}
 new MutationObserver(scheduleFit).observe(profileBox,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","class"]});
 if(typeof ResizeObserver!=="undefined")new ResizeObserver(scheduleFit).observe(profileBox);
 window.addEventListener("resize",scheduleFit);
 document.fonts?.ready.then(scheduleFit);
 scheduleFit();
}
let renderPending=false;
function scheduleCategories(){if(renderPending)return;renderPending=true;requestAnimationFrame(()=>{renderPending=false;renderCategories()})}
const categoryObserver=new MutationObserver(scheduleCategories);
categoryObserver.observe(menu,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","data-liberado","aria-current","aria-expanded"]});
categoryObserver.observe(document.documentElement,{attributes:true,attributeFilter:["data-caixa-liberada","data-ligacao-liberada"]});
renderCategories();

function apply(){
 const before=defaults.length;discover();current=complete(current);
 if(defaults.length!==before)document.getElementById("menuOrderFrame")?.querySelector("iframe")?.contentWindow?.postMessage(catalog(),location.origin);
 // Saved order is authoritative; no module may override its position.
 for(const e of menu.querySelectorAll("button,a")){
  const k=e.closest("#sidebarAttendance")?shortcut(e):key(e);
  if(k&&e.closest("#sidebarAttendance"))e.dataset.rpShortcutKey=k;
  if(k){const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=walker.nextNode()){if(n.parentElement.closest("svg,i,.badge,[class*=count],[class*=badge]")||!/[\p{L}]/u.test(n.nodeValue))continue;if(!originalText.has(n))originalText.set(n,n.nodeValue);const original=originalText.get(n);const next=k==="admin.controle"?original:k==="shortcut.whatsapp"?"Central WhatsApp":Object.hasOwn(customNames,k)?original.replace(/[\p{L}].*$/u,()=>customNames[k]):original;if(n.nodeValue!==next)n.nodeValue=next;break;}}
  const i=current.indexOf(k);
  if(i>=0)e.style.setProperty("order",String(i),"important");e.classList.toggle("rp-order-hidden",k!=="admin.ordem"&&k!=="admin.controle"&&hiddenKeys.has(k));
 }
 renderCategories();
}
async function api(path="",options={}){const r=await fetch(base+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json","X-Portal":"1","Accept":"application/json"}});if(!r.ok){const detail=await r.json().catch(()=>({}));throw Error((detail.erro||"Falha na operação")+" ("+r.status+")");}return r.json();}
async function refresh(){try{const data=await api();current=complete(data.ordem);hiddenKeys=new Set(data.ocultos||[]);customNames=data.nomes||{};customCategories=data.categorias||{};apply()}catch(e){console.warn("Organização do menu",e)}}
refresh();refreshCategoryPolicy();window.addEventListener("focus",refresh);window.addEventListener("focus",refreshCategoryPolicy);setInterval(refresh,60000);setInterval(refreshCategoryPolicy,60000);
const observer=new MutationObserver(apply);observer.observe(menu,{childList:true,subtree:true});const dock=document.getElementById("sidebarAttendance");if(dock)observer.observe(dock,{childList:true,subtree:true});
// Both portal routes use the same authenticated checks. Never infer access from the URL.
const trigger=document.getElementById("menuOrderNav");
const adminPhone=document.getElementById("telefoniaAdminNav");
const maintenanceNav=document.getElementById("maintenanceNav");
let adminCheckPending=false;
function setAdminControls(authorized){
 if(trigger)trigger.hidden=!authorized;
 if(adminPhone)adminPhone.hidden=!authorized;
 if(!authorized&&maintenanceNav)maintenanceNav.hidden=true;
}
async function refreshAdminControls(){
 if(adminCheckPending||(!trigger&&!adminPhone&&!maintenanceNav))return;
 adminCheckPending=true;
 try{
  const session=await fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"});
  if(session.status===401||session.status===403){setAdminControls(false);return;}
  if(!session.ok)return;
  const user=await session.json();
  const authorized=user?.perfil==="admin"&&!user.senha_provisoria;
  setAdminControls(authorized);
  if(authorized&&maintenanceNav){
   const access=await fetch("/colaborador/api/manutencao/admin",{credentials:"same-origin",cache:"no-store"});
   if(access.ok)maintenanceNav.hidden=false;
   else if(access.status===401||access.status===403)maintenanceNav.hidden=true;
  }
 }catch(error){console.warn("Controles administrativos: verificação indisponível",error);}
 finally{adminCheckPending=false;scheduleCategories();}
}
refreshAdminControls();
window.addEventListener("focus",refreshAdminControls);
window.addEventListener("pageshow",refreshAdminControls);
setInterval(()=>{if(!document.hidden)refreshAdminControls()},60000);
if(!trigger)return;


trigger.addEventListener("click",()=>{
if(trigger.hidden||document.getElementById("menuOrderFrame"))return;
document.dispatchEvent(new CustomEvent("rp-portal-module-opening",{detail:"organizacao-menu"}));
const main=document.querySelector(".shell > .work > main, .shell > main");if(!main){console.error("Área de conteúdo do portal não encontrada");return;}
const d=document.createElement("section");d.id="menuOrderFrame";d.style.cssText="display:block;flex:none;min-height:0;min-width:0;width:100%;overflow:hidden;background:#041222";
const frame=document.createElement("iframe");frame.src="/colaborador/menu-organizacao-editor.html?v=categorias-20261218";frame.title="Organização do Menu";frame.style.cssText="display:block;width:100%;height:100%;min-height:0;border:0";d.append(frame);
const css=document.createElement("style");css.textContent="main.rp-menu-editor-open > :not(#menuOrderFrame){display:none!important}main.rp-menu-editor-open{display:flex!important;flex-direction:column;min-width:0;min-height:var(--rp-editor-height, 70vh)!important;height:var(--rp-editor-height, 70vh)!important;flex:1 0 auto!important;overflow:hidden!important;padding:0!important}";document.head.append(css);
main.append(d);main.classList.add("rp-menu-editor-open");
function fit(){const top=d.getBoundingClientRect().top;const h=Math.max(240,Math.floor(window.innerHeight-Math.max(0,top)));d.style.height=h+"px";main.style.setProperty("--rp-editor-height",h+"px");}
fit();requestAnimationFrame(fit);window.addEventListener("resize",fit);
const previous=[...menu.querySelectorAll(".active")];previous.forEach(e=>e.classList.remove("active"));trigger.classList.add("active");
function close(restore){window.removeEventListener("resize",fit);main.style.removeProperty("--rp-editor-height");window.removeEventListener("message",listener);menu.removeEventListener("click",navigate,true);main.classList.remove("rp-menu-editor-open");d.remove();css.remove();trigger.classList.remove("active");if(restore)previous.forEach(e=>e.classList.add("active"))}
function navigate(e){const target=e.target.closest("button,a");if(target&&target!==trigger)close(true)}
function listener(e){if(e.origin!==location.origin||e.source!==frame.contentWindow)return;if(e.data?.type==="rp-menu-close")close(true);if(e.data?.type==="rp-menu-saved")refresh();if(e.data?.type==="rp-menu-catalog"){discover();frame.contentWindow.postMessage(catalog(),location.origin)}}
window.addEventListener("message",listener);menu.addEventListener("click",navigate,true);
});
})();

