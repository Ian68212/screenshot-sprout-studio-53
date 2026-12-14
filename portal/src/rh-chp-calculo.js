// Valores monetários em centavos; taxas em pontos-base (100 = 1%).
export function calcularCHP(dados) {
  const inteiro=(v,n)=>{if(!Number.isSafeInteger(v)||v<0||v>100000000000)throw Object.assign(new Error(n+" inválido"),{status:422});return v;};
  if(!dados||typeof dados!=="object"||Array.isArray(dados))throw Object.assign(new Error("Composição inválida"),{status:422});
  const salario=dados.salario_centavos==null?null:inteiro(dados.salario_centavos,"Salário");
  const minutos=dados.minutos_produtivos==null?null:inteiro(dados.minutos_produtivos,"Minutos produtivos");
  const grupos=["remuneracao","encargos","provisoes","beneficios"];
  const totais={remuneracao:salario??0,encargos:0,provisoes:0,beneficios:0};
  const itens={};
  for(const grupo of grupos){
    const lista=dados[grupo]??[];
    if(!Array.isArray(lista)||lista.length>100)throw Object.assign(new Error("Itens inválidos"),{status:422});
    itens[grupo]=lista.map(x=>{
      if(!x||typeof x.nome!=="string"||!x.nome.trim()||x.nome.length>150)throw Object.assign(new Error("Descrição inválida"),{status:422});
      const valor=inteiro(x.centavos,"Valor");
      const desconto=inteiro(x.participacao_centavos??0,"Participação");
      if(desconto>valor)throw Object.assign(new Error("Participação maior que custo"),{status:422});
      const periodicidade=x.periodicidade??"mensal";
      if(!["mensal","anual"].includes(periodicidade))throw Object.assign(new Error("Periodicidade inválida"),{status:422});
      const mensal=Math.round((valor-desconto)/(periodicidade==="anual"?12:1));
      totais[grupo]+=mensal;
      return {nome:x.nome.trim(),centavos:valor,participacao_centavos:desconto,periodicidade,mensal_centavos:mensal};
    });
  }
  const total=Object.values(totais).reduce((a,b)=>a+b,0);
  const status=salario===null||!minutos?"pendente":dados.validado===true?"configurado":"parcial";
  return {salario_centavos:salario,minutos_produtivos:minutos,validado:dados.validado===true,itens,totais,custo_mensal_centavos:salario===null?null:total,chp_centavos:status==="configurado"?Math.round(total*60/minutos):null,status};
}
