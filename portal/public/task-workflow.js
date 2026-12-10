"use strict";

function rtMineOrFollowing(task) {
  const userId=rtCurrentUser?.id;
  const assignedToUser=task.ownerId != null && String(task.ownerId)===String(userId);
  const awaitingThisUser=task.review?.state === "pending" && task.review.reviewer?.id != null && String(task.review.reviewer.id)===String(userId);
  return assignedToUser || awaitingThisUser;
}
function rtPending(task) { return task.review?.state === "pending"; }
function rtMyStep(task) { return String(task.ownerId)===String(rtCurrentUser?.id); }

function rtReviewSummary(task) {
  const review=task.review;
  if (!review) return "";
  const text=rtPending(task) ? "Aguardando revisão de "+review.reviewer.nome :
    review.state==="returned" ? "Ajuste solicitado por "+review.reviewer.nome : "Revisão aprovada por "+review.reviewer.nome;
  return '<small class="rt-review-summary">'+esc(text)+'</small>';
}

function rtReviewHistory(task) {
  const review=task.review, cutoff=Date.parse(review?.submittedAt);
  const events=(task.history||[]).filter(entry=>
    ["Etapa concluída e enviada para revisão","Ajuste solicitado","Revisão aprovada"].includes(entry.event) &&
    (!Number.isFinite(cutoff) || !Number.isFinite(Date.parse(entry.at)) || Date.parse(entry.at)<cutoff)
  );
  if (!events.length) return "";
  return '<details class="rt-review-history"><summary>Mensagens e decisões anteriores ('+events.length+')</summary>'+
    events.slice().reverse().map(entry=>'<article class="rt-review-history-entry"><strong>'+esc(entry.event)+'</strong>'+
      '<small>'+esc(entry.actor||"")+' · '+(entry.at?new Date(entry.at).toLocaleString("pt-BR"):"Sem data")+'</small>'+
      (entry.details?'<p style="white-space:pre-wrap;margin:4px 0">'+esc(entry.details)+'</p>':"")+
    '</article>').join("")+'</details>';
}
function rtReviewPanel(task) {
  const review=task.review;
  if (!review) return "";
  const canDecide=rtPending(task) && rtMyStep(task) && rtCan("tasks.status");
  return `<section class="rt-review-panel" aria-label="Entrega e revisão">
    <strong>Etapa entregue por ${esc(review.executor.nome)}</strong>
    <small>${esc(new Date(review.submittedAt).toLocaleString("pt-BR"))}</small>
    ${review.message?'<p>'+esc(review.message)+'</p>':""}
    ${review.feedback?'<strong>Ajuste solicitado</strong><p>'+esc(review.feedback)+'</p>':""}
    ${rtReviewHistory(task)}
    ${canDecide?`<button type="button" data-rt-decision="approve" data-id="${task.id}">Aprovar e concluir</button>
      <button type="button" data-rt-decision="return" data-id="${task.id}">Solicitar ajuste</button>`:""}
  </section>`;
}

function rtChecklistRow(task,item,index,editable=false) {
  const author=item.mark?.name, first=author?.trim().split(/\s+/)[0];
  const canChange=rtCan("tasks.checklist") && (!item.done || (item.mark?.by != null && String(item.mark.by)===String(rtCurrentUser?.id)));
  const attrs=`data-id="${task.id}" data-index="${index}"`;
  let photo="";
  const person=item.mark?.by != null && rtPeople.find(p=>String(p.id)===String(item.mark.by));
  if (person?.foto_url) {
    try {
      const url=new URL(person.foto_url,location.origin);
      if (url.origin===location.origin && /^https?:$/.test(url.protocol)) photo='<img class="rt-person-photo" loading="lazy" alt="" src="'+esc(url.href)+'">';
    } catch {}
  }
  return `<div class="rt-check rt-check-row${item.done?" rt-check-done":""}">
    <input type="checkbox" class="rt-check-toggle" ${attrs} aria-label="${esc(item.text)}" ${item.done?"checked":""} ${canChange?"":"disabled"}>
    <span class="rt-check-body"><span class="rt-check-text" tabindex="0" ${attrs}>${esc(item.text)}</span>
    ${item.done?`<small class="rt-check-author" title="${esc(author || "Sem identificação no histórico")}">
      ${first?'<span class="rt-check-avatar">'+esc(first[0])+photo+'</span>':""}${esc(first || "Autoria não registrada")}</small>`:""}</span>
    ${editable && canChange && !item.done?`<span class="rt-check-actions" style="display:none;gap:4px">
     <button type="button" class="rt-check-edit" aria-label="Editar item" ${attrs}>✎</button>
     <button type="button" class="rt-check-delete" aria-label="Excluir item" ${attrs}>🗑</button></span>`:""}
  </div>`;
}

function rtHandoffFields(task) {
  const reviewEnabled=rtMyStep(task) && rtCan("tasks.status") && task.status!=="concluida";
  const mode=rtPicker.mode || (reviewEnabled?"review":"next");
  return `<label>Finalidade<select class="rt-handoff-mode">
    ${reviewEnabled?`<option value="review" ${mode==="review"?"selected":""}>Enviar para revisão</option>`:""}
    <option value="next" ${mode==="next"?"selected":""}>Encaminhar para a próxima etapa de execução</option></select></label>
    <label>Mensagem para o responsável<textarea class="rt-handoff-message" rows="5" maxlength="4000"
    placeholder="Descreva sua entrega e o que precisa ser conferido.">${esc(rtPicker.message || "")}</textarea></label>`;
}
async function rtWorkflowAction(task,action) {
  if (!rtSharedReady || rtDirty || rtSyncing) {
    alert("Aguarde a sincronização antes de continuar.");rtDraw();return;
  }
  rtDirty=true;
  try {
    const response=await fetch("/colaborador/api/tasks-official/board/"+encodeURIComponent(task.id)+"/action",{
      method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Portal":"1"},
      body:JSON.stringify({...action,revision:rtRevision})
    });
    const result=await response.json();
    if (!response.ok) throw Error(result.erro || "Erro ao salvar a tarefa.");
    if (action.kind==="submit") rtPicker=null;
  } catch(error) {
    alert(error.message || "Falha ao salvar a tarefa.");
  } finally {
    rtDirty=false;
    rtRevision=null;
    await rtRefreshBoard();
  }
}
function rtToggleItem(input) {
  const task=rtState.tasks.find(t=>t.id===Number(input.dataset.id));
  const index=Number(input.dataset.index), item=task?.checklist?.[index];
  if (!item) return;
  const done=input.checked;
  input.disabled=true;
  void rtWorkflowAction(task,{kind:"check",index,done});
}

document.addEventListener("input",event=>{
  if (!rtPicker || !event.target.closest(".rt-person-picker")) return;
  const field=event.target;
  if (field.matches(".rt-handoff-message")) rtPicker.message=field.value;
  if (field.matches(".rt-handoff-mode")) rtPicker.mode=field.value;
  if (field.matches(".rt-person-select")) rtPicker.personId=field.value;
});
document.addEventListener("click",event=>{
  const button=event.target.closest("[data-rt-decision]");
  if (!button) return;
  const task=rtState.tasks.find(t=>t.id===Number(button.dataset.id));
  if (!task || !rtPending(task) || !rtMyStep(task)) return;
  const kind=button.dataset.rtDecision;
  let message="";
  if (kind==="return") {
    message=prompt("Qual ajuste "+task.review.executor.nome+" precisa fazer?");
    if (message===null) return;
    if (!message.trim()) {alert("Descreva o ajuste necessário.");return;}
  }
  void rtWorkflowAction(task,{kind,message});
});
