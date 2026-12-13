(()=>{"use strict";
const dias=["Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"];
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(label,fn,cls)=>{const b=el("button",label,cls);b.type="button";b.onclick=fn;return b;};
const money=x=>Number(x).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
window.AlimentacaoSemanal={mount(host,{request,onChange,editar=false})=>{
 let data=null,day=null,busy=false,alive=true,urls=[];
 const status=el("p","","rp-catalog-status");status.setAttribute("role","status");
 const error=e=>status.textContent=e.message||String(e);
 const clearPhotos=()=>{for(const u of urls)URL.revokeObjectURL(u);urls=[];};
 async function refresh(){data=await request("");if(day===null)day=(new Date(data.dia+"T12:00:00Z").getUTCDay()+6)%7;if(host.isConnected&&alive)render();}
 async function act(fn){if(busy)return;busy=true;status.textContent="Salvando…";try{await fn();await refresh();status.textContent="Alterações salvas.";await onChange?.();}catch(e){error(e);}finally{busy=false;}}
 function form(m){
 const dialog=el("dialog",null,"rp-meal-dialog"),f=el("form");dialog.append(f);f.append(el("h3",m?"Editar refeição":"Cadastrar refeição"));
 function input(name,label,type,value){const l=el("label",label),i=el(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;i.name=name;if(type!=="file")i.value=value||"";l.append(i);f.append(l);return i;}
 input("nome","Nome do prato","text",m?.nome).required=true;input("descricao","Descrição","textarea",m?.descricao);
 const p=input("preco","Preço (R$)","number",m?.preco);p.min=".01";p.step=".01";p.required=true;
 input("foto","Foto do prato (opcional)","file").accept="image/jpeg,image/png,image/webp";
 const controls=el("div",null,"rp-catalog-controls"),save=el("button","Salvar refeição","primary");save.type="submit";controls.append(btn("Cancelar",()=>dialog.close()),save);f.append(controls);
 const feedback=el("p");feedback.setAttribute("role","status");f.append(feedback);
 f.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;save.disabled=true;try{await request(m?"refeicoes/"+m.id+"/editar":"refeicoes",new FormData(f));dialog.close();await refresh();await onChange?.();}catch(err){feedback.textContent=err.message;}finally{busy=false;save.disabled=false;}};
 dialog.addEventListener("close",()=>dialog.remove(),{once:true});host.append(dialog);dialog.showModal();
 }
 function render(){
 clearPhotos();host.replaceChildren();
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
 const tabs=el("div",null,"rp-week-tabs");dias.forEach((d,i)=>{const b=btn(d,()=>{day=i;render();});b.setAttribute("aria-pressed",String(day===i));tabs.append(b);});host.append(tabs);
 const controls=el("div",null,"rp-catalog-controls"),save=btn("Salvar "+dias[day],()=>{const opcoes=[...list.querySelectorAll("input[type=checkbox]:checked")].map(c=>({refeicaoId:c.value,hora:c.closest(".rp-week-row").querySelector("input[type=time]").value}));act(()=>request("semana",{semana:day,opcoes}));},"primary");
 controls.append(el("small","Repete toda "+dias[day].toLowerCase()+". Horário por prato."),save);host.append(controls);
 const list=el("div",null,"rp-week-list"),selected=new Map(data.semana.filter(x=>Number(x.semana)===day).map(x=>[String(x.refeicao_id),x.hora]));
 for(const m of data.refeicoes){
 const row=el("div",null,"rp-week-row"),label=el("label"),check=el("input");check.type="checkbox";check.value=String(m.id);check.checked=selected.has(String(m.id));label.append(check,el("span",m.nome));
 const time=el("input");time.type="time";time.value=selected.get(String(m.id))||"10:00";time.setAttribute("aria-label","Horário limite de "+m.nome);time.disabled=!check.checked;check.onchange=()=>time.disabled=!check.checked;
 row.append(label,time);list.append(row);
 }
 if(!data.refeicoes.length)list.append(el("p","Cadastre os pratos para montar a semana."));host.append(list);
 const today=el("details",null,"rp-today-exceptions");today.append(el("summary","Disponibilidade de hoje · "+data.dia.split("-").reverse().join("/")));
 today.append(el("small","Desative somente hoje, sem mudar a semana. Pedidos confirmados permanecem."));
 for(const m of data.refeicoes){const unavailable=data.indisponiveis.includes(String(m.id)),r=el("div",null,"rp-week-row");r.append(el("span",m.nome),btn(unavailable?"Reativar hoje":"Indisponível hoje",()=>act(()=>request("disponibilidade",{refeicaoId:String(m.id),disponivel:unavailable})),unavailable?"primary":"rp-danger"));today.append(r);}
 host.append(today,status);
 }
 host.replaceChildren(el("p","Consultando cardápio…"),status);refresh().catch(error);
 return ()=>{alive=false;clearPhotos();};
}};
})();
