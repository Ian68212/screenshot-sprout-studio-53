export function relatorioOficial(calculo) {
  const { Colunas, Totais, Linhas } = calculo ?? {};
  if (!Array.isArray(Colunas) || !Array.isArray(Totais) || !Array.isArray(Linhas) ||
      !Colunas.length || Totais.length !== Colunas.length) throw Error("Cálculo oficial incompleto");
  const linhas = Linhas.map(linha => {
    if (!Array.isArray(linha.Value) || linha.Value.length !== Colunas.length) throw Error("Linha de cálculo incompleta");
    return linha.Value;
  });
  return { colunas: Colunas, totais: Totais, linhas };
}

export function somarDuracoes(registros) {
  const soma = new Map();
  for (const registro of registros) {
    registro.colunas.forEach((coluna, i) => {
      const valor = String(registro.totais[i] ?? "").trim();
      if (!valor) return;
      const horas = /^(-?)(\d+):([0-5]\d)$/.exec(valor);
      const anterior = soma.get(coluna);
      if (anterior === null) return;
      soma.set(coluna, horas ? (anterior || 0) + (horas[1] ? -1 : 1) *
        (Number(horas[2]) * 60 + Number(horas[3])) : null);
    });
  }
  return Array.from(soma).filter(([, valor]) => valor !== null).map(([nome, minutos]) => ({
    nome, valor: (minutos < 0 ? "-" : "") + Math.floor(Math.abs(minutos) / 60) + ":" +
      String(Math.abs(minutos) % 60).padStart(2, "0")
  }));
}
