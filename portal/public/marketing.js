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

const el=id=>document.getElementById(id), base="/colaborador/api/marketing";
const defaults=["Fotos para o site","Programação do site","Arquivos HTML","Logos da empresa"];
let departments=[],department=null,currentFolder=null,content={folders:[],files:[]},sequence=0;
function tag(type,value){const n=document.createElement(type);n.textContent=value;return n;}
async function api(path="",options={}){
  const r=await fetch(base+"/"+path,{...options,cache:"no-store",headers:{"X-Portal":"1",...options.headers}});
  if(r.status===403 && options.method==="DELETE"){throw Error(exclusaoNegada(path.includes("/arquivo/") ? "esse documento" : path.includes("/pastas/") ? "essa pasta" : "esse departamento"));}
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro || "Não foi possível acessar o Marketing.");
  return r.json();
}
const normalize=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function failure(error){el("status").textContent=error.message;el("retry").hidden=false;}
let previewRequests=new AbortController();
function staticPage(html){
  const template=document.createElement("template");
  template.innerHTML=html;
  template.content.querySelectorAll("script,meta,base,link,iframe,frame,object,embed,portal,template,foreignObject,form,animate,set,animateTransform").forEach(n=>{
    if(n.localName==="form")n.replaceWith(...n.childNodes);
    else n.remove();
  });
  for(const n of template.content.querySelectorAll("*")){
    for(const a of [...n.attributes]){
      const key=a.name.toLowerCase();
      if(key.startsWith("on") || ["href","xlink:href","action","formaction","srcset","autofocus","tabindex","target","is"].includes(key) && !(key.endsWith("href")&&a.value.startsWith("#")))n.removeAttribute(a.name);
    }
  }
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"><style>html{background:white}</style>`+template.innerHTML;
}
function frame(title,doc){
  const f=document.createElement("iframe");
  f.title=title;f.setAttribute("sandbox","");f.referrerPolicy="no-referrer";f.tabIndex=-1;f.srcdoc=doc;return f;
}
const thumbnails=new IntersectionObserver(changes=>{
  for(const {target,isIntersecting} of changes)if(isIntersecting){
    thumbnails.unobserve(target);target.loadPreview();
  }
});

async function refreshFiles(d){
  const result=await api(d.id);
  if(department?.id===d.id){content=result;render();}
}

