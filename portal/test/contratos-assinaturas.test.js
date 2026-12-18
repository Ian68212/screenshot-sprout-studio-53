import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import express from "express";
import {PDFDocument} from "pdf-lib";
import {signCompany,signEmployee,sha256,parseOriginal,companyIdentity} from "../src/contratos-assinatura-pdf.js";
import {createSignatureRouter} from "../src/contratos-assinaturas.js";

async function original(){
 const doc=await PDFDocument.create();doc.addPage([600,800]).drawText("Contrato de teste",{x:30,y:740});
 return Buffer.from(await doc.save());
}
const info={id:"0e60ec33-54f4-4f3c-9ba5-b755ea01b123",title:"Contrato de teste",name:"Arraian Gonçalves Mota",at:"2026-12-18T20:00:00.000Z"};
const logo=await readFile(new URL("../public/assets/logo-horizontal-oficial-colorida.png",import.meta.url));

test("Identidade profissional preserva os demais representantes",()=>{
 assert.deepEqual(companyIdentity("Arraian Gonçalves Mota"),{name:"Arraian Mota",role:"Administrador Corporativo"});
 assert.deepEqual(companyIdentity("Outra Pessoa"),{name:"Outra Pessoa",role:"Representante da empresa"});
});
test("PDF: mantém as páginas originais e adiciona os dois comprovantes",async()=>{
 const bytes=await original(),company=await signCompany(bytes,info,logo),final=await signEmployee(company,{...info,name:"Colaborador de Teste"},logo);
 assert.equal((await PDFDocument.load(bytes)).getPageCount(),1);
 assert.equal((await PDFDocument.load(company)).getPageCount(),2);
 assert.equal((await PDFDocument.load(final)).getPageCount(),3);
 assert.notEqual(sha256(bytes),sha256(company));assert.notEqual(sha256(company),sha256(final));
 assert.equal(sha256(bytes).length,64);
 await assert.rejects(()=>parseOriginal(Buffer.from("invalido")),/PDF válido/);
 await assert.rejects(()=>parseOriginal(Buffer.from("%PDF-1.7\ncorrompido")),/PDF inválido/);
});

