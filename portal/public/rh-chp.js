const $=id=>document.getElementById(id);
const groups={remuneracao:"Adicionais e remuneração variável",encargos:"Encargos",provisoes:"Provisões",beneficios:"Benefícios e despesas"};
const money=v=>v==null?"—":(v/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const cents=v=>Math.round(Number(v)*100);
let generation=0,staff=[];
async function api(path,body){const r=await fetch("/colaborador/api/rh/chp"+path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.erro||"Falha na consulta ("+r.status+")");return data;}
function msg(s){$("msg").textContent=s;}
function field(label,type,value){const l=document.createElement("label");l.textContent=label;const i=document.createElement("input");i.type=type;i.value=value??"";i.required=true;if(type==="number"){i.min="0";i.step=".01";}l.append(i);return l;}
function add(group,x={}){const row=document.createElement("div");row.className="item";row.append(field("Descrição","text",x.nome),field("Valor (R$)","number",x.centavos==null?"":x.centavos/100),field("Participação (R$)","number",(x.participacao_centavos??0)/100));const l=document.createElement("label");l.textContent="Periodicidade";const sel=document.createElement("select");for(const v of ["mensal","anual"]){const o=new Option(v,v);sel.add(o);}sel.value=x.periodicidade||"mensal";l.append(sel);row.append(l);const b=document.createElement("button");b.type="button";b.textContent="Remover";b.onclick=()=>{row.remove();preview();};row.append(b);$(group).append(row);}
for(const [key,label] of Object.entries(groups)){const s=document.createElement("section"),h=document.createElement("h2"),items=document.createElement("div"),b=document.createElement("button");h.textContent=label;items.id=key;b.type="button";b.textContent="+ Adicionar item";b.onclick=()=>add(key);s.append(h,items,b);$("groups").append(s);}
function payload(){const data={vigencia:$("date").value,salario_centavos:$("salary").value===""?null:cents($("salary").value),minutos_produtivos:$("hours").value===""?null:Math.round(Number($("hours").value)*60),validado:$("validated").checked};for(const key of Object.keys(groups))data[key]=Array.from($(key).children).map(row=>{const [nome,valor,participacao,periodicidade]=row.querySelectorAll("input,select");return {nome:nome.value,centavos:cents(valor.value),participacao_centavos:cents(participacao.value),periodicidade:periodicidade.value};});return data;}
function preview(){const d=payload();const total=d.salario_centavos==null?null:d.salario_centavos+Object.keys(groups).flatMap(k=>d[k]).reduce((sum,x)=>sum+Math.round((x.centavos-x.participacao_centavos)/(x.periodicidade==="anual"?12:1)),0);$("total").textContent=money(total);$("rate").textContent=total==null||!d.minutos_produtivos?"Pendente":money(Math.round(total*60/d.minutos_produtivos))+"/h (prévia)";}
function fill(d={}){$("salary").value=d.salario_centavos==null?"":d.salario_centavos/100;$("hours").value=d.minutos_produtivos==null?"":d.minutos_produtivos/60;$("validated").checked=false;for(const key of Object.keys(groups)){$(key).replaceChildren();for(const x of d.itens?.[key]||[])add(key,x);}preview();}
async function load(){const id=$("employee").value,seq=++generation;$("form").hidden=true;refreshSuggestion();$("history").textContent="";$("summary").textContent="";if(!id)return;try{const rows=await api("/"+encodeURIComponent(id));if(seq!==generation)return;const u=staff.find(x=>String(x.id)===id);$("summary").textContent=[u?.cargo,u?.departamento,u?.estado].filter(Boolean).join(" · ");$("date").value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});fill(rows[0]?.dados);for(const r of rows){const p=document.createElement("p");p.textContent=r.vigencia+" · "+r.dados.status+" · "+money(r.dados.chp_centavos)+" · versão "+r.id;$("history").append(p);}if(!rows.length)$("history").textContent="Sem apurações."; $("form").hidden=false;msg("");refreshSuggestion();}catch(e){if(seq===generation)msg(e.message);}}
$("employee").onchange=load;$("form").oninput=preview;$("form").onsubmit=async e=>{e.preventDefault();const id=$("employee").value,b=$("form").querySelector("button[type=submit]");b.disabled=true;$("employee").disabled=true;try{await api("/"+encodeURIComponent(id),payload());await load();await refreshDashboard();await refreshTrend();await refreshDrafts();msg("Nova versão salva.");}catch(e){msg(e.message);}finally{b.disabled=false;$("employee").disabled=false;}};
(async()=>{try{staff=await api("");for(const x of staff)$("employee").add(new Option(x.nome+" — "+(x.cargo||"Sem cargo"),x.id));batchFilters();linkRefs();}catch(e){msg(e.message);}})();

