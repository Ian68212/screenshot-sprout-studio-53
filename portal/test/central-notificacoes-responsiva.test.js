import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
test('Central responsiva mantém totais, filtros e ações originais',()=>{
const source=fs.readFileSync(new URL('../public/menu-organizacao.js',import.meta.url),'utf8');
class E{
 constructor(tag,cls='',txt=''){this.tagName=tag;this.className=cls;this.textContent=txt;this.children=[];this.dataset={};this.attrs={};this.hidden=false;this.scrollTop=0;this.isConnected=true;this.parentElement=null;const classes=new Set(cls.split(' '));this.classList={add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)}}
 setAttribute(k,v){this.attrs[k]=v}
 append(...nodes){for(const el of nodes){if(el.parentElement)el.parentElement.children=el.parentElement.children.filter(x=>x!==el);el.parentElement=this;this.children.push(el)}} replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 closest(sel){if(sel==='.work')return this.parentElement===work?work:null;return null}
 get childElementCount(){return this.children.length}
 contains(el){return el===this||this.children.some(x=>x.contains(el))}
 querySelectorAll(sel){const out=[];const match=e=>sel==='[data-focus-key]'?e.dataset.focusKey!==undefined:sel.startsWith('.')?e.className.split(' ').includes(sel.slice(1)):false;const walk=e=>{for(const x of e.children){if(match(x))out.push(x);walk(x)}};walk(this);return out}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null}
 focus(){document.activeElement=this}
 click(){this.onclick?.()}
}
const panel=new E('div'),notif=new E('div'),bell=new E('button'),email=new E('div'),target=new E('a'),events={},opened=[];panel.hidden=true; panel.id='rp-unified-notices';const counters=new Map();
const work=new E('div','work'),side=new E('aside','open'),body=new E('body'),hamburger=new E('button');body.append(work,side,panel);let mobile=true;const media={get matches(){return mobile},addEventListener:(n,fn)=>events.resize=fn};
const document={body,activeElement:null,createElement:t=>new E(t),querySelector:s=>s==='.shell > .work'?work:s==='.shell > .side'?side:null,getElementById:id=>id==='menuToggle'?hamburger:bell,addEventListener:(n,fn)=>events[n]=fn};
const window={open:(...a)=>opened.push(a),dispatchEvent(){},addEventListener:(n,fn)=>events[n]=fn,matchMedia:()=>media};
const context=vm.createContext({document,window,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},notificationPanel:panel,notif,email,noticeCounts:{email:7,whatsapp:0,chat:0,pedidos:0},corporateCount:20,corporateItems:Array.from({length:20},(_,i)=>({id:i+1,titulo:'Solicitação '+i,acao:'Abrir'})),corporateAvailable:true,corporateFailed:false,signaturePending:2,noticeFilter:'all',noticeAnchor:null,sourceCounts:{comprasAprovacao:1,almoxarifado:7},rhCounts:{pendentes:2,minhas:4},materials:[],realTargets:()=>({email:target}),eligible:x=>!!x,setCount:(e,n)=>counters.set(e,n),pollCorporate(){},pollSignatures(){},vector:()=>'<svg></svg>'});
vm.runInContext(source.slice(source.indexOf('function mobileNoticesWork'),source.indexOf('window.addEventListener("rp-notification-state"')),context);
events['rp-open-notices']({detail:{anchor:bell}});
assert.equal(panel.hidden,false); assert.equal(counters.get(notif),43); assert.equal(panel.querySelectorAll('.pending').filter(x=>x.className.includes('rp-n-item')).length,24);
assert.equal(bell.attrs['aria-expanded'],'true');
assert.equal(panel.parentElement,work);assert.equal(work.classList.contains('rp-notices-page-open'),true);assert.equal(side.classList.contains('open'),false);assert.equal(hamburger.attrs['aria-expanded'],'false');assert.equal(panel.attrs.role,'region');
side.classList.add('open'); events.pointerdown({target:hamburger});assert.equal(panel.hidden,false);events['rp-open-notices']({detail:{anchor:notif}});assert.equal(side.classList.contains('open'),false);assert.equal(panel.hidden,false);
mobile=false;events.resize();assert.equal(panel.parentElement,body);assert.equal(work.classList.contains('rp-notices-page-open'),false);assert.equal(panel.attrs.role,'dialog');mobile=true;events.resize();assert.equal(panel.parentElement,work);
const filter=(key)=>panel.querySelectorAll('[data-focus-key]').find(x=>x.dataset.focusKey==='tab-'+key);
filter('notice').click();assert.equal(panel.querySelectorAll('.rp-n-item').length,2);
filter('pending').click();assert.equal(panel.querySelectorAll('.rp-n-item').length,24);
panel.querySelector('.rp-n-list').scrollTop=500; filter('all').click();assert.equal(panel.querySelector('.rp-n-list').scrollTop,0);
const purchase=panel.querySelectorAll('.rp-n-item').find(x=>x.attrs['aria-label'].includes('Aguardando aprovação'));
purchase.click();assert.equal(panel.hidden,true);assert.equal(panel.parentElement,body);assert.equal(work.classList.contains('rp-notices-page-open'),false);assert.match(opened[0][0],/pendencia=aprovacao/);assert.equal(counters.get(notif),43);
events['rp-open-notices']({detail:{anchor:bell}});events.keydown({key:'Escape',preventDefault(){}});assert.equal(panel.hidden,true);assert.equal(document.activeElement,bell);
events['rp-open-notices']({detail:{anchor:bell}});events.click({target:{closest:()=>true}});assert.equal(panel.hidden,true);assert.equal(work.classList.contains('rp-notices-page-open'),false);
assert.match(source,/inset:0 0 0 auto;width:min\(440px,100vw\)/);assert.match(source,/\.work\.rp-notices-page-open > #rp-unified-notices\{position:relative;inset:auto;width:100%/);assert.match(source,/\.work\.rp-notices-page-open > :not\(\.top\):not\(#rp-unified-notices\)\{display:none!important\}/);assert.match(source,/\.rp-n-list\{flex:1 1 0;min-height:0;overflow-y:auto/);
});


