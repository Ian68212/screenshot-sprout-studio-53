import { isDeepStrictEqual } from "node:util";

import { workflowWriteError } from "./task-workflow.js";

const id = value => String(value);
const validId = value => (typeof value === "number" || typeof value === "string") &&
 /^[1-9]\d*$/.test(id(value)) && Number.isSafeInteger(Number(value));
const owner = (project, user) => validId(project.createdById) && id(project.createdById) === id(user.id);
export const isPrivateProject = project => project?.visibility === "private";
export const canReadProject = (project, user) => Boolean(project) &&
 (!isPrivateProject(project) || user.perfil === "admin" || owner(project, user));

const isProjectTrash = entry => (entry.kind ?? entry.type) === "project";
const isTaskTrash = entry => (entry.kind ?? entry.type) === "task";

function projectIndex(state) {
 return new Map([...state.projects,...state.trash.filter(isProjectTrash).map(entry=>entry.project)]
  .map(project=>[id(project.id),project]));
}

function canReadTrash(entry, projects, user) {
 if (isProjectTrash(entry)) return canReadProject(entry.project,user);
 if (!isTaskTrash(entry)) return false;
 const project=projects.get(id(entry.task.projectId));
 return project ? canReadProject(project,user) : user.perfil === "admin";
}

export function findTaskInBoard(state, taskId) {
 let task=state.tasks.find(task=>id(task.id)===id(taskId));
 const trashed=!task;
 if (trashed) {
  for (const entry of state.trash) {
   if (isProjectTrash(entry)) task=entry.tasks.find(task=>id(task.id)===id(taskId));
   if (isTaskTrash(entry) && id(entry.task.id)===id(taskId)) task=entry.task;
   if (task) break;
  }
 }
 return task && {task, project:projectIndex(state).get(id(task.projectId)), trashed};
}

// Membership is derived from accepted board records, never from client-supplied membership lists.
function participation(state, previous={}) {
 const projects=projectIndex(state), result=Object.create(null);
 for(const [key,p] of projects){
  const members=new Set(Array.isArray(previous[key])?previous[key].filter(validId).map(id):[]);
  if(validId(p.createdById))members.add(id(p.createdById));
  result[key]=members;
 }
 const record=t=>{const members=result[id(t.projectId)];if(!members)return;for(const v of [t.ownerId,t.createdById,t.review?.executor.id,t.review?.reviewer.id])if(validId(v))members.add(id(v));};
 state.tasks.forEach(record);
 for(const e of state.trash){if(isProjectTrash(e))e.tasks.forEach(record);else if(isTaskTrash(e))record(e.task);}
 return Object.fromEntries(Object.entries(result).map(([key,members])=>[key,[...members]]));
}
export function visibleTaskBoard(state, user) {
 const indexed = projectIndex(state);
 const projects = state.projects.filter(project => canReadProject(project, user));
 const projectIds = new Set(projects.map(project => id(project.id)));
 const memberships=participation(state,state.participation||{});
 return {
  projects,
  participatedProjectIds: projects.filter(p=>memberships[id(p.id)]?.includes(id(user.id))).map(p=>p.id),
  tasks: state.tasks.filter(task => projectIds.has(id(task.projectId))),
  trash: state.trash.filter(entry => canReadTrash(entry, indexed, user))
 };
}

function indexBoard(state) {
 const projects = new Map();
 const tasks = new Map();
 const addProject = project => {
  if (!validId(project?.id) || projects.has(id(project.id)) ||
      ![undefined, "shared", "private"].includes(project.visibility)) return false;
  projects.set(id(project.id), project);
  return true;
 };
 const addTask = (task, project, allowOrphan=false) => {
  if (!validId(task?.id) || tasks.has(id(task.id)) || !validId(task.projectId) || (!project && !allowOrphan) || (project && id(task.projectId) !== id(project.id))) return false;
  tasks.set(id(task.id), task);
  return true;
 };
 if (!state.projects.every(addProject)) return null;
 if (!state.tasks.every(task => addTask(task, projects.get(id(task?.projectId))))) return null;
 for (const entry of state.trash) {
  if (!entry || (!isProjectTrash(entry) && !isTaskTrash(entry))) return null;
  if (isProjectTrash(entry) && (!Array.isArray(entry.tasks) || !addProject(entry.project) ||
      !entry.tasks.every(task => addTask(task, entry.project)))) return null;
 }
 for (const entry of state.trash.filter(isTaskTrash)) {
  if (!addTask(entry.task,projects.get(id(entry.task?.projectId)),true)) return null;
 }
 return { projects, tasks };
}

