import { q, transaction, auditar } from "./db.js";

export const NATUREZA_TIPOS = Object.freeze(["Venda","Remessa","Retorno","Devolução","Complementar","Entrada"]);
const fretes = new Set(["","0","1","2","3","4","9"]);
const presencas = new Set(["","0","1","2","3","4","5","9"]);
export function fiscalDefaults() {
 return {frete:"",presenca:"",naturezas:Object.fromEntries(NATUREZA_TIPOS.map(k=>[k,""]))};
}
export function validarConfiguracaoFiscal(input) {
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["frete","presenca","naturezas"].includes(k)))return null;
 if(!fretes.has(input.frete)||!presencas.has(input.presenca)||!input.naturezas||typeof input.naturezas!=="object"||Array.isArray(input.naturezas))return null;
 const n=input.naturezas;
 if(Object.keys(n).length!==NATUREZA_TIPOS.length||Object.keys(n).some(k=>!NATUREZA_TIPOS.includes(k)))return null;
 const out=fiscalDefaults();out.frete=input.frete;out.presenca=input.presenca;
 for(const key of NATUREZA_TIPOS){
  if(typeof n[key]!=="string"||n[key].trim().length>60||/[\u0000-\u001f\u007f]/.test(n[key]))return null;
  out.naturezas[key]=n[key].trim();
 }
 return out;
}
let ready;
async function ensure() {
 if(!ready)ready=(async()=>{
  await q("CREATE TABLE IF NOT EXISTS rp_fiscal_configuracao (id TINYINT UNSIGNED PRIMARY KEY, dados LONGTEXT NOT NULL, versao INT UNSIGNED NOT NULL DEFAULT 1, atualizado_por BIGINT UNSIGNED NULL, atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  await q("INSERT IGNORE INTO rp_fiscal_configuracao(id,dados) VALUES(1,?)",[JSON.stringify(fiscalDefaults())]);
 })().catch(e=>{ready=null;throw e;});
 return ready;
}
function decode(row){
 const v=validarConfiguracaoFiscal(JSON.parse(row.dados));
 if(!v||!Number.isSafeInteger(Number(row.versao)))throw Error("Configuração fiscal inválida na base. Confira o cadastro.");
 return {dados:v,versao:Number(row.versao)};
}
export function mountConfiguracoesFiscais(router,wrap){
 const url="/fiscal/central/configuracoes";
 // O router fiscal é autenticado e restrito a administradores. Reforce aqui.
 const allowed=req=>req.usuario?.ativo&&req.usuario.perfil==="admin"&&!req.usuario.senha_provisoria;
 router.get(url,wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  res.set("Cache-Control","private, no-store");await ensure();
  const [row]=await q("SELECT dados,versao FROM rp_fiscal_configuracao WHERE id=1");
  res.json(decode(row));
 }));
 router.post(url,wrap(async(req,res)=>{
  if(!allowed(req))return res.sendStatus(403);
  const data=validarConfiguracaoFiscal(req.body?.dados),version=req.body?.versao;
  if(!data||!Number.isSafeInteger(version)||version<1)return res.status(422).json({erro:"Confira as opções e os textos das naturezas de operação."});
  await ensure();
  const saved=await transaction(async run=>{
   const [row]=await run("SELECT dados,versao FROM rp_fiscal_configuracao WHERE id=1 FOR UPDATE");
   const old=decode(row);
   if(old.versao!==version)return null;
   await run("UPDATE rp_fiscal_configuracao SET dados=?,versao=versao+1,atualizado_por=? WHERE id=1",[JSON.stringify(data),req.usuario.id]);
   await auditar(req.usuario.id,"fiscal_configuracao_atualizada","Padrões de preenchimento NF-e",req.ip,run);
   return {dados:data,versao:version+1};
  });
  if(!saved)return res.status(409).json({erro:"As configurações foram alteradas em outra sessão. Reabra a janela e confira a versão atual."});
  res.json(saved);
 }));
}
