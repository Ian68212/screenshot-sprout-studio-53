// Modelo de um RPS de soldagem fictício, exclusivo da homologação municipal.
import { SignedXml } from "xml-crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { parseXml } from "./nfe-homologacao.js";
import { ErroHomologacao } from "./nfe-a1.js";

const tipos = "http://www.giss.com.br/tipos-v2_04.xsd";
const ds = "http://www.w3.org/2000/09/xmldsig#";
const c14n = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const municipio = "3525904";
const schema = (nome) => "http://www.giss.com.br/" + nome + "-v2_04.xsd";
export const xmlTexto = (valor) =>
  String(valor).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const campo = (nome, valor) => "<t:" + nome + ">" + xmlTexto(valor) + "</t:" + nome + ">";
const grupo = (nome, ...filhos) => "<t:" + nome + ">" + filhos.join("") + "</t:" + nome + ">";
export const serie = "HML";
export const descricao = "SERVICO DE SOLDA - TESTE DE INTEGRACAO - SEM VALOR FISCAL";
const prestador = (r) => grupo("CpfCnpj", campo("Cnpj", r.cnpj)) + campo("InscricaoMunicipal", r.im);
const identificacao = (r) => campo("Numero", r.numero) + campo("Serie", r.serie || serie) + campo("Tipo", "1");
function documento(raiz, nome, conteudo) {
  return (
    "<p:" + raiz + ' xmlns:p="' + schema(nome) + '" xmlns:t="' + tipos + '">' + conteudo + "</p:" + raiz + ">"
  );
}
export function criarLote(r) {
  if (
    !/^\d{14}$/.test(r.cnpj) ||
    !/^\d{1,15}$/.test(r.im) ||
    !/^[1-9]\d{0,14}$/.test(r.numero) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.dia)
  )
    throw new ErroHomologacao("RPS_CADASTRO", "Confira a inscrição municipal e o cadastro do emitente.");
  const dadosRps = grupo(
    "Rps",
    grupo("IdentificacaoRps", identificacao(r)),
    campo("DataEmissao", r.dia),
    campo("Status", 1),
  );
  const federais = grupo("tribFed", grupo("piscofins", campo("CST", "00")));
  const tributos = grupo("trib", federais, grupo("totTrib", campo("indTotTrib", 0)));
  const classificacao = grupo("trib", grupo("gIBSCBS", campo("CST", "000"), campo("cClassTrib", "000001")));
  const ibs = grupo(
    "IBSCBS",
    campo("finNFSe", 0),
    campo("indFinal", 0),
    campo("cIndOp", "050101"),
    campo("indDest", 0),
    grupo("valores", classificacao, campo("cLocalidadeIncid", municipio), campo("pRedutor", "0.00")),
  );
  const servico = grupo(
    "Servico",
    grupo(
      "Valores",
      campo("ValorServicos", "1.00"),
      campo("ValorIss", "0.04"),
      campo("Aliquota", "4.00"),
      tributos,
      ibs,
    ),
    campo("IssRetido", 2),
    campo("ItemListaServico", "14.05"),
    campo("CodigoTributacaoMunicipio", "449"),
    campo("CodigoNbs", "120029000"),
    campo("Discriminacao", descricao),
    campo("CodigoMunicipio", municipio),
    campo("CodigoPais", "0076"),
    campo("ExigibilidadeISS", 1),
    campo("MunicipioIncidencia", municipio),
  );
  const declaracao =
    '<t:InfDeclaracaoPrestacaoServico Id="RPS' +
    r.numero +
    '">' +
    dadosRps +
    campo("Competencia", r.dia) +
    servico +
    grupo("Prestador", prestador(r)) +
    campo("OptanteSimplesNacional", 2) +
    campo("IncentivoFiscal", 2) +
    "</t:InfDeclaracaoPrestacaoServico>";
  const lote =
    '<p:LoteRps Id="LT' +
    r.numero +
    '" versao="2.04">' +
    campo("NumeroLote", r.numero) +
    grupo("Prestador", prestador(r)) +
    campo("QuantidadeRps", 1) +
    grupo("ListaRps", grupo("Rps", declaracao)) +
    "</p:LoteRps>";
  return documento("EnviarLoteRpsEnvio", "enviar-lote-rps-envio", lote);
}
export function assinarLote(r, identidade) {
  return assinarXmlLote(criarLote(r), ["RPS" + r.numero, "LT" + r.numero], identidade);
}
export function assinarXmlLote(xml, ids, identidade) {
  for (const id of ids) {
    const xpath = "//*[@Id='" + id + "']";
    const sig = new SignedXml({
      privateKey: identidade.key,
      publicCert: identidade.leaf,
      signatureAlgorithm: ds + "rsa-sha1",
      canonicalizationAlgorithm: c14n,
    });
    sig.addReference({ xpath, transforms: [ds + "enveloped-signature", c14n], digestAlgorithm: ds + "sha1" });
    sig.computeSignature(xml, { location: { reference: xpath, action: "after" } });
    xml = sig.getSignedXml();
  }
  const assinaturas = Array.from(parseXml(xml).getElementsByTagNameNS(ds, "Signature"));
  if (assinaturas.length !== 2)
    throw new ErroHomologacao("RPS_ASSINATURA", "Confira as assinaturas do RPS e do lote.");
  for (const assinatura of assinaturas) {
    const verificador = new SignedXml({ publicCert: identidade.leaf, getCertFromKeyInfo: () => null });
    verificador.loadSignature(assinatura);
    if (!verificador.checkSignature(xml))
      throw new ErroHomologacao("RPS_ASSINATURA", "A assinatura do RPS não passou na conferência local.");
  }
  return xml;
}
// As raízes de consulta não possuem Id. URI="" referencia todo o documento.
export function assinarConsultaGiss(xml, identidade) {
  const raiz = parseXml(xml).documentElement;
  if (!["ConsultarLoteRpsEnvio", "ConsultarNfseRpsEnvio"].includes(raiz.localName) ||
      raiz.getElementsByTagNameNS(ds, "Signature").length) throw xmlErro();
  const sig = new SignedXml({
    privateKey: identidade.key, publicCert: identidade.leaf,
    signatureAlgorithm: ds + "rsa-sha1", canonicalizationAlgorithm: c14n,
  });
  sig.addReference({ xpath:"/*", isEmptyUri:true, transforms:[ds+"enveloped-signature", c14n], digestAlgorithm:ds+"sha1" });
  sig.computeSignature(xml, { location:{ reference:"/*", action:"append" } });
  const assinado = sig.getSignedXml();
  const assinatura = parseXml(assinado).documentElement.lastChild;
  const verificador = new SignedXml({publicCert:identidade.leaf, getCertFromKeyInfo:()=>null});
  verificador.loadSignature(assinatura);
  if (!verificador.checkSignature(assinado))
    throw new ErroHomologacao("RPS_ASSINATURA", "Assinatura da consulta inválida.");
  return assinado;
}
export function consultaXml(r) {
  const emissor = "<p:Prestador>" + prestador(r) + "</p:Prestador>";
  if (r.protocolo)
    return documento(
      "ConsultarLoteRpsEnvio",
      "consultar-lote-rps-envio",
      emissor + "<p:Protocolo>" + xmlTexto(r.protocolo) + "</p:Protocolo>",
    );
  return documento(
    "ConsultarNfseRpsEnvio",
    "consultar-nfse-rps-envio",
    "<p:IdentificacaoRps>" + identificacao(r) + "</p:IdentificacaoRps>" + emissor,
  );
}
export const operacoes = {
  CancelarNfse: ["CancelarNfseResposta", "cancelar-nfse-resposta"],
  RecepcionarLoteRps: ["EnviarLoteRpsResposta", "enviar-lote-rps-resposta"],
  ConsultarLoteRps: ["ConsultarLoteRpsResposta", "consultar-lote-rps-resposta"],
  ConsultarNfsePorRps: ["ConsultarNfseRpsResposta", "consultar-nfse-rps-resposta"],
};
const xmlErro = () =>
  new ErroHomologacao(
    "RPS_RETORNO",
    "O retorno municipal não confirmou os dados do lote. Consulte novamente o mesmo RPS.",
    502,
  );
