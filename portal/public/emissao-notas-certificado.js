(function(){
const base="/fiscal/central/certificado-digital";
const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=v=>v?new Date(v).toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—";
let api,dialog,tab="server",record=null,busy=false;
function ensure(){
 if(document.getElementById("rpCertificatePanel"))return;
 dialog=document.createElement("dialog");dialog.id="rpCertificatePanel";dialog.className="rp-certificate";
 dialog.innerHTML='<header><div><small>FINANCEIRO / CONFIGURAÇÕES</small><h2>Configurações do certificado digital</h2><p>Assinatura fiscal e conexão com a SEFAZ</p></div><button type="button" id="rpCertClose" aria-label="Fechar">×</button></header><div id="rpCertBody"></div>';
 document.body.append(dialog);
 dialog.querySelector("#rpCertClose").onclick=()=>{if(!busy)dialog.close();};
 dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
 dialog.addEventListener("close",()=>{const f=dialog.querySelector("form");if(f)f.reset();});
 dialog.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b||busy)return;
 if(b.dataset.tab){tab=b.dataset.tab;render();return;}
 if(b.id==="rpCertInstall"){const form=dialog.querySelector("#rpCertForm");if(!form){status("O formulário de instalação não está disponível. Atualize a página.","error");return;}form.hidden=false;form.scrollIntoView({block:"nearest",behavior:"smooth"});form.querySelector("#rpCertFile")?.focus({preventScroll:true});return;}
 if(b.id==="rpCertDelete"){if(!confirm("Remover o A1 armazenado do portal? As próximas notas precisarão de outro certificado configurado."))return;await execute(async()=>{await api(base+"/excluir",{confirmar:true});await refresh();},"Certificado removido.");return;}
 if(b.id==="rpCertTest"){await execute(async()=>{const form=new FormData();const environment=dialog.querySelector("#rpCertEnvironment").value;const result=await api(environment==="producao"?"/fiscal/producao/operar/status":"/fiscal/testar/status",form);status("Conexão SEFAZ-SP: "+(result.codigo||"—")+" · "+(result.mensagem||result.motivo||"Resposta recebida."),"ok");},"");return;}
 });
 dialog.addEventListener("submit",async e=>{
  if(e.target.id!=="rpCertForm")return;e.preventDefault();
  const f=e.target,file=f.querySelector("[name=certificado]").files[0],password=f.querySelector("[name=senha]").value;
  if(!file||!password){status("Selecione um arquivo A1 e informe a senha.","error");return;}
  if(!/\.(p12|pfx)$/i.test(file.name)||file.size>900000){status("Selecione um arquivo .pfx ou .p12 de até 900 KB.","error");return;}
  await execute(async()=>{const data=new FormData();data.append("certificado",file);data.append("senha",password);await api(base,data);f.reset();await refresh();},"Certificado instalado e validado localmente. Teste a conexão com a SEFAZ.");
 });
}
function status(message,kind=""){const node=dialog.querySelector("#rpCertStatus");if(!node)return;node.textContent=message;node.dataset.kind=kind;node.hidden=!message;}
async function execute(fn,success){
 busy=true;dialog.querySelectorAll("button").forEach(x=>x.disabled=true);status("Processando…");
 try{await fn();if(success)status(success,"ok");}catch(e){status(e.message||"Não foi possível concluir a operação.","error");}
 finally{busy=false;dialog.querySelectorAll("button").forEach(x=>x.disabled=false);}
}
async function refresh(){record=await api(base);render();}
function render(){
 const enabled=tab==="server",local=record?.certificado,expiry=local?Date.parse(local.validoAte):0,valid=expiry>Date.now(),available=record?.armazenamentoDisponivel;
 const options=[["server","A1 · Servidor"],["client","A1 · Computador"],["a3","A3 · Token / cartão"],["windows","Gerenciador do Windows"]];
 let details="";
 if(enabled){
 details=local?'<div class="rp-cert-valid '+(valid?"":"expired")+'"><div class="rp-cert-lock">♧</div><div><h3>'+(valid?"Certificado instalado · válido até "+date(local.validoAte):"Certificado vencido · "+date(local.validoAte))+'</h3><dl><dt>Titular</dt><dd>'+escape(local.titular)+'</dd><dt>Emissor</dt><dd>'+escape(local.emissor)+'</dd><dt>Número de série</dt><dd>'+escape(local.serial)+'</dd><dt>Impressão digital SHA-256</dt><dd class="rp-cert-fingerprint">'+escape(local.digital)+'</dd><dt>Instalado em</dt><dd>'+date(local.atualizadoEm)+'</dd></dl><div class="rp-cert-actions"><button id="rpCertInstall">Atualizar certificado</button><button id="rpCertDelete" class="rp-cert-danger">Excluir certificado</button></div></div></div>':'<div class="rp-cert-empty"><div class="rp-cert-lock">♙</div><div><h3>Nenhum certificado A1 instalado neste painel</h3><p>'+(record?.origem==="variavel_ambiente"?"Existe um A1 configurado na hospedagem por variável de ambiente. Seus dados não são exibidos aqui.":"Instale um arquivo A1 da empresa para assinatura de NF-e pelo portal.")+'</p><button id="rpCertInstall">Adicionar certificado</button></div></div>';
 details+='<form id="rpCertForm" class="rp-cert-upload" hidden><h3>Instalar ou substituir certificado A1</h3><label>Arquivo do certificado (.pfx / .p12)<input id="rpCertFile" type="file" name="certificado" accept=".pfx,.p12" required></label><label>Senha do certificado<input type="password" name="senha" autocomplete="new-password" required></label><p>A senha e a chave privada serão criptografadas antes do armazenamento. Substituir não apaga o certificado anterior caso a validação falhe.</p><button type="submit">Validar e instalar certificado</button></form>';
 details+='<div class="rp-cert-connect"><h3>Conexão com a SEFAZ</h3><p>Certificado válido localmente não significa que a SEFAZ já confirmou a conexão.</p><label>Ambiente<select id="rpCertEnvironment"><option value="producao">Produção</option><option value="homologacao">Homologação</option></select></label><button id="rpCertTest" '+(!local&&record?.origem!=="variavel_ambiente"?"disabled":"")+'>Testar conexão</button></div>';
 if(!available)details='<div class="rp-cert-warning">A instalação protegida requer a variável <code>FISCAL_CERT_VAULT_KEY</code> configurada na hospedagem com 64 dígitos hexadecimais. Nenhum certificado será gravado sem essa chave.</div>'+details;
 }else details='<div class="rp-cert-not-supported"><h3>'+escape(options.find(x=>x[0]===tab)[1])+'</h3><p>Esta modalidade exige um programa local ou dispositivo criptográfico integrado ao navegador/computador. Não está habilitada no emissor web. Para assinar notas diretamente no servidor, selecione <strong>A1 · Servidor</strong>.</p><p>O PIN e a chave privada de um A3 nunca devem ser enviados como texto para este portal.</p></div>';
 dialog.querySelector("#rpCertBody").innerHTML='<div class="rp-cert-tabs">'+options.map(([key,name])=>'<button type="button" data-tab="'+key+'" '+(key===tab?'class="active"':'')+'>'+escape(name)+'</button>').join("")+'</div><div class="rp-cert-info"><strong>Indicações de uso</strong><p>Um A1 instalado de forma protegida permite assinar NF-e em qualquer dispositivo autorizado, sem reenviar o arquivo em cada emissão. Formatos aceitos: PFX e P12.</p></div>'+details+'<p class="rp-cert-notice"><strong>Segurança:</strong> somente administradores podem instalar ou remover o certificado. O painel não disponibiliza a exportação da chave privada. Guarde sua cópia original em local seguro. O certificado assina documentos fiscais; ele não substitui o certificado HTTPS do site.</p><p id="rpCertStatus" role="status" aria-live="polite" hidden></p><footer><button type="button" id="rpCertDone">Fechar</button></footer>';
 dialog.querySelector("#rpCertDone").onclick=()=>{if(!busy)dialog.close();};
}
window.RodrinoxCertificado={open:async(context)=>{
 api=context.api;ensure();if(!dialog)dialog=document.getElementById("rpCertificatePanel");
 if(!dialog.open)dialog.showModal();dialog.querySelector("#rpCertBody").textContent="Consultando certificado instalado…";
 try{await refresh();}catch(e){dialog.querySelector("#rpCertBody").innerHTML='<p class="rp-cert-warning">'+escape(e.message||"Consulta indisponível")+'</p>';}
}};
})();
