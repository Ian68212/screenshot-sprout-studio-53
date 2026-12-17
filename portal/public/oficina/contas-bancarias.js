(()=>{"use strict";
const $=id=>document.getElementById(id),api="/colaborador/api/contas-bancarias",money=n=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n/100),today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()),br=d=>d.split("-").reverse().join("/");
const esc=s=>String(s??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
let state={accounts:[],movements:[],canWrite:false},editing=null,loading=false,moveOperation;
const pages={account:0,movement:0};
async function request(path="",body){const r=await fetch(api+path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(body)}:{})});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.erro||j.message||"Não foi possível concluir a operação ("+r.status+").");return j}
function msg(s,error=false){$("message").hidden=false;$("message").className=error?"error":"";$("message").textContent=s}
function options(select,accounts,empty="Selecione"){select.replaceChildren(new Option(empty,""),...accounts.map(a=>new Option(a.nome+" · "+a.banco,a.id)))}
function pageRows(type,rows,rowHeight){
 const panel=type==="account"?$("accountPanel"):$("statement"),area=panel.querySelector(".scroll");
 const compact=matchMedia("(min-width:900px) and (min-height:650px)").matches;
 const available=area.clientHeight-(area.querySelector("thead").getBoundingClientRect().height||32);
 const size=compact?Math.max(1,Math.min(30,Math.floor((available-3)/rowHeight))):5;
 const last=Math.max(0,Math.ceil(rows.length/size)-1);
 pages[type]=Math.min(pages[type],last);
 const from=pages[type]*size,to=Math.min(rows.length,from+size);
 $(type+"Count").textContent=rows.length?(from+1)+"–"+to+" de "+rows.length:"0 registros";
 $(type+"Prev").disabled=pages[type]===0;$(type+"Next").disabled=pages[type]===last;
 return rows.slice(from,to);
}
function render(){const a=state.accounts;for(const [k,f] of [["total","balance"],["entries","entries"],["exits","exits"]])$(k).textContent=money(a.reduce((s,x)=>s+x[f],0));$("active").textContent=a.filter(x=>x.ativa).length;
for(const k of ["new","move","reconcile"])$(k).hidden=!state.canWrite;
$("move").disabled=$("reconcile").disabled=!a.some(x=>x.ativa);
renderAccounts();
const previous=$("filter").value;options($("filter"),a,"Todas as contas");$("filter").value=a.some(x=>x.id===previous)?previous:"";renderMovements()}
function renderAccounts(){const a=pageRows("account",state.accounts,72);
$("accounts").innerHTML=a.map(x=>'<tr><td><strong title="'+esc(x.nome)+'">'+esc(x.nome)+'</strong><small title="'+esc(x.banco+' · '+x.tipo)+'">'+esc(x.banco)+' · '+esc(x.tipo)+'</small></td><td>'+esc(x.agencia||"—")+' / '+esc(x.numero)+'</td><td>'+money(x.saldo_inicial)+'<small>'+br(x.data_inicial)+'</small></td><td class="positive">'+money(x.entries)+'</td><td class="negative">'+money(x.exits)+'</td><td><strong class="'+(x.balance<0?"negative":"")+'">'+money(x.balance)+'</strong></td><td><span class="tag '+(x.ativa?"":"inactive")+'">'+(x.ativa?"Ativa":"Inativa")+'</span></td><td><button data-extract="'+x.id+'">Extrato</button>'+(state.canWrite?'<button data-edit="'+x.id+'">Editar</button><button data-active="'+x.id+'">'+(x.ativa?"Desativar":"Reativar")+'</button><button class="danger" data-delete="'+x.id+'">Excluir</button>':"")+'</td></tr>').join("")||'<tr><td colspan="8">Nenhuma conta cadastrada.</td></tr>';
} 
function renderMovements(){const selected=$("filter").value;const a=new Map(state.accounts.map(x=>[x.id,x.nome]));const rows=state.movements.filter(m=>!selected||m.accountId===selected).sort((a,b)=>b.date.localeCompare(a.date)||Number(b.id)-Number(a.id));$("movements").innerHTML=pageRows("movement",rows,44).map(m=>'<tr><td>'+br(m.date)+'</td><td>'+'<span class="cell-text" title="'+esc(a.get(m.accountId)||"Conta #"+m.accountId)+'">'+esc(a.get(m.accountId)||"Conta #"+m.accountId)+'</span></td><td><span class="cell-text" title="'+esc(m.history)+'">'+esc(m.history)+'</span></td><td class="'+(m.type==="C"?"positive":"negative")+'">'+(m.type==="C"?"Entrada":"Saída")+'</td><td>'+money(m.value)+'</td></tr>').join("")||'<tr><td colspan="5">Nenhuma movimentação vinculada.</td></tr>'}
async function loadC6Status(){
 const status=$("c6BankStatus");$("c6Open").hidden=false;$("c6Summary").hidden=false;status.dataset.configured="false";status.textContent="Consultando configuração…";
 try{
 const r=await fetch("/colaborador/api/oficina/contas-receber-dashboard/c6",{credentials:"same-origin",cache:"no-store"});
 if(r.status===401||r.status===403){status.textContent="Configuração reservada ao administrador de Contas a Receber.";return}
 if(!r.ok)throw Error("Consulta indisponível");
 const result=await r.json();if(result.ambiente!=="homologacao"||typeof result.config?.ready!=="boolean")throw Error("Resposta inválida");
 status.dataset.configured=String(result.config.ready);
 const account=result.conta?.label?" · Conta vinculada: "+result.conta.label:" · Conta de recebimento não vinculada";
 status.textContent=(result.config.ready?"Credenciais configuradas · teste de conexão necessário":"Aguardando credenciamento do C6")+account+" · Emissão real bloqueada";
 }catch{status.textContent="Não foi possível consultar a integração. Abra o C6 para verificar."}
}
function openC6(mode){location.assign("contas-receber.html?c6="+mode+"&origem=contas-bancarias")}
$("c6Open").onclick=()=>openC6("configuracao");$("c6Manage").onclick=()=>openC6("gestao");
async function load(){if(loading)return;loading=true;$("refresh").disabled=true;try{state=await request();render();void loadC6Status()}catch(e){msg(e.message,true)}finally{loading=false;$("refresh").disabled=false}}
function formError(form,s=""){form.querySelector(".error").textContent=s}
function openAccount(a){editing=a;const f=$("accountForm");f.reset();formError(f);$("accountTitle").textContent=a?"Editar conta bancária":"Nova conta bancária";for(const k of ["nome","banco","agencia","numero","tipo"])if(a)f.elements[k].value=a[k];f.elements.data_inicial.max=today();f.elements.data_inicial.value=a?.data_inicial||today();f.elements.saldo_inicial.value=a?String(a.saldo_inicial/100).replace(".",","):"0,00";for(const k of ["data_inicial","saldo_inicial"])f.elements[k].disabled=!!a;$("accountDialog").showModal()}
async function submit(form,path,body,success){const b=form.querySelector('[type="submit"]')||form.querySelector("button.primary");if(b.disabled)return;b.disabled=true;formError(form);try{await request(path,body);form.closest("dialog").close();msg(success);await load()}catch(e){formError(form,e.message)}finally{b.disabled=false}}
$("accountForm").onsubmit=e=>{e.preventDefault();const f=e.currentTarget;submit(f,"/salvar",{...Object.fromEntries(new FormData(f)),...(editing?{id:editing.id}:{})},"Conta salva.")};
$("new").onclick=()=>openAccount(null);$("refresh").onclick=load;$("filter").onchange=()=>{pages.movement=0;renderMovements()};
$("accounts").onclick=async e=>{const b=e.target.closest("button");if(!b)return;const a=state.accounts.find(x=>x.id===(b.dataset.edit||b.dataset.active||b.dataset.extract||b.dataset.delete));if(!a)return;if(b.dataset.delete){if(!confirm("Excluir definitivamente a conta "+a.nome+"? O cadastro e seu saldo inicial serão removidos. Contas com histórico financeiro não podem ser excluídas."))return;b.disabled=true;try{await request("/"+a.id+"/excluir",{confirmado:true});msg("Conta excluída.");await load()}catch(e){msg(e.message,true);b.disabled=false}return;}if(b.dataset.edit)openAccount(a);else if(b.dataset.extract){$("filter").value=a.id;pages.movement=0;renderMovements();$("statement").scrollIntoView({behavior:"smooth"})}else if(confirm((a.ativa?"Desativar":"Reativar")+" esta conta? O histórico será preservado.")){b.disabled=true;try{await request("/"+a.id+"/ativa",{ativa:!a.ativa});msg("Situação atualizada.");await load()}catch(e){msg(e.message,true);b.disabled=false}}};
$("move").onclick=()=>{moveOperation=crypto.randomUUID();const f=$("moveForm");f.reset();formError(f);for(const k of ["conta","destino"])options(f.elements[k],state.accounts.filter(a=>a.ativa));f.elements.data.value=f.elements.data.max=today();f.elements.tipo.onchange();$("moveDialog").showModal()};
$("moveForm").elements.tipo.onchange=()=>{const t=$("moveForm").elements.tipo.value==="T";$("destination").hidden=!t;$("moveForm").elements.destino.required=t};
$("moveForm").onsubmit=e=>{e.preventDefault();const f=e.currentTarget;submit(f,"/movimentar",{...Object.fromEntries(new FormData(f)),operation:moveOperation},"Movimentação registrada.")};
$("reconcile").onclick=async()=>{const f=$("reconcileForm");f.reset();formError(f);options(f.elements.conta,state.accounts.filter(a=>a.ativa));try{const rows=await request("/pendentes");f.elements.caixa.replaceChildren(new Option("Selecione o lançamento",""),...rows.map(m=>new Option(br(m.date)+" · "+(m.type==="C"?"Entrada":"Saída")+" · "+money(m.value)+" · "+m.history,m.id)));if(!rows.length){msg("Não foram encontrados lançamentos sem vínculo.");return}$("reconcileDialog").showModal()}catch(e){msg(e.message,true)}};
$("reconcileForm").onsubmit=e=>{e.preventDefault();const f=e.currentTarget;submit(f,"/conciliar",Object.fromEntries(new FormData(f)),"Lançamento vinculado à conta.")};
for(const [type,draw] of [["account",renderAccounts],["movement",renderMovements]]){
 $(type+"Prev").onclick=()=>{pages[type]=Math.max(0,pages[type]-1);draw()};
 $(type+"Next").onclick=()=>{pages[type]++;draw()};
}
let resizeFrame;
const resize=()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{renderAccounts();renderMovements()})};
if(typeof ResizeObserver==="function"){const observer=new ResizeObserver(resize);document.querySelectorAll(".panel .scroll").forEach(el=>observer.observe(el))}
window.addEventListener("resize",resize);
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());load();
})();