import { acao, btn, campo, el, fecha, modal } from "./ui.js";

export function confirmarRetorno(o, fase, nome, atualizar) {
  const m = modal("Voltar para " + nome);
  if (o.fase === "Entregue")
    m.append(el("p", "A entrega registrada será reaberta. O registro anterior fica no histórico."));
  const motivo = campo(m, "Motivo do retorno", "area");
  motivo.maxLength = 500;
  m.append(
    btn(
      "Confirmar retorno",
      async () => {
        if (!motivo.value.trim()) throw Error("Informe o motivo do retorno de etapa.");
        await acao(o.id, "reabrir-etapa", { fase, motivo: motivo.value.trim(), versao: o.versao });
        fecha();
        await atualizar(o.id);
      },
      true,
    ),
  );
}
