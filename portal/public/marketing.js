"use strict";
const el=id=>document.getElementById(id), base="/colaborador/api/marketing";
const defaults=["Fotos para o site","Programação do site","Arquivos HTML","Logos da empresa"];
let departments=[],department=null,currentFolder=null,content={folders:[],files:[]},sequence=0;
function tag(type,value){const n=document.createElement(type);n.textContent=value;return n;}
async function api(path="",options={}){
  const r=await fetch(base+"/"+path,{...options,cache:"no-store",headers:{"X-Portal":"1",...options.headers}});
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro || "Não foi possível acessar o Marketing.");
  return r.json();
}
const normalize=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function failure(error){el("status").textContent=error.message;el("retry").hidden=false;}
function render(){
  const filter=normalize(el("search").value.trim());
  el("departments").replaceChildren(...departments.map(d=>{
    const b=tag("button","▱　"+d.name);b.setAttribute("aria-current",d.id===department?.id);
    b.onclick=()=>select(d).catch(failure);return b;
  }));
  el("location").textContent=currentFolder?.name || department?.name || "Departamentos";
  el("back").hidden=!currentFolder;
  el("cards").replaceChildren();
  if(!currentFolder){
    for(const f of content.folders.filter(f=>normalize(f.name).includes(filter))){
      const index=defaults.indexOf(f.name),b=tag("button","");
      b.className="card cover"+index;b.append(tag("i",index<0?"📁":""),tag("span","📁　"+f.name));
      b.onclick=()=>{currentFolder=f;el("search").value="";render();};el("cards").append(b);
    }
  }
  const files=content.files.filter(f=>(!currentFolder||f.parent===currentFolder.id)&&normalize(f.name).includes(filter));
  el("listTitle").textContent=currentFolder?"Arquivos da pasta":filter?"Arquivos encontrados":"Arquivos recentes";
  el("files").replaceChildren(...files.map(f=>{
    const row=tag("div","");row.className="file";const a=tag("a",f.name);
    a.href=base+"/"+department.id+"/arquivo/"+f.id;a.download=f.name;
    row.append(a,tag("small",f.name.includes(".")?f.name.split(".").pop().toUpperCase():"Arquivo"),tag("small",Math.ceil(Number(f.size||0)/1024)+" KB"),tag("small",new Date(f.modifiedTime).toLocaleString("pt-BR")));return row;
  }));
  if(!files.length)el("files").textContent=filter?"Nenhum arquivo encontrado.":"Nenhum arquivo enviado.";
}
async function select(d){
  const request=++sequence;department=d;currentFolder=null;content={folders:[],files:[]};el("search").value="";render();
  const result=await api(d.id);if(sequence!==request)return;
  content=result;content.folders.sort((a,b)=>(defaults.includes(a.name)?defaults.indexOf(a.name):99)-(defaults.includes(b.name)?defaults.indexOf(b.name):99)||a.name.localeCompare(b.name));
  render();
}
async function load(chosen){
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