let dash=[];
function renderDashboard(){
 const rows=dash.filter(x=>(!$("dashDept").value||x.departamento===$("dashDept").value)&&(!$("dashRole").value||x.cargo===$("dashRole").value)&&(!$("dashStatus").value||x.estado===$("dashStatus").value));
 const valid=rows.filter(x=>x.estado==="configurado"&&x.custo_mensal_centavos!=null&&x.minutos_produtivos>0);
 const total=valid.reduce((n,x)=>n+Number(x.custo_mensal_centavos),0),min=valid.reduce((n,x)=>n+Number(x.minutos_produtivos),0);
 $("dashMonthly").textContent=valid.length?money(total):"—";$("dashAnnual").textContent=valid.length?money(total*12):"—";$("dashRate").textContent=min?money(Math.round(total*60/min))+"/h":"—";$("dashCoverage").textContent=valid.length+" / "+rows.length;
 $("dashNote").textContent=(rows.length-valid.length)+" colaborador(es) sem apuração completa. Totais incluem somente custos validados; projeção anual não é fechamento contábil.";
 $("dashRows").replaceChildren();for(const x of rows){const tr=document.createElement("tr");for(const v of [x.nome,x.departamento||"—",x.cargo||"—",money(x.custo_mensal_centavos),x.chp_centavos==null?"—":money(x.chp_centavos)+"/h",x.estado]){const td=document.createElement("td");td.textContent=v;tr.append(td);}tr.onclick=()=>{$("employee").value=String(x.id);load();refreshDrafts();};$("dashRows").append(tr);}
}
async function refreshDashboard(){try{dash=await api("/dashboard");for(const [id,key] of [["dashDept","departamento"],["dashRole","cargo"]]){const el=$(id),v=el.value;el.replaceChildren(new Option("Todos",""));for(const x of [...new Set(dash.map(r=>r[key]).filter(Boolean))].sort())el.add(new Option(x,x));el.value=v;if(el.selectedIndex<0)el.selectedIndex=0;}renderDashboard();}catch(e){$("dashNote").textContent=e.message;}}
for(const id of ["dashDept","dashRole","dashStatus"])$(id).onchange=renderDashboard;
refreshDashboard();

