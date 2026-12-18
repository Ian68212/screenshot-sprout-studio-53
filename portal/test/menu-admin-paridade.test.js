import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=path=>readFileSync(new URL("../public/"+path,import.meta.url),"utf8");
const source=read("menu-organizacao.js");
test("os dois painéis contêm os mesmos controles administrativos inicialmente ocultos",()=>{
 for(const path of ["homologacao/index.html","painel/homologacao/index.html"]){
  const html=read(path);
  for(const id of ["telefoniaAdminNav","maintenanceNav","menuOrderNav"]){
   const tags=html.match(new RegExp("<[^>]+id=\""+id+"\"[^>]*>","g"));
   assert.equal(tags?.length,1,path+" "+id);
   assert.match(tags[0],/\shidden(?=[\s>])/);
  }
 }
});
function fixture(){
 const elements=Object.fromEntries(["menuOrderNav","telefoniaAdminNav","maintenanceNav"].map(k=>[k,{hidden:true}]));
 let user={perfil:"admin"}, sessionStatus=200, ownerStatus=200, fail=false;
 const context=vm.createContext({document:{getElementById:id=>elements[id]},console:{warn(){}},scheduleCategories(){},fetch:async path=>{
  if(fail)throw Error("offline");
  const status=path.endsWith("/eu")?sessionStatus:ownerStatus;
  return {status,ok:status===200,json:async()=>user};
 }});
 const block=source.slice(source.indexOf("const trigger=document.getElementById(\"menuOrderNav\");"),source.indexOf("refreshAdminControls();\nwindow.addEventListener"));
 vm.runInContext(block,context);
 return {elements,run:()=>vm.runInContext("refreshAdminControls()",context),setUser:v=>user=v,setOwner:v=>ownerStatus=v,setSession:v=>sessionStatus=v,setFail:v=>fail=v};
}
test("admin recupera os controles nos dois painéis; manutenção continua exclusiva do titular",async()=>{
 const x=fixture(); await x.run();
 assert.ok(Object.values(x.elements).every(e=>!e.hidden));
 x.setOwner(403);await x.run();
 assert.equal(x.elements.maintenanceNav.hidden,true);
 assert.equal(x.elements.menuOrderNav.hidden,false);
 assert.equal(x.elements.telefoniaAdminNav.hidden,false);
});
test("colaborador, sessão expirada e falha temporária não concedem acesso",async()=>{
 const x=fixture(); x.setFail(true); await x.run();
 assert.ok(Object.values(x.elements).every(e=>e.hidden));
 x.setFail(false); x.setUser({perfil:"colaborador"});await x.run();
 assert.ok(Object.values(x.elements).every(e=>e.hidden));
 x.setUser({perfil:"admin"});await x.run();
 x.setFail(true);await x.run();assert.ok(Object.values(x.elements).every(e=>!e.hidden));
 x.setFail(false);x.setSession(401);await x.run();
 assert.ok(Object.values(x.elements).every(e=>e.hidden));
});
