import { raiz, el, btn, aviso } from "./ui.js";

function miniaturaDoVideo(file) {
  return new Promise((resolve) => {
    const video=document.createElement("video"), url=URL.createObjectURL(file);
    video.preload="metadata"; video.muted=true; video.playsInline=true;
    const terminar=(blob=null)=>{URL.revokeObjectURL(url);resolve(blob);};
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

export function evidenciasVideo(parent, os, pode=false) {
  const sec=el("div",null,"videos-recebimento");
  const head=el("div",null,"videos-recebimento-head");
  const title=el("div");
  title.append(el("h3","Evidências por vídeo"),el("small","Opcional · anexe somente quando houver uma evidência em vídeo."));
  head.append(title);
  const lista=el("div",null,"videos-recebimento-lista");
  sec.append(head,lista); parent.append(sec);

  function card(v){
    const c=el("article",null,"video-evidencia-card");
    const poster=el("img"); poster.alt="Miniatura de "+(v.nome||"evidência em vídeo");
    poster.loading="lazy"; poster.src=raiz+"/ordens/"+os.id+"/videos/"+v.id+"/miniatura";
    const info=el("div",null,"video-evidencia-info");
    info.append(el("strong",v.nome||("Vídeo "+v.id)),el("small",v.criado_em?new Date(v.criado_em).toLocaleString("pt-BR"):""));
    const acoes=el("div",null,"acoes");
    const assistir=document.createElement("a");assistir.className="botao";assistir.textContent="Assistir";assistir.href=raiz+"/ordens/"+os.id+"/videos/"+v.id;assistir.target="_blank";assistir.rel="noopener";
    const baixar=document.createElement("a");baixar.className="botao";baixar.textContent="Baixar vídeo";baixar.href=raiz+"/ordens/"+os.id+"/videos/"+v.id+"?baixar=1";
    const copiar=btn("Copiar link",async()=>{try{await navigator.clipboard.writeText(new URL(assistir.href,location.href).href);aviso("Link do vídeo copiado.");}catch{aviso("Não foi possível copiar o link.");}});
    acoes.append(assistir,baixar,copiar);info.append(acoes);c.append(poster,info);lista.append(c);
  }
  (os.videos||[]).forEach(card);

  if(pode){
    const adicionar=btn("＋ Adicionar vídeo",()=>{
      const input=document.createElement("input");input.type="file";input.accept="video/mp4,video/webm,video/quicktime,video/*";input.multiple=true;
      input.onchange=async()=>{
        for(const file of input.files){
          if(!file.type.startsWith("video/")){aviso("Selecione um arquivo de vídeo.");continue;}
          const row=el("div","Preparando "+file.name+"…","video-upload-status");lista.append(row);
          try{
            const thumb=await miniaturaDoVideo(file),form=new FormData();
            form.append("arquivo",file); if(thumb)form.append("miniatura",thumb,"miniatura.jpg");form.append("chave",crypto.randomUUID());
            const x=new XMLHttpRequest();
            const salvo=await new Promise((ok,fail)=>{
              x.open("POST",raiz+"/ordens/"+os.id+"/videos");x.setRequestHeader("X-Portal","1");x.timeout=180000;
              x.upload.onprogress=e=>{if(e.lengthComputable)row.textContent="Enviando "+file.name+" · "+Math.round(e.loaded/e.total*100)+"%";};
              x.onload=()=>{let d;try{d=JSON.parse(x.responseText)}catch{};x.status>=200&&x.status<300&&d?.id?ok(d):fail(Error(d?.erro||"Falha ao enviar o vídeo."));};
              x.onerror=x.ontimeout=()=>fail(Error("Conexão interrompida durante o envio."));x.send(form);
            });
            os.videos??=[];os.videos.push(salvo);os.versao=Number(os.versao||0)+1;row.remove();card(salvo);
          }catch(e){row.textContent=e.message;}
        }
      };input.click();
    },true);
    head.append(adicionar);
  }
  return sec;
}
