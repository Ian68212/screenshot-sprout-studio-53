const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

export function diaDaChegada(horario) {
  const data = horario ? new Date(horario) : new Date();
  return calendario.format(data);
}

export function somarDiasCorridos(dia, dias) {
  if (!Number.isSafeInteger(dias) || dias < 0) return "";
  const data = new Date(dia + "T12:00:00Z");
  data.setUTCDate(data.getUTCDate() + dias);
  const resultado = data.toJSON()?.slice(0, 10) || "";
  return /^\d{4}-\d{2}-\d{2}$/.test(resultado) ? resultado : "";
}
