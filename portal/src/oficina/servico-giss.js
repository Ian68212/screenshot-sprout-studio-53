import { randomUUID } from "node:crypto";
import { q, transaction } from "../db.js";
import { abrirA1 } from "../nfe-a1.js";
import { emitenteProducao } from "../emitente-producao.js";
import { parseXml } from "../nfe-homologacao.js";
import { assinarXmlLote, consultaXml, resultadoMunicipal } from "../nfse-rps-teste.js";
import { vinculosSoap } from "../nfse-giss-homologacao.js";
import { chamarGiss } from "../nfse-giss-soap.js";
import { obter, natural, falhar, evento } from "./base.js";
import { documento, autorizarDocumento } from "./financeiro.js";
import { arquivoDaNota } from "./notas-anexadas.js";
import { codigoDocumento } from "./clientes.js";
import { certificadoA1Ler } from "../fiscal-certificado-vault.js";

const servico = "https://ws-jundiai.giss.com.br/service-ws/nf/nfse-ws";
const ns = "http://www.giss.com.br/tipos-v2_04.xsd";
const envio = "http://www.giss.com.br/enviar-lote-rps-envio-v2_04.xsd";
function unico(no, nome, dominio = ns) {
  const filhos = Array.from(no?.childNodes || []).filter(n => n.localName === nome && n.namespaceURI === dominio);
  if (filhos.length !== 1) falhar(422, "Confira o campo " + nome + " no lote de um único RPS.");
  return filhos[0];
}
const valor = (no, nome) => unico(no, nome).textContent.trim();
export function lerLote(xml) {
  const root = parseXml(xml).documentElement;
  if (root.localName !== "EnviarLoteRpsEnvio" || root.namespaceURI !== envio ||
      root.getElementsByTagNameNS("*","Signature").length || root.getElementsByTagNameNS("*","InfDeclaracaoPrestacaoServico").length !== 1)
    falhar(422, "Selecione um lote GissOnline 2.04 sem assinatura, com um único RPS.");
  const lote = unico(root, "LoteRps", envio);
  const inf = unico(unico(unico(lote, "ListaRps"), "Rps"), "InfDeclaracaoPrestacaoServico");
  const rps = unico(inf, "Rps"), id = unico(rps, "IdentificacaoRps");
  const prestador = unico(inf, "Prestador"), prestadorLote = unico(lote,"Prestador");
  const tomador = unico(unico(unico(inf,"TomadorServico"),"IdentificacaoTomador"),"CpfCnpj");
  const fiscal = Array.from(tomador.childNodes).filter(n=>n.nodeType===1);
  const serv = unico(inf, "Servico");
  const r = {
    lote: valor(lote,"NumeroLote"), numero: valor(id,"Numero"), serie: valor(id,"Serie"),
    cnpj: valor(unico(prestador,"CpfCnpj"),"Cnpj"), im: valor(prestador,"InscricaoMunicipal"),
    tomador: fiscal.length === 1 && ["Cpf","Cnpj"].includes(fiscal[0].localName) ? fiscal[0].textContent.trim() : "",
    dia: valor(rps,"DataEmissao"), descricao: valor(serv,"Discriminacao"),
    valor: valor(unico(serv,"Valores"),"ValorServicos")
  };
  const ids = [inf.getAttribute("Id"), lote.getAttribute("Id")];
  const todos = [root,...Array.from(root.getElementsByTagName("*"))];
  if (!ids.every(id=>/^[A-Za-z_][\w.-]{0,80}$/.test(id) && todos.filter(n=>n.getAttribute("Id")===id).length===1) ||
      lote.getAttribute("versao")!=="2.04" || valor(lote,"QuantidadeRps")!=="1" ||
      valor(id,"Tipo")!=="1" || valor(rps,"Status")!=="1" ||
      r.cnpj !== valor(unico(prestadorLote,"CpfCnpj"),"Cnpj") || r.im !== valor(prestadorLote,"InscricaoMunicipal") ||
      !/^\d{14}$/.test(r.cnpj) || !/^\d{1,15}$/.test(r.im) || !/^(\d{11}|\d{14})$/.test(r.tomador) ||
      !/^[1-9]\d{0,14}$/.test(r.lote) || !/^[1-9]\d{0,14}$/.test(r.numero) || !/^[A-Za-z0-9]{1,5}$/.test(r.serie) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.dia) || !/^\d{1,12}(\.\d{1,2})?$/.test(r.valor) || !Number(r.valor) || !r.descricao)
    falhar(422,"Confira a identificação, prestador, tomador, valor e data do RPS.");
  return { r, ids };
}
const adquirente = os => codigoDocumento(os.dados.destinatarioFiscal?.documento || os.dados.destino?.documento || os.dados.cnpj);
export async function operarServicoGiss(req) {
  const enviado = req.files?.certificado?.[0]?.buffer;
  let protegido=null,pfx,senha;
  if(enviado){pfx=enviado;senha=req.body.senha;}
  else if(process.env.SEFAZ_PFX_BASE64&&process.env.SEFAZ_PFX_PASSWORD){pfx=Buffer.from(process.env.SEFAZ_PFX_BASE64,"base64");senha=process.env.SEFAZ_PFX_PASSWORD;}
  else {protegido=await certificadoA1Ler();pfx=protegido?.pfx;senha=protegido?.senha;}
  let identidade;
  try {
    if (!pfx?.length || !senha) falhar(422,"Configure o certificado A1 no servidor antes de emitir a NFS-e.");
    identidade = abrirA1(pfx,senha);
    const cnpj = await emitenteProducao();
    const osId = natural(req.params.id);
    const acoes = await vinculosSoap(identidade, undefined, new URL(servico+"?wsdl"));
    await q("CREATE TABLE IF NOT EXISTS of_giss_rps (doc BIGINT UNSIGNED PRIMARY KEY, cnpj CHAR(14) NOT NULL, im VARCHAR(15) NOT NULL, serie VARCHAR(5) NOT NULL, numero VARCHAR(15) NOT NULL, lote VARCHAR(15) NOT NULL, UNIQUE KEY por_rps(cnpj,im,serie,numero), UNIQUE KEY por_lote(cnpj,im,lote)) ENGINE=InnoDB");
    let op, xml, r, doc;
    if (req.body.doc) {
      doc = natural(req.body.doc);
      const [row] = await q("SELECT dados,estado FROM of_documento WHERE id=? AND os=? AND tipo='NFS-e'",[doc,osId]);
      r = row && JSON.parse(row.dados).giss;
      if (!r || r.cnpj!==cnpj) falhar(404,"RPS não encontrado nesta OS.");
      if (row.estado==="Autorizado") return {estado:row.estado};
      op = r.protocolo ? "ConsultarLoteRps" : "ConsultarNfsePorRps";
      xml = consultaXml(r);
    } else {
      const bytes = req.files?.arquivo?.[0]?.buffer;
      if (!bytes?.length || bytes.length>400000) falhar(422,"Selecione o XML do lote de até 400 KB.");
      const source = bytes.toString("utf8"), lote = lerLote(source);
      r = lote.r;
      if (cnpj!==r.cnpj) falhar(422,"O prestador do RPS difere do emitente cadastrado.");
      xml = assinarXmlLote(source,lote.ids,identidade);
      doc = await transaction(async db=>{
        const os = await obter(db,osId,true);
        if (adquirente(os)!==r.tomador || (!os.dados.destino && !os.dados.conferido)) falhar(409,"Confira o tomador da OS e do RPS.");
        // NFS-e de serviço é independente do ciclo fiscal de remessa/retorno de mercadorias.
        // O bloqueio de saldo de remessas permanece no fluxo de NF-e principal/produto.
        let vencimentos=String(req.body.vencimentos||"").trim().split(/\s+/);
        if(req.body.prazoRecebimento!==undefined&&req.body.prazoRecebimento!==""){
          const prazo=Number(req.body.prazoRecebimento);
          if(!/^\d{1,4}$/.test(String(req.body.prazoRecebimento))||prazo>3650||vencimentos.length!==1)falhar(422,"Confira o prazo de pagamento.");
          const dt=new Date(r.dia+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+prazo);
          if(!Number.isFinite(dt.getTime()))falhar(422,"Data de emissão inválida.");
          vencimentos=[dt.toISOString().slice(0,10)];r.prazoRecebimento=prazo;
        }
        const d = await documento(db,os,{tipo:"NFS-e",numero:r.numero,data:r.dia,valor:r.valor,forma:req.body.forma,
          parcelas:vencimentos.map(data=>({data})),documentoVinculado:req.body.documentoVinculado},false);
        const [existenteRps]=await db("SELECT doc FROM of_giss_rps WHERE cnpj=? AND im=? AND serie=? AND numero=? FOR UPDATE",[r.cnpj,r.im,r.serie,r.numero]);
        if(existenteRps&&Number(existenteRps.doc)!==Number(d.id))falhar(409,"Este RPS já está vinculado a outro documento fiscal.");
        if(existenteRps)await db("UPDATE of_giss_rps SET lote=? WHERE doc=?",[r.lote,d.id]);
        else await db("INSERT INTO of_giss_rps(doc,cnpj,im,serie,numero,lote) VALUES(?,?,?,?,?,?)",[d.id,r.cnpj,r.im,r.serie,r.numero,r.lote]);
        await db("UPDATE of_documento SET estado='Em processamento', dados=JSON_SET(dados,'$.giss',JSON_EXTRACT(?, '$')) WHERE id=?",[JSON.stringify(r),d.id]);
        await evento(db,os.id,"giss-envio",randomUUID(),{doc:d.id,rps:r.numero},req.usuario);
        return d.id;
      });
      op = "RecepcionarLoteRps";
    }
    const resposta = resultadoMunicipal(op,await chamarGiss(op,xml,identidade,acoes,servico),{...r,estado:"Em processamento"});
    return await transaction(async db=>{
      const os = await obter(db,osId,true);
      const [row] = await db("SELECT * FROM of_documento WHERE os=? AND id=? FOR UPDATE",[os.id,doc]);
      if (row.estado==="Autorizado") return {estado:row.estado};
      const dados = JSON.parse(row.dados);
      if (resposta.estado==="Autorizado") {
        if (adquirente(os)!==r.tomador) falhar(409,"O tomador da OS mudou. Confira o cadastro antes da vinculação.");
        dados.conferencia="GissOnline";
        dados.numero=resposta.nota;
        const inf=parseXml(resposta.xml).getElementsByTagNameNS(ns,"InfNfse")[0];
        const emissao=Array.from(inf?.childNodes||[]).find(n=>n.localName==="DataEmissao"&&n.namespaceURI===ns)?.textContent.trim().slice(0,10);
        if(/^\d{4}-\d{2}-\d{2}$/.test(emissao||"")&&Number.isFinite(Date.parse(emissao+"T00:00:00Z"))){
          dados.data=emissao;
          const prazo=dados.giss?.prazoRecebimento;
          if(Number.isSafeInteger(prazo)&&prazo>=0&&dados.parcelas?.length===1){
            const dt=new Date(emissao+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+prazo);
            const novo=dt.toISOString().slice(0,10);dados.parcelas[0].data=novo;
            if(dados.previsaoFinanceira?.estado==="Aguardando autorização"&&dados.previsaoFinanceira.titulos.length===1)dados.previsaoFinanceira.titulos[0].novo=novo;
          }
        }
        await arquivoDaNota(db,os.id,doc,"xml",Buffer.from(resposta.xml));
        await autorizarDocumento(db,os,row,dados,["NFSE",cnpj,"giss",resposta.verificacao].join(":"),resposta.verificacao);
        await evento(db,os.id,"giss-autorizada",randomUUID(),{doc,numero:resposta.nota},req.usuario);
      } else {
        if (resposta.protocolo) dados.giss.protocolo=resposta.protocolo;
        dados.giss.mensagem=resposta.mensagem;
        const estado=resposta.estado==="Recusado" ? "Rejeitado" : "Em processamento";
        await db("UPDATE of_documento SET estado=?,dados=? WHERE id=?",[estado,JSON.stringify(dados),doc]);
      }
      return {doc,estado:resposta.estado,mensagem:resposta.mensagem};
    });
  } finally {
    identidade?.key.fill(0);
    pfx?.fill(0);
    delete req.body.senha;
  }
}
)) WHERE id=?",[JSON.stringify(r),d.id]);
        await evento(db,os.id,"giss-envio",randomUUID(),{doc:d.id,rps:r.numero},req.usuario);
        return d.id;
      });
      op = "RecepcionarLoteRps";
    }
    const resposta = resultadoMunicipal(op,await chamarGiss(op,xml,identidade,acoes,servico),{...r,estado:"Em processamento"});
    return await transaction(async db=>{
      const os = await obter(db,osId,true);
      const [row] = await db("SELECT * FROM of_documento WHERE os=? AND id=? FOR UPDATE",[os.id,doc]);
      if (row.estado==="Autorizado") return {estado:row.estado};
      const dados = JSON.parse(row.dados);
      if (resposta.estado==="Autorizado") {
        if (adquirente(os)!==r.tomador) falhar(409,"O tomador da OS mudou. Confira o cadastro antes da vinculação.");
        dados.conferencia="GissOnline";
        dados.numero=resposta.nota;
        const inf=parseXml(resposta.xml).getElementsByTagNameNS(ns,"InfNfse")[0];
        const emissao=Array.from(inf?.childNodes||[]).find(n=>n.localName==="DataEmissao"&&n.namespaceURI===ns)?.textContent.trim().slice(0,10);
        if(/^\d{4}-\d{2}-\d{2}$/.test(emissao||"")&&Number.isFinite(Date.parse(emissao+"T00:00:00Z"))){
          dados.data=emissao;
          const prazo=dados.giss?.prazoRecebimento;
          if(Number.isSafeInteger(prazo)&&prazo>=0&&dados.parcelas?.length===1){
            const dt=new Date(emissao+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+prazo);
            const novo=dt.toISOString().slice(0,10);dados.parcelas[0].data=novo;
            if(dados.previsaoFinanceira?.estado==="Aguardando autorização"&&dados.previsaoFinanceira.titulos.length===1)dados.previsaoFinanceira.titulos[0].novo=novo;
          }
        }
        await arquivoDaNota(db,os.id,doc,"xml",Buffer.from(resposta.xml));
        await autorizarDocumento(db,os,row,dados,["NFSE",cnpj,"giss",resposta.verificacao].join(":"),resposta.verificacao);
        await evento(db,os.id,"giss-autorizada",randomUUID(),{doc,numero:resposta.nota},req.usuario);
      } else {
        if (resposta.protocolo) dados.giss.protocolo=resposta.protocolo;
        dados.giss.mensagem=resposta.mensagem;
        const estado=resposta.estado==="Recusado" ? "Rejeitado" : "Em processamento";
        await db("UPDATE of_documento SET estado=?,dados=? WHERE id=?",[estado,JSON.stringify(dados),doc]);
      }
      return {doc,estado:resposta.estado,mensagem:resposta.mensagem};
    });
  } finally {
    identidade?.key.fill(0);
    pfx?.fill(0);
    delete req.body.senha;
  }
}
)) WHERE id=?",[JSON.stringify(r),d.id]);
        await evento(db,os.id,"giss-envio",randomUUID(),{doc:d.id,rps:r.numero},req.usuario);
        return d.id;
      });
      op = "RecepcionarLoteRps";
    }
    const resposta = resultadoMunicipal(op,await chamarGiss(op,xml,identidade,acoes,servico),{...r,estado:"Em processamento"});
    return await transaction(async db=>{
      const os = await obter(db,osId,true);
      const [row] = await db("SELECT * FROM of_documento WHERE os=? AND id=? FOR UPDATE",[os.id,doc]);
      if (row.estado==="Autorizado") return {estado:row.estado};
      const dados = JSON.parse(row.dados);
      if (resposta.estado==="Autorizado") {
        if (adquirente(os)!==r.tomador) falhar(409,"O tomador da OS mudou. Confira o cadastro antes da vinculação.");
        dados.conferencia="GissOnline";
        dados.numero=resposta.nota;
        const inf=parseXml(resposta.xml).getElementsByTagNameNS(ns,"InfNfse")[0];
        const emissao=Array.from(inf?.childNodes||[]).find(n=>n.localName==="DataEmissao"&&n.namespaceURI===ns)?.textContent.trim().slice(0,10);
        if(/^\d{4}-\d{2}-\d{2}$/.test(emissao||"")&&Number.isFinite(Date.parse(emissao+"T00:00:00Z"))){
          dados.data=emissao;
          const prazo=dados.giss?.prazoRecebimento;
          if(Number.isSafeInteger(prazo)&&prazo>=0&&dados.parcelas?.length===1){
            const dt=new Date(emissao+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+prazo);
            const novo=dt.toISOString().slice(0,10);dados.parcelas[0].data=novo;
            if(dados.previsaoFinanceira?.estado==="Aguardando autorização"&&dados.previsaoFinanceira.titulos.length===1)dados.previsaoFinanceira.titulos[0].novo=novo;
          }
        }
        await arquivoDaNota(db,os.id,doc,"xml",Buffer.from(resposta.xml));
        await autorizarDocumento(db,os,row,dados,["NFSE",cnpj,"giss",resposta.verificacao].join(":"),resposta.verificacao);
        await evento(db,os.id,"giss-autorizada",randomUUID(),{doc,numero:resposta.nota},req.usuario);
      } else {
        if (resposta.protocolo) dados.giss.protocolo=resposta.protocolo;
        dados.giss.mensagem=resposta.mensagem;
        const estado=resposta.estado==="Recusado" ? "Rejeitado" : "Em processamento";
        await db("UPDATE of_documento SET estado=?,dados=? WHERE id=?",[estado,JSON.stringify(dados),doc]);
      }
      return {doc,estado:resposta.estado,mensagem:resposta.mensagem};
    });
  } finally {
    identidade?.key.fill(0);
    pfx?.fill(0);
    delete req.body.senha;
  }
}
)) WHERE id=?",[JSON.stringify(r),d.id]);
        await evento(db,os.id,"giss-envio",randomUUID(),{doc:d.id,rps:r.numero},req.usuario);
        return d.id;
      });
      op = "RecepcionarLoteRps";
    }
    const resposta = resultadoMunicipal(op,await chamarGiss(op,xml,identidade,acoes,servico),{...r,estado:"Em processamento"});
    return await transaction(async db=>{
      const os = await obter(db,osId,true);
      const [row] = await db("SELECT * FROM of_documento WHERE os=? AND id=? FOR UPDATE",[os.id,doc]);
      if (row.estado==="Autorizado") return {estado:row.estado};
      const dados = JSON.parse(row.dados);
      if (resposta.estado==="Autorizado") {
        if (adquirente(os)!==r.tomador) falhar(409,"O tomador da OS mudou. Confira o cadastro antes da vinculação.");
        dados.conferencia="GissOnline";
        dados.numero=resposta.nota;
        const inf=parseXml(resposta.xml).getElementsByTagNameNS(ns,"InfNfse")[0];
        const emissao=Array.from(inf?.childNodes||[]).find(n=>n.localName==="DataEmissao"&&n.namespaceURI===ns)?.textContent.trim().slice(0,10);
        if(/^\d{4}-\d{2}-\d{2}$/.test(emissao||"")&&Number.isFinite(Date.parse(emissao+"T00:00:00Z"))){
          dados.data=emissao;
          const prazo=dados.giss?.prazoRecebimento;
          if(Number.isSafeInteger(prazo)&&prazo>=0&&dados.parcelas?.length===1){
            const dt=new Date(emissao+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+prazo);
            const novo=dt.toISOString().slice(0,10);dados.parcelas[0].data=novo;
            if(dados.previsaoFinanceira?.estado==="Aguardando autorização"&&dados.previsaoFinanceira.titulos.length===1)dados.previsaoFinanceira.titulos[0].novo=novo;
          }
        }
        await arquivoDaNota(db,os.id,doc,"xml",Buffer.from(resposta.xml));
        await autorizarDocumento(db,os,row,dados,["NFSE",cnpj,"giss",resposta.verificacao].join(":"),resposta.verificacao);
        await evento(db,os.id,"giss-autorizada",randomUUID(),{doc,numero:resposta.nota},req.usuario);
      } else {
        if (resposta.protocolo) dados.giss.protocolo=resposta.protocolo;
        dados.giss.mensagem=resposta.mensagem;
        const estado=resposta.estado==="Recusado" ? "Rejeitado" : "Em processamento";
        await db("UPDATE of_documento SET estado=?,dados=? WHERE id=?",[estado,JSON.stringify(dados),doc]);
      }
      return {doc,estado:resposta.estado,mensagem:resposta.mensagem};
    });
  } finally {
    identidade?.key.fill(0);
    pfx?.fill(0);
    delete req.body.senha;
  }
}
