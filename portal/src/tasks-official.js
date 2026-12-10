import { applyTaskAction, legacyMarks, recoverMarks } from "./task-workflow.js";
import { canReadProject } from "./task-board-privacy.js";
import { moduleLevel } from "./module-access.js";
import { isDeepStrictEqual as same } from "node:util";
import { Router } from "express";
import { q } from "./db.js";
import { exigir } from "./auth.js";
import { taskPolicy } from "./access-profiles.js";
import { mergeTaskBoard, visibleTaskBoard } from "./task-board-privacy.js";
import { taskDriveAttachments } from "./task-attachments.js";
import { driveFileIsOwnerOnly } from "./drive-storage.js";
export const tasksRouter = Router();
tasksRouter.use(exigir("painel"));
tasksRouter.use(async(req,res,next)=>{try{req.tasksLevel=await moduleLevel(req.usuario,"tarefas","colaborador");if(req.tasksLevel==="none")return res.status(403).json({erro:"Gestão de Tarefas não autorizada"});next();}catch(e){next(e)}});
let setupPromise;
async function setup(){
 if(!setupPromise)setupPromise=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS rp_task_projects (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(160) NOT NULL, created_by INT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(created_by)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_task_items (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, project_id BIGINT UNSIGNED NOT NULL, title VARCHAR(220) NOT NULL, description TEXT NULL, owner_id INT NULL, priority ENUM('baixa','normal','alta','urgente') NOT NULL DEFAULT 'normal', status ENUM('a_fazer','andamento','revisao','concluida') NOT NULL DEFAULT 'a_fazer', due_date DATE NULL, created_by INT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, INDEX(project_id), INDEX(owner_id), FOREIGN KEY(project_id) REFERENCES rp_task_projects(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_task_comments (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, task_id BIGINT UNSIGNED NOT NULL, author_id INT NOT NULL, body TEXT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(task_id), FOREIGN KEY(task_id) REFERENCES rp_task_items(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 })().catch(e=>{setupPromise=null;throw e});
 return setupPromise;
}
const wrap=f=>(req,res,next)=>Promise.resolve().then(()=>setup()).then(()=>f(req,res)).catch(next);
const admin=req=>req.usuario.perfil==="admin";
const legacyAdmin=req=>req.tasksLevel==="admin";
const validId=v=>/^\d+$/.test(String(v))&&Number(v)>0;
tasksRouter.get("/projects",wrap(async(req,res)=>{
 const rows=legacyAdmin(req)?await q("SELECT * FROM rp_task_projects ORDER BY id DESC"):await q("SELECT DISTINCT p.* FROM rp_task_projects p JOIN rp_task_items t ON t.project_id=p.id WHERE t.owner_id=? OR t.created_by=? ORDER BY p.id DESC",[req.usuario.id,req.usuario.id]);
 res.json(rows);
}));
tasksRouter.post("/projects",wrap(async(req,res)=>{
 if(!legacyAdmin(req))return res.status(403).json({erro:"Somente administradores podem criar projetos"});
 const name=String(req.body?.name||"").trim().slice(0,160);
 if(!name)return res.status(400).json({erro:"Informe o nome"});
 const out=await q("INSERT INTO rp_task_projects(name,created_by) VALUES (?,?)",[name,req.usuario.id]);res.status(201).json({id:out.insertId});
}));
tasksRouter.get("/items",wrap(async(req,res)=>{
 const rows=legacyAdmin(req)?await q("SELECT t.*,p.name project_name,u.nome owner_name FROM rp_task_items t JOIN rp_task_projects p ON p.id=t.project_id LEFT JOIN usuarios u ON u.id=t.owner_id ORDER BY t.id DESC"):await q("SELECT t.*,p.name project_name,u.nome owner_name FROM rp_task_items t JOIN rp_task_projects p ON p.id=t.project_id LEFT JOIN usuarios u ON u.id=t.owner_id WHERE t.owner_id=? OR t.created_by=? ORDER BY t.id DESC",[req.usuario.id,req.usuario.id]);
 res.json(rows);
}));
tasksRouter.post("/items",wrap(async(req,res)=>{
 if(!legacyAdmin(req))return res.status(403).json({erro:"Somente administradores podem delegar"});
 const {project_id,owner_id}=req.body||{},title=String(req.body?.title||"").trim().slice(0,220),description=String(req.body?.description||"").slice(0,10000);
 if(!validId(project_id)||!title||owner_id!=null&&!validId(owner_id))return res.status(400).json({erro:"Dados inválidos"});
 const [p]=await q("SELECT id FROM rp_task_projects WHERE id=?",[project_id]);if(!p)return res.status(404).json({erro:"Projeto não encontrado"});
 if(owner_id!=null){const [u]=await q("SELECT id FROM usuarios WHERE id=? AND ativo=1",[owner_id]);if(!u)return res.status(400).json({erro:"Responsável inválido"});}
 const priority=["baixa","normal","alta","urgente"].includes(req.body?.priority)?req.body.priority:"normal";
 const due=req.body?.due_date||null;if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))return res.status(400).json({erro:"Prazo inválido"});
 const out=await q("INSERT INTO rp_task_items(project_id,title,description,owner_id,priority,due_date,created_by) VALUES (?,?,?,?,?,?,?)",[project_id,title,description,owner_id??null,priority,due,req.usuario.id]);res.status(201).json({id:out.insertId});
}));
tasksRouter.patch("/items/:id",wrap(async(req,res)=>{
 if(!validId(req.params.id))return res.status(400).json({erro:"ID inválido"});
 const [t]=await q("SELECT * FROM rp_task_items WHERE id=?",[req.params.id]);if(!t)return res.status(404).json({erro:"Tarefa não encontrada"});
 if(!legacyAdmin(req)&&Number(t.owner_id)!==Number(req.usuario.id))return res.status(403).json({erro:"Sem acesso"});
 const status=req.body?.status;if(!["a_fazer","andamento","revisao","concluida"].includes(status))return res.status(400).json({erro:"Status inválido"});
 await q("UPDATE rp_task_items SET status=? WHERE id=?",[status,t.id]);res.json({ok:true});
}));

tasksRouter.get("/comments/:id",wrap(async(req,res)=>{
 if(!validId(req.params.id))return res.status(400).json({erro:"ID inválido"});
 const [task]=await q("SELECT owner_id,created_by FROM rp_task_items WHERE id=?",[req.params.id]);
 if(!task)return res.status(404).json({erro:"Tarefa não encontrada"});
 if(!legacyAdmin(req)&&Number(task.owner_id)!==Number(req.usuario.id)&&Number(task.created_by)!==Number(req.usuario.id))return res.status(403).json({erro:"Sem acesso"});
 res.json(await q("SELECT c.id,c.body,c.created_at,u.nome author_name FROM rp_task_comments c JOIN usuarios u ON u.id=c.author_id WHERE c.task_id=? ORDER BY c.id ASC",[req.params.id]));
}));
tasksRouter.post("/comments/:id",wrap(async(req,res)=>{
 if(!validId(req.params.id))return res.status(400).json({erro:"ID inválido"});
 const [task]=await q("SELECT owner_id,created_by FROM rp_task_items WHERE id=?",[req.params.id]);
 if(!task)return res.status(404).json({erro:"Tarefa não encontrada"});
 if(!legacyAdmin(req)&&Number(task.owner_id)!==Number(req.usuario.id)&&Number(task.created_by)!==Number(req.usuario.id))return res.status(403).json({erro:"Sem acesso"});
 const body=String(req.body?.body||"").trim();
 if(!body||body.length>4000)return res.status(400).json({erro:"Comentário deve ter entre 1 e 4000 caracteres"});
 const result=await q("INSERT INTO rp_task_comments(task_id,author_id,body) VALUES (?,?,?)",[req.params.id,req.usuario.id,body]);
 res.status(201).json({id:result.insertId});
}));

tasksRouter.delete("/items/:id",wrap(async(req,res)=>{
 if(!legacyAdmin(req))return res.status(403).json({erro:"Somente administradores podem excluir tarefas"});
 if(!validId(req.params.id))return res.status(400).json({erro:"ID inválido"});
 const rows=await q("SELECT id FROM rp_task_items WHERE id=?",[req.params.id]);
 if(!rows.length)return res.status(404).json({erro:"Tarefa não encontrada"});
 await q("DELETE FROM rp_task_comments WHERE task_id=?",[req.params.id]);
 await q("DELETE FROM rp_task_items WHERE id=?",[req.params.id]);
 res.json({ok:true});
}));
tasksRouter.delete("/projects/:id",wrap(async(req,res)=>{
 if(!legacyAdmin(req))return res.status(403).json({erro:"Somente administradores podem excluir projetos"});
 if(!validId(req.params.id))return res.status(400).json({erro:"ID inválido"});
 const rows=await q("SELECT id FROM rp_task_projects WHERE id=?",[req.params.id]);
 if(!rows.length)return res.status(404).json({erro:"Projeto não encontrado"});
 const items=await q("SELECT id FROM rp_task_items WHERE project_id=?",[req.params.id]);
 for(const item of items)await q("DELETE FROM rp_task_comments WHERE task_id=?",[item.id]);
 await q("DELETE FROM rp_task_items WHERE project_id=?",[req.params.id]);
 await q("DELETE FROM rp_task_projects WHERE id=?",[req.params.id]);
 res.json({ok:true});
}));

/* Shared state for the approved full Tasks interface. Starts empty; never imports browser demos. */
export async function ensureTaskBoard(){
 await q("CREATE TABLE IF NOT EXISTS rp_task_board (id INT PRIMARY KEY, revision BIGINT NOT NULL DEFAULT 0, state_json LONGTEXT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("INSERT IGNORE INTO rp_task_board(id,revision,state_json) VALUES (1,0,'{\"projects\":[],\"tasks\":[],\"trash\":[]}')");
}
async function readBoard(){
 const [row]=await q("SELECT revision,state_json FROM rp_task_board WHERE id=1");
 return {revision:Number(row.revision),state:JSON.parse(row.state_json)};
}
function saveRevision(json,revision){
 return q("UPDATE rp_task_board SET state_json=?,revision=revision+1 WHERE id=1 AND revision=?",[json,revision]);
}
async function readWithChecklistAuthors(){
 const board=await readBoard();
 const candidates=legacyMarks(board.state);
 if(!candidates.length)return board;
 recoverMarks(candidates,await q("SELECT id,nome FROM usuarios"));
 const saved=await saveRevision(JSON.stringify(board.state),board.revision);
 if(!saved.affectedRows)return readBoard();
 board.revision++;
 return board;
}
tasksRouter.get("/board",wrap(async(req,res)=>{
 await ensureTaskBoard();
 res.setHeader("Cache-Control","no-store");
 const policy=await taskPolicy(req.usuario);
 if(!policy.grants["projects.view"])return res.status(403).json({erro:"Visualização de projetos não autorizada."});
 const {revision,state}=await readWithChecklistAuthors();
 res.json({revision,state:visibleTaskBoard(state,req.usuario),permissions:policy,moduleLevel:req.tasksLevel,user:{id:req.usuario.id,nome:req.usuario.nome,email:req.usuario.email,perfil:req.usuario.perfil}});
}));
tasksRouter.post("/board/:id/action",wrap(async(req,res)=>{
 const action=req.body||{}, user=req.usuario;
 const board=await readBoard();
 if(action.revision!==board.revision)return res.status(409).json({erro:"O quadro mudou. Confira os dados atualizados e tente novamente."});
 const task=board.state.tasks.find(t=>String(t.id)===req.params.id);
 const project=task && board.state.projects.find(p=>String(p.id)===String(task.projectId));
 if(!canReadProject(project,user))return res.status(404).json({erro:"Tarefa indisponível."});
 const policy=await taskPolicy(user);
 let person;
 if(action.kind==="submit" && validId(action.reviewerId))
   [person]=await q("SELECT id,nome,email FROM usuarios WHERE id=? AND ativo=1",[action.reviewerId]);
 try { applyTaskAction({task,project,user,policy,action,person}); }
 catch(error){if(!error.status)throw error;return res.status(error.status).json({erro:error.message});}
 const json=JSON.stringify(board.state);
 if(json.length>3000000)return res.status(413).json({erro:"Limite do quadro excedido"});
 const saved=await saveRevision(json,board.revision);
 if(!saved.affectedRows)return res.status(409).json({erro:"O quadro mudou. Confira os dados atualizados e tente novamente."});
 res.json({revision:board.revision+1});
}));
tasksRouter.put("/board",wrap(async(req,res)=>{
 const state=req.body?.state,revision=req.body?.revision;
 if(!state||!Array.isArray(state.projects)||!Array.isArray(state.tasks)||!Array.isArray(state.trash)||!Number.isSafeInteger(revision))return res.status(400).json({erro:"Estado inválido"});
 if(state.projects.length>1000||state.tasks.length>10000||state.trash.length>10000)return res.status(413).json({erro:"Limite excedido"});
 const [current]=await q("SELECT revision,state_json FROM rp_task_board WHERE id=1");
 if(!current||Number(current.revision)!==revision)return res.status(409).json({erro:"O quadro foi alterado. Atualize antes de salvar."});
 const stored=JSON.parse(current.state_json);
 const merged=mergeTaskBoard(stored,state,req.usuario);
 if(merged.error)return res.status(403).json({erro:merged.error});
 const json=JSON.stringify(merged.state);
 if(merged.state.projects.length>1000||merged.state.tasks.length>10000||merged.state.trash.length>10000||json.length>3000000)
   return res.status(413).json({erro:"Limite do quadro excedido"});
 if(req.tasksLevel!=="admin"){
   const policy=await taskPolicy(req.usuario);
   const grants=policy.grants;
   if(!grants["projects.view"])return res.status(403).json({erro:"Visualização de projetos não autorizada."});
   const before=visibleTaskBoard(stored,req.usuario);
   const userId=Number(req.usuario.id);
   const ownedPrivateProjects=new Set(before.projects.filter(p=>p.visibility==="private"&&Number(p.createdById)===userId).map(p=>String(p.id)));
   const allowed=(task)=>{
     if(policy.scope==="all")return true;
     if(ownedPrivateProjects.has(String(task.projectId)))return true;
     if(Number(task.ownerId)===userId||Number(task.createdById)===userId)return true;
     if(policy.scope==="sector")return false; // Sem identificador de setor no quadro legado: negar por padrão.
     return false;
   };
   const has=(action)=>grants[action]===true;
   const deny=(message)=>res.status(403).json({erro:message});
   if(!same(before.trash,state.trash)){
     if(policy.scope!=="all"||!has("trash.view"))return deny("Sem permissão para alterar a lixeira.");
     const key=e=>String(e.kind??e.type)+":"+String((e.project??e.task)?.id);
     const oldTrash=new Map(before.trash.map(e=>[key(e),e])),newTrash=new Map(state.trash.map(e=>[key(e),e]));
     if(oldTrash.size!==before.trash.length||newTrash.size!==state.trash.length)return deny("Registros duplicados na lixeira.");
     for(const [k,e] of newTrash){const old=oldTrash.get(k);if(old){if(!same(old,e))return deny("Registro da lixeira protegido.");continue;}
       const project=(e.kind??e.type)==="project";
       if(!has(project?"projects.delete":"tasks.delete"))return deny("Sem permissão para excluir.");
       const original=(project?before.projects:before.tasks).find(x=>String(x.id)===String((e.project??e.task)?.id));
       if(!original||!same(original,e.project??e.task))return deny("Registro original inválido.");
       const deletedAt=Date.parse(e.deletedAt);if(!Number.isFinite(deletedAt)||Math.abs(Date.now()-deletedAt)>300000)return deny("Data de exclusão inválida.");
       if(project){const tasks=before.tasks.filter(t=>String(t.projectId)===String(original.id));if(!same(tasks,e.tasks))return deny("Tarefas do projeto protegidas.");}
     }
     for(const [k,e] of oldTrash)if(!newTrash.has(k)){
       if(!has("trash.restore"))return deny("Sem permissão para restaurar.");
       const deletedAt=Date.parse(e.deletedAt);if(!Number.isFinite(deletedAt)||deletedAt>Date.now()||Date.now()-deletedAt>=2592000000)return deny("Prazo de restauração encerrado.");
       const project=(e.kind??e.type)==="project",record=e.project??e.task;
       if(!(project?state.projects:state.tasks).some(x=>same(x,record)))return deny("Exclusão definitiva restrita ao administrador.");
       if(project&&!e.tasks.every(t=>state.tasks.some(x=>same(x,t))))return deny("Restauração incompleta.");
     }
   }
   const previousProjects=new Map(before.projects.map(p=>[String(p.id),p]));
   const currentProjects=new Map(state.projects.map(p=>[String(p.id),p]));
   if(currentProjects.size!==state.projects.length||previousProjects.size!==before.projects.length)return deny("Projetos duplicados.");
   for(const p of state.projects){
     const old=previousProjects.get(String(p.id));
     if(!old&&before.trash.some(e=>(e.kind??e.type)==="project"&&same(e.project,p))&&has("trash.restore"))continue;
     if(!old&&!has("projects.create"))return deny("Sem permissão para criar projetos.");
     if(!old&&Number(p.createdById)!==userId)return deny("Criador do projeto inválido.");
     if(old&&!same(old.archivedAt,p.archivedAt)){
       if(policy.scope!=="all"||!has("projects.archive"))return deny("Sem permissão para arquivar ou desarquivar projetos.");
       if(p.archivedAt!==undefined&&(typeof p.archivedAt!=="string"||!Number.isFinite(Date.parse(p.archivedAt))))return deny("Data de arquivamento inválida.");
       const changed=Object.keys({...old,...p}).filter(field=>!same(old[field],p[field]));
       if(changed.every(field=>field==="archivedAt"||field==="history")){
         if(!Array.isArray(p.history)||!same((old.history||[]),p.history.slice(0,(old.history||[]).length)))return deny("Histórico anterior protegido.");
         continue;
       }
     }
     if(old&&!same(old,p)&&!has("projects.edit")){
       const changed=Object.keys({...old,...p}).filter(field=>!same(old[field],p[field]));
       const history=old.history||[];
       const privacyOnly=Number(old.createdById)===userId&&changed.includes("visibility")&&
         changed.every(field=>field==="visibility"||field==="history")&&
         (!changed.includes("history")||Array.isArray(p.history)&&same(history,p.history.slice(0,history.length)));
       if(!privacyOnly)return deny("Sem permissão para editar projetos.");
     }
   }
   for(const p of before.projects)if(!currentProjects.has(String(p.id))&&!(policy.scope==="all"&&has("projects.delete")&&state.trash.some(e=>(e.kind??e.type)==="project"&&same(e.project,p))))return deny("Sem permissão para excluir projetos.");
   const previous=new Map(before.tasks.map(t=>[String(t.id),t]));
   const currentTasks=new Map(state.tasks.map(t=>[String(t.id),t]));
   if(currentTasks.size!==state.tasks.length||previous.size!==before.tasks.length)return deny("Identificadores de tarefas duplicados.");
   for(const t of state.tasks){
     const old=previous.get(String(t.id));
     if(!old){
       if(has("trash.restore")&&before.trash.some(e=>(e.kind??e.type)==="project"?e.tasks.some(x=>same(x,t)):same(e.task,t)))continue;
       if(!has("tasks.create"))return deny("Sem permissão para criar tarefas.");
       if(!currentProjects.has(String(t.projectId)))return deny("Projeto inválido.");
       if(Number(t.createdById)!==userId)return deny("Criador da tarefa inválido.");
       if(Number(t.ownerId)!==userId&&!has("tasks.assign"))return deny("Sem permissão para delegar.");
       continue;
     }
     if(same(old,t))continue;
     if(!allowed(old))return deny("Tarefa fora do seu alcance.");
     if(!same(old.id,t.id)||!same(old.projectId,t.projectId)||!same(old.createdBy,t.createdBy)||!same(old.createdById,t.createdById))return deny("Identificação protegida.");
     const changes=[
       ["ownerId","tasks.assign"],["ownerEmail","tasks.assign"],["owner","tasks.assign"],["manager","tasks.assign"],
       ["due","tasks.due"],["priority","tasks.priority"],["checklist","tasks.checklist"],
       ["comments","tasks.comment"],["repeat","tasks.recurrence"],["status","tasks.status"]
     ];
     for(const [field,action] of changes)if(!same(old[field],t[field])&&!has(action))return deny("Sem permissão: "+action);
     const protectedFields=new Set(["ownerId","ownerEmail","owner","manager","due","priority","checklist","comments","repeat","status","history","id","projectId","createdBy","createdById"]);
     for(const field of new Set([...Object.keys(old),...Object.keys(t)])){
       if(!same(old[field],t[field])&&!protectedFields.has(field))return deny("Alteração não autorizada: "+field);
     }
     if(!same(old.history,t.history)){
       if(!changes.some(([field,action])=>!same(old[field],t[field])&&has(action)))return deny("Histórico sem alteração autorizada.");
       if(!Array.isArray(t.history)||t.history.length<(old.history?.length||0)||!same(t.history.slice(0,old.history?.length||0),old.history||[]))return deny("Histórico anterior protegido.");
     }
   }
   for(const t of before.tasks)if(!currentTasks.has(String(t.id))){
     if(!(has("projects.delete")&&policy.scope==="all"&&state.trash.some(e=>(e.kind??e.type)==="project"&&e.tasks.some(x=>same(x,t))))&&(!has("tasks.delete")||!allowed(t)))return deny("Sem permissão para excluir esta tarefa.");
   }
 }

 if(merged.newTasks.length && (await taskDriveAttachments(merged.newTasks, { includeLocal:true })).length)
   return res.status(403).json({erro:"Identificadores ou registros do quadro inválidos."});
 if(merged.conversions.length){
   const attachments=await taskDriveAttachments(merged.conversions);
   for(const attachment of attachments){
     if(!await driveFileIsOwnerOnly(attachment.drive_file_id).catch(()=>false))
       return res.status(409).json({erro:"O Google Drive não confirmou a privacidade dos anexos. Revise as permissões do arquivo e da pasta antes de tornar o projeto pessoal."});
   }
 }
 const result=await saveRevision(json,revision);
 if(!result.affectedRows)return res.status(409).json({erro:"Outro usuário atualizou o quadro. Recarregue antes de salvar."});
 res.json({revision:revision+1});
}));
