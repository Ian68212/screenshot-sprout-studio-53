import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../public/"+p,import.meta.url),"utf8");
const source=read("marketing-tv.js");
const block=source.slice(source.indexOf("function uploadRequest("),source.indexOf('$("refreshAll").onclick'));
function setup(){
 const elements=new Map();
 const element=id=>{if(!elements.has(id))elements.set(id,{textContent:"",hidden:true,disabled:false,dataset:{},value:0,removeAttribute(n){delete this[n]}});return elements.get(id)};
 const file={name:"Evento.mp4",size:4*1024*1024};
 const input=element("file");input.files=[file];
 const form=element("upload"),button=element("upload-submit");form.elements=[input,button];form.elements.arquivo=input;
 form.reset=()=>{input.files=[];};
 let xhr,refreshes=0,messages=[];
 class FakeXHR{
  constructor(){this.upload={};xhr=this;}
  open(method,url){this.method=method;this.url=url;}
  setRequestHeader(key,value){this.headers={[key]:value};}
  send(body){this.body=body;}
 }
 const context={XMLHttpRequest:FakeXHR,FormData:class{constructor(form){this.form=form}},base:"/colaborador/api/marketing-tv",$:element,busy:false,refresh:async()=>{refreshes++},message:x=>messages.push(x)};
 vm.runInNewContext(block,context);
 return {element,form,input,button,file,context,xhr:()=>xhr,refreshes:()=>refreshes,messages};
}
test("selected file and real multipart transfer progress are visible; 100% sent is not yet saved",async()=>{
 const t=setup();t.input.onchange();
 assert.equal(t.element("upload-feedback").hidden,false);
 assert.match(t.element("upload-name").textContent,/Evento.mp4/);
 assert.equal(t.element("upload-percent").textContent,"0%");
 const done=t.form.onsubmit({preventDefault(){}});
 const x=t.xhr();assert.equal(x.url,"/colaborador/api/marketing-tv/conteudos");
 assert.equal(x.headers["X-Portal"],"1");assert.equal(t.button.disabled,true);
 x.upload.onprogress({lengthComputable:true,loaded:2,total:5});
 assert.equal(t.element("upload-progress").value,40);
 assert.equal(t.element("upload-percent").textContent,"40%");
 x.upload.onload();
 assert.equal(t.element("upload-feedback").dataset.state,"saving");
 assert.match(t.element("upload-state").textContent,/Aguardando confirmação/);
 assert.equal(t.refreshes(),0);
 x.status=201;x.response={id:"abc"};x.onload();await done;
 assert.equal(t.element("upload-feedback").dataset.state,"saved");
 assert.match(t.element("upload-state").textContent,/salvo no servidor com sucesso/);
 assert.equal(t.button.disabled,false);assert.equal(t.refreshes(),1);
});
test("server rejection keeps the selected file and exposes the error without success",async()=>{
 const t=setup();const done=t.form.onsubmit({preventDefault(){}});
 const x=t.xhr();x.upload.onload();x.status=413;x.response={erro:"Arquivo muito grande."};x.onload();await done;
 assert.equal(t.element("upload-feedback").dataset.state,"error");
 assert.equal(t.element("upload-state").textContent,"Arquivo muito grande.");
 assert.equal(t.input.files[0],t.file);assert.equal(t.button.disabled,false);assert.equal(t.refreshes(),0);
});
test("unknown byte total and interrupted upload do not report fake success",async()=>{
 const t=setup();const done=t.form.onsubmit({preventDefault(){}});
 const x=t.xhr();x.upload.onprogress({lengthComputable:false,loaded:100,total:0});assert.equal(t.element("upload-progress").value,undefined);
 x.onerror();await done;
 assert.equal(t.element("upload-feedback").dataset.state,"error");
 assert.match(t.element("upload-state").textContent,/sem confirmação/);
 assert.equal(t.button.disabled,false);
});
test("feedback is beside the form, accessible, and its assets invalidate old caches",()=>{
 const html=read("marketing-tv.html");
 assert.match(html,/<progress id="upload-progress"/);
 assert.match(html,/id="upload-state" role="status" aria-live="polite"/);
 assert.match(html,/marketing-tv\.js\?v=upload-progresso-20261219/);
 assert.match(read("tv-publicacoes.css"),/upload-feedback\[data-state="saved"\]/);
});
