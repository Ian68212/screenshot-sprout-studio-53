import { montarPainel } from "./rede-painel.js?v=dashboard-largura-total-20261218";
const root = document.getElementById("painel");
const segredo = location.hash.slice(1);
if (!/^(?:[1-9]\d{0,15}\.)?[a-f0-9]{64}$/.test(segredo))
  root.textContent = "Abra o link de acesso fornecido pela Rodrinox.";
else
  montarPainel(
    root,
    async (params) => {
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
    },
    false,
    async (os, dados) => {
      const r = await fetch("/colaborador/api/acompanhamento-os/rede/remessas/" + os, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        headers: { Authorization: "Bearer " + segredo, "X-Portal": "1" },
        body: dados,
      });
      if (!r.ok) {
        let mensagem = "Não foi possível anexar a nota de remessa.";
        try {
          const erro = await r.json();
          if (erro?.erro) mensagem = erro.erro;
          else if (erro?.message) mensagem = erro.message;
        } catch {}
        throw Error(mensagem);
      }
      return r.json();
    },
  );
