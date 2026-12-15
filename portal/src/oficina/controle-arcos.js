const json=v=>typeof v==="string"?JSON.parse(v):v||{};
export const hojeArcos=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export function dataISO(v){
  const s=String(v||"").slice(0,10),d=new Date(s+"T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:"";
}
export function maisDias(data,dias){
  if(!dataISO(data))return "";
  const d=new Date(data+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+dias);return d.toISOString().slice(0,10);
}
const validDates=xs=>[...new Set(xs.map(dataISO).filter(Boolean))].sort();
const cents=v=>{const n=Number(v);return Number.isSafeInteger(n)&&n>=0?n:0;};
export function formatarCnpj(v){
  const s=String(v||"").replace(/\D/g,"");
  return s.length===14?s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,"$1.$2.$3/$4-$5"):String(v||"");
}
// One row per OS. When there is more than one invoice, keep all numbers and
// dates together, so the total is not duplicated. Use actual open-title dates.
export function controleDaOrdem({dados,ordem,documentos,titulos,ultimoOrcamento,hoje=hojeArcos()}){
  // A OS importada pode ter o restaurante cadastrado antes da confirmação do destino.
  const dest=dados.destino||dados.destinoPreparado||{};
  const notas=documentos.filter(x=>["NF-e","NFS-e"].includes(x.tipo)&&x.estado==="Autorizado").map(x=>json(x.dados));
  const numeros=[...new Set(notas.map(n=>String(n.numero||"").trim()).filter(Boolean))];
  const emissoes=validDates(notas.map(n=>n.data));
  const ativos=titulos.filter(t=>!t.revisar&&t.situacao!=="Cancelada");
  const abertos=ativos.filter(t=>t.saldo>0);
  const vencFinanceiro=validDates(ativos.map(t=>t.vencimento));
  const vencNotas=validDates(notas.flatMap(n=>Array.isArray(n.parcelas)&&n.parcelas.some(p=>dataISO(p.data))?n.parcelas.map(p=>p.data):[maisDias(dataISO(n.data),45)]));
  const vencimentos=vencFinanceiro.length?vencFinanceiro:vencNotas;
  const recusado=ultimoOrcamento&&["Recusado","Reprovado","Cancelado"].includes(ultimoOrcamento.situacao);
  const previstos=ultimoOrcamento&&!["Recusado","Reprovado","Cancelado"].includes(ultimoOrcamento.situacao)?cents(ultimoOrcamento.preco):0;
  const totalNotas=notas.reduce((n,x)=>n+cents(x.total),0);
  const valor=notas.length&&totalNotas>0?totalNotas:ativos.length?cents(ordem.value):recusado?0:previstos||cents(dados.precoFinal);
  const vencAbertos=validDates(abertos.map(t=>t.vencimento));
  const vencStatus=ativos.length?vencAbertos:vencimentos;
  const atraso=vencStatus.some(v=>v<hoje),hojeVence=vencStatus.includes(hoje);
  let status;
  if(ordem.conferir||titulos.some(t=>t.revisar)||notas.some(n=>n.destinatario&&dest.documento&&String(n.destinatario).replace(/\D/g,"")!==String(dest.documento).replace(/\D/g,"")))status="CONFERIR";
  else if(ativos.length&&!abertos.length&&ordem.paid>0&&ordem.paid>=valor)status="PAGA";
  else if(atraso)status=ordem.paid>0?"VENCIDA (PARCIAL)":"VENCIDA";
  else if(hojeVence)status="VENCE HOJE";
  else if(ordem.paid>0)status="PARCIAL";
  else if(vencStatus.length)status="A VENCER";
  else status=notas.length?"SEM PREVISÃO":"SEM NOTA FISCAL";
  return {cnpjRestaurante:formatarCnpj(dest.documento||""),sigla:dest.sigla||"",pedido:dest.pedido?.numero||ordem.order||"",nota:numeros.join(", ")||(notas.length?"Nota fiscal emitida (número não registrado)":"Nota fiscal não emitida"),emissoes,vencimentos,valor,status};
}
