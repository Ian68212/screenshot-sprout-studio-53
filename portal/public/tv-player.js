"use strict";
const $=id=>document.getElementById(id),base="/colaborador/api/tv-publicacoes",key="rp.tv.device";
let token="",version=null,busy=false;try{token=localStorage.getItem(key)||"";}catch{}
let videoUrl=null,reportVersion=null,reportState="espera",reportDetail="",lastReport=0,lastCommand=null,failedAt=0;
function clear(){version=null;const v=$("videoScreen");v.pause();v.hidden=true;v.removeAttribute("src");v.load();if(videoUrl){URL.revokeObjectURL(videoUrl);videoUrl=null;}$("screen").hidden=true;$("screen").removeAttribute("srcdoc");$("waiting").hidden=false;}
async function call(path,post=false,body){return fetch(base+path,{credentials:"omit",cache:"no-store",headers:{"X-Portal":"1",...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},...(post?{method:"POST",...(body?{body:JSON.stringify(body)}:{})}:{})});}
function needsReload(d){
 if(typeof document!=="undefined"&&(document.fullscreenElement||document.webkitFullscreenElement||document.webkitIsFullScreen)){if(d.atualizacao&&d.atualizacao!==d.atualizacao_confirmada&&lastCommand!==d.atualizacao){version=null;lastCommand=d.atualizacao;}return false;}
 if(!d.nome||!d.atualizacao||d.atualizacao===d.atualizacao_confirmada)return false;
 // The URL marker survives a page reload even if session storage is unavailable.
 const url=new URL(location.href);
 if(url.searchParams.get("atualizacao")===d.atualizacao)return false;
 url.searchParams.set("atualizacao",d.atualizacao);
 location.replace(url.href);
 return true;
}
async function acknowledge(d){
 if(!d.nome||!d.atualizacao||d.atualizacao===d.atualizacao_confirmada)return;
 const r=await call("/confirmar-atualizacao",true,{pedido:d.atualizacao});
 if(!r.ok&&r.status!==409)throw Error("Não foi possível confirmar a atualização.");
}
function loadScreen(html){
 const f=$("screen");
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{f.removeEventListener("load",loaded);reject(Error("Tempo limite para carregar apresentação."));},15000);
  function loaded(){clearTimeout(timeout);resolve();}
  f.addEventListener("load",loaded,{once:true});f.srcdoc=html;
 });
}
async function create(){const r=await call("/nova",true);if(!r.ok)throw Error("Não foi possível criar o PIN.");const d=await r.json();token=d.id+"."+d.segredo;try{localStorage.setItem(key,token);}catch{}}
function isolated(html,config={}){
 const mode=["leve","equilibrado","maximo"].includes(config.modo)?config.modo:"leve";
 const fps=mode==="leve"?30:mode==="equilibrado"?45:0;
 const d=document.createElement("template");d.innerHTML=html;d.content.querySelectorAll("base,meta,iframe,frame,object,embed,link,form").forEach(n=>n.remove());
 const c=document.createElement("meta");c.httpEquiv="Content-Security-Policy";c.content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";
 const bootstrap=document.createElement("script");
 bootstrap.textContent="window.RODRINOX_TV="+JSON.stringify({modo:mode,fps:fps,encaixe:config.encaixe==="original"?"original":"preencher",ocultar:Number(config.ocultar??1)===1})+";"+(fps?"("+function(max){
  const native=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
  let queue=new Map(),nextId=1,handle=null,last=-Infinity;
  const schedule=()=>{if(handle===null&&queue.size)handle=native(frame);};
  function frame(now){handle=null;if(now-last>=1000/max-1){last=now;const pending=queue;queue=new Map();for(const fn of pending.values()){try{fn(now);}catch(e){setTimeout(()=>{throw e;},0);}}}schedule();}
  window.requestAnimationFrame=fn=>{const id=nextId++;queue.set(id,fn);schedule();return id;};
  window.cancelAnimationFrame=id=>{queue.delete(id);if(!queue.size&&handle!==null){cancel(handle);handle=null;}};
 }.toString()+")("+fps+");":"");
 const css=document.createElement("style");
 css.textContent="html,body{margin:0!important;overflow:hidden!important;width:100%;height:100%}"+(mode==="leve"?"*{box-shadow:none!important;text-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}":"")+(Number(config.ocultar??1)===1?".controls,.control-bar,.toolbar,.tv-controls,[data-tv-controls]{display:none!important}":"");
 return "<!doctype html><html><head>"+c.outerHTML+bootstrap.outerHTML+"</head><body>"+d.innerHTML+css.outerHTML+"</body></html>";
}
function status(s,detail=""){reportState=s;reportDetail=detail;lastReport=0;}
async function report(force=false){if(reportVersion===null||(!force&&Date.now()-lastReport<6000))return;const v=reportVersion;try{const r=await call("/reproducao",true,{versao:v,situacao:reportState,detalhe:reportDetail});if(r.ok)lastReport=Date.now();}catch{}}
function banner(text){const b=$("playNotice");b.textContent=text;b.hidden=!text;}
function loadVideo(url,config){
 if(typeof url!=="string"||!url.startsWith(base+"/midia?ticket="))throw Error("Endereço de vídeo indisponível.");
 const v=$("videoScreen");$("screen").hidden=true;$("screen").removeAttribute("srcdoc");
 v.style.objectFit=config.encaixe==="original"?"contain":"cover";v.loop=Number(config.loop??1)===1;v.muted=true;v.hidden=false;
 status("carregando");banner("Carregando vídeo…");v.src=url;v.load();
 try{const promise=v.play();if(promise&&promise.catch)promise.catch(()=>{if(reportState==="carregando"||reportState==="buffering"){status("pausado","Pressione OK no controle remoto.");banner("Pressione OK para iniciar o vídeo.");}});}catch{status("pausado","Pressione OK no controle remoto.");}
}
const video=$("videoScreen");
video.addEventListener("playing",()=>{status("reproduzindo");banner("");report(true);});
video.addEventListener("waiting",()=>{if(!video.hidden){status("buffering");banner("Carregando vídeo…");report(true);}});
video.addEventListener("ended",()=>{status("concluido");banner("");report(true);});
video.addEventListener("error",()=>{if(video.hidden||!video.getAttribute("src"))return;const code=video.error?video.error.code:0;status("erro","Falha no vídeo (código "+code+"). Verifique o formato H.264 e a conexão.");failedAt=Date.now();banner(reportDetail);report(true);});
function fullscreen(){
 const e=document.documentElement,fn=e.requestFullscreen||e.webkitRequestFullscreen||e.webkitRequestFullScreen;
 if(document.fullscreenElement||document.webkitFullscreenElement||document.webkitIsFullScreen)return;
 if(!fn){banner("O navegador não oferece tela cheia. Use o modo de exibição do navegador da TV.");return;}
 try{const result=fn.call(e);if(result&&result.catch)result.catch(()=>banner("O navegador não permitiu tela cheia. Use o modo de exibição da TV."));}catch{banner("Tela cheia indisponível neste navegador.");}
}
function activate(){if(!video.hidden&&video.paused){try{const p=video.play();if(p&&p.catch)p.catch(()=>{});}catch{}}fullscreen();}
$("fullscreen").onclick=activate;
document.addEventListener("keydown",e=>{if(e.key==="Enter"||e.keyCode===13){if(e.target===$("retry"))return;e.preventDefault();activate();}});
function syncFullscreen(){const active=!!(document.fullscreenElement||document.webkitFullscreenElement||document.webkitIsFullScreen);$("fullscreen").hidden=active;if(!active)$("fullscreen").focus();}
document.addEventListener("fullscreenchange",syncFullscreen);document.addEventListener("webkitfullscreenchange",syncFullscreen);
async function tick(){
 if(busy)return;busy=true;
 try{
  if(!token)await create();
  const r=await call("/estado");
  if(r.status===401){token="";try{localStorage.removeItem(key);}catch{}clear();reportVersion=null;banner("");return;}
  if(!r.ok)throw Error("Servidor indisponível (HTTP "+r.status+").");
  const d=await r.json();if(needsReload(d))return;
  $("retry").hidden=true;$("pin").textContent=d.pin||"";$("message").textContent=d.nome||"Código de conexão da TV";$("hint").textContent=d.nome?"TV conectada · aguardando transmissão":"Informe o PIN no painel Marketing. Válido por cinco minutos.";
  if(d.estado==="play"&&d.nome){
   if(version!==d.versao||(reportState==="erro"&&Date.now()-failedAt>12000)){
    reportVersion=d.versao;status("carregando");await report(true);
    const config=d.config||{};
    if(d.tipo==="mp4"){loadVideo(d.midia,config);}
    else{const c=await call("/conteudo");if(!c.ok)throw Error("Apresentação indisponível (HTTP "+c.status+").");video.hidden=true;video.pause();video.removeAttribute("src");await loadScreen(isolated(await c.text(),config));status("html_carregado");banner("");}
    version=d.versao;
   }
   $("waiting").hidden=true;$("screen").hidden=d.tipo==="mp4";video.hidden=d.tipo!=="mp4";
   if(reportState==="reproduzindo"||reportState==="html_carregado"||reportState==="concluido")await acknowledge(d);
  }else{if(version!==null||$("waiting").hidden)clear();reportVersion=d.versao;status("espera");banner("");await acknowledge(d);}
  if(d.nome)await report();
 }catch(e){const detail=e&&e.message==="Failed to fetch"?"Falha de comunicação com o servidor.":String(e.message||"Conexão indisponível.");if(version===null){$("message").textContent=detail;$("hint").textContent="Tentando reconectar automaticamente.";$("retry").hidden=false;}else{banner(detail+" Mantendo a apresentação, quando possível.");}if(reportState!=="reproduzindo"&&reportState!=="html_carregado"){status("erro",detail);failedAt=Date.now();await report(true);}}
 finally{busy=false;}
}
$("retry").onclick=tick; $("fullscreen").focus();tick();setInterval(tick,3000);
