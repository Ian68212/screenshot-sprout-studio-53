
const paths={refresh:'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
 wallet:'<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H19a2 2 0 0 1 2 2v2H5.5A2.5 2.5 0 0 0 3 11.5v6A2.5 2.5 0 0 0 5.5 20H20a1 1 0 0 0 1-1V9"/><path d="M18 14h4"/><circle cx="18" cy="14" r=".7"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 3h6"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',printer:'<path d="M7 8V3h10v5M6 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1"/><path d="M7 14h10v7H7z"/>',
 trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',list:'<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 'check-circle':'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',check:'<path d="m5 12 4 4L19 6"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',alert:'<path d="M12 3 2 20h20L12 3z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".8"/>',coins:'<ellipse cx="12" cy="6" rx="6.5" ry="2.5"/><path d="M5.5 6v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5V6"/><path d="M5.5 11v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"/>',
 bookmark:'<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-3-6 3V4a1 1 0 0 1 1-1z"/>',send:'<path d="M21 3 3 10l7 2 2 7 9-16z"/><path d="M10 12 21 3"/>',barcode:'<path d="M4 5v14M7 5v14M10 5v14M15 5v14M18 5v14M20 5v14"/>',mail:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>', 'mail-open':'<path d="M2 8l10 6 10-6"/><path d="M4 19h16a2 2 0 0 0 2-2V8l-10-5L2 8v9a2 2 0 0 0 2 2z"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.5" r=".8"/>'
};
function svg(n){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]||paths.file}</svg>`}
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=svg(e.dataset.icon));


/* Dados autenticados do ERP. Nenhum registro fictício ou armazenamento local. */
const $=id=>document.getElementById(id),API="/colaborador/api/oficina/contas-receber-dashboard";
const form=$("accountForm"),today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()),uid=()=>crypto.randomUUID();
const money=c=>Number.isSafeInteger(c)?(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—";
const decimal=c=>Number.isSafeInteger(c)?Math.floor(c/100)+","+String(c%100).padStart(2,"0"):"";
const brDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||"")?d.split("-").reverse().join("/"):"—";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim(),digits=s=>String(s??"").replace(/\D/g,"");
function cents(value){if(typeof value==="number"){const n=Math.round(value*100);return Number.isFinite(value)&&Number.isSafeInteger(n)&&n>=0&&n<=999999999999?n:null}let s=String(value??"").trim().replace(/^R\$\s*/,"").replace(/\s/g,"");if(s.includes(",")){if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(s))return null;s=s.replace(/\./g,"").replace(",",".")}else if(/^\d{1,3}(?:\.\d{3})+$/.test(s))s=s.replace(/\./g,"");if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;const [a,b=""]=s.split(".");const n=Number(a)*100+Number(b.padEnd(2,"0"));return Number.isSafeInteger(n)&&n<=999999999999?n:null}
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||"")&&new Date(s+"T12:00:00Z").toJSON()?.slice(0,10)===s;
let data=[],permissions={},fields=[],selected=new Set(),activeFilter="todos",quickFilter="",view="table",from="",to="",loading=false,stale=true,busy=false,editing=null,createKey=null,receiptRows=[],categoryRows=[],importRows=[],toastTimer,page=1,printingAll=false;
const pageSize=25;
function notify(msg,error=false){clearTimeout(toastTimer);$("toastText").textContent=msg;$("toast").classList.toggle("error",error);$("toast").hidden=false;toastTimer=setTimeout(()=>$("toast").hidden=true,error?8500:4500)}
function alertIn(id,msg){const el=$(id);el.textContent=msg||"";el.classList.toggle("hidden",!msg)}
function notice(msg,error=false){$("loadStatus").textContent=msg;$("loadStatus").classList.toggle("error",error)}
async function request(path="",body){let r;try{r=await fetch(API+path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})})}catch(e){if(body!==undefined){stale=true;render()}throw Error(body===undefined?"Não foi possível consultar o ERP.":"Conexão interrompida. Atualize a consulta e confira se a operação foi registrada antes de repetir.")}const d=await r.json().catch(()=>null);if(!r.ok||!d){if(body!==undefined&&(r.status>=500||r.status===409||!d)){stale=true;render()}throw Error(d?.erro||(r.status===401?"Sessão expirada. Entre novamente.":r.status===403?"Ação não autorizada.":"O ERP não retornou uma resposta válida (HTTP "+r.status+")."))}return d}
function options(id,values,first){const el=$(id),old=el.value;el.replaceChildren(new Option(first,""),...[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR")).map(v=>new Option(v,v)));if([...el.options].some(o=>o.value===old))el.value=old}
function updateOptions(){for(const [key,id,label] of [["categoria","fCategory","Todas categorias"],["tipoPagamento","fType","Todos"],["formaPagamento","fMethod","Todas"],["remessa","fRemessa","Todas"]])options(id,data.map(x=>x[key]),label);for(const key of ["categoria","tipoPagamento","formaPagamento","remessa"]){const el=$("list-"+key);el.replaceChildren(...[...new Set(data.map(x=>x[key]).filter(Boolean))].sort().map(x=>new Option(x)))}}
async function load(){if(loading)return;loading=true;stale=true;render();notice("Consultando contas a receber no ERP local…");try{let cursor=0,rows=[],first=true;while(true){const d=await request("?cursor="+cursor);if(!Array.isArray(d.registros)||!Array.isArray(d.campos))throw Error("Resposta inválida do ERP.");if(first){permissions=d.permissoes||{};fields=d.campos;first=false}rows.push(...d.registros);if(!d.proximo)break;if(Number(d.proximo)<=cursor||rows.length>50000)throw Error("Limite de consulta atingido. Não foi possível conferir toda a carteira.");cursor=Number(d.proximo)}data=[...new Map(rows.map(x=>[String(x.id),x])).values()];stale=false;selected.clear();page=1;updateOptions();const bad=data.filter(x=>x.revisar).length;notice("Base operacional do ERP · "+data.length+" título(s) consultado(s)."+(bad?" "+bad+" título(s) exigem conferência e foram excluídos dos saldos calculados.":""),!!bad)}catch(e){notice(e.message+(data.length?" · Exibindo a última consulta desta sessão, sem permissão para alterações.":""),true)}finally{loading=false;render()}}
// Consult by the actual OS association, never by an incidental number in the title.
function numeroOs(value,allowBare=false){
 const q=norm(value),m=q.match(/^(?:os\s*[-–]?\s*(?:rx\s*[-–]?\s*)?|rx\s*[-–]?\s*)(\d+)$/)||(allowBare?q.match(/^(\d+)$/):null);
 return m?m[1].replace(/^0+(?=\d)/,""):"";
}
function contaOs(x){
 if(x.origem!=="os")return "";
 const id=String(x.osVinculada??"");
 return /^[1-9]\d*$/.test(id)?id:numeroOs(x.origemLabel);
}
function origemConta(x){const id=contaOs(x);return id?"OS RX-"+id.padStart(6,"0"):x.origemLabel+(x.comprovanteProposta&&x.aberta?" · Comprovante recebido":"");}
function naturezaComercial(x){
 const cat=norm(x.categoria),hist=norm(x.historico),orig=norm(x.origemLabel);
 if(x.origem==="os")return "servico";
 if(x.origem==="industrial")return "produto";
 if(/servic|mao de obra|manutenc|reparo|recuperacao tecnica/.test(cat+" "+hist))return "servico";
 if(/produto|material|mercadoria|peca|equipamento|venda/.test(cat+" "+hist+" "+orig))return "produto";
 return "";
}
function matchesSearch(x,value,onlyOs=false){
 if(onlyOs&&x.origem!=="os")return false;
 const q=norm(value);
 if(!q)return true;
 const os=numeroOs(q,onlyOs);
 if(os)return contaOs(x)===os;
 return norm([x.cliente,x.fantasia,x.documento,x.numero,x.historico,x.tipoPagamento,x.formaPagamento,x.categoria,x.vendedor,x.email,x.origemLabel,origemConta(x)].join(" ")).includes(q)||
  (/^[\d./ -]+$/.test(q)&&digits(q)&&digits(x.documento).includes(digits(q)))||
  (Boolean(numeroOs(q,true))&&contaOs(x)===numeroOs(q,true));
}
function matches(x){if(!matchesSearch(x,$("search").value,quickFilter==="os"))return false;if(quickFilter==="propostas"&&x.origem!=="proposta")return false;if(activeFilter==="aberta"&&!x.aberta)return false;if(activeFilter==="atrasada"&&!x.atrasada)return false;if(activeFilter==="recebida"&&x.situacao!=="Recebida")return false;if($("fStatus").value&&x.situacao!==$("fStatus").value)return false;for(const [id,key] of [["fCategory","categoria"],["fType","tipoPagamento"],["fMethod","formaPagamento"],["fRemessa","remessa"]])if($(id).value&&x[key]!==$(id).value)return false;const min=cents($("fMin").value);if(min!==null&&(!Number.isSafeInteger(x.valor)||x.valor<min))return false;if($("fSeller").value&&!norm(x.vendedor).includes(norm($("fSeller").value)))return false;if(from&&(!x.vencimento||x.vencimento<from))return false;if(to&&(!x.vencimento||x.vencimento>to))return false;if(quickFilter==="pix"&&!norm(x.tipoPagamento).includes("pix"))return false;if(quickFilter==="boleto"&&!norm(x.tipoPagamento).includes("boleto"))return false;if(quickFilter==="servicos"&&naturezaComercial(x)!=="servico")return false;if(quickFilter==="produtos"&&naturezaComercial(x)!=="produto")return false;if(quickFilter==="alimentacao"&&!norm(x.categoria).includes("aliment"))return false;return true}
function currentRows(){const list=data.filter(matches),sort=$("sort").value;return list.sort((a,b)=>sort==="due"?String(a.vencimento||"9999").localeCompare(String(b.vencimento||"9999")):sort==="value-desc"?(b.valor??-1)-(a.valor??-1):sort==="value-asc"?(a.valor??Infinity)-(b.valor??Infinity):sort==="status"?a.situacao.localeCompare(b.situacao,"pt-BR"):a.cliente.localeCompare(b.cliente,"pt-BR"))}
function payment(x){const method=String(x.tipoPagamento||"").trim(),account=String(x.formaPagamento||"").trim(),same=method&&account&&norm(method)===norm(account);return '<span class="payment"><i>'+svg(norm(method).includes("boleto")?"barcode":"wallet")+'</i><span class="payment-text"><span class="payment-method">'+esc(method||account||"Não informada")+'</span>'+(method&&account&&!same?'<span class="payment-account">'+esc(account)+'</span>':"")+'</span></span>'}
function badge(x){const cl=x.revisar?"review":x.situacao==="Recebida"?"recebida":x.situacao==="Parcial"?"partial":x.situacao==="Cancelada"?"canceled":x.situacao==="Em aberto"?"aberta":"";return '<span class="status-badge '+cl+'">'+esc(x.situacao)+'</span>'}
function check(x){return '<label class="table-check"><input type="checkbox" data-select="'+esc(x.id)+'" aria-label="Selecionar conta '+esc(x.cliente)+'" '+(selected.has(x.id)?"checked":"")+'><span>'+svg("check")+'</span></label>'}
function propostaBadge(x){
 if(x.origem!=="proposta")return "";
 const ok=x.propostaRecebida;
 return '<div class="subtext">Recebimento da proposta:</div><span class="proposal-reception'+(ok?' confirmed':'')+'">'+(ok?'Recebida pelo financeiro':'Aguardando confirmação')+'</span>';
}
function propostaReceberBtn(x){
 if(!x.podeConfirmarProposta)return "";
 return '<button type="button" class="proposal-receive-btn" data-confirm-proposta="'+esc(x.id)+'" title="Confirmar recebimento da proposta, sem registrar pagamento" aria-label="Confirmar proposta recebida pelo financeiro" '+(stale||loading||busy?'disabled':'')+'>Recebido</button>';
}
function podeEmitirNfse(x){
 const os=Number(x?.osVinculada);
 return x?.origem==="os"&&Number.isSafeInteger(os)&&os>0&&permissions.solicitarNfse&&!x.revisar&&x.situacao!=="Cancelada"&&!x.nfseEmitida;
}
function fiscalBadge(x){
 const state=x.situacaoFiscal||(x.nfseEmitida?"emitida":x.nfseEstado==="Cancelado"?"cancelada":x.origem==="os"?"nao_emitida":"sem_vinculo");
 const labels={emitida:"Nota fiscal emitida",cancelada:"Nota fiscal cancelada",nao_emitida:"Nota fiscal não emitida",sem_vinculo:"Nota fiscal sem vínculo"};
 const key=Object.hasOwn(labels,state)?state:"sem_vinculo";
 return '<span class="fiscal-state-badge fiscal-'+key+'" title="'+esc(x.nfseEstado||labels[key])+'">'+labels[key]+'</span>';
}
function emitirNfseBtn(x){
 if(x?.nfseEmitida){
  const detalhe=x.nfseNumero?" · NFS-e "+x.nfseNumero:"";
  return '<span class="nfse-issued-badge" title="NFS-e autorizada'+esc(detalhe)+'" aria-label="Nota fiscal emitida'+esc(detalhe)+'">Nota fiscal emitida</span>';
 }
 if(!podeEmitirNfse(x))return "";
 return '<button type="button" class="nfse-row-btn" data-nfse="'+esc(x.id)+'" title="Emitir nota de serviço desta OS" aria-label="Emitir nota de serviço da '+esc(origemConta(x))+'" '+(stale||loading||busy?'disabled':'')+'>Emitir nota de serviço</button>';
}
function row(x){return '<tr data-id="'+esc(x.id)+'" class="'+(selected.has(x.id)?"selected":"")+'"><td>'+check(x)+'</td><td><div class="client-name">'+esc(x.cliente)+'</div><div class="subtext">'+esc([x.documento,origemConta(x)].filter(Boolean).join(" · "))+'</div></td><td>'+esc(x.historico||x.numero||"—")+'<div class="subtext">'+esc(x.numero||"")+'</div></td><td>'+payment(x)+'</td><td>'+brDate(x.vencimento)+'</td><td class="amount" title="Valor original: '+esc(money(x.valor))+'">'+money(x.saldo)+(x.recebido>0?'<div class="subtext">Recebido: '+money(x.recebido)+'</div>':"")+'</td><td>'+badge(x)+fiscalBadge(x)+propostaBadge(x)+'</td><td><div class="proposal-action-wrap">'+propostaReceberBtn(x)+emitirNfseBtn(x)+'<button class="menu-btn" data-edit="'+esc(x.id)+'" aria-label="Abrir conta">⋮</button></div></td></tr>'}
function card(x){return '<article data-id="'+esc(x.id)+'" class="'+(selected.has(x.id)?"card-selected":"")+'" style="border:1px solid #d9e5ef;border-radius:1rem;background:#fff;padding:1rem;display:grid;gap:.7rem;box-shadow:0 .7rem 1.2rem rgba(41,84,116,.05)"><div class="card-head">'+check(x)+'<div><div class="client-name">'+esc(x.cliente)+'</div><div class="subtext">'+esc(x.historico||x.numero||"—")+'</div></div>'+badge(x)+'</div>'+fiscalBadge(x)+propostaBadge(x)+payment(x)+'<div><strong>Vencimento</strong> '+brDate(x.vencimento)+'<div class="subtext">'+esc(origemConta(x)||"")+'</div></div><div><strong>Saldo: '+money(x.saldo)+'</strong><div class="subtext">Original: '+money(x.valor)+' · Recebido: '+money(x.recebido)+'</div></div><div class="subtext">'+esc(x.categoria||"Sem categoria")+'</div>'+emitirNfseBtn(x)+propostaReceberBtn(x)+'<button class="btn-soft" data-edit="'+esc(x.id)+'">Abrir ficha</button></article>'}
const sum=(rows,key)=>rows.filter(x=>!x.revisar&&Number.isSafeInteger(x[key])).reduce((a,x)=>a+x[key],0);
const picked=()=>currentRows().filter(x=>selected.has(x.id));
function controls(){const writable=!stale&&!loading&&!busy,sel=picked();$("newBtn").disabled=!(writable&&permissions.criar);$("importBtn").disabled=!(writable&&permissions.criar);$("refreshBtn").disabled=busy||loading;document.querySelector('[data-batch="baixar"]').disabled=!(writable&&sel.length&&sel.length<=100&&sel.every(x=>x.podeBaixar));document.querySelector('[data-batch="categorias"]').disabled=!(writable&&sel.length&&sel.length<=100&&sel.every(x=>x.podeEditar)&&fields.includes("categoria"));document.querySelector('[data-batch="recibos"]').disabled=!(sel.length&&sel.every(x=>!x.revisar&&x.recebido>0));$("nfseBatchBtn").disabled=!(writable&&sel.length&&sel.length<=100&&sel.every(podeEmitirNfse));$("manageCategories").disabled=loading||!fields.includes("categoria");$("manageReceipts").disabled=loading;$("c6SettingsBtn").disabled=!(writable&&permissions.c6);$("c6ManageBtn").disabled=!(writable&&(permissions.c6Gestao||permissions.c6));$("c6PrepareBtn").disabled=!(writable&&(permissions.c6Gestao||permissions.c6)&&sel.length===1);$("c6EmailBtn").disabled=!(writable&&(permissions.c6Gestao||permissions.c6)&&sel.length===1)}
function render(){const rows=currentRows(),ready=(!loading&&!stale)||data.length>0,pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(Math.max(1,page),pages);const visible=printingAll?rows:rows.slice((page-1)*pageSize,page*pageSize);$("rows").innerHTML=visible.length?visible.map(row).join(""):'<tr><td colspan="8"><div class="empty">'+(loading?"Carregando contas…":stale?"Consulta indisponível. Utilize Atualizar.":quickFilter==="propostas"?"Nenhuma proposta comercial encaminhada encontrada.":"Nenhuma conta encontrada.")+'</div></td></tr>';$("cardsWrap").innerHTML=visible.length?visible.map(card).join(""):'<div class="empty">'+(loading?"Carregando…":"Nenhuma conta encontrada.")+'</div>';$("count").textContent=ready?rows.length+(quickFilter==="propostas"?" proposta(s) · "+rows.filter(x=>!x.propostaRecebida).length+" aguardando confirmação":" conta(s) encontrada(s)")+(picked().length?" · "+picked().length+" selecionada(s)":""):loading?"Carregando contas…":"Consulta indisponível";$("infoCount").textContent=ready?rows.length:"—";$("infoTotal").textContent=ready?money(sum(rows,"saldo")):"—";$("infoPaid").textContent=ready?money(sum(rows,"recebido")):"—";$("kOpen").textContent=ready?data.filter(x=>x.aberta).length:"—";$("kLate").textContent=ready?data.filter(x=>x.atrasada).length:"—";$("kPaid").textContent=ready?data.filter(x=>x.situacao==="Recebida").length:"—";$("kTotal").textContent=ready?money(sum(data,"saldo")):"—";$("selectAll").checked=visible.length>0&&visible.every(x=>selected.has(x.id));$("selectAll").indeterminate=visible.some(x=>selected.has(x.id))&&!$("selectAll").checked;$("pageLabel").textContent="Página "+page+" de "+pages;$("prevPage").disabled=page<=1;$("nextPage").disabled=page>=pages;document.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("active",b.dataset.filter===activeFilter));document.querySelectorAll("[data-quick]").forEach(b=>{const on=b.dataset.quick===quickFilter;b.classList.toggle("active",on);b.setAttribute("aria-pressed",String(on))});$("search").placeholder=quickFilter==="os"?"Digite o número da OS (ex.: RX-000064), cliente ou histórico":quickFilter==="propostas"?"Pesquise pelo número da proposta, cliente ou descrição":quickFilter==="servicos"?"Pesquise serviços vendidos por OS, cliente ou histórico":quickFilter==="produtos"?"Pesquise produtos vendidos, cliente ou histórico":"Pesquise por OS, cliente, CPF/CNPJ, histórico ou forma de pagamento";controls()}
function resetSelection(){selected.clear();page=1;render()}
function clearFilters(){activeFilter="todos";quickFilter="";for(const id of ["search","fStatus","fCategory","fType","fMethod","fRemessa","fMin","fSeller"])$(id).value="";from=to="";updatePeriod();resetSelection()}
function updatePeriod(){$("period").textContent=from||to?(from?brDate(from):"Início")+" até "+(to?brDate(to):"fim"):"Todos os vencimentos"}
function setView(v){view=v;$("tableWrap").classList.toggle("hidden",v!=="table");$("cardsWrap").classList.toggle("hidden",v!=="cards");$("tableViewBtn").classList.toggle("active",v==="table");$("cardsViewBtn").classList.toggle("active",v==="cards")}
let contextoIntegrado=null;
async function solicitarNfseLote(rows){
 if(stale||loading||busy)return notify("Atualize a consulta antes de preparar o lote de NFS-e.",true);
 if(!rows.length||rows.length>100||rows.some(x=>!podeEmitirNfse(x)))return notify("Selecione de 1 a 100 títulos de OS aptos para NFS-e.",true);
 if(!confirm("Preparar "+rows.length+" NFS-e no Emissor de Notas? Nenhuma nota será transmitida nesta etapa."))return;
 busy=true;render();
 try{
  const r=await request("/solicitar-nfse-lote",{itens:rows.map(x=>({id:x.id,versao:x.versao}))});
  const falhas=(r.resultados||[]).filter(x=>!x.ok);
  if(!r.preparadas){
    notify(falhas.slice(0,3).map(x=>"Título #"+x.id+": "+x.erro).join(" | ")||"Nenhuma NFS-e pôde ser preparada.",true);
    return;
  }
  const detalhe=falhas.length?" · "+falhas.length+" com pendência": "";
  notify(r.preparadas+" NFS-e preparada(s) para o emissor"+detalhe+".");
  const url="/colaborador/emissao-notas.html?nfseLote="+encodeURIComponent(r.lote);
  location.assign(url);
 }catch(e){notify(e.message,true)}
 finally{busy=false;render()}
}
async function solicitarNfseTitulo(x,errorId="formAlert"){
 if(!podeEmitirNfse(x))throw Error("Este título não está disponível para emissão de nota de serviço.");
 if(stale||loading)throw Error("Atualize a consulta antes de emitir a nota de serviço.");
 const r=await request("/solicitar-nfse",{id:x.id,versao:x.versao});
 if(!r.os||!r.doc)throw Error("Solicitação fiscal sem identificação.");
 let aberto=false;
 try{aberto=!!window.top.rpOpenFiscal?.(r.os,r.doc)}catch{}
 if(!aberto)location.assign("/colaborador/emissao-notas.html?os="+encodeURIComponent(r.os)+"&documento="+encodeURIComponent(r.doc));
 return r;
}
async function receberProposta(id){
 if(stale||loading||busy)return notify("Atualize a consulta antes de confirmar a proposta.",true);
 const x=data.find(r=>String(r.id)===String(id));
 if(!x?.podeConfirmarProposta)return notify("A confirmação não está disponível para este título.",true);
 if(!confirm("Confirmar que o financeiro recebeu a proposta "+(x.numero||x.origemLabel)+"? Esta ação NÃO registra pagamento e não altera o saldo."))return;
 busy=true;render();
 try{
  await request("/proposta/"+encodeURIComponent(x.id)+"/recebido",{});
  if($("accountDialog").open&&String(editing?.id)===String(x.id))$("accountDialog").close();
  await load();notify("Proposta recebida pelo financeiro. O pagamento continua separado.");
 }catch(e){notify(e.message,true);if($("accountDialog").open)alertIn("formAlert",e.message)}finally{busy=false;render()}
}
async function renderPropostaFinanceira(x){
 let panel=$("propostaFinanceira");if(!panel){panel=document.createElement("section");panel.id="propostaFinanceira";panel.style.cssText="border:1px solid #cbdce9;border-radius:12px;padding:16px;margin:0 0 16px;display:grid;gap:10px";$("formOrigin").after(panel)}
 panel.replaceChildren();panel.hidden=x?.origem!=="proposta";panel.style.display=panel.hidden?"none":"grid";if(panel.hidden)return;
 const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
 const btn=(label,fn)=>{const b=make("button",label);b.type="button";b.className="btn-soft";b.onclick=fn;return b};
 const path="/proposta/"+encodeURIComponent(x.id);
 const msg=make("p","Consultando protocolo da proposta…");msg.className="note";panel.append(msg);
 const still=()=>editing?.id===x.id;
 const update=async fn=>{try{await fn();if(still())await renderPropostaFinanceira(x)}catch(e){msg.textContent=e.message;msg.className="warning"}};
 const clip=async v=>{try{await navigator.clipboard.writeText(v);msg.textContent="Copiado."}catch{prompt("Copie as informações:",v)}};
 try{
  const d=await request(path);if(!still())return;panel.replaceChildren(make("h3","Protocolo da proposta "+d.numero),msg);
  msg.textContent=d.comprovante?(x.aberta?"Comprovante anexado. Confira o crédito antes de registrar recebimento.":"Comprovante anexado · "+d.situacao):"Nenhum comprovante enviado pelo cliente.";
  const recebimento=make("section");recebimento.className="proposal-receive-notice";
  recebimento.append(make("strong",d.recebidoFinanceiro?"Recebida pelo financeiro":"Aguardando confirmação de recebimento da proposta"));
  if(d.recebidoFinanceiroEm){const dt=new Date(d.recebidoFinanceiroEm);if(!Number.isNaN(dt.getTime()))recebimento.append(make("span","Confirmada em "+dt.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"})))}
  if(!d.recebidoFinanceiro&&x.podeConfirmarProposta){const confirmBtn=btn("Recebido — confirmar proposta",()=>receberProposta(x.id));confirmBtn.disabled=stale||loading||busy;recebimento.append(confirmBtn)}
  recebimento.append(make("span","Pagamento: "+d.situacao+" · Saldo: "+money(d.saldo)));
  panel.append(recebimento);
  const link=new URL(d.link,location.origin).href,actions=make("div");actions.style.cssText="display:flex;flex-wrap:wrap;gap:8px";
  const a=make("a","Abrir protocolo");a.href=link;a.className="btn-soft";a.target="_blank";a.rel="noopener noreferrer";
  actions.append(btn("Copiar link",()=>clip(link)),a);
  if(d.comprovante){const receipt=make("a","Baixar comprovante");receipt.href=API+path+"/comprovante";receipt.className="btn-soft";receipt.target="_blank";receipt.rel="noopener noreferrer";actions.append(receipt)}
  panel.append(actions);
  const desc=make("textarea");desc.className="field";desc.value=d.descricao;desc.readOnly=true;desc.rows=4;
  panel.append(make("strong","Descrição dos serviços para NFS-e"),desc,btn("Copiar descrição fiscal",()=>clip(d.descricao)));
  if(permissions.solicitarNfse){const fiscal=make("a","Abrir Emissão de Notas");fiscal.href="/colaborador/emissao-notas.html";fiscal.target="_blank";fiscal.rel="noopener noreferrer";fiscal.className="btn-soft";panel.append(fiscal)}
  if(x.aberta&&(permissions.c6Gestao||permissions.c6)){
   const pix=make("textarea");pix.className="field";pix.rows=3;pix.maxLength=1000;pix.value=d.pix||"";pix.placeholder="Informe somente os dados Pix oficiais e conferidos da Rodrinoxpro.";
   const boleto=make("input");boleto.type="file";boleto.accept="application/pdf";boleto.className="field";
   panel.append(make("strong","Informações Pix ao cliente"),pix,btn("Publicar / atualizar Pix",()=>update(async()=>{if(!confirm("Confirma que os dados Pix pertencem à Rodrinoxpro e estão corretos?"))return;await request(path+"/pix",{pix:pix.value})})),make("strong",d.boleto?"Boleto disponível · substituir PDF":"Anexar boleto bancário oficial"),boleto,btn("Disponibilizar boleto",()=>update(async()=>{const f=boleto.files[0];if(!f||f.size>8*1024*1024)throw Error("Selecione o PDF de até 8 MB.");if(!confirm("Confirme que o boleto foi emitido para este cliente, valor e vencimento."))return;const fd=new FormData();fd.append("arquivo",f);const r=await fetch(API+path+"/boleto",{method:"POST",credentials:"same-origin",headers:{"X-Portal":"1"},body:fd});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.erro||"Não foi possível anexar o boleto.");})));
  }
 }catch(e){if(still())msg.textContent=e.message}
}
function openAccount(id,copy=null){contextoIntegrado=null;const x=id?data.find(x=>String(x.id)===String(id)):null;editing=x||null;createKey=uid();const pre=x||copy||{};form.reset();alertIn("formAlert","");$("formTitle").textContent=x?"Ficha da conta a receber":copy?"Duplicar conta · novo título":"Nova conta a receber";const canWrite=!stale&&!loading&&!busy&&(x?x.podeEditar:permissions.criar);const podePrazo=!stale&&!loading&&!busy&&!!x?.podeAlterarVencimento&&!x?.podeEditarIntegrado;for(const el of form.elements){if(!el.name)continue;const key=el.name;if(key==="situacao"){el.value=x?.situacao||"Em aberto";el.disabled=true;continue}el.disabled=!fields.includes(key)||!(canWrite||podePrazo&&key==="vencimento");el.value=key==="valor"?decimal(pre.valor):pre[key]??"";el.required=(canWrite&&["cliente","vencimento","valor"].includes(key))||(podePrazo&&key==="vencimento")}if(!x&&!copy&&fields.includes("emissao"))form.elements.emissao.value=today();$("formOrigin").textContent=x?[origemConta(x),x.revisar?"Conferência necessária: "+x.revisar:"",x.origem==="os"?(x.podeEditarIntegrado?"Recebimento integrado à OS. Carregando campos disponíveis…":podePrazo?"Recebimento integrado à OS. O vencimento pode ser ajustado e será refletido na Gestão Arcos Dourados.":"Recebimento integrado à OS."):x.origem==="industrial"?"Baixa disponível no financeiro de produção.":!x.podeEditar?"Edição direta indisponível; os vínculos e baixas são preservados.":"","Valor recebido: "+money(x.recebido)+" · Saldo: "+money(x.saldo)].filter(Boolean).join(" · "):"Os campos indisponíveis não existem nas colunas do ERP de origem. O novo título será criado em aberto.";$("formFiscalStatus").innerHTML=x?fiscalBadge(x):"";const fiscalLink=$("openFiscalOs");const osId=Number(x?.osVinculada);const fiscalDisponivel=x?.origem==="os"&&Number.isSafeInteger(osId)&&osId>0;fiscalLink.hidden=!fiscalDisponivel;fiscalLink.style.display=fiscalDisponivel?"inline-flex":"none";if(fiscalDisponivel)fiscalLink.href="/colaborador/oficina/ordens.html?os="+encodeURIComponent(osId)+"&aba=financeiro";else fiscalLink.removeAttribute("href");const emitir=$("emitirNfseOs"),podeEmitir=fiscalDisponivel&&permissions.solicitarNfse&&!x.revisar&&x.situacao!=="Cancelada"&&!x.nfseEmitida;emitir.hidden=!podeEmitir;emitir.style.display=podeEmitir?"inline-flex":"none";emitir.disabled=stale||busy||loading;$("saveAccount").textContent=podePrazo?"Salvar vencimento":"Salvar conta";$("saveAccount").disabled=!(canWrite||podePrazo);$("markReceivedBtn").hidden=!x;$("markReceivedBtn").disabled=!(x?.podeBaixar&&!stale&&!busy);$("duplicateBtn").hidden=!x;$("duplicateBtn").disabled=!(permissions.criar&&!stale&&!busy&&!x?.revisar&&x?.origem!=="proposta");$("accountDialog").showModal();void renderPropostaFinanceira(x);if(x?.podeEditarIntegrado&&!stale&&!loading&&!busy)carregarEdicaoIntegrada(x)}
async function carregarEdicaoIntegrada(x){
 try{
  const ctx=await request("/edicao-integrada/"+encodeURIComponent(x.id));
  if(editing!==x||!$("accountDialog").open)return;
  if(ctx.versao!==x.versao)throw Error("O título mudou. Atualize a consulta antes de editar.");
  const baseline={};
  for(const el of form.elements){
   if(!el.name||el.name==="situacao")continue;
   if(Object.hasOwn(ctx.valores,el.name))el.value=ctx.valores[el.name]??"";
   el.disabled=!ctx.editaveis.includes(el.name);
   el.required=!el.disabled&&["cliente","vencimento","valor","tipoPagamento"].includes(el.name);
   if(!el.disabled)baseline[el.name]=el.name==="valor"?cents(el.value):el.value.trim();
  }
  contextoIntegrado={...ctx,baseline};
  $("saveAccount").textContent="Salvar alterações";
  $("saveAccount").disabled=!ctx.editaveis.length;
  $("formOrigin").textContent=origemConta(x)+" · Alterações sincronizadas com a OS. "+(ctx.clienteId?"Dados do cliente também atualizam o cadastro vinculado. ":"Cadastro do cliente sem vínculo confirmado ou sem permissão; identificação e contatos protegidos. ")+"CPF/CNPJ, documentos fiscais e baixas permanecem protegidos. Valor somente quando coincidir com o orçamento vigente. · Valor recebido: "+money(x.recebido)+" · Saldo: "+money(x.saldo);
 }catch(e){if(editing===x&&$("accountDialog").open)alertIn("formAlert",e.message)}
}
function formPayload(f){const out={};for(const el of f.elements){if(el.name&&(fields.includes(el.name)||contextoIntegrado?.editaveis.includes(el.name))&&!el.disabled&&el.name!=="situacao")out[el.name]=el.name==="valor"?cents(el.value):el.value.trim()}return out}
async function runWrite(callback,errorId){if(busy||stale||loading){alertIn(errorId,"Atualize a consulta antes de fazer alterações.");return}busy=true;controls();try{await callback()}catch(e){alertIn(errorId,e.message);notify(e.message,true)}finally{busy=false;render()}}
form.addEventListener("submit",e=>{e.preventDefault();const values=formPayload(form);if(editing?.podeEditarIntegrado){
 const x=editing,ctx=contextoIntegrado;
 if(!ctx||stale||busy||loading)return;
 const alteracoes=Object.fromEntries(Object.entries(values).filter(([k,v])=>ctx.editaveis.includes(k)&&v!==ctx.baseline[k]));
 if(!Object.keys(alteracoes).length){alertIn("formAlert","Nenhuma alteração foi feita.");return}
 if(("vencimento" in alteracoes&&!validDate(alteracoes.vencimento))||("valor" in alteracoes&&!alteracoes.valor)){alertIn("formAlert","Confira o vencimento e o valor.");return}
 if(!confirm("Salvar alterações da conta e sincronizar com a OS"+(["cliente","fantasia","email","telefone"].some(k=>k in alteracoes)?" e o cadastro principal do cliente":"")+"?"))return;
 $("saveAccount").disabled=true;
 runWrite(async()=>{await request("/editar-integrado",{id:x.id,versao:x.versao,osVersao:ctx.osVersao,clienteId:ctx.clienteId,clienteVersao:ctx.clienteVersao,alteracoes});$("accountDialog").close();await load();notify("Alterações salvas e sincronizadas.")},"formAlert").finally(()=>{$("saveAccount").disabled=stale||busy});
 return;
 }if(editing?.podeAlterarVencimento){const x=editing;if(!validDate(values.vencimento)){alertIn("formAlert","Informe um vencimento válido.");return}if(!confirm("Alterar o vencimento para "+brDate(values.vencimento)+"? A previsão será atualizada na Gestão Arcos Dourados."))return;$("saveAccount").disabled=true;runWrite(async()=>{await request("/vencimento",{id:x.id,versao:x.versao,vencimento:values.vencimento});$("accountDialog").close();await load();notify("Vencimento atualizado no financeiro.")},"formAlert").finally(()=>{$("saveAccount").disabled=stale||busy});return}if(!values.cliente||!validDate(values.vencimento)||!values.valor){alertIn("formAlert","Informe cliente, data e valor positivo.");return}const current=editing,key=createKey;$("saveAccount").disabled=true;runWrite(async()=>{await request(current?"/editar":"/criar",{...values,...(current?{id:current.id,versao:current.versao}:{operacao:key})});$("accountDialog").close();await load();notify(current?"Conta atualizada no ERP.":"Conta cadastrada no ERP.")},"formAlert").finally(()=>{$("saveAccount").disabled=stale||busy||!(current?current.podeEditar:permissions.criar)})});
async function openReceipt(rows){if(stale||loading||busy||!rows.length||rows.length>100||rows.some(x=>!x.podeBaixar)){notify("Selecione até 100 contas aptas para recebimento.",true);return}let accounts;try{const response=await fetch("/colaborador/api/contas-bancarias/opcoes",{credentials:"same-origin",cache:"no-store"});if(!response.ok)throw Error("Cadastro de contas indisponível.");accounts=await response.json();if(!accounts.length)throw Error("Cadastre uma conta ativa em Financeiro → Gestão de Contas Bancárias.");}catch(e){notify(e.message,true);return;}receiptRows=rows.slice();const f=$("receiptForm");f.elements.conta.replaceChildren(new Option("Selecione a conta cadastrada",""),...accounts.map(a=>new Option(a.label,a.label)));f.reset();f.elements.data.value=today();f.elements.data.max=today();f.elements.conta.value=[...new Set(rows.map(x=>x.formaPagamento))].length===1?rows[0].formaPagamento:"";f.elements.valor.value=decimal(sum(rows,"saldo"));f.elements.valor.readOnly=rows.length>1;alertIn("receiptError","");$("receiptSummary").textContent=rows.length+" título(s) · Saldo total: "+money(sum(rows,"saldo"))+(rows.length===1?" · "+rows[0].cliente:"");$("receiptDialog").showModal()}
$("receiptForm").addEventListener("submit",e=>{e.preventDefault();const f=e.currentTarget,amount=cents(f.elements.valor.value),total=sum(receiptRows,"saldo");if(!amount||amount>total||!validDate(f.elements.data.value)||f.elements.data.value>today()||!f.elements.conta.value.trim()){alertIn("receiptError","Confira data efetiva, conta financeira e valor.");return}if(receiptRows.length>1&&amount!==total){alertIn("receiptError","A baixa em lote exige o saldo integral.");return}const payload={data:f.elements.data.value,conta:f.elements.conta.value.trim(),operacao:uid(),itens:receiptRows.map(x=>({id:x.id,versao:x.versao,valor:receiptRows.length===1?amount:x.saldo}))};$("confirmReceipt").disabled=true;runWrite(async()=>{await request("/baixar",payload);$("receiptDialog").close();if($("accountDialog").open)$("accountDialog").close();await load();notify("Recebimento registrado e lançado no caixa.")},"receiptError").finally(()=>$("confirmReceipt").disabled=stale||busy)});
function openCategory(rows){if(stale||busy||!rows.length||rows.length>100||rows.some(x=>!x.podeEditar)){notify("Selecione até 100 contas abertas sem vínculo.",true);return}categoryRows=rows.slice();$("categoryForm").reset();$("categorySummary").textContent=rows.length+" conta(s) serão atualizadas.";alertIn("categoryError","");$("categoryDialog").showModal()}
$("categoryForm").addEventListener("submit",e=>{e.preventDefault();const category=e.currentTarget.elements.categoria.value.trim();if(!category)return;$("confirmCategory").disabled=true;runWrite(async()=>{await request("/categorias",{categoria:category,itens:categoryRows.map(x=>({id:x.id,versao:x.versao}))});$("categoryDialog").close();await load();notify("Categorias atualizadas no ERP.")},"categoryError").finally(()=>$("confirmCategory").disabled=stale||busy)});
function printReceipts(rows){if(!rows.length||rows.some(x=>x.revisar||!(x.recebido>0))){notify("Selecione títulos com recebimento registrado.",true);return}$("receiptPrint").innerHTML='<h1>Rodrinox Pro · Demonstrativo de recebimentos</h1><p>Valores registrados no ERP. Não substitui comprovante bancário ou documento fiscal.</p>'+rows.map(x=>'<article><h2>'+esc(x.cliente)+'</h2><p>Documento: '+esc(x.numero||x.historico||"—")+' · Registro #'+esc(x.id)+'</p><p>Valor do título: '+money(x.valor)+' · Total recebido: '+money(x.recebido)+' · Saldo: '+money(x.saldo)+'</p><p>Última liquidação: '+brDate(x.dataRecebimento)+' · Conta: '+esc(x.formaPagamento||"—")+'</p></article>').join("");document.body.classList.add("printing-receipts");$("receiptPrint").hidden=false;try{window.print()}finally{document.body.classList.remove("printing-receipts");$("receiptPrint").hidden=true}}
function parseCSV(text){const s=text.replace(/^\uFEFF/,""),line=s.split(/\r?\n/)[0],sep=line.split(";").length>=line.split(",").length?";":",";let table=[],row=[],field="",quoted=false;for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted&&s[i+1]==='"'){field+='"';i++}else quoted=!quoted}else if(!quoted&&c===sep){row.push(field);field=""}else if(!quoted&&(c==="\n"||c==="\r")){if(c==="\r"&&s[i+1]==="\n")i++;row.push(field);if(row.some(x=>x.trim()))table.push(row);row=[];field=""}else field+=c}if(quoted)throw Error("CSV com aspas não fechadas.");row.push(field);if(row.some(x=>x.trim()))table.push(row);const head=(table.shift()||[]).map(x=>norm(x).replace(/[^a-z0-9]/g,""));return table.map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??""])))}
function normalizeImport(o){if(!o||typeof o!=="object"||Array.isArray(o))throw Error("Registro inválido.");const h=Object.fromEntries(Object.entries(o).map(([k,v])=>[norm(k).replace(/[^a-z0-9]/g,""),v]));const values={};for(const k of fields){if(k==="valor")values[k]=cents(h.valor??h.valordocumento);else if(k==="cliente")values[k]=String(h.cliente??h.nome??h.razaosocial??"").trim();else if(k==="vencimento"||k==="emissao"){const s=String(h[k]??h["data"+k]??"").trim();values[k]=s.includes("/")?s.split("/").reverse().join("-"):s}else values[k]=String(h[norm(k)]??"").trim()}if(!values.cliente||!values.valor||!validDate(values.vencimento)||(values.emissao&&!validDate(values.emissao)))throw Error("Cliente, vencimento ou valor inválido.");if(h.situacao&&!["aberto","em aberto","aberta","atrasada"].includes(norm(h.situacao)))throw Error("A importação aceita somente títulos em aberto.");return values}
$("importFile").addEventListener("change",async e=>{importRows=[];$("applyImport").disabled=true;const file=e.target.files[0];alertIn("importPreview","");if(!file)return;try{if(file.size>2*1024*1024)throw Error("Limite de 2 MB por arquivo.");const text=await file.text(),raw=file.name.toLowerCase().endsWith(".json")?JSON.parse(text):parseCSV(text);if(!Array.isArray(raw)||!raw.length||raw.length>100)throw Error("Importe de 1 a 100 títulos por arquivo.");const seen=new Set(),existing=new Set(data.map(x=>[norm(x.cliente),x.vencimento,x.valor,norm(x.numero||"")].join("|")));let errors=[],rows=[];raw.forEach((o,i)=>{try{const x=normalizeImport(o),key=[norm(x.cliente),x.vencimento,x.valor,norm(x.numero||"")].join("|");if(seen.has(key)||existing.has(key))throw Error("Título repetido ou já cadastrado.");seen.add(key);rows.push({...x,operacao:uid()})}catch(err){errors.push("Linha "+(i+1)+": "+err.message)}});importRows=rows;alertIn("importPreview",rows.length+" válido(s) · "+errors.length+" rejeitado(s). "+errors.slice(0,5).join(" ")+(rows.length?" Valor total a incluir: "+money(sum(rows,"valor")):""));$("applyImport").disabled=!rows.length||stale||busy}catch(e){alertIn("importPreview",e.message)}});
$("applyImport").onclick=()=>{if(!importRows.length)return;const rows=importRows.slice();$("applyImport").disabled=true;$("importFile").disabled=true;runWrite(async()=>{await request("/importar",{itens:rows});importRows=[];$("importDialog").close();await load();notify(rows.length+" título(s) importado(s) no ERP.")},"importPreview").finally(()=>{$("importFile").disabled=false;$("applyImport").disabled=stale||busy||!importRows.length})};
$("templateBtn").onclick=()=>{const csv="\uFEFF"+fields.join(";")+"\n",u=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=u;a.download="modelo-contas-a-receber.csv";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{if(!busy)$(b.dataset.close).close()});document.querySelectorAll("dialog").forEach(d=>d.addEventListener("cancel",e=>{if(busy)e.preventDefault()}));
$("newBtn").onclick=()=>openAccount();$("importBtn").onclick=()=>{importRows=[];$("importFile").value="";$("applyImport").disabled=true;alertIn("importPreview","");$("importDialog").showModal()};$("refreshBtn").onclick=load;
$("emitirNfseOs").onclick=()=>{const x=editing;if(!x||!permissions.solicitarNfse)return;const b=$("emitirNfseOs");b.disabled=true;runWrite(async()=>{$("accountDialog").close();await solicitarNfseTitulo(x,"formAlert");},"formAlert").finally(()=>{b.disabled=stale||busy})};
$("markReceivedBtn").onclick=()=>{if(editing)openReceipt([editing])};$("duplicateBtn").onclick=()=>{if(!editing)return;const x={...editing,numero:"",emissao:today()};$("accountDialog").close();openAccount(null,x)};
$("searchForm").onsubmit=e=>{e.preventDefault();resetSelection()};$("search").addEventListener("input",resetSelection);$("sort").onchange=resetSelection;
$("applyFilters").onclick=resetSelection;for(const id of ["clearFilters","clearFilters2","resetBtn"])$(id).onclick=clearFilters;document.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{activeFilter=b.dataset.filter;$("fStatus").value="";resetSelection()});document.querySelectorAll("[data-quick]").forEach(b=>b.onclick=()=>{
 const next=quickFilter===b.dataset.quick?"":b.dataset.quick;
 // A fila de propostas sempre parte de uma consulta completa, sem filtros de pagamentos anteriores.
 if(next==="propostas"){clearFilters();quickFilter=next;resetSelection();void load();return}
 quickFilter=next;resetSelection();if(quickFilter==="os")$("search").focus()
});document.querySelectorAll("[data-kpi]").forEach(b=>b.onclick=()=>{activeFilter=({abertas:"aberta",atrasadas:"atrasada",recebidas:"recebida",valor:"aberta"})[b.dataset.kpi]||"todos";$("fStatus").value="";resetSelection()});
$("period").onclick=()=>{$("dateFrom").value=from;$("dateTo").value=to;$("dateDialog").showModal()};$("dateForm").onsubmit=e=>{e.preventDefault();const a=$("dateFrom").value,b=$("dateTo").value;if(a&&b&&a>b){notify("A data inicial deve ser anterior à final.",true);return}from=a;to=b;updatePeriod();$("dateDialog").close();resetSelection()};$("clearPeriod").onclick=()=>{from=to="";updatePeriod();$("dateDialog").close();resetSelection()};
$("prevPage").onclick=()=>{page--;render()};$("nextPage").onclick=()=>{page++;render()};$("selectAll").onchange=e=>{currentRows().slice((page-1)*pageSize,page*pageSize).forEach(x=>e.target.checked?selected.add(x.id):selected.delete(x.id));render()};document.addEventListener("change",e=>{if(e.target.matches("[data-select]")){e.target.checked?selected.add(e.target.dataset.select):selected.delete(e.target.dataset.select);render()}});for(const id of ["rows","cardsWrap"])$(id).addEventListener("click",e=>{if(e.target.closest(".table-check"))return;const confirmBtn=e.target.closest("[data-confirm-proposta]");if(confirmBtn){void receberProposta(confirmBtn.dataset.confirmProposta);return}const nfse=e.target.closest("[data-nfse]");if(nfse){const x=data.find(v=>String(v.id)===String(nfse.dataset.nfse));if(!x)return;nfse.disabled=true;runWrite(async()=>{await solicitarNfseTitulo(x,"formAlert");},"formAlert").finally(()=>{nfse.disabled=stale||busy});return}const node=e.target.closest("[data-edit],[data-id]");if(node)openAccount(node.dataset.edit||node.dataset.id)});
$("tableViewBtn").onclick=()=>setView("table");$("cardsViewBtn").onclick=()=>setView("cards");$("printBtn").onclick=()=>{const prev=view;setView("table");printingAll=true;render();try{window.print()}finally{printingAll=false;setView(prev);render()}};document.querySelector('[data-batch="baixar"]').onclick=()=>openReceipt(picked());document.querySelector('[data-batch="categorias"]').onclick=()=>openCategory(picked());document.querySelector('[data-batch="recibos"]').onclick=()=>printReceipts(picked());$("nfseBatchBtn").onclick=()=>solicitarNfseLote(picked());
$("manageReceipts").onclick=()=>{clearFilters();activeFilter="recebida";render()};$("manageCategories").onclick=()=>{$("toolsTitle").textContent="Categorias de recebimentos";const cats=[...new Set(data.map(x=>x.categoria).filter(Boolean))].sort();$("toolsContent").replaceChildren(...cats.map(c=>{const b=document.createElement("button");b.type="button";b.className="btn-soft";b.textContent=c+" · "+data.filter(x=>x.categoria===c).length;b.onclick=()=>{clearFilters();$("fCategory").value=c;render();$("toolsDialog").close()};return b}));if(!cats.length)$("toolsContent").textContent="Nenhuma categoria registrada."; $("toolsDialog").showModal()};
// C6: preparação local e sandbox isolado. Erros bancários não tornam a lista ERP inválida.
let c6Current=null,c6Config=null,c6Details=null,c6Busy=false,c6RequestId=null;
const c6Base=API+"/c6";
async function c6Request(path="",body){const r=await fetch(c6Base+path,{credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)})});let d=await r.json().catch(()=>null);if(!r.ok||!d)throw Error(d?.erro||"Não foi possível consultar a integração C6 (HTTP "+r.status+").");return d}
function c6Text(id,value){$(id).textContent=value||""}
function c6Error(message){alertIn("c6Error",message)}
function c6Controls(){const available=!!c6Config?.config?.ready;$("c6BankAccount").disabled=c6Busy||!c6Config;$("c6SaveAccount").disabled=c6Busy||!c6Config||!$("c6BankAccount").value;$("c6SaveDraft").disabled=c6Busy||!c6Current||!c6Details||!!c6Details.impedimento||c6Details.atual;$("c6TestAuth").disabled=c6Busy||!available;$("c6EmitTest").disabled=c6Busy||!available||!!c6Config?.testeAtivo;$("c6Reload").disabled=c6Busy;$("c6Tests").querySelectorAll("button").forEach(b=>b.disabled=c6Busy||!available)}
function c6Action(label,fn){const b=document.createElement("button");b.type="button";b.className="btn-soft";b.textContent=label;b.onclick=fn;return b}
function c6DrawTests(){const el=$("c6Tests");el.replaceChildren();const rows=c6Config?.testes||[];if(!rows.length){const p=document.createElement("p");p.className="note";p.textContent="Nenhum boleto de homologação registrado.";el.append(p);return}for(const t of rows){const card=document.createElement("article");card.className="c6-test";const title=document.createElement("strong");title.textContent=t.label+" · "+money(t.valor);const sub=document.createElement("p");sub.textContent="Referência "+t.referencia+" · Vencimento "+brDate(t.vencimento);const actions=document.createElement("div");actions.className="c6-actions";actions.append(c6Action("Consultar",()=>c6Run(async()=>{await c6Request("/sandbox/consultar",{referencia:t.referencia});c6Text("c6Message","Situação consultada no banco de testes.")})));
 if(t.status==="CREATED"){actions.append(c6Action("PDF de teste",()=>c6Run(async()=>{const r=await fetch(c6Base+"/sandbox/"+encodeURIComponent(t.referencia)+"/pdf",{credentials:"same-origin",cache:"no-store"});if(!r.ok){const d=await r.json().catch(()=>null);throw Error(d?.erro||"PDF indisponível.")}const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download="HOMOLOGACAO-NAO-PAGAR-C6-"+t.referencia+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);c6Text("c6Message","PDF de homologação baixado. Não pagar nem enviar ao cliente.")},false)),c6Action("Cancelar teste",()=>{if(confirm("Cancelar somente este boleto fictício do sandbox?"))c6Run(async()=>{await c6Request("/sandbox/cancelar",{referencia:t.referencia,confirmado:true});c6Text("c6Message","Cancelamento solicitado e consultado no C6 sandbox.")})}));}
 card.append(title,sub,actions);if(t.linha&&t.status==="CREATED"){const l=document.createElement("label");l.textContent="Linha digitável de teste (não pagar)";const i=document.createElement("input");i.className="c6-code";i.readOnly=true;i.value=t.linha;l.append(i);card.append(l)}if(t.pix&&t.status==="CREATED"){const l=document.createElement("label");l.textContent="Pix copia e cola de teste (não pagar)";const i=document.createElement("input");i.className="c6-code";i.readOnly=true;i.value=t.pix;l.append(i);card.append(l)}el.append(card)}}
async function c6Refresh(){c6Config=await c6Request();const account=$("c6BankAccount");account.replaceChildren(new Option("Selecione uma conta cadastrada",""),...c6Config.contas.map(a=>new Option(a.label,a.id)));account.value=c6Config.conta?.id||"";c6Text("c6AuthState",c6Config.config.ready?"Credenciais de teste configuradas. Teste a conexão para confirmar.":"Aguardando credenciamento do C6 e configuração segura no servidor.");c6Details=null;if(c6Current){c6Details=await c6Request("/titulo/"+encodeURIComponent(c6Current.id));let message=c6Details.impedimento|| (c6Details.atual?"Rascunho preparado · aguardando homologação.":c6Details.rascunho?.cancelado?"Rascunho descartado. Prepare novamente se necessário.":c6Details.rascunho?"Rascunho desatualizado. Atualize a preparação com os dados atuais.":"Ainda sem rascunho.");c6Text("c6DraftState",message)}c6DrawTests();c6Controls()}
async function c6Run(fn,refresh=true){if(c6Busy)return;c6Busy=true;c6Error("");c6Text("c6Message","");c6Controls();try{await fn();if(refresh)await c6Refresh()}catch(e){c6Error(e.message||"Operação indisponível.");if(refresh)try{await c6Refresh()}catch{c6Config=null;c6Details=null;c6Text("c6AuthState","Configuração indisponível. Atualize antes de continuar.")}}finally{c6Busy=false;c6Controls()}}
function c6Open(title=null){if(!permissions.c6||stale||loading||busy||c6Busy)return;c6Current=title;c6Config=null;c6Details=null;c6RequestId=null;c6Error("");c6Text("c6Message","");c6Text("c6AuthState","Consultando configuração…");$("c6Tests").replaceChildren();$("c6BankAccount").replaceChildren(new Option("Consultando contas…",""));$("c6TitleSection").classList.toggle("hidden",!title);if(title){c6Text("c6Customer",title.cliente);c6Text("c6Value",money(title.saldo));c6Text("c6Due",brDate(title.vencimento));c6Text("c6Origin",origemConta(title)||title.origemLabel);c6Text("c6DraftState","Consultando rascunho…")}$("c6Dialog").showModal();c6Run(c6Refresh,false)}
$("c6SettingsBtn").onclick=()=>c6Open();$("c6PrepareBtn").onclick=()=>{const titles=picked();if(titles.length===1){if(permissions.c6)c6Open(titles[0]);else c6ManageOpen(titles[0])}};$("c6BankAccount").onchange=c6Controls;
$("c6SaveAccount").onclick=()=>c6Run(async()=>{await c6Request("/conta",{conta:$("c6BankAccount").value});c6Text("c6Message","Conta C6 vinculada.")});
$("c6SaveDraft").onclick=()=>c6Run(async()=>{await c6Request("/preparar",{id:c6Current.id,versao:c6Current.versao});c6Text("c6Message","Rascunho gravado. Nenhum boleto real foi emitido.")});
$("c6TestAuth").onclick=()=>c6Run(async()=>{await c6Request("/testar",{});c6Text("c6Message","Autenticação mTLS e OAuth confirmada no sandbox.")},false);
$("c6EmitTest").onclick=()=>{if(!confirm("Emitir cobrança fictícia de R$ 1,23 no ambiente de homologação? Nenhum dado de cliente real será enviado."))return;const ref=c6RequestId||Array.from(crypto.getRandomValues(new Uint8Array(13)),v=>v.toString(16).padStart(2,"0")).join("").toUpperCase();c6RequestId=ref;c6Run(async()=>{await c6Request("/sandbox/emitir",{confirmado:true,referencia:ref});c6RequestId=null;c6Text("c6Message","Solicitação de homologação registrada. Consulte a situação abaixo.")})};
$("c6Reload").onclick=()=>c6Run(c6Refresh,false);$("c6Dialog").addEventListener("cancel",e=>{if(c6Busy)e.preventDefault()});$("c6Dialog").querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{if(!c6Busy)$("c6Dialog").close()});
if(innerWidth<=600)setView("cards");const c6InitialLoad=load();



// Gestão operacional C6: o histórico e os rascunhos são persistidos no servidor.
const c6StateLabels={preparado:"Preparado · sem boleto",vencido:"Vencido no ERP",recebido_erp:"Recebido no ERP",cancelado:"Rascunho descartado",cancelado_erp:"Título cancelado",desatualizado:"Dados alterados",conferir:"Conferir"};
const c6ReconciliationLabels={cancelado_local:"Descartado localmente",recebido_no_erp_sem_confirmacao_c6:"Recebido fora da integração C6",conferir_titulo:"Conferir título antes da conciliação",aguardando_registro_bancario:"Aguardando registro no banco"};
const c6EventLabels={preparar_titulo:"Cobrança preparada",descartar_rascunho:"Rascunho descartado",preparar_email:"E-mail preparado (não enviado)"};
let c6ManageBusy=false,c6ManageRows=[],c6ManageNext=null,c6ManageSelected=null,c6ManageAccount=null,c6ManageReady=false;
function c6Element(tag,value,cls){const e=document.createElement(tag);e.textContent=value??"";if(cls)e.className=cls;return e}
function c6ManageControls(){const hasAccess=permissions.c6Gestao||permissions.c6;$("c6ManageReload").disabled=c6ManageBusy;$("c6ManageMore").disabled=c6ManageBusy||!c6ManageNext;$("c6ManagePrepare").disabled=c6ManageBusy||!hasAccess||!c6ManageReady||!c6ManageAccount||!c6ManageSelected;$("c6ManageRows").querySelectorAll("button").forEach(b=>b.disabled=c6ManageBusy);$("c6ManageDetailBody").querySelectorAll("button").forEach(b=>b.disabled=c6ManageBusy)}
async function c6ManageRun(fn){if(c6ManageBusy)return;c6ManageBusy=true;alertIn("c6ManageError","");c6Text("c6ManageMessage","");c6ManageControls();try{await fn()}catch(e){alertIn("c6ManageError",e.message||"Operação indisponível.")}finally{c6ManageBusy=false;c6ManageControls()}}
function c6ManageDraw(){
 const rows=c6ManageRows,container=$("c6ManageRows"),search=norm($("c6ManageSearch").value),filter=$("c6ManageFilter").value;
 const kpis=$("c6ManageKpis");kpis.replaceChildren();
 for(const [label,n] of [["Preparadas (lista)",rows.filter(t=>t.estado==="preparado").length],["Vencidas no ERP",rows.filter(t=>t.estado==="vencido").length],["Recebidas no ERP",rows.filter(t=>t.estado==="recebido_erp").length],["Boletos reais",0]]){const box=c6Element("div","","c6-kpi");box.append(c6Element("span",label),c6Element("strong",String(n)));kpis.append(box)}
 const found=rows.filter(t=>(!filter||t.estado===filter)&&(!search||norm([t.cliente,t.titulo,t.origem,t.documento].join(" ")).includes(search)));container.replaceChildren();
 if(!found.length)container.append(c6Element("p","Nenhuma cobrança preparada corresponde à consulta.","note"));
 for(const t of found){
  const card=c6Element("article","","c6-test c6-operacional"),head=c6Element("div","","c6-section-head"),label=c6Element("strong",t.cliente+" · #"+t.titulo),status=c6Element("span",c6StateLabels[t.estado]||"Conferir","c6-status");status.dataset.state=t.estado;head.append(label,status);card.append(head,c6Element("p",t.origem+" · "+money(t.valor)+" · Vencimento "+brDate(t.vencimento)),c6Element("p","ERP: "+t.situacaoERP+" · C6: não emitido · "+(t.emailPreparado?"E-mail preparado":"E-mail pendente")));
  card.append(c6Element("p","Conciliação: "+(c6ReconciliationLabels[t.conciliacao]||"Aguardando registro bancário"),"note"));
  const actions=c6Element("div","","c6-actions");actions.append(c6Action("Histórico",()=>c6ManageRun(()=>c6ManageHistory(t))));
  if(t.estado==="preparado")actions.append(c6Action("Preparar e-mail",()=>c6ManageRun(()=>c6ManageEmail(t))));
  if(t.estado!=="cancelado")actions.append(c6Action("Descartar rascunho",()=>{if(confirm("Descartar somente este rascunho local? O título financeiro não será cancelado."))c6ManageRun(async()=>{await c6Request("/gestao/"+t.titulo+"/cancelar",{versao:t.versao,confirmado:true});await c6ManageRefresh();c6Text("c6ManageMessage","Rascunho descartado. Nenhum título financeiro foi alterado.")})}));
  card.append(actions);container.append(card);
 }
 c6Text("c6ManageCount",found.length+" de "+rows.length+" cobranças carregadas"+(c6ManageNext?" · Há mais registros.":""));$("c6ManageMore").classList.toggle("hidden",!c6ManageNext);c6ManageControls()
}
async function c6ManageRefresh(append=false){
 if(!append)c6ManageReady=false;
 const payload=await c6Request("/gestao?cursor="+(append?encodeURIComponent(c6ManageNext):"0"));
 c6ManageRows=append?[...c6ManageRows,...payload.registros]:payload.registros;c6ManageNext=payload.proximo;c6ManageAccount=payload.conta;c6ManageReady=true;
 c6Text("c6ManageBank",payload.conta?"Conta de recebimento: "+payload.conta.label:"Nenhuma conta C6 ativa vinculada. Solicite a configuração ao administrador.");c6ManageDraw()
}
function c6ManageDetail(title){c6Text("c6ManageDetailTitle",title);$("c6ManageDetail").classList.remove("hidden");const body=$("c6ManageDetailBody");body.replaceChildren();return body}
async function c6ManageHistory(t){
 const r=await c6Request("/gestao/"+t.titulo+"/historico");const body=c6ManageDetail("Histórico · Título #"+t.titulo);
 if(!r.historico.length)body.append(c6Element("p","Rascunho anterior à implantação do histórico. Nenhum evento novo registrado.","note"));
 for(const item of r.historico){const line=c6Element("div","","c6-history");line.append(c6Element("strong",c6EventLabels[item.acao]||item.acao),c6Element("span",new Date(item.criado_em).toLocaleString("pt-BR")+" · Usuário #"+item.autor,"note"));body.append(line)}
}
async function c6ManageEmail(t){
 const mail=await c6Request("/gestao/"+t.titulo+"/email",{versao:t.versao,salvar:false});const body=c6ManageDetail("Prévia de cobrança · Título #"+t.titulo);
 body.append(c6Element("p","Para: "+mail.to),c6Element("p","Assunto: "+mail.subject),c6Element("pre",mail.body,"c6-mailpreview"),c6Element("p","Rascunho interno. O envio e o anexo bancário ainda não estão liberados.","note"),c6Action("Salvar rascunho do e-mail",()=>c6ManageRun(async()=>{await c6Request("/gestao/"+t.titulo+"/email",{versao:t.versao,salvar:true});await c6ManageRefresh();c6Text("c6ManageMessage","Mensagem preparada e registrada no histórico. Nenhum e-mail enviado.")})))
}
function c6ManageOpen(title=null){if(!(permissions.c6Gestao||permissions.c6)||stale||busy||loading||c6ManageBusy)return;
 c6ManageSelected=title;c6ManageRows=[];c6ManageNext=null;c6ManageAccount=null;c6ManageReady=false;$("c6ManageSelected").classList.toggle("hidden",!title);c6Text("c6ManageSelectedText",title?title.cliente+" · #"+title.id+" · "+money(title.saldo):"");
 $("c6ManageDetail").classList.add("hidden");$("c6ManageSearch").value="";$("c6ManageFilter").value="";c6Text("c6ManageBank","Consultando conta…");c6ManageDraw();$("c6ManageDialog").showModal();c6ManageRun(()=>c6ManageRefresh())
}
$("c6ManageBtn").onclick=()=>c6ManageOpen(picked().length===1?picked()[0]:null);$("c6EmailBtn").onclick=()=>{const sel=picked();if(sel.length===1)c6ManageOpen(sel[0])};
$("c6ManagePrepare").onclick=()=>c6ManageRun(async()=>{await c6Request("/preparar",{id:c6ManageSelected.id,versao:c6ManageSelected.versao});await c6ManageRefresh();c6Text("c6ManageMessage","Cobrança preparada. Nenhum boleto real foi emitido.")});
$("c6ManageReload").onclick=()=>c6ManageRun(()=>c6ManageRefresh());$("c6ManageMore").onclick=()=>c6ManageRun(()=>c6ManageRefresh(true));
$("c6ManageSearch").oninput=c6ManageDraw;$("c6ManageFilter").onchange=c6ManageDraw;$("c6ManageDetailClose").onclick=()=> $("c6ManageDetail").classList.add("hidden");
$("c6ManageDialog").addEventListener("cancel",e=>{if(c6ManageBusy)e.preventDefault()});$("c6ManageDialog").querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{if(!c6ManageBusy)$("c6ManageDialog").close()});

// Entrada pelo atalho da Gestão de Contas Bancárias: mesmas permissões e modais existentes.
const c6EntryParams=new URLSearchParams(location.search);
if(c6EntryParams.get("origem")==="contas-bancarias"){
 $("c6ReturnBank").hidden=false;$("c6ReturnBank").onclick=()=>location.assign("contas-bancarias.html");
 const mode=c6EntryParams.get("c6");
 if(mode==="configuracao"||mode==="gestao")c6InitialLoad.then(()=>{
  if(stale){notice("Não foi possível abrir a integração C6. Atualize a consulta de Contas a Receber.",true);return}
  if(mode==="configuracao"&&permissions.c6)c6Open();
  else if((permissions.c6Gestao||permissions.c6)&&mode==="gestao")c6ManageOpen();
  else if(mode==="configuracao"&&permissions.c6Gestao){c6ManageOpen();alertIn("c6ManageError","A configuração bancária é exclusiva do administrador. Você pode gerenciar as cobranças preparadas.")}
  else notice("Seu usuário não possui permissão para acessar esta função do C6. Solicite acesso ao administrador.",true);
 });
}

