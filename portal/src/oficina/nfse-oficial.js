import {randomUUID} from "node:crypto";
import {SignedXml} from "xml-crypto";
import {q,transaction} from "../db.js";
import {evento,obter,falhar} from "./base.js";
import {emitenteProducao} from "../emitente-producao.js";
import {abrirA1} from "../nfe-a1.js";
import {certificadoA1Ler} from "../fiscal-certificado-vault.js";
import {parseXml} from "../nfe-homologacao.js";
import {vinculosSoap} from "../nfse-giss-homologacao.js";
import {chamarGiss} from "../nfse-giss-soap.js";
import {consultaXml,assinarConsultaGiss,resultadoMunicipal} from "../nfse-rps-teste.js";

const municipio="3525904";
const portal="https://gissv2-3525904.eiconbrasil.com.br";
const ws="https://ws-jundiai.giss.com.br/service-ws/nf/nfse-ws";
const schema=nome=>"http://www.giss.com.br/"+nome+"-v2_04.xsd";
const tipos=schema("tipos");
const ds="http://www.w3.org/2000/09/xmldsig#";
const c14n="http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const unico=(no,nome,ns=tipos)=>{
  const itens=Array.from(no?.childNodes||[]).filter(x=>x.localName===nome&&x.namespaceURI===ns);
  return itens.length===1?itens[0]:null;
};
const valor=(no,nome)=>unico(no,nome)?.textContent.trim()||"";
const pendencia="Sem confirmação municipal. Consulte o cancelamento antes de qualquer outra ação.";

