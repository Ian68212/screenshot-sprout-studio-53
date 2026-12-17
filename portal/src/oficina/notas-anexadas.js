import { X509Certificate } from "node:crypto";
import { XMLSerializer } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { abrirA1 } from "../nfe-a1.js";
import { parseXml, processProduction, transportError } from "../nfe-homologacao.js";
import { emitenteProducao } from "../emitente-producao.js";
import { dia, falhar, hash, numero, texto } from "./base.js";
import { documento, autorizarDocumento } from "./financeiro.js";
import { codigoDocumento } from "./clientes.js";

const nfe = "http://www.portalfiscal.inf.br/nfe";
const ds = "http://www.w3.org/2000/09/xmldsig#";
const filhos = (p, nome, ns = nfe) =>
  Array.from(p?.childNodes || []).filter((e) => e.namespaceURI === ns && e.localName === nome);
const unico = (p, nome, ns) => {
  const lista = filhos(p, nome, ns);
  return lista.length === 1 ? lista[0] : null;
};
const valor = (p, nome) => unico(p, nome)?.textContent;
const xmlTexto = (node) => new XMLSerializer().serializeToString(node);

export function lerNfeProtocolada(bytes) {
  let doc;
  try {
    doc = parseXml(bytes.toString("utf8"));
  } catch {
    falhar(422, "Escolha o XML processado da NF-e.");
  }
  const raiz = doc.documentElement;
  const nota = unico(raiz, "NFe");
  const info = unico(nota, "infNFe");
  const chave = info?.getAttribute("Id")?.match(/^NFe(\d{44})$/)?.[1];
  const ide = unico(info, "ide");
  const prot = unico(unico(raiz, "protNFe"), "infProt");
  const assinatura = unico(nota, "Signature", ds);
  const ref = unico(unico(assinatura, "SignedInfo", ds), "Reference", ds);
  const digest = unico(ref, "DigestValue", ds)?.textContent;
  const cert = unico(
    unico(unico(assinatura, "KeyInfo", ds), "X509Data", ds),
    "X509Certificate",
    ds,
  );
  const ids = Array.from(doc.getElementsByTagName("*")).filter((e) => e.getAttribute("Id") === "NFe" + chave);
  if (
    raiz.namespaceURI !== nfe ||
    raiz.localName !== "nfeProc" ||
    info?.getAttribute("versao") !== "4.00" ||
    !chave ||
    ids.length !== 1 ||
    ids[0] !== info ||
    doc.getElementsByTagNameNS(ds, "Signature").length !== 1 ||
    !cert ||
    valor(ide, "tpAmb") !== "1" ||
    valor(ide, "mod") !== "55" ||
    valor(ide, "tpNF") !== "1" ||
    valor(prot, "tpAmb") !== "1" ||
    valor(prot, "chNFe") !== chave ||
    !["100", "150"].includes(valor(prot, "cStat")) ||
    !/^\d{15}$/.test(valor(prot, "nProt") || "") ||
    ref?.getAttribute("URI") !== "#NFe" + chave ||
    !digest ||
    valor(prot, "digVal") !== digest
  )
    falhar(422, "Selecione uma NF-e de produção com assinatura e protocolo compatíveis.");
  const emit = unico(info, "emit"),
    dest = unico(info, "dest");
  const emitente = valor(emit, "CNPJ");
  if (!emitente || chave.slice(6, 20) !== emitente || chave.slice(20, 22) !== "55")
    falhar(422, "A chave não confere com o emitente da NF-e.");
  const assinada = xmlTexto(nota);
  try {
    const verifier = new SignedXml({
      publicCert: new X509Certificate(Buffer.from(cert.textContent, "base64")).toString(),
      getCertFromKeyInfo: () => null,
    });
    verifier.loadSignature(assinatura);
    if (!verifier.checkSignature(assinada)) throw Error();
  } catch {
    falhar(422, "A assinatura do XML fiscal não pôde ser validada.");
  }
  const itens = new Map();
  for (const det of filhos(info, "det")) {
    const p = unico(det, "prod");
    const codigo = texto(valor(p, "cProd"), 80);
    const qtd = numero(valor(p, "qCom"), 4);
    if (!codigo || !qtd) falhar(422, "Confira os itens da NF-e.");
    itens.set(codigo, (itens.get(codigo) || 0) + qtd);
  }
  if (!itens.size || itens.size > 200) falhar(422, "Confira os itens da NF-e.");
  const total = unico(info, "total");
  return {
    chave,
    assinada,
    referencias: filhos(ide,"NFref").map(ref=>valor(ref,"refNFe")),
    emitente,
    pessoa: valor(emit, "xNome"),
    destinatario: valor(dest, "CNPJ") || valor(dest, "CPF"),
    numero: valor(ide, "nNF"),
    data: dia(valor(ide, "dhEmi")?.slice(0, 10)),
    protocolo: valor(prot, "nProt"),
    itens: [...itens].map(([codigo, qtd]) => ({ codigo, qtd })),
    valor: valor(total, "vNFTot") || valor(unico(total, "ICMSTot"), "vNF"),
  };
}

