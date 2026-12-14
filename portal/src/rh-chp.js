import {q,transaction,auditar} from "./db.js";
import {calcularCHP} from "./rh-chp-calculo.js";
let schema;
export function prepararCHP(){
 return schema??=q(`CREATE TABLE IF NOT EXISTS rp_rh_chp_versoes (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_id INT NOT NULL, vigencia DATE NOT NULL,
 dados JSON NOT NULL, chp_centavos BIGINT UNSIGNED NULL, estado VARCHAR(16) NOT NULL,
 autor INT NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX chp_usuario_vigencia(usuario_id,vigencia,id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(e=>{schema=null;throw e;});
}
const json=v=>typeof v==="string"?JSON.parse(v):v;
export async function historicoCHP(id){
 await prepararCHP();
 return (await q("SELECT id,DATE_FORMAT(vigencia,'%Y-%m-%d') vigencia,dados,autor,criado_em FROM rp_rh_chp_versoes WHERE usuario_id=? ORDER BY vigencia DESC,id DESC",[id])).map(x=>({...x,dados:json(x.dados)}));
}
export async function salvarCHP(id,body,autor,ip){
 const vigencia=body?.vigencia;
 if(typeof vigencia!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(vigencia)||!Number.isFinite(Date.parse(vigencia))||new Date(vigencia).toISOString().slice(0,10)!==vigencia)throw Object.assign(new Error("Vigência inválida"),{status:422});
 const calculo=calcularCHP(body);
 await prepararCHP();
 return transaction(async db=>{
  const [u]=await db("SELECT id FROM usuarios WHERE id=? FOR UPDATE",[id]);
  if(!u)throw Object.assign(new Error("Colaborador não encontrado"),{status:404});
  const v=await db("INSERT INTO rp_rh_chp_versoes(usuario_id,vigencia,dados,chp_centavos,estado,autor) VALUES(?,?,?,?,?,?)",[id,vigencia,JSON.stringify(calculo),calculo.chp_centavos,calculo.status,autor]);
  await auditar(autor,"rh_chp_atualizado",String(id),ip,db);
  return {id:v.insertId,vigencia,...calculo};
 });
}
export async function equipeCHP(db=q){
 await prepararCHP();
 return db(`SELECT u.id,u.nome,u.cargo_id,u.setor_id,c.nome cargo,s.nome departamento,
 v.id versao,DATE_FORMAT(v.vigencia,'%Y-%m-%d') vigencia,v.chp_centavos,
 COALESCE(v.estado,'pendente') estado
 FROM usuarios u LEFT JOIN cargos c ON c.id=u.cargo_id LEFT JOIN setores s ON s.id=u.setor_id
 LEFT JOIN rp_rh_chp_versoes v ON v.id=(SELECT x.id FROM rp_rh_chp_versoes x
 WHERE x.usuario_id=u.id AND x.vigencia<=CURDATE() ORDER BY x.vigencia DESC,x.id DESC LIMIT 1)
 WHERE u.ativo=1 ORDER BY u.nome`);
}

 // Planejamento por cargo: somente colaboradores ativos com CHP vigente validado.
 // A tarifa anterior permanece identificada como legada, nunca como apuração RH.
export async function custosCargosCHP(db=q){
 const equipe=await equipeCHP(db);
 const cargos=await db("SELECT c.id,c.nome,t.custo_hora,t.atualizado_em FROM cargos c LEFT JOIN of_custo_cargo t ON t.cargo=c.id ORDER BY c.nome");
 return cargos.map(c=>{
  const ativos=equipe.filter(u=>String(u.cargo_id)===String(c.id));
  const validos=ativos.filter(u=>u.estado==="configurado"&&u.chp_centavos!=null);
  return {...c,custo_hora:validos.length?Math.round(validos.reduce((n,u)=>n+Number(u.chp_centavos),0)/validos.length):c.custo_hora,
   origem:validos.length?"rh_chp":c.custo_hora!=null?"legado":"pendente",apurados:validos.length,total_ativos:ativos.length,
   versoes:validos.map(u=>({usuario_id:u.id,versao:u.versao,chp_centavos:Number(u.chp_centavos),vigencia:u.vigencia}))};
 });
}

export async function dashboardCHP(){
 await prepararCHP();
 const rows=await q(`SELECT u.id,u.nome,c.nome cargo,s.nome departamento,v.dados,v.estado
 FROM usuarios u LEFT JOIN cargos c ON c.id=u.cargo_id LEFT JOIN setores s ON s.id=u.setor_id
 LEFT JOIN rp_rh_chp_versoes v ON v.id=(SELECT x.id FROM rp_rh_chp_versoes x WHERE x.usuario_id=u.id AND x.vigencia<=CURDATE() ORDER BY x.vigencia DESC,x.id DESC LIMIT 1)
 WHERE u.ativo=1 ORDER BY u.nome`);
 return rows.map(({dados,...u})=>{const d=json(dados)||{};return {...u,estado:u.estado||"pendente",custo_mensal_centavos:u.estado==="configurado"?d.custo_mensal_centavos:null,minutos_produtivos:u.estado==="configurado"?d.minutos_produtivos:null,chp_centavos:u.estado==="configurado"?d.chp_centavos:null};});
}

 // Série retrospectiva da equipe atualmente ativa, não representa folha histórica.
export async function evolucaoCHP(filtros={}){
 await prepararCHP();
 const usuarios=await q("SELECT u.id,c.nome cargo,s.nome departamento FROM usuarios u LEFT JOIN cargos c ON c.id=u.cargo_id LEFT JOIN setores s ON s.id=u.setor_id WHERE u.ativo=1");
 const ids=new Set(usuarios.filter(u=>["cargo","departamento"].every(k=>!filtros[k]||u[k]===filtros[k])).map(u=>String(u.id)));
 const hoje=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 const [ano,mes]=hoje.split("-").map(Number);
 const cortes=Array.from({length:12},(_,i)=>{const d=new Date(Date.UTC(ano,mes-11+i,0));return {competencia:d.toISOString().slice(0,7),corte:i===11?hoje:d.toISOString().slice(0,10)};});
 const rows=await q("SELECT v.usuario_id,v.id,DATE_FORMAT(v.vigencia,'%Y-%m-%d') vigencia,v.estado,v.dados FROM rp_rh_chp_versoes v JOIN usuarios u ON u.id=v.usuario_id AND u.ativo=1 WHERE v.vigencia<=? ORDER BY v.vigencia,v.id",[hoje]);
 const atual=new Map();let pos=0;
 return cortes.map(({competencia,corte})=>{
  while(pos<rows.length&&rows[pos].vigencia<=corte){const v=rows[pos++];if(ids.has(String(v.usuario_id)))atual.set(String(v.usuario_id),v);}
  let custo=0,minutos=0,apurados=0;
  for(const v of atual.values()){const d=json(v.dados);if(v.estado==="configurado"&&d?.custo_mensal_centavos!=null&&Number(d.minutos_produtivos)>0){custo+=Number(d.custo_mensal_centavos);minutos+=Number(d.minutos_produtivos);apurados++;}}
  return {competencia,corte,apurados,total_ativos:ids.size,custo_mensal_centavos:apurados?custo:null,chp_centavos:minutos?Math.round(custo*60/minutos):null};
 });
}
