(() => {
  const button=document.getElementById("abrir-lote-arcos");
  if(!button)return;
  const dialog=document.createElement("dialog");
  dialog.style.cssText="width:min(640px,92vw);border:1px solid #b9c8d8;border-radius:14px;padding:24px;color:#17324a";
  dialog.innerHTML='<h2>Pedidos Arcos Dourados</h2><p>Informe uma linha por pedido no formato número;sigla. A limpeza arquiva os dados e fotos anteriores da abertura. Documentos fiscais e títulos financeiros são preservados.</p><textarea id="lote-entrada" rows="10" style="width:100%;box-sizing:border-box" placeholder="Número;Sigla"></textarea><label style="display:block;margin:12px 0"><input type="checkbox" id="lote-historico"> Reconciliar pedidos cancelados ou concluídos, preservando o histórico</label><p role="status" id="lote-resultado" style="white-space:pre-wrap;max-height:240px;overflow:auto"></p><div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button type="button" id="lote-fechar">Fechar</button><button type="button" id="lote-previsao">Retornar à previsão</button><button type="button" id="lote-remessa">Desvincular remessa manual</button><button type="button" id="lote-limpar">Limpar abertura</button><button type="button" id="lote-equipamento">Padronizar equipamento</button><button type="button" id="lote-importar">Importar rascunhos</button></div>';
  document.body.append(dialog);
  const el=id=>dialog.querySelector("#"+id);
  const endpoint="../api/oficina/gestao-arcos-dourados/lote";
  fetch(endpoint,{credentials:"same-origin",cache:"no-store"}).then(r=>{if(r.ok)button.hidden=false;}).catch(()=>{});
  button.onclick=()=>dialog.showModal();
  el("lote-fechar").onclick=()=>dialog.close();
  async function executar(modo){
    const out=el("lote-resultado"), buttons=[el("lote-importar"),el("lote-equipamento"),el("lote-limpar"),el("lote-remessa"),el("lote-previsao")];
    const linhas=el("lote-entrada").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>{
      const [pedido,destino,...rest]=x.split(/[;\t,]/).map(v=>v.trim());
      return {pedido,destino:rest.length?"":destino};
    });
    if(!linhas.length||linhas.length>100||linhas.some(x=>!/^\d{1,30}$/.test(x.pedido||"")||!/^[a-z0-9]{2,12}$/i.test(x.destino||""))||new Set(linhas.map(x=>x.pedido)).size!==linhas.length){
      out.textContent="Confira o formato número;sigla e remova pedidos repetidos.";return;
    }
    if(modo==="remessa"&&(linhas.length!==1||!confirm("Desvincular a remessa manual deste pedido e arquivar o PDF? Nenhuma nota fiscal será cancelada.")))return;
    if(modo==="limpar"&&!confirm("Limpar a abertura e arquivar fotos e etapas operacionais dos pedidos informados? Títulos e documentos fiscais serão preservados."))return;
    if(modo==="previsao"&&(linhas.length!==1||!confirm("Cancelar o título sem recebimentos deste pedido e retornar à previsão? O histórico será preservado.")))return;
    buttons.forEach(b=>b.disabled=true);out.textContent="Processando "+linhas.length+" pedidos…";
    try{
      const url=modo==="previsao"?"../api/oficina/gestao-arcos-dourados/retornar-previsao":modo==="remessa"?"../api/oficina/gestao-arcos-dourados/desvincular-remessa":modo==="limpar"?"../api/oficina/gestao-arcos-dourados/limpar-abertura":modo==="equipamento"?"../api/oficina/gestao-arcos-dourados/equipamento-lote":endpoint;
      const r=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({linhas,confirmar:modo==="limpar"||modo==="remessa"||modo==="previsao",reconciliarHistorico:el("lote-historico").checked})});
      const data=await r.json();if(!r.ok)throw Error(data.erro||"Falha na operação.");
      out.textContent=data.resultados.map(x=>x.pedido+" · "+x.destino+" · "+(x.erro||x.situacao)+(x.os?" · OS "+x.os:"")+(x.aviso?" · "+x.aviso:"")).join("\n");
      if(typeof load==="function")load();
    }catch(e){out.textContent=e.message+" Confira o resultado antes de repetir.";}
    finally{buttons.forEach(b=>b.disabled=false);}
  }
  el("lote-importar").onclick=()=>executar("importar");
  el("lote-equipamento").onclick=()=>executar("equipamento");
  el("lote-previsao").onclick=()=>executar("previsao");
  el("lote-remessa").onclick=()=>executar("remessa");
  el("lote-limpar").onclick=()=>executar("limpar");
})();