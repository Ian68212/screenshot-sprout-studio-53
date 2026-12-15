import { controleDaOrdem } from "./controle-arcos.js";
import { mapping, project } from "./contas-receber.js";
import { baseLocal } from "../erp-local.js";
import { urlPublicada } from "./relatorio.js";
import { falhar, rotuloMaquina } from "./base.js";
const json = v => typeof v === "string" ? JSON.parse(v) : v || {};
const eligible = "o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'";
export function financeiro(rows, cols, map) {
  let value=0,paid=0,saldo=0,ativos=0,conferir=false;
  for(const r of rows){
    if(!r.id || Number(r.vinculos)!==1 || r.modulo!=="contas_receber"){conferir=true;continue;}
    try {
      const t=project(r,cols,map,{}, {type:"os",label:"OS"});
      if(t.revisar){conferir=true;continue;}
      if(t.situacao==="Cancelada")continue;
      ativos++;value+=t.valor;paid+=t.recebido;saldo+=t.saldo;
    }catch{conferir=true;}
  }
  return {value,paid,saldo,ativos,conferir,situacaoFinanceira:conferir?"Conferir":!ativos?"Sem lançamento":saldo>0?(paid>0?"Parcial":"A receber"):paid>0?"Pago":"Conferir"};
}
export async function gestaoArcos(db, query={}, {controleNotas=false}={}) {
  const base=await baseLocal(),cols=base?.resumo?.contas_receber?.colunas,map=mapping(cols);
  const os=await db("SELECT o.id,o.fase,o.sigla,o.dados,o.entrada,o.maquina,o.pedido,p.token FROM of_os o LEFT JOIN of_publicacao p ON p.os=o.id WHERE "+eligible+" ORDER BY o.id DESC LIMIT 10001");
  if(os.length>10000)falhar(422,"Volume acima do limite de consulta. Solicite revisão da paginação.");
  const tit=await db("SELECT t.os,r.id,r.versao,r.modulo,r.dados,(SELECT COUNT(*) FROM of_titulo x WHERE x.registro=t.registro) AS vinculos FROM of_titulo t JOIN of_os o ON o.id=t.os LEFT JOIN rp_erp_registro r ON r.id=t.registro WHERE t.tipo='contas_receber' AND "+eligible);
  const docs=await db("SELECT d.os,d.tipo,d.estado,d.dados FROM of_documento d JOIN of_os o ON o.id=d.os WHERE "+eligible);
  const orcs=controleNotas?await db("SELECT b.os,b.preco,b.situacao FROM of_orcamento b JOIN of_os o ON o.id=b.os WHERE "+eligible+" AND b.id=(SELECT MAX(x.id) FROM of_orcamento x WHERE x.os=b.os)"):[];
  const pedidos=await db("SELECT o.id,p.numero FROM of_os o JOIN cp_pedidos p ON p.id=o.pedido WHERE "+eligible);
  const by=(rows,key)=>{const m=new Map();for(const r of rows){const k=String(r[key]);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;};
  const ts=by(tit,"os"),ds=by(docs,"os"),ps=by(pedidos,"id"),bs=by(orcs,"os");
  const ordens=os.map(o=>{
    const d=json(o.dados),e=json(o.entrada),dest=d.destino||{},f=financeiro(ts.get(String(o.id))||[],cols,map);
    const notas=(types,states)=>[...new Set((ds.get(String(o.id))||[]).filter(n=>types.includes(n.tipo)&&states.includes(n.estado)).map(n=>String(json(n.dados).numero||"")).filter(Boolean))].join(", ");
    const ordem={id:o.id,os:"OS RX-"+String(o.id).padStart(6,"0"),date:String(e.horario||"").slice(0,10),origin:o.sigla||"",dest:dest.sigla||dest.unidade||"",equipment:d.tipo||d.modelo||"",order:dest.pedido?.numero||ps.get(String(o.id))?.[0]?.numero||"",status:o.fase==="Concluída"?"Aguardando coleta":o.fase,nf:notas(["NF-e","NFS-e"],["Autorizado"]),remessa:notas(["Remessa"],["Registrado","Autorizado"]),retorno:notas(["Retorno"],["Autorizado"]),plaqueta:rotuloMaquina(o.maquina),serie:d.serieFabricante||"",romaneio:d.romaneio||"",link:o.token?urlPublicada(o.id,o.token):"",...f};
    if(controleNotas){
      const titulos=(ts.get(String(o.id))||[]).map(r=>{try{return !r.id||Number(r.vinculos)!==1||r.modulo!=="contas_receber"?{revisar:true}:project(r,cols,map,{}, {type:"os",label:"OS"});}catch{return {revisar:true};}});
      ordem.controle=controleDaOrdem({dados:d,ordem,documentos:ds.get(String(o.id))||[],titulos,ultimoOrcamento:bs.get(String(o.id))?.[0]});
    }
    return ordem;
  });
  return filtrarArcos(ordens,query);
}
export function filtrarArcos(ordens,query={},hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date())){
  const keys=["origin","dest","equipment","status"],sorts=["os","date",...keys,"order","nf","remessa","retorno","value","paid","saldo"];
  const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const days=[0,30,90].includes(Number(query.period))?Number(query.period):90;
  const cutoff=new Date(Date.parse(hoje+"T00:00:00Z")-days*86400000).toISOString().slice(0,10);
  const busca=norm(query.search).slice(0,200);
  const base=ordens.filter(d=>(!days||d.date&&d.date>=cutoff&&d.date<=hoje)&&keys.every(k=>!query[k]||String(d[k])===String(query[k]))&&(!busca||norm([d.os,d.order,d.plaqueta,d.serie,d.equipment,d.origin,d.dest,d.romaneio].join(" ")).includes(busca)));
  const match=(d,i)=>[true,d.ativos>0&&d.saldo>0,d.situacaoFinanceira==="Pago",!d.nf,!!d.nf,!!d.remessa,!!d.retorno][i];
  const sum=(rows,k)=>rows.reduce((s,d)=>s+d[k],0);
  const indicadores=Array.from({length:7},(_,i)=>{const rows=base.filter(d=>match(d,i));return {quantidade:rows.length,valor:sum(rows,i===1?"saldo":i===2?"paid":"value")};});
  const resumo={valor:sum(base,"value"),recebido:sum(base,"paid"),saldo:sum(base,"saldo"),pendenteNF:sum(base.filter(d=>!d.nf),"saldo"),conferir:base.filter(d=>d.conferir).length};
  const categoria=Number(query.category)||0,sort=sorts.includes(query.sort)?query.sort:"os",dir=query.dir==="desc"?-1:1;
  const rows=base.filter(d=>match(d,categoria)).sort((a,b)=>(typeof a[sort]==="number"?a[sort]-b[sort]:String(a[sort]).localeCompare(String(b[sort]),"pt-BR",{numeric:true}))*dir);
  const paginas=Math.max(1,Math.ceil(rows.length/6)),pagina=Math.min(paginas,Math.max(1,Math.trunc(Number(query.page)||1)));
  const opcoesFiltros=Object.fromEntries(keys.map(k=>[k,[...new Set(ordens.map(d=>d[k]).filter(Boolean))].sort()]));
  return {ordens:query.export==="1"?rows:rows.slice((pagina-1)*6,pagina*6),unidade:"centavos",total:rows.length,pagina,paginas,indicadores,resumo,opcoesFiltros};
}

