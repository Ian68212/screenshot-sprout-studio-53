import {api,el,btn,campo,sel,fecha} from "./ui.js";
const money=n=>Number(n||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const defaults=()=>({materiais:[],retirados:[],ferramentas:[],minutos:0,minutosMedios:0,hora:0,fotos:0,observacoes:"",permitirAdicional:true});
const css=`
#modal:has(.rx-plan){width:98%;max-width:1600px;max-height:96vh;padding:0;background:#edf4fa;border:1px solid #c6d8e7;border-radius:10px;overflow:auto}
#modal:has(.rx-plan)>form{display:none}
#conteudo:has(.rx-plan){padding:0!important;margin:0!important}
#conteudo:has(.rx-plan)>h2{display:none}
#conteudo:has(.rx-plan)>p:not(.erro){display:none}
#conteudo:has(.rx-plan)>.erro:empty{display:none}
#conteudo:has(.rx-plan)>.erro:not(:empty){padding:8px 14px;color:#b91c1c;background:#fff1f1}
.rx-plan,.rx-plan *{box-sizing:border-box}
.rx-plan{font:14px 'Segoe UI',Arial,sans-serif;color:#142235;background:#edf4fa}
.rx-plan button,.rx-plan input,.rx-plan select,.rx-plan textarea{font:inherit;color:inherit}
.rx-plan button{cursor:pointer;border:1px solid #a6b9d0;border-radius:6px;background:linear-gradient(#fff,#edf4fa);padding:7px 10px;white-space:nowrap;min-height:30px;line-height:1.2;box-shadow:none}
.rx-plan button:hover{filter:brightness(.96);border-color:#4088dd}
.rx-plan button.rx-primary{background:linear-gradient(#0879e5,#06469e);color:white;border-color:#0757b4}
.rx-plan button.rx-danger{color:#c21b23;border-color:#e04b51;background:#fff}
.rx-plan button.rx-light{color:#0758b7;background:linear-gradient(#fff,#d9ebff);border-color:#8ab8ec}
.rx-plan .rx-banner{background:linear-gradient(125deg,#071d40,#07528f 57%,#06224a);color:white;display:flex;align-items:center;padding:12px 20px;gap:16px}
.rx-plan .rx-banner h2{font-size:25px;margin:0 0 3px;font-weight:650;color:white;letter-spacing:-.5px}
.rx-plan .rx-banner p{margin:0;color:#e1ecfa;font-size:13px}
.rx-plan .rx-gear{font-size:39px;border-right:1px solid #7ba9d1;padding-right:16px;line-height:1}
.rx-plan .rx-close{margin-left:auto;background:#ffffff12;color:white;border-color:#7ba9d1;font-size:24px}
.rx-plan .rx-shell{background:linear-gradient(#fff,#f0f7fc);padding:12px;display:flex;flex-direction:column;gap:12px}
.rx-plan .rx-workspace{display:grid;grid-template-columns:minmax(190px,21%) minmax(0,1fr);gap:16px}
.rx-plan .rx-side{background:linear-gradient(#e9f2fa,#f2f7fb);border:1px solid #ccdeef;border-radius:9px;padding:0 8px 9px;display:flex;flex-direction:column;min-width:0}
.rx-plan .rx-sidehead,.rx-plan .rx-bar{background:linear-gradient(105deg,#eaf3fb,#d5e5f4);padding:8px 10px;border-radius:7px 7px 0 0;font-weight:650;font-size:15px;line-height:1.25;color:#142235}
.rx-plan .rx-sidehead{margin:0 -8px 8px}
.rx-plan .rx-sub{font-size:11px;color:#36516e;font-weight:400;margin-top:3px}
.rx-plan .rx-stage{display:flex;width:100%;align-items:center;text-align:left;gap:8px;margin:6px 0;padding:9px 6px;color:#142235;font-size:13px;font-weight:600;white-space:normal}
.rx-plan .rx-stage.active{background:linear-gradient(110deg,#e0f0ff,#b6def8);color:#142235;border-color:#7db8e9}
.rx-plan .rx-num{background:#435b73;color:white;border-radius:4px;padding:4px 7px}
.rx-plan .active .rx-num{background:#0755a9}
.rx-plan .rx-ok{margin-left:auto;color:#079443}
.rx-plan .rx-summary{margin-top:auto;padding-top:12px}
.rx-plan .rx-editor{min-width:0;display:flex;flex-direction:column;gap:9px}
.rx-plan .rx-edithead{font-size:21px;font-weight:650;padding:8px 12px;background:linear-gradient(100deg,#eaf3fb,#d3e3f1);border-radius:7px;color:#142235}
.rx-plan .rx-blue{color:#0759b9}
.rx-plan .rx-tabs{display:flex;gap:5px;flex-wrap:wrap}
.rx-plan .rx-tabs button{flex:1;font-size:12px;padding:8px 5px}
.rx-plan .rx-fields{display:grid;grid-template-columns:2.5fr .65fr 1fr 1fr 1fr;gap:9px;padding:9px;border:1px solid #d7e3ef;border-radius:9px;background:#fff}
.rx-plan label{display:block;font-size:12px;font-weight:600;min-width:0;margin:0}
.rx-plan input,.rx-plan select,.rx-plan textarea{width:100%;min-width:0;border:1px solid #aabbd0;background:#fff;border-radius:5px;padding:6px;font-size:12px;color:#172638;margin:3px 0 0;min-height:28px}
.rx-plan input[type=checkbox]{width:16px;height:16px;min-height:0;accent-color:#0669cd;margin:0}
.rx-plan .rx-pair{display:grid;grid-template-columns:1.18fr 1fr;gap:10px}
.rx-plan .rx-second{grid-template-columns:1.45fr 1fr}
.rx-plan .rx-triple{display:grid;grid-template-columns:.85fr 1fr 1.25fr;gap:10px}
.rx-plan .rx-panel{border:1px solid #d1e0ed;border-radius:8px;overflow:hidden;background:linear-gradient(#fff,#f7fafc);min-width:0;padding:0;margin:0}
.rx-plan .rx-body{padding:8px 9px}
.rx-plan .rx-check{display:flex;align-items:center;gap:6px;border-bottom:1px solid #d6e2ee;padding:3px 2px;min-height:29px}
.rx-plan .rx-check input[type=text]{flex:1;border:0;background:transparent;margin:0}
.rx-plan .rx-bare{border:0;background:none;padding:3px;color:#204467;min-height:22px}
.rx-plan .rx-red{color:#c9282e}
.rx-plan .rx-inline{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:7px}
.rx-plan .rx-inline input{flex:1;min-width:90px}
.rx-plan .rx-inline button{font-size:11px}
.rx-plan .rx-scroll{overflow:auto}
.rx-plan table{width:100%;border-collapse:collapse;font-size:11px;margin:0}
.rx-plan th{background:#dce9f5;text-align:left;font-weight:650;white-space:nowrap;color:#142235}
.rx-plan td,.rx-plan th{border:1px solid #d3e0ec;padding:4px 5px;vertical-align:middle}
.rx-plan td input,.rx-plan td select{font-size:11px;padding:4px;margin:0}
.rx-plan .rx-diff{padding:3px 5px;background:#e1edf6;border-radius:4px;white-space:nowrap}
.rx-plan .rx-extra{background:#ffdcdc;color:#ba2229;font-weight:600}
.rx-plan .rx-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 9px}
.rx-plan .rx-chip{border:1px solid #acbfd4;border-radius:6px;padding:4px 6px;display:flex;align-items:center;gap:4px;font-size:12px}
.rx-plan .rx-line{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 2px;border-bottom:1px solid #dce5ee;font-size:12px}
.rx-plan .rx-line input{max-width:75px;margin:0}
.rx-plan .rx-total{background:linear-gradient(100deg,#d8edff,#acd9fa);border-radius:5px;padding:8px;font-weight:650;display:flex;justify-content:space-between;gap:5px;color:#082d60;font-size:13px}
.rx-plan .rx-variation{margin-top:8px;background:#e2f3e6;padding:8px;border-radius:5px;font-size:12px}
.rx-plan .rx-photos{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.rx-plan .rx-photo{width:55px;height:57px;display:grid;place-items:center;border:1px dashed #9cb7d0;border-radius:5px;color:#6b829a;background:#f1f7fc;font-size:11px}
.rx-plan .rx-foot{display:flex;align-items:center;gap:9px;border-top:1px solid #d5e1ec;padding:10px 3px 2px}
.rx-plan .rx-foot button{padding:10px 19px;font-weight:600}
.rx-plan .rx-spacer{flex:1}
.rx-plan .rx-note{font-size:11px;color:#5e7186}
.rx-plan .rx-form{border:1px solid #a9c0d8;border-radius:9px;padding:15px;width:min(480px,90vw);color:#142235;background:#fff}
.rx-plan .rx-form label{margin:7px 0}
.rx-plan .rx-form::backdrop{background:#10274280}
@media(max-width:1050px){.rx-plan .rx-workspace{grid-template-columns:175px minmax(0,1fr)}.rx-plan .rx-triple{grid-template-columns:1fr 1fr}.rx-plan .rx-triple>.rx-panel:last-child{grid-column:1/-1}.rx-plan .rx-fields{grid-template-columns:2fr 1fr 1fr}}
@media(max-width:700px){.rx-plan .rx-workspace,.rx-plan .rx-pair,.rx-plan .rx-triple{display:flex;flex-direction:column}.rx-plan .rx-fields{grid-template-columns:1fr 1fr}.rx-plan .rx-banner h2{font-size:19px}.rx-plan .rx-gear{font-size:26px}.rx-plan .rx-foot button{padding:7px}}
/* Lista de estoque: tabela compacta, sem cartões individuais. */
#modal .rx-plan dialog.rx-stock-dialog{width:min(1000px,94vw);max-width:94vw;max-height:88vh;padding:0;border:1px solid #b9cde0;border-radius:9px;background:#fff;color:#172b40;overflow:auto}
#modal .rx-plan .rx-stock-heading{display:flex;align-items:center;justify-content:space-between;padding:15px 20px;background:linear-gradient(115deg,#09284d,#0b548e);color:white;gap:12px}
#modal .rx-plan .rx-stock-heading h3{font-size:20px;margin:0 0 4px;color:white;font-weight:650}
#modal .rx-plan .rx-stock-heading p{margin:0;color:#dcebf8;font-size:12px}
#modal .rx-plan .rx-stock-close{background:transparent;color:white;border:1px solid #7da3c5;font-size:20px;padding:3px 11px}
#modal .rx-plan .rx-stock-body{padding:15px 18px}
#modal .rx-plan .rx-stock-controls{display:flex;align-items:center;gap:8px}
#modal .rx-plan .rx-stock-controls input{flex:1;margin:0;min-width:0;height:36px}
#modal .rx-plan .rx-stock-controls button{height:36px;padding:6px 20px}
#modal .rx-plan .rx-stock-body>label{display:flex;align-items:center;gap:7px;margin:11px 0 8px;font-size:12px}
#modal .rx-plan .rx-stock-status{font-size:12px;color:#536a80;margin:9px 0}
#modal .rx-plan .rx-stock-results{max-height:48vh;overflow:auto;border:1px solid #d0dfeb;border-radius:6px}
#modal .rx-plan .rx-stock-table{width:100%;border-collapse:separate;border-spacing:0;font-size:12px;margin:0;min-width:620px}
#modal .rx-plan .rx-stock-table th{position:sticky;top:0;z-index:1;background:#e2edf7;color:#23435f;padding:10px;text-align:left;border:0;border-bottom:1px solid #c4d6e6;white-space:nowrap;font-weight:650}
#modal .rx-plan .rx-stock-table td{padding:7px 10px;border:0;border-bottom:1px solid #e1eaf2;vertical-align:middle;background:transparent}
#modal .rx-plan .rx-stock-table tbody tr:nth-child(even){background:#f5f9fc}
#modal .rx-plan .rx-stock-table tbody tr:hover{background:#e8f3ff}
#modal .rx-plan .rx-stock-table td:first-child{white-space:nowrap;color:#48647d;font-variant-numeric:tabular-nums}
#modal .rx-plan .rx-stock-table td:nth-child(2){width:45%;font-weight:550;white-space:normal;overflow-wrap:anywhere}
#modal .rx-plan .rx-stock-table td:nth-child(3){white-space:nowrap}
#modal .rx-plan .rx-stock-table th:nth-child(4),#modal .rx-plan .rx-stock-table td:nth-child(4){text-align:right;white-space:nowrap}
#modal .rx-plan .rx-stock-balance{font-weight:650;color:#63758a;font-variant-numeric:tabular-nums}
#modal .rx-plan .rx-stock-balance.has-stock{color:#087a46}
#modal .rx-plan .rx-stock-balance.no-stock{color:#a75b18}
#modal .rx-plan .rx-stock-pick{font-size:11px;background:#fff;color:#0759b9;border:1px solid #a8c7e5;padding:4px 9px;min-height:26px;white-space:nowrap}
#modal .rx-plan .rx-stock-empty{text-align:center;padding:25px!important;color:#64748b}
#modal .rx-plan .rx-stock-footer{display:flex;justify-content:space-between;align-items:center;padding:12px 18px;border-top:1px solid #dbe5ef;background:#f5f9fc}
@media(max-width:650px){#modal .rx-plan .rx-stock-body{padding:10px}#modal .rx-plan .rx-stock-heading{padding:12px}#modal .rx-plan .rx-stock-footer{padding:10px}}

`;
export function editorPlanejamento(painel,modelo,os){
 const etapas=structuredClone(modelo.etapas);etapas.forEach(e=>e.planejamento={...defaults(),...e.planejamento});
 let atual=0,tab="Geral";
 const old=Array.from(painel.children).find(x=>x.tagName==="BUTTON");
 const root=el("div",null,"rx-plan"), style=el("style");style.textContent=css;painel.append(style,root);
 const mk=(tag,c,t)=>el(tag,t??null,c), B=(t,f,c="")=>{const b=btn(t,f);b.className=c;return b}, add=(p,...x)=>{p.append(...x);return p};
 const banner=mk("div","rx-banner"),title=mk("div");add(title,el("h2","Configurar Etapas de Execução"),el("p","Defina o roteiro técnico, checklist, materiais, ferramentas, tempo e custos de cada etapa do serviço."));
 add(banner,mk("span","rx-gear","⚙"),title,B("×",()=>close(),"rx-close"));root.append(banner);
 const shell=mk("div","rx-shell"),work=mk("div","rx-workspace"),side=mk("aside","rx-side"),main=mk("div","rx-editor"),foot=mk("footer","rx-foot");
 add(work,side,main);add(shell,work,foot);root.append(shell);
 const note=mk("div","rx-note","O roteiro é aplicado às novas OS. Valores de planejamento não movimentam o estoque.");shell.append(note);
 if(old){old.style.margin="0";old.remove();note.append("  ",old);}
 const close=()=>{if(JSON.stringify(etapas)===baseline||confirm("Descartar alterações não salvas?"))fecha()};
 const baseline=JSON.stringify(etapas);
 const number=v=>Math.max(0,Number(v)||0),fmt=v=>String(Math.floor(v/60)).padStart(2,"0")+":"+String(Math.floor(v%60)).padStart(2,"0"),mins=v=>{const a=v.split(":");return a.length===2?number(a[0])*60+Math.min(59,number(a[1])):number(v)};
 const val=(v,type,fn,label)=>{const f=el("input");f.type=type;f.value=v??"";f.setAttribute("aria-label",label||"Valor");if(type==="number"){f.min="0";f.step="any"}f.onchange=()=>fn(type==="number"?number(f.value):f.value);return f};
 const line=(p,k,v)=>{const l=mk("div","rx-line");l.append(el("span",k),v instanceof Node?v:el("strong",v));p.append(l);return l};
 const panel=(t)=>{const s=mk("section","rx-panel"),b=mk("div","rx-body");add(s,mk("div","rx-bar",t),b);return [s,b]};
 const table=(p,headers)=>{const sc=mk("div","rx-scroll"),t=el("table"),h=t.createTHead().insertRow();headers.forEach(v=>h.append(el("th",v)));sc.append(t);p.append(sc);return t.createTBody()};
 const tr=(t,...cells)=>{const r=t.insertRow();cells.forEach(v=>{const d=r.insertCell();v instanceof Node?d.append(v):d.textContent=v??""});return r};
 const inline=(p,...a)=>{const r=mk("div","rx-inline");add(r,...a);p.append(r);return r};
 const totals=p=>{const mat=p.materiais.reduce((s,m)=>s+m.previsto*m.custo,0),extra=p.materiais.reduce((s,m)=>s+m.adicional*m.custo,0),labor=p.minutos*p.hora/60;return {mat,extra,labor,total:mat+extra+labor}};
 const move=(from,to)=>{if(!etapas[from]||to<0||to>=etapas.length)return;etapas.splice(to,0,etapas.splice(from,1)[0]);atual=to;render()};
 function form(t,fields,submit){const d=mk("dialog","rx-form");root.append(d);const f=el("form");f.append(el("h3",t));const values={};for(const x of fields){const [k,label,v,type="text"]=x;let a;if(Array.isArray(type)){a=sel(f,label,type,v)}else{a=campo(f,label,type,v);if(type==="number"){a.min="0";a.step="any"}}values[k]=a;}const err=mk("p","rx-red");f.append(err);inline(f,B("Cancelar",()=>d.close()),B("Confirmar",async()=>{try{const v=Object.fromEntries(Object.entries(values).map(([k,a])=>[k,a.type==="number"?number(a.value):a.value]));await submit(v);d.close();render()}catch(e){err.textContent=e.message}},"rx-primary"));f.onsubmit=e=>e.preventDefault();d.append(f);d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();}
 function addStage(){form("Adicionar etapa",[["nome","Nome da etapa",""]],v=>{if(!v.nome.trim())throw Error("Informe o nome.");etapas.push({nome:v.nome,passos:[],planejamento:defaults()});atual=etapas.length-1;tab="Geral"})}
 function render(){
 side.replaceChildren();const sh=mk("div","rx-sidehead","▤  Etapas do Serviço");sh.append(mk("div","rx-sub","Sequência padrão de execução"));side.append(sh,B("＋ Adicionar Etapa",addStage,"rx-primary"));
 etapas.forEach((e,i)=>{const b=B("",()=>{atual=i;tab="Geral";render()},"rx-stage"+(i===atual?" active":""));add(b,el("span","⠿"),mk("span","rx-num",String(i+1)),el("span","⚒"),el("span",e.nome),mk("span","rx-ok","✓"));b.draggable=true;b.ondragstart=x=>x.dataTransfer.setData("text/plain",String(i));b.ondragover=x=>x.preventDefault();b.ondrop=x=>{x.preventDefault();move(Number(x.dataTransfer.getData("text/plain")),i)};side.append(b)});
 if(!etapas.length&&os?.itens?.length)side.append(B("Usar etapas desta OS",()=>{os.itens.forEach(i=>etapas.push({nome:i.etapa,passos:(i.processo?.passos||[]).map(p=>p.nome),planejamento:defaults()}));atual=0;render()}));
 const [su,sb]=panel("◷  Resumo do Serviço");su.classList.add("rx-summary");side.append(su);const all=etapas.map(e=>totals(e.planejamento));line(sb,"Total de etapas:",String(etapas.length));line(sb,"Materiais previstos:",money(all.reduce((s,v)=>s+v.mat,0)));line(sb,"Mão de obra prevista:",money(all.reduce((s,v)=>s+v.labor,0)));line(sb,"Custo total previsto:",money(all.reduce((s,v)=>s+v.total,0)));
 main.replaceChildren();foot.replaceChildren(B("♜  Remover Etapa",()=>{if(etapas[atual]&&confirm("Remover a etapa do roteiro?")){etapas.splice(atual,1);atual=Math.max(0,atual-1);render()}},"rx-danger"),mk("span","rx-spacer"),B("Cancelar",close),B("✓  Salvar Etapa",async()=>{if(etapas.some(e=>!e.nome.trim()||e.passos.some(s=>!s.trim())))throw Error("Preencha os nomes e atividades.");await api("/processos/modelo",{revisao:modelo.revisao,etapas});fecha()},"rx-primary"));
 const e=etapas[atual];if(!e){main.append(el("p","Adicione uma etapa para começar."));return}const p=e.planejamento,c=totals(p);
 const head=mk("div","rx-edithead","⚒  Editar Etapa: ");head.append(mk("span","rx-blue",e.nome));main.append(head);
 const tabs=mk("nav","rx-tabs");["Geral","Checklist","Materiais","Retirados","Ferramentas","Tempo e Custos","Evidências","Observações"].forEach((t,i)=>tabs.append(B(["▤","☑","▣","♻","⚒","◷","▧","▤"][i]+"  "+t,()=>{tab=t;render()},tab===t?"rx-primary":"")));main.append(tabs);
 const fields=mk("div","rx-fields");main.append(fields);const f=campo(fields,"Nome da etapa *","text",e.nome);f.oninput=()=>{e.nome=f.value;head.lastChild.textContent=e.nome};const seq=campo(fields,"Sequência","number",atual+1);seq.min=1;seq.max=etapas.length;seq.onchange=()=>move(atual,Math.max(0,Math.min(etapas.length-1,Number(seq.value)-1)));const st=sel(fields,"Status padrão",["Pendente"],"Pendente");st.disabled=true;
 const tm=campo(fields,"Tempo estimado (hh:mm)","text",fmt(p.minutos));tm.onchange=()=>{p.minutos=mins(tm.value);render()};const rt=campo(fields,"Mão de obra (R$/h)","number",p.hora);rt.min=0;rt.step=".01";rt.onchange=()=>{p.hora=number(rt.value);render()};
 const [ck,cb]=panel("☑  Checklist da etapa");e.passos.forEach((v,i)=>{const r=mk("div","rx-check"),f=val(v,"text",x=>e.passos[i]=x,"Atividade obrigatória");const mark=el("input");mark.type="checkbox";mark.checked=true;mark.disabled=true;add(r,el("span","⠿"),mark,f,B("✎",()=>{f.focus();f.select()},"rx-bare"),B("×",()=>{e.passos.splice(i,1);render()},"rx-bare rx-red"));cb.append(r)});const ni=el("input");ni.placeholder="Adicionar novo item ao checklist...";const ac=()=>{if(ni.value.trim()){e.passos.push(ni.value.trim());render()}};ni.onkeydown=x=>{if(x.key==="Enter"){x.preventDefault();ac()}};inline(cb,ni,B("＋ Adicionar",ac,"rx-light"));
 const [re,rb]=panel("♻  Materiais Retirados (da máquina)");const rr=table(rb,["Componente","Qtde.","Destinação",""]);p.retirados.forEach((m,i)=>{const d=el("select");["Análise / Reuso","Sucata","Devolução","Descarte","Estoque","Devolver ao cliente"].forEach(x=>d.add(new Option(x,x)));if(m.destino&&!Array.from(d.options).some(x=>x.value===m.destino))d.add(new Option(m.destino,m.destino));d.value=m.destino;d.onchange=()=>m.destino=d.value;tr(rr,val(m.nome,"text",x=>m.nome=x,"Componente"),val(m.quantidade,"number",x=>m.quantidade=x,"Quantidade"),d,B("×",()=>{p.retirados.splice(i,1);render()},"rx-bare rx-red"))});inline(rb,B("＋ Adicionar Componente",()=>form("Adicionar componente",[["nome","Componente",""],["quantidade","Quantidade",1,"number"],["destino","Destinação","Análise / Reuso",["Análise / Reuso","Sucata","Devolução","Descarte","Estoque"]]],v=>{if(!v.nome.trim())throw Error("Informe o componente.");p.retirados.push(v)}),"rx-light"));
 const [ma,mb]=panel("▣  Materiais Previstos (do estoque)");const mr=table(mb,["Material","Previsto","Total estimado","Diferença","Custo Unit.","Custo Total",""]);
 function editMat(i){const m=p.materiais[i]||{nome:"",unidade:"un",previsto:1,adicional:0,custo:0,justificativa:""};form(i<0?"Adicionar Material":"Editar Material",[["nome","Material",m.nome],["unidade","Unidade",m.unidade],["previsto","Quantidade prevista",m.previsto,"number"],["adicional","Quantidade adicional estimada",m.adicional,"number"],["custo","Custo unitário (R$)",m.custo,"number"],["justificativa","Justificativa",m.justificativa]],v=>{if(!v.nome.trim())throw Error("Informe o material.");if(v.adicional&&!v.justificativa.trim())throw Error("Justifique o adicional.");if(i<0)p.materiais.push(v);else p.materiais[i]={...m,...v}})}
 p.materiais.forEach((m,i)=>{const n=B(m.nome||"Material",()=>editMat(i),"rx-bare");const d=mk("span","rx-diff"+(m.adicional?" rx-extra":""),(m.adicional?"+":"")+m.adicional+" "+(m.unidade||"un"));tr(mr,n,val(m.previsto,"number",x=>{m.previsto=x;render()},"Previsto"),String(m.previsto+m.adicional),d,money(m.custo),money((m.previsto+m.adicional)*m.custo),B("×",()=>{p.materiais.splice(i,1);render()},"rx-bare rx-red"))});
 const search=()=>{
 const d=mk("dialog","rx-form rx-stock-dialog");root.append(d);
 const q=el("input");q.type="search";q.placeholder="Pesquisar por nome ou código do material...";q.setAttribute("aria-label","Buscar material no estoque");
 const result=mk("div","rx-stock-results"),status=mk("p","rx-stock-status");status.setAttribute("role","status");
 const title=mk("div","rx-stock-heading"),heading=el("div");add(heading,el("h3","Selecionar do Estoque"),el("p","Localize o material e selecione o depósito de origem."));add(title,heading,B("×",()=>d.close(),"rx-stock-close"));
 const controls=mk("div","rx-stock-controls"),filter=el("label"," Somente com saldo disponível"),available=el("input");available.type="checkbox";filter.prepend(available);
 const searchBtn=B("Buscar",()=>{clearTimeout(timer);return load()},"rx-primary");add(controls,q,searchBtn);
 let timer,seq=0,rows=[],busy=false;
 const renderRows=()=>{result.replaceChildren();const items=available.checked?rows.filter(m=>m.livre!=null&&Number(m.livre)>0):rows;
 status.textContent=items.length+" registro(s) exibido(s)"+(available.checked?" de "+rows.length:"")+(rows.length>=60?" · Refine a pesquisa para localizar mais materiais.":"");
 const t=el("table");t.className="rx-stock-table";const h=t.createTHead().insertRow();["Código","Descrição do material","Depósito","Saldo livre","Ação"].forEach(x=>h.append(el("th",x)));const tb=t.createTBody();
 for(const m of items){const tr=tb.insertRow();const code=tr.insertCell(),name=tr.insertCell(),dep=tr.insertCell(),balance=tr.insertCell(),action=tr.insertCell();code.textContent=m.codigo||"—";name.textContent=m.nome||"—";dep.textContent=m.deposito||"—";const qty=m.livre==null?null:Number(m.livre);const mark=mk("span","rx-stock-balance "+(qty>0?"has-stock":qty===0?"no-stock":""),qty===null?"—":Number.isFinite(qty)?qty.toLocaleString("pt-BR",{maximumFractionDigits:4}):"—");balance.append(mark);
 const choose=async()=>{if(busy)return;busy=true;status.textContent="Consultando unidade e custo...";try{const item=await api("/servicos/material/"+encodeURIComponent(m.id));if(!d.open)return;if(item.custo==null){status.textContent="Material sem custo cadastrado. Cadastre o custo no estoque antes de vincular.";return;}const existing=p.materiais.find(x=>String(x.id)===String(item.id));if(existing)existing.previsto+=1;else p.materiais.push({id:item.id,nome:item.nome,unidade:item.unidade||"",previsto:1,adicional:0,custo:Number(item.custo)/100,justificativa:""});d.close();render();}catch(e){status.textContent=e.message}finally{busy=false}};
 const pick=B("＋ Selecionar",choose,"rx-stock-pick");action.append(pick);tr.ondblclick=()=>choose(); }
 if(!items.length){const tr=tb.insertRow();const td=tr.insertCell();td.colSpan=5;td.textContent="Nenhum material encontrado com os filtros atuais.";td.className="rx-stock-empty"}result.append(t);};
 const load=async()=>{const token=++seq;status.textContent="Consultando estoque...";result.replaceChildren();try{const a=await api("/servicos/materiais?busca="+encodeURIComponent(q.value.trim()));if(token!==seq||!d.open)return;rows=a;renderRows()}catch(e){if(token===seq){rows=[];status.textContent="Não foi possível consultar o estoque: "+e.message}}};
 available.onchange=()=>{if(result.firstChild)renderRows()};q.oninput=()=>{clearTimeout(timer);++seq;timer=setTimeout(load,300)};q.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();clearTimeout(timer);load()}};
 const body=mk("div","rx-stock-body"),bottom=mk("div","rx-stock-footer");add(body,controls,filter,status,result);add(bottom,B("Adicionar manualmente",()=>{d.close();editMat(-1)}),B("Fechar",()=>d.close()));add(d,title,body,bottom);
 d.addEventListener("close",()=>{clearTimeout(timer);++seq;d.remove()},{once:true});d.showModal();q.focus();load();
 };
 inline(mb,B("＋ Adicionar Material",search,"rx-primary"),B("▤ Selecionar do Estoque",search),B("⊕ Registrar Material a Mais",()=>{if(!p.materiais.length)return editMat(-1);form("Registrar material adicional estimado",[["i","Material","0",p.materiais.map((m,i)=>[String(i),m.nome])],["quantidade","Quantidade adicional",1,"number"],["justificativa","Justificativa",""]],v=>{if(!v.justificativa.trim())throw Error("Informe a justificativa.");const m=p.materiais[Number(v.i)];m.adicional+=v.quantidade;m.justificativa=v.justificativa})}));
 const allow=el("label","Permitir consumo adicional durante execução ");const ch=el("input");ch.type="checkbox";ch.checked=p.permitirAdicional;ch.onchange=()=>p.permitirAdicional=ch.checked;allow.prepend(ch);inline(mb,allow);
 const [to,tb]=panel("⚒  Ferramentas da Etapa"),chips=mk("div","rx-chips");tb.append(chips);p.ferramentas.forEach((m,i)=>{const chip=mk("span","rx-chip","⚒ "+m.nome);chip.append(B("×",()=>{p.ferramentas.splice(i,1);render()},"rx-bare"));chips.append(chip)});inline(tb,B("＋ Adicionar Ferramenta",()=>form("Adicionar ferramenta",[["nome","Ferramenta",""]],v=>{if(!v.nome.trim())throw Error("Informe a ferramenta.");p.ferramentas.push(v)}),"rx-light"),B("Almoxarifado",async()=>{const list=await api("/ferramentas");if(!list.length)throw Error("Nenhuma ferramenta cadastrada.");form("Selecionar ferramenta",[["id","Ferramenta",String(list[0].id),list.map(t=>[String(t.id),t.nome])]],v=>{const t=list.find(t=>String(t.id)===v.id);p.ferramentas.push({id:t.id,nome:t.nome})})}));
 const [ti,tib]=panel("◷  Tempo de Execução");line(tib,"Tempo estimado:",val(fmt(p.minutos),"text",x=>{p.minutos=mins(x);render()},"Tempo estimado"));line(tib,"Tempo médio de referência:",val(fmt(p.minutosMedios),"text",x=>{p.minutosMedios=mins(x);render()},"Tempo médio"));tib.append(mk("div","rx-variation","◷ Variação: "+(p.minutosMedios-p.minutos>=0?"+":"−")+fmt(Math.abs(p.minutosMedios-p.minutos))+" h"));
 const [co,cob]=panel("▤  Custos da Etapa");line(cob,"Materiais previstos:",money(c.mat));line(cob,"Materiais adicionais:",money(c.extra));line(cob,"Custo total de materiais:",money(c.mat+c.extra));line(cob,"Custo de mão de obra:",money(c.labor));const total=mk("div","rx-total");add(total,el("span","Custo total da etapa:"),el("strong",money(c.total)));cob.append(total);
 const [ev,eb]=panel("▧  Evidências Fotográficas");const nf=val(p.fotos,"number",x=>{p.fotos=Math.min(30,Math.floor(x));render()},"Quantidade obrigatória");nf.max=30;line(eb,"Quantidade obrigatória:",nf);const ph=mk("div","rx-photos");for(let i=0;i<Math.min(p.fotos,5);i++)ph.append(mk("div","rx-photo","▧ "+(i+1)));eb.append(ph,mk("p","rx-note","As fotos reais são registradas na ordem de serviço."));
 const [ob,obb]=panel("▤  Observações técnicas");const obs=campo(obb,"Instruções para a execução","area",p.observacoes);obs.rows=7;obs.oninput=()=>p.observacoes=obs.value;
 const pair=(a,b,c="rx-pair")=>add(mk("div",c),a,b);
 if(tab==="Geral")main.append(pair(ck,re),pair(ma,to,"rx-pair rx-second"),add(mk("div","rx-triple"),ti,co,ev));else main.append({"Checklist":ck,"Materiais":ma,"Retirados":re,"Ferramentas":to,"Tempo e Custos":pair(ti,co),"Evidências":ev,"Observações":ob}[tab]);
 }
 render();
}
