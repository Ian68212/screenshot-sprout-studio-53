// Decide only from confirmed Secullum snapshots. Missing/ambiguous data never resolves an occurrence.
export const motivoAutomatico="Regularização confirmada nas marcações e cálculos da Secullum.";
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const hour=v=>/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(String(v??"").trim());
const text=v=>String(v??"").trim();
const duration=v=>{const m=/^(\d+):([0-5]\d)$/.exec(text(v));return m?Number(m[1])*60+Number(m[2]):null;};
export function fontesRecentes({inicio,fim,marcacoesAte,calculadoAte,marcacoesEm,calculosEm,agora=Date.now()}){
 return validDate(inicio)&&validDate(fim)&&inicio<=fim&&validDate(marcacoesAte)&&marcacoesAte>=fim&&calculadoAte===fim&&[marcacoesEm,calculosEm].every(v=>Number.isFinite(v)&&v>0&&agora-v>=0&&agora-v<300000);
}
export function avaliarPendencias({inicio,fim,hoje,marcacoes,calculo}){
 const result=[];
 if(!validDate(inicio)||!validDate(fim)||!validDate(hoje)||!Array.isArray(marcacoes)||!Array.isArray(calculo?.Linhas)||!Array.isArray(calculo?.Colunas))return result;
 const cols=calculo.Colunas.map(c=>text(c).toLowerCase()),faltas=cols.indexOf("faltas"),carga=cols.indexOf("carga");
 const marks=new Map(),daily=new Map();
 const covered=d=>validDate(d)&&d>=inicio&&d<=fim&&d<hoje;
 for(const m of marcacoes){if(!covered(m.dia))continue;marks.set(m.dia,marks.has(m.dia)?null:m.pares);}
 for(const l of calculo.Linhas){const d=String(l?.Key??"").slice(0,10);if(!covered(d))continue;daily.set(d,daily.has(d)?null:l.Value);}
 for(const d of new Set([...marks.keys(),...daily.keys()])){
  const pairs=marks.get(d),values=daily.get(d);
  if(marks.has(d)&&(!Array.isArray(pairs)||pairs.length!==5||pairs.some(p=>!Array.isArray(p)||p.length!==2)))continue;
  const flat=pairs?.flat()||[],hasHour=flat.some(hour),hasContent=flat.some(v=>text(v)),allHoursOrBlank=flat.every(v=>!text(v)||hour(v));
  const incomplete=pairs?.some(([a,b])=>hour(a)!==hour(b));
  // Justification codes are not interpreted as proof of regularization.
  if(hasHour&&allHoursOrBlank&&incomplete)result.push({dia:d,tipo:"ajuste",pendente:true});
  const hasDaily=Array.isArray(values);
  if(hasDaily&&faltas>=0&&duration(values[faltas])>0&&!hasContent)result.push({dia:d,tipo:"ausencia",pendente:true});
  if(!hasDaily)continue;
  const complete=hasHour&&allHoursOrBlank&&!incomplete;
  // A complete set of punches resolves missing-punch occurrences, not the hour balance.
  if(complete)result.push({dia:d,tipo:"ajuste",pendente:false});
  // Absences require explicit zero absences, plus complete punches or zero scheduled workload.
  if(faltas>=0&&duration(values[faltas])===0&&(complete||(!hasContent&&carga>=0&&duration(values[carga])===0)))result.push({dia:d,tipo:"ausencia",pendente:false});
 }
 return result;
}
export function transicaoAutomatica(atual,pendente){
 if(!atual)return pendente?"inserir":null;
 if(!pendente&&atual.estado==="pendente")return "concluir";
 if(pendente&&atual.estado==="concluido"&&atual.autor_id==null&&atual.motivo===motivoAutomatico)return "reabrir";
 return null;
}
