"use strict";
const $=id=>document.getElementById(id);
const app=document.querySelector(".app");
const embedded=window.parent!==window;
document.body.classList.toggle("embedded-chat",embedded);
let chatLevel="none",me=null,selected=null,people=[],lastSignature=null,previousUnread=null;
async function api(path,options={}){
 const r=await fetch("/colaborador/api/chat-interno"+path,{credentials:"same-origin",cache:"no-store",...options});
 if(r.status===401){location.href="/colaborador/";throw Error("Sessão encerrada");}
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(j.etapa==="csrf"?"Falha de segurança na requisição. Atualize a página e tente novamente.":j.erro||(r.status>=500?"Falha no servidor. Tente novamente.":"Erro de conexão ("+r.status+")"));
 return j;
}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function openImageViewer(previewUrl,downloadUrl,messageId,name,onRename){
 let currentName=name||"Imagem";
 const dialog=el("dialog","chat-image-viewer");
 const shell=el("div","chat-image-viewer-shell");
 const header=el("header","chat-image-viewer-header");
 const title=el("strong","",currentName);
 const close=el("button","chat-image-viewer-close","×");
 close.type="button";close.setAttribute("aria-label","Fechar visualização");
 const image=el("img","chat-image-viewer-image");
 image.src=previewUrl;image.alt=currentName;image.loading="eager";
 const footer=el("footer","chat-image-viewer-footer");
 const nameRow=el("div","chat-image-name-row");
 const nameInput=el("input","chat-image-name-input");
 nameInput.type="text";nameInput.value=currentName;nameInput.maxLength=180;nameInput.setAttribute("aria-label","Nome da imagem");
 const saveName=el("button","chat-image-name-save","Salvar nome");
 saveName.type="button";
 const nameStatus=el("span","chat-image-name-status");nameStatus.setAttribute("role","status");
 const download=el("a","chat-image-download","Baixar imagem");
 download.href=downloadUrl;download.download=currentName;
 const closeFooter=el("button","chat-image-viewer-close-action","Fechar");
 closeFooter.type="button";
 nameRow.append(nameInput,saveName,nameStatus);
 header.append(title,close);footer.append(nameRow,download,closeFooter);shell.append(header,image,footer);dialog.append(shell);
 const cleanup=()=>{if(dialog.open)dialog.close();};
 close.onclick=cleanup;closeFooter.onclick=cleanup;
 dialog.addEventListener("click",event=>{if(event.target===dialog)cleanup();});
 saveName.onclick=async()=>{
  const novo=nameInput.value.trim();
  if(!novo){nameStatus.textContent="Informe um nome.";return;}
  saveName.disabled=true;nameStatus.textContent="Salvando...";
  try{
   const data=await api("/anexos/"+encodeURIComponent(messageId)+"/nome",{method:"PATCH",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({nome:novo})});
   currentName=data.nome;title.textContent=currentName;nameInput.value=currentName;download.download=currentName;image.alt=currentName;
   if(onRename)await onRename(currentName);
   nameStatus.textContent="Nome salvo.";
  }catch(error){nameStatus.textContent=error.message;}
  finally{saveName.disabled=false;}
 };
 dialog.addEventListener("close",()=>dialog.remove(),{once:true});
 document.body.append(dialog);dialog.showModal();
 nameInput.focus();nameInput.select();
}
function when(value){if(!value)return "";const d=new Date(value);return Number.isNaN(d.getTime())?"":d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});}
function initials(name){return name.trim().split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase();}
function showAvatar(avatar,name,url){
 avatar.textContent=initials(name);
 if(!url)return;
 const photo=el("img");
 photo.alt="";
 photo.loading="lazy";
 photo.addEventListener("error",()=>{if(avatar.contains(photo))avatar.textContent=initials(name);});
 photo.src=url;
 avatar.replaceChildren(photo);
}
function recentTime(value){
 const date=new Date(value);
 return date.toDateString()===new Date().toDateString()
  ? date.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})
  : date.toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"});
}
function drawPeople(){
 const search=$("search").value.trim().toLocaleLowerCase("pt-BR");
 const area=$("people");area.replaceChildren();
 const found=people.filter(p=>p.nome.toLocaleLowerCase("pt-BR").includes(search));
 if(!found.length)area.append(el("div","empty","Nenhum colaborador encontrado."));
 for(const p of found){
  const b=el("button","person"+(p.id===selected?" active":""));
  b.type="button";
  if(p.id===selected)b.setAttribute("aria-current","true");
  const online=Number(p.online)===1;
  const avatar=el("span",online?"avatar online":"avatar");
  avatar.setAttribute("role","img");
  avatar.setAttribute("aria-label",online?"Online":"Offline");
  showAvatar(avatar,p.nome,p.foto_url);
  const body=el("span","person-body"),meta=el("span","person-meta");
  body.append(el("span","person-name",p.nome),el("span","person-preview",p.ultima||p.setor||"Iniciar conversa"));
  if(p.ultima_em)meta.append(el("span","",recentTime(p.ultima_em)));
  if(Number(p.nao_lidas)>0){
   const count=el("span","count",String(p.nao_lidas));
   count.setAttribute("aria-label",p.nao_lidas+" mensagens não lidas");
   meta.append(count);
  }
  b.append(avatar,body,meta);
  b.addEventListener("click",()=>openChat(p.id));
  area.append(b);
 }
}
async function refreshPeople(){
 const data=await api("/conversas");
 people=data.conversas;
 const total=people.reduce((sum,p)=>sum+Number(p.nao_lidas||0),0);
 $("badge").textContent=total?total+(total===1?" não lida":" não lidas"):"";
 document.title=(total?"("+total+") ":"")+"Chat Interno | Rodrinox Pro";
 if(previousUnread!==null && total>previousUnread && document.hidden && "Notification" in window && Notification.permission==="granted"){
  new Notification("Rodrinox Pro • Chat interno",{body:"Você recebeu uma nova mensagem.",tag:"rodrinox-chat"});
 }
 previousUnread=total;
 drawPeople();updatePeerPresence();
}
function updatePeerPresence(){
 const p=people.find(x=>Number(x.id)===Number(selected));
 const node=$("peerPresence");if(!node)return;
 const online=Number(p?.online)===1;
 node.classList.toggle("online",online);
 node.textContent=online?"Online":"Offline";
}
async function heartbeat(){if(document.visibilityState!=="visible")return;try{await api("/presenca",{method:"POST",headers:{"X-Portal":"1"}})}catch(_){} }
async function openChat(id){
 selected=id;lastSignature=null;app.classList.add("chat-open");drawPeople();updatePeerPresence();
 const p=people.find(x=>x.id===id),name=p?.nome||"Colaborador";
 $("peer").textContent=name;
 showAvatar($("peerPhoto"),name,p?.foto_url);
 $("chatWelcome").hidden=true;
 $("conversationHeader").hidden=false;
 $("composer").hidden=false;
 const messages=$("messages");
 messages.hidden=false;
 messages.replaceChildren(el("div","empty","Carregando mensagens…"));
 $("startCall").disabled=false;$("message").disabled=false;$("send").disabled=false;$("attach").disabled=false;$("recordVoice").disabled=false;
 if(matchMedia("(max-width:700px)").matches)$("mobileBack").focus();
 else $("message").focus();
 try{await refreshMessages(true);}
 catch(error){if(id===selected)messages.replaceChildren(el("div","empty",error.message));}
}
async function refreshMessages(force=false){
 if(!selected)return;
 const id=selected,data=await api("/mensagens/"+id);if(id!==selected)return;
 const signature=data.mensagens.map(x=>x.id+":"+(x.lido_em?"1":"0")).join("|");
 if(!force && signature===lastSignature)return;
 lastSignature=signature;
 const area=$("messages"),nearBottom=area.scrollHeight-area.scrollTop-area.clientHeight<120;
 area.replaceChildren();
 if(!data.mensagens.length)area.append(el("div","empty","Comece a conversa com uma mensagem."));
 for(const m of data.mensagens){
  const mine=Number(m.remetente_id)===Number(me.id);
  const bubble=el("div","bubble"+(mine?" mine":""),m.anexo_nome?"":m.texto);
  if(m.anexo_nome){
    const downloadUrl="/colaborador/api/chat-interno/anexos/"+encodeURIComponent(m.id);
    const mime=String(m.anexo_mime||"").toLowerCase();
    const isImage=mime.startsWith("image/");
    const link=el("a","attachment-link","📎 "+m.anexo_nome);
    link.href=downloadUrl;
    link.title=isImage?"Baixar imagem":"Baixar documento privado";
    link.setAttribute("download",m.anexo_nome);
    if(mime.startsWith("audio/")){link.textContent="🎤 Mensagem de voz";const player=el("audio");player.controls=true;player.preload="none";player.src=downloadUrl;bubble.append(player);}
    else if(isImage){
      const previewLink=el("a","attachment-preview-link");
      previewLink.href=downloadUrl+"?visualizar=1";
      previewLink.title="Visualizar imagem em tamanho ampliado";
      previewLink.addEventListener("click",event=>{
       event.preventDefault();
       openImageViewer(previewLink.href,downloadUrl,m.id,m.anexo_nome,async newName=>{
        link.textContent="📎 "+newName;
        link.title="Baixar imagem";
        preview.alt=newName;
        await refreshPeople();
       });
      });
      const preview=el("img","attachment-preview");
      preview.src=previewLink.href;
      preview.alt=m.anexo_nome;
      preview.loading="lazy";
      previewLink.append(preview);
      bubble.append(previewLink,link,el("span","attachment-size",Math.ceil(Number(m.anexo_tamanho||0)/1024)+" KB • Baixar imagem"));
    }else bubble.append(link,el("span","attachment-size",Math.ceil(Number(m.anexo_tamanho||0)/1024)+" KB • Baixar arquivo"));
  }
  bubble.append(el("small","",when(m.criado_em)+(mine?(m.lido_em?"  ✓✓":"  ✓"):"")));
  if(chatLevel==="admin"&&!m.anexo_nome&&!String(m.texto).startsWith("📎 ")){
   const remove=el("button","chat-admin-delete","Excluir para todos");
   remove.type="button";
   remove.style.cssText="display:block;padding:8px 12px;background:transparent;border:0;color:inherit;font-size:12px;cursor:pointer;white-space:nowrap";
   remove.setAttribute("aria-label","Excluir mensagem para todos");
   remove.onclick=async()=>{
    if(!window.confirm("Excluir esta mensagem para todos? Esta ação não pode ser desfeita."))return;
    remove.disabled=true;
    try{
     await modApi("/mensagens/"+encodeURIComponent(m.id),{method:"DELETE",headers:{"X-Portal":"1"}});
     await refreshMessages(true);await refreshPeople();
    }catch(e){$("state").textContent=e.message;remove.disabled=false;}
   };
   const menu=el("details","chat-admin-menu");
   menu.style.cssText="position:relative;width:max-content;margin:0 0 0 auto";
   const toggle=el("summary","","⌄");
   toggle.style.cssText="cursor:pointer;list-style:none;padding:0 5px;font-size:16px;line-height:18px";
   toggle.setAttribute("aria-label","Opções da mensagem");
   const actions=el("div");
   actions.style.cssText="position:absolute;right:0;bottom:100%;z-index:5;background:#243d50;color:#fff;border:1px solid #526a7b;border-radius:7px;box-shadow:0 3px 12px #0005";
   actions.append(remove);menu.append(toggle,actions);bubble.append(menu);
   menu.addEventListener("toggle",()=>{if(menu.open)document.querySelectorAll(".chat-admin-menu[open]").forEach(other=>{if(other!==menu)other.open=false;});});

  }
  area.append(bubble);
 }
 if(force||nearBottom)area.scrollTop=area.scrollHeight;
}
$("composer").addEventListener("submit",async e=>{
 e.preventDefault();const text=$("message").value.trim();if(!selected||!text)return;
 $("send").disabled=true;$("state").textContent="Enviando...";
 try{
  await api("/mensagens",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({destinatario_id:selected,texto:text})});
  $("message").value="";await refreshMessages(true);await refreshPeople();$("state").textContent="";
 }catch(err){$("state").textContent=err.message;}
 finally{$("send").disabled=false;}
});
let uploadingAttachment=false;
function pastedImageFile(source,index,total){
 const type=String(source?.type||"image/png").toLowerCase();
 const rawExt=type.split("/")[1]||"png";
 const ext=rawExt==="jpeg"?"jpg":rawExt.replace(/[^a-z0-9]+/g,"")||"png";
 const suffix=total>1?"-"+(index+1):"";
 const name=String(source?.name||"").trim()||"captura-de-tela-"+Date.now()+suffix+"."+ext;
 return new File([source],name,{type,lastModified:Date.now()});
}
async function sendPastedImages(files){
 if(!selected){$("state").textContent="Selecione um colaborador antes de colar uma imagem.";return;}
 if(uploadingAttachment){$("state").textContent="Aguarde o envio atual.";return;}
 for(let i=0;i<files.length;i++)await sendAttachment(pastedImageFile(files[i],i,files.length));
}
$("message").addEventListener("paste",event=>{
 const images=Array.from(event.clipboardData?.items||[])
  .filter(item=>item.kind==="file"&&String(item.type||"").startsWith("image/"))
  .map(item=>item.getAsFile()).filter(Boolean);
 if(!images.length)return;
 event.preventDefault();
 void sendPastedImages(images);
});
async function sendAttachment(file){
 if(!file||!selected)return;
 if(uploadingAttachment){$("state").textContent="Aguarde o envio atual.";return;}
 const maxSize=2*1024*1024*1024;
 if(file.size>maxSize){$("state").textContent="Limite de 2 GB por arquivo";return;}
 if(!file.size){$("state").textContent="Arquivo vazio ou pasta não suportada.";return;}
 const recipient=selected;
 uploadingAttachment=true;$("attach").disabled=true;
 const progress=$("uploadProgress"),bar=$("uploadBar");
 progress.hidden=false;bar.value=0;
 try{
  const init=await api("/uploads/iniciar",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},
   body:JSON.stringify({destinatario_id:recipient,nome:file.name,mime:file.type||"application/octet-stream",tamanho:file.size})});
  let offset=init.offset||0,attempts=0;
  while(offset<file.size){
   const end=Math.min(offset+init.chunkSize,file.size);
   const part=file.slice(offset,end);
   $("state").textContent="Enviando "+Math.floor(100*offset/file.size)+"%";
   try{
    const response=await fetch("/colaborador/api/chat-interno/uploads/"+encodeURIComponent(init.uploadId)+"/bloco",{
     method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/octet-stream","X-Upload-Offset":String(offset),"X-Portal":"1"},body:part
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
     if(response.status===409&&Number.isFinite(data.offset)){offset=data.offset;continue;}
     throw Error(data.erro||"Falha no envio ("+response.status+")");
    }
    if(data.offset<=offset&&!data.complete)throw Error("Envio não avançou");
    offset=data.offset;attempts=0;bar.value=Math.round(100*offset/file.size);
    if(data.complete)break;
   }catch(error){
    if(++attempts>3)throw error;
    const status=await api("/uploads/"+encodeURIComponent(init.uploadId));
    offset=status.offset;
   }
  }
  if(selected===recipient){await refreshMessages(true);await refreshPeople();}
 $("state").textContent=file.type.startsWith("image/")?"Imagem enviada":"Documento enviado";
 }catch(err){$("state").textContent="Falha no envio: "+err.message;}
 finally{uploadingAttachment=false;$("file").value="";$("attach").disabled=!selected;progress.hidden=true;}
}
let voiceRecorder=null,voiceChunks=[],voiceBlob=null,voiceUrl=null,voiceStream=null,voiceRecipient=null;
const voiceButton=$("recordVoice"),voicePreview=$("voicePreview");
function indicateRecording(recording){
 const label=recording?"Parar gravação":"Gravar mensagem de voz";
 voiceButton.classList.toggle("recording",recording);
 voiceButton.title=label;
 voiceButton.setAttribute("aria-label",label);
}
function voiceCleanup(){
 if(voiceStream){voiceStream.getTracks().forEach(t=>t.stop());voiceStream=null}
 if(voiceUrl){URL.revokeObjectURL(voiceUrl);voiceUrl=null}
 voiceBlob=null;voiceChunks=[];voicePreview.hidden=true;indicateRecording(false);
}
voiceButton.addEventListener("click",async()=>{
 if(voiceRecorder?.state==="recording"){voiceRecorder.stop();voiceButton.disabled=true;return}
 if(!selected||uploadingAttachment)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){$("state").textContent="Gravação não disponível neste navegador.";return}
 voiceCleanup();voiceRecipient=selected;
 try{
  voiceStream=await navigator.mediaDevices.getUserMedia({audio:true});
  const mime=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus"].find(x=>MediaRecorder.isTypeSupported(x));
  voiceRecorder=new MediaRecorder(voiceStream,mime?{mimeType:mime}:undefined);
  voiceChunks=[];
  voiceRecorder.ondataavailable=e=>{if(e.data.size)voiceChunks.push(e.data)};
  voiceRecorder.onstop=()=>{
   voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;
   voiceBlob=new Blob(voiceChunks,{type:voiceRecorder.mimeType||"audio/webm"});
   if(voiceBlob.size>10*1024*1024){$("state").textContent="Áudio excede 10 MB. Grave uma mensagem mais curta.";voiceCleanup();return}
   voiceUrl=URL.createObjectURL(voiceBlob);$("voicePlayer").src=voiceUrl;voicePreview.hidden=false;
   voiceButton.disabled=false;indicateRecording(false);
   $("state").textContent="Ouça antes de enviar.";
  };
  voiceRecorder.start();indicateRecording(true);
  $("state").textContent="Gravando áudio... clique para parar.";
 }catch(e){voiceCleanup();$("state").textContent=e.name==="NotAllowedError"?"Permita o uso do microfone no navegador.":"Não foi possível iniciar a gravação."}
});
$("voiceCancel").onclick=()=>{voiceCleanup();$("state").textContent="Áudio descartado."};
$("voiceSend").onclick=async()=>{
 if(!voiceBlob||!voiceRecipient)return;
 const recipient=voiceRecipient,blob=voiceBlob;
 const ext=blob.type.includes("mp4")?"m4a":blob.type.includes("ogg")?"ogg":"webm";
 const form=new FormData();form.append("destinatario_id",String(recipient));form.append("arquivo",new File([blob],"audio-"+Date.now()+"."+ext,{type:blob.type.split(";")[0]}));
 $("voiceSend").disabled=true;$("state").textContent="Enviando áudio...";
 try{
  await api("/anexos",{method:"POST",headers:{"X-Portal":"1"},body:form});
  voiceCleanup();await refreshMessages(true);await refreshPeople();$("state").textContent="Áudio enviado.";
 }catch(e){$("state").textContent=e.message}
 finally{$("voiceSend").disabled=false}
};
$("attach").addEventListener("click",()=>{if(selected)$("file").click();});
$("file").addEventListener("change",()=>sendAttachment($("file").files?.[0]));
const dropZone=document.querySelector(".conversation");
let dragDepth=0;
dropZone.addEventListener("dragenter",event=>{
 if(!event.dataTransfer?.types?.includes("Files"))return;
 event.preventDefault();dragDepth++;
 if(selected)dropZone.classList.add("drag-over");
});
dropZone.addEventListener("dragover",event=>{
 if(!event.dataTransfer?.types?.includes("Files"))return;
 event.preventDefault();event.dataTransfer.dropEffect=selected?"copy":"none";
});
dropZone.addEventListener("dragleave",event=>{
 if(!event.dataTransfer?.types?.includes("Files"))return;
 dragDepth=Math.max(0,dragDepth-1);
 if(!dragDepth)dropZone.classList.remove("drag-over");
});
dropZone.addEventListener("drop",event=>{
 if(!event.dataTransfer?.types?.includes("Files"))return;
 event.preventDefault();dragDepth=0;dropZone.classList.remove("drag-over");
 if(!selected){$("state").textContent="Selecione um colaborador antes de anexar.";return;}
 const items=Array.from(event.dataTransfer.items||[]);
 if(items.some(item=>item.webkitGetAsEntry?.()?.isDirectory)){
  $("state").textContent="Para enviar uma pasta, compacte-a em ZIP.";return;
 }
 const files=Array.from(event.dataTransfer.files||[]);
 if(files.length!==1){$("state").textContent="Arraste um arquivo por vez.";return;}
 sendAttachment(files[0]);
});
document.addEventListener("dragover",event=>{if(event.dataTransfer?.types?.includes("Files"))event.preventDefault();});
document.addEventListener("drop",event=>{if(event.dataTransfer?.types?.includes("Files"))event.preventDefault();});

