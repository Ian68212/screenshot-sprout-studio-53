const indices=[1,2,3,4,5];
const hora=v=>/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v)?v.slice(0,5):null;
export const diaSP=(agora=new Date())=>agora.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
export function jornadaDia(h,dia){
 const semana=(new Date(dia+"T12:00:00Z").getUTCDay()+6)%7;
 return h?.Dias?.find(d=>Number(d.DiaSemana)===semana);
}
export function situacao(row={},jornada){
 const entradas=indices.map(i=>hora(row["Entrada"+i])),saidas=indices.map(i=>hora(row["Saida"+i]));
 const ultima=indices.filter(i=>entradas[i-1]||saidas[i-1]).pop();
 const finalPrevisto=indices.filter(i=>hora(jornada?.["Saida"+i])).pop();
 const entrada=entradas.some(Boolean), retorno=Boolean(saidas[0]&&entradas[1]);
 let estado=null;
 if(ultima){
   if(!saidas[ultima-1])estado="presentes";
   else if(finalPrevisto && ultima>=finalPrevisto)estado="encerrados";
   else if(finalPrevisto && ultima===1)estado="almoco";
 }
 return {entrada,retorno,estado,incerto:Boolean(ultima&&!estado),primeira:entradas.find(Boolean),intervalo:finalPrevisto>1?saidas[0]:null,volta:retorno?entradas[1]:null,saida:estado==="encerrados"?saidas[ultima-1]:null};
}
export function faltaOficial(calc){
 const i=calc.Colunas?.findIndex(k=>/^faltas?\s*\(?dias?\)?$/i.test(k));
 if(i==null||i<0){
   const minutos=nome=>{
     const index=calc.Colunas?.findIndex(k=>String(k).trim().toLowerCase()===nome);
     const v=String(calc.Totais?.[index]??"").trim();
     const m=/^(\d+):([0-5]\d)$/.exec(v);
     return m?Number(m[1])*60+Number(m[2]):null;
   };
   const carga=minutos("carga"),faltas=minutos("faltas");
   if(carga==null||faltas==null)return null;
   return carga>0 && faltas>=carga;
 }
 const v=String(calc.Totais?.[i]??"").trim().replace(",",".");
 return /^\d+(\.\d+)?$/.test(v)?Number(v)>=1:null;
}
