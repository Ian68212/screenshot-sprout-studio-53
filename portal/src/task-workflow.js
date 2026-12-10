import { isDeepStrictEqual as same } from "node:util";

const eqId = (a,b) => a != null && b != null && String(a) === String(b);
const stamped = task => (task?.checklist || []).filter(item => item.done || item.mark);
const markKey = item => JSON.stringify([item.text,item.done,item.mark ?? null]);
const reviewPending = task => task?.review?.state === "pending";
const history = task => task?.history || [];

export function workflowWriteError(previous, next) {
  if (!Array.isArray(next.checklist ?? []) || next.checklist?.some(item => !item || typeof item.text !== "string"))
    return "Checklist inválido.";
  if (!same(previous?.checklist,next.checklist) &&
      !same(stamped(previous).map(markKey).sort(),stamped(next).map(markKey).sort()))
    return "A marcação só pode ser alterada pelo próprio autor no checklist.";
  if (!same(previous?.review,next.review)) return "Use as ações de revisão da tarefa.";
  if (reviewPending(previous) && ["owner","ownerId","ownerEmail","status","projectId"].some(key => !same(previous[key],next[key])))
    return "A tarefa aguarda a decisão do revisor.";
  if (!same(previous?.history,next.history)) {
    const old = history(previous), events = history(next);
    if (!Array.isArray(events) || !same(old,events.slice(0,old.length)) ||
        events.slice(old.length).some(event => event.workflow || event.event === "Checklist atualizado"))
      return "Histórico da tarefa protegido.";
  }
}

export function legacyMarks(state) {
  const tasks = [...state.tasks,...state.trash.flatMap(entry => entry.tasks || (entry.task ? [entry.task] : []))];
  const result = [];
  for (const task of tasks) {
    const items = task.checklist || [];
    for (const item of items) {
      if (!item.done || item.mark || items.filter(other => other.text === item.text).length !== 1) continue;
      // Old events reference the label only. A rename or a deleted namesake makes that attribution ambiguous.
      const events = history(task);
      if (events.some(e => (e.event === "Item do checklist excluído" && e.details === item.text) ||
          (e.event === "Item do checklist editado" && e.details?.split(" → ").includes(item.text)))) continue;
      const last = events.findLast(e => e.event === "Checklist atualizado" &&
        (e.details === "Concluiu: "+item.text || e.details === "Reabriu: "+item.text));
      if (last?.actor && last.details === "Concluiu: "+item.text) result.push({item,last});
    }
  }
  return result;
}

export function recoverMarks(candidates, users) {
  for (const {item,last} of candidates) {
    const matches = users.filter(person => person.nome === last.actor);
    item.mark = {by:matches.length === 1 ? matches[0].id : null, name:last.actor, at:last.at || null};
  }
}

const fail = (message,status=403) => { throw Object.assign(new Error(message),{status}); };
const identity = user => ({id:user.id,nome:user.nome,email:user.email || ""});
function assign(task,person) {
  task.ownerId = person.id;
  task.owner = person.nome;
  task.ownerEmail = person.email || "";
}

export function applyTaskAction({task,project,user,policy,action,person,at=new Date().toISOString()}) {
  const can = key => policy.grants[key] === true;
  const mine = eqId(task.ownerId,user.id);
  const inScope = mine || eqId(task.createdById,user.id) || policy.scope === "all" ||
    (project.visibility === "private" && eqId(project.createdById,user.id));
  const log = (event,details) => (task.history ??= []).push({at,actor:user.nome,actorId:user.id,event,details,workflow:true});
  if (project.archivedAt || !can("projects.view")) fail("A tarefa não está disponível para esta ação.");
  if (action.kind === "check") {
    const item = task.checklist?.[action.index];
    if (!Number.isSafeInteger(action.index) || !item || typeof action.done !== "boolean") fail("Item inválido.",400);
    const author = eqId(item.mark?.by,user.id);
    if (!can("tasks.checklist") || !(inScope || author)) fail("Sem permissão para alterar este checklist.");
    if (Boolean(item.done) === action.done) return;
    if (item.done && !author) fail("Somente quem marcou este item pode desmarcá-lo.");
    item.done = action.done;
    if (item.done) item.mark = {by:user.id,name:user.nome,at};
    else delete item.mark;
    log("Checklist atualizado",(item.done ? "Concluiu: " : "Reabriu: ")+item.text);
    return;
  }

  if (!can("tasks.status") || !mine) fail("Somente o responsável atual pode concluir esta etapa.");
  const message = action.message ?? "";
  if (typeof message !== "string" || message.length > 4000) fail("A mensagem deve ter até 4.000 caracteres.",400);
  const note = message.trim();
  if (action.kind === "submit") {
    if (!can("tasks.assign") || project.visibility === "private") fail("Sem permissão para encaminhar esta tarefa.");
    if (reviewPending(task) || task.status === "concluida") fail("A tarefa não está disponível para encaminhamento.",409);
    if (!person || eqId(person.id,user.id)) fail("Selecione outro colaborador ativo para revisar.",400);
    task.review = {state:"pending",executor:identity(user),reviewer:identity(person),message:note,submittedAt:at};
    task.status = "revisao";
    assign(task,person);
    log("Etapa concluída e enviada para revisão","Revisão de "+person.nome+(note?"\n"+note:""));
    return;
  }
  if (!reviewPending(task) || !eqId(task.review.reviewer.id,user.id)) fail("A revisão não está atribuída a você.");
  if (action.kind === "approve") {
    task.review.state = "approved";
    task.status = "concluida";
    log("Revisão aprovada","Tarefa concluída por "+user.nome+".");
  } else if (action.kind === "return") {
    if (!note) fail("Descreva o ajuste necessário.",400);
    task.review.state = "returned";
    task.review.feedback = note;
    task.status = "andamento";
    assign(task,task.review.executor);
    log("Ajuste solicitado","Devolvida para "+task.owner+"\n"+note);
  } else fail("Ação desconhecida.",400);
  task.review.decidedAt = at;
}
