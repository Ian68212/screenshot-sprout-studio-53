"use strict";
(()=>{
const $=id=>document.getElementById(id),base="/colaborador/api/contratos-assinaturas";
const labels={empresa_assinou:"Assinado pela empresa",aguardando_colaborador:"Aguardando colaborador",concluido:"Assinado por ambos"};
let context,rows=[],localUrl=null,remoteUrl=null,localFile=null,localHash=null,previewHash=null,previewItem=null,sendItem=null,previewSequence=0;
const busy=new Set();
function setStatus(id,msg,ok=false){const e=$(id);e.textContent=msg;e.classList.toggle("ok",ok);}
function el(tag,text,parent,cls){const e=document.createElement(tag);e.textContent=text||"";if(cls)e.className=cls;parent?.append(e);return e;}
function button(parent,text,fn,cls){const b=el("button",text,parent,cls);b.type="button";b.onclick=fn;return b;}
async function api(path="",options={}){
 const headers=new Headers(options.headers||{});if(options.method&&options.method!=="GET")headers.set("X-Portal","1");
 const r=await fetch(base+path,{credentials:"same-origin",cache:"no-store",...options,headers});
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.erro||"Não foi possível concluir (HTTP "+r.status+").");}
 return r.json();
}
const post=(path,data)=>api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),x=>x.toString(16).padStart(2,"0")).join("");
const dt=iso=>iso?new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(iso)):"—";
const fileUrl=(item,kind)=>base+"/"+encodeURIComponent(item.id)+"/pdf/"+kind;
function saveLink(parent,item,kind,text){const a=el("a",text,parent,"button");a.href=fileUrl(item,kind);a.download="";return a;}
function render(){
 const list=$("list");list.replaceChildren();
 for(const [status,metric] of [["empresa_assinou","countCompany"],["aguardando_colaborador","countPending"],["concluido","countDone"]])$(metric).textContent=rows.filter(x=>x.status===status).length;
 const filter=$("filter").value,items=rows.filter(x=>!filter||x.status===filter);
 if(!items.length){el("div",filter?"Nenhum documento neste status.":"Nenhum documento para assinatura.",list,"empty");return;}
 for(const item of items){
  const row=el("article","",list,"entry"),name=el("div","",row);el("h3",item.titulo,name);el("p",item.arquivo_nome,name);
  el("span",labels[item.status],name,"tag "+item.status);
  const rep=el("div","",row);el("p","Rodrinoxpro · "+(item.representante_cargo||"Representante da empresa"),rep);el("strong",item.representante_nome_exibicao||item.representante_nome,rep);el("p",dt(item.empresa_data),rep);
  const emp=el("div","",row);el("p","Colaborador",emp);el("strong",item.colaborador_nome||"Ainda não enviado",emp);el("p",item.colaborador_data?dt(item.colaborador_data):item.enviado_em?"Enviado em "+dt(item.enviado_em):"",emp);
  const actions=el("div","",row,"row-actions");
  if(item.propria_assinatura)button(actions,"✎ Conferir e assinar",()=>openPreview(item,"empresa",true),"primary");
  else button(actions,"Visualizar PDF",()=>openPreview(item,item.status==="concluido"?"final":"empresa"));
  if(item.status==="concluido")saveLink(actions,item,"final","↓ Baixar assinado");
  else if(context.representante)saveLink(actions,item,"empresa","↓ PDF da empresa");
  if(item.pode_enviar)button(actions,"Enviar ao colaborador",()=>openSend(item),"primary");
  if(context.representante)saveLink(actions,item,"original","Original");
 }
}
async function refresh(){
 rows=await api();render();
 try{window.parent.dispatchEvent(new Event("rp-contratos-assinaturas-refresh"));}catch{}
}
function onError(id,e){setStatus(id,e.message||String(e));}
function setBusy(dialog,buttonId,active){
 if(active)busy.add(dialog);else busy.delete(dialog);
 $(buttonId).disabled=active;
 for(const b of $(dialog).querySelectorAll("[data-close]"))b.disabled=active;
}
for(const b of document.querySelectorAll("[data-close]"))b.onclick=()=>{const d=b.closest("dialog");if(!busy.has(d.id))d.close();};
for(const d of document.querySelectorAll("dialog"))d.addEventListener("cancel",e=>{if(busy.has(d.id))e.preventDefault();});
$("refresh").onclick=()=>refresh().catch(e=>onError("status",e));
$("filter").onchange=render;
$("back").onclick=()=>location.href=new URLSearchParams(location.search).get("origem")==="contratos"?"/colaborador/contratos.html?embedded=1":context?.representante?"/colaborador/painel/oficial/":"/colaborador/oficial/";
$("new").onclick=()=>{$("createForm").reset();setStatus("createStatus","");clearLocal();$("createDialog").showModal();};
function clearLocal(){
 if(localUrl)URL.revokeObjectURL(localUrl);localUrl=null;localFile=null;localHash=null;
 $("localPreview").removeAttribute("src");$("localPreview").hidden=true;$("localOpen").hidden=true;
 $("companyConsent").checked=false;$("signCompany").disabled=true;
}
$("createDialog").addEventListener("close",clearLocal);
$("file").onchange=async()=>{
 clearLocal();setStatus("createStatus","");
 const f=$("file").files[0];if(!f)return;
 if(f.size>20*1024*1024||!f.size){setStatus("createStatus","Selecione um PDF de até 20 MB.");return;}
 try{
  const header=new TextDecoder().decode(await f.slice(0,5).arrayBuffer());if(header!=="%PDF-")throw Error("O arquivo não é um PDF válido.");
  const hash=await digest(f);if($("file").files[0]!==f)return;
  localFile=f;localHash=hash;localUrl=URL.createObjectURL(new Blob([f],{type:"application/pdf"}));
  $("localPreview").src=localUrl;$("localPreview").hidden=false;$("localOpen").href=localUrl;$("localOpen").hidden=false;$("signCompany").disabled=!$("companyConsent").checked;
 }catch(e){onError("createStatus",e);}
};
$("companyConsent").onchange=()=>{$("signCompany").disabled=!localHash||!$("companyConsent").checked;};
$("createForm").onsubmit=async e=>{
 e.preventDefault();if(busy.has("createDialog")||!localFile||!localHash||!$("companyConsent").checked)return;
 const fd=new FormData(e.currentTarget);fd.set("arquivo",localFile);fd.set("aceite","true");fd.set("sha256",localHash);
 setBusy("createDialog","signCompany",true);setStatus("createStatus","Gerando carimbo e armazenando os arquivos…");
 try{
  const data=await api("",{method:"POST",body:fd});
  setBusy("createDialog","signCompany",false);$("createDialog").close();
  setStatus("status","A empresa assinou o documento. Envie ao colaborador quando desejar.",true);
  await refresh();const item=rows.find(x=>x.id===data.id);if(item)await openSend(item);
 }catch(e){if($("createDialog").open)onError("createStatus",e);else onError("status",e);}
 finally{setBusy("createDialog","signCompany",false);$("signCompany").disabled=!localHash||!$("companyConsent").checked;}
};
async function openSend(item){
 sendItem=item;$("sendTitle").textContent=item.titulo;$("receiver").replaceChildren();$("sendButton").disabled=true;
 setStatus("sendStatus","Carregando colaboradores…");$("sendDialog").showModal();
 try{
  const users=await api("/colaboradores"),select=$("receiver");const blank=el("option","Selecione o colaborador",select);blank.value="";
  for(const u of users.filter(u=>String(u.id)!==String(item.representante_id))){const o=el("option",u.nome,select);o.value=u.id;}
  setStatus("sendStatus","");$("sendButton").disabled=false;
 }catch(e){onError("sendStatus",e);}
}
$("sendForm").onsubmit=async e=>{
 e.preventDefault();if(!sendItem||!$("receiver").value||busy.has("sendDialog"))return;
 setBusy("sendDialog","sendButton",true);setStatus("sendStatus","Enviando…");
 try{await post("/"+sendItem.id+"/enviar",{colaborador_id:$("receiver").value});setBusy("sendDialog","sendButton",false);$("sendDialog").close();setStatus("status","Documento enviado. O colaborador receberá uma pendência no portal.",true);await refresh();}
 catch(e){if($("sendDialog").open)onError("sendStatus",e);else onError("status",e);}
 finally{setBusy("sendDialog","sendButton",false);}
};
function clearRemote(){
 previewSequence++;
 if(remoteUrl)URL.revokeObjectURL(remoteUrl);remoteUrl=null;previewItem=null;previewHash=null;
 $("remotePreview").removeAttribute("src");$("remotePreview").hidden=true;$("remoteOpen").hidden=true;$("remoteDownload").hidden=true;$("employeeForm").hidden=true;$("employeeConsent").checked=false;$("signEmployee").disabled=true;
}
$("previewDialog").addEventListener("close",clearRemote);
async function openPreview(item,kind,sign=false){
 clearRemote();const sequence=previewSequence;$("previewTitle").textContent=item.titulo;$("previewDialog").showModal();setStatus("previewStatus","Carregando PDF…");
 try{
  const r=await fetch(fileUrl(item,kind),{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Não foi possível consultar o PDF (HTTP "+r.status+").");
  const blob=await r.blob();if(blob.type.split(";")[0]!=="application/pdf")throw Error("O arquivo recebido não é PDF.");
  const hash=await digest(blob),expected=item[kind+"_sha"];
  if(hash!==expected)throw Error("O documento não corresponde ao registro. Atualize a lista e tente novamente.");
  if(!$("previewDialog").open||sequence!==previewSequence)return;
  previewItem=item;previewHash=hash;remoteUrl=URL.createObjectURL(blob);$("remotePreview").src=remoteUrl;$("remotePreview").hidden=false;
  $("remoteOpen").href=remoteUrl;$("remoteOpen").hidden=false;$("remoteDownload").href=fileUrl(item,kind);$("remoteDownload").download="";$("remoteDownload").hidden=false;
  setStatus("previewStatus","Caso o PDF não apareça no seu aparelho, use Abrir PDF ou Baixar PDF.");
  if(sign){$("employeeIdentity").textContent="Assinando como: "+context.nome;$("employeeForm").hidden=false;}
 }catch(e){if(sequence===previewSequence)onError("previewStatus",e);}
}
$("employeeConsent").onchange=()=>{$("signEmployee").disabled=!previewHash||!$("employeeConsent").checked;};
$("employeeForm").onsubmit=async e=>{
 e.preventDefault();if(!previewItem||!previewHash||!$("employeeConsent").checked||busy.has("previewDialog"))return;
 setBusy("previewDialog","signEmployee",true);setStatus("previewStatus","Registrando sua assinatura e gerando o PDF final…");
 try{
  await post("/"+previewItem.id+"/assinar",{aceite:true,sha256:previewHash});
  setBusy("previewDialog","signEmployee",false);$("previewDialog").close();setStatus("status","Documento assinado pelas duas partes. O PDF final está disponível para baixar.",true);await refresh();
 }catch(e){if($("previewDialog").open)onError("previewStatus",e);else onError("status",e);}
 finally{setBusy("previewDialog","signEmployee",false);$("signEmployee").disabled=!previewHash||!$("employeeConsent").checked;}
};
(async()=>{
 try{
  context=await api("/contexto");$("identity").textContent=context.representante?"Rodrinoxpro · "+(context.nome_assinatura||context.nome)+" · "+(context.cargo_assinatura||"Representante da empresa"):"Meus documentos · "+context.nome;
  $("companyRep").textContent=context.nome_assinatura||context.nome;$("companyRole").textContent=context.cargo_assinatura||"Representante da empresa";$("new").hidden=!context.representante;
  $("listTitle").textContent=context.representante?"Controle de assinaturas":"Meus contratos e documentos";
  const fromContracts=new URLSearchParams(location.search).get("origem")==="contratos";$("back").hidden=!fromContracts&&window.parent!==window;$("back").textContent=fromContracts?"← Contratos":"← Voltar ao portal";
  if(!context.representante)$("filter").querySelector('[value="empresa_assinou"]').remove();
  await refresh();
 }catch(e){$("identity").textContent="Não foi possível carregar as assinaturas.";onError("status",e);}
})();
})();
