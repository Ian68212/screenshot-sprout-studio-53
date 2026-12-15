import {api,moeda,el} from "./ui.js";
const $=id=>document.getElementById(id), id=new URLSearchParams(location.search).get("os");
const statuses={budget:"Em orçamento",approved:"Aprovado",paused:"Em análise",cancelled:"Recusado"};
let os, g={}, modelos=[], results=[], rows=[], current=null, editing=false, dirty=false, loading=false, servicos=[], active=0;
const message=t=>$("message").textContent=t||"";
const safe=fn=>async(...a)=>{try{message("");await fn(...a)}catch(e){message(e.message)}};
const formatDate=v=>v?new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—";
const cash=n=>Number(n??0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const moneyInput=v=>{const t=String(v).trim();let n;if(/^\d{1,9}(?:[,.]\d{1,2})?$/.test(t))n=t.replace(",",".");else if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(t))n=t.replaceAll(".","").replace(",",".");else throw Error("Informe um preço comercial válido.");const [i,d=""]=n.split(".");if(i.length>9)throw Error("Valor acima do limite.");return i+"."+d.padEnd(2,"0");};
const cents=v=>{const [i,d]=moneyInput(v).split(".");return Number(i)*100+Number(d);};
const blank=()=>({nome:"",modelo:null,preco:"",materiais:[]});
function syncService(){
  if(!servicos[active])return;
  Object.assign(servicos[active],{nome:$("service").value,modelo:$("composition").value||null,preco:$("price").value,materiais:rows});
}
function renderServices(){
  const list=$("serviceList");list.replaceChildren();
  let sum=0,valid=true;
  servicos.forEach((s,i)=>{
    let value=null;try{value=cents(s.preco);sum+=value;}catch{valid=false;}
    const b=el("button",null,"service-line"+(i===active?" selected":""));b.type="button";b.setAttribute("aria-pressed",String(i===active));
    b.append(el("span",s.nome.trim()||"Novo serviço"),el("span",value==null?"—":moeda(value)));
    b.onclick=()=>{if(loading)return;if(editing)syncService();selectService(i);state();};list.append(b);
  });
  $("budgetTotal").textContent=valid?moeda(sum):moeda(sum)+" (parcial)";
  $("addService").hidden=!editing;$("addService").disabled=loading||servicos.length>=30;
  $("removeService").hidden=!editing||servicos.length<=1;$("removeService").disabled=loading;
}
function selectService(i){
  active=i;const s=servicos[i]||blank();
  options($("composition"),[["","Sem composição"],...modelos.map(x=>[x.id,x.nome])]);
  if(s.modelo&&!modelos.some(x=>String(x.id)===String(s.modelo)))$("composition").add(new Option("Composição #"+s.modelo,s.modelo));
  $("composition").value=s.modelo||"";$("service").value=s.nome;$("price").value=s.preco;
  rows=s.materiais;$("search").value="";options($("balance"),[["","Selecione um material"]]);results=[];
  const c=s.config;$("analysis").textContent=c&&!editing?"Análise interna do serviço · tempo: "+c.minutos+" min · mão de obra: "+moeda(c.maoObra)+" · custo total: "+moeda(c.custo)+" · resultado: "+moeda(c.lucro)+(c.margem==null?"":" · margem: "+c.margem.toFixed(2)+"%"):"";
}

