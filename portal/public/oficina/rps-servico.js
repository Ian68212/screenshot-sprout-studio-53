// Modelo de serviços de solda em Jundiaí, conforme a NFS-e 76.
export const modeloSolda = {
  descricao: "Manutenção corretiva e recuperação técnica do cilindro N3 de máquina para produção de sorvetes.",
  valor: "26689.65"
};

const tipos = "http://www.giss.com.br/tipos-v2_04.xsd";
const envio = "http://www.giss.com.br/enviar-lote-rps-envio-v2_04.xsd";
function campo(nome, valor) {
  const texto = String(valor).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return "<t:" + nome + ">" + texto + "</t:" + nome + ">";
}
const grupo = (nome, ...filhos) => "<t:" + nome + ">" + filhos.join("") + "</t:" + nome + ">";

export function loteSolda(d) {
  const exigir = (ok, mensagem) => { if (!ok) throw Error(mensagem); };
  exigir(/^[1-9]\d{0,14}$/.test(d.numero) && /^[A-Za-z0-9]{1,5}$/.test(d.serie), "Confira o próximo número do RPS e a série do prestador.");
  exigir(/^\d{4}-\d{2}-\d{2}$/.test(d.competencia) && /^\d{4}-\d{2}-\d{2}$/.test(d.emissao), "Informe as datas de emissão e competência.");
  exigir(/^(\d{11}|\d{14})$/.test(d.documento) && d.nome && d.rua && d.numeroEndereco && d.bairro &&
    /^\d{7}$/.test(d.municipio) && /^[A-Z]{2}$/.test(d.uf) && /^\d{8}$/.test(d.cep), "Complete os dados do tomador e o endereço, incluindo município IBGE e CEP.");
  exigir(d.descricao && /^\d{1,10}(\.\d{1,2})?$/.test(d.valor) && Number(d.valor) > 0, "Confira o serviço e o valor.");
  const centavos = Math.round(Number(d.valor) * 100);
  const iss = Math.round(centavos * 4 / 100);
  const reais = n => (n / 100).toFixed(2);
  const prestador = grupo("Prestador", grupo("CpfCnpj", campo("Cnpj","26764054000117")), campo("InscricaoMunicipal","168294"));
  const rps = grupo("Rps", grupo("IdentificacaoRps", campo("Numero", d.numero), campo("Serie", d.serie), campo("Tipo", 1)), campo("DataEmissao", d.emissao), campo("Status", 1));
  const trib = grupo("trib", grupo("tribFed", grupo("piscofins", campo("CST","00"))), grupo("totTrib",campo("indTotTrib",0)));
  const ibs = grupo("IBSCBS", campo("finNFSe",0), campo("indFinal",0), campo("cIndOp","050101"), campo("indDest",0),
    grupo("valores",grupo("trib",grupo("gIBSCBS",campo("CST","000"),campo("cClassTrib","000001"))),campo("cLocalidadeIncid","3525904"),campo("pRedutor","0.00"),campo("vBC",reais(centavos-iss))));
  const servico = grupo("Servico", grupo("Valores", campo("ValorServicos",reais(centavos)),campo("ValorIss",reais(iss)),campo("Aliquota","0.0400"),trib,ibs),
    campo("IssRetido",2),campo("ItemListaServico","14.05"),campo("CodigoTributacaoMunicipio","449"),campo("CodigoNbs","120029000"),
    campo("Discriminacao",d.descricao), campo("CodigoMunicipio","3525904"),campo("CodigoPais","0076"),campo("ExigibilidadeISS",1),campo("MunicipioIncidencia","3525904"));
  const endereco = grupo("Endereco",campo("Endereco",d.rua),campo("Numero",d.numeroEndereco),campo("Bairro",d.bairro),campo("CodigoMunicipio",d.municipio),campo("Uf",d.uf),campo("Cep",d.cep));
  const tomador = grupo("TomadorServico",grupo("IdentificacaoTomador",grupo("CpfCnpj",campo(d.documento.length === 14 ? "Cnpj" : "Cpf",d.documento)),d.inscricao ? campo("InscricaoMunicipal",d.inscricao) : ""),campo("RazaoSocial",d.nome),endereco);
  const inf = '<t:InfDeclaracaoPrestacaoServico Id="RPS'+d.numero+'">'+rps+campo("Competencia",d.competencia)+servico+prestador+tomador+campo("OptanteSimplesNacional",2)+campo("IncentivoFiscal",2)+'</t:InfDeclaracaoPrestacaoServico>';
  return '<p:EnviarLoteRpsEnvio xmlns:p="'+envio+'" xmlns:t="'+tipos+'"><p:LoteRps Id="LT'+d.numero+'" versao="2.04">'+campo("NumeroLote",d.numero)+prestador+campo("QuantidadeRps",1)+grupo("ListaRps",grupo("Rps",inf))+'</p:LoteRps></p:EnviarLoteRpsEnvio>';
}
