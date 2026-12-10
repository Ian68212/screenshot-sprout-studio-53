import { dia, falhar } from "./base.js";
import { diaDaChegada, somarDiasCorridos } from "../../public/oficina/calendario-coleta.js";

export function atualizarPrazo(dados, pedido, chegada) {
  if (pedido.prazoDias != null) {
    const previsao = somarDiasCorridos(diaDaChegada(chegada), pedido.prazoDias);
    if (!previsao) falhar(422, "Informe um prazo válido em dias corridos.");
    dados.prazo = previsao;
    dados.prazoDias = pedido.prazoDias;
  } else if (pedido.prazo != null) {
    if (pedido.prazo !== dados.prazo || Object.hasOwn(pedido, "prazoDias")) delete dados.prazoDias;
    dados.prazo = pedido.prazo === "" ? "" : dia(pedido.prazo);
  }
}
