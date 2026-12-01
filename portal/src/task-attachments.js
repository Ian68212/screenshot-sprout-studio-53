import { moduleLevel } from "./module-access.js";
import { Router } from "express";
import multer from "multer";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { q, auditar } from "./db.js";
import { exigir } from "./auth.js";
import { canReadProject, findTaskInBoard, isPrivateProject } from "./task-board-privacy.js";
import { taskPolicy } from "./access-profiles.js";
import { uploadDriveFile, streamDriveFile, deleteDriveFile, startResumableDriveUpload, appendResumableDriveChunk } from "./drive-storage.js";

export const taskAttachmentsRouter = Router();
taskAttachmentsRouter.use(exigir("painel"));
const folder=path.resolve(process.env.TASK_ATTACHMENTS_DIR || path.join(process.cwd(),"private","task-attachments"));
const allowed=new Set([".pdf",".png",".jpg",".jpeg",".webp",".txt",".csv",".doc",".docx",".xls",".xlsx"]);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1},fileFilter:(_req,file,cb)=>{
 const ext=path.extname(file.originalname).toLowerCase();
 cb(null,allowed.has(ext));
}}).single("arquivo");
let ready;
async function schema(){
 if(!ready)ready=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS rp_task_attachments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 task_id VARCHAR(120) NOT NULL,
 stored_name VARCHAR(80) NOT NULL,
 original_name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(150) NOT NULL,
 file_size INT UNSIGNED NOT NULL,
 uploaded_by INT NOT NULL,
 drive_file_id VARCHAR(200) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX(task_id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 const cols=await q("SHOW COLUMNS FROM rp_task_attachments LIKE 'drive_file_id'");
 if(!cols.length)await q("ALTER TABLE rp_task_attachments ADD COLUMN drive_file_id VARCHAR(200) NULL");
 })().catch(e=>{ready=null;throw e});
 return ready;
}
const wrap=fn=>async(req,res,next)=>{try{await schema();await fn(req,res,next);}catch(e){next(e)}};
const admin=req=>req.usuario.perfil==="admin";
export async function taskDriveAttachments(taskIds, {includeLocal=false}={}) {
 if (!taskIds.length) return [];
 await schema();
 return q("SELECT task_id,drive_file_id FROM rp_task_attachments WHERE task_id IN ("+
  taskIds.map(()=>"?").join(",")+")"+(includeLocal?"":" AND drive_file_id IS NOT NULL"),taskIds);
}

async function access(req,taskId,action){
 const [board]=await q("SELECT state_json FROM rp_task_board WHERE id=1");
 if(!board)return false;
 const record=findTaskInBoard(JSON.parse(board.state_json),taskId);
 if(!record)return false;
 const {task,project,trashed}=record;
 if(!canReadProject(project,req.usuario)||trashed&&action)return false;
 const owned=isPrivateProject(project)||Number(task.ownerId)===Number(req.usuario.id)||Number(task.createdById)===Number(req.usuario.id);
 const level=await moduleLevel(req.usuario,"tarefas","colaborador");
 if(level==="none")return false;
 const policy=await taskPolicy(req.usuario);
 if(!admin(req)&&level!=="admin"&&!owned)return false;
 return !action||admin(req)||policy.grants[action]===true;
}
taskAttachmentsRouter.get("/:taskId",wrap(async(req,res)=>{
 if(!await access(req,req.params.taskId))return res.status(403).json({erro:"Sem acesso à tarefa"});
 const rows=await q("SELECT id,original_name AS name,file_size AS size,uploaded_by,created_at FROM rp_task_attachments WHERE task_id=? ORDER BY id",[req.params.taskId]);
 res.set("Cache-Control","no-store").json(rows);
}));
taskAttachmentsRouter.post("/:taskId",wrap(async(req,res,next)=>{
 if(!await access(req,req.params.taskId,"tasks.attachments.upload"))return res.status(403).json({erro:"Sem permissão para anexar documentos"});
 upload(req,res,async err=>{
  if(err)return next(err);
  if(!req.file)return res.status(400).json({erro:"Arquivo ausente ou formato não permitido"});
  try{
   if(!await access(req,req.params.taskId,"tasks.attachments.upload"))return res.sendStatus(403);
   const driveId=await uploadDriveFile({category:"Tarefas",ownerOnly:true,name:req.file.originalname,mime:req.file.mimetype,buffer:req.file.buffer});
   let out;
   try{out=await q("INSERT INTO rp_task_attachments(task_id,stored_name,original_name,mime_type,file_size,uploaded_by,drive_file_id) VALUES (?,?,?,?,?,?,?)",
    [req.params.taskId,crypto.randomUUID(),path.basename(req.file.originalname).slice(0,255),req.file.mimetype,req.file.size,req.usuario.id,driveId]);}
   catch(e){await deleteDriveFile(driveId).catch(()=>{});throw e;}
   await auditar(req.usuario.id,"anexou_documento_tarefa",String(req.params.taskId),req.ip);
   res.status(201).json({id:out.insertId,name:req.file.originalname,size:req.file.size});
  }catch(e){next(e)}
 });
}));
taskAttachmentsRouter.get("/:taskId/:id/download",wrap(async(req,res)=>{
 if(!await access(req,req.params.taskId))return res.status(403).json({erro:"Sem acesso à tarefa"});
 const [row]=await q("SELECT * FROM rp_task_attachments WHERE id=? AND task_id=?",[req.params.id,req.params.taskId]);
 if(!row)return res.status(404).json({erro:"Anexo não encontrado"});
 res.set("Cache-Control","private, no-store");
 if(row.drive_file_id){
  
  res.set("Content-Type","application/octet-stream");
  res.set("X-Content-Type-Options","nosniff");
  res.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(row.original_name));
  return streamDriveFile(row.drive_file_id,res);
 }
 res.download(path.join(folder,row.stored_name),row.original_name);
}));
taskAttachmentsRouter.delete("/:taskId/:id",wrap(async(req,res)=>{
 if(!await access(req,req.params.taskId,"tasks.attachments.delete"))return res.status(403).json({erro:"Sem permissão para excluir anexos"});
 const [row]=await q("SELECT * FROM rp_task_attachments WHERE id=? AND task_id=?",[req.params.id,req.params.taskId]);
 if(!row)return res.status(404).json({erro:"Anexo não encontrado"});
 if(row.drive_file_id)await deleteDriveFile(row.drive_file_id);
 await q("DELETE FROM rp_task_attachments WHERE id=?",[row.id]);
 if(!row.drive_file_id)await fs.unlink(path.join(folder,row.stored_name)).catch(()=>{});
 await auditar(req.usuario.id,"excluiu_documento_tarefa",String(req.params.taskId),req.ip);
 res.json({ok:true});
}));

