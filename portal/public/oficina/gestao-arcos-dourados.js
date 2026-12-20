
const paths={"clipboard": "<rect x=\"5\" y=\"5\" width=\"14\" height=\"16\" rx=\"2\"/><rect x=\"9\" y=\"2\" width=\"6\" height=\"5\" rx=\"2\"/><path d=\"M9 12h6m-6 4h6\"/>", "clock": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 5v7l5 3\"/>", "check": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m7 12 3 3 7-7\"/>", "file": "<path d=\"M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 4h8\"/>", "truck": "<path d=\"M2 4h13v13H2zM15 9h4l3 4v4h-7\"/><circle cx=\"6\" cy=\"18\" r=\"2\"/><circle cx=\"18\" cy=\"18\" r=\"2\"/>", "return": "<path d=\"m9 3-7 7 7 7M2 10h13a6 6 0 0 1 0 12h-5\"/>", "search": "<circle cx=\"10\" cy=\"10\" r=\"7\"/><path d=\"m15 15 6 6\"/>", "bell": "<path d=\"M5 17h14l-2-4V8a5 5 0 0 0-10 0v5zM10 21h4\"/>", "user": "<circle cx=\"12\" cy=\"12\" r=\"11\" fill=\"#34465e\" stroke=\"none\"/><circle cx=\"12\" cy=\"8\" r=\"4\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M5 20v-2a7 7 0 0 1 14 0v2\" fill=\"currentColor\" stroke=\"none\"/>", "calendar": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 2v6m10-6v6M3 10h18m-13 4h2m4 0h2m-8 4h2\"/>", "download": "<path d=\"M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6\"/>", "eye": "<path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>", "external": "<path d=\"M13 3h8v8m0-8L10 14M10 4H4v16h16v-6\"/>", "tick": "<path d=\"m4 12 5 5L20 6\"/>"};const ico=(n)=>`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]}</svg>`;const names=["clipboard","clock","check","file","file","truck","return"];const $=id=>document.getElementById(id), money=n=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const cats=['Todas','A receber','Pagas','Sem nota fiscal','Com nota fiscal','Com nota de remessa','Com nota de retorno'],colors=['#28517b','#a66b13','#087d48','#7040b0','#1659c5','#087c85','#5940bd'];
function placeholder(){ $("cards").innerHTML=cats.map((v,i)=>`<button class="kpi" style="--c:${colors[i]}" data-cat="${i}"><span class="ki">${ico(names[i])}</span>${i?v:"Total de OS"}<strong>—</strong><small>Indisponível</small></button>`).join("");$("tabs").innerHTML=cats.map((v,i)=>`<button data-cat="${i}">${i?ico(names[i]):""}${v} (—)</button>`).join("");$("ringtext").textContent="—";$("legend").textContent="Valores indisponíveis";$("bars").innerHTML=cats.slice(1).map((v,i)=>`<div class="bar" data-cat="${i+1}">—<i style="--c:${colors[i+1]};height:3px"></i>${v}</div>`).join("");$("summary").innerHTML=["Valor total das OS","Valor recebido","Valor a receber","Pendente de NF"].map(v=>`<div><span>${v}</span><strong>—</strong></div>`).join("");for(const k of keys)if(!$(k).options.length)$(k).append(new Option(fields.find(f=>f[0]===k)[1]+": Todos",""));$("page").textContent="—";}
const pageSizeOptions=[6,20,50,100,200,500,1000];
function ensurePageSizeControl(){
  let select=$("pageSize");
  if(select)return select;
  const footer=document.querySelector("footer");
  if(!footer)return null;
  let controls=footer.querySelector(".page-controls");
  if(!controls){
    controls=document.createElement("div");
    controls.className="page-controls";
    const old=footer.querySelector("div");
    if(old){
      while(old.firstChild)controls.append(old.firstChild);
      old.replaceWith(controls);
    }else footer.append(controls);
  }
  const label=document.createElement("label");label.className="page-size";
  label.append("Exibir ");
  select=document.createElement("select");select.id="pageSize";select.setAttribute("aria-label","Registros por página");
  for(const n of pageSizeOptions)select.add(new Option(String(n),String(n)));
  label.append(select," por página");
  controls.prepend(label);
  const nav=document.createElement("span");nav.className="page-nav";
  for(const node of [...controls.childNodes].filter(n=>n!==label)){
    if(node.nodeType===1 || (node.nodeType===3&&node.textContent.trim()))nav.append(node);
    else node.remove();
  }
  controls.append(nav);
  return select;
}
let storedPageSize=Number(localStorage.getItem("rodri:arcos:pageSize")),pageSize=pageSizeOptions.includes(storedPageSize)?storedPageSize:20;
ensurePageSizeControl();
let active=0,page=1,sort="os",dir="asc",controller,seq=0,result;
const arcosPicked=new Map();let arcosBusy=false;
const fields=[["os","Nº da OS"],["date","Recebimento"],["origin","Origem"],["dest","Destino"],["equipment","Equipamento"],["order","Nº do pedido"],["status","Status operacional"],["nf","Nota fiscal / emissão"],["retorno","Tipo de Nota"],["value","Valor / saldo (R$)"],["situacaoFinanceira","Situação Financeira"],["vencimento","Previsão de recebimento"],["actions","Ações"]];
const keys=["origin","dest","equipment","status"];
const cash=n=>money(n/100);
const taxKey="arcos.imposto.v2";
const tributos=["ISS","PIS","COFINS","IRPJ","CSLL"];
const policies={reserva:"Reserva máxima",trimestre:"Trimestral Arcos",unico:"Simulação · 1 trimestre"};
const campos=tributos.map(name=>{
 const label=document.createElement("label"),input=document.createElement("input");
 input.inputMode="decimal";input.maxLength=8;
 label.append(name+" (%)",input);$("taxRates").append(label);
 return input;
});
let taxPrefs={rates:["4","0,65","3","4,80","2,88"],mode:"saldo",policy:"reserva",pick:false};
try{
 const saved=JSON.parse(localStorage.getItem(taxKey));
 if(Array.isArray(saved?.rates)&&saved.rates.length===5&&saved.rates.every(r=>typeof r==="string")&&Object.hasOwn(policies,saved.policy)&&["saldo","valor","emitida"].includes(saved.mode)&&simularArcos([],saved.mode,saved.rates,saved.policy).imposto!==null)taxPrefs={...saved,pick:false};
}catch{}
function readTax(){
 return {rates:campos.map(c=>c.value.trim()),mode:$("taxMode").value,policy:$("taxPolicy").value,pick:$("taxPick").checked};
}
function updateTax(preview=false){
 const available=result?.financeiroPermitido!==false&&Array.isArray(result?.basesImposto);
 $("taxCards").hidden=!available;
 if(!available){if($("taxDialog").open)$("taxDialog").close();return}
 const {rates,mode,pick,policy}=preview?readTax():taxPrefs;
 const rows=result.basesImposto,selected=rows.filter(r=>arcosPicked.has(r.id));
 const data=simularArcos(pick?selected:rows,mode,rates,policy);
 const label={saldo:"A receber",valor:"Total das OS",emitida:"OS com NF"}[mode];
 const subtitle=(pick?"Seleção · ":"")+label;
 if(!preview){
  for(const [id,value] of [["taxValue",data.imposto],["taxExtra",data.adicional],["taxNet",data.liquido]])
   $(id).textContent=data.count?cash(value):"Sem base";
  const notes=$("taxCards").querySelectorAll("small");
  notes[0].textContent=policies[policy]+" · "+(data.base?(100*data.imposto/data.base).toFixed(2).replace(".",",")+"%":"—");
  notes[2].textContent=subtitle+" · "+cash(data.base)+(data.revisar||data.produtos?" · Ver exclusões":"");
  return;
 }
 $("taxPickLabel").hidden=!result.faturamentoLote?.financeiro;
 const periodo=result.periodo||{},br=d=>d.split("-").reverse().join("/");
 $("taxContext").textContent=[cats[active],$("dateMode").selectedOptions[0].text,periodo.de&&periodo.ate?br(periodo.de)+" a "+br(periodo.ate):"Todos os períodos",data.count+" OS na base"].join(" · ");
 const hints=[];
 if(pick&&!selected.length)hints.push("Selecione OS neste filtro.");
 if(data.revisar)hints.push(data.revisar+" OS fora da base por pendência financeira.");
 if(data.produtos)hints.push(data.produtos+" OS com NF-e de produto excluídas, inclusive mistas.");
 if(data.imposto===null)hints.push("Informe percentuais positivos ou zero com até quatro casas decimais. Soma máxima de 96,8%.");
 else hints.push("Preferências salvas neste navegador.");
 $("taxHint").textContent=hints.join(" ");
 $("taxSave").disabled=data.imposto===null||pick&&!selected.length;
 const lines=[[subtitle,data.base],["Em OS com NF",data.comNota],["Em OS sem NF",data.base-data.comNota],["Previsão incluída nas OS sem NF",data.previsao],...data.itens.map((v,i)=>[tributos[i]+" · "+rates[i]+"%",v]),...(data.parcelas||[]),["Adicional de IRPJ",data.adicional],["Impostos estimados",data.imposto],["Líquido estimado",data.liquido]];
 $("taxDetails").replaceChildren(...lines.map(([name,value])=>{
  const row=document.createElement("div"),amount=document.createElement("strong");
  amount.textContent=value===null?"—":cash(value);row.append(name,amount);return row;
 }));
}
for(const btn of $("taxCards").querySelectorAll("button"))btn.onclick=()=>{
 campos.forEach((c,i)=>c.value=taxPrefs.rates[i]);
 $("taxMode").value=taxPrefs.mode;$("taxPolicy").value=taxPrefs.policy;$("taxPick").checked=taxPrefs.pick;
 updateTax(true);$("taxDialog").showModal();
};
$("taxDialog").oninput=()=>updateTax(true);
$("taxSave").onclick=()=>{
 taxPrefs=readTax();
 try{localStorage.setItem(taxKey,JSON.stringify({...taxPrefs,pick:false}))}catch{}
 updateTax();
};