function renameItem(item,path,after){
  const name=prompt("Novo nome:",item.name);
  if(name===null||!name.trim()||name.trim()===item.name)return;
  return api(path,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({nome:name.trim()})}).then(after);
}
function containerOptions(item,path,after,kind){
  const menu=tag("details","");menu.className="assetOptions";
  const summary=tag("summary","⋯");summary.setAttribute("aria-label","Opções de "+item.name);menu.append(summary);
  const actions=tag("div","");actions.className="assetActions";menu.append(actions);
  for(const [label,fn] of [["Renomear",()=>renameItem(item,path,after)],["Excluir",async()=>{
    if(!rights.excluir){exclusaoNegada(kind==="pasta"?"essa pasta":"esse departamento");return;}
    if(!confirm("Enviar "+kind+" "+item.name+" e seu conteúdo para a lixeira do Google Drive?"))return;
    await api(path,{method:"DELETE"});await after();
  }]]){
    if(label==="Renomear" && !rights.editar)continue;
    const b=tag("button",label);b.type="button";b.onclick=()=>{menu.open=false;Promise.resolve().then(fn).catch(failure);};actions.append(b);
  }
  menu.hidden=!actions.childElementCount;
  return menu;
}
function fileOptions(file){
  const d=department,path=d.id+"/arquivo/"+file.id;
  const menu=document.createElement("details");menu.className="assetOptions";
  const summary=tag("summary","⋯");summary.setAttribute("aria-label","Opções de "+file.name);menu.append(summary);
  const actions=tag("div","");actions.className="assetActions";menu.append(actions);
  function action(label,fn){const b=tag("button",label);b.type="button";b.onclick=()=>{menu.open=false;Promise.resolve().then(fn).catch(failure);};actions.append(b);}
  function update(){
    const input=document.createElement("input");input.type="file";input.required=true;
    el("formTitle").textContent="Atualizar "+file.name;
    el("label").textContent="Nova versão (até 25 MB)";el("label").append(input);
    el("confirm").textContent="Atualizar";
    submit=async()=>{
      const f=input.files[0];if(!f?.size||f.size>25*1024*1024)throw Error("Escolha um arquivo de até 25 MB.");
      const data=new FormData();data.append("arquivo",f);
      await api(path+"/versoes",{method:"POST",body:data});
      el("dialog").close();await refreshFiles(d);el("status").textContent="Nova versão salva. Histórico preservado.";
    };
    el("dialog").showModal();
  }
  if(rights.editar)action("Renomear",()=>renameItem(file,path,()=>refreshFiles(d)));
  if(rights.editar)action("Atualizar documento",update);
  action("Histórico de versões",async()=>{
    const viewer=el("viewer"),body=el("viewerBody");
    el("viewerName").textContent="Histórico · "+file.name;body.textContent="Carregando…";viewer.showModal();
    try{
      const versions=await api(path+"/versoes");body.replaceChildren();
      versions.reverse().forEach((v,i)=>{
        const line=tag("div","");line.className="versionRow";
        const info=tag("div","");info.append(tag("strong","Versão "+(versions.length-i)+(i===0?" · Atual":"")),tag("small",new Date(v.modifiedTime).toLocaleString("pt-BR")+" · "+Math.ceil(Number(v.size||0)/1024)+" KB"+(v.lastModifyingUser?.displayName?" · "+v.lastModifyingUser.displayName:"")));
        const link=tag("a","Baixar");link.href=base+"/"+path+"/versoes/"+encodeURIComponent(v.id);link.download=file.name;
        line.append(info,link);
        if(rights.editar && i!==0){const restore=tag("button","Restaurar");restore.onclick=async()=>{
          if(!confirm("Restaurar esta versão como uma nova atualização?"))return;
          restore.disabled=true;
          try{const response=await fetch(link.href);if(!response.ok)throw Error("Não foi possível baixar a versão.");const data=new FormData();data.append("arquivo",await response.blob(),file.name);await api(path+"/versoes",{method:"POST",body:data});viewer.close();await refreshFiles(d);el("status").textContent="Versão restaurada.";}catch(e){alert(e.message);}finally{restore.disabled=false;}
        };line.append(restore);}
        body.append(line);
      });
      if(!versions.length)body.textContent="Nenhuma revisão disponível.";
    }catch(e){body.textContent=e.message;}
  });
  action("Excluir arquivo",async()=>{
    if(!rights.excluir){exclusaoNegada();return;}
    if(!confirm("Enviar "+file.name+" e seu histórico para a lixeira do Google Drive?"))return;
    await api(path,{method:"DELETE"});await refreshFiles(d);el("status").textContent="Arquivo enviado à lixeira.";
  });
  return menu;
}
function fileCard(file){
  const row=tag("article","");row.className="asset";
  const url=base+"/"+department.id+"/arquivo/"+file.id;
  const html=/\.html?$/i.test(file.name)||file.mimeType==="text/html";
  const tile=tag(html?"button":"div",html?"HTML":file.name.split(".").pop().toUpperCase());
  tile.className="assetPreview";
  if(html){
    let pending;
    const signal=previewRequests.signal;
    const documentText=()=>pending??=(async()=>{
      const response=await fetch(url,{signal,cache:"no-store"});
      if(!response.ok)throw Error("Não foi possível carregar a prévia.");
      return staticPage(await response.text());
    })().catch(e=>{pending=null;throw e;});
    tile.setAttribute("aria-label","Visualizar "+file.name);
    tile.loadPreview=async()=>{
      try{
        const doc=await documentText();
        if(tile.isConnected)tile.replaceChildren(frame(file.name,doc));
      }catch{tile.textContent="Prévia indisponível";}
    };
    thumbnails.observe(tile);
    tile.onclick=async()=>{
      const body=el("viewerBody"),viewer=el("viewer");
      el("viewerName").textContent=file.name;body.textContent="Carregando prévia…";viewer.showModal();
      try{const doc=await documentText();if(viewer.open&&el("viewerName").textContent===file.name)body.replaceChildren(frame(file.name,doc));}
      catch{body.textContent="Prévia indisponível. Você pode baixar o arquivo original.";}
    };
  }
  const link=tag("a","Baixar");link.href=url;link.download=file.name;
  row.append(fileOptions(file),tile,tag("strong",file.name),tag("small",Math.ceil(Number(file.size||0)/1024)+" KB · "+new Date(file.modifiedTime).toLocaleString("pt-BR")),link);
  return row;
}
el("closeViewer").onclick=()=>el("viewer").close();
el("viewer").onclose=()=>el("viewerBody").replaceChildren();
function render(){
  const filter=normalize(el("search").value.trim());
  el("departments").replaceChildren(...departments.map(d=>{
    const b=tag("button","▱　"+d.name);b.setAttribute("aria-current",d.id===department?.id);
    b.onclick=()=>select(d).catch(failure);const wrap=tag("div","");wrap.className="deptTile";wrap.append(b,containerOptions(d,d.id,()=>load(department?.id),"departamento"));return wrap;
  }));
  el("deptCount").textContent=departments.length;el("fileCount").textContent=content.files.length;el("folderCount").textContent=content.folders.length;
  el("location").textContent=currentFolder?.name || department?.name || "Departamentos";
  el("back").hidden=!currentFolder;
  el("cards").replaceChildren();
  if(!currentFolder){
    for(const f of content.folders.filter(f=>normalize(f.name).includes(filter))){
      const index=defaults.indexOf(f.name),b=tag("button","");
      b.className="card cover"+index;b.append(tag("i",index<0?"📁":""),tag("span","📁　"+f.name));
      b.onclick=()=>{currentFolder=f;el("search").value="";render();};const wrap=tag("div","");wrap.className="folderTile";const d=department;wrap.append(b,containerOptions(f,d.id+"/pastas/"+f.id,()=>refreshFiles(d),"pasta"));el("cards").append(wrap);
    }
  }
  const files=content.files.filter(f=>(!currentFolder||f.parent===currentFolder.id)&&normalize(f.name).includes(filter));
  el("listTitle").textContent=currentFolder?"Arquivos da pasta":filter?"Arquivos encontrados":"Arquivos recentes";
  thumbnails.disconnect();
  previewRequests.abort();
  previewRequests=new AbortController();
  el("files").replaceChildren(...files.map(fileCard));
  if(!files.length)el("files").textContent=filter?"Nenhum arquivo encontrado.":"Nenhum arquivo enviado.";
}
async function select(d){
  const request=++sequence;department=d;currentFolder=null;content={folders:[],files:[]};el("search").value="";render();
  const result=await api(d.id);if(sequence!==request)return;
  content=result;content.folders.sort((a,b)=>(defaults.includes(a.name)?defaults.indexOf(a.name):99)-(defaults.includes(b.name)?defaults.indexOf(b.name):99)||a.name.localeCompare(b.name));
  render();
}
let rights={criar:false,editar:false,excluir:false};
async function load(chosen){
  rights=await api("permissoes-acoes");
  for(const id of ["createDept","newFolder","send"])el(id).hidden=!rights.criar;
  departments=await api();el("drive").textContent="Google Drive conectado";el("drive").dataset.up="true";el("retry").hidden=true;el("status").textContent="";
  const d=departments.find(d=>d.id===chosen)||departments.find(d=>d.name==="Site e conteúdo")||departments[0];
  if(d)await select(d);
}
el("retry").onclick=()=>load(department?.id).catch(failure);
el("back").onclick=()=>{currentFolder=null;el("search").value="";render();};
el("search").oninput=render;
let submit;
function editor(mode){
  if(mode!=="dept"&&!department)return;
  const d=department,f=currentFolder;
  const label=el("label"),input=document.createElement("input");
  const upload=mode==="upload";
  el("formTitle").textContent=upload?"Enviar arquivos":mode==="dept"?"Criar departamento":"Nova pasta";
  label.textContent=upload?"Arquivos (até 25 MB cada)":"Nome";label.append(input);
  input.required=true;input.type=upload?"file":"text";input.multiple=upload;input.maxLength=120;
  let destination;
  if(upload){
    destination=document.createElement("select");destination.setAttribute("aria-label","Pasta de destino");
    destination.append(new Option(d.name,d.id),...content.folders.map(folder=>new Option(folder.name,folder.id)));
    destination.value=f?.id||d.id;label.prepend(destination);
  }
  let sent=0;input.onchange=()=>{sent=0;};
  submit=async()=>{
    if(upload){
      const files=Array.from(input.files);
      if(files.some(file=>file.size===0||file.size>25*1024*1024))throw Error("Cada arquivo deve ter conteúdo e até 25 MB.");
      for(;sent<files.length;sent++){
        const data=new FormData();data.append("arquivo",files[sent]);
        el("confirm").textContent="Enviando "+(sent+1)+"/"+files.length;
        await api(d.id+"/enviar/"+destination.value,{method:"POST",body:data});
      }
    }else{
      const result=await api(mode==="dept"?"":d.id+"/pastas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nome:input.value.trim()})});
      if(mode==="dept"){el("dialog").close();await load(result.id);return;}
    }
    el("dialog").close();await select(d);
    if(upload){currentFolder=content.folders.find(x=>x.id===destination.value)||null;render();}
    el("status").textContent=upload?"Arquivos salvos no Google Drive.":"Pasta criada.";
  };
  el("confirm").textContent=upload?"Enviar":"Criar";el("dialog").showModal();input.focus();
}
el("createDept").onclick=()=>editor("dept");el("newFolder").onclick=()=>editor("folder");el("send").onclick=()=>editor("upload");
el("cancel").onclick=()=>el("dialog").close();
el("form").onsubmit=async e=>{
  e.preventDefault();const controls=[...el("form").elements];controls.forEach(c=>c.disabled=true);
  try{await submit();}catch(error){if(el("dialog").open)alert(error.message);else failure(error);}
  finally{controls.forEach(c=>c.disabled=false);el("confirm").textContent="Salvar";}
};
load().catch(error=>{el("drive").textContent="Drive indisponível";failure(error);});