let modelosCHP=[];
const modelMsg=s=>$("modelMessage").textContent=s;
function modelOption(label,choices){const l=document.createElement("label");l.textContent=label;const s=document.createElement("select");for(const [v,t] of choices)s.add(new Option(t,v));l.append(s);return l;}
function addModelItem(){
 const row=document.createElement("div");row.className="grid";
 row.append(field("Descrição","text",""),modelOption("Categoria",[["encargos","Encargos"],["provisoes","Provisões"],["beneficios","Benefícios"]]),modelOption("Tipo",[["fixo","Valor fixo (R$)"],["percentual","Percentual (%)"]]),field("Valor","number",""),modelOption("Base",[["salario","Salário base"],["remuneracao","Remuneração"]]),modelOption("Periodicidade",[["mensal","Mensal"],["anual","Anual"]]));
 const b=document.createElement("button");b.type="button";b.textContent="Remover parâmetro";b.onclick=()=>row.remove();row.append(b);$("modelItems").append(row);
}
$("modelDate").value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
$("modelAdd").onclick=addModelItem;addModelItem();
async function refreshModels(){try{modelosCHP=await api("/modelos");const el=$("modelSelect"),v=el.value;el.replaceChildren(new Option("Selecione",""));for(const m of modelosCHP)el.add(new Option(m.nome+" · "+m.vigencia,m.id));el.value=v;if(el.selectedIndex<0)el.selectedIndex=0;}catch(e){modelMsg(e.message);}}
$("modelForm").onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector("button[type=submit]");b.disabled=true;try{const itens=Array.from($("modelItems").children).map(row=>{const [nome,grupo,tipo,valor,base,periodicidade]=row.querySelectorAll("input,select");return {nome:nome.value,grupo:grupo.value,tipo:tipo.value,valor:cents(valor.value),base:base.value,periodicidade:periodicidade.value};});const m=await api("/modelos",{nome:$("modelName").value,vigencia:$("modelDate").value,itens});await refreshModels();$("modelSelect").value=String(m.id);modelMsg("Modelo salvo. Nenhuma composição individual foi alterada.");}catch(e){modelMsg(e.message);}finally{b.disabled=false;}};
$("modelApply").onclick=()=>{
 const m=modelosCHP.find(x=>String(x.id)===$("modelSelect").value);if(!m||$("form").hidden){modelMsg("Selecione um modelo e um colaborador.");return;}
 const d=payload();if(m.vigencia>d.vigencia){modelMsg("Modelo ainda não vigente na data da composição.");return;}
 const remuneracao=(d.salario_centavos??0)+d.remuneracao.reduce((n,x)=>n+Math.round((x.centavos-x.participacao_centavos)/(x.periodicidade==="anual"?12:1)),0);
 if(d.salario_centavos===null&&m.itens.some(x=>x.tipo==="percentual")){modelMsg("Informe o salário antes de aplicar os percentuais.");return;}
 const norm=x=>x.trim().toLocaleLowerCase("pt-BR");let added=0,skipped=0;
 for(const x of m.itens){if(d[x.grupo].some(i=>norm(i.nome)===norm(x.nome))){skipped++;continue;}const valor=x.tipo==="fixo"?x.valor:Math.round((x.base==="salario"?d.salario_centavos:remuneracao)*x.valor/10000);add(x.grupo,{nome:x.nome,centavos:valor,periodicidade:x.periodicidade});added++;}
 $("validated").checked=false;preview();modelMsg(added+" parâmetro(s) incluído(s) na prévia; "+skipped+" existente(s) preservado(s). Confira os valores e salve a composição individual.");
};
refreshModels();

let batch=null,batchDrafts=[];
const batchMsg=s=>$("batchMessage").textContent=s;
function clearBatch(){batch=null;$("batchConfirm").disabled=true;$("batchResult").replaceChildren();}
function batchStaff(){
 clearBatch();const selected=new Set(Array.from($("batchStaff").selectedOptions,o=>o.value));
 const rows=staff.filter(u=>(!$("batchDept").value||u.departamento===$("batchDept").value)&&(!$("batchRole").value||u.cargo===$("batchRole").value));
 $("batchStaff").replaceChildren();for(const u of rows){const o=new Option(u.nome+" — "+(u.cargo||"Sem cargo"),u.id);o.selected=selected.has(String(u.id));$("batchStaff").add(o);}
}
function batchFilters(){for(const [id,k] of [["batchDept","departamento"],["batchRole","cargo"]]){const el=$(id);el.replaceChildren(new Option("Todos",""));for(const v of [...new Set(staff.map(u=>u[k]).filter(Boolean))].sort())el.add(new Option(v,v));}batchStaff();}
$("batchDate").value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
for(const id of ["batchDept","batchRole"])$(id).onchange=batchStaff;
for(const id of ["batchDate","batchStaff","modelSelect"])$(id).addEventListener("change",clearBatch);
$("batchAll").onclick=()=>{for(const o of $("batchStaff").options)o.selected=true;clearBatch();};
$("batchPreview").onclick=async()=>{clearBatch();const body={modelo:Number($("modelSelect").value),vigencia:$("batchDate").value,usuarios:Array.from($("batchStaff").selectedOptions,o=>Number(o.value))};const b=$("batchPreview");b.disabled=true;try{const result=await api("/lote",body);batch={...body,token:result.token};const table=document.createElement("table");table.className="dashTable";const head=table.createTHead().insertRow();for(const s of ["Colaborador","Antes","Depois","Incluídos","Preservados / pendentes"]){const th=document.createElement("th");th.textContent=s;head.append(th);}const tbody=table.createTBody();for(const row of result.rows){const tr=tbody.insertRow();for(const s of [row.nome,money(row.antes),money(row.depois),row.adicionados,row.preservados_ou_pendentes])tr.insertCell().textContent=s;} $("batchResult").append(table);$("batchConfirm").disabled=!result.rows.some(x=>x.adicionados>0);batchMsg("Confira a prévia antes de confirmar.");}catch(e){batchMsg(e.message);}finally{b.disabled=false;}};
$("batchConfirm").onclick=async()=>{if(!batch)return;const b=$("batchConfirm");b.disabled=true;try{const result=await api("/lote",{...batch,confirmar:true});clearBatch();batchMsg(result.criados+" rascunho(s) criado(s). Revise cada colaborador antes de salvar o CHP.");await refreshDrafts();}catch(e){clearBatch();batchMsg(e.message);}};
async function refreshDrafts(){const id=$("employee").value;batchDrafts=[];$("draftSelect").replaceChildren(new Option("Nenhum selecionado",""));if(!id)return;try{const rows=await api("/"+encodeURIComponent(id)+"/rascunhos");if($("employee").value!==id)return;batchDrafts=rows;for(const r of rows)$("draftSelect").add(new Option(r.vigencia+" · modelo "+r.modelo_id+" · rascunho "+r.id,r.id));}catch(e){msg(e.message);}}
$("employee").addEventListener("change",refreshDrafts);
$("draftLoad").onclick=()=>{const r=batchDrafts.find(x=>String(x.id)===$("draftSelect").value);if(!r||$("form").hidden)return msg("Selecione um rascunho e aguarde o cadastro carregar.");$("date").value=r.vigencia;fill(r.dados);refreshSuggestion();msg("Rascunho carregado para revisão; nenhuma versão vigente foi alterada.");};