export async function validarNfeAnexada(bytes, pfx, senha) {
  const nota = lerNfeProtocolada(bytes);
  if (nota.emitente !== (await emitenteProducao()))
    falhar(422, "O XML precisa ter sido emitido pelo CNPJ da Rodrinoxpro configurado no portal.");
  if (!pfx || !senha) falhar(422, "Informe o certificado A1 e a senha para consultar a SEFAZ.");
  const identidade = abrirA1(pfx, senha);
  let result;
  try {
    result = await processProduction(nota.assinada, nota.chave, identidade, false);
  } catch (e) {
    throw transportError(e);
  } finally {
    identidade.key.fill(0);
  }
  if (!result.autorizada || result.protocolo !== nota.protocolo)
    falhar(409, "A SEFAZ não confirmou a autorização vigente desta NF-e.");
  return { ...nota, xml: result.xml };
}

export function conferirServico(bytes, b) {
  const pdf = bytes.subarray(0, 5).toString() === "%PDF-";
  if (!pdf) {
    let xml;
    try {
      xml = parseXml(bytes.toString("utf8"));
    } catch {
      falhar(422, "Envie o XML ou PDF da NFS-e.");
    }
    if (b.externa === "1" && Array.from(xml.getElementsByTagNameNS("*","tpAmb")).some(n => n.textContent.trim() !== "1"))
      falhar(422, "Selecione uma NFS-e emitida em produção.");
    if (
      !["NFSe", "Nfse", "CompNfse", "ConsultarNfseResposta"].includes(xml.documentElement.localName)
    )
      falhar(422, "Selecione o XML da NFS-e emitida.");
    if (b.documentoExterno) {
      const all=(parent,...names)=>Array.from(parent?.getElementsByTagName("*")||[]).filter(n=>names.includes(n.localName));
      const direct=(parent,...names)=>Array.from(parent?.childNodes||[]).find(n=>names.includes(n.localName))?.textContent?.trim();
      const read=(parent,...names)=>all(parent,...names)[0]?.textContent?.trim();
      const notas=all(xml,"InfNfse","infNFSe");
      if(notas.length!==1) falhar(422,"O XML precisa conter uma única NFS-e emitida.");
      const info=notas[0], nacional=info.localName==="infNFSe";
      const prestador=all(info,"PrestadorServico","Prestador","emit")[0], tomador=all(info,"TomadorServico","Tomador","toma")[0];
      const numeroXml=direct(info,"Numero","nNFSe");
      const codigoXml=direct(info,"CodigoVerificacao")||(nacional?info.getAttribute("Id")?.replace(/^NFS/i,""):"");
      const dataXml=direct(info,"DataEmissao","dhProc")||read(info,"dhEmi");
      const valorXml=read(info,"ValorServicos","vServ");
      const cnpjXml=read(prestador,"Cnpj","CNPJ"), tomadorXml=read(tomador,"Cnpj","CNPJ","Cpf","CPF");
      if ((numeroXml&&numeroXml!==String(b.numero).trim()) ||
          (codigoXml&&codigoXml.toUpperCase()!==String(b.codigo).trim().toUpperCase()) ||
          (dataXml&&/^\d{4}-\d{2}-\d{2}/.test(dataXml)&&dataXml.slice(0,10)!==b.data) ||
          (cnpjXml&&codigoDocumento(cnpjXml)!==codigoDocumento(b.prestador||"")) ||
          (tomadorXml&&codigoDocumento(tomadorXml)!==codigoDocumento(b.tomador||"")) ||
          (valorXml&&numero(valorXml)!==numero(b.valor)))
        falhar(422,"Os dados informados não correspondem ao XML anexado. Confira a nota fiscal.");
    }
  }
  const codigo = texto(b.codigo, 70);
  const prestador = codigoDocumento(texto(b.prestador, 25));
  const tomador = codigoDocumento(texto(b.tomador, 25));
  if (
    b.conferida !== "1" ||
    !["nacional", "giss"].includes(b.emissor) ||
    !codigo ||
    !/^[a-z0-9-]+$/i.test(codigo) ||
    !texto(b.numero, 100) ||
    !/^\d{14}$/.test(prestador) ||
    !/^(\d{11}|\d{14})$/.test(tomador)
  )
    falhar(
      422,
      "Confira a NFS-e no portal oficial e preencha número, código de verificação e documentos.",
    );
  return { codigo, prestador, tomador, pdf };
}

