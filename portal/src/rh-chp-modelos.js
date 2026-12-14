import {createHash} from "node:crypto";
import {prepararCHP} from "./rh-chp.js";
import {calcularCHP} from "./rh-chp-calculo.js";
import {q,auditar,transaction} from "./db.js";
const fail=message=>{throw Object.assign(new Error(message),{status:422});};
let schema;
function preparar(){return schema??=(async()=>{await q("CREATE TABLE IF NOT EXISTS rp_rh_chp_modelos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,nome VARCHAR(150) NOT NULL,vigencia DATE NOT NULL,dados JSON NOT NULL,autor INT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(nome,vigencia,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");await q("CREATE TABLE IF NOT EXISTS rp_rh_chp_lote_rascunhos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,usuario_id INT NOT NULL,modelo_id BIGINT UNSIGNED NOT NULL,vigencia DATE NOT NULL,dados JSON NOT NULL,autor INT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(usuario_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");})().catch(e=>{schema=null;throw e;});}
export function validarModelo(b){
 if(!b||typeof b.nome!=="string"||!b.nome.trim()||b.nome.length>150)fail("Informe o nome do modelo.");
 const vigencia=b.vigencia;
 if(typeof vigencia!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(vigencia)||!Number.isFinite(Date.parse(vigencia))||new Date(vigencia).toISOString().slice(0,10)!==vigencia)fail("Vigência inválida.");
 if(!Array.isArray(b.itens)||!b.itens.length||b.itens.length>100)fail("Informe os parâmetros.");
 const vistos=new Set();
 const itens=b.itens.map(x=>{
  if(!x||typeof x.nome!=="string"||!x.nome.trim()||x.nome.length>150||!["encargos","provisoes","beneficios"].includes(x.grupo)||!["fixo","percentual"].includes(x.tipo))fail("Parâmetro inválido.");
  const key=x.grupo+":"+x.nome.trim().toLocaleLowerCase("pt-BR");if(vistos.has(key))fail("Parâmetro duplicado.");vistos.add(key);
  const valor=x.valor;if(!Number.isSafeInteger(valor)||valor<0||valor>(x.tipo==="percentual"?10000:100000000000))fail("Valor inválido.");
  const base=x.tipo==="percentual"?x.base:"fixo";if(!["fixo","salario","remuneracao"].includes(base)||x.tipo==="percentual"&&base==="fixo")fail("Base inválida.");
  const periodicidade=x.periodicidade??"mensal";if(!["mensal","anual"].includes(periodicidade)||x.tipo==="percentual"&&periodicidade!=="mensal")fail("Periodicidade inválida.");
  return {nome:x.nome.trim(),grupo:x.grupo,tipo:x.tipo,valor,base,periodicidade};
 });
 return {nome:b.nome.trim(),vigencia,itens};
}
export async function listarModelosCHP(){await preparar();return (await q("SELECT id,nome,DATE_FORMAT(vigencia,'%Y-%m-%d') vigencia,dados,autor,criado_em FROM rp_rh_chp_modelos ORDER BY vigencia DESC,id DESC LIMIT 200")).map(({dados,...x})=>({...x,itens:(typeof dados==="string"?JSON.parse(dados):dados).itens}));}
export async function salvarModeloCHP(b,autor,ip){const m=validarModelo(b);await preparar();return transaction(async db=>{const r=await db("INSERT INTO rp_rh_chp_modelos(nome,vigencia,dados,autor) VALUES(?,?,?,?)",[m.nome,m.vigencia,JSON.stringify({itens:m.itens}),autor]);await auditar(autor,"rh_chp_modelo_criado",String(r.insertId),ip,db);return {id:r.insertId,...m};});}

