const el=id=>document.getElementById(id);
const root="/colaborador/api/erp-historico";
const add=(parent,tag,value)=>{const node=document.createElement(tag);if(value!=null)node.textContent=value;parent.append(node);return node;};
let state,recordPage=1,orderPage=1;
async function api(path,body) {
  const response=await fetch(root+path,body===undefined?{cache:"no-store"}:{method:"POST",headers:{"X-Portal":"1","Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=Error(data.erro||(response.status===401?"Entre novamente no portal.":"A consulta falhou ("+response.status+")."));error.status=response.status;error.delay=Number(response.headers.get("Retry-After"))||2;throw error;}
  return data;
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function action(id,target,fn) {
  const control=el(id);
  control.addEventListener(control.tagName==="FORM"?"submit":"click",async event=>{
    event.preventDefault();const b=control.tagName==="FORM"?control.querySelector("button"):control;if(b.disabled)return;b.disabled=true;
    try{await fn();}catch(error){el(target).textContent=error.message;}finally{b.disabled=false;}
  });
}
function report(p){el("progress").textContent=p.completas+" fichas completas de "+p.listadas+" ordens listadas · "+p.anexos+" arquivos locais vinculados · "+p.semArquivo+" registros de foto aguardando localização do arquivo.";el("missingOrders").textContent=p.pendencias?.length?"Arquivos a localizar por ordem · "+p.pendencias.map(r=>"OS "+r.numero+" ("+r.quantidade+")").join(", "):"";}
function categories(){
  const summary=state.lotes.find(b=>b.hash===el("batch").value)?.resumo||{};
  el("section").replaceChildren(...Object.keys(summary).map(key=>new Option(state.modulos[key],key)));
}
async function refresh() {
  state=await api("/");const last=el("batch").value;
  el("file").replaceChildren(...state.arquivos.map(n=>new Option(n,n)));el("import").querySelector("button").disabled=!state.arquivos.length;
  el("batch").replaceChildren(...state.lotes.map(b=>new Option(new Date(b.criado_em).toLocaleString("pt-BR"),b.hash)));
  if(state.lotes.some(b=>b.hash===last))el("batch").value=last;
  categories();report(state.ordens);el("certificate").textContent=state.certificado?"A1 configurado no servidor.":"O A1 pode ser selecionado abaixo para o teste.";
  if(!state.arquivos.length)el("notice").textContent="Nenhum backup identificado na pasta privada do servidor.";
}
function pager(id,page,more,go){
  const nav=el(id);nav.replaceChildren();
  for(const [label,n,enabled] of [["Anterior",page-1,page>1],["Próxima",page+1,more]]){
    const b=add(nav,"button",label);b.disabled=!enabled;b.onclick=()=>go(n).catch(e=>{el("notice").textContent=e.message;});
  }
}
async function records(page=1) {
  const batch=el("batch").value,key=el("section").value;
  if(!key)return;
  const module=state.lotes.find(b=>b.hash===batch).resumo[key];
  const result=await api("/lotes/"+batch+"/"+key+"?pagina="+page+"&busca="+encodeURIComponent(el("term").value));
  recordPage=page;el("totals").textContent=module.quantidade+" registros na categoria · Página "+page;
  const container=el("records");container.replaceChildren();
  if(!result.linhas.length)container.textContent="Nenhum registro encontrado.";
  else {
    const table=add(container,"table");const tr=add(add(table,"thead"),"tr");
    for(const label of module.colunas||["Documento","Tamanho"])add(tr,"th",label);
    const body=add(table,"tbody");for(const row of result.linhas){const line=add(body,"tr");if(module.documentos){const a=add(add(line,"td"),"a",row.nome);a.href=root+"/documentos/"+row.id;add(line,"td",row.tamanho+" bytes");}else for(const cell of row)add(line,"td",cell);}
  }
  pager("pages",page,result.mais,records);
}
async function orders(page=1) {
  const res=await api("/ordens?pagina="+page+"&numero="+encodeURIComponent(el("number").value));orderPage=page;
  const list=el("orderResults");list.replaceChildren();el("detail").replaceChildren();
  for(const item of res.ordens){
    const b=add(list,"button","OS "+item.numero);b.onclick=async()=>{
      const detail=el("detail");try{const data=await api("/ordens/"+item.id);detail.replaceChildren();add(detail,"h3","OS "+item.numero+" · "+(item.cliente||""));const files=add(detail,"ul");for(const file of data.anexos){const a=add(add(files,"li"),"a",file.nome);a.href="/colaborador/api/bling/ordens-servico/"+item.id+"/anexos/"+file.id;}add(detail,"pre",JSON.stringify(data.ficha,null,2));}catch(err){detail.textContent=err.message;}
    };
  }if(!res.ordens.length)list.textContent="Nenhuma ordem encontrada no histórico local.";
  pager("orderPages",page,res.mais,orders);
}
action("import","notice",async()=>{el("notice").textContent="Importando e conferindo o backup…";const r=await api("/importar",{nome:el("file").value});await refresh();el("batch").value=r.hash;categories();await records();el("notice").textContent=r.repetido?"Este backup já foi importado.":"Backup importado e conferido.";});
action("orders","progress",async()=>{
  let errors=0;el("progress").textContent="Consultando as ordens e recuperando arquivos…";
  for(;;){
    let p;try{p=await api("/ordens/importar",{});errors=0;}catch(e){if(![409,429].includes(e.status)||++errors>5)throw e;await pause(Math.min(60,e.delay)*1000);continue;}
    report(p);if(p.enumerada&&p.completas===p.listadas)break;await pause(1800);
  }await orders();
});
let draftId;
function showDraft(id,valor){
  draftId=Number(id)||undefined;
  el("draftInfo").replaceChildren();
  if(!draftId)return;
  el("draftInfo").append("Homologação · Série 888 · Nº "+draftId+(valor?" · "+Number(valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"")+" · ");
  const link=add(el("draftInfo"),"a","Baixar XML para conferência");link.href=root+"/fiscal/rascunhos/"+draftId+"/xml";
}
async function drafts(){
  const rows=await api("/fiscal/rascunhos");
  el("draftSelect").replaceChildren(...rows.map(row=>new Option("Nº "+row.id+" · série 888",String(row.id))));
  showDraft(el("draftSelect").value);
}
el("draftSelect").onchange=()=>showDraft(el("draftSelect").value);
action("draft","draftInfo",async()=>{
  const d=await api("/fiscal/rascunho",{});draftId=d.id;el("invoiceFile").value="";
  await drafts();el("draftSelect").value=String(d.id);showDraft(d.id,d.valor);
});
async function fiscal(op){
  const cert=el("a1").files[0],note=el("invoiceFile").files[0],body=new FormData();
  if(!state)throw Error("Atualize a página e confira se a sessão do portal está ativa.");
  if(!cert && !state.certificado)throw Error("Selecione o arquivo do certificado A1 da empresa.");
  if(cert && !el("a1pass").value){el("a1pass").focus();throw Error("Digite a senha do A1 para esta tentativa.");}
  if(cert){body.append("certificado",cert);body.append("senha",el("a1pass").value);}
  if(op==="autorizar"){
    if(note)body.append("nota",note);else if(draftId)body.append("rascunho",String(draftId));else throw Error("Gere a NF-e de teste ou selecione um XML de homologação.");
  }
  el("fiscal").textContent="Consultando a SEFAZ-SP em homologação…";
  const other=el(op==="status"?"authorize":"test");
  other.disabled=true;
  let r;
  try{
    const response=await fetch(root+"/fiscal/testar/"+op,{method:"POST",headers:{"X-Portal":"1"},body});
    r=await response.json().catch(()=>({}));
    if(response.status===401)throw Error("A sessão do portal expirou. Entre novamente para continuar.");
    if(!response.ok)throw Error((r.erro||"A hospedagem respondeu HTTP "+response.status+".")+(r.referencia?" Referência "+r.referencia+".":""));
  } finally {el("a1pass").value="";other.disabled=false;}
  el("fiscal").textContent="Homologação · "+r.codigo+" · "+r.mensagem+(r.protocolo?" · Protocolo "+r.protocolo:"");
  if(op==="status" && r.codigo==="107"){
    el("fiscal").textContent+=cert?" Digite novamente a senha do A1 e clique em Autorizar NF-e de teste.":" Clique em Autorizar NF-e de teste para continuar.";
  }
  if(op==="autorizar")await protocols().catch(()=>{el("fiscal").append(" Atualize a página para consultar o histórico.");});
}
async function protocols(){
  const rows=await api("/fiscal/testes");const p=el("protocols");p.replaceChildren();
  for(const row of rows){const line=add(p,"p",row.chave+" · "+(row.motivo||"Aguardando confirmação")+" ");if(row.protocolo){const a=add(line,"a","Baixar XML com protocolo");a.href=root+"/fiscal/testes/"+row.chave+"/xml";}}
}
action("test","fiscal",()=>fiscal("status"));action("authorize","fiscal",()=>fiscal("autorizar"));
action("browse","totals",()=>records());action("orderSearch","detail",()=>orders());
el("batch").onchange=()=>{categories();records().catch(e=>el("totals").textContent=e.message);};
el("section").onchange=()=>records().catch(e=>el("totals").textContent=e.message);
refresh().then(()=>Promise.all([records(),protocols(),drafts()])).catch(e=>el("notice").textContent=e.message);

const giss=el("gissConexao");
let loteGiss=null;
function mostrarLote(lote){
  loteGiss=lote;
  const out=el("gissLote");out.replaceChildren();
  if(!lote)return;
  giss.elements.im.value=lote.im;
  giss.elements.im.readOnly=lote.estado!=="Recusado";
  giss.querySelector('[value="enviar"]').textContent=lote.estado==="Recusado"?"Enviar novo RPS de teste":"Enviar RPS de teste";
  out.append(["RPS "+lote.numero+" · série HML",lote.estado,lote.protocolo && "Protocolo "+lote.protocolo,
    lote.nota && "NFS-e "+lote.nota,lote.verificacao && "Verificação "+lote.verificacao,lote.mensagem].filter(Boolean).join(" · "));
  if(lote.estado==="Autorizado"){
    out.append(" ");const a=add(out,"a","Baixar XML da NFS-e de homologação");a.href=root+"/fiscal/nfse-teste/xml";
  }
}
const carregarLote=async()=>mostrarLote(await api("/fiscal/nfse-teste"));
carregarLote().catch(e=>{el("gissStatus").textContent=e.message;});
giss.addEventListener("submit",async e=>{
  e.preventDefault();
  const op=e.submitter?.value || "conexao", msg=el("gissStatus"), arquivo=giss.elements.certificado.files[0];
  const controles=Array.from(giss.querySelectorAll("button"));
  if(controles.some(b=>b.disabled))return;
  if(!arquivo && !state?.certificado){msg.textContent="Selecione o arquivo A1 da empresa.";return;}
  const senha=giss.elements.senha;
  if(arquivo && !senha.value){senha.focus();msg.textContent="Digite a senha do A1 para esta operação.";return;}
  if(op==="enviar" && (!loteGiss || loteGiss.estado==="Recusado") && !/^\d{1,15}$/.test(giss.elements.im.value)){giss.elements.im.focus();msg.textContent="Informe a inscrição municipal da empresa.";return;}
  const body=new FormData();if(arquivo){body.append("certificado",arquivo);body.append("senha",senha.value);}
  if(giss.elements.im.value)body.append("im",giss.elements.im.value);
  if(op==="enviar" && loteGiss?.estado==="Recusado")body.append("anterior",loteGiss.numero);
  senha.value="";controles.forEach(b=>{b.disabled=true;});
  async function executar(operacao){
    const r=await fetch(root+"/fiscal/testar/nfse-"+operacao,{method:"POST",headers:{"X-Portal":"1"},body});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(d.erro || (r.status===401?"Entre novamente no portal.":"O GissOnline não confirmou a operação (HTTP "+r.status+")."));
    return d;
  }
  try {
    msg.textContent="Aguardando o GissOnline em homologação…";
    const d=await executar(op);
    if(op==="conexao"){msg.textContent=d.ambiente+" · Conexão confirmada. Serviços disponíveis: "+d.operacoes.join(", ")+".";return;}
    mostrarLote(d);
    if(op==="enviar" && d.estado==="Recebido"){msg.textContent="Lote recebido. Consultando o protocolo…";mostrarLote(await executar("consultar"));}
    msg.textContent="";
  } catch(err){msg.textContent=err.message;await carregarLote().catch(()=>{});}
  finally{body.delete("senha");body.delete("certificado");controles.forEach(b=>{b.disabled=false;});}
});
