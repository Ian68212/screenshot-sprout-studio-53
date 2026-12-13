const $ = id => document.getElementById(id);
const api = "/colaborador/api/erp-historico";
const fiscal = "/fiscal/producao";
async function request(path, body) {
  const options = {cache:"no-store"};
  if (body !== undefined) {
    options.method = "POST";
    options.headers = {"X-Portal":"1"};
    if (body instanceof FormData) options.body=body;
    else {options.headers["Content-Type"]="application/json";options.body=JSON.stringify(body);}
  }
  const r=await fetch(api+path, options), data=await r.json().catch(()=>({}));
  if(!r.ok) throw Error(data.erro || (r.status===401?"Entre novamente no portal.":r.status===403?"Acesso restrito à administração.":"O portal respondeu HTTP "+r.status+"."));
  return data;
}
function add(parent,tag,label) {
  const n=document.createElement(tag);
  if(label!=null)n.textContent=label;
  parent.append(n);return n;
}
function button(parent,label,callback,status){
  const b=add(parent,"button",label);b.type="button";b.onclick=()=>tentar(b,status,callback);return b;
}
async function tentar(b,status,callback) {
  b.disabled=true;
  try {await callback();}catch(e){$(status).textContent=e.message;}finally{b.disabled=false;}
}
let categorias=[], pagina=1, buscaAtual=0, editando, uuid;
const categoria=() => categorias.find(c=>c.id===$("localCat").value);
async function listar(p=1) {
  const c=categoria();if(!c)return;
  const n=++buscaAtual;
  const r=await request("/local/registros/"+c.id+"?pagina="+p+"&busca="+encodeURIComponent($("localTerm").value));
  if(n!==buscaAtual)return;
  pagina=p;$("localStatus").textContent=c.nome+" · Página "+p;
  const rows=$("localRows");rows.replaceChildren();
  if(!r.registros.length)rows.textContent="Nenhum registro encontrado.";
  else {
    const table=add(rows,"table"),head=table.createTHead().insertRow();add(head,"th","Registro");
    for(const col of c.colunas.slice(0,7))add(head,"th",col);
    const body=table.createTBody();
    for(const row of r.registros) {
      const tr=body.insertRow(),td=tr.insertCell();button(td,"Abrir",()=>abrirEditor(row),"localStatus");
      if(["contas_pagar","contas_receber"].includes(c.id) && ["aberto","parcial"].includes(row.dados[c.colunas.indexOf("Situação")]))
        button(td,"Baixar",()=>abrirBaixa(row),"localStatus");
      for(const value of row.dados.slice(0,7))add(tr,"td",value);
    }
  }
  const nav=$("localPages");nav.replaceChildren();
  if(p>1)button(nav,"Anterior",()=>listar(p-1),"localStatus");
  if(r.mais)button(nav,"Próxima",()=>listar(p+1),"localStatus");
}
function abrirEditor(row) {
  const c=categoria();if(!c)return;
  editando=row;uuid=crypto.randomUUID();
  $("localTitle").textContent=c.nome+(row?" · Editar registro":" · Novo registro");
  $("localErro").textContent="";$("localFields").replaceChildren();
  c.colunas.forEach((col,i)=>{
    const field=add(add($("localFields"),"label",col),"textarea");
    field.rows=1;field.value=row?.dados[i] || "";
    if(["contas_pagar","contas_receber"].includes(c.id) && ["Situação","Valor pago","Valor recebido","Data liquidação"].includes(col)){
      if(!row)field.value=col==="Situação"?"aberto":col==="Data liquidação"?"":"0,00";
      field.readOnly=true;
    }
  });
  $("localDialog").showModal();
}
let tituloBaixa,chaveBaixa;
function abrirBaixa(row){
  tituloBaixa=row;chaveBaixa=crypto.randomUUID();const c=categoria(),v=k=>row.dados[c.colunas.indexOf(k)];
  $("baixaForm").reset();$("baixaErro").textContent="";
  $("baixaTitulo").textContent=(v("Cliente")||v("Fornecedor"))+" · Valor do documento R$ "+v("Valor documento");
  $("baixaForm").elements.conta.value=v("Conta financeira")||"";$("baixaDialog").showModal();
}
$("baixaFechar").onclick=()=>$("baixaDialog").close();
$("baixaForm").onsubmit=e=>{
  e.preventDefault();tentar(e.submitter,"baixaErro",async()=>{
    const data=Object.fromEntries(new FormData(e.target));
    await request("/local/baixas/"+categoria().id,{...data,id:tituloBaixa.id,versao:tituloBaixa.versao,operacao:chaveBaixa});
    $("baixaDialog").close();await listar(pagina);$("localStatus").append(" · Baixa e lançamento em caixa registrados.");
  });
};
$("localNovo").onclick=()=>abrirEditor(null);
$("localFechar").onclick=()=>$("localDialog").close();
$("localSearch").onsubmit=e=>{e.preventDefault();listar().catch(err=>$("localStatus").textContent=err.message);};
$("localCat").onchange=()=>{$("localTerm").value="";listar().catch(e=>$("localStatus").textContent=e.message);};
$("localEditor").onsubmit=e=>{
  e.preventDefault();
  tentar(e.submitter,"localErro",async()=>{
    await request("/local/registros/"+categoria().id,{id:editando?.id,versao:editando?.versao,operacao:uuid,
      dados:Array.from($("localFields").querySelectorAll("textarea"),f=>f.value)});
    $("localDialog").close();await listar(pagina);$("localStatus").append(" · Registro salvo na Rodrinox.");
  });
};
$("localTestar").onclick=()=>tentar($("localTestar"),"localStatus",async()=>{
  $("localStatus").textContent="Conferindo registros, arquivos e escrita no MySQL…";
  const t=await request("/local/conferir",{}),box=$("localTeste");box.replaceChildren();
  $("localStatus").textContent=t.ok?"Conferência concluída.":"Há divergências na conferência.";
  const lista=add(box,"ul");
  for(const g of t.categorias)add(lista,"li",g.nome+" · "+g.vinculados+" de "+g.esperado+" registros vinculados · "+g.divergentes+" divergências nas cópias originais");
  add(box,"p",t.documentos+" arquivos conferidos · "+t.arquivosDivergentes+" divergentes. Escrita de teste "+(t.escritaRevertida?"revertida.":"pendente de verificação."));
  if(t.homologacao)add(box,"p","Último protocolo de homologação conferido no XML salvo · "+t.homologacao);
  const a=add(box,"a","Abrir teste de NF-e na SEFAZ-SP");a.href="#homologacao";
});
async function iniciarLocal(){
  categorias=(await request("/local")).categorias;
  $("localCat").replaceChildren(...categorias.map(c=>new Option(c.nome,c.id)));
  await listar();
}
const contextoOS=new URLSearchParams(location.search);
const osDoc=contextoOS.has("os") || contextoOS.has("documento") ? {os:contextoOS.get("os"),doc:contextoOS.get("documento")} : null;
async function oficinaFiscal(etapa,n) {
  if (!osDoc) return;
  if (![osDoc.os,osDoc.doc].every(v=>/^[1-9][0-9]{0,15}$/.test(v))) throw Error("Referência da oficina inválida.");
  const r=await fetch("/colaborador/api/oficina/ordens/"+osDoc.os+"/"+etapa,{
    method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Portal":"1"},
    body:JSON.stringify({chave:crypto.randomUUID(),doc:osDoc.doc,chaveFiscal:n.chave})});
  const d=await r.json();
  if(!r.ok)throw Error(d.erro||"Verifique a vinculação com a oficina.");
  return d;
}
if(osDoc && [osDoc.os,osDoc.doc].every(v=>/^[1-9][0-9]{0,15}$/.test(v))){
  const box=document.createElement("p"),a=document.createElement("a");
  a.href="/colaborador/oficina/index.html?modulo=emissao-notas&os="+osDoc.os;
  a.textContent="Voltar à OS RX-"+osDoc.os+" · Documento "+osDoc.doc;
  box.append(a);$("nfe-producao").querySelector("h2").after(box);
}
let selecionada,ocupado=false,selecionando=0,substituir;
const brl=valor=>Number(valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
function controles(){
  $("prodEnviar").disabled=ocupado||!selecionada||!!selecionada.protocolo;
  $("prodConsultar").disabled=ocupado||!selecionada||selecionada.estado==="rascunho";
  $("prodSaude").disabled=ocupado;$("prodPreparar").disabled=ocupado;
}
async function abrirNota(key){
  const id=++selecionando;
  selecionada=undefined;substituir=undefined;controles();
  const n=await request(fiscal+"/notas/"+key);if(id!==selecionando)return;selecionada=n;
  $("prodRevisao").hidden=false;
  $("prodDados").textContent="NF-e nº "+n.numero+" · Série "+n.serie+" · "+n.estado+"\n"+n.destinatario+" · "+n.documento+"\n"+n.natureza+" · "+brl(n.valor)+"\nChave "+n.chave;
  $("prodItens").replaceChildren(...n.itens.map(x=>{const li=document.createElement("li");li.textContent=x;return li;}));
  $("prodXml").href=api+fiscal+"/notas/"+key+"/xml";
  $("prodXml").textContent=n.protocolo?"Baixar XML com protocolo "+n.protocolo:"Baixar XML para conferência";
  if(["rascunho","rejeitada"].includes(n.estado))substituir=n.hash;
  controles();
}
async function listarNotas(){
  const r=await request(fiscal);
  $("prodSeries").textContent=r.series.length?r.series.map(s=>"Série "+s.serie+" · Maior número no histórico importado: "+s.historico+" · Maior número reservado no portal: "+s.local).join(" | "):"Nenhuma série de produção encontrada no histórico.";
  const box=$("prodNotas");box.replaceChildren();
  for(const n of r.notas)button(box,"Nº "+n.numero+" · Série "+n.serie+" · "+n.estado,()=>abrirNota(n.chave),"prodStatus");
}
$("prodModelo").onsubmit=e=>{
  e.preventDefault();tentar(e.submitter,"prodStatus",async()=>{
    const payload=Object.fromEntries(new FormData(e.target));
    for(const k of ["serieOrigem","numeroOrigem","serie","numero"])payload[k]=Number(payload[k]);
    const r=await request(fiscal+"/modelo",payload);
    $("prodFile").value="";$("prodConteudo").value=r.xml;$("prodEdicao").open=true;
    $("prodStatus").textContent="Confira destinatário, itens, tributos, frete e pagamento antes de salvar o rascunho.";
  });
};
$("prodFile").onchange=async()=>{
  const f=$("prodFile").files[0];$("prodConteudo").value="";
  if(f && f.size<=900000)$("prodConteudo").value=await f.text();
};
$("prodPreparar").onclick=()=>tentar($("prodPreparar"),"prodStatus",async()=>{
  const source=$("prodConteudo").value;const file=source ? new Blob([source],{type:"application/xml"}) : $("prodFile").files[0];if(!file)throw Error("Prepare a venda no portal ou selecione o XML da operação.");
  const body=new FormData();body.append("nota",file);
  if(substituir && confirm("Permitir atualizar o rascunho selecionado se o arquivo usar a mesma série e número?"))body.append("substituir",substituir);
  const n=await request(fiscal+"/rascunhos",body);
  await listarNotas();await abrirNota(n.chave);$("prodStatus").textContent="Rascunho salvo. Confira o destinatário, os itens e o valor.";
});
async function operar(op){
  if(ocupado)return;
  const n=selecionada,file=$("prodA1").files[0],senha=$("prodSenha");
  if(!file||!senha.value)throw Error("Selecione o certificado A1 e digite a senha no portal.");
  if(op!=="status"&&!n)throw Error("Abra uma nota.");
  if(osDoc && op!=="status")await oficinaFiscal("revisar-fiscal",n);
  if(op==="autorizar"&&!confirm("Autorizar uma NF-e real na SEFAZ-SP?\nNº "+n.numero+" · Série "+n.serie+"\n"+n.destinatario+" · "+n.documento+"\n"+brl(n.valor)))return;
  const body=new FormData();body.append("certificado",file);body.append("senha",senha.value);
  if(n&&op!=="status"){body.append("chave",n.chave);body.append("hash",n.hash);}
  if(op==="autorizar")body.append("confirmar","1");
  ocupado=true;controles();$("prodRetorno").textContent="Consultando a SEFAZ-SP em produção…";
  try{
    const r=await request(fiscal+"/operar/"+op,body);
    $("prodRetorno").textContent="Produção · "+r.codigo+" · "+r.mensagem+(r.protocolo?" · Protocolo "+r.protocolo:"");
    if(osDoc && op!=="status"){
      try {const d=await oficinaFiscal("conciliar",n); $("prodRetorno").textContent+=" · OS RX-"+osDoc.os+" · "+d.estado;}
      catch(e){$("prodRetorno").textContent+=" · Conciliação pendente na OS: "+e.message;}
    }
  }finally{
    senha.value="";
    if(n&&op!=="status"){await listarNotas().then(()=>abrirNota(n.chave)).catch(()=>{});}
    ocupado=false;controles();
  }
}
for(const [id,op] of [["prodSaude","status"],["prodConsultar","consultar"],["prodEnviar","autorizar"]]){
  $(id).onclick=()=>operar(op).catch(e=>$("prodRetorno").textContent=e.message);
}
iniciarLocal().catch(e=>$("localStatus").textContent=e.message);
listarNotas().catch(e=>$("prodStatus").textContent=e.message);
