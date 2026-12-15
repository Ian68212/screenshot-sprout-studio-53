// Previsão informativa até existir um título financeiro. Valores em centavos.
export function projetarRecebimento({financeiroPermitido,titulos,financeiro,orcamento,fase}) {
  const preco=Number(orcamento?.preco);
  const previsaoServico=financeiroPermitido && !titulos.some(t=>t.revisar || t.situacao!=="Cancelada") && !financeiro.conferir &&
    orcamento?.situacao==="Aprovado" && !["Cancelada","Cancelado"].includes(fase) &&
    Number.isSafeInteger(preco) && preco>0 ? preco : 0;
  return {previsaoServico,saldoProjetado:financeiro.saldo+previsaoServico,
    valorProjetado:financeiro.value+previsaoServico};
}
