/* Cadastro de marca e contatos usados na DANFE, sem modificar XML fiscal. */
(function(){
"use strict";
const endpoint="/fiscal/central/informacoes-empresa";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let api,dialog,versao=0,logo=null,logoAction="manter",busy=false;
const input=(id,label,value,max=160)=>'<label class="fde-field"><span>'+esc(label)+'</span><input name="'+id+'" maxlength="'+max+'" value="'+esc(value||"")+'"></label>';
function report(s,error=false){const p=dialog.querySelector("#fdeStatus");if(p){p.textContent=s;p.classList.toggle("fde-error",error);}}
function preview(){
 const form=dialog.querySelector("#fdeForm");if(!form)return;
 const values=new FormData(form),name=String(values.get("nomeExibicao")||"RODRINOXPRO");
 const image=logo?'<img src="data:'+esc(logo.mime)+';base64,'+logo.base64+'" alt="Logo configurada">':'<b>LOGO</b>';
 dialog.querySelector("#fdeImage").innerHTML=image;
 dialog.querySelector("#fdePreview").innerHTML='<div class="fde-preview-company">'+image+'<div><strong>'+esc(name)+'</strong><span>Identificação fiscal e endereço obtidos do XML da nota autorizada.</span><span>'+esc(["telefone","email","site"].map(k=>String(values.get(k)||"").trim()).filter(Boolean).join(" · "))+'</span></div></div><div class="fde-preview-danfe"><b>DANFE</b><span>Documento Auxiliar da Nota Fiscal Eletrônica</span></div><div class="fde-preview-key"><div></div><span>Código de barras, chave de acesso e protocolo da nota</span></div>';
}
async function save(e){
 e.preventDefault();if(busy)return;
 const form=e.currentTarget,fd=new FormData(form),dados=Object.fromEntries(["nomeExibicao","telefone","email","site","rodape"].map(k=>[k,String(fd.get(k)||"").trim()]));
 busy=true;form.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=true);report("Salvando informações...");
 try{const next=await api(endpoint,{versao,dados,logoAction,...(logoAction==="trocar"?{logoBase64:logo.base64}:{})});render(next);report("Dados salvos. As próximas DANFEs geradas usarão esta configuração.");}
 catch(err){report(err.message||"Falha ao salvar.",true);}
 finally{busy=false;dialog.querySelectorAll("#fdeForm button,#fdeForm input,#fdeForm textarea").forEach(el=>el.disabled=false);}
}
function render(data){
 versao=data.versao;logo=data.logo||null;logoAction="manter";
 dialog.querySelector("#fdeBody").innerHTML=[
 '<div class="fde-banner"><h3>Informações da empresa</h3><p>Logo, contatos e apresentação do documento auxiliar de notas fiscais</p></div>',
 '<p class="fde-notice"><strong>Dados fiscais protegidos:</strong> razão social, CNPJ, IE, endereço fiscal e tributos vêm exclusivamente do XML autorizado. Este cadastro não modifica notas já emitidas.</p>',
 '<div id="fdeFiscal" class="fde-legal"><strong>Dados fiscais oficiais</strong><p>Os campos legais são obtidos da nota fiscal autorizada e não podem ser alterados aqui.</p></div>',
 '<form id="fdeForm"><div class="fde-columns"><section class="fde-upload"><h4>Identidade visual</h4><div class="fde-image" id="fdeImage"></div><label>Enviar logo ou foto (PNG, JPEG ou WebP, até 5 MB)<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" name="logo"></label><button type="button" id="fdeRemove">Remover logo</button><p>Use a imagem corporativa que deseja imprimir no cabeçalho.</p></section>',
 '<section class="fde-details"><h4>Dados de apresentação</h4><div class="fde-fields">',
 input("nomeExibicao","Nome de apresentação",data.nomeExibicao,90),
 input("telefone","Telefone comercial",data.telefone,65),
 input("email","E-mail institucional",data.email,160),
 input("site","Site",data.site,160),
 '</div><label class="fde-field">Rodapé institucional<textarea name="rodape" maxlength="300" rows="3">'+esc(data.rodape||"")+'</textarea></label></section></div>',
 '<div class="fde-heading"><h4>Prévia do cabeçalho</h4><button type="button" id="fdeRefresh">Atualizar prévia</button></div><div class="fde-preview" id="fdePreview"></div><p class="fde-hint">A prévia acima representa apenas a identidade visual. A DANFE real usa os produtos, valores, protocolo e demais campos do XML da nota.</p><p id="fdeStatus" role="status" aria-live="polite"></p>',
 '<footer><button type="button" id="fdeClose">Fechar</button><button class="fde-primary" type="submit">Salvar informações</button></footer></form>'
 ].join("");
 const form=dialog.querySelector("#fdeForm");preview();
 dialog.querySelector("#fdeRefresh").onclick=preview;
 dialog.querySelector("#fdeClose").onclick=()=>{if(!busy)dialog.close();};
 dialog.querySelector("#fdeRemove").onclick=()=>{logo=null;logoAction="excluir";form.querySelector('[name="logo"]').value="";preview();report("A logo será removida ao salvar.");};
 form.querySelector('[name="logo"]').addEventListener("change",async e=>{
  const file=e.target.files[0];if(!file)return;
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)||!file.size||file.size>5*1024*1024){e.target.value="";report("Use PNG, JPEG ou WebP de até 5 MB.",true);return;}
  try{const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Falha ao ler a imagem."));reader.readAsDataURL(file);});
   const base64=String(url).split(",")[1];if(!base64)throw Error("Arquivo inválido.");
   logo={mime:file.type,base64};logoAction="trocar";preview();report("Imagem selecionada. Ao salvar, ela será otimizada automaticamente para a DANFE.");
  }catch(err){report(err.message,true);}
 });
 form.addEventListener("submit",save);
}
function ensure(){
 if(dialog)return;
 dialog=document.createElement("dialog");dialog.className="fde-dialog";dialog.id="fdeDialog";
 dialog.innerHTML='<header><h2>Informações da empresa · DANFE</h2><button type="button" id="fdeExit" aria-label="Fechar">×</button></header><div id="fdeBody"></div>';
 document.body.append(dialog);
 dialog.querySelector("#fdeExit").onclick=()=>{if(!busy)dialog.close();};
 dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
}
window.RodrinoxDanfeEmpresa={open:async(context)=>{
 api=context.api;ensure();dialog.showModal();dialog.querySelector("#fdeBody").innerHTML='<p class="fde-loading">Consultando informações da empresa…</p>';
 try{render(await api(endpoint));const f=dialog.querySelector("#fdeFiscal");try{const status=await api("/fiscal/producao/envio/contexto");const e=status?.emitente||{};if(f&&e.cnpj){f.innerHTML="<strong>Dados fiscais oficiais (somente leitura)</strong><p>"+esc(e.nome||"Emitente")+" · CNPJ "+esc(e.cnpj)+" · IE "+esc(e.ie||"—")+"</p><small>"+esc(e.endereco||"Endereço fiscal obtido do XML")+"</small>";}}catch{/* O cadastro visual continua disponível sem a consulta fiscal. */}}catch(err){dialog.querySelector("#fdeBody").innerHTML='<p class="fde-error">'+esc(err.message||"Consulta indisponível.")+'</p>';}
}};
})();