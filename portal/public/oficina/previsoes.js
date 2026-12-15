import {api,el,btn,campo,sel,tabela,moeda,aviso} from "./ui.js";
const q=id=>document.getElementById(id), fmt=n=>n==null?"A consultar":Number(n).toLocaleString("pt-BR",{maximumFractionDigits:4});
let rows=[], catalogo=[], acesso={}, selecionado=new URLSearchParams(location.search).get("pedido");
const ativo=r=>!r.convertida_em&&!r.arquivado&&r.status==="previsao_os";
const rotulo=r=>r.convertida_em?"Convertida":r.rascunho?"Recebimento iniciado":ativo(r)?(r.dados.modelo?"Aguardando equipamento":"A planejar"):"Inativa";
function listagem(){
  const termo=q("busca").value.toLowerCase().trim();
  const exibidos=rows.filter(r=>[r.numero,r.restaurante,r.dados.nome,r.cliente].join(" ").toLowerCase().includes(termo));
  q("lista").replaceChildren();
  tabela(q("lista"),["Pedido","Restaurante","Serviço previsto","Chegada prevista","Situação","Ação"],exibidos.map(r=>["#"+r.numero,r.restaurante,r.dados.nome||"A definir",r.dados.chegada||"A definir",rotulo(r),btn("Abrir",()=>detalhe(r))]));
  if(!exibidos.length)q("lista").append(el("p","Nenhuma previsão encontrada."));
}
function detalhe(r){
  selecionado=String(r.pedido);
  const p=q("detalhe"), d=r.dados;
  p.hidden=false;p.replaceChildren(el("h2","Pedido #"+r.numero+" · "+r.restaurante),el("p",r.descricao||""),el("p",rotulo(r),"muted"));
  const grid=el("div",null,"grid");p.append(grid);
  const serv=sel(grid,"Serviço previsto",[["","A definir"],...catalogo.map(m=>[m.id,m.nome])],d.modelo);
  if(d.modelo&&!catalogo.some(m=>String(m.id)===String(d.modelo)))serv.add(new Option(d.nome,d.modelo,true,true));
  const eq=campo(grid,"Equipamento","text",d.equipamento), chegada=campo(grid,"Previsão de chegada","date",d.chegada), ferr=campo(grid,"Máquinas e ferramentas","area",d.ferramentas), obs=campo(grid,"Observações","area",d.observacoes);
  const editar=acesso.receber&&ativo(r)&&!r.rascunho;
  for(const x of [serv,eq,chegada,ferr,obs])x.disabled=!editar;
  if(editar){
    const save=btn("Salvar planejamento",async()=>{
      await api("/previsoes/"+r.pedido,{modelo:serv.value||null,equipamento:eq.value,chegada:chegada.value,ferramentas:ferr.value,observacoes:obs.value});
      await carregar();aviso("Planejamento salvo.");
    },true);p.append(save);
    serv.onchange=()=>{aviso("Salve o planejamento para atualizar a composição do serviço.");};
  }
  const resumo=el("div",null,"grid");p.append(resumo);
  resumo.append(el("p","Tempo estimado: "+(d.minutos==null?"A definir":fmt(d.minutos/60)+" h")),el("p","Horas de equipe: "+fmt((d.atividades||[]).reduce((n,a)=>n+a.minutos*a.pessoas/60,0))+" h"));
  if(Object.hasOwn(d,"custo"))resumo.append(el("p","Custo estimado: "+moeda(d.custo)),el("p","Preço previsto: "+moeda(d.preco)));
  p.append(el("h2","Materiais previstos"));tabela(p,["Código","Material","Quantidade","Unidade"],(d.materiais||[]).map(m=>[m.codigo,m.nome,m.quantidade,m.unidade]));
  p.append(el("h2","Equipe prevista"));tabela(p,["Atividade","Função","Pessoas","Minutos"],(d.atividades||[]).map(a=>[a.atividade,a.funcao,a.pessoas,a.minutos]));
  const actions=el("div",null,"actions");p.append(actions);
  if(r.os||r.rascunho){const a=el("a",r.os?"Abrir OS oficial":"Continuar recebimento","action");a.href="ordens.html?os="+encodeURIComponent(r.os||r.rascunho);actions.append(a);}
  else if(acesso.receber&&ativo(r))actions.append(btn("Equipamento chegou · Abrir recebimento",()=>{
    if(!confirm("O equipamento chegou fisicamente à empresa? A previsão só será convertida após confirmar o recebimento com as evidências obrigatórias."))return;
    location.assign("ordens.html?pedido="+encodeURIComponent(r.pedido));
  },true));
  p.scrollIntoView({block:"nearest"});
}
async function carregar(){
  const a=await api("/acesso");acesso=a.acoes;
  const data=await api("/previsoes");
  rows=data.previsoes;
  if(acesso.receber)catalogo=await api("/previsoes/catalogo");
  const ativos=rows.filter(ativo);
  q("indicadores").replaceChildren();
  for(const [nome,n] of [["Previsões em aberto",ativos.length],["Serviços definidos",ativos.filter(r=>r.dados.modelo).length],["Itens com falta prevista",data.materiais.filter(m=>m.faltante>0).length],["Convertidas",rows.filter(r=>r.convertida_em).length]]){
    const x=el("section");x.append(el("span",nome),el("strong",n));q("indicadores").append(x);
  }
  listagem();q("demanda").replaceChildren();
  tabela(q("demanda"),["Material","Depósito","Demanda","Disponível","Falta"],data.materiais.map(m=>[m.nome,m.deposito,fmt(m.necessario)+" "+m.unidade,fmt(m.disponivel),fmt(m.faltante)]));
  if(!data.materiais.length)q("demanda").append(el("p","Selecione serviços com materiais cadastrados para calcular a demanda."));
  const r=rows.find(r=>String(r.pedido)===selecionado);if(r)detalhe(r);
}
q("busca").oninput=listagem;
carregar().catch(e=>aviso(e.message));
