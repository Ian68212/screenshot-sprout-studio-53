import test from "node:test";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {linhaTempoSuperior} from "../public/assistencia/linha-tempo.js";
function mount(t){
 const dom=new JSDOM('<main id="area"></main>',{url:"https://rodrinoxpro.com.br/colaborador/assistencia-tecnica"});
 const old=global.document;global.document=dom.window.document;
 dom.window.HTMLElement.prototype.scrollIntoView=function(){};
 t.after(()=>{global.document=old;dom.window.close()});
 const events=[],tabs=[];
 const chamado={id:1,protocolo:"AT-2026-000001",empresa:"Exemplo",dados:{problema:"Vazamento do tubo"},status:"Em diagnóstico",registros:[
  {id:5,tipo:"recebimento",numero:"LT-2026-000005",dados:{embalagem:"Sem danos",checklist:[{item:"Embalagem",resultado:"Conforme"}]},criado_em:"2026-12-13T10:00:00Z",autor:"Equipe"},
  {id:4,tipo:"abertura",dados:{origem:"E-mail"},criado_em:"2026-12-13T09:00:00Z",autor:"Equipe"}
 ]};
 const btn=(label,fn,cls)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.className=cls||"";b.onclick=fn;return b;};
 const link=(label,url)=>{const a=document.createElement("a");a.textContent=label;a.href=url;return a;};
 linhaTempoSuperior(chamado,document.querySelector("#area"),{btn,link,registrar:type=>events.push(type),abrirOS:()=>events.push("os"),selecionarAba:tab=>tabs.push(tab),abrirTestes:()=>tabs.push("Fluxo de atendimento"),editar:true,laudos:true,orcamentos:true});
 return {dom,events,tabs,click(name){const b=[...document.querySelectorAll(".at-timeline-step")].find(x=>x.textContent.includes(name));assert.ok(b);b.click();}};
}
test("linha superior aparece imediatamente, com etapas e botão de anotações",t=>{mount(t);assert.equal(document.querySelectorAll(".at-timeline-step").length,8);assert.ok(document.querySelector(".at-timeline-notes"));assert.equal(document.querySelector(".at-timeline-detail").hidden,true);});
test("recebimento abre o laudo existente sem recriar o atendimento",t=>{
 const m=mount(t);m.click("Recebimento");const body=document.querySelector(".at-timeline-detail");
 assert.match(body.textContent,/Laudo emitido/);assert.match(body.textContent,/LT-2026-000005/);
 [...body.querySelectorAll("button")].find(x=>x.textContent.includes("Abrir laudo")).click();
 assert.deepEqual(m.events,["recebimento"]);
});
test("anotações cadastram nota e testes são acessados dentro de avaliação",t=>{
 const m=mount(t);document.querySelector(".at-timeline-notes").click();document.querySelector(".at-timeline-detail button.primary").click();
 assert.deepEqual(m.events,["nota"]);m.click("Avaliação");
 document.querySelector(".at-timeline-detail button.primary").click();
 assert.deepEqual(m.events,["nota","diagnostico"]);
});
test("ordem de serviço acessa a OS vinculada, sem alterar o status",t=>{const m=mount(t);m.click("Ordem de Serviço");document.querySelector(".at-timeline-detail button.primary").click();assert.deepEqual(m.events,["os"]);});

test("solicitação mostra a ocorrência original do cliente",t=>{
 const m=mount(t);m.click("Solicitação");
 assert.match(document.querySelector(".at-solicitacao-relato").textContent,/Ocorrência · Relato do cliente/);
 assert.match(document.querySelector(".at-solicitacao-relato").textContent,/Vazamento do tubo/);
});
