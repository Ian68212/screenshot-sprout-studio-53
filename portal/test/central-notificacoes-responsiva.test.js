import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
test('Central responsiva mantém totais, filtros e ações originais',()=>{
const source=fs.readFileSync(new URL('../public/menu-organizacao.js',import.meta.url),'utf8');
class E{
 constructor(tag,cls='',txt=''){this.tagName=tag;this.className=cls;this.textContent=txt;this.children=[];this.dataset={};this.attrs={};this.hidden=false;this.scrollTop=0;this.isConnected=true}
 setAttribute(k,v){this.attrs[k]=v}
 append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=nodes}
 get childElementCount(){return this.children.length}
 contains(el){return el===this||this.children.some(x=>x.contains(el))}
 querySelectorAll(sel){const out=[];const match=e=>sel==='[data-focus-key]'?e.dataset.focusKey!==undefined:sel.startsWith('.')?e.className.split(' ').includes(sel.slice(1)):false;const walk=e=>{for(const x of e.children){if(match(x))out.push(x);walk(x)}};walk(this);return out}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null}
 focus(){document.activeElement=this}
 click(){this.onclick?.()}
}
const panel=new E('div'),notif=new E('div'),bell=new E('button'),email=new E('div'),target=new E('a'),events={},opened=[];panel.hidden=true; panel.id='rp-unified-notices';const counters=new Map();
const document={activeElement:null,createElement:t=>new E(t),getElementById:()=>bell,addEventListener:(n,fn)=>events[n]=fn};
const window={open:(...a)=>opened.push(a),dispatchEvent(){},addEventListener:(n,fn)=>events[n]=fn,matchMedia:()=>({matches:true})};
const context=vm.createContext({document,window,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},notificationPanel:panel,notif,email,noticeCounts:{email:7,whatsapp:0,chat:0,pedidos:0},corporateCount:20,corporateItems:Array.from({length:20},(_,i)=>({id:i+1,titulo:'Solicitação '+i,acao:'Abrir'})),corporateAvailable:true,corporateFailed:false,signaturePending:2,noticeFilter:'all',noticeAnchor:null,sourceCounts:{comprasAprovacao:1,almoxarifado:7},rhCounts:{pendentes:2,minhas:4},materials:[],realTargets:()=>({email:target}),eligible:x=>!!x,setCount:(e,n)=>counters.set(e,n),pollCorporate(){},pollSignatures(){},vector:()=>'<svg></svg>'});
vm.runInContext(source.slice(source.indexOf('function setNoticesExpanded'),source.indexOf('window.addEventListener("rp-notification-state"')),context);
events['rp-open-notices']({detail:{anchor:bell}});
assert.equal(panel.hidden,false); assert.equal(counters.get(notif),43); assert.equal(panel.querySelectorAll('.pending').filter(x=>x.className.includes('rp-n-item')).length,24);
assert.equal(bell.attrs['aria-expanded'],'true');
const filter=(key)=>panel.querySelectorAll('[data-focus-key]').find(x=>x.dataset.focusKey==='tab-'+key);
filter('notice').click();assert.equal(panel.querySelectorAll('.rp-n-item').length,2);
filter('pending').click();assert.equal(panel.querySelectorAll('.rp-n-item').length,24);
panel.querySelector('.rp-n-list').scrollTop=500; filter('all').click();assert.equal(panel.querySelector('.rp-n-list').scrollTop,0);
const purchase=panel.querySelectorAll('.rp-n-item').find(x=>x.attrs['aria-label'].includes('Aguardando aprovação'));
purchase.click();assert.equal(panel.hidden,true);assert.match(opened[0][0],/pendencia=aprovacao/);assert.equal(counters.get(notif),43);
events['rp-open-notices']({detail:{anchor:bell}});events.keydown({key:'Escape',preventDefault(){}});assert.equal(panel.hidden,true);assert.equal(document.activeElement,bell);
assert.match(source,/inset:0 0 0 auto;width:min\(440px,100vw\)/);assert.match(source,/@media\(max-width:780px\)[\s\S]*?inset:0;width:100%/);assert.match(source,/\.rp-n-list\{flex:1 1 0;min-height:0;overflow-y:auto/);
});
