import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const shared = fs.readFileSync(new URL("../public/aviso-exclusao.js", import.meta.url),"utf8");
const waiting = fs.readFileSync(new URL("../public/manutencao.js", import.meta.url),"utf8");
class Node {
  constructor(tag="div"){this.tag=tag;this.children=[];this.attributes=new Map();this.style={};this.listeners={};this.isConnected=true;this.value="rascunho preservado";}
  setAttribute(k,v){this.attributes.set(k,v);}
  hasAttribute(k){return this.attributes.has(k);}
  removeAttribute(k){this.attributes.delete(k);}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.isConnected=false;}
  querySelector(t){return this.children.find(n=>n.tag===t);}
  addEventListener(t,fn){this.listeners[t]=fn;}
  showModal(){this.open=true;}
  close(){this.open=false;}
  focus(){this.focused=true;}
}
async function harness(initial) {
  let state=initial, failed=false, timer, navigations=0;
  const body=new Node("body"),content=new Node("main"),input=new Node("input"),alreadyInert=new Node("aside");
  alreadyInert.setAttribute("inert","");
  body.append(content,alreadyInert);content.append(input);
  const doc={body,documentElement:{style:{overflow:"auto"}},activeElement:input,createElement:tag=>new Node(tag),addEventListener(){},getElementById(){return null;}};
  const fetch=async ()=>{if(failed)throw Error("offline");return {ok:true,status:200,headers:{get:()=>null},url:"https://example.com/colaborador/api/manutencao/status",json:async()=>state};};
  const location={pathname:"/colaborador/oficial/",search:"",hash:"",origin:"https://example.com",replace(){navigations++;}};
  const win={fetch,location,addEventListener(){},dispatchEvent(){}};
  win.top=win;
  class XHR {open(){} addEventListener(){}}
  class Observer {observe(){} disconnect(){}}
  vm.runInNewContext(shared,{window:win,document:doc,location,XMLHttpRequest:XHR,MutationObserver:Observer,URL,Event:class {},setInterval:fn=>timer=fn});
  await new Promise(resolve=>setImmediate(resolve));
  return {body,content,input,alreadyInert,doc,overlay:()=>body.children.find(x=>x.id==="rp-maintenance-overlay"),navigations:()=>navigations,async update(s,networkDown=false){state=s;failed=networkDown;await timer();}};
}
test("usuário conectado: manutenção cobre a tela e o retorno conserva o formulário e a sessão",async()=>{
 const h=await harness({ativo:false,admin:false});
 assert.equal(h.overlay(),undefined);
 await h.update({ativo:true,admin:false});
 assert.ok(h.overlay()?.open);
 assert.equal(h.overlay().querySelector("iframe").src,"/colaborador/manutencao.html?modo=overlay");
 assert.equal(h.content.hasAttribute("inert"),true);
 assert.equal(h.doc.documentElement.style.overflow,"hidden");
 assert.equal(h.input.value,"rascunho preservado");
 assert.equal(h.navigations(),0);
 await h.update({ativo:false,admin:false},true);
 assert.ok(h.overlay(),"sem resposta do servidor não libera a interface");
 await h.update({ativo:false,admin:false});
 assert.equal(h.overlay(),undefined);
 assert.equal(h.content.hasAttribute("inert"),false);
 assert.equal(h.alreadyInert.hasAttribute("inert"),true);
 assert.equal(h.doc.documentElement.style.overflow,"auto");
 assert.equal(h.input.value,"rascunho preservado");
 assert.equal(h.input.focused,true);
 assert.equal(h.navigations(),0);
});
test("administrador autorizado não recebe bloqueio visual",async()=>{
 const h=await harness({ativo:true,admin:true});assert.equal(h.overlay(),undefined);
});
test("a tela incorporada avisa a disponibilidade sem navegar ou recarregar o portal",async()=>{
 const messages=[];let navigation=0;
 const window={parent:{postMessage:(...args)=>messages.push(args)}};
 const location={search:"?modo=overlay",pathname:"/colaborador/manutencao.html",origin:"https://example.com",replace(){navigation++;},reload(){navigation++;}};
 const document={body:{dataset:{}},getElementById:()=>null,addEventListener(){}};
 vm.runInNewContext(waiting,{window,location,document,URLSearchParams,setInterval(){},fetch:async()=>({ok:true,json:async()=>({ativo:false})})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(messages[0][0].type,"rp-maintenance-available"); assert.equal(messages[0][1],location.origin); assert.equal(navigation,0);
});
