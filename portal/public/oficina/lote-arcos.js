(() => {
  const button=document.getElementById("abrir-lote-arcos");
  if(!button)return;
  const dialog=document.createElement("dialog");
  dialog.style.cssText="width:min(640px,92vw);border:1px solid #b9c8d8;border-radius:14px;padding:24px;color:#17324a";
  dialog.innerHTML='<h2>Pedidos Arcos Dourados</h2><p>Informe uma linha por pedido no formato número;sigla. Importe rascunhos ou padronize o tipo de equipamento das OS existentes. Nenhuma nota será emitida.</p><textarea id="lote-entrada" rows="10" style="width:100%;box-sizing:border-box" placeholder="Número;Sigla"></textarea><label style="display:block;margin:12px 0"><input type="checkbox" id="lote-historico"> Reconciliar pedidos cancelados ou concluídos, preservando o histórico</label><p role="status" id="lote-resultado" style="white-space:pre-wrap;max-height:240px;overflow:auto"></p><div style="display:flex;gap:10px;justify-content:flex-end"><button type="button" id="lote-fechar">Fechar</button><button type="button" id="lote-equipamento">Padronizar equipamento</button><button type="button" id="lote-importar">Importar rascunhos</button></div>';
  document.body.append(dialog);
  const el=id=>dialog.querySelector("#"+id);
  const endpoint="../api/oficina/gestao-arcos-dourados/lote";
  fetch(endpoint,{credentials:"same-origin",cache:"no-store"}).then(r=>{if(r.ok)button.hidden=false;}).catch(()=>{});
  button.onclick=()=>dialog.showModal();
  el("lote-fechar").onclick=()=>dialog.close();
  async function executar(equipamento=false){
    const out=el("lote-resultado"), submit=el("lote-importar");
    const linhas=el("lote-entrada").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>{
      const [pedido,destino,...rest]=x.split(/[;\t,]/).map(v=>v.trim());
      return {pedido,destino:rest.length?"":destino};
    });
    if(!linhas.length||linhas.length>100||linhas.some(x=>!/^\d{1,30}$/.test(x.pedido||"")||!/^[a-z0-9]{2,12}$/i.test(x.destino||""))||new Set(linhas.map(x=>x.pedido)).size!==linhas.length){
      out.textContent="Confira o formato número;sigla e remova pedidos repetidos.";return;
    }
    submit.disabled=true;el("lote-equipamento").disabled=true;out.textContent="Processando "+linhas.length+" pedidos…";
    try{
      const r=await fetch(equipamento?"../api/oficina/gestao-arcos-dourados/equipamento-lote":endpoint,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({linhas,reconciliarHistorico:el("lote-historico").checked})});
      const data=await r.json();if(!r.ok)throw Error(data.erro||"Falha na importação.");
      out.textContent=data.resultados.map(x=>x.pedido+" · "+x.destino+" · "+(x.erro||x.situacao)+(x.os?" · OS "+x.os:"")+(x.aviso?" · "+x.aviso:"")).join("\n");
      if(typeof load==="function")load();
    }catch(e){out.textContent=e.message+" Confira o resultado antes de repetir.";}
    finally{submit.disabled=false;el("lote-equipamento").disabled=false;}
  }
  el("lote-importar").onclick=()=>executar(false);
  el("lote-equipamento").onclick=()=>executar(true);
})();