/* Chamada de áudio WebRTC. Sinalização autenticada pelo portal. */
let currentCall=null,peerConnection=null,callStream=null,callCursor=0,callBusy=false,callTimer=null,pendingCandidates=[],remoteOfferApplied=false;
const callApi=(path,method="GET",body)=>api("/chamadas"+path,method==="GET"?{}:{method,headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body||{})});
function callUI(title,status,incoming=false){
 $("callPanel").hidden=false;$("callTitle").textContent=title;$("callStatus").textContent=status;
 $("acceptCall").hidden=!incoming;$("declineCall").hidden=!incoming;
 $("muteCall").hidden=incoming;$("hangupCall").hidden=incoming;
}
function closeCallUI(){
 if(peerConnection){peerConnection.close();peerConnection=null}
 if(callStream){callStream.getTracks().forEach(t=>t.stop());callStream=null}
 $("callAudio").srcObject=null;$("callPanel").hidden=true;$("muteCall").hidden=true;
 currentCall=null;callCursor=0;pendingCandidates=[];remoteOfferApplied=false;
}
async function endCall(state="ended"){
 const id=currentCall?.id;closeCallUI();
 if(id)try{await callApi("/"+id+"/estado","POST",{estado:state})}catch(_){}
}
async function preparePeer(){
 if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error("Chamadas indisponíveis neste dispositivo");
 callStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
 peerConnection=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
 callStream.getTracks().forEach(track=>peerConnection.addTrack(track,callStream));
 peerConnection.ontrack=event=>{const audio=$("callAudio");audio.srcObject=event.streams[0]||new MediaStream([event.track]);audio.play().catch(()=>{$("callStatus").textContent="Toque na tela para ativar o áudio.";});};
 peerConnection.onicecandidate=event=>{if(event.candidate&&currentCall)callApi("/"+currentCall.id+"/sinais","POST",{tipo:"candidate",conteudo:event.candidate.toJSON()}).catch(()=>{})};
 peerConnection.onconnectionstatechange=()=>{
  if(!peerConnection)return;
  if(peerConnection.connectionState==="connected")$("callStatus").textContent="Em chamada";
  if(peerConnection.connectionState==="failed")$("callStatus").textContent="Não foi possível conectar o áudio. Verifique a rede e tente novamente.";
 };
}
async function sendCallSignal(tipo,conteudo){return callApi("/"+currentCall.id+"/sinais","POST",{tipo,conteudo})}
async function startOffer(){
 await preparePeer();
 const offer=await peerConnection.createOffer();await peerConnection.setLocalDescription(offer);
 await sendCallSignal("offer",peerConnection.localDescription.toJSON());
 $("callStatus").textContent="Chamando...";
}
async function flushCandidates(){
 if(!peerConnection?.remoteDescription)return;
 while(pendingCandidates.length){const candidate=pendingCandidates.shift();try{await peerConnection.addIceCandidate(candidate)}catch(e){console.warn("ICE candidate rejeitado",e)}}
}
async function handleSignals(){
 if(!currentCall)return;
 const id=currentCall.id;
 const data=await callApi("/"+id+"/sinais?after="+callCursor);
 if(currentCall?.id!==id)return;
 for(const s of data.sinais){
  callCursor=Math.max(callCursor,Number(s.id));
  if(s.tipo==="offer"&&currentCall.incoming){
   if(!peerConnection||remoteOfferApplied)continue;
   await peerConnection.setRemoteDescription(new RTCSessionDescription(s.conteudo));
   remoteOfferApplied=true;await flushCandidates();
   const answer=await peerConnection.createAnswer();await peerConnection.setLocalDescription(answer);
   await sendCallSignal("answer",peerConnection.localDescription.toJSON());
  }else if(s.tipo==="answer"&&peerConnection&&!peerConnection.currentRemoteDescription){
   await peerConnection.setRemoteDescription(new RTCSessionDescription(s.conteudo));await flushCandidates();
  }else if(s.tipo==="candidate"){
   const candidate=new RTCIceCandidate(s.conteudo);
   if(peerConnection?.remoteDescription){try{await peerConnection.addIceCandidate(candidate)}catch(e){console.warn("ICE candidate rejeitado",e)}}
   else pendingCandidates.push(candidate);
  }
 }
}
$("startCall").onclick=async()=>{
 if(!selected||currentCall)return;
 try{
  const c=await callApi("","POST",{destinatario_id:selected});
  currentCall={id:c.id,incoming:false};
  callUI("Ligando para "+(people.find(p=>Number(p.id)===Number(selected))?.nome||"colaborador"),"Chamando...");
  await startOffer();
 }catch(e){if(currentCall)await endCall();$("state").textContent="Chamada: "+e.message}
};
$("acceptCall").onclick=async()=>{
 if(!currentCall)return;
 try{
  await preparePeer();
  await callApi("/"+currentCall.id+"/estado","POST",{estado:"active"});
  callUI($("callTitle").textContent,"Conectando...");
  await handleSignals();
 }catch(e){$("state").textContent=e.message;await endCall()}
};
$("declineCall").onclick=()=>endCall("declined");
$("hangupCall").onclick=()=>endCall();
$("muteCall").onclick=()=>{
 const track=callStream?.getAudioTracks()[0];if(!track)return;
 track.enabled=!track.enabled;$("muteCall").textContent=track.enabled?"Silenciar":"Ativar microfone";
};
async function pollCalls(){
 if(!me||callBusy)return;callBusy=true;
 try{
  if(!currentCall){
   const data=await callApi("/pendentes");
   if(data.chamada){currentCall={id:data.chamada.id,incoming:true};callUI("Chamada de "+data.chamada.origem_nome,"Chamada recebida",true)}
  }else{
   const c=await callApi("/"+currentCall.id);
   if(["ended","declined"].includes(c.estado)){closeCallUI();return}
   if(peerConnection)await handleSignals();
  }
 }catch(e){if(currentCall)$("callStatus").textContent="Conexão instável: "+e.message}
 finally{callBusy=false}
}
setInterval(pollCalls,1800);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)pollCalls()});

