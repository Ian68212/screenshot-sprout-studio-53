import { natural } from "./base.js";
export async function registrarCustoEtapa(db,id,processo,executando){
 const [t]=await db("SELECT segundos+COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,retomado,NOW())),0) AS total FROM of_tempo_item WHERE item=?",[id]);
 if(!t)return;
 const total=Number(t.total),[row]=await db("SELECT dados FROM of_custo_etapa WHERE item=? FOR UPDATE",[id]);
 const d=row?JSON.parse(row.dados):{base:total,segundosCobertos:0,centavos:0,ativo:null};
 const delta=Math.max(0,total-d.base);
 if(d.ativo!==null){d.segundosCobertos+=delta;d.centavos+=delta*d.ativo/3600;}
 d.base=total;d.ativo=null;
 if(executando){
   const ids=[...new Set((processo.responsaveis||[]).map(x=>natural(x.id)))];
   if(ids.length){
     const equipe=await db("SELECT u.id,t.custo_hora FROM usuarios u LEFT JOIN of_custo_cargo t ON t.cargo=u.cargo_id WHERE u.id IN ("+ids.map(()=>"?").join(",")+")",ids);
     if(equipe.length===ids.length&&equipe.every(x=>x.custo_hora!=null))d.ativo=equipe.reduce((n,x)=>n+Number(x.custo_hora),0);
   }
 }
 await db("INSERT INTO of_custo_etapa(item,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[id,JSON.stringify(d)]);
}
export function apurarCustoEquipe(itens,rows){
 const mapa=new Map(rows.map(x=>[String(x.item),JSON.parse(x.dados)]));
 let custo=0,cobertos=0,total=0;
 for(const i of itens){const tempo=Number(i.segundos)||0;total+=tempo;const d=mapa.get(String(i.id));if(!d)continue;const delta=Math.max(0,tempo-d.base);cobertos+=d.segundosCobertos+(d.ativo===null?0:delta);custo+=d.centavos+(d.ativo===null?0:delta*d.ativo/3600);}
 return {custo:Math.round(custo),segundosCobertos:cobertos,segundosTotais:total,completo:total>0&&cobertos===total};
}
