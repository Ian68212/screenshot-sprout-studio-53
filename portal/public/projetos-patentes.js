(() => {
  const el=id=>document.getElementById(id);
  const root="/colaborador/api/projetos-patentes";
  let token="", revision=0;
  function lock() {
    revision++; token="";
    el("vault").hidden=true; el("gate").hidden=false;
    for(const id of ["unlock","create","add"]) el(id).reset();
    for(const id of ["projects","entries","folder","msg"]) el(id).replaceChildren();
  }
  async function api(path,options={},binary=false) {
    const before=token;
    const response=await fetch(root+path,{...options,cache:"no-store",headers:{"X-Portal":"1","X-Projeto":token,...options.headers}});
    if(before!==token) throw Error("Acesso encerrado.");
    if(!response.ok){
      if(token && [401,403].includes(response.status)) lock();
      const error=await response.json().catch(()=>({}));
      throw Error(error.erro || ([401,403].includes(response.status)?"Desbloqueie o acervo novamente.":"Não foi possível concluir a operação."));
    }
    return binary?response.blob():response.json();
  }
  function run(fn){return async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector("button")||event.currentTarget;
    button.disabled=true; el("msg").textContent="";
    try{await fn(event);}catch(e){el("msg").textContent=e.message;}finally{button.disabled=false;}
  };}
  function json(body){return {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};}
  async function entries(){
    const request=++revision, id=el("projects").value, list=el("entries");
    list.replaceChildren();
    el("folder").textContent=el("projects").selectedOptions[0]?.textContent||"";
    const rows=await api("/"+id+"/itens");
    if(request!==revision) return;
    if(!rows.length) list.textContent="Este projeto ainda está vazio.";
    for(const item of rows){
      const card=document.createElement("article");
      for(const [tag,value] of [["strong",item.nome],["p",item.nota],["small",[item.autor,new Date(item.criado).toLocaleDateString("pt-BR")].filter(Boolean).join(" · ")]]){
        const child=document.createElement(tag);child.textContent=value;card.append(child);
      }
      if(item.arquivo){
        const button=document.createElement("button");button.textContent="Baixar arquivo";button.className="secondary";
        button.onclick=run(async()=>{
          const url=URL.createObjectURL(await api("/arquivo/"+item.id,{},true));
          const a=document.createElement("a");a.href=url;a.download=item.nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        });card.append(document.createElement("br"),button);
      }
      list.append(card);
    }
  }
  async function projects(selected){
    const rows=await api("/");
    el("projects").replaceChildren(...rows.map(p=>new Option(p.nome,p.id)));
    if(selected) el("projects").value=selected;
    await entries();
  }
  el("unlock").onsubmit=run(async()=>{
    token=(await api("/abrir",json({senha:el("unlock").elements.senha.value}))).token;
    el("unlock").reset();await projects();el("gate").hidden=true;el("vault").hidden=false;
  });
  el("create").onsubmit=run(async()=>{
    const result=await api("/",json({nome:el("create").elements.nome.value}));el("create").reset();await projects(result.id);
  });
  el("add").onsubmit=run(async()=>{
    const data=new FormData(el("add")), file=data.get("arquivo");
    if(!file.size)data.delete("arquivo");
    if(file.size>25*1024*1024)throw Error("O arquivo excede 25 MB.");
    if(!file.size && !(data.get("nota").trim() && data.get("nome").trim()))throw Error("Selecione um arquivo ou informe o título e o texto da anotação.");
    await api("/"+el("projects").value+"/itens",{method:"POST",body:data});el("add").reset();await entries();
  });
  el("projects").onchange=()=>entries().catch(e=>el("msg").textContent=e.message);
  el("lock").onclick=lock;
  window.addEventListener("pagehide",lock);
})();
