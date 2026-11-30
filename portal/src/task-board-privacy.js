import { isDeepStrictEqual } from "node:util";

const id = value => String(value);
const validId = value => (typeof value === "number" || typeof value === "string") &&
 /^[1-9]\d*$/.test(id(value)) && Number.isSafeInteger(Number(value));
const owner = (project, user) => validId(project.createdById) && id(project.createdById) === id(user.id);
export const isPrivateProject = project => project?.visibility === "private";
export const canReadProject = (project, user) => Boolean(project) &&
 (!isPrivateProject(project) || user.perfil === "admin" || owner(project, user));

export function visibleTaskBoard(state, user) {
 const projects = state.projects.filter(project => canReadProject(project, user));
 const projectIds = new Set(projects.map(project => id(project.id)));
 return {
  projects,
  tasks: state.tasks.filter(task => projectIds.has(id(task.projectId))),
  trash: state.trash.filter(entry => entry.kind === "project" && canReadProject(entry.project, user))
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
 const addTask = (task, project) => {
  if (!validId(task?.id) || tasks.has(id(task.id)) || !project || id(task.projectId) !== id(project.id)) return false;
  tasks.set(id(task.id), task);
  return true;
 };
 if (!state.projects.every(addProject)) return null;
 if (!state.tasks.every(task => addTask(task, projects.get(id(task?.projectId))))) return null;
 for (const entry of state.trash) {
  if (entry?.kind !== "project" || !Array.isArray(entry.tasks) || !addProject(entry.project) ||
      !entry.tasks.every(task => addTask(task, entry.project))) return null;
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
   if (!owner(project, user)) return blocked;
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
  if (!previous && retired.has(key)) return blocked;
  if (previous && hidden.has(id(previous.projectId))) return blocked;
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
  if (!hidden.has(id(task.projectId)) && !next.tasks.has(key)) retired.add(key);
 }
 return {
  newTasks: [...next.tasks.keys()].filter(key => !prior.tasks.has(key)),
  conversions: [...prior.tasks.values()].filter(task => conversions.has(id(task.projectId))).map(task => id(task.id)),
  state: {
   retiredTaskIds: [...retired],
   projects: [...incoming.projects, ...before.projects.filter(project => hidden.has(id(project.id)))],
   tasks: [...incoming.tasks, ...before.tasks.filter(task => hidden.has(id(task.projectId)))],
   trash: [...incoming.trash, ...before.trash.filter(entry => hidden.has(id(entry.project.id)))]
  }
 };
}