const options=(target,values)=>target.replaceChildren(...values.map(([value,label])=>new Option(label,value)));
const allowEdit=()=>!!(g.orcamento||g.aprovar)&&os?.fase!=="Entregue";
function renderRows(){
  $("itemsBtn").textContent="Materiais do serviço ("+rows.length+")";
  const container=$("items");container.replaceChildren();
  const list=$("printItems");list.replaceChildren(el("h3","Serviços e materiais"));
  for(const s of servicos){const line=el("p",s.nome+" — "+(s.preco?"R$ "+s.preco:"—"));list.append(line);for(const r of s.materiais)list.append(el("p",(r.nome||"Material #"+r.estoque)+" — "+r.quantidade+" "+(r.unidade||"")));}
  if(!rows.length){container.append(el("p","Nenhum material adicionado."));}
  rows.forEach((r,i)=>{
    const title=(r.nome||"Material #"+r.estoque)+(r.codigo?" · "+r.codigo:"");
    const c=el("div",null,"item-card");c.append(el("strong",title),el("small",[r.deposito,r.unidade,r.livre!=null?"Livre: "+r.livre:null].filter(Boolean).join(" · ")));
    const l=el("label","Quantidade: ");const n=el("input");n.type="number";n.min="0.0001";n.step="0.0001";n.value=String(r.quantidade??1).replace(",",".");n.disabled=!editing;l.append(n);c.append(l);
    n.oninput=()=>{r.quantidade=n.value;dirty=true;syncService();};
    if(editing){const b=el("button","Remover");b.type="button";b.onclick=()=>{rows.splice(i,1);dirty=true;syncService();renderRows()};c.append(b);}
    container.append(c);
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
  renderRows();renderServices();
}
function show(v,edit=false){
  current=v;editing=edit;dirty=false;
  const prev=os.orcamentos||[], number=v?prev.length-prev.findIndex(x=>String(x.id)===String(v.id)):0;
  $("versionInfo").textContent=v?"Versão "+number+(number===prev.length?" · Vigente":" · Histórica")+" · "+(v.nome_autor||v.autor_legado||"Autor não registrado")+" · "+formatDate(v.criado_em)+(v.motivo?" · "+v.motivo:""):"Sem versão registrada";
  const orig=v?(v.servicos?.length?v.servicos:[{nome:v.nome,modelo:v.modelo,preco:v.preco,materiais:v.materiais,config:v.config}]):[];
  servicos=orig.length?orig.map(s=>({...s,nome:s.nome||"",preco:cash(s.preco/100),materiais:(s.materiais||[]).map(r=>({...r,quantidade:String(r.quantidade).replace(",",".")}))})):[blank()];
  selectService(0);
  $("status").value=Object.keys(statuses).find(k=>statuses[k]===v?.situacao)||(v?.situacao==="Reprovado"?"cancelled":g.orcamento?"budget":"approved");
  $("stock").value=v?.modo||"aprovar";$("reserveDate").value=v?.validade||"";$("reason").value="";$("deadline").value=v?.prazo||"";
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
$("budgetForm").addEventListener("input",e=>{if(editing){dirty=true;if(e.target.id!=="composition"){syncService();renderServices();}}});
$("addService").onclick=()=>{if(!editing||loading||servicos.length>=30)return;syncService();servicos.push(blank());dirty=true;selectService(servicos.length-1);state();$("composition").focus();};
$("removeService").onclick=()=>{if(!editing||loading||servicos.length<=1)return;if(!confirm("Remover o serviço selecionado e seus materiais desta versão?"))return;servicos.splice(active,1);dirty=true;selectService(Math.max(0,active-1));state();};
$("status").onchange=state;
$("composition").onchange=()=>{const m=modelos.find(x=>String(x.id)===$("composition").value);if(!m){syncService();renderServices();return;}if(rows.length&&!confirm("Substituir os materiais DESTE serviço pela composição selecionada?")){$("composition").value=servicos[active].modelo||"";return;}$("service").value=m.nome;if(m.config?.preco!=null)$("price").value=cash(m.config.preco/100);rows=(m.materiais||[]).map(r=>({...r,quantidade:String(r.quantidade).replace(",",".")}));dirty=true;syncService();renderRows();renderServices();};

async function find(){results=await api("/materiais?busca="+encodeURIComponent($("search").value));options($("balance"),[["","Selecione um material"],...results.map(r=>[r.id,[r.codigo,r.nome,r.deposito,"físico "+r.saldo,"livre "+(r.livre??"—")].join(" · ")])]);if(results.length===1)$("balance").value=results[0].id;if(!results.length)message("Nenhum material encontrado.");}
$("findBtn").onclick=safe(find);$("search").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("findBtn").click();}};
$("addBtn").onclick=safe(()=>{const r=results.find(x=>String(x.id)===$("balance").value);if(!r)throw Error("Busque e selecione um saldo de estoque.");if(rows.some(x=>String(x.estoque)===String(r.id)))throw Error("Material já adicionado. Ajuste a quantidade na lista.");rows.push({...r,estoque:r.id,quantidade:"1"});dirty=true;syncService();renderRows();$("drawer").classList.add("open");});
$("budgetForm").onsubmit=async e=>{
  e.preventDefault();if(!editing||loading)return;
  try{
    message("");syncService();const situacao=statuses[$("status").value];
    if(!(situacao==="Aprovado"?g.aprovar:g.orcamento))throw Error("Sem permissão para salvar esta situação.");
    const motivo=$("reason").value.trim();if(os.orcamentos.length&&!motivo)throw Error("Informe o motivo da atualização.");
    const itens=servicos.map((s,i)=>{
      if(!s.nome.trim())throw Error("Informe o nome do serviço "+(i+1)+".");
      const preco=moneyInput(s.preco);
      if(s.materiais.some(r=>!Number.isFinite(Number(String(r.quantidade).replace(",",".")))||Number(String(r.quantidade).replace(",","."))<=0))throw Error("Confira quantidades no serviço "+(i+1)+".");
      return {nome:s.nome.trim(),modelo:s.modelo,preco,materiais:s.materiais.map(r=>({estoque:r.estoque,quantidade:String(r.quantidade).replace(",",".")}))};
    });
    const b={chave:crypto.randomUUID(),orcamentoAnterior:os.orcamentos[0]?.id||0,servicos:itens,situacao,modo:$("stock").value,validade:$("reserveDate").value||null,prazo:$("deadline").value||undefined,motivo};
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
