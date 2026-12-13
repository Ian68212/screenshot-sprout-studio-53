(()=>{"use strict";
const dias=["Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"];
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(label,fn,cls)=>{const b=el("button",label,cls);b.type="button";b.onclick=fn;return b;};
const money=x=>Number(x).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
window.AlimentacaoSemanal={mount(host,{request,onChange,editar=false,photoUrl=null,restaurantName="",compact=false,manualMenu=null}){
 let data=null,day=null,busy=false,alive=true,urls=[],activeDialog=null;
 const status=el("p","","rp-catalog-status");status.setAttribute("role","status");
 const error=e=>status.textContent=e.message||String(e);
 const clearPhotos=()=>{for(const u of urls)URL.revokeObjectURL(u);urls=[];};
 async function refresh(){data=await request("");if(day===null)day=(new Date(data.dia+"T12:00:00Z").getUTCDay()+6)%7;if(host.isConnected&&alive)render();}
 async function act(fn){if(busy)return;busy=true;status.textContent="Salvando…";try{await fn();await refresh();status.textContent="Alterações salvas.";await onChange?.();}catch(e){error(e);}finally{busy=false;}}
 function photo(m,container){
 const placeholder=el("span","🍽","rp-photo-placeholder");container.replaceChildren(placeholder);
 if(!Number(m?.tem_foto))return;
 const attach=url=>{if(!alive||!container.isConnected||!container.contains(placeholder))return;const image=el("img");image.src=url;image.alt=m.nome;container.replaceChildren(image);};
 if(photoUrl){attach(photoUrl(m));return;}
 request("refeicoes/"+m.id+"/foto",undefined,true).then(blob=>{if(!alive||!container.isConnected||!container.contains(placeholder))return;const u=URL.createObjectURL(blob);urls.push(u);attach(u);}).catch(()=>{});
 }
 function openDialog(title){
 if(activeDialog?.open)activeDialog.close();
 const dialog=el("dialog",null,"rp-meal-dialog rp-expanded-editor"),heading=el("div",null,"rp-editor-heading"),name=el("h2",title),close=btn("×",()=>{if(!busy)dialog.close();},"rp-editor-close");
 name.id="rp-expanded-editor-title";dialog.setAttribute("aria-labelledby",name.id);close.setAttribute("aria-label","Fechar editor");heading.append(name,close);dialog.append(heading);
 const body=el("div",null,"rp-editor-body");dialog.append(body);host.append(dialog);activeDialog=dialog;
 dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
 dialog.addEventListener("close",()=>{if(activeDialog===dialog)activeDialog=null;dialog.remove();},{once:true});dialog.showModal();
 return {dialog,body};
 }
 function form(m){
 const {dialog,body}=openDialog(m?"Editar refeição":"Cadastrar refeição"),f=el("form",null,"rp-editor-form"),grid=el("div",null,"rp-meal-form-grid"),left=el("div"),right=el("div");body.append(f);f.append(grid);grid.append(left,right);
 function input(parent,name,label,type,value){const l=el("label",label),i=el(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;i.name=name;if(type!=="file")i.value=value||"";l.append(i);parent.append(l);return i;}
 const name=input(right,"nome","Nome do prato","text",m?.nome);name.required=true;name.maxLength=180;
 const desc=input(right,"descricao","Descrição","textarea",m?.descricao);desc.maxLength=4000;desc.rows=5;
 const p=input(right,"preco","Preço (R$)","number",m?.preco);p.min=".01";p.step=".01";p.required=true;
 const preview=el("div",null,"rp-editor-photo");left.append(preview);photo(m,preview);
 const file=input(left,"foto","Foto do prato (opcional)","file");file.accept="image/jpeg,image/png,image/webp";
 let localUrl=null;file.onchange=()=>{if(localUrl)URL.revokeObjectURL(localUrl);localUrl=null;if(!file.files[0]){photo(m,preview);return;}if(file.files[0].size>5*1024*1024){file.value="";feedback.textContent="Foto acima de 5 MB.";photo(m,preview);return;}localUrl=URL.createObjectURL(file.files[0]);const image=el("img");image.src=localUrl;image.alt="Prévia da foto";preview.replaceChildren(image);};
 dialog.addEventListener("close",()=>{if(localUrl)URL.revokeObjectURL(localUrl);},{once:true});
 const controls=el("div",null,"rp-editor-footer"),save=el("button","Salvar refeição","primary");save.type="submit";controls.append(btn("Cancelar",()=>{if(!busy)dialog.close();}),save);f.append(controls);
 const feedback=el("p");feedback.setAttribute("role","status");f.append(feedback);
 f.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;save.disabled=true;try{await request(m?"refeicoes/"+m.id+"/editar":"refeicoes",new FormData(f));dialog.close();await refresh();await onChange?.();}catch(err){feedback.textContent=err.message;}finally{busy=false;save.disabled=false;}};
 }
 function editDay(index){
 const title="Cardápio de "+dias[index]+(restaurantName?" · "+restaurantName:"");
 const {dialog,body}=openDialog(title);
 body.append(el("p","Selecione os pratos e defina o horário limite de cada um. A programação se repete semanalmente.","rp-editor-note"));
 const search=el("input");search.type="search";search.placeholder="Pesquisar prato";search.setAttribute("aria-label","Pesquisar prato");body.append(search);
 const list=el("div",null,"rp-expanded-week-list"),selected=new Map(data.semana.filter(x=>Number(x.semana)===index).map(x=>[String(x.refeicao_id),x.hora]));
 body.append(list);
 for(const m of data.refeicoes){
 const row=el("div",null,"rp-week-row rp-expanded-week-row"),label=el("label"),check=el("input");check.type="checkbox";check.value=String(m.id);check.checked=selected.has(String(m.id));check.setAttribute("aria-label","Disponibilizar "+m.nome);
 const picture=el("span",null,"rp-mini-meal");label.append(check,picture,el("span",m.nome));row.append(label,el("span",money(m.preco),"rp-week-price"));
 const time=el("input");time.type="time";time.value=selected.get(String(m.id))||"10:00";time.setAttribute("aria-label","Horário limite de "+m.nome);time.disabled=!check.checked;check.onchange=()=>time.disabled=!check.checked;
 row.append(time);row.dataset.search=m.nome.toLocaleLowerCase("pt-BR");list.append(row);photo(m,picture);
 }
 if(!data.refeicoes.length)list.append(el("p","Cadastre os pratos para montar a semana."));
 search.oninput=()=>{const q=search.value.trim().toLocaleLowerCase("pt-BR");for(const row of list.querySelectorAll("[data-search]"))row.hidden=!row.dataset.search.includes(q);};
 const footer=el("div",null,"rp-editor-footer"),feedback=el("p");feedback.setAttribute("role","status");
 const save=btn("Salvar "+dias[index],async()=>{if(busy)return;const opcoes=[...list.querySelectorAll("input[type=checkbox]:checked")].map(c=>({refeicaoId:c.value,hora:c.closest(".rp-week-row").querySelector("input[type=time]").value}));if(opcoes.some(o=>!o.hora)){feedback.textContent="Informe o horário de todos os pratos selecionados.";return;}busy=true;save.disabled=true;try{await request("semana",{semana:index,opcoes});day=index;dialog.close();await refresh();status.textContent="Alterações salvas.";await onChange?.();}catch(e){feedback.textContent=e.message;}finally{busy=false;save.disabled=false;}},"primary");
 footer.append(btn("Cancelar",()=>{if(!busy)dialog.close();}),save);body.append(feedback,footer);
 }
 function openWeekEditor(){
  if(!data){status.textContent="Carregando o cardápio semanal…";return;}
  const {dialog,body}=openDialog("Cardápio semanal"+(restaurantName?" · "+restaurantName:""));
  body.append(el("p","Gerencie os pratos e os horários de cada dia. As alterações feitas aqui atualizam a miniatura do painel.","rp-editor-note"));
  const grid=el("div",null,"rp-week-editor-grid");
  body.append(grid);
  dias.forEach((nome,index)=>{
   const selected=data.semana.filter(x=>Number(x.semana)===index);
   const section=el("section",null,"rp-week-editor-day");
   const header=el("div",null,"rp-week-editor-day-heading");
   header.append(el("strong",nome),btn("Editar dia",()=>editDay(index),"primary"));
   section.append(header);
   if(!selected.length)section.append(el("p","Nenhum prato configurado.","rp-week-editor-empty"));
   else for(const entry of selected){
    const meal=data.refeicoes.find(x=>String(x.id)===String(entry.refeicao_id));
    if(!meal)continue;
    const row=el("div",null,"rp-week-editor-meal");
    row.append(el("span",meal.nome),el("small","Até "+entry.hora));
    section.append(row);
   }
   grid.append(section);
  });
  if(manualMenu){
   const originalParent=manualMenu.parentNode,following=manualMenu.nextSibling,wasHidden=manualMenu.hidden;
   manualMenu.hidden=false;
   manualMenu.open=false;
   manualMenu.classList.add("rp-week-editor-manual");
   body.append(manualMenu);
   dialog.addEventListener("close",()=>{
    manualMenu.classList.remove("rp-week-editor-manual");
    manualMenu.hidden=wasHidden;
    if(originalParent){if(following?.parentNode===originalParent)originalParent.insertBefore(manualMenu,following);else originalParent.append(manualMenu);}
   },{once:true});
  }
 }
 function renderCompact(){
  const grid=el("div",null,"rp-week-mini-grid");
  const today=day;
  dias.forEach((name,index)=>{
   const selected=data.semana.filter(x=>Number(x.semana)===index);
   const cell=el("div",null,"rp-week-mini-day"+(index===today?" current":""));
   const header=el("div",null,"rp-week-mini-heading");
   header.append(el("strong",["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"][index]),el("span",selected.length+" prato"+(selected.length===1?"":"s")));
   cell.append(header);
   if(!selected.length)cell.append(el("span","Não configurado","rp-week-mini-empty"));
   else{
    const first=selected.map(x=>({entry:x,meal:data.refeicoes.find(m=>String(m.id)===String(x.refeicao_id))})).filter(x=>x.meal);
    const value=el("span",first[0]?.meal?.nome||"Prato cadastrado","rp-week-mini-meal");
    value.title=first.map(x=>x.meal.nome+" · até "+x.entry.hora).join("\n");
    cell.append(value);
    cell.append(el("small",first.length>1?"+"+(first.length-1)+" opção"+(first.length===2?"":"ões"):"Até "+(first[0]?.entry.hora||"—")));
   }
   grid.append(cell);
  });
  const footer=el("div",null,"rp-week-mini-footer");
  const total=data.semana.length;
  footer.append(el("span",total+(total===1?" opção":" opções")+" programada"+(total===1?"":"s")+" na semana"));
  footer.append(el("small","Clique no título para editar"));
  host.append(grid,footer,status);
 }
 function render(){
 clearPhotos();host.replaceChildren();
 if(compact){renderCompact();return;}
 if(editar){
 const head=el("div",null,"rp-catalog-controls");head.append(el("h3","Refeições cadastradas"),btn("+ Cadastrar refeição",()=>form(null),"primary"));host.append(head);
 const list=el("div",null,"rp-catalog-list");
 for(const m of data.refeicoes){
 const row=el("div",null,"rp-catalog-row"),img=el("span","🍽","rp-mini-meal"),name=el("span",m.nome),value=el("small",money(m.preco));
 if(Number(m.tem_foto))request("refeicoes/"+m.id+"/foto",undefined,true).then(blob=>{if(!img.isConnected)return;const u=URL.createObjectURL(blob);urls.push(u);const i=el("img");i.src=u;i.alt=m.nome;img.replaceChildren(i);}).catch(()=>{});
 const edit=btn("✎",()=>form(m)),del=btn("Excluir",()=>{if(confirm("Desativar este prato? Os pedidos antigos serão mantidos."))act(()=>request("refeicoes/"+m.id+"/excluir",{}));},"rp-danger");edit.setAttribute("aria-label","Editar "+m.nome);del.setAttribute("aria-label","Excluir "+m.nome);
 row.append(img,name,value,edit,del);list.append(row);
 }
 if(!data.refeicoes.length)list.append(el("p","Nenhum prato cadastrado."));
 host.append(list,el("h3","Cardápio semanal"));
 }
 const tabs=el("div",null,"rp-week-tabs");dias.forEach((d,i)=>{const b=btn(d,()=>editDay(i));b.setAttribute("aria-pressed",String(day===i));tabs.append(b);});host.append(tabs);
 const selected=data.semana.filter(x=>Number(x.semana)===day),summary=el("div",null,"rp-week-preview"),head=el("div",null,"rp-catalog-controls");
 head.append(el("strong",dias[day]+" · "+selected.length+" prato(s)"),btn("Editar dia",()=>editDay(day),"primary"));summary.append(head);
 for(const x of selected){const m=data.refeicoes.find(m=>String(m.id)===String(x.refeicao_id));if(!m)continue;const row=el("div",null,"rp-week-preview-row");row.append(el("span",m.nome),el("small","Até "+x.hora));summary.append(row);}
 if(!selected.length)summary.append(el("small","Nenhum prato programado. Clique em um dia para configurar."));
 host.append(summary);
 const today=el("details",null,"rp-today-exceptions");today.append(el("summary","Disponibilidade de hoje · "+data.dia.split("-").reverse().join("/")));
 today.append(el("small","Desative somente hoje, sem mudar a semana. Pedidos confirmados permanecem."));
 for(const m of data.refeicoes){const unavailable=data.indisponiveis.includes(String(m.id)),r=el("div",null,"rp-week-row");r.append(el("span",m.nome),btn(unavailable?"Reativar hoje":"Indisponível hoje",()=>act(()=>request("disponibilidade",{refeicaoId:String(m.id),disponivel:unavailable})),unavailable?"primary":"rp-danger"));today.append(r);}
 host.append(today,status);
 }
 host.replaceChildren(el("p","Consultando cardápio…"),status);refresh().catch(error);
 const dispose=()=>{alive=false;if(activeDialog?.open)activeDialog.close();clearPhotos();};
 dispose.openEditor=openWeekEditor;
 return dispose;
}};
})();