export async function arquivoDaNota(db, os, doc, extensao, bytes) {
  await db("INSERT INTO of_documento_arquivo(doc,os,nome,mime,conteudo,sha) VALUES(?,?,?,?,?,?)", [
    doc,
    os,
    "nota-os-" + doc + "." + extensao,
    extensao === "pdf" ? "application/pdf" : "application/xml",
    bytes,
    hash(bytes),
  ]);
}

async function vincularRetornosPendentes(db,os,remessaId,dadosRemessa){
  const pendentes=await db("SELECT id,dados FROM of_documento WHERE os=? AND tipo='Retorno' AND estado='Registrado' AND JSON_EXTRACT(dados,'$.retornoPendenteRemessa')=true FOR UPDATE",[os.id]);
  if(!pendentes.length)return;
  const itens=(dadosRemessa?.itens||[]).map(i=>({codigo:i.codigo,qtd:Number(i.qtd)||0})).filter(i=>i.codigo&&i.qtd>0);
  for(const p of pendentes){
    const d=JSON.parse(p.dados);
    d.origem=remessaId;
    d.itens=itens;
    d.retornoPendenteRemessa=false;
    d.vinculoRemessaAutomatico=true;
    d.vinculadoEm=new Date().toISOString();
    await db("UPDATE of_documento SET dados=? WHERE id=? AND os=?",[JSON.stringify(d),p.id,os.id]);
  }
}

// PDF de entrada é evidência recebida, não uma autorização eletrônica validada pelo portal.
export async function excluirDocumentoFiscalAnexado(db, os, docId) {
  const [doc] = await db("SELECT id,tipo,estado,dados,chave_oficial,protocolo FROM of_documento WHERE id=? AND os=? FOR UPDATE",[docId,os.id]);
  if (!doc || !["Remessa","Retorno"].includes(doc.tipo)) falhar(404,"Documento fiscal anexado não encontrado nesta OS.");
  const dados = JSON.parse(doc.dados || "{}");
  const pdfSomente =
    (doc.tipo==="Remessa" && (dados.remessaPdfAutomatico || dados.remessaPdfManual || dados.remessaPendente)) ||
    (doc.tipo==="Retorno" && dados.retornoPdfManual);
  if (!pdfSomente)
    falhar(409,"Este documento possui XML ou validação fiscal. Use o fluxo fiscal de cancelamento/desvinculação, não a exclusão simples.");
  const [titulo] = await db("SELECT id FROM of_titulo WHERE doc=? LIMIT 1 FOR UPDATE",[doc.id]);
  if (titulo) falhar(409,"Este documento possui lançamento financeiro vinculado e não pode ser excluído por esta opção.");
  if (doc.tipo==="Remessa") {
    const [retorno] = await db("SELECT id FROM of_documento WHERE os=? AND tipo='Retorno' AND estado<>'Cancelado' AND JSON_EXTRACT(dados,'$.origem')=? LIMIT 1 FOR UPDATE",[os.id,doc.id]);
    if (retorno) falhar(409,"Esta remessa já possui retorno vinculado. Exclua ou trate o retorno antes da remessa.");
  }
  // Instalações anteriores criavam esta tabela apenas ao importar XML/PDF externo.
  // A ausência da tabela implica ausência de anexos nela; mantenha os demais bloqueios fiscais.
  try {
    await db("DELETE FROM of_nota_externa WHERE doc=? AND os=?",[doc.id,os.id]);
  } catch (e) {
    if (e.code !== "ER_NO_SUCH_TABLE") throw e;
  }
  await db("DELETE FROM of_documento_arquivo WHERE doc=? AND os=?",[doc.id,os.id]);
  const removido = await db("DELETE FROM of_documento WHERE id=? AND os=?",[doc.id,os.id]);
  if (!removido.affectedRows) falhar(409,"O documento mudou. Atualize a OS antes de tentar novamente.");
  return {id:doc.id,tipo:doc.tipo,excluido:true};
}