if(![...$("finStatus").options].some(o=>o.value==="Previsão sem título"))$("finStatus").add(new Option("Previsão sem título","Previsão sem título"));
let activePeriod="0",appliedRange={from:"",to:""},loading=false;
$("period").value=activePeriod;
function params(extra={}){return new URLSearchParams({period:activePeriod,dateMode:$("dateMode").value,from:appliedRange.from,to:appliedRange.to,finStatus:$("finStatus").value,search:$("search").value,category:active,page,pageSize,sort,dir,...Object.fromEntries(keys.map(k=>[k,$(k).value])),...extra});}
async function fetchRows(p,signal){const r=await fetch("../api/oficina/gestao-arcos-dourados?"+p,{credentials:"same-origin",signal,cache:"no-store"});if(!r.ok)throw Error(r.status===403?"Acesso não autorizado.":"Não foi possível consultar a gestão ("+r.status+").");if(!r.headers.get("content-type")?.includes("application/json"))throw Error("Sessão expirada ou resposta inválida. Atualize a página.");return r.json();}
async function load(){$("taxCards").hidden=true;if($("taxDialog").open)$("taxDialog").close();if(activePeriod==="custom"&&(!appliedRange.from||!appliedRange.to||appliedRange.from>appliedRange.to)){$("periodHint").textContent="Informe as duas datas válidas.";controller?.abort();seq++;loading=false;if($("refresh"))$("refresh").disabled=false;result=null;$("rows").innerHTML='<tr><td colspan="14">Selecione o intervalo.</td></tr>';placeholder();return;}controller?.abort();controller=new AbortController();const n=++seq;loading=true;if($("refresh"))$("refresh").disabled=true;$("count").textContent="Carregando…";try{const x=await fetchRows(params(),controller.signal);if(n!==seq)return;result=x;page=x.pagina;render(x);}catch(e){if(e.name==="AbortError"||n!==seq)return;result=null;placeholder();$("ring").style.background="none";$("rows").innerHTML='<tr><td colspan="14">'+esc(e.message)+'</td></tr>';$("count").textContent=e.message;}finally{if(n===seq){loading=false;if($("refresh"))$("refresh").disabled=false;}}}
const fmtDate=d=>d?d.split("-").reverse().join("/"):"—";
function previsao(d){
  if(!d.parcelas?.length)return d.previsaoServico?'<span class="finance-muted">Sem vencimento · previsão</span>':'<span class="finance-muted">Sem previsão</span>';
  const dates=new Map();
  for(const p of d.parcelas.filter(p=>p.saldo>0)){const x=dates.get(p.vencimento)||{saldo:0,valor:0};x.saldo+=p.saldo;x.valor+=p.valor;dates.set(p.vencimento,x);}
  if(!dates.size)return '<span class="finance-muted">Recebido</span>';
  return [...dates.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([dt,v])=>'<div class="finance-date">'+esc(fmtDate(dt))+'<small>'+cash(v.saldo)+' em aberto</small></div>').join("")+(d.prazos?.length?'<small class="finance-muted">'+esc(d.prazos.join(" / "))+' dias da emissão</small>':"");
}
const fiscalLabels={nfse:"Nota fiscal de serviço",nfe:"Nota fiscal de produto",remessa:"Nota fiscal de remessa",retorno:"Nota fiscal de retorno"};
function fiscalTexto(n){return n?.status==="emitida"?"Emitida":n?.status==="nao_necessaria"?"Não necessária":n?.status==="pendente"?"Aguardando emissão":"Aguardando consulta";}
function nota(d,chaves){
  return '<div class="fiscal-stack">'+chaves.map(k=>{
    const n=d.notasFiscais?.[k],status=n?.status,ok=status==="emitida"||status==="nao_necessaria",texto=fiscalTexto(n);
    const detalhe=[n?.numeros?"Nº "+n.numeros:"",n?.externa?"Emissão fora do Portal Rodrinox Pro":""].filter(Boolean).join(" · ");
    return '<div class="fiscal-item"><span class="fiscal-label">'+fiscalLabels[k]+'</span><span class="tag '+(ok?"green":status==="pendente"?"red":"")+'"'+(detalhe?' title="'+esc(detalhe)+'"':'')+'>'+(ok?ico("tick"):"")+esc(texto)+(status==="emitida"&&n?.externa?"*":"")+'</span>'+(n?.numeros?'<small class="fiscal-number">Nº '+esc(n.numeros)+'</small>':"")+'</div>';
  }).join("")+'</div>';
}
function corFinanceira(s){return s==="Recebida"||s==="Pago"?"green":s==="Vencida"?"red":s==="Previsão sem título"?"amber":s==="Conferir"?"purple":s==="Parcialmente recebida"?"blue":"amber";}
function normalizarFinanceiroVisual(d){
  const fase=String(d.status??"").trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  if(!fase.startsWith("rascunho"))return d;
  const previsao=Number(d.previsaoServico||d.valorServico||d.valorProjetado||d.value||0);
  return {...d,ativos:0,paid:0,saldo:0,parcelas:[],vencimentos:[],vencimento:"",pagamentos:[],
    previsaoServico:previsao>0?previsao:0,
    situacaoFinanceira:previsao>0?"Previsão sem título":"Sem previsão"};
}
function aplicarAcessoFinanceiro(x){
  const permitido=x.financeiroPermitido!==false;
  document.documentElement.classList.toggle("financeiro-restrito",!permitido);
  const subtitulo=document.querySelector(".brand-title p");
  if(subtitulo)subtitulo.textContent=permitido
    ?"Controle completo das ordens de serviço da rede: operacional, fiscal e financeiro."
    :"Controle das ordens de serviço da rede: operacional e fiscal.";
  const finLabel=$("finStatus")?.closest("label");
  if(finLabel)finLabel.hidden=!permitido;
  for(const option of $("dateMode")?.options||[])if(["vencimento","pagamento"].includes(option.value))option.hidden=!permitido;
  if(!permitido){
    $("finStatus").value="";
    if(["vencimento","pagamento"].includes($("dateMode").value))$("dateMode").value="recebimento";
    if([1,2].includes(active))active=0;
    if(["value","paid","saldo","vencimento","situacaoFinanceira"].includes(sort)){sort="os";dir="asc";}
  }
  if($("excel-notas"))$("excel-notas").hidden=!permitido;
}
function render(x){aplicarAcessoFinanceiro(x);const g=x.indicadores,t=x.resumo,pct=t.valor?t.recebido/t.valor*100:0; $("periodHint").textContent=x.dateMode==="vencimento"?"Somente parcelas com vencimento no período.":x.dateMode==="pagamento"?"Última baixa; valores acumulados dos títulos, não fluxo de caixa.":"";
const financeiroPermitido=x.financeiroPermitido!==false;
$("cards").innerHTML=g.map((v,i)=>'<button class="kpi '+(active===i?"active":"")+'" style="--c:'+colors[i]+'" data-cat="'+i+'"><span class="ki">'+ico(names[i])+'</span>'+(i?cats[i]:"Total de OS")+'<strong>'+(i?(financeiroPermitido?cash(v.valor):v.quantidade):v.quantidade)+'</strong><small>'+v.quantidade+' OS</small></button>').join("");
$("tabs").innerHTML=g.map((v,i)=>'<button data-cat="'+i+'" class="'+(active===i?"active":"")+'">'+(i?ico(names[i]):"")+cats[i]+" ("+v.quantidade+")</button>").join("");
$("ring").style.background=t.valor?'conic-gradient(#20bf68 0 '+pct+'%,#f7aa25 '+pct+'% 100%)':"#304663";
$("ringtext").innerHTML="<strong>"+cash(t.valor)+"</strong><small>Total</small>";
$("legend").innerHTML='<div style="color:#52e38d">● Pago '+pct.toFixed(1)+'%<br>'+cash(t.recebido)+'</div><div style="color:#ffc34b">● A receber '+(t.valor?t.saldo/t.valor*100:0).toFixed(1)+'%<br>'+cash(t.saldo)+'</div>'+(t.previsaoServico?'<div class="finance-muted">Inclui previsão de serviços sem título: '+cash(t.previsaoServico)+'</div>':"");
$("bars").innerHTML=g.slice(1).map((v,j)=>'<div class="bar" data-cat="'+(j+1)+'">'+v.quantidade+'<i style="--c:'+colors[j+1]+';height:'+Math.max(3,v.quantidade/Math.max(1,...g.slice(1).map(a=>a.quantidade))*115)+'px"></i>'+["A receber","Pagas","Sem NF","Com NF","Remessa","Retorno"][j]+'</div>').join("");
$("summary").innerHTML=[[x.dateMode==="vencimento"?"Valor das parcelas no período":"Valor total das OS",t.valor,"white"],["Valor recebido",t.recebido,"#54df88"],["Valor a receber",t.saldo,"#ffc143"],...(t.previsaoServico?[["Inclui previsão sem título",t.previsaoServico,"#ffc143"]]:[]),["Pendente de NF",t.pendenteNF,"#c59aff"]].map(([l,v,c])=>'<div><span>'+l+'</span><strong style="color:'+c+'">'+cash(v)+'</strong></div>').join("");
for(const k of keys){const old=$(k).value;$(k).replaceChildren(new Option(fields.find(f=>f[0]===k)[1]+": Todos",""),...x.opcoesFiltros[k].map(v=>new Option(v,v)));$(k).value=old;}
x.ordens=x.ordens.map(normalizarFinanceiroVisual);
$("rows").innerHTML=x.ordens.map((d,i)=>'<tr><td class="arcos-select"><input type="checkbox" data-arcos-pick="'+esc(d.id)+'" aria-label="Selecionar '+esc(d.os)+'" '+(arcosPicked.has(String(d.id))?'checked ':'')+(arcosEligible(d)&&x.faturamentoLote?.financeiro?'':'disabled')+'></td><td class="link" data-os="'+i+'">'+esc(d.os)+' '+ico("external")+'</td><td>'+esc(d.date?d.date.split("-").reverse().join("/"):"—")+(d.dataCadastro?'<small class="finance-muted">Cadastro do rascunho</small>':"")+'</td>'+["origin","dest","equipment","order"].map(k=>'<td>'+esc(d[k]||"—")+'</td>').join("")+'<td><span class="tag '+(d.status==="Entregue"?"green":"amber")+'">'+ico(d.status==="Entregue"?"tick":"truck")+esc(d.status)+'</span></td><td class="fiscal-cell">'+nota(d,["nfse","nfe"])+'</td><td class="fiscal-cell">'+nota(d,["remessa","retorno"])+'</td><td>'+(d.ativos?cash(d.value)+'<small class="finance-muted">Saldo: '+cash(d.saldo)+'</small>':d.previsaoServico?cash(d.previsaoServico)+'<small class="finance-muted">A receber · previsão</small>':"—")+'</td><td><span class="tag '+corFinanceira(d.situacaoFinanceira)+'">'+esc(d.situacaoFinanceira)+'</span>'+(x.dateMode==="pagamento"&&d.pagamentos?.length?'<small class="finance-muted">Última baixa: '+d.pagamentos.map(fmtDate).map(esc).join(" · ")+'</small>':"")+'</td><td>'+previsao(d)+'</td><td><button data-os="'+i+'" title="Visualizar OS">'+ico("eye")+'</button> <button data-link="'+i+'" title="Relatório externo">'+ico("external")+'</button></td></tr>').join("")||'<tr><td colspan="14">Nenhum registro encontrado.</td></tr>';
arcosSync();
const inicio=x.total?((x.pagina-1)*x.pageSize)+1:0,fim=x.total?Math.min(x.total,inicio+x.ordens.length-1):0;
$("count").textContent=x.total?("Exibindo "+inicio+"–"+fim+" de "+x.total+" registros"+(t.conferir?" · "+t.conferir+" OS para conferir":"")):"Nenhum registro encontrado";
pageSize=x.pageSize||pageSize;if($("pageSize"))$("pageSize").value=String(pageSize);
$("page").innerHTML=[...new Set([1,2,3,4,5,page,x.paginas].filter(n=>n<=x.paginas))].sort((a,b)=>a-b).map(n=>'<button data-page="'+n+'" class="'+(n===page?"active":"")+'">'+n+'</button>').join("");
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-cat],[data-page],[data-os],[data-link],[data-open-os]");if(!b)return;if(b.dataset.openOs!=null){window.open("ordens.html?os="+encodeURIComponent(b.dataset.openOs),"_blank","noopener");}else if(b.dataset.cat!=null){active=+b.dataset.cat;page=1;load();}else if(b.dataset.page!=null){page=+b.dataset.page;load();}else if(b.dataset.os!=null){const d=result?.ordens[+b.dataset.os];if(d)window.open("ordens.html?os="+encodeURIComponent(d.id),"_blank","noopener");}else{const d=result?.ordens[+b.dataset.link];if(d?.link&&/^https:\/\/rodrinoxpro\.com\.br\/colaborador\/api\/acompanhamento-os\/laudos\//.test(d.link))window.open(d.link,"_blank","noopener");else alert("Relatório ainda não publicado.");}});
$("head").innerHTML='<th class="arcos-select"><input type="checkbox" id="arcosPagePick" aria-label="Selecionar página"></th>'+fields.map(([k,l])=>k==="nf"?'<th>Notas fiscais · Serviço / Produto</th>':k==="retorno"?'<th>Notas fiscais · Remessa / Retorno</th>':'<th data-sort="'+k+'">'+l+'</th>').join("");$("head").onclick=e=>{const k=e.target.closest("[data-sort]")?.dataset.sort;if(k&&k!=="actions"){dir=sort===k&&dir==="asc"?"desc":"asc";sort=k;load();}};
function atualizarPeriodos(preservar=false){
  const modo=$("dateMode").value;
  const items=modo==="vencimento"?[["next30","Próximos 30 dias"],["next60","Próximos 60 dias"],["next90","Próximos 90 dias"],["30","Últimos 30 dias"],["90","Últimos 90 dias"],["0","Todos os períodos"],["custom","Personalizado"]]:[["90","Últimos 90 dias"],["30","Últimos 30 dias"],["0","Todos os períodos"],["custom","Personalizado"]];
  $("period").replaceChildren(...items.map(([v,l])=>new Option(l,v)));
  if(!preservar||!items.some(([v])=>v===activePeriod))activePeriod="0";
  $("period").value=activePeriod;
}
let timer;
function consultarAgora(){page=1;clearTimeout(timer);load();}
function mensagemPeriodo(texto="",erro=false){
  $("rangeHint").textContent=texto;
  $("rangeHint").classList.toggle("range-error",erro);
}
function limparDatas(){
  appliedRange={from:"",to:""};
  $("from").value=$("to").value="";
  mensagemPeriodo();
}
function aplicarPeriodo(){
  const from=$("from").value,to=$("to").value;
  if(!from||!to||!$("from").checkValidity()||!$("to").checkValidity()||from>to){
    $("period").value=activePeriod;
    mensagemPeriodo(!from||!to?"Informe a data inicial e a data final.":"A data inicial deve ser anterior ou igual à final.",true);
    (!from||from>to?$("from"):$("to")).focus();
    return false;
  }
  appliedRange={from,to};
  activePeriod="custom";
  $("period").value=activePeriod;
  mensagemPeriodo("Período aplicado.");
  consultarAgora();
  return true;
}
$("applyPeriod").onclick=aplicarPeriodo;
if($("refresh"))$("refresh").onclick=()=>{clearTimeout(timer);load();};
for(const id of ["from","to"]){
  $(id).addEventListener("input",()=>mensagemPeriodo("Clique em Aplicar período para atualizar a consulta."));
  $(id).addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();aplicarPeriodo();}});
}
$("dateMode").onchange=()=>{atualizarPeriodos(true);consultarAgora();};
$("period").addEventListener("change",()=>{
  const escolhido=$("period").value;
  if(escolhido==="custom"){
    aplicarPeriodo();
    return;
  }
  activePeriod=escolhido;
  limparDatas();
  consultarAgora();
});
for(const k of ["search",...keys,"finStatus"])$(k).addEventListener(k==="search"?"input":"change",()=>{page=1;clearTimeout(timer);timer=setTimeout(load,k==="search"?250:0);});
$("global").oninput=e=>{$("search").value=e.target.value;page=1;clearTimeout(timer);timer=setTimeout(load,250);};
$("clear").onclick=()=>{active=0;for(const k of ["search","global",...keys])$(k).value="";$("dateMode").value="recebimento";atualizarPeriodos();activePeriod="0";$("period").value=activePeriod;$("finStatus").value="";limparDatas();consultarAgora();};
const pageSizeSelect=ensurePageSizeControl();
if(pageSizeSelect){
  pageSizeSelect.value=String(pageSize);
  pageSizeSelect.onchange=()=>{const v=Number(pageSizeSelect.value);pageSize=pageSizeOptions.includes(v)?v:20;localStorage.setItem("rodri:arcos:pageSize",String(pageSize));page=1;load();};
}
$("prev").onclick=()=>{page=Math.max(1,page-1);load();};$("next").onclick=()=>{page=Math.min(result?.paginas||1,page+1);load();};
$("close").onclick=()=>$("modal").close();
const exportButton=$("export"),exportOptions=$("export-options");
function setExportOpen(open,returnFocus=false){
  exportOptions.hidden=!open;
  exportButton.setAttribute("aria-expanded",String(open));
  if(returnFocus)exportButton.focus();
}
exportButton.onclick=()=>setExportOpen(exportOptions.hidden);
document.addEventListener("click",e=>{if(!e.target.closest(".export-wrap"))setExportOpen(false);});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!exportOptions.hidden){e.preventDefault();setExportOpen(false,true);}});
document.querySelector(".export-wrap").addEventListener("focusout",e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setExportOpen(false);});
$("export-csv").onclick=async()=>{setExportOpen(false,true);try{const x=await fetchRows(params({export:"1"}));const financeiroPermitido=x.financeiroPermitido!==false;const baseCols=fields.filter(f=>f[0]!=="actions"&&(financeiroPermitido||!["value","situacaoFinanceira","vencimento"].includes(f[0])));const extras=financeiroPermitido?[["previsaoServico","Previsão sem título"],["emissoes","Datas de emissão"],["vencimentos","Vencimentos"],["prazos","Prazo em dias"],["pagamentos","Últimas baixas"],["remessa","Remessa"],["saldo","Saldo"],["paid","Valor recebido"]]:[["emissoes","Datas de emissão"],["remessa","Remessa"]];const cols=baseCols.concat(extras,Object.entries(fiscalLabels).map(([k,l])=>["fiscal."+k,l+" · situação"]));const cell=v=>{let s=String(v??"");if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const csv=[cols.map(f=>cell(f[1])).join(";"),...x.ordens.map(d=>cols.map(([k])=>cell(k.startsWith("fiscal.")?fiscalTexto(d.notasFiscais?.[k.slice(7)]):financeiroPermitido&&["value","paid","saldo"].includes(k)?((k==="value"?d.valorProjetado??d.value:k==="saldo"?d.saldoProjetado??d.saldo:d[k])/100).toFixed(2):k==="previsaoServico"?(Number(d[k]||0)/100).toFixed(2):d[k])).join(";"))].join("\n");const u=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=u;a.download="arcos-dourados.csv";a.click();URL.revokeObjectURL(u);}catch(e){alert(e.message);}};
$("excel-notas").onclick=async()=>{
  setExportOpen(false,true);
  const button=$("excel-notas");button.disabled=true;
  try{
    const r=await fetch("../api/oficina/gestao-arcos-dourados/controle-notas.xlsx?"+params({export:"1"}),{credentials:"same-origin",cache:"no-store"});
    if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.erro||"Não foi possível gerar o Excel ("+r.status+").");}
    if(!r.headers.get("content-type")?.includes("spreadsheetml"))throw Error("Sessão expirada ou resposta inválida. Atualize a página.");
    const u=URL.createObjectURL(await r.blob()),a=document.createElement("a");
    a.href=u;a.download="controle-de-notas-fiscais-arcos-dourados.xlsx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),10000);
  }catch(e){alert(e.message);}finally{button.disabled=false;}
};
function arcosValue(d){return Number(d.valorProjetado||d.value||d.previsaoServico);}
function arcosEligible(d){return ["Entregue","Aguardando coleta","Concluída"].includes(d.status)&&!d.conferir&&Number.isSafeInteger(arcosValue(d))&&arcosValue(d)>0;}
function arcosSync(){
 const allowed=!!result?.faturamentoLote?.financeiro;
 $("arcosBulk").hidden=!allowed;
 document.documentElement.classList.toggle("arcos-no-selection",!allowed);
 const pageRows=(result?.ordens||[]).filter(arcosEligible);
 for(const d of pageRows)if(arcosPicked.has(String(d.id)))arcosPicked.set(String(d.id),d);
 $("arcosPagePick").disabled=!allowed||!pageRows.length||arcosBusy;
 $("arcosPagePick").checked=pageRows.length>0&&pageRows.every(d=>arcosPicked.has(String(d.id)));
 $("arcosPagePick").indeterminate=pageRows.some(d=>arcosPicked.has(String(d.id)))&&!$("arcosPagePick").checked;
 $("rows").querySelectorAll("[data-arcos-pick]").forEach(c=>c.checked=arcosPicked.has(c.dataset.arcosPick));
 if(!arcosPicked.size||!allowed)taxPrefs.pick=false;
 updateTax();
 $("arcosSelected").textContent=arcosPicked.size+" OS selecionada(s) · "+cash([...arcosPicked.values()].reduce((a,d)=>a+arcosValue(d),0));
 $("arcosFinance").disabled=arcosBusy||!arcosPicked.size;
 $("arcosNfse").disabled=arcosBusy||!arcosPicked.size||!result?.faturamentoLote?.nfse;
}
$("rows").addEventListener("change",e=>{const c=e.target.closest("[data-arcos-pick]");if(!c)return;const d=result?.ordens.find(x=>String(x.id)===c.dataset.arcosPick);if(d&&arcosEligible(d)){if(c.checked)arcosPicked.set(String(d.id),d);else arcosPicked.delete(String(d.id));}arcosSync();});
$("arcosPagePick").onchange=e=>{for(const d of (result?.ordens||[]).filter(arcosEligible))if(e.target.checked)arcosPicked.set(String(d.id),d);else arcosPicked.delete(String(d.id));arcosSync();};
$("arcosClearSelection").onclick=()=>{arcosPicked.clear();arcosSync();};
$("arcosSelectAll").onclick=async()=>{if(arcosBusy)return;arcosBusy=true;try{const x=await fetchRows(params({export:"1"}));if(!x.faturamentoLote?.financeiro)throw Error("Operação não autorizada.");arcosPicked.clear();for(const d of x.ordens.filter(arcosEligible))arcosPicked.set(String(d.id),d);}catch(e){alert(e.message);}finally{arcosBusy=false;arcosSync();}};
function arcosOpenBilling(modo){
 if(arcosBusy||!arcosPicked.size||!result?.faturamentoLote?.financeiro)return;
 const list=[...arcosPicked.values()],host=$("arcosBillingBody");
 if(list.length>100){alert("Selecione até 100 OS por lote.");return;}
 $("arcosBillingTitle").textContent=modo==="nfse"?"Preparar emissão de NFS-e em lote":"Enviar para Contas a Receber";
 host.innerHTML='<p>'+list.length+' OS · '+cash(list.reduce((a,d)=>a+arcosValue(d),0))+'</p><p>'+(modo==="nfse"?"Os títulos serão criados ou reaproveitados antes da conferência e transmissão no emissor. Se a nota for rejeitada, o título continuará em aberto.":"Os títulos existentes serão preservados; somente valores ainda não lançados serão registrados.")+'</p><form id="arcosBillingForm"><div class="arcos-billing-common"><label>Forma de pagamento <select id="arcosCommonForma"><option>Transferência bancária</option><option>Pix</option><option>Boleto</option></select></label><label>Vencimento <input type="date" id="arcosCommonDate"></label><button type="button" id="arcosApplyCommon">Aplicar a todas</button></div><div class="arcos-billing-scroll"><table><thead><tr><th>OS</th><th>Destino</th><th>Valor</th><th>Forma</th><th>Vencimento</th></tr></thead><tbody>'+list.map((d,i)=>'<tr><td>'+esc(d.os)+'</td><td>'+esc(d.dest)+'</td><td>'+cash(arcosValue(d))+'</td><td><select name="forma'+i+'" required><option>Transferência bancária</option><option>Pix</option><option>Boleto</option></select></td><td><input name="data'+i+'" type="date" value="'+esc(d.vencimento||"")+'" required></td></tr>').join("")+'</tbody></table></div><label><input type="checkbox" required> Confirmo os valores e condições para registrar os títulos'+(modo==="nfse"?" e preparar as NFS-e":"")+'.</label><p id="arcosBillingStatus" role="status"></p><button type="submit">'+(modo==="nfse"?"Preparar lote e abrir emissor":"Confirmar envio")+'</button></form>';
 const form=$("arcosBillingForm");$("arcosApplyCommon").onclick=()=>{for(let i=0;i<list.length;i++){form.elements["forma"+i].value=$("arcosCommonForma").value;if($("arcosCommonDate").value)form.elements["data"+i].value=$("arcosCommonDate").value;}};
 form.onsubmit=async e=>{e.preventDefault();if(arcosBusy)return;arcosBusy=true;const submit=form.querySelector('[type="submit"]');submit.disabled=true;$("arcosBillingClose").disabled=true;$("arcosBillingStatus").textContent="Processando OS…";
 try{const ordens=list.map((d,i)=>({id:d.id,valor:arcosValue(d),forma:form.elements["forma"+i].value,vencimento:form.elements["data"+i].value}));
 const response=await fetch("../api/oficina/gestao-arcos-dourados/faturar-lote",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({modo,ordens,confirmar:true})});const r=await response.json();if(!response.ok)throw Error(r.erro||"Operação indisponível.");
 host.innerHTML='<p>'+r.resultados.filter(x=>x.ok).length+' processada(s) · '+r.resultados.filter(x=>!x.ok).length+' pendência(s)</p>'+r.resultados.map(x=>'<p>OS RX-'+esc(x.id)+' · '+esc(x.ok?(x.estado||"Enviada ao financeiro"):x.erro)+'</p>').join("")+(r.preparadas?'<p><a class="arcos-emissor-link" href="/colaborador/emissao-notas.html?nfseLote='+encodeURIComponent(r.lote)+'" target="_blank" rel="noopener">Abrir emissor e confirmar transmissão de '+r.preparadas+' NFS-e</a></p>':"");
 for(const x of r.resultados)if(x.ok)arcosPicked.delete(String(x.id));await load();
 }catch(err){const status=$("arcosBillingStatus");if(status)status.textContent=err.message;submit.disabled=false;}finally{arcosBusy=false;$("arcosBillingClose").disabled=false;arcosSync();}};
 $("arcosBilling").showModal();
}
$("arcosBillingClose").onclick=()=>$("arcosBilling").close();
$("arcosBilling").addEventListener("cancel",e=>{if(arcosBusy)e.preventDefault();});
$("arcosFinance").onclick=()=>arcosOpenBilling("financeiro");$("arcosNfse").onclick=()=>arcosOpenBilling("nfse");
document.querySelectorAll("[data-icon]").forEach(e=>e.innerHTML=ico(e.dataset.icon));for(const id of ["global","search"]){const e=$(id),w=document.createElement("span");w.className="searchwrap "+id;e.before(w);w.append(e);w.insertAdjacentHTML("afterbegin",ico("search"));}placeholder();load();
// Web e Android (WebView) consultam a mesma API ao retornar à tela.
function atualizarSeVisivel(){if(!document.hidden&&!loading&&!$("modal").open)load();}
window.addEventListener("focus",atualizarSeVisivel);
document.addEventListener("visibilitychange",atualizarSeVisivel);
window.addEventListener("pageshow",e=>{if(e.persisted)atualizarSeVisivel();});
window.addEventListener("online",atualizarSeVisivel);
setInterval(atualizarSeVisivel,60000);





