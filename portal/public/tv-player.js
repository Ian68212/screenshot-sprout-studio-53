"use strict";
const $=id=>document.getElementById(id),base="/colaborador/api/tv-publicacoes",key="rp.tv.device";
let token="",version=null,busy=false;try{token=localStorage.getItem(key)||"";}catch{}
function clear(){version=null;$("screen").hidden=true;$("screen").removeAttribute("srcdoc");$("waiting").hidden=false;}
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
function isolated(html){const d=document.createElement("template");d.innerHTML=html;d.content.querySelectorAll("base,meta,iframe,frame,object,embed,link,form").forEach(n=>n.remove());const c=document.createElement("meta");c.httpEquiv="Content-Security-Policy";c.content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";return "<!doctype html><html><head>"+c.outerHTML+"</head><body>"+d.innerHTML+"</body></html>";}
async function tick(){if(busy)return;busy=true;try{if(!token)await create();const r=await call("/estado");if(r.status===401){token="";try{localStorage.removeItem(key);}catch{}clear();return;}if(!r.ok)throw Error("Conexão indisponível.");const d=await r.json();if(needsReload(d))return;$("retry").hidden=true;$("pin").textContent=d.pin||"";$("message").textContent=d.nome||"Código de conexão da TV";$("hint").textContent=d.nome?"TV conectada · aguardando transmissão":"Informe o PIN no painel Marketing. Válido por cinco minutos.";if(d.estado==="play"&&d.nome){if(version!==d.versao){const c=await call("/conteudo");if(!c.ok)throw Error("Apresentação indisponível.");await loadScreen(isolated(await c.text()));version=d.versao;}$("waiting").hidden=true;$("screen").hidden=false;}else clear();await acknowledge(d);}catch(e){clear();$("message").textContent=e.message;$("hint").textContent="Tentando reconectar automaticamente.";$("retry").hidden=false;}finally{busy=false;}}
$("retry").onclick=tick;tick();setInterval(tick,3000);