const filhos = (p, n, ns = tipos) =>
  Array.from(p?.childNodes || []).filter((x) => x.localName === n && x.namespaceURI === ns);
const filho = (p, n, ns = tipos) => {
  const xs = filhos(p, n, ns);
  return xs.length === 1 ? xs[0] : null;
};
const valor = (p, n, ns = tipos) => filho(p, n, ns)?.textContent?.trim() || "";
export function resultadoMunicipal(op, xml, r) {
  const raiz = parseXml(xml).documentElement,
    [nome, contrato] = operacoes[op],
    ns = schema(contrato);
  if (raiz.localName !== nome || raiz.namespaceURI !== ns) throw xmlErro();
  const mensagens = ["MensagemRetorno", "MensagemRetornoLote"]
    .flatMap(nome => Array.from(raiz.getElementsByTagNameNS(tipos, nome)))
    .map((x) => [valor(x, "Codigo"), valor(x, "Mensagem"), valor(x, "Correcao")].filter(Boolean).join(" · "))
    .join(" / ")
    .slice(0, 680);
  const detalhe = /\bE174\b/i.test(mensagens) && !/assinad/i.test(mensagens)
    ? mensagens + " (ABRASF 2.04: RPS não assinado. Assine o RPS.)" : mensagens;
  const repetido = /\bE10\b|duplicidade|j[áa].{0,30}(?:recebid|informad|utilizad|enviad|exist)/i.test(
    mensagens,
  );
  const recusa = {
    estado: repetido ? "Aguardando confirmação" : "Recusado",
    mensagem: detalhe || "O município processou o lote com erro.",
  };
  if (op === "RecepcionarLoteRps") {
    const protocolo = valor(raiz, "Protocolo", ns);
    if (mensagens && !protocolo) return recusa;
    if (!protocolo || protocolo.length > 50 || valor(raiz, "NumeroLote", ns) !== String(r.lote || r.numero))
      throw xmlErro();
    return { estado: "Recebido", protocolo, mensagem: "Lote recebido pelo GissOnline." };
  }
  const situacao = valor(raiz, "Situacao", ns);
  if (op === "ConsultarLoteRps" && situacao !== "4") {
    if (situacao === "3") return recusa;
    if (["1", "2"].includes(situacao))
      return { estado: "Recebido", mensagem: detalhe || "O lote aguarda processamento no município." };
    if (mensagens) return { estado: r.estado, mensagem: detalhe };
    throw xmlErro();
  }
  const comp =
    op === "ConsultarLoteRps" ? filho(filho(raiz, "ListaNfse", ns), "CompNfse") : filho(raiz, "CompNfse");
  if (!comp && mensagens) return { estado: r.estado, mensagem: detalhe };
  const inf = filho(filho(comp, "Nfse"), "InfNfse"),
    declaracao = filho(filho(inf, "DeclaracaoPrestacaoServico"), "InfDeclaracaoPrestacaoServico");
  const id = filho(filho(declaracao, "Rps"), "IdentificacaoRps"),
    p = filho(declaracao, "Prestador"),
    servico = filho(declaracao, "Servico");
  const nota = valor(inf, "Numero"),
    verificacao = valor(inf, "CodigoVerificacao");
  if (
    !/^\d{1,15}$/.test(nota) ||
    !verificacao ||
    verificacao.length > 30 ||
    valor(id, "Numero") !== String(r.numero) ||
    valor(id, "Serie") !== (r.serie || serie) ||
    valor(id, "Tipo") !== "1" ||
    valor(filho(p, "CpfCnpj"), "Cnpj") !== r.cnpj ||
    valor(p, "InscricaoMunicipal") !== r.im ||
    Number(valor(filho(servico, "Valores"), "ValorServicos")) !== Number(r.valor || 1) ||
    valor(servico, "Discriminacao") !== (r.descricao || descricao) ||
    (r.tomador && !["Cpf", "Cnpj"].some(k => valor(filho(filho(filho(declaracao,"TomadorServico"),"IdentificacaoTomador"),"CpfCnpj"),k) === r.tomador)) ||
    (r.tomador && (filho(comp, "NfseCancelamento") || filho(comp, "NfseSubstituicao")))
  )
    throw xmlErro();
  return {
    estado: "Autorizado",
    nota,
    verificacao,
    mensagem: r.tomador ? "NFS-e autorizada em Jundiaí." : "NFS-e de homologação confirmada pelo município.",
    xml: new XMLSerializer().serializeToString(comp),
  };
}
