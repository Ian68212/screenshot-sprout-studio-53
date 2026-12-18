"use strict";
const $=id=>document.getElementById(id);
function text(tag,value,cls){const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;}
$("toggle").onclick=()=>{const aberto=$("list").hidden;$("list").hidden=!aberto;$("toggle").setAttribute("aria-expanded",String(aberto));};
let loading=false;
async function atualizar(){
 if(loading)return;loading=true;$("refresh").disabled=true;$("status").textContent="Atualizando…";
 try{
   const resp=await fetch("../api/oficina/monitoramento-os",{credentials:"same-origin",cache:"no-store"});
   if(!resp.ok)throw Error(resp.status===403?"Acesso não autorizado.":"Não foi possível consultar as OS.");
   const d=await resp.json();
   $("total").textContent=d.total;$("photos").textContent=d.fotosPendentes+" fotos aguardando atualização";
   const rows=d.ordens.map(o=>{const a=text("a","","row");a.href="ordens.html?os="+encodeURIComponent(o.id)+"&aba=recebimento&fotos=1";const desc=text("div","");desc.append(text("b","OS RX-"+String(o.id).padStart(6,"0")),text("span",[o.equipamento,o.sigla,o.fase].filter(Boolean).join(" · ")),text("span",o.pendentes.join(" · "),"missing"));a.append(desc,text("i",o.pendentes.length+" pendente(s) ›"));return a;});
   $("rows").replaceChildren(...(rows.length?rows:[text("p","Nenhuma OS com fotos pendentes.")]));
   $("status").textContent="Atualizado agora.";
 }catch(e){$("total").textContent="—";$("photos").textContent="Consulta indisponível";$("rows").replaceChildren();$("status").textContent=e.message;}
 finally{loading=false;$("refresh").disabled=false;}
}
$("refresh").onclick=atualizar;window.addEventListener("focus",atualizar);document.addEventListener("visibilitychange",()=>{if(!document.hidden)atualizar()});setInterval(()=>{if(!document.hidden)atualizar()},30000);atualizar();
