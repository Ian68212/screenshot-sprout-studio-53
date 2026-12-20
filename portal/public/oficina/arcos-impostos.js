"use strict";
function estimarImpostosArcos(rows,mode,rate){
 const valid=/^\d{1,3}([.,]\d{1,4})?$/.test(rate.trim());
 const units=valid?Math.round(Number(rate.replace(",","."))*10000):NaN;
 let base=0,comNota=0,previsao=0,count=0,revisar=0;
 for(const x of rows){
  if(mode==="emitida"&&!x.emitida)continue;
  const valor=mode==="saldo"?x.saldo:x.valor;
  if(x.conferir||!Number.isSafeInteger(valor)||valor<0){revisar++;continue}
  base+=valor;
  if(x.emitida)comNota+=valor;
  if(!x.emitida)previsao+=x.previsao;
  count++;
 }
 const imposto=units>=0&&units<=1000000?Number((BigInt(base)*BigInt(units)+500000n)/1000000n):null;
 return {base,comNota,previsao,count,revisar,imposto,liquido:imposto===null?null:base-imposto};
}
