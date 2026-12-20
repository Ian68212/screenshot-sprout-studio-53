import { q, transaction } from "../db.js";
import { lerConfiguracaoFiscal } from "../fiscal-configuracoes.js";
import { certificadoA1Existe, certificadoA1Ler } from "../fiscal-certificado-vault.js";
import { abrirA1 } from "../nfe-a1.js";
import { vinculosSoap } from "../nfse-giss-homologacao.js";
import { emitenteProducao } from "../emitente-producao.js";
import { clienteFiscalCompleto, codigoDocumento } from "./clientes.js";
import { obter } from "./base.js";
import { loteRpsGiss } from "./rps-servico.js";
import { operarServicoGiss } from "./servico-giss.js";

const hoje=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const natural=v=>{const s=String(v??"");if(!/^[1-9]\d{0,15}$/.test(s)||!Number.isSafeInteger(Number(s)))throw Object.assign(Error("Identificador inválido."),{oficina:true,status:422});return Number(s)};
const falhar=(status,message)=>{throw Object.assign(Error(message),{oficina:true,status})};

async function ibgePorCep(cep,cache){
  const key=String(cep??"").replace(/\D/g,"");
  if(cache.has(key))return cache.get(key);
  if(!/^\d{8}$/.test(key))return "";
  let codigo="";
  try{
    const r=await fetch("https://viacep.com.br/ws/"+key+"/json/",{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(6500)});
    const body=await r.json();
    if(r.ok&&!body.erro&&/^\d{7}$/.test(String(body.ibge||"")))codigo=String(body.ibge);
  }catch{}
  cache.set(key,codigo);return codigo;
}