/* Importação em lote de notas de remessa por sigla do destino */
// Enviar um PDF por requisição evita o limite de 30 arquivos do servidor.
async function analisarPdfsArcosNoServidor(files,tipo){
  const resultados=new Array(files.length);
  let proximo=0;
  async function trabalhador(){
    while(proximo<files.length){
      const indice=proximo++,file=files[indice];
      try{
        if(file.size>5*1024*1024)throw Error("PDF maior que o limite de 5 MB.");
        const form=new FormData();form.append("arquivos",file,file.name);
        const r=await fetch("../api/oficina/gestao-arcos-dourados/"+tipo+"/analisar",{
          method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Portal":"1"},body:form
        });
        const out=await r.json().catch(()=>null);
        if(!r.ok||!Array.isArray(out?.resultados))
          throw Error(out?.erro||("Falha ao analisar este PDF (HTTP "+r.status+")."));
        if(!out.resultados[0])throw Error("O servidor não retornou a análise deste PDF.");
        resultados[indice]={...out.resultados[0],indice};
      }catch(e){
        resultados[indice]={indice,nome:file.name,erro:e.message||"Falha ao enviar este PDF."};
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(2,files.length)},()=>trabalhador()));
  return resultados;
}
async function analisarRemessasNoServidor(files){
  return analisarPdfsArcosNoServidor(files,"remessas");
}
async function importarXmlsNoServidor(files){
  const form=new FormData();
  for(const file of files){
    if(file.size>5*1024*1024)throw Error("XML maior que o limite de 5 MB.");
    form.append("arquivos",file,file.name);
  }
  const r=await fetch("../api/oficina/gestao-arcos-dourados/xml/importar",{
    method:"POST",credentials:"same-origin",cache:"no-store",
    headers:{"X-Portal":"1"},body:form
  });
  const out=await r.json().catch(()=>null);
  if(!r.ok||!Array.isArray(out?.resultados))
    throw Error(out?.erro||("Falha ao importar os XML (HTTP "+r.status+")."));
  return out.resultados;
}
async function postarRemessaPdf(os,file,dados){
  const form=new FormData();
  for(const [k,v] of Object.entries({
    tipo:"Remessa",externa:"1",confirmada:"1",chave:crypto.randomUUID(),
    chaveEntrada:dados.chave,pessoa:dados.pessoa,numero:dados.numero,
    data:dados.data,itensRemessa:dados.itensRemessa
  }))form.append(k,v);
  form.append("pdf",file,file.name);
  const r=await fetch("../api/oficina/ordens/"+os.id+"/anexar-nota",{
    method:"POST",credentials:"same-origin",cache:"no-store",
    headers:{"X-Portal":"1"},body:form
  });
  const out=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(out.erro||("Falha ao anexar a remessa ("+r.status+")."));
  return out;
}
function garantirModalRemessas(){
  let d=document.getElementById("remessas-arcos-modal");
  if(d)return d;
  d=document.createElement("dialog");d.id="remessas-arcos-modal";d.className="remessas-arcos-modal";
  d.innerHTML='<div class="remessas-head"><div><h2>Importar notas fiscais em lote</h2><p>Selecione vários PDFs ou XMLs fiscais. O XML é conferido pela chave da nota e completa automaticamente a nota pendente na OS.</p></div><button type="button" class="remessas-close" aria-label="Fechar">×</button></div><label class="remessas-drop"><strong>Selecionar PDFs ou XMLs</strong><span>PDF: análise automática · XML: vinculação pela chave fiscal</span><input id="remessas-files" type="file" accept="application/pdf,.pdf,application/xml,text/xml,.xml" multiple></label><div id="remessas-summary" class="remessas-summary"></div><div id="remessas-list" class="remessas-list"></div><div class="remessas-actions"><button type="button" id="remessas-cancel">Cancelar</button><button type="button" id="remessas-run" disabled>Importar notas</button></div>';
  document.body.append(d);
  d.querySelector(".remessas-close").onclick=()=>d.close();
  d.querySelector("#remessas-cancel").onclick=()=>d.close();
  return d;
}
async function abrirImportadorRemessas(){
  const d=garantirModalRemessas(),input=d.querySelector("#remessas-files"),lista=d.querySelector("#remessas-list"),
    summary=d.querySelector("#remessas-summary"),run=d.querySelector("#remessas-run");
  input.value="";lista.replaceChildren();summary.textContent="";run.disabled=true;run.textContent="Importar notas";
  d.showModal();
  let preparados=[];
  const tipoArquivo=nome=>{
    const n=String(nome||"").trim();
    // Remessas são identificadas pelo conteúdo do PDF no servidor; o nome é apenas informativo.
    if(/^[A-Z]{3}[\s_-]+\d{5,}\.pdf$/i.test(n))return "retorno";
    if(/^\d{44}(?:[-_ .].*)?\.pdf$/i.test(n))return "retorno";
    return "remessa";
  };
  input.onchange=async()=>{
    preparados=[];lista.replaceChildren();run.disabled=true;
    const files=[...(input.files||[])];
    if(!files.length){summary.textContent="Nenhum PDF ou XML selecionado.";return;}
    const xmls=files.filter(file=>/\.xml$/i.test(file.name)||/xml/i.test(file.type));
    if(xmls.length){
      if(xmls.length!==files.length){
        summary.textContent="Misture arquivos PDF e XML em lotes separados.";
        return;
      }
      summary.textContent="Importando "+xmls.length+" XML(s)…";
      try{
        const resultados=await importarXmlsNoServidor(xmls);
        lista.replaceChildren();
        let ok=0,erro=0;
        for(const r of resultados){
          const row=document.createElement("div");
          row.className="remessa-row "+(r.erro?"erro":r.ja?"ja":"ok");
          row.innerHTML="<strong>"+esc(r.nome)+"</strong><span>"+esc(r.erro||(r.ja?"OS RX-"+String(r.os).padStart(6,"0")+" · "+r.tipo+" · já registrada":"OS RX-"+String(r.os).padStart(6,"0")+" · "+r.tipo+" · XML importado"))+"</span>";
          lista.append(row);r.erro?erro++:ok++;
        }
        summary.textContent=ok+" XML(s) importado(s) · "+erro+" falha(s)";
        run.disabled=true;await load();
      }catch(e){summary.textContent=e.message||"Falha ao importar XML.";}
      return;
    }
    summary.textContent="Analisando "+files.length+" arquivo(s)…";
    const grupos={remessa:[],retorno:[]},origem={remessa:[],retorno:[]},invalidos=[];
    files.forEach((file,indice)=>{
      const tipo=tipoArquivo(file.name);
      if(!tipo)invalidos.push({file,indice});
      else{grupos[tipo].push(file);origem[tipo].push(indice);}
    });
    const resultados=[];
    try{
      if(grupos.remessa.length){
        const rr=await analisarRemessasNoServidor(grupos.remessa);
        rr.forEach(r=>resultados.push({...r,tipo:"remessa",indiceGlobal:origem.remessa[r.indice]}));
      }
      if(grupos.retorno.length){
        const rt=await analisarRetornosNoServidor(grupos.retorno);
        rt.forEach(r=>resultados.push({...r,tipo:"retorno",indiceGlobal:origem.retorno[r.indice]}));
      }
      invalidos.forEach(({file,indice})=>resultados.push({
        tipo:"",indiceGlobal:indice,nome:file.name,
        erro:"Nome não reconhecido. Use LOJA - SIG - NF.pdf, SIGLA PEDIDO.pdf ou o PDF original com chave de acesso."
      }));
      resultados.sort((a,b)=>a.indiceGlobal-b.indiceGlobal);
      for(const r of resultados){
        const file=files[r.indiceGlobal],row=document.createElement("div");
        if(r.manual){
          const item={file,dados:{chave:r.chave,numero:r.numero,data:r.data},os:null,ja:false,row,tipo:r.tipo,manual:true};
          preparados.push(item);
          row.className="remessa-row analisando";
          const titulo=document.createElement("strong");titulo.textContent="NF "+r.numero+" · "+r.nome;
          const area=document.createElement("div"),msg=document.createElement("span"),sel=document.createElement("select");
          msg.textContent=r.aviso;sel.setAttribute("aria-label","Selecionar OS para "+r.nome);
          sel.style.cssText="display:block;width:100%;margin-top:6px";
          sel.add(new Option("Selecione a OS correspondente",""));
          for(const o of r.opcoes||[])sel.add(new Option((o.sigla||"Sem sigla")+" · pedido "+o.pedido+" · OS RX-"+String(o.id).padStart(6,"0")+(o.ja?" · retorno já registrado":""),String(o.id)));
          sel.onchange=()=>{
            const o=(r.opcoes||[]).find(x=>String(x.id)===sel.value);
            item.os=o||null;item.ja=!!o?.ja;
            if(o){item.dados.sigla=o.sigla;item.dados.pedido=o.pedido;}
            row.className="remessa-row "+(o?(o.ja?"ja":"ok"):"analisando");
            msg.textContent=o?(o.ja?"Retorno já registrado.":"Vínculo manual selecionado. Confira antes de importar."):r.aviso;
            atualizarResumoManual();
          };
          area.append(msg,sel);row.append(titulo,area);lista.append(row);continue;
        }
        if(r.erro){
          row.className="remessa-row erro";
          if(r.duplicataOsId){
            row.innerHTML='<strong>'+esc(r.nome||file?.name||"Arquivo")+'</strong><span>'+esc(r.erro)+' '+esc(r.duplicataOs||("OS RX-"+String(r.duplicataOsId).padStart(6,"0")))+'.</span><button type="button" class="remessa-open-os" data-open-os="'+esc(r.duplicataOsId)+'">Abrir OS</button>';
          }else{
            row.innerHTML='<strong>'+esc(r.nome||file?.name||"Arquivo")+'</strong><span>'+esc(r.erro)+'</span>';
          }
          lista.append(row);continue;
        }
        const os=r.os,ja=!!os?.ja;
        let dados,descricao;
        if(r.tipo==="retorno"){
          dados={sigla:r.sigla,pedido:r.pedido,chave:r.chave,numero:r.numero,data:r.data};
          descricao='<span class="tag teal">RETORNO</span> '+esc(dados.sigla)+' · pedido '+esc(dados.pedido);
        }else{
          dados={sigla:r.sigla,chave:r.chave,numero:r.numero,data:r.data,pessoa:r.pessoa,itensRemessa:r.itensRemessa};
          descricao='<span class="tag blue">REMESSA</span> '+esc(dados.sigla);
        }
        preparados.push({file,dados,os,ja,row,tipo:r.tipo});
        row.className="remessa-row "+(ja?"ja":"ok");
        row.innerHTML='<strong>'+descricao+'</strong><span>OS RX-'+String(os.id).padStart(6,"0")+' · NF '+esc(dados.numero)+(ja?' · já registrada':' · pronta para anexar')+(r.aviso?' · '+esc(r.aviso):'')+'</span>';
        lista.append(row);
      }
      function atualizarResumoManual(){
        const pendentes=preparados.filter(x=>x.os&&!x.ja).length,existentes=preparados.filter(x=>x.ja).length;
        const erros=files.length-preparados.length+preparados.filter(x=>!x.os).length;
        summary.textContent=pendentes+" pronta(s) para importar · "+existentes+" já existente(s) · "+erros+" com pendência";
        run.disabled=!pendentes;
      }
      atualizarResumoManual();
    }catch(e){
      lista.innerHTML='<div class="remessa-row erro"><strong>Falha na análise</strong><span>'+esc(e.message)+'</span></div>';
      summary.textContent="Não foi possível analisar os PDFs.";
    }
  };
  run.onclick=async()=>{
    const fila=preparados.filter(x=>x.os&&!x.ja);
    if(!fila.length)return;
    if(new Set(fila.map(x=>String(x.os.id))).size!==fila.length){alert("Há mais de um PDF selecionado para a mesma OS. Revise os vínculos.");return;}
    if(fila.some(x=>x.manual)&&!confirm("Confirma os vínculos manuais de NF e OS selecionados? Confira o pedido de cada documento antes de continuar."))return;
    run.disabled=true;let ok=0,erro=0;
    for(let i=0;i<fila.length;i++){
      const item=fila[i];run.textContent="Importando "+(i+1)+"/"+fila.length+"…";item.row.className="remessa-row analisando";
      try{
        if(item.tipo==="retorno")await postarRetornoPdf(item.os,item.file,item.dados);
        else await postarRemessaPdf(item.os,item.file,item.dados);
        item.row.className="remessa-row importada";
        item.row.querySelector("span").textContent="OS RX-"+String(item.os.id).padStart(6,"0")+" · "+(item.tipo==="retorno"?"retorno":"remessa")+" anexada";
        ok++;
      }catch(e){
        item.row.className="remessa-row erro";item.row.querySelector("span").textContent=e.message;erro++;
      }
    }
    summary.textContent=ok+" nota(s) anexada(s) · "+erro+" falha(s) · "+preparados.filter(x=>x.ja).length+" já existente(s)";
    run.textContent="Concluído";await load();
  };
}
function instalarImportadorRemessas(){
  if(document.getElementById("importar-remessas-arcos"))return;
  const acoes=document.querySelector(".header-actions");if(!acoes)return;
  const b=document.createElement("button");b.type="button";b.id="importar-remessas-arcos";b.className="remessas-batch";b.textContent="Importar notas fiscais";b.onclick=abrirImportadorRemessas;
  const lote=document.getElementById("abrir-lote-arcos");
  acoes.insertBefore(b,lote||acoes.firstChild);
}
instalarImportadorRemessas();


