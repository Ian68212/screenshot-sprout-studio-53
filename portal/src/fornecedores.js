import express from "express";
import {randomUUID} from "node:crypto";
import {q,transaction,auditar} from "./db.js";
import {baseLocal} from "./erp-local.js";
import {normalizeCnpj,normalizeCpf} from "./bling-catalog.js";
import {exigir} from "./auth.js";
import {requireModule} from "./module-access.js";

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const fields={nome:"Nome",fantasia:"Fantasia",documento:"CNPJ / CPF",pessoa:"Tipo pessoa",papel:"Tipo contato",situacao:"Situação",email:"E-mail",telefone:"Fone",celular:"Celular",endereco:"Endereço",cidade:"Cidade",uf:"UF"};
const roles=s=>String(s||"").split(/[,;/|]+/).map(x=>x.trim()).filter(Boolean);
const isSupplier=s=>roles(s).some(x=>x.toLowerCase()==="fornecedor");
const active=s=>!["excluído","excluido","inativo"].includes(String(s||"").trim().toLowerCase());
const document=s=>String(s||"").replace(/[.\s/-]/g,"").toUpperCase();
const validId=s=>/^[1-9][0-9]{0,18}$/.test(String(s));
async function cols(){
 const base=await baseLocal(),c=base?.resumo?.contatos?.colunas;
 if(!Array.isArray(c)||!["nome","documento","pessoa","papel","situacao"].every(k=>c.includes(fields[k])))fail("Base de contatos do ERP local indisponível ou incompatível.",409);
 return c;
}
const read=(r,c)=>({id:r.id,versao:r.versao,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,String(JSON.parse(r.dados)[c.indexOf(v)]??"").trim()]))});
const val=(c,k)=>c.includes(fields[k])?"COALESCE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+c.indexOf(fields[k])+"]')),'')":"''";
const docSql=c=>"UPPER(REPLACE(REPLACE(REPLACE(REPLACE("+val(c,"documento")+",'.',''),'/',''),'-',''),' ',''))";
export async function listarFornecedores(busca="",pagina=1){
 const c=await cols();const p=Number(pagina);if(!Number.isSafeInteger(p)||p<1||p>10000)fail("Página inválida.");
 if(typeof busca!=="string"||busca.length>160)fail("Pesquisa inválida.");
 const term=busca.trim(),args=[];let sql="SELECT id,versao,dados FROM rp_erp_registro WHERE modulo='contatos' AND "+val(c,"situacao")+" COLLATE utf8mb4_unicode_ci NOT IN ('Excluído','Excluido','Inativo') AND "+val(c,"papel")+" COLLATE utf8mb4_unicode_ci REGEXP '(^|[,;/|])[[:space:]]*fornecedor[[:space:]]*($|[,;/|])'";
 if(term){sql+=" AND (LOCATE(?,LOWER("+val(c,"nome")+"))>0 OR LOCATE(?,LOWER("+val(c,"fantasia")+"))>0"+(document(term)&&/\d/.test(term)?" OR LOCATE(?,"+docSql(c)+")>0":"")+")";args.push(term.toLowerCase(),term.toLowerCase());if(document(term)&&/\d/.test(term))args.push(document(term));}
 const rows=await q(sql+" ORDER BY "+val(c,"nome")+",id LIMIT 51 OFFSET "+((p-1)*50),args);
 return {registros:rows.slice(0,50).map(r=>read(r,c)),mais:rows.length>50};
}
export async function fornecedorPorId(id,run=q,c=null){
 if(!validId(id))fail("Fornecedor inválido.");
 c??=await cols();
 const [r]=await run("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo='contatos' AND id=?",[id]);
 const f=r&&read(r,c);
 if(!f||!active(f.situacao)||!isSupplier(f.papel))fail("Fornecedor ativo não encontrado.",404);
 return f;
}