test("Fluxo autenticado: empresa, envio, acesso exclusivo, assinatura única e download",async t=>{
 const records=new Map(),files=new Map(),events=[];
 const accounts={1:{id:1,nome:info.name,perfil:"admin",ativo:true},2:{id:2,nome:"Colaborador Destino",perfil:"colaborador",ativo:true},3:{id:3,nome:"Outro Colaborador",perfil:"colaborador",ativo:true}};
 const clone=o=>o?{...o}:undefined;
 async function q(sql,p=[]){
  if(sql.startsWith("CREATE TABLE"))return {};
  if(sql.startsWith("SELECT COUNT(*)"))return [{total:[...records.values()].filter(r=>String(r.colaborador_id)===String(p[0])&&r.status==="aguardando_colaborador").length}];
  if(sql.startsWith("SELECT id,nome FROM usuarios")){
   if(sql.includes("id<>"))return Object.values(accounts).filter(x=>x.id!==p[0]);
   return accounts[p[0]]?[accounts[p[0]]]:[];
  }
  if(sql.startsWith("SELECT * FROM contratos_assinaturas WHERE id=")){
   const row=records.get(p[0]);return row&&(!sql.includes("colaborador_id=?")||String(row.colaborador_id)===String(p[1]))?[clone(row)]:[];
  }
  if(sql.startsWith("SELECT id,titulo,arquivo_nome")){
   return [...records.values()].filter(r=>!sql.includes("WHERE")||String(r.colaborador_id)===String(p[0])).map(clone);
  }
  if(sql.startsWith("INSERT INTO contratos_assinaturas")){
   const [id,titulo,arquivo_nome,representante_id,representante_nome,empresa_data,original_drive,original_sha,empresa_drive,empresa_sha,aceite_empresa]=p;
   records.set(id,{id,titulo,arquivo_nome,status:"empresa_assinou",representante_id,representante_nome,empresa_data,original_drive,original_sha,empresa_drive,empresa_sha,aceite_empresa});return {};
  }
  if(sql.startsWith("UPDATE contratos_assinaturas SET status='aguardando_colaborador'")){
   const [colaborador_id,colaborador_nome,enviado_por,enviado_em,id]=p;Object.assign(records.get(id),{colaborador_id,colaborador_nome,enviado_por,enviado_em,status:"aguardando_colaborador"});return {};
  }
  if(sql.startsWith("UPDATE contratos_assinaturas SET status='concluido'")){
   const [colaborador_nome,colaborador_data,aceite_colaborador,final_drive,final_sha,id]=p;Object.assign(records.get(id),{colaborador_nome,colaborador_data,aceite_colaborador,final_drive,final_sha,status:"concluido"});return {};
  }
  if(sql.startsWith("INSERT INTO auditoria")){events.push(p);return {};}
  throw Error("SQL inesperado: "+sql);
 }
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.usuario=accounts[req.get("x-user")]||null;next();});
 app.use(createSignatureRouter({q,transaction:fn=>fn(q),folder:async()=>"private-folder",driveFileIsOwnerOnly:async()=>true,uploadDriveFile:async({name,buffer})=>{files.set(name,buffer);return name;},readDriveFile:async id=>files.get(id),deleteDriveFile:async id=>files.delete(id)}));
 app.use((err,req,res,next)=>res.status(500).json({erro:err.message}));
 const server=app.listen(0,"127.0.0.1");await new Promise(resolve=>server.once("listening",resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const base="http://127.0.0.1:"+server.address().port;
 const get=(path,user)=>fetch(base+path,{headers:{"x-user":String(user)}});
 const post=(path,user,data)=>fetch(base+path,{method:"POST",headers:{"x-user":String(user),"Content-Type":"application/json"},body:JSON.stringify(data)});
 const bytes=await original(),form=new FormData();form.set("titulo",info.title);form.set("arquivo",new Blob([bytes],{type:"application/pdf"}),"contrato.pdf");form.set("aceite","true");form.set("sha256",sha256(bytes));
 assert.equal((await get("/",0)).status,401);
 const context=await get("/contexto",1).then(r=>r.json());assert.equal(context.nome,info.name);assert.equal(context.nome_assinatura,"Arraian Mota");assert.equal(context.cargo_assinatura,"Administrador Corporativo");
 assert.equal((await fetch(base,{method:"POST",headers:{"x-user":"2"},body:form})).status,403);
 const signed=await fetch(base,{method:"POST",headers:{"x-user":"1"},body:form});assert.equal(signed.status,201);const {id}=await signed.json();
 assert.equal((await get("/",2).then(r=>r.json())).length,0);
 assert.equal((await get("/"+id+"/pdf/empresa",2)).status,404);
 assert.equal((await post("/"+id+"/enviar",1,{colaborador_id:1})).status,400);
 assert.equal((await post("/"+id+"/enviar",1,{colaborador_id:2})).status,200);
 assert.equal((await get("/avisos",2).then(r=>r.json())).count,1);
 assert.equal((await get("/",3).then(r=>r.json())).length,0);
 assert.equal((await get("/"+id+"/pdf/empresa",3)).status,404);
 assert.equal((await get("/"+id+"/pdf/original",2)).status,404);
 assert.equal((await get("/"+id+"/pdf/final",2)).status,404);
 const [employeeRow]=await get("/",2).then(r=>r.json());assert.equal(employeeRow.propria_assinatura,true);assert.equal(employeeRow.representante_nome,info.name);assert.equal(employeeRow.representante_nome_exibicao,"Arraian Mota");assert.equal(employeeRow.representante_cargo,"Administrador Corporativo");
 const companyResponse=await get("/"+id+"/pdf/empresa",2);assert.equal(companyResponse.status,200);
 assert.equal(sha256(Buffer.from(await companyResponse.arrayBuffer())),employeeRow.empresa_sha);
 assert.equal((await post("/"+id+"/assinar",3,{aceite:true,sha256:employeeRow.empresa_sha})).status,404);
 assert.equal((await post("/"+id+"/assinar",2,{aceite:false,sha256:employeeRow.empresa_sha})).status,400);
 assert.equal((await post("/"+id+"/assinar",2,{aceite:true,sha256:"a".repeat(64)})).status,409);
 assert.equal((await post("/"+id+"/assinar",2,{aceite:true,sha256:employeeRow.empresa_sha})).status,200);
 assert.equal((await post("/"+id+"/assinar",2,{aceite:true,sha256:employeeRow.empresa_sha})).status,409);
 assert.equal((await get("/avisos",2).then(r=>r.json())).count,0);
 assert.equal((await get("/"+id+"/pdf/final",3)).status,404);
 const final=await get("/"+id+"/pdf/final",2);assert.equal(final.status,200);const pdf=Buffer.from(await final.arrayBuffer());assert.equal((await PDFDocument.load(pdf)).getPageCount(),3);
 const adminDownload=await get("/"+id+"/pdf/final",1);assert.equal(sha256(Buffer.from(await adminDownload.arrayBuffer())),sha256(pdf));
 assert.equal(events.length,3);
});
