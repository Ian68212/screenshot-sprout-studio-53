export const termo = "Declaro que recebi gratuitamente os EPIs registrados nesta ficha e fui orientado(a) quanto à finalidade, uso correto, limitações de proteção, conservação, higienização e guarda. Comprometo-me a utilizá-los conforme orientação e procedimentos de segurança, comunicar danos, perda, extravio ou condição imprópria para uso e solicitar substituição quando necessário. A empresa manterá os registros de fornecimento e providenciará orientação, manutenção e substituição conforme aplicável e legislação vigente. Eventual responsabilização ou desconto observará a legislação aplicável e a apuração das circunstâncias, não sendo este termo autorização automática para desconto salarial.";
export const motivos = ["Primeira entrega", "Substituição por desgaste ou dano", "Perda/extravio", "Mudança de atividade", "Reposição", "Entrega complementar", "Correção de registro"];
export const situacoes = {assinatura_excluida:"Assinatura excluída",rascunho:"Rascunho", pendente:"Aguardando assinatura", assinado:"Assinado", contestado:"Contestado", cancelado:"Cancelado", substituido:"Substituído"};
export function validarTraco(tracos) {
  if (!Array.isArray(tracos) || !tracos.length || tracos.length > 100) return false;
  let pontos = 0, comprimento = 0;
  for (const linha of tracos) {
    if (!Array.isArray(linha) || !linha.length || (pontos += linha.length) > 4500) return false;
    for (const [i, ponto] of linha.entries()) {
      if (!Array.isArray(ponto) || ponto.length !== 2 || ponto.some(n => !Number.isInteger(n) || n < 0 || n > 1000)) return false;
      if (i) comprimento += Math.hypot(ponto[0]-linha[i-1][0], ponto[1]-linha[i-1][1]);
    }
  }
  return comprimento >= 12;
}