async function arquivoMunicipal(n,formato,request){
  const options={redirect:"error",signal:AbortSignal.timeout(18000)};
  const r=await request(portal+"/service-declaracao/api/nota-autenticacao/",{
    ...options,method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({idCliente:Number(municipio),tipoPesquisa:1,numeroNota:n.numero,
      codigoVerificador:n.codigo,documento:n.cnpj})
  });
  const item=r.ok&&(await r.json()).conteudo;
  if(!item||String(item.idCliente)!==municipio||String(item.numeroNota)!==n.numero||
     item.codigoVerificador!==n.codigo||!Number.isSafeInteger(item.id)||item.id<1||
     Math.round(Number(item.valorServico)*100)!==Math.round(Number(n.valor)*100))
    falhar(502,"O GissOnline não confirmou a identificação e o valor da nota.");
  const arquivo=await request(portal+"/service-relatorio/api/relatorio/nota-autenticacao/"+formato+"/" +
    municipio+"/"+item.id+"/codigo-verificacao/"+encodeURIComponent(n.codigo),options);
  if(!arquivo.ok||(formato==="pdf"&&!arquivo.headers.get("content-type")?.startsWith("application/pdf")))
    falhar(502,"Arquivo indisponível no GissOnline. Tente novamente.");
  const chunks=[];
  let size=0;
  for await(const chunk of arquivo.body){
    size+=chunk.length;
    if(size>(formato==="pdf"?10000000:900000))falhar(502,"Arquivo municipal acima do limite.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function pdfMunicipal(n,request=fetch){
  const bytes=await arquivoMunicipal(n,"pdf",request);
  if(!bytes.subarray(0,5).equals(Buffer.from("%PDF-"))||!bytes.subarray(-1024).includes("%%EOF"))
    falhar(502,"Arquivo municipal incompleto.");
  return bytes;
}

async function nota(doc){
  if(!/^[1-9]\d{0,14}$/.test(doc))falhar(400,"Documento inválido.");
  const [row]=await q(`SELECT d.id,d.os,d.estado,d.dados,d.protocolo,d.chave_oficial,a.conteudo
    FROM of_documento d JOIN of_os o ON o.id=d.os AND o.excluida_em IS NULL
    JOIN of_documento_arquivo a ON a.doc=d.id AND a.os=d.os AND a.mime='application/xml'
    WHERE d.id=? AND d.tipo='NFS-e' AND d.estado IN ('Autorizado','Cancelado')`,[doc]);
  if(!row)falhar(404,"NFS-e oficial não encontrada.");
  const dados=JSON.parse(row.dados), g=dados.giss, numero=String(dados.numero), codigo=row.protocolo;
  const inf=unico(unico(parseXml(row.conteudo.toString("utf8")).documentElement,"Nfse"),"InfNfse");
  if(!g||dados.conferencia!=="GissOnline"||!/^\d{1,15}$/.test(numero)||!codigo||
    !/^[a-zA-Z0-9-]{1,30}$/.test(codigo)||!/^\d{1,15}$/.test(g.im)||g.cnpj!==await emitenteProducao()||
    row.chave_oficial!==["NFSE",g.cnpj,"giss",codigo].join(":")||
    valor(inf,"Numero")!==numero||valor(inf,"CodigoVerificacao")!==codigo)
    falhar(409,"Confira o vínculo da NFS-e com o XML autorizado.");
  return {...g,numero,codigo,doc,os:row.os,estado:row.estado,chave:row.chave_oficial,rps:g,xml:row.conteudo};
}

export function pedidoCancelamento(n,motivo,identidade){
  if(!["1","2","4"].includes(motivo)||!/^\d{1,15}$/.test(n.numero)||!/^\d{14}$/.test(n.cnpj)||!/^\d{1,15}$/.test(n.im))
    falhar(422,"Confira a identificação e o código de cancelamento.");
  const id="C"+n.numero;
  const xml='<p:CancelarNfseEnvio xmlns:p="'+schema("cancelar-nfse-envio")+'" xmlns:t="'+tipos+'">'+
    '<p:Pedido><t:InfPedidoCancelamento Id="'+id+'"><t:IdentificacaoNfse>'+
    '<t:Numero>'+n.numero+'</t:Numero><t:CpfCnpj><t:Cnpj>'+n.cnpj+'</t:Cnpj></t:CpfCnpj>'+
    '<t:InscricaoMunicipal>'+n.im+'</t:InscricaoMunicipal><t:CodigoMunicipio>'+municipio+'</t:CodigoMunicipio>'+
    '</t:IdentificacaoNfse><t:CodigoCancelamento>'+motivo+'</t:CodigoCancelamento>'+
    '</t:InfPedidoCancelamento></p:Pedido></p:CancelarNfseEnvio>';
  const sig=new SignedXml({privateKey:identidade.key,publicCert:identidade.leaf,
    signatureAlgorithm:ds+"rsa-sha1",canonicalizationAlgorithm:c14n});
  const xpath="//*[@Id='"+id+"']";
  sig.addReference({xpath,transforms:[ds+"enveloped-signature",c14n],digestAlgorithm:ds+"sha1"});
  sig.computeSignature(xml,{location:{reference:xpath,action:"after"}});
  const signed=sig.getSignedXml();
  const verificar=new SignedXml({publicCert:identidade.leaf,getCertFromKeyInfo:()=>null});
  verificar.loadSignature(parseXml(signed).getElementsByTagNameNS(ds,"Signature")[0]);
  if(!verificar.checkSignature(signed))falhar(422,"Assinatura do pedido inválida.");
  return signed;
}

// Jundiaí pode devolver zeros e omitir a IM no evento. Só aceitamos esse
// formato dentro da nota completa, com o RPS cancelado e os dados conferidos.
export function lerComprovanteMunicipal(xml,n){
  const comp=parseXml(xml).documentElement;
  if(comp.namespaceURI!==tipos||comp.localName!=="CompNfse")falhar(502,pendencia);
  const nota=unico(unico(comp,"Nfse"),"InfNfse");
  const declaracao=unico(unico(nota,"DeclaracaoPrestacaoServico"),"InfDeclaracaoPrestacaoServico");
  const rps=unico(declaracao,"Rps"),id=unico(rps,"IdentificacaoRps");
  const prestador=unico(declaracao,"Prestador");
  const tomador=unico(unico(unico(declaracao,"TomadorServico"),"IdentificacaoTomador"),"CpfCnpj");
  const total=valor(unico(unico(declaracao,"Servico"),"Valores"),"ValorServicos");
  if(valor(nota,"Numero")!==n.numero||valor(nota,"CodigoVerificacao")!==n.codigo||
     valor(unico(nota,"OrgaoGerador"),"CodigoMunicipio")!==municipio||
     valor(unico(prestador,"CpfCnpj"),"Cnpj")!==n.cnpj||valor(prestador,"InscricaoMunicipal")!==n.im||
     !n.tomador||valor(tomador,n.tomador.length===14?"Cnpj":"Cpf")!==n.tomador||
     !total||Number(total)!==Number(n.valor)||valor(rps,"Status")!=="2"||
     valor(id,"Numero")!==String(n.rps.numero)||valor(id,"Serie")!==n.rps.serie||valor(id,"Tipo")!=="1")
    falhar(502,pendencia);
  return confirmarEvento(comp,n,true);
}

async function recuperarCancelamento(n,usuario,pedido){
  const xml=(await arquivoMunicipal(n,"xml",fetch)).toString("utf8");
  const resultado=lerComprovanteMunicipal(xml,{...n,cancelamento:pedido});
  return gravar(n,usuario,pedido,resultado,xml);
}

export function lerCancelamento(xml,n,consulta=false){
  const raiz=parseXml(xml).documentElement;
  const ns=schema(consulta?"consultar-nfse-rps-resposta":"cancelar-nfse-resposta");
  if(raiz.namespaceURI!==ns||raiz.localName!==(consulta?"ConsultarNfseRpsResposta":"CancelarNfseResposta"))
    falhar(502,pendencia);
  const ret=consulta?unico(raiz,"CompNfse"):unico(raiz,"RetCancelamento",ns);
  const erros=Array.from(raiz.getElementsByTagNameNS(tipos,"MensagemRetorno"));
  if(!consulta&&!ret&&erros.length&&erros.every(x=>/^E\d+$/.test(valor(x,"Codigo")))){
    return {estado:"recusado",mensagem:erros.map(x=>["Codigo","Mensagem","Correcao"].map(k=>valor(x,k)).join(" ")).join(" / ").slice(0,650)};
  }
  if(erros.length)falhar(502,pendencia);
  return confirmarEvento(ret,n,false);
}

function confirmarEvento(ret,n,notaConferida){
  const conf=unico(unico(ret,"NfseCancelamento"),"Confirmacao");
  const inf=unico(unico(conf,"Pedido"),"InfPedidoCancelamento");
  const id=unico(inf,"IdentificacaoNfse"),hora=valor(conf,"DataHora");
  const cidade=valor(id,"CodigoMunicipio"),motivo=valor(inf,"CodigoCancelamento");
  const semIM=!Array.from(id?.childNodes||[]).some(x=>x.localName==="InscricaoMunicipal");
  const resumo=notaConferida&&cidade==="0"&&motivo==="0"&&semIM;
  const completo=cidade===municipio&&valor(id,"InscricaoMunicipal")===n.im&&motivo===n.cancelamento.motivo;
  if(!id||valor(id,"Numero")!==n.numero||valor(unico(id,"CpfCnpj"),"Cnpj")!==n.cnpj||
     !(resumo||completo)||!/^\d{4}-\d\d-\d\dT/.test(hora)||!Number.isFinite(Date.parse(hora)))
    falhar(502,pendencia);
  return {estado:"confirmado",hora,mensagem:"Cancelamento confirmado pelo GissOnline. Confira os recebíveis vinculados à OS."};
}

// Reserva local antes do SOAP. Em caso de timeout, só uma consulta é permitida.
async function gravar(n,usuario,pedido,resultado=null,recibo=null){
  return transaction(async db=>{
    const os=await obter(db,n.os,true);
    const [row]=await db("SELECT estado,dados,chave_oficial FROM of_documento WHERE id=? AND os=? AND tipo='NFS-e' FOR UPDATE",[n.doc,n.os]);
    if(row?.estado!=="Autorizado"||row.chave_oficial!==n.chave)falhar(409,"Atualize a NFS-e antes de prosseguir.");
    const dados=JSON.parse(row.dados),anterior=dados.giss.cancelamento;
    if(resultado?(anterior?.estado!=="pendente"||anterior.id!==pedido.id):
       (anterior?.id!==n.cancelamento?.id||anterior?.estado==="pendente"))
      falhar(409,"Já existe outra operação. Atualize a lista.");
    const confirmado=resultado?.estado==="confirmado";
    dados.giss.cancelamento={...pedido,...resultado};
    if(confirmado){
      dados.giss.reciboCancelamento=recibo;
      const outras=await db("SELECT id FROM of_documento WHERE os=? AND id<>? AND tipo IN ('NF-e','NFS-e') AND estado='Autorizado'",[n.os,n.doc]);
      if(!outras.length&&os.dados.faturamento==="Autorizado")
        await db("UPDATE of_os SET dados=JSON_SET(dados,'$.faturamento','Cancelado') WHERE id=?",[n.os]);
    }
    await db("UPDATE of_documento SET estado=?,dados=? WHERE id=? AND os=?",
      [confirmado?"Cancelado":"Autorizado",JSON.stringify(dados),n.doc,n.os]);
    await evento(db,n.os,"giss-cancelamento",randomUUID(),{doc:n.doc,nota:n.numero,...dados.giss.cancelamento},usuario);
    return dados.giss.cancelamento;
  });
}

export function validarPedido(n,b){
  if(n.estado!=="Autorizado"||b.confirmar!==true||String(n.os)!==b.os||
     b.numero!==n.numero||b.codigo!==n.codigo||!["1","2","4"].includes(b.motivo)||
     typeof b.justificativa!=="string"||b.justificativa.trim().length<15||b.justificativa.length>255)
    falhar(422,"Confira a nota, a OS, o motivo, a justificativa e a confirmação.");
  if(n.cancelamento?.estado==="pendente")falhar(409,pendencia);
  return {id:randomUUID(),estado:"pendente",motivo:b.motivo,justificativa:b.justificativa.trim(),data:new Date().toISOString()};
}

async function cancelar(n,req,op){
  const consulta=op==="consultar-cancelamento", conferir=op==="conferir";
  if(n.estado!=="Autorizado")falhar(409,"Atualize a situação da NFS-e.");
  const pedido=consulta||conferir?n.cancelamento:validarPedido(n,req.body);
  if(consulta&&pedido?.estado!=="pendente")falhar(409,"Nenhum cancelamento pendente.");
  if(consulta){
    try{return await recuperarCancelamento(n,req.usuario,pedido);}
    catch{ /* Se o XML público ainda não estiver disponível, consultar via A1. */ }
  }
  const a1=process.env.SEFAZ_PFX_BASE64&&process.env.SEFAZ_PFX_PASSWORD?
    {pfx:Buffer.from(process.env.SEFAZ_PFX_BASE64,"base64"),senha:process.env.SEFAZ_PFX_PASSWORD}:await certificadoA1Ler();
  let identidade,reservado=false;
  try{
    if(!a1?.pfx||!a1.senha)falhar(409,"Configure o certificado A1.");
    identidade=abrirA1(a1.pfx,a1.senha);
    const acoes=await vinculosSoap(identidade,undefined,new URL(ws+"?wsdl"));
    const chamar=(op,xml)=>chamarGiss(op,xml,identidade,acoes,ws);
    const rps={...n.rps,protocolo:null};
    const atual=await chamar("ConsultarNfsePorRps",assinarConsultaGiss(consultaXml(rps),identidade));
    if(consulta){
      const retorno=lerCancelamento(atual,n,true);
      return await gravar(n,req.usuario,pedido,retorno,atual);
    }
    const prova=resultadoMunicipal("ConsultarNfsePorRps",atual,rps);
    if(prova.estado!=="Autorizado"||prova.nota!==n.numero||prova.verificacao!==n.codigo)
      falhar(409,"O GissOnline não confirmou esta NFS-e ativa. Nenhum pedido enviado.");
    if(!acoes.has("CancelarNfse"))falhar(409,"Cancelamento indisponível no serviço municipal.");
    if(conferir)return {numero:n.numero,codigo:n.codigo,estado:"Autorizado"};
    const xml=pedidoCancelamento(n,pedido.motivo,identidade);
    await gravar(n,req.usuario,pedido);
    reservado=true;
    const resposta=await chamar("CancelarNfse",xml);
    const retorno=lerCancelamento(resposta,{...n,cancelamento:pedido});
    return await gravar(n,req.usuario,pedido,retorno,resposta);
  }catch(e){
    if(reservado){
      try{return await recuperarCancelamento(n,req.usuario,pedido);}
      catch{falhar(409,pendencia);}
    }
    if(consulta)falhar(409,pendencia);
    if(e.oficina)throw e;
    falhar(502,"Não foi possível validar a nota e o A1 junto ao GissOnline. Nenhum pedido enviado.");
  }finally{
    identidade?.key.fill(0);
    a1?.pfx?.fill(0);
  }
}

export function montarNfseOficial(router,wrap,root){
  const rota=root+"/nfse-oficial/:doc";
  const seguro=fn=>wrap(async(req,res)=>{
    try{await fn(req,res);}
    catch(e){res.status(e.oficina?e.status:502).json({erro:e.oficina?e.message:"Não foi possível obter o documento oficial agora. Tente novamente."});}
  });
  router.get(rota+"/:arquivo",seguro(async(req,res)=>{
    if(!req.fiscalAccess?.acesso)falhar(403,"Sem permissão fiscal.");
    const n=await nota(req.params.doc),tipo=req.params.arquivo;
    if(!["pdf","xml","recibo"].includes(tipo))falhar(404,"Formato indisponível.");
    const pdf=tipo==="pdf",recibo=tipo==="recibo";
    if(recibo&&!n.reciboCancelamento)falhar(404,"Sem comprovante municipal.");
    const bytes=pdf?await pdfMunicipal(n):recibo?Buffer.from(n.reciboCancelamento):n.xml;
    const nome=(recibo?"Cancelamento-":"")+"NFSe-"+n.numero+"-OS-"+n.os+(pdf?".pdf":".xml");
    res.set("Content-Disposition",(pdf&&req.query.baixar!=="1"?"inline":"attachment")+'; filename="'+nome+'"')
      .set("X-Content-Type-Options","nosniff").type(pdf?"application/pdf":"application/xml").send(bytes);
  }));
  for(const op of ["cancelar","consultar-cancelamento","conferir"]){
    router.post(rota+"/"+op,seguro(async(req,res)=>{
      if(!req.fiscalAccess?.administrar||req.usuario?.perfil!=="admin")falhar(403,"Apenas administradores podem gerenciar cancelamentos.");
      const n=await nota(req.params.doc);
      res.json(await cancelar(n,req,op));
    }));
  }
}
