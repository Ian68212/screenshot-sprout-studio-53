"use strict";

window.iniciarMatriz = function ({people, labels, taskLabels = {}, profiles, rules}) {
  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const choices = { "": "Herdado", none: "Sem acesso", colaborador: "Colaborador", admin: "Administrador" };
  const fallbackGroup={key:"",label:"Acessos rápidos e outros",modules:[]};
  const groups=()=>snapshot?.categorias||[];
  const categories=key=>groups().find(g=>g.modules.includes(key))?.label||fallbackGroup.label;
  const expanded=new Map();
  const groupOpen=g=>expanded.get(g.key||g.label)!==false;
  const categoryOn=g=>!g.key||level(g.key)!=="none";
  const moduleOn=k=>!!snapshot?.ativo&&(level(k)?level(k)!=="none":snapshot.herdados?.[k]===true);
  const categoryKeys=()=>groups().map(g=>g.key);
  const title = key => groups().find(g=>g.key===key)?.label || snapshot?.rotulos[key] || labels[key] || ({contratos:"Contratos",inicio:"Início",propostas:"Propostas comerciais",telefonia:"Telefonia UserVoz"})[key] || key;
  const button = (text, action, cls) => {
    const el = node("button", text, cls);
    el.onclick = action;
    return el;
  };
  const fill = (el, entries) => el.replaceChildren(...entries.map(([value,text]) => new Option(text,value)));
  const [history, save] = document.querySelectorAll("header > button");
  const [catalog, copy, preview] = document.querySelectorAll("section .toolbar:last-child button");
  let person, snapshot, focus, saving = false, generation = 0;
  let changes = {}, selected = new Set();
  const dirty = () => Object.keys(changes).length > 0;
  const leave = () => !saving && (!dirty() || confirm("Descartar alterações pendentes?"));
  const modules = () => (snapshot?.modulos || []).filter(key => !key.startsWith("pedidos."));
  const locked = key => !snapshot || saving || snapshot.somenteConsulta || snapshot.perfil === "admin" || snapshot.protegidos.includes(key);
  const level = key => snapshot.perfil === "admin" ? "admin" : changes[key] ?? snapshot.niveis[key] ?? "";
  const dialog = (caption, content) => {
    $("modalBody").replaceChildren(node("h2", caption), content, button("Fechar", () => $("modal").close()));
    $("modal").showModal();
  };
  function set(key, value) {
    if (locked(key)) return;
    if ((snapshot.niveis[key] ?? "") === value) delete changes[key];
    else changes[key] = value;
  }
  function visible() {
    const terms=$("moduleSearch").value.trim().toLocaleLowerCase().split(/\s+/);
    return modules().filter(key => terms.every(term => (title(key)+" "+categories(key)).toLocaleLowerCase().includes(term)) &&
      (!$("sectorFilter").value || categories(key) === $("sectorFilter").value) &&
      ($("levelFilter").value === "*" || level(key) === $("levelFilter").value));
  }
  function peopleList() {
    const list = people.filter(p => (!$("profileFilter").value || p.setor === $("profileFilter").value) &&
      String(p.nome).toLocaleLowerCase().includes($("personSearch").value.toLocaleLowerCase()));
    $("people").replaceChildren(...list.map(p => {
      const el = button("", () => choose(p), "person" + (person?.id === p.id ? " active" : ""));
      const avatar = node("span", String(p.nome).trim().split(/\s+/).map(s=>s[0]).slice(0,2).join(""), "avatar");
      if (p.foto_url) {
        const img = node("img"); img.alt = ""; img.src = p.foto_url;
        img.onload = () => avatar.replaceChildren(img);
        // Keep initials while the image loads.
      }
      const info = node("span");
      info.append(node("b",p.nome),node("small",[p.cargo,p.setor].filter(Boolean).join(" · ")));
      el.append(avatar, info);
      return el;
    }));
  }
  async function api(id, options = {}) {
    const r = await fetch("/colaborador/api/menu/niveis/" + encodeURIComponent(id), {cache:"no-store", ...options});
    if (!r.ok) throw Error((await r.json().catch(()=>({}))).erro || "Falha na consulta.");
    return r.json();
  }
  async function choose(p) {
    if (!leave()) return;
    const token = ++generation;
    changes = {}; selected.clear(); snapshot = null; person = p; draw();
    $("last").textContent = "Consultando o servidor…";
    try {
      const result = await api(p.id);
      if (token !== generation) return;
      snapshot = result; expanded.clear(); fill($("sectorFilter"),[["","Todas as categorias"],...groups().map(g=>[g.label,g.label]),[fallbackGroup.label,fallbackGroup.label]]); focus = modules()[0]; $("last").textContent = "Dados do servidor"; draw();
    } catch (e) { if (token === generation) $("last").textContent = e.message; }
  }
  function switchFor(key, on, text, action) {
    const el = button("",action,"switch" + (on ? " on" : ""));
    el.setAttribute("role","switch"); el.setAttribute("aria-checked",String(on));
    el.setAttribute("aria-label",text); el.disabled = locked(key); return el;
  }
  const actionNames={configurardocumentos:"Configurar documentos digitais",excluirassinatura:"Excluir assinatura de EPI",fichas:"Consultar fichas individuais de EPI",entregas:"Gerenciar entregas e catálogo de EPI",laudos:"Emitir laudos",garantia:"Decidir garantia",orcamentos:"Autorizar orçamentos",integrar:"Vincular integrações",configurar:"Configurar assistência",exportar:"Exportar relatórios",criar:"Criar",editar:"Editar",excluir:"Excluir"};
  const nomesOS = {
    receber: "Receber equipamentos e abrir OS",
    executar: "Executar serviços e registrar entrega com assinatura",
    orcamento: "Preparar orçamento",
    aprovar: "Aprovar orçamento",
    publicar: "Publicar relatório para o cliente",
    configurar: "Configurar etapas da OS",
    configurarexecucao: "Configurar e criar etapas de execução",
    excluir: "Excluir ordem de serviço"
  };
  function nomeAcao(module, action) {
    return (module === "ordem-servico" && nomesOS[action]) || actionNames[action] || action;
  }
  function actionSwitch(module,action){
    if(module==="tarefas" && snapshot.taskActions?.length){
      const groups={
        criar:["projects.create","tasks.create","tasks.attachments.upload"],
        editar:["projects.edit","tasks.assign","tasks.due","tasks.priority","tasks.checklist","tasks.comment","tasks.recurrence","tasks.status"],
        excluir:["projects.delete","tasks.delete","tasks.attachments.delete"]
      };
      const parent=level(module);
      const available=parent?parent!=="none":snapshot.herdados?.tarefas===true;
      const actions=groups[action];
      if (!actions) return "—";
      const enabled=actions.filter(a=>{
        const value=level("tarefa."+a);
        return available && (parent==="admin" || (value?value!=="none":snapshot.taskDefaults?.[a]===true));
      }).length;
      const on=enabled===actions.length;
      const toggle=switchFor(module,on,nomeAcao(module,action)+" · "+title(module),()=>{
        focus=module;
        for(const a of actions)set("tarefa."+a,on?"none":"colaborador");
        draw();
      });
      toggle.title=enabled+" de "+actions.length+" ações habilitadas. Ajuste cada ação no painel lateral.";
      toggle.disabled ||= !available || parent==="admin";
      return toggle;
    }
    if(!snapshot.actionCatalog?.[module]?.includes(action))return "—";
    const key="acao."+module+"."+action;
    const parent=level(module);
    const available=parent?parent!=="none":snapshot.herdados?.[module]===true;
    const override=level(key);
    const exclusaoEpi=module==="seguranca" && ["excluirassinatura","configurardocumentos"].includes(action);
    const on=available && (exclusaoEpi ? (override?override!=="none":parent==="admin") : parent==="admin" || (override?override!=="none":module==="seguranca"&&["fichas","entregas"].includes(action)?snapshot.gestorSstAnterior:!["assistencia-tecnica","marketing","rh.gerenciar","ordem-servico"].includes(module)));
    const toggle=switchFor(key,on,nomeAcao(module,action)+" · "+title(module),()=>{
      focus=module;
      set(key,on?"none":"colaborador");
      draw();
    });
    toggle.disabled ||= !available || (parent==="admin" && !exclusaoEpi);
    return toggle;
  }
  function draw() {
    const viewport = $("rows").closest(".tablewrap");
    const top = viewport.scrollTop;
    const left = viewport.scrollLeft;
    render();
    viewport.scrollTop = top;
    viewport.scrollLeft = left;
  }
  function render() {
    peopleList();
    save.disabled = !dirty() || saving;
    $("pending").textContent = dirty() ? Object.keys(changes).length + " alterações pendentes" : "Sem alterações pendentes";
    $("mm").textContent = snapshot ? modules().length : "—";
    const catalog = modules();
    const granted = catalog.filter(key => {
      if (!snapshot.ativo) return false;
      const configured = level(key);
      return configured ? configured !== "none" : snapshot.herdados?.[key] === true;
    }).length;
    $("pct").textContent = snapshot ? (catalog.length ? Math.round(100 * granted / catalog.length) : 0) + "%" : "—";
    $("pct").parentElement.title = snapshot ? granted + " de " + catalog.length + " módulos liberados na matriz" : "";
    const list = snapshot ? visible() : [];
    $("all").checked = list.length > 0 && list.every(k=>selected.has(k));
    const moduleRows=list.map(k=>{
      const row = node("tr",undefined,k===focus?"selected":"");
      const check = node("input"); check.type = "checkbox"; check.checked = selected.has(k); check.disabled=locked(k);
      check.ariaLabel = "Selecionar " + title(k); check.onchange=()=>{focus=k;check.checked?selected.add(k):selected.delete(k);draw();};
      const select = node("select"); fill(select,Object.entries(choices)); select.value=level(k); select.disabled=locked(k);
      select.ariaLabel = "Nível de " + title(k); select.onchange=()=>{focus=k;set(k,select.value);draw();};
      for(const item of [check,button(title(k),()=>{focus=k;draw();},"module"),select,...["criar", "editar", "excluir"].map(action=>actionSwitch(k,action)),switchFor(k,level(k)==="admin","Administrar "+title(k),()=>{set(k,level(k)==="admin"?"colaborador":"admin");draw();})]){
        const cell=node("td");cell.append(item);row.append(cell);
      }
      return row;
    });
    const groupedRows=[];
    for(const g of [...groups(),fallbackGroup]){
      const keys=list.filter(k=>categories(k)===g.label);
      if(!keys.length)continue;
      const row=node("tr",undefined,"category-row");
      const cell=node("td");cell.colSpan=7;
      const bar=node("div",undefined,"category-bar");
      const open=groupOpen(g)||!!$("moduleSearch").value.trim();
      const header=button((open?"▾ ":"▸ ")+g.label,()=>{expanded.set(g.key||g.label,!groupOpen(g));draw();},"category-label");
      header.setAttribute("aria-expanded",String(open));bar.append(header);
      const members=modules().filter(k=>categories(k)===g.label);
      const count=members.filter(moduleOn).length;
      bar.append(node("small",count+" de "+members.length+" módulos liberados"));
      if(g.key){
        const on=categoryOn(g);
        const toggle=switchFor(g.key,on,"Exibir categoria "+g.label,()=>{set(g.key,on?"none":"");draw();});
        toggle.title="Ocultar ou mostrar no menu, sem alterar os níveis internos.";
        bar.append(node("small",on?"Exibir":"Oculta"),toggle);
      }
      const deny=button("Bloquear módulos",()=>{
        if(!confirm("Retirar os acessos individuais dos módulos de "+g.label+"?"))return;
        for(const k of members)if(k!=="admin.permissoes"&&!locked(k))set(k,"none");
        draw();
      },"category-bulk");
      deny.disabled=!members.some(k=>k!=="admin.permissoes"&&!locked(k));
      bar.append(deny);cell.append(bar);row.append(cell);groupedRows.push(row);
      if(open)for(const k of keys)groupedRows.push(moduleRows[list.indexOf(k)]);
    }
    $("rows").replaceChildren(...groupedRows);
    $("profileCard").replaceChildren(node("b",person?.nome || "Selecione um colaborador"),node("p",[person?.cargo,person?.setor].filter(Boolean).join(" · ")));
    $("levels").replaceChildren(); $("detail").replaceChildren(); $("origin").textContent=""; $("diag").textContent="";
    if(!snapshot || !focus)return;
    for(const [v,label] of Object.entries(choices)){
      const el=button(label,()=>{set(focus,v);draw();},level(focus)===v?"chosen":"");el.disabled=locked(focus);$("levels").append(el);
    }
    $("detail").append(node("h3",title(focus)));
    const writes = snapshot.actionCatalog?.[focus] || [];
    if (writes.length || (focus === "tarefas" && snapshot.taskActions?.length)) {
      const readOnly = button("Somente visualizar", () => {
        set(focus, "colaborador");
        for (const action of writes) set("acao." + focus + "." + action, "none");
        if (focus === "tarefas") {
          for (const action of snapshot.taskActions) {
            set("tarefa." + action, action === "projects.view" ? "colaborador" : "none");
          }
        }
        if (focus === "central-pedidos") {
          for (const key of snapshot.modulos.filter(key => key.startsWith("pedidos."))) {
            set(key, key === "pedidos.visualizar" ? "colaborador" : "none");
          }
        }
        draw();
      });
      readOnly.disabled = locked(focus) || !snapshot.ativo;
      readOnly.title = "Permitir abrir e consultar. Desativar as ações de alteração deste módulo.";
      $("detail").append(readOnly);
    }
    for(const action of snapshot.actionCatalog?.[focus] || []){
      const row=node("div",undefined,"permission");
      row.append(node("span",nomeAcao(focus,action)),actionSwitch(focus,action));
      $("detail").append(row);
    }
    if(focus==="tarefas"){
      const parent = level(focus);
      const available = parent ? parent !== "none" : snapshot.herdados?.tarefas === true;
      for(const action of snapshot.taskActions || []){
        const key = "tarefa." + action;
        const override = level(key);
        const on = available && (parent === "admin" || (override ? override !== "none" : snapshot.taskDefaults?.[action] === true));
        const label = taskLabels[action] || action;
        const toggle = switchFor(key,on,label,()=>{set(key,on ? "none" : "colaborador");draw();});
        toggle.disabled ||= !available || parent === "admin";
        const entry = node("div",undefined,"permission");
        entry.append(node("span",label),toggle);
        $("detail").append(entry);
      }
    }
    if(focus==="central-pedidos")for(const k of snapshot.modulos.filter(k=>k.startsWith("pedidos."))){
      const entry=node("div",undefined,"permission"),parent=level(focus);
      const on=["colaborador","admin"].includes(parent) && (level(k)?level(k)!=="none":parent==="admin"||k==="pedidos.visualizar") && (k!=="pedidos.integracao"||parent==="admin");
      entry.append(node("span",title(k)),switchFor(k,on,title(k),()=>{set(k,on?"none":"colaborador");draw();}));$("detail").append(entry);
    }
    $("origin").textContent=snapshot.perfil==="admin"?"Administrador geral":Object.hasOwn(changes,focus)?"Alteração pendente":snapshot.niveis[focus]?"Regra individual":"Regra herdada";
    $("diag").textContent="Nível cadastrado. A autorização de cada operação depende das regras do módulo.";
  }
  $("mc").textContent=people.length;
  $("mp").textContent=new Set(people.map(p=>p.perfil).filter(Boolean)).size;
  $("tabs").append(button("Colaboradores",peopleList,"active"),button("Perfis",()=>{if(leave())profiles();}),button("Setores",()=>{if(leave())rules();}));
  if (!profiles) for (const tab of Array.from($("tabs").children).slice(1)) tab.hidden=true;
  if (!rules) $("addEntity").hidden=true;
  $("addEntity").onclick=()=>{if(leave())rules();};
  fill($("profileFilter"),[["","Todos os setores"],...Array.from(new Set(people.map(p=>p.setor).filter(Boolean))).sort().map(v=>[v,v])]);
  fill($("sectorFilter"),[["","Todas as categorias"]]);
  fill($("levelFilter"),[["*","Todos os níveis"],...Object.entries(choices)]);
  fill($("bulk"),Object.entries(choices));
  $("profileFilter").onchange=$("personSearch").oninput=peopleList;
  $("sectorFilter").onchange=$("levelFilter").onchange=$("moduleSearch").oninput=draw;
  const expandAll=button("Expandir categorias",()=>{for(const g of [...groups(),fallbackGroup])expanded.set(g.key||g.label,true);draw();});
  const collapseAll=button("Recolher categorias",()=>{for(const g of [...groups(),fallbackGroup])expanded.set(g.key||g.label,false);draw();});
  $("all").closest(".toolbar").append(expandAll,collapseAll);
  $("all").onchange=()=>{for(const k of visible())if(!locked(k))$("all").checked?selected.add(k):selected.delete(k);draw();};
  document.querySelector("section .primary").onclick=()=>{for(const k of selected)if(k!=="admin.permissoes")set(k,$("bulk").value);draw();};
  catalog.onclick=()=>dialog("Catálogo do servidor",node("p",modules().map(title).join(" · ")));
  preview.textContent="◉ Simular menu"; preview.onclick=()=>{
    if(!snapshot)return;
    const content=node("div");
    content.append(node("p","Prévia das categorias e níveis da matriz. Regras próprias de cada módulo e organização do menu podem restringir a exibição final.","muted"));
    for(const g of [...groups(),fallbackGroup]){
      const keys=modules().filter(k=>categories(k)===g.label&&moduleOn(k));
      if(!categoryOn(g)||!keys.length)continue;
      content.append(node("h3",g.label),node("p",keys.map(title).join(" · ")));
    }
    dialog("Prévia do menu do colaborador",content);
  };
  history.hidden=true;
  copy.onclick=()=>{
    if(!snapshot||locked(focus))return;
    const dest=person.id, box=node("div"), source=node("select");
    fill(source,people.filter(p=>p.id!==dest&&p.perfil!=="admin").map(p=>[p.id,p.nome]));
    box.append(source,button("Visualizar cópia",async()=>{
      try{
        if(!source.value)return;
        const data=await api(source.value);
        if(person.id!==dest || !$("modal").open)return;
        const actionKeys=Object.entries(snapshot.actionCatalog || {}).flatMap(([module,actions])=>actions.map(action=>"acao."+module+"."+action));
        const keys=[...data.modulos,...categoryKeys(),...actionKeys].filter(k=>k!=="admin.permissoes"&&!locked(k)&&level(k)!==(data.niveis[k]??""));
        box.replaceChildren(node("p",keys.map(k=>title(k)+" → "+choices[data.niveis[k]??""]).join(" · ")||"Nenhuma diferença."),button("Aplicar à edição",()=>{for(const k of keys)set(k,data.niveis[k]??"");$("modal").close();draw();}));
      }catch(e){box.append(node("p",e.message));}
    })); dialog("Copiar permissões individuais",box);
  };
  save.onclick=async()=>{
    if(!snapshot||saving||!dirty())return;
    saving=true;draw();
    try{
      const result=await api(person.id,{method:"PUT",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({niveis:changes,anteriores:Object.fromEntries(Object.keys(changes).map(k=>[k,snapshot.niveis[k]??""]))})});
      snapshot.niveis=result.niveis;changes={};$("last").textContent="Alterações salvas no servidor";
    }catch(e){$("last").textContent=e.message;}finally{saving=false;draw();}
  };
  people.length ? choose(people[0]) : draw();
};
