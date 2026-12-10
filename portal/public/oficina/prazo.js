import { diaDaChegada, somarDiasCorridos } from "./calendario-coleta.js";
import { campo, el } from "./ui.js";

export function camposPrazo(parent, ordem) {
  const box = el("div", null, "campos-prazo");
  parent.append(box);
  const dias = campo(box, "Prazo em dias corridos", "number", ordem.dados.prazoDias);
  dias.min = "0";
  dias.step = "1";
  const data = campo(box, "Previsão para coleta", "date", ordem.dados.prazo);
  const calcular = () => {
    if (dias.value === "" && !dias.validity.badInput) {
      data.value = "";
      return;
    }
    data.value = dias.validity.valid
      ? somarDiasCorridos(diaDaChegada(ordem.recebidoEm), dias.valueAsNumber)
      : "";
  };
  dias.addEventListener("input", calcular);
  data.addEventListener("input", () => {
    dias.value = "";
  });
  if (dias.value !== "") calcular();
  return {
    box,
    valores() {
      if (!dias.validity.valid || (dias.value !== "" && !data.value))
        throw Error("Informe um prazo válido em dias corridos.");
      return { prazoDias: dias.value === "" ? null : dias.valueAsNumber, prazo: data.value };
    },
  };
}
