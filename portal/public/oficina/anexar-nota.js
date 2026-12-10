import { api, btn, campo, el, fecha, link, modal, sel } from "./ui.js";

export function resumoFiscal(o) {
  const status = o.situacaoFiscal || {
    emitidas: o.documentos?.filter(
      (d) => ["NF-e", "NFS-e"].includes(d.tipo) && d.estado === "Autorizado" && d.protocolo,
    ).length,
    pendentes: 0,
  };
  if (status.emitidas)
    return status.emitidas === 1
      ? "Nota principal emitida"
      : status.emitidas + " notas principais emitidas";
  if (status.pendentes) return "Nota principal pendente de confirmação";
  return "Nenhuma nota principal emitida registrada";
}

export function anexarNota(o, atualizar, remessa = false, emitirServico = false) {
  const m = modal(
    emitirServico ? "Emitir e vincular NFS-e à OS " + (o.protocolo || o.id) : remessa ? "Importar XML da remessa recebida" : "Anexar nota principal já emitida",
  );
  const tipo = remessa
    ? null
    : sel(m, "Tipo da nota principal", [
        ["NF-e", "NF-e de produto"],
        ["NFS-e", "NFS-e de serviço"],
      ]);
  const arquivo = campo(
    m,
    remessa ? "XML processado da remessa" : "Arquivo da nota já emitida",
    "file",
  );
  const a1 = el("div"),
    servico = el("div"),
    financeiro = el("div");
  const campos = {};
  const chave = crypto.randomUUID();
  if (remessa) {
    arquivo.accept = ".xml";
    m.append(
      el("p", "O portal lê a chave, o remetente e os itens do XML para preparar o retorno."),
    );
  } else {
    m.append(a1, servico, financeiro);
    a1.append(
      el(
        "p",
        "Para NF-e, use o XML autorizado. O A1 é usado para consultar a situação na SEFAZ-SP.",
      ),
    );
    campos.certificado = campo(a1, "Certificado A1", "file");
    campos.certificado.accept = ".pfx,.p12";
    campos.senha = campo(a1, "Senha do A1", "password");
    campos.senha.autocomplete = "off";
    campos.emissor = sel(servico, "Portal onde a NFS-e foi emitida", [
      ["nacional", "Emissor Nacional de NFS-e"],
      ["giss", "GissOnline de Jundiaí"],
    ]);
    const consulta = link(
      "Consultar autenticidade no Emissor Nacional",
      "https://www.nfse.gov.br/consultapublica",
    );
    consulta.target = "_blank";
    consulta.rel = "noopener noreferrer";
    consulta.referrerPolicy = "no-referrer";
    servico.append(consulta);
    campos.emissor.onchange = () => {
      const giss = campos.emissor.value === "giss";
      consulta.href = giss
        ? "https://jundiai.sp.gov.br/financas/issqn/"
        : "https://www.nfse.gov.br/consultapublica";
      consulta.textContent = giss
        ? "Abrir o serviço de NFS-e de Jundiaí"
        : "Consultar autenticidade no Emissor Nacional";
    };
    for (const [k, nome] of [
      ["numero", "Número da NFS-e"],
      ["codigo", "Chave ou código de verificação"],
      ["prestador", "CNPJ do prestador na nota"],
      ["tomador", "CPF ou CNPJ do tomador na nota"],
      ["valor", "Valor da nota (R$)"],
    ])
      campos[k] = campo(servico, nome);
    campos.data = campo(servico, "Data de emissão", "date");
    campos.conferida = campo(
      servico,
      "Conferi a autenticidade, o tomador e o valor no portal oficial",
      "checkbox",
    );
    campos.forma = campo(financeiro, "Forma de pagamento");
    campos.vencimentos = campo(financeiro, "Vencimentos (um por linha, AAAA-MM-DD)", "area");
    tipo.onchange = () => {
      servico.hidden = tipo.value !== "NFS-e";
      a1.hidden = !servico.hidden;
      arquivo.accept = servico.hidden ? ".xml" : ".xml,.pdf";
    };
    if (emitirServico) {
      tipo.value = "NFS-e";
      tipo.disabled = true;
      const emitir = link("Abrir emissor de serviço", "https://www.nfse.gov.br/EmissorNacional/");
      emitir.target = "_blank";
      emitir.rel = "noopener noreferrer";
      const atualizarConsulta = campos.emissor.onchange;
      campos.emissor.onchange = () => {
        atualizarConsulta();
        emitir.href = campos.emissor.value === "giss" ? "https://jundiai.sp.gov.br/financas/issqn/" : "https://www.nfse.gov.br/EmissorNacional/";
      };
      campos.tomador.value = o.dados.destino?.documento || o.dados.cnpj || "";
      servico.insertBefore(emitir, consulta);
      m.prepend(el("p", "Escolha o emissor, emita a nota e volte a esta OS para anexar o XML ou PDF e confirmar o vínculo."));
    }
    tipo.onchange();
  }
  m.append(
    btn(
      remessa ? "Importar remessa" : "Conferir e vincular nota",
      async () => {
        if (!arquivo.files[0]) throw Error("Selecione o arquivo da nota.");
        const body = new FormData();
        body.append("arquivo", arquivo.files[0]);
        body.append("chave", chave);
        body.append("tipo", tipo?.value || "Remessa");
        for (const [k, entrada] of Object.entries(campos)) {
          if (entrada.closest("[hidden]")) continue;
          if (entrada.type === "file") {
            if (!entrada.files[0]) throw Error("Selecione o certificado A1.");
            body.append(k, entrada.files[0]);
          } else
            body.append(
              k,
              entrada.type === "checkbox" ? (entrada.checked ? "1" : "0") : entrada.value,
            );
        }
        if (campos.senha) campos.senha.value = "";
        await api("/ordens/" + o.id + "/anexar-nota", body);
        fecha();
        await atualizar(o.id);
      },
      true,
    ),
  );
}
