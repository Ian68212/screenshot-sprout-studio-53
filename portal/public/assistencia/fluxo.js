// Fluxo da Assistência Técnica: integra testes do chamado e OS vinculadas.
const phases=["Chamado","Recebimento","Avaliação","Testes","Ordem de Serviço","Finalização"];
const icon={Chamado:"▣",Recebimento:"▤",Avaliação:"⌕",Testes:"⚗","Ordem de Serviço":"⚒",Finalização:"✓"};
const create=(tag,cls,txt)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(txt!=null)x.textContent=txt;return x;};
const labels=s=>({Pendente:"Pendente","Em execução":"Em execução",Pausada:"Pausada",Concluída:"Concluída"}[s]||s);
export function painelFluxo(c,root,{api,btn,modal,refresh,registrar,navegarEtapa,editar=true}){
 const box=create("section","box at-flow");root.append(box);
 const heading=create("div","at-flow-head");heading.append(create("h3",null,"⚙ Etapas e execução da Assistência Técnica"));box.append(heading);
 const content=create("div");box.append(content);
 async function render(){
  const flow=await api("/chamados/"+c.id+"/fluxo");
  content.replaceChildren();
  const nav=create("div","at-flow-nav");content.append(nav);
  flow.etapas.forEach((step,i)=>{const b=create("button","at-flow-phase"+(step.concluida?" done":""),(step.concluida?"✓ ":"○ ")+(i+1)+". "+step.nome);b.type="button";b.title=(step.concluida?"Etapa concluída":"Etapa pendente")+" — clique para acessar";b.setAttribute("aria-label",step.nome+": acessar etapa");b.style.cursor="pointer";b.onclick=()=>{for(const x of nav.children)x.setAttribute("aria-pressed",String(x===b));if(i===3){progress.scrollIntoView({behavior:"smooth",block:"nearest"});if(!flow.recebido||!flow.avaliado)note.textContent="Para executar os testes, registre primeiro o recebimento e a avaliação.";else if(!flow.roteiro.etapas.length&&editar)configurar(flow);}else if(i===4){os.scrollIntoView({behavior:"smooth",block:"nearest"});if(!flow.recebido||!flow.avaliado)note.textContent="Para abrir uma nova OS, registre primeiro o recebimento e a avaliação.";}else navegarEtapa?.([0,1,2,5,6,7][i]);};nav.append(b);});
  const note=create("p","at-flow-note","A abertura do chamado não confirma a chegada do equipamento. Registre primeiro o recebimento físico, depois o diagnóstico técnico e os testes.");content.append(note);
  const progress=create("div","at-flow-progress"),percentage=flow.roteiro.progresso||0;
  progress.append(create("strong",null,"Evolução dos testes — "+percentage+"%"));
  const bar=create("div","at-flow-track");const done=create("i");done.style.width=percentage+"%";bar.append(done);progress.append(bar);content.append(progress);
  const actions=create("div","actions");content.append(actions);
  if(!flow.recebido)actions.append(btn("Registrar recebimento",()=>{registrar?.("recebimento");},"orange"));
  if(flow.recebido&&!flow.avaliado)actions.append(btn("Registrar avaliação",()=>{registrar?.("diagnostico");},"orange"));
  if(editar&&flow.recebido&&flow.avaliado)actions.append(btn("Configurar testes",()=>configurar(flow)));
  const tests=create("div","at-flow-tests");content.append(tests);
  for(const [i,e] of flow.roteiro.etapas.entries()){
    const row=create("div","at-flow-test");
    const head=create("div","at-flow-row");head.append(create("strong",null,(i+1)+". "+e.nome));
    head.append(create("span","pill",labels(e.status)));row.append(head);
    if(e.descricao)row.append(create("p",null,e.descricao));
    row.append(create("small",null,"Responsável: "+(e.responsavel||"A definir")+" • Previsto: "+(e.previstoMinutos||0)+" min"));
    const items=create("div","at-flow-checks");const checks=[];
    (e.checklist||[]).forEach(item=>{const label=create("label");const input=create("input");input.type="checkbox";input.checked=!!item.feito;input.disabled=!editar||e.status==="Concluída";checks.push(input);label.append(input,document.createTextNode(" "+item.nome+(item.obrigatorio?" *":"")));items.append(label);});
    row.append(items);
    const notes=create("textarea");notes.placeholder="Observações ou motivo da pausa";notes.rows=2;notes.disabled=!editar||e.status==="Concluída";row.append(notes);
    const foto=create("select");foto.append(new Option("Sem foto",""));(c.anexos||[]).filter(a=>a.mime?.startsWith("image/")).forEach(a=>foto.append(new Option(a.legenda||a.nome,a.id)));foto.disabled=!editar||e.status==="Concluída";
    const photoLabel=create("label",null,"Evidência fotográfica");photoLabel.append(foto);row.append(photoLabel);
    const cmds={Pendente:["Iniciar"],"Em execução":["Pausar","Concluir"],Pausada:["Retomar"]}[e.status]||[];
    const cmdsbox=create("div","actions");
    if(editar)for(const cmd of cmds)cmdsbox.append(btn(cmd,async()=>{await send({acao:"executar",etapaId:e.id,comando:cmd,checklist:checks.map(x=>x.checked),observacao:notes.value,fotoId:foto.value||null},flow);}));
    row.append(cmdsbox);tests.append(row);
  }
  const os=create("section","at-flow-os");os.append(create("h4",null,"⚒ Ordens de Serviço vinculadas"));content.append(os);
  if(flow.os.length)for(const linked of flow.os){const item=create("div","at-flow-row");item.append(create("strong",null,"OS RX-"+String(linked.id).padStart(6,"0")),create("span","pill",linked.fase));item.append(btn("Abrir OS",()=>location.assign("/colaborador/painel/oficial/?os="+linked.id)));os.append(item);}
  else os.append(create("p",null,"Nenhuma OS vinculada. Se o reparo for necessário, abra uma OS diretamente deste chamado."));
  if(editar&&flow.recebido&&flow.avaliado)os.append(btn("Abrir / consultar OS deste chamado",()=>location.assign("/colaborador/oficina/index.html?chamado="+c.id),"orange"));
  if(flow.os.some(x=>!x.concluida))os.append(create("p","at-flow-alert","Há OS em andamento. A Assistência Técnica só poderá finalizar após a conclusão da OS."));
  if(flow.roteiro.iniciado&&flow.testesConcluidos&&flow.osConcluidas)os.append(create("p","at-flow-ok","Testes e OS concluídos. Faça o laudo final e finalize o atendimento."));
 }
 async function send(data,flow){
  await api("/chamados/"+c.id+"/fluxo","POST",{...data,chave:crypto.randomUUID(),versao:flow.versao});
  await refresh();
 }
 function configurar(flow){
  const section=modal("Configurar etapas de teste");
  const form=create("form");section.append(form);
  const seq=create("label");const cb=create("input");cb.type="checkbox";cb.checked=flow.roteiro.sequencial;seq.append(cb,document.createTextNode(" Execução sequencial"));form.append(seq);
  const entries=create("div");form.append(entries);
  const models=flow.roteiro.etapas.map(x=>({...x,checklist:x.checklist.map(c=>({...c}))}));
  function draw(){
   entries.replaceChildren();
   models.forEach((m,i)=>{
    const card=create("fieldset");card.append(create("legend",null,"Teste "+(i+1)));
    const input=(title,value,type="text")=>{const label=create("label",null,title),field=create("input");field.type=type;field.value=value||"";label.append(field);card.append(label);return field;};
    const name=input("Nome",m.nome),responsavel=input("Responsável",m.responsavel),duration=input("Minutos previstos",m.previstoMinutos,"number");
    const desc=create("textarea");desc.value=m.descricao||"";desc.rows=2;card.append(desc);
    const photo=create("label");const required=create("input");required.type="checkbox";required.checked=m.fotoObrigatoria;photo.append(required,document.createTextNode(" Foto obrigatória"));card.append(photo);
    const check=input("Checklist (um item por linha; * para obrigatório)",m.checklist.map(x=>(x.obrigatorio?"* ":"")+x.nome).join("\n"));
    const checklistArea=create("textarea");check.remove();const last=card.lastElementChild;last.append(checklistArea);checklistArea.value=m.checklist.map(x=>(x.obrigatorio?"* ":"")+x.nome).join("\n");checklistArea.rows=4;
    name.oninput=()=>m.nome=name.value;responsavel.oninput=()=>m.responsavel=responsavel.value;duration.oninput=()=>m.previstoMinutos=Number(duration.value);desc.oninput=()=>m.descricao=desc.value;required.onchange=()=>m.fotoObrigatoria=required.checked;
    checklistArea.oninput=()=>m.checklist=checklistArea.value.split(/\n/).filter(Boolean).map((s,i)=>({nome:s.replace(/^\*\s*/,"").trim(),obrigatorio:/^\*/.test(s),feito:m.checklist[i]?.feito||false}));
    card.append(btn("Remover etapa",()=>{models.splice(i,1);draw();}));entries.append(card);
   });
  }
  form.append(btn("+ Novo teste",()=>{models.push({nome:"",descricao:"",previstoMinutos:0,responsavel:"",fotoObrigatoria:false,checklist:[]});draw();}));
  const save=create("button","primary","Salvar roteiro");save.type="submit";form.append(save);
  form.onsubmit=async ev=>{ev.preventDefault();try{await send({acao:"configurar",sequencial:cb.checked,etapas:models},flow);document.querySelector("#modal")?.close();}catch(e){const warn=create("p","at-flow-alert",e.message);form.prepend(warn);}};
  draw();
 }
 render().catch(e=>{content.replaceChildren(create("p","at-flow-alert",e.message));});
}
