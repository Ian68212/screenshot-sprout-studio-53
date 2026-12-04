import assert from "node:assert/strict";
import { createCipheriv,createHash,randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { TASK_ACTIONS } from "../src/access-profiles.js";
import { pool } from "../src/db.js";
import managedFilesRouter from "../src/gestao-arquivos.js";
import { taskAttachmentsRouter } from "../src/task-attachments.js";
import { tasksRouter } from "../src/tasks-official.js";

test("board and attachment routes enforce project privacy before general grants", async t => {
 const users = {
  owner: {id:1,nome:"Ana",email:"ana@example.com",perfil:"colaborador",ativo:1},
  other: {id:2,nome:"Bia",email:"bia@example.com",perfil:"colaborador",ativo:1},
  admin: {id:3,nome:"Cris",email:"cris@example.com",perfil:"admin",ativo:1},
  standard: {id:4,nome:"Dan",email:"dan@example.com",perfil:"colaborador",ativo:1}
 };
 const shared = {id:10,createdById:1,name:"Legado"};
 const delegated = {
  id:20,projectId:10,createdById:1,ownerId:2,owner:"Bia",ownerEmail:users.other.email,
  comments:["preservado"],checklist:[{text:"revisar",done:true}],history:[{event:"Delegada"}]
 };
 const attachment = {id:2,task_id:"20",drive_file_id:"exampleDriveFileId",original_name:"plan.pdf"};
 let board = {projects:[shared],tasks:[delegated],trash:[]};
 let revision = 0;
 let scope = "own";
 let drivePermissions;
 const localFetch=globalThis.fetch;
 const testKey="task-privacy-fixture";
 const priorKey=process.env.GOOGLE_DRIVE_TOKEN_KEY;
 process.env.GOOGLE_DRIVE_TOKEN_KEY=testKey;
 t.after(()=>{
  if(priorKey===undefined) delete process.env.GOOGLE_DRIVE_TOKEN_KEY;
  else process.env.GOOGLE_DRIVE_TOKEN_KEY=priorKey;
 });
 const iv=randomBytes(12);
 const cipher=createCipheriv("aes-256-gcm",createHash("sha256").update(testKey).digest(),iv);
 const payload=Buffer.concat([cipher.update("refresh-fixture"),cipher.final()]);
 const refresh_token_enc=Buffer.concat([iv,cipher.getAuthTag(),payload]).toString("base64");

 t.mock.method(pool,"execute",async (sql,params=[]) => {
  if (sql.startsWith("SELECT modulo,nivel FROM usuario_acesso_modulo")) return [[]];
  if (/^(CREATE|INSERT IGNORE|SHOW COLUMNS)/.test(sql)) return [[{Field:"drive_file_id"}]];
  if (sql.startsWith("SELECT refresh_token_enc")) return [[{refresh_token_enc}]];
  if (sql.startsWith("SELECT p.scope")) return [params[0]===4?[]:[{
   scope,grants_json:JSON.stringify(Object.fromEntries(TASK_ACTIONS.map(action=>[action,true])))
  }]];
  if (/^SELECT (revision,)?state_json FROM rp_task_board/.test(sql)) return [[{revision,state_json:JSON.stringify(board)}]];
  if (sql.startsWith("UPDATE rp_task_board")) {
   if (params[1]!==revision) return [{affectedRows:0}];
   board=JSON.parse(params[0]);
   revision++;
   return [{affectedRows:1}];
  }
  if (sql.includes("rp_task_attachments")&&params.includes("20")) return [[attachment]];
  if (sql.includes("rp_task_attachments")) return [[]];
  throw new Error("Unexpected SQL: "+sql);
 });
 t.mock.method(globalThis,"fetch",async (url,options)=>{
  if (String(url)==="https://oauth2.googleapis.com/token") return Response.json({access_token:"fixture"});
  if (!String(url).startsWith("https://www.googleapis.com/")) return localFetch(url,options);
  if (String(url).includes("uploadType=resumable")) return new Response(null,{headers:{location:"https://www.googleapis.com/upload/session"}});
  if (String(url).includes("pageSize=10")) return Response.json({files:[{id:"exampleFolderId"}]});
  if (String(url).includes("/permissions")) return Response.json({permissions:drivePermissions});
  return String(url).includes("alt=media") ? new Response("conteúdo de teste") : Response.json({ownedByMe:true,shared:false,trashed:false});
 });
 // Supply a token through the same environment-backed flow used by the Drive client.
 const app = express();
 app.use(express.json());
 app.use((req,_res,next)=>{req.usuario=users[req.get("X-Test-User")];next();});
 app.use("/tasks",tasksRouter);
 app.use("/attachments",taskAttachmentsRouter);
 app.use("/files",managedFilesRouter);
 app.use((err,_req,res,_next)=>res.status(500).json({erro:err.message}));
 const server=app.listen(0,"127.0.0.1");
 await once(server,"listening");
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base="http://127.0.0.1:"+server.address().port;
 const request=(user,path,method="GET",body)=>fetch(base+path,{method,headers:{
  "X-Test-User":user,"Content-Type":"application/json"
 },body:body&&JSON.stringify(body)});
 const get=async user=>{
  const response=await request(user,"/tasks/board");
  assert.equal(response.status,200);
  return response.json();
 };
 const put=(user,state,at=revision)=>request(user,"/tasks/board","PUT",{revision:at,state});

 assert.equal((await get("other")).state.projects[0].name,"Legado");
 assert.equal((await request("other","/attachments/20")).status,200);
 drivePermissions=[{type:"user",role:"owner"}];
 const start=await request("other","/attachments/20/start","POST",{name:"current.pdf",size:200,mime:"application/pdf"});
 assert.equal(start.status,200);
 const {token}=await start.json();
 const standard=(await get("standard")).state;
 assert.equal((await put("standard",{...standard,projects:[...standard.projects,
  {id:11,createdById:4,visibility:"private"}]})).status,403);

 const ownPrivate={id:11,createdById:1,visibility:"private",name:"Pessoal"};
 assert.equal((await put("owner",{...board,projects:[shared,ownPrivate]})).status,200);
 const adminPrivate={id:12,createdById:3,visibility:"private"};
 assert.equal((await put("admin",{...board,projects:[shared,ownPrivate,adminPrivate]})).status,200);
 assert.equal((await get("admin")).state.projects.length,3);
 assert.equal((await get("owner")).state.projects.length,2);
 const otherView=(await get("other")).state;
 assert.deepEqual(otherView.projects,[shared]);
 assert.equal((await put("other",{...otherView,projects:[shared,{...ownPrivate,createdById:2}]})).status,403);
 assert.equal((await put("other",{...otherView,tasks:[...otherView.tasks,{id:21,projectId:11,createdById:2}]})).status,403);
 assert.equal((await put("other",{...otherView,projects:[shared,{id:13,createdById:2}]})).status,200);
 assert.equal((await put("other",otherView,revision-1)).status,409);
 assert.equal(board.projects.length,4);
 assert.equal((await put("other",{...otherView,projects:[shared,shared]})).status,403);
 assert.equal((await put("other",{...otherView,projects:[{...shared,createdById:2},board.projects.find(p=>p.id===13)]})).status,403);
 assert.equal((await put("admin",{...board,projects:board.projects.map(p=>p.id===11?{...p,visibility:"shared"}:p)})).status,403);

 const convert=async (user,visibility)=>{
  const {state}=await get(user);
  state.projects=state.projects.map(p=>p.id===10?{...p,visibility}:p);
  return put(user,state);
 };
 drivePermissions=[{type:"anyone",role:"reader"}];
 assert.equal((await convert("owner","private")).status,409);
 drivePermissions=[{type:"user",role:"owner"}];
 assert.equal((await convert("owner","private")).status,200);
 scope="all";
 assert.deepEqual((await get("owner")).state.tasks,[delegated]);
 assert.deepEqual((await get("admin")).state.tasks,[delegated]);
 assert.deepEqual((await get("other")).state.tasks,[]);
 for (const [path,method] of [
  ["/attachments/20","GET"],["/attachments/20","POST"],
  ["/attachments/20/2/download","GET"],["/attachments/20/2/preview","GET"],
  ["/attachments/20/2","DELETE"],["/attachments/20/start","POST"],
  ["/attachments/20/chunk/"+token,"POST"],
  ["/files/baixar/"+attachment.drive_file_id,"GET"]
 ]) assert.equal((await request("other",path,method)).status,403,path);
 assert.equal(await (await request("owner","/attachments/20/2/download")).text(),"conteúdo de teste");
 const attempted=(await get("owner")).state;
 attempted.tasks[0].ownerId=3;
 assert.equal((await put("owner",attempted)).status,403);
 assert.equal((await convert("owner","shared")).status,200);
 assert.deepEqual((await get("other")).state.tasks,[delegated]);
 assert.equal((await convert("owner","private")).status,200);

 const taskTrash={trashId:"legacy-task-20",type:"task",task:delegated,deletedAt:new Date().toISOString()};
 assert.equal((await put("admin",{...board,tasks:[],trash:[taskTrash]})).status,200);
 assert.deepEqual((await get("owner")).state.trash,[taskTrash]);
 assert.deepEqual((await get("other")).state.trash,[]);
 assert.equal((await request("other","/attachments/20/2/download")).status,403);
 assert.equal((await put("other",(await get("other")).state)).status,200);
 assert.deepEqual(board.trash,[taskTrash]);
 assert.equal((await put("admin",{...board,tasks:[delegated],trash:[]})).status,200);

 const project=board.projects.find(p=>p.id===10);
 const archived={...project,archivedAt:"2026-11-30"};
 assert.equal((await put("admin",{...board,projects:board.projects.map(p=>p.id===10?archived:p)})).status,200);
 assert.ok((await get("owner")).state.projects.some(p=>p.archivedAt));
 assert.ok(!(await get("other")).state.projects.some(p=>p.archivedAt));
 const entry={type:"project",trashId:"legacy-project-10",project:archived,tasks:[delegated],deletedAt:new Date().toISOString()};
 assert.equal((await put("admin",{...board,projects:board.projects.filter(p=>p.id!==10),tasks:[],trash:[entry]})).status,200);
 assert.deepEqual((await get("owner")).state.trash,[entry]);
 assert.deepEqual((await get("other")).state.trash,[]);
 assert.equal((await request("other","/attachments/20/2/download")).status,403);
 const otherBoard=(await get("other")).state;
 assert.equal((await put("other",{...otherBoard,trash:[entry]})).status,403);
 assert.equal((await put("other",otherBoard)).status,200);
 assert.deepEqual(board.trash,[entry]);
});

