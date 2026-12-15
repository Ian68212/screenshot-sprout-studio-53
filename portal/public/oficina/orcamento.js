import {api,moeda,el} from "./ui.js";
const $=id=>document.getElementById(id), id=new URLSearchParams(location.search).get("os");
const statuses={budget:"Em orçamento",approved:"Aprovado",paused:"Em análise",cancelled:"Recusado"};
let os, g={}, modelos=[], results=[], rows=[], current=null, editing=false, dirty=false, loading=false;
const message=t=>$("message").textContent=t||"";
const safe=fn=>async(...a)=>{try{message("");await fn(...a)}catch(e){message(e.message)}};
const formatDate=v=>v?new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—";
const cash=n=>Number(n??0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const moneyInput=v=>{const t=String(v).trim();if(!/^\d+(?:\.\d{3})*(?:,\d{1,2})?$/.test(t)&&!/^\d+\.\d{1,2}$/.test(t))throw Error("Informe um preço comercial válido.");return t.includes(",")?t.replaceAll(".","").replace(",","."):t;};
const options=(target,values)=>target.replaceChildren(...values.map(([value,label])=>new Option(label,value)));
const allowEdit=()=>!!(g.orcamento||g.aprovar)&&os?.fase!=="Entregue";
function renderRows(){
  $("itemsBtn").textContent="Materiais ("+rows.length+")";
  const container=$("items");container.replaceChildren();
  const list=$("printItems");list.replaceChildren(el("h3","Materiais"));
  if(!rows.length){container.append(el("p","Nenhum material adicionado."));list.append(el("p","Nenhum material."));}
  rows.forEach((r,i)=>{
    const title=(r.nome||"Material #"+r.estoque)+(r.codigo?" · "+r.codigo:"");
    const c=el("div",null,"item-card");c.append(el("strong",title),el("small",[r.deposito,r.unidade,r.livre!=null?"Livre: "+r.livre:null].filter(Boolean).join(" · ")));
    const l=el("label","Quantidade: ");const n=el("input");n.type="number";n.min="0.0001";n.step="0.0001";n.value=String(r.quantidade??1).replace(",",".");n.disabled=!editing;l.append(n);c.append(l);
    n.oninput=()=>{r.quantidade=n.value;dirty=true;};
    if(editing){const b=el("button","Remover");b.type="button";b.onclick=()=>{rows.splice(i,1);dirty=true;renderRows()};c.append(b);}
    container.append(c);list.append(el("p",title+" — "+r.quantidade+" "+(r.unidade||"")));
  });
}
function state(){
  $("budgetForm").querySelectorAll("input,select,textarea,button").forEach(x=>x.disabled=!editing||loading);
  $("updateBtn").hidden=!allowEdit()||editing||!current;
  $("historyBtn").disabled=!(os?.orcamentos?.length);
  $("printBtn").disabled=!current||editing;
  $("reasonField").hidden=!editing||!os?.orcamentos?.length;
  $("reason").required=editing&&!!os?.orcamentos?.length;
  $("deadlineField").hidden=!editing&&!current?.prazo;
  const approved=$("status").querySelector('[value="approved"]');approved.disabled=editing&&!g.aprovar;
  for(const opt of $("status").options)if(opt.value!=="approved")opt.disabled=editing&&!g.orcamento;
  $("statusDot").style.background=({approved:"#21a63b",paused:"#2788c9",cancelled:"#bc2545"})[$("status").value]||"#f88d16";
  renderRows();
}
function show(v,edit=false){
  current=v;editing=edit;dirty=false;
  const prev=os.orcamentos||[], number=v?prev.length-prev.findIndex(x=>String(x.id)===String(v.id)):0;
  $("versionInfo").textContent=v?"Versão "+number+(number===prev.length?" · Vigente":" · Histórica")+" · "+(v.nome_autor||v.autor_legado||"Autor não registrado")+" · "+formatDate(v.criado_em)+(v.motivo?" · "+v.motivo:""):"Sem versão registrada";
  options($("composition"),[["","Sem composição"],...modelos.map(x=>[x.id,x.nome])]);
  if(v?.modelo&&!modelos.some(x=>String(x.id)===String(v.modelo)))$("composition").add(new Option("Composição #"+v.modelo,v.modelo));
  $("composition").value=v?.modelo||"";$("service").value=v?.nome||"";$("price").value=v?cash(v.preco/100):"";
  $("status").value=Object.keys(statuses).find(k=>statuses[k]===v?.situacao)||(v?.situacao==="Reprovado"?"cancelled":g.orcamento?"budget":"approved");
  $("stock").value=v?.modo||"aprovar";$("reserveDate").value=v?.validade||"";$("reason").value="";$("deadline").value=v?.prazo||"";
  $("search").value="";options($("balance"),[["","Selecione um material"]]);results=[];
  rows=(v?.materiais||[]).map(r=>({...r,quantidade:String(r.quantidade).replace(",",".")}));
  const c=v?.config;
  $("analysis").textContent=c?"Análise interna desta versão · tempo: "+c.minutos+" min · mão de obra: "+moeda(c.maoObra)+" · custo total: "+moeda(c.custo)+" · resultado: "+moeda(c.lucro)+(c.margem==null?"":" · margem: "+c.margem.toFixed(2)+"%"):"";
  state();
}
async function load(){
  if(!/^\d+$/.test(id||""))throw Error("Selecione uma ordem de serviço.");
  const [access,data]=await Promise.all([api("/acesso"),api("/ordens/"+id)]);
  os=data;g=access.acoes||{};
  if(!g["ordem-servico"]&&!g["contas-receber"]&&!g.orcamento&&!g.aprovar)throw Error("Acesso ao orçamento não autorizado.");
  if(g.orcamento||g.aprovar||g.configurar)modelos=await api("/modelos");
  $("osInfo").textContent="OS RX-"+os.id+" · "+[os.sigla,os.dados?.cliente,os.dados?.equipamento].filter(Boolean).join(" · ");
  show(os.orcamentos[0]||null,!os.orcamentos.length&&allowEdit());
}
$("updateBtn").onclick=safe(()=>{show(os.orcamentos[0],true);$("history").hidden=true;if(!g.aprovar&&$("status").value==="approved")$("status").value="budget";if(!g.orcamento)$("status").value="approved";state();});
$("historyBtn").onclick=()=>{const h=$("history");h.hidden=!h.hidden;h.replaceChildren();if(h.hidden)return;os.orcamentos.forEach((v,i)=>{const b=el("button","Versão "+(os.orcamentos.length-i)+(i===0?" · Vigente":"")+" · "+v.situacao+" · "+moeda(v.preco)+" · "+(v.nome_autor||v.autor_legado||"Autor não registrado")+" · "+formatDate(v.criado_em)+(v.motivo?" · "+v.motivo:""));b.onclick=()=>{if(editing&&dirty&&!confirm("Descartar alterações não salvas?"))return;show(v);h.hidden=true};h.append(b)});};
$("itemsBtn").onclick=()=>$("drawer").classList.add("open");$("drawerClose").onclick=()=>$("drawer").classList.remove("open");
$("printBtn").onclick=()=>window.print();
$("budgetForm").addEventListener("input",()=>{if(editing)dirty=true});
$("status").onchange=state;
$("composition").onchange=()=>{const m=modelos.find(x=>String(x.id)===$("composition").value);if(!m)return;if(rows.length&&!confirm("Substituir os materiais pela composição selecionada?")){$("composition").value=current?.modelo||"";return;}$("service").value=m.nome;if(m.config?.preco!=null)$("price").value=cash(m.config.preco/100);rows=(m.materiais||[]).map(r=>({...r,quantidade:String(r.quantidade).replace(",",".")}));dirty=true;renderRows();};
async function find(){results=await api("/materiais?busca="+encodeURIComponent($("search").value));options($("balance"),[["","Selecione um material"],...results.map(r=>[r.id,[r.codigo,r.nome,r.deposito,"físico "+r.saldo,"livre "+(r.livre??"—")].join(" · ")])]);if(results.length===1)$("balance").value=results[0].id;if(!results.length)message("Nenhum material encontrado.");}
$("findBtn").onclick=safe(find);$("search").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("findBtn").click();}};
$("addBtn").onclick=safe(()=>{const r=results.find(x=>String(x.id)===$("balance").value);if(!r)throw Error("Busque e selecione um saldo de estoque.");if(rows.some(x=>String(x.estoque)===String(r.id)))throw Error("Material já adicionado. Ajuste a quantidade na lista.");rows.push({...r,estoque:r.id,quantidade:"1"});dirty=true;renderRows();$("drawer").classList.add("open");});
$("budgetForm").onsubmit=async e=>{
  e.preventDefault();if(!editing||loading)return;
  try{
    message("");const preco=moneyInput($("price").value),situacao=statuses[$("status").value];
    if(!(situacao==="Aprovado"?g.aprovar:g.orcamento))throw Error("Sem permissão para salvar esta situação.");
    const motivo=$("reason").value.trim();if(os.orcamentos.length&&!motivo)throw Error("Informe o motivo da atualização.");
    if(rows.some(r=>!Number.isFinite(Number(String(r.quantidade).replace(",",".")))||Number(String(r.quantidade).replace(",","."))<=0))throw Error("Informe quantidades positivas.");
    const b={chave:crypto.randomUUID(),orcamentoAnterior:os.orcamentos[0]?.id||0,nome:$("service").value.trim(),modelo:$("composition").value||null,preco,situacao,modo:$("stock").value,validade:$("reserveDate").value||null,prazo:$("deadline").value||undefined,motivo,materiais:rows.map(r=>({estoque:r.estoque,quantidade:String(r.quantidade).replace(",",".")}))};
    loading=true;state();await api("/ordens/"+id+"/orcamento",b);dirty=false;editing=false;parent.postMessage({type:"rp-orcamento-saved"},location.origin);await load();message("Versão salva com sucesso.");
  }catch(err){message(err.message)}finally{loading=false;state();}
};
function close(){if(editing&&dirty&&!confirm("Descartar alterações não salvas?"))return;parent.postMessage({type:"rp-orcamento-close"},location.origin);}
$("closeBtn").onclick=close;window.addEventListener("message",e=>{if(e.origin===location.origin&&e.source===parent&&e.data?.type==="rp-orcamento-request-close")close();});
state();safe(load)();

// Fit the dialog to actual content. Only small screens or expanded history need scrolling.
const compactApp=$("app");
let lastHeight=0;
function fitDialog(){
  if(parent===window||matchMedia("print").matches)return;
  const height=Math.ceil(compactApp.getBoundingClientRect().height);
  if(height>0&&height!==lastHeight){lastHeight=height;parent.postMessage({type:"rp-orcamento-size",height},location.origin);}
}
if("ResizeObserver" in window)new ResizeObserver(fitDialog).observe(compactApp);
window.addEventListener("load",fitDialog);
const fullValue=id=>{const f=$(id);f.title=f.tagName==="SELECT"?(f.selectedOptions[0]?.textContent||""):f.value;};
function showFullValues(){for(const id of ["composition","service","stock","balance"])fullValue(id);}
$("budgetForm").addEventListener("input",showFullValues);
$("budgetForm").addEventListener("focusin",showFullValues);
new MutationObserver(showFullValues).observe($("versionInfo"),{childList:true,characterData:true,subtree:true});
