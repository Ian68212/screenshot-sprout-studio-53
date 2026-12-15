import { mapping, project } from "./contas-receber.js";
import { baseLocal } from "../erp-local.js";
import { urlPublicada } from "./relatorio.js";
import { falhar } from "./base.js";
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
export async function gestaoArcos(db, query={}) {
  const base=await baseLocal(),cols=base?.resumo?.contas_receber?.colunas,map=mapping(cols);
  const os=await db("SELECT o.id,o.fase,o.sigla,o.dados,o.entrada,o.plaqueta,o.pedido,p.token FROM of_os o LEFT JOIN of_publicacao p ON p.os=o.id WHERE "+eligible+" ORDER BY o.id DESC LIMIT 10001");
  if(os.length>10000)falhar(422,"Volume acima do limite de consulta. Solicite revisão da paginação.");
  const tit=await db("SELECT t.os,r.id,r.versao,r.modulo,r.dados,(SELECT COUNT(*) FROM of_titulo x WHERE x.registro=t.registro) AS vinculos FROM of_titulo t JOIN of_os o ON o.id=t.os LEFT JOIN rp_erp_registro r ON r.id=t.registro WHERE t.tipo='contas_receber' AND "+eligible);
  const docs=await db("SELECT d.os,d.tipo,d.estado,d.dados FROM of_documento d JOIN of_os o ON o.id=d.os WHERE "+eligible);
  const pedidos=await db("SELECT o.id,p.numero FROM of_os o JOIN cp_pedidos p ON p.id=o.pedido WHERE "+eligible);
  const by=(rows,key)=>{const m=new Map();for(const r of rows){const k=String(r[key]);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;};
  const ts=by(tit,"os"),ds=by(docs,"os"),ps=by(pedidos,"id");
  const ordens=os.map(o=>{
    const d=json(o.dados),e=json(o.entrada),dest=d.destino||{},f=financeiro(ts.get(String(o.id))||[],cols,map);
    const notas=(types,states)=>[...new Set((ds.get(String(o.id))||[]).filter(n=>types.includes(n.tipo)&&states.includes(n.estado)).map(n=>String(json(n.dados).numero||"")).filter(Boolean))].join(", ");
    return {id:o.id,os:"OS RX-"+String(o.id).padStart(6,"0"),date:String(e.horario||"").slice(0,10),origin:o.sigla||"",dest:dest.sigla||dest.unidade||"",equipment:d.tipo||d.modelo||"",order:dest.pedido?.numero||ps.get(String(o.id))?.[0]?.numero||"",status:o.fase==="Concluída"?"Aguardando coleta":o.fase,nf:notas(["NF-e","NFS-e"],["Autorizado"]),remessa:notas(["Remessa"],["Registrado","Autorizado"]),retorno:notas(["Retorno"],["Autorizado"]),plaqueta:o.plaqueta||"",serie:d.serieFabricante||"",romaneio:d.romaneio||"",link:o.token?urlPublicada(o.id,o.token):"",...f};
  });
  return {ordens,unidade:"centavos",total:ordens.length};
}
