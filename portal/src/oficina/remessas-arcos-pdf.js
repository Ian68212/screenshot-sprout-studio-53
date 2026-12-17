import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const soDigitos=s=>String(s||"").replace(/\D/g,"");
const normaliza=s=>String(s||"").trim().toUpperCase();

export function dadosDanfeRemessa(_nome,texto){
  const bruto=String(texto||"").replace(/\u00a0/g," ");
  if(!/REMESSA\s+PARA\s+CONSERTO/i.test(bruto))throw Error("O PDF não está identificado como REMESSA PARA CONSERTO.");
  const candidatos=[
    ...(bruto.match(/(?:\d{4}\s+){10}\d{4}/g)||[]),
    ...(bruto.match(/\b\d{44}\b/g)||[])
  ];
  let chave="";
  for(const x of candidatos){
    const d=soDigitos(x);
    if(d.length===44&&d.slice(20,22)==="55"){chave=d;break;}
  }
  if(!chave)throw Error("Chave de acesso da NF-e não identificada no PDF.");
  const m=bruto.match(/Emiss[aã]o\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i)||bruto.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if(!m)throw Error("Data de emissão não identificada no PDF.");
  const emitenteCnpj=chave.slice(6,20);
  if(!/^\d{14}$/.test(emitenteCnpj))throw Error("CNPJ do emitente não identificado na chave da NF-e.");
  if(!/\b6400015443\b/.test(bruto))throw Error("Item 6400015443 não foi identificado no DANFE.");
  const numero=String(Number(chave.slice(25,34)));
  if(!numero||numero==="NaN")throw Error("Número da NF-e inválido.");
  return {
    emitenteCnpj,chave,numero,data:m[3]+"-"+m[2]+"-"+m[1],
    pessoa:"ARCOS DOURADOS COMERCIO DE ALIMENTOS SA",
    itensRemessa:"6400015443;1.0000"
  };
}
let pdfJsPromise;
async function carregarPdfJsServidor(){
  if(!pdfJsPromise)pdfJsPromise=(async()=>{
    if(!globalThis.DOMMatrix){
      const canvas=await import("@napi-rs/canvas");
      if(canvas.DOMMatrix)globalThis.DOMMatrix=canvas.DOMMatrix;
      if(canvas.ImageData&&!globalThis.ImageData)globalThis.ImageData=canvas.ImageData;
      if(canvas.Path2D&&!globalThis.Path2D)globalThis.Path2D=canvas.Path2D;
    }
    const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
    const resolver=createRequire(import.meta.url);
    const workerPath=resolver.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(workerPath).href;
    return pdfjs;
  })();
  return pdfJsPromise;
}
export async function textoPdfRemessa(bytes, porPosicao=false){
  const {getDocument}=await carregarPdfJsServidor();
  const loading=getDocument({
    data:new Uint8Array(bytes),
    disableWorker:true,
    useWorkerFetch:false,
    isEvalSupported:false
  });
  const pdf=await loading.promise,partes=[];
  try{
    for(let i=1;i<=pdf.numPages;i++){
      const pagina=await pdf.getPage(i),conteudo=await pagina.getTextContent();
      if(!porPosicao){partes.push(conteudo.items.map(x=>x.str).join(" "));}else{const linhas=[];
      for(const item of conteudo.items){
        if(!item.str?.trim()||!item.transform)continue;
        const x=item.transform[4],y=item.transform[5];
        let linha=linhas.find(l=>Math.abs(l.y-y)<=2);
        if(!linha){linha={y,items:[]};linhas.push(linha);}
        linha.items.push({x,str:item.str});
      }
      partes.push(linhas.sort((a,b)=>b.y-a.y).map(l=>l.items.sort((a,b)=>a.x-b.x).map(i=>i.str).join(" ")).join("\n"));}
      pagina.cleanup();
    }
  }finally{
    await pdf.destroy();
  }
  return partes.join("\n");
}
export async function analisarRemessasArcos(db,files=[]){
  const ordens=await db("SELECT o.id,o.fase,o.dados FROM of_os o WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'");
  const unidades=await db("SELECT id,sigla,unidade,cnpj FROM of_unidade");
  const unidadesPorCnpj=new Map(unidades.map(u=>[soDigitos(u.cnpj),u]));
  const existentes=await db("SELECT os,COUNT(*) qtd FROM of_documento WHERE tipo='Remessa' AND estado<>'Cancelado' GROUP BY os");
  const qtd=new Map(existentes.map(x=>[String(x.os),Number(x.qtd)||0]));
  const destinos=ordens.map(o=>{
    let d={};try{d=JSON.parse(o.dados)||{};}catch{}
    const destino=d.destino||d.destinoPreparado||{};
    return {id:o.id,fase:o.fase,sigla:normaliza(destino.sigla),destino:[destino.sigla,destino.unidade].filter(Boolean).join(" · ")};
  });
  const resultados=[];
  for(let indice=0;indice<files.length;indice++){
    const f=files[indice];
    try{
      if(!f?.buffer?.length||f.buffer.subarray(0,5).toString()!=="%PDF-")throw Error("Selecione um PDF válido.");
      const dados=dadosDanfeRemessa(f.originalname,await textoPdfRemessa(f.buffer));
      const unidade=unidadesPorCnpj.get(dados.emitenteCnpj);
      if(!unidade)throw Error("Nenhuma unidade cadastrada corresponde ao CNPJ do emitente "+dados.emitenteCnpj+".");
      const candidatas=destinos.filter(o=>{
        let d={};try{d=JSON.parse(ordens.find(x=>String(x.id)===String(o.id))?.dados)||{};}catch{}
        const dest=d.destino||d.destinoPreparado||{};
        return String(dest.unidadeId||"")===String(unidade.id) ||
          soDigitos(dest.documento||dest.cnpj||"")===dados.emitenteCnpj;
      });
      if(!candidatas.length)throw Error("Nenhuma OS encontrada para a unidade "+unidade.sigla+".");
      if(candidatas.length>1)throw Error("Há "+candidatas.length+" OS para a unidade "+unidade.sigla+". Vincule manualmente para evitar erro.");
      const os=candidatas[0];
      const digest=createHash("sha256").update(f.buffer).digest("hex");
      const [duplicada]=await db(
        "SELECT d.os,d.estado FROM of_documento d JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.tipo='Remessa' AND d.estado<>'Cancelado' AND a.sha=? LIMIT 1",
        [digest],
      );
      if(duplicada&&String(duplicada.os)!==String(os.id)){
        const duplicataOsId=Number(duplicada.os);
        resultados.push({
          indice,nome:f.originalname,...dados,sigla:normaliza(unidade.sigla),unidade:unidade.unidade,
          erro:"Este PDF já está anexado a outra OS.",
          duplicataOsId,
          duplicataOs:"OS RX-"+String(duplicataOsId).padStart(6,"0"),
        });
        continue;
      }
      resultados.push({indice,nome:f.originalname,...dados,sigla:normaliza(unidade.sigla),unidade:unidade.unidade,os:{...os,ja:(qtd.get(String(os.id))||0)>0}});
    }catch(e){
      resultados.push({indice,nome:f?.originalname||("Arquivo "+(indice+1)),erro:e.message||"Não foi possível analisar este PDF."});
    }
  }
  return resultados;
}
