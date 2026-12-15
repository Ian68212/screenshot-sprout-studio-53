import {api,el,btn,modal,fecha,campo} from "./ui.js";

export function entregaAdministrativa(atualizar) {
  return async () => {
    const rows=await api("/entregas/administrativas/candidatas");
    const m=modal("Entrega sem assinatura");
    m.append(el("p","Registre uma entrega efetivamente confirmada. O histórico identifica o administrador e a justificativa. Nenhum termo assinado será criado."));
    const busca=campo(m,"Filtrar por OS, pedido ou destino");
    const lista=el("div");lista.style.cssText="max-height:32vh;overflow:auto;border:1px solid #b9c8d8;padding:8px;border-radius:8px";
    const selecionadas=new Set(), checks=new Map();
    const contador=el("p");const contar=()=>contador.textContent=selecionadas.size+" OS selecionada(s)";
    const todos=btn("Selecionar resultados filtrados",()=>{
      for(const o of rows)if(visivel(o)){selecionadas.add(o.id);checks.get(o.id).checked=true;}contar();
    });
    const limpar=btn("Limpar seleção",()=>{selecionadas.clear();for(const c of checks.values())c.checked=false;contar();});
    function rotulo(o){return "OS RX-"+String(o.id).padStart(6,"0")+" · "+[o.pedido,o.destino,o.equipamento,o.fase].filter(Boolean).join(" · ");}
    function visivel(o){return rotulo(o).toLocaleLowerCase("pt-BR").includes(busca.value.toLocaleLowerCase("pt-BR").trim());}
    function render(){
      lista.replaceChildren();checks.clear();
      for(const o of rows){
        const l=el("label");l.style.cssText="display:flex;gap:8px;align-items:center;padding:6px";
        const c=el("input");c.type="checkbox";c.checked=selecionadas.has(o.id);checks.set(o.id,c);
        c.onchange=()=>{if(c.checked)selecionadas.add(o.id);else selecionadas.delete(o.id);contar();};
        l.append(c,el("span",rotulo(o)));l.hidden=!visivel(o);if(l.hidden)l.style.display="none";lista.append(l);
      }
      if(!rows.length)lista.append(el("p","Nenhuma OS elegível."));
      contar();
    }
    busca.oninput=render;m.append(todos,limpar,lista,contador);
    const motivo=campo(m,"Justificativa e origem da confirmação","area");
    motivo.placeholder="Ex.: Entrega confirmada pela equipe responsável, conforme conferência interna.";
    const label=el("label");const confirmar=el("input");confirmar.type="checkbox";
    label.append(confirmar,document.createTextNode(" Confirmo que todos os equipamentos selecionados foram efetivamente entregues, sem termo assinado disponível."));
    const resultado=el("div");resultado.setAttribute("role","status");
    const salvar=btn("Registrar entrega sem assinatura",async()=>{
      if(!confirmar.checked||motivo.value.trim().length<10||!selecionadas.size||selecionadas.size>100)
        throw Error("Selecione até 100 OS, informe a justificativa e confirme a entrega.");
      const itens=rows.filter(o=>selecionadas.has(o.id)).map(({id,versao})=>({id,versao}));
      const r=await api("/entregas/administrativas",{itens,motivo:motivo.value,confirmar:true});
      resultado.replaceChildren(...r.resultados.map(x=>el("p","OS "+x.id+" · "+x.situacao+(x.erro?" · "+x.erro:""))));
      salvar.disabled=true;confirmar.disabled=true;
      await atualizar();
    },true);
    m.append(label,salvar,resultado);render();
  };
}
