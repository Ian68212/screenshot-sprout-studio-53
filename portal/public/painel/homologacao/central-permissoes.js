"use strict";
(()=>{
const labels={marketing:"Marketing","projetos-patentes":"Projetos e Patentes",documentos:"Documentos",pcp:"PCP",tarefas:"Gestão de Tarefas","gestao-empresarial":"Gestão Empresarial",atendimento:"Central de Atendimento",almoxarifado:"Almoxarifado",qualidade:"Qualidade",rh:"RH",seguranca:"Segurança do Trabalho",comunicados:"Comunicados",treinamentos:"Treinamentos",ferramentas:"Ferramentas",aplicativos:"Aplicativos",contatos:"Contatos",suporte:"Suporte / TI","link.email":"Link rápido: E-mail Corporativo","link.drive":"Link rápido: Google Drive","link.cameras":"Link rápido: Câmeras (iSIC)","link.bling":"Link rápido: Bling (ERP)","admin.visao":"Administração","admin.permissoes":"Permissões de Acesso","admin.organograma":"Organograma","admin.pessoas":"Colaboradores","admin.candidaturas":"Recrutamento","admin.site":"Gerenciador do Site"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let state={regras:[],botoes:Object.keys(labels)},people=[],structure={setores:[],cargos:[]};
const api=async(path,options={})=>{const r=await fetch("/colaborador/api/menu/"+path,{credentials:"same-origin",cache:"no-store",...options});if(!r.ok)throw Error((await r.json().catch(()=>({}))).erro||"Falha "+r.status);return r.json()};
function options(list,id,name){return list.map(x=>'<option value="'+esc(x[id])+'">'+esc(x[name])+'</option>').join("")}
function targets(){
 const scope=document.getElementById("mp-scope").value,el=document.getElementById("mp-target");
 const sets={perfil:[{id:"colaborador",nome:"Colaborador"},{id:"gestor",nome:"Gestor"},{id:"admin",nome:"Administrador"}],setor:structure.setores,cargo:structure.cargos,usuario:people};
 el.innerHTML=options(sets[scope]||[],"id","nome");
 paint();
}
function paint(){
 const scope=document.getElementById("mp-scope")?.value,target=document.getElementById("mp-target")?.value,area=document.getElementById("mp-list");if(!area)return;
 const inherited=scope==="perfil"?"Padrão do perfil":"Herdar regra do nível anterior";
 const selectedUser=people.find(p=>String(p.id)===target);
 const preview=document.getElementById("mp-person-preview");if(preview){preview.hidden=scope!=="usuario"||!selectedUser;preview.replaceChildren();if(!preview.hidden){const avatar=document.createElement("span");avatar.className="mp-avatar";avatar.textContent=String(selectedUser.nome||"").trim().split(/\s+/).slice(0,2).map(n=>n[0]).join("").toUpperCase();try{const url=new URL(selectedUser.foto_url||"",location.origin);if(selectedUser.foto_url&&url.origin===location.origin){const img=document.createElement("img");img.src=url.href;img.alt="";img.onerror=()=>img.remove();avatar.append(img)}}catch{}const info=document.createElement("div");const name=document.createElement("strong");name.textContent=selectedUser.nome;const detail=document.createElement("small");detail.textContent=[selectedUser.cargo,selectedUser.setor].filter(Boolean).join(" · ");info.append(name,detail);preview.append(avatar,info);}}
 const adminTarget=(scope==="perfil"&&target==="admin")||(scope==="usuario"&&selectedUser?.perfil==="admin");
 area.innerHTML='<div class="mp-always">⌂ Início <span>Sempre visível</span></div>'+state.botoes.map(key=>{
 const isAdmin=key.startsWith("admin.");
 const operational=key.startsWith("bling.") || key === "rh.gerenciar";
 if(isAdmin&&!adminTarget&&scope==="usuario"&&["admin.pessoas","admin.organograma","admin.candidaturas"].includes(key))return '<div class="mp-item"><span>'+esc(labels[key])+'</span><button type="button" data-delegated-level>Configurar nível individual</button></div>';
 if(isAdmin&&!adminTarget)return '<div class="mp-item mp-locked"><span>'+esc(state.rotulos?.[key]||labels[key]||key)+'</span><span class="mp-lock">🔒 Exclusivo de administradores</span></div>';
 if(key==="admin.permissoes")return '<div class="mp-item mp-locked"><span>Permissões de Acesso</span><span class="mp-lock">Sempre visível ao administrador</span></div>';
 const found=state.regras.find(r=>r.escopo===scope&&r.alvo===target&&r.botao===key);
 const value=found?(Number(found.permitido)?"sim":"nao"):"herdar";
 return '<label class="mp-item"><span>'+esc(state.rotulos?.[key]||labels[key]||key)+'</span><select data-menu-key="'+esc(key)+'"><option value="herdar" '+(value==="herdar"?"selected":"")+'> '+inherited+' </option><option value="sim" '+(value==="sim"?"selected":"")+'>' + (operational?"Permitir":"Mostrar") + '</option><option value="nao" '+(value==="nao"?"selected":"")+'>' + (operational?"Negar":"Ocultar") + '</option></select></label>';
 }).join("");
 area.querySelectorAll("[data-delegated-level]").forEach(b=>b.onclick=()=>openModuleLevels());
}
async function save(){
 const escopo=document.getElementById("mp-scope").value,alvo=document.getElementById("mp-target").value,status=document.getElementById("mp-status");
 if(!alvo){status.textContent="Selecione um destino válido.";return}
 const botoes={};document.querySelectorAll("[data-menu-key]").forEach(el=>botoes[el.dataset.menuKey]=el.value==="herdar"?null:el.value==="sim");
 status.textContent="Salvando...";
 try{
  await api("regras",{method:"PUT",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({escopo,alvo,botoes})});
  const latest=await api("regras");state=latest;paint();status.textContent="Permissões salvas. O colaborador verá o novo menu ao atualizar a página.";
 }catch(e){status.textContent="Não foi possível salvar: "+e.message}
}

const taskLabels={"projects.view":"Visualizar projetos","projects.create":"Criar projetos","projects.edit":"Editar projetos","projects.archive":"Arquivar e desarquivar projetos","projects.archived.view":"Visualizar projetos arquivados","projects.delete":"Excluir projetos","trash.view":"Visualizar lixeira","trash.restore":"Restaurar projetos e tarefas","tasks.create":"Criar tarefas","tasks.assign":"Delegar tarefas","tasks.due":"Alterar prazos","tasks.priority":"Alterar prioridade","tasks.checklist":"Editar checklist","tasks.comment":"Adicionar comentários","tasks.recurrence":"Configurar recorrência","tasks.delete":"Excluir tarefas","tasks.history":"Visualizar histórico","tasks.status":"Alterar status","tasks.all":"Visualizar todas as tarefas","tasks.attachments.upload":"Anexar documentos","tasks.attachments.delete":"Excluir documentos anexados"};
let customProfiles=[],customAssignments=[];
async function profilesApi(path="",options={}){
 const r=await fetch("/colaborador/api/access-profiles"+path,{credentials:"same-origin",cache:"no-store",...options,headers:{"X-Portal":"1",...(options.headers||{})}});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(data.erro||"Falha "+r.status);
 return data;
}
async function openCustomProfiles(){
 const root=document.getElementById("adminContent");
 root.innerHTML='<div class="mp-wrap"><div class="mp-intro"><h3>Perfis de Acesso Personalizados</h3><p>Crie perfis, defina permissões e vincule colaboradores. O administrador principal permanece protegido.</p></div><div class="mp-controls"><label>Perfil<select id="ap-select"></select></label><button type="button" id="ap-new">+ Novo perfil</button><button type="button" id="ap-back">Voltar aos menus</button></div><div class="mp-controls"><label>Nome<input id="ap-name" maxlength="120" placeholder="Administrador Sênior"></label><label>Descrição<input id="ap-description" maxlength="500"></label><label>Alcance<select id="ap-scope"><option value="own">Minhas tarefas</option><option value="sector">Meu setor</option><option value="all">Todos os projetos</option></select></label><label>Ativo<input id="ap-active" type="checkbox" checked></label></div><div class="mp-list" id="ap-actions"></div><div class="mp-footer"><span id="ap-status">Selecione ou crie um perfil.</span><button id="ap-save" type="button">Salvar perfil</button></div><div class="mp-intro"><h3>Atribuir perfil ao colaborador</h3></div><div class="mp-controls"><label>Colaborador<select id="ap-user"></select></label><label>Perfil<select id="ap-assign-profile"></select></label><button type="button" id="ap-assign">Aplicar ao colaborador</button></div><p class="mp-note">Esta etapa cadastra os perfis e vínculos. As permissões operacionais serão aplicadas às APIs após validação de segurança; a seleção não altera automaticamente o perfil de autenticação existente.</p></div>';
 const $=id=>document.getElementById(id);
 $("ap-back").onclick=()=>window.abrirCentralPermissoes(people,structure);
 $("ap-new").onclick=()=>{$("ap-select").value="";fillProfile()};
 $("ap-select").onchange=fillProfile;
 $("ap-save").onclick=saveProfile;
 $("ap-assign").onclick=assignProfile;
 try{
  const data=await profilesApi();
  customProfiles=data.profiles;customAssignments=data.assignments;
  $("ap-select").innerHTML='<option value="">Novo perfil</option>'+options(customProfiles,"id","name");
  $("ap-user").innerHTML=options(people.filter(p=>p.perfil!=="admin"),"id","nome");
  $("ap-assign-profile").innerHTML='<option value="">Sem perfil personalizado</option>'+options(customProfiles.filter(p=>p.active),"id","name");
  const userSelect=$("ap-user");
  const preview=document.createElement("div");
  preview.setAttribute("aria-live","polite");
  Object.assign(preview.style,{display:"flex",alignItems:"center",gap:"12px",padding:"10px",marginTop:"8px",border:"1px solid #35536e",borderRadius:"10px"});
  userSelect.parentElement.append(preview);
  userSelect.onchange=()=>{
   $("ap-assign-profile").value=String(customAssignments.find(a=>String(a.user_id)===userSelect.value)?.profile_id||"");
   preview.replaceChildren();
   const person=people.find(p=>String(p.id)===userSelect.value&&p.perfil!=="admin");
   preview.style.display=person?"flex":"none";
   if(!person)return;
   const avatar=document.createElement("span");
   Object.assign(avatar.style,{position:"relative",display:"grid",placeItems:"center",width:"48px",height:"48px",flexShrink:"0",borderRadius:"50%",overflow:"hidden",background:"#284c68",color:"#fff",fontWeight:"700"});
   avatar.textContent=String(person.nome||"").trim().split(/\s+/).slice(0,2).map(n=>n[0]||"").join("").toUpperCase();
   try{const url=new URL(person.foto_url||"",location.origin);if(person.foto_url&&url.origin===location.origin){const img=document.createElement("img");img.src=url.href;img.alt="";Object.assign(img.style,{position:"absolute",inset:"0",width:"100%",height:"100%",objectFit:"cover"});img.onerror=()=>img.remove();avatar.append(img)}}catch{}
   const info=document.createElement("div"),name=document.createElement("strong"),detail=document.createElement("small");
   name.textContent=person.nome;detail.textContent=[person.cargo,person.setor].filter(Boolean).join(" · ")||"Colaborador cadastrado";
   detail.style.display="block";info.append(name,detail);preview.append(avatar,info);
  };
  $("ap-actions").innerHTML=data.actions.map(k=>'<label class="mp-item"><span>'+esc(taskLabels[k]||k)+'</span><input type="checkbox" data-ap-action="'+esc(k)+'"></label>').join("");
  fillProfile();$("ap-user").onchange();
 }catch(e){$("ap-status").textContent=e.message}
}
function fillProfile(){
 const $=id=>document.getElementById(id),p=customProfiles.find(p=>String(p.id)===$("ap-select").value);
 $("ap-name").value=p?.name||"";$("ap-description").value=p?.description||"";$("ap-scope").value=p?.scope||"own";$("ap-active").checked=p?!!p.active:true;
 document.querySelectorAll("[data-ap-action]").forEach(el=>el.checked=!!p?.grants?.[el.dataset.apAction]);
}
async function saveProfile(){
 const $=id=>document.getElementById(id),id=$("ap-select").value,grants={};
 document.querySelectorAll("[data-ap-action]").forEach(el=>grants[el.dataset.apAction]=el.checked);
 const body={name:$("ap-name").value,description:$("ap-description").value,scope:$("ap-scope").value,active:$("ap-active").checked,grants};
 try{
  $("ap-status").textContent="Salvando...";
  await profilesApi(id?"/"+id:"",{method:id?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  await openCustomProfiles();
  document.getElementById("ap-status").textContent="Perfil salvo com sucesso.";
 }catch(e){$("ap-status").textContent=e.message}
}
function assignmentNotice(message,success){
 let el=document.getElementById("ap-assignment-notice");
 if(!el){
  el=document.createElement("div");el.id="ap-assignment-notice";el.setAttribute("role","status");el.setAttribute("aria-live","polite");
  Object.assign(el.style,{position:"fixed",right:"24px",bottom:"24px",zIndex:"9999",maxWidth:"440px",padding:"16px 20px",borderRadius:"12px",boxShadow:"0 10px 32px rgba(0,0,0,.3)",fontSize:"14px",fontWeight:"600",lineHeight:"1.5",color:"#fff"});
  document.body.appendChild(el);
 }
 el.style.background=success?"#176e56":"#a32929";el.textContent=message;
 el.hidden=false;
 clearTimeout(assignmentNotice.timer);
 assignmentNotice.timer=setTimeout(()=>{el.hidden=true},6500);
}
async function assignProfile(){
 const $=id=>document.getElementById(id),user=$("ap-user"),profile=$("ap-assign-profile");
 const userId=user.value,profileId=profile.value,userName=user.selectedOptions[0]?.textContent?.trim()||"colaborador";
 const profileName=profile.selectedOptions[0]?.textContent?.trim()||"Sem perfil personalizado";
 if(!userId){assignmentNotice("Selecione um colaborador.",false);return}
 const btn=$("ap-assign");
 btn.disabled=true;btn.textContent="Aplicando...";
 $("ap-status").textContent="Salvando vínculo de "+userName+"...";
 try{
  await profilesApi("/users/"+encodeURIComponent(userId),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({profile_id:profileId||null})});
  const fresh=await profilesApi();
  const assignment=(fresh.assignments||[]).find(a=>String(a.user_id)===String(userId));
  const savedId=String(assignment?.profile_id||"");
  if(savedId!==String(profileId||""))throw Error("Não foi possível confirmar o vínculo salvo. Atualize a página e confira.");
  customAssignments=fresh.assignments||[];
  const msg="Perfil \""+profileName+"\" vinculado a "+userName+" com sucesso. O colaborador pode atualizar a página (F5) para recarregar as configurações.";
  $("ap-status").textContent=msg;
  assignmentNotice("✓ "+msg,true);
 }catch(e){
  const msg="Não foi possível confirmar a aplicação para "+userName+": "+e.message;
  $("ap-status").textContent=msg;assignmentNotice(msg,false);
 }finally{btn.disabled=false;btn.textContent="Aplicar ao colaborador"}
}

async function openModuleLevels(){
 const root=document.getElementById("adminContent");
 root.innerHTML='<div class="mp-wrap"><div class="mp-intro"><h3>Níveis de acesso por módulo</h3><p>Configuração individual. Os níveis serão aplicados conforme a integração de cada módulo ao servidor.</p><button id="ml-back" type="button">Voltar</button></div><div class="mp-controls"><label>Colaborador<select id="ml-user"></select></label></div><div id="ml-list" class="mp-list"></div><div class="mp-footer"><span id="ml-status" role="status"></span><button id="ml-save" type="button" disabled>Salvar níveis</button></div></div>';
 const $=id=>document.getElementById(id);
 const user=$("ml-user"),area=$("ml-list"),status=$("ml-status"),save=$("ml-save");
 const names={...labels,inicio:"Início",monitoramento:"Monitoramento",contratos:"Contratos","rh.gerenciar":"Painel do RH",rh:"Meu RH",qualidade:"Setor Teste de Qualidade",telefonia:"Telefonia UserVoz","admin.email":"Gerenciar Caixas de E-mail",propostas:"Propostas Comerciais","chat-interno":"Chat Interno","atendimento.fila":"Central de Atendimento · Fila","link.email":"Minha caixa de e-mails","link.drive":"Gestão de Arquivos · Google Drive"};
 user.innerHTML='<option value="">Selecione um colaborador</option>'+options(people,"id","nome");
 $("ml-back").onclick=()=>window.abrirCentralPermissoes(people,structure);
 let revision=0,loaded=null;
 user.onchange=async()=>{
  const token=++revision,id=user.value;loaded=null;save.disabled=true;area.replaceChildren();
  if(!id){status.textContent="Selecione um colaborador.";return;}
  status.textContent="Carregando...";
  try{
   const data=await api("niveis/"+encodeURIComponent(id));
   if(token!==revision||!area.isConnected)return;
   loaded=data;
   for(const key of data.modulos){
    const row=document.createElement("label");row.className="mp-item";
    const name=document.createElement("span");name.textContent=data.rotulos?.[key]||names[key]||key;
    const select=document.createElement("select");select.dataset.module=key;
    const locked=data.perfil==="admin"||data.protegidos.includes(key);
    const choices=locked?[["admin",data.perfil==="admin"?"Administrador geral":"Reservado ao administrador geral"]]:[["","Manter acesso atual"],["none","Sem acesso"],["colaborador","Colaborador"],["admin","Administrador"]];
    for(const [v,t] of choices)select.add(new Option(t,v));
    select.value=locked?"admin":data.niveis[key]||"";select.disabled=locked;
    row.append(name,select);area.append(row);
   }
   save.disabled=data.perfil==="admin";status.textContent=data.perfil==="admin"?"Administrador geral protegido.":"Selecione os níveis desejados. A aplicação efetiva depende da integração do módulo.";
  }catch(e){if(token===revision)status.textContent=e.message;}
 };
 save.onclick=async()=>{
  if(!loaded||!user.value)return;
  const id=user.value,niveis={};
  area.querySelectorAll("select[data-module]").forEach(s=>{if(!s.disabled&&s.value&&s.value!==loaded.niveis[s.dataset.module])niveis[s.dataset.module]=s.value;});
  if(!Object.keys(niveis).length){status.textContent="Nenhuma alteração selecionada.";return;}
  if(!confirm("Salvar os níveis de acesso selecionados?"))return;
  save.disabled=true;user.disabled=true;
  try{await api("niveis/"+encodeURIComponent(id),{method:"PUT",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({niveis})});await user.onchange();status.textContent="Níveis registrados. A autorização efetiva depende da integração de cada módulo.";}
  catch(e){status.textContent=e.message;save.disabled=false;}
  finally{user.disabled=false;}
 };
}
async function abrirRegrasAnteriores(p,s){
 people=Array.isArray(p)?p:[];structure=s||structure;
 const root=document.getElementById("adminContent");
 root.innerHTML='<div class="mp-wrap"><div class="mp-intro"><h3>Central de Permissões</h3><button type="button" id="mp-profiles"><span>Perfis personalizados</span><small>Gestão de Tarefas · Configurar acessos →</small></button><p>Configure a visibilidade do menu por perfil, setor, cargo ou colaborador. Regras individuais têm prioridade sobre as demais. Os itens administrativos são exclusivos de administradores.</p></div><div class="mp-controls"><label>Aplicar a<select id="mp-scope"><option value="usuario">Colaborador</option><option value="setor">Setor</option><option value="cargo">Cargo / função</option><option value="perfil">Perfil</option></select></label><label>Selecionar<select id="mp-target"></select></label><div id="mp-person-preview" hidden></div></div><div class="mp-list" id="mp-list"><p>Carregando permissões...</p></div><div class="mp-footer"><span id="mp-status">Início permanece visível para todos.</span><button id="mp-save" type="button">Salvar permissões</button></div><p class="mp-note">Este controle personaliza o menu. O acesso às páginas e aos dados confidenciais exige autorização independente no servidor. Perfis administrativos não podem ser bloqueados aqui.</p></div>';
 const levelsButton=document.createElement("button");levelsButton.type="button";levelsButton.textContent="Níveis de acesso por módulo";levelsButton.onclick=openModuleLevels;document.getElementById("mp-profiles").after(levelsButton);
 document.getElementById("mp-profiles").addEventListener("click",openCustomProfiles);
 document.getElementById("mp-scope").addEventListener("change",targets);
 document.getElementById("mp-target").addEventListener("change",paint);
 document.getElementById("mp-save").addEventListener("click",save);
 try{state=await api("regras");targets()}catch(e){document.getElementById("mp-list").textContent="Não foi possível carregar as regras: "+e.message;document.getElementById("mp-save").disabled=true}
};
window.abrirCentralPermissoes = function(p, s) {
 people = Array.isArray(p) ? p : [];
 structure = s || structure;
 const root = document.getElementById("adminContent");
 const frame = document.createElement("iframe");
 frame.className = "matriz-permissoes-frame";
 frame.title = "Central unificada de permissões";
 frame.style.cssText = "width:100%;display:block;height:calc(100dvh - 36px);min-height:340px;border:0";
 frame.src = "./matriz-permissoes.html?v=layout-compacto-20261215";
 frame.onload = () => frame.contentWindow.iniciarMatriz?.({
   people, labels, taskLabels, profiles: openCustomProfiles,
   rules: () => abrirRegrasAnteriores(people, structure)
 });
 root.replaceChildren(frame);
};
})();
