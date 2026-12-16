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
  if (status.externas) return "Nota emitida fora da Rodrinox Pro registrada";
  if (status.justificativa) return "Etapa das notas ignorada com justificativa";
  if (status.pendentes) return "Nota principal pendente de confirmação";
  return "Nenhuma nota principal emitida registrada";
}

export function anexarRemessaAutomatica(o, atualizar, pendente=null) {
  const m=modal(pendente?"Completar remessa com XML":"Anexar nota fiscal de remessa");
  const arquivo=campo(m,pendente?"XML da mesma nota":"Arquivo da nota (PDF ou XML)","file");
  arquivo.accept=pendente?".xml":".pdf,.xml";
  arquivo.multiple=!pendente;
  m.append(el("p",pendente?"Escolha o XML correspondente ao PDF já salvo.":"Selecione o PDF, o XML ou ambos da mesma nota. Os dados serão identificados automaticamente."));
  const chave=crypto.randomUUID();
  m.append(btn("Salvar nota fiscal de remessa",async()=>{
    const arquivos=Array.from(arquivo.files||[]);
    const pdf=arquivos.filter(f=>/\.pdf$/i.test(f.name)),xml=arquivos.filter(f=>/\.xml$/i.test(f.name));
    if(!arquivos.length||pdf.length>1||xml.length>1||pdf.length+xml.length!==arquivos.length||pendente&&(!xml.length||pdf.length))
      throw Error("Escolha um PDF e/ou um XML da mesma nota.");
    const body=new FormData();
    body.append("tipo","Remessa");body.append("automatico","1");body.append("chave",chave);
    if(pdf.length)body.append("pdf",pdf[0]);
    if(xml.length)body.append("arquivo",xml[0]);
    if(pendente)body.append("pendente",String(pendente));
    await api("/ordens/"+o.id+"/anexar-nota",body);
    fecha();await atualizar(o.id);
  },true));
}

