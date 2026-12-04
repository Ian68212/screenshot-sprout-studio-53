"use strict";
function exclusaoNegada(item = "esse documento") {
  const mensagem = "Você não tem permissão para excluir " + item + ".";
  const aviso = document.createElement("dialog");
  aviso.setAttribute("role", "alertdialog");
  aviso.setAttribute("aria-label", mensagem);
  const texto = document.createElement("p");
  texto.textContent = mensagem;
  const fechar = document.createElement("button");
  fechar.textContent = "Entendi";
  fechar.onclick = () => aviso.close();
  aviso.addEventListener("close", () => aviso.remove(), {once: true});
  aviso.append(texto, fechar);
  document.body.append(aviso);
  aviso.showModal();
  return mensagem;
}

const $=id=>document.getElementById(id),base="/colaborador/api/documentos-empresa";
let state={folders:[],docs:[],level:"read"},selected=null,objectUrl;
const node=(t,s)=>{const n=document.createElement(t);n.textContent=s||"";return n;};
async function api(p="",o={}){const r=await fetch(base+p,{...o,cache:"no-store",headers:{"X-Portal":"1",...o.headers}});if(r.status===403 && o.method==="DELETE"){throw Error(exclusaoNegada(p.startsWith("/folders/") ? "essa pasta" : "esse documento"));}if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Operação não autorizada ou indisponível.");return r.json();}
const json=(method,data)=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
function button(s,f){const b=node("button",s);b.type="button";b.onclick=()=>Promise.resolve().then(f).catch(e=>$("status").textContent=e.message);return b;}
const write=()=>state.level!=="read";
function active(id){let seen=new Set();while(id){const f=state.folders.find(x=>String(x.id)===String(id));if(!f||f.deleted_at||seen.has(String(id)))return false;seen.add(String(id));id=f.parent_id;}return true;}
const live=d=>!d.deleted_at&&active(d.folder_id);
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
function soon(d){const limit=new Date(Date.now()+30*86400000).toISOString().slice(0,10);return d.validity&&d.validity>=today()&&d.validity<=limit;}
async function load(){state=await api();if(selected&&!active(selected))selected=null;render();}
function modal(title){$("title").textContent=title;$("body").replaceChildren();if(!$("modal").open)$("modal").showModal();return $("body");}
$("close").onclick=()=>$("modal").close();$("modal").onclose=()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;$("body").replaceChildren();};
function editor(title,fields,save){const body=modal(title),form=node("form");for(const [key,label,type,value,required] of fields){const l=node("label",label),i=node(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;i.name=key;if(type!=="file")i.value=value||"";i.required=!!required;l.append(i);form.append(l);}const submit=node("button","Salvar");form.append(submit);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await save(new FormData(form));$("modal").close();await load();}catch(e){alert(e.message);}finally{submit.disabled=false;}};body.append(form);}
function folderEditor(f){editor(f?"Renomear pasta":"Nova categoria ou subpasta",[["name","Nome","text",f?.name,true]],data=>api(f?"/folders/"+f.id:"/folders",json(f?"PATCH":"POST",{name:data.get("name"),parent_id:selected})));}
function docEditor(d){const fields=[["name","Nome","text",d?.name,true],["description","Descrição","textarea",d?.description],["expiry","Validade","date",d?.validity]];if(!d)fields.push(["arquivo","Arquivo (até 25 MB)","file","",true]);editor(d?"Editar documento":"Enviar documento",fields,data=>{if(d)return api("/docs/"+d.id,json("PATCH",Object.fromEntries(data)));if(selected)data.set("folder_id",selected);return api("/docs",{method:"POST",body:data});});}
function versionEditor(d){editor("Nova versão · "+d.name,[["arquivo","Arquivo","file","",true]],data=>api("/docs/"+d.id+"/versions",{method:"POST",body:data}));}
function download(d,v){const a=node("a","Baixar");a.href=base+"/docs/"+d.id+"/download"+(v?"?version="+encodeURIComponent(v):"");a.download=d.name;return a;}
async function preview(d,v){
 const b=modal(d.name);b.textContent="Carregando…";
 const url=base+"/docs/"+d.id+"/preview"+(v?"?version="+encodeURIComponent(v):"");
 const mime=d.mime;
 try{
  if(!["image/png","image/jpeg","image/webp","image/gif","application/pdf"].includes(mime))throw Error("Formato sem prévia segura.");
  const r=await fetch(url,{cache:"no-store",headers:{"X-Portal":"1"}});
  if(!r.ok||r.headers.get("content-type")?.split(";")[0]!==mime)throw Error("Prévia indisponível. Verifique o arquivo ou suas permissões.");
  if(!$( "modal").open||b.textContent!=="Carregando…")return;
  if(r.body)await r.body.cancel();
  b.replaceChildren();
  const n=node(mime==="application/pdf"?"iframe":"img");
  n.src=url;n.title=d.name;n.style.maxWidth="100%";
  if(n.tagName==="IFRAME"){n.style.width="100%";n.style.height="65vh";}else n.onerror=()=>{n.replaceWith(node("p","Não foi possível carregar a imagem."));};
  b.append(n,download(d,v));
 }catch(e){if($("modal").open){b.replaceChildren(node("p",e.message),download(d,v));}}
}
async function history(d){const b=modal("Histórico · "+d.name);const versions=await api("/docs/"+d.id+"/versions");for(const v of versions){const row=node("div");row.className="doc";row.append(node("span",v.filename+" · "+new Date(v.created_at).toLocaleString("pt-BR")+" · usuário "+v.actor+(String(v.id)===String(d.head)?" · Atual":"")),button("Visualizar",()=>preview({...d,mime:v.mime},v.id)),download(d,v.id));if(write()&&String(v.id)!==String(d.head))row.append(button("Restaurar",async()=>{if(confirm("Restaurar como nova versão?")){await api("/docs/"+d.id+"/versions/"+v.id+"/restore",{method:"POST"});$("modal").close();await load();}}));b.append(row);}}
async function permissions(){const b=modal("Permissões individuais");for(const u of await api("/permissions")){const row=node("div");row.className="doc";const s=node("select");for(const [v,t] of [["none","Sem acesso"],["read","Leitura"],["write","Edição"]])s.append(new Option(t,v));s.value=u.level||"none";row.append(node("span",u.nome),s,button("Salvar",()=>api("/permissions/"+u.id,json("PUT",{level:s.value}))));b.append(row);}}
async function trash(path,restore=false){if(!confirm(restore?"Recuperar item?":"Enviar item e conteúdo para a lixeira?"))return;await api(path+(restore?"/restore":""),{method:restore?"POST":"DELETE"});await load();}
const styles={"CNPJ e Cadastro":["#38aaff","▥"],"Contrato Social":["#b478ff","▤"],"Endereço e Imóveis":["#38e5a2","⌖"],"IPTU e Tributos":["#ff9d36","%"],"Certificados Digitais":["#38aaff","◆"],"Licenças e Autorizações":["#c080ff","⚙"],"Alvarás":["#ffd34c","▣"],"Documentos Contábeis":["#38aaff","▥"],"Outros":["#a9b9cc","•••"]};
function folderIcon(f){const [color,symbol]=styles[f.name]||["#38aaff","▤"];const n=node("span",symbol);n.className="folderIcon";n.style.setProperty("--accent",color);return n;}
function countFolder(id){return state.docs.filter(d=>{if(!live(d))return false;let p=d.folder_id;while(p){if(String(p)===String(id))return true;p=state.folders.find(f=>String(f.id)===String(p))?.parent_id;}return false;}).length;}
function render(){const docs=state.docs.filter(live),mode=$("filter").value,query=$("search").value.toLocaleLowerCase();$("metrics").replaceChildren(...[[docs.length,"Documentos"],[state.folders.filter(f=>!f.parent_id&&active(f.id)).length,"Categorias"],[docs.filter(d=>Date.now()-new Date(d.updated_at).getTime()<30*86400000).length,"Atualizados (30 dias)"],[docs.filter(soon).length,"Vencimentos próximos"],[docs.filter(d=>d.validity&&d.validity<today()).length,"Vencidos"]].map(([n,t])=>{const x=node("div");x.className="metric";x.append(node("strong",String(n)),node("span",t));return x;}));
 $("actions").replaceChildren();if(write())$("actions").append(button("＋ Categoria / subpasta",()=>folderEditor()),button("↑ Enviar documento",()=>docEditor()));if(state.level==="admin")$("actions").append(button("Permissões",permissions));const alerts=docs.filter(d=>soon(d)||d.validity&&d.validity<today());$("actions").append(button("🔔 Vencimentos ("+alerts.length+")",()=>{const b=modal("Alertas de validade");for(const d of alerts)b.append(node("p",d.name+" · "+d.validity+(d.validity<today()?" · Vencido":" · Próximo do vencimento")));if(!alerts.length)b.append(node("p","Nenhum vencimento próximo."));}));
 $("folders").replaceChildren(button("Todos os documentos · "+docs.length,()=>{selected=null;render();}));
 const grid=$("folderGrid");grid.replaceChildren();grid.hidden=mode==="trash";
 const roots=state.folders.filter(f=>active(f.id)&&!f.parent_id);
 for(const f of roots){const b=button("",()=>{selected=f.id;render();});b.className="sideFolder"+(String(selected)===String(f.id)?" active":"");b.append(folderIcon(f),node("span",f.name),node("small",String(countFolder(f.id))));$("folders").append(b);}
 for(const f of state.folders.filter(f=>mode==="trash"?f.deleted_at:active(f.id)&&String(f.parent_id||"")===String(selected||""))){const card=node("div");card.className="folderCard";const b=button("",()=>{selected=f.id;render();});b.append(folderIcon(f),node("strong",f.name),node("small",countFolder(f.id)+" documentos"));card.append(b);if(write()){const m=node("details"),s=node("summary","⋯");m.append(s);m.append(...(f.deleted_at?[button("Recuperar",()=>trash("/folders/"+f.id,true))]:[button("Renomear",()=>folderEditor(f)),button("Excluir",()=>trash("/folders/"+f.id))]));card.append(m);}else if(!f.deleted_at){card.append(button("Excluir",()=>exclusaoNegada("essa pasta")));}if(mode==="trash")$("folders").append(card);else grid.append(card);}
 if(selected){const f=state.folders.find(x=>String(x.id)===String(selected));$("folders").prepend(button("← Pasta anterior",()=>{selected=f?.parent_id||null;render();}));}
 $("location").textContent=mode==="trash"?"Lixeira":state.folders.find(f=>String(f.id)===String(selected))?.name||"Todos os documentos";
 $("docs").replaceChildren();for(const d of state.docs.filter(d=>(mode==="trash"?!!d.deleted_at:live(d))&&(mode==="trash"||!selected||String(d.folder_id)===String(selected))&&(d.name+" "+(d.description||"")).toLocaleLowerCase().includes(query)&&(mode!=="favorite"||d.favorite)&&(mode!=="soon"||soon(d))&&(mode!=="expired"||d.validity&&d.validity<today()))){const row=node("div");row.className="doc";const info=node("div");info.append(node("strong",d.name),node("small",(d.validity?"Validade: "+d.validity:"Sem validade")+(d.description?" · "+d.description:"")));row.append(info);if(mode==="trash"){if(write())row.append(button("Recuperar",()=>trash("/docs/"+d.id,true)));}else{row.append(button(d.favorite?"★":"☆",async()=>{await api("/docs/"+d.id+"/favorite",json("POST",{favorite:!d.favorite}));await load();}),button("Visualizar",()=>preview(d)),download(d),button("Histórico",()=>history(d)));if(write())row.append(button("Editar",()=>docEditor(d)),button("Nova versão",()=>versionEditor(d)));row.append(button("Excluir",()=>write()?trash("/docs/"+d.id):exclusaoNegada()));}$("docs").append(row);}
 if(!$("docs").children.length)$("docs").textContent="Nenhum documento encontrado.";
}
$("search").oninput=render;$("filter").onchange=render;load().catch(e=>$("status").textContent=e.message);setInterval(()=>{if(!document.hidden&&!$("modal").open)load().catch(()=>{});},60000);
