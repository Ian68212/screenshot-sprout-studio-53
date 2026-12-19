"use strict";
const $=id=>document.getElementById(id),base="/colaborador/api/marketing-tv";
let data={eventos:[],conteudos:[],tvs:[]},selected=new Set(),busy=false;
const node=(t,s)=>{const e=document.createElement(t);e.textContent=s;return e;};
const message=s=>$("status").textContent=s;
async function req(path="",body){const form=body instanceof FormData,r=await fetch(base+path,{cache:"no-store",credentials:"same-origin",headers:{"X-Portal":"1",...(body&&!form?{"Content-Type":"application/json"}:{})},...(body?{method:"POST",body:form?body:JSON.stringify(body)}:{})});if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Operação não autorizada ou indisponível.");return r;}
function options(el,arr){const old=el.value;el.replaceChildren(new Option("Selecione",""),...arr.map(x=>new Option(x.nome,x.id)));if(arr.some(x=>x.id===old))el.value=old;}
function render(){const events=new Map(data.eventos.map(e=>[e.id,e.nome]));options($("events"),data.eventos);options($("content"),data.conteudos);
 $("metrics").replaceChildren(...[["TVs online",data.tvs.filter(t=>Number(t.online)).length],["Apresentações",data.conteudos.length],["Em transmissão",data.tvs.filter(t=>t.estado==="play"&&Number(t.online)&&["reproduzindo","html_carregado"].includes(t.reproducao)).length],["Eventos",data.eventos.length]].map(([n,v])=>{const a=node("article","");a.append(node("strong",v),node("span",n));return a;}));
 $("library").replaceChildren(...data.eventos.map(e=>{const box=node("div","");box.append(node("h3",e.nome));for(const c of data.conteudos.filter(x=>x.evento===e.id)){const a=node("div","");a.className="entry";const info=node("div",c.nome+" · "+(c.tipo||"html").toUpperCase());const b=node("button","Selecionar");b.onclick=()=>{$("content").value=c.id;message("Apresentação selecionada.");};a.append(info,b);box.append(a);}return box;}));
 $("devices").replaceChildren(...data.tvs.map(t=>{const a=node("div","");a.className="entry";const check=document.createElement("input");check.type="checkbox";check.checked=selected.has(t.id);check.setAttribute("aria-label","Selecionar "+t.nome);check.onchange=()=>check.checked?selected.add(t.id):selected.delete(t.id);const info=node("div",t.nome);const status=node("small",(Number(t.online)?"Online":"Desconectada")+" · "+(t.estado==="play"?data.conteudos.find(c=>c.id===t.conteudo)?.nome||"Transmitindo":"Tela de espera"));status.className=Number(t.online)?"online":"offline";info.append(status);if(Number(t.online)&&t.estado==="play"){const labels={reproduzindo:"Vídeo reproduzindo",html_carregado:"HTML carregado",carregando:"Carregando conteúdo",buffering:"Carregando vídeo",pausado:"Aguardando OK na TV",concluido:"Vídeo concluído",erro:"Falha na reprodução"};const playback=node("small",(labels[t.reproducao]||"Aguardando confirmação da TV")+(t.reproducao_detalhe?" · "+t.reproducao_detalhe:""));playback.className=["reproduzindo","html_carregado"].includes(t.reproducao)?"online":"offline";info.append(playback);}if(t.atualizacao){const ack=t.atualizacao===t.atualizacao_confirmada;const note=node("small",ack?"Atualização confirmada pela TV":Number(t.online)?"Atualização solicitada · aguardando confirmação":"Atualização pendente · TV desconectada");note.className=ack?"online":"offline";info.append(note);}const update=node("button","↻ Atualizar TV");update.type="button";update.onclick=()=>act("/atualizar",{id:t.id});const config=node("button","Configurar");config.onclick=()=>configure(t);const revoke=node("button","Desvincular");revoke.onclick=()=>{if(confirm("Desvincular "+t.nome+"?"))act("/revogar",{id:t.id});};a.append(check,info,config,update,revoke);return a;}));if(!data.tvs.length)$("devices").append(node("p","Nenhuma TV pareada."));
}
function configure(t){const form=$("tvSettings");form.elements.id.value=t.id;form.elements.modo.value=t.modo||"leve";form.elements.encaixe.value=t.encaixe||"preencher";form.elements.ocultar.checked=Number(t.ocultar??1)===1;form.elements.loop.checked=Number(t.loop??1)===1;$("settingsTitle").textContent="Configurar · "+t.nome;$("settings").showModal();}
$("closeSettings").onclick=()=>$("settings").close();
$("tvSettings").onsubmit=async e=>{e.preventDefault();if(busy)return;const f=e.target.elements;busy=true;try{await req("/configurar",{id:f.id.value,modo:f.modo.value,encaixe:f.encaixe.value,ocultar:f.ocultar.checked,loop:f.loop.checked});$("settings").close();await refresh();message("Configuração enviada. A apresentação será reiniciada.");}catch(err){message(err.message);$("settingsError").textContent=err.message;}finally{busy=false;}};
async function refresh(){data=await(await req()).json();selected=new Set([...selected].filter(i=>data.tvs.some(t=>t.id===i)));render();}
async function act(path,body,form){if(busy)return;busy=true;try{const response=await req(path,body);const result=await response.json();if(form)form.reset();await refresh();message(path==="/atualizar"?"Atualização solicitada para "+result.total+" TV(s). A confirmação aparecerá em cada TV.":"Operação concluída.");}catch(e){message(e.message);}finally{busy=false;}}
for(const [id,path] of [["event","/eventos"],["pair","/parear"]])$(id).onsubmit=e=>{e.preventDefault();act(path,Object.fromEntries(new FormData(e.target)),e.target);};

// XHR exposes actual transmitted bytes for multipart uploads; fetch does not.
// A completed network transfer is not the same as a committed database write.
function uploadRequest(formData,onProgress){
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  xhr.open("POST",base+"/conteudos",true);
  xhr.setRequestHeader("X-Portal","1");
  xhr.responseType="json";
  xhr.upload.onprogress=e=>{
   if(e.lengthComputable&&e.total>0)onProgress(Math.min(100,Math.floor(e.loaded/e.total*100)));
   else onProgress(null);
  };
  xhr.upload.onload=()=>onProgress(100);
  xhr.onload=()=>{
   const result=xhr.response;
   if(xhr.status>=200&&xhr.status<300&&result?.id){resolve(result);return;}
   reject(Error(result?.erro||(xhr.status===413?"Arquivo acima do limite permitido.":xhr.status===401||xhr.status===403?"Sessão expirada ou envio não autorizado.":"O servidor não confirmou o salvamento. Confira a biblioteca antes de reenviar.")));
  };
  const interrupted=()=>reject(Error("Envio interrompido ou sem confirmação do servidor. Confira a conexão e a biblioteca antes de reenviar."));
  xhr.onerror=interrupted;xhr.ontimeout=interrupted;xhr.onabort=interrupted;
  xhr.timeout=15*60*1000;
  xhr.send(formData);
 });
}
const uploadForm=$("upload"),uploadFile=uploadForm.elements.arquivo,uploadButton=$("upload-submit");
function uploadFeedback(state,percent,detail){
 const panel=$("upload-feedback"),bar=$("upload-progress");
 panel.hidden=false;panel.dataset.state=state;
 if(percent===null){bar.removeAttribute("value");$("upload-percent").textContent="Enviando…";}
 else{bar.value=percent;$("upload-percent").textContent=percent+"%";}
 if($("upload-state").textContent!==detail)$("upload-state").textContent=detail;
}
function displaySelectedFile(file){
 if(!file){$("upload-feedback").hidden=true;return;}
 $("upload-name").textContent=file.name+" · "+(file.size>=1024*1024?(file.size/(1024*1024)).toLocaleString("pt-BR",{maximumFractionDigits:1})+" MB":Math.max(1,Math.ceil(file.size/1024))+" KB");
 uploadFeedback("ready",0,"Arquivo selecionado. Toque em Enviar apresentação para iniciar.");
}
uploadFile.onchange=()=>displaySelectedFile(uploadFile.files[0]);
uploadForm.onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const file=uploadFile.files[0];if(!file)return;
 const body=new FormData(uploadForm);
 displaySelectedFile(file);
 const video=/\.mp4$/i.test(file.name),html=/\.html?$/i.test(file.name);
 if(!file.size||(!video&&!html)||file.size>(video?50:5)*1024*1024){
  uploadFeedback("error",0,"Envie HTML de até 5 MB ou MP4 de até 50 MB.");return;
 }
 busy=true;
 const controls=[...uploadForm.elements];const disabled=controls.map(el=>el.disabled);
 controls.forEach(el=>el.disabled=true);uploadButton.textContent="Enviando…";
 let last=0;
 uploadFeedback("sending",0,"Enviando arquivo ao servidor…");
 try{
  await uploadRequest(body,percent=>{
   if(percent!==null)last=Math.max(last,percent);
   if(last===100){uploadButton.textContent="Salvando…";uploadFeedback("saving",100,"Dados enviados. Aguardando confirmação de salvamento no servidor…");}
   else uploadFeedback("sending",percent===null&&!last?null:last,"Enviando arquivo ao servidor…");
  });
  uploadForm.reset();
  uploadFeedback("saved",100,"Arquivo salvo no servidor com sucesso.");
  message("Apresentação salva com sucesso.");
  try{await refresh();}catch{message("Apresentação salva. Não foi possível atualizar a lista agora.");}
 }catch(error){
  uploadFeedback("error",last,error.message);
  message(error.message);
 }finally{
  controls.forEach((el,i)=>el.disabled=disabled[i]);uploadButton.textContent="Enviar apresentação";busy=false;
 }
};
$("refreshAll").onclick=()=>{if(!data.tvs.length)return message("Nenhuma TV vinculada.");act("/atualizar",{todas:true});};
$("selectAll").onclick=()=>{selected=new Set(data.tvs.map(t=>t.id));render();};
$("play").onclick=()=>{if(!$("content").value||!selected.size)return message("Selecione uma apresentação e pelo menos uma TV.");act("/transmitir",{tvs:[...selected],conteudo:$("content").value,estado:"play"});};
$("stop").onclick=()=>{if(!selected.size)return message("Selecione pelo menos uma TV.");act("/transmitir",{tvs:[...selected],estado:"espera"});};
$("preview").onclick=async()=>{try{const id=$("content").value;if(!id)return message("Selecione uma apresentação.");if(data.conteudos.find(c=>c.id===id)?.tipo==="mp4")return message("Prévia estática disponível somente para HTML.");const html=await(await req("/conteudos/"+encodeURIComponent(id))).text();const doc=document.createElement("template");doc.innerHTML=html;doc.content.querySelectorAll("script,meta,base,link,iframe,object,embed,form").forEach(n=>n.remove());const meta=document.createElement("meta");meta.httpEquiv="Content-Security-Policy";meta.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";$("previewFrame").srcdoc="<!doctype html><head>"+meta.outerHTML+"</head><body>"+doc.innerHTML+"</body>";$("previewFrame").hidden=false;}catch(e){message(e.message);}};
refresh().catch(e=>message(e.message));setInterval(()=>{if(!busy&&!document.hidden)refresh().catch(e=>message(e.message));},5000);
