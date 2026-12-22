"use strict";
const $=id=>document.getElementById(id), esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const names={"cadastro-fornecedores":"Cadastro de Fornecedores","gestao-alimentacao":"Gestão de Alimentação","cadastro-clientes":"Cadastro de clientes","emissao-notas":"Emissão de Notas","contas-pagar":"Contas a Pagar","contas-receber":"Contas a Receber","contas-bancarias":"Gestão de Contas Bancárias","estoque-local":"Estoque","gestao-compras":"Gestão de Compras",marketing:"Marketing","projetos-patentes":"Projetos e Patentes","central-pedidos":"Central de Pedidos",documentos:"Documentos",comunicados:"Comunicados",treinamentos:"Treinamentos",ferramentas:"Ferramentas",pcp:"PCP",tarefas:"Gestão de Tarefas",atendimento:"Central de Atendimento","gestao-empresarial":"Gestão Empresarial","ordem-servico":"Ordem de Serviço","gestao-arcos-dourados":"Gestão Arcos Dourados",almoxarifado:"Almoxarifado",qualidade:"Setor Teste de Qualidade",rh:"RH",seguranca:"Segurança do Trabalho",aplicativos:"Central de Aplicativos",contatos:"Contatos",suporte:"Suporte / TI"};
let data=[];
let gePerfil=null;
const recursoUrl=x=>{try{const u=new URL(String(x.url||""));return u.protocol==="https:"?u.href:null;}catch{return null;}};
const cardRecurso=x=>{const url=recursoUrl(x);return '<article class="item"><div class="placeholder">Rodrinox Pro</div><div class="body"><b>'+esc(x.nome)+'</b><p>'+esc(x.descricao||"")+':</p>'+(url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Abrir recurso ↗</a>':'<span>Sem link disponível</span>')+'</div></article>';};
const logo=document.querySelector(".brand-logo");if(logo){logo.addEventListener("load",()=>{document.querySelector(".brand-fallback").hidden=true;});logo.addEventListener("error",()=>{logo.hidden=true;document.querySelector(".brand-fallback").hidden=false;});}
async function read(endpoint){const r=await fetch("/colaborador/api/"+endpoint,{credentials:"same-origin",method:"GET",headers:{"Accept":"application/json"}});if(r.status===401){throw Error("Acesso não confirmado. Tente novamente sem fechar esta tela.");}if(!r.ok)throw Error("Falha de leitura "+r.status);return r.json();}
function openTab(tab, atalhoRh, carregarTarefas=true){document.getElementById("ppFrame")?.remove();document.dispatchEvent(new CustomEvent("rp-portal-module-opening",{detail:tab}));if(tab==="monitoramento"){closePortalModule();setPortalMenu(false);$("home").hidden=true;$("hero").hidden=true;$("details").hidden=false;$("details").querySelector("button.back").hidden=false;document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));$("sectionTitle").textContent="Monitoramento";const area=$("items");area.classList.remove("contacts-list","ge-area");$("items").innerHTML="<iframe title=\"Monitoramento TV 360\" src=\"/colaborador/"+(location.pathname.includes("/oficial")?"oficial":"homologacao")+"/monitoramento-tv.html?embedded=1\" allowfullscreen style=\"width:100%;height:100%;border:0;display:block\"></iframe>";return;}const back=$("details").querySelector("button.back");if(back)back.hidden=["tarefas","central-pedidos","documentos"].includes(tab);closePortalModule();setPortalMenu(false);$("home").hidden=tab!=="inicio";$("hero").hidden=tab!=="inicio";$("details").hidden=tab==="inicio";document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));if(tab==="gestao-arcos-dourados"){const frame=document.createElement("iframe");frame.title=names[tab];frame.dataset.arcosDashboard="true";frame.src="/colaborador/oficina/gestao-arcos-dourados.html?v=diagrama-limpo-20261215";$("sectionTitle").textContent="";if(back)back.hidden=true;$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="e-commerce"){const frame=document.createElement("iframe");frame.id="ppFrame";frame.title="E-commerce";frame.src="/colaborador/ecommerce.html";frame.style.cssText="grid-column:1/-1;width:100%;height:88dvh;min-height:420px;border:0";$("sectionTitle").textContent="";if(back)back.hidden=true;$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="gestao-compras"){const frame=document.createElement("iframe");frame.id="ppFrame";frame.dataset.industrial="ordem-producao";frame.title="Gestão de Compras";frame.src="/colaborador/industrial/index.html?contexto=compras";$("sectionTitle").textContent="Gestão de Compras";$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="ordem-producao"){const frame=document.createElement("iframe");frame.id="ppFrame";frame.dataset.industrial="ordem-producao";frame.title="Ordem de Produção";frame.src="/colaborador/industrial/index.html";$("sectionTitle").textContent="Ordem de Produção";$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="cadastro-fornecedores"){const frame=document.createElement("iframe");frame.id="ppFrame";frame.title="Cadastro de Fornecedores";frame.src="/colaborador/fornecedores.html";frame.style.cssText="grid-column:1/-1;width:100%;height:85dvh;border:0";$("sectionTitle").textContent=names[tab];$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="gestao-alimentacao"){const frame=document.createElement("iframe");frame.id="ppFrame";frame.title="Gestão de Alimentação";frame.src="/colaborador/alimentacao-gestao.html";frame.style.cssText="grid-column:1/-1;width:100%;height:85dvh;border:0";$("sectionTitle").textContent=names[tab];$("items").classList.remove("contacts-list","ge-area");$("items").replaceChildren(frame);return;}if(tab==="rh"||tab==="rh.gerenciar"){const painelRh=tab==="rh.gerenciar";const area=$("items");area.classList.remove("contacts-list","ge-area");$("sectionTitle").textContent=painelRh?"Painel do RH":"Meu RH";if(window.renderRh)window.renderRh(area,painelRh,atalhoRh);else area.textContent="Não foi possível carregar o RH. Atualize a página.";return;}if(tab==="treinamentos"&&window.renderMyTrainings){$("sectionTitle").textContent="Treinamentos";$("items").replaceChildren();window.renderMyTrainings($("items"));return;}if(tab!=="inicio"){$("items").classList.remove("contacts-list","ge-area");$("sectionTitle").textContent=names[tab]||tab;const items=data.filter(x=>x.categoria===tab);if(tab==="almoxarifado"){queueMicrotask(()=>{if($("sectionTitle").textContent!==names[tab])return;const a=document.createElement("a");a.href="/colaborador/oficina/index.html?modulo=almoxarifado";a.textContent="Entregar material ou emprestar ferramenta";a.className="btn";$("items").prepend(a);});}if(tab==="contratos"){$("sectionTitle").textContent="Contratos";$("items").innerHTML='<iframe id="ppFrame" title="Contratos" src="/colaborador/contratos.html" style="grid-column:1/-1;width:100%;height:80vh;border:0"></iframe>';return;}if(tab==="assistencia-tecnica"){
  setPortalMenu(false);
  $("sectionTitle").textContent="";
  const frame=document.createElement("iframe");
  frame.id="ppFrame";frame.title="Assistência Técnica";frame.src="/colaborador/assistencia-tecnica"+(window.rpAssistenciaOrigem || "");
  window.rpAssistenciaOrigem="";
  frame.style.cssText="grid-column:1/-1;width:100%;height:85dvh;min-height:420px;border:0;background:#f3f6fa";
  $("items").replaceChildren(frame);return;
}if(tab==="documentos"){$("sectionTitle").textContent="";$("items").innerHTML='<iframe id="ppFrame" title="Documentos da Empresa" src="/colaborador/documentos-empresa.html" style="grid-column:1/-1;width:100%;height:90vh;border:0"></iframe>';return;}if(tab==="marketing"){$("items").innerHTML='<iframe id="ppFrame" title="Marketing" src="/colaborador/marketing.html"></iframe>';return;}if(tab==="projetos-patentes"){$("items").innerHTML='<iframe id="ppFrame" title="Projetos e Patentes" src="/colaborador/projetos-patentes.html" style="grid-column:1/-1;width:100%;height:75vh;border:0;border-radius:16px"></iframe>';return;}if(tab==="central-pedidos"){window.renderCentralPedidos?.($("items"));return;}if(tab==="seguranca"){window.renderSST?.();}else if(tab==="atendimento"){window.renderCentralAtendimento?.();}else if(["gestao-arcos-dourados","cadastro-clientes","ordem-servico","emissao-notas","contas-pagar","contas-receber","contas-bancarias","estoque-local"].includes(tab)){const frame=document.createElement("iframe");frame.title=names[tab];frame.src=tab==="emissao-notas"?"/colaborador/emissao-notas.html?v=acesso-fiscal-20261215":tab==="contas-bancarias"?"/colaborador/oficina/contas-bancarias.html?v=fit-20261215":tab==="gestao-arcos-dourados"?"/colaborador/oficina/gestao-arcos-dourados.html":tab==="contas-pagar"?"/colaborador/oficina/contas-pagar.html?v=bancos-20261215":tab==="contas-receber"?"/colaborador/oficina/contas-receber.html?v=bancos-20261215":tab==="cadastro-clientes"?"/colaborador/oficina/clientes.html":tab==="ordem-servico"?"/colaborador/oficina/ordens.html?v=layout-original-20261214-3":"/colaborador/oficina/index.html?modulo="+tab;if(tab==="emissao-notas"){frame.dataset.fiscal="central";frame.style.cssText="display:block;width:100%;height:100dvh;border:0";}else if(tab==="contas-pagar"||tab==="contas-bancarias"){if(tab==="contas-pagar")frame.dataset.contasPagar="";else frame.dataset.contasBancarias="";frame.style.cssText="display:block;width:100%;height:100%;border:0";}else if(tab!=="ordem-servico")frame.style.cssText="grid-column:1/-1;width:100%;height:84vh;border:0";$("items").replaceChildren(frame);}else if(tab==="gestao-empresarial"){$("items").classList.add("ge-area");$("items").innerHTML=window.renderGestaoEmpresarial?window.renderGestaoEmpresarial(gePerfil):'<p class="empty">Módulo indisponível.</p>';}else if(tab==="tarefas"){$("details").style.display="";$("details").style.width="";$("details").style.maxWidth="";$("details").style.minWidth="";$("items").style.display="";$("items").style.width="";$("items").style.maxWidth="";$("items").style.minWidth="";$("items").innerHTML=renderTarefas();rtLoadPeople();if(carregarTarefas)rtRefreshBoard();}else if(["documentos","comunicados","treinamentos","ferramentas","pcp","almoxarifado","qualidade","rh","seguranca"].includes(tab)){$("items").innerHTML=items.length?items.map(x=>{const url=recursoUrl(x)||"#";return '<article class="item">'+(/meister\s*task/i.test(String(x.nome||''))?'<div class="brand-meistertask" role="img" aria-label="MeisterTask"><span class="meistertask-mark">M</span><span class="meistertask-word">MeisterTask</span></div>':(x.imagem_url?'<img src="'+esc(x.imagem_url)+'" alt="">':'<div class="placeholder">Rodrinox Pro</div>'))+'<div class="body"><b>'+esc(x.nome)+'</b><p>'+esc(x.descricao||"")+'</p>'+(url!=="#"?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Abrir recurso ↗</a>':'<span>Sem link disponível</span>')+'</div></article>'}).join(""):'<p class="empty">Nenhum item disponível para seu perfil.</p>';if(tab==="pcp")window.renderPedidosPCP?.($("items"));if(["almoxarifado","qualidade"].includes(tab)){const atalhoIndustrial=document.createElement("a");atalhoIndustrial.href="/colaborador/industrial/index.html"+(tab==="almoxarifado"?"#Materiais":"");atalhoIndustrial.href="/colaborador/oficial/?abrir=industrial&secao="+(tab==="almoxarifado"?"Materiais":"Ordens");atalhoIndustrial.onclick=e=>{if(window.rpOpenIndustrial?.(tab==="almoxarifado"?"Materiais":"Ordens"))e.preventDefault();};atalhoIndustrial.style.cssText="grid-column:1/-1;display:block;background:#07569b;color:white;padding:14px 20px;border-radius:10px;font-weight:600;text-decoration:none";atalhoIndustrial.textContent=tab==="qualidade"?"Inspeção de ordens de produção →":"Materiais, retiradas e recebimento →";$("items").prepend(atalhoIndustrial);}if(["pcp","almoxarifado","qualidade"].includes(tab))window.renderAssistenciaSetor?.($("items"),tab);}else if(tab==="aplicativos"){$("items").innerHTML='<article class="item"><div class="isic-app-visual" role="img" aria-label="Intelbras iSIC Lite"><div class="isic-app-icon"><svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect x="10" y="17" width="32" height="30" rx="7" fill="none" stroke="currentColor" stroke-width="5"/><path d="M42 27 55 20v24L42 37" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/><circle cx="26" cy="32" r="7" fill="none" stroke="currentColor" stroke-width="4"/></svg></div><span class="isic-app-name">iSIC Lite</span></div><div class="body"><b>Intelbras iSIC Lite</b><p>Acesso ao aplicativo de câmeras. A abertura nativa depende do dispositivo.</p><a href="https://play.google.com/store/apps/details?id=com.intelbras.isiclite" target="_blank" rel="noopener noreferrer">Google Play</a></div></article>';}else if(tab==="suporte"){$("items").innerHTML='<article class="item"><div class="body"><b>Suporte / TI</b><p>Para solicitar atendimento, utilize o e-mail oficial de suporte da Rodrinox Pro.</p><p><a href="mailto:suporte@rodrinoxpro.com.br?subject=Solicita%C3%A7%C3%A3o%20de%20suporte%20TI%20-%20Rodrinox%20Pro">Enviar solicitação para suporte@rodrinoxpro.com.br ↗</a></p></div></article>';}else if(tab==="contatos"){mostrarContatos();}else{$("items").innerHTML='<p class="empty">Este módulo ainda não está habilitado para homologação.</p>';}}$("menuToggle").closest(".work").previousElementSibling.classList.remove("open");window.scrollTo(0,0);}
// Consulta autenticada e agrupamento por departamento, sem dados inventados.
async function mostrarContatos(){
  const area=$("items");
  area.classList.add("contacts-list");
  area.innerHTML='<p class="empty">Carregando contatos corporativos...</p>';
  try{
    const contatos=await read("contatos");
    if($("details").hidden||$("sectionTitle").textContent!=="Contatos")return;
    const grupos=new Map();
    for(const c of contatos){
      if(!c.nome||!c.email)continue;
      const setor=c.departamento||"Sem departamento cadastrado";
      if(!grupos.has(setor))grupos.set(setor,[]);
      grupos.get(setor).push(c);
    }
    area.innerHTML=grupos.size?[...grupos].map(([setor,pessoas])=>
      '<section class="contact-group"><h3>'+esc(setor)+'</h3><div class="contact-people">'+
      pessoas.map(c=>'<article class="contact-person"><strong>'+esc(c.nome)+'</strong><a href="mailto:'+encodeURIComponent(c.email)+'">'+esc(c.email)+'</a></article>').join('')+
      '</div></section>').join(''):'<p class="empty">Nenhum e-mail corporativo ativo foi encontrado.</p>';
  }catch(e){area.innerHTML='<p class="empty">Não foi possível carregar os contatos. Tente novamente.</p>';console.error(e);}
}

const moduleRoutes = {
  "contratos-assinaturas":{url:"/colaborador/contratos-assinaturas.html",title:"Meus contratos para assinatura"},
  "central-demandas": {url:"/colaborador/centrais.html",title:"Central de Demandas"},
  "central-vendas": {url:"/colaborador/centrais.html?modulo=vendas",title:"Central de Vendas"},
  "venda-rapida": {url:"/colaborador/venda-rapida.html?v=oficial3",title:"Venda Rápida"} ,
  permissoes: {url:"/colaborador/matriz-delegada.html",title:"Permissões de Acesso"},
  organograma: {url:"/colaborador/gestao-delegada.html?modulo=organograma",title:"Organograma"},
  recrutamento: {url:"/colaborador/gestao-delegada.html?modulo=recrutamento",title:"Recrutamento"},
  email: { url: "./email-corporativo.html?noPortal=1&v=assinatura-colaborador", title: "E-mail corporativo" },
  propostas: { url: "/colaborador/propostas-comerciais.html?noPortal=1", title: "Propostas Comerciais" },
  "monitoramento-os": { url: "/colaborador/oficina/monitoramento-os.html?embedded=1", title: "Monitoramento de OS" }
};
const sidebar = document.querySelector(".side");
const work = document.querySelector(".work");
const portalModule = $("portalModule");
const moduleFrame = $("portalModuleFrame");
const portalMenuToggle = $("menuToggle");

function setPortalMenu(open) {
  sidebar.classList.toggle("open", open);
  portalMenuToggle.setAttribute("aria-expanded", String(open));
}

function closePortalModule() {
  if (portalModule.hidden) return;
  portalModule.hidden = true;
  work.classList.remove("module-open");
  const main=work.querySelector("main");
  if(main){main.hidden=false;main.style.removeProperty("display");}
  portalModule.style.removeProperty("display");
  // Keep the embedded session alive while switching portal views.
  sidebar.querySelector("a[data-module][aria-current]")?.removeAttribute("aria-current");
  if (Object.hasOwn(moduleRoutes, location.hash.slice(1))) {
    history.pushState(null, "", location.pathname + location.search);
  }
}

function openPortalModule() {
  const key = location.hash.slice(1);
  const route = Object.hasOwn(moduleRoutes, key) ? moduleRoutes[key] : null;
  if (!route) {
    if (!portalModule.hidden) openTab("inicio");
    return;
  }
  document.dispatchEvent(new CustomEvent("rp-portal-module-opening", { detail: "iframe" }));
  setPortalMenu(false);
  const main=work.querySelector("main");
  if(main){main.hidden=true;main.style.setProperty("display","none","important");}
  work.classList.add("module-open");
  portalModule.hidden = false;
  // A visibilidade do módulo deve respeitar as telas exclusivas da shell (notificações e módulos móveis).
  portalModule.style.removeProperty("display");
  moduleFrame.title = route.title;
  if (moduleFrame.getAttribute("src") !== route.url) moduleFrame.src = route.url;
  for (const button of document.querySelectorAll("#menu button")) button.classList.remove("active");
  for (const link of sidebar.querySelectorAll("a[data-module]")) {
    if (link.dataset.module === key) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

document.addEventListener("rp-portal-module-opening", event => {
  if (event.detail !== "iframe") closePortalModule();
});

sidebar.addEventListener("click", event => {
  const link = event.target.closest("a[data-module]");
  if (link) {
    setPortalMenu(false);
    if (!portalModule.hidden && link.getAttribute("aria-current") === "page") {
      event.preventDefault();
      openTab("inicio");
    } else if (Object.hasOwn(moduleRoutes, link.dataset.module)) {
      event.preventDefault();
      const hash = "#" + link.dataset.module;
      if (location.hash !== hash) history.pushState(null, "", hash);
      openPortalModule();
    }
  }
});
document.addEventListener("click", e => {
  const button = e.target.closest("[data-tab]");
  if (button && !button.hidden) {
    e.preventDefault();
    const tab = button.dataset.tab;
    const selected = button.closest("#menu") && button.classList.contains("active") && !$("details").hidden;
    if (selected && tab === "rh" && $("items").querySelector(".rh-meal-layout")) {
      openTab("rh", "minhas");
      setPortalMenu(false);
      return;
    }
    if (selected && mobileDrawer.matches && (tab === "rh" || tab === "rh.gerenciar")) {
      setPortalMenu(false);
      return;
    }
    const closeActive = selected && tab !== "inicio" && tab !== "chat-interno" && !(tab!=="ordem-producao" && $("items").querySelector('iframe[data-industrial="ordem-producao"]'));
    openTab(closeActive ? "inicio" : tab);
  }
});
portalMenuToggle.addEventListener("click", () => setPortalMenu(!sidebar.classList.contains("open")));
// On narrow screens the drawer overlays the content, including embedded modules.
const mobileDrawer = window.matchMedia("(max-width: 780px)");
const drawerBackdrop = document.createElement("div");
drawerBackdrop.hidden = true;
drawerBackdrop.setAttribute("aria-hidden", "true");
drawerBackdrop.style.cssText = "position:fixed;inset:0;z-index:7999;background:transparent;";
document.body.append(drawerBackdrop);
function syncDrawerBackdrop() {
  drawerBackdrop.hidden = !(mobileDrawer.matches && sidebar.classList.contains("open"));
}
new MutationObserver(syncDrawerBackdrop).observe(sidebar, { attributes: true, attributeFilter: ["class"] });
mobileDrawer.addEventListener("change", syncDrawerBackdrop);
drawerBackdrop.addEventListener("click", () => setPortalMenu(false));
document.addEventListener("click", event => {
  if (!mobileDrawer.matches || !sidebar.classList.contains("open")) return;
  if (portalMenuToggle.contains(event.target)) return;
  if (!sidebar.contains(event.target) || event.target.closest("#menu button, #menu a, #contractsNav")) {
    setPortalMenu(false);
  }
}, true);
syncDrawerBackdrop();
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && sidebar.classList.contains("open")) {
    setPortalMenu(false);
    portalMenuToggle.focus();
  }
});
window.addEventListener("hashchange", openPortalModule);
openPortalModule();
function configureAdminMenu(user) {
  const menu = $("portalAdminMenu");
  if(user.perfil !== "admin"){
    fetch("/colaborador/api/menu/minhas",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(p=>{const destinations={"admin.permissoes":"matriz-delegada.html","admin.pessoas":"colaboradores-delegados.html","admin.organograma":"gestao-delegada.html?modulo=organograma","admin.candidaturas":"gestao-delegada.html?modulo=recrutamento"};let any=false;for(const a of menu.querySelectorAll("a")){const key=a.dataset.menuPermissao;a.hidden=!(destinations[key]&&p?.botoes?.[key]);if(!a.hidden){a.href=key==="admin.pessoas"?"/colaborador/painel/"+(location.pathname.includes("/homologacao/")?"homologacao":"oficial")+"/?aba=pessoas":"/colaborador/"+destinations[key];const embedded={"admin.permissoes":"permissoes","admin.organograma":"organograma","admin.candidaturas":"recrutamento"}[key];if(embedded){a.dataset.module=embedded;a.href="#"+embedded;}any=true;}}menu.hidden=!any;}).catch(console.warn);return;
  }
  const environment = location.pathname.includes("/homologacao/") ? "homologacao" : "oficial";
  for (const link of menu.querySelectorAll("[data-admin-destino]")) {
    link.href = "/colaborador/painel/" + environment + "/" + link.dataset.adminDestino;
  }
  menu.hidden = false;
}

window.addEventListener("rp-pedidos-open", () => {
  if (!document.getElementById("cp-nav")?.hidden) openTab("central-pedidos");
});
window.addEventListener("rp-pedidos-tarefa", async event => {
  const button = document.querySelector('#menu button[data-tab="tarefas"]:not([hidden])');
  if (!button) return;
  openTab("tarefas", null, false);
  await rtRefreshBoard();
  const task = rtState.tasks.find(task => String(task.id) === String(event.detail));
  if (!task) return;
  rtProject = task.projectId;
  rtDraw();
  const card = document.querySelector(`#items .rt-task-card[data-task-id="${task.id}"]`);
  if (card) {
    card.open = true;
    card.scrollIntoView({block:"nearest"});
  }
});
window.__rpPedidosNavReady = true;
window.dispatchEvent(new Event("rp-pedidos-nav-ready"));
(async()=>{try{const me=await read("eu");if(window.aplicarPermissoesMenu)await window.aplicarPermissoesMenu();window.iniciarAtalhoRh?.();configureAdminMenu(me);gePerfil=me.perfil;if(document.querySelector('nav button[data-tab="gestao-empresarial"].active'))openTab("gestao-empresarial");$("user").textContent=me.nome||"Colaborador";$("firstName").textContent=(me.nome||"Colaborador").split(" ")[0];$("adminLink").hidden=me.perfil!=="admin";$("siteLink").hidden=me.perfil!=="admin";const items=await read("ferramentas");data=Array.isArray(items)?items:[];for(const [id,cat] of [["recent","comunicados"],["featured","treinamentos"]]){const arr=data.filter(x=>x.categoria===cat).slice(0,3);$(id).innerHTML=arr.length?arr.map(x=>{const url=recursoUrl(x);const image=x.imagem_url&&(/^https:\/\//i.test(x.imagem_url)||/^\/colaborador\/api\/site\/midias\/\d+\/arquivo$/.test(x.imagem_url))?x.imagem_url:null;const thumb=image?'<img class="resource-thumb" src="'+esc(image)+'" alt="Imagem do curso '+esc(x.nome)+'" loading="lazy">':'';return '<div class="recentItem '+(id==="featured"?"training-item":"")+'">'+thumb+'<div class="resource-info"><strong>'+esc(x.nome)+'</strong>'+(url?' <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Abrir ↗</a>':' <span>Sem link cadastrado</span>')+'</div></div>';}).join(""):'<p class="empty">Nenhum item disponível ainda.</p>';}window.renderMyTrainings?.($("featured"),true);}catch(e){$("recent").textContent="Não foi possível consultar os recursos.";$("featured").textContent="Verifique sua sessão e tente novamente.";console.error(e);}})();

/* Ícones vetoriais locais: sem dependência de biblioteca externa. */
const pictos={
 documentos:'<path d="M6 2h9l5 5v15H6z"/><path d="M15 2v6h5M9 12h8M9 16h8"/>',
 comunicados:'<path d="m3 11 12-5v12L3 14zM15 9l4-2v10l-4-2M6 15l2 6h3l-2-6"/>',
 treinamentos:'<path d="m2 9 10-5 10 5-10 5zM6 12v6c4 3 8 3 12 0v-6M22 9v8"/>',
 ferramentas:'<path d="M14 6a5 5 0 0 0-6 6L2 18l4 4 6-6a5 5 0 0 0 6-6l-4 3-3-3z"/><path d="m16 3 5 5M19 2l3 3"/>',
 email:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>',
 drive:'<path d="m8 3 5 0 9 15-3 4-9-15zM8 3 1 17l3 5 8-14M4 22h15l3-4H7"/>',
 bling:'<rect x="4" y="11" width="4" height="10"/><rect x="10" y="7" width="4" height="14"/><rect x="16" y="3" width="4" height="18"/>',
 camera:'<rect x="3" y="6" width="14" height="12" rx="2"/><path d="m17 10 5-3v10l-5-3"/>',
 contatos:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M17 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 4 6"/>',
 suporte:'<path d="M3 14v-3a9 9 0 0 1 18 0v3M3 13h4v7H5a2 2 0 0 1-2-2zM21 13h-4v7h2a2 2 0 0 0 2-2zM17 21a5 5 0 0 1-5 2"/>'
};
function iconMarkup(name){return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+pictos[name]+'</svg>';}
document.querySelectorAll(".features button").forEach((b,i)=>{const name=["documentos","comunicados","treinamentos","ferramentas"][i];const el=b.querySelector("i");if(el){el.classList.add("feature-icon");el.innerHTML=iconMarkup(name);}});
document.querySelectorAll(".access > a,.access > button").forEach((b,i)=>{const name=["email","drive","bling","camera","contatos","suporte"][i];const small=b.querySelector("small");if(small){const span=document.createElement("span");span.className="access-icon";span.innerHTML=iconMarkup(name);b.replaceChildren(span,small);}});


/* Rodrinox Tasks: protótipo interativo de homologação, com dados locais deste navegador.
   NÃO representa persistência multiusuário nem substitui a API protegida do servidor. */
const rtStoreKey="rodrinox-tasks-demo-v1";
const rtSeed={projects:[{id:1,name:"PCP — Projeto piloto"}],tasks:[
{id:1,projectId:1,title:"Conferir materiais da OP-1024",owner:"Frank",status:"a_fazer",due:"",manager:"Administrador",note:""},
{id:2,projectId:1,title:"Atualizar relatório de produção",owner:"Frank",status:"andamento",due:"",manager:"Administrador",note:""},
{id:3,projectId:1,title:"Validar documentação técnica",owner:"Administrador",status:"revisao",due:"",manager:"Administrador",note:""}]};
let rtState={projects:[],tasks:[]};
let rtTrash=[];
let rtAttachments={};
const rtSaveAttachments=()=>{};
async function rtLoadAttachments(){
 const revision=rtRevision;
 const tasks=rtState.tasks.filter(t=>rtCurrentUser?.perfil==="admin"||rtPrivateTask(t)||Number(t.ownerId)===Number(rtCurrentUser?.id)||Number(t.createdById)===Number(rtCurrentUser?.id));
 await Promise.all(tasks.map(async t=>{
  try{const r=await fetch("/colaborador/api/task-attachments/"+encodeURIComponent(t.id),{credentials:"same-origin",cache:"no-store"});if(r.ok){const files=await r.json();if(rtRevision===revision)rtAttachments[t.id]=files;}}catch(e){console.warn("[anexos]",e)}
 }));
 rtDraw();
}
let rtSearch="",rtPriority="all",rtSort="default",rtProjectStatusFilter="todos";
let rtPeople=[],rtPeopleError="",rtPicker=null;
async function rtLoadPeople(){try{const result=await read("tarefas/responsaveis");if(!Array.isArray(result))throw Error("Resposta inválida");rtPeople=result.filter(p=>Number.isSafeInteger(Number(p.id))&&p.nome);rtPeopleError="";}catch(e){rtPeople=[];rtPeopleError="Não foi possível carregar os colaboradores cadastrados.";console.error("[tarefas] diretório",e);}rtDraw();}
function rtOpenPicker(taskId,kind){const task=rtState.tasks.find(t=>t.id===taskId);if(!task||rtPending(task)||rtPrivateTask(task))return;rtPicker={taskId,kind};rtDraw();}
function rtPersonLabel(p){return [p.nome,p.departamento,p.email].filter(Boolean).join(" · ");}
let rtHistoryOpen=null;
const rtActor=()=>rtCurrentUser?.nome||"Usuário";
function rtLog(task,event,details=""){(task.history??=[]).push({at:new Date().toISOString(),actor:rtActor(),event,details});}
function rtHistory(task){const history=task.history?.length?task.history:[{at:null,actor:"Demonstração",event:"Tarefa inicial do protótipo",details:"Eventos anteriores não foram registrados."}];return '<details class="rt-history-panel"><summary style="cursor:pointer;font-weight:600">Linha do tempo · Histórico ('+(task.history?.length||0)+')</summary><div style="max-height:280px;overflow-y:auto;padding-top:8px">'+history.map(h=>'<div class="rt-history-event"><strong>'+esc(h.event)+'</strong><small>'+esc(h.actor)+' · '+(h.at?new Date(h.at).toLocaleString("pt-BR"):"Sem data")+'</small>'+(h.details?'<p>'+esc(h.details)+'</p>':"")+'</div>').join("")+'</div></details>';}
let rtView="admin",rtProject=0,rtPriorityPickerId=null;
const rtStatus={a_fazer:"A fazer",andamento:"Em andamento",revisao:"Em revisão",concluida:"Concluída"};
let rtTaskPolicy={grants:{},scope:"own"};
let rtParticipatedProjectIds=new Set();
const rtOwnProject=p=>Boolean(p&&rtCurrentUser&&Number(p.createdById)===Number(rtCurrentUser.id));
const rtPrivateTask=t=>rtState.projects.some(p=>p.id===t?.projectId&&p.visibility==="private");
const rtProjectBadge=p=>p?.visibility==="private"?'<span class="rt-private-badge">🔒 Projeto pessoal</span>':"";
const rtCanCreateIn=p=>rtCan("tasks.create")&&(p?.visibility!=="private"||rtOwnProject(p));
function rtVisibilityField(project){
 const selected=project?.visibility==="private"?"private":"shared";
 return `<label>Visibilidade<select name="visibility" ${project&&!rtOwnProject(project)?"disabled":""}>
 <option value="shared" ${selected==="shared"?"selected":""}>👥 Projeto compartilhado</option>
 <option value="private" ${selected==="private"?"selected":""}>🔒 Projeto pessoal</option>
 </select></label><div class="rt-visibility-help">
 <small>Compartilhado · Segue as permissões atuais do quadro.</small>
 <small>Pessoal · Acesso do criador e dos administradores, sem novas delegações.</small>
 </div>`;
}
const rtCan=key=>rtCurrentUser?.perfil==="admin"||rtTaskPolicy.grants?.[key]===true;
const rtCanManageProjects=key=>rtCurrentUser?.perfil==="admin"||(rtTaskPolicy.scope==="all"&&rtCan(key));
const rtCanSeeAllProjects=()=>rtCurrentUser?.perfil==="admin"||(rtTaskPolicy.scope==="all"&&rtCan("projects.view")&&rtCan("tasks.all"));
let rtModuleLevel="none",rtRevision=null,rtCurrentUser=null,rtSyncing=false,rtDirty=false,rtSharedReady=false,rtSyncError="",rtBoardMode="all",rtPermissionStamp="";
async function rtRefreshBoard(){
 if(rtSyncing||rtDirty||rtDraggingTask!==null)return;
 rtSyncing=true;
 try{const response=await fetch("/colaborador/api/tasks-official/board",{credentials:"same-origin",cache:"no-store"});
 if(!response.ok){const problem=await response.json().catch(()=>({}));throw Error("HTTP "+response.status+(problem.erro?" — "+problem.erro:""));}
 const data=await response.json();if(!data.state||!Array.isArray(data.state.projects)||!Array.isArray(data.state.tasks))throw Error("Resposta inválida");
 const policyStamp=JSON.stringify([data.permissions||{},data.moduleLevel]);
 if(rtRevision!==data.revision||!rtSharedReady||policyStamp!==rtPermissionStamp){
 const activeIds=new Set(data.state.projects.map(p=>String(p.id)));
 const trashIds=new Set((data.state.trash||[]).map(entry=>String(entry.project?.id??entry.task?.id)));
 const projectsChanged=rtState.projects.some(p=>!activeIds.has(String(p.id)))||
  rtTrash.some(entry=>!trashIds.has(String(entry.project?.id??entry.task?.id)));
 if(projectsChanged){
  document.querySelectorAll("#rt-project-overlay,#rt-task-overlay,#rt-archive-overlay,#rt-trash-overlay,.rt-preview-overlay").forEach(overlay=>overlay.remove());
  rtPicker=null;
 }
 const visibleTasks=new Set(data.state.tasks.map(t=>String(t.id)));
 rtAttachments=Object.fromEntries(Object.entries(rtAttachments).filter(([id])=>visibleTasks.has(id)));
 rtState={projects:data.state.projects,tasks:data.state.tasks};rtParticipatedProjectIds=new Set(Array.isArray(data.state.participatedProjectIds)?data.state.participatedProjectIds.map(String):[]);rtTrash=Array.isArray(data.state.trash)?data.state.trash:[];
 rtRevision=data.revision;rtCurrentUser=data.user;rtModuleLevel=data.moduleLevel||"none";rtTaskPolicy=data.permissions||{grants:{},scope:"own"};rtPermissionStamp=policyStamp;rtSharedReady=true;rtSyncError="";
 rtView=rtCan("tasks.priority")||rtCan("tasks.due")||rtCan("tasks.checklist")||rtCan("tasks.comment")||rtCan("tasks.assign")||rtCan("tasks.recurrence")?"admin":"frank";
 rtProject=rtState.projects.some(p=>p.id===rtProject)?rtProject:0;rtDraw();void rtLoadAttachments();
 }
 }catch(e){console.error("[tarefas] sincronização",e);rtSharedReady=false;rtSyncError=e.message||"Falha desconhecida";rtDraw();}
 finally{rtSyncing=false;}
}
const rtSave=()=>{
 if(!rtSharedReady||rtDirty){alert("Quadro não sincronizado. Aguarde a conexão antes de alterar.");return;}
 rtDirty=true;
 fetch("/colaborador/api/tasks-official/board",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({revision:rtRevision,state:{projects:rtState.projects,tasks:rtState.tasks,trash:Array.isArray(rtTrash)?rtTrash:[]}})})
 .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.erro||"Erro "+r.status);rtRevision=data.revision;})
 .catch(e=>{alert("Alteração não salva: "+e.message+". O quadro será recarregado.");rtRevision=null;})
 .finally(()=>{rtDirty=false;rtRefreshBoard();});
};
setInterval(()=>{if(document.querySelector("#items .tasks-shell"))rtRefreshBoard();},10000);
function rtExportBackup(){
 const raw=localStorage.getItem(rtStoreKey);
 if(!raw){alert("Nenhum dado salvo neste navegador. Abra o navegador onde criou os projetos.");return;}
 let parsed;try{parsed=JSON.parse(raw)}catch{alert("Os dados locais não estão em formato válido. Não foram alterados.");return;}
 if(!Array.isArray(parsed.projects)||!Array.isArray(parsed.tasks)){alert("Formato de projetos/tarefas inesperado. Nenhum dado foi alterado.");return;}
 const payload={format:"rodrinox-tasks-backup-v1",exportedAt:new Date().toISOString(),origin:location.origin,projects:parsed.projects,tasks:parsed.tasks,attachments:rtAttachments,notes:"Backup de dados locais de homologação; anexos podem estar ausentes se a sessão original terminou."};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="rodrinox-tasks-backup-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}

const rtExpandedCards=new Set();
let rtDraggingTask=null;
function rtChangeStatus(id,status){
 const task=rtState.tasks.find(t=>t.id===id);
 if(!task||rtPending(task)||!Object.hasOwn(rtStatus,status)||task.status===status){rtDraw();return;}
 if(!rtCan("tasks.status")||!rtSharedReady||rtDirty||rtSyncing){
  alert(!rtCan("tasks.status")?"Seu perfil não permite alterar o status.":"Aguarde a sincronização antes de alterar o status.");
  rtDraw();return;
 }
 const previous=task.status;
 task.status=status;
 rtLog(task,"Status alterado",rtStatus[previous]+" → "+rtStatus[status]);
 rtSave();rtDraw();
}
document.addEventListener("toggle",e=>{
 const card=e.target;
 if(!card.matches?.("details.rt-task-card")||!card.isConnected)return;
 const id=Number(card.dataset.taskId);
 if(card.open)rtExpandedCards.add(id);
 else rtExpandedCards.delete(id);
},true);
document.addEventListener("dragstart",e=>{
 const handle=e.target.closest?.(".rt-task-title[draggable=true]");
 if(!handle||!e.dataTransfer)return;
 if(!rtCan("tasks.status")||!rtSharedReady||rtDirty||rtSyncing){e.preventDefault();return;}
 const card=handle.closest(".rt-task-card");
 rtDraggingTask=Number(card.dataset.taskId);
 e.dataTransfer.effectAllowed="move";
 e.dataTransfer.setData("text/plain",handle.textContent);
});
function rtClearDrag(){
 rtDraggingTask=null;
 document.querySelectorAll(".rt-drop-active").forEach(column=>column.classList.remove("rt-drop-active"));
}
document.addEventListener("dragend",rtClearDrag);
document.addEventListener("dragover",e=>{
 const column=e.target.closest?.(".tasks-column[data-task-status]");
 if(!column||rtDraggingTask===null)return;
 e.preventDefault();
 e.dataTransfer.dropEffect="move";
 column.classList.add("rt-drop-active");
});
document.addEventListener("dragleave",e=>{
 const column=e.target.closest?.(".rt-drop-active");
 if(column&&!column.contains(e.relatedTarget))column.classList.remove("rt-drop-active");
});
document.addEventListener("drop",e=>{
 if(rtDraggingTask===null)return;
 const column=e.target.closest?.(".tasks-column[data-task-status]");
 const id=rtDraggingTask;
 rtClearDrag();
 if(!column)return;
 e.preventDefault();
 rtChangeStatus(id,column.dataset.taskStatus);
});

function rtDraw(){const root=document.querySelector("#items .tasks-shell");if(root)root.outerHTML=renderTarefas();}
let rtProjectDialogId=null,rtProjectHistoryId=null;
function rtProjectAudit(p,action,detail){(p.history??=[]).push({at:new Date().toISOString(),actor:rtActor(),action,detail});}
function rtTaskForm(t,status="a_fazer"){document.getElementById("rt-task-overlay")?.remove();const overlay=document.createElement("div");overlay.id="rt-task-overlay";overlay.className="rt-project-overlay";overlay.innerHTML='<form id="rt-task-form" class="rt-project-form" data-task-id="'+(t?.id||0)+'"><div class="rt-form-header"><h3>'+(t?"Editar tarefa":"Nova tarefa")+'</h3><button type="button" class="rt-task-cancel" aria-label="Fechar">✕</button></div>'+(t?'':'<label>Projeto<select name="projectId" required><option value="">Selecione o projeto</option>'+rtState.projects.filter(p=>!p.archivedAt&&rtCanCreateIn(p)).map(p=>'<option value="'+p.id+'"'+(p.id===rtProject?' selected':'')+'>'+esc((p.visibility==="private"?"🔒 ":"")+p.name)+'</option>').join("")+'</select></label><input type="hidden" name="status" value="'+esc(status)+'"><small>Coluna: '+esc(rtStatus[status])+'</small><label>Descrição da tarefa<input name="title" required maxlength="220" placeholder="O que precisa ser feito?"></label>')+'<label>Prazo de conclusão (opcional)<input type="date" name="due" value="'+esc(t?.due||"")+'"></label><small>Selecione a data no calendário ou deixe em branco para definir depois.</small><div class="rt-form-actions"><button type="button" class="rt-task-cancel">Cancelar</button><button type="submit">Salvar tarefa</button></div></form>';document.body.appendChild(overlay);rtAttachVoice(overlay.querySelector('[name="title"]'));overlay.querySelector(t?'[name="due"]':'[name="title"]').focus();}
function rtProjectForm(p){rtProjectDialogId=p?.id||0;const overlay=document.createElement("div");overlay.id="rt-project-overlay";overlay.className="rt-project-overlay";overlay.innerHTML='<form id="rt-project-form" class="rt-project-form"><div class="rt-form-header"><h3>'+(p?"Editar projeto":"Novo projeto")+'</h3><button type="button" id="rt-project-cancel" aria-label="Fechar">✕</button></div><label>Nome do projeto<input name="name" required maxlength="160" value="'+esc(p?.name||"")+'"></label><label>Descrição do projeto<textarea name="description" rows="4" maxlength="2000" placeholder="Objetivo, escopo e informações principais...">'+esc(p?.description||"")+'</textarea></label>'+rtVisibilityField(p)+'<div class="rt-form-dates"><label>Data de início<input type="date" name="startDate" value="'+esc(p?.startDate||"")+'"></label><label>Prazo de entrega<input type="date" name="endDate" value="'+esc(p?.endDate||"")+'"></label></div><div class="rt-form-actions"><button type="button" id="rt-project-cancel-bottom">Cancelar</button><button type="submit">Salvar projeto</button></div></form>';document.body.appendChild(overlay);if(p&&!rtCan("projects.edit")){
 for(const field of ["name","description","startDate","endDate"])overlay.querySelector('[name="'+field+'"]').readOnly=true;
 }overlay.querySelector(rtOwnProject(p)&&!rtCan("projects.edit")?'[name="visibility"]':'[name="name"]').focus();}
function rtProjectHistory(p){const history=(p.history||[]).slice().reverse();return '<div class="rt-project-history"><strong>Histórico de alterações do projeto</strong>'+(history.length?history.map(h=>'<div class="rt-project-history-item"><strong>'+esc(h.action)+'</strong><small>'+esc(h.actor)+' · '+new Date(h.at).toLocaleString("pt-BR")+'</small><p>'+esc(h.detail)+'</p></div>').join(""):'<small>Nenhuma alteração registrada nesta versão.</small>')+'</div>';}
function rtParticipatingProjects(){return rtState.projects.filter(p=>!p.archivedAt).filter(p=>(p.visibility==="private"&&rtOwnProject(p))||(rtBoardMode==="all"&&rtCanSeeAllProjects())||rtOwnProject(p)||(rtBoardMode==="all"&&rtParticipatedProjectIds.has(String(p.id)))||rtState.tasks.some(t=>t.projectId===p.id&&rtMineOrFollowing(t)));}
function rtValidDate(v){return /^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+"T12:00:00"));}
function rtDateLabel(v){if(!rtValidDate(v||""))return "Não definida";const [y,m,d]=v.split("-");return d+"/"+m+"/"+y;}
function rtProjectColor(p){const tasks=rtState.tasks.filter(t=>t.projectId===p.id);if(tasks.length&&tasks.every(t=>t.status==="concluida"))return "concluido";const today=new Date();const localToday=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");if(p.endDate&&p.endDate<localToday)return "atrasado";if(p.startDate&&p.startDate>localToday)return "nao-iniciado";return tasks.some(t=>t.status!=="a_fazer")||p.startDate&&p.startDate<=localToday?"andamento":"nao-iniciado";}
const rtColorLabels={"concluido":"Concluído","atrasado":"Atrasado","nao-iniciado":"Não iniciado","andamento":"Em andamento"};
function rtProjectStatus(p){const tasks=rtState.tasks.filter(t=>t.projectId===p.id);if(tasks.length&&tasks.every(t=>t.status==="concluida"))return "concluidos";if(tasks.some(t=>t.status!=="a_fazer"))return "andamento";return "abertos";}
function rtProjectSummary(){const projects=rtParticipatingProjects();const counts={todos:projects.length,abertos:0,andamento:0,concluidos:0};for(const p of projects)counts[rtProjectStatus(p)]++;const cards=[["todos","Total de projetos"],["abertos","Em aberto"],["andamento","Em andamento"],["concluidos","Concluídos"]];return '<section class="rt-summary"><div class="rt-summary-heading"><strong>'+(rtBoardMode==="mine"?"Projetos com tarefas atribuídas a mim":"Visão geral dos projetos") +'</strong><small>'+(rtCanSeeAllProjects()?"Todos os projetos":"Projetos em que participo ou participei")+'</small></div><div class="rt-summary-grid">'+cards.map(([key,label])=>'<button type="button" class="rt-summary-card'+(rtProjectStatusFilter===key?" is-selected":"")+'" data-status="'+key+'" aria-pressed="'+(rtProjectStatusFilter===key)+'"><small>'+label+'</small><strong>'+counts[key]+'</strong><span>'+ (key==="todos"?"Visualizar todos": "Filtrar projetos")+'</span></button>').join("")+'</div></section>';}
function rtProjectProgress(){const participating=rtParticipatingProjects();const projects=participating.filter(p=>(!rtProject||p.id===rtProject)&&(rtProjectStatusFilter==="todos"||rtProjectStatus(p)===rtProjectStatusFilter));return '<section class="rt-progress-section"><strong>Progresso dos projetos</strong><small>Percentual calculado sobre todas as tarefas de cada projeto</small><div class="rt-color-legend"><span class="rt-legend-nao-iniciado">● Azul: não iniciado</span><span class="rt-legend-andamento">● Amarelo: em andamento</span><span class="rt-legend-atrasado">● Vermelho: atrasado</span><span class="rt-legend-concluido">● Verde: concluído</span></div><div class="rt-progress-grid">'+(projects.length?projects.map(p=>{const tasks=rtState.tasks.filter(t=>t.projectId===p.id);const total=tasks.length,done=tasks.filter(t=>t.status==="concluida").length,percent=total?Math.round(done*100/total):0;const color=rtProjectColor(p);return '<article class="rt-progress-card rt-project-'+color+'"><div class="rt-progress-top"><strong class="rt-icon-project-title"><svg class="rt-visual-icon rt-idea-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 22h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7"/></svg><span>'+esc(p.name)+'</span>'+rtProjectBadge(p)+'</strong><span>'+percent+'%</span></div><details class="rt-project-description-toggle"><summary>Descrição do projeto</summary><p>'+esc(p.description||"Nenhuma descrição cadastrada. Use Editar projeto para informar o objetivo.")+'</p></details><span class="rt-project-status">'+rtColorLabels[color]+'</span><div class="rt-project-dates"><small>Início: '+rtDateLabel(p.startDate)+'</small><small>Entrega: '+rtDateLabel(p.endDate)+'</small></div><div class="rt-progress-track" role="progressbar" aria-label="Progresso do projeto" aria-valuenow="'+percent+'" aria-valuemin="0" aria-valuemax="100"><div style="width:'+percent+'%"></div></div><small>'+done+' de '+total+' tarefas concluídas · '+(total-done)+' restantes'+(total===0?' · Sem tarefas cadastradas':'')+'</small><div class="rt-project-actions"><button type="button" class="rt-progress-select" data-project="'+p.id+'">Visualizar projeto</button><button type="button" class="rt-project-dates-edit" data-project="'+p.id+'">Editar projeto</button><button type="button" class="rt-project-history-btn" data-project="'+p.id+'">Histórico</button></div>'+(rtProjectHistoryId===p.id?rtProjectHistory(p):"")+'</article>';}).join(""):'<p class="rt-no-projects">Nenhum projeto nesta situação.</p>')+'</div></section>';}
let rtWorkspaceView="board";
function rtProjectFocus(project){
 if(!project)return "";
 const tasks=rtState.tasks.filter(task=>task.projectId===project.id);
 const done=tasks.filter(task=>task.status==="concluida").length;
 const percent=tasks.length?Math.round(done*100/tasks.length):0;
 const color=rtProjectColor(project);
 return `<section class="rt-project-focus rt-project-${color}" aria-label="Projeto selecionado">
  <div><span class="rt-project-status">${rtColorLabels[color]}</span><h3 class="rt-icon-project-title"><svg class="rt-visual-icon rt-idea-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 22h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7"/></svg><span>${esc(project.name)}</span>${rtProjectBadge(project)}</h3>
   <div class="rt-project-dates"><small>Início: ${rtDateLabel(project.startDate)}</small><small>Entrega: ${rtDateLabel(project.endDate)}</small></div>
   <details class="rt-project-description-toggle"><summary>Descrição e histórico</summary>
    <p>${esc(project.description||"Sem descrição cadastrada.")}</p>${rtProjectHistory(project)}</details>
  </div>
  <div class="rt-focus-progress"><div class="rt-progress-top"><small>Progresso do projeto</small><span>${percent}%</span></div>
   <div class="rt-progress-track" role="progressbar" aria-label="Progresso do projeto" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><div style="width:${percent}%"></div></div>
   <small>${done} de ${tasks.length} tarefas concluídas</small>
  </div>
  <div class="rt-focus-actions">
   ${rtCanCreateIn(project)?'<button type="button" class="rt-focus-create">+ Nova tarefa</button>':""}
   ${(rtCan("projects.edit")||rtOwnProject(project))?'<button type="button" class="rt-project-dates-edit" data-project="'+project.id+'">Editar projeto</button>':""}
   <button type="button" class="rt-focus-all">Todos os projetos</button>
  </div>
 </section>`;
}
const rtPriorityLabels={baixa:"Baixa",normal:"Normal",alta:"Alta",urgente:"Urgente"};
function rtTaskCardHeading(task){
 const priority=Object.hasOwn(rtPriorityLabels,task.priority)?task.priority:"normal";
 return `<details class="rt-task-card" data-task-id="${task.id}" data-priority="${priority}"${rtExpandedCards.has(task.id)?" open":""}><summary class="rt-task-title" draggable="${rtCan("tasks.status")&&!rtPending(task)}"><span class="rt-task-priority-label">${rtPriorityLabels[priority]}</span><span class="rt-task-name">${esc(task.title)}</span></summary>`;
}
function rtCloneTask(source){
 if(!rtCanCreateIn(rtState.projects.find(p=>p.id===source.projectId)))return;
 if(!rtSharedReady||rtDirty||rtSyncing){alert("Aguarde a sincronização antes de clonar a tarefa.");return;}
 let id=Date.now();
 while(rtState.tasks.some(task=>task.id===id))id++;
 const actor=rtActor();
 const copy={
  id,projectId:source.projectId,title:source.title,note:source.note||"",
  due:source.due||"",priority:source.priority||"normal",status:"a_fazer",
  owner:actor,ownerId:rtCurrentUser.id,ownerEmail:rtCurrentUser.email||"",
  createdBy:actor,createdById:rtCurrentUser.id,manager:actor,
  checklist:(source.checklist||[]).map(({text})=>({text,done:false})),comments:[]
 };
 rtLog(copy,"Tarefa clonada","Origem: "+source.title+" (#"+source.id+")");
 rtState.tasks.push(copy);
 rtSave();
 if(rtCan("tasks.assign")){
  rtExpandedCards.add(copy.id);
  rtOpenPicker(copy.id,"delegate");
 }else rtDraw();
}
function renderTarefas(){
 const visible=rtState.tasks.filter(t=>rtState.projects.some(p=>p.id===t.projectId&&!p.archivedAt)).filter(t=>(!rtProject||t.projectId===rtProject)&&(rtBoardMode==="all"?rtCanSeeAllProjects()||rtParticipatingProjects().some(p=>p.id===t.projectId):rtMineOrFollowing(t)));
 const filtered=visible.filter(t=>(!rtSearch||(t.title+" "+(t.note||"")+" "+t.owner).toLowerCase().includes(rtSearch.toLowerCase()))&&(rtPriority==="all"||(t.priority||"normal")===rtPriority));if(rtSort==="due")filtered.sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999"));const total=filtered.length,done=filtered.filter(t=>t.status==="concluida").length;
 return '<section class="tasks-shell"><div class="tasks-heading"><h2>Gestão de Tarefas</h2></div>'+
 '<div class="tasks-toolbar"><button type="button" id="rt-mode-mine" aria-pressed="'+(rtBoardMode==="mine")+'">Minhas tarefas</button><button type="button" id="rt-mode-all" aria-pressed="'+(rtBoardMode==="all")+'">'+(rtCanSeeAllProjects()?"Todos os projetos":"Projetos em que participo")+'</button><label>Projeto <select id="rt-project"><option value="0">Todos os projetos</option>'+rtState.projects.filter(p=>!p.archivedAt).map(p=>'<option value="'+p.id+'"'+(rtProject===p.id?" selected":"")+'>'+esc(p.visibility==='private'?'🔒 '+p.name+' · Projeto pessoal':p.name)+'</option>').join("")+'</select></label><button type="button" id="rt-new-project"'+(rtCan("projects.create")?"":" disabled")+'>+ Novo projeto</button><button type="button" id="rt-new-task"'+(rtCan("tasks.create")?"":" disabled")+'>+ Nova tarefa</button>'+(rtCanManageProjects("projects.archive")?'<button type="button" id="rt-archive-project" '+(rtProject?"":"disabled")+'>Arquivar projeto</button>':'')+(rtCanManageProjects("projects.archived.view")||rtState.projects.some(p=>p.archivedAt&&p.visibility==="private"&&rtOwnProject(p))?'<button type="button" id="rt-archive-view">Projetos arquivados</button>':'')+(rtCanManageProjects("projects.delete")&&rtCanManageProjects("trash.view")?'<button type="button" id="rt-trash-project" '+(rtProject?"":"disabled")+'>Mover projeto para lixeira</button>':'')+(rtCanManageProjects("trash.view")||rtTrash.some(x=>x.project?.visibility==="private"&&rtOwnProject(x.project))?'<button type="button" id="rt-trash-view">Lixeira</button>':'')+'</div>'+
 '<div class="rt-workspace-switch" role="group" aria-label="Visualização"><button type="button" data-rt-workspace="board" aria-pressed="'+(rtWorkspaceView==="board")+'">Quadro</button><button type="button" data-rt-workspace="projects" aria-pressed="'+(rtWorkspaceView==="projects")+'">Projetos</button></div>'+
 (rtWorkspaceView==="projects" ? rtProjectSummary()+rtProjectProgress() :
 rtProjectFocus(rtParticipatingProjects().find(p=>p.id===rtProject))+
 '<div class="rt-filterbar"><label>Buscar <input id="rt-search" placeholder="Título, responsável, descrição..." value="'+esc(rtSearch)+'"></label><label>Prioridade <select id="rt-priority"><option value="all">Todas</option>'+["baixa","normal","alta","urgente"].map(p=>'<option value="'+p+'"'+(rtPriority===p?" selected":"")+'>'+p+'</option>').join("")+'</select></label><label>Ordenação <select id="rt-sort"><option value="default">Padrão</option><option value="due"'+(rtSort==="due"?" selected":"")+'>Prazo mais próximo</option></select></label></div><div class="tasks-stats"><div><small>Tarefas visíveis</small><strong>'+total+'</strong></div><div><small>Pendentes</small><strong>'+filtered.filter(t=>t.status!=="concluida").length+'</strong></div><div><small>Em andamento</small><strong>'+filtered.filter(t=>t.status==="andamento").length+'</strong></div><div><small>Concluídas</small><strong>'+done+'</strong></div></div>'+
 '<div class="rt-board-context" aria-live="polite"><span class="rt-board-folder" aria-hidden="true">▱</span><div><small>'+(rtProject?'Projeto selecionado':'Visualizando')+'</small><strong>'+esc(rtState.projects.find(p=>p.id===rtProject)?.name||(rtBoardMode==="mine"?"Minhas tarefas":rtCanSeeAllProjects()?"Todos os projetos":"Projetos em que participo"))+'</strong></div></div>'+ 
 '<div class="tasks-board">'+Object.entries(rtStatus).map(([key,label])=>'<div class="tasks-column" data-task-status="'+key+'"><h3><span class="rt-icon-column-title">'+rtVisualStatusIcon(key)+label+'</span> <small>'+filtered.filter(t=>t.status===key).length+'</small></h3>'+filtered.filter(t=>t.status===key).map(t=>rtTaskCardHeading(t)+'<article class="rt-card rt-priority-'+(["baixa","normal","alta","urgente"].includes(t.priority)?t.priority:"normal")+'"><div class="rt-card-heading"><span class="rt-priority-badge">'+({baixa:"Baixa",normal:"Normal",alta:"Alta",urgente:"Urgente"}[t.priority]||"Normal")+'</span></div><small>'+esc(rtState.projects.find(p=>p.id===t.projectId)?.name||"Projeto")+' '+rtProjectBadge(rtState.projects.find(p=>p.id===t.projectId))+'</small><small>Responsável: '+esc(t.owner)+'</small>'+rtReviewSummary(t)+rtReviewPanel(t)+'<div class="rt-task-deadlines"><small>Prazo do projeto: '+rtDateLabel(rtState.projects.find(p=>p.id===t.projectId)?.endDate) .replace("Não definida","—")+'</small><small>Prazo da tarefa: '+rtDateLabel(t.due).replace("Não definida","—")+'</small></div>'+(t.note?'<small>'+esc(t.note)+'</small>':'')+(t.repeat?'<small>Recorrência: '+esc(t.repeat)+'</small>':'')+((t.comments||[]).length?'<details class="rt-comments-details"><summary>Visualizar comentários <span class="rt-comments-count">'+t.comments.length+'</span></summary><div class="rt-comments-list">'+t.comments.map(c=>'<small class="rt-comment">'+esc(c)+'</small>').join("")+'</div></details>':'')+(t.checklist||[]).map((c,i)=>rtChecklistRow(t,c,i,true)).join("")+'<div class="rt-attachments"><strong>Anexos e documentos</strong>'+(rtAttachments[t.id]||[]).map((a,i)=>'<div class="rt-attachment-row"><span title="'+esc(a.name)+'">'+esc(a.name)+' · '+Math.round(a.size/1024)+' KB</span><button type="button" class="rt-preview" title="Visualizar documento" aria-label="Visualizar documento" data-id="'+t.id+'" data-index="'+i+'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button><button type="button" class="rt-download" data-id="'+t.id+'" data-index="'+i+'">Baixar</button><button type="button" class="rt-remove-file" data-id="'+t.id+'" data-index="'+i+'">Excluir</button></div>').join("")+'<label class="rt-upload-label">+ Anexar documentos<input class="rt-upload" type="file" data-id="'+t.id+'" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx,.mp4,.mov,.webm,.zip,.step,.stp,.dwg,.dxf" multiple></label><small>Até 1 GB por arquivo · Google Drive</small></div>'+'<label>Status <select class="rt-status" data-id="'+t.id+'"'+(rtPending(t)?" disabled":"")+'>'+Object.entries(rtStatus).map(([v,n])=>'<option value="'+v+'"'+(v===t.status?" selected":"")+'>'+n+'</option>').join("")+'</select></label>'+(rtView==="admin"?'<button type="button" class="rt-delegate" data-id="'+t.id+'">Prazo de conclusão</button><button type="button" class="rt-priority-btn" data-id="'+t.id+'" aria-expanded="'+(rtPriorityPickerId===t.id)+'">Prioridade</button>'+(rtPriorityPickerId===t.id?'<div class="rt-priority-picker" role="group" aria-label="Selecionar prioridade da tarefa">'+["baixa","normal","alta","urgente"].map(p=>'<button type="button" class="rt-priority-choice rt-choice-'+p+'" data-id="'+t.id+'" data-priority="'+p+'" aria-pressed="'+((t.priority||"normal")===p)+'"><span class="rt-choice-dot"></span>'+({baixa:"Baixa",normal:"Normal",alta:"Alta",urgente:"Urgente"}[p])+'</button>').join("")+'</div>':'')+'<button type="button" class="rt-checklist-add" data-id="'+t.id+'">+ Checklist</button><button type="button" class="rt-comment-add" data-id="'+t.id+'">+ Comentário</button><button type="button" class="rt-recurring" data-id="'+t.id+'">Recorrência</button>':'')+(rtCan("tasks.assign")&&!rtPending(t)&&!rtPrivateTask(t)?'<button type="button" class="rt-handoff" data-id="'+t.id+'">Concluir etapa e encaminhar</button>':'')+(rtPicker?.taskId===t.id?'<div class="rt-person-picker"><strong>'+(rtPicker.kind==="handoff"?"Concluir etapa e encaminhar":"Selecionar responsável")+'</strong>'+(rtPicker.kind==="handoff"?rtHandoffFields(t):"")+'<label>Buscar colaborador<input type="search" class="rt-person-search" placeholder="Nome, cargo ou setor"></label><div class="rt-person-list" role="group" aria-label="Colaboradores cadastrados">'+rtPeople.map(p=>rtPersonRow(p)).join("")+'</div>'+(rtPeopleError?'<small>'+esc(rtPeopleError)+'</small>':"")+(!rtPeople.length&&!rtPeopleError?'<small>Nenhum colaborador ativo encontrado.</small>':"")+'<div class="rt-picker-actions"><button type="button" class="rt-person-confirm" data-id="'+t.id+'"'+(!rtPeople.length?" disabled":"")+'>Confirmar</button><button type="button" class="rt-person-cancel" data-id="'+t.id+'">Cancelar</button></div></div>':"")+(rtCan("tasks.create")?'<button type="button" class="rt-clone-task" data-id="'+t.id+'">Clonar tarefa</button>':"")+((rtModuleLevel==="admin"||rtCurrentUser?.perfil==="admin")?'<button type="button" class="rt-rename-task" data-id="'+t.id+'">✎ Renomear tarefa</button>':"")+(rtCan("tasks.delete")?'<button type="button" class="rt-delete-task" style="color:#b42318;background:#fff1f0;border:1px solid #efb4af" data-id="'+t.id+'">🗑 Excluir tarefa</button>':"")+rtHistory(t)+'</article></details>').join("")+(filtered.some(t=>t.status===key)?"":'<p class="rt-empty">Nenhuma tarefa</p>')+(rtState.projects.some(p=>!p.archivedAt&&(!rtProject||p.id===rtProject)&&rtCanCreateIn(p))?'<button type="button" class="rt-column-create" data-status="'+key+'" style="width:100%;min-height:44px;margin-top:8px;border:1px dashed #83b4d8;border-radius:8px;background:transparent;color:#b9dcfa;font-weight:600">+ Nova tarefa</button>':'')+'</div>').join("")+'</div>')+
 '<p class="tasks-note">'+(rtSharedReady?'Quadro compartilhado no servidor. As tarefas pessoais são filtradas pelo usuário autenticado.':'Sincronização indisponível: '+esc(rtSyncError||'aguardando resposta')+'. Não faça alterações até restabelecer a conexão.')+'</p></section>';
}
document.addEventListener("change",async e=>{
 if(e.target.classList.contains("rt-upload")){await rtUploadLarge(e.target);return;}
 if(e.target.id==="rt-search"){rtSearch=e.target.value;rtDraw();}
 if(e.target.id==="rt-priority"){rtPriority=e.target.value;rtDraw();}
 if(e.target.id==="rt-sort"){rtSort=e.target.value;rtDraw();}
 if(e.target.classList.contains("rt-check-toggle"))rtToggleItem(e.target);
 if(e.target.id==="rt-view"){if(!rtCan("tasks.priority")&&!rtCan("tasks.assign"))return;rtView=e.target.value;rtProject=0;rtProjectStatusFilter="todos";rtDraw();}
 if(e.target.id==="rt-project"){rtProject=Number(e.target.value);rtProjectStatusFilter="todos";rtWorkspaceView="board";rtDraw();}
 if(e.target.classList.contains("rt-status"))rtChangeStatus(Number(e.target.dataset.id),e.target.value);
});
function rtEditChecklistItem(id,index,remove=false){if(!rtCan("tasks.checklist"))return;if(!rtSharedReady||rtDirty||rtSyncing)return alert("Aguarde a sincronização.");const t=rtState.tasks.find(x=>x.id===Number(id)),c=t?.checklist?.[Number(index)];if(!c||c.done)return;if(remove){if(!confirm("Excluir o item "+c.text+"?"))return;t.checklist.splice(Number(index),1);rtLog(t,"Item do checklist excluído",c.text);}else{const v=prompt("Editar item do checklist:",c.text);if(v===null||!v.trim()||v.trim()===c.text)return;const old=c.text;c.text=v.trim().slice(0,200);rtLog(t,"Item do checklist editado",old+" → "+c.text);}rtSave();rtDraw();}
const rtCheckStyle=document.createElement("style");rtCheckStyle.textContent=".rt-check-row:hover .rt-check-actions,.rt-check-row:focus-within .rt-check-actions,.rt-check-row.rt-check-open .rt-check-actions{display:inline-flex!important}.rt-check-row .rt-check-actions button{width:auto!important;min-width:24px;padding:2px 5px!important}.rt-check-text{cursor:pointer}";document.head.appendChild(rtCheckStyle);
document.addEventListener("dblclick",e=>{const x=e.target.closest(".rt-check-text");if(x)rtEditChecklistItem(x.dataset.id,x.dataset.index);});
document.addEventListener("click",e=>{
 const x=e.target.closest(".rt-check-text");if(x){x.closest(".rt-check-row").classList.toggle("rt-check-open");return;}
 const b=e.target.closest("button");if(!b)return;
 if(b.classList.contains("rt-check-edit")||b.classList.contains("rt-check-delete")){rtEditChecklistItem(b.dataset.id,b.dataset.index,b.classList.contains("rt-check-delete"));return;}
 if(b.id==="rt-archive-project"||b.id==="rt-archive-view"||b.classList.contains("rt-unarchive-project")){if((b.id!=="rt-archive-view"&&!rtCanManageProjects("projects.archive"))||!rtSharedReady||rtDirty||rtSyncing)return;if(b.id==="rt-archive-project"){const p=rtState.projects.find(p=>p.id===rtProject&&!p.archivedAt);if(!p||!confirm("Arquivar o projeto "+p.name+"? Suas tarefas e histórico serão preservados."))return;p.archivedAt=new Date().toISOString();rtProjectAudit(p,"Projeto arquivado","Retirado do quadro ativo");rtProject=0;rtSave();rtDraw();return;}if(b.classList.contains("rt-unarchive-project")){const p=rtState.projects.find(p=>String(p.id)===b.dataset.id&&p.archivedAt);if(!p)return;delete p.archivedAt;rtProjectAudit(p,"Projeto desarquivado","Retornou ao quadro ativo");document.getElementById("rt-archive-overlay")?.remove();rtSave();rtDraw();return;}document.getElementById("rt-archive-overlay")?.remove();const overlay=document.createElement("div");overlay.id="rt-archive-overlay";overlay.className="rt-project-overlay";const archived=rtState.projects.filter(p=>p.archivedAt&&(rtCanManageProjects("projects.archived.view")||p.visibility==="private"&&rtOwnProject(p)));overlay.innerHTML='<div class="rt-project-form" style="max-height:80vh;overflow:auto"><h3>Projetos arquivados</h3>'+(archived.length?archived.map(p=>'<details><summary>'+esc(p.name)+rtProjectBadge(p)+'</summary><small>Arquivado em '+new Date(p.archivedAt).toLocaleDateString("pt-BR")+'</small><p>'+esc(p.description||"")+'</p>'+rtState.tasks.filter(t=>t.projectId===p.id).map(t=>'<details><summary>'+esc(t.title)+' · '+esc(rtStatus[t.status]||t.status)+'</summary><p>Responsável: '+esc(t.owner||"")+'</p>'+ (t.comments||[]).map(c=>'<p>'+esc(c)+'</p>').join("")+rtHistory(t)+'</details>').join("")+rtProjectHistory(p)+(rtCanManageProjects("projects.archive")?'<button type="button" class="rt-unarchive-project" data-id="'+p.id+'">Desarquivar projeto</button>':'')+'</details>').join(""):'<p>Nenhum projeto arquivado.</p>')+'<button type="button" id="rt-archive-close">Fechar</button></div>';document.body.append(overlay);overlay.querySelector("#rt-archive-close").onclick=()=>overlay.remove();return;}
 if(["rt-trash-project","rt-trash-view","rt-trash-restore"].includes(b.id)||b.classList.contains("rt-trash-restore")){if((b.id!=="rt-trash-view"&&!(rtCanManageProjects("trash.view")&&rtCanManageProjects(b.id==="rt-trash-project"?"projects.delete":"trash.restore")))||!rtSharedReady||rtDirty||rtSyncing)return;if(b.id==="rt-trash-project"){const p=rtState.projects.find(p=>p.id===rtProject);if(!p||!confirm("Mover o projeto "+p.name+" e suas tarefas para a lixeira por 30 dias?"))return;rtTrash.push({kind:"project",project:p,tasks:rtState.tasks.filter(t=>t.projectId===p.id),deletedAt:new Date().toISOString()});rtState.projects=rtState.projects.filter(x=>x.id!==p.id);rtState.tasks=rtState.tasks.filter(t=>t.projectId!==p.id);rtProject=0;rtSave();rtDraw();return;}if(b.classList.contains("rt-trash-restore")){const entry=rtTrash.find(x=>(x.kind??x.type)==="project"&&String(x.project.id)===b.dataset.id);if(!entry||Date.now()-Date.parse(entry.deletedAt)>=2592000000)return alert("Prazo de restauração encerrado.");if(rtState.projects.some(p=>p.id===entry.project.id)||entry.tasks.some(t=>rtState.tasks.some(x=>x.id===t.id)))return alert("Identificador já existente.");rtState.projects.push(entry.project);rtState.tasks.push(...entry.tasks);rtTrash=rtTrash.filter(x=>x!==entry);document.getElementById("rt-trash-overlay")?.remove();rtSave();rtDraw();return;}document.getElementById("rt-trash-overlay")?.remove();const overlay=document.createElement("div");overlay.id="rt-trash-overlay";overlay.className="rt-project-overlay";overlay.innerHTML='<div class="rt-project-form"><h3>Lixeira de projetos</h3>'+rtTrash.filter(x=>(x.kind??x.type)==="project"&&(rtCanManageProjects("trash.view")||x.project.visibility==='private'&&rtOwnProject(x.project))).map(x=>'<div><strong>'+esc(x.project.name)+rtProjectBadge(x.project)+'</strong><small> · '+Math.max(0,Math.ceil((Date.parse(x.deletedAt)+2592000000-Date.now())/86400000))+' dias restantes</small>'+(rtCanManageProjects("trash.restore")&&rtCanManageProjects("trash.view")?'<button type="button" class="rt-trash-restore" data-id="'+x.project.id+'">Restaurar</button>':'')+'</div>').join("")+'<button type="button" id="rt-trash-close">Fechar</button></div>';document.body.append(overlay);overlay.querySelector("#rt-trash-close").onclick=()=>overlay.remove();return;}
 if(b.id==="rt-mode-mine"||b.id==="rt-mode-all"){rtBoardMode=b.id==="rt-mode-mine"?"mine":"all";rtProject=0;rtProjectStatusFilter="todos";rtDraw();return;}
  if(b.classList.contains("rt-download")){const a=rtAttachments[Number(b.dataset.id)]?.[Number(b.dataset.index)];if(a){const link=document.createElement("a");link.href="/colaborador/api/task-attachments/"+encodeURIComponent(b.dataset.id)+"/"+encodeURIComponent(a.id)+"/download";link.download=a.name;document.body.appendChild(link);link.click();link.remove();}return;}
 if(b.classList.contains("rt-remove-file")){if(!rtCan("tasks.attachments.delete")){alert("Seu perfil não permite excluir documentos anexados.");return;}const a=rtAttachments[Number(b.dataset.id)]?.[Number(b.dataset.index)];if(!a)return;fetch("/colaborador/api/task-attachments/"+encodeURIComponent(b.dataset.id)+"/"+encodeURIComponent(a.id),{method:"DELETE",credentials:"same-origin",headers:{"X-Portal":"1"}}).then(async r=>{if(!r.ok)throw Error((await r.json().catch(()=>({})).erro)||"Erro "+r.status);await rtLoadAttachments();}).catch(e=>alert("Falha ao excluir anexo: "+e.message));return;}
 if(b.classList.contains("rt-history-btn")){const id=Number(b.dataset.id);rtHistoryOpen=rtHistoryOpen===id?null:id;rtDraw();return;}
 if(b.classList.contains("rt-handoff")){rtOpenPicker(Number(b.dataset.id),"handoff");return;}
 if(b.classList.contains("rt-person-cancel")){rtPicker=null;rtDraw();return;}
 if(b.classList.contains("rt-person-confirm")){
   if(!rtSharedReady||rtDirty||rtSyncing)return alert("Aguarde a sincronização antes de delegar.");
   const t=rtState.tasks.find(x=>x.id===Number(b.dataset.id));if(!t||rtPrivateTask(t)||!rtPicker||rtPicker.taskId!==t.id)return;
   const selector=b.closest(".rt-person-picker")?.querySelector(".rt-person-select:checked");const person=rtPeople.find(p=>Number(p.id)===Number(selector?.value));if(!person)return alert("Selecione um colaborador cadastrado.");
   const picker=b.closest(".rt-person-picker");
   const note=picker.querySelector(".rt-handoff-message")?.value.trim()||"";
   if(rtPicker.kind==="handoff" && picker.querySelector(".rt-handoff-mode")?.value==="review"){
     void rtWorkflowAction(t,{kind:"submit",reviewerId:person.id,message:note});return;
   }
   const previous=t.owner;t.owner=person.nome;t.ownerId=person.id;t.ownerEmail=person.email||"";
   if(rtPicker.kind==="handoff"){t.status="a_fazer";rtLog(t,"Etapa concluída e encaminhada",previous+" → "+person.nome+(person.email?" ("+person.email+")":"")+(note?" | Entrega: "+note:""));rtHistoryOpen=null;}
   else rtLog(t,"Responsável alterado",previous+" → "+person.nome+(person.email?" ("+person.email+")":""));
   rtPicker=null;rtSave();rtDraw();return;
 }
 const task=rtState.tasks.find(t=>t.id===Number(b.dataset.id));
 if(task&&b.classList.contains("rt-rename-task")){if((rtModuleLevel!=="admin"&&rtCurrentUser?.perfil!=="admin")||!rtSharedReady||rtDirty||rtSyncing)return;const title=prompt("Novo nome da tarefa:",task.title);if(title===null||!title.trim()||title.trim()===task.title)return;const previous=task.title;task.title=title.trim().slice(0,220);rtLog(task,"Tarefa renomeada",previous+" → "+task.title);rtSave();rtDraw();return;}
 if(task&&b.classList.contains("rt-delete-task")){if(!rtCan("tasks.delete"))return alert("Seu perfil não permite excluir tarefas.");if(!rtSharedReady||rtDirty||rtSyncing)return alert("Aguarde a sincronização antes de excluir.");if(!confirm("Excluir definitivamente a tarefa \""+task.title+"\"? Os comentários e o histórico da tarefa serão removidos do quadro."))return;rtState.tasks=rtState.tasks.filter(t=>t.id!==task.id);rtExpandedCards.delete(task.id);rtSave();rtDraw();return;}
 if(task&&b.classList.contains("rt-clone-task")){rtCloneTask(task);return;}
 if(task&&b.classList.contains("rt-priority-btn")){rtPriorityPickerId=rtPriorityPickerId===task.id?null:task.id;rtDraw();return;}
 if(task&&b.classList.contains("rt-priority-choice")){const v=b.dataset.priority;if(!["baixa","normal","alta","urgente"].includes(v))return;const previous=task.priority||"normal";if(previous!==v){task.priority=v;rtLog(task,"Prioridade alterada",previous+" → "+v);rtSave();}rtPriorityPickerId=null;rtDraw();return;}
 if(task&&b.classList.contains("rt-checklist-add")){const v=prompt("Novo item do checklist:");if(!v?.trim())return;(task.checklist??=[]).push({text:v.trim().slice(0,200),done:false});rtLog(task,"Checklist adicionado",v.trim());rtSave();rtDraw();}
 if(task&&b.classList.contains("rt-comment-add")){const v=prompt("Comentário:");if(!v?.trim())return;(task.comments??=[]).push(v.trim().slice(0,1000));rtLog(task,"Comentário registrado",v.trim().slice(0,1000));rtSave();rtDraw();}
 if(task&&b.classList.contains("rt-recurring")){const v=prompt("Recorrência: nenhuma, diaria, semanal ou mensal",task.repeat||"nenhuma");if(v===null)return;if(!["nenhuma","diaria","semanal","mensal"].includes(v))return alert("Opção inválida");task.repeat=v;rtLog(task,"Recorrência configurada",v);rtSave();rtDraw();}
 if(b.classList.contains("rt-summary-card")){rtProjectStatusFilter=b.dataset.status;rtProject=0;rtDraw();return;}
 if(b.classList.contains("rt-project-dates-edit")){const p=rtState.projects.find(x=>x.id===Number(b.dataset.project));if(p&&(rtCan("projects.edit")||rtOwnProject(p)))rtProjectForm(p);return;}
 if(b.classList.contains("rt-project-history-btn")){const id=Number(b.dataset.project);rtProjectHistoryId=rtProjectHistoryId===id?null:id;rtDraw();return;}
 if(b.dataset.rtWorkspace){
  rtWorkspaceView=b.dataset.rtWorkspace;
  if(rtWorkspaceView==="projects"){rtProject=0;rtProjectStatusFilter="todos";}
  rtDraw();document.querySelector('[data-rt-workspace="'+rtWorkspaceView+'"]')?.focus();return;
 }
 if(b.classList.contains("rt-focus-all")){rtProject=0;rtProjectStatusFilter="todos";rtDraw();document.getElementById("rt-project")?.focus();return;}
 if(b.classList.contains("rt-progress-select")){
  rtProject=Number(b.dataset.project);rtProjectStatusFilter="todos";rtWorkspaceView="board";
  rtSearch="";rtPriority="all";rtDraw();return;
 }
 if(b.id==="rt-new-project"){if(!rtCan("projects.create"))return alert("Seu perfil não permite criar projetos.");rtProjectForm(null);return;}
 if(b.id==="rt-new-task"||b.classList.contains("rt-focus-create")||b.classList.contains("rt-column-create")){if(!rtCan("tasks.create"))return alert("Seu perfil não permite criar tarefas.");if(rtProject&&!rtCanCreateIn(rtState.projects.find(p=>p.id===rtProject)))return alert("Você não pode criar tarefas neste projeto.");if(!rtState.projects.length)return alert("Crie um projeto primeiro.");rtTaskForm(null,Object.hasOwn(rtStatus,b.dataset.status)?b.dataset.status:"a_fazer");return;}
 if(b.classList.contains("rt-delegate")){const t=rtState.tasks.find(x=>x.id===Number(b.dataset.id));if(t)rtTaskForm(t);return;}
});

/* Formulário de projeto: histórico local de mudanças de campos */
document.addEventListener("click",e=>{if(e.target.id==="rt-project-cancel"||e.target.id==="rt-project-cancel-bottom"||e.target.id==="rt-project-overlay"){document.getElementById("rt-project-overlay")?.remove();rtProjectDialogId=null;}});
document.addEventListener("submit",e=>{if(e.target.id!=="rt-project-form")return;e.preventDefault();const form=e.target;if(!rtSharedReady||rtDirty||rtSyncing)return alert("Aguarde a sincronização do quadro.");const name=form.elements.name.value.trim(),description=form.elements.description.value.trim(),startDate=form.elements.startDate.value,endDate=form.elements.endDate.value;if(!name)return alert("Informe o nome do projeto.");if(startDate&&endDate&&endDate<startDate)return alert("A entrega não pode ser anterior ao início.");let p=rtProjectDialogId?rtState.projects.find(x=>x.id===rtProjectDialogId):null;if(rtProjectDialogId&&!p)return alert("Projeto não encontrado.");
const visibility=form.elements.visibility.value;
if(p&&!rtCan("projects.edit")&&["name","description","startDate","endDate"].some(field=>(p[field]||"")!==form.elements[field].value))return alert("Seu perfil permite alterar a visibilidade, mas os demais dados exigem permissão para editar projetos.");
if(p&&(p.visibility||"shared")!==visibility){
 if(!rtOwnProject(p))return alert("Somente o criador pode alterar a visibilidade.");
 const message=visibility==="shared"
  ?"Compartilhar este projeto? Tarefas, comentários e anexos passarão a seguir as permissões do quadro compartilhado."
  :"Tornar este projeto pessoal? Colaboradores vinculados às tarefas perderão o acesso. Delegações anteriores e históricos serão preservados.";
 if(!confirm(message))return;
 p.visibility=visibility;
 rtProjectAudit(p,"Visibilidade alterada",visibility==="private"?"Projeto pessoal":"Projeto compartilhado");
}
if(!p){p={id:Date.now(),name,description,startDate,endDate,visibility,createdBy:rtActor(),createdById:rtCurrentUser?.id,history:[]};rtProjectAudit(p,"Projeto criado","Início: "+rtDateLabel(startDate)+"; entrega: "+rtDateLabel(endDate)+"; descrição: "+(description||"Não informada"));rtState.projects.push(p);rtProject=p.id;}else{for(const [field,label,next] of [["name","Nome",name],["description","Descrição",description],["startDate","Data de início",startDate],["endDate","Prazo de entrega",endDate]]){const old=p[field]||"";if(old!==next){rtProjectAudit(p,label+" alterado",((field==="startDate"||field==="endDate")?rtDateLabel(old):old||"Não informado")+" → "+((field==="startDate"||field==="endDate")?rtDateLabel(next):next||"Não informado"));p[field]=next;}}}rtSave();document.getElementById("rt-project-overlay")?.remove();rtProjectDialogId=null;rtDraw();});

/* Calendário nativo para prazo de criação e edição de tarefas */
document.addEventListener("click",e=>{if(e.target.classList?.contains("rt-task-cancel")||e.target.id==="rt-task-overlay")document.getElementById("rt-task-overlay")?.remove();});
document.addEventListener("submit",e=>{if(e.target.id!=="rt-task-form")return;e.preventDefault();const form=e.target,due=form.elements.due.value,id=Number(form.dataset.taskId);if(due&&!rtValidDate(due))return alert("Selecione uma data válida.");if(id){const t=rtState.tasks.find(x=>x.id===id);if(!t)return alert("Tarefa não encontrada.");const previous=t.due||"";if(previous!==due){t.due=due;rtLog(t,"Prazo alterado","De "+rtDateLabel(previous)+" para "+rtDateLabel(due));}rtSave();document.getElementById("rt-task-overlay")?.remove();rtDraw();rtOpenPicker(t.id,"delegate");}else{const title=form.elements.title.value.trim();if(!title)return alert("Informe a descrição da tarefa.");if(!rtSharedReady||rtDirty||rtSyncing)return alert("Aguarde a sincronização do quadro.");const projectId=Number(form.elements.projectId.value),status=form.elements.status.value;const project=rtState.projects.find(p=>p.id===projectId&&!p.archivedAt);if(!project)return alert("Selecione um projeto válido.");if(!Object.hasOwn(rtStatus,status))return alert("Status inválido.");if(!rtCanCreateIn(project))return alert("Você não pode criar tarefas neste projeto.");const t={id:Date.now(),projectId,title:title.slice(0,220),owner:rtCurrentUser?.nome||"Administrador",ownerId:rtCurrentUser?.id||null,ownerEmail:rtCurrentUser?.email||"",status,due,manager:rtActor(),createdById:rtCurrentUser?.id,note:"",priority:"normal",checklist:[],comments:[]};rtLog(t,"Tarefa criada","Delegada para "+t.owner+"; prazo: "+rtDateLabel(due));rtState.tasks.push(t);rtSave();document.getElementById("rt-task-overlay")?.remove();rtDraw();}});
document.addEventListener("click",e=>{if(e.target?.id==="rt-export-backup"){e.preventDefault();rtExportBackup();}});

const rtStatusColorStyle=document.createElement("style");rtStatusColorStyle.textContent=".tasks-column[data-task-status=\"a_fazer\"]>h3{color:#5799DF!important;border-bottom-color:#5799DF!important}.tasks-column[data-task-status=\"a_fazer\"] .rt-task-card[data-priority]{background:#E5EFFB!important;border-color:#5799DF!important;border-left:4px solid #5799DF!important;color:#174A75!important}.tasks-column[data-task-status=\"a_fazer\"] .rt-task-card[data-priority]>.rt-task-title,.tasks-column[data-task-status=\"a_fazer\"] .rt-task-card[data-priority]>.rt-card{background:#E5EFFB!important;color:#174A75!important}.tasks-column[data-task-status=\"a_fazer\"] .rt-task-card[data-priority]>.rt-task-title{border-bottom-color:#5799DF!important}.tasks-column[data-task-status=\"andamento\"]>h3{color:#E9AC40!important;border-bottom-color:#E9AC40!important}.tasks-column[data-task-status=\"andamento\"] .rt-task-card[data-priority]{background:#FFF1D5!important;border-color:#E9AC40!important;border-left:4px solid #E9AC40!important;color:#855509!important}.tasks-column[data-task-status=\"andamento\"] .rt-task-card[data-priority]>.rt-task-title,.tasks-column[data-task-status=\"andamento\"] .rt-task-card[data-priority]>.rt-card{background:#FFF1D5!important;color:#855509!important}.tasks-column[data-task-status=\"andamento\"] .rt-task-card[data-priority]>.rt-task-title{border-bottom-color:#E9AC40!important}.tasks-column[data-task-status=\"revisao\"]>h3{color:#A78BFA!important;border-bottom-color:#A78BFA!important}.tasks-column[data-task-status=\"revisao\"] .rt-task-card[data-priority]{background:#F0E9FF!important;border-color:#A78BFA!important;border-left:4px solid #A78BFA!important;color:#62409C!important}.tasks-column[data-task-status=\"revisao\"] .rt-task-card[data-priority]>.rt-task-title,.tasks-column[data-task-status=\"revisao\"] .rt-task-card[data-priority]>.rt-card{background:#F0E9FF!important;color:#62409C!important}.tasks-column[data-task-status=\"revisao\"] .rt-task-card[data-priority]>.rt-task-title{border-bottom-color:#A78BFA!important}.tasks-column[data-task-status=\"concluida\"]>h3{color:#42B883!important;border-bottom-color:#42B883!important}.tasks-column[data-task-status=\"concluida\"] .rt-task-card[data-priority]{background:#E0F5E9!important;border-color:#42B883!important;border-left:4px solid #42B883!important;color:#176341!important}.tasks-column[data-task-status=\"concluida\"] .rt-task-card[data-priority]>.rt-task-title,.tasks-column[data-task-status=\"concluida\"] .rt-task-card[data-priority]>.rt-card{background:#E0F5E9!important;color:#176341!important}.tasks-column[data-task-status=\"concluida\"] .rt-task-card[data-priority]>.rt-task-title{border-bottom-color:#42B883!important}.tasks-board .rt-task-card[data-priority=\"urgente\"] .rt-task-priority-label{background:#fee2e2!important;color:#991b1b!important;border-color:#ef4444!important}.tasks-board .rt-task-card[data-priority=\"alta\"] .rt-task-priority-label{background:#fff0ce!important;color:#854d0e!important;border-color:#e9ac40!important}.tasks-board .rt-task-card[data-priority=\"normal\"] .rt-task-priority-label{background:#e5effb!important;color:#174a75!important;border-color:#5799df!important}.tasks-board .rt-task-card[data-priority=\"baixa\"] .rt-task-priority-label{background:#edf2f7!important;color:#475569!important;border-color:#94a3b8!important}";document.head.appendChild(rtStatusColorStyle);

const rtCompactLayoutStyle=document.createElement("style");rtCompactLayoutStyle.textContent=".tasks-shell .rt-project-focus{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(150px,230px) auto!important;align-items:center!important;gap:14px!important;padding:10px 14px!important;margin:8px 0!important}.tasks-shell .rt-project-focus h3{margin:2px 0!important;font-size:17px!important;line-height:1.25!important}.tasks-shell .rt-project-focus .rt-project-dates{margin:2px 0!important;gap:8px!important}.tasks-shell .rt-project-focus .rt-project-description-toggle{margin:3px 0 0!important}.tasks-shell .rt-focus-progress{padding:8px 10px!important;min-width:0!important}.tasks-shell .rt-focus-actions{display:flex!important;flex-direction:row!important;flex-wrap:wrap!important;align-items:center!important;justify-content:center!important;gap:6px!important;max-width:none!important}.tasks-shell .rt-focus-actions button{height:30px!important;margin:0!important;padding:0 9px!important;white-space:nowrap!important;font-size:11px!important}.tasks-shell .tasks-heading{margin-bottom:8px!important}.tasks-shell .rt-filterbar{gap:8px!important;margin:6px 0!important}.tasks-shell .rt-filterbar input,.tasks-shell .rt-filterbar select{min-height:30px!important;height:30px!important}.tasks-shell .tasks-stats{margin:6px 0!important;gap:5px!important}.tasks-shell .tasks-board{gap:8px!important;align-items:start!important}.tasks-shell .tasks-column{padding:8px!important;min-width:0!important}.tasks-shell .tasks-column>h3{margin:0 0 6px!important;padding:3px 0 7px!important}.tasks-shell .rt-task-card{margin:0 0 6px!important;overflow:hidden;border-radius:7px!important}.tasks-shell .rt-task-card>.rt-task-title{display:grid!important;grid-template-columns:10px minmax(0,1fr)!important;align-items:start!important;column-gap:5px!important;row-gap:3px!important;padding:6px 8px!important;list-style:none!important;min-height:0!important;line-height:1.3!important}.tasks-shell .rt-task-title::-webkit-details-marker{display:none!important}.tasks-shell .rt-task-title::marker{content:\"\"}.tasks-shell .rt-task-title::before{content:\"▸\";grid-column:1;grid-row:2;font-size:11px}.tasks-shell .rt-task-card[open]>.rt-task-title::before{content:\"▾\"}.tasks-shell .rt-task-title .rt-task-priority-label{grid-column:2;grid-row:1;justify-self:start;margin:0!important;padding:1px 5px!important;font-size:10px!important;line-height:1.25!important}.tasks-shell .rt-task-name{grid-column:2;grid-row:2;overflow-wrap:anywhere;font-size:12px!important;padding-right:0!important}.tasks-shell .rt-title-actions{top:5px!important;transform:none!important;background:inherit;border-radius:4px}.tasks-shell .rt-task-title:has(.rt-title-actions):hover .rt-task-name,.tasks-shell .rt-task-title:focus-within .rt-task-name{padding-right:0!important}@media(max-width:1100px){.tasks-shell .rt-project-focus{grid-template-columns:minmax(0,1fr) minmax(140px,200px)!important}.tasks-shell .rt-focus-actions{grid-column:1/-1;justify-content:flex-start!important}}@media(max-width:600px){.tasks-shell .rt-project-focus{grid-template-columns:1fr!important}.tasks-shell .rt-focus-actions{grid-column:auto}.tasks-shell .rt-task-title .rt-task-priority-label{max-width:calc(100% - 50px)}}";document.head.appendChild(rtCompactLayoutStyle);

const rtProjectOverviewStyle=document.createElement("style");rtProjectOverviewStyle.textContent=`
.rt-progress-grid{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr))!important;gap:12px!important}
.rt-progress-card.rt-project-atrasado{--rt-accent:#ff8189;--rt-tint:#412633}
.rt-progress-card.rt-project-andamento{--rt-accent:#ffd071;--rt-tint:#403622}
.rt-progress-card.rt-project-nao-iniciado{--rt-accent:#83c9ff;--rt-tint:#203d55}
.rt-progress-card.rt-project-concluido{--rt-accent:#72e0ac;--rt-tint:#193e39}
.rt-progress-card{min-width:0!important;border-top:3px solid var(--rt-accent,#83c9ff)!important;border-left:1px solid var(--rt-accent,#83c9ff)!important;background:linear-gradient(155deg,var(--rt-tint,#203d55),#132d43 80%)!important;padding:14px!important;box-sizing:border-box}
.rt-progress-card .rt-progress-top{gap:8px;align-items:flex-start}
.rt-progress-card .rt-progress-top strong{overflow-wrap:anywhere;min-width:0}
.rt-progress-card .rt-progress-top>span{color:var(--rt-accent)!important;flex-shrink:0}
.rt-progress-card .rt-project-status{display:inline-flex!important;align-items:center;gap:6px;padding:5px 9px!important;border-radius:6px;background:var(--rt-tint)!important;color:var(--rt-accent)!important;border:1px solid var(--rt-accent)!important;font-weight:700!important;width:fit-content}
.rt-progress-card .rt-progress-track>div{background:var(--rt-accent)!important}
.rt-progress-card .rt-project-dates{flex-wrap:wrap;gap:5px}
`;document.head.appendChild(rtProjectOverviewStyle);

function rtPersonRow(p){
 const initials=String(p.nome).trim().split(/\s+/).slice(0,2).map(n=>n[0]).join("").toUpperCase();
 let photo="";try{const url=new URL(p.foto_url||"",location.origin);if(p.foto_url&&url.origin===location.origin&&/^https?:$/.test(url.protocol))photo='<img class="rt-person-photo" alt="" loading="lazy" src="'+esc(url.href)+'">';}catch{}
 return '<label class="rt-person-row"><input type="radio" name="rt-person-choice" class="rt-person-select" value="'+Number(p.id)+'"'+(String(rtPicker?.personId)===String(p.id)?" checked":"")+'><span class="rt-person-avatar"><span>'+esc(initials)+'</span>'+photo+'</span><span class="rt-person-info"><strong>'+esc(p.nome)+'</strong><small>'+esc([p.cargo,p.departamento].filter(Boolean).join(" · "))+'</small></span></label>';
}
document.addEventListener("error",e=>{if(e.target.classList?.contains("rt-person-photo"))e.target.remove();},true);
document.addEventListener("input",e=>{if(!e.target.classList.contains("rt-person-search"))return;const normalize=v=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();const query=normalize(e.target.value);e.target.closest(".rt-person-picker").querySelectorAll(".rt-person-row").forEach(row=>row.hidden=!normalize(row.textContent).includes(query));});
const rtPersonStyle=document.createElement("style");rtPersonStyle.textContent=`
.rt-person-list{display:grid;gap:5px;max-height:260px;overflow:auto;margin:8px 0}
.rt-person-row{display:flex!important;align-items:center;gap:9px;padding:8px;border:1px solid #a0b6ca;border-radius:8px;cursor:pointer;background:#f4f8fc;color:#17364f}
.rt-person-row[hidden]{display:none!important}
.rt-person-row:has(input:checked){border-color:#2563a0;background:#dcecff;box-shadow:inset 0 0 0 1px #2563a0}
.rt-person-row input{width:15px!important;min-width:15px!important;margin:0!important}
.rt-person-avatar{position:relative;display:grid;place-items:center;width:36px;height:36px;flex:0 0 36px;border-radius:50%;overflow:hidden;background:#d5e5f4;color:#245b91;font-weight:700}
.rt-person-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.rt-person-info{min-width:0;display:grid;gap:2px}
.rt-person-info strong,.rt-person-info small{overflow-wrap:anywhere;color:#17364f!important}
.rt-person-info small{font-size:11px}
`;document.head.appendChild(rtPersonStyle);

const rtEmployeeCleanStyle=document.createElement("style");rtEmployeeCleanStyle.textContent="#details button.back[hidden]{display:none!important}.tasks-shell .tasks-note{display:none}.tasks-shell .rt-card-heading{display:none}.tasks-shell .rt-task-title{display:flex;flex-direction:column;align-items:flex-start;gap:3px}";document.head.appendChild(rtEmployeeCleanStyle);

const rtCleanBoardHeaderStyle=document.createElement('style');rtCleanBoardHeaderStyle.textContent=".tasks-shell .tasks-heading{padding:4px 0 8px!important;margin:0 0 8px!important}.tasks-shell .tasks-heading h2{font-size:22px!important;margin:0!important;line-height:1.3}.tasks-shell .tasks-toolbar{display:flex!important;flex-wrap:wrap!important;align-items:flex-end!important;gap:8px!important;padding:10px 0!important}.tasks-shell .tasks-toolbar button,.tasks-shell .tasks-toolbar select{height:32px!important;min-height:32px!important;margin:0!important;border-radius:6px!important}.tasks-shell .tasks-toolbar label{margin:0!important}.tasks-shell .tasks-toolbar button{background:#17364f!important;border:1px solid #34536c!important}.tasks-shell .tasks-toolbar button[aria-pressed=true],.tasks-shell #rt-new-task{background:#286a9c!important}.tasks-shell .tasks-column>h3{display:flex!important;align-items:center!important;justify-content:space-between!important;margin:-8px -8px 8px!important;padding:10px 12px!important;border-radius:9px 9px 0 0!important;color:#fff!important;border-bottom:0!important;min-height:36px;box-sizing:border-box}.tasks-shell .tasks-column[data-task-status=\"a_fazer\"]>h3{background:#245b91!important;color:#fff!important}.tasks-shell .tasks-column[data-task-status=\"andamento\"]>h3{background:#956019!important;color:#fff!important}.tasks-shell .tasks-column[data-task-status=\"revisao\"]>h3{background:#7652b0!important;color:#fff!important}.tasks-shell .tasks-column[data-task-status=\"concluida\"]>h3{background:#21805b!important;color:#fff!important}.tasks-shell .tasks-column>h3 small{background:rgba(255,255,255,.16)!important;color:#fff!important;border-color:rgba(255,255,255,.22)!important}.tasks-shell .tasks-column{overflow:hidden!important}";document.head.appendChild(rtCleanBoardHeaderStyle);rtCleanBoardHeaderStyle.textContent+=".rt-board-context{display:flex;align-items:center;gap:10px;margin:10px 0 8px;padding:7px 10px;border-left:3px solid #5799df;background:#10283e;border-radius:5px}.rt-board-context small,.rt-board-context strong{display:block}.rt-board-context small{font-size:10px;color:#a8c3db}.rt-board-context strong{font-size:14px;color:#e7f0fa;overflow-wrap:anywhere}.rt-board-folder{font-size:22px;color:#8eb9e6}";

const rtEmployeeTitleFix=document.createElement("style");rtEmployeeTitleFix.textContent=".tasks-shell .rt-task-title{display:grid!important;grid-template-columns:minmax(0,1fr)!important;align-items:start!important;justify-items:start!important;gap:3px!important;padding:7px 12px!important;min-width:0!important}.tasks-shell .rt-task-name{display:block!important;width:100%!important;min-width:0!important;white-space:normal!important;word-break:normal!important;overflow-wrap:anywhere!important;writing-mode:horizontal-tb!important}.tasks-shell .rt-task-priority-label{width:auto!important;max-width:100%!important}";document.head.appendChild(rtEmployeeTitleFix);

function rtVisualStatusIcon(key){return ({"a_fazer":"<svg class=\"rt-visual-icon\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"5\" y=\"4\" width=\"14\" height=\"17\" rx=\"2\"/><path d=\"M9 9h6M9 13h6M9 17h4\"/></svg>","andamento":"<svg class=\"rt-visual-icon\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","revisao":"<svg class=\"rt-visual-icon\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"m8 12 3 3 5-6\"/></svg>","concluida":"<svg class=\"rt-visual-icon\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/></svg>"})[key]||"";}
const rtVisualIconStyle=document.createElement("style");rtVisualIconStyle.textContent=".rt-visual-icon{width:18px;height:18px;flex:0 0 18px;vertical-align:middle}.rt-icon-column-title,.rt-icon-project-title{display:flex!important;align-items:center;gap:7px;min-width:0}.rt-icon-project-title>span{min-width:0;overflow-wrap:anywhere}.rt-idea-icon{color:#ffc46d;width:24px;height:24px;flex-basis:24px;padding:3px;background:#ffffff0d;border-radius:6px;box-sizing:content-box}";document.head.appendChild(rtVisualIconStyle);

async function rtUploadLarge(input){const files=Array.from(input.files||[]),id=input.dataset.id;input.value="";const progress=document.createElement("div");progress.setAttribute("role","status");Object.assign(progress.style,{position:"fixed",bottom:"20px",right:"20px",zIndex:"99999",background:"#173854",color:"white",padding:"14px",borderRadius:"8px",maxWidth:"320px"});document.body.append(progress);const base="/colaborador/api/task-attachments/"+encodeURIComponent(id);async function send(url,body,json=false){const r=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1",...(json?{"Content-Type":"application/json"}:{})},body});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.erro||"HTTP "+r.status);return data;}try{for(const file of files){try{if(!file.size||file.size>1073741824)throw Error("Limite de 1 GB por arquivo");progress.textContent=file.name+" · 0%";const {token}=await send(base+"/start",JSON.stringify({name:file.name,size:file.size,mime:file.type}),true);let offset=0;while(offset<file.size){const form=new FormData();form.append("offset",String(offset));form.append("arquivo",file.slice(offset,offset+4194304),file.name);const result=await send(base+"/chunk/"+encodeURIComponent(token),form);if(!Number.isSafeInteger(result.nextOffset)||result.nextOffset<=offset||result.nextOffset>file.size)throw Error("Progresso inválido");offset=result.nextOffset;progress.textContent=file.name+" · "+Math.floor(offset/file.size*100)+"%";if(offset===file.size&&!result.complete)throw Error("Envio não confirmado");}}catch(e){alert("Falha ao anexar "+file.name+": "+e.message);}}await rtLoadAttachments();}finally{progress.remove();}}

document.addEventListener("click",function(e){
 const b=e.target.closest(".rt-preview");if(!b)return;
 const a=rtAttachments[Number(b.dataset.id)]?.[Number(b.dataset.index)];if(!a)return;
 const base="/colaborador/api/task-attachments/"+encodeURIComponent(b.dataset.id)+"/"+encodeURIComponent(a.id);
 const d=document.createElement("dialog");d.className="rt-preview-overlay";d.setAttribute("aria-label","Visualizar documento");Object.assign(d.style,{width:"min(75vw,1100px)",height:"75vh",maxWidth:"96vw",maxHeight:"94vh",padding:"12px",background:"#10283e",color:"white",border:"1px solid #426786",borderRadius:"12px"});
 const header=document.createElement("div");Object.assign(header.style,{display:"flex",alignItems:"center",gap:"10px",marginBottom:"10px"});
 const title=document.createElement("strong");title.textContent=a.name;Object.assign(title.style,{flex:"1",overflowWrap:"anywhere"});
 const download=document.createElement("a");download.href=base+"/download";download.textContent="Baixar";download.style.color="#9bd4ff";
 const max=document.createElement("button");max.textContent="Maximizar";max.onclick=()=>{const full=max.textContent==="Maximizar";d.style.width=full?"96vw":"min(75vw,1100px)";d.style.height=full?"94vh":"75vh";max.textContent=full?"Restaurar":"Maximizar";};
 const close=document.createElement("button");close.textContent="Fechar";close.onclick=()=>d.close();header.append(title,download,max,close);d.append(header);
 const body=document.createElement("div");Object.assign(body.style,{height:"calc(100% - 52px)",overflow:"auto",background:"#edf3f8",color:"#18344f",borderRadius:"6px"});
 if(/\.(png|jpe?g|webp)$/i.test(a.name)){const img=document.createElement("img");img.alt=a.name;img.src=base+"/preview";Object.assign(img.style,{width:"100%",height:"100%",objectFit:"contain"});img.onerror=()=>{body.textContent="Não foi possível visualizar. Utilize Baixar.";};body.append(img);}
 else if(/\.(pdf|txt|csv)$/i.test(a.name)){const frame=document.createElement("iframe");frame.title=a.name;frame.src=base+"/preview";Object.assign(frame.style,{width:"100%",height:"100%",border:"0"});body.append(frame);}
 else{body.textContent="Pré-visualização indisponível para este formato. Utilize Baixar.";}
 d.append(body);d.addEventListener("close",()=>d.remove(),{once:true});document.body.append(d);d.showModal();
});


function rtAttachVoice(field){
 if(!field)return;
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 const row=document.createElement("div");row.style.cssText="display:flex;align-items:center;gap:8px;margin-top:7px";
 const btn=document.createElement("button");btn.type="button";btn.textContent="🎙 Ditado por voz";btn.style.cssText="background:#1676b8;color:white;border:1px solid #398bc0;border-radius:7px;padding:7px 12px;cursor:pointer";btn.setAttribute("aria-pressed","false");
 const info=document.createElement("small");info.setAttribute("role","status");info.textContent=Speech?"Clique para falar":"Navegador sem suporte ao ditado";row.append(btn,info);field.insertAdjacentElement("afterend",row);
 if(!Speech){btn.disabled=true;return;}
 let recognition=null,observer=null,base="",last="";
 function reset(){observer?.disconnect();observer=null;recognition=null;btn.textContent="🎙 Ditado por voz";btn.style.background="#1676b8";btn.setAttribute("aria-pressed","false");}
 btn.addEventListener("click",()=>{
  if(recognition){recognition.stop();return;}
  const r=new Speech();recognition=r;r.lang="pt-BR";r.continuous=true;r.interimResults=true;base=field.value;last=base;
  r.onstart=()=>{btn.textContent="⏹ Parar ditado";btn.style.background="#b91c1c";btn.setAttribute("aria-pressed","true");info.textContent="Ouvindo…";};
  r.onresult=e=>{if(!field.isConnected){r.abort();return;}if(field.value!==last){r.stop();return;}let spoken="";for(let i=0;i<e.results.length;i++)spoken+=e.results[i][0].transcript+" ";const value=[base.trimEnd(),spoken.trim()].filter(Boolean).join(" ");last=field.maxLength>0?value.slice(0,field.maxLength):value;field.value=last;field.dispatchEvent(new Event("input",{bubbles:true}));if(field.maxLength>0&&value.length>=field.maxLength){info.textContent="Limite de caracteres atingido.";r.stop();}};
  r.onerror=e=>{info.textContent=e.error==="not-allowed"?"Autorize o microfone no navegador.":"Ditado indisponível: "+e.error;reset();};
  r.onend=()=>{if(recognition===r){reset();if(info.textContent==="Ouvindo…")info.textContent="Ditado finalizado."; }};
  observer=new MutationObserver(()=>{if(!field.isConnected){r.abort();reset();}});observer.observe(document.body,{childList:true,subtree:true});
  try{r.start();}catch(e){reset();info.textContent="Não foi possível iniciar o microfone.";}
 });
}
