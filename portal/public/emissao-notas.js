"use strict";
const $=id=>document.getElementById(id), root="/colaborador/api/erp-historico", esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>v==null||v===""||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const day=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v||""))?String(v).slice(0,10):"";
const br=v=>day(v)?day(v).split("-").reverse().join("/"):"—";
const normalize=v=>String(v??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const entry=new URLSearchParams(location.search),contextOS=entry.get("os"),contextDoc=entry.get("documento"),contextLote=entry.get("nfseLote");
let initialContext=!!(contextOS&&contextDoc&&[contextOS,contextDoc].every(v=>/^[1-9]\d{0,15}$/.test(v)));
let initialNfseLote=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(contextLote||"");
let fiscalAccess={acesso:false,emitir:false,administrar:false};
let tab="nfe",env="producao",kind="",pg=1,pageSize=20,selected=new Set(),data={pre:[],prod:[],archive:[],test:[],drafts:[],os:[],nfse:null,avulsas:[],series:[],arcos:null},cursor=null,loaded=false,locked=false,nfsePollTimer=null,nfsePollAttempts=0;
let fiscalBase=(initialContext||initialNfseLote||entry.get("base")==="historico")?"historico":"operacional";
const types=["Venda","Remessa","Retorno","Devolução","Complementar","Entrada"];
async function api(path,body){
 let opts={credentials:"same-origin",cache:"no-store"};
 if(body!==undefined){opts.method="POST";opts.headers={"X-Portal":"1"};if(body instanceof FormData)opts.body=body;else {opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(body);}}
 const response=await fetch(root+path,opts);const d=await response.json().catch(()=>({}));
 if(!response.ok){const e=Error(d.erro||(response.status===403?"Ação fiscal não autorizada para seu perfil.":"Falha na consulta ("+response.status+")."));e.status=response.status;e.codigo=d.codigo;e.pendencias=Array.isArray(d.pendencias)?d.pendencias:[];e.details=d;throw e;}
 return d;
}
function operation(v){const x=normalize(v);if(/devolu/.test(x))return "Devolução";if(/retorno/.test(x))return "Retorno";if(/remessa/.test(x))return "Remessa";if(/complement/.test(x))return "Complementar";if(/venda/.test(x))return "Venda";return "";}
function label(s){return ({rascunho:"Rascunho",autorizada:"Autorizada",pendente:"Pendente",em_consulta:"Em consulta",rejeitada:"Rejeitada",cancelada:"Cancelada",preparacao:"Pré-cadastro",arquivo:"Autorizada no XML",recebido:"Recebido",registrada:"Registrada"})[s]||s||"Sem situação";}
function stateOf(x){const s=normalize(x);return /autorizad/.test(s)?"autorizada":/cancelad/.test(s)?"cancelada":/recusad|rejeitad/.test(s)?"rejeitada":/rascunho/.test(s)?"rascunho":"pendente";}
function allFiscalRows(){
 const pre=data.pre.filter(x=>x.ambiente===env&&(tab==="nfse"?x.tipo==="Serviço":x.tipo!=="Serviço")).map(x=>({id:"pre:"+x.id,source:"pre",type:x.tipo,numero:x.dados.numero,serie:x.dados.serie,date:x.dados.emissao||x.criado_em,name:x.dados.cliente,doc:x.dados.documento,nature:x.dados.natureza,state:"preparacao",raw:x}));
 if(tab==="nfse"){
  const avulsas=data.avulsas.filter(x=>x.ambiente===(env==="homologacao"?"2":"1")).map(x=>({id:"avulsa:"+x.id,source:"avulsa",type:"Serviço",numero:x.nota||x.numero,serie:x.serie,date:x.dia||x.criado_em,name:x.documento,nature:x.descricao,state:stateOf(x.estado),amount:x.valor,protocol:x.protocolo,raw:x,xml:root+"/fiscal/central/nfse-avulsa/"+x.id+"/xml"}));
  if(env==="homologacao"){const x=data.nfse;return [...pre,...avulsas,...(x?[{id:"giss:test",source:"giss",type:"Serviço",numero:x.numero||x.rps||"",date:x.dia||"",name:"Teste GissOnline",nature:"RPS de homologação",state:stateOf(x.estado),raw:x,xml:x.estado==="Autorizado"?root+"/fiscal/nfse-teste/xml":null}]:[])];}
  return [...pre,...avulsas,...data.os.filter(x=>x.tipo==="NFS-e").map(osRow)];
 }
 if(env==="homologacao"){
  const issued=new Set(data.test.map(x=>x.chave.slice(22,34)));
  return [...pre,...data.drafts.filter(x=>!issued.has("888"+String(x.id).padStart(9,"0"))).map(x=>({id:"draft:"+x.id,source:"draft",type:"Venda",numero:x.id,serie:888,name:"NF-e de teste",nature:"Modelo de homologação",state:"rascunho",raw:x,xml:root+"/fiscal/rascunhos/"+x.id+"/xml"})),...data.test.map(x=>({id:"test:"+x.chave,source:"test",numero:Number(x.chave.slice(25,34)),serie:Number(x.chave.slice(22,25)),date:x.criado_em,name:"NF-e de homologação",nature:"Teste SEFAZ-SP",state:x.protocoloCancelamento?"cancelada":x.protocolo?"autorizada":"pendente",protocol:x.protocolo,key:x.chave,raw:x,xml:x.protocolo?root+"/fiscal/testes/"+x.chave+"/xml":null}))];
 }
 const prod=data.prod.map(x=>({id:"prod:"+x.chave,source:"prod",type:operation(x.natureza),numero:x.numero,serie:x.serie,date:x.data||x.criado_em,name:x.destinatario,doc:x.documento,nature:x.natureza||"NF-e",state:x.estado,amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x,xml:root+"/fiscal/producao/notas/"+x.chave+"/xml"}));
 const keys=new Set(prod.map(x=>x.key));
 const archive=data.archive.filter(x=>!keys.has(x.chave)).map(x=>({id:"archive:"+x.chave,source:"archive",type:operation(x.natureza),numero:x.numero,serie:x.serie,date:x.data,name:x.destinatario,doc:x.documento,nature:x.natureza,state:"arquivo",amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x,xml:root+"/fiscal/central/arquivo/"+x.arquivo+"/xml"}));
 for(const x of archive)keys.add(x.key);
 return [...pre,...prod,...data.os.filter(x=>x.tipo!=="NFS-e"&&!keys.has(x.chave)).map(osRow),...archive];
}
// A base operacional é uma projeção somente de leitura. O histórico permanece intacto.
function operationalFiscalRows(all,arcos,mode,tabName){
 if(mode==="historico")return all;
 if(!arcos||!Array.isArray(arcos.rows)||!Number.isFinite(Date.parse(arcos.corte)))return [];
 const corte=Date.parse(arcos.corte);
 const recentes=all.filter(x=>{const value=x.raw?.criado_em??x.raw?.criado;const stamp=Date.parse(value);return Number.isFinite(stamp)&&stamp>=corte;});
 const result=[],seen=new Set();
 const add=x=>{const k=x.key&&tabName==="nfe"&&/^\d{44}$/.test(String(x.key))?"chave:"+x.key:x.id;if(!seen.has(k)){seen.add(k);result.push(x);}};
 if(mode==="operacional"){
   const canonical=new Map(all.filter(x=>["prod","archive"].includes(x.source)&&x.key&&["autorizada","cancelada","arquivo"].includes(x.state)).map(x=>[String(x.key),x]));
   for(const d of arcos.rows.filter(x=>tabName==="nfse"?x.tipo==="NFS-e":x.tipo!=="NFS-e")){
     const original=tabName==="nfe"&&d.chave?canonical.get(String(d.chave)):null;
     if(original){add(original);continue;}
     const row=osRow(d);if(d.estado==="Registrado")row.state="registrada";add(row);
   }
 }
 for(const row of recentes)add(row);
 return result;
}
function rows(){
 const all=allFiscalRows();
 return env==="homologacao"?all:operationalFiscalRows(all,data.arcos,fiscalBase,tab);
}
const externalPath=x=>"/colaborador/api/oficina/ordens/"+encodeURIComponent(x.os)+"/notas/"+encodeURIComponent(x.id)+"/externa/";
function osRow(x){
 const oficial=x.tipo==="NFS-e"&&x.temGiss&&x.protocolo&&["Autorizado","Cancelado"].includes(x.estado)?
   root+"/fiscal/central/nfse-oficial/"+x.id:"";
 const state=stateOf(x.estado),numero=x.tipo==="NFS-e"&&!x.protocolo&&x.rps?"RPS "+x.rps:x.numero;return {id:"os:"+x.id,source:"os",type:x.tipo==="NF-e"?"Venda":x.tipo==="NFS-e"?"Serviço":x.tipo,numero,serie:x.tipo==="NFS-e"&&!x.protocolo?(x.serieRps||null):null,date:x.data||x.criado,name:x.pessoa||"OS RX-"+x.os,nature:x.tipo+" · OS RX-"+x.os+(x.solicitacao?.servicos?.length?" · "+x.solicitacao.servicos.join(" / "):""),state,amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x,external:x.externa===true,oficial,xml:oficial?oficial+"/xml":x.externa===true?externalPath(x)+"xml":null,gissMessage:x.giss?.mensagem||""};}
function nfseOs(row){
 return row?.source==="os"&&row.raw?.tipo==="NFS-e"&&!row.external&&env==="producao";
}
function nfseLinks(row){
 if(!row.oficial)return "";
 const url=esc(row.oficial);
 return '<a href="'+url+'/pdf" target="_blank" rel="noopener">Abrir PDF</a>'+
  '<a href="'+url+'/pdf?baixar=1">Baixar PDF</a><a href="'+url+'/xml">'+(row.state==="cancelada"?"XML original":"Baixar XML")+'</a>'+
  (row.raw.giss?.cancelamento?.estado==="confirmado"?'<a href="'+url+'/recibo">Comprovante de cancelamento</a>':"");
}
function nfseControles(row){
 if(!nfseOs(row))return "";
 const acao=(id,texto)=>'<button type="button" data-servico="'+id+'" data-doc="'+esc(row.id)+'">'+texto+'</button>';
 let html=nfseLinks(row);
 const c=row.raw.giss?.cancelamento;
 if(fiscalAccess.emitir){
  if(["rascunho","rejeitada"].includes(row.state)&&row.raw.solicitacao?.origem==="contas-receber")
    html+=acao("emitir",row.state==="rejeitada"?"Revisar e reenviar":"Revisar e emitir");
  if(row.raw.estado==="Em processamento"&&row.raw.temGiss)html+=acao("consultar","Consultar RPS");
 }
 if(row.oficial&&row.state==="autorizada"&&fiscalAccess.administrar)
   html+=acao("cancelar",c?.estado==="pendente"?"Consultar cancelamento":"Cancelar NFS-e");
 return html?'<div class="nfse-acoes">'+html+'</div>':"";
}
function resumoNfse(row){
 const d=row.raw,c=d.giss?.cancelamento;
 return '<section class="nfse-resumo"><strong>NFS-e '+esc(row.numero)+' · OS RX-'+esc(String(d.os).padStart(6,"0"))+'</strong>'+
  '<p>'+esc(row.name)+' · '+money(row.amount)+'</p><p>'+esc(br(row.date))+' · RPS '+esc(d.rps)+' · Série '+esc(d.serieRps)+
  ' · Verificação '+esc(row.protocol)+'</p><p>'+esc(row.nature)+'</p><b>'+esc(label(row.state))+' · Produção</b>'+
  (c?'<p class="note warning">Cancelamento '+esc(c.estado)+' · '+esc(c.mensagem||"Aguardando confirmação do município.")+'</p>':"")+'</section>';
}
async function gerenciarCancelamento(row){
 if(!row.oficial||row.state!=="autorizada"||!fiscalAccess.administrar)return;
 if(row.raw.giss?.cancelamento?.estado==="pendente"){
   modal("Consulta de cancelamento",resumoNfse(row)+'<p>Consultando o GissOnline…</p>');
   await executarCancelamento(row,"consultar-cancelamento",{});
   return;
 }
 modal("Conferir NFS-e",resumoNfse(row)+'<p>Confirmando a situação da nota e a disponibilidade do serviço municipal…</p>');
 const versao=fiscalViewVersion;
 const prova=await api("/fiscal/central/nfse-oficial/"+row.raw.id+"/conferir",{});
 if(versao!==fiscalViewVersion||!$("dialog").open)return;
 if(prova.estado!=="Autorizado"||prova.codigo!==row.protocol||prova.numero!==String(row.numero))
   throw Error("A consulta municipal não confirmou a nota selecionada.");
 modal("Cancelar NFS-e em produção",resumoNfse(row)+
  '<form data-form="cancelarServico" data-row="'+esc(row.id)+'" data-codigo="'+esc(row.protocol)+'">'+
  '<p class="note warning">Esta solicitação será enviada à Prefeitura de Jundiaí. Após a confirmação municipal, confira os títulos em Contas a Receber. Nenhum pagamento será estornado aqui.</p>'+
  '<label>Motivo municipal<select name="motivo" required><option value="">Selecione o motivo</option><option value="1">1 · Erro na emissão</option><option value="2">2 · Serviço não prestado</option><option value="4">4 · Duplicidade da nota</option></select></label>'+
  '<label>Justificativa para o histórico da OS (15 a 255 caracteres)<textarea required name="justificativa" minlength="15" maxlength="255"></textarea></label>'+
  '<label>Digite o número da NFS-e para confirmar<input name="numero" inputmode="numeric" autocomplete="off" required></label>'+
  '<label><span><input type="checkbox" name="confirmar" required> Confirmo o cancelamento real da NFS-e '+esc(row.numero)+' no GissOnline.</span></label>'+
  '<div class="formactions"><button type="button" data-fv-close>Voltar sem cancelar</button><button class="nfse-perigo">Confirmar cancelamento</button></div></form>');
}
async function executarCancelamento(row,op,body){
 let resultado;
 try{
  resultado=await api("/fiscal/central/nfse-oficial/"+row.raw.id+"/"+op,body);
 }catch(e){
  await refresh();
  const atual=rows().find(x=>x.id===row.id);
  if(atual?.state==="cancelada"){info(atual);return;}
  modal("Cancelamento sem confirmação",'<p class="note warning">'+esc(e.message)+'</p>'+
    (atual?.raw.giss?.cancelamento?.estado==="pendente"?nfseControles(atual):'<button data-fv-close>Voltar à lista</button>'));
  return;
 }
 await refresh();
 const atual=rows().find(x=>x.id===row.id);
 modal("Cancelamento "+resultado.estado,'<p class="note">'+esc(resultado.mensagem)+'</p>'+
   (atual?resumoNfse(atual)+nfseControles(atual):""));
}

function filtered(){const q=normalize($("search").value),st=$("status").value,a=$("from").value,b=$("to").value;return rows().filter(x=>(!kind||x.type===kind)&&(!q||normalize([x.numero,x.serie,x.name,x.doc,x.key,x.nature].join(" ")).includes(q))&&(!st||x.state===st||(st==="autorizada"&&x.state==="arquivo"))&&(!a||day(x.date)>=a)&&(!b||day(x.date)&&day(x.date)<=b));}
function selRows(){return rows().filter(x=>selected.has(x.id));}

// O painel de envio confere a ficha e gera o XML no servidor após confirmação.
// Notas pendentes, autorizadas ou importadas não entram em novo envio.
function productionSelection(items){
 if(!items.length)return {mode:"none",hint:"Selecione uma NF-e para preparar ou enviar."};
 const ready=x=>x.source==="prod"&&["rascunho","rejeitada"].includes(x.state)&&/^\d{44}$/.test(x.key||"")&&/^[a-f0-9]{64}$/.test(x.raw?.hash||"");
 const pre=x=>x.source==="pre"&&x.raw?.ambiente==="producao"&&Number(x.raw?.reservado)>0&&Number(x.raw?.dados?.serie)===1&&x.raw?.tipo!=="Serviço"&&x.raw?.tipo!=="Entrada"&&x.raw?.dados?.tipoSaida!=="DANFE";
 if(items.every(x=>ready(x)||pre(x)))return {mode:"send",hint:"Confira os dados e envie à SEFAZ. A nota será preparada e assinada pelo portal."};
 return {mode:"blocked",hint:"Selecione somente rascunhos fiscais de produção aptos ao envio. Notas autorizadas, pendentes e importadas não são retransmitidas por esta ação."};
}

function render(){
 closeRowMenu();
 const all=rows(),list=filtered(),count=Math.max(1,Math.ceil(list.length/pageSize));pg=Math.max(1,Math.min(pg,count));
 const visible=list.slice((pg-1)*pageSize,pg*pageSize),s=selRows();
 $("title").textContent=tab==="nfe"?(kind==="Entrada"?"Pré-cadastros de entrada":"Notas fiscais de saída e movimentações"):"Notas fiscais de serviço";
 $("subtitle").textContent=env==="homologacao"?"Ambiente de testes: sem valor fiscal.":fiscalBase==="historico"?"Histórico fiscal completo por origem (consulta paginada).":fiscalBase==="novas"?"Somente registros criados a partir de 20/12/2026 às 05:43.":"Base operacional: documentos válidos das OS Arcos Dourados e novos registros a partir de 20/12/2026 às 05:43.";
 $("fiscalBase").hidden=env!=="producao";$("fiscalBase").value=fiscalBase; $("kindbar").hidden=tab!=="nfe";document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("selected",b.dataset.tab===tab));document.querySelectorAll("[data-env]").forEach(b=>b.classList.toggle("selected",b.dataset.env===env));document.querySelectorAll("[data-kind]").forEach(b=>b.classList.toggle("selected",b.dataset.kind===kind));
 $("envHint").textContent=env==="homologacao"?"Nenhuma nota real será emitida.":"Revise a operação antes de transmitir.";
 $("kpis").innerHTML=[["Registros carregados",all.length],["Rascunhos / pré-cadastros",all.filter(x=>["rascunho","preparacao"].includes(x.state)).length],["Autorizadas / XML",all.filter(x=>["autorizada","arquivo"].includes(x.state)).length],["Pendentes / rejeitadas",all.filter(x=>["pendente","rejeitada","em_consulta"].includes(x.state)).length]].map(([n,v])=>'<div class="kpi"><b>'+v+'</b><span>'+esc(n)+'</span></div>').join("");
 $("rows").innerHTML=visible.length?visible.map(x=>'<tr><td><input type="checkbox" data-select="'+esc(x.id)+'" '+(selected.has(x.id)?"checked":"")+' aria-label="Selecionar nota"></td><td><b>'+esc(x.numero||"—")+'</b>'+(x.serie!=null?'<div class="small">Série '+esc(x.serie)+'</div>':"")+'</td><td>'+br(x.date)+'</td><td>'+esc(x.name||"—")+(x.doc?'<div class="small">'+esc(x.doc)+'</div>':"")+'</td><td>'+esc(x.nature||x.type||"—")+'<div class="small">'+esc(({prod:"Portal próprio",archive:"Histórico importado",pre:"Não fiscal",os:"Ordem de serviço",test:"Teste",draft:"Teste",giss:"GissOnline teste",avulsa:"NFS-e avulsa"})[x.source])+'</div>'+nfseControles(x)+'</td><td><span class="chip '+esc(x.state)+'">'+esc(x.external&&x.state==="autorizada"?"Nota fiscal emitida*":label(x.state))+'</span>'+(x.raw?.giss?.cancelamento?.estado==="pendente"?'<div class="small">Cancelamento pendente</div>':"")+(x.external?'<div class="small">* Emissão fora do Portal Rodrinox Pro</div>':"")+(["rejeitada","pendente"].includes(x.state)&&x.gissMessage?'<div class="small fiscal-rejection">'+esc(x.gissMessage)+'</div>':"")+'</td><td>'+money(x.amount)+'</td><td><button class="rowbtn" data-open="'+esc(x.id)+'" aria-label="Ações da nota" aria-haspopup="menu" aria-expanded="false">•••</button></td></tr>').join(""):'<tr><td colspan="8">Nenhum registro encontrado nesta consulta.</td></tr>';
 $("all").checked=visible.length>0&&visible.every(x=>selected.has(x.id));$("all").indeterminate=visible.some(x=>selected.has(x.id))&&!$("all").checked;
 const inicio=list.length?(pg-1)*pageSize+1:0,fim=list.length?Math.min(pg*pageSize,list.length):0;
 $("count").textContent=list.length?"Mostrando "+inicio+"–"+fim+" de "+list.length+" registros · Página "+pg+" de "+count:"Nenhum registro para exibir";
 $("pages").innerHTML='<label class="page-size" for="pageSize">Visualizar <select id="pageSize" aria-label="Quantidade de notas por página"><option value="20" '+(pageSize===20?"selected":"")+'>20</option><option value="50" '+(pageSize===50?"selected":"")+'>50</option><option value="100" '+(pageSize===100?"selected":"")+'>100</option><option value="500" '+(pageSize===500?"selected":"")+'>500</option><option value="1000" '+(pageSize===1000?"selected":"")+'>1.000</option></select> registros</label><span class="page-label">Página '+pg+' de '+count+'</span><button data-page="'+(pg-1)+'" '+(pg===1?"disabled":"")+'>‹ Anterior</button><button data-page="'+(pg+1)+'" '+(pg===count?"disabled":"")+'>Próxima ›</button>';
 $("moreArchive").hidden=tab!=="nfe"||env!=="producao"||fiscalBase!=="historico"||!cursor;
 $("total").textContent=all.length;$("selectedCount").textContent=s.length;$("selectedTotal").textContent=money(s.reduce((a,x)=>a+(Number(x.amount)||0),0));
 const showTotals=tab!=="nfe"||fiscalSettings?.dados?.nfe?.exibirTotais!==false;
 for(const id of ["selectedTotal","fiscalListTotal","fiscalListTotalLabel","selectedTotalLabel"])$(id).hidden=!showTotals;
 const known=list.filter(x=>x.amount!=null&&x.amount!==""&&Number.isFinite(Number(x.amount)));$("fiscalListTotal").textContent=known.length?money(known.reduce((a,x)=>a+Number(x.amount),0)):list.length?"—":money(0);$("fiscalListTotal").title=String(list.length-known.length)+" registro(s) sem valor informado";
 const production=tab==="nfe"&&env==="producao",flow=productionSelection(s);
 const incluir=$("include").querySelector("span");
 if(incluir)incluir.textContent=tab==="nfse"&&env==="producao"?"Nova NFS-e de OS":"Incluir nota fiscal";
 $("send").textContent=tab==="nfse"?"Emitir / consultar serviço":"↗ Enviar NF-e selecionadas";
 $("send").disabled=tab==="nfe"?(production?locked||flow.mode!=="send":!s.some(x=>x.source==="draft")):false;
 $("sendHint").hidden=!production;$("sendHint").textContent=production?flow.hint:"";
 $("prodStatus").hidden=!production;$("prodStatus").disabled=locked;
 $("consult").disabled=tab==="nfse"?false:!(env==="producao"&&s.some(x=>x.source==="prod"));
 $("print").textContent=tab==="nfse"?"Abrir PDF":"DANFE / imprimir selecionadas";
 if(tab==="nfse"&&env==="producao"&&s.length&&s.every(nfseOs)){
  $("send").disabled=locked||!s.every(x=>["rascunho","rejeitada"].includes(x.state));
  $("consult").disabled=locked||!s.every(x=>x.raw.estado==="Em processamento"||!!x.oficial);
 }
 $("sales").hidden=tab!=="nfe";$("avulsa").hidden=tab!=="nfse";$("print").disabled=!s.length;$("export").disabled=!s.some(x=>x.xml);
 for(const id of ["include","otherInclude","send","sendHint","consult","test","prodStatus","sales","avulsa"])if(!fiscalAccess.emitir)$(id).hidden=true;else if(["include","otherInclude","send","consult","test"].includes(id))$(id).hidden=false;
 $("fiscalConfigToggle").closest(".fiscal-config-wrap").hidden=!fiscalAccess.administrar;
 $("series").textContent=env==="homologacao"?"Série de teste separada da produção.":data.series.map(x=>"Série "+x.serie+": histórico "+x.historico+", portal "+x.local+(x.proximo?" · última externa informada "+x.ultimoExterno+" · próximo número na base "+x.proximo:"")).join(" · ")||"Numeração ainda não consultada.";
}
function modal(title,body){nfSaveStatus();fiscalViewVersion++;$("close").textContent="×";$("dialog").classList.remove("fiscal-view","fiscal-edit");$("fvHeaderActions").replaceChildren();closeRowMenu();$("dialogTitle").textContent=title;$("dialogBody").innerHTML=body;$("error").textContent="";if(!$("dialog").open)$("dialog").showModal();}
function error(e){const message=e.message||String(e);$("error").textContent=message;$("notice").textContent=message;if($("nfManual")&&$("dialog").open)nfSaveStatus(message);}
function reset(){pg=1;selected.clear();kind="";render();}
function clearFilters(){["search","status","from","to"].forEach(id=>$(id).value="");reset();}
async function loadArchive(next=false){const path="/fiscal/central/arquivo"+(next&&cursor?"?cursor="+cursor:"");const res=await api(path);const m=new Map((next?data.archive:[]).map(x=>[x.chave,x]));for(const x of res.notas||[])if(!m.has(x.chave))m.set(x.chave,x);data.archive=[...m.values()];cursor=res.proximo;}
function atualizarArquivosNfse(){
 const box=$("nfseDocumentos"),ids=$("nfseRetornos")?.dataset.ids?.split(",");
 if(!box||!ids||tab!=="nfse"||!$("dialog").open)return;
 box.innerHTML=rows().filter(x=>x.oficial&&ids.includes(String(x.raw.id))).map(x=>resumoNfse(x)+nfseControles(x)).join("");
}
function pendingNfseDocumentIds(){
 return data.os.filter(x=>x.tipo==="NFS-e"&&x.estado==="Em processamento"&&x.solicitacao?.origem==="contas-receber").map(x=>Number(x.id)).filter(Number.isSafeInteger);
}
function scheduleNfsePoll(reset=false){
 if(reset)nfsePollAttempts=0;
 if(nfsePollTimer){clearTimeout(nfsePollTimer);nfsePollTimer=null;}
 const ids=pendingNfseDocumentIds();
 if(!fiscalAccess.emitir||tab!=="nfse"||env!=="producao"||!ids.length||nfsePollAttempts>=5)return;
 nfsePollTimer=setTimeout(async()=>{
  nfsePollTimer=null;
  if(locked){scheduleNfsePoll();return;}
  nfsePollAttempts++;
  try{
   const r=await api("/fiscal/central/nfse-lote/consultar",{documentos:ids});
   $("notice").textContent=(r.autorizadas||0)+" NFS-e autorizada(s) · "+(r.pendentes||0)+" em processamento · "+(r.falhas||0)+" falha(s).";
   await refresh();
  }catch(e){
   $("notice").textContent="Consulta automática da NFS-e: "+(e.message||e);
  }
 },5000);
}
async function refresh(){
 if(locked)return;locked=true;$("reload").disabled=true;$("notice").textContent="Consultando registros oficiais…";
 const tasks=[["pre",api("/fiscal/central/preparacoes")],["prod",api("/fiscal/producao")],["test",api("/fiscal/testes")],["drafts",api("/fiscal/rascunhos")],["os",api("/fiscal/central/oficina")],["arcos",api("/fiscal/central/oficina?base=arcos")],["nfse",api("/fiscal/nfse-teste")],["avulsas",api("/fiscal/central/nfse-avulsa")],["archive",loadArchive(false)]];
 const results=await Promise.allSettled(tasks.map(t=>t[1]));const failures=[];
 results.forEach((r,i)=>{const k=tasks[i][0];if(r.status==="rejected"){failures.push(k);if(k==="arcos")data.arcos=null;return;}if(k==="prod"){data.prod=r.value.notas||[];data.series=r.value.series||[];}else if(k==="arcos"){if(r.value&&Array.isArray(r.value.rows)&&Number.isFinite(Date.parse(r.value.corte)))data.arcos=r.value;else if(Array.isArray(r.value)){data.arcos=null;fiscalBase="historico";}else{data.arcos=null;failures.push(k);}}else if(k!=="archive")data[k]=r.value;});
 if(initialContext){
  initialContext=false;const d=data.os.find(x=>String(x.os)===contextOS&&String(x.id)===contextDoc);
  if(d){tab=d.tipo==="NFS-e"?"nfse":"nfe";const row=rows().find(x=>d.chave&&x.key===d.chave)||rows().find(x=>x.id==="os:"+d.id);if(row){selected.add(row.id);info(row);}else osFrame(d.os);}
 }
 if(initialNfseLote){
  initialNfseLote=false;tab="nfse";env="producao";selected.clear();
  for(const d of data.os.filter(x=>x.tipo==="NFS-e"&&x.solicitacao?.lote===contextLote)){
    const row=rows().find(x=>x.id==="os:"+d.id);if(row)selected.add(row.id);
  }
  if(selected.size)$("notice").textContent=selected.size+" NFS-e do lote carregada(s). Confira antes da transmissão.";
 }
 loaded=failures.length<tasks.length;locked=false;$("reload").disabled=false;
 $("notice").textContent=failures.length?"Consulta parcial. Fontes indisponíveis: "+failures.join(", ")+". Nenhum resultado foi inventado.":"Base oficial consultada. Base operacional e histórico separados; nenhum documento fiscal foi excluído.";
 render();
 atualizarArquivosNfse();
 scheduleNfsePoll();
}
const input=(name,label,value="",type="text",required=false)=>'<label>'+esc(label)+(required?" *":"")+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?"required":"")+'></label>';
const select=(name,label,opts,value="")=>'<label>'+esc(label)+'<select name="'+name+'">'+opts.map(x=>'<option value="'+esc(Array.isArray(x)?x[0]:x)+'" '+(String(Array.isArray(x)?x[0]:x)===String(value)?"selected":"")+'>'+esc(Array.isArray(x)?x[1]:x)+'</option>').join("")+'</select></label>';
const area=(name,label,value="")=>'<label class="wide">'+esc(label)+'<textarea name="'+name+'" rows="4">'+esc(value)+'</textarea></label>';
const proximaSerie1=()=>data.series.find(x=>Number(x.serie)===1)?.proximo??"";