export function mergeTaskBoard(before, incoming, user) {
 const prior = indexBoard(before);
 const next = indexBoard(incoming);
 if (!prior || !next) return { error: "Identificadores ou registros do quadro inválidos." };

 const hidden = new Set([...prior.projects].filter(([, project]) => !canReadProject(project, user)).map(([key]) => key));
 const blocked = { error: "Alteração de projeto ou tarefa não autorizada." };
 const conversions = new Set();
 const visibilityChanges = new Set();
 const retired = new Set(before.retiredTaskIds || []);
 for (const [key, project] of next.projects) {
  if (hidden.has(key)) return blocked;
  const previous = prior.projects.get(key);
  if (!previous) {
   if (!owner(project, user) || [...prior.tasks.values()].some(task=>id(task.projectId)===key)) return blocked;
   continue;
  }
  if (!isDeepStrictEqual(previous.createdById, project.createdById) ||
      !isDeepStrictEqual(previous.createdBy, project.createdBy)) return blocked;
  if (isPrivateProject(previous) !== isPrivateProject(project)) {
   if (!owner(previous, user)) return blocked;
   visibilityChanges.add(key);
   if (isPrivateProject(project)) conversions.add(key);
  }
 }
 for (const [key, task] of next.tasks) {
  const previous = prior.tasks.get(key);
  const error = workflowWriteError(previous,task);
  if (error) return {error};
  if (!previous && (retired.has(key) || !next.projects.has(id(task.projectId)))) return blocked;
  if (previous && (hidden.has(id(previous.projectId)) || (!prior.projects.has(id(previous.projectId)) && user.perfil !== "admin"))) return blocked;
  const project = next.projects.get(id(task.projectId));
  if (previous && id(previous.projectId) !== id(task.projectId) &&
      (isPrivateProject(prior.projects.get(id(previous.projectId))) || isPrivateProject(project))) return blocked;
  if (isPrivateProject(project)) {
   const unchangedAssignment = previous && ["ownerId", "owner", "ownerEmail", "manager"]
    .every(field => isDeepStrictEqual(previous[field], task[field]));
   if (!unchangedAssignment && (!owner(project, { id: task.ownerId }) ||
      task.owner !== user.nome || (task.ownerEmail || "") !== (user.email || "") ||
      (task.manager && task.manager !== user.nome) || !owner(project, user))) return blocked;
  }
 }

 // Attachments use task IDs independently of the board. Do not let a conversion
 // discard or replace tasks in the same save, including tasks in the trash.
 for (const [key, task] of prior.tasks) {
  if (visibilityChanges.has(id(task.projectId)) && !isDeepStrictEqual(task, next.tasks.get(key))) return blocked;
  if ((prior.projects.has(id(task.projectId)) ? !hidden.has(id(task.projectId)) : user.perfil === "admin") && !next.tasks.has(key)) retired.add(key);
 }
 const combined={projects:[...incoming.projects,...before.projects.filter(p=>hidden.has(id(p.id)))],tasks:[...incoming.tasks,...before.tasks.filter(t=>hidden.has(id(t.projectId)))],trash:[...incoming.trash,...before.trash.filter(e=>!canReadTrash(e,prior.projects,user))]};
 return {
  newTasks: [...next.tasks.keys()].filter(key => !prior.tasks.has(key)),
  conversions: [...prior.tasks.values()].filter(task => conversions.has(id(task.projectId))).map(task => id(task.id)),
  state: {
   participation: participation(combined,participation(before,before.participation||{})),
   retiredTaskIds: [...retired],
   projects: [...incoming.projects, ...before.projects.filter(project => hidden.has(id(project.id)))],
   tasks: [...incoming.tasks, ...before.tasks.filter(task => hidden.has(id(task.projectId)))],
   trash: [...incoming.trash, ...before.trash.filter(entry => !canReadTrash(entry, prior.projects, user))]
  }
 };
}
