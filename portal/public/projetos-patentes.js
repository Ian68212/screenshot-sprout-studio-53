(() => {
  const el=id=>document.getElementById(id);
  const root="/colaborador/api/projetos-patentes";
  let token="", revision=0;
  const accessKey=el("accessKey"), reveal=el("revealKey");
  function showKey(visible){
    accessKey.type=visible?"text":"password";
    reveal.setAttribute("aria-pressed",String(visible));
    reveal.setAttribute("aria-label",visible?"Ocultar senha":"Mostrar senha");
  }
  reveal.onclick=()=>showKey(accessKey.type==="password");
  el("unlock").addEventListener("reset",()=>showKey(false));
  const code=id=>"PRJ-"+String(id).padStart(4,"0");
  function drawing(name){
    if(/painel|gabinete|quadro/i.test(name))return "#pp-panel";
    if(/dobra|prensa|dispositivo/i.test(name))return "#pp-press";
    return "#pp-dossier";
  }
  function pane(name){
    el("editInfo").parentElement.hidden=name==="photos";
    el("infoForm").open=false;el("itemForm").open=false;
    document.querySelectorAll("[data-pane]").forEach(button=>{
      const active=button.dataset.pane===name;
      button.setAttribute("aria-pressed",String(active));el(button.dataset.pane).hidden=!active;
    });
  }
  function cards(){
    const select=el("projects"),query=el("ppSearch").value.trim().toLocaleLowerCase("pt-BR");
    const list=el("cards");list.replaceChildren();
    for(const option of select.options){
      if(!(option.text+" "+code(option.value)).toLocaleLowerCase("pt-BR").includes(query))continue;
      const button=node("button","");button.className="pp-card";button.setAttribute("aria-current",String(option.selected));
      const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");icon.setAttribute("class","pp-thumb");icon.setAttribute("aria-hidden","true");
      const use=document.createElementNS(icon.namespaceURI,"use");use.setAttribute("href",drawing(option.text));icon.append(use);
      const title=node("strong",option.text);title.append(node("small",code(option.value)));button.append(icon,title);
      button.onclick=run(async()=>{if(select.value===option.value)return;select.value=option.value;await entries(true);});
      list.append(button);
    }
    if(!list.children.length)list.textContent="Nenhum projeto encontrado.";
  }
  document.querySelectorAll("[data-pane]").forEach(b=>b.onclick=()=>pane(b.dataset.pane));
  el("ppSearch").oninput=cards;
  el("newProject").onclick=()=>{const f=el("newForm");f.hidden=!f.hidden;if(!f.hidden)el("create").elements.nome.focus();};
  el("editInfo").onclick=()=>{el("itemForm").open=false;el("infoForm").open=true;el("info").elements.texto.focus();};
  function editor(isNote){
    const form=el("add");form.reset();el("infoForm").open=false;el("itemForm").open=true;
    form.elements.categoria.value=isNote?"Informação":el("photos").hidden?"Documento":"Foto";
    form.elements.arquivo.required=!isNote;(isNote?form.elements.nome:form.elements.arquivo).focus();
  }
  el("attach").onclick=()=>editor(false);el("note").onclick=()=>editor(true);
  el("renameProject").onclick=()=>{
    el("renameForm").hidden=false;
    const input=el("renameForm").elements.nome;
    input.value=el("projects").selectedOptions[0].text;input.select();input.focus();
  };
  el("cancelRename").onclick=()=>{el("renameForm").hidden=true;};
  el("renameForm").onsubmit=run(async()=>{
    const selected=el("projects").selectedOptions[0];
    const options=json({nome:el("renameForm").elements.nome.value,anterior:selected.text});
    await api("/"+selected.value+"/nome",{...options,method:"PUT"});
    el("ppSearch").value="";await projects(selected.value);
  });
  el("deleteProject").onclick=run(async()=>{
    const selected=el("projects").selectedOptions[0];
    if(!selected||!confirm("Mover o projeto “"+selected.text+"” para Projetos excluídos? Todos os arquivos, fotos, versões e histórico ficarão guardados."))return;
    await api("/"+selected.value+"/arquivar",json({nome:selected.text}));
    el("ppSearch").value="";await projects();if(!el("trashPanel").hidden)await refreshTrash();el("msg").textContent="Projeto movido para Projetos excluídos.";
  });
  async function refreshTrash(){
    const rows=await api("/lixeira");
    const list=el("trashList");
    list.replaceChildren();
    for(const project of rows){
      const row=node("article","");
      row.append(node("strong",project.nome),node("p",date(project.data)+" · "+project.pessoa));
      row.append(action("Restaurar projeto",async()=>{
        await api("/"+project.id+"/restaurar",json({nome:project.nome}));
        el("ppSearch").value="";
        await projects(project.id);
        await refreshTrash();
        el("msg").textContent="Projeto restaurado: "+project.nome;
      }));
      list.append(row);
    }
    if(!rows.length)list.textContent="Nenhum projeto na lixeira.";
  }
  el("trashButton").onclick=run(async()=>{
    const panel=el("trashPanel");
    if(panel.hidden)await refreshTrash();
    panel.hidden=!panel.hidden;
    el("trashButton").setAttribute("aria-expanded",String(!panel.hidden));
  });
  function lock() {
    el("trashPanel").hidden=true;el("trashButton").hidden=true;el("trashButton").setAttribute("aria-expanded","false");el("trashList").replaceChildren();
    clearPhotos();
    el("renameForm").reset();el("renameForm").hidden=true;el("deleteProject").hidden=true;
    el("cards").replaceChildren();el("ppSearch").value="";el("newForm").hidden=true;el("projectCode").textContent="";
    revision++; token="";
    el("vault").hidden=true; el("gate").hidden=false;
    for(const id of ["unlock","create","add","info"]) el(id).reset();
    for(const id of ["projects","entries","folder","msg","gallery","history","description","meta"]) el(id).replaceChildren();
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
    const button=event.currentTarget.querySelector('button[type="submit"]')||event.currentTarget.querySelector("button")||event.currentTarget;
    button.disabled=true; el("msg").textContent="";
    try{await fn(event);}catch(e){el("msg").textContent=e instanceof TypeError?"Falha de conexão. Confira se a alteração foi salva antes de tentar novamente.":e.message;}finally{button.disabled=false;}
  };}
  function json(body){return {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};}
  const date=value=>new Date(value).toLocaleString("pt-BR");
  function node(tag,label){const n=document.createElement(tag);n.textContent=label;return n;}
  function action(label,fn){const b=node("button",label);b.className="secondary";b.onclick=run(fn);return b;}
  async function history(id,request){
    const rows=await api("/"+id+"/historico");
    if(request!==revision)return;
    const creation=rows.find(e=>e.acao==="Projeto criado");
    const latest=rows.find(e=>!["Projeto aberto","Arquivo aberto"].includes(e.acao));
    const stamp=e=>date(e.data)+" · "+(e.pessoa||"Autor não registrado");
    el("meta").textContent=(creation?"Criado em "+stamp(creation):"Criação sem registro anterior")+
      (latest?" | Última alteração: "+stamp(latest):"");
    const desc=rows.find(e=>e.acao==="Informações atualizadas")?.detalhe||"";
    el("description").textContent=desc||"Nenhuma informação técnica cadastrada.";
    if(document.activeElement!==el("info").elements.texto)el("info").elements.texto.value=desc;
    el("history").replaceChildren(...rows.map(e=>node("p",[e.acao,e.detalhe,stamp(e)].filter(Boolean).join(" · "))));
  }
  const previewObserver=new IntersectionObserver(changes=>{
    for(const change of changes){
      if(!change.isIntersecting)continue;
      previewObserver.unobserve(change.target);
      loadPhoto(change.target,change.target.dataset.item,revision);
    }
  });
  function clearPhotos(){
    previewObserver.disconnect();
    el("photoForm").reset();
    el("photoStatus").textContent="";
    el("coverPhoto").hidden=true;
    el("coverPhoto").removeAttribute("src");
    el("heroLabel").textContent="Ilustração técnica";
  }
  async function loadPhoto(image,item,request){
    try{
      const blob=await api("/foto/"+item,{},true);
      if(request!==revision || !image.isConnected)return;
      const url=URL.createObjectURL(blob);
      image.onload=image.onerror=()=>URL.revokeObjectURL(url);
      image.src=url;
      if(image===el("coverPhoto")){
        image.hidden=false;
        el("heroLabel").textContent="Foto principal";
      }
    }catch(error){
      if(request===revision)image.alt="Prévia indisponível. "+error.message;
    }
  }
  el("photoForm").onsubmit=run(async()=>{
    const form=el("photoForm"), id=el("projects").value, file=form.elements.arquivo.files[0];
    const status=el("photoStatus");
    if(file.size>25*1024*1024){status.textContent="Selecione uma foto de até 25 MB.";return;}
    const data=new FormData(form);
    data.set("categoria","Foto");
    status.textContent="Salvando foto…";
    try{
      await api("/"+id+"/itens",{method:"POST",body:data});
    }catch(error){
      if(el("projects").value===id)status.textContent=error instanceof TypeError?"A conexão foi interrompida. Confira a galeria antes de reenviar.":error.message;
      return;
    }
    if(el("projects").value!==id)return;
    try{await entries();}catch(error){
      if(el("projects").value===id)status.textContent="Foto salva. Reabra o projeto para atualizar a galeria.";
      return;
    }
    if(el("projects").value===id)status.textContent="Foto salva.";
  });
  async function entries(visit=false){
    const request=++revision,id=el("projects").value;
    clearPhotos();
    for(const field of ["entries","gallery","meta","description","history"])el(field).replaceChildren();
    el("add").reset();el("info").reset();el("folder").textContent=el("projects").selectedOptions[0]?.textContent||"";
    el("renameForm").hidden=true;cards();el("projectCode").textContent=code(id);
    el("heroUse").setAttribute("href",drawing(el("folder").textContent));
    el("itemForm").open=false;el("infoForm").open=false;
    if(visit)pane("overview");
    if(visit)await api("/"+id+"/visita",json({}));
    const [rows]=await Promise.all([api("/"+id+"/itens"),history(id,request).catch(error=>{
      if(request===revision && token)el("history").textContent="Falha ao carregar o histórico. "+error.message;
    })]);
    if(request!==revision)return;
    for(const item of rows){
      const card=node("article","");
      card.append(node("strong",item.titulo),node("p",item.nota),node("small",item.categoria+" · v"+item.versao+" · "+date(item.criado)+" · "+(item.pessoa||"Autor não registrado")),node("br",""));
      async function open(version,photo=false){
        const blob=await api("/arquivo/"+version.id,{},true);
        if(request!==revision)return;
        if(photo){
          const img=node("img","");img.alt=item.titulo;
          const url=URL.createObjectURL(blob);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;
          card.querySelector("img")?.remove();card.append(img);
        }else{
          const url=URL.createObjectURL(blob),link=node("a","");link.href=url;link.download=version.nome;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }
        await history(id,request);
      }
      if(item.arquivo)card.append(action("Baixar arquivo",()=>open(item)));
      if(item.categoria==="Foto"){
        const image=node("img","");
        image.alt=item.titulo;
        image.dataset.item=item.id;
        card.prepend(image);
        previewObserver.observe(image);
        if(Number(item.principal)){
          card.append(node("strong","Foto principal"));
          loadPhoto(el("coverPhoto"),item.id,request);
        }else card.append(action("Usar como foto principal",async()=>{
          await api("/"+id+"/capa",{...json({item:item.id}),method:"PUT"});
          if(el("projects").value===id)await entries();
        }));
      }
      card.append(action("Nova versão",()=>{
        const form=el("add");form.reset();form.parentElement.open=true;
        form.elements.anterior.value=item.id;form.elements.nome.value=item.titulo;form.elements.nota.value=item.nota||"";
        form.elements.categoria.value=item.categoria;form.elements.arquivo.required=!!item.arquivo;
        el("editing").textContent="Atualizando "+item.titulo+" para v"+(Number(item.versao)+1);
        form.scrollIntoView({block:"center"});form.elements.nome.focus();
      }));
      const versions=node("div","");
      card.append(action("Consultar versões",async()=>{
        const all=await api("/item/"+item.raiz+"/versoes");versions.replaceChildren();
        for(const v of all){const line=node("p","v"+v.versao+" · "+v.titulo+" · "+date(v.criado)+" · "+(v.pessoa||"")+" · "+(v.nota||""));
          if(v.arquivo)line.append(action("Baixar v"+v.versao,()=>open(v)));versions.append(line);}
      }),versions);
      const destinations=[...el("projects").options].filter(o=>o.value!==id);
      if(destinations.length){
        const more=node("details",""),select=node("select","");select.setAttribute("aria-label","Projeto de destino");
        select.append(...destinations.map(o=>new Option(o.text,o.value)));more.append(node("summary","Remanejar para outro projeto"),select,action("Mover item e versões",async()=>{
          await api("/"+id+"/mover",json({raiz:item.raiz,destino:select.value}));await entries();
        }));card.append(more);
      }
      el(item.categoria==="Foto"?"gallery":"entries").append(card);
    }
    if(!el("entries").children.length)el("entries").textContent="Nenhum documento ou anotação.";
    if(!el("gallery").children.length)el("gallery").textContent="Nenhuma foto neste projeto.";
  }
  el("add").onreset=()=>{el("editing").textContent="";el("add").elements.arquivo.required=false;};
  el("info").onsubmit=run(async()=>{
    await api("/"+el("projects").value+"/informacoes",json({texto:el("info").elements.texto.value}));await entries();
  });
  async function projects(selected){
    const rows=await api("/");
    el("projects").replaceChildren(...rows.map(p=>new Option(p.nome,p.id)));
    if(selected) el("projects").value=selected;
    el("projectDetail").hidden=!rows.length;
    if(rows.length)await entries(true);
    else{revision++;cards();el("cards").textContent="Nenhum projeto cadastrado.";for(const field of ["entries","gallery","history","description","folder","meta"])el(field).replaceChildren();}

  }
  el("unlock").onsubmit=run(async()=>{
    const access=await api("/abrir",json({senha:el("unlock").elements.senha.value}));token=access.token;el("deleteProject").hidden=!access.podeExcluir;el("trashButton").hidden=!access.podeExcluir;
    el("unlock").reset();el("gate").hidden=true;el("vault").hidden=false;
    async function carregar(){
      try{await projects(el("projects").value);el("msg").replaceChildren();}
      catch(error){
        if(!token)throw error;
        const retry=node("button","Tentar novamente");
        retry.onclick=run(carregar);
        el("msg").replaceChildren("Falha ao carregar o projeto. "+error.message+" ",retry);
      }
    }
    await carregar();
  });
  el("create").onsubmit=run(async()=>{
    const result=await api("/",json({nome:el("create").elements.nome.value}));el("create").reset();el("newForm").hidden=true;el("ppSearch").value="";await projects(result.id);
  });
  el("add").onsubmit=run(async()=>{
    const data=new FormData(el("add")), file=data.get("arquivo");
    if(!file.size)data.delete("arquivo");
    if(file.size>25*1024*1024)throw Error("O arquivo excede 25 MB.");
    if(!file.size && !(data.get("nota").trim() && data.get("nome").trim()))throw Error("Selecione um arquivo ou informe o título e o texto da anotação.");
    await api("/"+el("projects").value+"/itens",{method:"POST",body:data});el("add").reset();pane(data.get("categoria")==="Foto"?"photos":"entries");await entries();
  });
  el("projects").onchange=()=>entries(true).catch(e=>el("msg").textContent=e.message);
  el("lock").onclick=lock;
  window.addEventListener("pagehide",lock);
})();