async function reservarRps(cnpj,cfg){
  await q("CREATE TABLE IF NOT EXISTS rp_nfse_rps_seq (provedor VARCHAR(20) NOT NULL,cnpj CHAR(14) NOT NULL,im VARCHAR(30) NOT NULL,serie VARCHAR(5) NOT NULL,proximo BIGINT UNSIGNED NOT NULL,atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(provedor,cnpj,im,serie)) ENGINE=InnoDB");
  await q("CREATE TABLE IF NOT EXISTS of_giss_rps (doc BIGINT UNSIGNED PRIMARY KEY, cnpj CHAR(14) NOT NULL, im VARCHAR(15) NOT NULL, serie VARCHAR(5) NOT NULL, numero VARCHAR(15) NOT NULL, lote VARCHAR(15) NOT NULL, UNIQUE KEY por_rps(cnpj,im,serie,numero), UNIQUE KEY por_lote(cnpj,im,lote)) ENGINE=InnoDB");
  return transaction(async run=>{
    const configurado=Number(cfg.proximoRps);
    if(!Number.isSafeInteger(configurado)||configurado<1)falhar(409,"Configure o próximo RPS antes da emissão automática.");
    const [hist]=await run("SELECT MAX(CAST(numero AS UNSIGNED)) ultimo FROM of_giss_rps WHERE cnpj=? AND im=? AND serie=? AND numero<>'' AND numero NOT REGEXP '[^0-9]'",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    const inicio=Math.max(configurado,Number(hist?.ultimo||0)+1);
    await run("INSERT INTO rp_nfse_rps_seq(provedor,cnpj,im,serie,proximo) VALUES('giss',?,?,?,?) ON DUPLICATE KEY UPDATE proximo=GREATEST(proximo,VALUES(proximo))",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps,inicio]);
    const [row]=await run("SELECT proximo FROM rp_nfse_rps_seq WHERE provedor='giss' AND cnpj=? AND im=? AND serie=? FOR UPDATE",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    const numero=Number(row?.proximo);
    if(!Number.isSafeInteger(numero)||numero<1)falhar(409,"Sequência de RPS inválida.");
    await run("UPDATE rp_nfse_rps_seq SET proximo=proximo+1 WHERE provedor='giss' AND cnpj=? AND im=? AND serie=?",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    return numero;
  });
}

export async function contextoLoteNfse(ids){
  const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
  const certificado=(await certificadoA1Existe().catch(()=>false))||Boolean(process.env.SEFAZ_PFX_BASE64&&process.env.SEFAZ_PFX_PASSWORD);
  const docs=ids?.length?await q("SELECT id,os,estado,dados FROM of_documento WHERE id IN ("+ids.map(()=>"?").join(",")+") AND tipo='NFS-e' ORDER BY id",ids):[];
  const configOk=cfg?.provedor&&cfg?.regime&&cfg?.inscricaoMunicipal&&cfg?.loteMaximo&&cfg?.ambiente;
  return {
    configuracao:{...cfg,pronta:Boolean(configOk),certificado},
    documentos:docs.map(r=>{let d={};try{d=JSON.parse(r.dados||"{}")}catch{}return {id:r.id,os:r.os,estado:r.estado,valor:Number(d.total??d.valor??0),servicos:d.solicitacao?.servicos||[],lote:d.solicitacao?.lote||null};})
  };
}

export async function testarConfiguracaoLoteNfse() {
  const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
  if(!cfg?.provedor)falhar(409,"Configure o provedor NFS-e.");
  if(cfg.provedor==="nacional")return {ok:false,provedor:"nacional",mensagem:"Integração automática com DPS/Sefin Nacional ainda não habilitada neste portal."};
  if(cfg.provedor!=="giss")falhar(409,"Provedor NFS-e não reconhecido.");
  if(["simples","mei"].includes(cfg.regime))falhar(409,"Confira o regime: esta configuração exige o provedor Nacional.");
  if(!cfg.inscricaoMunicipal||!cfg.serieRps||!cfg.proximoRps)falhar(409,"Complete inscrição municipal, série e próximo RPS.");
  let protegido=null,pfx,senha,identidade;
  try{
    if(process.env.SEFAZ_PFX_BASE64&&process.env.SEFAZ_PFX_PASSWORD){
      pfx=Buffer.from(process.env.SEFAZ_PFX_BASE64,"base64");senha=process.env.SEFAZ_PFX_PASSWORD;
    }else{
      protegido=await certificadoA1Ler();pfx=protegido?.pfx;senha=protegido?.senha;
    }
    if(!pfx?.length||!senha)falhar(409,"Configure o certificado A1 no servidor.");
    identidade=abrirA1(pfx,senha);
    const acoes=await vinculosSoap(identidade,undefined,new URL("https://ws-jundiai.giss.com.br/service-ws/nf/nfse-ws?wsdl"));
    return {ok:true,provedor:"giss",ambiente:cfg.ambiente,operacoes:[...acoes.keys()],mensagem:"Comunicação segura com o GissOnline validada. Nenhuma nota foi emitida."};
  }finally{
    identidade?.key.fill(0);pfx?.fill(0);if(protegido?.pfx&&protegido.pfx!==pfx)protegido.pfx.fill(0);
  }
}

export async function emitirLoteNfseGiss(req,ids){
  const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
  if(cfg.provedor!=="giss")falhar(409,"O provedor configurado para NFS-e não é o GissOnline.");
  if(["simples","mei"].includes(cfg.regime))falhar(409,"Regime incompatível com emissão municipal pelo Giss. Confira o provedor NFS-e.");
  if(cfg.ambiente!=="producao")falhar(409,"Selecione o ambiente de produção para emitir documentos fiscais reais.");
  if(!cfg.inscricaoMunicipal||!cfg.serieRps||!cfg.proximoRps)falhar(409,"Complete inscrição municipal, série e próximo RPS.");
  if(!(await certificadoA1Existe().catch(()=>false))&&!process.env.SEFAZ_PFX_BASE64)falhar(409,"Configure o certificado A1 no servidor.");
  if(!Array.isArray(ids)||!ids.length||ids.length>Math.min(100,cfg.loteMaximo||100))falhar(422,"Selecione um lote válido de NFS-e.");

  const cnpj=await emitenteProducao(),cepCache=new Map(),resultados=[];
  for(const rawId of ids){
    const id=natural(rawId);
    try{
      const [doc]=await q("SELECT id,os,estado,dados FROM of_documento WHERE id=? AND tipo='NFS-e'",[id]);
      if(!doc)falhar(404,"Rascunho NFS-e não encontrado.");
      if(doc.estado==="Autorizado"){resultados.push({id,os:doc.os,ok:true,estado:"Autorizado",existente:true});continue;}
      if(doc.estado!=="Rascunho")falhar(409,"Documento não está em rascunho.");
      const dados=JSON.parse(doc.dados||"{}");
      if(dados.solicitacao?.origem!=="contas-receber")falhar(409,"Documento não pertence à fila de Contas a Receber.");
      const os=await obter(q,doc.os);
      const destino=os.dados.destinatarioFiscal||os.dados.destino||{};
      const cadastro=await clienteFiscalCompleto(q,destino,destino.clienteId||null);
      if(!cadastro)falhar(409,"Cadastro fiscal do tomador não foi localizado de forma única.");
      const codigoMunicipio=await ibgePorCep(cadastro.cep,cepCache);
      if(!codigoMunicipio)falhar(409,"Não foi possível validar o código IBGE do CEP do tomador.");
      const numero=await reservarRps(cnpj,cfg),emissao=hoje();
      const xml=loteRpsGiss({
        numero:String(numero),serie:cfg.serieRps,emissao,competencia:emissao,
        tomador:{...cadastro,codigoMunicipio},
        descricao:(dados.solicitacao.servicos||[]).join(" / "),
        valor:(Number(dados.total||0)/100).toFixed(2),
        prestador:{cnpj,im:cfg.inscricaoMunicipal},
        config:cfg
      });
      const fake={
        files:{arquivo:[{buffer:Buffer.from(xml,"utf8")}]},
        body:{forma:dados.forma||"",vencimentos:(dados.parcelas||[]).map(p=>p.data).join("\n"),prazoRecebimento:dados.solicitacao?.prazos?.length===1&&Number.isInteger(dados.solicitacao.prazos[0])?String(dados.solicitacao.prazos[0]):undefined},
        params:{id:String(doc.os)},usuario:req.usuario
      };
      let retorno=await operarServicoGiss(fake);
      if(retorno?.doc&&["Recebido","Aguardando confirmação"].includes(retorno.estado)){
        retorno=await operarServicoGiss({files:{},body:{doc:String(retorno.doc)},params:{id:String(doc.os)},usuario:req.usuario});
      }
      const autorizado=retorno?.estado==="Autorizado";
      const pendente=["Recebido","Aguardando confirmação","Em processamento"].includes(retorno?.estado);
      resultados.push({id,os:doc.os,ok:autorizado,pendente,...retorno,rps:numero});
    }catch(e){
      resultados.push({id,ok:false,pendente:false,erro:e.oficina?e.message:(e.message||"Falha na emissão da NFS-e.")});
    }
  }
  return {
    total:resultados.length,
    autorizadas:resultados.filter(x=>x.ok&&x.estado==="Autorizado").length,
    pendentes:resultados.filter(x=>x.pendente).length,
    falhas:resultados.filter(x=>!x.ok&&!x.pendente).length,
    resultados
  };
}
",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    const inicio=Math.max(configurado,Number(hist?.ultimo||0)+1);
    await run("INSERT INTO rp_nfse_rps_seq(provedor,cnpj,im,serie,proximo) VALUES('giss',?,?,?,?) ON DUPLICATE KEY UPDATE proximo=GREATEST(proximo,VALUES(proximo))",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps,inicio]);
    const [row]=await run("SELECT proximo FROM rp_nfse_rps_seq WHERE provedor='giss' AND cnpj=? AND im=? AND serie=? FOR UPDATE",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    const numero=Number(row?.proximo);
    if(!Number.isSafeInteger(numero)||numero<1)falhar(409,"Sequência de RPS inválida.");
    await run("UPDATE rp_nfse_rps_seq SET proximo=proximo+1 WHERE provedor='giss' AND cnpj=? AND im=? AND serie=?",[cnpj,cfg.inscricaoMunicipal,cfg.serieRps]);
    return numero;
  });
}