export async function importarRemessaPdf(db, os, b, pdf, emitente) {
  if (pdf?.subarray(0,5).toString() !== "%PDF-" || pdf.length > 5 * 1024 * 1024 || (b.confirmada !== "1" && b.leituraAutomatica !== true))
    falhar(422,"Selecione o PDF da remessa e confirme a conferência.");
  const chaveEntrada = texto(b.chaveEntrada, 70).replace(/\s/g,"");
  if (chaveEntrada && (!/^\d{44}$/.test(chaveEntrada) || chaveEntrada.slice(20,22) !== "55" || chaveEntrada.slice(6,20) === emitente))
    falhar(422,"Confira a chave de acesso da NF-e de remessa do cliente.");
  const pessoa = texto(b.pessoa,200), numeroDoc = texto(b.numero,100);
  if (!pessoa || !numeroDoc) falhar(422,"Informe o remetente e o número da nota.");
  const itens = texto(b.itensRemessa,4096).split(/\r?\n/).filter(l=>l.trim()).map(l=>{
    const partes=l.split(";");
    if(partes.length!==2) falhar(422,"Informe os itens no formato código;quantidade.");
    return {codigo:partes[0].trim(),quantidade:partes[1].trim()};
  });
  const [existente] = await db("SELECT d.id,d.os,d.estado FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.tipo='Remessa' AND d.estado<>'Cancelado' AND a.sha=? LIMIT 1 FOR UPDATE",[hash(pdf)]);
  if (existente) {
    if (String(existente.os)!==String(os.id)) falhar(409,"O PDF desta remessa já está em outra OS.");
    return {id:existente.id,pendente:existente.estado==="Rascunho"};
  }
  if (chaveEntrada) {
    const [anterior] = await db("SELECT id FROM of_documento WHERE tipo='Remessa' AND estado<>'Cancelado' AND (chave_oficial=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada'))=?) LIMIT 1 FOR UPDATE",["REMESSA:"+chaveEntrada,chaveEntrada]);
    if (anterior) falhar(409,"A remessa já está cadastrada. Consulte o registro existente.");
  }
  const doc = await documento(db,os,{tipo:"Remessa",numero:numeroDoc,pessoa,data:b.data,chaveEntrada,itens});
  const [r] = await db("SELECT dados FROM of_documento WHERE id=?",[doc.id]);
  const dados={...JSON.parse(r.dados),...(b.leituraAutomatica===true?{remessaPdfAutomatico:true}:{remessaPdfManual:true}),...(chaveEntrada?{remetente:chaveEntrada.slice(6,20)}:{})};
  await db("UPDATE of_documento SET dados=? WHERE id=?",[JSON.stringify(dados),doc.id]);
  await arquivoDaNota(db,os.id,doc.id,"pdf",pdf);
  const [remessaSalva]=await db("SELECT dados FROM of_documento WHERE id=?",[doc.id]);
  await vincularRetornosPendentes(db,os,doc.id,JSON.parse(remessaSalva.dados));
  return {id:doc.id};
}

