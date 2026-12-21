const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const hoje = new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
let inicio = hoje.slice(0,7)+"-01", fim = hoje, lista=[], registros=[], ajustes=[], acoes={}, pagina="Início", ocupado=false, carregado=false;
const menus=["Início","Folha de Ponto","Ajustes de Ponto","Tratativas e Ocorrências","Banco de Horas","Gestão de Jornada","Afastamentos","Férias","13º Salário","Relatórios","Assinaturas de Folha de Ponto","Causas Trabalhistas","Integração Secullum","Novo Ponto Rodrinox","Configurações"];
const icones=["⌂","◷","☷","⚠","▱","▦","✚","☀","♔","▥","✎","⚖","⇄","◷","⚙"];
const abas=["Visão Geral","Pontos do Dia","Ajustes Pendentes","Ocorrências","Relatórios","Gestão de Equipe"];
const botoes=(id,itens,icons=[])=>{$(id).innerHTML=itens.map((s,i)=>'<button data-nav="'+esc(s)+'">'+(icons[i]||'')+' '+esc(s)+'</button>').join("");};
botoes("nav",menus,icones);botoes("tabs",abas);
async function api(rota,body){
 const r=await fetch("/colaborador/api/rh"+rota,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw Object.assign(Error(data.erro||"Consulta indisponível."),{status:r.status});return data;
}
function aviso(texto){$("toast").textContent=texto;$("toast").style.display="block";clearTimeout(aviso.timer);aviso.timer=setTimeout(()=>$("toast").style.display="none",5000);}
const dataBR=d=>d.split("-").reverse().join("/");
function info(titulo,html){
 const d=$("modal");if(d.open)d.close();
 d.innerHTML='<h2>'+esc(titulo)+'</h2>'+html+'<footer><button data-close>Fechar</button></footer>';
 d.querySelector("[data-close]").onclick=()=>d.close();d.showModal();return d;
}
function tabela(cols,rows){
 return '<div style="overflow:auto"><table><thead><tr>'+cols.map(c=>'<th>'+esc(c)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v??"—")+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
function navegar(acao,id){
 parent.postMessage({tipo:"rh-navegar",acao,id,inicio,fim},location.origin);
}
const opcoes=()=>lista.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.nome)+'</option>').join("");
function escolher(titulo,acao){
 if(!lista.length)return aviso("Consulte um período com colaboradores.");
 const d=info(titulo,'<label>Colaborador<select>'+opcoes()+'</select></label><button class="primary" data-open>Continuar</button>');
 d.querySelector("[data-open]").onclick=()=>navegar(acao,d.querySelector("select").value);
}
function minutos(valor){
 const m=/^(-?)(\d+):([0-5]\d)$/.exec(String(valor??"").trim());
 return m?(m[1]?-1:1)*(Number(m[2])*60+Number(m[3])):null;
}
const fmt=n=>n==null?"—":(n<0?"−":"")+Math.floor(Math.abs(n)/60)+"h"+String(Math.abs(n)%60).padStart(2,"0");
function total(x,pattern){
 const valores=x.colunas.flatMap((c,i)=>pattern.test(String(c).trim())?[minutos(x.totais[i])]:[]).filter(v=>v!==null);
 return valores.length?valores.reduce((a,b)=>a+b,0):null;
}
let filaPonto=null, filaSync=[];
function resumir(x){
 const normais=total(x,/^Normais$/i),extra=total(x,/^(Ex|Extra[s]?\s*)\s*\d+%$/i);
 const saldo=total(x,/^(saldo( do)? banco( de horas)?|BSaldo|saldo banco horas)$/i);
 const falta=total(x,/^Faltas$/i);
 const pares=x.marcacoes.flatMap(d=>d.pares);
 const hora=v=>/^\d{2}:\d{2}/.test(v||"");
 const pendente=(filaPonto?.itens||[]).some(o=>Number(o.secullum_id)===Number(x.id)&&o.dia>=inicio&&o.dia<=fim&&o.tipo==="ajuste"); 
 const ocorrencias=(filaPonto?.itens||[]).filter(o=>Number(o.secullum_id)===Number(x.id)&&o.dia>=inicio&&o.dia<=fim);
 const ausencia=ocorrencias.some(o=>o.tipo==="ausencia");
 const jornada=x.marcacoes.some(d=>d.dia===hoje&&d.pares.some(([a,b])=>hora(a)!==hora(b)));
 const status=ausencia?"Ausência":pendente?"Ajuste pendente":x.calculoDisponivel===false||!filaPonto?"Dados pendentes":jornada?"Jornada em andamento":saldo<0?"Horas negativas":pares.some(p=>p.some(hora))?"Regular":"Sem marcações";
 return {...x,normais,extra,saldo,status,pendente,ausencia,carga:total(x,/^Carga$/i)};
}
function soma(chave){const v=lista.map(x=>x[chave]).filter(x=>x!=null);return v.length===lista.length&&v.length?v.reduce((a,b)=>a+b,0):null;}
let controleOk=false;
const situacoes=["Regular","Ajuste pendente","Ausência","Horas negativas","Sem marcações","Dados pendentes","Jornada em andamento"];
const cor=["green","amber","red","purple","blue","amber","blue"];
let folhasPendentes=null,consultandoFolhas=false;
function renderIndicadorFolhas(){const b=$("kpis").querySelector("[data-folhas-kpi]");if(b){b.querySelector("strong").textContent=folhasPendentes===null?"—":String(folhasPendentes);b.setAttribute("aria-label","Assinaturas de folha de ponto: "+(folhasPendentes===null?"total indisponível":folhasPendentes+" pendentes"));}}
async function atualizarIndicadorFolhas(){if(consultandoFolhas)return;consultandoFolhas=true;try{const r=await api("/ponto/assinaturas/pendentes");folhasPendentes=Number.isSafeInteger(r.total)&&r.total>=0?r.total:null;}catch{folhasPendentes=null;}finally{consultandoFolhas=false;renderIndicadorFolhas();}}
function render(){
 $("periodLabel").textContent=dataBR(inicio)+" a "+dataBR(fim);
 const cont=situacoes.map(s=>lista.filter(x=>x.status===s).length);
 const completo=carregado && lista.every(x=>x.calculoDisponivel!==false);
 const indicadores=cont.slice(); indicadores[1]=filaPonto?.ajustes??0; indicadores[2]=filaPonto?.ausencias??0;
 const contagem=i=>(i===1||i===2)?(filaPonto?indicadores[i]:"—"):completo?indicadores[i]:carregado&&lista.some(x=>x.calculoDisponivel!==false)?indicadores[i]+" confirmados":"—";
 const k=[["Colaboradores",lista.length,"","Todas"],["Pontos Regulares",contagem(0),"green",situacoes[0]],["Com Pendências",contagem(1),"amber",situacoes[1]],["Ausências",contagem(2),"red",situacoes[2]],["Horas Extras",fmt(soma("extra")),"purple","extras"],["Banco de Horas",fmt(soma("saldo")),"blue","banco"]];
 $("kpis").innerHTML=k.map(([l,v,c,f])=>'<button class="tile '+c+'" data-filtro="'+f+'">'+l+'<strong>'+(carregado?esc(v):"—")+'</strong></button>').join("");
 const folha=document.createElement("button");folha.type="button";folha.className="tile folha-pendente";folha.dataset.folhasKpi="";folha.innerHTML="Assinaturas de folha de ponto<strong>—</strong><small>Pendentes</small>";folha.onclick=()=>abrir("Assinaturas de Folha de Ponto");$("kpis").append(folha);renderIndicadorFolhas();
 const pc=lista.length?100*cont[0]/lista.length:0;
 $("percent").textContent=completo&&lista.length?pc.toFixed(1).replace(".",",")+"%":"—";
 $("donut").title="Percentual de colaboradores com marcações regulares no período";
 let acum=0;const cores=["#28ce59","#f4c53d","#e95360","#8e64da","#497699","#969da5","#38a8df"];
 $("donut").style.background=lista.length?"conic-gradient("+cont.map((v,i)=>{const a=acum;acum+=100*v/lista.length;return cores[i]+" "+a+"% "+acum+"%";}).join(",")+")":"#34516e";
 $("legend").innerHTML=situacoes.map((s,i)=>'<div><span style="color:'+cores[i]+'">●</span> '+s+': '+(carregado?cont[i]:"—")+'</div>').join("");
 const series=[["Normais",soma("normais")],["Extras",soma("extra")],["Carga",soma("carga")],["Banco",soma("saldo")]];
 const max=Math.max(1,...series.map(([,v])=>Math.abs(v||0)));
 $("bars").innerHTML=series.map(([s,v],i)=>'<div class="bar"><b>'+fmt(v)+'</b><i style="height:'+Math.round(Math.abs(v||0)*105/max)+'px;background:'+["#29c94c","#198dff","#eab52c","#8758e6"][i]+'"></i>'+s+'</div>').join("");
 $("adjustStats").innerHTML=[["recebido","Aguardando validação"],["em_analise","Em andamento"],["aguardando","Aguardando complemento"],["validado","Validados"]].map(([key,label])=>'<div class="line">'+label+'<b>'+(controleOk?Number(ajustes.find(r=>r.status===key)?.total||0):"—")+'</b></div>').join("");
 $("alerts").innerHTML='<div class="line">Marcações incompletas <b>'+(contagem(1))+'</b></div><div class="line">Faltas no período <b>'+(contagem(2))+'</b></div><div class="line">Registros aguardando validação <b>'+(controleOk?registros.filter(r=>r.estado==="Aguardando validação").length:"—")+'</b></div><button data-nav="Fechamento mensal">Conferir fechamento</button>';
 renderRows();document.querySelector(".quick button").hidden=!acoes.editar;document.querySelectorAll(".quick button")[1].hidden=!acoes.criar;
}
function filtrada(){return lista.filter(x=>x.nome.toLocaleLowerCase("pt-BR").includes($("search").value.toLocaleLowerCase("pt-BR"))&&($("sector").value==="Todos"||x.setor===$("sector").value)&&($("status").value==="Todas"||x.status===$("status").value||($("status").value==="Ajuste pendente"&&x.pendente&&x.calculoDisponivel!==false)||($("status").value==="Ausência"&&x.ausencia)));}
function renderRows(){
 const marcas=$("mode").selectedIndex===1;
 const cols=["Colaborador","Setor",...(marcas?["Data","Entrada 1","Saída 1","Entrada 2","Saída 2"]:["Carga","Normais","Extras","Banco de horas"]),"Situação","Ações"];
 $("thead").innerHTML="<tr>"+cols.map(c=>"<th>"+c+"</th>").join("")+"</tr>";
 $("rows").innerHTML=filtrada().flatMap(x=>(marcas?(x.marcacoes.length?x.marcacoes:[null]):[null]).map(m=>{
 const valores=marcas?[m?dataBR(m.dia):"—",...(m?.pares.slice(0,2).flat()||[null,null,null,null])]:[x.carga,x.normais,x.extra,x.saldo].map(fmt);
 return '<tr><td><span class="avatar">'+esc(x.nome.split(/\s+/).slice(0,2).map(s=>s[0]).join(""))+'</span>'+esc(x.nome)+'</td><td>'+esc(x.setor||"—")+'</td>'+valores.map(v=>'<td>'+esc(v||"—")+'</td>').join("")+'<td><span class="pill '+cor[situacoes.indexOf(x.status)]+'">'+x.status+'</span>'+(x.calculoAnterior?' <small>Último cálculo: '+new Date(x.calculadoEm).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"})+'</small>':'')+'</td><td><button data-acao="Folha de ponto" data-id="'+Number(x.id)+'" title="Ver folha">◉</button>'+(acoes.editar?'<button data-acao="Incluir / ajustar marcação manual" data-id="'+Number(x.id)+'" title="Ajustar ponto">✎</button>':'')+(acoes.criar?'<button data-oc="'+Number(x.id)+'" title="Registrar ocorrência">▦</button>':'')+'</td></tr>';
 })).join("")||'<tr><td colspan="'+cols.length+'">'+(ocupado?"Consultando a equipe…":!carregado?"Equipe indisponível neste período.":"Nenhum colaborador para os filtros selecionados.")+'</td></tr>';
}
let timerRetomada, periodoExibido="", lendoConfirmados=false;
async function mostrarConfirmados(){
 if(lendoConfirmados||ocupado)return;
 const periodo=inicio+"/"+fim;
 lendoConfirmados=true;
 try{
   const [salvos,fila]=await Promise.all([api("/ponto/calculos-confirmados?"+new URLSearchParams({inicio,fim})),api("/ponto/pendencias")]);
   if(periodo!==inicio+"/"+fim||ocupado)return;
   filaPonto=fila;
   if(!lista.length){
     lista=salvos.map(x=>resumir({...x,calculoAnterior:true,calculoDisponivel:false}));
   }else{
     const porId=new Map(salvos.map(x=>[Number(x.id),x]));
     lista=lista.map(atual=>{
       const salvo=porId.get(Number(atual.id));
       if(!salvo||salvo.em<=(atual.calculadoEm||0))return resumir(atual);
       return resumir({...salvo,calculoAnterior:true,calculoDisponivel:false});
     });
   }
   render();
 }catch(error){
   if(error.status===401||error.status===403){lista=[];acoes={};carregado=false;filaPonto=null;render();}
 }finally{lendoConfirmados=false;}
}
setInterval(()=>{if(!document.hidden)mostrarConfirmados();},20000);
async function carregar(){
 if(ocupado)return;clearTimeout(timerRetomada);ocupado=true;
 const periodo=inicio+"/"+fim;
 if(periodoExibido!==periodo){carregado=false;controleOk=false;acoes={};lista=[];registros=[];ajustes=[];periodoExibido=periodo;}
 mostrarConfirmados();render();
 const pill=document.querySelector(".right .pill");pill.textContent="Consultando";pill.className="pill amber";$("syncTime").textContent="Lendo os dados do portal…";
 try{
 const query="?"+new URLSearchParams({inicio,fim,painel:"1"});
 const [equipe,controle,consulta]=await Promise.allSettled([api("/ponto/equipe"),api("/gestao/registros"+query),api("/ponto/consolidado"+query)]);
 if(periodo!==inicio+"/"+fim)return;
 const avisos=[];
 try{filaPonto=await api("/ponto/pendencias");}catch{filaPonto=null;avisos.push("Fila de tratativas indisponível.");}
 if(periodo!==inicio+"/"+fim)return;
 if(controle.status==="fulfilled"){registros=controle.value.registros;ajustes=controle.value.ajustes;controleOk=true;}
 else avisos.push("Solicitações do RH indisponíveis.");
 if(equipe.status==="fulfilled")acoes=equipe.value.acoes;
 else avisos.push("Vínculos indisponíveis.");
 if(consulta.status==="fulfilled"){
   lista=consulta.value.individuais.map(resumir);carregado=true;
   if(consulta.value.limiteAtingido){
     avisos.push("Limite temporário da Secullum. "+lista.filter(x=>x.calculoDisponivel).length+" de "+lista.length+" cálculos atualizados. Nova consulta em 5 minutos.");

   }
   else if(consulta.value.consultaAnterior)avisos.push("Exibindo a última consulta salva no portal.");
   else if(lista.some(x=>x.calculoDisponivel===false))avisos.push("Cálculos pendentes para parte da equipe.");
 }else{
   avisos.push("Marcações e cálculos indisponíveis para o período.");
   if(!lista.length&&equipe.status==="fulfilled")lista=equipe.value.funcionarios.map(f=>resumir({...f,setor:"",colunas:[],totais:[],marcacoes:[],calculoDisponivel:false}));
 }
 const setor=$("sector").value;$("sector").innerHTML='<option>Todos</option>'+[...new Set(lista.map(x=>x.setor).filter(Boolean))].sort().map(s=>'<option>'+esc(s)+'</option>').join("");if([...$("sector").options].some(o=>o.value===setor))$("sector").value=setor;
 const sync=consulta.value?.sincronizacao;
 filaSync=sync?.itens||[];
 const ultima=sync?.ultimaLeitura;
 if(sync?.pendentes)avisos.push(sync.pendentes+" alteração(ões) aguardando sincronização ou revisão.");
 if(sync?.conflitos)avisos.push(sync.conflitos+" alteração(ões) precisam de conferência.");
 const anterior=ultima&&Date.now()-ultima>300000;
 pill.textContent=anterior?"Últimos dados salvos":avisos.length?"Consulta parcial":"Dados do portal";
 pill.className=anterior||avisos.length?"pill amber":"pill green";
 $("syncTime").textContent=[ultima?"Última leitura de marcações em "+new Date(ultima).toLocaleString("pt-BR")+".":"",...avisos].filter(Boolean).join(" ");

 }catch(e){pill.textContent="Falha na consulta";pill.className="pill red";$("syncTime").textContent=e.message;aviso(e.message);}
 finally{ocupado=false;timerRetomada=setTimeout(carregar,301000);render();if(!$("sub").hidden&&pagina!=="Novo Ponto Rodrinox")abrir(pagina);if(periodo!==inicio+"/"+fim)carregar();}
}
function relatorio(){
 const linhas=[["Nº folha","Nome","Setor","Normais","Extras","Banco de horas","Situação"],...filtrada().map(x=>[x.numeroFolha,x.nome,x.setor,fmt(x.normais),fmt(x.extra),fmt(x.saldo),x.status])];
 const csv=linhas.map(row=>row.map(v=>'"'+String(v??"").replace(/^(?=\s*[=+@-]|[\t\r])/,"'").replaceAll('"','""')+'"').join(";")).join("\r\n");
 const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="RH-"+inicio+"-"+fim+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function periodo(){
 if(ocupado)return aviso("Aguarde a consulta em andamento.");
 const d=info("Período de apuração",'<form><label>Início<input name="inicio" type="date" required value="'+inicio+'"></label><label>Fim<input name="fim" type="date" required value="'+fim+'"></label><button class="primary">Aplicar período</button></form>');
 d.querySelector("form").onsubmit=e=>{e.preventDefault();const v=new FormData(e.target),a=v.get("inicio"),b=v.get("fim");if(b<a||Date.parse(b)-Date.parse(a)>31*86400000)return aviso("Selecione até 32 dias consecutivos.");inicio=a;fim=b;d.close();abrir("Início");carregar();};
}
const cadastros=["Ocorrências","Férias","13º Salário","Causas Trabalhistas"];
async function recarregarRegistros(){
 const r=await api("/gestao/registros?"+new URLSearchParams({inicio,fim}));registros=r.registros;ajustes=r.ajustes;render();abrir(pagina);
}
function registrar(tipo,id){
 const d=info(tipo,'<form><label>Colaborador<select name="funcionario" required>'+opcoes()+'</select></label><label>Data<input type="date" name="dia" required value="'+fim+'" min="'+inicio+'" max="'+fim+'"></label><label>Descrição ou justificativa<textarea name="descricao" required maxlength="1500"></textarea></label><button class="primary">Salvar registro</button><p role="status"></p></form>');
 const f=d.querySelector("form");if(id)f.elements.funcionario.value=String(id);const chave=crypto.randomUUID();
 f.onsubmit=async e=>{e.preventDefault();const btn=f.querySelector("button");btn.disabled=true;try{await api("/gestao/registros",{...Object.fromEntries(new FormData(f)),tipo,chave});d.close();await recarregarRegistros();aviso("Registro salvo no portal.");}catch(error){f.querySelector('[role="status"]').textContent=error.message;}finally{btn.disabled=false;}};
}
const botao=(nome,destino)=>'<button data-dest="'+esc(destino||nome)+'">'+esc(nome)+'</button>';
function abrir(nome){
 if(nome==="Visão Geral")nome="Início";if(nome==="Tratativas e Ocorrências")nome="Ocorrências";
 pagina=nome;
 const inicial=["Início","Pontos do Dia","Folha de Ponto"].includes(nome);
 $("dashboard").hidden=!inicial;$("sub").hidden=inicial;
 for(const b of document.querySelectorAll("[data-nav]"))b.classList.toggle("active",b.dataset.nav===nome||(nome==="Início"&&b.dataset.nav==="Visão Geral"));
 if(inicial){
   $("mode").selectedIndex=nome==="Início"?0:1;
   if(nome==="Pontos do Dia"&&!ocupado&&(inicio!==hoje||fim!==hoje)){inicio=hoje;fim=hoje;carregar();}
   renderRows();return;
 }
 if(nome==="Novo Ponto Rodrinox"){abrirNovoPonto();return;}
 if(nome==="Assinaturas de Folha de Ponto"){historicoFolhas();return;}
 let html="";
 if(cadastros.includes(nome)){
   const rows=registros.filter(r=>r.tipo===nome);
   html=(acoes.criar?'<button data-new class="primary">＋ Novo registro</button>':'')+(nome==="13º Salário"?'<p>Controle administrativo de solicitações do 13º salário.</p>':"")+
     '<div style="overflow:auto"><table><thead><tr><th>Colaborador</th><th>Data</th><th>Descrição</th><th>Situação</th><th>Ação</th></tr></thead><tbody>'+
     rows.map(r=>'<tr><td>'+esc(r.nome)+'</td><td>'+dataBR(r.dia)+'</td><td>'+esc(r.descricao)+'</td><td>'+esc(r.estado)+'</td><td>'+(acoes.editar&&r.estado!=="Validado"?'<button data-validar="'+Number(r.id)+'">Validar</button>':"—")+'</td></tr>').join("")+'</tbody></table></div>'+(!rows.length?'<p>Nenhum registro neste período.</p>':'');
 }else if(nome==="Ajustes Pendentes"){
   html=(!filaPonto?"<p>Fila indisponível.</p>":'<p>Ocorrências acumuladas de todos os meses, aguardando análise.</p><div style="overflow:auto"><table><thead><tr><th>Colaborador</th><th>Data</th><th>Tipo</th><th>Ação</th></tr></thead><tbody>'+filaPonto.itens.map(o=>'<tr><td>'+esc(o.nome)+'</td><td>'+esc(dataBR(o.dia))+'</td><td>'+(o.tipo==="ausencia"?"Ausência":"Ajuste pendente")+'</td><td><button data-ocorrencia="'+Number(o.secullum_id)+'" data-dia="'+esc(o.dia)+'">Consultar marcações</button></td></tr>').join("")+'</tbody></table></div>');
 }else if(nome==="Relatórios"){
   html='<button data-csv class="primary">Exportar CSV da equipe</button> '+botao("Folha individual","Folha de ponto")+' '+botao("Auditoria do ponto")+' '+botao("Fechamento mensal")+tabela(["Colaborador","Normais","Extras","Saldo"],filtrada().map(x=>[x.nome,fmt(x.normais),fmt(x.extra),fmt(x.saldo)]));
 }else if(nome==="Integração Secullum"){
   html='<p>Secullum Ponto Web · '+esc($("syncTime").textContent)+'</p><button data-sync>Atualizar consulta</button>';
   if(filaSync.length){
     const nomes={manual:"Ajustar horário",excluir:"Excluir horário",mover:"Remanejar",justificar:"Justificar",afastar:"Cadastrar afastamento",remover:"Excluir afastamento"};
     html+=tabela(["Colaborador","Data","Alteração","Campo","Valor","Situação"],filaSync.map(o=>[lista.find(x=>Number(x.id)===Number(o.sid))?.nome||o.sid,dataBR(o.dia),nomes[o.tipo],o.coluna,o.valor,o.estado==="conflito"?"Requer conferência":"Aguardando sincronização"]));
     if(acoes.editar)html+=filaSync.filter(o=>o.estado==="conflito").map(o=>'<p><button data-arquivar="'+esc(o.chave)+'">Revisar '+esc(nomes[o.tipo])+' · '+esc(lista.find(x=>Number(x.id)===Number(o.sid))?.nome||o.sid)+' · '+esc(dataBR(o.dia))+'</button></p>').join("");
   }
 }else if(nome==="Configurações"){
   html=botao("Vínculos e liberação individual","Equipe")+' '+botao("Caixa de solicitações e documentos","Solicitações")+' <button type="button" data-tolerancia-visual>Configurar tolerância visual da folha</button>';
 }else if(nome==="Alertas e Prazos"){
   html=$("alerts").innerHTML+' '+botao("Escalas e vigências");
 }else if(nome==="Ajuda"){
   html='<p>Selecione o período no cabeçalho. Use os cartões para filtrar a equipe e o olho ao lado do nome para abrir a folha. O lápis abre o ajuste com justificativa.</p><p>O traço indica um campo que a Secullum não forneceu. As ocorrências, as escalas internas e o fechamento ficam registrados no portal.</p>';
 }else{
   const destinos=({
    "Gestão de Equipe":["Equipe","Solicitações"],"Ajustes Pendentes":["Solicitações","Auditoria do ponto"],
    "Ajustes de Ponto":[...(acoes.editar?["Incluir / ajustar marcação manual"]:[]),"Auditoria do ponto"],
    "Banco de Horas":["Banco de horas e cálculos","Fechamento mensal"],"Gestão de Jornada":["Jornada individual","Escalas e vigências","Fechamento mensal"],
    "Afastamentos":["Afastamentos",...(acoes.criar?["Cadastrar afastamento"]:[])],"Fechamento mensal":["Fechamento mensal"]
   })[nome]||[];
   html=destinos.map(a=>botao(a)).join(" ")+tabela(["Colaborador","Setor","Carga","Situação"],filtrada().map(x=>[x.nome,x.setor||"—",fmt(x.carga),x.status]));
 }
 $("sub").innerHTML='<section class="panel"><h3>'+esc(nome)+'</h3><div class="content">'+html+'</div></section>';
}
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b)return;
 if(b.hasAttribute("data-tolerancia-visual"))return configurarToleranciaVisual();
 if(b.dataset.ocorrencia){parent.postMessage({tipo:"rh-navegar",acao:"Incluir / ajustar marcação manual",id:b.dataset.ocorrencia,inicio:b.dataset.dia,fim:b.dataset.dia},location.origin);return;}
 if(b.dataset.nav)return abrir(b.dataset.nav);
 if(b.dataset.acao)return navegar(b.dataset.acao,b.dataset.id);
 if(b.dataset.oc)return registrar("Ocorrências",b.dataset.oc);
 if(b.dataset.filtro){const s=b.dataset.filtro;if(s==="extras"||s==="banco")return abrir(s==="extras"?"Relatórios":"Banco de Horas");$("status").value=s;renderRows();return;}
 if(b.dataset.dest){const a=b.dataset.dest;return ["Equipe","Solicitações"].includes(a)?navegar(a):escolher(a,a);}
 if(b.hasAttribute("data-new"))return registrar(pagina);
 if(b.hasAttribute("data-csv"))return relatorio();
 if(b.hasAttribute("data-sync")){await carregar();abrir(pagina);return;}
 if(b.dataset.arquivar){
   const d=info("Conferir divergência",'<p>Confira a folha da Secullum. Ao arquivar, o portal encerra esta alteração e libera as seguintes. Você pode lançar um novo ajuste com os valores conferidos.</p><button data-ok>Já conferi, arquivar alteração</button>');
   d.querySelector("[data-ok]").onclick=async e=>{e.target.disabled=true;try{await api("/ponto/sincronizacao/arquivar",{chave:b.dataset.arquivar,confirmado:true});d.close();await carregar();}catch(err){aviso(err.message);e.target.disabled=false;}};
   return;
 }
 if(b.dataset.validar){
   const d=info("Validar registro",'<p>Confirma a validação deste registro de '+esc(pagina)+'?</p><button class="primary" data-confirm>Confirmar validação</button>');
   d.querySelector("[data-confirm]").onclick=async event=>{event.target.disabled=true;try{await api("/gestao/validar",{id:b.dataset.validar});d.close();await recarregarRegistros();aviso("Registro validado.");}catch(error){aviso(error.message);event.target.disabled=false;}};
 }
});
const cab=document.querySelectorAll("header button");cab[0].onclick=periodo;cab[1].onclick=()=>abrir("Alertas e Prazos");cab[2].onclick=()=>abrir("Ajuda");cab[3].onclick=()=>abrir("Configurações");
const quick=document.querySelectorAll(".quick button");quick[0].onclick=()=>escolher("Ajustar ponto","Incluir / ajustar marcação manual");quick[1].onclick=()=>registrar("Ocorrências");quick[2].onclick=carregar;quick[3].onclick=relatorio;quick[4].onclick=carregar;
$("search").oninput=renderRows;for(const id of ["sector","status","mode"])$(id).onchange=renderRows;
document.querySelector(".filters button").onclick=renderRows;
abrir("Início");carregar();


