import {moduleActions,requireAction} from "./module-actions.js";
import { Router } from "express";
import multer from "multer";
import { exigir } from "./auth.js";
import { podeAcessarMenu } from "./menu-permissoes.js";
import { folder, google, managedDriveFile, streamDriveFile, uploadDriveFile, trashManagedDriveFile } from "./drive-storage.js";

const router=Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const folderType="application/vnd.google-apps.folder";
const seeds=["Fotos para o site","Programação do site","Arquivos HTML","Logos da empresa"];
let setup;
async function initialize(){
  const root=await folder("Marketing",await folder("Rodrinox Pro - Portal"));
  const [site]=await Promise.all(["Site e conteúdo","Identidade visual","Campanhas"].map(name=>folder(name,root)));
  await Promise.all(seeds.map(name=>folder(name,site)));
  return root;
}
async function children(parent){
  const files=[];
  let token;
  do{
    const url=new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q","'"+parent+"' in parents and trashed = false");
    url.searchParams.set("fields","nextPageToken,files(id,name,size,mimeType,modifiedTime)");
    url.searchParams.set("pageSize","1000");
    if(token)url.searchParams.set("pageToken",token);
    const page=await (await google(url)).json();
    files.push(...page.files);token=page.nextPageToken;
  }while(token);
  return files;
}
router.use(exigir("painel"),wrap(async(req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  if(!await podeAcessarMenu(req.usuario,"marketing"))return res.sendStatus(403);
  req.marketingRoot=await (setup??=initialize().catch(error=>{setup=null;throw error;}));
  next();
}));
router.get("/permissoes-acoes",wrap(async(req,res)=>res.json(await moduleActions(req.usuario,"marketing"))));
router.get("/",wrap(async(req,res)=>res.json((await children(req.marketingRoot)).filter(f=>f.mimeType===folderType))));
async function createFolder(req,res,parent){
  const name=String(req.body.nome||"").trim();
  if(!name || name.length>120)return res.status(400).json({erro:"Informe um nome de até 120 caracteres."});
  res.json({id:await folder(name,parent)});
}
router.post("/",requireAction("marketing","criar"),wrap((req,res)=>createFolder(req,res,req.marketingRoot)));
router.use("/:dept",wrap(async(req,res,next)=>{
  const dept=await managedDriveFile(req.params.dept);
  if(dept.trashed || dept.mimeType!==folderType || !dept.parents?.includes(req.marketingRoot))return res.sendStatus(404);
  req.department=dept.id;next();
}));
async function contents(dept){
  const direct=await children(dept);
  const folders=direct.filter(f=>f.mimeType===folderType);
  const files=direct.filter(f=>f.mimeType!==folderType).map(f=>({...f,parent:dept}));
  const groups=await Promise.all(folders.map(async f=>(await children(f.id)).filter(item=>item.mimeType!==folderType).map(item=>({...item,parent:f.id}))));
  files.push(...groups.flat());
  return {folders,files:files.sort((a,b)=>b.modifiedTime.localeCompare(a.modifiedTime))};
}
router.get("/:dept",wrap(async(req,res)=>res.json(await contents(req.department))));
router.post("/:dept/pastas",requireAction("marketing","criar"),wrap((req,res)=>createFolder(req,res,req.department)));
async function validParent(id,dept){
  if(id===dept)return true;
  const parent=await managedDriveFile(id);
  return !parent.trashed && parent.mimeType===folderType && parent.parents?.includes(dept);
}
router.post("/:dept/enviar/:parent",requireAction("marketing","criar"),wrap(async(req,res,next)=>{
  if(!await validParent(req.params.parent,req.department))return res.sendStatus(404);
  next();
}),multer({limits:{fileSize:25*1024*1024,files:1}}).single("arquivo"),wrap(async(req,res)=>{
  if(!req.file?.size)return res.status(400).json({erro:"Escolha um arquivo com conteúdo."});
  const id=await uploadDriveFile({parentId:req.params.parent,name:Buffer.from(req.file.originalname,"latin1").toString("utf8"),mime:req.file.mimetype,buffer:req.file.buffer});
  res.status(201).json({id});
}));
router.get("/:dept/arquivo/:id",wrap(async(req,res)=>{
  const file=await managedDriveFile(req.params.id);
  if(file.trashed || file.mimeType===folderType || !file.parents?.[0] || !await validParent(file.parents[0],req.department))return res.sendStatus(404);
  res.attachment(file.name).type("application/octet-stream");
  await streamDriveFile(file.id,res);
}));