export async function guardarRemessaPendente(db, os, pdf, motivo, chaveDetectada) {
  const [existente]=await db("SELECT d.id,d.os,d.estado FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.tipo='Remessa' AND d.estado<>'Cancelado' AND a.sha=? LIMIT 1 FOR UPDATE",[hash(pdf)]);
  if(existente){
    if(String(existente.os)!==String(os.id))falhar(409,"O PDF desta remessa já está em outra OS.");
    return {id:existente.id,pendente:existente.estado==="Rascunho"};
  }
  const dados={numero:"",pessoa:"",data:"",forma:"",total:0,parcelas:[],itens:[],origem:null,chaveEntrada:"",remessaPendente:true,motivoLeitura:motivo,chaveDetectada:chaveDetectada||""};
  const r=await db("INSERT INTO of_documento(os,tipo,estado,dados,chave_oficial) VALUES(?,?,'Rascunho',?,NULL)",[os.id,"Remessa",JSON.stringify(dados)]);
  await arquivoDaNota(db,os.id,r.insertId,"pdf",pdf);
  return {id:r.insertId,pendente:true};
}

export async function completarRemessaPendente(db,os,id,nota,xml,emitente,autor){
  if(nota.destinatario!==emitente||nota.emitente===emitente)falhar(422,"A remessa precisa ter a Rodrinoxpro como destinatária.");
  const [r]=await db("SELECT d.id,d.dados,a.conteudo FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.os=? AND d.id=? AND d.tipo='Remessa' AND d.estado='Rascunho' AND a.mime='application/pdf' FOR UPDATE",[os.id,id]);
  if(!r||!JSON.parse(r.dados).remessaPendente)falhar(409,"Remessa pendente não localizada nesta OS.");
  const anterior=JSON.parse(r.dados);
  if(anterior.chaveDetectada&&anterior.chaveDetectada!==nota.chave)falhar(422,"O XML não corresponde à chave encontrada no PDF.");
  const [duplicada]=await db("SELECT id FROM of_documento WHERE id<>? AND tipo='Remessa' AND estado<>'Cancelado' AND (chave_oficial=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada'))=?) LIMIT 1 FOR UPDATE",[id,"REMESSA:"+nota.chave,nota.chave]);
  if(duplicada)falhar(409,"Esta remessa já está registrada.");
  const dados={numero:nota.numero,pessoa:nota.pessoa,data:nota.data,forma:"",total:0,parcelas:[],itens:nota.itens,origem:null,chaveEntrada:nota.chave,remetente:nota.emitente,externa:1,remessaXmlComplementar:true};
  await db("INSERT INTO of_nota_externa(doc,os,xml,pdf,autor) VALUES(?,?,?,?,?)",[id,os.id,xml,r.conteudo,autor]);
  await db("UPDATE of_documento SET estado='Registrado',dados=?,chave_oficial=?,protocolo=? WHERE id=? AND os=?",[JSON.stringify(dados),"REMESSA:"+nota.chave,nota.protocolo,id,os.id]);
  return {id,pendente:false};
}

export async function importarRemessa(db, os, nota, bytes, emitente) {
  if (nota.destinatario !== emitente || nota.emitente === emitente)
    falhar(422, "A remessa precisa ter a Rodrinoxpro como destinatária.");
  const chave = "REMESSA:" + nota.chave;
  const [anterior] = await db("SELECT id,os FROM of_documento WHERE chave_oficial=? FOR UPDATE", [
    chave,
  ]);
  if (anterior) {
    if (anterior.os !== os.id) falhar(409, "O XML completo desta remessa já está em outra OS.");
    return { id: anterior.id };
  }
  const [legado] = await db(
    "SELECT id FROM of_documento WHERE os=? AND tipo='Remessa' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada'))=? LIMIT 1",
    [os.id, nota.chave],
  );
  if (legado)
    falhar(409, "A remessa já foi registrada manualmente. Anexe o XML no registro existente.");
  const doc = await documento(db, os, {
    tipo: "Remessa",
    numero: nota.numero,
    data: nota.data,
    pessoa: nota.pessoa,
    chaveEntrada: nota.chave,
    itens: nota.itens.map(({ codigo, qtd }) => ({ codigo, quantidade: (qtd / 10000).toFixed(4) })),
  });
  const [r] = await db("SELECT dados FROM of_documento WHERE id=?", [doc.id]);
  const dados = { ...JSON.parse(r.dados), remetente: nota.emitente };
  await db("UPDATE of_documento SET chave_oficial=?,protocolo=?,dados=? WHERE id=?", [
    chave,
    nota.protocolo,
    JSON.stringify(dados),
    doc.id,
  ]);
  await arquivoDaNota(db, os.id, doc.id, "xml", bytes);
  await vincularRetornosPendentes(db,os,doc.id,dados);
  return { id: doc.id };
}

