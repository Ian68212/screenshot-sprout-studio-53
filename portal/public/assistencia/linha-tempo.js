// Linha do tempo superior e interativa da Assistência Técnica.
const phases=[
 ["Solicitação",["abertura"],["Chamado recebido","Triagem","Identificação pendente","Reaberto"],null],
 ["Recebimento",["recebimento"],["Equipamento recebido"],"recebimento"],
 ["Avaliação",["diagnostico","garantia","qualidade","fluxo_at"],["Em análise técnica","Em diagnóstico","Em análise de garantia","Em teste de qualidade"],"diagnostico"],
 ["Orçamento",["orcamento"],["Aguardando orçamento"],"orcamento"],
 ["Aprovação",["aprovacao"],["Aguardando aprovação"],"aprovacao"],
 ["Ordem de Serviço",["os","atividade"],["Manutenção programada","Em manutenção"],"os"],
 ["Conclusão",["final"],["Concluído"],"final"],
 ["Entrega",["expedicao"],["Equipamento expedido"],"expedicao"],
];
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined&&text!==null)el.textContent=text;if(cls)el.className=cls;return el;};
const date=s=>s?new Date(s).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}):"—";
const printable=x=>typeof x==="string"||typeof x==="number"?String(x):"";
const registros=(c,p)=>c.registros.filter(x=>p[1].includes(x.tipo));
export function linhaTempoSuperior(c,area,{btn,link,registrar,abrirOS,selecionarAba,abrirTestes,editar,laudos,orcamentos}){
 const box=node("section",null,"box at-timeline-top"),head=node("div",null,"at-timeline-head"),track=node("div",null,"timeline at-timeline-interactive"),detail=node("div",null,"at-timeline-detail");
 head.append(node("h3","Linha do tempo do atendimento"),node("small","Clique em qualquer etapa para visualizar os registros ou continuar o atendimento."));
 let active=null;
 const notes=btn("Anotações",()=>open("notas"),"at-timeline-notes");head.append(notes);
 track.setAttribute("role","group");track.setAttribute("aria-label","Etapas do atendimento");
 detail.hidden=true;box.append(head,track,detail);area.append(box);
 function renderTrack(){
  track.replaceChildren();
  phases.forEach((p,i)=>{
   const record=(p[0]==="Avaliação"?c.registros.find(x=>x.tipo==="diagnostico"):registros(c,p)[0])||c.registros.find(x=>p[2].includes(x.dados?.transicao?.status));
   const current=p[2].includes(c.status),done=!!record&&!current;
   const b=btn("",()=>open(i),"step at-timeline-step"+(current?" now":done?" done":""));
   b.setAttribute("aria-pressed",String(active===i));
   b.setAttribute("aria-label",p[0]+": "+(current?"etapa atual":record?"registro disponível":"pendente")+". Clique para acessar.");
   b.append(node("i",current?"●":record?"✓":"·"),node("span",p[0]));
   if(record)b.append(node("small",date(record.criado_em)));
   track.append(b);
  });
  notes.setAttribute("aria-pressed",String(active==="notas"));
 }
 function showRecord(reg,container){
  const data=reg.dados||{},card=node("article",null,"at-timeline-record");
  card.append(node("strong",(reg.numero?reg.numero+" · ":"")+(reg.tipo==="nota"?"Anotação":reg.tipo)),node("small",date(reg.criado_em)+" · "+(reg.autor||"")));
  const list=node("dl",null,"at-timeline-data");
  for(const [key,value] of Object.entries(data)){
   if(["cabecalho","fotos","fotoCategorias","fotoLegendas","transicao","roteiro","chave"].includes(key)||!printable(value).trim())continue;
   list.append(node("dt",key.replace(/([A-Z])/g," $1")),node("dd",printable(value)));
  }
  if(list.children.length)card.append(list);
  if(Array.isArray(data.checklist)&&data.checklist.length){
   const checks=node("div",null,"at-timeline-checklist");checks.append(node("strong","Checklist registrado"));
   data.checklist.forEach(item=>checks.append(node("p",(item.resultado||"—")+" · "+item.item+(item.obs?" — "+item.obs:""))));
   card.append(checks);
  }
  if(reg.numero&&["recebimento","final","orcamento","garantia"].includes(reg.tipo))card.append(link("Visualizar documento","/colaborador/api/assistencia-tecnica/chamados/"+c.id+"/documentos/"+reg.id));
  container.append(card);
 }
 function open(key){
  if(key===1){
   active=key;renderTrack();detail.hidden=false;detail.replaceChildren();
   const title=node("div",null,"at-timeline-detail-head");
   title.append(node("h4","Recebimento"),btn("Fechar",()=>{active=null;detail.hidden=true;renderTrack();},"at-timeline-close"));detail.append(title);
   const ultimo=c.registros.find(r=>r.tipo==="recebimento");
   if(ultimo||(laudos&&!["Concluído","Cancelado"].includes(c.status)))detail.append(btn("Abrir laudo de recebimento",()=>registrar("recebimento"),"primary"));
   detail.append(node("p",ultimo?"Laudo emitido · "+(ultimo.numero||"")+" · "+date(ultimo.criado_em):"O laudo de recebimento ainda não foi emitido.","at-timeline-empty"));
   detail.scrollIntoView({block:"nearest",behavior:"smooth"});
   return;
  }
  if(key===2){
   active=key;renderTrack();detail.hidden=false;detail.replaceChildren();
   const title=node("div",null,"at-timeline-detail-head");
   title.append(node("h4","Avaliação"),btn("Fechar",()=>{active=null;detail.hidden=true;renderTrack();},"at-timeline-close"));detail.append(title);
   const ultimo=c.registros.find(r=>r.tipo==="diagnostico");
   if(editar&&!["Concluído","Cancelado"].includes(c.status))detail.append(btn("Abrir avaliação",()=>registrar("diagnostico"),"primary"));
   if(ultimo){detail.append(btn("Checklist e execução de testes",abrirTestes));if(editar&&!["Concluído","Cancelado"].includes(c.status))detail.append(btn("Registrar teste de qualidade",()=>registrar("qualidade")));}
   detail.append(node("p",ultimo?"Avaliação registrada · "+date(ultimo.dados?.atualizadoEm||ultimo.criado_em):"Nenhuma avaliação registrada nesta etapa.","at-timeline-empty"));
   detail.scrollIntoView({block:"nearest",behavior:"smooth"});return;
  }
  if(key===4){
   active=key;renderTrack();detail.hidden=false;detail.replaceChildren();
   const title=node("div",null,"at-timeline-detail-head");
   title.append(node("h4","Aprovação"),btn("Fechar",()=>{active=null;detail.hidden=true;renderTrack();},"at-timeline-close"));detail.append(title);
   const orcamento=c.registros.find(r=>r.tipo==="orcamento");
   const ultimo=c.registros.find(r=>r.tipo==="aprovacao"&&r.dados.orcamento===orcamento?.numero);
   if(orcamento&&orcamentos&&!["Concluído","Cancelado"].includes(c.status))detail.append(btn("Aprovação",()=>registrar("aprovacao"),"primary"));
   detail.append(node("p",ultimo?"Decisão registrada: "+ultimo.dados.resultado+" · "+date(ultimo.dados.atualizadoEm||ultimo.criado_em):orcamento?"Nenhuma decisão registrada para o orçamento vigente.":"Registre primeiro o orçamento.","at-timeline-empty"));
   detail.scrollIntoView({block:"nearest",behavior:"smooth"});return;
  }
  active=key;renderTrack();detail.hidden=false;detail.replaceChildren();
  const notesView=key==="notas",p=notesView?null:phases[key];
  const title=node("div",null,"at-timeline-detail-head");
  title.append(node("h4",notesView?"Anotações do chamado":p[0]),btn("Fechar",()=>{active=null;detail.hidden=true;renderTrack();},"at-timeline-close"));detail.append(title);
  const rows=notesView?c.registros.filter(r=>r.tipo==="nota"):registros(c,p);
  const openCase=!["Concluído","Cancelado"].includes(c.status);
  if(notesView){if(editar&&openCase)detail.append(btn("+ Registrar anotação",()=>registrar("nota"),"primary"));}
  else if(p[0]==="Ordem de Serviço"){
   detail.append(btn("Abrir / consultar OS vinculada",abrirOS,"primary"));
  }else if(p[0]==="Solicitação"){
   detail.append(node("p","Protocolo "+c.protocolo+" · "+c.empresa));
   const bloco=node("section",null,"at-solicitacao-relato");
   bloco.append(node("strong","Ocorrência · Relato do cliente"));
   bloco.append(node("p",c.dados?.problema||"Nenhum relato registrado."));
   detail.append(bloco);
  }else if(p[3]&&openCase&&(editar||p[3]==="final"&&laudos||p[3]==="orcamento"&&orcamentos)){
   detail.append(btn(rows.length?"Registrar novo documento ou revisão":"Abrir "+p[0].toLowerCase(),()=>registrar(p[3]),"primary"));
  }
  if(!rows.length)detail.append(node("p",notesView?"Nenhuma anotação registrada.":"Nenhum registro encontrado nesta etapa.","at-timeline-empty"));
  rows.slice(0,10).forEach(r=>showRecord(r,detail));
  detail.scrollIntoView({block:"nearest",behavior:"smooth"});
 }
 renderTrack();return {open};
}
