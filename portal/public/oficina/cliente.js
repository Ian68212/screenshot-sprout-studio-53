(async () => {
  const token = location.hash.slice(1),
    root = document.querySelector("#relatorio"),
    base = "/colaborador/api/acompanhamento-os/" + encodeURIComponent(token),
    el = (tag, txt) => {
      const e = document.createElement(tag);
      if (txt) e.textContent = txt;
      return e;
    };
  try {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error();
    const r = await fetch(base, { cache: "no-store", credentials: "omit" });
    if (!r.ok) throw Error();
    const p = await r.json();
    root.replaceChildren(
      el("h2", "OS " + p.numero),
      el("p", [p.cliente, p.unidade, p.plaqueta].filter(Boolean).join(" · ")),
    );
    for (const [t, v] of [
      ["Equipamento", p.equipamento],
      ["Como chegou", p.chegada],
      ["Onde está agora", p.etapa],
      ["O que será feito", p.proximos],
      ["Conclusão", p.conclusao],
    ])
      if (v) root.append(el("h3", t), el("p", v));
    const box = el("div");
    box.className = "fotos";
    for (const f of p.fotos) {
      const fig = el("figure"),
        a = el("a"),
        img = el("img");
      img.alt = f.legenda || f.categoria;
      img.src = base + "/fotos/" + f.id;
      a.href = img.src;
      a.append(img);
      fig.append(a, el("figcaption", img.alt));
      box.append(fig);
    }
    const pdf = el("a", "Baixar PDF da OS");
    pdf.className = "botao";
    pdf.href = base + "/pdf";
    root.append(
      box,
      el("p", "Atualizado em " + new Date(p.atualizado).toLocaleString("pt-BR")),
      pdf,
    );
  } catch {
    root.textContent =
      "Este acompanhamento está indisponível. Solicite o link atualizado à Rodrinox.";
  }
})();
