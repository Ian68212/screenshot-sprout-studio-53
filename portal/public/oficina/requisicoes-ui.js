import { el,btn,api,acao,campo,sel,tabela } from "./ui.js";
export async function montarRequisicoes(p,o,g,refresh){
 p.replaceChildren(el("h3","Solicitações ao almoxarifado"));
 if(!g.executar&&!g.estoque){p.append(el("p","Consulta restrita."));return;}
 const lista=el("div"), erro=el("p");erro.setAttribute("role","status");
 const form=el("div");form.style.cssText="display:grid;gap:5px";
 p.append(form,erro,lista);
 if(g.executar&&!["Rascunho","Concluída","Entregue"].includes(o.fase)){
 const etapas=o.itens.filter(i=>!["Concluído","Dispensado"].includes(i.situacao));
 if(etapas.length){
 const etapa=sel(form,"Etapa",etapas.map(i=>[i.id,i.etapa]),new URL(location.href).searchParams.get("item")||etapas[0].id);
 if(!etapa.value)etapa.selectedIndex=0;
 const tipo=sel(form,"Tipo",["Previsto","Adicional"]);
 const busca=campo(form,"Buscar material por nome ou código");
 const material=sel(form,"Material / depósito",[]);
 form.append(btn("Consultar estoque",async()=>{const rows=await api("/materiais?busca="+encodeURIComponent(busca.value));material.replaceChildren();for(const m of rows)material.add(new Option(m.nome+" · "+m.deposito+" · livre "+(m.livre??"—"),m.id));if(!rows.length)erro.textContent="Nenhum material encontrado.";}));
 const qtd=campo(form,"Quantidade","text","1"),motivo=campo(form,"Justificativa (obrigatória para adicional)","area");
 form.append(btn("Enviar ao almoxarifado",async()=>{if(!material.value)throw Error("Selecione um material.");await acao(o.id,"solicitar-material",{item:etapa.value,estoque:material.value,tipo:tipo.value,quantidade:qtd.value,motivo:motivo.value});await refresh();},true));
 }
 }
 async function atualizar(){if(!p.isConnected)return;try{const rows=await api("/ordens/"+o.id+"/requisicoes-materiais");lista.replaceChildren();const n=rows.filter(r=>r.estado==="Pronto para retirada").length;if(n)lista.append(el("p",n+" solicitação(ões) disponível(is) para retirada.","tag concluida"));tabela(lista,["RMP / etapa","Material","Qtd.","Tipo","Situação"],rows.map(r=>[r.id+" · "+(r.etapa||""),r.material+" · "+r.deposito,Number(r.quantidade)/10000+" "+r.unidade,r.tipo,r.estado]));erro.textContent="";}catch(e){erro.textContent=e.message;}}
 await atualizar();const timer=setInterval(()=>{if(!p.isConnected){clearInterval(timer);return;}if(!document.hidden)atualizar();},15000);
}
