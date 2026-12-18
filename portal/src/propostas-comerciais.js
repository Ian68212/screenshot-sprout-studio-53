import {requireAction,moduleActions} from "./module-actions.js";
import express from "express";
import {q,transaction,auditar} from "./db.js";
import {exigir} from "./auth.js";
import {listarClientes,obterCliente,clienteDoFinanceiro} from "./oficina/clientes.js";
import {ensurePropostaFinanceiro,enviarProposta,linkPagamento} from "./proposta-financeiro.js";
import {diaLocal,dataValida,idValido,numeroOficial,totalServicos,falha,lerJson} from "./proposta-regras.js";

const router=express.Router();
router.use(exigir("painel"),(_req,res,next)=>{res.set("Cache-Control","no-store");next()});
let initialized;
async function ready(){return initialized??=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS propostas_comerciais (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 usuario_id BIGINT NOT NULL, numero VARCHAR(50) NOT NULL, data_proposta DATE NULL,
 destinatario VARCHAR(190) NOT NULL, titulo VARCHAR(240) NOT NULL,
 introducao TEXT NOT NULL,itens_json JSON NOT NULL,prazo VARCHAR(240) NOT NULL,
 pagamento VARCHAR(240) NOT NULL,garantia VARCHAR(240) NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'rascunho',cliente_json JSON NULL,
 criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_propostas_usuario(usuario_id),INDEX idx_propostas_data(atualizado_em)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 if(!(await q("SHOW COLUMNS FROM propostas_comerciais LIKE 'cliente_json'")).length){
  try{await q("ALTER TABLE propostas_comerciais ADD COLUMN cliente_json JSON NULL")}catch(e){if(e.code!=="ER_DUP_FIELDNAME")throw e}
 }
 await ensurePropostaFinanceiro();
})().catch(e=>{initialized=null;throw e});}
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const admin=req=>req.usuario.perfil==="admin";
const scope=req=>admin(req)?["",[]]:[" AND p.usuario_id=?",[req.usuario.id]];
const str=(v,max)=>String(v??"").trim().slice(0,max);
async function cadastro(id){
 const c=await obterCliente(q,id);
 const valid=await clienteDoFinanceiro(q,{},id);
 if(!valid||!valid.documento||!valid.nome)falha(422,"O cliente deve estar ativo e possuir CPF/CNPJ no cadastro.");
 return {id:String(id),ativo:true,nome:str(valid.nome,190),telefone:str(c.telefone||c.celular,60),documento:str(valid.documento,30),
  email:str(c.email,190),endereco:str([[c.endereco,c.numero].filter(Boolean).join(", "),c.complemento,c.bairro,[c.cidade,c.uf].filter(Boolean).join("/"),c.cep].filter(Boolean).join(" · "),500)};
}
async function validate(body){
 const id=idValido(body.clienteId),cliente=await cadastro(id);
 const itens=Array.isArray(body.itens)?body.itens.map(i=>({descricao:str(i?.descricao,350),quantidade:Number(i?.quantidade??1),valor:Number(i?.valor)})):[];
 totalServicos(itens);
 const o={cliente,clienteId:id,data:dataValida(body.data)?body.data:diaLocal(),destinatario:cliente.email,titulo:str(body.titulo,240),introducao:str(body.introducao,3000),itens,prazo:str(body.prazo,240),pagamento:str(body.pagamento,240),garantia:str(body.garantia,240),status:["rascunho","finalizada"].includes(body.status)?body.status:"rascunho"};
 if(!o.titulo)falha(422,"Informe o título.");return o;
}
async function consultar(req,id,run=q,lock=false){
 const [sql,args]=scope(req);
 // A confirmação financeira só é lida em consultas; não interfere nos bloqueios de edição.
 const recebimento=lock?"":",rf.recebido_em AS recebidoFinanceiroEm";
 const join=lock?"":" LEFT JOIN rp_proposta_recebimento_financeiro rf ON rf.proposta_id=o.proposta_id AND rf.titulo_id=o.titulo_id";
 const [p]=await run("SELECT p.*,o.numero AS oficial,o.cliente_id AS clienteId,o.titulo_id AS tituloId,o.token"+recebimento+" FROM propostas_comerciais p LEFT JOIN rp_proposta_oficial o ON o.proposta_id=p.id"+join+" WHERE p.id=?"+sql+(lock?" FOR UPDATE":""),[id,...args]);
 if(!p)falha(404,"Proposta não encontrada.");return p;
}
const retorno=p=>({id:p.id,numero:p.oficial||p.numero,oficial:!!p.oficial,clienteId:p.clienteId,tituloId:p.tituloId,recebidoFinanceiro:!!p.recebidoFinanceiroEm,recebidoFinanceiroEm:p.recebidoFinanceiroEm||null,link:p.token?linkPagamento(p.token):null});
router.get("/",wrap(async(req,res)=>{
 await ready();const [sql,args]=scope(req);
 const rows=await q("SELECT p.id,p.numero,p.destinatario,p.titulo,p.status,p.criado_em,p.atualizado_em,p.usuario_id,o.numero oficial,o.titulo_id tituloId,o.token,rf.recebido_em AS recebidoFinanceiroEm,JSON_UNQUOTE(JSON_EXTRACT(p.cliente_json,'$.nome')) clienteNome FROM propostas_comerciais p LEFT JOIN rp_proposta_oficial o ON o.proposta_id=p.id LEFT JOIN rp_proposta_recebimento_financeiro rf ON rf.proposta_id=o.proposta_id AND rf.titulo_id=o.titulo_id WHERE 1=1"+sql+" ORDER BY p.atualizado_em DESC LIMIT 250",args);
 res.json({propostas:rows.map(({token,...p})=>({...p,recebidoFinanceiro:!!p.recebidoFinanceiroEm,link:token?linkPagamento(token):null})),permissoes:await moduleActions(req.usuario,"propostas")});
}));
router.get("/clientes",wrap(async(req,res)=>{
 const busca=str(req.query.busca,160);if(busca.length<2)return res.json({registros:[]});
 res.json(await listarClientes(q,{busca,pagina:1},false,false));
}));
router.get("/clientes/:id",wrap(async(req,res)=>res.json({cliente:await cadastro(idValido(req.params.id))})));
router.get("/:id",wrap(async(req,res)=>{
 await ready();const p=await consultar(req,idValido(req.params.id));
 const itens=lerJson(p.itens_json),cliente=lerJson(p.cliente_json)||{ativo:false};
 const meta=retorno(p);delete p.itens_json;delete p.cliente_json;delete p.token;
 res.json({proposta:{...p,...meta,itens,cliente}});
}));
router.post("/",requireAction("propostas","criar"),wrap(async(req,res)=>{
 await ready();const p=await validate(req.body||{});
 const result=await transaction(async run=>{
  const r=await run("INSERT INTO propostas_comerciais (usuario_id,numero,data_proposta,destinatario,titulo,introducao,itens_json,prazo,pagamento,garantia,status,cliente_json) VALUES (?,'',?,?,?,?,?,?,?,?,?,?)",[req.usuario.id,p.data,p.destinatario,p.titulo,p.introducao,JSON.stringify(p.itens),p.prazo,p.pagamento,p.garantia,p.status,JSON.stringify(p.cliente)]);
  const numero=numeroOficial(r.insertId);
  await run("UPDATE propostas_comerciais SET numero=? WHERE id=?",[numero,r.insertId]);
  await run("INSERT INTO rp_proposta_oficial(proposta_id,numero,cliente_id) VALUES(?,?,?)",[r.insertId,numero,p.clienteId]);
  await auditar(req.usuario.id,"proposta_criada",numero,req.ip,run);return {id:r.insertId,numero,oficial:true,cliente:p.cliente};
 });res.status(201).json({ok:true,...result});
}));
router.put("/:id",requireAction("propostas","editar"),wrap(async(req,res)=>{
 await ready();const id=idValido(req.params.id),p=await validate(req.body||{});
 const result=await transaction(async run=>{
  const old=await consultar(req,id,run,true);if(old.tituloId)falha(409,"Proposta encaminhada ao financeiro não pode ser alterada.");
  const numero=old.oficial||numeroOficial(id);
  await run("UPDATE propostas_comerciais SET numero=?,data_proposta=?,destinatario=?,titulo=?,introducao=?,itens_json=?,prazo=?,pagamento=?,garantia=?,status=?,cliente_json=? WHERE id=?",[numero,p.data,p.destinatario,p.titulo,p.introducao,JSON.stringify(p.itens),p.prazo,p.pagamento,p.garantia,p.status,JSON.stringify(p.cliente),id]);
  await run("INSERT INTO rp_proposta_oficial(proposta_id,numero,cliente_id) VALUES(?,?,?) ON DUPLICATE KEY UPDATE cliente_id=VALUES(cliente_id)",[id,numero,p.clienteId]);
  await auditar(req.usuario.id,"proposta_atualizada",numero,req.ip,run);return {id,numero,oficial:true,cliente:p.cliente};
 });res.json({ok:true,...result});
}));
router.post("/:id/enviar-contas-receber",requireAction("propostas","criar"),wrap(async(req,res)=>{
 await ready();res.json(await enviarProposta(req));
}));
router.delete("/:id",requireAction("propostas","excluir"),wrap(async(req,res)=>{
 await ready();const id=idValido(req.params.id);
 await transaction(async run=>{
  const p=await consultar(req,id,run,true);if(p.tituloId)falha(409,"Proposta com cobrança vinculada não pode ser excluída.");
  // Mantém as propostas oficializadas como histórico numerado; não reutiliza números.
  if(p.oficial)falha(409,"Proposta oficial não pode ser excluída. Preserve o histórico comercial.");
  await run("DELETE FROM propostas_comerciais WHERE id=?",[id]);await auditar(req.usuario.id,"proposta_excluida",String(id),req.ip,run);
 });res.json({ok:true});
}));
router.use((e,_req,res,_next)=>res.status(e.status||500).json({erro:e.status?e.message:"Não foi possível concluir a operação de proposta."}));
export default router;