async function authorizedFile(req,res,next){
  const file=await managedDriveFile(req.params.id);
  if(file.trashed || file.mimeType===folderType || !file.parents?.[0] || !await validParent(file.parents[0],req.department))return res.sendStatus(404);
  req.marketingFile=file;next();
}
const fileRoute="/:dept/arquivo/:id";
const driveUrl=req=>"https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(req.marketingFile.id);
async function revisions(req){
  const result=[];let token;
  do{
    const url=new URL(driveUrl(req)+"/revisions");
    url.searchParams.set("fields","nextPageToken,revisions(id,modifiedTime,size,keepForever,lastModifyingUser(displayName),originalFilename)");
    url.searchParams.set("pageSize","100");
    if(token)url.searchParams.set("pageToken",token);
    const page=await (await google(url)).json();result.push(...(page.revisions||[]));token=page.nextPageToken;
  }while(token);
  return result;
}
router.delete(fileRoute,requireAction("marketing","excluir"),wrap(authorizedFile),wrap(async(req,res)=>{
  await trashManagedDriveFile(req.marketingFile.id);res.json({ok:true});
}));
router.get(fileRoute+"/versoes",wrap(authorizedFile),wrap(async(req,res)=>{
  res.json(await revisions(req));
}));
router.get(fileRoute+"/versoes/:revision",wrap(authorizedFile),wrap(async(req,res)=>{
  const revision=(await revisions(req)).find(x=>x.id===req.params.revision);
  if(!revision)return res.sendStatus(404);
  const response=await google(driveUrl(req)+"/revisions/"+encodeURIComponent(revision.id)+"?alt=media");
  res.attachment(revision.originalFilename||req.marketingFile.name).type("application/octet-stream");
  const {Readable}=await import("node:stream");const {pipeline}=await import("node:stream/promises");
  await pipeline(Readable.fromWeb(response.body),res);
}));
router.post(fileRoute+"/versoes",requireAction("marketing","editar"),wrap(authorizedFile),multer({limits:{fileSize:25*1024*1024,files:1}}).single("arquivo"),wrap(async(req,res)=>{
  if(!req.file?.size)return res.status(400).json({erro:"Escolha um arquivo com conteúdo."});
  if(req.marketingFile.mimeType.startsWith("application/vnd.google-apps."))return res.status(400).json({erro:"Atualize documentos nativos diretamente no Google Drive."});
  const history=await revisions(req);
  for(const revision of history.filter(x=>!x.keepForever)){
    await google(driveUrl(req)+"/revisions/"+encodeURIComponent(revision.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({keepForever:true})});
  }
  await google("https://www.googleapis.com/upload/drive/v3/files/"+encodeURIComponent(req.marketingFile.id)+"?uploadType=media&keepRevisionForever=true",{method:"PATCH",headers:{"Content-Type":req.marketingFile.mimeType||"application/octet-stream"},body:req.file.buffer});
  res.json({ok:true});
}));

async function renameMarketing(req,res,id){
  const name=String(req.body.nome||"").trim();
  if(!name||name.length>200)return res.status(400).json({erro:"Informe um nome válido de até 200 caracteres."});
  await google("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});
  res.json({ok:true});
}
router.patch(fileRoute,requireAction("marketing","editar"),wrap(authorizedFile),wrap((req,res)=>renameMarketing(req,res,req.marketingFile.id)));
async function authorizedFolder(req,res,next){
  const f=await managedDriveFile(req.params.folder);
  if(f.trashed||f.mimeType!==folderType||!f.parents?.includes(req.department))return res.sendStatus(404);
  req.marketingFolder=f;next();
}
router.patch("/:dept/pastas/:folder",requireAction("marketing","editar"),wrap(authorizedFolder),wrap((req,res)=>renameMarketing(req,res,req.marketingFolder.id)));
router.delete("/:dept/pastas/:folder",requireAction("marketing","excluir"),wrap(authorizedFolder),wrap(async(req,res)=>{await trashManagedDriveFile(req.marketingFolder.id);res.json({ok:true});}));
router.patch("/:dept",requireAction("marketing","editar"),wrap((req,res)=>renameMarketing(req,res,req.department)));
router.delete("/:dept",requireAction("marketing","excluir"),wrap(async(req,res)=>{await trashManagedDriveFile(req.department);res.json({ok:true});}));
router.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(err.code==="LIMIT_FILE_SIZE")return res.status(413).json({erro:"O limite é de 25 MB por arquivo."});
  res.status(503).json({erro:"Google Drive indisponível. Verifique a conexão do portal com o Drive e tente novamente."});
});
export default router;
