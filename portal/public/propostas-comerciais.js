"use strict";
(()=>{
const $=id=>document.getElementById(id),fmt=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}),today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
let editingId=null,saved=[],selected=null,official=false,linked=null,dirty=false,perms={},pending=false,searchSeq=0,timer,listSeq=0,listSignature="";
const fields=["numero","data","destinatario","titulo","introducao","prazo","pagamento","garantia","status"];
const feedback=(message,error=false)=>{$("feedback").textContent=message;$("feedback").style.color=error?"#ffb5a7":"#9ef2bf"};
async function api(path,options){const r=await fetch("/colaborador/api/propostas-comerciais"+path,{credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json","X-Portal":"1"},...options});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.erro||"Falha ao acessar propostas comerciais.");return data}
function addItem(descricao="",valor="",quantidade=1){
 const row=document.createElement("div");row.className="item-editor";row.innerHTML='<input class="item-desc" aria-label="Descrição do serviço" placeholder="Descrição do serviço" maxlength="350"><input class="item-qty" type="number" min="0.001" step="any" aria-label="Quantidade" placeholder="Qtd."><input class="item-value" type="number" min="0" step="0.01" aria-label="Valor unitário em reais" placeholder="Valor unit."><button type="button" title="Remover serviço" aria-label="Remover serviço">×</button>';
 row.querySelector(".item-desc").value=descricao;row.querySelector(".item-qty").value=quantidade;row.querySelector(".item-value").value=valor;
 row.querySelector("button").onclick=()=>{row.remove();change()};row.querySelectorAll("input").forEach(x=>x.addEventListener("input",change));$("itemsEditor").append(row);
}
function setCustomer(c){
 selected=c?.id?c:null;
 for(const [key,id] of [["nome","clienteNome"],["telefone","clienteTelefone"],["endereco","clienteEndereco"],["documento","clienteDocumento"]])$(id).value=c?.[key]||"";
 $("destinatario").value=c?.email||"";$("customerFields").hidden=!c?.ativo;
 $("clienteBusca").value=c?.nome||"";$("clienteResultados").replaceChildren();$("clienteOrientacao").hidden=!!selected;
}
const values=()=>Object.fromEntries(fields.map(k=>[k,$(k).value]));
const items=()=>[...$("itemsEditor").querySelectorAll(".item-editor")].map(row=>({descricao:row.querySelector(".item-desc").value.trim(),quantidade:Number(row.querySelector(".item-qty").value||0),valor:Number(row.querySelector(".item-value").value||0)})).filter(x=>x.descricao);
const sub=x=>Math.round(Math.round(x.valor*100)*x.quantidade)/100;
const total=()=>items().reduce((s,x)=>s+Math.round(sub(x)*100),0)/100;
function render(){
 const v=values();$("pNumero").textContent="Nº "+(v.numero||"A gerar");$("pData").textContent=v.data?v.data.split("-").reverse().join("/"):"—";$("pDestinatario").textContent=v.destinatario||$("clienteNome").value||"—";$("pTitulo").textContent=v.titulo||"Título da proposta";$("pIntroducao").textContent=v.introducao;$("pPrazo").textContent=v.prazo;$("pPagamento").textContent=v.pagamento;$("pGarantia").textContent=v.garantia;
 const customerPreview=$("pCliente");customerPreview.replaceChildren();customerPreview.hidden=$("customerFields").hidden;
 if(!customerPreview.hidden)for(const [label,id] of [["Nome / Razão social","clienteNome"],["Telefone","clienteTelefone"],["Endereço","clienteEndereco"],["CPF / CNPJ","clienteDocumento"]])if($(id).value){const line=document.createElement("div"),b=document.createElement("strong");b.textContent=label+": ";line.append(b,document.createTextNode($(id).value));customerPreview.append(line)}
 $("pItens").replaceChildren();items().forEach((item,i)=>{const tr=document.createElement("tr");for(const t of [String(i+1).padStart(2,"0"),item.descricao,String(item.quantidade).replace(".",","),fmt.format(item.valor),fmt.format(sub(item))]){const td=document.createElement("td");td.textContent=t;tr.append(td)}$("pItens").append(tr)});$("pTotal").textContent=fmt.format(total());controls();
}
function recebidoLabel(p){
 const confirmado=!!p.recebidoFinanceiroEm||!!p.recebidoFinanceiro;
 return confirmado?"Recebida pelo financeiro":"Encaminhada · aguardando recebimento do financeiro";
}
function recebidoQuando(p){
 const dia=p.recebidoFinanceiroEm?new Date(p.recebidoFinanceiroEm):null;
 return dia&&!Number.isNaN(dia.getTime())?" · "+dia.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}):"";
}
function controls(){
 const canEdit=!linked&&(editingId?perms.editar!==false:perms.criar!==false);
 for(const el of $("proposalForm").querySelectorAll("input,textarea,select,button"))if(!["newBtn","saveBtn","sendFinance"].includes(el.id)&&!el.closest("#financialActions"))el.disabled=!canEdit||pending;
 $("newBtn").disabled=pending;$("tabModelo").disabled=pending;$("tabSalvas").disabled=pending;$("newFromList").disabled=pending;
 $("saveBtn").disabled=!canEdit||pending||!selected;
 $("sendFinance").hidden=perms.criar===false&&!linked;
 $("sendFinance").disabled=!!linked||pending||perms.criar===false;
 $("sendFinanceHint").hidden=!!linked||perms.criar===false;
 $("sendFinanceHint").textContent=!official||dirty?"Salve a proposta oficial antes de encaminhar.":$("status").value!=="finalizada"?"Finalize e salve a proposta para encaminhar.":"Pronta para encaminhar ao departamento financeiro.";
 for(const k of ["pdfBtn","emailBtn","whatsappBtn"])$(k).disabled=!official||dirty||pending;
 $("emailBtn").disabled=$("emailBtn").disabled||!$("destinatario").value;
 $("financialStatus").hidden=!linked;
 if(linked){
  $("financialStatus").classList.toggle("confirmed",!!linked.recebidoFinanceiroEm||!!linked.recebidoFinanceiro);
  $("financialLabel").textContent=recebidoLabel(linked)+recebidoQuando(linked)+" · Título #"+linked.tituloId;
  $("financialActions").replaceChildren();
  if(linked.link){const btn=document.createElement("button");btn.type="button";btn.textContent="Copiar link de pagamento";btn.onclick=()=>copyLink(linked.link);const a=document.createElement("a");a.href=linked.link;a.textContent=" Abrir protocolo";a.target="_blank";a.rel="noopener noreferrer";a.style.color="#9edaff";$("financialActions").append(btn,a)}
 }
}
function enviarAtual(){if(!editingId||!official||dirty)return feedback("Salve a proposta oficial com os dados do cliente antes de enviar.",true);if($("status").value!=="finalizada")return feedback("Marque o status como Finalizada, salve e encaminhe.",true);return send(editingId)}
function change(){dirty=true;render()}
function show(which){const isModel=which==="modelo";$("editor").hidden=!isModel;$("savedSection").hidden=isModel;$("tabModelo").classList.toggle("active",isModel);$("tabSalvas").classList.toggle("active",!isModel);if(!isModel)void loadSaved()}
function fresh(){editingId=null;official=false;linked=null;dirty=true;searchSeq++;$("proposalForm").reset();$("data").value=today();$("numero").value="";$("titulo").value="Orçamento de Serviços de Solda e Fabricação";$("introducao").value="Conforme sua solicitação, encaminhamos nossa proposta comercial para a execução dos serviços abaixo:";$("prazo").value="A combinar";$("pagamento").value="A combinar";$("garantia").value="Conforme escopo dos serviços";$("itemsEditor").replaceChildren();setCustomer(null);addItem();render();show("modelo");feedback("")}
async function copyLink(path){if(!path)return;try{await navigator.clipboard.writeText(new URL(path,location.origin).href);feedback("Link de pagamento copiado.")}catch{prompt("Copie o link de pagamento:",new URL(path,location.origin).href)}}
async function send(id){if(pending)return;const due=prompt("Informe o vencimento (AAAA-MM-DD) para lançar o título em Contas a Receber:",today());if(!due)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(due))return feedback("Informe o vencimento no formato AAAA-MM-DD.",true);if(!confirm("Confirma o envio desta proposta finalizada para Contas a Receber? O valor e os serviços ficarão bloqueados para edição."))return;pending=true;controls();try{const r=await api("/"+id+"/enviar-contas-receber",{method:"POST",body:JSON.stringify({vencimento:due})});if(String(editingId)===String(id)){linked=r;dirty=false}await loadSaved();feedback("Proposta encaminhada. Título #"+r.tituloId+" registrado; aguardando confirmação do financeiro.");await copyLink(r.link)}catch(e){feedback(e.message,true)}finally{pending=false;controls()}}
function button(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;return b}
async function loadSaved(silent=false){
 const seq=++listSeq;
 try{
  const data=await api("/");if(seq!==listSeq)return;
  saved=data.propostas||[];perms=data.permissoes||{};
  if(linked&&editingId){const atual=saved.find(p=>String(p.id)===String(editingId)&&p.tituloId);if(atual)linked={...linked,...atual}}
  $("totalSalvas").textContent=saved.length?"("+saved.length+")":"";
  const signature=JSON.stringify([saved,perms]);
  if(signature!==listSignature){
   listSignature=signature;const list=$("savedList");list.replaceChildren();
   if(!saved.length)list.textContent="Nenhuma proposta salva ainda.";
   for(const p of saved){
    const row=document.createElement("article");row.className="saved-card";
    const info=document.createElement("div"),strong=document.createElement("strong"),small=document.createElement("small");
    strong.textContent=(p.numero?"Nº "+p.numero+" · ":"")+p.titulo;
    small.textContent=(p.clienteNome||p.destinatario||"Sem cliente")+" · "+(p.tituloId?"Contas a Receber · #"+p.tituloId:p.status==="finalizada"?"Finalizada":"Rascunho")+(p.oficial?"":" · Registro anterior");info.append(strong,small);
    if(p.tituloId){const tag=document.createElement("span");tag.className="finance-status-tag"+(p.recebidoFinanceiroEm||p.recebidoFinanceiro?" confirmed":"");tag.textContent=recebidoLabel(p)+recebidoQuando(p);info.append(tag)}
    const actions=document.createElement("div");actions.className="actions";actions.append(button(p.tituloId?"Visualizar":"Abrir / Editar",()=>openSaved(p.id)));
    if(p.tituloId&&p.link)actions.append(button("Copiar link de pagamento",()=>copyLink(p.link)));
    else if(!p.tituloId&&perms.criar){
     const b=button("Enviar para Contas a Receber",async()=>{
      if(p.oficial){if(p.status==="finalizada")return send(p.id)}
      await openSaved(p.id);feedback(p.oficial?"Finalize e salve a proposta antes de encaminhar.":"Vincule um cliente cadastrado, finalize e salve a proposta para encaminhar.",true);
     });b.className="finance-send";actions.append(b)
    }
    if(!p.oficial&&perms.excluir)actions.append(button("Excluir",async()=>{if(confirm("Excluir este registro anterior?"))try{await api("/"+p.id,{method:"DELETE"});await loadSaved();feedback("Registro excluído.")}catch(e){feedback(e.message,true)}}));
    row.append(info,actions);list.append(row);
   }
  }
  controls();
 }catch(e){if(!silent)feedback(e.message,true)}
}
async function openSaved(id){try{const {proposta:p}=await api("/"+id);searchSeq++;editingId=p.id;official=p.oficial;linked=p.tituloId?{tituloId:p.tituloId,link:p.link,recebidoFinanceiro:p.recebidoFinanceiro,recebidoFinanceiroEm:p.recebidoFinanceiroEm}:null;
 for(const key of fields)if(key!=="data")$(key).value=p[key]??"";$("data").value=p.data_proposta?String(p.data_proposta).slice(0,10):today();$("itemsEditor").replaceChildren();for(const i of p.itens||[])addItem(i.descricao,i.valor,i.quantidade??1);setCustomer({...p.cliente,id:p.clienteId,email:p.destinatario});dirty=false;render();show("modelo");feedback(linked?"Proposta vinculada ao financeiro.":official?"Proposta oficial carregada.":"Registro antigo: selecione um cliente cadastrado para oficializar.")}catch(e){feedback(e.message,true)}}
