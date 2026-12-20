"use strict";
const $=id=>document.getElementById(id);
function text(tag,value,cls){const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;}
let loading=false, dados=null, grupoAtivo="";
const definicoes={
 fotos:["OS com fotos pendentes","Evidências de recebimento incompletas"],
 destino:["Aguardando destino","Identificação do destino ainda pendente"],
 pedido:["Aguardando nº do pedido","Destino identificado, pedido pendente"],
 faturamento:["Aguardando faturamento","Faturamento ainda não concluído"],
 coleta:["Aguardando coleta","Máquinas disponíveis para o motorista"]
};
function abrirGrupo(chave){
 grupoAtivo=grupoAtivo===chave?"":chave;
 const grupo=dados?.grupos?.[grupoAtivo];
 $("list").hidden=!grupo;
 document.querySelectorAll(".card").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.kind===grupoAtivo)));
 if(!grupo)return;
 $("listTitle").textContent=definicoes[grupoAtivo][0];
 const rows=(grupo.ordens||[]).map(o=>{
   const a=text("a","","row");
   a.href="ordens.html?os="+encodeURIComponent(o.id)+"&aba="+(grupoAtivo==="coleta"?"coleta":"recebimento");
   const desc=text("div","");
   const detalhes=[o.equipamento,o.sigla,o.fase].filter(Boolean).join(" · ");
   const pend=(o.pendenciasOperacionais||[]).filter(x=>grupoAtivo!=="fotos"||x!=="Fotos pendentes");
   const faltantes=Array.isArray(o.pendentes)?o.pendentes.filter(Boolean):[];
   const quantidadeFotos=Math.max(faltantes.length,Number(o.fotosPendentes)||0);
   const textoFotos=quantidadeFotos
     ? "Faltam "+quantidadeFotos+" "+(quantidadeFotos===1?"foto":"fotos")+" para regularizar"+(faltantes.length?" · "+faltantes.join(", "):"")
     : "Fotos pendentes";
   const textoPendencia=grupoAtivo==="fotos"?textoFotos:(pend.join(" · ")||definicoes[grupoAtivo][1]);
   desc.append(text("b","OS RX-"+String(o.id).padStart(6,"0")),text("span",detalhes),text("span",textoPendencia,"missing"));
   a.append(desc,text("i","Abrir OS ›"));
   return a;
 });
 $("rows").replaceChildren(...(rows.length?rows:[text("p","Nenhuma OS nesta situação.")]));
}
function renderCards(){
 const cards=[];
 for(const [chave,[titulo,subtitulo]] of Object.entries(definicoes)){
   const g=dados?.grupos?.[chave]||{total:0,detalhe:subtitulo};
   const b=text("button","","card");b.type="button";b.dataset.kind=chave;b.setAttribute("aria-pressed",String(chave===grupoAtivo));
   b.append(text("h2",titulo),text("strong",String(g.total||0)),text("small",g.detalhe||subtitulo),text("span","Visualizar ordens"));
   b.onclick=()=>abrirGrupo(chave);cards.push(b);
 }
 $("cards").replaceChildren(...cards);
}
async function atualizar(){
 if(loading)return;loading=true;$("refresh").disabled=true;$("status").textContent="Atualizando…";
 try{
   const resp=await fetch("../api/oficina/monitoramento-os",{credentials:"same-origin",cache:"no-store"});
   if(!resp.ok)throw Error(resp.status===403?"Acesso não autorizado.":"Não foi possível consultar as OS.");
   dados=await resp.json();renderCards();
   if(grupoAtivo)abrirGrupo(grupoAtivo),abrirGrupo(grupoAtivo);
   $("status").textContent="Atualizado agora.";
 }catch(e){dados=null;renderCards();$("rows").replaceChildren();$("list").hidden=true;$("status").textContent=e.message;}
 finally{loading=false;$("refresh").disabled=false;}
}
$("refresh").onclick=atualizar;window.addEventListener("focus",atualizar);document.addEventListener("visibilitychange",()=>{if(!document.hidden)atualizar()});setInterval(()=>{if(!document.hidden)atualizar()},30000);atualizar();
