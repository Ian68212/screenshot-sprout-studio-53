import { textoPdfRemessa } from "./remessas-arcos-pdf.js";

const normaliza=s=>String(s||"").trim().toUpperCase();
const soDigitos=s=>String(s||"").replace(/\D/g,"");

export function dadosArquivoRetorno(nome){
  const base=normaliza(nome).replace(/\.PDF$/i,"").trim();
  const m=base.match(/^([A-Z]{3})[\s_-]+(\d{5,})$/);
  if(!m)return null;
  return {sigla:m[1],pedido:m[2]};
}
export function dadosDanfeRetorno(nome,texto){
  const arquivo=dadosArquivoRetorno(nome),bruto=String(texto||"").replace(/\u00a0/g," ");
  const candidatos=[...(bruto.match(/(?:\d{4}\s+){10}\d{4}/g)||[]),...(bruto.match(/\b\d{44}\b/g)||[])];
  let chave="";
  for(const x of candidatos){const d=soDigitos(x);if(d.length===44&&d.slice(20,22)==="55"){chave=d;break;}}
  if(!chave)throw Error("Chave de acesso da NF-e não identificada no PDF.");
  const m=bruto.match(/Emiss[aã]o\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i)||bruto.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if(!m)throw Error("Data de emissão não identificada no PDF.");
  const numero=String(Number(chave.slice(25,34)));
  if(!numero||numero==="NaN")throw Error("Número da NF-e inválido.");
  if(!arquivo){
    if(!/\b(?:RETORNO|DEVOLU[CÇ][AÃ]O)\b/i.test(bruto))throw Error("O PDF não foi identificado como retorno ou devolução.");
    const chaveNome=normaliza(nome).match(/^(\d{44})(?:[-_ .]|$)/)?.[1];
    if(chaveNome&&chaveNome!==chave)throw Error("A chave do nome difere da chave do PDF.");
  }
  return {...(arquivo||{}),chave,numero,data:m[3]+"-"+m[2]+"-"+m[1]};
}
export async function analisarRetornosArcos(db,files=[]){
  const ordens=await db("SELECT o.id,o.fase,o.pedido,o.dados,(SELECT p.numero FROM cp_pedidos p WHERE p.id=o.pedido) pedido_numero FROM of_os o WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'");
  const docs=await db("SELECT os,tipo,estado FROM of_documento WHERE estado<>'Cancelado' AND tipo IN ('Remessa','Retorno')");
  const remessas=new Set(docs.filter(x=>x.tipo==="Remessa"&&x.estado==="Registrado").map(x=>String(x.os)));
  const retornos=new Set(docs.filter(x=>x.tipo==="Retorno"&&["Registrado","Autorizado"].includes(x.estado)).map(x=>String(x.os)));
  const base=ordens.map(o=>{let d={};try{d=JSON.parse(o.dados)||{};}catch{}const dest=d.destino||d.destinoPreparado||{};
    return {id:o.id,fase:o.fase,sigla:normaliza(dest.sigla),pedido:String(dest.pedido?.numero||o.pedido_numero||dest.numero||d.pedidoNumero||"")};
  });
  const resultados=[];
  for(let indice=0;indice<files.length;indice++){
    const f=files[indice];
    try{
      if(!f?.buffer?.length||f.buffer.subarray(0,5).toString()!=="%PDF-")throw Error("Selecione um PDF válido.");
      const texto=await textoPdfRemessa(f.buffer);
      const dados=dadosDanfeRetorno(f.originalname,texto);
      if(!dados.pedido){
        const encontrados=[...new Set(base.map(o=>o.pedido).filter(p=>/^\d{5,}$/.test(p)&&new RegExp("(^|[^0-9])"+p+"([^0-9]|$)").test(texto)))];
        if(encontrados.length!==1){
          resultados.push({indice,nome:f.originalname,...dados,manual:true,
            aviso:encontrados.length?"Mais de um pedido encontrado. Selecione a OS correta.":"Pedido não identificado no PDF. Selecione a OS correta.",
            opcoes:base.filter(o=>o.pedido).map(o=>({...o,ja:retornos.has(String(o.id))}))
          });
          continue;
        }
        dados.pedido=encontrados[0];
        const correspondentes=base.filter(o=>o.pedido===dados.pedido);
        if(correspondentes.length===1)dados.sigla=correspondentes[0].sigla;
      }
      let candidatas=base.filter(o=>o.sigla===dados.sigla&&o.pedido===dados.pedido),aviso="";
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