export async function aplicarLoteCHP(b,autor,ip){
 const id=Number(b?.modelo),vigencia=b?.vigencia;
 if(!Number.isSafeInteger(id)||id<1||typeof vigencia!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(vigencia)||!Number.isFinite(Date.parse(vigencia))||new Date(vigencia).toISOString().slice(0,10)!==vigencia)fail("Modelo ou vigência inválidos.");
 if(!Array.isArray(b.usuarios)||!b.usuarios.length||b.usuarios.length>200)fail("Selecione até 200 colaboradores.");
 const ids=[...new Set(b.usuarios.map(Number))].sort((a,b)=>a-b);
 if(ids.some(x=>!Number.isSafeInteger(x)||x<1))fail("Colaborador inválido.");
 await preparar();await prepararCHP();
 return transaction(async db=>{
  const [m]=await db("SELECT id,DATE_FORMAT(vigencia,'%Y-%m-%d') vigencia,dados FROM rp_rh_chp_modelos WHERE id=?",[id]);
  if(!m||m.vigencia>vigencia)fail("Modelo inexistente ou não vigente.");
  const itens=(typeof m.dados==="string"?JSON.parse(m.dados):m.dados).itens;
  const rows=[],drafts=[];
  for(const uid of ids){
   const [u]=await db("SELECT id,nome,ativo FROM usuarios WHERE id=? FOR UPDATE",[uid]);
   if(!u||!u.ativo)fail("Colaborador inexistente ou inativo.");
   const [v]=await db("SELECT id,dados FROM rp_rh_chp_versoes WHERE usuario_id=? AND vigencia<=? ORDER BY vigencia DESC,id DESC LIMIT 1",[uid,vigencia]);
   const d=v?(typeof v.dados==="string"?JSON.parse(v.dados):v.dados):{};
   const input={salario_centavos:d.salario_centavos??null,minutos_produtivos:d.minutos_produtivos??null,validado:false};
   for(const g of ["remuneracao","encargos","provisoes","beneficios"])input[g]=(d.itens?.[g]||[]).map(x=>({...x}));
   let added=0,skipped=0;
   const norm=x=>x.trim().toLocaleLowerCase("pt-BR");
   for(const x of itens){
    if(input[x.grupo].some(i=>norm(i.nome)===norm(x.nome))||x.tipo==="percentual"&&input.salario_centavos===null){skipped++;continue;}
    const base=x.base==="salario"?input.salario_centavos:d.totais?.remuneracao??input.salario_centavos;
    const valor=x.tipo==="fixo"?x.valor:Math.round(base*x.valor/10000);
    input[x.grupo].push({nome:x.nome,centavos:valor,periodicidade:x.periodicidade});added++;
   }
   const calculo=calcularCHP(input);
   rows.push({id:uid,nome:u.nome,versao:v?String(v.id):null,adicionados:added,preservados_ou_pendentes:skipped,antes:d.custo_mensal_centavos??null,depois:calculo.custo_mensal_centavos});
   if(added)drafts.push({uid,calculo});
  }
  const token=createHash("sha256").update(JSON.stringify({id,vigencia,rows})).digest("hex");
  if(b.confirmar!==true)return {rows,token};
  if(b.token!==token)fail("A composição mudou. Gere uma nova prévia.");
  // Rascunhos separados: não substituem o CHP vigente nem interrompem a Oficina.
  for(const {uid,calculo} of drafts){
   await db("INSERT INTO rp_rh_chp_lote_rascunhos(usuario_id,modelo_id,vigencia,dados,autor) VALUES(?,?,?,?,?)",[uid,id,vigencia,JSON.stringify(calculo),autor]);
   await auditar(autor,"rh_chp_lote_rascunho",String(uid),ip,db);
  }
  return {rows,criados:drafts.length};
 });
}
export async function listarRascunhosCHP(uid){await preparar();return (await q("SELECT id,modelo_id,DATE_FORMAT(vigencia,'%Y-%m-%d') vigencia,dados,criado_em FROM rp_rh_chp_lote_rascunhos WHERE usuario_id=? ORDER BY id DESC LIMIT 50",[uid])).map(x=>({...x,dados:typeof x.dados==="string"?JSON.parse(x.dados):x.dados}));}

