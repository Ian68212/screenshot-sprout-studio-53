import { montarPainel } from "./rede-painel.js?v=rascunhos-rede-20261215";
const root = document.getElementById("painel");
const segredo = location.hash.slice(1);
if (!/^(?:[1-9]\d{0,15}\.)?[a-f0-9]{64}$/.test(segredo))
  root.textContent = "Abra o link de acesso fornecido pela Rodrinox.";
else
  montarPainel(root, async (params) => {
    const r = await fetch("/colaborador/api/acompanhamento-os/rede/painel?" + params, {
      cache: "no-store",
      credentials: "omit",
      headers: { Authorization: "Bearer " + segredo },
    });
    if (!r.ok)
      throw Error(
        r.status === 404
          ? "Este acesso está indisponível. Consulte a Rodrinox."
          : "Não foi possível consultar os equipamentos.",
      );
    return r.json();
  });