// Converte apenas o formato histórico de sete campos gerado por invoiceData.
// Texto de pedidos ou linhas ambíguas continua preservado para conferência.
function nfReadLegacyItems(text){
 const raw=String(text??"").trim();if(!raw)return [];
 const lines=raw.split(/\r?\n/).filter(line=>line.trim());const result=[];
 for(const line of lines){
  const parts=line.split(";").map(x=>x.trim());if(parts.length!==7)return null;
  const [codigo,descricao,unidade,quantidade,preco,ncm,cfop]=parts;
  if(!codigo||!descricao||!unidade||!Number.isFinite(nfNum(quantidade))||nfNum(quantidade)<=0||!Number.isFinite(nfNum(preco,10)))return null;
  if(ncm&&!/^(?:\d{8}|\d{2}|\d{4}\.\d{2}\.\d{2})$/.test(ncm))return null;
  if(cfop&&!/^\d{4}$/.test(cfop))return null;
  result.push({codigo,descricao,unidade,quantidade,preco,ncm,cfop,cest:"",origem:"",cst:""});
 }
 return result;
}
function nfLoadItems(value){
 const raw=String(value??"").trim();if(!raw)return {items:[],legacy:""};
 try{const parsed=JSON.parse(raw);if(Array.isArray(parsed)&&parsed.every(item=>item&&typeof item==="object"&&!Array.isArray(item)))return {items:parsed,legacy:""};}catch{}
 const converted=nfReadLegacyItems(raw);
 return converted===null?{items:[],legacy:raw}:{items:converted,legacy:"",converted:true};
}
function nfSaveStatus(message="",type="error"){
 const box=$("nfSaveStatus");if(!box)return;
 box.textContent=message;box.hidden=!message;box.classList.toggle("saving",type==="saving");
}


let fiscalSettings=null;
const fiscalSettingsPath="/fiscal/central/configuracoes";
const fiscalTypeDefault=t=>t==="Venda"?"Venda de Mercadoria":t;
function natureDefault(t,settings){return settings?.naturezas?.[t]||fiscalTypeDefault(t)}
function configClose(restore=false){
 $("fiscalConfigMenu").hidden=true;$("fiscalConfigToggle").setAttribute("aria-expanded","false");
 if(restore)$("fiscalConfigToggle").focus();
}
function configToggle(){
 if(!$("fiscalConfigMenu").hidden){configClose(true);return;}
 $("fiscalConfigMenu").hidden=false;$("fiscalConfigToggle").setAttribute("aria-expanded","true");
 $("fiscalConfigMenu").querySelector("button")?.focus();
}
const configOptions={
 frete:[["","Manter padrão atual"],["0","0 · Remetente (CIF)"],["1","1 · Destinatário (FOB)"],["2","2 · Terceiros"],["3","3 · Próprio remetente"],["4","4 · Próprio destinatário"],["9","9 · Sem transporte"]],
 presenca:[["","Manter padrão atual"],["0","0 · Não se aplica"],["1","1 · Presencial"],["2","2 · Internet"],["3","3 · Teleatendimento"],["4","4 · Entrega a domicílio"],["5","5 · Presencial fora do estabelecimento"],["9","9 · Não presencial, outros"]]
};
async function configSettings(which){
 modal(which==="nfe"?"Configurações de NF-e":"Naturezas de operação",'<p class="note" role="status">Consultando parâmetros da empresa…</p>');
 const token=fiscalViewVersion;
 try{
  const saved=await api(fiscalSettingsPath);if(token!==fiscalViewVersion||!$("dialog").open)return;
  fiscalSettings=saved;const v=saved.dados;
  const series=data.series.find(x=>Number(x.serie)===1);
  const field=(name,label,options,value)=>'<label>'+esc(label)+'<select name="'+name+'">'+options.map(([id,text])=>'<option value="'+esc(id)+'" '+(id===value?"selected":"")+'>'+esc(text)+'</option>').join("")+'</select></label>';
  const summary='<div class="config-fiscal-facts"><div><span>Modelo</span><b>55 · NF-e</b></div><div><span>Produção</span><b>Série 1</b></div><div><span>Próximo número na base</span><b>'+esc(series?.proximo??"Não consultado")+'</b></div><div><span>Homologação</span><b>Série 888</b></div></div>';
  const content=which==="nfe"?summary+'<h3 class="formsection">Padrões de preenchimento</h3><div class="formgrid">'+field("frete","Modalidade de frete",configOptions.frete,v.frete)+field("presenca","Indicador de presença",configOptions.presenca,v.presenca)+'</div><p class="config-fiscal-footnote">Certificado A1 e senha continuam sendo solicitados no fluxo de envio. O ambiente, a numeração e as validações fiscais não são alterados nesta tela.</p>':'<p class="note">Defina a descrição inicial para cada tipo de operação. Deixe em branco para manter a descrição atual. CFOP, tributos e enquadramentos continuam sujeitos à conferência na nota.</p><div class="config-nature-table"><table><thead><tr><th>Tipo de operação</th><th>Natureza padrão</th></tr></thead><tbody>'+types.map(t=>'<tr><td>'+esc(t)+'</td><td><input name="natureza-'+esc(t)+'" maxlength="60" value="'+esc(v.naturezas[t]||"")+'" placeholder="'+esc(fiscalTypeDefault(t))+'" aria-label="Natureza padrão de '+esc(t)+'"></td></tr>').join("")+'</tbody></table></div>';
  $("dialogBody").innerHTML='<form data-form="fiscalConfigSave" data-section="'+esc(which)+'" data-version="'+esc(saved.versao)+'">'+content+'<p class="config-fiscal-footnote">Aplicado somente às novas fichas de NF-e. Não altera notas existentes nem gera, assina ou transmite XML.</p><div class="formactions"><button type="button" data-config-fiscal="'+(which==="nfe"?"naturezas":"nfe")+'">'+(which==="nfe"?"Naturezas de operação":"Configurações de NF-e")+'</button><button class="primary" type="submit">Salvar configurações</button></div></form>';
 }catch(e){if(token===fiscalViewVersion&&$("dialog").open)error(e);}
}
function configCorrections(){
 modal("Consulta de correção de NF-e",'<p class="note">Cartas de correção eletrônicas (CC-e) registradas neste portal. A consulta é à base local; não recupera eventos emitidos fora do sistema nem transmite eventos.</p><form id="configCceForm" data-form="fiscalCce"><div class="formgrid"><label>Ambiente<select name="ambiente"><option value="1" '+(env==="producao"?"selected":"")+'>Produção</option><option value="2" '+(env==="homologacao"?"selected":"")+'>Homologação</option></select></label><label class="wide">Chave de acesso (opcional)<input name="chave" inputmode="numeric" maxlength="44" pattern="[0-9]{44}" placeholder="44 dígitos"></label></div><div class="formactions"><button type="submit" class="primary">Consultar correções</button></div><div id="configCceResults" role="status">Selecione o ambiente e clique em Consultar correções.</div><button type="button" id="configCceMore" data-config-cce-more hidden>Carregar mais</button></form>');
}
async function queryCorrections(form,append=false){
 const values=Object.fromEntries(new FormData(form));
 const cursor=append?form.dataset.cursor:"";
 const params=new URLSearchParams({ambiente:values.ambiente,chave:values.chave.trim()});
 if(cursor)params.set("cursor",cursor);
 const signature=params.get("ambiente")+"|"+params.get("chave");
 if(append&&signature!==form.dataset.signature)throw Error("Os filtros mudaram. Clique em Consultar correções novamente.");
 const token=fiscalViewVersion,out=$("configCceResults"),more=$("configCceMore");
 more.hidden=true;
 const result=await api("/fiscal/central/eventos/correcoes?"+params.toString());
 if(token!==fiscalViewVersion||!form.isConnected||!$("dialog").open)return;
 if(!Array.isArray(result.registros))throw Error("Resposta da consulta inválida.");
 const records=result.registros;
 const body=records.map(x=>'<tr><td><b>'+esc(x.chave.slice(25,34).replace(/^0+/,"")||"0")+'</b><small>'+esc(x.chave)+'</small></td><td>'+esc(x.sequencia)+'</td><td>'+esc(x.estado)+'</td><td>'+esc(x.codigo||"—")+'</td><td>'+esc(x.protocolo||"—")+'</td><td>'+esc(x.mensagem||"—")+'</td><td>'+br(x.criado_em)+'</td><td><a href="'+root+'/fiscal/central/eventos/'+encodeURIComponent(x.id)+'/xml">XML</a></td></tr>').join("");
 if(!append)out.innerHTML=records.length?'<div class="config-cce-table"><table><thead><tr><th>Nota / chave</th><th>Seq.</th><th>Situação</th><th>Cód.</th><th>Protocolo</th><th>Retorno</th><th>Registro</th><th>Arquivo</th></tr></thead><tbody>'+body+'</tbody></table></div>':'<p class="note">Nenhuma carta de correção encontrada nesta consulta à base do portal.</p>';
 else out.querySelector("tbody")?.insertAdjacentHTML("beforeend",body);
 form.dataset.cursor=result.proximo||"";form.dataset.signature=signature;more.hidden=!result.proximo;
}
async function openFiscalConfig(which){
 configClose();
 if(which==="certificado"){digitalCertificate();return;}
 if(which==="empresa"){await window.RodrinoxDanfeEmpresa.open({api});return;}
 if(which==="nfe"||which==="nfce"){await window.RodrinoxPrefs.open(which,{api,onSaved:settings=>{fiscalSettings=settings;render();}});return;}
 if(which==="naturezas"){await window.RodrinoxNaturezas.open({api,onSaved:()=>{}});return;}
 if(which==="correcoes"||which==="inutilizacao"){window.RodrinoxConsultas.open(which==="correcoes"?"correcoes":"inutilizacoes",{api,ambiente:env});return;}
}