async function downloadCHP(formato){
 const btn=$(formato==="xlsx"?"exportXlsx":"exportPdf");btn.disabled=true;
 try{const params=new URLSearchParams({departamento:$("dashDept").value,cargo:$("dashRole").value,estado:$("dashStatus").value});const res=await fetch("/colaborador/api/rh/chp/exportar/"+formato+"?"+params,{credentials:"same-origin",cache:"no-store"});if(!res.ok){const d=await res.json().catch(()=>({}));throw Error(d.erro||"Falha na exportação ("+res.status+")");}const blob=await res.blob();const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="rodrinox-chp."+formato;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 catch(e){msg(e.message);}finally{btn.disabled=false;}
}
$("exportXlsx").onclick=()=>downloadCHP("xlsx");
$("exportPdf").onclick=()=>downloadCHP("pdf");

let trendSeq=0;
async function refreshTrend(){
 const seq=++trendSeq;const note=$("trendMessage");if(!note)return;
 note.textContent="Consultando evolução...";$("trendRows").replaceChildren();$("trendChart").replaceChildren();
 try{
  const rows=await api("/evolucao?"+new URLSearchParams({cargo:$("dashRole").value,departamento:$("dashDept").value}));if(seq!==trendSeq)return;
  const max=Math.max(1,...rows.map(x=>Number(x.custo_mensal_centavos)||0));
  const chart=document.createElement("div");chart.style.cssText="display:flex;align-items:flex-end;gap:5px;height:180px;border-bottom:1px solid #dce4ee";
  let previous=null;
  for(const row of rows){
   const value=row.custo_mensal_centavos,change=previous!=null&&previous>0&&value!=null?(100*(value-previous)/previous).toFixed(1)+"%":"—";
   const tr=document.createElement("tr");for(const v of [row.competencia,money(value),row.chp_centavos==null?"—":money(row.chp_centavos)+"/h",row.apurados+" / "+row.total_ativos,change]){const td=document.createElement("td");td.textContent=v;tr.append(td);}$("trendRows").append(tr);
   const col=document.createElement("div");col.style.cssText="flex:1;min-width:0;text-align:center;display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:5px";
   const bar=document.createElement("div");bar.style.cssText="background:#2775b3;border-radius:3px 3px 0 0;height:"+ (value==null?0:Math.max(2,Number(value)/max*145))+"px";bar.title=row.competencia+" · "+money(value);const label=document.createElement("small");label.textContent=row.competencia.slice(5);col.append(bar,label);chart.append(col);previous=value;
  }
  $("trendChart").append(chart);note.textContent="Série baseada nas vigências da equipe atualmente ativa. Variações podem refletir cobertura de apuração, não apenas aumento de custos.";
 }catch(e){if(seq===trendSeq)note.textContent=e.message;}
}
for(const id of ["dashDept","dashRole"])$(id).addEventListener("change",refreshTrend);
refreshTrend();

let linkData={vinculos:[],cargos:[],departamentos:[]},linkPending=null,modelSuggestion=null,suggestSeq=0;
function clearLink(){linkPending=null;$("linkConfirm").disabled=true;$("linkAffected").replaceChildren();}
function linkRefs(){clearLink();const scope=$("linkScope").value,el=$("linkRef");el.replaceChildren();const rows=scope==="geral"?[{id:0,nome:"Toda a empresa"}]:scope==="cargo"?linkData.cargos:scope==="departamento"?linkData.departamentos:staff;for(const u of rows)el.add(new Option(u.nome,u.id));}
async function refreshLinks(){try{linkData=await api("/vinculos");linkRefs();const box=$("linkHistory");box.replaceChildren();for(const v of linkData.vinculos){const p=document.createElement("p");const options=v.escopo==="cargo"?linkData.cargos:v.escopo==="departamento"?linkData.departamentos:v.escopo==="individual"?staff:[];const name=options.find(x=>String(x.id)===String(v.referencia))?.nome||String(v.referencia);p.textContent=v.vigencia+" · "+v.escopo+" · "+name+" · "+(v.modelo||"Vínculo encerrado");box.append(p);}}catch(e){$("linkMessage").textContent=e.message;}}
$("linkDate").value=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
$("linkScope").onchange=linkRefs;
for(const id of ["linkRef","linkDate","linkRemove","modelSelect"])$(id).addEventListener("change",clearLink);
function linkPayload(){return {escopo:$("linkScope").value,referencia:Number($("linkRef").value),modelo:$("linkRemove").checked?null:Number($("modelSelect").value),vigencia:$("linkDate").value};}
$("linkPreview").onclick=async()=>{clearLink();const b=$("linkPreview"),body=linkPayload();b.disabled=true;try{const result=await api("/vinculos",body);if(JSON.stringify(body)!==JSON.stringify(linkPayload()))return;linkPending={...body,token:result.token};const list=document.createElement("ul");for(const x of result.afetados){const li=document.createElement("li");li.textContent=x.nome;list.append(li);}$("linkAffected").append(list);$("linkMessage").textContent=result.afetados.length+" colaborador(es) no escopo. Vínculos mais específicos mantêm prioridade.";$("linkConfirm").disabled=false;}catch(e){$("linkMessage").textContent=e.message;}finally{b.disabled=false;}};
$("linkConfirm").onclick=async()=>{if(!linkPending)return;const body=linkPending;$("linkConfirm").disabled=true;try{await api("/vinculos",{...body,confirmar:true});clearLink();await refreshLinks();await refreshSuggestion();$("linkMessage").textContent="Vínculo salvo. Nenhum CHP vigente foi alterado.";}catch(e){clearLink();$("linkMessage").textContent=e.message;}};
async function refreshSuggestion(){const seq=++suggestSeq,id=$("employee").value,date=$("date").value;modelSuggestion=null;$("suggestApply").disabled=true;$("suggestedModel").textContent="";if(!id||!date||$("form").hidden)return;try{const m=await api("/"+encodeURIComponent(id)+"/modelo-sugerido?"+new URLSearchParams({vigencia:date}));if(seq!==suggestSeq||id!==$("employee").value||date!==$("date").value)return;modelSuggestion=m;$("suggestedModel").textContent=m?"Modelo sugerido: "+m.nome+" · "+m.escopo:"Nenhum modelo vinculado.";$("suggestApply").disabled=!m;}catch(e){if(seq===suggestSeq)$("suggestedModel").textContent=e.message;}}
$("date").addEventListener("change",refreshSuggestion);
$("suggestApply").onclick=async()=>{if(!modelSuggestion)return;const id=String(modelSuggestion.modelo_id);await refreshModels();if(!modelosCHP.some(x=>String(x.id)===id)){msg("Modelo fora da lista disponível.");return;}$("modelSelect").value=id;clearBatch();clearLink();$("modelApply").click();};
refreshLinks();
