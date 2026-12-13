const $=id=>document.getElementById(id),token=location.hash.slice(1);
let chamado;
async function req(path,body,pdf=false){
 const multipart=body instanceof FormData;
 const response=await fetch("/colaborador/api/suporte-cliente"+path,{method:body?"POST":"GET",cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,"X-Portal":"1",...(!multipart&&body?{"Content-Type":"application/json"}:{})},body:body?(multipart?body:JSON.stringify(body)):undefined});
 if(!response.ok)throw Error((await response.json().catch(()=>({}))).erro||"Não foi possível concluir a operação.");
 return pdf?response.blob():response.json();
}
function agir(fn){return async e=>{e?.preventDefault();const b=e?.submitter||e?.currentTarget;if(b)b.disabled=true;try{await fn();}catch(error){$("aviso").textContent=error.message;}finally{if(b)b.disabled=false;}};}
let imagensAtivas=[];
function criar(tag,conteudo,classe){
 const n=document.createElement(tag);if(conteudo!==undefined&&conteudo!==null)n.textContent=String(conteudo);if(classe)n.className=classe;return n;
}
async function pdfAcao(download=false){
 const tab=download?null:window.open("about:blank","_blank");
 try{
  const blob=await req("/laudo-unico",undefined,true),url=URL.createObjectURL(blob);
  if(download){
   const a=criar("a");a.href=url;a.download="Laudo-Consolidado-"+chamado.protocolo+".pdf";document.body.append(a);a.click();a.remove();
  }else if(tab){tab.opener=null;tab.location.replace(url);}
  else{
   const a=criar("a","Abrir laudo em PDF");a.href=url;a.target="_blank";a.rel="noopener noreferrer";$("aviso").replaceChildren(a);
  }
  setTimeout(()=>URL.revokeObjectURL(url),120000);
 }catch(e){tab?.close();throw e;}
}
async function carregar(){
 chamado=await req("/");$("aviso").textContent="";$("chamado").hidden=false;
 $("protocolo").textContent=chamado.protocolo;
 $("equipamento").textContent=[chamado.modelo,chamado.serie].filter(Boolean).join(" · ");
 $("situacao").textContent="Etapa atual · "+chamado.status;
 $("atualizado").textContent="Atualizado em "+new Date(chamado.atualizadoEm).toLocaleString("pt-BR");
 const documentos=$("documentos");documentos.replaceChildren();
 const unico=criar("section",null,"cliente-laudo-card");
 unico.append(criar("strong","Laudo técnico consolidado"),criar("p","Um único relatório com todas as informações atualizadas deste atendimento."));
 const actions=criar("div",null,"cliente-laudo-actions");
 for(const [label,download] of [["Visualizar laudo atualizado",false],["Baixar PDF atualizado",true]]){
  const b=criar("button",label);b.type="button";b.onclick=agir(()=>pdfAcao(download));actions.append(b);
 }
 unico.append(actions);documentos.append(unico);
 const area=$("relatorio");area.replaceChildren();
 for(const section of chamado.relatorio?.secoes||[]){
  const d=criar("details",null,"cliente-relatorio-secao");
  d.open=true;d.append(criar("summary",section.titulo));
  const dl=criar("dl");
  for(const [label,value] of section.linhas){dl.append(criar("dt",label),criar("dd",value));}
  d.append(dl);area.append(d);
 }
 imagensAtivas.forEach(u=>URL.revokeObjectURL(u));imagensAtivas=[];
 const galeria=$("galeria");galeria.replaceChildren();
 for(const id of chamado.relatorio?.fotos||[]){
  try{
   const blob=await req("/fotos/"+id,undefined,true),url=URL.createObjectURL(blob);
   imagensAtivas.push(url);
   const a=criar("a"),img=criar("img");a.href=url;a.target="_blank";a.rel="noopener noreferrer";img.src=url;img.alt="Evidência fotográfica do atendimento";img.loading="lazy";a.append(img);galeria.append(a);
  }catch{/* Fotos antigas ou indisponíveis não ocultam o laudo atualizado. */}
 }
 for(const video of chamado.relatorio?.videos||[]){
  const card=criar("button",null,"cliente-video-link");card.type="button";
  const symbol=criar("span","▶","cliente-video-icon");
  const description=criar("span",null);
  description.append(criar("strong","Assistir vídeo"),criar("small",video.titulo||"Evidência da avaliação"));
  card.append(symbol,description);
  card.onclick=agir(async()=>{
   const blob=await req("/videos/"+video.id,undefined,true),url=URL.createObjectURL(blob);
   const dialog=criar("dialog",null,"cliente-video-dialog");
   const heading=criar("div",null,"cliente-video-heading");
   heading.append(criar("strong",video.titulo||"Vídeo da avaliação"));
   const close=criar("button","Fechar");close.type="button";heading.append(close);
   const player=criar("video");player.controls=true;player.preload="metadata";
   player.playsInline=true;player.src=url;
   dialog.append(heading,player);document.body.append(dialog);
   const encerrar=()=>{player.pause();player.removeAttribute("src");player.load();URL.revokeObjectURL(url);dialog.remove();};
   close.onclick=()=>dialog.close();
   dialog.addEventListener("close",encerrar,{once:true});
   dialog.showModal();
  });
  galeria.append(card);
 }
 const doc=chamado.documentos?.find(x=>x.tipo==="orcamento");
 if(doc){
  const box=criar("section",null,"cliente-orcamento"),title=criar("strong","Decisão sobre orçamento · "+doc.numero);
  box.append(title);
  for(const resultado of ["Aprovado","Recusado"]){
   const b=criar("button",(resultado==="Aprovado"?"Aprovar":"Recusar")+" orçamento");
   b.onclick=agir(async()=>{if(!confirm(b.textContent+"?"))return;await req("/respostas",{tipo:"aprovacao",dados:{orcamento:doc.numero,resultado},versao:chamado.versao,chave:crypto.randomUUID()});await carregar();$("aviso").textContent="Decisão registrada.";});
   box.append(b);
  }documentos.append(box);
 }
 $("avaliacao").hidden=chamado.status!=="Concluído"||chamado.avaliado;
}
$("atualizar").onclick=agir(carregar);
$("resposta").onsubmit=agir(async()=>{await req("/respostas",{tipo:"resposta",texto:$("resposta").elements.texto.value});$("resposta").reset();await carregar();$("aviso").textContent="Mensagem registrada.";});
$("anexar").onsubmit=agir(async()=>{await req("/anexos",new FormData($("anexar")));$("anexar").reset();await carregar();$("aviso").textContent="Anexo recebido.";});
$("avaliacao").onsubmit=agir(async()=>{await req("/respostas",{tipo:"satisfacao",versao:chamado.versao,chave:crypto.randomUUID(),dados:Object.fromEntries(new FormData($("avaliacao")))});await carregar();$("aviso").textContent="Avaliação registrada.";});
agir(carregar)();

let chaveNovo=crypto.randomUUID();
$("novo").onsubmit=agir(async()=>{const r=await req("/chamados",{...Object.fromEntries(new FormData($("novo"))),chave:chaveNovo});chaveNovo=crypto.randomUUID();$("novo").reset();const a=document.createElement("a");a.href=r.url;a.target="_blank";a.rel="noopener";a.textContent="Abrir e guardar o acesso ao novo protocolo "+r.protocolo;$("novoResultado").replaceChildren(a);});
