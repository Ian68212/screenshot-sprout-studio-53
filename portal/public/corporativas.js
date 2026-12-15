"use strict";
const root="/colaborador/api/solicitacoes-corporativas", $=id=>document.getElementById(id), esc=v=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x])), money=n=>(Number(n)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}), same=(a,b)=>String(a)===String(b), mode=new URLSearchParams(location.search).get("modo");
const states={analise:"Aguardando aprovação",revisao:"Em revisão",aprovada:"Aguardando verba",liberada:"Verba liberada",recusada:"Recusada",concluida:"Concluída",cancelada:"Cancelada",excluida:"Excluída"}, evNames={enviada:"Solicitação enviada",aprovar:"Aprovada",recusar:"Recusada",revisar:"Informações solicitadas",reenviar:"Informações encaminhadas",liberar:"Verba liberada",despesa:"Despesa / conta a pagar",concluir:"Prestação de contas concluída",reatribuir:"Responsáveis alterados",excluir:"Solicitação excluída da lista",pagamento:"Pagamento registrado",estorno_pagamento:"Pagamento estornado",reabrir:"Prestação de contas reaberta",estornar:"Verba estornada e despesas canceladas",cancelar:"Solicitação cancelada"};
let state,tab=mode==="financeiro"?"financeiro":mode==="pendencias"?"pendencias":"todas",detail=null,submitFn,operation;
if(mode==="financeiro"){$("heading").textContent="Gestão de Verbas";$("back").href="/colaborador/oficina/contas-pagar.html";$("back").textContent="Voltar ao financeiro"}
const date=v=>v?new Date(v).toLocaleString("pt-BR"):"—";
const cents=v=>{const s=String(v).trim().replace(/\s/g,"");if(!/^\d+(?:[.,]\d{1,2})?$/.test(s))throw Error("Digite valores em reais, por exemplo 1500,00.");const [a,b=""]=s.split(/[.,]/);return Number(a)*100+Number(b.padEnd(2,"0"))};
async function api(path="",data,files=[]){let opts={credentials:"same-origin",headers:{"X-Portal":"1"}};if(data){opts.method="POST";if(files.length){let f=new FormData();f.append("dados",JSON.stringify(data));for(const x of files)f.append("arquivo",x);opts.body=f}else{opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(data)}}const r=await fetch(root+path,opts);const d=await r.json().catch(()=>({erro:"Não foi possível acessar o sistema."}));if(!r.ok)throw Error(d.erro||"Falha na operação");return d}
function act(label,fn,cls=""){const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.onclick=fn;return b}
const tabs=()=>[["todas","Solicitações"],["pendencias","Minhas pendências"],["financeiro","Gestão de Verbas"],["historico","Histórico"],...(state.admin?[["config","Configurar responsáveis"]]:[])];
async function load(){try{state=await api();$("notice").textContent="";render()}catch(e){$("notice").textContent=e.message}}
function goto(t){detail=null;tab=t;render()}
function acoesAdministrativas(r){
 if(!state.admin)return [];
 const a=[];
 if(r.status==="concluida")a.push(["reabrir","Reabrir","A prestação de contas voltará para Verba liberada. Os pagamentos e despesas permanecem registrados."]);
 if(["liberada","concluida"].includes(r.status))a.push(["estornar","Estornar verba","Cancela os títulos em aberto sem pagamento e devolve a solicitação para Aguardando verba. Se existir pagamento, estorne-o primeiro nos detalhes."]);
 if(["analise","revisao","aprovada","liberada","recusada","concluida"].includes(r.status))a.push(["cancelar","Cancelar","Cancela a solicitação e os títulos sem pagamento, zerando as verbas. Pagamentos registrados precisam ser estornados antes."]);
 if(r.status==="cancelada"||(["analise","revisao","aprovada","recusada"].includes(r.status)&&Number(r.liberado)===0&&Number(r.utilizado)===0))a.push(["excluir","Excluir solicitação","A solicitação será retirada da lista ativa e preservada como excluída no Histórico, incluindo despesas, documentos e eventos."]);
 return a;
}
function acaoAdministrativa(r,[key,title,info]){
 form(title+" · SCOR-"+r.id,'<p>Solicitação <b>'+esc(r.titulo)+'</b></p><p class="muted">'+esc(info)+'</p>'+label("Motivo",area("nota")),async fd=>{
 await api("/"+r.id+"/acao",{chave:operation,versao:r.versao,acao:key,nota:fd.get("nota")});
 if(key==="cancelar")tab="historico";
 if(key==="excluir"){detail=null;tab="historico";}
 },"Confirmar");
}
function acoesSolicitacao(r){
 const wrap=document.createElement("div");wrap.className="request-actions";wrap.append(act("Abrir",()=>show(r.id)));
 const actions=acoesAdministrativas(r);
 if(actions.length){
  const menu=document.createElement("details");menu.className="request-menu";
  const trigger=document.createElement("summary");trigger.textContent="⋯";trigger.title="Mais opções";trigger.setAttribute("aria-label","Mais opções da solicitação SCOR-"+r.id);menu.append(trigger);
  for(const item of actions)menu.append(act(item[1],()=>{menu.open=false;acaoAdministrativa(r,item)},item[0]==="reabrir"?"":"danger"));
  wrap.append(menu);
 }
 return wrap;
}
async function estornarPagamento(d){
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 form("Estornar pagamento · conta #"+d.registro_id,'<p>Valor pago: <b>'+money(d.pago)+'</b></p><p class="muted">Registre o estorno apenas após a regularização efetiva do pagamento. O sistema não devolve dinheiro pelo banco; registra o crédito correspondente no caixa e mantém os comprovantes.</p>'+label("Data do estorno",inp("data","date",today,"required max="+today))+label("Motivo",'<textarea name="nota" required maxlength="500"></textarea>')+'<label class="confirm-check"><input type="checkbox" name="confirmado" required> Confirmo que o pagamento foi regularizado.</label>',async fd=>{
 const response=await fetch("/colaborador/api/oficina/contas-pagar/"+encodeURIComponent(d.registro_id)+"/estornar-pagamento",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:JSON.stringify({version:Number(d.conta_versao),operation,motivo:fd.get("nota"),date:fd.get("data"),confirmed:fd.get("confirmado")==="on"})});
 const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.erro||"Falha ao estornar o pagamento.");
 },"Confirmar estorno");
}
function render(){const n=$("tabs");n.replaceChildren();for(const [key,label] of tabs())n.append(act(label+(key==="pendencias"?" ("+state.registros.filter(r=>r.pendente).length+")":""),()=>goto(key),key===tab?"active":""));if(detail){show(detail);return}if(tab==="config"){renderConfig();return}let rows=state.registros.filter(r=>tab==="pendencias"?r.pendente:tab==="financeiro"?["aprovada","liberada","concluida"].includes(r.status):tab==="historico"?["concluida","recusada","cancelada","excluida"].includes(r.status):!["cancelada","excluida"].includes(r.status));let c=$("content");c.innerHTML='<div class="top"><h2>'+esc(tabs().find(x=>x[0]===tab)?.[1]||"Solicitações")+'</h2><div class="actions" id="new"></div></div><div class="cards">'+[["Aguardando aprovação",state.registros.filter(r=>r.status==="analise").length],["Aguardando verba",state.registros.filter(r=>r.status==="aprovada").length],["Verba aprovada",money(rows.filter(r=>!["cancelada","excluida"].includes(r.status)).reduce((s,r)=>s+Number(r.aprovado),0))],["Verba liberada",money(rows.reduce((s,r)=>s+Number(r.liberado),0))],["Valor utilizado",money(rows.reduce((s,r)=>s+Number(r.utilizado),0))]].map(([k,v])=>'<div class="card">'+k+'<strong>'+v+'</strong></div>').join("")+'</div><label>Pesquisar <input id="search" placeholder="Título, categoria ou solicitante"></label><div class="scroll"><table><thead><tr><th>Solicitação</th><th>Responsável</th><th>Estimado</th><th>Aprovado</th><th>Saldo liberado</th><th>Situação</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>';
 if(state.criar)$("new").append(act("+ Nova solicitação corporativa",()=>newRequest(),"primary"));
 const draw=()=>{let s=$("search").value.toLowerCase(),body=$("rows");body.replaceChildren();for(const r of rows.filter(r=>[r.id,r.titulo,r.categoria,r.solicitante_nome].join(" ").toLowerCase().includes(s))){let tr=document.createElement("tr");tr.innerHTML='<td><b>SCOR-'+esc(r.id)+' · '+esc(r.titulo)+'</b><small>'+esc(r.categoria)+' • '+esc(r.solicitante_nome)+'</small></td><td>'+esc(r.status==="analise"?r.aprovador_nome:r.status==="revisao"?r.solicitante_nome:r.financeiro_nome)+'</td><td>'+money(r.estimado)+'</td><td>'+money(r.aprovado)+'</td><td>'+money(Number(r.liberado)-Number(r.utilizado))+'</td><td><span class="pill '+esc(r.status)+'">'+esc(states[r.status])+'</span></td><td></td>';tr.lastElementChild.append(acoesSolicitacao(r));body.append(tr)}if(!body.children.length)body.innerHTML='<tr><td colspan="7" class="empty">Nenhuma solicitação encontrada.</td></tr>'};$("search").oninput=draw;draw()
}
function options(items,selected){return items.map(([val,label])=>'<option value="'+esc(val)+'" '+(same(val,selected)?"selected":"")+'>'+esc(label)+'</option>').join("")}
function label(name,control){return '<label>'+name+control+'</label>'}
const inp=(name,type="text",val="",extra="")=>'<input name="'+name+'" type="'+type+'" value="'+esc(val)+'" '+extra+'>';
const area=(name,required=true)=>'<textarea name="'+name+'" '+(required?"required":"")+' maxlength="4000"></textarea>';
const file=()=>label("Anexos (até 5 PDF, JPG, PNG ou WebP)",'<input name="arquivo" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp">');
function form(title,fields,fn,button="Confirmar"){$("dialogTitle").textContent=title;$("fields").innerHTML=fields;$("error").textContent="";$("submit").textContent=button;$("submit").disabled=false;operation=crypto.randomUUID();submitFn=fn;$("dialog").showModal()}
$("close").onclick=()=>$("dialog").close();$("form").onsubmit=async e=>{e.preventDefault();$("submit").disabled=true;$("error").textContent="";try{const fd=new FormData(e.currentTarget);await submitFn(fd,fd.getAll("arquivo").filter(x=>x.size>0));$("dialog").close();await load()}catch(e){$("error").textContent=e.message}finally{$("submit").disabled=false}};
function regraDaCategoria(categoria,regras){return regras.find(r=>r.categoria===categoria)||regras.find(r=>r.categoria==="*")}
function responsaveisNaSolicitacao(){
 if(!state.admin)return '<h3>Responsáveis pela autorização</h3><p id="requestRouting" class="muted" role="status"></p>';
 const team=state.equipe.map(u=>[u.id,u.nome]),aprovadores=team;
 return '<h3>Responsáveis pela autorização</h3><div class="grid">'+label("Aprovador gerencial",'<select name="aprovador" required><option value="">Selecione o aprovador</option>'+options(aprovadores)+'</select>')+label("Responsável financeiro",'<select name="financeiro" required><option value="">Selecione o financeiro</option>'+options(team)+'</select>')+'</div><p id="requestRouting" class="muted" role="status"></p><small>Válido somente para esta solicitação; as regras cadastradas não serão alteradas. Administradores podem ser aprovadores das próprias solicitações. O financeiro precisa ter permissão para criar contas a pagar.</small>';
}
function atualizarResponsaveisDaSolicitacao(){
 const f=$("form"),categoria=f.elements.namedItem("categoria").value,info=$("requestRouting"),regra=regraDaCategoria(categoria,state.admin?state.config:(state.rotas||[]));
 if(state.admin){
  const a=f.elements.namedItem("aprovador"),fin=f.elements.namedItem("financeiro");
  a.value=regra?String(regra.aprovador):"";
  fin.value=regra?String(regra.financeiro):"";
  if(!a.value||!fin.value)info.textContent="Selecione os responsáveis que faltam para enviar esta solicitação.";
  else info.textContent=regra.categoria==="*"?"Preenchido pela regra geral. Você pode ajustar aqui.":"Preenchido pela regra da categoria. Você pode ajustar aqui.";
 }else{
  info.textContent=!regra?"Categoria sem responsáveis: solicite a configuração ao administrador.":same(regra.aprovador,state.usuario.id)?"O solicitante não pode aprovar a própria solicitação; peça ao administrador outro aprovador.":"Aprovador: "+(regra.aprovador_nome||"Não identificado")+" • Financeiro: "+(regra.financeiro_nome||"Não identificado");
 }
}
function newRequest(){form("Nova solicitação corporativa",label("Título",inp("titulo","text","","required maxlength=180"))+'<div class="grid">'+label("Categoria",'<select name="categoria">'+options(state.categorias.map(c=>[c,c]))+'</select>')+label("Prioridade",'<select name="prioridade">'+options(["Normal","Alta","Urgente"].map(c=>[c,c]))+'</select>')+'</div>'+responsaveisNaSolicitacao()+label("Justificativa",area("justificativa"))+'<h3>Composição do orçamento (R$)</h3><div id="lines"></div><div class="actions" id="lineadd"></div><p id="total"></p>'+file(),async(fd,files)=>{let itens=[...$("lines").children].map(x=>({descricao:x.querySelector('[name="descricao"]').value,valor:cents(x.querySelector('[name="valor"]').value)}));const d=await api("",{chave:operation,titulo:fd.get("titulo"),categoria:fd.get("categoria"),prioridade:fd.get("prioridade"),justificativa:fd.get("justificativa"),itens,...(state.admin?{aprovador:fd.get("aprovador"),financeiro:fd.get("financeiro")}:{})},files);detail=d.id},"Enviar para aprovação");
 $("form").elements.namedItem("categoria").addEventListener("change",atualizarResponsaveisDaSolicitacao);atualizarResponsaveisDaSolicitacao();
 const total=()=>{try{$("total").textContent="Valor total estimado: "+money([...$("lines").querySelectorAll('[name="valor"]')].reduce((s,x)=>s+cents(x.value||"0"),0))}catch{$("total").textContent="Confira os valores."}};
 const add=()=>{if($("lines").children.length>=30)return;const x=document.createElement("div");x.className="line";x.innerHTML=label("Descrição",inp("descricao","text","","required maxlength=240"))+label("Valor",inp("valor","text","","required inputmode=decimal"));x.append(act("Remover",()=>{if($("lines").children.length>1){x.remove();total()}}));x.oninput=total;$("lines").append(x);total()};$("lineadd").append(act("+ Adicionar item",add));add();
}
function renderConfig(){let c=$("content");c.innerHTML='<div class="top"><h2>Responsáveis pelas autorizações</h2></div><p class="muted">Defina um aprovador e um responsável financeiro por categoria. A regra geral é usada quando não há regra específica. As solicitações existentes mantêm os responsáveis registrados.</p><div id="cfg"></div><hr><h3>Regras cadastradas</h3><div class="scroll"><table><thead><tr><th>Categoria</th><th>Aprovador</th><th>Financeiro</th><th>Ações</th></tr></thead><tbody id="rules"></tbody></table></div>';
 const team=state.equipe.map(u=>[u.id,u.nome]),person=v=>state.equipe.find(x=>same(x.id,v))?.nome||"Colaborador inativo ("+v+")";
 function edit(r={categoria:"*"}){form("Configurar responsáveis",label("Categoria",'<input name="categoria" required maxlength="120" list="cats" value="'+esc(r.categoria)+'"><datalist id="cats"><option value="*">Regra geral</option>'+state.categorias.map(v=>'<option value="'+esc(v)+'">').join("")+'</datalist><small>Use * para a regra geral; digite um novo nome para criar categoria.</small>')+label("Aprovador gerencial",'<select name="aprovador" required><option value="">Selecione</option>'+options(team,r.aprovador)+'</select>')+label("Responsável financeiro",'<select name="financeiro" required><option value="">Selecione</option>'+options(team,r.financeiro)+'</select><small>Necessita permissão Criar em Contas a Pagar.</small>'),fd=>api("/config",{categoria:fd.get("categoria"),aprovador:fd.get("aprovador"),financeiro:fd.get("financeiro")} ),"Salvar configuração")}
 function excluir(r){const geral=r.categoria==="*";const nome=geral?"Regra geral":r.categoria;const aviso=geral?"Categorias sem regra específica ficarão sem responsáveis configurados até que uma nova regra geral seja definida.":state.config.some(x=>x.categoria==="*")?"Novas solicitações desta categoria usarão a regra geral.":"Novas solicitações desta categoria precisarão de uma nova regra de responsáveis.";form("Excluir regra",'<p>Confirma a exclusão da regra <b>'+esc(nome)+'</b>?</p><p class="muted">'+esc(aviso)+' As solicitações existentes manterão os responsáveis registrados.</p>',()=>api("/config/excluir",{categoria:r.categoria,aprovador:r.aprovador,financeiro:r.financeiro}),"Confirmar exclusão")}
 $("cfg").append(act("+ Definir regra",()=>edit(),"primary"));for(const r of state.config){const tr=document.createElement("tr");tr.innerHTML='<td>'+esc(r.categoria==="*"?"Regra geral":r.categoria)+'</td><td>'+esc(person(r.aprovador))+'</td><td>'+esc(person(r.financeiro))+'</td><td></td>';const a=document.createElement("div");a.className="actions";a.append(act("Editar",()=>edit(r)),act("Excluir",()=>excluir(r),"danger"));tr.lastElementChild.append(a);$("rules").append(tr)}
}
function campoFornecedorDespesa(){
 return '<div class="corp-supplier"><label for="corpSupplierInput">Fornecedor</label><div class="corp-supplier-input"><input id="corpSupplierInput" name="fornecedor" required maxlength="240" autocomplete="off" placeholder="Pesquisar por nome ou CNPJ" aria-describedby="corpSupplierStatus"><button type="button" id="corpSupplierToggle" title="Listar fornecedores" aria-label="Listar fornecedores cadastrados">⌕</button></div><input type="hidden" name="fornecedorId" id="corpSupplierId"><div id="corpSupplierResults" class="corp-supplier-results" hidden></div><small id="corpSupplierStatus" role="status">Selecione um fornecedor do cadastro da empresa.</small></div>';
}
function iniciarBuscaFornecedorDespesa(id){
 const input=$("corpSupplierInput"),chosen=$("corpSupplierId"),results=$("corpSupplierResults"),status=$("corpSupplierStatus"),toggle=$("corpSupplierToggle");let seq=0,timer;
 const hide=()=>{seq++;clearTimeout(timer);results.hidden=true};
 async function search(term,pagina=1,token=++seq){
  results.hidden=false;if(pagina===1)results.textContent="Buscando fornecedores…";
  try{
   const data=await api("/"+id+"/fornecedores?busca="+encodeURIComponent(term)+"&pagina="+pagina);
   if(token!==seq||!input.isConnected||!$("dialog").open)return;
   if(pagina===1)results.replaceChildren();else results.querySelector(".corp-supplier-more")?.remove();
   if(!data.registros.length&&pagina===1){results.textContent="Nenhum fornecedor cadastrado encontrado.";return}
   for(const f of data.registros){
    const b=act("",()=>{input.value=f.nome||f.fantasia||"";chosen.value=String(f.id);input.setCustomValidity("");status.textContent="Fornecedor selecionado"+(f.documento?" • "+f.documento:"");hide()},"corp-supplier-option");
    const name=document.createElement("strong");name.textContent=f.nome||f.fantasia||"Fornecedor";
    const info=document.createElement("small");info.textContent=[f.fantasia&&f.fantasia!==f.nome?f.fantasia:"",f.documento||"Sem CNPJ/CPF informado"].filter(Boolean).join(" • ");
    b.append(name,info);results.append(b);
   }
   if(data.mais){const more=act("Carregar mais fornecedores",()=>{more.disabled=true;search(term,pagina+1,token)},"corp-supplier-more");results.append(more)}
  }catch(e){if(token===seq&&input.isConnected)results.textContent=e.message}
 }
 input.addEventListener("input",()=>{hide();chosen.value="";input.setCustomValidity("Selecione um fornecedor da lista do cadastro.");status.textContent="Selecione um fornecedor do cadastro da empresa.";const term=input.value.trim();timer=setTimeout(()=>search(term),250)});
 input.addEventListener("focus",()=>{if(!chosen.value&&!input.value.trim())search("");else if(!chosen.value)search(input.value.trim())});
 input.addEventListener("keydown",e=>{if(e.key==="Escape"&&!results.hidden){e.preventDefault();e.stopPropagation();hide()}});
 toggle.onclick=()=>{if(!results.hidden)hide();else search(chosen.value?"":input.value.trim())};
 const modal=$("dialog"),outside=e=>{if(!input.closest(".corp-supplier").contains(e.target))hide()};modal.addEventListener("pointerdown",outside);modal.addEventListener("close",()=>{hide();modal.removeEventListener("pointerdown",outside)},{once:true});
}
async function show(id){detail=id;try{const d=await api("/"+id),r=d.registro,c=$("content");c.innerHTML='<div class="top"><div><h2>SCOR-'+esc(r.id)+' · '+esc(r.titulo)+'</h2><span class="pill '+esc(r.status)+'">'+esc(states[r.status])+'</span></div><div id="detailactions" class="actions"></div></div><div class="grid"><p><small>Solicitante</small>'+esc(r.solicitante_nome)+'</p><p><small>Aprovador</small>'+esc(r.aprovador_nome)+'</p><p><small>Financeiro</small>'+esc(r.financeiro_nome)+'</p><p><small>Categoria / Prioridade</small>'+esc(r.categoria)+' · '+esc(r.prioridade)+'</p></div><div class="cards">'+[["Estimado",r.estimado],["Aprovado",r.aprovado],["Liberado",r.liberado],["Utilizado",r.utilizado],["Saldo disponível",Number(r.liberado)-Number(r.utilizado)]].map(([k,v])=>'<div class="card">'+k+'<strong>'+money(v)+'</strong></div>').join("")+'</div><h3>Justificativa</h3><p class="detail">'+esc(r.justificativa)+'</p><h3>Itens do orçamento</h3><table><tbody>'+r.itens.map(x=>'<tr><td>'+esc(x.descricao)+'</td><td>'+money(x.valor)+'</td></tr>').join("")+'</tbody></table><hr><h3>Despesas efetivadas</h3>'+(!d.despesas.length?'<p class="muted">Nenhuma despesa registrada.</p>':'<div class="scroll"><table><thead><tr><th>Fornecedor</th><th>Documento</th><th>Valor</th><th>Pago</th><th>Saldo</th><th>Conta a pagar</th><th>Ações</th></tr></thead><tbody>'+d.despesas.map(x=>'<tr><td>'+esc(x.fornecedor)+'</td><td>'+esc(x.documento)+'</td><td>'+money(x.valor)+'</td><td>'+(x.pago==null?'—':money(x.pago))+'</td><td>'+(x.saldo==null?'—':money(x.saldo))+'</td><td>#'+esc(x.registro_id)+(x.cancelada?'<small>Cancelada</small>':'')+'</td><td>'+(state.admin&&x.pago>0&&!x.cancelada&&x.conta_versao!=null?'<button class="danger" type="button" data-estorno="'+esc(x.registro_id)+'">Estornar pagamento</button>':'—')+'</td></tr>').join("")+'</tbody></table></div>')+'<hr><h3>Histórico e anexos</h3>'+d.eventos.map(e=>'<article><b>'+esc(evNames[e.acao]||e.acao)+'</b><small>'+esc(e.nome)+' · '+esc(date(e.criado))+(e.valor!=null?' · '+money(e.valor):'')+'</small><p class="detail">'+esc(e.nota)+'</p>'+d.anexos.filter(x=>same(x.evento,e.id)).map(x=>'<p><a href="'+root+'/'+r.id+'/anexo/'+x.id+'">'+esc(x.nome)+'</a></p>').join("")+'</article>').join("");
 for(const button of c.querySelectorAll("[data-estorno]"))button.onclick=()=>{const despesa=d.despesas.find(x=>same(x.registro_id,button.dataset.estorno));if(despesa)estornarPagamento(despesa)};
 const a=$("detailactions");a.append(act("Voltar",()=>goto(tab)));for(const item of acoesAdministrativas(r))a.append(act(item[1],()=>acaoAdministrativa(r,item),item[0]==="reabrir"?"":"danger"));const isA=same(r.aprovador,state.usuario.id),isF=same(r.financeiro,state.usuario.id),isS=same(r.solicitante,state.usuario.id);
 function action(key,title,fields,fn,cls=""){a.append(act(title,()=>{form(title,fields,async(fd,files)=>{await api("/"+r.id+"/acao",{chave:operation,versao:r.versao,acao:key,nota:fd.get("nota")||"",...fn(fd)},files)},title);if(key==="despesa")iniciarBuscaFornecedorDespesa(r.id)},cls))}
 const note=(title="Observações",req=false)=>label(title,area("nota",req));
 const val=(v)=>label("Valor (R$)",inp("valor","text",(Number(v)/100).toFixed(2).replace(".",","),"required inputmode=decimal"));
 if(state.admin&&["analise","revisao","aprovada","liberada"].includes(r.status)){const team=state.equipe.map(x=>[x.id,x.nome]);action("reatribuir","Reatribuir responsáveis",label("Aprovador",'<select name="aprovador">'+options(team,r.aprovador)+'</select>')+label("Financeiro",'<select name="financeiro">'+options(team,r.financeiro)+'</select>')+note("Motivo",true),fd=>({aprovador:fd.get("aprovador"),financeiro:fd.get("financeiro")}))}
 if(isA&&(!isS||state.admin)&&r.status==="analise"){action("aprovar","Aprovar",val(r.estimado)+note("Observações"),fd=>({valor:cents(fd.get("valor"))}),"primary");action("revisar","Pedir informações",note("Informações necessárias",true),()=>({}));action("recusar","Recusar",note("Motivo da recusa",true),()=>({}))}
 if(isS&&r.status==="revisao")action("reenviar","Responder e reenviar",note("Esclarecimentos",true)+file(),()=>({}),"primary");
 if(isF&&["aprovada","liberada"].includes(r.status)&&Number(r.liberado)<Number(r.aprovado))action("liberar","Liberar verba",val(Number(r.aprovado)-Number(r.liberado))+note(),fd=>({valor:cents(fd.get("valor"))}),"primary");
 if(isF&&r.status==="liberada"){if(state.pagar&&Number(r.liberado)>Number(r.utilizado))action("despesa","Registrar despesa e gerar conta",val(Number(r.liberado)-Number(r.utilizado))+campoFornecedorDespesa()+label("Documento / contrato",inp("documento","text","","required maxlength=120"))+label("Vencimento",inp("vencimento","date","","required"))+label("Forma de pagamento",'<select name="forma" required><option value="">Selecione a forma de pagamento</option>'+options(["Boleto","Pix","Cartão","Transferência","Dinheiro"].map(v=>[v,v]))+'</select>')+note()+file(),fd=>({valor:cents(fd.get("valor")),fornecedorId:fd.get("fornecedorId"),documento:fd.get("documento"),vencimento:fd.get("vencimento"),forma:fd.get("forma")}),"primary");action("concluir","Concluir prestação de contas",note("Resumo e destino do saldo não utilizado",true)+file(),()=>({}))}
 }catch(e){$("notice").textContent=e.message;detail=null}}
$("refresh").onclick=load;load().then(()=>{const key=new URLSearchParams(location.search).get("id");if(key&&state&&state.registros.some(r=>same(r.id,key)))show(key)});