export function anexarNota(o, atualizar, remessa = false, tipoInicial, externa = false) {
  if(tipoInicial==="Retorno"&&externa)return anexarRetornoSimples(o,atualizar);
  if(remessa&&externa)return anexarRemessaAutomatica(o,atualizar);
  const remessaExterna = remessa && externa;
  const m = modal(
    remessaExterna ? "Anexar nota fiscal de remessa" : externa ? "Nota emitida fora da Rodrinox Pro · " + (tipoInicial || "Remessa") : remessa ? "Importar XML da remessa recebida" : "Anexar nota principal já emitida",
  );
  const tipo = remessa
    ? null
    : sel(m, "Tipo da nota principal", [
        ...(tipoInicial === "Retorno" ? [["Retorno","NF-e de retorno"]] : []),
        ["NF-e", "NF-e de produto"],
        ["NFS-e", "NFS-e de serviço"],
      ], tipoInicial);
  if (tipoInicial && tipo) tipo.disabled = true;
  const arquivo = campo(
    m,
    remessaExterna ? "XML da nota (opcional)" : externa ? "XML autorizado da nota" : remessa ? "XML processado da remessa" : "Arquivo da nota já emitida",
    "file",
  );
  const pdf = externa && campo(m,remessaExterna ? "PDF da nota fiscal de remessa" : "PDF da mesma nota","file");
  if (pdf) pdf.accept=".pdf";
  const a1 = el("div"),
    servico = el("div"),
    financeiro = el("div");
  const campos = {};
  const dadosRemessa = el("div");
  const chave = crypto.randomUUID();
  if (remessa) {
    arquivo.accept = ".xml";
    m.append(el("p", remessaExterna
      ? "Você pode anexar somente o PDF. Se não tiver o XML, informe os dados da nota para preparar o retorno."
      : "O portal lê a chave, o remetente e os itens do XML para preparar o retorno."));
    if (remessaExterna) {
      m.append(dadosRemessa);
      campos.numero = campo(dadosRemessa,"Número da nota fiscal");
      campos.pessoa = campo(dadosRemessa,"Remetente / razão social","text",o.dados.cliente || "");
      campos.data = campo(dadosRemessa,"Data de emissão","date");
      campos.chaveEntrada = campo(dadosRemessa,"Chave de acesso (44 dígitos, se disponível)");
      campos.itensRemessa = campo(dadosRemessa,"Itens da nota: código e quantidade separados por ponto e vírgula (um por linha)","area");
      campos.itensRemessa.placeholder = "Ex.: CILINDRO;1";
      const atualizarModo = () => { dadosRemessa.hidden = !!arquivo.files[0]; };
      arquivo.addEventListener("change",atualizarModo);
      atualizarModo();
    }
  } else {
    m.append(a1, servico, financeiro);
    a1.append(
      el(
        "p",
        "Para NF-e, use o XML autorizado. O A1 é usado para consultar a situação na SEFAZ-SP.",
      ),
    );
    campos.certificado = campo(a1, externa ? "Certificado A1 (opcional se configurado no servidor)" : "Certificado A1", "file");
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
    const prazo=campo(financeiro,"Prazo de pagamento da NFS-e (dias corridos)","number","45");
    prazo.min="0";prazo.step="1";
    campos.vencimentos = campo(financeiro, "Vencimentos (um por linha, AAAA-MM-DD)", "area");
    function recalcular(){
      const n=Number(prazo.value),base=campos.data.value;
      if(tipo.value!=="NFS-e"||prazo.value===""||!base||!Number.isSafeInteger(n)||n<0)return;
      const d=new Date(base+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);
      if(Number.isFinite(d.getTime()))campos.vencimentos.value=d.toISOString().slice(0,10);
    }
    campos.data.addEventListener("change",recalcular);prazo.addEventListener("input",recalcular);
    campos.vencimentos.addEventListener("input",()=>{prazo.value="";});
    tipo.onchange = () => {
      servico.hidden = tipo.value !== "NFS-e";
      a1.hidden = !servico.hidden;
      financeiro.hidden = tipo.value === "Retorno";
      prazo.parentElement.hidden=tipo.value!=="NFS-e";recalcular();
      arquivo.accept = externa || servico.hidden ? ".xml" : ".xml,.pdf";
    };
    tipo.onchange();
  }
  const confirmar = externa && campo(m,remessaExterna ? "Conferi a nota de remessa recebida e os dados e arquivos correspondem ao documento do cliente." : "Confirmo que esta nota foi autorizada em produção pelo emissor externo e que os dois arquivos correspondem à nota.","checkbox");
  const salvar = btn(
      remessaExterna ? "Salvar nota fiscal de remessa" : externa ? "Registrar nota autorizada externamente" : remessa ? "Importar remessa" : "Conferir e vincular nota",
      async () => {
        if (!arquivo.files[0] && !remessaExterna) throw Error("Selecione o arquivo da nota.");
        if (remessaExterna && !arquivo.files[0] && (!campos.numero.value.trim() || !campos.pessoa.value.trim() || !campos.data.value || !campos.itensRemessa.value.trim()))
          throw Error("Informe o número, remetente, data e itens da nota fiscal de remessa.");
        const body = new FormData();
        if (arquivo.files[0]) body.append("arquivo", arquivo.files[0]);
        body.append("chave", chave);
        if (externa) {
          if (!pdf.files[0] || !confirmar.checked) throw Error(remessaExterna ? "Selecione o PDF e confirme a conferência da nota recebida." : "Selecione o PDF e confirme a autorização externa.");
          body.append("pdf",pdf.files[0]);
          body.append("externa","1");
          body.append("confirmada","1");
        }
        body.append("tipo", tipo?.value || "Remessa");
        for (const [k, entrada] of Object.entries(campos)) {
          if (entrada.closest("[hidden]")) continue;
          if (entrada.type === "file") {
            if (!entrada.files[0] && externa) continue;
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
    );
  if (externa) salvar.style.backgroundColor="#177245";
  m.append(salvar);
}

export function anexarRetornoSimples(o, atualizar, formato="pdf") {
  const m=modal(formato==="xml"?"Importar XML de retorno":"Anexar PDF de retorno");
  const arquivo=campo(m,"Arquivo da nota fiscal","file");
  arquivo.accept=formato==="xml"?".xml":".pdf";
  m.append(el("p",formato==="xml"?"O portal confere o XML e consulta a SEFAZ com o certificado configurado no servidor.":"O PDF será registrado como documento externo, sem confirmação eletrônica da SEFAZ."));
  const chave=crypto.randomUUID();
  m.append(btn("Salvar nota de retorno",async()=>{
    const f=arquivo.files[0];
    if(!f||!f.name.toLowerCase().endsWith("."+formato))throw Error("Selecione o arquivo "+formato.toUpperCase()+".");
    const body=new FormData();
    body.append("tipo","Retorno");body.append("automatico","1");body.append("chave",chave);
    body.append(formato==="xml"?"arquivo":"pdf",f);
    await api("/ordens/"+o.id+"/anexar-nota",body);
    fecha();await atualizar(o.id);
  },true));
}
