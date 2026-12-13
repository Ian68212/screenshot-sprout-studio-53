"use strict";
const $=id=>document.getElementById(id),base="/colaborador/api/tv-publicacoes",key="rp.tv.device";
let token="",version=null,busy=false;try{token=localStorage.getItem(key)||"";}catch{}
let videoUrl=null;
function clear(){version=null;const v=$("videoScreen");v.pause();v.hidden=true;v.removeAttribute("src");v.load();if(videoUrl){URL.revokeObjectURL(videoUrl);videoUrl=null;}$("screen").hidden=true;$("screen").removeAttribute("srcdoc");$("waiting").hidden=false;}
async function call(path,post=false,body){return fetch(base+path,{credentials:"omit",cache:"no-store",headers:{"X-Portal":"1",...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},...(post?{method:"POST",...(body?{body:JSON.stringify(body)}:{})}:{})});}
function needsReload(d){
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
async function loadVideo(response,config){
 const v=$("videoScreen");if(videoUrl)URL.revokeObjectURL(videoUrl);videoUrl=URL.createObjectURL(await response.blob());
 $("screen").hidden=true; $("screen").removeAttribute("srcdoc");v.style.objectFit=config.encaixe==="original"?"contain":"cover";v.loop=Number(config.loop??1)===1;v.muted=true;v.hidden=false;
 await new Promise((resolve,reject)=>{let timer;const clean=()=>{clearTimeout(timer);v.removeEventListener("loadeddata",ready);v.removeEventListener("error",fail);};function ready(){clean();resolve();}function fail(){clean();reject(Error("Não foi possível reproduzir este MP4."));}v.addEventListener("loadeddata",ready,{once:true});v.addEventListener("error",fail,{once:true});timer=setTimeout(fail,30000);v.src=videoUrl;v.load();});
 try{await v.play();}catch{throw Error("Pressione OK no controle para iniciar o vídeo.");}
}
function fullscreen(){
 const e=document.documentElement,fn=e.requestFullscreen||e.webkitRequestFullscreen||e.webkitRequestFullScreen;
 if(!fn){$("fullHint").textContent="Tela cheia não suportada pelo navegador. Use o modo de exibição da TV.";return;}
 try{const result=fn.call(e);if(result&&result.catch)result.catch(()=>{$("fullHint").textContent="O navegador da TV não permitiu tela cheia.";});}catch{$("fullHint").textContent="Tela cheia indisponível.";}
}
$("fullscreen").onclick=fullscreen;
document.addEventListener("keydown",e=>{if(e.key==="Enter"||e.keyCode===13){if(!$("videoScreen").hidden&&$("videoScreen").paused)$("videoScreen").play().catch(()=>{});fullscreen();}});
async function tick(){if(busy)return;busy=true;try{if(!token)await create();const r=await call("/estado");if(r.status===401){token="";try{localStorage.removeItem(key);}catch{}clear();return;}if(!r.ok)throw Error("Conexão indisponível.");const d=await r.json();if(needsReload(d))return;$("retry").hidden=true;$("pin").textContent=d.pin||"";$("message").textContent=d.nome||"Código de conexão da TV";$("hint").textContent=d.nome?"TV conectada · aguardando transmissão":"Informe o PIN no painel Marketing. Válido por cinco minutos.";if(d.estado==="play"&&d.nome){if(version!==d.versao){const c=await call("/conteudo");if(!c.ok)throw Error("Apresentação indisponível.");const config=d.config||{};if(d.tipo==="mp4"){await loadVideo(c,config);}else{const v=$("videoScreen");v.pause();v.hidden=true;v.removeAttribute("src");if(videoUrl){URL.revokeObjectURL(videoUrl);videoUrl=null;}await loadScreen(isolated(await c.text(),config));}version=d.versao;}$("waiting").hidden=true;$("screen").hidden=d.tipo==="mp4";$("videoScreen").hidden=d.tipo!=="mp4";}else clear();await acknowledge(d);}catch(e){clear();$("message").textContent=e.message;$("hint").textContent="Tentando reconectar automaticamente.";$("retry").hidden=false;}finally{busy=false;}}
$("retry").onclick=tick;tick();setInterval(tick,3000);
