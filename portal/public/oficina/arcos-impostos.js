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

function simularArcos(rows,mode,rates,policy){
 const service=rows.filter(x=>!x.produto);
 const data=estimarImpostosArcos(service,mode,"0");
 data.produtos=rows.length-service.length;
 const units=rates.map(r=>/^\d{1,3}([.,]\d{1,4})?$/.test(r)?Math.round(Number(r.replace(",","."))*10000):NaN);
 const total=units.reduce((a,b)=>a+b,0);
 if(!(total<=968000))return {...data,imposto:null,liquido:null,adicional:null,itens:[]};
 // Distribui os centavos residuais pelas maiores frações.
 const raw=units.map(u=>BigInt(data.base)*BigInt(u));
 const itens=raw.map(v=>Number(v/1000000n));
 const basico=Number((BigInt(data.base)*BigInt(total)+500000n)/1000000n);
 const ordem=raw.map((v,i)=>({i,resto:Number(v%1000000n)})).sort((a,b)=>b.resto-a.resto);
 const falta=basico-itens.reduce((a,b)=>a+b,0);
 for(let i=0;i<falta;i++)itens[ordem[i].i]++;
 const grupos=new Map();
 let reserva=policy==="reserva"?data.base:0;
 if(policy==="unico")grupos.set("Simulação",{valor:data.base,receita:data.base});
 if(policy==="trimestre")for(const x of service){
  const {base}=estimarImpostosArcos([x],mode,"0");
  if(!base)continue;
  if(!x.trimestre||!x.receitaTrimestre){reserva+=base;continue}
  const g=grupos.get(x.trimestre)||{valor:0,receita:x.receitaTrimestre};
  g.valor+=base;
  grupos.set(x.trimestre,g);
 }
 const parcelas=[];
 const extra=(valor,receita)=>{
  // 10% sobre o excedente de 32% da receita menos R$ 60 mil, em centavos.
  if(receita<=18750000)return 0;
  const den=1000n*BigInt(receita);
  return Number((BigInt(valor)*(32n*BigInt(receita)-600000000n)+den/2n)/den);
 };
 let adicional=Number((32n*BigInt(reserva)+500n)/1000n);
 if(reserva)parcelas.push(["Reserva de 3,2%",adicional]);
 for(const [nome,g] of grupos){
  const parte=extra(g.valor,g.receita);
  parcelas.push([nome+" · adicional proporcional",parte]);
  adicional+=parte;
 }
 const imposto=basico+adicional;
 return {...data,itens,parcelas,adicional,imposto,liquido:data.base-imposto};
}
