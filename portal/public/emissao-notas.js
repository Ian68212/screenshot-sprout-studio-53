"use strict";
const $=id=>document.getElementById(id), root="/colaborador/api/erp-historico", esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>v==null||v===""||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const day=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v||""))?String(v).slice(0,10):"";
const br=v=>day(v)?day(v).split("-").reverse().join("/"):"—";
const normalize=v=>String(v??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const entry=new URLSearchParams(location.search),contextOS=entry.get("os"),contextDoc=entry.get("documento");
let initialContext=!!(contextOS&&contextDoc&&[contextOS,contextDoc].every(v=>/^[1-9]\d{0,15}$/.test(v)));
let tab="nfe",env=initialContext?"producao":"homologacao",kind="",pg=1,selected=new Set(),data={pre:[],prod:[],archive:[],test:[],drafts:[],os:[],nfse:null,avulsas:[],series:[]},cursor=null,loaded=false,locked=false;
const types=["Venda","Remessa","Retorno","Devolução","Complementar"];
async function api(path,body){
 let opts={credentials:"same-origin",cache:"no-store"};
 if(body!==undefined){opts.method="POST";opts.headers={"X-Portal":"1"};if(body instanceof FormData)opts.body=body;else {opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(body);}}
 const response=await fetch(root+path,opts);const d=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(d.erro||(response.status===403?"Acesso fiscal administrativo necessário.":"Falha na consulta ("+response.status+")."));
 return d;
}
function operation(v){const x=normalize(v);if(/devolu/.test(x))return "Devolução";if(/retorno/.test(x))return "Retorno";if(/remessa/.test(x))return "Remessa";if(/complement/.test(x))return "Complementar";if(/venda/.test(x))return "Venda";return "";}
function label(s){return ({rascunho:"Rascunho",autorizada:"Autorizada",pendente:"Pendente",em_consulta:"Em consulta",rejeitada:"Rejeitada",cancelada:"Cancelada",preparacao:"Pré-cadastro",arquivo:"Autorizada no XML",recebido:"Recebido"})[s]||s||"Sem situação";}
function stateOf(x){const s=normalize(x);return /autorizad/.test(s)?"autorizada":/cancelad/.test(s)?"cancelada":/recusad|rejeitad/.test(s)?"rejeitada":/rascunho/.test(s)?"rascunho":"pendente";}
function rows(){
 const pre=data.pre.filter(x=>x.ambiente===env&&(tab==="nfse"?x.tipo==="Serviço":x.tipo!=="Serviço")).map(x=>({id:"pre:"+x.id,source:"pre",type:x.tipo,numero:x.dados.numero,serie:x.dados.serie,date:x.dados.emissao||x.criado_em,name:x.dados.cliente,doc:x.dados.documento,nature:x.dados.natureza,state:"preparacao",raw:x}));
 if(tab==="nfse"){
  const avulsas=data.avulsas.filter(x=>x.ambiente===(env==="homologacao"?"2":"1")).map(x=>({id:"avulsa:"+x.id,source:"avulsa",type:"Serviço",numero:x.nota||x.numero,serie:x.serie,date:x.dia||x.criado_em,name:x.documento,nature:x.descricao,state:stateOf(x.estado),amount:x.valor,protocol:x.protocolo,raw:x,xml:root+"/fiscal/central/nfse-avulsa/"+x.id+"/xml"}));
  if(env==="homologacao"){const x=data.nfse;return [...pre,...avulsas,...(x?[{id:"giss:test",source:"giss",type:"Serviço",numero:x.numero||x.rps||"",date:x.dia||"",name:"Teste GissOnline",nature:"RPS de homologação",state:stateOf(x.estado),raw:x,xml:x.estado==="Autorizado"?root+"/fiscal/nfse-teste/xml":null}]:[])];}
  return [...pre,...avulsas,...data.os.filter(x=>x.tipo==="NFS-e").map(osRow)];
 }
 if(env==="homologacao"){
  const issued=new Set(data.test.map(x=>x.chave.slice(22,34)));
  return [...pre,...data.drafts.filter(x=>!issued.has("888"+String(x.id).padStart(9,"0"))).map(x=>({id:"draft:"+x.id,source:"draft",type:"Venda",numero:x.id,serie:888,name:"NF-e de teste",nature:"Modelo de homologação",state:"rascunho",raw:x,xml:root+"/fiscal/rascunhos/"+x.id+"/xml"})),...data.test.map(x=>({id:"test:"+x.chave,source:"test",numero:Number(x.chave.slice(25,34)),serie:Number(x.chave.slice(22,25)),date:x.criado_em,name:"NF-e de homologação",nature:"Teste SEFAZ-SP",state:x.protocolo?"autorizada":"pendente",protocol:x.protocolo,key:x.chave,raw:x,xml:x.protocolo?root+"/fiscal/testes/"+x.chave+"/xml":null}))];
 }
 const prod=data.prod.map(x=>({id:"prod:"+x.chave,source:"prod",type:operation(x.natureza),numero:x.numero,serie:x.serie,date:x.data||x.criado_em,name:x.destinatario,doc:x.documento,nature:x.natureza||"NF-e",state:x.estado,amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x,xml:root+"/fiscal/producao/notas/"+x.chave+"/xml"}));
 const keys=new Set(prod.map(x=>x.key));
 const archive=data.archive.filter(x=>!keys.has(x.chave)).map(x=>({id:"archive:"+x.chave,source:"archive",type:operation(x.natureza),numero:x.numero,serie:x.serie,date:x.data,name:x.destinatario,doc:x.documento,nature:x.natureza,state:"arquivo",amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x,xml:root+"/documentos/"+x.arquivo}));
 for(const x of archive)keys.add(x.key);
 return [...pre,...prod,...data.os.filter(x=>x.tipo!=="NFS-e"&&!keys.has(x.chave)).map(osRow),...archive];
}
function osRow(x){return {id:"os:"+x.id,source:"os",type:x.tipo==="NF-e"?"Venda":x.tipo==="NFS-e"?"Serviço":x.tipo,numero:x.numero,date:x.data||x.criado,name:x.pessoa||"OS RX-"+x.os,nature:x.tipo+" · OS RX-"+x.os,state:stateOf(x.estado),amount:x.valor,key:x.chave,protocol:x.protocolo,raw:x};}
function filtered(){const q=normalize($("search").value),st=$("status").value,a=$("from").value,b=$("to").value;return rows().filter(x=>(!kind||x.type===kind)&&(!q||normalize([x.numero,x.serie,x.name,x.doc,x.key,x.nature].join(" ")).includes(q))&&(!st||x.state===st||(st==="autorizada"&&x.state==="arquivo"))&&(!a||day(x.date)>=a)&&(!b||day(x.date)&&day(x.date)<=b));}
function selRows(){return rows().filter(x=>selected.has(x.id));}
function render(){
 const all=rows(),list=filtered(),count=Math.max(1,Math.ceil(list.length/12));pg=Math.max(1,Math.min(pg,count));
 const visible=list.slice((pg-1)*12,pg*12),s=selRows();
 $("title").textContent=tab==="nfe"?"Notas fiscais de saída":"Notas fiscais de serviço";
 $("subtitle").textContent=env==="homologacao"?"Ambiente de testes: sem valor fiscal.":"Ambiente de produção: documentos fiscais reais e pré-cadastros.";
 $("kindbar").hidden=tab!=="nfe";document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("selected",b.dataset.tab===tab));document.querySelectorAll("[data-env]").forEach(b=>b.classList.toggle("selected",b.dataset.env===env));document.querySelectorAll("[data-kind]").forEach(b=>b.classList.toggle("selected",b.dataset.kind===kind));
 $("envHint").textContent=env==="homologacao"?"Nenhuma nota real será emitida.":"Revise a operação antes de transmitir.";
 $("kpis").innerHTML=[["Registros carregados",all.length],["Rascunhos / pré-cadastros",all.filter(x=>["rascunho","preparacao"].includes(x.state)).length],["Autorizadas / XML",all.filter(x=>["autorizada","arquivo"].includes(x.state)).length],["Pendentes / rejeitadas",all.filter(x=>["pendente","rejeitada","em_consulta"].includes(x.state)).length]].map(([n,v])=>'<div class="kpi"><b>'+v+'</b><span>'+esc(n)+'</span></div>').join("");
 $("rows").innerHTML=visible.length?visible.map(x=>'<tr><td><input type="checkbox" data-select="'+esc(x.id)+'" '+(selected.has(x.id)?"checked":"")+' aria-label="Selecionar nota"></td><td><b>'+esc(x.numero||"—")+'</b>'+(x.serie!=null?'<div class="small">Série '+esc(x.serie)+'</div>':"")+'</td><td>'+br(x.date)+'</td><td>'+esc(x.name||"—")+(x.doc?'<div class="small">'+esc(x.doc)+'</div>':"")+'</td><td>'+esc(x.nature||x.type||"—")+'<div class="small">'+esc(({prod:"Portal próprio",archive:"Histórico importado",pre:"Não fiscal",os:"Ordem de serviço",test:"Teste",draft:"Teste",giss:"GissOnline teste",avulsa:"NFS-e avulsa"})[x.source])+'</div></td><td><span class="chip '+esc(x.state)+'">'+esc(label(x.state))+'</span></td><td>'+money(x.amount)+'</td><td><button class="rowbtn" data-open="'+esc(x.id)+'" aria-label="Abrir registro">•••</button></td></tr>').join(""):'<tr><td colspan="8">Nenhum registro encontrado nesta consulta.</td></tr>';
 $("all").checked=visible.length>0&&visible.every(x=>selected.has(x.id));$("all").indeterminate=visible.some(x=>selected.has(x.id))&&!$("all").checked;
 $("count").textContent=list.length+" registro(s) · Página "+pg+" de "+count;$("pages").innerHTML='<button data-page="'+(pg-1)+'" '+(pg===1?"disabled":"")+'>‹ Anterior</button> <button data-page="'+(pg+1)+'" '+(pg===count?"disabled":"")+'>Próxima ›</button>';
 $("moreArchive").hidden=tab!=="nfe"||env!=="producao"||!cursor;
 $("total").textContent=all.length;$("selectedCount").textContent=s.length;$("selectedTotal").textContent=money(s.reduce((a,x)=>a+(Number(x.amount)||0),0));
 $("send").textContent=tab==="nfse"?"Emitir / consultar serviço":"↗ Enviar NF-e selecionadas";$("send").disabled=tab==="nfe"?!s.some(x=>env==="producao"?x.source==="prod"&&["rascunho","rejeitada"].includes(x.state):x.source==="draft"):false;
 $("consult").disabled=tab==="nfse"?false:!(env==="producao"&&s.some(x=>x.source==="prod"));
 $("sales").hidden=tab!=="nfe";$("avulsa").hidden=tab!=="nfse";$("print").disabled=!s.length;$("export").disabled=!s.some(x=>x.xml);
 $("series").textContent=env==="homologacao"?"Série de teste separada da produção.":data.series.map(x=>"Série "+x.serie+": histórico "+x.historico+", portal "+x.local+(x.proximo?" · última externa informada "+x.ultimoExterno+" · próximo número na base "+x.proximo:"")).join(" · ")||"Numeração ainda não consultada.";
}
function modal(title,body){$("dialogTitle").textContent=title;$("dialogBody").innerHTML=body;$("error").textContent="";if(!$("dialog").open)$("dialog").showModal();}
function error(e){$("error").textContent=e.message||String(e);$("notice").textContent=e.message||String(e);}
function reset(){pg=1;selected.clear();kind="";render();}
function clearFilters(){["search","status","from","to"].forEach(id=>$(id).value="");reset();}
async function loadArchive(next=false){const path="/fiscal/central/arquivo"+(next&&cursor?"?cursor="+cursor:"");const res=await api(path);const m=new Map((next?data.archive:[]).map(x=>[x.chave,x]));for(const x of res.notas||[])if(!m.has(x.chave))m.set(x.chave,x);data.archive=[...m.values()];cursor=res.proximo;}
async function refresh(){
 if(locked)return;locked=true;$("reload").disabled=true;$("notice").textContent="Consultando registros oficiais…";
 const tasks=[["pre",api("/fiscal/central/preparacoes")],["prod",api("/fiscal/producao")],["test",api("/fiscal/testes")],["drafts",api("/fiscal/rascunhos")],["os",api("/fiscal/central/oficina")],["nfse",api("/fiscal/nfse-teste")],["avulsas",api("/fiscal/central/nfse-avulsa")],["archive",loadArchive(false)]];
 const results=await Promise.allSettled(tasks.map(t=>t[1]));const failures=[];
 results.forEach((r,i)=>{const k=tasks[i][0];if(r.status==="rejected"){failures.push(k);return;}if(k==="prod"){data.prod=r.value.notas||[];data.series=r.value.series||[];}else if(k!=="archive")data[k]=r.value;});
 if(initialContext){
  initialContext=false;const d=data.os.find(x=>String(x.os)===contextOS&&String(x.id)===contextDoc);
  if(d){tab=d.tipo==="NFS-e"?"nfse":"nfe";const row=rows().find(x=>d.chave&&x.key===d.chave)||rows().find(x=>x.id==="os:"+d.id);if(row){selected.add(row.id);info(row);}else osFrame(d.os);}
 }
 loaded=failures.length<tasks.length;locked=false;$("reload").disabled=false;
 $("notice").textContent=failures.length?"Consulta parcial. Fontes indisponíveis: "+failures.join(", ")+". Nenhum resultado foi inventado.":"Base oficial consultada. Listas paginadas por origem; o histórico pode ser ampliado em Produção.";
 render();
}
const input=(name,label,value="",type="text",required=false)=>'<label>'+esc(label)+(required?" *":"")+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?"required":"")+'></label>';
const select=(name,label,opts,value="")=>'<label>'+esc(label)+'<select name="'+name+'">'+opts.map(x=>'<option value="'+esc(Array.isArray(x)?x[0]:x)+'" '+(String(Array.isArray(x)?x[0]:x)===String(value)?"selected":"")+'>'+esc(Array.isArray(x)?x[1]:x)+'</option>').join("")+'</select></label>';
const area=(name,label,value="")=>'<label class="wide">'+esc(label)+'<textarea name="'+name+'" rows="4">'+esc(value)+'</textarea></label>';
const proximaSerie1=()=>data.series.find(x=>Number(x.serie)===1)?.proximo??"";
function manual(row){
 const raw=row?.raw,d=raw?.dados||{},tp=raw?.tipo||(tab==="nfse"?"Serviço":kind||"Venda"),amb=raw?.ambiente||env;
 modal("Incluir nota fiscal · pré-cadastro",'<p class="note warning">Pré-cadastro administrativo: não reserva número e não transmite. Para uma venda compatível, use a geração de teste pelo SKU; outros cenários precisam de XML fiscal revisado.</p><form data-form="manual" data-id="'+esc(raw?.id||"")+'" data-version="'+esc(raw?.versao||"")+'"><div class="formgrid">'+select("tipo","Tipo de operação",tab==="nfse"?["Serviço"]:types,tp)+select("ambiente","Ambiente",[["homologacao","Homologação"],["producao","Produção"]],amb)+input("natureza","Natureza da operação",d.natureza||tp,"text",true)+input("serie","Série",d.serie??(!raw&&tab==="nfe"&&amb==="producao"?"1":""))+input("numero","Número pretendido (não reservado)",d.numero??(!raw&&tab==="nfe"&&amb==="producao"?proximaSerie1():""))+input("emissao","Data de emissão",d.emissao,"date")+input("saida","Data de saída",d.saida,"date")+select("crt","Regime tributário",["","1 - Simples Nacional","2 - Excesso de sublimite","3 - Regime normal","4 - MEI"],d.crt)+input("finalidade","Finalidade",d.finalidade)+input("presenca","Indicador de presença",d.presenca)+'</div><h3 class="formsection">Destinatário</h3><div class="formgrid">'+input("cliente","Nome / razão social",d.cliente,"text",true)+select("pessoa","Tipo de pessoa",["","Jurídica","Física"],d.pessoa)+input("documento","CPF/CNPJ",d.documento)+input("ie","Inscrição estadual",d.ie)+input("cep","CEP",d.cep)+input("uf","UF",d.uf)+input("municipio","Município",d.municipio)+input("bairro","Bairro",d.bairro)+input("endereco","Endereço",d.endereco)+input("numeroEndereco","Número",d.numeroEndereco)+input("complemento","Complemento",d.complemento)+input("fone","Telefone",d.fone)+input("email","E-mail",d.email,"email")+select("consumidorFinal","Consumidor final",["","Sim","Não"],d.consumidorFinal)+select("compraGov","Compra governamental",["","Não","Sim"],d.compraGov)+'</div><h3 class="formsection">Itens, impostos e valores</h3><div class="formgrid">'+area("itens","Produtos ou serviços: SKU, descrição, unidade, quantidade, preço, NCM, CFOP, CST/CSOSN, ICMS, IPI, PIS, COFINS, IBS/CBS por linha",d.itens)+input("frete","Frete",d.frete)+input("seguro","Seguro",d.seguro)+input("desconto","Desconto",d.desconto)+input("outras","Outras despesas",d.outras)+input("pagamento","Forma de pagamento",d.pagamento)+input("vencimento","Vencimento",d.vencimento,"date")+input("transportador","Transportadora / modalidade",d.transportador)+input("referencia","Chave de NF-e referenciada",d.referencia)+input("os","Ordem de serviço ou pedido (referência)",d.os)+area("observacoes","Informações complementares",d.observacoes)+'</div><div class="formactions"><button class="primary">Salvar pré-cadastro</button>'+(amb==="homologacao"&&tp==="Venda"?'<button type="button" data-do="vendaModelo">Gerar XML de teste por referência</button>':"")+'</div></form>');
}
function include(){
 modal("Incluir nota fiscal",'<p class="note">Escolha como preparar o documento. Salvar não equivale a transmitir.</p><div class="actions"><button data-do="manual">Preencher manualmente · salvar pré-cadastro</button>'+(tab==="nfe"?(env==="homologacao"?'<button data-do="vendaModelo">Gerar NF-e de teste pelo produto cadastrado</button><button data-do="testform">Importar XML de homologação / gerar teste</button>':'<button data-do="xmlprod">Importar XML de produção para revisão</button><button data-do="model">Preparar venda a partir de nota anterior</button>'):'<button data-do="service">NFS-e · '+(env==="homologacao"?"testar GissOnline":"documentos da ordem de serviço")+'</button>')+'</div>');
}
const certFields=()=>'<div class="formgrid"><label>Certificado A1 (.pfx / .p12)<input type="file" name="certificado" accept=".pfx,.p12"></label><label>Senha do A1<input type="password" name="senha" autocomplete="off"></label></div>';
function testForm(){
 modal("Homologação de NF-e · SEFAZ-SP",'<p class="note">Sem valor fiscal. Se o A1 já estiver configurado no servidor, os campos de certificado e senha podem ficar vazios. Use somente XML sem assinatura com tpAmb=2.</p><form data-form="test">'+certFields()+'<label>XML próprio de homologação<input name="nota" type="file" accept=".xml"></label>'+select("rascunho","Ou rascunho salvo",[["","Selecione"],...data.drafts.map(x=>[x.id,"Série 888 · Nº "+x.id])])+'<div class="formactions"><button type="button" data-do="generate">Gerar rascunho de teste padrão</button><button name="op" value="status">Testar certificado</button><button class="primary" name="op" value="autorizar">Autorizar NF-e de teste</button></div></form>');
}
function xmlProd(xml=""){
 modal("Preparar NF-e de produção",'<p class="note warning">XML sem assinatura, tpAmb=1. Este passo somente reserva o rascunho na base fiscal; confira numeração e dados. Próximo número da série 1: '+esc(proximaSerie1()||"consulte o controle fiscal")+' (sujeito à conferência da última emissão externa). Não há transmissão automática.</p><form data-form="xmlprod"><label>Arquivo XML<input type="file" name="nota" accept=".xml"></label>'+area("xml","Ou XML completo para revisão",xml)+'<div class="formactions"><button class="primary">Salvar rascunho fiscal</button></div></form>');
}
function model(row){
 modal("Preparar venda a partir de NF-e anterior",'<p class="note">Reutiliza os dados da venda arquivada para revisão. Não use para remessa, retorno ou devolução sem revisar o XML e as regras fiscais.</p><form data-form="model"><div class="formgrid">'+input("serieOrigem","Série original",row?.serie??"","number",true)+input("numeroOrigem","Número original",row?.numero??"","number",true)+input("serie","Série nova","1","number",true)+input("numero","Número novo (conferir última emissão)",proximaSerie1(),"number",true)+select("frete","Frete",[["","Selecione"],["9","Sem transporte"],["0","Remetente"],["1","Destinatário"],["2","Terceiros"],["3","Próprio remetente"],["4","Próprio destinatário"]])+select("pagamento","Pagamento",[["","Selecione"],["01","Dinheiro"],["15","Boleto"],["16","Depósito"],["17","PIX"],["18","Transferência"],["90","Sem pagamento"]])+area("complemento","Informações complementares")+'</div><div class="formactions"><button class="primary">Preparar XML</button></div></form>');
}
function osFrame(id){
 modal("Documentos fiscais da oficina",'<p class="note">Fluxo oficial da OS, na mesma página. O documento permanece ligado à ordem de serviço.</p><iframe class="osframe" title="Documentos fiscais da oficina" src="/colaborador/oficina/index.html?modulo=emissao-notas&classic=1'+(id?"&os="+encodeURIComponent(id):"")+'"></iframe>');
}
function service(){
 if(env==="producao"){modal("NFS-e · emissão em produção",'<p class="note">Escolha o fluxo. A emissão avulsa em produção permanece bloqueada até validação municipal e numeração compartilhada.</p><div class="actions"><button data-do="avulsa">Preparar RPS avulso</button><button data-do="os">Documentos da ordem de serviço</button></div>');return;}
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
function batch(op){
 if(tab==="nfse"){const row=selRows().find(x=>x.source==="avulsa"&&x.raw.ambiente==="2");if(row){avulsaOperar(row,op==="consultar"?"consultar":"enviar");return;}service();return;}
 const list=selRows().filter(x=>env==="producao"?x.source==="prod"&&(op==="consultar"||["rascunho","rejeitada"].includes(x.state)):x.source==="draft");
 if(!list.length){if(env==="homologacao")testForm();return;}
 if(env==="homologacao"&&op==="consultar"){testForm();return;}
 modal(op==="consultar"?"Consultar situação fiscal":"Enviar notas selecionadas",'<p class="note '+(env==="producao"&&op==="autorizar"?"warning":"")+'">'+(env==="producao"&&op==="autorizar"?"ATENÇÃO: produção, com valor fiscal. A transmissão será sequencial. Confira destinatários, valores e numeração.":"Ambiente: "+esc(env))+'</p><div>'+list.map(x=>'<p>'+esc(x.numero)+" / "+esc(x.serie)+" · "+esc(x.name)+" · "+money(x.amount)+'</p>').join("")+'</div><form data-form="batch" data-op="'+op+'" data-env="'+env+'">'+certFields()+(env==="producao"&&op==="autorizar"?'<label><span><input type="checkbox" name="confirmar" required> Confirmo que são operações reais conferidas e autorizo a transmissão.</span></label>':"")+'<div class="formactions"><button class="primary">'+(op==="consultar"?"Consultar selecionadas":"Confirmar envio")+'</button></div><div id="batchResult" role="status"></div></form>');
}
async function reconcile(row,step){
 const d=data.os.find(x=>x.chave&&x.chave===row.key&&["NF-e","Retorno"].includes(x.tipo));
 if(!d)return null;
 const r=await fetch("/colaborador/api/oficina/ordens/"+encodeURIComponent(d.os)+"/"+step,{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1","Content-Type":"application/json"},body:JSON.stringify({chave:crypto.randomUUID(),doc:String(d.id),chaveFiscal:row.key})});
 const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.erro||"Conciliação fiscal da OS indisponível.");return v;
}
function danfeLink(row){
 if(!row?.protocol||!["archive","prod","test"].includes(row.source))return "";
 return root+"/fiscal/central/danfe/"+row.source+"/"+encodeURIComponent(row.source==="archive"?row.raw.arquivo:row.key);
}
function danfeSelected(){const items=selRows().filter(x=>danfeLink(x));if(!items.length){printSelected();return;}modal("DANFE e documentos auxiliares",'<p class="note">O PDF original é utilizado quando disponível no histórico. Novos PDFs gerados pelo portal são modelos de conferência até a validação do leiaute fiscal. Rascunhos não possuem DANFE.</p><div class="actions">'+items.map(x=>'<a href="'+esc(danfeLink(x))+'">Baixar PDF · NF-e '+esc(x.numero)+' / '+esc(x.serie)+'</a>').join("")+'</div><div class="formactions"><button data-do="espelho">Imprimir espelho</button></div>');}
let vendaSource=null;
function vendaModelo(row){
 vendaSource=null;
 modal("Gerar NF-e pelo cadastro · homologação",'<p class="note">Venda de teste com um único SKU, destinatário e perfil tributário da NF-e anterior. O portal consulta o cadastro mestre e recusa divergências ou tributação não contemplada.</p><form data-form="vendaModelo">'+input("chave","Chave da NF-e autorizada de referência",row?.key||"")+'<label>Ou XML autorizado original (.xml)<input type="file" name="original" accept=".xml"></label><div class="formactions"><button class="primary">Consultar produto e modelo fiscal</button></div></form>');
}
function vendaGerar(r){
 const p=r.produto,ref=r.ref;
 modal("Conferir venda de homologação",'<p class="note warning">Perfil fiscal restrito ao modelo anterior. Nenhuma transmissão nem alteração do cadastro será efetuada. Confira os códigos e a operação com a contabilidade.</p><form data-form="vendaGerar"><div class="formgrid">'+input("sku","SKU",ref.sku,"text",true)+input("documento","CPF/CNPJ do destinatário original",ref.documento,"text",true)+input("quantidade","Quantidade",String(Number(ref.quantidade)),"text",true)+input("preco","Preço por unidade (R$)",p.preco||String(Number(ref.preco)),"text",true)+'</div><p><b>Produto:</b> '+esc(p.nome)+' · '+esc(p.unidade)+'<br><b>Cliente:</b> '+esc(ref.cliente)+' · '+esc(ref.uf)+'<br><b>NCM:</b> '+esc(p.ncm||"Não cadastrado")+" / referência "+esc(ref.ncm)+'<br><b>CEST:</b> '+esc(p.cest||"Não cadastrado")+" / referência "+esc(ref.cest)+'<br><b>CFOP do modelo:</b> '+esc(ref.cfop)+'</p><label><span><input name="confirmar" type="checkbox" required> Conferi o modelo fiscal e o vínculo com o produto.</span></label><div class="formactions"><button class="primary">Gerar XML de homologação</button></div></form>');
}
async function eventos(row){
 const items=await api("/fiscal/central/eventos?chave="+encodeURIComponent(row.key));
 modal("Eventos fiscais · NF-e "+row.numero,'<p class="note warning">Cancelamento e CC-e: emissão de eventos disponível em homologação. Em produção, somente preparação e download do XML até validação. A CC-e não pode modificar tributos, valor, quantidade, destinatário/remetente ou datas fiscais.</p><form data-form="evento" data-key="'+esc(row.key)+'" data-amb="'+(row.source==="test"?"2":"1")+'">'+select("tipo","Evento",[["110111","Cancelamento"],["110110","Carta de correção"]])+area("justificativa","Justificativa / texto da correção")+'<label><span><input name="confirmar" type="checkbox" required> Confirmei as condições legais, inclusive ausência de circulação para cancelamento e texto acumulado para nova CC-e.</span></label><div class="formactions"><button class="primary">Preparar evento</button></div></form><h3 class="formsection">Histórico de eventos</h3><div class="actions">'+items.map(x=>'<p>'+esc(x.tipo==="110111"?"Cancelamento":"CC-e")+" · "+esc(x.sequencia)+" · "+esc(x.estado)+" · "+esc(x.mensagem||"")+' <a href="'+root+'/fiscal/central/eventos/'+esc(x.id)+'/xml">XML</a> '+(x.ambiente==="2"&&x.estado==="rascunho"?'<button data-event-send="'+esc(x.id)+'">Enviar teste</button>':"")+'</p>').join("")+'</div>');
}
function eventSend(id){modal("Transmitir evento · homologação",'<p class="note">Somente ambiente de testes. Se o A1 estiver no servidor, deixe os campos vazios.</p><form data-form="eventSend" data-id="'+esc(id)+'">'+certFields()+'<div class="formactions"><button class="primary">Confirmar envio de teste</button></div></form>');}
function info(row){
 if(!row)return;if(row.source==="pre"){manual(row);return;}
 const parts=[["Número",row.numero],["Série",row.serie],["Destinatário",row.name],["Documento",row.doc],["Natureza",row.nature],["Situação",label(row.state)],["Valor",money(row.amount)],["Chave",row.key],["Protocolo",row.protocol],["Data",br(row.date)]];
 modal("Detalhes do documento",'<div class="formgrid">'+parts.map(([k,v])=>'<div><span class="small">'+esc(k)+'</span><p><b>'+esc(v??"—")+'</b></p></div>').join("")+'</div><div class="formactions">'+(row.xml?'<a href="'+esc(row.xml)+'">Baixar XML</a>':"")+(row.source==="os"?'<button data-os="'+esc(row.raw.os)+'">Abrir documentos da OS</button>':"")+(row.source==="archive"?'<button data-model="'+esc(row.id)+'">Usar como modelo de venda</button><button data-venda="'+esc(row.id)+'">Gerar venda de teste pelo SKU</button>':"")+(row.source==="avulsa"&&row.raw.ambiente==="2"&&!(["autorizada","rejeitada"].includes(row.state))?'<button data-avulsa-op="'+esc(row.id)+'" data-op="'+(row.state==="rascunho"?"enviar":"consultar")+'">'+(row.state==="rascunho"?"Enviar RPS de teste":"Consultar RPS")+')</button>':"")+(danfeLink(row)?'<a href="'+esc(danfeLink(row))+'">DANFE / PDF</a>':"")+(["prod","test"].includes(row.source)&&row.protocol&&row.state!=="cancelada"?'<button data-events="'+esc(row.id)+'">Cancelamento / CC-e</button>':"")+'</div>');
}
function printSelected(){
 const items=selRows();if(!items.length)return;
 $("printArea").innerHTML=items.map(x=>'<article><h1>Rodrinox Pro · Espelho de consulta</h1><p><b>Não é DANFE / não substitui documento fiscal</b></p><p>Ambiente: '+esc(env)+'</p><p>Número / série: '+esc(x.numero||"—")+" / "+esc(x.serie||"—")+'</p><p>Destinatário: '+esc(x.name||"—")+'</p><p>Operação: '+esc(x.nature||"—")+'</p><p>Emissão / registro: '+br(x.date)+'</p><p>Chave: '+esc(x.key||"—")+'</p><p>Protocolo: '+esc(x.protocol||"—")+'</p><p>Situação: '+esc(label(x.state))+'</p><p>Valor: '+money(x.amount)+'</p></article>').join("");window.print();
}
function exportSelected(){const items=selRows().filter(x=>x.xml);if(!items.length)return;modal("Exportar XML",'<p class="note">Selecione os arquivos para baixar. Rascunhos não são documentos autorizados.</p><div class="actions">'+items.map(x=>'<a href="'+esc(x.xml)+'">'+esc(x.numero||x.id)+' · '+esc(label(x.state))+'</a>').join("")+'</div>');}
function multipart(form,extra={}){
 const fd=new FormData(),cert=form.elements.certificado?.files?.[0],senha=form.elements.senha?.value||"";
 if(cert){fd.append("certificado",cert);if(!senha)throw Error("Informe a senha do A1.");fd.append("senha",senha);}
 for(const [k,v] of Object.entries(extra))if(v!=null&&v!=="")fd.append(k,v);return fd;
}
document.addEventListener("submit",async e=>{
 const form=e.target.closest("[data-form]");if(!form)return;e.preventDefault();if(form.dataset.busy)return;form.dataset.busy="1";
 const buttons=[...form.querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);$("error").textContent="";
 const fd=new FormData(form),v=Object.fromEntries(fd),type=form.dataset.form;
 try{
  if(type==="manual"){const {tipo,ambiente,...dados}=v;const id=form.dataset.id?Number(form.dataset.id):null;await api("/fiscal/central/preparacoes",{tipo,ambiente,dados,id,versao:id?Number(form.dataset.version):null,chave:form.dataset.key||(form.dataset.key=crypto.randomUUID())});$("dialog").close();await refresh();}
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
   const r=await api("/fiscal/central/eventos",{chave:form.dataset.key,ambiente:form.dataset.amb,tipo:v.tipo,justificativa:v.justificativa,confirmar:v.confirmar==="on"});
   modal("Evento preparado",'<p class="note">Rascunho do evento salvo. '+(r.transmissao?"Pronto para teste.":"Transmissão em produção bloqueada até validação.")+'</p><div class="formactions"><a href="'+root+'/fiscal/central/eventos/'+esc(r.id)+'/xml">Baixar XML</a>'+(r.transmissao?'<button data-event-send="'+esc(r.id)+'">Enviar em homologação</button>':"")+'</div>');
  }
  else if(type==="eventSend"){const r=await api("/fiscal/central/eventos/"+form.dataset.id+"/enviar",multipart(form));modal("Retorno do evento",'<p>'+esc(r.codigo)+" · "+esc(r.mensagem)+" · "+esc(r.protocolo||"")+'</p>');await refresh();}
  else if(type==="model"){const r=await api("/fiscal/producao/modelo",{...v,serieOrigem:Number(v.serieOrigem),numeroOrigem:Number(v.numeroOrigem),serie:Number(v.serie),numero:Number(v.numero)});xmlProd(r.xml);}
  else if(type==="xmlprod"){const file=v.xml?.trim()?new Blob([v.xml.trim()],{type:"application/xml"}):form.elements.nota.files[0];if(!file)throw Error("Selecione ou preencha o XML.");const b=new FormData();b.append("nota",file,"nota.xml");await api("/fiscal/producao/rascunhos",b);$("dialog").close();await refresh();}
  else if(type==="test"){const op=e.submitter?.value||"status",file=form.elements.nota.files[0];if(op==="autorizar"&&!file&&!v.rascunho)throw Error("Selecione um XML ou rascunho.");const b=multipart(form,op==="autorizar"&&!file?{rascunho:v.rascunho}:{});if(op==="autorizar"&&file)b.append("nota",file);const r=await api("/fiscal/testar/"+op,b);$("error").textContent="Retorno: "+(r.codigo||"")+" · "+(r.mensagem||r.motivo||"")+" "+(r.protocolo||"");await refresh();}
  else if(type==="giss"){const op=e.submitter?.value||"conexao";const r=await api("/fiscal/testar/nfse-"+op,multipart(form,{im:v.im}));$("error").textContent="Retorno: "+(r.estado||r.ambiente||"")+" · "+(r.mensagem||"")+" "+(r.protocolo||"");await refresh();}
  else if(type==="batch"){
   const op=form.dataset.op,amb=form.dataset.env,list=selRows().filter(x=>amb==="producao"?x.source==="prod"&&(op==="consultar"||["rascunho","rejeitada"].includes(x.state)):x.source==="draft");
   if(amb==="producao"&&(!form.elements.certificado.files[0]||!form.elements.senha.value))throw Error("Selecione o A1 e informe a senha.");
   if(amb==="producao"&&op==="autorizar"&&!v.confirmar)throw Error("Confirme a transmissão em produção.");
   const out=$("batchResult");out.replaceChildren();
   for(const x of list){try{if(amb==="producao")await reconcile(x,"revisar-fiscal");
   const r=await api(amb==="producao"?"/fiscal/producao/operar/"+op:"/fiscal/testar/autorizar",multipart(form,amb==="producao"?{chave:x.key,hash:x.raw.hash}:{rascunho:String(x.raw.id)}));const p=document.createElement("p");p.textContent=x.numero+": "+(r.codigo||"")+" "+(r.mensagem||"")+" "+(r.protocolo||"");out.append(p);if(amb==="producao"){try{const d=await reconcile(x,"conciliar");if(d)p.textContent+=" · OS: "+d.estado;}catch(err){p.textContent+=" · Conciliação pendente: "+err.message;}}if(op==="autorizar"&&!r.protocolo){const msg=document.createElement("p");msg.textContent="Envio interrompido. Consulte a situação antes de repetir.";out.append(msg);break;}}catch(err){const p=document.createElement("p");p.textContent=x.numero+": "+err.message+" · Lote interrompido.";out.append(p);break;}}
   await refresh();
  }
 }catch(err){error(err);}finally{if(form.elements.senha)form.elements.senha.value="";delete form.dataset.busy;buttons.forEach(b=>b.disabled=false);}
});
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b||b.disabled)return;
 if(b.dataset.tab){tab=b.dataset.tab;clearFilters();return;}
 if(b.dataset.env){env=b.dataset.env;clearFilters();return;}
 if(Object.hasOwn(b.dataset,"kind")){kind=b.dataset.kind;pg=1;selected.clear();render();return;}
 if(b.dataset.page){pg=Number(b.dataset.page);render();return;}
 if(b.dataset.open){info(rows().find(x=>x.id===b.dataset.open));return;}
 if(b.dataset.os){osFrame(b.dataset.os);return;}
 if(b.dataset.model){model(rows().find(x=>x.id===b.dataset.model));return;}
 if(b.dataset.sale){if(!confirm("Conferiu se este pedido já foi faturado? Preparar sem transmitir?"))return;try{b.disabled=true;const r=await api("/fiscal/central/vendas/"+b.dataset.sale+"/preparar",{confirmar:true});env="producao";tab="nfe";await refresh();const row=rows().find(x=>x.id==="pre:"+r.id);if(row)info(row);else $("dialog").close();}catch(err){error(err);}finally{b.disabled=false;}return;}
 if(b.dataset.avulsaOp){avulsaOperar(rows().find(x=>x.id===b.dataset.avulsaOp),b.dataset.op);return;}
 if(b.dataset.venda){vendaModelo(rows().find(x=>x.id===b.dataset.venda));return;}
 if(b.dataset.events){try{await eventos(rows().find(x=>x.id===b.dataset.events));}catch(err){error(err);}return;}
 if(b.dataset.eventSend){eventSend(b.dataset.eventSend);return;}
 if(b.dataset.do){switch(b.dataset.do){case "manual":manual();break;case "avulsa":avulsa();break;case "os":osFrame();break;case "vendaModelo":vendaModelo();break;case "espelho":printSelected();break;case "xmlprod":xmlProd();break;case "model":model();break;case "testform":testForm();break;case "service":service();break;case "generate":try{b.disabled=true;await api("/fiscal/rascunho",{});await refresh();testForm();}catch(err){error(err);}finally{b.disabled=false;}break;}return;}
});
$("rows").addEventListener("change",e=>{const id=e.target.dataset.select;if(!id)return;e.target.checked?selected.add(id):selected.delete(id);render();});
$("all").addEventListener("change",()=>{const checked=$("all").checked;for(const x of filtered().slice((pg-1)*12,pg*12))checked?selected.add(x.id):selected.delete(x.id);render();});
$("filters").addEventListener("submit",e=>{e.preventDefault();pg=1;render();});
$("search").addEventListener("input",()=>{pg=1;render();});$("status").addEventListener("change",()=>{pg=1;render();});
$("include").onclick=include;$("reload").onclick=refresh;$("clear").onclick=clearFilters;$("close").onclick=()=>{if(!$("dialogBody").querySelector('[data-busy="1"]'))$("dialog").close();};$("dialog").addEventListener("cancel",e=>{if($("dialogBody").querySelector('[data-busy="1"]'))e.preventDefault();});$("send").onclick=()=>batch("autorizar");$("consult").onclick=()=>batch("consultar");$("print").onclick=danfeSelected;$("export").onclick=exportSelected;$("test").onclick=()=>tab==="nfse"?service():testForm();$("os").onclick=()=>osFrame();$("sales").onclick=()=>salesQueue().catch(error);$("avulsa").onclick=avulsa;
$("moreArchive").onclick=async()=>{try{$("moreArchive").disabled=true;await loadArchive(true);render();}catch(e){$("notice").textContent=e.message;}finally{$("moreArchive").disabled=false;}};
render();refresh();
