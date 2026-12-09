const $=id=>document.getElementById(id),token=location.hash.slice(1);
let chamado;
async function req(path,body,pdf=false){
 const multipart=body instanceof FormData;
 const response=await fetch("/colaborador/api/suporte-cliente"+path,{method:body?"POST":"GET",cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,"X-Portal":"1",...(!multipart&&body?{"Content-Type":"application/json"}:{})},body:body?(multipart?body:JSON.stringify(body)):undefined});
 if(!response.ok)throw Error((await response.json().catch(()=>({}))).erro||"Não foi possível concluir a operação.");
 return pdf?response.blob():response.json();
}
function agir(fn){return async e=>{e?.preventDefault();const b=e?.submitter||e?.currentTarget;if(b)b.disabled=true;try{await fn();}catch(error){$("aviso").textContent=error.message;}finally{if(b)b.disabled=false;}};}
async function carregar(){
 chamado=await req("/");$("aviso").textContent="";$("chamado").hidden=false;
 $("protocolo").textContent=chamado.protocolo;$("equipamento").textContent=[chamado.modelo,chamado.serie].filter(Boolean).join(" · ");$("situacao").textContent="Etapa atual · "+chamado.status;
 $("documentos").replaceChildren();
 for(const doc of chamado.documentos){
  const linha=document.createElement("div"),titulo=document.createElement("strong");
  linha.className="documento-cliente";titulo.textContent=[doc.nome,doc.numero].filter(Boolean).join(" · ");linha.append(titulo);
  for(const [label,sufixo] of [[["recebimento","final"].includes(doc.tipo)?"Visualizar laudo":"Visualizar PDF",""],["Baixar PDF","?baixar=1"]]){
   const a=document.createElement("a");a.className="link";a.href=doc.url+sufixo;a.textContent=label;a.target="_blank";a.rel="noopener noreferrer";linha.append(a);
  }
  $("documentos").append(linha);
  if(doc.tipo==="orcamento"&&doc.id===chamado.documentos.find(d=>d.tipo==="orcamento")?.id){for(const resultado of ["Aprovado","Recusado"]){const d=document.createElement("button");d.textContent=(resultado==="Aprovado"?"Aprovar ":"Recusar ")+doc.numero;d.onclick=agir(async()=>{if(!confirm(d.textContent+"?"))return;await req("/respostas",{tipo:"aprovacao",dados:{orcamento:doc.numero,resultado},versao:chamado.versao,chave:crypto.randomUUID()});await carregar();$("aviso").textContent="Decisão registrada.";});$("documentos").append(d);}}
 }
 $("avaliacao").hidden=chamado.status!=="Concluído"||chamado.avaliado;
}
$("resposta").onsubmit=agir(async()=>{await req("/respostas",{tipo:"resposta",texto:$("resposta").elements.texto.value});$("resposta").reset();await carregar();$("aviso").textContent="Mensagem registrada.";});
$("anexar").onsubmit=agir(async()=>{await req("/anexos",new FormData($("anexar")));$("anexar").reset();await carregar();$("aviso").textContent="Anexo recebido.";});
$("avaliacao").onsubmit=agir(async()=>{await req("/respostas",{tipo:"satisfacao",versao:chamado.versao,chave:crypto.randomUUID(),dados:Object.fromEntries(new FormData($("avaliacao")))});await carregar();$("aviso").textContent="Avaliação registrada.";});
agir(carregar)();

let chaveNovo=crypto.randomUUID();
$("novo").onsubmit=agir(async()=>{const r=await req("/chamados",{...Object.fromEntries(new FormData($("novo"))),chave:chaveNovo});chaveNovo=crypto.randomUUID();$("novo").reset();const a=document.createElement("a");a.href=r.url;a.target="_blank";a.rel="noopener";a.textContent="Abrir e guardar o acesso ao novo protocolo "+r.protocolo;$("novoResultado").replaceChildren(a);});