const grupos=new Set(["","Materiais","Serviços","Materiais e Serviços","Alimentação","Segurança do Trabalho"]);
const estados=new Set(["Ativo","Homologado","Em análise"]);
const icones=new Set(["auto","box","factory","truck","settings","chart","wrench","beam","bricks","utensils","drop","crane","helmet"]);
let classificacaoReady;
function validarClassificacao(b){
 if(b===undefined)return null;
 if(!b||typeof b!=="object"||Array.isArray(b))fail("Classificação inválida.");
 const out={};for(const [k,max] of Object.entries({grupo:60,categoria:150,status:30,tags:350,icone:30,observacoes:2000})){
  if(b[k]!==undefined&&typeof b[k]!=="string")fail("Classificação inválida.");
  const v=(b[k]||"").trim();if(v.length>max)fail("Campo de classificação muito longo: "+k);out[k]=v;
 }
 out.status||="Ativo";out.icone||="auto";
 if(!grupos.has(out.grupo)||!estados.has(out.status)||!icones.has(out.icone))fail("Classificação inválida.");
 return out;
}
async function ensureClassificacao(){
 await (classificacaoReady??=q("CREATE TABLE IF NOT EXISTS rp_fornecedor_classificacao (fornecedor_id BIGINT UNSIGNED PRIMARY KEY, dados LONGTEXT NOT NULL, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{classificacaoReady=null;throw e;}));
}
async function gravarClassificacao(run,id,m){
 if(!m)return;
 await run("INSERT INTO rp_fornecedor_classificacao(fornecedor_id,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[id,JSON.stringify(m)]);
}
async function classificarLista(d){
 await ensureClassificacao();
 if(!d.registros.length)return d;
 const ids=d.registros.map(r=>r.id),rows=await q("SELECT fornecedor_id,dados FROM rp_fornecedor_classificacao WHERE fornecedor_id IN ("+ids.map(()=>"?").join(",")+")",ids);
 const byId=new Map(rows.map(r=>[String(r.fornecedor_id),JSON.parse(r.dados)]));
 return {...d,registros:d.registros.map(r=>({...r,classificacao:byId.get(String(r.id))||null}))};
}

export async function salvarFornecedor(b,u,ip){
 const c=await cols(),nome=typeof b?.nome==="string"?b.nome.trim():"",pessoa=b?.pessoa,doc=pessoa==="Pessoa Física"?normalizeCpf(b.documento):pessoa==="Pessoa Jurídica"?normalizeCnpj(b.documento):null;
 if(!nome||nome.length>350||!doc)fail("Informe nome, tipo de pessoa e CPF/CNPJ válido.");
 const classificacao=validarClassificacao(b.classificacao);if(classificacao)await ensureClassificacao();
 return transaction(async run=>{
  await run("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
  const rows=await run("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo='contatos' AND "+docSql(c)+"=? FOR UPDATE",[document(doc)]);
  if(rows.length>1)fail("Há mais de um contato com este documento. Revise os cadastros existentes.",409);
  const current=rows[0],old=current&&read(current,c);
  if(old&&!active(old.situacao))fail("Contato inativo ou excluído. Regularize o cadastro existente.",409);
  if(old&&isSupplier(old.papel))return {id:old.id,existente:true};
  if(old&&!b.vincularExistente)fail("Documento já pertence a um contato. Confirme a inclusão do papel Fornecedor sem alterar os dados existentes.",409);
  const cells=current?JSON.parse(current.dados):c.map(()=>""),set=(k,v)=>{const i=c.indexOf(fields[k]);if(i>=0)cells[i]=v;};
  if(!current){set("nome",nome);set("documento",doc);set("pessoa",pessoa);set("situacao","Ativo");for(const k of ["fantasia","email","telefone","celular","endereco","cidade","uf"]){if(typeof b[k]==="string")set(k,b[k].trim().slice(0,350));}}
  set("papel",[...roles(old?.papel),"Fornecedor"].join(", "));
  let id;if(current){await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(cells),current.id]);id=current.id;}else{id=(await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contatos',?,?)",[JSON.stringify(cells),randomUUID()])).insertId;}
  await gravarClassificacao(run,id,classificacao);
  await auditar(u.id,"cadastro_fornecedor",String(id),ip,run);return {id,existente:Boolean(current)};
 });
}
const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(e=>e.status>=400&&e.status<500?res.status(e.status).json({erro:e.message}):next(e));
router.use(exigir("painel"),requireModule("cadastro-fornecedores","admin"),(req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
router.get("/",wrap(async(req,res)=>res.json(await classificarLista(await listarFornecedores(req.query.busca||"",req.query.pagina||1)))));
router.post("/",wrap(async(req,res)=>res.json(await salvarFornecedor(req.body,req.usuario,req.ip))));
router.post("/:id/editar",wrap(async(req,res)=>{
 const ref=req.params.id,b=req.body||{},c=await cols();if(!validId(ref))fail("Fornecedor inválido.");
 const nome=typeof b.nome==="string"?b.nome.trim():"";if(!nome||nome.length>350)fail("Informe o nome.");
 const classificacao=validarClassificacao(b.classificacao);if(classificacao)await ensureClassificacao();
 await transaction(async run=>{
  const [r]=await run("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo='contatos' AND id=? FOR UPDATE",[ref]);const f=r&&read(r,c);
  if(!f||!active(f.situacao)||!isSupplier(f.papel))fail("Fornecedor indisponível.",404);
  if(String(b.versao)!==String(r.versao))fail("Cadastro alterado. Reabra a ficha.",409);
  const cells=JSON.parse(r.dados);
  for(const k of ["nome","fantasia","email","telefone","celular","endereco","cidade","uf"]){if(!Object.hasOwn(b,k))continue;const i=c.indexOf(fields[k]);if(i>=0){if(typeof b[k]!=="string"||b[k].length>350)fail("Dados inválidos.");cells[i]=b[k].trim();}}
  await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(cells),ref]);await gravarClassificacao(run,ref,classificacao);await auditar(req.usuario.id,"cadastro_fornecedor_editar",ref,req.ip,run);
 });res.json({ok:true});
}));
export default router;
