import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
const read=p=>readFile(new URL("../public/"+p,import.meta.url),"utf8");
const [css,script,employee,admin]=await Promise.all(["mobile-shell.css","mobile-shell.js","homologacao/index.html","painel/homologacao/index.html"].map(read));
test("both portal shells hide the redundant return and retain the shared hamburger",()=>{
 for(const html of [employee,admin]){
  assert.match(html,/id="menuToggle"/);
  assert.match(html,/class="back" data-tab="inicio" hidden aria-hidden="true" tabindex="-1"/);
  assert.match(html,/mobile-shell\.css\?v=rh-scroll-20261224/);
  assert.match(html,/mobile-shell\.js\?v=menu-permanente-20261219/);
 }
 assert.match(css,/button\.back\[data-tab="inicio"\]\s*\{\s*display:\s*none\s*!important/);
 assert.match(css,/\.shell > \.work > \.top\s*\{\s*display:flex !important; position:sticky !important/);
 assert.match(css,/\.top > #menuToggle\s*\{\s*display:grid !important/);
});
test("mobile internal link uses the real shell and closes on selection of another portal module",()=>{
 const events={},classes=new Set(["open"]),workClasses=new Set(),nodes=[];
 const classList=set=>({add:x=>set.add(x),remove:x=>set.delete(x)});
 const work={classList:classList(workClasses),append:node=>nodes.push(node)};
 const sidebar={classList:classList(classes),contains:()=>true};
 const menuButton={setAttribute(){}};
 const narrow={matches:true,addEventListener(){}};
 const doc={querySelector:()=>sidebar,createElement:tag=>({tag,hidden:false,append(child){this.child=child},setAttribute(){},addEventListener(){},removeAttribute(k){delete this[k]}}),addEventListener:(event,fn)=>events[event]=fn};
 const start=script.indexOf("const work=header.closest");
 const end=script.indexOf("const counts=",start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(script.slice(start,end),{document:doc,header:{closest:()=>work},menuButton,URL,location:{origin:"https://rodrinoxpro.com.br",href:"https://rodrinoxpro.com.br/colaborador/oficial/"},window:{matchMedia:()=>narrow}});
 const page=nodes[0],frame=page.child;
 const anchor={href:"https://rodrinoxpro.com.br/colaborador/gestao-arquivos.html",target:"",textContent:"Gestão de Arquivos",hasAttribute:()=>false};
 let prevented=false;
 events.click({button:0,target:{closest:s=>s==="a[href]"?anchor:null},preventDefault(){prevented=true}});
 assert.equal(prevented,true);assert.equal(page.hidden,false);assert.equal(frame.src,anchor.href);assert.equal(workClasses.has("rp-mobile-page-open"),true);assert.equal(classes.has("open"),false);
 events.click({button:0,target:{closest:s=>s.startsWith("#menu")?{}:null}});
 assert.equal(page.hidden,true);assert.equal(workClasses.has("rp-mobile-page-open"),false);assert.equal(frame.src,undefined);
 narrow.matches=false;prevented=false;
 events.click({button:0,target:{closest:()=>anchor},preventDefault(){prevented=true}});
 assert.equal(prevented,false);
});

test("meal keeps the actual shell on Android; legacy app deep links recover it without looping",async()=>{
 const [rh,html,nav]=await Promise.all(["rh.js","alimentacao-minha.html","alimentacao-minha-nav.js"].map(read));
 const meal=rh.slice(rh.indexOf("function abrirMinhaRefeicao()"),rh.indexOf("function trocarVisao",rh.indexOf("function abrirMinhaRefeicao()")));
 assert.doesNotMatch(meal,/location\.assign|RodrinoxAndroid/);
 assert.match(meal,/rh-meal-frame/);
 assert.match(meal,/Math\.max\(680, h \+ 8\)/);
 assert.doesNotMatch(meal,/frame\.style\.removeProperty\("height"\)|title\.focus/);
 assert.match(css,/\.rh-meal-frame\s*\{[^}]*min-height:calc\(100dvh - 66px\)!important/);
 assert.match(css,/\.rh-meal-layout\) > main\s*\{[^}]*overflow-y:auto!important/);
 assert.doesNotMatch(html,/id="meal-app-back"/);
 let dest;const context={URLSearchParams,location:{search:"?app=1",replace:x=>dest=x},window:{}};
 context.window.self=context.window.top={};
 vm.runInNewContext(nav,context);assert.equal(dest,"/colaborador/oficial/?rh=refeicao");
 context.location.search="?app=1&retorno=admin";vm.runInNewContext(nav,context);assert.equal(dest,"/colaborador/painel/oficial/?rh=refeicao");
 dest=undefined;context.window.self={};vm.runInNewContext(nav,context);assert.equal(dest,undefined);
});

test("Painel do RH mobile uses a single vertical scroll and lets table gestures propagate",()=>{
 const adminMobile=css.slice(css.indexOf("/* Painel do RH no celular"));
 assert.match(adminMobile,/\.rh-admin-layout\) > main\{[^}]*min-height:0!important;[^}]*overflow-y:auto!important/s);
 assert.match(adminMobile,/:is\(#details,#items,\.rh-admin-layout\)\{[^}]*overflow:visible!important/s);
 assert.match(adminMobile,/:is\(\.rh-table-wrap,\.rh-detail\)\{[^}]*overscroll-behavior-y:auto!important;touch-action:auto/s);
 assert.match(adminMobile,/@media\(max-width:780px\)/);
 assert.doesNotMatch(adminMobile,/touch-action:pan-y/);
});