async function save(e){e.preventDefault();if(pending||linked||!selected)return feedback("Selecione um cliente cadastrado.",true);const payload={...values(),itens:items(),clienteId:selected.id};if(!payload.itens.length)return feedback("Adicione pelo menos um serviço.",true);pending=true;controls();try{const r=await api(editingId?"/"+editingId:"/",{method:editingId?"PUT":"POST",body:JSON.stringify(payload)});editingId=r.id;official=true;$("numero").value=r.numero;if(r.cliente)setCustomer(r.cliente);dirty=false;feedback("Proposta oficial "+r.numero+" salva no servidor.");await loadSaved()}catch(e){feedback(e.message,true)}finally{pending=false;render()}}
async function search(t,seq){try{const r=await api("/clientes?busca="+encodeURIComponent(t));if(seq!==searchSeq)return;const box=$("clienteResultados");box.replaceChildren();if(!r.registros?.length){box.textContent="Cliente não encontrado. Cadastre em Cadastros → Clientes.";return}for(const c of r.registros){box.append(button(c.nome+" · "+(c.documento||"Sem documento"),async()=>{let n=++searchSeq;try{const d=await api("/clientes/"+c.id);if(n!==searchSeq)return;setCustomer(d.cliente);change();feedback("")}catch(e){feedback(e.message,true)}}))}}catch(e){if(seq===searchSeq)feedback(e.message,true)}}
$("clienteBusca").addEventListener("input",()=>{const term=$("clienteBusca").value,seq=++searchSeq;setCustomer(null);$("clienteBusca").value=term;change();clearTimeout(timer);if(term.trim().length>=2)timer=setTimeout(()=>search(term.trim(),seq),250)});
$("clearCustomer").onclick=()=>{searchSeq++;setCustomer(null);change();$("clienteBusca").focus()};
const shareText=()=>{const v=values();return "Proposta comercial Rodrinoxpro — Nº "+v.numero+"\n"+v.titulo+"\nCliente: "+$("clienteNome").value+"\nValor total: "+fmt.format(total())+"\nPrazo: "+v.prazo+"\nPagamento: "+v.pagamento+(linked?"\nProtocolo de pagamento: "+new URL(linked.link,location.origin).href:"")};
$("proposalForm").onsubmit=save;$("addItem").onclick=()=>{addItem();change()};$("tabModelo").onclick=()=>show("modelo");$("tabSalvas").onclick=()=>show("salvas");$("newBtn").onclick=fresh;$("newFromList").onclick=fresh;fields.forEach(k=>$(k).addEventListener("input",change));$("sendFinance").onclick=enviarAtual;$("pdfBtn").onclick=()=>{if(official&&!dirty)window.print()};$("emailBtn").onclick=()=>{if(!official||dirty)return;location.href="mailto:"+encodeURIComponent($("destinatario").value)+"?subject="+encodeURIComponent("Proposta comercial Rodrinoxpro "+$("numero").value)+"&body="+encodeURIComponent(shareText())};$("whatsappBtn").onclick=()=>{if(official&&!dirty)window.open("https://wa.me/?text="+encodeURIComponent(shareText()),"_blank","noopener,noreferrer")};fresh();void loadSaved();
function refreshFinance(){if(!document.hidden&&!pending&&(!$("savedSection").hidden||linked))void loadSaved(true)}
window.addEventListener("focus",refreshFinance);document.addEventListener("visibilitychange",refreshFinance);setInterval(refreshFinance,15000);
})();
