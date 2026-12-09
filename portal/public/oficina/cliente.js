(async () => {
  const token = location.hash.slice(1),
    root = document.querySelector("#relatorio"),
    base = "/colaborador/api/acompanhamento-os/" + encodeURIComponent(token);
  try {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error();
    const r = await fetch(base, { cache: "no-store", credentials: "omit" });
    if (!r.ok) throw Error();
    const { url } = await r.json();
    location.replace(url);
  } catch {
    root.textContent =
      "Este acompanhamento está indisponível. Solicite o link atualizado à Rodrinox.";
  }
})();
