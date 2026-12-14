import { natural } from "./base.js";
export async function registrarCustoEtapa(db,id,processo,executando){
 const [t]=await db("SELECT segundos+COALESCE(GREATEST(0,TIMESTAMPDIFF(SECOND,retomado,NOW())),0) AS total FROM of_tempo_item WHERE item=?",[id]);
 if(!t)return;
 const total=Number(t.total),[row]=await db("SELECT dados FROM of_custo_etapa WHERE item=? FOR UPDATE",[id]);
 const d=row?JSON.parse(row.dados):{base:total,segundosCobertos:0,centavos:0,ativo:null};
 const delta=Math.max(0,total-d.base);
 if(d.ativo!==null){d.segundosCobertos+=delta;d.centavos+=delta*d.ativo/3600;if(delta>0){d.intervalos??=[];d.intervalos.push({inicio:d.base,fim:total,segundos:delta,tarifa:d.ativo,equipe:d.equipeAtiva??null});}}
 d.base=total;d.ativo=null;d.equipeAtiva=null;
 if(executando){
   const ids=[...new Set((processo.responsaveis||[]).map(x=>natural(x.id)))];
   if(ids.length){
     const equipe=await db("SELECT u.id,CASE WHEN v.estado='configurado' THEN v.chp_centavos WHEN v.id IS NULL THEN t.custo_hora ELSE NULL END custo_hora, v.id versao, CASE WHEN v.estado='configurado' THEN 'rh_chp' WHEN v.id IS NULL AND t.custo_hora IS NOT NULL THEN 'legado' ELSE 'pendente' END origem FROM usuarios u LEFT JOIN of_custo_cargo t ON t.cargo=u.cargo_id LEFT JOIN rp_rh_chp_versoes v ON v.id=(SELECT x.id FROM rp_rh_chp_versoes x WHERE x.usuario_id=u.id AND x.vigencia<=CURDATE() ORDER BY x.vigencia DESC,x.id DESC LIMIT 1) WHERE u.ativo=1 AND u.id IN ("+ids.map(()=>"?").join(",")+")",ids);
     if(equipe.length===ids.length&&equipe.every(x=>x.custo_hora!=null)){d.ativo=equipe.reduce((n,x)=>n+Number(x.custo_hora),0);d.equipeAtiva=equipe.map(x=>({id:x.id,versao:x.versao,origem:x.origem,centavos:Number(x.custo_hora)}));}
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