const sessions=new Map();
const chunkUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:4*1024*1024,files:1}}).single("arquivo");
taskAttachmentsRouter.post("/:taskId/start",wrap(async(req,res)=>{
 if(!await access(req,req.params.taskId,"tasks.attachments.upload"))return res.sendStatus(403);
 const {name,size,mime}=req.body||{};
 if(typeof name!=="string"||!Number.isSafeInteger(size)||size<1||size>1073741824)return res.status(400).json({erro:"Limite de 1 GB por arquivo"});
 if(!allowed.has(path.extname(name).toLowerCase())&&!/\.(mp4|mov|webm|zip|step|stp|dwg|dxf)$/i.test(name))return res.status(400).json({erro:"Formato não permitido"});
 for(const [k,v] of sessions)if(v.expires<Date.now())sessions.delete(k);
 if(sessions.size>=100)return res.sendStatus(429);
 const type=typeof mime==="string"&&/^[\w.+-]+\/[\w.+-]+$/.test(mime)?mime:"application/octet-stream";
 const url=await startResumableDriveUpload({category:"Tarefas",ownerOnly:true,name:path.basename(name),mime:type,size});
 const token=crypto.randomUUID();sessions.set(token,{url,name:path.basename(name).slice(0,255),size,type,task:req.params.taskId,user:req.usuario.id,offset:0,expires:Date.now()+3600000,busy:false});res.json({token});
}));
taskAttachmentsRouter.post("/:taskId/chunk/:token",wrap(async(req,res,next)=>{
 const v=sessions.get(req.params.token);
 if(!v||v.expires<Date.now()||v.task!==req.params.taskId||v.user!==req.usuario.id||!await access(req,v.task,"tasks.attachments.upload"))return res.sendStatus(403);
 if(v.busy)return res.sendStatus(409);v.busy=true;
 chunkUpload(req,res,async err=>{try{
 if(err)throw err;
 const b=req.file?.buffer;if(!b||b.length!==Math.min(4*1024*1024,v.size-v.offset)||Number(req.body.offset)!==v.offset)return res.status(400).json({erro:"Bloco inválido"});
 if(!await access(req,v.task,"tasks.attachments.upload"))return res.sendStatus(403);
 const result=await appendResumableDriveChunk(v.url,b,v.offset,v.size,v.type);v.offset=result.nextOffset;
 if(result.complete){sessions.delete(req.params.token);try{await q("INSERT INTO rp_task_attachments(task_id,stored_name,original_name,mime_type,file_size,uploaded_by,drive_file_id) VALUES (?,?,?,?,?,?,?)",[v.task,crypto.randomUUID(),v.name,v.type,v.size,v.user,result.id]);}catch(e){await deleteDriveFile(result.id).catch(()=>{});throw e;}await auditar(v.user,"anexou_documento_tarefa",v.task,req.ip);}
 res.json({complete:result.complete,nextOffset:v.offset});
 }catch(e){next(e)}finally{v.busy=false;}});
}));

taskAttachmentsRouter.get("/:taskId/:id/preview",wrap(async(req,res)=>{
 if(!await access(req,req.params.taskId))return res.sendStatus(403);
 const [row]=await q("SELECT * FROM rp_task_attachments WHERE id=? AND task_id=?",[req.params.id,req.params.taskId]);
 if(!row)return res.sendStatus(404);
 const types={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".pdf":"application/pdf",".txt":"text/plain; charset=utf-8",".csv":"text/plain; charset=utf-8"};
 const type=types[path.extname(row.original_name).toLowerCase()];
 if(!type)return res.sendStatus(415);
 res.set({"Content-Type":type,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Disposition":"inline","Content-Security-Policy":"default-src 'none'; frame-ancestors 'self'; sandbox"});
 if(row.drive_file_id)return streamDriveFile(row.drive_file_id,res);
 return res.sendFile(path.join(folder,row.stored_name));
}));
