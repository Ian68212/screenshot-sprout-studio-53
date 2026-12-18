import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { montarPainel } from "../public/oficina/rede-painel.js";

test("painel externo usa os contadores reais, agrupa notas e mantém filtros, acessos e downloads",async()=>{
  const html=await readFile(new URL("../public/oficina/acesso-externo.html",import.meta.url),"utf8");
  const dom=new JSDOM(html,{url:"https://rodrinoxpro.com.br/colaborador/oficina/acesso-externo.html"});
  const {window}=dom;
  globalThis.window=window;globalThis.document=window.document;globalThis.Node=window.Node;globalThis.Option=window.Option;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event("close"));};
  try {
    const root=document.querySelector("#painel"), chamadas=[];
    const consulta=async params=>{chamadas.push(params);return {resumo:{hoje:1,enviados_hoje:1,entregues_hoje:1,andamento:2,coleta:3,entregues:50,todos:55},ordens:[{id:123,tipo:"Evaporador",plaqueta:"RX-123",recebimentoConfirmado:true,recebido:"2026-12-18T15:00:00Z",fase:"Entregue",documento:"/relatorio.pdf",notas:{remessa:[{status:"Anexada",tom:"ok",arquivo:"/nota.pdf",formato:"PDF"}],retorno:[{status:"Ainda não gerada",tom:"pendente"}]},pagamento:{status:"Sem lançamento no contas a receber",tom:"neutro"}}]}};
    await montarPainel(root,consulta,false,async()=>{});
    assert.equal(document.querySelector("[data-rede-contagem=todos]").textContent,"55");
    assert.equal(root.querySelectorAll("thead th").length,10);
    assert.equal(root.querySelector("tbody tr").cells.length,10);
    assert.equal(root.querySelector("option[value=previsao]"),null);
    assert.ok(![...root.querySelectorAll("thead th")].some(th=>th.title==="Previsão para coleta"));
    assert.match(root.querySelector("tbody tr").textContent,/Remessa – Anexada.*Retorno – Ainda não gerada.*Aguardando pagamento do cliente/);
    assert.equal(root.querySelector(".rede-situacao").classList.contains("entregue"),true);
    assert.equal(root.querySelector(".rede-visualizar").textContent,"Ver documento");
    root.querySelector(".rede-nota-link").click();
    assert.equal(document.querySelector("dialog a[download]").getAttribute("href"),"/nota.pdf?baixar=1");
    document.querySelector("dialog button").click();
    assert.equal(document.querySelector(".rede-dashboard-lateral"),null);
    assert.ok(document.querySelector("#sair"));
    assert.equal(root.querySelectorAll("tbody .rede-campo-label").length,10);
    assert.equal(root.querySelector("table").getAttribute("role"),"table");
    document.querySelector("[data-rede-visao=entregues]").click();
    assert.equal(chamadas.at(-1).get("visao"),"entregues");
    const campo=root.querySelector("select[aria-label='Categoria da pesquisa']");
    const busca=root.querySelector("input[aria-label='Pesquisar equipamentos da rede']");
    campo.value="os";campo.onchange();
    assert.equal(chamadas.at(-1).get("campo"),"os");
    campo.value="sigla_exata";busca.value="SLP";campo.onchange();
    assert.equal(chamadas.at(-1).get("sigla"),"SLP");assert.equal(chamadas.at(-1).get("busca"),"");
    assert.equal(chamadas.at(-1).get("campo"),"todos");
  }finally{await Promise.resolve();delete globalThis.window;delete globalThis.document;delete globalThis.Node;delete globalThis.Option;window.close();}
});

test("clipe e olho ficam na caixa fiscal; envio só para remessa autorizada, e todas as notas podem ser abertas",async()=>{
  const html=await readFile(new URL("../public/oficina/acesso-externo.html",import.meta.url),"utf8");
  const dom=new JSDOM(html,{url:"https://rodrinoxpro.com.br/colaborador/oficina/acesso-externo.html"});
  const {window}=dom;
  globalThis.window=window;globalThis.document=window.document;globalThis.Node=window.Node;globalThis.Option=window.Option;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event("close"));};
  try{
    const root=document.querySelector("#painel");
    const nota={status:"Anexada",tom:"ok",arquivo:"/nota.pdf",formato:"PDF"};
    await montarPainel(root,async()=>({resumo:{},ordens:[
      {id:1,podeAnexarRemessa:true,notas:{remessa:[{status:"Aguardando o cliente enviar a nota de remessa",tom:"pendente"}]}},
      {id:2,podeAnexarRemessa:false,notas:{remessa:[nota,{...nota,arquivo:"/nota2.pdf"}],retorno:[{...nota,arquivo:"/retorno.pdf"}],servico:[{...nota,arquivo:"/servico.pdf"}]}},
    ]}),false,async()=>{});
    const [a,b]=root.querySelectorAll("tbody tr");
    assert.equal(root.querySelectorAll(".rede-upload-remessa").length,0);
    const clipe=a.querySelector(".rede-nota-caixa .rede-nota-clipe");
    assert.equal(clipe.disabled,false);
    assert.equal(a.querySelector(".rede-nota-olho").disabled,true);
    clipe.click();
    assert.match(document.querySelector("dialog").textContent,/uma vez por OS/);
    document.querySelector("dialog button").click();
    assert.equal(b.querySelector(".rede-nota-clipe").disabled,true);
    const olhos=[...b.querySelectorAll(".rede-nota-olho:not(:disabled)")];
    assert.equal(olhos.length,4);
    for(const [i,olho] of olhos.entries()){
      olho.click();
      assert.equal(document.querySelector("dialog iframe").getAttribute("src"),["/nota.pdf","/nota2.pdf","/retorno.pdf","/servico.pdf"][i]);
      document.querySelector("dialog button").click();
    }
    assert.equal(root.querySelectorAll("button[aria-label*='Excluir']").length,0);
  }finally{delete globalThis.window;delete globalThis.document;delete globalThis.Node;delete globalThis.Option;window.close();}
});
