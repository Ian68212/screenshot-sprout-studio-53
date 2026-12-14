import {q,auditar,transaction} from "./db.js";
const fail=message=>{throw Object.assign(new Error(message),{status:422});};
let schema;
function preparar(){return schema??=q("CREATE TABLE IF NOT EXISTS rp_rh_chp_modelos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,nome VARCHAR(150) NOT NULL,vigencia DATE NOT NULL,dados JSON NOT NULL,autor INT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(nome,vigencia,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{schema=null;throw e;});}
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
