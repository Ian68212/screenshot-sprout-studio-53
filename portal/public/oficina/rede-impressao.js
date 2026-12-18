const nomes = {
  hoje: "Recebidos hoje", enviados_hoje:"Enviados hoje", entregues_hoje:"Entregues hoje", andamento: "Em andamento",
  coleta: "Aguardando coleta", entregues: "Entregues", todos: "Todos"
};
const criar = (tag, texto, classe) => {
  const el = document.createElement(tag);
  if (texto != null) el.textContent = String(texto);
  if (classe) el.className = classe;
  return el;
};
const data = valor => valor ? new Date(valor).toLocaleDateString("pt-BR", {timeZone:"America/Sao_Paulo"}) : "—";
const previsao = valor => valor ? String(valor).split("-").reverse().join("/") : "A definir";
function campo(dl, nome, valor) {
  const grupo = criar("div", null, "rel-campo");
  grupo.append(criar("dt", nome), criar("dd", valor || "—"));
  dl.append(grupo);
}
function notas(lista) {
  return Array.isArray(lista) && lista.length
    ? lista.map(n => [n.status, n.numero ? "Nº " + n.numero : ""].filter(Boolean).join(" · ")).join("; ")
    : "Status indisponível";
}
export function instalarImpressao(filtros, consultar, obterFiltros) {
  const botao = criar("button", "Imprimir relatório");
  botao.type = "button";
  filtros.append(botao);
  const aviso = criar("span", "", "rel-aviso");
  aviso.setAttribute("role", "status");
  filtros.append(aviso);
  let rel;
  function limpar() { if (rel) rel.remove(); rel = null; }
  window.addEventListener("afterprint", limpar);
  botao.onclick = async () => {
    botao.disabled = true;
    aviso.textContent = "Preparando relatório…";
    limpar();
    try {
      const filtrosAtuais = obterFiltros();
      const {visao, sigla} = filtrosAtuais;
      const ordens = [];
      let pagina = 1;
      for (;;) {
        const params = new URLSearchParams({...filtrosAtuais, pagina:String(pagina)});
        const r = await consultar(params);
        if (!Array.isArray(r.ordens)) throw Error("Resposta inválida ao consultar o relatório.");
        ordens.push(...r.ordens);
        if (!r.proxima) break;
        if (!r.ordens.length) throw Error("A consulta retornou uma página vazia.");
        pagina++;
      }
      if (!ordens.length) { aviso.textContent = "Nenhum equipamento para imprimir."; return; }
      rel = criar("section", null, "rel-rede");
      const cab = criar("header", null, "rel-cab");
      const logo = criar("img");
      logo.src = new URL("./rod-logo-rede.webp", import.meta.url).href;
      logo.alt = "Rodrinox Pro";
      cab.append(logo, criar("div"));
      cab.lastChild.append(criar("h1", "Relatório de equipamentos da rede"),
        criar("p", "Rodrinox Pro · Acompanhamento de ordens de serviço"));
      rel.append(cab);
      const agora = new Date().toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"});
      rel.append(criar("p", "Emitido em " + agora + " · Filtro: " + nomes[visao] +
        (sigla ? " · Sigla: " + sigla : "") + " · " + ordens.length + " equipamento(s)", "rel-meta"));
      for (const o of ordens) {
        const item = criar("article", null, "rel-item");
        item.append(criar("h2", "OS RX-" + String(o.id).padStart(6, "0") + " · " +
          ([o.tipo, o.modelo, o.plaqueta].filter(Boolean).join(" · ") || "Equipamento")));
        const dl = criar("dl");
        campo(dl, "Chegada", data(o.recebido));
        campo(dl, "Restaurante de origem", [o.sigla, o.unidade].filter(Boolean).join(" · "));
        campo(dl, "Equipamento / plaqueta", [o.tipo, o.modelo, o.plaqueta].filter(Boolean).join(" · "));
        campo(dl, "Ordem de serviço", "OS RX-" + String(o.id).padStart(6,"0"));
        campo(dl, "Restaurante de destino", o.destino);
        campo(dl, "Pedido de destino", o.pedido);
        campo(dl, "Situação", o.fase);
        campo(dl, "Previsão para coleta", previsao(o.previsao));
        campo(dl, "Entrega realizada", data(o.entregue));
        campo(dl, "Nota fiscal de remessa", notas(o.notas?.remessa));
        campo(dl, "Nota fiscal de retorno", notas(o.notas?.retorno));
        campo(dl, "Nota fiscal do serviço realizado", notas(o.notas?.servico));
        item.append(dl);
        rel.append(item);
      }
      document.body.append(rel);
      if (!logo.complete) await new Promise(resolve => {
        logo.onload = logo.onerror = resolve;
        setTimeout(resolve, 1500);
      });
      aviso.textContent = "";
      window.print();
    } catch (e) {
      limpar();
      aviso.textContent = e.message || "Não foi possível preparar o relatório.";
    } finally { botao.disabled = false; }
  };
  return botao;
}
