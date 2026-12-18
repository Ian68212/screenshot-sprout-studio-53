import { raiz, el, btn, aviso, modal, acao } from "./ui.js";
import { botaoExclusao } from "./fotos.js?v=evidencia-editar-20261218";

function miniaturaDoVideo(file) {
  return new Promise((resolve) => {
    const video=document.createElement("video"), url=URL.createObjectURL(file);
    video.preload="auto"; video.muted=true; video.playsInline=true;
    let finalizado=false;
    const timer=setTimeout(()=>terminar(),5000);
    const terminar=(blob=null)=>{if(finalizado)return;finalizado=true;clearTimeout(timer);video.onloadeddata=null;video.onerror=null;URL.revokeObjectURL(url);resolve(blob);};
    video.onerror=()=>terminar();
    video.onloadeddata=()=>{
      try{
        const w=Math.max(1,video.videoWidth||640),h=Math.max(1,video.videoHeight||360),max=640,esc=Math.min(1,max/w);
        const c=document.createElement("canvas");c.width=Math.round(w*esc);c.height=Math.round(h*esc);
        c.getContext("2d").drawImage(video,0,0,c.width,c.height);
        c.toBlob(b=>terminar(b),"image/jpeg",0.82);
      }catch{terminar();}
    };
    video.src=url; video.load();
  });
}

function gravarDireto(){
  return new Promise((resolve,reject)=>{
    const d=el("dialog",null,"video-camera-dialog"),preview=el("video"),status=el("p","Abrindo a câmera…");
    preview.autoplay=true;preview.muted=true;preview.playsInline=true;
    const iniciar=btn("Iniciar gravação",()=>{try{
      const mime=["video/mp4","video/webm;codecs=vp8,opus","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));
      recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:2500000});
      recorder.ondataavailable=e=>{if(e.data?.size){partes.push(e.data);bytes+=e.data.size;if(bytes>=110*1024*1024&&recorder.state==="recording")recorder.stop();}};
      recorder.onerror=()=>sair(null,Error("Não foi possível gravar o vídeo."));
      recorder.onstop=()=>{if(encerrado)return;const tipo=recorder.mimeType||partes[0]?.type||"video/webm";const blob=new Blob(partes,{type:tipo});sair(blob.size?new File([blob],"recebimento-"+Date.now()+(tipo.includes("mp4")?".mp4":".webm"),{type:tipo.split(";")[0]}):null);};
      recorder.start(1000);iniciar.hidden=true;parar.hidden=false;status.textContent="● Gravando…";
    }catch(e){sair(null,e);}});
    iniciar.disabled=true;
    const parar=btn("Parar e anexar",()=>{if(recorder?.state==="recording"){status.textContent="Finalizando vídeo…";recorder.stop();}} ,true);parar.hidden=true;
    const cancelar=btn("Cancelar",()=>sair(null));
    d.append(preview,status,iniciar,parar,cancelar);document.body.append(d);d.showModal();
    let stream,recorder,encerrado=false,bytes=0;const partes=[];
    const fechar=()=>sair(null);
    function sair(file,erro){if(encerrado)return;encerrado=true;if(recorder?.state==="recording")recorder.stop();stream?.getTracks().forEach(t=>t.stop());preview.srcObject=null;window.removeEventListener("pagehide",fechar);d.remove();erro?reject(erro):resolve(file);}
    d.oncancel=e=>{e.preventDefault();fechar();};window.addEventListener("pagehide",fechar);
    (async()=>{try{
      const video={facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}};
      let camera;
      try{camera=await navigator.mediaDevices.getUserMedia({video,audio:true});}catch{camera=await navigator.mediaDevices.getUserMedia({video,audio:false});}
      if(encerrado){camera.getTracks().forEach(t=>t.stop());return;}
      stream=camera;preview.srcObject=stream;await preview.play();if(encerrado)return;
      status.textContent=camera.getAudioTracks().length?"Pronto para gravar.":"Pronto para gravar (sem áudio).";iniciar.disabled=false;
    }catch(e){sair(null,Error("Não foi possível abrir a câmera. Use a opção Câmera do celular ou permita o acesso."));}})();
  });
}

