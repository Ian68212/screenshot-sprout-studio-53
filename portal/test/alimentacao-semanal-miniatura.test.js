import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {JSDOM} from "jsdom";
const script=await readFile(new URL("../public/alimentacao-semanal-ui.js",import.meta.url),"utf8");
function setup(t){
 const dom=new JSDOM('<div id="menu"><div id="weeklyAdmin"></div><details class="manual-menu" hidden><summary>Publicação por data</summary><form><button>Publicar</button></form></details></div>',{
  url:"https://rodrinoxpro.com.br/colaborador/alimentacao-gestao",runScripts:"outside-only"
 });
 const {window}=dom;
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event("close"));};
 window.eval(script);
 t.after(()=>dom.window.close());
 return {window,host:window.document.querySelector("#weeklyAdmin"),manual:window.document.querySelector(".manual-menu")};
}
const fixture={
 dia:"2026-12-13",refeicoes:[{id:7,nome:"Frango grelhado",preco:20,tem_foto:0},{id:8,nome:"Arroz e feijão",preco:19,tem_foto:0}],
 semana:[{semana:0,refeicao_id:7,hora:"09:30"},{semana:6,refeicao_id:8,hora:"10:15"}],
 indisponiveis:[]
};
async function mount(t){
 const {window,host,manual}=setup(t);
 const dispose=window.AlimentacaoSemanal.mount(host,{
  request:async()=>fixture,compact:true,manualMenu:manual,restaurantName:"OLIVEIRA RESTAURANTE"
 });
 await new Promise(resolve=>setTimeout(resolve,0));
 return {window,host,manual,dispose};
}
test("miniatura exibe os sete dias em leitura, sem controles de edição",async t=>{
 const {host}=await mount(t);
 const cells=host.querySelectorAll(".rp-week-mini-day");
 assert.equal(cells.length,7);
 assert.equal(host.querySelectorAll(".rp-week-mini-day button").length,0);
 assert.match(cells[0].textContent,/Frango grelhado/);
 assert.match(cells[6].textContent,/Arroz e feijão/);
 assert.match(cells[1].textContent,/Não configurado/);
 assert.match(host.textContent,/2 opções programadas/);
});
test("título abre editor amplo com sete dias e formulário manual existente",async t=>{
 const {host,manual,dispose}=await mount(t);
 assert.equal(manual.hidden,true);
 assert.equal(typeof dispose.openEditor,"function");
 dispose.openEditor();
 const dialog=host.querySelector("dialog");
 assert.ok(dialog?.open);
 assert.equal(dialog.querySelectorAll(".rp-week-editor-day").length,7);
 assert.equal(dialog.querySelectorAll(".rp-week-editor-day button").length,7);
 assert.equal(manual.hidden,false);
 assert.equal(manual.closest("dialog"),dialog);
 dialog.close();
 assert.equal(manual.hidden,true);
 assert.equal(manual.parentElement.id,"menu");
});
