import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { uploadEventoFiscal } from "../src/nfe-eventos-central.js";

async function parse(fields, attach=false){
 const app=express();app.post("/event", (req,res)=>{
  uploadEventoFiscal(req,res,error=>{
   if(error)return res.status(422).json({code:error.code,message:error.message});
   return res.json({fields:req.body,file:req.file?{name:req.file.originalname,size:req.file.size}:null});
  });
 });
 const server=await new Promise((resolve,reject)=>{const server=app.listen(0,"127.0.0.1",()=>resolve(server));server.once("error",reject);});
 try{
  const address=server.address(),form=new FormData();
  for(const [name,value] of Object.entries(fields))form.append(name,value);
  if(attach)form.append("certificado",new Blob([new Uint8Array([1,2,3,4])]),"teste.pfx");
  const response=await fetch("http://127.0.0.1:"+address.port+"/event",{method:"POST",body:form});
  return {status:response.status,body:await response.json()};
 }finally{await new Promise(resolve=>server.close(resolve));}
}
test("cancelamento aceita três confirmações sem exigir novo arquivo A1",async()=>{
 const result=await parse({confirmar:"sim",semCirculacao:"sim",cienciaForaPrazo:"sim"});
 assert.equal(result.status,200);
 assert.equal(result.body.file,null);
 assert.equal(result.body.fields.confirmar,"sim");
 assert.equal(result.body.fields.semCirculacao,"sim");
 assert.equal(result.body.fields.cienciaForaPrazo,"sim");
});
test("cancelamento aceita A1 opcional com senha e três confirmações",async()=>{
 const result=await parse({confirmar:"sim",semCirculacao:"sim",cienciaForaPrazo:"sim",senha:"senha-teste"},true);
 assert.equal(result.status,200);
 assert.equal(result.body.file.name,"teste.pfx");
});
test("limite de campos permanece restrito",async()=>{
 const result=await parse({a:"1",b:"2",c:"3",d:"4",e:"5",f:"6"});
 assert.equal(result.status,422);
 assert.equal(result.body.code,"LIMIT_FIELD_COUNT");
});
