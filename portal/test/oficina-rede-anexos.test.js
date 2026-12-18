import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { arquivoFiscalDaOrdem, caminhoNotaFiscal, notasDoAcompanhamento, notasRestritas } from "../src/oficina/rede.js";
import { montarPainel } from "../public/oficina/rede-painel.js";

const acesso={id:3,assinatura:"segredo-de-teste"};
const arquivo={id:12,tipo:"Remessa",estado:"Registrado",anexada:1,mime:"application/pdf",numero:"3",arquivo:Buffer.from("PDF")};
const ordem={id:103,dados:{destino:{unidadeId:10}},unidadeAcesso:10};
test("links fiscais são assinados por acesso, OS e documento e apenas exibidos nos anexos autorizados",()=>{
  const link=caminhoNotaFiscal(acesso,103,12);
  assert.match(link,/\/rede\/notas\/3\/103\/12\/[a-f0-9]{64}$/);
  assert.notEqual(link.split("/").pop(),caminhoNotaFiscal(acesso,103,13).split("/").pop());
  assert.notEqual(link.split("/").pop(),caminhoNotaFiscal(acesso,104,12).split("/").pop());
  const notas=notasDoAcompanhamento([arquivo,{...arquivo,id:13,tipo:"Retorno"}],true,id=>caminhoNotaFiscal(acesso,103,id));
  assert.equal(notas.remessa[0].arquivo,link);
  assert.equal(notas.retorno[0].arquivo,undefined);
  assert.equal(notasDoAcompanhamento([{...arquivo,estado:"Cancelado"}],false,()=>link).remessa[0].arquivo,undefined);
  assert.equal(notasDoAcompanhamento([{...arquivo,mime:"text/html"}],false,()=>link).remessa[0].arquivo,undefined);
  assert.equal(notasRestritas({destino:{unidadeId:20}},10),true);
});
test("download revalida vínculo da nota com a OS, tipo, situação e escopo",async()=>{
  const db=async(sql,params)=>{
    assert.match(sql,/a\.os=d\.os/);assert.match(sql,/d\.id=\? AND d\.os=\?/);
    assert.deepEqual(params,[12,103]);
    return [arquivo];
  };
  const f=await arquivoFiscalDaOrdem(db,ordem,12);
  assert.equal(f.mime,"application/pdf");assert.equal(f.nome,"nota-12.pdf");
  await assert.rejects(arquivoFiscalDaOrdem(async()=>[],ordem,12),{status:404});
  await assert.rejects(arquivoFiscalDaOrdem(async()=>[{...arquivo,estado:"Cancelado"}],ordem,12),{status:404});
  await assert.rejects(arquivoFiscalDaOrdem(async()=>[{...arquivo,tipo:"Retorno"}],{...ordem,dados:{destino:{unidadeId:20}}},12),{status:404});
});
test("painel abre modal fiscal para visualizar e baixar, mostra ícone e aviso apenas sem lançamento",async()=>{
  const dom=new JSDOM("<section id='painel'></section>",{url:"https://rodrinoxpro.com.br/colaborador/oficina/rede.html"});
  const {window}=dom;
  globalThis.window=window;globalThis.document=window.document;globalThis.Node=window.Node;globalThis.Option=window.Option;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event("close"));};
  try{
    const link=caminhoNotaFiscal(acesso,103,12);
    const base={id:103,recebimentoConfirmado:true,recebido:"2026-12-18T12:00:00Z",notas:{remessa:[{status:"Anexada",tom:"ok",numero:"3",arquivo:link,formato:"PDF"}]}};
    const root=document.querySelector("#painel");
    await montarPainel(root,async()=>({resumo:{hoje:2,andamento:0,coleta:0,entregues:2,todos:2},ordens:[base,{...base,id:104,pagamento:{status:"Recebido",tom:"ok"}}]}));
    assert.equal(root.querySelectorAll(".rede-chegada svg").length,2);
    const linhas=root.querySelectorAll("tbody tr");
    assert.match(linhas[0].textContent,/Sem lançamento no contas a receber.*Aguardando pagamento do cliente/);
    assert.doesNotMatch(linhas[1].textContent,/Aguardando pagamento do cliente/);
    linhas[0].querySelector(".rede-nota-link").click();
    const dialog=document.querySelector(".rede-modal-nota");
    assert.ok(dialog.open);assert.equal(dialog.querySelector("iframe").getAttribute("src"),link);
    assert.equal(dialog.querySelector("a[download]").getAttribute("href"),link+"?baixar=1");
    dialog.querySelector("button").click();assert.equal(document.querySelector(".rede-modal-nota"),null);
  }finally{delete globalThis.window;delete globalThis.document;delete globalThis.Node;delete globalThis.Option;window.close();}
});
