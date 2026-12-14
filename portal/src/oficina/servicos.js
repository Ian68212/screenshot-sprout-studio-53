import { falhar, numero, texto } from "./base.js";
export function calcularServico(b, previsto, preco) {
  const mao = b.maoObra ?? [];
  if (!Array.isArray(mao) || mao.length > 100) falhar(422,"Confira as atividades.");
  let minutos=0, maoObra=0;
  const atividades=mao.map(a=>{
    const atividade=texto(a.atividade,180), funcao=texto(a.funcao,100);
    const tempo=Number(a.minutos), pessoas=Number(a.pessoas ?? 1), hora=numero(a.hora ?? 0);
    if(!atividade||!funcao||!Number.isSafeInteger(tempo)||tempo<1||tempo>525600||!Number.isSafeInteger(pessoas)||pessoas<1||pessoas>100)falhar(422,"Confira atividade, função, duração e equipe.");
    const custo=Math.round(tempo*(a.tarifaEquipe===true?1:pessoas)*hora/60);minutos+=tempo;maoObra+=custo;
    return {atividade,funcao,minutos:tempo,pessoas,hora,custo,...(a.tarifaEquipe===true?{tarifaEquipe:true}:{})};
  });
  const operacional=numero(b.operacional??0), terceiros=numero(b.terceiros??0), imposto=numero(b.imposto??0), meta=numero(b.meta??0);
  if(imposto>10000||meta>10000||imposto+meta>=10000)falhar(422,"Confira impostos e margem desejada.");
  const custo=previsto===null?null:previsto+maoObra+operacional+terceiros;
  const tributos=Math.round(preco*imposto/10000), lucro=custo===null?null:preco-custo-tributos;
  return {categoria:texto(b.categoria,100),descricao:texto(b.descricao,2000),ativo:b.ativo!==false,preco,atividades,minutos,maoObra,operacional,terceiros,imposto,meta,materiais:previsto,custo,tributos,lucro,margem:lucro===null||!preco?null:lucro/preco*100,precoSugerido:custo===null?null:Math.ceil(custo/(1-(imposto+meta)/10000))};
}
export function entradaServico(d) {
  return {categoria:d.categoria,descricao:d.descricao,ativo:d.ativo,maoObra:(d.atividades||[]).map(a=>({...a,hora:(a.hora/100).toFixed(2)})),operacional:(d.operacional/100).toFixed(2),terceiros:(d.terceiros/100).toFixed(2),imposto:(d.imposto/100).toFixed(2),meta:(d.meta/100).toFixed(2)};
}
