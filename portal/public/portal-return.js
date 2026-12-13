(()=>{"use strict";
if(window.__rpPortalReturnReady)return;window.__rpPortalReturnReady=true;
const profile=document.createElement("script");profile.src="/colaborador/profile-photo.js?v=perfil-compacto";profile.defer=true;document.head.append(profile);
async function resolve(){
 try{const r=await fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"});if(!r.ok)return;const u=await r.json();const target=u.perfil==="admin"?"/colaborador/painel/oficial/":"/colaborador/oficial/";
 document.querySelectorAll('a[href="/colaborador/oficial/"],a[href="/colaborador/painel.html"],a[href="/colaborador/painel.html#"],a[href="painel.html"],a[href="./painel.html"],a[href="/colaborador/oficial"]').forEach(a=>{const t=(a.textContent||"").toLowerCase();if(/portal|voltar|início/.test(t))a.href=target;});
 document.querySelectorAll("[data-portal-return]").forEach(a=>a.href=target);
 }catch(e){console.warn("Não foi possível identificar o destino do portal",e)}
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",resolve,{once:true});else resolve();
// A navegação industrial usa o espaço de trabalho do portal, nunca uma guia isolada.
const industrialSections=new Set(["Ordens","Materiais","Fichas","Previsões","Compras","Produtos","Financeiro","Histórico"]);
function industrialAllowed(tab){
 const btn=document.querySelector('#menu [data-tab="'+tab+'"]');
 return btn&&!btn.closest("[hidden]")&&!btn.matches("[data-matriz]:not([data-liberado]),.rp-order-hidden,.rp-category-denied");
}
window.rpOpenIndustrial=function(section){
 if(!industrialSections.has(section)||typeof window.openTab!=="function")return false;
 const candidates=section==="Materiais"?["ordem-producao","estoque-local","almoxarifado"]:section==="Financeiro"?["ordem-producao","contas-pagar","contas-receber","emissao-notas"]:["ordem-producao","qualidade","pcp"];
 const tab=candidates.find(industrialAllowed);
 if(!tab)return false;
 window.openTab(tab);
 const items=document.getElementById("items");
 if(!items)return false;
 let frame=items.querySelector('iframe[data-industrial="ordem-producao"]');
 if(!frame){
  frame=document.createElement("iframe");
  frame.id="ppFrame";frame.dataset.industrial="ordem-producao";frame.title="Ordem de Produção";
  items.classList.remove("contacts-list","ge-area");items.replaceChildren(frame);
 }
 frame.src="/colaborador/industrial/index.html#"+encodeURIComponent(section);
 return true;
};
window.rpOpenFiscal=function(os,doc){
 if(!industrialAllowed("emissao-notas")||typeof window.openTab!=="function")return false;
 const ids=[os,doc].map(String);if(!ids.every(v=>/^[1-9]\d{0,15}$/.test(v)))return false;
 window.openTab("emissao-notas");
 const items=document.getElementById("items");if(!items)return false;
 const frame=document.createElement("iframe");frame.id="ppFrame";frame.title="Emissão de Notas Fiscais";frame.dataset.fiscal="central";
 frame.src="/colaborador/emissao-notas.html?os="+ids[0]+"&documento="+ids[1];
 items.classList.remove("contacts-list","ge-area");items.replaceChildren(frame);return true;
};
const entryParams=new URLSearchParams(location.search);
if(entryParams.get("abrir")==="industrial"&&industrialSections.has(entryParams.get("secao"))){
 let tries=0;
 const go=()=>{if(window.rpOpenIndustrial(entryParams.get("secao"))){const u=new URL(location.href);u.searchParams.delete("abrir");u.searchParams.delete("secao");history.replaceState(null,"",u);return;}if(++tries<30)setTimeout(go,300);};
 setTimeout(go,350);
}
if(new URLSearchParams(location.search).get("abrir")==="atendimento"){
 let tries=0;const go=()=>{const b=document.querySelector('nav [data-tab="atendimento"]');if(b){b.click();return;}if(++tries<20)setTimeout(go,300)};setTimeout(go,350);
}
})();