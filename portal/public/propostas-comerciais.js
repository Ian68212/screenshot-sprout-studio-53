"use strict";
(()=>{
const $=id=>document.getElementById(id),fmt=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}),today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
let editingId=null,saved=[],selected=null,official=false,linked=null,dirty=false,perms={},pending=false,searchSeq=0,timer,listSeq=0,listSignature="",accessLink=null,attachments=[],createdBy=null;
const MAX_FILES=8,MAX_FILE=6*1024*1024,MAX_SIZE=20*1024*1024;
let pdfLoader;
const fields=["numero","data","destinatario","titulo","introducao","prazo","pagamento","garantia","status"];
const feedback=(message,error=false)=>{$("feedback").textContent=message;$("feedback").style.color=error?"#ffb5a7":"#9ef2bf"};
async function api(path,options){const r=await fetch("/colaborador/api/propostas-comerciais"+path,{credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json","X-Portal":"1"},...options});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.erro||"Falha ao acessar propostas comerciais.");return data}
// Condições estruturadas no editor, preservando o texto original no contrato de dados da proposta.
const paymentMethods=["Boleto bancário","Pix","Transferência bancária","Cartão de crédito","Cartão de débito","Dinheiro","Cheque"];
const paymentModes=["vista","prazo","parcelas","entrada","data"];
let paymentMode="vista",paymentInvalid="";
const paymentInt=(value,min,max)=>/^\d+$/.test(String(value))&&Number(value)>=min&&Number(value)<=max;
function paymentDateValid(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function paymentDaysList(value){
 const parts=value.trim().split(/\s*\/\s*/);
 if(parts.length<2||parts.length>24||parts.some(x=>!paymentInt(x,1,3650)))return null;
 const days=parts.map(Number);return days.every((x,i)=>i===0||x>days[i-1])?days:null;
}
function paymentShow(){
 const method=$("paymentMethod").value,normal=paymentMethods.includes(method);
 $("paymentOptions").hidden=!normal;$("paymentCustomFields").hidden=method!=="custom";
 const modeIds={prazo:"paymentDueFields",parcelas:"paymentInstallFields",entrada:"paymentEntryFields",data:"paymentDateFields"};
 for(const [mode,id] of Object.entries(modeIds))$(id).hidden=!normal||paymentMode!==mode;
 for(const b of $("paymentSection").querySelectorAll("[data-payment-mode]"))b.setAttribute("aria-pressed",String(b.dataset.paymentMode===paymentMode));
}
function paymentDefaults(){
 paymentMode="vista";$("paymentDays").value="30";$("paymentDaysPreset").value="";$("paymentInstallDays").value="30/60";$("paymentInstallPreset").value="";$("paymentEntryPct").value="50";$("paymentBalanceDays").value="30";$("paymentDate").value="";$("paymentCustom").value="";
}
function paymentLoad(raw){
 paymentDefaults();const original=String(raw??"");let method="custom";$("paymentCustom").value=original;
 if(original==="A combinar")method="A combinar";
 else for(const candidate of paymentMethods){
  if(original===candidate){method=candidate;break}
  if(!original.startsWith(candidate+" · "))continue;
  const condition=original.slice(candidate.length+3);let m;
  if(condition==="à vista"){method=candidate;paymentMode="vista";}
  else if((m=condition.match(/^em (\d+) dias?$/))&&paymentInt(m[1],1,3650)){method=candidate;paymentMode="prazo";$("paymentDays").value=m[1];}
  else if((m=condition.match(/^(\d+) parcelas \((\d+(?:\/\d+)+) dias\)$/))&&paymentDaysList(m[2])?.length===Number(m[1])){method=candidate;paymentMode="parcelas";$("paymentInstallDays").value=m[2];}
  else if((m=condition.match(/^(\d+)% de entrada \+ (\d+)% em (\d+) dias?$/))&&paymentInt(m[1],1,99)&&Number(m[1])+Number(m[2])===100&&paymentInt(m[3],1,3650)){method=candidate;paymentMode="entrada";$("paymentEntryPct").value=m[1];$("paymentBalanceDays").value=m[3];}
  else if((m=condition.match(/^vencimento em (\d{2})\/(\d{2})\/(\d{4})$/))&&paymentDateValid(m[3]+"-"+m[2]+"-"+m[1])){method=candidate;paymentMode="data";$("paymentDate").value=m[3]+"-"+m[2]+"-"+m[1];}
  break;
 }
 $("paymentMethod").value=method;if(method!=="custom")$("paymentCustom").value="";$("pagamento").value=original;paymentInvalid="";$("paymentError").hidden=true;$("paymentError").textContent="";paymentShow();
}
function paymentUpdate(){
 const method=$("paymentMethod").value;let result=method,error="";
 const daysWord=n=>Number(n)===1?"dia":"dias";
 if(method==="custom"){result=$("paymentCustom").value.trim();if(!result)error="Descreva as condições de pagamento."}
 else if(paymentMethods.includes(method)){
  let term="";
  if(paymentMode==="vista")term="à vista";
  else if(paymentMode==="prazo"){
   const days=$("paymentDays").value;if(!paymentInt(days,1,3650))error="Informe um prazo válido em dias (1 a 3650).";else term="em "+Number(days)+" "+daysWord(days);
  }else if(paymentMode==="parcelas"){
   const days=paymentDaysList($("paymentInstallDays").value);if(!days)error="Informe de 2 a 24 prazos crescentes, separados por barras (ex.: 30/60/90).";else term=days.length+" parcelas ("+days.join("/")+" dias)";
  }else if(paymentMode==="entrada"){
   const pct=$("paymentEntryPct").value,days=$("paymentBalanceDays").value;
   if(!paymentInt(pct,1,99)||!paymentInt(days,1,3650))error="Informe uma entrada de 1 a 99% e o prazo válido do saldo.";else term=Number(pct)+"% de entrada + "+(100-Number(pct))+"% em "+Number(days)+" "+daysWord(days);
  }else if(paymentMode==="data"){
   const date=$("paymentDate").value;if(!paymentDateValid(date))error="Informe uma data válida de pagamento.";else term="vencimento em "+date.split("-").reverse().join("/");
  }
  result=term?method+" · "+term:"";
 }else if(method!=="A combinar")error="Selecione uma forma de pagamento.";
 if(result.length>240)error="As condições de pagamento devem ter até 240 caracteres.";
 paymentInvalid=error;$("paymentError").textContent=error;$("paymentError").hidden=!error;
 $("pagamento").value=error?"":result;paymentShow();change();
}
$("paymentMethod").onchange=paymentUpdate;
for(const b of $("paymentSection").querySelectorAll("[data-payment-mode]"))b.onclick=()=>{paymentMode=b.dataset.paymentMode;paymentUpdate()};
for(const id of ["paymentDays","paymentInstallDays","paymentEntryPct","paymentBalanceDays","paymentDate","paymentCustom"])$(id).addEventListener("input",()=>{if(id==="paymentDays")$("paymentDaysPreset").value="";if(id==="paymentInstallDays")$("paymentInstallPreset").value="";paymentUpdate()});
$("paymentDaysPreset").onchange=()=>{if($("paymentDaysPreset").value){$("paymentDays").value=$("paymentDaysPreset").value;paymentUpdate()}};
$("paymentInstallPreset").onchange=()=>{if($("paymentInstallPreset").value){$("paymentInstallDays").value=$("paymentInstallPreset").value;paymentUpdate()}};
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
function attachmentUrl(a){return a.file?a.url:"/colaborador/api/propostas-comerciais/"+encodeURIComponent(editingId)+"/anexos/"+encodeURIComponent(a.id)}
function setAttachments(rows=[]){
 for(const a of attachments)if(a.file)URL.revokeObjectURL(a.url);
 attachments=rows.map(a=>({...a}));$("attachmentFiles").value="";$("attachmentError").textContent="";renderAttachments();
}
async function pdfThumbnail(a){
 if(a.thumbnail)return a.thumbnail;
 a.thumbnail=(async()=>{
  const pdfjs=await (pdfLoader??=import("/colaborador/assistencia/leitor/pdf.min.mjs"));
  pdfjs.GlobalWorkerOptions.workerSrc="/colaborador/assistencia/leitor/pdf.worker.min.mjs";
  const data=a.file?new Uint8Array(await a.file.arrayBuffer()):new Uint8Array(await (await fetch(attachmentUrl(a),{credentials:"same-origin",cache:"no-store"})).arrayBuffer());
  const task=pdfjs.getDocument({data,isEvalSupported:false,disableFontFace:true});
  try{
   const pdf=await task.promise,page=await pdf.getPage(1),base=page.getViewport({scale:1});
   const viewport=page.getViewport({scale:Math.min(1.5,270/Math.max(base.width,base.height))});
   const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
   return canvas.toDataURL("image/jpeg",.85);
  }finally{await task.destroy()}
 })().catch(()=>null);return a.thumbnail
}
function renderAttachment(a,preview){
 const card=document.createElement("article");card.className="attachment-card";
 const thumb=document.createElement(preview?"div":"a");thumb.className="attachment-thumb";
 if(!preview){thumb.href=attachmentUrl(a);thumb.target="_blank";thumb.rel="noopener noreferrer";thumb.title="Visualizar "+a.nome;}
 const fallback=document.createElement("span");fallback.className="attachment-placeholder";fallback.textContent=a.mime==="application/pdf"?"PDF · Documento":"Foto";thumb.append(fallback);
 const showImage=src=>{if(!src||!thumb.isConnected)return;const img=document.createElement("img");img.alt=a.nome;img.onload=()=>{if(thumb.isConnected)thumb.replaceChildren(img)};img.src=src};
 if(a.mime==="application/pdf")void pdfThumbnail(a).then(showImage);
 else queueMicrotask(()=>showImage(attachmentUrl(a)));
 const name=document.createElement("span");name.className="attachment-name";name.title=a.nome;name.textContent=a.nome;
 const detail=document.createElement("span");detail.className="attachment-detail";detail.textContent=(a.mime==="application/pdf"?"PDF":"Foto")+(a.tamanho?" · "+(Number(a.tamanho)/1024/1024).toLocaleString("pt-BR",{maximumFractionDigits:1,minimumFractionDigits:1})+" MB":"");
 card.append(thumb,name,detail);
 if(!preview&&!linked){const rm=document.createElement("button");rm.type="button";rm.className="attachment-remove";rm.title="Remover anexo";rm.setAttribute("aria-label","Remover "+a.nome);rm.textContent="×";rm.onclick=()=>{if(pending||linked)return;if(a.file)URL.revokeObjectURL(a.url);attachments=attachments.filter(x=>x!==a);renderAttachments();change()};card.append(rm)}
 return card
}
function renderAttachments(){
 $("attachmentGrid").replaceChildren(...attachments.map(a=>renderAttachment(a,false)));$("pAttachments").hidden=!attachments.length;
 $("pAttachmentGrid").replaceChildren(...attachments.map(a=>renderAttachment(a,true)));
}
function selectAttachments(files){
 const errs=[];let added=false;
 for(const f of files){
  const ext=f.name.split(".").pop().toLowerCase(),mime=ext==="pdf"?"application/pdf":["jpg","jpeg","png","webp"].includes(ext)?"image/"+(ext==="jpg"?"jpeg":ext):"";
  if(!mime){errs.push(f.name+": utilize PDF, JPG, PNG ou WebP.");continue}
  if(!f.size||f.size>MAX_FILE){errs.push(f.name+": limite individual de 6 MB.");continue}
  if(attachments.length>=MAX_FILES||attachments.reduce((n,a)=>n+Number(a.tamanho),0)+f.size>MAX_SIZE){errs.push("Limite de 8 arquivos e 20 MB no total.");break}
  attachments.push({file:f,url:URL.createObjectURL(f),nome:f.name,mime,tamanho:f.size});added=true
 }
 $("attachmentError").textContent=errs.join(" ");if(added){renderAttachments();change()}
}
function showAccess(path){
 if(!path)return;const url=new URL(path,location.origin).href;
 $("accessUrl").value=url;$("openAccess").href=url;$("accessCopied").textContent="";$("accessDialog").showModal()
}
$("closeAccess").onclick=()=>$("accessDialog").close();
$("copyAccess").onclick=async()=>{try{await navigator.clipboard.writeText($("accessUrl").value);$("accessCopied").textContent="Link copiado para compartilhar."}catch{$("accessUrl").select();$("accessCopied").textContent="Copie o link selecionado."}};
$("addAttachment").onclick=()=>$("attachmentFiles").click();
$("attachmentFiles").onchange=e=>{selectAttachments([...e.target.files]);e.target.value=""};
function render(){
 const v=values();$("pNumero").textContent="Nº "+(v.numero||"A gerar");
 const author=$("proposalAuthor");
 if(author){author.hidden=!createdBy;author.textContent=createdBy?"Lançada por: "+createdBy:"";}$("pData").textContent=v.data?v.data.split("-").reverse().join("/"):"—";$("pDestinatario").textContent=v.destinatario||$("clienteNome").value||"—";$("pTitulo").textContent=v.titulo||"Título da proposta";$("pIntroducao").textContent=v.introducao;$("pPrazo").textContent=v.prazo;$("pPagamento").textContent=v.pagamento;$("pGarantia").textContent=v.garantia;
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
 for(const el of $("proposalForm").querySelectorAll("input,textarea,select,button"))if(!["newBtn","saveBtn","sendFinance"].includes(el.id)&&!el.closest("#financialActions"))el.disabled=!canEdit||pending||!!el.closest(".payment-section [hidden]");
 $("newBtn").disabled=pending;$("tabModelo").disabled=pending;$("tabSalvas").disabled=pending;$("newFromList").disabled=pending;
 $("saveBtn").disabled=!canEdit||pending||!selected;
 $("sendFinance").hidden=perms.criar===false&&!linked;
 $("sendFinance").disabled=!!linked||pending||perms.criar===false;
 $("sendFinanceHint").hidden=!!linked||perms.criar===false;
 $("sendFinanceHint").textContent=!official||dirty?"Salve a proposta oficial antes de encaminhar.":$("status").value!=="finalizada"?"Finalize e salve a proposta para encaminhar.":"Pronta para encaminhar ao departamento financeiro.";
 for(const k of ["pdfBtn","emailBtn","whatsappBtn"])$(k).disabled=!official||dirty||pending;
 $("emailBtn").disabled=$("emailBtn").disabled||!$("destinatario").value;
 $("accessBtn").hidden=!accessLink;$("accessBtn").disabled=dirty||pending;
 $("addAttachment").disabled=!canEdit||pending;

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
function fresh(){editingId=null;official=false;linked=null;accessLink=null;createdBy=null;setAttachments();dirty=true;searchSeq++;$("proposalForm").reset();$("data").value=today();$("numero").value="";$("titulo").value="Orçamento de Serviços de Solda e Fabricação";$("introducao").value="Conforme sua solicitação, encaminhamos nossa proposta comercial para a execução dos serviços abaixo:";$("prazo").value="A combinar";paymentLoad("A combinar");$("garantia").value="Conforme escopo dos serviços";$("itemsEditor").replaceChildren();setCustomer(null);addItem();render();show("modelo");feedback("")}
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
    small.textContent=(p.clienteNome||p.destinatario||"Sem cliente")+" · "+(p.tituloId?"Contas a Receber · #"+p.tituloId:p.status==="finalizada"?"Finalizada":"Rascunho")+(p.oficial?"":" · Registro anterior");
    const author=document.createElement("small");author.className="proposal-author-line";author.textContent="Lançada por: "+(p.criadoPorNome||p.criadoPorLogin||("Usuário #"+p.usuario_id));
    info.append(strong,small,author);
    if(p.tituloId){const tag=document.createElement("span");tag.className="finance-status-tag"+(p.recebidoFinanceiroEm||p.recebidoFinanceiro?" confirmed":"");tag.textContent=recebidoLabel(p)+recebidoQuando(p);info.append(tag)}
    const actions=document.createElement("div");actions.className="actions";actions.append(button(p.tituloId?"Visualizar":"Abrir / Editar",()=>openSaved(p.id)));
    if(p.tituloId&&p.link)actions.append(button("Copiar link de pagamento",()=>copyLink(p.link)));
    else if(!p.tituloId&&perms.criar){
     const b=button("Enviar para Contas a Receber",async()=>{
      if(p.oficial){if(p.status==="finalizada")return send(p.id)}
      await openSaved(p.id);feedback(p.oficial?"Finalize e salve a proposta antes de encaminhar.":"Vincule um cliente cadastrado, finalize e salve a proposta para encaminhar.",true);
     });b.className="finance-send";actions.append(b)
    }
    {const access=button("Link de acesso",async()=>{if(p.linkAcesso)return showAccess(p.linkAcesso);await openSaved(p.id);feedback("Vincule o cliente cadastrado e salve a proposta oficial para gerar o link de acesso.",true)});access.className="access-link";actions.append(access)}
    if(!p.oficial&&perms.excluir)actions.append(button("Excluir",async()=>{if(confirm("Excluir este registro anterior?"))try{await api("/"+p.id,{method:"DELETE"});await loadSaved();feedback("Registro excluído.")}catch(e){feedback(e.message,true)}}));
    row.append(info,actions);list.append(row);
   }
  }
  controls();
 }catch(e){if(!silent)feedback(e.message,true)}
}
async function openSaved(id){try{const {proposta:p}=await api("/"+id);searchSeq++;editingId=p.id;official=p.oficial;accessLink=p.linkAcesso||null;createdBy=p.criadoPorNome||p.criadoPorLogin||("Usuário #"+p.usuario_id);linked=p.tituloId?{tituloId:p.tituloId,link:p.link,recebidoFinanceiro:p.recebidoFinanceiro,recebidoFinanceiroEm:p.recebidoFinanceiroEm}:null;
 for(const key of fields)if(key!=="data")$(key).value=p[key]??"";paymentLoad($("pagamento").value);$("data").value=p.data_proposta?String(p.data_proposta).slice(0,10):today();$("itemsEditor").replaceChildren();for(const i of p.itens||[])addItem(i.descricao,i.valor,i.quantidade??1);setCustomer({...p.cliente,id:p.clienteId,email:p.destinatario});setAttachments(p.anexos||[]);dirty=false;render();show("modelo");feedback(linked?"Proposta vinculada ao financeiro.":official?"Proposta oficial carregada.":"Registro antigo: selecione um cliente cadastrado para oficializar.")}catch(e){feedback(e.message,true)}}
async function save(e){e.preventDefault();if(pending||linked||!selected)return feedback("Selecione um cliente cadastrado.",true);if(paymentInvalid)return feedback(paymentInvalid,true);const payload={...values(),itens:items(),clienteId:selected.id,manterAnexos:attachments.filter(a=>!a.file).map(a=>String(a.id))};if(!payload.itens.length)return feedback("Adicione pelo menos um serviço.",true);pending=true;controls();try{const method=editingId?"PUT":"POST";let options={method,body:JSON.stringify(payload)};
 const files=attachments.filter(a=>a.file);
 if(files.length){const form=new FormData();form.append("payload",JSON.stringify(payload));for(const a of files)form.append("anexos",a.file,a.nome);options={method,body:form,headers:{"X-Portal":"1"}}}
 const r=await api(editingId?"/"+editingId:"/",options);editingId=r.id;official=true;accessLink=r.linkAcesso||null;setAttachments(r.anexos||[]);$("numero").value=r.numero;if(r.cliente)setCustomer(r.cliente);dirty=false;feedback("Proposta oficial "+r.numero+" salva no servidor.");await loadSaved()}catch(e){feedback(e.message,true)}finally{pending=false;render()}}
async function search(t,seq){try{const r=await api("/clientes?busca="+encodeURIComponent(t));if(seq!==searchSeq)return;const box=$("clienteResultados");box.replaceChildren();if(!r.registros?.length){box.textContent="Cliente não encontrado. Cadastre em Cadastros → Clientes.";return}for(const c of r.registros){box.append(button(c.nome+" · "+(c.documento||"Sem documento"),async()=>{let n=++searchSeq;try{const d=await api("/clientes/"+c.id);if(n!==searchSeq)return;setCustomer(d.cliente);change();feedback("")}catch(e){feedback(e.message,true)}}))}}catch(e){if(seq===searchSeq)feedback(e.message,true)}}
$("clienteBusca").addEventListener("input",()=>{const term=$("clienteBusca").value,seq=++searchSeq;setCustomer(null);$("clienteBusca").value=term;change();clearTimeout(timer);if(term.trim().length>=2)timer=setTimeout(()=>search(term.trim(),seq),250)});
$("clearCustomer").onclick=()=>{searchSeq++;setCustomer(null);change();$("clienteBusca").focus()};
const shareText=()=>{const v=values();return "Proposta comercial Rodrinoxpro — Nº "+v.numero+"\n"+v.titulo+"\nCliente: "+$("clienteNome").value+"\nValor total: "+fmt.format(total())+"\nPrazo: "+v.prazo+"\nPagamento: "+v.pagamento+(accessLink?"\nProposta comercial em PDF: "+new URL(accessLink,location.origin).href:"")+(linked?"\nProtocolo de pagamento: "+new URL(linked.link,location.origin).href:"")};
$("proposalForm").onsubmit=save;$("addItem").onclick=()=>{addItem();change()};$("tabModelo").onclick=()=>show("modelo");$("tabSalvas").onclick=()=>show("salvas");$("newBtn").onclick=fresh;$("newFromList").onclick=fresh;fields.forEach(k=>$(k).addEventListener("input",change));$("sendFinance").onclick=enviarAtual;$("pdfBtn").onclick=()=>{if(official&&!dirty)window.open("/colaborador/api/propostas-comerciais/"+encodeURIComponent(editingId)+"/pdf","_blank","noopener,noreferrer")};$("accessBtn").onclick=()=>{if(accessLink&&!dirty)showAccess(accessLink)};$("emailBtn").onclick=()=>{if(!official||dirty)return;location.href="mailto:"+encodeURIComponent($("destinatario").value)+"?subject="+encodeURIComponent("Proposta comercial Rodrinoxpro "+$("numero").value)+"&body="+encodeURIComponent(shareText())};$("whatsappBtn").onclick=()=>{if(official&&!dirty)window.open("https://wa.me/?text="+encodeURIComponent(shareText()),"_blank","noopener,noreferrer")};fresh();void loadSaved();
function refreshFinance(){if(!document.hidden&&!pending&&(!$("savedSection").hidden||linked))void loadSaved(true)}
window.addEventListener("focus",refreshFinance);document.addEventListener("visibilitychange",refreshFinance);setInterval(refreshFinance,15000);
})();
