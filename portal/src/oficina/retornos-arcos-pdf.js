import { textoPdfRemessa } from "./remessas-arcos-pdf.js";

const normaliza=s=>String(s||"").trim().toUpperCase();
const soDigitos=s=>String(s||"").replace(/\D/g,"");

export function dadosArquivoRetorno(nome){
  const base=normaliza(nome).replace(/\.PDF$/i,"").trim();
  const m=base.match(/^([A-Z]{3})[\s_-]+(\d{5,})$/);
  if(!m)return null;
  return {sigla:m[1],pedido:m[2]};
}
function chavesNfe(texto){
  const bruto=String(texto||"").replace(/\u00a0/g," ");
  const achadas=[
    ...(bruto.match(/(?:\d{4}\s+){10}\d{4}/g)||[]),
    ...(bruto.match(/\b\d{44}\b/g)||[])
  ].map(soDigitos).filter(d=>d.length===44&&d.slice(20,22)==="55");
  return [...new Set(achadas)];
}
function documentosFiscais(texto){
  const bruto=String(texto||"");
  const achados=[
    ...(bruto.match(/\b\d{2}[.\s]?\d{3}[.\s]?\d{3}[\/\s]?\d{4}[-\s]?\d{2}\b/g)||[]),
    ...(bruto.match(/\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g)||[])
  ].map(soDigitos).filter(d=>d.length===11||d.length===14);
  return [...new Set(achados)];
}
export function dadosDanfeRetorno(nome,texto){
  const arquivo=dadosArquivoRetorno(nome),bruto=String(texto||"").replace(/\u00a0/g," ");
  const chaves=chavesNfe(bruto);
  const chaveNome=soDigitos(normaliza(nome).match(/\d{44}/)?.[0]||"");
  let chave=(chaveNome.length===44&&chaveNome.slice(20,22)==="55"?chaveNome:"")||chaves[0]||"";
  if(!chave)throw Error("Chave de acesso da NF-e não identificada no PDF.");
  const m=bruto.match(/Emiss[aã]o\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i)||bruto.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if(!m)throw Error("Data de emissão não identificada no PDF.");
  const numero=String(Number(chave.slice(25,34)));
  if(!numero||numero==="NaN")throw Error("Número da NF-e inválido.");
  if(!arquivo){
    if(!/\b(?:RETORNO|DEVOLU[CÇ][AÃ]O)\b/i.test(bruto))throw Error("O PDF não foi identificado como retorno ou devolução.");
    if(chaveNome&&chaveNome!==chave)throw Error("A chave do nome difere da chave do PDF.");
  }
  return {
    ...(arquivo||{}),chave,numero,data:m[3]+"-"+m[2]+"-"+m[1],
    referencias:chaves.filter(k=>k!==chave),
    documentos:documentosFiscais(bruto)
  };
}
export async function analisarRetornosArcos(db,files=[]){
  const ordens=await db("SELECT o.id,o.fase,o.pedido,o.dados,(SELECT p.numero FROM cp_pedidos p WHERE p.id=o.pedido) pedido_numero FROM of_os o WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'");
  const docs=await db("SELECT os,tipo,estado,chave_oficial,JSON_UNQUOTE(JSON_EXTRACT(dados,'$.chaveEntrada')) AS chave_entrada FROM of_documento WHERE estado<>'Cancelado' AND tipo IN ('Remessa','Retorno')");
  const remessasRows=docs.filter(x=>x.tipo==="Remessa"&&x.estado==="Registrado");
  const remessas=new Set(remessasRows.map(x=>String(x.os)));
  const retornos=new Set(docs.filter(x=>x.tipo==="Retorno"&&["Registrado","Autorizado"].includes(x.estado)).map(x=>String(x.os)));
  const remessaPorChave=new Map();
  for(const r of remessasRows){
    const keys=[r.chave_entrada,String(r.chave_oficial||"").replace(/^REMESSA:/,"")].map(soDigitos).filter(k=>k.length===44);
    for(const k of keys){
      if(!remessaPorChave.has(k))remessaPorChave.set(k,new Set());
      remessaPorChave.get(k).add(String(r.os));
    }
  }
  const base=ordens.map(o=>{let d={};try{d=JSON.parse(o.dados)||{};}catch{}const dest=d.destino||d.destinoPreparado||{};
    return {
      id:o.id,fase:o.fase,sigla:normaliza(dest.sigla),
      pedido:String(dest.pedido?.numero||o.pedido_numero||dest.numero||d.pedidoNumero||""),
      documento:soDigitos(dest.documento||d.destinatarioFiscal?.documento||""),
      unidade:String(dest.unidade||dest.cliente||"")
    };
  });
  const resultados=[];
  for(let indice=0;indice<files.length;indice++){
    const f=files[indice];
    try{
      if(!f?.buffer?.length||f.buffer.subarray(0,5).toString()!=="%PDF-")throw Error("Selecione um PDF válido.");
      const texto=await textoPdfRemessa(f.buffer);
      const dados=dadosDanfeRetorno(f.originalname,texto);
      let osFiscal=null,avisoFiscal="";
      if(!dados.pedido){
        const porReferencia=[...new Set((dados.referencias||[]).flatMap(k=>[...(remessaPorChave.get(k)||[]) ]))];
        if(porReferencia.length===1){
          osFiscal=base.find(o=>String(o.id)===porReferencia[0])||null;
          if(osFiscal){
            dados.pedido=osFiscal.pedido;dados.sigla=osFiscal.sigla;
            avisoFiscal="Vínculo automático pela chave da remessa referenciada no DANFE.";
          }
        }
        if(!osFiscal){
          const docsPdf=new Set(dados.documentos||[]);
          const porDocumento=base.filter(o=>o.documento&&docsPdf.has(o.documento));
          if(porDocumento.length===1){
            osFiscal=porDocumento[0];
            dados.pedido=osFiscal.pedido;dados.sigla=osFiscal.sigla;
            avisoFiscal="Vínculo automático pelo CNPJ/CPF do restaurante destinatário.";
          }
        }
        if(!osFiscal){
          const encontrados=[...new Set(base.map(o=>o.pedido).filter(p=>/^\d{5,}$/.test(p)&&new RegExp("(^|[^0-9])"+p+"([^0-9]|$)").test(texto)))];
          if(encontrados.length===1){
            dados.pedido=encontrados[0];
            const correspondentes=base.filter(o=>o.pedido===dados.pedido);
            if(correspondentes.length===1){dados.sigla=correspondentes[0].sigla;osFiscal=correspondentes[0];avisoFiscal="Vínculo automático pelo número do pedido encontrado no PDF.";}
          }
        }
        if(!osFiscal&&!dados.pedido){
          resultados.push({indice,nome:f.originalname,...dados,manual:true,
            aviso:"Não foi possível identificar uma única OS por remessa referenciada, CNPJ/CPF ou pedido. Selecione a OS correta.",
            opcoes:base.filter(o=>o.pedido).map(o=>({...o,ja:retornos.has(String(o.id))}))
          });
          continue;
        }
      }
      let candidatas=osFiscal?[osFiscal]:base.filter(o=>o.sigla===dados.sigla&&o.pedido===dados.pedido),aviso=avisoFiscal;
      if(!candidatas.length){
        const porPedido=base.filter(o=>o.pedido===dados.pedido);
        if(porPedido.length===1){
          candidatas=porPedido;
          aviso="Sigla do arquivo "+dados.sigla+" difere do destino cadastrado "+(porPedido[0].sigla||"sem sigla")+"; vínculo feito pelo pedido único "+dados.pedido+".";
        }else if(porPedido.length>1){
          throw Error("O pedido "+dados.pedido+" aparece em mais de uma OS. Vincule manualmente.");
        }else throw Error("Nenhuma OS encontrada para "+dados.sigla+" · pedido "+dados.pedido+".");
      }
      if(candidatas.length>1)throw Error("Há mais de uma OS para "+dados.sigla+" · pedido "+dados.pedido+". Vincule manualmente.");
      const os=candidatas[0],temRemessa=remessas.has(String(os.id));
      if(!temRemessa)aviso=[aviso,"Retorno será anexado e ficará aguardando o vínculo da remessa."].filter(Boolean).join(" ");
      resultados.push({indice,nome:f.originalname,...dados,aviso,os:{...os,temRemessa,ja:retornos.has(String(os.id))}});
    }catch(e){resultados.push({indice,nome:f?.originalname||("Arquivo "+(indice+1)),erro:e.message||"Não foi possível analisar este PDF."});}
  }
  return resultados;
}