async function visualizarExtratoAndroid(blob,nome,status){
 const pdfjs=await import("/colaborador/assistencia/leitor/pdf.min.mjs");
 pdfjs.GlobalWorkerOptions.workerSrc="/colaborador/assistencia/leitor/pdf.worker.min.mjs";
 const pdf=await pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false}).promise;
 const d=info("Visualizar relatório PDF",'<p data-pdf-status role="status"></p><div data-pdf-pages style="display:grid;gap:12px;max-width:100%"></div><button type="button" data-share>Compartilhar / salvar PDF</button>');
 const msg=d.querySelector("[data-pdf-status]"),host=d.querySelector("[data-pdf-pages]"),share=d.querySelector("[data-share]");
 const file=new File([blob],nome,{type:"application/pdf"});
 share.disabled=!navigator.canShare?.({files:[file]});
 if(share.disabled)share.textContent="Compartilhamento indisponível nesta versão do Android";
 share.onclick=async()=>{try{await navigator.share({files:[file],title:nome});}catch(e){if(e.name!=="AbortError")msg.textContent="Não foi possível compartilhar o PDF.";}};
 let closed=false;d.addEventListener("close",()=>{closed=true;pdf.destroy();},{once:true});
 try{for(let i=1;i<=pdf.numPages&&!closed;i++){msg.textContent="Carregando página "+i+" de "+pdf.numPages;const page=await pdf.getPage(i);if(closed)break;const base=page.getViewport({scale:1});const scale=Math.min(2,Math.max(1,(host.clientWidth||320)/base.width*(window.devicePixelRatio||1)));const viewport=page.getViewport({scale});const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.cssText="width:100%;height:auto;background:white";host.append(canvas);await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;page.cleanup();}if(!closed)msg.textContent=pdf.numPages+" páginas · Confira os valores antes de enviar.";}catch(e){if(!closed)msg.textContent="Não foi possível visualizar todas as páginas: "+e.message;}
}
function relatorioContabilidade(){
 const d=info("Relatório Contabilidade",'<form><p>Extrato do período em PDF, com os cálculos oficiais da Secullum dos colaboradores selecionados.</p><label>Início<input name="inicio" type="date" required value="'+inicio+'"></label><label>Fim<input name="fim" type="date" required value="'+fim+'"></label><fieldset style="margin:12px 0;padding:10px;border:1px solid #36536c;border-radius:8px"><legend>Colaboradores</legend><label><input type="checkbox" data-todos checked> Selecionar todos</label><div data-lista style="max-height:220px;overflow:auto;margin-top:8px"></div><small data-contagem></small></fieldset><button class="primary" type="submit">Baixar PDF</button><p role="status"></p></form>');
 const f=d.querySelector("form"),btn=f.querySelector("button"),status=f.querySelector('[role="status"]');
 if(/RodrinoxAndroid/i.test(navigator.userAgent))btn.textContent="Visualizar PDF";
 const lista=f.querySelector("[data-lista]"),todos=f.querySelector("[data-todos]"),contagem=f.querySelector("[data-contagem]");
 let versao=0,pronto=false;
 const caixas=()=>Array.from(lista.querySelectorAll("input[type=checkbox]"));
 const atualizar=()=>{const c=caixas(),n=c.filter(x=>x.checked).length;todos.checked=c.length>0&&n===c.length;todos.indeterminate=n>0&&n<c.length;contagem.textContent=n+" de "+c.length+" colaboradores selecionados";btn.disabled=!pronto||!n;};
 todos.onchange=()=>{caixas().forEach(x=>x.checked=todos.checked);atualizar();};
 async function carregar(){const v=++versao;pronto=false;btn.disabled=true;todos.disabled=true;lista.textContent="Carregando colaboradores…";contagem.textContent="";const q=new URLSearchParams({inicio:f.elements.inicio.value,fim:f.elements.fim.value});try{const r=await fetch("/colaborador/api/rh/ponto/relatorio-contabilidade/colaboradores?"+q,{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Não foi possível consultar os colaboradores.");const dados=await r.json();if(v!==versao)return;lista.replaceChildren();for(const c of dados.colaboradores){const label=document.createElement("label");label.style.cssText="display:flex;align-items:center;gap:8px;padding:6px 0";const x=document.createElement("input");x.type="checkbox";x.value=c.id;x.checked=true;x.style.width="auto";x.onchange=atualizar;label.append(x,document.createTextNode(c.nome));lista.append(label);}pronto=true;todos.disabled=false;atualizar();}catch(e){if(v===versao)lista.textContent=e.message;}}
 todos.style.width="auto";f.elements.inicio.onchange=carregar;f.elements.fim.onchange=carregar;carregar();
 f.onsubmit=async e=>{e.preventDefault();const q=new URLSearchParams(new FormData(f));const ids=caixas().filter(x=>x.checked).map(x=>x.value);if(!pronto||!ids.length)return;q.set('colaboradores',ids.join(','));if(q.get("fim")<q.get("inicio")||Date.parse(q.get("fim"))-Date.parse(q.get("inicio"))>31*86400000){status.textContent="Selecione até 32 dias consecutivos.";return;}btn.disabled=true;status.textContent="Consultando a Secullum e gerando PDF…";try{const r=await fetch("/colaborador/api/rh/ponto/relatorio-contabilidade?"+q,{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error((await r.json()).erro||"Consulta indisponível.");if(!r.headers.get("content-type")?.includes("application/pdf"))throw Error("Resposta inválida.");const blob=await r.blob(),nome="extrato-contabilidade-"+q.get("inicio")+"-"+q.get("fim")+".pdf";if(/RodrinoxAndroid/i.test(navigator.userAgent)){await visualizarExtratoAndroid(blob,nome,status);return;}const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent="PDF gerado. Confira os valores antes de enviar.";}catch(err){status.textContent=err.message;}finally{atualizar();}};
}
const contabil=document.createElement("button");contabil.type="button";contabil.className="blue";contabil.textContent="📑 Relatório Contabilidade";contabil.onclick=relatorioContabilidade;document.querySelector(".quick .content").append(contabil);

async function configurarToleranciaVisual(){
 const d=info("Tolerância visual da folha de ponto",'<form><p role="status">Carregando configuração...</p><label>Minutos acumulados por dia<input type="number" name="minutos" min="0" max="30" step="1" required disabled></label><p>0 mantém a identificação exata. Pequenas diferenças de horário dentro do limite serão verdes. Faltas e marcações incompletas não são toleradas.</p><p>Somente a classificação visual será alterada; as batidas, cálculos e documentos assinados originais permanecem intactos.</p><button type="submit" class="primary" disabled>Salvar tolerância</button></form>');
 const f=d.querySelector("form"),input=f.elements.minutos,b=f.querySelector("button"),msg=f.querySelector("[role=status]");
 try{const r=await api("/ponto/assinaturas/tolerancia-visual");if(!d.open)return;input.max=r.maximo;input.value=r.minutos;input.disabled=!acoes.editar;b.disabled=!acoes.editar;msg.textContent=acoes.editar?"Configuração atual: "+r.minutos+" min/dia.":"Somente consulta: "+r.minutos+" min/dia.";}catch(e){msg.textContent=e.message;return;}
 f.onsubmit=async e=>{e.preventDefault();if(!acoes.editar||!f.reportValidity())return;b.disabled=true;try{const r=await api("/ponto/assinaturas/tolerancia-visual",{minutos:Number(input.value)});msg.textContent="Salvo: "+r.minutos+" min/dia.";aviso("Tolerância visual atualizada.");}catch(err){msg.textContent=err.message;}finally{b.disabled=false;}};
}
async function historicoFolhas(){const host=$("sub");host.innerHTML="<h2>Assinaturas de Folha de Ponto</h2><p>Carregando...</p>";try{const {itens}=await api("/ponto/assinaturas?visao=equipe");if(pagina!=="Assinaturas de Folha de Ponto")return;host.innerHTML="<h2>Assinaturas de Folha de Ponto</h2><button type=\"button\" data-tolerancia-visual>Configurar tolerância visual</button><p>"+itens.length+" folhas · "+itens.filter(x=>x.assinado_em).length+" assinadas</p>"+tabela(["Colaborador","Período","Situação"],itens.map(x=>[x.nome,x.inicio+" a "+x.fim,x.assinado_em?"Assinado":"Pendente"]));const rows=host.querySelectorAll("tbody tr");itens.forEach((x,i)=>{const td=document.createElement("td"),a=document.createElement("a");a.href="/colaborador/api/rh/ponto/assinaturas/"+Number(x.id)+"/via.pdf?visao=equipe";a.target="_blank";a.rel="noopener";a.textContent=x.assinado_em?"Via assinada":"Visualizar / baixar";const detalhado=document.createElement("a");detalhado.href=a.href+"&detalhado=1";detalhado.target="_blank";detalhado.rel="noopener";detalhado.textContent="Relatório detalhado";detalhado.style.marginLeft="12px";td.append(a,detalhado);rows[i]?.append(td);});}catch(e){host.textContent=e.message;}}
function solicitarFolhas(){const d=info("Solicitar assinatura da folha de ponto",'<form><p>Uma folha completa por colaborador. Selecione um período encerrado.</p><label>Início<input name="inicio" type="date" required value="'+inicio+'"></label><label>Fim<input name="fim" type="date" required value="'+(fim===hoje?new Date(Date.parse(hoje)-86400000).toISOString().slice(0,10):fim)+'"></label><label style="display:flex;align-items:center;gap:10px;padding:10px 0"><input type="checkbox" data-all style="width:auto;flex:none;margin:0"> Selecionar todos vinculados</label><div data-list style="max-height:250px;overflow-y:auto;overflow-x:hidden;border:1px solid #36536c;border-radius:8px;padding:8px"></div><small data-count></small><button class="primary" disabled>Enviar para assinatura</button><p role="status"></p></form>');const f=d.querySelector("form"),list=f.querySelector("[data-list]"),b=f.querySelector("button"),msg=f.querySelector("[role=status]");let versao=0;const boxes=()=>Array.from(list.querySelectorAll("input:not(:disabled)"));function refreshSelection(){const xs=boxes(),n=xs.filter(x=>x.checked).length,all=f.querySelector("[data-all]");all.checked=xs.length>0&&n===xs.length;all.indeterminate=n>0&&n<xs.length;f.querySelector("[data-count]").textContent=n+" de "+xs.length+" vinculados selecionados";b.disabled=!n;}async function load(){const n=++versao;b.disabled=true;list.textContent="Carregando...";try{const r=await api("/ponto/assinaturas/colaboradores?"+new URLSearchParams({inicio:f.elements.inicio.value,fim:f.elements.fim.value}));if(n!==versao)return;list.replaceChildren();for(const c of r.colaboradores){const label=document.createElement("label"),x=document.createElement("input");label.style.cssText="display:flex;align-items:center;gap:10px;padding:8px 4px;overflow-wrap:anywhere";x.style.cssText="width:auto;flex:none;margin:0";x.type="checkbox";x.value=c.id;x.disabled=!c.vinculado;x.checked=c.vinculado;const name=document.createElement("span");name.textContent=c.nome+(c.vinculado?"":" — sem vínculo liberado");label.append(x,name);x.onchange=refreshSelection;list.append(label);}refreshSelection();msg.textContent="";}catch(e){list.textContent=e.message;}}f.elements.inicio.onchange=f.elements.fim.onchange=load;f.querySelector("[data-all]").onchange=e=>{boxes().forEach(x=>x.checked=e.target.checked);refreshSelection();};f.onsubmit=async e=>{e.preventDefault();const colaboradores=boxes().filter(x=>x.checked).map(x=>x.value);if(!colaboradores.length||!confirm("Enviar "+colaboradores.length+" folhas individuais?"))return;b.disabled=true;try{const r=await api("/ponto/assinaturas/enviar",{inicio:f.elements.inicio.value,fim:f.elements.fim.value,colaboradores});msg.textContent=r.enviados+" enviadas; "+r.existentes+" já existentes.";atualizarIndicadorFolhas();}catch(e){msg.textContent=e.message;}finally{b.disabled=false;}};load();}
const assinarFolhas=document.createElement("button");assinarFolhas.type="button";assinarFolhas.className="blue";assinarFolhas.textContent="Solicitar assinatura da folha de ponto";assinarFolhas.onclick=solicitarFolhas;document.querySelector(".quick .content").append(assinarFolhas);

atualizarIndicadorFolhas();setInterval(()=>{if(!document.hidden)atualizarIndicadorFolhas();},30000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)atualizarIndicadorFolhas();});


function carregarHolerites(){
 const d=info("Carregar holerites",'<form enctype="multipart/form-data"><p>Envie o PDF original que contém os holerites. O sistema separará cada página e só criará as contas depois da conferência.</p><label>Competência<input name="competencia" type="month" required value="'+hoje.slice(0,7)+'"></label><label>PDF original<input name="arquivo" type="file" accept=".pdf,application/pdf" required></label><button class="primary" type="submit">Analisar PDF</button><p role="status"></p><div data-preview></div></form>');
 const f=d.querySelector("form"),status=f.querySelector("[role=status]"),preview=f.querySelector("[data-preview]");let lote=null;
 f.onsubmit=async e=>{e.preventDefault();const file=f.elements.arquivo.files[0];if(!file)return;const fd=new FormData();fd.append("arquivo",file);fd.append("competencia",f.elements.competencia.value);fd.append("chave",crypto.randomUUID());const b=f.querySelector("button");b.disabled=true;status.textContent="Lendo e separando os holerites…";preview.replaceChildren();try{const r=await fetch("/colaborador/api/rh/holerites/analisar",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:fd}),data=await r.json();if(!r.ok)throw Error(data.erro||"Não foi possível analisar o PDF.");lote=data.id;const prontos=data.itens.filter(x=>x.status==="pronto").length;status.textContent=data.itens.length+" página(s) identificadas · "+prontos+" prontas · "+(data.itens.length-prontos)+" para conferir.";preview.innerHTML=tabela(["Página","Colaborador","Valor líquido","Situação"],data.itens.map(x=>[x.pagina,x.colaborador,x.liquido==null?"—":(x.liquido/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}),x.status==="pronto"?"Pronto":"Conferir"]));if(prontos===data.itens.length){const due=document.createElement("input");due.type="date";due.required=true;due.value=hoje;due.setAttribute("aria-label","Vencimento das contas");const confirm=document.createElement("button");confirm.type="button";confirm.className="primary";confirm.textContent="Confirmar e criar "+prontos+" contas a pagar";confirm.onclick=async()=>{if(!due.value)return;confirm.disabled=true;status.textContent="Criando contas individuais e anexando cada holerite original…";try{const x=await api("/holerites/"+lote+"/confirmar",{vencimento:due.value});status.textContent=x.total+" holerite(s) publicados e vinculados individualmente ao Contas a Pagar.";confirm.remove();due.remove();}catch(err){status.textContent=err.message;confirm.disabled=false;}};preview.append(document.createElement("hr"),document.createTextNode("Vencimento: "),due,confirm);}else{const note=document.createElement("p");note.textContent="A confirmação foi bloqueada porque há páginas sem identificação segura. Nenhuma conta a pagar foi criada.";preview.append(note);}}catch(err){status.textContent=err.message;}finally{b.disabled=false;}};
}
$("carregarHolerites").onclick=carregarHolerites;

async function abrirNovoPonto(){
 const host=$("sub");
 host.innerHTML='<section class="panel"><h3>Novo Ponto Rodrinox</h3><div class="content"><span class="pill amber">Homologação</span><p>Coleta EVO independente. O ponto oficial e a Secullum permanecem intactos.</p><p><b>Comunicação automática:</b> aguardando validação do protocolo e do servidor TCP.</p><form data-evo-form><label>Número de série do equipamento<input name="serial" required maxlength="64" pattern="[A-Za-z0-9_-]+" placeholder="Número de série EVO"></label><label>Arquivo original de marcações (.CSV)<input name="arquivo" type="file" accept=".csv,.tsv,text/tab-separated-values,text/csv" required></label><button class="primary" type="submit">Importar para homologação</button></form><p data-evo-status role="status">Carregando…</p><div data-evo-dados></div><button type="button" data-evo-refresh>Atualizar consulta</button></div></section>';
 const f=host.querySelector("[data-evo-form]"),msg=host.querySelector("[data-evo-status]"),dados=host.querySelector("[data-evo-dados]"),btn=f.querySelector("button");
 async function consultar(){
   try{const r=await api("/novo-ponto");if(!host.contains(f))return;
     dados.innerHTML='<div class="kpis"><div class="tile">Marcações importadas<strong>'+esc(r.totais.total)+'</strong></div><div class="tile">IDs por terminal<strong>'+esc(r.totais.colaboradores)+'</strong></div><div class="tile">Equipamentos com registros<strong>'+esc(r.totais.terminais)+'</strong></div></div><h3>Últimas marcações (até 100)</h3>'+tabela(["Data e hora","Identificador","Colaborador","Terminal","Modo"],r.ultimos.map(x=>[x.horario,x.identificador,x.nome,x.terminal,x.modo]))+'<h3>Histórico de importações</h3>'+tabela(["Data","Série","Registros","Novos"],r.lotes.map(x=>[x.criado_em,x.serial,x.total,x.novos]));
   }catch(e){msg.textContent=e.message;throw e;}
 }
 f.onsubmit=async e=>{
   e.preventDefault();if(!confirm("Importar somente na base de homologação, sem alterar a folha oficial?"))return;
   btn.disabled=true;msg.textContent="Validando e armazenando arquivo…";
   try{const r=await fetch("/colaborador/api/rh/novo-ponto/importar",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:new FormData(f)}),x=await r.json();if(!r.ok)throw Error(x.erro||"Importação indisponível.");
     msg.textContent=x.total+" registros lidos, "+x.novos+" novas marcações, "+(x.total-x.novos)+" já identificadas. A folha oficial não foi alterada.";await consultar();
   }catch(err){msg.textContent=err.message;}finally{btn.disabled=false;}
 };
 host.querySelector("[data-evo-refresh]").onclick=()=>consultar().catch(()=>{});
 try{await consultar();if(msg.textContent==="Carregando…")msg.textContent="Pronto para importar. Nenhum dado é enviado à Secullum.";}catch{}
}