test('Módulo de e-mail permite que a central móvel oculte a tela sem desmontar o iframe',()=>{
 const script=fs.readFileSync(new URL('../public/homologacao/homologacao.js',import.meta.url),'utf8');
 const css=fs.readFileSync(new URL('../public/homologacao/homologacao.css',import.meta.url),'utf8');
 const source=fs.readFileSync(new URL('../public/menu-organizacao.js',import.meta.url),'utf8');
 const inline=new Map();
 const portalModule={hidden:true,style:{setProperty(k,v,p){inline.set(k,{v,p})},removeProperty(k){inline.delete(k)}}};
 const moduleFrame={title:'',src:'',getAttribute(k){return this[k]}};
 const main={hidden:false,style:{setProperty(){},removeProperty(){}}};
 const classes=new Set(), work={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},querySelector:()=>main};
 let dispatches=0;
 const context={portalModule,moduleFrame,work,sidebar:{querySelectorAll:()=>[]},location:{hash:'#email'},moduleRoutes:{email:{title:'E-mails',url:'/email?noPortal=1'}},document:{dispatchEvent(){dispatches++},querySelectorAll:()=>[]},CustomEvent:class{},setPortalMenu(){},openTab(){}};
 const start=script.indexOf('function openPortalModule()');
 const end=script.indexOf('document.addEventListener("rp-portal-module-opening"',start);
 vm.runInNewContext(script.slice(start,end)+'\nopenPortalModule();',context);
 assert.equal(dispatches,1); assert.equal(portalModule.hidden,false); assert.equal(main.hidden,true);
 assert.equal(classes.has('module-open'),true); assert.equal(moduleFrame.src,'/email?noPortal=1');
 assert.equal(inline.has('display'),false,'o iframe não pode forçar display inline e vencer a regra exclusiva de notificações');
 assert.match(css,/#portalModule\{flex:1;min-height:0;/);
 assert.match(source,/\.work\.rp-notices-page-open > :not\(\.top\):not\(#rp-unified-notices\)\{display:none!important\}/);
});
