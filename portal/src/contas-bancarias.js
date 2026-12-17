import { Router } from "express";
import { mountC6Central } from "./c6-central.js";
import { randomUUID } from "node:crypto";
import { q, transaction, auditar } from "./db.js";
import { baseLocal } from "./erp-local.js";
import { centavos } from "./erp-baixas.js";
import { moduleLevel } from "./module-access.js";
import { podeAcessarMenu } from "./menu-permissoes.js";

const router=Router();
const fail=(status,message)=>{throw Object.assign(new Error(message),{status,statusCode:status,oficina:true});};
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T12:00:00Z").toJSON()?.slice(0,10)===v&&v<=today();
const str=(v,n,required=false)=>{const s=String(v??"").trim();if(s.length>n||required&&!s||/[\x00-\x1f]/.test(s))fail(422,"Confira os dados informados.");return s;};
const id=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)fail(422,"Conta inválida.");return n;};
const money=(v,signed=false)=>{const s=String(v??"").trim(),neg=s.startsWith("-");const n=centavos(neg?s.slice(1):s);if(n===null||n>999999999999||neg&&!signed)fail(422,"Informe o valor em reais, por exemplo 100,00.");return neg?-n:n;};
const decimal=n=>Math.floor(n/100)+","+String(n%100).padStart(2,"0");
const label=a=>a.nome+" [CB-"+a.id+"]";
let ready;
export function ensureBankSchema(){return ready??=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_fin_conta (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,nome VARCHAR(80) NOT NULL,banco VARCHAR(100) NOT NULL,agencia VARCHAR(30) NOT NULL,numero VARCHAR(40) NOT NULL,tipo VARCHAR(30) NOT NULL,saldo_inicial BIGINT NOT NULL,data_inicial DATE NOT NULL,ativa TINYINT NOT NULL DEFAULT 1,criado_por BIGINT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY identidade(banco,agencia,numero,tipo)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 await q("CREATE TABLE IF NOT EXISTS rp_fin_conta_vinculo (caixa_id BIGINT UNSIGNED PRIMARY KEY,conta_id BIGINT UNSIGNED NOT NULL,autor BIGINT NOT NULL,criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,KEY conta(conta_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{ready=null;throw e});}
const all=run=>run("SELECT id,nome,banco,agencia,numero,tipo,saldo_inicial,DATE_FORMAT(data_inicial,'%Y-%m-%d') data_inicial,ativa FROM rp_fin_conta ORDER BY nome,id");
export async function copyBankLink(run,original,reversal,user){
 await run("INSERT INTO rp_fin_conta_vinculo(caixa_id,conta_id,autor) SELECT ?,conta_id,? FROM rp_fin_conta_vinculo WHERE caixa_id=?",[reversal,user,original]);
}
export async function requireRegisteredBank(run,bank,date){
 const m=String(bank).match(/ \[CB-(\d+)\]$/);
 if(!m)fail(422,"Selecione uma conta financeira cadastrada.");
 const [a]=await run("SELECT id,nome,ativa,DATE_FORMAT(data_inicial,'%Y-%m-%d') data_inicial FROM rp_fin_conta WHERE id=? FOR UPDATE",[id(m[1])]);
 if(!a||!a.ativa||label(a)!==bank)fail(422,"Conta financeira não cadastrada ou inativa. Atualize a seleção.");
 if(date<a.data_inicial)fail(422,"A data da baixa é anterior à abertura do saldo desta conta.");
}
async function access(req,write=false){
 if(!req.usuario?.ativo||req.usuario.senha_provisoria)fail(403,"Acesso não autorizado.");
 const level=await moduleLevel(req.usuario,"contas-bancarias");
 if(level==="none"||write&&level!=="admin")fail(403,"Acesso à gestão de contas bancárias não autorizado.");
 return level;
}
async function columns(){const b=await baseLocal(),c=b?.resumo?.caixa_bancos?.colunas;if(!Array.isArray(c)||!["Data","Tipo","Valor","Histórico"].every(k=>c.includes(k)))fail(409,"Base de caixa e bancos indisponível.");return c;}
function parseRow(r,c){
 let d;try{d=JSON.parse(r.dados)}catch{return null}
 const get=k=>d[c.indexOf(k)]??"", raw=String(get("Data")),date=/^\d{2}\/\d{2}\/\d{4}$/.test(raw)?raw.split("/").reverse().join("-"):raw;
 const v=centavos(get("Valor")),type=String(get("Tipo")).toUpperCase(),history=String(get("Histórico"));
 if(!validDate(date)||!v||!["C","D"].includes(type))return null;
 const match=history.match(/ \[CB-(\d+)\](?: · conta #\d+)?$/);
 return {id:String(r.id),date,history,party:String(get("Cliente")),type,value:v,accountId:r.conta_id?String(r.conta_id):match?.[1]??null};
}
async function ledger(run,c,unlinked=false){
 const h="$["+c.indexOf("Histórico")+"]";
 const rows=await run("SELECT r.id,r.dados,v.conta_id FROM rp_erp_registro r LEFT JOIN rp_fin_conta_vinculo v ON v.caixa_id=r.id WHERE r.modulo='caixa_bancos' AND "+(unlinked?"v.caixa_id IS NULL":"(v.caixa_id IS NOT NULL OR LOCATE('[CB-',JSON_UNQUOTE(JSON_EXTRACT(r.dados,?)))>0)")+" ORDER BY r.id DESC"+(unlinked?" LIMIT 500":""),unlinked?[]:[h]);
 return rows.map(r=>parseRow(r,c)).filter(Boolean).filter(r=>unlinked?!r.accountId:!!r.accountId);
}
async function insertCash(run,c,account,date,type,value,description,party,operation=randomUUID()){
 const fields={Data:date.split("-").reverse().join("/"),Tipo:type,Valor:decimal(value),Cliente:party||"",Categoria:"Movimentação bancária","Histórico":description+" · "+label(account),"Conta financeira":label(account)};
 const x=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)",[JSON.stringify(c.map(k=>fields[k]??"")),operation]);
 return x.insertId;
}
router.get("/opcoes",wrap(async(req,res)=>{
 if(!req.usuario?.ativo||req.usuario.senha_provisoria||!(await Promise.all(["contas-bancarias","contas-pagar","contas-receber"].map(k=>podeAcessarMenu(req.usuario,k)))).some(Boolean))fail(403,"Acesso não autorizado.");
 await ensureBankSchema();res.set("Cache-Control","no-store").json((await all(q)).filter(a=>a.ativa).map(a=>({id:String(a.id),label:label(a),dataInicial:a.data_inicial})));
}));
router.get("/",wrap(async(req,res)=>{
 const level=await access(req);await ensureBankSchema();const c=await columns();
 const out=await transaction(async run=>{const accounts=await all(run),mov=await ledger(run,c);
 return {accounts:accounts.map(a=>{const rows=mov.filter(m=>m.accountId===String(a.id));const entries=rows.filter(m=>m.type==="C").reduce((s,m)=>s+m.value,0),exits=rows.filter(m=>m.type==="D").reduce((s,m)=>s+m.value,0);return {...a,id:String(a.id),label:label(a),saldo_inicial:Number(a.saldo_inicial),entries,exits,balance:Number(a.saldo_inicial)+entries-exits};}),movements:mov,canWrite:level==="admin"};});
 res.set("Cache-Control","no-store").json(out);
}));
router.post("/salvar",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();const b=req.body??{},nome=str(b.nome,80,true),banco=str(b.banco,100,true),agencia=str(b.agencia,30),numero=str(b.numero,40,true),tipo=str(b.tipo,30,true);
 if(!["Corrente","Poupança","Pagamento","Caixa interno","Outra"].includes(tipo)||/\[CB-/i.test(nome))fail(422,"Tipo ou nome inválido.");
 await transaction(async run=>{
 if(b.id){const n=id(b.id);const x=await run("UPDATE rp_fin_conta SET nome=?,banco=?,agencia=?,numero=?,tipo=? WHERE id=?",[nome,banco,agencia,numero,tipo,n]);if(!x.affectedRows)fail(404,"Conta não encontrada.");await auditar(req.usuario.id,"conta_bancaria_editar",String(n),req.ip,run);}
 else{if(!validDate(b.data_inicial))fail(422,"Informe a data do saldo inicial.");const saldo=money(b.saldo_inicial,true);
 const x=await run("INSERT INTO rp_fin_conta(nome,banco,agencia,numero,tipo,saldo_inicial,data_inicial,criado_por) VALUES(?,?,?,?,?,?,?,?)",[nome,banco,agencia,numero,tipo,saldo,b.data_inicial,req.usuario.id]);await auditar(req.usuario.id,"conta_bancaria_criar",String(x.insertId),req.ip,run);}
 });res.json({ok:true});
}));
router.post("/:id/ativa",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();const n=id(req.params.id);if(typeof req.body?.ativa!=="boolean")fail(422,"Situação inválida.");
 await transaction(async run=>{const x=await run("UPDATE rp_fin_conta SET ativa=? WHERE id=?",[req.body.ativa?1:0,n]);if(!x.affectedRows)fail(404,"Conta não encontrada.");await auditar(req.usuario.id,"conta_bancaria_situacao",String(n),req.ip,run);});res.json({ok:true});
}));
// A exclusão é reservada a cadastros sem uso. Não apaga registros financeiros.
export async function excluirContaSemVinculo(run,n){
 const [a]=await run("SELECT id,nome,saldo_inicial,DATE_FORMAT(data_inicial,'%Y-%m-%d') data_inicial FROM rp_fin_conta WHERE id=? FOR UPDATE",[n]);
 if(!a)fail(404,"Conta não encontrada.");
 // Conferir vínculos manuais e o identificador estável em todos os registros ERP,
 // inclusive lançamentos não apresentados no extrato ou títulos ainda em aberto.
 const [v]=await run("SELECT caixa_id FROM rp_fin_conta_vinculo WHERE conta_id=? LIMIT 1",[n]);
 const [r]=await run("SELECT id FROM rp_erp_registro WHERE LOCATE(?,dados)>0 LIMIT 1",["[CB-"+n+"]"]);
 if(v||r)fail(409,"Esta conta possui movimentações ou títulos vinculados. Desative-a para preservar o histórico financeiro.");
 const deleted=await run("DELETE FROM rp_fin_conta WHERE id=?",[n]);
 if(deleted.affectedRows!==1)fail(409,"Não foi possível excluir a conta. Atualize a página.");
 return a;
}
router.post("/:id/excluir",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();await columns();const n=id(req.params.id);
 if(req.body?.confirmado!==true)fail(422,"Confirme a exclusão da conta.");
 await transaction(async run=>{const a=await excluirContaSemVinculo(run,n);await auditar(req.usuario.id,"conta_bancaria_excluir",JSON.stringify({id:n,nome:a.nome,saldo_inicial:String(a.saldo_inicial),data_inicial:a.data_inicial}),req.ip,run);});
 res.json({ok:true});
}));
router.post("/movimentar",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();const c=await columns(),b=req.body??{},n=id(b.conta),v=money(b.valor),description=str(b.descricao,150,true);
 if(!validDate(b.data)||!v||!["C","D","T"].includes(b.tipo)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.operation||"")||/\[CB-/i.test(description))fail(422,"Confira data, valor e tipo.");
 const dest=b.tipo==="T"?id(b.destino):null;if(dest===n)fail(422,"Escolha contas diferentes.");
 await transaction(async run=>{
 const a=await run("SELECT id,nome,ativa,DATE_FORMAT(data_inicial,'%Y-%m-%d') data_inicial FROM rp_fin_conta WHERE id IN ("+(dest?"?,?":"?")+") ORDER BY id FOR UPDATE",dest?[n,dest]:[n]);
 const origem=a.find(x=>Number(x.id)===n),target=a.find(x=>Number(x.id)===dest);
 if(!origem?.ativa||dest&&!target?.ativa||a.some(x=>b.data<x.data_inicial))fail(422,"Conta inativa ou data anterior ao saldo inicial.");
 await insertCash(run,c,origem,b.data,b.tipo==="T"?"D":b.tipo,v,b.tipo==="T"?"Transferência para "+target.nome+" · "+description:description,"",b.operation);
 if(dest)await insertCash(run,c,target,b.data,"C",v,"Transferência de "+origem.nome+" · "+description);
 await auditar(req.usuario.id,"conta_bancaria_movimento",JSON.stringify({n,dest,v,tipo:b.tipo}),req.ip,run);
 });res.json({ok:true});
}));
router.get("/pendentes",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();const c=await columns();res.set("Cache-Control","no-store").json((await ledger(q,c,true)).slice(0,100));
}));
router.post("/conciliar",wrap(async(req,res)=>{
 await access(req,true);await ensureBankSchema();const c=await columns(),n=id(req.body?.conta),cash=id(req.body?.caixa);
 await transaction(async run=>{
 const [a]=await run("SELECT id,ativa,DATE_FORMAT(data_inicial,'%Y-%m-%d') data_inicial FROM rp_fin_conta WHERE id=? FOR UPDATE",[n]);
 const [r]=await run("SELECT id,dados FROM rp_erp_registro WHERE modulo='caixa_bancos' AND id=? FOR UPDATE",[cash]);const m=r&&parseRow(r,c);
 const [existing]=await run("SELECT caixa_id FROM rp_fin_conta_vinculo WHERE caixa_id=? FOR UPDATE",[cash]);
 if(!a?.ativa||!m||m.accountId||existing||m.date<a.data_inicial)fail(409,"Movimento já vinculado, inválido ou anterior ao saldo inicial.");
 await run("INSERT INTO rp_fin_conta_vinculo(caixa_id,conta_id,autor) VALUES(?,?,?)",[cash,n,req.usuario.id]);await auditar(req.usuario.id,"conta_bancaria_conciliar",JSON.stringify({n,cash}),req.ip,run);
 });res.json({ok:true});
}));
mountC6Central(router,{access,ensureBankSchema,columns,ledger});
router.use((e,req,res,next)=>e?.status>=400&&e.status<500?res.status(e.status).json({erro:e.message}):next(e));
export default router;