let vinculosSchema;
async function prepararVinculos(){await preparar();return vinculosSchema??=q("CREATE TABLE IF NOT EXISTS rp_rh_chp_vinculos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,escopo VARCHAR(20) NOT NULL,referencia INT NOT NULL,modelo_id BIGINT UNSIGNED NULL,vigencia DATE NOT NULL,autor INT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(escopo,referencia,vigencia,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{vinculosSchema=null;throw e;});}
export async function listarVinculosCHP(){
 await prepararVinculos();
 const [vinculos,cargos,departamentos]=await Promise.all([q("SELECT v.id,v.escopo,v.referencia,v.modelo_id,DATE_FORMAT(v.vigencia,'%Y-%m-%d') vigencia,m.nome modelo,v.autor FROM rp_rh_chp_vinculos v LEFT JOIN rp_rh_chp_modelos m ON m.id=v.modelo_id ORDER BY v.vigencia DESC,v.id DESC LIMIT 500"),q("SELECT id,nome FROM cargos ORDER BY nome"),q("SELECT id,nome FROM setores ORDER BY nome")]);
 return {vinculos,cargos,departamentos};
}
export async function salvarVinculoCHP(b,autor,ip){
 const escopo=b?.escopo,ref=Number(b?.referencia),modelo=b?.modelo===null?null:Number(b?.modelo),vigencia=b?.vigencia;
 if(!["geral","cargo","departamento","individual"].includes(escopo)||!Number.isSafeInteger(ref)||(escopo==="geral"?ref!==0:ref<1)||modelo!==null&&(!Number.isSafeInteger(modelo)||modelo<1)||typeof vigencia!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(vigencia)||!Number.isFinite(Date.parse(vigencia))||new Date(vigencia).toISOString().slice(0,10)!==vigencia)fail("Vínculo inválido.");
 await prepararVinculos();
 return transaction(async db=>{
  const table={cargo:"cargos",departamento:"setores",individual:"usuarios"}[escopo];
  if(table&&!(await db("SELECT id FROM "+table+" WHERE id=?",[ref])).length)fail("Referência não encontrada.");
  if(modelo!==null&&!(await db("SELECT id FROM rp_rh_chp_modelos WHERE id=? AND vigencia<=?",[modelo,vigencia])).length)fail("Modelo inexistente ou não vigente.");
  const where={geral:"1=1",cargo:"cargo_id=?",departamento:"setor_id=?",individual:"id=?"}[escopo];
  const afetados=await db("SELECT id,nome FROM usuarios WHERE ativo=1 AND "+where+" ORDER BY id",escopo==="geral"?[]:[ref]);
  const token=createHash("sha256").update(JSON.stringify({escopo,ref,modelo,vigencia,afetados})).digest("hex");
  if(b.confirmar!==true)return {afetados,token};
  if(b.token!==token)fail("A seleção mudou. Gere nova prévia.");
  const r=await db("INSERT INTO rp_rh_chp_vinculos(escopo,referencia,modelo_id,vigencia,autor) VALUES(?,?,?,?,?)",[escopo,ref,modelo,vigencia,autor]);
  await auditar(autor,"rh_chp_vinculo_criado",String(r.insertId),ip,db);
  return {id:r.insertId,afetados};
 });
}
export async function sugerirModeloCHP(uid,data){
 if(typeof data!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(Date.parse(data))||new Date(data).toISOString().slice(0,10)!==data)fail("Vigência inválida.");
 await prepararVinculos();
 const [u]=await q("SELECT id,cargo_id,setor_id FROM usuarios WHERE id=? AND ativo=1",[uid]);if(!u)return null;
 for(const [escopo,ref] of [["individual",u.id],["cargo",u.cargo_id],["departamento",u.setor_id],["geral",0]]){
  if(ref==null)continue;
  const [v]=await q("SELECT v.modelo_id,v.escopo,m.nome,DATE_FORMAT(v.vigencia,'%Y-%m-%d') vigencia FROM rp_rh_chp_vinculos v LEFT JOIN rp_rh_chp_modelos m ON m.id=v.modelo_id WHERE v.escopo=? AND v.referencia=? AND v.vigencia<=? ORDER BY v.vigencia DESC,v.id DESC LIMIT 1",[escopo,ref,data]);
  if(v?.modelo_id!=null)return v;
 }
 return null;
}
