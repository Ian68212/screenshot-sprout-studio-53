import {api, acao, el, btn, fecha, raiz} from "./ui.js";
import {equipe} from "./processos.js?v=lote-3";
import {execucao} from "./ordem-execucao.js?v=lote-3";

const protocolo = id => "OS RX-" + String(id).padStart(6,"0");
export async function historicoLotes(painel, contexto, atualizar) {
  const lista = await api("/processos/lotes");
  if (!lista.length) return;
  const d = el("details");
  d.append(el("summary","Lotes iniciados"));
  for (const lote of lista) {
    const data = new Date(lote.criado).toLocaleString("pt-BR");
    d.append(btn([lote.etapa || "Execução",data,lote.maquinas+" OS"].join(" · "), async () => {
      const rows = await api("/processos/lotes/"+encodeURIComponent(lote.chave));
      if (!rows.length) throw Error("Lote indisponível.");
      const maquinas = rows.map(row=>({...row, registrado:true,itemId:JSON.parse(row.dados).id}));
      fecha(); await painelLote(lote.etapa,maquinas,contexto,atualizar,lote.chave);
    }));
  }
  painel.append(d);
}

export async function painelLote(etapa, maquinas, {g,usuario}, atualizar, chave = crypto.randomUUID()) {
  const pagina = el("section",null,"painel-lote");
  const cab = el("header"), titulo = el("div"), comandos = el("section",null,"lote-comandos");
  titulo.append(el("small","Execução em lote"),el("h1",etapa || "Acompanhamento da execução"));
  const aviso = document.querySelector("#aviso"), origemAviso = aviso.parentNode, depoisAviso = aviso.nextSibling;
  cab.append(titulo,btn("Voltar às ordens",async () => {
    origemAviso.insertBefore(aviso,depoisAviso); pagina.remove(); document.body.classList.remove("em-lote"); await atualizar();
  }));
  const resumo = el("p"), status = el("p"), grade = el("div",null,"lote-grade");
  const lista = el("nav"), detalhe = el("section",null,"lote-detalhe");
  status.setAttribute("role","status"); lista.setAttribute("aria-label","Máquinas do lote");
  grade.append(lista,detalhe); pagina.append(cab,resumo,comandos,aviso,status,grade);
  document.body.append(pagina); document.body.classList.add("em-lote");
  const registros = maquinas.map(os=>({...os}));
  let atual = registros[0];
  async function carregar(r) {
    try {
      const os = await api("/ordens/"+r.id);
      r.os = os;
      const itens = os.itens.filter(i=>r.itemId ? i.id==r.itemId : i.etapa===etapa);
      r.item = itens.length===1 ? itens[0] : null;
      r.erro = itens.length>1 ? "Há duas etapas com este nome." : "";
    } catch(e) { r.erro = e.message; r.os=null; r.item=null; }
  }
  function cartoes() {
    lista.replaceChildren();
    let concluidas=0, ativas=0;
    for (const r of registros) {
      const i = r.item, os=r.os;
      if (i?.situacao==="Concluído") concluidas++;
      if (i?.situacao==="Em execução") ativas++;
      const card=btn("",()=>{atual=r;cartoes();abrirDetalhe();});
      card.className="lote-card"; card.setAttribute("aria-pressed",String(r===atual));
      const fotos=os?.fotos.filter(f=>i && f.item==i.id) || [];
      const capa=fotos[0] || os?.fotos[0];
      if (capa) {
        const img=el("img");img.alt="";img.loading="lazy";img.src=raiz+"/ordens/"+r.id+"/fotos/"+capa.id;card.append(img);
      }
      const texto=el("div");
      texto.append(el("strong",[protocolo(r.id),r.sigla].filter(Boolean).join(" · ")),
        el("span",os?.dados.tipo || os?.dados.modelo || r.modelo || "Equipamento"),
        el("small",r.erro || i?.situacao || "Etapa ainda não iniciada"));
      if (i) {
        const passos=i.processo?.passos || [];
        texto.append(el("small",fotos.length+" fotos · "+passos.filter(p=>p.feito).length+"/"+passos.length+" passos"));
      }
      card.append(texto); lista.append(card);
    }
    resumo.textContent = registros.length+" máquinas · "+ativas+" em execução · "+concluidas+" concluídas";
  }
  function abrirDetalhe() {
    detalhe.replaceChildren(el("h2",[protocolo(atual.id),atual.sigla].filter(Boolean).join(" · ")));
    const r=atual;
    if (!r.os || !r.item) { detalhe.append(el("p",r.erro || "Inicie a etapa para registrar a execução desta máquina.")); return; }
    execucao(detalhe,r.os,{...g,executar:g.executar && r.os.fase==="Em execução"},usuario,async()=>{
      await carregar(r);cartoes();if(atual===r) abrirDetalhe();
    },r.item);
  }
  let ocupado=false;
  async function operar(acaoLote) {
    if (ocupado) return;
    ocupado=true; pagina.inert=true;
    try {
      for (const r of registros) {
        try { await acaoLote(r); await carregar(r); }
        catch(e) { await carregar(r); r.erro=e.message; }
      }
      cartoes(); abrirDetalhe();
      const erros=registros.filter(r=>r.erro);
      status.textContent=erros.length ? erros.map(r=>protocolo(r.id)+" · "+r.erro).join(" / ") : "Painel atualizado.";
    } finally {ocupado=false;pagina.inert=false;}
  }
  const grupo=el("div"), selecionar=equipe(grupo,[],"",true);
  comandos.append(btn("Iniciar / retomar lote",()=>operar(async r=>{
    if(r.item && ["Concluído","Dispensado"].includes(r.item.situacao)) return;
    if (r.registrado && r.item) {
      if (r.item.situacao==="Em execução") return;
      if (r.os.fase!=="Em execução") throw Error("A OS precisa estar em execução.");
      await acao(r.id,"item",{id:r.item.id,etapa:r.item.etapa,descricao:r.item.descricao,obs:r.item.obs,
        executor:r.item.executor || usuario,situacao:"Em execução",versao:r.os.versao});
      return;
    }
    const resultado=await acao(r.id,"iniciar-processo",{etapa:etapa || r.item?.etapa,chave});
    r.itemId=resultado.id;r.registrado=true;
  }),true),btn("Atualizar painel",()=>operar(async()=>{})));
  const equipes=el("details");equipes.append(el("summary","Equipe do lote"),grupo);
  equipes.append(btn("Aplicar equipe às máquinas",async()=>{
    const ids=selecionar().responsaveis;
    if(!ids?.length) {status.textContent="Selecione os responsáveis do lote.";return;}
    await operar(async r=>{
      if(!r.item) throw Error("Inicie a etapa antes de atribuir a equipe.");
      await acao(r.id,"equipe-processo",{id:r.item.id,versao:r.os.versao,responsaveis:ids});
    });
  })); comandos.append(equipes);
  await operar(async()=>{});
}