export async function anexarFaturamento(db, os, b, nota, bytes, usuario, cnpj) {
  const tipo = b.tipo;
  const fiscal = os.dados.destinatarioFiscal?.documento || os.dados.destino?.documento || os.dados.cnpj;
  const cliente = os.dados.destinatarioFiscal?.cliente || os.dados.destino?.cliente || os.dados.cliente;
  if (!fiscal || (!os.dados.destino && !os.dados.conferido))
    falhar(409, "Confira os dados fiscais do adquirente da OS.");
  if (tipo === "NFS-e" && nota.prestador !== cnpj)
    falhar(422, "A NFS-e precisa ter sido emitida pelo CNPJ da Rodrinoxpro.");
  if (
    codigoDocumento(tipo === "NF-e" ? nota.destinatario : nota.tomador) !== codigoDocumento(fiscal)
  )
    falhar(422, "O destinatário ou tomador da nota difere do adquirente da OS.");
  const chave = tipo === "NF-e" ? nota.chave : ["NFSE", cnpj, b.emissor, nota.codigo].join(":");
  const [ja] = await db(
    "SELECT id,os,estado,tipo FROM of_documento WHERE chave_oficial=? FOR UPDATE",
    [chave],
  );
  if (ja) {
    if (ja.os === os.id && ja.tipo === tipo && ja.estado === "Autorizado" && (!b.documentoExterno || String(ja.id) === String(b.documentoExterno)))
      return { id: ja.id, estado: ja.estado };
    falhar(409, "A nota já está vinculada a outro documento. Confira o registro existente.");
  }
  const doc = await documento(
    db,
    os,
    {
      tipo,
      ...(b.externa === "1" && tipo === "NFS-e" && b.documentoExterno ? { documentoExterno: b.documentoExterno } : {}),
      numero: tipo === "NF-e" ? nota.numero : b.numero,
      data: tipo === "NF-e" ? nota.data : b.data,
      valor: tipo === "NF-e" ? nota.valor : b.valor,
      pessoa: cliente,
      forma: b.forma,
      parcelas: String(b.vencimentos ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .map((data) => ({ data })),
    },
    true,
  );
  const [r] = await db("SELECT * FROM of_documento WHERE id=?", [doc.id]);
  const dados = {
    ...JSON.parse(r.dados),
    conferencia: tipo === "NF-e" ? "SEFAZ-SP" : "manual",
    ...(b.externa === "1" ? { externa: 1 } : {}),
    ...(tipo === "NFS-e" ? { emissor: b.emissor, autorConferencia: usuario.nome } : {}),
  };
  await arquivoDaNota(
    db,
    os.id,
    doc.id,
    nota.pdf ? "pdf" : "xml",
    tipo === "NF-e" ? Buffer.from(nota.xml) : bytes,
  );
  await autorizarDocumento(db, os, r, dados, chave, tipo === "NF-e" ? nota.protocolo : nota.codigo);
  return { id: doc.id, estado: "Autorizado", conferencia: dados.conferencia };
}

export async function importarRetornoPdf(db, os, b, pdf) {
  if (pdf?.subarray(0,5).toString() !== "%PDF-" || pdf.length > 5 * 1024 * 1024 || b.confirmada !== "1")
    falhar(422,"Selecione o PDF do retorno e confirme a conferência.");
  const numeroDoc=texto(b.numero,100),data=dia(b.data),chaveRetorno=texto(b.chaveRetorno,70).replace(/\s/g,"");
  if(!numeroDoc||!data)falhar(422,"Não foi possível identificar número e data da nota de retorno.");
  if(chaveRetorno&&(!/^\d{44}$/.test(chaveRetorno)||chaveRetorno.slice(20,22)!=="55"))
    falhar(422,"Confira a chave de acesso da nota de retorno.");
  const digest=hash(pdf);
  const [existente]=await db("SELECT d.id,d.os FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.tipo='Retorno' AND d.estado<>'Cancelado' AND a.sha=? LIMIT 1 FOR UPDATE",[digest]);
  if(existente){
    if(String(existente.os)!==String(os.id))falhar(409,"Este PDF de retorno já está vinculado a outra OS.");
    return {id:existente.id};
  }
  if(chaveRetorno){
    const [mesmaChave]=await db("SELECT id,os,tipo,estado FROM of_documento WHERE chave_oficial=? AND estado<>'Cancelado' LIMIT 1 FOR UPDATE",["RETORNO-PDF:"+chaveRetorno]);
    if(mesmaChave){
      if(String(mesmaChave.os)!==String(os.id)||mesmaChave.tipo!=="Retorno")falhar(409,"Esta nota de retorno já está vinculada a outra OS.");
      return {id:mesmaChave.id,estado:mesmaChave.estado};
    }
  }
  const remessas=await db("SELECT id,dados FROM of_documento WHERE os=? AND tipo='Remessa' AND estado='Registrado' ORDER BY id DESC FOR UPDATE",[os.id]);
  if(remessas.length>1)falhar(409,"Há mais de uma remessa nesta OS. Vincule o retorno manualmente.");
  let id;
  if(remessas.length===1){
    const origem=remessas[0],dadosRemessa=JSON.parse(origem.dados);
    const itens=(dadosRemessa.itens||[]).map(i=>({codigo:i.codigo,quantidade:String((Number(i.qtd)||0)/10000)})).filter(i=>i.codigo&&Number(i.quantidade)>0);
    if(!itens.length)falhar(409,"A remessa desta OS não possui itens válidos para o retorno.");
    let [rascunho]=await db("SELECT id,dados FROM of_documento WHERE os=? AND tipo='Retorno' AND estado='Rascunho' AND JSON_EXTRACT(dados,'$.origem')=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[os.id,origem.id]);
    if(rascunho){
      id=rascunho.id;
      const atual={...JSON.parse(rascunho.dados),numero:numeroDoc,data,conferencia:"PDF externo",externa:1,retornoPdfManual:true,retornoPendenteRemessa:false,...(chaveRetorno?{chaveRetorno}:{})};
      await db("UPDATE of_documento SET estado='Registrado',dados=?,chave_oficial=? WHERE id=?",[JSON.stringify(atual),chaveRetorno?"RETORNO-PDF:"+chaveRetorno:null,id]);
    }else{
      const doc=await documento(db,os,{tipo:"Retorno",origem:origem.id,numero:numeroDoc,data,pessoa:dadosRemessa.pessoa,itens});
      id=doc.id;
      const [row]=await db("SELECT dados FROM of_documento WHERE id=?",[id]);
      const atual={...JSON.parse(row.dados),conferencia:"PDF externo",externa:1,retornoPdfManual:true,retornoPendenteRemessa:false,...(chaveRetorno?{chaveRetorno}:{})};
      await db("UPDATE of_documento SET estado='Registrado',dados=?,chave_oficial=? WHERE id=?",[JSON.stringify(atual),chaveRetorno?"RETORNO-PDF:"+chaveRetorno:null,id]);
    }
  }else{
    const dados={
      numero:numeroDoc,data,forma:"",pessoa:"",total:0,parcelas:[],itens:[],origem:null,
      conferencia:"PDF externo",externa:1,retornoPdfManual:true,retornoPendenteRemessa:true,
      ...(chaveRetorno?{chaveRetorno}:{})
    };
    const r=await db("INSERT INTO of_documento(os,tipo,estado,dados,chave_oficial) VALUES(?,'Retorno','Registrado',?,?)",
      [os.id,JSON.stringify(dados),chaveRetorno?"RETORNO-PDF:"+chaveRetorno:null]);
    id=r.insertId;
  }
  await arquivoDaNota(db,os.id,id,"pdf",pdf);
  return {id,estado:"Registrado",pendenteRemessa:remessas.length===0};
}

export async function anexarRetorno(db, os, nota, bytes) {
  const [existente] = await db("SELECT id,os,tipo,estado FROM of_documento WHERE chave_oficial=? FOR UPDATE", [nota.chave]);
  if (existente) {
    if (existente.os === os.id && existente.tipo === "Retorno" && existente.estado === "Autorizado") return existente;
    falhar(409, "Esta chave já está vinculada a outro documento.");
  }
  if (nota.referencias.length !== 1) falhar(422, "O retorno deve referenciar uma única remessa desta OS.");
  const [origem] = await db("SELECT id,dados FROM of_documento WHERE os=? AND tipo='Remessa' AND estado='Registrado' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada'))=? FOR UPDATE", [os.id, nota.referencias[0]]);
  if (!origem || nota.destinatario !== nota.referencias[0].slice(6,20))
    falhar(422, "Confira a remessa de origem e o destinatário do retorno.");
  const rascunhos = await db("SELECT id,dados FROM of_documento WHERE os=? AND tipo='Retorno' AND estado='Rascunho' AND chave_oficial IS NULL AND JSON_EXTRACT(dados,'$.origem')=? FOR UPDATE",[os.id,origem.id]);
  const iguais = rascunhos.filter(row => {
    const itens=JSON.parse(row.dados).itens;
    return itens.length===nota.itens.length && itens.every(item=>nota.itens.some(n=>n.codigo===item.codigo && n.qtd===item.qtd));
  });
  if (iguais.length>1) falhar(409,"Há mais de um retorno em rascunho com os mesmos itens. Confira a remessa.");
  const doc = iguais[0] || await documento(db, os, { tipo:"Retorno", origem:origem.id, numero:nota.numero, data:nota.data, pessoa:JSON.parse(origem.dados).pessoa,
    itens:nota.itens.map(i=>({codigo:i.codigo,quantidade:(i.qtd/10000).toFixed(4)})) });
  const [r] = await db("SELECT * FROM of_documento WHERE id=?", [doc.id]);
  const dados = {...JSON.parse(r.dados), numero:nota.numero, data:nota.data, conferencia:"SEFAZ-SP"};
  await arquivoDaNota(db,os.id,doc.id,"xml",bytes);
  await autorizarDocumento(db,os,r,dados,nota.chave,nota.protocolo);
  return doc;
}


export async function reprocessarRemessaPendente(db, os, id, ler, emitente) {
  const [r]=await db("SELECT d.id,d.dados,a.conteudo FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id AND a.os=d.os WHERE d.os=? AND d.id=? AND d.tipo='Remessa' AND d.estado='Rascunho' AND a.mime='application/pdf' FOR UPDATE",[os.id,id]);
  if(!r || !JSON.parse(r.dados).remessaPendente) falhar(409,"Remessa pendente não localizada nesta OS.");
  const anterior=JSON.parse(r.dados);
  let extraido;
  try { extraido=await ler(r.conteudo,emitente); }
  catch(e) {
    const motivo="PDF preservado. "+String(e.message||"Leitura incompleta.").slice(0,300)+" Confira manualmente ou complemente com XML.";
    await db("UPDATE of_documento SET dados=? WHERE id=? AND os=?",[JSON.stringify({...anterior,motivoLeitura:motivo}),id,os.id]);
    return {id,pendente:true,motivo};
  }
  const chave=extraido.chaveEntrada;
  if(anterior.chaveDetectada && anterior.chaveDetectada!==chave) falhar(422,"A chave extraída diverge da leitura anterior.");
  const [duplicada]=await db("SELECT id FROM of_documento WHERE id<>? AND tipo='Remessa' AND estado<>'Cancelado' AND (chave_oficial=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada'))=?) LIMIT 1 FOR UPDATE",[id,"REMESSA:"+chave,chave]);
  if(duplicada) falhar(409,"Esta remessa já está registrada.");
  const itens=extraido.itensRemessa.split("\n").map(l=>{const [codigo,q]=l.split(";");return {codigo:texto(codigo,80),qtd:numero(q,4)};});
  if(!itens.length||itens.length>200||itens.some(i=>!i.codigo||!i.qtd))falhar(422,"Confira os itens da remessa.");
  const dados={numero:extraido.numero,pessoa:extraido.pessoa,data:dia(extraido.data),forma:"",total:0,parcelas:[],itens,origem:null,chaveEntrada:chave,remetente:chave.slice(6,20),remessaPdfAutomatico:true,remessaPendente:false,reprocessadoEm:new Date().toISOString()};
  await db("UPDATE of_documento SET estado='Registrado',dados=? WHERE id=? AND os=?",[JSON.stringify(dados),id,os.id]);
  await vincularRetornosPendentes(db,os,id,dados);
  return {id,pendente:false};
}