async function analisarRetornosNoServidor(files){
  return analisarPdfsArcosNoServidor(files,"retornos");
}
async function postarRetornoPdf(os,file,dados){
  const form=new FormData();
  for(const [k,v] of Object.entries({tipo:"Retorno",externa:"1",confirmada:"1",chave:crypto.randomUUID(),chaveRetorno:dados.chave,numero:dados.numero,data:dados.data}))form.append(k,v);
  form.append("pdf",file,file.name);
  const r=await fetch("../api/oficina/ordens/"+os.id+"/anexar-nota",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Portal":"1"},body:form});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.erro||("Falha ao anexar o retorno ("+r.status+")."));return out;
}
function garantirModalRetornos(){
  let d=document.getElementById("retornos-arcos-modal");if(d)return d;
  d=document.createElement("dialog");d.id="retornos-arcos-modal";d.className="remessas-arcos-modal";
  d.innerHTML='<div class="remessas-head"><div><h2>Importar notas de retorno / devolução</h2><p>Use arquivos no padrão SIGLA PEDIDO.pdf, por exemplo MUA 6446287.pdf. O sistema cruza a sigla e o pedido com a OS correspondente.</p></div><button type="button" class="remessas-close" aria-label="Fechar">×</button></div><label class="remessas-drop"><strong>Selecionar PDFs de retorno</strong><span>Selecione uma ou várias notas de devolução em PDF.</span><input id="retornos-files" type="file" accept="application/pdf,.pdf" multiple></label><div id="retornos-summary" class="remessas-summary"></div><div id="retornos-list" class="remessas-list"></div><div class="remessas-actions"><button type="button" id="retornos-cancel">Cancelar</button><button type="button" id="retornos-run" disabled>Importar retornos</button></div>';
  document.body.append(d);d.querySelector(".remessas-close").onclick=()=>d.close();d.querySelector("#retornos-cancel").onclick=()=>d.close();return d;
}
async function abrirImportadorRetornos(){
  const d=garantirModalRetornos(),input=d.querySelector("#retornos-files"),lista=d.querySelector("#retornos-list"),summary=d.querySelector("#retornos-summary"),run=d.querySelector("#retornos-run");
  input.value="";lista.replaceChildren();summary.textContent="";run.disabled=true;run.textContent="Importar retornos";d.showModal();let preparados=[];
  input.onchange=async()=>{
    preparados=[];lista.replaceChildren();run.disabled=true;const files=[...(input.files||[])];if(!files.length){summary.textContent="Nenhum PDF selecionado.";return;}
    summary.textContent="Analisando "+files.length+" retorno(s)…";
    try{
      const resultados=await analisarRetornosNoServidor(files);
      for(const r of resultados){
        const file=files[r.indice],row=document.createElement("div");
        if(r.erro){row.className="remessa-row erro";row.innerHTML='<strong>'+esc(r.nome||file?.name||"Arquivo")+'</strong><span>'+esc(r.erro)+'</span>';lista.append(row);continue;}
        const dados={sigla:r.sigla,pedido:r.pedido,chave:r.chave,numero:r.numero,data:r.data},os=r.os,ja=!!os?.ja;
        preparados.push({file,dados,os,ja,row});row.className="remessa-row "+(ja?"ja":"ok");
        row.innerHTML='<strong>'+esc(dados.sigla)+' · pedido '+esc(dados.pedido)+'</strong><span>OS RX-'+String(os.id).padStart(6,"0")+' · NF '+esc(dados.numero)+(ja?' · retorno já registrado':' · pronta para anexar')+'</span>';lista.append(row);
      }
      const pendentes=preparados.filter(x=>!x.ja).length,existentes=preparados.filter(x=>x.ja).length,erros=files.length-preparados.length;
      summary.textContent=pendentes+" pronta(s) para importar · "+existentes+" já existente(s) · "+erros+" com pendência";run.disabled=!pendentes;
    }catch(e){lista.innerHTML='<div class="remessa-row erro"><strong>Falha na análise</strong><span>'+esc(e.message)+'</span></div>';summary.textContent="Não foi possível analisar os PDFs.";}
  };
  run.onclick=async()=>{
    const fila=preparados.filter(x=>!x.ja);if(!fila.length)return;run.disabled=true;let ok=0,erro=0;
    for(let i=0;i<fila.length;i++){const item=fila[i];run.textContent="Importando "+(i+1)+"/"+fila.length+"…";item.row.className="remessa-row analisando";
      try{await postarRetornoPdf(item.os,item.file,item.dados);item.row.className="remessa-row importada";item.row.querySelector("span").textContent="OS RX-"+String(item.os.id).padStart(6,"0")+" · retorno anexado";ok++;}
      catch(e){item.row.className="remessa-row erro";item.row.querySelector("span").textContent=e.message;erro++;}
    }
    summary.textContent=ok+" retorno(s) anexado(s) · "+erro+" falha(s) · "+preparados.filter(x=>x.ja).length+" já existente(s)";run.textContent="Concluído";await load();
  };
}
function instalarImportadorRetornos(){
  document.getElementById("importar-retornos-arcos")?.remove();
}
instalarImportadorRetornos();