const nfPaymentOptions=[["","Selecione a forma de pagamento"],["Dinheiro","Dinheiro"],["Cheque","Cheque"],["Boleto","Boleto bancário"],["Depósito bancário","Depósito bancário"],["PIX","PIX"],["Transferência bancária","Transferência bancária"],["Sem pagamento","Sem pagamento (quando aplicável)"]];
function nfPaymentSelection(value){
 const v=String(value??"").trim();
 if(!v)return "";
 const normalized=normalize(v);
 const match=normalized.match(/^(01|02|15|16|17|18|90)(?:\s*-.*)?$/);
 const byCode={"01":"Dinheiro","02":"Cheque","15":"Boleto","16":"Depósito bancário","17":"PIX","18":"Transferência bancária","90":"Sem pagamento"};
 const aliases={"boleto bancario":"Boleto","deposito":"Depósito bancário","transferencia":"Transferência bancária"};
 return match&&byCode[match[1]]||aliases[normalized]||nfPaymentOptions.find(([id])=>normalize(id)===normalized)?.[0]||v;
}
function nfPaymentOptionMarkup(value,allowNoPayment=true){
 const saved=nfPaymentSelection(value);
 const options=nfPaymentOptions.filter(([id])=>allowNoPayment||id!=="Sem pagamento").map(([id,label])=>'<option value="'+esc(id)+'"'+(id===saved?' selected':'')+'>'+esc(label)+'</option>');
 if(saved&&!nfPaymentOptions.some(([id])=>id===saved))options.push('<option selected value="'+esc(saved)+'">Valor anterior: '+esc(saved)+' (revise)</option>');
 return options.join("");
}
function manual(row){
 const raw=row?.raw,d=raw?.dados||{},tp=raw?.tipo||(tab==="nfse"?"Serviço":kind||"Venda"),amb=raw?.ambiente||env,isNew=!raw?.id,serviceNote=tp==="Serviço";
 const defaultsForNew=!raw&&!serviceNote?fiscalSettings?.dados:null;
 const now=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date()),today=now.slice(0,10),clock=now.slice(11,16);
 const f=(name,label,span=3,def="",opts=null,type="text",required=false,readonly=false)=>{
 const value=d[name]??def;
 return '<label class="fv-field fv-span-'+span+'"><span>'+esc(label)+(required?' <b class="nf-required">*</b>':'')+'</span>'+(opts?'<select name="'+name+'" '+(readonly?"disabled":"")+'>'+(name==="pagamento"?nfPaymentOptionMarkup(value):opts.map(x=>{const [v,t]=Array.isArray(x)?x:[x,x];return '<option value="'+esc(v)+'" '+(String(v)===String(value)?"selected":"")+'>'+esc(t)+'</option>';}).join(""))+'</select>':type==="area"?'<textarea name="'+name+'" rows="3">'+esc(value)+'</textarea>':'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?"required ":"")+(readonly?"readonly ":"")+' autocomplete="off">')+'</label>';
 };
 const grid=(...x)=>'<div class="fv-grid">'+x.join("")+'</div>',sec=(title,...x)=>'<section class="fv-section"><h3>'+title+'</h3>'+x.join("")+'</section>',det=(title,...x)=>'<details class="fv-details"><summary>'+title+'</summary><div>'+x.join("")+'</div></details>';
 const uf=["","AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
 const form='<form id="nfManual" data-form="manual" data-id="'+esc(raw?.id||"")+'" data-version="'+esc(raw?.versao||"")+'" data-reserved="'+esc(raw?.reservado||"")+'">'+
 '<p class="fv-notice nf-save-info">Salvar registra a ficha e reserva o número da NF-e de produção. Depois, selecione a nota e clique em Enviar NF-e selecionadas para conferir os dados e enviar à SEFAZ.</p>'+
 grid(f("tipoSaida","Tipo de saída",3,"Emissão própria",["Emissão própria","NF-e","Exportação","DANFE"]),f("serie","Série",2,serviceNote?"":amb==="producao"?"1":"888",null,"text",!serviceNote,!!raw?.reservado),f("numero","Número",2,amb==="producao"&&!serviceNote?String(proximaSerie1()):"",null,"text",false,true),f("loja","Loja",3,"Todas as lojas"),f("unidadeNegocio","Unidade de negócio",2,"Nenhuma unidade"),
 f("natureza","Natureza de operação",4,natureDefault(tp,defaultsForNew),null,"text",true),f("emissao","Data de emissão",2,today,null,"date",true),f("horaEmissao","Hora de emissão",2,isNew?clock:"",null,"time"),f("saida","Data saída",2,"",null,"date"),f("horaSaida","Hora saída",2,"",null,"time"),
 f("crt","Código do regime tributário",4,"3 - Regime normal",["","1 - Simples Nacional","2 - Excesso de sublimite","3 - Regime normal","4 - MEI"]),f("finalidade","Finalidade",4,"1", [["1","NF-e normal"],["2","NF-e complementar"],["3","NF-e de ajuste"],["4","Devolução"],["5","Nota de crédito"],["6","Nota de débito"]]),f("presenca","Indicador de presença",4,defaultsForNew?.presenca||"9",[["0","0 - Não se aplica"],["1","1 - Presencial"],["2","2 - Internet"],["3","3 - Teleatendimento"],["4","4 - Entrega a domicílio"],["5","5 - Presencial fora do estabelecimento"],["9","9 - Operação não presencial, outros"]]),
 f("tipo","Tipo de operação",6,tp,serviceNote?["Serviço"]:types),f("ambiente","Ambiente fiscal",6,amb,[["homologacao","Homologação — sem valor fiscal"],["producao","Produção — valor fiscal"]]))+
 '<p class="fv-muted" id="nfDateTimeHelp">Se preencher a data de saída, informe também a hora de emissão. A saída deve ocorrer no mesmo instante ou após a emissão. Se o produto ainda não saiu, deixe data e hora de saída em branco.</p>'+
 sec("Documento referenciado",grid(f("tipoReferencia","Tipo",4,"Nenhum",["Nenhum","NF-e","Outro documento"]),f("referencia","Chave / referência",8)))+
 sec("Destinatário",grid(f("cliente","Nome do contato",4,"",null,"text",true),f("pessoa","Tipo da pessoa",2,"Jurídica",["Jurídica","Física","Estrangeira"]),f("documento","CNPJ / CPF",2),f("vendedor","Vendedor",4),f("consumidorFinal","Consumidor final",3,"Não",["Não","Sim"]),f("ie","Inscrição estadual",3),f("indicadorIE","Indicador IE",3,"",[["","Selecione"],["1","Contribuinte"],["2","Isento"],["9","Não contribuinte"]]),f("im","Inscrição municipal",3)), '<div class="nf-lookup"><button type="button" data-nf-client>Buscar contato cadastrado</button><span>Pesquise pelo nome ou CNPJ preenchido acima.</span><div id="nfClients"></div></div>',grid(f("cep","CEP",2),f("uf","UF",2,"",uf),f("municipio","Município",3),f("bairro","Bairro",5),f("endereco","Endereço",4),f("numeroEndereco","Número",2),f("complemento","Complemento",6),f("fone","Fone/FAX",3),f("email","E-mail",6,"",null,"email"),f("codigoMunicipio","Código IBGE",3)))+'<div class="nf-lookup"><button type="button" data-nf-ibge>Consultar código IBGE pelo CEP</button><span id="nfIbgeStatus" role="status">Confira se o CEP, o município e a UF pertencem ao destinatário. O código IBGE tem 7 dígitos.</span></div>'+
 sec("Compra governamental",grid(f("compraGov","Ente governamental",3,"Não",["Não","União","Estado","Distrito Federal","Município"])))+
 sec("Itens da nota fiscal",'<div class="nf-lookup"><div class="nf-product-combo"><input id="nfProductQuery" placeholder="Digite o código ou nome do produto" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="nfProducts" aria-expanded="false"><div id="nfProducts" role="listbox" hidden></div></div><button type="button" data-nf-product>⌕ Buscar produto</button></div><div class="fv-tablewrap nfi-table-wrap"><table class="fv-table nf-items"><thead><tr><th aria-label="Item"></th><th>Produto ou serviço</th><th>Código</th><th>UN</th><th>Qtde</th><th>Preço un.</th><th>Preço total</th><th>NCM</th><th>Ações do item</th><th aria-label="Remover"></th></tr></thead><tbody id="nfItems"></tbody></table></div><button type="button" data-nf-add>＋ Adicionar item</button><div id="nfLegacyItems"></div>')+
 sec("Cálculo de imposto",'<p class="fv-muted">Os totais comerciais incluem os ajustes de cada item. Frete, seguro, despesas e desconto abaixo são valores adicionais da nota. Tributos são preenchidos para conferência.</p><p id="nfItemAdjustments" role="status"></p>',grid(f("frete","Valor do frete (R$)",2,"0,00"),f("seguro","Valor do seguro (R$)",2,"0,00"),f("outras","Outras despesas (R$)",2,"0,00"),f("desconto","Desconto (R$)",2,"0,00"),'<label class="fv-field fv-span-2"><span>Total dos produtos</span><input id="nfSubtotal" readonly></label>','<label class="fv-field fv-span-2"><span>Total comercial</span><input id="nfTotal" readonly></label>'),'<div class="nf-tax-actions"><button type="button" data-nf-sumtax title="Atualiza os totais com os valores tributários preenchidos nos itens">Somar tributos informados nos itens</button><span id="nfTaxSumStatus" role="status"></span></div><div class="fv-grid" id="nfTaxes"></div>')+
 det("Retenções",'<div class="fv-grid" id="nfRetentions"></div>')+
 sec("Transportador/Volumes",grid(f("transportador","Transporte",4),f("modalidadeFrete","Frete por conta",8,defaultsForNew?.frete||"9",[["0","0 - Remetente (CIF)"],["1","1 - Destinatário (FOB)"],["2","2 - Terceiros"],["3","3 - Próprio remetente"],["4","4 - Próprio destinatário"],["9","9 - Sem transporte"]])), '<h4>Dados da transportadora</h4>',grid(f("nomeTransportadora","Nome",4),f("placa","Placa veículo",2),f("ufVeiculo","UF veículo",2,"",uf),f("rntc","RNTC",4),f("documentoTransportadora","CNPJ/CPF",4),f("ieTransportadora","Inscrição estadual",2),f("ufTransportadora","UF",2,"",uf),f("municipioTransportadora","Município",4),f("enderecoTransportadora","Endereço da transportadora",12)), '<h4>Dados do volume</h4>',grid(f("volumeQuantidade","Quantidade",2),f("pesoBruto","Peso bruto",2),f("pesoLiquido","Peso líquido",2),f("volumeNumero","Numeração do volume",4),f("especie","Espécie",2,defaultsForNew?.nfe?.especie||""),f("marcaVolume","Marca",3)))+
 sec("Pagamento",grid(f("condicaoPagamento","Condição de pagamento",6),f("categoriaFinanceira","Categoria",6),f("pagamento","Forma de pagamento",6,"",nfPaymentOptions),f("vencimento","Vencimento",6,"",null,"date")),'<div class="fv-tablewrap"><table class="fv-table"><thead><tr><th>Dias</th><th>Data</th><th>Valor</th><th>Forma</th><th>Observação</th><th></th></tr></thead><tbody id="nfPayments"></tbody></table></div><button type="button" data-nf-addpay>＋ Adicionar parcela</button><div id="nfLegacyPayments"></div>')+
 det("Pessoas autorizadas a acessar o XML da nota",grid(f("autorizadosXml","CPF/CNPJ (um por linha)",12,(defaultsForNew?.nfe?.autorizados||[]).map(x=>x.documento).join("\n"),null,"area")))+
 sec("Intermediador",grid(f("intermediador","Intermediador",4,"Não",["Não","Sim"]),f("cnpjIntermediador","CNPJ",4),f("idIntermediador","Identificador",4)))+
 sec("Informações adicionais",grid(f("numeroLoja","Número loja virtual",4),f("origemLoja","Origem loja virtual",4),f("origemCanal","Origem canal venda",4),f("os","Pedido / OS",12),f("observacoes","Informações complementares",12,"",null,"area"),f("obsNatureza","Informações complementares (natureza)",12,"",null,"area"),f("obsFisco","Informações adicionais de interesse do fisco",12,"",null,"area"),f("obsFiscoNatureza","Informações do fisco (natureza)",12,"",null,"area")))+
 '<div class="formactions"><button type="button" data-nf-cancel>Cancelar</button><button class="primary" type="submit">Salvar</button></div></form>';
 modal("Nota fiscal",form);$("dialog").classList.add("fiscal-view","fiscal-edit");$("close").textContent="×";
 $("fvHeaderActions").innerHTML='<button type="button" data-nf-cancel>Cancelar</button><button type="submit" form="nfManual" class="nf-save">Salvar</button>';
 const el=$("nfManual"),loadedItems=nfLoadItems(d.itens);
 if(loadedItems.legacy)$("nfLegacyItems").innerHTML='<div class="nf-legacy-review"><p>Itens anteriores em texto. Transcreva-os para a tabela ou, se a intenção for substituí-los, confirme a utilização exclusiva dos itens da tabela.</p><label class="fv-field">Itens anteriores (texto preservado)<textarea id="nfLegacyText">'+esc(loadedItems.legacy)+'</textarea></label><button type="button" data-nf-replace-legacy="items">Usar somente os itens da tabela</button></div>';
 if(loadedItems.converted||(isNew&&loadedItems.items.length))$("nfLegacyItems").innerHTML='<p class="nf-imported-note">Os itens do documento anterior estão na tabela. Confira produtos, quantidades, preços e tributação; remova pelo × os itens que não devem constar nesta nota.</p>';
 for(const item of loadedItems.items)nfAddItem(item);
 let payments=[];try{const parsed=JSON.parse(d.parcelas||"[]");if(Array.isArray(parsed))payments=parsed;}catch{}for(const payment of payments)nfAddPayment(payment);if(d.parcelas&&!payments.length&&String(d.parcelas).trim()!=="[]")$("nfLegacyPayments").innerHTML='<div class="nf-legacy-review"><p>Parcelas anteriores em texto. Transcreva-as ou confirme a substituição pelas parcelas da tabela.</p><label class="fv-field">Parcelas anteriores (texto preservado)<textarea id="nfLegacyPayText">'+esc(d.parcelas)+'</textarea></label><button type="button" data-nf-replace-legacy="payments">Usar somente as parcelas da tabela</button></div>';
 const taxes=["Base ICMS","Valor ICMS","Base ICMS ST","Valor ICMS ST","Valor IPI","Total IS","Total IBS","Total CBS","Total dos serviços","Valor ISSQN","Valor Funrural","Total faturado","Total A. Tributos","Base IBS/CBS","PIS","COFINS"],ret=["PIS retido","COFINS retido","CSLL retida","Base IRRF","IRRF","Base Previdência","Previdência retida"];
 for(const [id,names,stored] of [["nfTaxes",taxes,d.tributosInformados],["nfRetentions",ret,d.retencoesInformadas]]){let old={};try{old=JSON.parse(stored||"{}");}catch{}$(id).innerHTML=names.map(name=>'<label class="fv-field"><span>'+esc(name)+' (R$)</span><input data-nf-tax="'+esc(name)+'" value="'+esc(old?.[name]??"")+'"></label>').join("");}
 if(defaultsForNew?.nfe?.abrirRetencoes)$("nfRetentions")?.closest("details")?.setAttribute("open","");
 const sync=()=>{const production=el.elements.ambiente.value==="producao"&&el.elements.tipo.value!=="Serviço"&&el.elements.tipo.value!=="Entrada"&&el.elements.tipoSaida.value!=="DANFE";if(!raw?.reservado){el.elements.serie.value=production?"1":el.elements.ambiente.value==="homologacao"&&el.elements.tipo.value!=="Serviço"?"888":"";el.elements.numero.value=production&&proximaSerie1()?String(proximaSerie1()).padStart(6,"0"):"";}};
 for(const k of ["ambiente","tipoSaida","tipo"])el.elements[k].addEventListener("change",sync);
 if(!raw&&!serviceNote){let previous=tp;el.elements.tipo.addEventListener("change",()=>{const nature=el.elements.natureza,current=el.elements.tipo.value;if(!nature.value.trim()||nature.value===natureDefault(previous,defaultsForNew))nature.value=natureDefault(current,defaultsForNew);previous=current;});}
 if(isNew)sync();else if(raw?.reservado)el.elements.numero.value=String(raw.reservado).padStart(6,"0");nfTotals();$("dialog").scrollTop=0;
 if(!serviceNote)el.fiscalNatureza=window.RodrinoxNaturezaVinculo.attach({form:el,api,saved:d,items:nfItems,replaceItems:items=>{$("nfItems").replaceChildren();items.forEach(nfAddItem);},changed:nfTotals,useDefault:!raw?.id});
}
function nfAddPayment(item={}){const tr=document.createElement("tr");tr.innerHTML=["dias","data","valor","forma","observacao"].map(k=>k==="forma"?'<td><select data-nf-pay="forma" aria-label="Forma de pagamento da parcela">'+nfPaymentOptionMarkup(item.forma||"",false)+'</select></td>':'<td><input data-nf-pay="'+k+'" type="'+(k==="data"?"date":"text")+'" aria-label="'+k+'" value="'+esc(item[k]??"")+'"></td>').join("")+'<td><button type="button" data-nf-remove-pay>×</button></td>';$("nfPayments").append(tr);}
function nfContext(){const f=$("nfManual");return {tipo:f?.elements.tipo.value||"Venda",natureza:f?.elements.natureza.value||"",cliente:f?.elements.cliente.value||"",documento:f?.elements.documento.value||""};}
function nfAddItem(item={}){
 const tr=window.RodrinoxFiscalItems.append($("nfItems"),item,{api,changed:nfTotals,context:nfContext});nfTotals();return tr;
}
function nfItems(){return window.RodrinoxFiscalItems.items($("nfItems"));}
const nfNum=(s,precision=4)=>window.RodrinoxFiscalItemModel.number(s,precision);
function nfTotals(){
 if(!$("nfItems"))return;
 const f=$("nfManual"),items=nfItems(),extra=Object.fromEntries(["frete","seguro","outras","desconto"].map(k=>[k,f.elements[k].value]));
 for(const tr of $("nfItems").querySelectorAll("tr.nfi-row"))window.RodrinoxFiscalItems.update(tr);
 const value=window.RodrinoxFiscalItemModel.totals(items,extra);if($("nfLegacyText")?.value.trim())value.valid=false;
 $("nfSubtotal").value=value.valid?money(value.gross/100):"—";
 $("nfTotal").value=value.valid?money(value.total/100):"—";
 const details=$("nfItemAdjustments");if(details)details.textContent=value.valid&&(value.freight||value.discount||value.expenses)?"Ajustes dos itens incluídos no total: frete "+money(value.freight/100)+" · outras despesas "+money(value.expenses/100)+" · descontos "+money(value.discount/100):"";
}

let nfLookups={clients:[],products:[]};
let nfSearchTimer,nfSearchSeq=0,nfBrowseSeq=0,nfCatalogPage=1,nfCatalogRows=[],nfCatalogForm=null,nfSuggestForm=null,nfSuggestIndex=-1;
const catalogPath=(term,page=1,size=25)=>"/fiscal/central/catalogo-produtos?busca="+encodeURIComponent(term)+"&pagina="+page+"&limite="+size;
function nfHideSuggestions(){clearTimeout(nfSearchTimer);nfSearchSeq++;const box=$("nfProducts"),input=$("nfProductQuery");if(box){box.hidden=true;box.replaceChildren();}if(input){input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");}nfSuggestIndex=-1;}
function nfBalance(p){return (p.depositos||[]).map(x=>(x.deposito||"Depósito")+": "+(x.saldo===""?"não informado":x.saldo)).join(" · ")||"Sem saldo vinculado";}
function nfPrice(p){return p.preco===""||p.preco==null?"Não informado":Number.isFinite(nfNum(p.preco,10))?money(nfNum(p.preco,10)):String(p.preco);}
function nfSelectProduct(p,form){
 if(!p||form!==$("nfManual")||!$("dialog").open)return;
 nfAddItem({productId:String(p.id),codigoVinculado:p.codigo||"",descricao:p.nome||"",codigo:p.codigo||"",unidade:p.unidade||"",quantidade:"1",preco:p.preco??"",ncm:p.ncm||"",cest:p.cest||"",origem:p.origem||""});
 nfHideSuggestions();$("nfProductQuery").value="";if($("nfCatalog").open)$("nfCatalog").close();
 $("nfProductQuery").focus({preventScroll:true});
}
async function nfSuggest(){
 const input=$("nfProductQuery"),box=$("nfProducts"),form=$("nfManual");if(!input||!box||!form)return;
 const term=input.value.trim();if(!term){nfHideSuggestions();return;}
 const seq=++nfSearchSeq;nfSuggestForm=form;box.hidden=false;box.textContent="Consultando estoque…";input.setAttribute("aria-expanded","true");
 try{
  const result=await api(catalogPath(term,1,8));
  if(seq!==nfSearchSeq||form!==$("nfManual")||input.value.trim()!==term||!$("dialog").open)return;
  nfLookups.products=result.registros||[];nfSuggestIndex=-1;
  box.innerHTML=nfLookups.products.map((p,i)=>'<button type="button" role="option" aria-selected="false" id="nfSuggestion'+i+'" data-nf-pick="products" data-index="'+i+'"><strong>'+esc(p.nome||"Sem descrição")+'</strong><small>'+esc([p.codigo||"Sem código",p.unidade,nfPrice(p)].filter(Boolean).join(" · "))+'</small></button>').join("")+'<button type="button" class="nf-show-all" data-nf-product>'+ (nfLookups.products.length?"Consultar catálogo completo ("+Number(result.total)+")":"Nenhum resultado. Consultar todos os produtos")+'</button>';
 }catch(e){if(seq===nfSearchSeq&&form===$("nfManual"))box.innerHTML='<p>'+esc(e.message)+'</p><button type="button" data-nf-product>Consultar catálogo completo</button>';}
}
async function nfBrowse(page=1){
 const dialog=$("nfCatalog"),term=$("nfCatalogQuery").value.trim(),seq=++nfBrowseSeq;nfCatalogPage=page;$("nfCatalogStatus").textContent="Consultando produtos…";$("nfCatalogRows").replaceChildren();$("nfCatalogPrev").disabled=true;$("nfCatalogNext").disabled=true;
 try{const result=await api(catalogPath(term,page,25));if(seq!==nfBrowseSeq||!dialog.open||nfCatalogForm!==$("nfManual"))return;
 nfCatalogRows=result.registros||[];const total=Number(result.total)||0,pages=Math.max(1,Math.ceil(total/25));
 if(page>pages){await nfBrowse(pages);return;}
 $("nfCatalogStatus").textContent=total.toLocaleString("pt-BR")+" produtos · Página "+page+" de "+pages;
 $("nfCatalogRows").innerHTML=nfCatalogRows.map((p,i)=>'<tr><td>'+esc(p.codigo||"—")+'</td><td><strong>'+esc(p.nome||"Sem descrição")+'</strong>'+(p.situacao?'<small>'+esc(p.situacao)+'</small>':"")+'</td><td>'+esc(p.unidade||"—")+'</td><td>'+esc(nfBalance(p))+'</td><td>'+esc(nfPrice(p))+'</td><td>'+esc(p.ncm||"—")+'</td><td><button type="button" data-nf-catalog-pick="'+i+'">Selecionar</button></td></tr>').join("")||'<tr><td colspan="7">Nenhum produto encontrado. Limpe a pesquisa para consultar todos.</td></tr>';
 $("nfCatalogPrev").disabled=page<=1;$("nfCatalogNext").disabled=page>=pages;
 }catch(e){if(seq===nfBrowseSeq)$("nfCatalogStatus").textContent=e.message;}
}
function nfOpenCatalog(){
 const form=$("nfManual");if(!form)return;nfHideSuggestions();nfCatalogForm=form;nfCatalogRows=[];$("nfCatalogQuery").value="";$("nfCatalog").showModal();$("nfCatalogQuery").focus();nfBrowse(1);
}

async function nfLookup(type){const form=$("nfManual");if(!form)return;const term=type==="clients"?(form.elements.cliente.value||form.elements.documento.value).trim():$("nfProductQuery").value.trim();if(!term)throw Error("Informe um termo de pesquisa.");const path=type==="clients"?"/clientes?busca=":"/equipamentos/produtos?busca=";const res=await fetch("/colaborador/api/oficina"+path+encodeURIComponent(term),{credentials:"same-origin",cache:"no-store"});const x=await res.json();if(!res.ok)throw Error(x.erro||"Consulta indisponível.");if(form!==$("nfManual"))return;const list=Array.isArray(x)?x:x.registros||[];nfLookups[type]=list;$(type==="clients"?"nfClients":"nfProducts").innerHTML=list.map((p,i)=>'<button type="button" data-nf-pick="'+type+'" data-index="'+i+'">'+esc([p.codigo,p.nome||p.razaoSocial,p.documento||p.cnpj].filter(Boolean).join(" · "))+'</button>').join("")||'<p>Nenhum registro encontrado.</p>';}
async function nfBuscarIbge(){
 const form=$("nfManual");if(!form)return;
 const status=$("nfIbgeStatus");
 const cep=String(form.elements.cep.value||"").replace(/\D/g,"");
 if(!/^\d{8}$/.test(cep)){if(status)status.textContent="Informe um CEP de 8 dígitos do destinatário.";form.elements.cep.focus();return;}
 const previous={cep:form.elements.cep.value,uf:form.elements.uf.value,cidade:form.elements.municipio.value};
 const button=form.querySelector("[data-nf-ibge]");if(button)button.disabled=true;if(status)status.textContent="Consultando município e código IBGE do CEP…";
 try{
  const data=await api("/fiscal/central/cep-ibge?cep="+encodeURIComponent(cep));
  if(data.erro||!/^[0-9]{7}$/.test(String(data.ibge||""))||!/^[A-Z]{2}$/.test(String(data.uf||""))||!data.localidade)throw Error("O CEP não retornou um município e código IBGE válidos.");
  if(form!==$("nfManual")||form.elements.cep.value!==previous.cep||form.elements.uf.value!==previous.uf||form.elements.municipio.value!==previous.cidade)return;
  if(previous.uf&&previous.uf!==data.uf)throw Error("A UF cadastrada ("+previous.uf+") difere da UF do CEP ("+data.uf+"). Confira o endereço.");
  if(previous.cidade&&normalize(previous.cidade.trim())!==normalize(String(data.localidade).trim()))throw Error("O município cadastrado ("+previous.cidade+") difere do município do CEP ("+data.localidade+"). Confira o endereço.");
  if(!previous.uf)form.elements.uf.value=data.uf;
  if(!previous.cidade)form.elements.municipio.value=data.localidade;
  form.elements.codigoMunicipio.value=String(data.ibge);
  if(status)status.textContent="Código IBGE "+data.ibge+" — "+data.localidade+"/"+data.uf+". Confira o endereço antes de salvar.";
 }catch(e){if(status&&form===$("nfManual"))status.textContent=e.message+" Você pode informar o código IBGE manualmente.";}
 finally{if(button?.isConnected)button.disabled=false;}
}
async function nfPick(type,i){const p=nfLookups[type]?.[i],form=$("nfManual");if(!p||!form)return;if(type==="products"){if(nfSuggestForm===form)nfSelectProduct(p,form);return;}
 const res=await fetch("/colaborador/api/oficina/clientes/"+encodeURIComponent(p.id),{credentials:"same-origin",cache:"no-store"}),d=await res.json();if(!res.ok)throw Error(d.erro||"Cliente indisponível.");if(form!==$("nfManual"))return;const map={cliente:d.nome,documento:d.documento||d.cnpj||d.cpf,ie:d.ie,cep:d.cep,uf:d.uf,municipio:d.cidade,bairro:d.bairro,endereco:d.endereco,numeroEndereco:d.numero,complemento:d.complemento,fone:d.telefone||d.celular,email:d.email,codigoMunicipio:d.codigoMunicipio||d.codigo_ibge||d.ibge||""};for(const [k,v] of Object.entries(map))if(v!=null)form.elements[k].value=String(v);$("nfClients").replaceChildren();}
async function include(){
 if(tab==="nfse"&&env==="producao")return service();
 if(tab==="nfe"){fiscalSettings=await api(fiscalSettingsPath);if(env==="producao"&&!proximaSerie1())await refresh();}manual();}
function fiscalAlternatives(){
 modal("Outras formas de inclusão",'<div class="actions">'+(tab==="nfe"?(env==="homologacao"?'<button data-do="vendaModelo">Gerar NF-e de teste pelo produto cadastrado</button><button data-do="testform">Importar XML de homologação</button>':'<button data-do="xmlprod">Importar XML de produção para revisão</button><button data-do="model">Preparar venda a partir de nota anterior</button>'):'<button data-do="service">NFS-e · fluxo municipal</button><button data-do="avulsa">RPS avulso</button>')+'</div>');
}
const certFields=()=>'<div class="formgrid"><label>Certificado A1 (.pfx / .p12)<input type="file" name="certificado" accept=".pfx,.p12"></label><label>Senha do A1<input type="password" name="senha" autocomplete="off"></label></div>';
function digitalCertificate(){window.RodrinoxCertificado.open({api});return;

 modal("Certificado digital",'<p class="note">Confira o certificado A1 utilizado para assinar as notas fiscais da empresa.</p><form data-form="digitalCertificate">'+select("ambiente","Ambiente do teste",[["producao","Produção"],["homologacao","Homologação"]],env)+certFields()+'<p class="config-fiscal-footnote">Para testar o certificado já configurado no portal, deixe arquivo e senha em branco. Um arquivo selecionado nesta janela é utilizado somente neste teste.</p><p class="config-fiscal-footnote">O teste consulta a conexão com a SEFAZ-SP e não emite notas fiscais.</p><p id="digitalCertificateResult" class="note" role="status" aria-live="polite" hidden></p><div class="formactions"><button type="button" data-fv-close>Fechar</button><button class="primary" type="submit">Testar certificado</button></div></form>');
}
function testForm(){
 modal("Homologação de NF-e · SEFAZ-SP",'<p class="note">Sem valor fiscal. Se o A1 já estiver configurado no servidor, os campos de certificado e senha podem ficar vazios. Use somente XML sem assinatura com tpAmb=2.</p><form data-form="test">'+certFields()+'<label>XML próprio de homologação<input name="nota" type="file" accept=".xml"></label>'+select("rascunho","Ou rascunho salvo",[["","Selecione"],...data.drafts.map(x=>[x.id,"Série 888 · Nº "+x.id])])+'<div class="formactions"><button type="button" data-do="generate">Gerar rascunho de teste padrão</button><button name="op" value="status">Testar certificado</button><button class="primary" name="op" value="autorizar">Autorizar NF-e de teste</button></div></form>');
}
function productionStatus(){
 if(tab!=="nfe"||env!=="producao")return;
 modal("Testar conexão · SEFAZ-SP produção",'<p class="note">Consulta ao serviço de status no ambiente de produção (tpAmb=1). Não transmite NF-e, não reserva número e não movimenta estoque ou financeiro.</p><form data-form="prodStatus">'+certFields()+'<div class="formactions"><button class="primary" type="submit">Consultar disponibilidade da SEFAZ</button></div><p id="prodStatusResult" class="note" role="status" hidden></p></form>');
}
function xmlProd(xml="",prep=null){
 if(prep){const row=rows().find(x=>x.source==="pre"&&String(x.raw.id)===String(prep.id));if(row)directSend([row]);return;}
 const d=prep?.dados||{};
 const summary=prep?'<div class="nf-production-steps"><b>1 · Pré-cadastro salvo e número reservado</b><strong>2 · Vincular XML fiscal</strong><span>3 · Revisar e confirmar envio à SEFAZ</span></div><p><b>NF-e nº '+esc(prep.reservado)+' / série 1</b> · '+esc(d.cliente||"")+' · '+esc(d.documento||"")+'</p>':"";
 modal(prep?"Preparar NF-e reservada para envio":"Preparar NF-e de produção",summary+'<p class="note warning">Utilize o XML fiscal completo da operação real, sem assinatura, modelo 55 e tpAmb=1. '+(prep?'Ele precisa corresponder ao destinatário e ao número reservado deste pré-cadastro. A ficha salva ainda não é um XML fiscal; a geração automática dos tributos e do XML a partir da ficha não está habilitada.':'Confira a numeração e os dados fiscais.')+' Nenhuma nota será transmitida neste passo.</p><form data-form="xmlprod" data-prep="'+esc(prep?.id||"")+'"><label>Arquivo XML<input type="file" name="nota" accept=".xml,application/xml,text/xml"></label>'+area("xml","Ou XML completo para revisão",xml)+(prep?'<label><span><input type="checkbox" name="conferirXml" required> Conferi os itens, destinatário, valores, CFOP, tributos e número do XML com a ficha salva.</span></label>':"")+'<div class="formactions">'+(prep?'<button type="button" data-fv-edit="pre:'+esc(prep.id)+'">Revisar pré-cadastro</button>':"")+'<button class="primary">'+(prep?"Vincular XML e preparar envio":"Salvar rascunho fiscal")+'</button></div></form>');
}
function model(row){
 modal("Preparar venda a partir de NF-e anterior",'<p class="note">Reutiliza os dados da venda arquivada para revisão. Não use para remessa, retorno ou devolução sem revisar o XML e as regras fiscais.</p><form data-form="model"><div class="formgrid">'+input("serieOrigem","Série original",row?.serie??"","number",true)+input("numeroOrigem","Número original",row?.numero??"","number",true)+input("serie","Série nova","1","number",true)+input("numero","Número novo (conferir última emissão)",proximaSerie1(),"number",true)+select("frete","Frete",[["","Selecione"],["9","Sem transporte"],["0","Remetente"],["1","Destinatário"],["2","Terceiros"],["3","Próprio remetente"],["4","Próprio destinatário"]])+select("pagamento","Pagamento",[["","Selecione"],["01","Dinheiro"],["15","Boleto"],["16","Depósito"],["17","PIX"],["18","Transferência"],["90","Sem pagamento"]])+area("complemento","Informações complementares")+'</div><div class="formactions"><button class="primary">Preparar XML</button></div></form>');
}
function osFrame(id){
 modal("Documentos fiscais da oficina",'<p class="note">Fluxo oficial da OS, na mesma página. O documento permanece ligado à ordem de serviço.</p><iframe class="osframe" title="Documentos fiscais da oficina" src="'+(id?"/colaborador/oficina/ordens.html?aba=financeiro&os="+encodeURIComponent(id):"/colaborador/oficina/index.html?modulo=emissao-notas&classic=1")+'"></iframe>');
}
function service(){
 if(env==="producao"){modal("NFS-e · emissão em produção",'<p class="note">Para uma nova OS, abra o título em Contas a Receber e escolha “Emitir nota fiscal de serviço”. A solicitação volta para conferência antes do envio. Se a OS já está na lista, utilize o registro existente.</p><div class="nfse-acoes"><a href="/colaborador/oficina/contas-receber.html">Escolher OS em Contas a Receber</a><button data-fv-close>Voltar à lista</button></div><p class="note">A emissão avulsa em produção permanece bloqueada.</p><div class="actions"><button data-do="avulsa">Preparar RPS avulso</button><button data-do="os">Documentos da ordem de serviço</button></div>');return;}
 modal("NFS-e · teste GissOnline",'<p class="note">Homologação: rotina de teste existente, RPS de R$ 1,00 por soldagem. Não é uma nota de serviço real.</p><form data-form="giss">'+certFields()+'<div class="formgrid">'+input("im","Inscrição municipal",data.nfse?.im||"")+'</div><div class="formactions"><button name="op" value="conexao">Testar conexão</button><button name="op" value="enviar" class="primary">Enviar RPS de teste</button><button name="op" value="consultar">Consultar lote</button></div></form>');
}
function avulsa(){
 modal("NFS-e avulsa · "+(env==="homologacao"?"homologação":"pré-cadastro de produção"),'<p class="note">Importe um lote GissOnline 2.04 de um único RPS, sem assinatura. Em teste, utilize a série HMA e a descrição SEM VALOR FISCAL. Produção permanece bloqueada para transmissão avulsa.</p><form data-form="avulsa" data-amb="'+(env==="homologacao"?"2":"1")+'"><label>XML do RPS<input name="original" type="file" accept=".xml" required></label><label><span><input name="confirmar" type="checkbox" required> Conferi tomador, prestador, serviço, tributos e número do RPS.</span></label><div class="formactions"><button class="primary">Salvar RPS avulso</button></div></form>');
}
function avulsaOperar(row,op){
 modal("NFS-e avulsa · "+(op==="enviar"?"enviar teste":"consultar lote"),'<p class="note">Somente homologação municipal. O mesmo RPS será utilizado em consultas.</p><form data-form="avulsaOperar" data-id="'+esc(row.raw.id)+'" data-op="'+op+'">'+certFields()+'<div class="formactions"><button class="primary">Confirmar operação</button></div></form>');
}
async function salesQueue(){
 const rows=await api("/fiscal/central/vendas");
 modal("Pedidos concluídos · fila de faturamento",'<p class="note warning">Pedidos de fabricação concluídos sem OS vinculada. A conclusão não prova que o pedido ainda não foi faturado. Confira o histórico antes de preparar a nota. Nenhuma NF-e será transmitida automaticamente.</p><div class="actions">'+(rows.map(x=>'<p><b>Pedido '+esc(x.numero)+'</b> · '+esc(x.restaurante)+' · '+esc(x.cnpj)+'<br>'+(x.preparacao?'Pré-cadastro '+esc(x.preparacao)+' já criado':'<button data-sale="'+esc(x.id)+'">Preparar nota</button>')+'</p>').join("")||'<p>Nenhum pedido elegível nesta consulta.</p>')+'</div>');
}
async function consultarNfseSelecionadas(items){
 if(locked)return;
 if(items.some(x=>x.raw.estado!=="Em processamento"||!x.raw.temGiss))
  throw Error("Selecione somente NFS-e em processamento no GissOnline.");
 locked=true;
 $("notice").textContent="Consultando o GissOnline sem retransmitir o RPS…";
 let result;
 try{
  result=await api("/fiscal/central/nfse-lote/consultar",{documentos:items.map(x=>Number(x.raw.id))});
 }finally{locked=false;}
 await refresh();
 modal("Consulta de NFS-e · GissOnline",result.resultados.map(x=>
  '<p class="note">OS RX-'+esc(String(x.os||"").padStart(6,"0"))+' · '+esc(x.estado||"Falha na consulta")+
  ' · '+esc(x.mensagem||x.erro||"")+'</p>').join(""));
}
function batch(op){
 if(tab==="nfe"&&env==="producao"&&op==="autorizar"){
  if(locked){$("notice").textContent="Aguarde a consulta atual terminar antes de operar.";return;}
  const items=selRows(),flow=productionSelection(items);
  if(flow.mode!=="send"){$("notice").textContent=flow.hint;return;}
  directSend(items);return;
 }
 if(tab==="nfse"){
  const chosen=selRows(),selectedOs=chosen.filter(x=>x.source==="os"&&x.raw?.tipo==="NFS-e");
  if(selectedOs.length>=1&&selectedOs.length===chosen.length){
    if(op==="consultar"&&selectedOs.every(x=>x.oficial)){
     modal("NFS-e · Documentos oficiais",selectedOs.map(x=>resumoNfse(x)+nfseControles(x)).join(""));return;
    }
    if(op==="consultar"&&selectedOs.some(x=>x.raw.estado==="Em processamento")){
     void consultarNfseSelecionadas(selectedOs).catch(error);return;
    }
    void nfseBatchReview(selectedOs).catch(error);return;
  }
  const row=chosen.find(x=>x.source==="avulsa"&&x.raw.ambiente==="2");if(row){avulsaOperar(row,op==="consultar"?"consultar":"enviar");return;}service();return;
 }
 const list=selRows().filter(x=>env==="producao"?x.source==="prod"&&(op==="consultar"||["rascunho","rejeitada"].includes(x.state)):x.source==="draft");
 if(!list.length){if(env==="homologacao")testForm();return;}
 if(env==="homologacao"&&op==="consultar"){testForm();return;}
 modal(op==="consultar"?"Consultar situação fiscal":"Enviar notas selecionadas",'<p class="note '+(env==="producao"&&op==="autorizar"?"warning":"")+'">'+(env==="producao"&&op==="autorizar"?"ATENÇÃO: produção, com valor fiscal. A transmissão será sequencial. Confira destinatários, valores e numeração.":"Ambiente: "+esc(env))+'</p><div>'+list.map(x=>'<p>'+esc(x.numero)+" / "+esc(x.serie)+" · "+esc(x.name)+" · "+money(x.amount)+'</p>').join("")+'</div><form data-form="batch" data-op="'+op+'" data-env="'+env+'">'+certFields()+(env==="producao"&&op==="autorizar"?'<label><span><input type="checkbox" name="confirmar" required> Confirmo que são operações reais conferidas e autorizo a transmissão.</span></label>':"")+'<div class="formactions"><button class="primary">'+(op==="consultar"?"Consultar selecionadas":"Confirmar envio")+'</button></div><div id="batchResult" role="status"></div></form>');
}
async function nfseBatchConfig(){
 if(!fiscalAccess.administrar)throw Error("Somente administradores podem alterar a configuração fiscal da NFS-e.");
 fiscalSettings=await api(fiscalSettingsPath);
 let cert={configurado:false,armazenamentoDisponivel:false},sug={serieRps:"",proximoRps:"",origem:"configuracao"};
 try{cert=await api("/fiscal/central/certificado-digital");}catch{}
 try{sug=await api("/fiscal/central/nfse-lote/sugestoes",{});}catch{}
 const n=fiscalSettings.dados.nfse||{},serieRps=n.serieRps||sug.serieRps||"",proximoRps=n.proximoRps||sug.proximoRps||"";
 modal("Configurar emissão automática de NFS-e",
  '<p class="note">Defina o provedor correto antes de transmitir. Jundiaí mantém o GissOnline para contribuintes que continuam no emissor municipal; empresas obrigadas ao padrão nacional devem usar o provedor Nacional.</p>'+
  '<p class="note '+(cert.configurado?"":"warning")+'">Certificado A1 do servidor: <b>'+(cert.configurado?"configurado":"não configurado")+'</b>'+(cert.configurado&&cert.certificado?.validoAte?" · válido até "+esc(cert.certificado.validoAte):"")+'.</p>'+
  '<form data-form="nfseBatchConfig" data-version="'+esc(fiscalSettings.versao)+'"><div class="formgrid">'+
  select("provedor","Provedor NFS-e",[["","Selecione"],["giss","GissOnline · Jundiaí"],["nacional","Emissor Nacional NFS-e"]],n.provedor||"")+
  select("regime","Regime da empresa",[["","Selecione"],["normal","Regime normal"],["presumido","Lucro presumido"],["real","Lucro real"],["simples","Simples Nacional"],["mei","MEI"]],n.regime||"")+
  input("inscricaoMunicipal","Inscrição municipal",n.inscricaoMunicipal||"","text",true)+
  input("serieRps","Série do RPS",serieRps,"text",true)+
  input("proximoRps","Próximo RPS disponível",proximoRps,"text",true)+
  input("loteMaximo","Máximo por lote",String(n.loteMaximo||100),"number",true)+
  input("itemListaServico","Item LC 116 / RPS",n.itemListaServico||"14.05","text",true)+
  input("codigoTributacaoMunicipio","Código tributação municipal",n.codigoTributacaoMunicipio||"449","text",true)+
  input("codigoNbs","Código NBS do RPS (9 dígitos)",n.codigoNbs||"120029000","text",true)+
  input("aliquotaIss","Alíquota ISS (%)",n.aliquotaIss||"4.00","text",true)+'<p class="note">No XML do RPS, 4% é transmitido como <b>0.0400</b>. O campo acima permanece em percentual para facilitar a conferência.</p>'+
  '</div><label>Ambiente<select name="ambiente"><option value="producao" '+((n.ambiente||"producao")==="producao"?"selected":"")+'>Produção</option><option value="homologacao" '+(n.ambiente==="homologacao"?"selected":"")+'>Homologação</option></select></label>'+
  '<p class="note">Rodrinox: provedor <b>GissOnline</b>, regime <b>não-Simples</b> e IM <b>'+esc(n.inscricaoMunicipal||"168294")+'</b>. '+(sug.origem==="historico-giss"?"A série e o próximo RPS foram sugeridos pelo histórico Giss.":"Confira série e próximo RPS antes da primeira emissão real.")+'</p>'+
  '<p class="note warning">O portal não deve receber senha do Giss em texto no código. Certificado e credenciais devem ficar somente no armazenamento protegido/variáveis da hospedagem.</p>'+
  '<p id="nfseConfigTestResult" class="note" role="status"></p>'+
  '<div class="formactions"><button type="button" data-config-fiscal="certificado">Gerenciar certificado A1</button><button type="button" data-nfse-test="1">Testar configuração salva</button><button class="primary" type="submit">Salvar configuração NFS-e</button><button type="button" data-fv-close>Cancelar</button></div></form>');
}
async function nfseBatchReview(items){
 const rows=items.slice(0,100),ids=rows.map(x=>Number(x.raw?.id)).filter(Number.isSafeInteger);
 if(!ids.length)throw Error("Nenhum rascunho NFS-e válido foi selecionado.");
 const ctx=await api("/fiscal/central/nfse-lote/contexto",{documentos:ids}),cfg=ctx.configuracao||{};
 const ready=rows.filter(x=>["rascunho","rejeitada"].includes(x.state)&&x.raw?.solicitacao?.origem==="contas-receber");
 const pend=rows.filter(x=>!ready.includes(x));
 const gissReady=cfg.provedor==="giss"&&cfg.ambiente==="producao"&&cfg.certificado&&cfg.inscricaoMunicipal&&cfg.serieRps&&cfg.proximoRps&&!["simples","mei"].includes(cfg.regime);
 const nacional=cfg.provedor==="nacional";
 const status=!cfg.provedor?"Provedor NFS-e não configurado.":nacional?"Provedor Nacional selecionado. A integração automática nacional ainda precisa do conector DPS/Sefin Nacional.":gissReady?"GissOnline configurado para emissão em produção.":(!cfg.serieRps||!cfg.proximoRps)?"GissOnline identificado. Confira a série e o próximo RPS para liberar a emissão.":"Configuração Giss incompleta ou incompatível com o regime.";
 modal("Lote de NFS-e · validação antes da emissão",
  '<p class="note"><b>'+ready.length+' de '+rows.length+' documento(s) preparado(s)</b>. O lote permanece vinculado às OS e nenhuma nota é transmitida sem confirmação.</p>'+
  '<p class="note '+(gissReady?"":"warning")+'">'+esc(status)+'</p>'+
  '<p class="note">Certificado A1: <b>'+(cfg.certificado?"configurado":"não configurado")+'</b> · Provedor: <b>'+esc(cfg.provedor||"não definido")+'</b> · Regime: <b>'+esc(cfg.regime||"não definido")+'</b>.</p>'+
  (pend.length?'<p class="note warning">'+pend.length+' documento(s) precisam de revisão antes da emissão.</p>':"")+
  '<div class="actions">'+rows.map(x=>'<p><b>OS RX-'+esc(String(x.raw.os).padStart(6,"0"))+'</b> · '+esc(x.name||"—")+' · '+money(x.amount)+' · '+esc(label(x.state))+'</p>').join("")+'</div>'+
  (gissReady&&ready.length===rows.length?
   '<form data-form="nfseBatchEmit" data-docs="'+esc(ids.join(","))+'"><label><span><input type="checkbox" name="confirmar" required> Conferi o lote e autorizo a emissão real de '+rows.length+' NFS-e em produção.</span></label><div class="formactions"><button class="primary" type="submit">Emitir '+rows.length+' NFS-e agora</button><button type="button" data-nfse-config="1">Configuração NFS-e</button><button type="button" data-fv-close>Cancelar</button></div><div id="nfseBatchResult" role="status"></div></form>'
   :'<div class="formactions"><button type="button" data-nfse-config="1">Configurar emissão automática</button><button type="button" data-os="'+esc(ready[0]?.raw?.os||"")+'">Abrir primeira OS para conferência</button><button type="button" data-fv-close>Fechar</button></div>'));
}
function directSend(items){
 const flow=productionSelection(items);if(flow.mode!=="send"){$("notice").textContent=flow.hint;return;}
 const current=row=>rows().find(x=>x.id===row.id||row.key&&x.key===row.key)||row;
 return window.RodrinoxNFeEnvio.open({items,api,onRefresh:refresh,onView:row=>info(current(row)),onEdit:row=>manual(current(row)),onEmail:row=>mailFiscal(current(row)),onConfig:()=>openFiscalConfig("nfe"),onError:error});
}
function reopenFiscal(row){
 if(row?.source!=="prod"||row.raw?.fichaEditavel!==true||row.protocol||!["rascunho","rejeitada"].includes(row.state)){error(Error("Esta nota não está disponível para reabrir a ficha. Atualize sua situação fiscal."));return;}
 modal("Revisar dados da NF-e",'<p class="note">A ficha da NF-e <b>'+esc(row.numero)+' / série '+esc(row.serie)+'</b> será reaberta para edição. O número reservado será mantido. Depois de salvar as alterações, confira a nota e solicite o envio novamente.</p><p><b>'+esc(row.name)+'</b> · '+money(row.amount)+'</p><form data-form="fiscalReopen" data-row="'+esc(row.id)+'" data-hash="'+esc(row.raw.hash)+'"><div class="formactions"><button type="button" data-fv-close>Cancelar</button><button type="submit" class="primary">Reabrir ficha para edição</button></div></form>');
}
async function reconcile(row,step){
 const d=data.os.find(x=>x.chave&&x.chave===row.key&&["NF-e","Retorno"].includes(x.tipo));
 if(!d)return null;
 const r=await fetch("/colaborador/api/oficina/ordens/"+encodeURIComponent(d.os)+"/"+step,{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:JSON.stringify({chave:crypto.randomUUID(),doc:String(d.id),chaveFiscal:row.key})});
 const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.erro||"Conciliação fiscal da OS indisponível.");return v;
}
function danfeLink(row){
 if(row?.oficial)return row.oficial+"/pdf";
 if(row?.external&&row.source==="os")return externalPath(row.raw)+"pdf";
 if(!row?.protocol||!["archive","prod","test"].includes(row.source))return "";
 const origem=row.source==="archive"?"arquivo":row.source;
 const id=row.source==="archive"?row.raw?.arquivo:row.key;
 if(row.source==="archive"&&!/^[1-9]\d{0,15}$/.test(String(id??"")))return "";
 return root+"/fiscal/central/danfe/"+origem+"/"+encodeURIComponent(id);
}
function danfeSelected(){if(selRows().length===1&&selRows()[0].oficial)return pdfFiscal(selRows()[0]);const items=selRows().filter(x=>danfeLink(x));if(!items.length){printSelected();return;}modal("DANFE e documentos auxiliares",'<p class="note">O PDF original é utilizado quando disponível no histórico. Novos PDFs gerados pelo portal são modelos de conferência até a validação do leiaute fiscal. Rascunhos não possuem DANFE.</p><div class="actions">'+items.map(x=>'<a href="'+esc(danfeLink(x))+'">Baixar PDF · NF-e '+esc(x.numero)+' / '+esc(x.serie)+'</a>').join("")+'</div><div class="formactions"><button data-do="espelho">Imprimir espelho</button></div>');}
let vendaSource=null;
function vendaModelo(row){
 vendaSource=null;
 modal("Gerar NF-e pelo cadastro · homologação",'<p class="note">Venda de teste com um único SKU, destinatário e perfil tributário da NF-e anterior. O portal consulta o cadastro mestre e recusa divergências ou tributação não contemplada.</p><form data-form="vendaModelo">'+input("chave","Chave da NF-e autorizada de referência",row?.key||"")+'<label>Ou XML autorizado original (.xml)<input type="file" name="original" accept=".xml"></label><div class="formactions"><button class="primary">Consultar produto e modelo fiscal</button></div></form>');
}
function vendaGerar(r){
 const p=r.produto,ref=r.ref;
 modal("Conferir venda de homologação",'<p class="note warning">Perfil fiscal restrito ao modelo anterior. Nenhuma transmissão nem alteração do cadastro será efetuada. Confira os códigos e a operação com a contabilidade.</p><form data-form="vendaGerar"><div class="formgrid">'+input("sku","SKU",ref.sku,"text",true)+input("documento","CPF/CNPJ do destinatário original",ref.documento,"text",true)+input("quantidade","Quantidade",String(Number(ref.quantidade)),"text",true)+input("preco","Preço por unidade (R$)",p.preco||String(Number(ref.preco)),"text",true)+'</div><p><b>Produto:</b> '+esc(p.nome)+' · '+esc(p.unidade)+'<br><b>Cliente:</b> '+esc(ref.cliente)+' · '+esc(ref.uf)+'<br><b>NCM:</b> '+esc(p.ncm||"Não cadastrado")+" / referência "+esc(ref.ncm)+'<br><b>CEST:</b> '+esc(p.cest||"Não cadastrado")+" / referência "+esc(ref.cest)+'<br><b>CFOP do modelo:</b> '+esc(ref.cfop)+'</p><label><span><input name="confirmar" type="checkbox" required> Conferi o modelo fiscal e o vínculo com o produto.</span></label><div class="formactions"><button class="primary">Gerar XML de homologação</button></div></form>');
}
async function eventos(row,tipoInicial="110111"){
 if(!row?.key)throw Error("Selecione uma NF-e própria autorizada.");
 const items=await api("/fiscal/central/eventos?chave="+encodeURIComponent(row.key));
 const ambient=row.source==="test"?"2":"1";
 const busyEvent=items.find(x=>["rascunho","enviando","incerto"].includes(x.estado));
 const cancel=items.find(x=>x.tipo==="110111"&&x.estado==="registrado");
 const details=items.length?items.map(x=>{
   const sendable=x.estado==="rascunho"&&(x.tipo==="110111"||x.ambiente==="2");
   const consultable=x.tipo==="110111"&&x.ambiente==="1"&&["rascunho","enviando","incerto","rejeitado"].includes(x.estado);
   return '<p><strong>'+esc(x.tipo==="110111"?"Cancelamento":"CC-e")+'</strong> · sequência '+esc(x.sequencia)+' · '+esc(x.estado)+
    (x.protocolo?' · protocolo '+esc(x.protocolo):'')+(x.mensagem?' · '+esc(x.mensagem):'')+
    ' <a href="'+root+'/fiscal/central/eventos/'+esc(x.id)+'/xml">XML do evento</a> '+
    (sendable?'<button type="button" data-event-send="'+esc(x.id)+'" data-amb="'+esc(x.ambiente)+'" data-tipo="'+esc(x.tipo)+'" data-nf="'+esc(row.numero)+'">'+(x.ambiente==="1"?"Enviar cancelamento à SEFAZ":"Enviar teste")+'</button>':"")+
    (consultable?'<button type="button" data-event-consult="'+esc(x.id)+'">Consultar cancelamento na SEFAZ</button>':"")+'</p>';
 }).join(""):'<p>Nenhum evento registrado para esta NF-e.</p>';
 const help=ambient==="1"
  ?"Cancelamento em produção: será transmitido somente após confirmar a ausência de circulação e o envio. A NF-e só muda para Cancelada quando a SEFAZ devolve protocolo válido. O envio de CC-e em produção permanece indisponível."
  :"Homologação: eventos enviados ao ambiente de testes.";
 const create=busyEvent||cancel||row.state==="cancelada"?''
  :'<form data-form="evento" data-key="'+esc(row.key)+'" data-amb="'+ambient+'">'+
   select("tipo","Evento",ambient==="1"?[["110111","Cancelamento"]]:[["110111","Cancelamento"],["110110","Carta de correção"]],tipoInicial)+
   area("justificativa",ambient==="1"?"Justificativa (15 a 255 caracteres)":"Justificativa (15 a 255 caracteres) ou correção (15 a 1000 caracteres)")+
   '<label><span><input name="confirmar" type="checkbox" required> Confirmei as condições legais para preparar o evento. O preparo não o transmite.</span></label>'+
   '<div class="formactions"><button class="primary">Preparar evento</button></div></form>';
 modal("Eventos fiscais · NF-e "+row.numero,'<p class="note warning">'+esc(help)+'</p>'+
  (busyEvent?'<p class="note">Já existe um evento em andamento. Utilize as ações no histórico; não crie outro.</p>':"")+
  (cancel?'<p class="note">Cancelamento registrado: protocolo '+esc(cancel.protocolo||"—")+'.</p>':"")+
  create+'<h3 class="formsection">Histórico de eventos</h3><div class="actions">'+details+'</div>');
}
function eventSend(id,amb="2",tipo="110111",numero=""){
 const production=amb==="1";if(production&&tipo!=="110111")throw Error("CC-e em produção ainda não disponível.");
 const warning=production
  ?"Você está prestes a transmitir um cancelamento REAL à SEFAZ-SP. A mercadoria não pode ter circulado. Depois da autorização, a NF-e terá a situação cancelada. Se ocorrer falha de conexão, consulte o mesmo evento antes de qualquer outra tentativa."
  :"Envio ao ambiente de testes. Se o certificado A1 estiver configurado no servidor, deixe os campos vazios.";
 const confirms=production
  ?'<label><span><input name="semCirculacao" type="checkbox" required> Confirmo que NÃO houve saída ou circulação da mercadoria desta NF-e.</span></label>'+
   '<label><span><input name="confirmar" type="checkbox" required> Confirmo que desejo solicitar à SEFAZ o cancelamento da NF-e '+esc(numero)+'.</span></label>'+
   '<label><span><input name="cienciaForaPrazo" type="checkbox"> Estou ciente de que, após 24 horas da autorização, o pedido está fora do prazo ordinário e pode gerar consequências fiscais.</span></label>'
  :'';
 modal("Transmitir evento · "+(production?"produção":"homologação"),'<p class="note warning">'+esc(warning)+'</p>'+
  '<form data-form="eventSend" data-id="'+esc(id)+'" data-amb="'+esc(amb)+'">'+confirms+
  '<p class="note">O certificado digital A1 configurado na Rodrinox Pro será utilizado automaticamente para assinar o evento, sem solicitar arquivo ou senha.</p>'+(production?'':certFields())+
  '<div class="formactions"><button class="primary">'+(production?"Confirmar cancelamento na SEFAZ":"Confirmar envio de teste")+'</button></div></form>');
}
async function eventConsult(id){
 const response=await api("/fiscal/central/eventos/"+encodeURIComponent(id)+"/consultar",new FormData());
 const registered=response.estado==="registrado";
 modal("Consulta de cancelamento à SEFAZ",'<p class="note '+(registered?"":"warning")+'">'+
  esc(registered?"Cancelamento confirmado oficialmente.":"Ainda não há protocolo de cancelamento confirmado. Não reenvie automaticamente o evento.")+'</p>'+
  '<p>Situação: <strong>'+esc(response.estado||"Em consulta")+'</strong><br>SEFAZ: '+esc(response.codigo||"—")+
  ' · '+esc(response.mensagem||"—")+'<br>Protocolo: '+esc(response.protocolo||"—")+'</p>');
 await refresh();
}

let rowMenuAnchor=null;
function closeRowMenu(focus=false){
 const menu=$("rowMenu");if(menu)menu.hidden=true;
 if(rowMenuAnchor){rowMenuAnchor.setAttribute("aria-expanded","false");if(focus&&rowMenuAnchor.isConnected)rowMenuAnchor.focus();rowMenuAnchor=null;}
}
function externalNote(row){
 if(!canImportExternal(row))return;
 const raw=row.raw;
 const originalDates=(raw.parcelas||[]).map(p=>day(p.data)).filter(Boolean);
 const originalDate=day(raw.data);
 modal("Anexar nota fiscal emitida fora do portal",'<p class="note"><strong>OS RX-'+esc(raw.os)+' · '+esc(row.name)+'</strong><br>Valor previsto: '+money(row.amount)+' · NFS-e de serviço</p><form data-form="externalNote" data-row="'+esc(row.id)+'" data-chave="'+crypto.randomUUID()+'"><div class="formgrid"><label>XML da NFS-e emitida *<input name="arquivo" type="file" accept=".xml,application/xml,text/xml" required></label><label>PDF da mesma nota *<input name="pdf" type="file" accept=".pdf,application/pdf" required></label>'+select("emissor","Emissor externo",[["giss","GissOnline"],["nacional","Emissor Nacional de NFS-e"]],"giss")+input("numero","Número da NFS-e","","text",true)+input("codigo","Código de verificação / chave","","text",true)+input("data","Data real de emissão","","date",true)+input("prestador","CNPJ do prestador","","text",true)+input("tomador","CPF/CNPJ do tomador",raw.destinatario,"text",true)+input("valor","Valor da nota (R$)",row.amount==null?"":Number(row.amount).toFixed(2),"text",true)+input("forma","Forma de pagamento",raw.forma,"text",true)+area("vencimentos","Vencimentos (um por linha, AAAA-MM-DD)",originalDates.join("\n"))+'</div><p class="note">Confira os vencimentos a partir da data real da emissão. A nota será registrada no rascunho atual, sem transmissão ou uso de certificado digital.</p><label><span><input type="checkbox" name="conferida" required> Confirmei a autenticidade da nota no emissor oficial e que XML, PDF, tomador, valor e vencimentos correspondem à operação.</span></label><div class="formactions"><button type="button" data-fv-close>Cancelar</button><button class="primary" type="submit">Confirmar e registrar nota fiscal</button></div></form>');
 const form=$("dialogBody").querySelector('[data-form="externalNote"]');
 form.elements.vencimentos.required=true;
 const recalc=()=>{const date=day(form.elements.data.value);if(!date||!originalDate||!originalDates.length)return;const base=Date.parse(originalDate+"T00:00:00Z");form.elements.vencimentos.value=originalDates.map(d=>new Date(Date.parse(date+"T00:00:00Z")+Math.max(0,Date.parse(d+"T00:00:00Z")-base)).toISOString().slice(0,10)).join("\n");};
 form.elements.data.addEventListener("change",recalc);
 form.elements.arquivo.addEventListener("change",async()=>{
  const file=form.elements.arquivo.files[0];if(!file)return;
  try{
   if(file.size>5*1024*1024)throw Error("XML acima de 5 MB.");
   const doc=new DOMParser().parseFromString(await file.text(),"application/xml");if(doc.querySelector("parsererror"))throw Error("XML inválido.");
   if(!form.isConnected||form.elements.arquivo.files[0]!==file)return;
   const find=(p,...names)=>Array.from(p?.getElementsByTagName("*")||[]).find(n=>names.includes(n.localName));
   const value=(p,...names)=>find(p,...names)?.textContent?.trim()||"";
   const info=find(doc,"InfNfse","infNFSe");if(!info)return;
   const national=info.localName==="infNFSe";form.elements.emissor.value=national?"nacional":"giss";
   const provider=find(info,"PrestadorServico","Prestador","emit"),taker=find(info,"TomadorServico","Tomador","toma");
   const direct=(p,...names)=>Array.from(p?.children||[]).find(n=>names.includes(n.localName))?.textContent?.trim()||"";
   const values={numero:direct(info,"Numero","nNFSe"),codigo:direct(info,"CodigoVerificacao")||(national?info.getAttribute("Id")?.replace(/^NFS/i,""):""),data:day(direct(info,"DataEmissao","dhProc")||value(info,"dhEmi")),prestador:value(provider,"Cnpj","CNPJ"),tomador:value(taker,"Cnpj","CNPJ","Cpf","CPF"),valor:value(info,"ValorServicos","vServ")};
   for(const [k,v] of Object.entries(values))if(v)form.elements[k].value=v;
   recalc();
  }catch(e){error(e);}
 });
}
function canImportExternal(row){return env==="producao"&&tab==="nfse"&&row?.source==="os"&&row.raw?.tipo==="NFS-e"&&row.state==="rascunho"&&!row.protocol&&!row.key&&!row.raw.temGiss&&!row.external;}
function rowActions(row){
 if(row.oficial)return [
  ["details","Visualizar NFS-e","eye",true,""],["pdf","Abrir PDF oficial","pdf",true,""],
  ["xml","Arquivos da NFS-e","download",true,""],
  ...(fiscalAccess.administrar&&row.state==="autorizada"?[["cancelarServico",row.raw.giss?.cancelamento?.estado==="pendente"?"Consultar cancelamento":"Cancelar NFS-e","cancel",true,""]]:[])
 ];
 const nfe=["prod","archive","test","draft"].includes(row.source),auth=["autorizada","arquivo"].includes(row.state)&&!!row.protocol,prod=row.source==="prod",test=row.source==="test",archive=row.source==="archive",active=auth&&row.state!=="cancelada",xml=!!row.xml,pdf=!!danfeLink(row);
 const own=prod||test,os=data.os.find(x=>x.chave&&x.chave===row.key)|| (row.source==="os"?row.raw:null);
 const eventReason=!own?"Evento disponível para NF-e do emissor próprio.":!active?"Exige nota autorizada e ativa.":"";
 const docReason="Exige documento autorizado com XML disponível.";
 return [
 ["details","Visualizar nota","eye",true,""],
 ...(row.source==="os"?[["deleteDraft","Excluir rascunho","trash",fiscalAccess.administrar&&row.state==="rascunho"&&!row.protocol&&!row.key,"Somente rascunhos sem protocolo ou chave fiscal podem ser excluídos."]]:[]),
 ...(row.source==="os"&&row.raw?.tipo==="NFS-e"&&env==="producao"?[["external","Anexar nota fiscal emitida fora do portal","plus",canImportExternal(row),"Disponível para rascunhos sem emissão iniciada."]]:[]),
 ["editDraft","Revisar dados","edit",prod&&row.raw?.fichaEditavel===true&&!row.protocol&&["rascunho","rejeitada"].includes(row.state),"A ficha só pode ser reaberta antes do envio ou após uma rejeição confirmada."],
 ["prepareSend","Enviar NF-e","send",env==="producao"&&tab==="nfe"&&productionSelection([row]).mode==="send","Exige nota de produção disponível para envio."],
 ["email","Enviar por e-mail","mail",active&&xml&&env==="producao",env==="homologacao"?"Não envie testes como documentos fiscais.":docReason],
 ["whatsapp","Enviar por WhatsApp","chat",active&&xml&&env==="producao",env==="homologacao"?"Não envie testes como documentos fiscais.":docReason],
 ["mirror","Enviar espelho NF","send",true,""],
 test&&row.state==="cancelada"?["cancel","Ver cancelamento","eye",true,""]:["cancel","Cancelar NF-e","cancel",own&&active,eventReason],
 ["other","Outras opções de NF-e","settings",nfe||row.source==="avulsa"||row.source==="os",""],
 ["cce","Carta de correção","edit",own&&active,eventReason],
 ["complement","NF-e complementar","plus",nfe&&active&&xml&&env==="producao",docReason],
 ["pdf","Gerar PDF DANFE","pdf",pdf,docReason],
 ["accounts","Lançar contas","money",prod&&active&&!!os,os?"Exige NF-e vinculada e autorizada.":"Lançamento financeiro avulso ainda não integrado."],
 ["stock","Lançar estoque","box",false,"Baixa fiscal integrada ainda não disponível. Use as movimentações oficiais do estoque."],
 ["return","Gerar devolução","return",nfe&&active&&xml&&env==="producao",docReason],
 ["clone","Clonar nota","copy",nfe&&xml||row.source==="pre","Exige dados da nota ou pré-cadastro."],
 ["cloneIn","Clonar para entrada","copy",nfe&&active&&xml&&env==="producao",docReason],
 ["print","Imprimir DANFE","print",pdf,docReason],
 ["landscape","Imprimir DANFE paisagem","print",false,"Leiaute fiscal paisagem ainda não validado."],
 ["simple","Imprimir DANFE Simplificado","print",false,"Leiaute fiscal simplificado ainda não validado."],
 ["labels","Imprimir etiquetas","tag",nfe&&active&&xml&&env==="producao",docReason],
 ["printMirror","Imprimir espelho NF","print",true,""],
 ["transport","Imprimir etiqueta de transporte","truck",nfe&&active&&xml&&env==="producao",docReason],
 ["xml","Exportar XML","download",xml,"XML não disponível neste registro."]
 ].filter(([acao])=>(fiscalAccess.administrar||!["cancel","cce"].includes(acao))&&(fiscalAccess.emitir||["details","pdf","print","landscape","simple","labels","printMirror","transport","xml"].includes(acao)));
}
const menuIcon={eye:'<circle cx="12" cy="12" r="3"/><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',chat:'<path d="M20 11.5a8 8 0 0 1-8 8 9 9 0 0 1-4-.9L4 20l1.4-4A8 8 0 1 1 20 11.5Z"/><path d="m9 10 2 3 3 1"/>',send:'<path d="m3 11 18-8-7 18-4-8-7-2Z"/><path d="m10 13 5-5"/>',cancel:'<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8m0-8-8 8"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',edit:'<path d="m4 16 12-12 4 4-12 12H4Z"/><path d="m13 7 4 4"/>',plus:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 12h8m-4-4v8"/>',pdf:'<path d="M5 3h9l5 5v13H5Z"/><path d="M14 3v5h5M8 13h8m-8 4h8"/>',money:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>',box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4Z M3 7l9 4 9-4M12 11v10"/>',return:'<path d="M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v4"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',print:'<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6Z"/>',tag:'<path d="M3 3h9l9 9-9 9-9-9Z"/><circle cx="8" cy="8" r="1"/>',truck:'<path d="M3 5h12v12H3Zm12 5h4l3 4v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',trash:'<path d="M3 6h18M9 6V4h6v2M6 6l1 14h10l1-14M10 10v6m4-6v6"/>'};
function openRowMenu(anchor,row){
 if(!row)return;
 if(rowMenuAnchor===anchor&&!$("rowMenu").hidden){closeRowMenu(true);return;}
 closeRowMenu();rowMenuAnchor=anchor;anchor.setAttribute("aria-expanded","true");
 const menu=$("rowMenu");menu.dataset.row=row.id;
 const groups=new Set(["deleteDraft","cancel","accounts","clone","print","xml"]);
 menu.innerHTML='<div class="rowmenu-head"><b>Nota '+esc(row.numero||"—")+'</b><button type="button" data-row-close aria-label="Fechar ações">×</button></div><div role="menu" aria-label="Ações fiscais" class="rowmenu-list">'+rowActions(row).map(([id,label,ic,on,reason])=>'<button type="button" role="menuitem" data-row-action="'+id+'" '+(on?'':'disabled title="'+esc(reason)+'"')+' class="'+(groups.has(id)?"rowmenu-divider ":"")+(["cancel","deleteDraft"].includes(id)?"danger":"")+'"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+menuIcon[ic]+'</svg><span>'+esc(label)+(on?'':'<small>'+esc(reason||"Indisponível neste registro.")+'</small>')+'</span></button>').join("")+'</div>';
 menu.hidden=false;
 const a=anchor.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
 menu.style.left=Math.max(8,Math.min(innerWidth-w-8,a.right-w))+"px";
 menu.style.top=Math.max(8,Math.min(innerHeight-h-8,a.bottom+5))+"px";
 menu.querySelector('[data-row-action]:not(:disabled)')?.focus({preventScroll:true});
}
async function fiscalXml(row){
 if(!row.xml)throw Error("XML indisponível.");
 const response=await fetch(row.xml,{credentials:"same-origin",cache:"no-store"});
 if(!response.ok)throw Error("Não foi possível consultar o XML oficial.");
 const blob=await response.blob();if(blob.size>900000)throw Error("XML acima do limite.");
 const xml=await blob.text(),doc=new DOMParser().parseFromString(xml,"application/xml");
 if(doc.querySelector("parsererror"))throw Error("XML inválido.");
 return {blob:new Blob([xml],{type:"application/xml"}),doc};
}
function nodeValue(node,key){return Array.from(node?.children||[]).find(x=>x.localName===key)?.textContent||"";}
function childNode(node,key){return Array.from(node?.children||[]).find(x=>x.localName===key);}
function invoiceData(doc){
 const inf=doc.getElementsByTagNameNS("http://www.portalfiscal.inf.br/nfe","infNFe")[0];if(!inf)throw Error("Este XML não é uma NF-e modelo 55.");
 const ide=childNode(inf,"ide"),dest=childNode(inf,"dest"),addr=childNode(dest,"enderDest"),emit=childNode(inf,"emit"),total=childNode(childNode(inf,"total"),"ICMSTot");
 const d={natureza:nodeValue(ide,"natOp"),cliente:nodeValue(dest,"xNome"),documento:nodeValue(dest,"CNPJ")||nodeValue(dest,"CPF"),pessoa:nodeValue(dest,"CNPJ")?"Jurídica":"Física",ie:nodeValue(dest,"IE"),cep:nodeValue(addr,"CEP"),uf:nodeValue(addr,"UF"),municipio:nodeValue(addr,"xMun"),codigoMunicipio:nodeValue(addr,"cMun"),bairro:nodeValue(addr,"xBairro"),endereco:nodeValue(addr,"xLgr"),numeroEndereco:nodeValue(addr,"nro"),complemento:nodeValue(addr,"xCpl"),fone:nodeValue(addr,"fone"),email:nodeValue(dest,"email"),crt:({"1":"1 - Simples Nacional","2":"2 - Excesso de sublimite","3":"3 - Regime normal","4":"4 - MEI"})[nodeValue(emit,"CRT")]||"",presenca:nodeValue(ide,"indPres"),consumidorFinal:nodeValue(ide,"indFinal")==="1"?"Sim":"Não",frete:nodeValue(total,"vFrete"),seguro:nodeValue(total,"vSeg"),desconto:nodeValue(total,"vDesc"),outras:nodeValue(total,"vOutro"),itens:JSON.stringify(Array.from(inf.children).filter(x=>x.localName==="det").map(x=>{const p=childNode(x,"prod");return Object.fromEntries(Object.entries({codigo:"cProd",descricao:"xProd",unidade:"uCom",quantidade:"qCom",preco:"vUnCom",ncm:"NCM",cfop:"CFOP",cest:"CEST"}).map(([k,v])=>[k,nodeValue(p,v)]));}))};
 return d;
}
async function cloneFiscal(row,type){
 let d=row.source==="pre"?{...row.raw.dados}:invoiceData((await fiscalXml(row)).doc);
 for(const k of ["numero","emissao","saida","vencimento","referencia","os","observacoes","finalidade"])delete d[k];
 d.serie=env==="producao"?"1":"";d.numero=env==="producao"?String(proximaSerie1()):"";
 d.observacoes="Pré-cadastro a partir de documento anterior. Conferir operação, valores, destinatário e tributação. Nenhum lançamento automático.";
 if(type==="Complementar"||type==="Devolução"||type==="Entrada"){d.natureza=type;d.referencia=row.key||"";d.finalidade=type==="Complementar"?"2":type==="Devolução"?"4":"";d.observacoes+=" Conferir os itens, CFOP, sentido da operação e tributos específicos; valores não validados.";}
 manual({raw:{tipo:type||row.type||"Venda",ambiente:env,dados:d}});
}
function attachmentLinks(row){
 if(row.oficial)return '<div class="nfse-acoes">'+nfseLinks(row)+'</div>';
 const xmlIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13l-2 2 2 2m6-4 2 2-2 2"/></svg>';
 const pdfIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 17h8m-8-4h8"/></svg>';
 const downloadIcon='<svg class="nf-download-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 18v3h16v-3"/></svg>';
 return '<div class="nf-document-actions" aria-label="Arquivos da nota fiscal">'+
   (row.xml?'<a class="nf-document-download nf-document-xml" href="'+esc(row.xml)+'" aria-label="Baixar arquivo XML da NF-e">'+xmlIcon+'<span class="nf-document-copy"><strong>Baixar XML</strong><small>Documento fiscal eletrônico</small></span>'+downloadIcon+'</a>':"")+
   (danfeLink(row)?'<a class="nf-document-download nf-document-pdf" href="'+esc(danfeLink(row))+'" aria-label="Baixar DANFE em PDF">'+pdfIcon+'<span class="nf-document-copy"><strong>'+(row.external?"Baixar PDF original":"Baixar DANFE em PDF")+'</strong><small>'+(row.external?"Emissão externa":"Original ou versão gerada")+'</small></span>'+downloadIcon+'</a>':"")+
   '</div>';
}
async function mailFiscal(row,mirror=false){
 let recipient="";
 if(row.xml&&["archive","prod","test","draft"].includes(row.source))try{recipient=invoiceData((await fiscalXml(row)).doc).email;}catch{}
 const response=await fetch("/colaborador/api/email-corporativo/minhas",{credentials:"same-origin",cache:"no-store"});
 const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.erro||"E-mail corporativo indisponível.");
 const boxes=(result.caixas||[]).filter(x=>Number(x.pode_enviar)===1&&x.conectado);
 if(!boxes.length){modal("Enviar por e-mail",'<p class="note warning">Nenhuma caixa de envio conectada. Conecte sua caixa no módulo E-mails e tente novamente.</p>'+attachmentLinks(row));return;}
 const template=!mirror&&env==="producao"?(await api(fiscalSettingsPath)).dados.nfe?.email:null;
 const body=template?window.RodrinoxPrefs.emailText(template.mensagem,row):(env==="homologacao"?"HOMOLOGAÇÃO — SEM VALOR FISCAL.\n\n":"")+"Olá,\n\nSegue "+(mirror?"o espelho de conferência":"o XML da nota fiscal")+" nº "+(row.numero||"")+" / série "+(row.serie||"")+".\n\nAtenciosamente,\nRodrinox Pro";
 const subject=template?window.RodrinoxPrefs.emailText(template.assunto,row):(env==="homologacao"?"[TESTE SEM VALOR FISCAL] ":"")+(mirror?"Espelho NF ":"NF-e ")+(row.numero||"");
 modal(mirror?"Enviar espelho NF por e-mail":"Enviar NF-e por e-mail",'<p class="note">Confira o destinatário, a situação fiscal atual e os anexos. PDFs produzidos pelo portal podem ser modelos de conferência, não DANFE oficial.</p><form data-form="fiscalMail" data-row="'+esc(row.id)+'" data-mirror="'+(mirror?"1":"0")+'"><div class="formgrid">'+select("caixa","Remetente",boxes.map(x=>[x.id,x.endereco]))+input("para","E-mail do destinatário",recipient,"email",true)+(template?input("cc","E-mail em cópia (confira antes de enviar)",template.cc,"email"):"")+input("assunto","Assunto",subject,"text",true)+area("texto","Mensagem",body)+'</div>'+(mirror?'<p>Será anexado um espelho de consulta em HTML, identificado como não fiscal.</p>':'<p>O XML autorizado será anexado.</p>'+(danfeLink(row)?'<label><span><input type="checkbox" name="pdf"> Anexar também o PDF disponível (original ou conferência)</span></label>':""))+'<label><span><input type="checkbox" name="confirmar" required> Confirmo o envio ao endereço informado.</span></label><div class="formactions"><button class="primary">Enviar e-mail</button></div></form>');
}
function espelhoHtml(row){
 return '<!doctype html><meta charset="utf-8"><title>Espelho NF</title><h1>Rodrinox Pro · Espelho de consulta</h1><p>Não é DANFE e não substitui o documento fiscal.</p><p>Ambiente: '+esc(env)+'</p><p>Número: '+esc(row.numero)+' / série '+esc(row.serie)+'</p><p>Cliente: '+esc(row.name)+'</p><p>Valor: '+money(row.amount)+'</p><p>Chave: '+esc(row.key)+'</p><p>Protocolo: '+esc(row.protocol)+'</p><p>Situação: '+esc(label(row.state))+'</p>';
}
function whatsappFiscal(row){
 modal("Enviar por WhatsApp",'<p class="note">Baixe os documentos abaixo. O botão abrirá a conversa com uma mensagem pronta; anexe os arquivos e confirme o envio no WhatsApp. Nenhum arquivo é publicado em link público.</p>'+attachmentLinks(row)+'<form data-form="fiscalWhatsapp" data-row="'+esc(row.id)+'">'+input("telefone","Telefone com DDI e DDD (ex.: 5511999999999)","","tel",true)+area("mensagem","Mensagem","Olá, segue a NF-e nº "+(row.numero||"")+" da Rodrinox Pro. Atenciosamente.")+'<div class="formactions"><button class="primary">Abrir WhatsApp</button></div></form>');
}
function pdfFiscal(row){
 if(row.oficial){window.open(row.oficial+"/pdf","_blank","noopener");return;}
 if(row.external){modal("PDF original · "+row.raw.tipo+" "+(row.numero||""),'<p class="note">Documento anexado após emissão fora do Portal Rodrinox Pro.</p>'+attachmentLinks(row));return;}
 modal("DANFE / PDF · NF-e "+(row.numero||""),'<p class="note">Baixe o PDF e imprima no leitor de PDF. Quando não houver DANFE original arquivado, o portal gera apenas modelo de conferência, identificado como tal.</p>'+attachmentLinks(row));
}
async function labelsFiscal(row,transport){
 const d=invoiceData((await fiscalXml(row)).doc);
 modal(transport?"Etiqueta interna de transporte":"Etiquetas de identificação",'<p class="note">Etiqueta interna de expedição. Não substitui etiqueta de transportadora nem DANFE. Confira o endereço antes de imprimir.</p><div class="label-preview"><b>RODRINOX PRO · '+(transport?"TRANSPORTE":"IDENTIFICAÇÃO")+'</b><p>NF-e '+esc(row.numero)+' / série '+esc(row.serie)+'</p><strong>'+esc(d.cliente)+'</strong><p>'+esc([d.endereco,d.numeroEndereco,d.complemento,d.bairro,d.municipio,d.uf,d.cep].filter(Boolean).join(" · "))+'</p></div><div class="formactions"><button data-print-label>Imprimir etiqueta</button></div>');
}
async function runRowAction(row,action){
 if(!row||!rowActions(row).some(x=>x[0]===action&&x[3]))return;
 switch(action){
 case "cancelarServico":await gerenciarCancelamento(row);break;
 case "details":info(row);break;
 case "deleteDraft":{
  if(row.source!=="os"||row.state!=="rascunho"||row.protocol||row.key||!fiscalAccess.administrar)break;
  const identificacao="OS RX-"+row.raw.os+(row.name?" · "+row.name:"");
  if(!confirm("Excluir este rascunho fiscal?\n\n"+identificacao+"\n\nEsta ação remove somente o rascunho. Nenhuma nota fiscal autorizada será cancelada."))break;
  await api("/fiscal/central/oficina/"+encodeURIComponent(row.raw.os)+"/"+encodeURIComponent(row.raw.id)+"/excluir",{confirmar:true});
  selected.delete(row.id);
  await refresh();
  $("notice").textContent="Rascunho fiscal excluído.";
  break;
 }
 case "external":externalNote(row);break;
 case "editDraft":reopenFiscal(row);break;
 case "prepareSend":directSend([row]);break;
 case "email":await mailFiscal(row);break;
 case "mirror":await mailFiscal(row,true);break;
 case "whatsapp":whatsappFiscal(row);break;
 case "cancel":await eventos(row,"110111");break;
 case "cce":await eventos(row,"110110");break;
 case "other":modal("Outras opções de NF-e",'<div class="actions">'+(row.xml?'<a href="'+esc(row.xml)+'">Exportar XML</a>':"")+(row.source==="prod"?'<button data-fiscal-extra="consult" data-row="'+esc(row.id)+'">Consultar situação SEFAZ</button>':"")+(row.source==="draft"||row.source==="prod"&&["rascunho","rejeitada"].includes(row.state)?'<button data-fiscal-extra="send" data-row="'+esc(row.id)+'">Enviar para autorização</button>':"")+(fiscalAccess.emitir&&row.source==="archive"?'<button data-model="'+esc(row.id)+'">Usar como modelo de venda</button><button data-venda="'+esc(row.id)+'">Gerar venda de teste</button>':"")+(row.source==="os"?'<button data-os="'+esc(row.raw.os)+'">Documentos da OS</button>':"")+(row.source==="avulsa"?'<button data-avulsa-op="'+esc(row.id)+'" data-op="consultar">Consultar RPS</button>':"")+'<button data-fiscal-extra="details" data-row="'+esc(row.id)+'">Visualizar informações</button></div>');break;
 case "complement":await cloneFiscal(row,"Complementar");break;
 case "return":await cloneFiscal(row,"Devolução");break;
 case "clone":await cloneFiscal(row);break;
 case "cloneIn":await cloneFiscal(row,"Entrada");break;
 case "accounts":modal("Conciliar contas da NF-e",'<p class="note warning">Utiliza a conciliação oficial da OS vinculada. Se autorizada, o sistema confere o XML e os títulos existentes. Não registra uma cobrança avulsa.</p><form data-form="fiscalAccounts" data-row="'+esc(row.id)+'"><label><span><input type="checkbox" required name="confirmar"> Confirmei a operação e os vencimentos da OS.</span></label><div class="formactions"><button class="primary">Conciliar contas</button></div></form>');break;
 case "pdf":case "print":pdfFiscal(row);break;
 case "printMirror":printSelected([row]);break;
 case "labels":case "transport":await labelsFiscal(row,action==="transport");break;
 case "xml":modal("Exportar XML",attachmentLinks(row));break;
 }
}

let fiscalViewVersion=0;
async function info(row){
 if(nfseOs(row)&&!row.oficial&&nfseControles(row)){
   modal("NFS-e · OS RX-"+String(row.raw.os).padStart(6,"0"),'<p class="note">'+esc(row.name)+' · '+money(row.amount)+' · '+esc(label(row.state))+'</p><p>'+esc(row.nature)+'</p><p>'+esc(row.gissMessage)+'</p>'+nfseControles(row)+'<button data-os="'+esc(row.raw.os)+'">Abrir documentos da OS</button>');return;
 }
 if(row?.oficial){
   modal("NFS-e · GissOnline",resumoNfse(row)+nfseControles(row)+'<div class="formactions"><button data-os="'+esc(row.raw.os)+'">Abrir documentos da OS</button><button data-fv-close>Fechar</button></div>');return;
 }
 if(!row)return;
 modal("Nota fiscal",'<p class="fv-notice">Consultando informações do documento…</p>');
 const token=fiscalViewVersion,dialog=$("dialog");dialog.classList.add("fiscal-view");$("close").textContent="Fechar";
 let doc=null,warning="";
 if(row.xml){try{doc=(await fiscalXml(row)).doc;}catch(e){warning=e.message||"XML indisponível.";}}
 if(token!==fiscalViewVersion||!dialog.open)return;
 try{
  const content=window.rpFiscalViewer.render(doc,row);
  $("dialogBody").innerHTML='<div class="fv-topline"><span>Consulta · '+esc(label(row.state))+'</span><span>'+esc(env==="homologacao"?"Homologação — sem valor fiscal":"Produção")+'</span></div>'+(warning?'<p class="fv-notice fv-warning">'+esc(warning)+'</p>':"")+(["rejeitada","pendente"].includes(row.state)&&row.gissMessage?'<p class="fv-notice fv-warning"><b>Retorno GissOnline:</b> '+esc(row.gissMessage)+'</p>':"")+(row.external?'<p class="note">Nota fiscal emitida* · Emissão fora do Portal Rodrinox Pro. Documentos conferidos pelo usuário.</p>'+attachmentLinks(row):"")+content+'<div class="formactions fv-footer">'+(fiscalAccess.emitir&&row.source==="pre"?'<button data-fv-edit="'+esc(row.id)+'" class="primary">Editar pré-cadastro</button>':"")+(fiscalAccess.emitir&&row.raw?.reservado&&productionSelection([row]).mode==="send"?'<button data-nf-link="'+esc(row.id)+'">Conferir e enviar NF-e</button>':"")+(row.xml?'<a href="'+esc(row.xml)+'">Baixar XML</a>':"")+(row.source==="os"?(row.raw?.tipo==="NFS-e"&&row.raw?.solicitacao?.origem==="contas-receber"&&["rascunho","rejeitada"].includes(row.state)?'<button data-nfse-row="'+esc(row.id)+'">'+(row.state==="rejeitada"?"Corrigir e reenviar NFS-e":"Emitir NFS-e da OS")+'</button>':'<button data-os="'+esc(row.raw.os)+'">Abrir documentos da OS</button>'):"")+(fiscalAccess.emitir&&row.source==="archive"?'<button data-model="'+esc(row.id)+'">Usar como modelo de venda</button><button data-venda="'+esc(row.id)+'">Gerar venda de teste pelo SKU</button>':"")+(row.source==="avulsa"&&row.raw.ambiente==="2"&&!(["autorizada","rejeitada"].includes(row.state))?'<button data-avulsa-op="'+esc(row.id)+'" data-op="'+(row.state==="rascunho"?"enviar":"consultar")+'">'+(row.state==="rascunho"?"Enviar RPS de teste":"Consultar RPS")+')</button>':"")+(danfeLink(row)?'<a href="'+esc(danfeLink(row))+'">DANFE / PDF</a>':"")+(fiscalAccess.administrar&&["prod","test"].includes(row.source)&&row.protocol&&row.state!=="cancelada"?'<button data-events="'+esc(row.id)+'">Cancelamento / CC-e</button>':"")+'<button type="button" data-fv-close>Fechar</button></div>';
  $("fvHeaderActions").innerHTML=(fiscalAccess.emitir&&row.source==="prod"&&row.raw?.fichaEditavel===true&&!row.protocol&&["rascunho","rejeitada"].includes(row.state)?'<button type="button" data-fiscal-reopen="'+esc(row.id)+'" class="primary">Revisar dados</button>':"")+(fiscalAccess.emitir&&row.source==="pre"?'<button type="button" data-fv-edit="'+esc(row.id)+'" class="primary">Editar pré-cadastro</button>':"")+(row.xml?'<a href="'+esc(row.xml)+'" class="fv-header-link">Baixar XML</a>':"");
  dialog.scrollTop=0;
 }catch(e){$("dialogBody").innerHTML='<p class="fv-notice fv-warning">'+esc(e.message)+'</p>'+window.rpFiscalViewer.fallback(row,null);}
}
function printSelected(items=selRows()){
 if(!items.length)return;
 $("printArea").innerHTML=items.map(x=>'<article><h1>Rodrinox Pro · Espelho de consulta</h1><p><b>Não é DANFE / não substitui documento fiscal</b></p><p>Ambiente: '+esc(env)+'</p><p>Número / série: '+esc(x.numero||"—")+" / "+esc(x.serie||"—")+'</p><p>Destinatário: '+esc(x.name||"—")+'</p><p>Operação: '+esc(x.nature||"—")+'</p><p>Emissão / registro: '+br(x.date)+'</p><p>Chave: '+esc(x.key||"—")+'</p><p>Protocolo: '+esc(x.protocol||"—")+'</p><p>Situação: '+esc(label(x.state))+'</p><p>Valor: '+money(x.amount)+'</p></article>').join("");window.print();
}
function exportSelected(){const items=selRows().filter(x=>x.xml);if(!items.length)return;modal("Exportar XML",'<p class="note">Selecione os arquivos para baixar. Rascunhos não são documentos autorizados.</p><div class="actions">'+items.map(x=>'<a href="'+esc(x.xml)+'">'+esc(x.numero||x.id)+' · '+esc(label(x.state))+'</a>').join("")+'</div>');}
function multipart(form,extra={}){
 const fd=new FormData(),cert=form.elements.certificado?.files?.[0],senha=form.elements.senha?.value||"";
 if(cert){fd.append("certificado",cert);if(!senha)throw Error("Informe a senha do A1.");fd.append("senha",senha);}
 for(const [k,v] of Object.entries(extra))if(v!=null&&v!=="")fd.append(k,v);return fd;
}
document.addEventListener("invalid",e=>{
 const el=e.target,form=el.closest?.("#nfManual");if(!form||form.querySelector(":invalid")!==el)return;
 const label=el.closest("label")?.querySelector("span")?.textContent?.replace(/\s*\*\s*$/,"").trim()||el.name||"campo obrigatório";
 nfSaveStatus("Confira o campo "+label+": "+(el.validationMessage||"preenchimento obrigatório."));
},true);
document.addEventListener("submit",async e=>{
 const form=e.target.closest("[data-form]");if(!form)return;e.preventDefault();if(form.dataset.busy)return;form.dataset.busy="1";
 const manualForm=form.id==="nfManual";const buttons=[...new Set([...form.querySelectorAll("button"),...(manualForm?document.querySelectorAll('[form="nfManual"], [data-nf-cancel]'):[])])];const disabledBefore=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);$("error").textContent="";if(manualForm)nfSaveStatus("Salvando pré-cadastro…","saving");
 const fd=new FormData(form),v=Object.fromEntries(fd),type=form.dataset.form;
 try{
  if(type==="cancelarServico"){
   const row=rows().find(x=>x.id===form.dataset.row);
   if(!fiscalAccess.administrar||!row?.oficial||row.state!=="autorizada"||row.protocol!==form.dataset.codigo||
      v.numero!==String(row.numero)||v.confirmar!=="on"||v.justificativa.trim().length<15)
     throw Error("Confira a nota, o número digitado e a justificativa antes de confirmar.");
   await executarCancelamento(row,"cancelar",{os:String(row.raw.os),numero:v.numero,codigo:form.dataset.codigo,
      motivo:v.motivo,justificativa:v.justificativa,confirmar:true});
  }
  else if(type==="externalNote"){
   const row=rows().find(x=>x.id===form.dataset.row);
   if(!canImportExternal(row))throw Error("Atualize a lista: o rascunho não está disponível.");
   if(v.conferida!=="on")throw Error("Confirme a autenticidade e a correspondência dos arquivos.");
   fd.set("conferida","1");fd.set("confirmada","1");fd.set("externa","1");fd.set("tipo","NFS-e");fd.set("documentoExterno",String(row.raw.id));fd.set("chave",form.dataset.chave);
   const resp=await fetch("/colaborador/api/oficina/ordens/"+encodeURIComponent(row.raw.os)+"/anexar-nota",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:fd});
   const result=await resp.json().catch(()=>({}));if(!resp.ok)throw Error(result.erro||"Não foi possível registrar a nota.");
   await refresh();
   const updated=rows().find(x=>x.id==="os:"+result.id&&x.external&&x.state==="autorizada");
   modal("Nota fiscal registrada",'<p class="note">Nota fiscal emitida* · Emissão fora do Portal Rodrinox Pro. XML e PDF armazenados.</p>'+(updated?attachmentLinks(updated):'<p>Atualize a lista para consultar os anexos.</p>'));
  }
  else if(type==="fiscalReopen"){
   const row=rows().find(x=>x.id===form.dataset.row);
   if(!row||row.source!=="prod"||row.raw?.fichaEditavel!==true||row.raw.hash!==form.dataset.hash)throw Error("A nota mudou. Atualize a lista e confira a versão atual.");
   const result=await api("/fiscal/producao/notas/"+encodeURIComponent(row.key)+"/revisar-ficha",{hash:form.dataset.hash,confirmar:true});
   if(!result.id||!result.dados||!result.versao)throw Error("Atualize a central para conferir a ficha reaberta.");
   await refresh();manual({id:"pre:"+result.id,source:"pre",state:"preparacao",numero:result.reservado||result.dados.numero,serie:result.dados.serie,name:result.dados.cliente,doc:result.dados.documento,raw:result});
  }
  else if(type==="fiscalConfigSave"){
   const version=Number(form.dataset.version);
   if(!fiscalSettings||version!==fiscalSettings.versao)throw Error("Reabra as configurações para atualizar a versão.");
   const next=structuredClone(fiscalSettings.dados);
   if(form.dataset.section==="nfe"){next.frete=v.frete;next.presenca=v.presenca;}
   else if(form.dataset.section==="naturezas"){for(const t of types)next.naturezas[t]=String(v["natureza-"+t]||"").trim();}
   else throw Error("Seção de configuração inválida.");
   fiscalSettings=await api(fiscalSettingsPath,{dados:next,versao:version});
   modal("Configurações salvas",'<p class="note">Padrões de preenchimento gravados na base da empresa. Serão utilizados nas novas fichas de NF-e.</p><div class="formactions"><button type="button" data-config-fiscal="'+esc(form.dataset.section)+'">Voltar às configurações</button></div>');
  }
  else if(type==="nfseBatchConfig"){
   const version=Number(form.dataset.version);
   if(!fiscalSettings||version!==fiscalSettings.versao)throw Error("Reabra a configuração de NFS-e para atualizar a versão.");
   const next=structuredClone(fiscalSettings.dados);
   next.nfse={
    ambiente:String(v.ambiente||""),
    provedor:String(v.provedor||""),
    regime:String(v.regime||""),
    loteMaximo:Number(v.loteMaximo),
    inscricaoMunicipal:String(v.inscricaoMunicipal||"").trim(),
    serieRps:String(v.serieRps||"").trim(),
    proximoRps:String(v.proximoRps||"").trim(),
    itemListaServico:String(v.itemListaServico||"").trim(),
    codigoTributacaoMunicipio:String(v.codigoTributacaoMunicipio||"").trim(),
    codigoNbs:String(v.codigoNbs||"").trim(),
    aliquotaIss:String(v.aliquotaIss||"").trim()
   };
   if(next.nfse.provedor==="giss"&&["simples","mei"].includes(next.nfse.regime))
    throw Error("Confira o regime: para empresas obrigadas ao Emissor Nacional, não selecione GissOnline.");
   fiscalSettings=await api(fiscalSettingsPath,{dados:next,versao:version});
   modal("Configuração NFS-e salva",'<p class="note">Parâmetros gravados. Volte ao lote e execute a validação antes de transmitir documentos reais.</p><div class="formactions"><button type="button" data-fv-close>Fechar</button></div>');
  }
  else if(type==="nfseBatchEmit"){
   if(v.confirmar!=="on")throw Error("Confirme a emissão real do lote.");
   const ids=String(form.dataset.docs||"").split(",").map(Number).filter(Number.isSafeInteger);
   if(!ids.length||ids.length>100)throw Error("Lote NFS-e inválido.");
   const out=$("nfseBatchResult");if(out)out.textContent="Transmitindo o lote. Cada OS terá retorno individual…";
   if(form.dataset.enviado)throw Error("A transmissão já foi solicitada. Consulte o RPS.");
   form.dataset.enviado="1";
   let result;
   try{result=await api("/fiscal/central/nfse-lote/emitir",{documentos:ids,confirmar:true});}
   catch(e){
    modal("Envio sem confirmação",'<p class="note warning">'+esc(e.message)+' Consulte a situação da OS antes de tentar novamente.</p>');
    await refresh();return;
   }
   if(out){
    out.replaceChildren();
    for(const x of result.resultados||[]){
      const p=document.createElement("p");
      p.textContent="OS RX-"+String(x.os||"").padStart(6,"0")+" · "+(x.ok?(x.estado||"Autorizada"):x.pendente?(x.estado||"Em processamento"):(x.erro||"Falha na emissão"))+(x.mensagem?" · "+x.mensagem:"")+(x.rps?" · RPS "+x.rps:"")+(x.compatibilidade?" · "+x.compatibilidade:"");
      out.append(p);
    }
   }
   await refresh();
   $("notice").textContent=(result.autorizadas||0)+" NFS-e autorizada(s) · "+(result.pendentes||0)+" em processamento · "+(result.falhas||0)+" falha(s).";
   modal("Resultado da emissão de NFS-e",'<div id="nfseRetornos" data-ids="'+esc(ids.join(","))+'">'+(out?.innerHTML||"")+'</div><div id="nfseDocumentos"></div><button data-fv-close>Voltar à lista</button>');
   atualizarArquivosNfse();
   if(result.pendentes)scheduleNfsePoll(true);
  }
  else if(type==="fiscalCce"){await queryCorrections(form);}
  else if(type==="fiscalMail"){
   const row=rows().find(x=>x.id===form.dataset.row),mirror=form.dataset.mirror==="1";
   if(!row||v.confirmar!=="on"||!/^\d+$/.test(v.caixa))throw Error("Confira a nota, a caixa e o destinatário.");
   if(!rowActions(row).some(x=>x[0]===(mirror?"mirror":"email")&&x[3]))throw Error("Envio indisponível para este documento.");
   const payload=new FormData();for(const k of ["para","assunto","texto","cc"])payload.append(k,v[k]||"");
   if(mirror)payload.append("anexos",new Blob([espelhoHtml(row)],{type:"text/html"}),"espelho-NF-"+(row.numero||"consulta")+".html");
   else{const x=await fiscalXml(row);payload.append("anexos",x.blob,"NF-"+(row.numero||"nota")+".xml");
    if(v.pdf==="on"&&danfeLink(row)){const response=await fetch(danfeLink(row),{credentials:"same-origin"});if(!response.ok)throw Error("PDF indisponível. Nenhum e-mail foi enviado.");const blob=await response.blob();if(blob.size>10*1024*1024)throw Error("PDF acima do limite.");payload.append("anexos",blob,(response.headers.get("X-DANFE-Origem")==="arquivo-original"?"DANFE-":"conferencia-NF-")+(row.numero||"nota")+".pdf");}}
   if(form.dataset.sent)throw Error("O envio já foi iniciado. Confira a caixa de enviados antes de repetir.");
   form.dataset.sent="1";
   const response=await fetch("/colaborador/api/email-corporativo/"+v.caixa+"/enviar",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:payload});const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw Error((result.erro||"O envio não foi confirmado.")+" Confira os enviados antes de tentar novamente.");
   modal("E-mail enviado",'<p class="note">Envio confirmado pelo serviço de e-mail corporativo.</p>');
  }else if(type==="fiscalWhatsapp"){
   const phone=String(v.telefone||"").replace(/\D/g,"");if(!/^[1-9]\d{9,14}$/.test(phone))throw Error("Informe telefone internacional válido.");
   const url="https://wa.me/"+phone+"?text="+encodeURIComponent(v.mensagem||"");
   modal("Compartilhar no WhatsApp",'<p class="note">Abra a conversa e anexe os documentos baixados. Nenhum envio automático foi realizado.</p><a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">Abrir conversa no WhatsApp</a>');
  }else if(type==="fiscalAccounts"){
   const row=rows().find(x=>x.id===form.dataset.row);if(!row||v.confirmar!=="on"||!rowActions(row).some(x=>x[0]==="accounts"&&x[3]))throw Error("Conciliação indisponível.");
   const result=await reconcile(row,"conciliar");if(!result)throw Error("Vínculo fiscal da OS não encontrado.");
   modal("Conciliação da OS",'<p>'+esc(result.estado||"Concluída")+'</p>');await refresh();
  }else if(type==="manual"){
 form.fiscalNatureza?.validateForSave();
 const {tipo,ambiente,...dados}=v,id=form.dataset.id?Number(form.dataset.id):null;
 if(dados.saida && !dados.horaEmissao){form.elements.horaEmissao.focus();throw Error("Informe a hora de emissão para comparar com a saída. Se o equipamento ainda não saiu, deixe a data e a hora de saída vazias.");}
 if(dados.saida && dados.horaEmissao && dados.horaSaida){const emitted=dados.emissao+"T"+(dados.horaEmissao.length===5?dados.horaEmissao+":00":dados.horaEmissao),left=dados.saida+"T"+(dados.horaSaida.length===5?dados.horaSaida+":00":dados.horaSaida);if(left<emitted){form.elements.horaSaida.focus();throw Error("A saída não pode ser anterior à emissão. Confira data e hora antes de salvar.");}}
 const items=nfItems(),legacy=$("nfLegacyText")?.value.trim()||"";
 const invalidItem=items.findIndex(x=>!x.descricao||!window.RodrinoxFiscalItemModel.line(x).valid);if(invalidItem>=0)throw Error("Item "+(invalidItem+1)+": confira descrição, quantidade, preço e ajustes.");
 if(legacy&&items.length)throw Error("Ainda há itens anteriores em texto. Na seção Itens da nota fiscal, transcreva-os e limpe o texto ou confirme “Usar somente os itens da tabela”.");
 const extra=Object.fromEntries(["frete","seguro","outras","desconto"].map(k=>[k,form.elements[k].value]));
 if(!Object.values(extra).every(value=>Number.isSafeInteger(window.RodrinoxFiscalItemModel.cents(value,true))))throw Error("Confira o formato dos valores de frete, seguro, outras despesas e desconto.");
 if(!legacy&&!window.RodrinoxFiscalItemModel.totals(items,extra).valid)throw Error("Confira os valores adicionais: o total da nota não pode ser negativo.");

 dados.itens=items.length?JSON.stringify(items):legacy;
 const pay=[...$("nfPayments").querySelectorAll("tr")].map(tr=>Object.fromEntries([...tr.querySelectorAll("[data-nf-pay]")].map(x=>[x.dataset.nfPay,x.value])));const legacyPay=$("nfLegacyPayText")?.value.trim()||"";if(pay.length&&legacyPay)throw Error("Ainda há parcelas anteriores em texto. Na seção Pagamento, transcreva-as ou confirme “Usar somente as parcelas da tabela”.");dados.parcelas=pay.length?JSON.stringify(pay):legacyPay;
 for(const [key,box] of [["tributosInformados","nfTaxes"],["retencoesInformadas","nfRetentions"]])dados[key]=JSON.stringify(Object.fromEntries([...$(box).querySelectorAll("[data-nf-tax]")].map(x=>[x.dataset.nfTax,x.value])));
 const reservarNumero=ambiente==="producao"&&tipo!=="Serviço"&&tipo!=="Entrada"&&dados.tipoSaida!=="DANFE";if(reservarNumero&&!dados.itens)throw Error("Adicione ao menos um item antes de reservar uma NF-e.");if(reservarNumero&&!dados.numero)throw Error("Numeração oficial indisponível. Atualize a central e reabra o formulário.");
 const result=await api("/fiscal/central/preparacoes",{tipo,ambiente,dados,id,versao:id?Number(form.dataset.version):null,reservarNumero,chave:form.dataset.key||(form.dataset.key=crypto.randomUUID())});$("dialog").close();env=ambiente;await refresh();$("notice").textContent=result.numero?"Pré-cadastro nº "+String(result.numero).padStart(6,"0")+" salvo e reservado. Selecione Enviar NF-e selecionadas para conferir e transmitir.":"Pré-cadastro salvo.";const saved=rows().find(x=>x.id==="pre:"+result.id);if(saved?.raw?.reservado){selected.clear();selected.add(saved.id);render();}
 }
  else if(type==="avulsa"){
   const file=form.elements.original.files[0];if(!file||file.size>75000)throw Error("Selecione XML de até 75 KB.");
   const r=await api("/fiscal/central/nfse-avulsa",{xml:await file.text(),ambiente:form.dataset.amb,confirmar:v.confirmar==="on"});
   env=form.dataset.amb==="2"?"homologacao":"producao";tab="nfse";await refresh();$("dialog").close();selected.add("avulsa:"+r.id);render();
  }
  else if(type==="avulsaOperar"){
   const r=await api("/fiscal/central/nfse-avulsa/"+form.dataset.id+"/operar",multipart(form,{op:form.dataset.op}));
   modal("Retorno municipal",'<p>'+esc(r.estado)+" · "+esc(r.mensagem||"")+" · "+esc(r.nota||"")+'</p>');await refresh();
  }
  else if(type==="vendaModelo"){
   const file=form.elements.original.files[0];if(file&&file.size>75000)throw Error("XML acima de 75 KB para este modelo de teste.");
   vendaSource=file?{xml:await file.text()}:{chave:v.chave};const r=await api("/fiscal/central/venda-teste/modelo",vendaSource);vendaGerar(r);
  }
  else if(type==="vendaGerar"){
   if(!vendaSource)throw Error("Reabra o modelo fiscal.");
   const r=await api("/fiscal/central/venda-teste/gerar",{...vendaSource,sku:v.sku,documento:v.documento,quantidade:v.quantidade,preco:v.preco,confirmar:v.confirmar==="on"});
   env="homologacao";tab="nfe";selected.clear();await refresh();selected.add("draft:"+r.id);render();
   modal("NF-e de teste gerada",'<p class="note">Rascunho de homologação nº '+esc(r.id)+' · série 888. Ainda não transmitido.</p><p>Valor: '+money(r.valor)+' · ICMS: '+money(r.tributos.icms)+' · IBS: '+money(r.tributos.ibs)+' · CBS: '+money(r.tributos.cbs)+'</p><div class="formactions"><a href="'+root+'/fiscal/rascunhos/'+esc(r.id)+'/xml">Baixar XML</a><button data-do="testform">Abrir homologação</button></div>');
  }
  else if(type==="evento"){
   const response=await api("/fiscal/central/eventos",{chave:form.dataset.key,ambiente:form.dataset.amb,tipo:v.tipo,justificativa:v.justificativa,confirmar:v.confirmar==="on"});
   modal("Evento preparado",'<p class="note">Rascunho salvo. Nenhum cancelamento foi transmitido à SEFAZ.</p><div class="formactions"><a href="'+root+'/fiscal/central/eventos/'+esc(response.id)+'/xml">Baixar XML</a><button type="button" data-event-send="'+esc(response.id)+'" data-amb="'+esc(form.dataset.amb)+'" data-tipo="'+esc(v.tipo)+'" data-nf="'+esc(Number(form.dataset.key.slice(25,34)))+'">'+(form.dataset.amb==="1"?"Revisar envio do cancelamento":"Enviar teste")+'</button></div>');
  }
  else if(type==="eventSend"){
   const production=form.dataset.amb==="1";
   if(production&&(!form.elements.semCirculacao.checked||!form.elements.confirmar.checked))throw Error("Confirme expressamente a ausência de circulação e o cancelamento real.");
   const response=await api("/fiscal/central/eventos/"+form.dataset.id+"/enviar",multipart(form,production?{
    confirmar:"sim",semCirculacao:"sim",...(form.elements.cienciaForaPrazo.checked?{cienciaForaPrazo:"sim"}:{})
   }:{}));
   modal("Retorno do evento",'<p class="note '+(response.estado==="registrado"?"":"warning")+'">'+esc(response.estado==="registrado"?"Cancelamento registrado pela SEFAZ.":"O cancelamento não foi confirmado. Consulte a situação antes de tentar novamente.")+'</p><p>'+
    esc(response.codigo||"—")+" · "+esc(response.mensagem||"—")+" · protocolo "+esc(response.protocolo||"—")+'</p>');
   await refresh();
  }
  else if(type==="model"){const r=await api("/fiscal/producao/modelo",{...v,serieOrigem:Number(v.serieOrigem),numeroOrigem:Number(v.numeroOrigem),serie:Number(v.serie),numero:Number(v.numero)});xmlProd(r.xml);}
  else if(type==="digitalCertificate"){
   const file=form.elements.certificado.files[0],password=form.elements.senha.value;
   const out=$("digitalCertificateResult");out.hidden=true;out.textContent="";
   if(!["producao","homologacao"].includes(v.ambiente))throw Error("Selecione o ambiente do teste.");
   if(!!file!==!!password)throw Error("Selecione o arquivo A1 e informe a senha correspondente, ou deixe os dois campos em branco para utilizar o certificado já configurado.");
   if(file&&(!/\.(pfx|p12)$/i.test(file.name)||!file.size||file.size>900000))throw Error("Selecione um certificado .pfx ou .p12 de até 900 KB.");
   const path=v.ambiente==="producao"?"/fiscal/producao/operar/status":"/fiscal/testar/status";
   const result=await api(path,multipart(form));
   out.textContent="SEFAZ-SP · "+(v.ambiente==="producao"?"Produção":"Homologação")+" · Código "+(result.codigo||"não informado")+" · "+(result.mensagem||result.motivo||"Resposta recebida")+". Nenhuma nota foi transmitida.";out.hidden=false;
  }
  else if(type==="prodStatus"){
   if(!form.elements.certificado.files[0]||!form.elements.senha.value)throw Error("Selecione o certificado A1 e informe a senha.");
   const result=await api("/fiscal/producao/operar/status",multipart(form));
   const out=$("prodStatusResult");out.hidden=false;out.textContent="SEFAZ-SP · Produção · Código "+(result.codigo||"não informado")+" · "+(result.mensagem||result.motivo||"Resposta recebida")+". Nenhuma nota foi transmitida.";
  }
  else if(type==="xmlprod"){
   const file=v.xml?.trim()?new Blob([v.xml.trim()],{type:"application/xml"}):form.elements.nota.files[0];
   if(!file||file.size>900000)throw Error("Selecione ou preencha um XML de até 900 KB.");
   const prepId=form.dataset.prep;
   if(prepId&&v.conferirXml!=="on")throw Error("Confirme a conferência da ficha e do XML antes de vincular.");
   const b=new FormData();b.append("nota",file,"nota.xml");if(prepId)b.append("preparacao",prepId);
   const result=await api("/fiscal/producao/rascunhos",b);$("dialog").close();await refresh();
   if(prepId){
    const saved=rows().find(x=>x.source==="prod"&&x.key===result.chave);
    if(!saved||productionSelection([saved]).mode!=="send"){
     $("notice").textContent="XML recebido pelo servidor. Atualize a central e confira a NF-e de número "+String(result.numero||"")+" antes de transmitir.";return;
    }
    selected.clear();selected.add(saved.id);render();
    $("notice").textContent="XML fiscal vinculado. NF-e "+saved.numero+" pronta para revisão; ainda não transmitida.";
    modal("XML vinculado · revisar envio em produção",'<div class="nf-production-steps"><b>1 · Número reservado</b><b>2 · XML vinculado</b><strong>3 · Confirmar envio</strong></div><p class="note">Rascunho fiscal salvo. Nenhuma transmissão foi realizada.</p><p><b>NF-e '+esc(saved.numero)+' / série '+esc(saved.serie)+'</b></p><p>Destinatário: '+esc(saved.name)+' · '+esc(saved.doc||"")+'</p><p>Valor do XML: <b>'+money(saved.amount)+'</b></p><p>Chave: '+esc(saved.key)+'</p><div class="formactions"><button type="button" data-fiscal-extra="details" data-row="'+esc(saved.id)+'">Visualizar XML e dados da nota</button><button type="button" class="primary" data-fiscal-extra="send" data-row="'+esc(saved.id)+'">Revisar e confirmar envio</button></div>');
   }
  }
  else if(type==="test"){const op=e.submitter?.value||"status",file=form.elements.nota.files[0];if(op==="autorizar"&&!file&&!v.rascunho)throw Error("Selecione um XML ou rascunho.");const b=multipart(form,op==="autorizar"&&!file?{rascunho:v.rascunho}:{});if(op==="autorizar"&&file)b.append("nota",file);const r=await api("/fiscal/testar/"+op,b);$("error").textContent="Retorno: "+(r.codigo||"")+" · "+(r.mensagem||r.motivo||"")+" "+(r.protocolo||"");await refresh();}
  else if(type==="giss"){const op=e.submitter?.value||"conexao";const r=await api("/fiscal/testar/nfse-"+op,multipart(form,{im:v.im}));$("error").textContent="Retorno: "+(r.estado||r.ambiente||"")+" · "+(r.mensagem||"")+" "+(r.protocolo||"");await refresh();}
  else if(type==="batch"){
   const op=form.dataset.op,amb=form.dataset.env,list=selRows().filter(x=>amb==="producao"?x.source==="prod"&&(op==="consultar"||["rascunho","rejeitada"].includes(x.state)):x.source==="draft");
   if(amb==="producao"&&(!form.elements.certificado.files[0]||!form.elements.senha.value))throw Error("Selecione o A1 e informe a senha.");
   if(amb==="producao"&&op==="autorizar"&&(!v.confirmar||productionSelection(selRows()).mode!=="send"))throw Error("Confirme a transmissão em produção e selecione somente rascunhos aptos.");
   const out=$("batchResult");out.replaceChildren();
   for(const x of list){try{if(amb==="producao")await reconcile(x,"revisar-fiscal");
   const r=await api(amb==="producao"?"/fiscal/producao/operar/"+op:"/fiscal/testar/autorizar",multipart(form,amb==="producao"?{chave:x.key,hash:x.raw.hash,confirmar:op==="autorizar"?"1":undefined}:{rascunho:String(x.raw.id)}));const p=document.createElement("p");p.textContent=x.numero+": "+(r.codigo||"")+" "+(r.mensagem||"")+" "+(r.protocolo||"");out.append(p);if(amb==="producao"){try{const d=await reconcile(x,"conciliar");if(d)p.textContent+=" · OS: "+d.estado;}catch(err){p.textContent+=" · Conciliação pendente: "+err.message;}}if(op==="autorizar"&&!r.protocolo){const msg=document.createElement("p");msg.textContent="Envio interrompido. Consulte a situação antes de repetir.";out.append(msg);break;}}catch(err){const p=document.createElement("p");p.textContent=x.numero+": "+err.message+" · Lote interrompido.";out.append(p);break;}}
   await refresh();
  }
 }catch(err){error(err);}finally{if(form.elements.senha)form.elements.senha.value="";if(type==="digitalCertificate"&&form.elements.certificado)form.elements.certificado.value="";delete form.dataset.busy;buttons.forEach((b,i)=>b.disabled=disabledBefore[i]);if(manualForm&&$("nfSaveStatus")?.classList.contains("saving"))nfSaveStatus();}
});
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b||b.disabled)return;
 if(b.dataset.servico){
  const row=rows().find(x=>x.id===b.dataset.doc);
  if(!nfseOs(row))return;
  try{
   if(b.dataset.servico==="cancelar")await gerenciarCancelamento(row);
   if(b.dataset.servico==="emitir"&&fiscalAccess.emitir)await nfseBatchReview([row]);
   if(b.dataset.servico==="consultar"&&fiscalAccess.emitir)await consultarNfseSelecionadas([row]);
  }catch(err){error(err);}
  return;
 }
 if(b.id==="fiscalConfigToggle"){configToggle();return;}
 if(b.dataset.configFiscal){if($("dialogBody").querySelector('[data-busy="1"]'))return;try{await openFiscalConfig(b.dataset.configFiscal);}catch(err){error(err);}return;}
 if(b.hasAttribute("data-nfse-config")){try{await nfseBatchConfig();}catch(err){error(err);}return;}
 if(b.dataset.nfseRow){const row=rows().find(x=>x.id===b.dataset.nfseRow);if(row)void nfseBatchReview([row]).catch(error);return;}
 if(b.hasAttribute("data-nfse-test")){
  const out=$("nfseConfigTestResult");b.disabled=true;if(out)out.textContent="Testando certificado e comunicação com o provedor…";
  try{const r=await api("/fiscal/central/nfse-lote/testar",{});if(out)out.textContent=r.mensagem||"Configuração validada.";}
  catch(err){if(out)out.textContent=err.message;else error(err);}
  finally{b.disabled=false;}
  return;
 }
 if(b.hasAttribute("data-config-cce-more")){
  const f=$("configCceForm");if(!f||f.dataset.busy)return;f.dataset.busy="1";b.disabled=true;$("error").textContent="";
  try{await queryCorrections(f,true);}catch(err){error(err);b.hidden=false;}finally{delete f.dataset.busy;b.disabled=false;}return;
 }
 if(b.dataset.tab&&b.closest("main > nav.tabs")){fiscalEnvTouched=true;tab=b.dataset.tab;clearFilters();return;}
 if(b.dataset.env){fiscalEnvTouched=true;env=b.dataset.env;clearFilters();return;}
 if(Object.hasOwn(b.dataset,"kind")){kind=b.dataset.kind;pg=1;selected.clear();render();return;}
 if(b.dataset.page){pg=Number(b.dataset.page);render();return;}
 if(b.hasAttribute("data-nf-cancel")){if(!$("nfManual")?.dataset.busy)$("dialog").close();return;}
 if(b.dataset.nfReplaceLegacy){
  const form=$("nfManual");if(!form||form.dataset.busy)return;
  const isItems=b.dataset.nfReplaceLegacy==="items",isPayments=b.dataset.nfReplaceLegacy==="payments";
  if(!isItems&&!isPayments)return;
  const field=$(isItems?"nfLegacyText":"nfLegacyPayText"),table=$(isItems?"nfItems":"nfPayments");
  if(!field||!table?.querySelector("tr")){nfSaveStatus(isItems?"Adicione os itens corretos na tabela antes de substituir o texto anterior.":"Adicione as parcelas corretas na tabela antes de substituir o texto anterior.");return;}
  if(!confirm(isItems?"Confirma que somente os itens da tabela devem constar neste pré-cadastro? Os itens anteriores em texto não serão incluídos.":"Confirma que somente as parcelas da tabela devem constar neste pré-cadastro? As parcelas anteriores em texto não serão incluídas."))return;
  field.value="";b.closest(".nf-legacy-review").hidden=true;if(isItems)nfTotals();nfSaveStatus();return;
 }
 if(b.hasAttribute("data-nf-sumtax")){try{const totals=window.RodrinoxFiscalItemModel.taxTotals(nfItems());let count=0;for(const [box,key] of [["nfTaxes","taxes"],["nfRetentions","retentions"]])for(const input of $(box).querySelectorAll("[data-nf-tax]")){const value=totals[key][input.dataset.nfTax];if(value!==undefined){input.value=(value/100).toFixed(2).replace(".",",");count++;}}$("nfTaxSumStatus").textContent=count?count+" totais atualizados. Confira os valores antes de salvar.":"Preencha os valores tributários nas abas dos itens para somar.";}catch(e){$("nfTaxSumStatus").textContent=e.message;}return;}

 if(b.hasAttribute("data-nf-addpay")){nfAddPayment();return;}
 if(b.hasAttribute("data-nf-remove-pay")){b.closest("tr").remove();return;}
 if(b.hasAttribute("data-nf-add")){nfAddItem();return;}
 if(b.hasAttribute("data-nf-remove")){b.closest("tr").remove();nfTotals();return;}
 if(b.hasAttribute("data-nf-product")){nfOpenCatalog();return;}
 if(b.hasAttribute("data-nf-client")){try{await nfLookup("clients");}catch(err){error(err);}return;}
 if(b.hasAttribute("data-nf-ibge")){await nfBuscarIbge();return;}
 if(Object.hasOwn(b.dataset,"nfCatalogPick")){nfSelectProduct(nfCatalogRows[Number(b.dataset.nfCatalogPick)],nfCatalogForm);return;}
 if(b.dataset.nfPick){try{await nfPick(b.dataset.nfPick,Number(b.dataset.index));}catch(err){error(err);}return;}
 if(b.dataset.nfLink){const row=rows().find(x=>x.id===b.dataset.nfLink);if(row?.raw?.reservado)directSend([row]);return;}
 if(b.hasAttribute("data-fv-close")){$("dialog").close();return;}
 if(b.dataset.fvEdit){const row=rows().find(x=>x.id===b.dataset.fvEdit);if(row?.source==="pre")manual(row);return;}
 if(b.dataset.fiscalReopen){const row=rows().find(x=>x.id===b.dataset.fiscalReopen);if(row)reopenFiscal(row);return;}
 if(Object.hasOwn(b.dataset,"fvItem")){const panel=$("dialogBody").querySelector('[data-fv-item-panel="'+Number(b.dataset.fvItem)+'"]');if(panel){panel.open=true;panel.scrollIntoView({block:"start"});panel.querySelector("summary")?.focus({preventScroll:true});}return;}
 if(b.hasAttribute("data-row-close")){closeRowMenu(true);return;}
 if(b.dataset.rowAction){const row=rows().find(x=>x.id===$("rowMenu").dataset.row),act=b.dataset.rowAction;closeRowMenu();try{await runRowAction(row,act);}catch(err){error(err);}return;}
 if(b.dataset.open){openRowMenu(b,rows().find(x=>x.id===b.dataset.open));return;}
 if(b.hasAttribute("data-print-label")){const label=$("dialogBody").querySelector(".label-preview");if(label){$("printArea").innerHTML="<article>"+label.outerHTML+"</article>";window.print();}return;}
 if(b.dataset.fiscalExtra){const row=rows().find(x=>x.id===b.dataset.row);if(!row)return;if(b.dataset.fiscalExtra==="details"){info(row);return;}selected.clear();selected.add(row.id);render();batch(b.dataset.fiscalExtra==="consult"?"consultar":"autorizar");return;}
 if(b.dataset.os){osFrame(b.dataset.os);return;}
 if(b.dataset.model){model(rows().find(x=>x.id===b.dataset.model));return;}
 if(b.dataset.sale){if(!confirm("Conferiu se este pedido já foi faturado? Preparar sem transmitir?"))return;try{b.disabled=true;const r=await api("/fiscal/central/vendas/"+b.dataset.sale+"/preparar",{confirmar:true});env="producao";tab="nfe";await refresh();const row=rows().find(x=>x.id==="pre:"+r.id);if(row)info(row);else $("dialog").close();}catch(err){error(err);}finally{b.disabled=false;}return;}
 if(b.dataset.avulsaOp){avulsaOperar(rows().find(x=>x.id===b.dataset.avulsaOp),b.dataset.op);return;}
 if(b.dataset.venda){vendaModelo(rows().find(x=>x.id===b.dataset.venda));return;}
 if(b.dataset.events){try{await eventos(rows().find(x=>x.id===b.dataset.events));}catch(err){error(err);}return;}
 if(b.dataset.eventSend){eventSend(b.dataset.eventSend,b.dataset.amb,b.dataset.tipo,b.dataset.nf);return;}
 if(b.dataset.eventConsult){try{await eventConsult(b.dataset.eventConsult);}catch(err){error(err);}return;}
 if(b.dataset.do){switch(b.dataset.do){case "manual":manual();break;case "alternatives":fiscalAlternatives();break;case "avulsa":avulsa();break;case "os":osFrame();break;case "vendaModelo":vendaModelo();break;case "espelho":printSelected();break;case "xmlprod":xmlProd();break;case "model":model();break;case "testform":testForm();break;case "service":service();break;case "generate":try{b.disabled=true;await api("/fiscal/rascunho",{});await refresh();testForm();}catch(err){error(err);}finally{b.disabled=false;}break;}return;}
});
$("rows").addEventListener("change",e=>{const id=e.target.dataset.select;if(!id)return;e.target.checked?selected.add(id):selected.delete(id);render();});
$("all").addEventListener("change",()=>{const checked=$("all").checked;for(const x of filtered().slice((pg-1)*pageSize,pg*pageSize))checked?selected.add(x.id):selected.delete(x.id);render();});
$("pages").addEventListener("change",e=>{if(e.target.id!=="pageSize")return;const value=Number(e.target.value);pageSize=[20,50,100,500,1000].includes(value)?value:20;pg=1;render();});
$("filters").addEventListener("submit",e=>{e.preventDefault();pg=1;render();});
$("search").addEventListener("input",()=>{pg=1;render();});$("status").addEventListener("change",()=>{pg=1;render();});
$("include").onclick=()=>include().catch(error);$("otherInclude").onclick=fiscalAlternatives;$("reload").onclick=()=>{nfsePollAttempts=0;refresh();};$("clear").onclick=clearFilters;$("close").onclick=()=>{if(!$("dialogBody").querySelector('[data-busy="1"]'))$("dialog").close();};$("dialog").addEventListener("cancel",e=>{if($("dialogBody").querySelector('[data-busy="1"]'))e.preventDefault();});$("send").onclick=()=>batch("autorizar");$("consult").onclick=()=>batch("consultar");$("print").onclick=danfeSelected;$("export").onclick=exportSelected;$("test").onclick=()=>tab==="nfse"?service():testForm();$("prodStatus").onclick=productionStatus;$("os").onclick=()=>osFrame();$("sales").onclick=()=>salesQueue().catch(error);$("avulsa").onclick=avulsa;
$("fiscalBase").onchange=()=>{fiscalBase=$("fiscalBase").value;selected.clear();pg=1;render();};
$("moreArchive").onclick=async()=>{try{$("moreArchive").disabled=true;await loadArchive(true);render();}catch(e){$("notice").textContent=e.message;}finally{$("moreArchive").disabled=false;}};
document.addEventListener("pointerdown",e=>{if(!$("rowMenu").hidden&&!$("rowMenu").contains(e.target)&&!e.target.closest("[data-open]"))closeRowMenu();});
document.addEventListener("keydown",e=>{const m=$("rowMenu");if(m.hidden)return;if(e.key==="Escape"){e.preventDefault();closeRowMenu(true);return;}if(["ArrowDown","ArrowUp","Home","End"].includes(e.key)){const items=[...m.querySelectorAll("[data-row-action]:not(:disabled)")];if(!items.length)return;e.preventDefault();const i=items.indexOf(document.activeElement);items[e.key==="Home"?0:e.key==="End"?items.length-1:e.key==="ArrowDown"?(i+1)%items.length:(i<=0?items.length-1:i-1)].focus();}else if(e.key==="Tab")closeRowMenu();});
window.addEventListener("resize",()=>closeRowMenu());window.addEventListener("scroll",e=>{if(!(e.target instanceof Node)||!$("rowMenu").contains(e.target))closeRowMenu();},true);
document.addEventListener("input",e=>{const nfForm=e.target.closest("#nfManual");if(nfForm && e.target.name==="saida" && !e.target.value){nfForm.elements.horaSaida.value="";nfSaveStatus();}if(nfForm)nfTotals();if(e.target.id==="nfProductQuery"){nfHideSuggestions();if(e.target.value.trim())nfSearchTimer=setTimeout(nfSuggest,220);}if(e.target.id==="nfCatalogQuery"){clearTimeout(nfSearchTimer);nfBrowseSeq++;nfSearchTimer=setTimeout(()=>nfBrowse(1),220);}});
document.addEventListener("change",e=>{const form=e.target.closest("#nfManual");if(form && e.target.name==="saida" && !e.target.value){form.elements.horaSaida.value="";nfSaveStatus();}});
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".nf-product-combo")&&!e.target.closest("[data-nf-product]"))nfHideSuggestions();});
document.addEventListener("keydown",e=>{if(e.target.id!=="nfProductQuery")return;const box=$("nfProducts"),buttons=[...box.querySelectorAll('[role="option"]')];if(e.key==="Enter"){e.preventDefault();if(!box.hidden&&nfSuggestIndex>=0&&buttons[nfSuggestIndex])buttons[nfSuggestIndex].click();else nfOpenCatalog();}else if(e.key==="Escape"&&!box.hidden){e.preventDefault();e.stopPropagation();nfHideSuggestions();}else if(["ArrowDown","ArrowUp"].includes(e.key)&&buttons.length){e.preventDefault();nfSuggestIndex=e.key==="ArrowDown"?(nfSuggestIndex+1)%buttons.length:(nfSuggestIndex<=0?buttons.length-1:nfSuggestIndex-1);buttons.forEach((b,i)=>b.setAttribute("aria-selected",String(i===nfSuggestIndex)));e.target.setAttribute("aria-activedescendant",buttons[nfSuggestIndex].id);buttons[nfSuggestIndex].scrollIntoView({block:"nearest"});}});
$("nfCatalogClose").onclick=()=>$("nfCatalog").close();
$("nfCatalogSearch").onclick=()=>{clearTimeout(nfSearchTimer);nfBrowse(1);};
$("nfCatalogClear").onclick=()=>{$("nfCatalogQuery").value="";clearTimeout(nfSearchTimer);nfBrowse(1);};
$("nfCatalogPrev").onclick=()=>nfBrowse(nfCatalogPage-1);
$("nfCatalogNext").onclick=()=>nfBrowse(nfCatalogPage+1);
$("nfCatalogQuery").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();clearTimeout(nfSearchTimer);nfBrowse(1);}});
$("nfCatalog").addEventListener("close",()=>{nfBrowseSeq++;clearTimeout(nfSearchTimer);nfCatalogForm=null;if($("dialog").open)$("nfProductQuery")?.focus({preventScroll:true});});
$("dialog").addEventListener("close",()=>{nfHideSuggestions();if($("nfCatalog").open)$("nfCatalog").close();const certificate=$("dialogBody").querySelector('[data-form="digitalCertificate"]');if(certificate){certificate.reset();$("fiscalConfigToggle").focus();}});
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".fiscal-config-wrap")&&!$("fiscalConfigMenu").hidden)configClose();});
document.addEventListener("keydown",e=>{if($("fiscalConfigMenu").hidden)return;if(e.key==="Escape"){e.preventDefault();configClose(true);return;}if(["ArrowDown","ArrowUp","Home","End"].includes(e.key)&&e.target.closest(".fiscal-config-wrap")){e.preventDefault();const items=[...$("fiscalConfigMenu").querySelectorAll("button")],i=items.indexOf(document.activeElement);items[e.key==="Home"?0:e.key==="End"?items.length-1:e.key==="ArrowDown"?(i+1)%items.length:(i<=0?items.length-1:i-1)].focus();}});
document.addEventListener("focusin",e=>{if(!$("fiscalConfigMenu").hidden&&!e.target.closest(".fiscal-config-wrap"))configClose();});
let fiscalEnvTouched=false;
render();
(async()=>{try{fiscalAccess=await api("/fiscal/acesso");render();}catch(e){$("notice").textContent=e.message;return;}try{fiscalSettings=await api(fiscalSettingsPath);if(!initialContext&&!fiscalEnvTouched&&!selected.size&&tab==="nfe")env=fiscalSettings.dados.nfe?.ambiente||env;render();}catch(e){$("notice").textContent="Preferências fiscais indisponíveis: "+e.message;}await refresh();})();

