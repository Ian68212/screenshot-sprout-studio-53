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
    assert.equal(root.querySelectorAll("thead th").length,11);
    assert.match(root.querySelector("tbody tr").textContent,/Remessa – Anexada.*Retorno – Ainda não gerada.*Aguardando pagamento do cliente/);
    assert.equal(root.querySelector(".rede-situacao").classList.contains("entregue"),true);
    assert.equal(root.querySelector(".rede-visualizar").textContent,"Ver documento");
    root.querySelector(".rede-nota-link").click();
    assert.equal(document.querySelector("dialog a[download]").getAttribute("href"),"/nota.pdf?baixar=1");
    document.querySelector("dialog button").click();
    document.querySelector("[data-rede-visao=entregues]").click();
    assert.equal(chamadas.at(-1).get("visao"),"entregues");
    document.querySelector("[data-rede-acao=os]").click();
    assert.equal(chamadas.at(-1).get("campo"),"os");
    const campo=root.querySelector("select[aria-label='Categoria da pesquisa']");
    const busca=root.querySelector("input[aria-label='Pesquisar equipamentos da rede']");
    campo.value="sigla_exata";busca.value="SLP";campo.onchange();
    assert.equal(chamadas.at(-1).get("sigla"),"SLP");assert.equal(chamadas.at(-1).get("busca"),"");
    assert.equal(chamadas.at(-1).get("campo"),"todos");
  }finally{await Promise.resolve();delete globalThis.window;delete globalThis.document;delete globalThis.Node;delete globalThis.Option;window.close();}
});
