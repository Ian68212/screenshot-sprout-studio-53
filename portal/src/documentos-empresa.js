import {requireAction} from "./module-actions.js";
import {Router} from "express";
import multer from "multer";
import {exigir} from "./auth.js";
import {podeAcessarMenu} from "./menu-permissoes.js";
import {moduleLevel,ensureModuleAccess} from "./module-access.js";
import {q,transaction,auditar} from "./db.js";
import {folder,uploadDriveFile,streamDriveFile,driveFileIsOwnerOnly,trashManagedDriveFile} from "./drive-storage.js";
const r=Router(), wrap=f=>(req,res,next)=>Promise.resolve(f(req,res,next)).catch(next);
const upload=multer({limits:{fileSize:25*1024*1024,files:1}}).single("arquivo");
let ready;
async function schema(){
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_folders (id BIGINT AUTO_INCREMENT PRIMARY KEY,parent_id BIGINT NULL,name VARCHAR(200) NOT NULL,deleted_at DATETIME NULL)");
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_docs (id BIGINT AUTO_INCREMENT PRIMARY KEY,folder_id BIGINT NULL,name VARCHAR(200) NOT NULL,description TEXT,expiry DATE NULL,head BIGINT NULL,deleted_at DATETIME NULL,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_versions (id BIGINT AUTO_INCREMENT PRIMARY KEY,doc_id BIGINT NOT NULL,drive_id VARCHAR(200) NOT NULL,filename VARCHAR(200) NOT NULL,mime VARCHAR(150),size BIGINT,actor BIGINT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,INDEX(doc_id))");
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_acl (user_id BIGINT PRIMARY KEY,level ENUM('read','write') NOT NULL)");
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_favorites (user_id BIGINT,doc_id BIGINT,PRIMARY KEY(user_id,doc_id))");
 await q("CREATE TABLE IF NOT EXISTS rp_empresa_setup (id INT PRIMARY KEY)");
 await transaction(async x=>{const marker=await x("INSERT IGNORE INTO rp_empresa_setup(id) VALUES (1)");if(!marker.affectedRows)return;for(const n of ["CNPJ e Cadastro","Contrato Social","Endereço e Imóveis","IPTU e Tributos","Certificados Digitais","Licenças e Autorizações","Alvarás","Documentos Contábeis","Outros"])await x("INSERT INTO rp_empresa_folders(name,parent_id) SELECT ?,NULL WHERE NOT EXISTS (SELECT 1 FROM rp_empresa_folders WHERE parent_id IS NULL AND name=?)",[n,n]);});
}
r.use(exigir("painel"),wrap(async(req,res,next)=>{
 res.set("Cache-Control","private,no-store");
 await (ready??=schema().catch(e=>{ready=null;throw e;}));
 const acl=(await q("SELECT level FROM rp_empresa_acl WHERE user_id=?",[req.usuario.id]))[0]?.level;
 const central=await moduleLevel(req.usuario,"documentos",acl?"colaborador":"none");
 if(central==="none")return res.status(403).json({erro:"Acesso aos documentos não autorizado. Solicite a liberação em Permissões de Acesso."});
 if(req.usuario.perfil!=="admin"&&!await podeAcessarMenu(req.usuario,"documentos"))return res.status(403).json({erro:"Menu Documentos desabilitado para este usuário."});
 req.level=req.usuario.perfil==="admin"?"admin":central==="admin"?"write":acl||"read";
 if(!["GET","HEAD"].includes(req.method)&&req.level==="read"&&!req.path.endsWith("/favorite"))return res.sendStatus(403);
 next();
}));
const name=v=>String(v||"").trim().slice(0,200);
const audit=(req,action,id,execute=q)=>auditar(req.usuario.id,"empresa_"+action,String(id),req.ip,execute);
const validDate=v=>!v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
async function activeFolder(id){if(!id)return true;const rows=await q("SELECT id,parent_id,deleted_at FROM rp_empresa_folders");const map=new Map(rows.map(x=>[String(x.id),x]));let seen=new Set();while(id){const x=map.get(String(id));if(!x||x.deleted_at||seen.has(String(id)))return false;seen.add(String(id));id=x.parent_id;}return true;}
async function store(file){if(!file?.size)throw Error("Arquivo vazio");const root=await folder("Rodrinoxpro - Documentos empresariais privados");if(!await driveFileIsOwnerOnly(root))throw Error("Armazenamento não privado");return uploadDriveFile({parentId:root,ownerOnly:true,name:Buffer.from(file.originalname,"latin1").toString("utf8"),mime:file.mimetype,buffer:file.buffer});}
r.get("/",wrap(async(req,res)=>{
 const folders=await q("SELECT * FROM rp_empresa_folders");
 const docs=await q("SELECT d.*,v.size,v.mime,DATE_FORMAT(d.expiry,'%Y-%m-%d') AS validity,EXISTS(SELECT 1 FROM rp_empresa_favorites f WHERE f.doc_id=d.id AND f.user_id=?) AS favorite FROM rp_empresa_docs d LEFT JOIN rp_empresa_versions v ON v.id=d.head ORDER BY d.updated_at DESC",[req.usuario.id]);
 res.json({folders,docs,level:req.level});
}));
r.post("/folders",requireAction("documentos","criar"),wrap(async(req,res)=>{const n=name(req.body.name),p=req.body.parent_id||null;if(!n||!await activeFolder(p))return res.sendStatus(400);const id=await transaction(async x=>{const a=await x("INSERT INTO rp_empresa_folders(name,parent_id) VALUES (?,?)",[n,p]);await audit(req,"folder_create",a.insertId,x);return a.insertId;});res.json({id});}));
r.patch("/folders/:id",requireAction("documentos","editar"),wrap(async(req,res)=>{const n=name(req.body.name);if(!n)return res.sendStatus(400);await transaction(async x=>{await x("UPDATE rp_empresa_folders SET name=? WHERE id=?",[n,req.params.id]);await audit(req,"folder_rename",req.params.id,x);});res.json({ok:true});}));
for(const [path,table] of [["folders","rp_empresa_folders"],["docs","rp_empresa_docs"]]){
 for(const [method,suffix,deleted] of [["delete","",true],["post","/restore",false]])r[method]("/"+path+"/:id"+suffix,requireAction("documentos",deleted?"excluir":"editar"),wrap(async(req,res)=>{await transaction(async x=>{await x("UPDATE "+table+" SET deleted_at="+(deleted?"NOW()":"NULL")+" WHERE id=?",[req.params.id]);await audit(req,path+(deleted?"_trash":"_restore"),req.params.id,x);});res.json({ok:true});}));
}
r.post("/docs",requireAction("documentos","criar"),upload,wrap(async(req,res)=>{
 const n=name(req.body.name||req.file?.originalname),p=req.body.folder_id||null,e=req.body.expiry||null;
 if(!n||!validDate(e)||!await activeFolder(p))return res.sendStatus(400);
 const drive=await store(req.file);try{const id=await transaction(async x=>{const d=await x("INSERT INTO rp_empresa_docs(name,folder_id,description,expiry) VALUES (?,?,?,?)",[n,p,String(req.body.description||""),e]);const v=await x("INSERT INTO rp_empresa_versions(doc_id,drive_id,filename,mime,size,actor) VALUES (?,?,?,?,?,?)",[d.insertId,drive,n,req.file.mimetype,req.file.size,req.usuario.id]);await x("UPDATE rp_empresa_docs SET head=? WHERE id=?",[v.insertId,d.insertId]);await audit(req,"upload",d.insertId,x);return d.insertId;});res.json({id});}catch(e){await trashManagedDriveFile(drive).catch(()=>{});throw e;}
}));
async function doc(req,res,next){const d=(await q("SELECT * FROM rp_empresa_docs WHERE id=? AND deleted_at IS NULL",[req.params.id]))[0];if(!d||!await activeFolder(d.folder_id))return res.sendStatus(404);req.doc=d;next();}
r.patch("/docs/:id",requireAction("documentos","editar"),wrap(doc),wrap(async(req,res)=>{const n=name(req.body.name),e=req.body.expiry||null;if(!n||!validDate(e))return res.sendStatus(400);await transaction(async x=>{await x("UPDATE rp_empresa_docs SET name=?,description=?,expiry=? WHERE id=?",[n,String(req.body.description||""),e,req.doc.id]);await audit(req,"edit",req.doc.id,x);});res.json({ok:true});}));
r.post("/docs/:id/favorite",wrap(doc),wrap(async(req,res)=>{if(req.body.favorite)await q("INSERT IGNORE INTO rp_empresa_favorites VALUES (?,?)",[req.usuario.id,req.doc.id]);else await q("DELETE FROM rp_empresa_favorites WHERE user_id=? AND doc_id=?",[req.usuario.id,req.doc.id]);res.json({ok:true});}));
r.get("/docs/:id/versions",wrap(doc),wrap(async(req,res)=>res.json(await q("SELECT id,filename,mime,size,actor,created_at FROM rp_empresa_versions WHERE doc_id=? ORDER BY id DESC",[req.doc.id]))));
r.post("/docs/:id/versions",requireAction("documentos","editar"),wrap(doc),upload,wrap(async(req,res)=>{const drive=await store(req.file);try{await transaction(async x=>{const v=await x("INSERT INTO rp_empresa_versions(doc_id,drive_id,filename,mime,size,actor) VALUES (?,?,?,?,?,?)",[req.doc.id,drive,name(req.file.originalname),req.file.mimetype,req.file.size,req.usuario.id]);await x("UPDATE rp_empresa_docs SET head=? WHERE id=?",[v.insertId,req.doc.id]);await audit(req,"version",req.doc.id,x);});res.json({ok:true});}catch(e){await trashManagedDriveFile(drive).catch(()=>{});throw e;}}));
r.post("/docs/:id/versions/:version/restore",requireAction("documentos","editar"),wrap(doc),wrap(async(req,res)=>{await transaction(async x=>{const v=(await x("SELECT * FROM rp_empresa_versions WHERE id=? AND doc_id=?",[req.params.version,req.doc.id]))[0];if(!v)throw Error("Versão inexistente");const a=await x("INSERT INTO rp_empresa_versions(doc_id,drive_id,filename,mime,size,actor) VALUES (?,?,?,?,?,?)",[req.doc.id,v.drive_id,v.filename,v.mime,v.size,req.usuario.id]);await x("UPDATE rp_empresa_docs SET head=? WHERE id=?",[a.insertId,req.doc.id]);await audit(req,"version_restore",req.doc.id,x);});res.json({ok:true});}));
r.get("/docs/:id/download",wrap(doc),wrap(async(req,res)=>{const v=(await q("SELECT * FROM rp_empresa_versions WHERE id=? AND doc_id=?",[req.query.version||req.doc.head,req.doc.id]))[0];if(!v)return res.sendStatus(404);if(!await driveFileIsOwnerOnly(v.drive_id))return res.sendStatus(403);await audit(req,"download",req.doc.id);res.attachment(v.filename||req.doc.name).type(v.mime||"application/octet-stream").set("X-Content-Type-Options","nosniff");await streamDriveFile(v.drive_id,res);}));
r.get("/docs/:id/preview",wrap(doc),wrap(async(req,res)=>{
 const v=(await q("SELECT * FROM rp_empresa_versions WHERE id=? AND doc_id=?",[req.query.version||req.doc.head,req.doc.id]))[0];
 if(!v)return res.sendStatus(404);
 if(!["application/pdf","image/png","image/jpeg","image/webp","image/gif"].includes(v.mime))return res.status(415).json({erro:"Formato sem prévia segura."});
 if(!await driveFileIsOwnerOnly(v.drive_id))return res.sendStatus(403);
 await audit(req,"preview",req.doc.id);
 res.set("Content-Disposition","inline").set("X-Content-Type-Options","nosniff").type(v.mime);
 await streamDriveFile(v.drive_id,res);
}));
r.get("/permissions",wrap(async(req,res)=>{if(req.level!=="admin")return res.sendStatus(403);await ensureModuleAccess();res.json(await q("SELECT u.id,u.nome,CASE WHEN m.nivel=\'none\' THEN NULL WHEN m.nivel=\'admin\' THEN \'write\' WHEN m.nivel=\'colaborador\' THEN COALESCE(a.level,\'read\') ELSE a.level END AS level FROM usuarios u LEFT JOIN rp_empresa_acl a ON a.user_id=u.id LEFT JOIN usuario_acesso_modulo m ON m.usuario_id=u.id AND m.modulo=\'documentos\' ORDER BY u.nome"));}));
r.put("/permissions/:id",wrap(async(req,res)=>{if(req.level!=="admin")return res.sendStatus(403);const l=req.body.level;if(!["none","read","write"].includes(l))return res.sendStatus(400);await ensureModuleAccess();await transaction(async x=>{if(l==="none")await x("DELETE FROM rp_empresa_acl WHERE user_id=?",[req.params.id]);else await x("INSERT INTO rp_empresa_acl VALUES (?,?) ON DUPLICATE KEY UPDATE level=VALUES(level)",[req.params.id,l]);await x("INSERT INTO usuario_acesso_modulo(usuario_id,modulo,nivel,atualizado_por) VALUES (?,\'documentos\',?,?) ON DUPLICATE KEY UPDATE nivel=VALUES(nivel),atualizado_por=VALUES(atualizado_por)",[req.params.id,l==="none"?"none":l==="write"?"admin":"colaborador",req.usuario.id]);await audit(req,"permission",req.params.id,x);});res.json({ok:true});}));
r.use((err,req,res,next)=>{if(res.headersSent)return next(err);console.error("empresa",err.code||err.name);res.status(err.code==="LIMIT_FILE_SIZE"?413:500).json({erro:"Não foi possível concluir a operação. Verifique o armazenamento e tente novamente."});});
export default r;
