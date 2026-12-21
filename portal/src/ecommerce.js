import { Router } from "express";
import { q, auditar } from "./db.js";
import { requireModule as delegatedModule, moduleLevel } from "./module-access.js";
import { draftData } from "./ecommerce-model.js";
const router=Router();
let ready;
function schema(){
 if(!ready)ready=q(`CREATE TABLE IF NOT EXISTS rp_ecommerce_drafts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 channel VARCHAR(24) NOT NULL, sku VARCHAR(80) NOT NULL, title VARCHAR(160) NOT NULL,
 quantity INT UNSIGNED NOT NULL, cost DECIMAL(12,2) NOT NULL, price DECIMAL(12,2) NOT NULL,
 fee DECIMAL(5,2) NOT NULL, shipping DECIMAL(12,2) NOT NULL,
 created_by BIGINT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY channel_sku(channel,sku)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(e=>{ready=null;throw e});
 return ready;
}
const wrap=fn=>async(req,res,next)=>{try{await schema();res.set("Cache-Control","no-store");await fn(req,res);}catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Já existe um rascunho com este SKU neste canal."});next(e);}};
router.get("/",wrap(async(req,res)=>{
 const drafts=await q("SELECT id,channel,sku,title,quantity,cost,price,fee,shipping,updated_at FROM rp_ecommerce_drafts ORDER BY updated_at DESC,id DESC");
 res.json({drafts,channels:[{id:"mercado-livre",connected:false},{id:"shopee",connected:false}],canEdit:await moduleLevel(req.usuario,"e-commerce")==="admin"});
}));
router.post("/drafts",delegatedModule("e-commerce","admin"),wrap(async(req,res)=>{
 const data=draftData(req.body);
 if(!data)return res.status(400).json({erro:"Informe dados válidos no rascunho."});
 const result=await q("INSERT INTO rp_ecommerce_drafts(channel,sku,title,quantity,cost,price,fee,shipping,created_by) VALUES(?,?,?,?,?,?,?,?,?)",[...data,req.usuario.id]);
 await auditar(req.usuario.id,"ecommerce_criou_rascunho",String(result.insertId),req.ip);
 res.status(201).json({id:result.insertId});
}));
router.put("/drafts/:id",delegatedModule("e-commerce","admin"),wrap(async(req,res)=>{
 const data=draftData(req.body),id=req.params.id;
 if(!data||!/^\d{1,18}$/.test(id))return res.status(400).json({erro:"Dados inválidos."});
 const result=await q("UPDATE rp_ecommerce_drafts SET channel=?,sku=?,title=?,quantity=?,cost=?,price=?,fee=?,shipping=? WHERE id=?",[...data,id]);
 if(!result.affectedRows)return res.sendStatus(404);
 await auditar(req.usuario.id,"ecommerce_editou_rascunho",id,req.ip);
 res.json({ok:true});
}));
router.delete("/drafts/:id",delegatedModule("e-commerce","admin"),wrap(async(req,res)=>{
 const id=req.params.id;
 if(!/^\d{1,18}$/.test(id))return res.sendStatus(400);
 const result=await q("DELETE FROM rp_ecommerce_drafts WHERE id=?",[id]);
 if(!result.affectedRows)return res.sendStatus(404);
 await auditar(req.usuario.id,"ecommerce_excluiu_rascunho",id,req.ip);
 res.json({ok:true});
}));
export default router;