export async function contextoLoteNfse(ids){
  const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
  const certificado=(await certificadoA1Existe().catch(()=>false))||Boolean(process.env.SEFAZ_PFX_BASE64&&process.env.SEFAZ_PFX_PASSWORD);
  const docs=ids?.length?await q("SELECT id,os,estado,dados FROM of_documento WHERE id IN ("+ids.map(()=>"?").join(",")+") AND tipo='NFS-e' ORDER BY id",ids):[];
  const configOk=cfg?.provedor&&cfg?.regime&&cfg?.inscricaoMunicipal&&cfg?.loteMaximo&&cfg?.ambiente;
  return {
    configuracao:{...cfg,pronta:Boolean(configOk),certificado},
    documentos:docs.map(r=>{let d={};try{d=JSON.parse(r.dados||"{}")}catch{}return {id:r.id,os:r.os,estado:r.estado,valor:Number(d.total??d.valor??0),servicos:d.solicitacao?.servicos||[],lote:d.solicitacao?.lote||null};})
  };
}

export async function emitirLoteNfseGiss(req,ids){
  const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
  if(cfg.provedor!=="giss")falhar(409,"O provedor configurado para NFS-e não é o GissOnline.");
  if(["simples","mei"].includes(cfg.regime))falhar(409,"Regime incompatível com emissão municipal pelo Giss. Confira o provedor NFS-e.");
  if(cfg.ambiente!=="producao")falhar(409,"Selecione o ambiente de produção para emitir documentos fiscais reais.");
  if(!cfg.inscricaoMunicipal||!cfg.serieRps||!cfg.proximoRps)falhar(409,"Complete inscrição municipal, série e próximo RPS.");
  if(!(await certificadoA1Existe().catch(()=>false))&&!process.env.SEFAZ_PFX_BASE64)falhar(409,"Configure o certificado A1 no servidor.");
  if(!Array.isArray(ids)||!ids.length||ids.length>Math.min(100,cfg.loteMaximo||100))falhar(422,"Selecione um lote válido de NFS-e.");

  const cnpj=await emitenteProducao(),cepCache=new Map(),resultados=[];
  for(const rawId of ids){
    const id=natural(rawId);
    try{
      const [doc]=await q("SELECT id,os,estado,dados FROM of_documento WHERE id=? AND tipo='NFS-e'",[id]);
      if(!doc)falhar(404,"Rascunho NFS-e não encontrado.");
      if(doc.estado==="Autorizado"){resultados.push({id,os:doc.os,ok:true,estado:"Autorizado",existente:true});continue;}
      if(doc.estado!=="Rascunho")falhar(409,"Documento não está em rascunho.");
      const dados=JSON.parse(doc.dados||"{}");
      if(dados.solicitacao?.origem!=="contas-receber")falhar(409,"Documento não pertence à fila de Contas a Receber.");
      const os=await obter(q,doc.os);
      const destino=os.dados.destinatarioFiscal||os.dados.destino||{};
      const cadastro=await clienteFiscalCompleto(q,destino,destino.clienteId||null);
      if(!cadastro)falhar(409,"Cadastro fiscal do tomador não foi localizado de forma única.");
      const codigoMunicipio=await ibgePorCep(cadastro.cep,cepCache);
      if(!codigoMunicipio)falhar(409,"Não foi possível validar o código IBGE do CEP do tomador.");
      const numero=await reservarRps(cnpj,cfg),emissao=hoje();
      const xml=loteRpsGiss({
        numero:String(numero),serie:cfg.serieRps,emissao,competencia:emissao,
        tomador:{...cadastro,codigoMunicipio},
        descricao:(dados.solicitacao.servicos||[]).join(" / "),
        valor:(Number(dados.total||0)/100).toFixed(2),
        prestador:{cnpj,im:cfg.inscricaoMunicipal},
        config:cfg
      });
      const fake={
        files:{arquivo:[{buffer:Buffer.from(xml,"utf8")}]},
        body:{forma:dados.forma||"",vencimentos:(dados.parcelas||[]).map(p=>p.data).join("\n"),prazoRecebimento:dados.solicitacao?.prazos?.length===1&&Number.isInteger(dados.solicitacao.prazos[0])?String(dados.solicitacao.prazos[0]):undefined},
        params:{id:String(doc.os)},usuario:req.usuario
      };
      let retorno=await operarServicoGiss(fake);
      if(retorno?.doc&&["Recebido","Aguardando confirmação"].includes(retorno.estado)){
        retorno=await operarServicoGiss({files:{},body:{doc:String(retorno.doc)},params:{id:String(doc.os)},usuario:req.usuario});
      }
      const autorizado=retorno?.estado==="Autorizado";
      const pendente=["Recebido","Aguardando confirmação","Em processamento"].includes(retorno?.estado);
      resultados.push({id,os:doc.os,ok:autorizado,pendente,...retorno,rps:numero});
    }catch(e){
      resultados.push({id,ok:false,pendente:false,erro:e.oficina?e.message:(e.message||"Falha na emissão da NFS-e.")});
    }
  }
  return {
    total:resultados.length,
    autorizadas:resultados.filter(x=>x.ok&&x.estado==="Autorizado").length,
    pendentes:resultados.filter(x=>x.pendente).length,
    falhas:resultados.filter(x=>!x.ok&&!x.pendente).length,
    resultados
  };
}
