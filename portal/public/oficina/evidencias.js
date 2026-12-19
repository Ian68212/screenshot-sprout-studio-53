export const ETR = "Evidência Técnica de Recebimento (ETR)";
export const COMPLEMENTAR_ETR = "Complementar";
export const fotoComplementarETR = f => f.categoria === COMPLEMENTAR_ETR && !f.item;
export const ETPM = "Evidência Técnica Pós-Manutenção (ETPM)";
export function roteiroComEvidencias(fases) {
  const lista = fases.filter(f => f !== ETPM);
  const teste = lista.indexOf("Em teste");
  lista.splice(teste >= 0 ? teste + 1 : lista.indexOf("Concluída"), 0, ETPM);
  return lista;
}

export const VISTAS_ETR=Object.freeze(["Capa","Cilindro interno","Cuba","Cilindro externo"]);
export function slotsETR(fotos=[]){
 const slots=VISTAS_ETR.map(()=>null),legadas=[];
 for(const f of fotos){if(f.categoria!==ETR||f.item)continue;const i=VISTAS_ETR.indexOf(f.legenda);if(i>=0){if(!slots[i])slots[i]=f;}else legadas.push(f);}
 for(const f of legadas){const i=slots.indexOf(null);if(i<0)break;slots[i]=f;}return slots;
}
export function pendenciasETR(fotos=[]){const slots=slotsETR(fotos);return VISTAS_ETR.filter((_,i)=>!slots[i]);}