export function evidenciasVideo(parent, os, pode=false, { rapido=false }={}) {
  const sec=el("div",null,"videos-recebimento");
  const head=el("div",null,"videos-recebimento-head");
  const title=el("div");
  title.append(el("h3","Evidências por vídeo"),el("small","Opcional · anexe somente quando houver uma evidência em vídeo."));
  head.append(title);
  const lista=el("div",null,"videos-recebimento-lista");
  sec.append(head,lista); parent.append(sec);
  if(rapido)sec.classList.add("videos-rapidos");
  let ocupados=0;
  function atualizarEnvio(){sec.dataset.enviando=String(ocupados>0);}
  function miniTela(icone="🎥"){const t=el("span",null,"vista-preview");t.append(el("span",icone,"vista-camera-icone"));return t;}

  function card(v){
    const c=el("article",null,"video-evidencia-card");
    const poster=el("img"); poster.alt="Miniatura de "+(v.nome||"evidência em vídeo");
    poster.loading="lazy"; poster.src=raiz+"/ordens/"+os.id+"/videos/"+v.id+"/miniatura";
    const info=el("div",null,"video-evidencia-info");
    info.append(el("strong",v.nome||("Vídeo "+v.id)),el("small",v.criado_em?new Date(v.criado_em).toLocaleString("pt-BR"):""));
    info.append(el("span","Vídeo anexado","video-salvo"));
    const acoes=el("div",null,"acoes");
    const assistir=document.createElement("a");assistir.className="botao";assistir.textContent="Assistir";assistir.href=raiz+"/ordens/"+os.id+"/videos/"+v.id;assistir.target="_blank";assistir.rel="noopener";
    const baixar=document.createElement("a");baixar.className="botao";baixar.textContent="Baixar vídeo";baixar.href=raiz+"/ordens/"+os.id+"/videos/"+v.id+"?baixar=1";
    const copiar=btn("Copiar link",async()=>{try{await navigator.clipboard.writeText(new URL(assistir.href,location.href).href);aviso("Link do vídeo copiado.");}catch{aviso("Não foi possível copiar o link.");}});
    acoes.append(assistir,baixar,copiar);info.append(acoes);
    if(pode)botaoExclusao(info,"Excluir vídeo",async()=>{if(ocupados)throw Error("Aguarde o envio dos vídeos.");await acao(os.id,"videos/"+v.id+"/excluir",{});os.videos=(os.videos||[]).filter(x=>Number(x.id)!==Number(v.id));os.versao=Number(os.versao||0)+1;c.remove();if(!os.videos.length&&!lista.querySelector(".video-vazio"))lista.append(el("small","Nenhum vídeo anexado.","video-vazio"));aviso("Vídeo excluído.");});
    if(rapido){
      const quadro=btn("",()=>{const p=modal("Evidência em vídeo");const player=el("video",null,"video-evidencia-player");player.src=assistir.href;player.controls=true;player.playsInline=true;player.preload="metadata";p.append(player);});
      quadro.className="vista-rapida vista-registrada video-quadro";
      quadro.setAttribute("aria-label","Visualizar "+(v.nome||"vídeo"));
      const tela=miniTela();tela.replaceChildren(poster);
      poster.onerror=()=>{const previa=el("video");previa.src=assistir.href;previa.preload="auto";previa.muted=true;previa.playsInline=true;previa.setAttribute("aria-hidden","true");previa.onerror=()=>tela.replaceChildren(el("span","▶","vista-camera-icone"));tela.replaceChildren(previa);};
      quadro.append(tela,el("span","Toque para assistir","vista-status"));
      c.append(quadro,info);
    }else {poster.onerror=()=>{poster.replaceWith(el("span","▶","video-sem-miniatura"));};c.append(poster,info);}
    lista.append(c);
  }
  (os.videos||[]).forEach(card);

  if(pode){
    function selecionarVideo(camera=false){
      if(ocupados)return;
      const input=document.createElement("input");input.type="file";input.accept="video/mp4,video/webm,video/quicktime,video/*";input.multiple=!camera;
      if(camera)input.setAttribute("capture","environment");
      input.onchange=()=>processarVideos(Array.from(input.files||[]));input.click();
    }
    async function processarVideos(files){
        if(!files.length)return;
        ocupados++;atualizarEnvio();
        try{
          for(const file of files){
            if(!file.type.startsWith("video/")&&!/\.(mp4|webm|mov|m4v)$/i.test(file.name)){aviso("Selecione um arquivo de vídeo.");continue;}
            const row=el("div",null,"video-upload-status");
            const status=el("span","Preparando "+file.name+"…");status.setAttribute("role","status");
            const tela=rapido?miniTela():null;
            if(tela)row.append(tela);
            row.append(status);lista.append(row);
            let localUrl;
            try{
              const thumb=await miniaturaDoVideo(file),form=new FormData();
              if(thumb&&tela){localUrl=URL.createObjectURL(thumb);const img=el("img");img.src=localUrl;img.alt="Prévia de "+file.name;tela.replaceChildren(img);}
              form.append("arquivo",file); if(thumb)form.append("miniatura",thumb,"miniatura.jpg");form.append("chave",crypto.randomUUID());
              const x=new XMLHttpRequest();
              status.textContent="Enviando "+file.name+"…";
              const salvo=await new Promise((ok,fail)=>{
                x.open("POST",raiz+"/ordens/"+os.id+"/videos");x.setRequestHeader("X-Portal","1");x.timeout=180000;
                x.upload.onprogress=e=>{if(e.lengthComputable)status.textContent="Enviando "+file.name+" · "+Math.round(e.loaded/e.total*100)+"%";};
                x.onload=()=>{let d;try{d=JSON.parse(x.responseText)}catch{};x.status>=200&&x.status<300&&d?.id?ok(d):fail(Error(d?.erro||"Falha ao enviar o vídeo."));};
                x.onerror=x.ontimeout=()=>fail(Error("Conexão interrompida durante o envio."));x.send(form);
              });
              os.videos??=[];os.videos.push(salvo);os.versao=Number(os.versao||0)+1;row.remove();card(salvo);
            }catch(e){
              row.classList.add("video-envio-erro");
              status.textContent="Não anexado: "+file.name+" · "+e.message;
              if(tela)tela.replaceChildren(el("span","⚠","vista-camera-icone"));
            }finally{if(localUrl)URL.revokeObjectURL(localUrl);}
          }
        }finally{ocupados--;atualizarEnvio();}
    }
    async function cameraDireta(){
      if(ocupados)return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return selecionarVideo(true);
      const file=await gravarDireto();if(file)await processarVideos([file]);
    }
    const adicionar=btn("Selecionar vídeo da galeria",()=>selecionarVideo(),true);
    const gravar=btn("Gravar vídeo",cameraDireta,true);
    const nativa=btn("Câmera do celular",()=>selecionarVideo(true));
    if(rapido){
      const quadro=btn("",cameraDireta);
      quadro.className="vista-rapida video-quadro-adicionar";
      quadro.setAttribute("aria-label","Gravar vídeo");
      quadro.append(miniTela(),el("strong","Gravar vídeo"),el("span","Toque para abrir a câmera · opcional","vista-status"));
      const acoes=el("div",null,"acoes videos-rapidos-acoes");
      acoes.append(adicionar,nativa);
      sec.append(quadro,acoes);
      if(!os.videos?.length)lista.append(el("small","Nenhum vídeo anexado.","video-vazio"));
      const observer=new MutationObserver(()=>{if(lista.querySelector(".video-evidencia-card"))lista.querySelector(".video-vazio")?.remove();});
      observer.observe(lista,{childList:true});
    }else {const acoes=el("div",null,"acoes videos-rapidos-acoes");acoes.append(gravar,adicionar,nativa);head.append(acoes);if(!os.videos?.length)lista.append(el("small","Nenhum vídeo anexado.","video-vazio"));const observer=new MutationObserver(()=>{if(lista.querySelector(".video-evidencia-card"))lista.querySelector(".video-vazio")?.remove();});observer.observe(lista,{childList:true});}
  }
  return sec;
}
