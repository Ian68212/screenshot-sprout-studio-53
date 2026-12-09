export function centavos(valor){
  const s=String(valor??"").trim();
  if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s))return null;
  const [real,fracao=""]=s.replaceAll(".","").split(",");
  const n=Number(real)*100+Number(fracao.padEnd(2,"0"));
  return Number.isSafeInteger(n)?n:null;
}
const decimal=n=>Math.floor(n/100)+","+String(n%100).padStart(2,"0");
export function prepararBaixa(modulo,colunas,dados,valor,data,conta,colunasCaixa){
  const pago=modulo==="contas_pagar";
  if(!pago&&modulo!=="contas_receber")return null;
  const get=k=>dados[colunas.indexOf(k)],valorLiquidado=pago?"Valor pago":"Valor recebido";
  const obrigatorios=["Situação","Valor documento",valorLiquidado,"Data liquidação","Conta financeira"];
  if(obrigatorios.some(k=>!colunas.includes(k)) || !["aberto","parcial"].includes(get("Situação")) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data || "") || new Date(data+"T12:00:00Z").toJSON()?.slice(0,10)!==data ||
    typeof conta!=="string" || !conta.trim() || conta.length>120)return null;
  const total=centavos(get("Valor documento")),anterior=centavos(get(valorLiquidado)||"0"),valorBaixa=centavos(valor);
  if(total===null||anterior===null||!valorBaixa||valorBaixa>total-anterior)return null;
  const liquidado=anterior+valorBaixa;
  const dataBR=data.split("-").reverse().join("/");
  const valores={ [valorLiquidado]:decimal(liquidado),"Situação":liquidado===total?"pago":"parcial",
    "Data liquidação":dataBR,"Conta financeira":conta.trim() };
  const lancamento={Data:dataBR,Cliente:get(pago?"Fornecedor":"Cliente"),Categoria:get("Categoria"),
    "Histórico":(pago?"Pagamento":"Recebimento")+" · "+(get("Número documento")||"")+" · "+conta.trim(),Tipo:pago?"D":"C",Valor:decimal(valorBaixa)};
  if(!["Data","Tipo","Valor","Histórico"].every(k=>colunasCaixa.includes(k)))return null;
  return {dados:colunas.map((k,i)=>valores[k]??dados[i]),caixa:colunasCaixa.map(k=>lancamento[k]||"")};
}
