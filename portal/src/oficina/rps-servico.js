const tipos = "http://www.giss.com.br/tipos-v2_04.xsd";
const envio = "http://www.giss.com.br/enviar-lote-rps-envio-v2_04.xsd";
const esc = v => String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const campo=(nome,valor)=>"<t:"+nome+">"+esc(valor)+"</t:"+nome+">";
const grupo=(nome,...filhos)=>"<t:"+nome+">"+filhos.join("")+"</t:"+nome+">";
const doc=v=>String(v??"").replace(/\D/g,"");
const money=v=>{const n=Number(v);if(!Number.isFinite(n)||n<=0)throw Error("Valor inválido para RPS.");return n.toFixed(2)};

export function loteRpsGiss({numero,serie,emissao,competencia,tomador,descricao,valor,prestador,config,incluirRtc=true}) {
  const n=String(numero||""),s=String(serie||""),cnpj=doc(prestador?.cnpj),im=String(prestador?.im||"").trim();
  if(!/^[1-9]\d{0,14}$/.test(n)||!/^[A-Za-z0-9]{1,5}$/.test(s))throw Error("Confira a sequência e a série do RPS.");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(emissao)||!/^\d{4}-\d{2}-\d{2}$/.test(competencia))throw Error("Confira emissão e competência.");
  if(!/^\d{14}$/.test(cnpj)||!im)throw Error("Prestador ou inscrição municipal não configurados.");
  const tdoc=doc(tomador?.documento),cep=doc(tomador?.cep),municipio=String(tomador?.codigoMunicipio||"");
  if(!/^(?:\d{11}|\d{14})$/.test(tdoc)||!tomador?.nome||!tomador?.endereco||!tomador?.numero||!tomador?.bairro||!/^\d{7}$/.test(municipio)||!/^[A-Z]{2}$/.test(String(tomador?.uf||""))||!/^\d{8}$/.test(cep))
    throw Error("Cadastro fiscal do tomador incompleto para NFS-e.");
  if(!descricao||String(descricao).length>1300)throw Error("Descrição do serviço inválida ou acima de 1.300 caracteres.");
  if(!/^\d{2}\.\d{2}$/.test(String(config?.itemListaServico||"")))throw Error("Item da lista de serviço inválido para o schema Giss: use NN.NN.");
  if(!/^\d{9}$/.test(String(config?.codigoNbs||"")))throw Error("Código NBS inválido para o schema Giss: informe 9 dígitos, sem pontos.");
  const valorTexto=money(valor),centavos=Math.round(Number(valorTexto)*100),aliquota=Number(config?.aliquotaIss||0);
  if(!Number.isFinite(aliquota)||aliquota<=0||aliquota>100)throw Error("Alíquota ISS inválida.");
  const iss=Math.round(centavos*aliquota/100),aliquotaXml=(aliquota/100).toFixed(4),reais=x=>(x/100).toFixed(2);
  const prestadorXml=grupo("Prestador",grupo("CpfCnpj",campo("Cnpj",cnpj)),campo("InscricaoMunicipal",im));
  const rps=grupo("Rps",grupo("IdentificacaoRps",campo("Numero",n),campo("Serie",s),campo("Tipo",1)),campo("DataEmissao",emissao),campo("Status",1));
  const trib=grupo("trib",grupo("tribFed",grupo("piscofins",campo("CST","00"))),grupo("totTrib",campo("indTotTrib",0)));
  const ibs=grupo("IBSCBS",campo("finNFSe",0),campo("indFinal",0),campo("cIndOp","050101"),campo("indDest",0),
    grupo("valores",grupo("trib",grupo("gIBSCBS",campo("CST","000"),campo("cClassTrib","000001"))),campo("cLocalidadeIncid","3525904"),campo("pRedutor","0.00"),campo("vBC",reais(Math.max(0,centavos-iss)))));
  const valores=grupo("Valores",campo("ValorServicos",valorTexto),campo("ValorIss",reais(iss)),campo("Aliquota",aliquotaXml),...(incluirRtc?[trib,ibs]:[]));
  const servico=grupo("Servico",valores,
    campo("IssRetido",2),campo("ItemListaServico",config.itemListaServico),campo("CodigoTributacaoMunicipio",config.codigoTributacaoMunicipio),campo("CodigoNbs",config.codigoNbs),
    campo("Discriminacao",descricao),campo("CodigoMunicipio","3525904"),campo("CodigoPais","0076"),campo("ExigibilidadeISS",1),campo("MunicipioIncidencia","3525904"));
  const endereco=grupo("Endereco",campo("Endereco",tomador.endereco),campo("Numero",tomador.numero),tomador.complemento?campo("Complemento",tomador.complemento):"",campo("Bairro",tomador.bairro),campo("CodigoMunicipio",municipio),campo("Uf",tomador.uf),campo("Cep",cep));
  const tomadorXml=grupo("TomadorServico",grupo("IdentificacaoTomador",grupo("CpfCnpj",campo(tdoc.length===14?"Cnpj":"Cpf",tdoc)),tomador.im?campo("InscricaoMunicipal",tomador.im):""),campo("RazaoSocial",tomador.nome),endereco);
  const inf='<t:InfDeclaracaoPrestacaoServico Id="RPS'+esc(n)+'">'+rps+campo("Competencia",competencia)+servico+prestadorXml+tomadorXml+campo("OptanteSimplesNacional",2)+campo("IncentivoFiscal",2)+'</t:InfDeclaracaoPrestacaoServico>';
  return '<p:EnviarLoteRpsEnvio xmlns:p="'+envio+'" xmlns:t="'+tipos+'"><p:LoteRps Id="LT'+esc(n)+'" versao="2.04">'+campo("NumeroLote",n)+prestadorXml+campo("QuantidadeRps",1)+grupo("ListaRps",grupo("Rps",inf))+'</p:LoteRps></p:EnviarLoteRpsEnvio>';
}