$("message").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("composer").requestSubmit();}});
$("mobileBack").addEventListener("click",()=>{
 app.classList.remove("chat-open");
 $("people").querySelector(".active")?.focus();
});
$("search").addEventListener("input",drawPeople);
(async()=>{
 try{
  const r=await fetch("/colaborador/api/eu",{credentials:"same-origin",cache:"no-store"});
  if(!r.ok){location.href="/colaborador/";return;}me=await r.json();
  const back=document.querySelector(".back");
  if(!embedded)back.href=me.perfil==="admin"?"/colaborador/painel/oficial/":"/colaborador/oficial/";
  chatLevel=(await api("/permissao")).nivel;
  if(chatLevel==="admin")installModeration();
  await heartbeat();await refreshPeople();
  setInterval(async()=>{
   const state=$("state");
   try{
    await heartbeat();
    await refreshPeople();
    if(app.classList.contains("chat-open")&&!window.frameElement?.parentElement.hidden)await refreshMessages();
    if(state.textContent==="Sem conexão")state.textContent="";
   }catch{state.textContent="Sem conexão";}
  },15000);
 }catch(err){$("people").textContent="Não foi possível carregar: "+err.message;}
})();

function installModeration(){
 const trigger=el("button","moderation-trigger","🛡 Moderação de conversas  🔒");trigger.style.cssText="display:flex;align-items:center;justify-content:center;width:100%;margin-top:10px;padding:11px 8px;border:1px solid #4c7698;border-radius:9px;background:linear-gradient(120deg,#173e60,#192d49);color:#d8edff;font:600 13px system-ui;cursor:pointer";
 trigger.type="button";document.querySelector(".contacts header").append(trigger);
 const dialog=el("dialog");dialog.style.cssText="width:min(760px,94vw);max-height:85vh;overflow:auto;padding:20px;border:1px solid #888;border-radius:12px;background:#172b38;color:white";
 const close=el("button","","Fechar"),title=el("h2","","Moderação administrativa"),list=el("select"),area=el("div"),older=el("button","","Carregar mensagens anteriores"),status=el("p");
 close.type=older.type="button";list.setAttribute("aria-label","Selecionar conversa");
 status.setAttribute("role","status");status.setAttribute("aria-live","polite");dialog.append(close,title,list,status,area,older);document.body.append(dialog);
 let pair=null,before=null,revision=0,moderationToken="";
 const modApi=(path,options={})=>api(path,{...options,headers:{...options.headers,"X-Portal":"1","X-Moderacao":moderationToken}});
 dialog.addEventListener("close",()=>{if(moderationToken)modApi("/moderacao/fechar",{method:"POST"}).catch(()=>{});moderationToken="";revision++;pair=null;area.replaceChildren();list.replaceChildren();});
 close.onclick=()=>dialog.close();
 async function load(append=false){
  const token=++revision;
  if(!pair)return;
  const current=pair;
  try{
   const data=await modApi("/moderacao/mensagens/"+current.a+"/"+current.b+(append&&before?"?before="+before:""));
   if(token!==revision)return;
   if(!append)area.replaceChildren();
   for(const m of data.mensagens){
    const row=el("div");row.style.cssText="padding:12px 0;border-bottom:1px solid #53616a";
    row.append(el("strong","",m.remetente+" · "+when(m.criado_em)),el("p","",m.anexo_nome?"Anexo protegido: "+m.anexo_nome:m.texto));
    if(m.anexo_nome||!String(m.texto).startsWith("📎 ")){
     const del=el("button","","Excluir para todos");del.type="button";
     del.onclick=async()=>{
      if(!confirm(m.anexo_nome?"Excluir este anexo para todos? Esta ação não pode ser desfeita.":"Excluir esta mensagem para todos? Esta ação não pode ser desfeita."))return;
      del.disabled=true;
      try{await modApi("/mensagens/"+encodeURIComponent(m.id),{method:"DELETE"});row.remove();status.textContent="Mensagem excluída para todos com sucesso.";Promise.allSettled([refreshPeople(),refreshMessages()]);}
      catch(e){status.textContent="Não foi possível excluir: "+e.message;status.setAttribute("role","alert");del.disabled=false;}
     };row.append(del);
    }area.append(row);
   }
   before=data.mensagens.at(-1)?.id||null;older.hidden=data.mensagens.length<100;
   status.textContent=area.children.length?"Consulta administrativa registrada na auditoria.":"Nenhuma mensagem.";
  }catch(e){if(token===revision)status.textContent=e.message;}
 }
 older.onclick=()=>load(true);
 trigger.onclick=()=>{
 const gate=el("dialog");gate.style.cssText="width:min(400px,90vw);padding:24px;border:1px solid #426783;border-radius:14px;background:#102940;color:#eaf4ff";const form=el("form"),heading=el("h2","","🔒 Acesso protegido"),hint=el("p","","Informe sua senha de Projetos e Patentes."),input=el("input"),feedback=el("p"),submit=el("button","","Desbloquear"),cancel=el("button","","Cancelar");input.type="password";input.required=true;input.autocomplete="current-password";input.setAttribute("aria-label","Senha de moderação");input.style.cssText="display:block;width:100%;box-sizing:border-box;padding:12px;margin:12px 0;background:#173650;color:white;border:1px solid #426783;border-radius:8px";submit.type="submit";cancel.type="button";cancel.onclick=()=>gate.close();for(const btn of [submit,cancel])btn.style.cssText="padding:10px;margin-right:8px;border:1px solid #426783;border-radius:8px;background:#17659b;color:white;cursor:pointer";form.append(heading,hint,input,feedback,submit,cancel);gate.append(form);document.body.append(gate);gate.addEventListener("close",()=>{input.value="";gate.remove();});form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const data=await api("/moderacao/abrir",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({senha:input.value})});if(!gate.open)return;moderationToken=data.token;gate.close();await openModeration();}catch(err){feedback.textContent=err.message;input.value="";input.focus();}finally{submit.disabled=false;}};gate.showModal();input.focus();
 };
 async function openModeration(){
  if(!dialog.open)dialog.showModal();area.replaceChildren();list.replaceChildren();older.hidden=true;pair=null;revision++;status.textContent="Carregando conversas…";
  try{
   const data=await modApi("/moderacao/conversas");
   list.append(new Option("Selecione uma conversa",""));
   data.conversas.forEach((c,i)=>list.append(new Option(c.nome_a+" ↔ "+c.nome_b,String(i))));
   list.onchange=()=>{pair=list.value===""?null:data.conversas[Number(list.value)];before=null;revision++;area.replaceChildren();older.hidden=true;if(pair)load();};
   status.textContent="Selecione os participantes.";
  }catch(e){status.textContent=e.message;}
 };
}
