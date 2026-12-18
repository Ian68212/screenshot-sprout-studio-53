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

test("envio externo único por OS, inclusive entre acessos diferentes; consulta bloqueia duplicidade antes de gravar",async()=>{
  const {anexarRemessaCliente,podeAnexarRemessaCliente}=await import("../src/oficina/rede.js");
  const pdf=Buffer.from("%PDF-1.4 teste");
  let docs=[],gravacoes=0;
  const db=async(sql,params)=>{
    if(sql.includes("FROM of_rede_acesso a")){
      assert.match(sql,/FOR UPDATE/);
      return params[0]===99?[]:[{id:103,dados:'{"unidade":"Rede"}',fase:"Recebida"}];
    }
    if(sql.includes("AS enviada_cliente")){
      assert.match(sql,/FOR UPDATE/);
      return docs;
    }
    if(sql.includes("a.sha=?"))return [];
    if(sql.startsWith("INSERT INTO of_documento(")){gravacoes++;return {insertId:12};}
    if(sql.startsWith("INSERT INTO of_documento_arquivo")){docs=[{tipo:"Remessa",estado:"Registrado",enviada_cliente:1,anexada:1}];return {insertId:1};}
    throw Error(sql);
  };
  assert.equal(podeAnexarRemessaCliente([]),true);
  assert.equal(podeAnexarRemessaCliente([{tipo:"Retorno",estado:"Registrado",anexada:1}]),true);
  assert.equal(podeAnexarRemessaCliente([{tipo:"Remessa",estado:"Registrado",anexada:1}]),false);
  assert.equal(podeAnexarRemessaCliente([{tipo:"Remessa",estado:"Cancelado",enviada_cliente:1}]),false);
  assert.equal((await anexarRemessaCliente(db,{id:3},103,pdf)).id,12);
  await assert.rejects(anexarRemessaCliente(db,{id:4},103,Buffer.from("%PDF-1.4 outro")),{status:409});
  await assert.rejects(anexarRemessaCliente(db,{id:99},103,pdf),{status:404});
  assert.equal(gravacoes,1);
});
