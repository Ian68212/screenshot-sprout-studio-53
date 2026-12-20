import {requireAction,moduleActions} from "./module-actions.js";
import express from "express";
import rateLimit from "express-rate-limit";
import {ensureAnexos,obterToken,convite,tokenValido,receberAnexos,prepararAnexos,metadadosAnexos,sincronizarAnexos} from "./proposta-anexos.js";
import {renderPropostaPdf} from "./proposta-documento.js";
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
 await ensureAnexos(q);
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
 const recebimento=lock?"":",rf.recebido_em AS recebidoFinanceiroEm,v.token AS visualizacaoToken";
 const join=lock?"":" LEFT JOIN rp_proposta_recebimento_financeiro rf ON rf.proposta_id=o.proposta_id AND rf.titulo_id=o.titulo_id LEFT JOIN rp_proposta_visualizacao v ON v.proposta_id=o.proposta_id";
 const [p]=await run("SELECT p.*,o.numero AS oficial,o.cliente_id AS clienteId,o.titulo_id AS tituloId,o.token,(SELECT u.nome FROM usuarios u WHERE u.id=p.usuario_id) AS criadoPorNome,(SELECT COALESCE(u.email,u.username) FROM usuarios u WHERE u.id=p.usuario_id) AS criadoPorLogin"+recebimento+" FROM propostas_comerciais p LEFT JOIN rp_proposta_oficial o ON o.proposta_id=p.id"+join+" WHERE p.id=?"+sql+(lock?" FOR UPDATE":""),[id,...args]);
 if(!p)falha(404,"Proposta não encontrada.");return p;
}
const retorno=p=>({id:p.id,numero:p.oficial||p.numero,oficial:!!p.oficial,clienteId:p.clienteId,tituloId:p.tituloId,recebidoFinanceiro:!!p.recebidoFinanceiroEm,recebidoFinanceiroEm:p.recebidoFinanceiroEm||null,link:p.token?linkPagamento(p.token):null,linkAcesso:p.visualizacaoToken?convite(p.visualizacaoToken):null});
router.get("/",wrap(async(req,res)=>{
 await ready();const [sql,args]=scope(req);
 const rows=await q("SELECT p.id,p.numero,p.destinatario,p.titulo,p.status,p.criado_em,p.atualizado_em,p.usuario_id,(SELECT u.nome FROM usuarios u WHERE u.id=p.usuario_id) AS criadoPorNome,(SELECT COALESCE(u.email,u.username) FROM usuarios u WHERE u.id=p.usuario_id) AS criadoPorLogin,o.numero oficial,o.titulo_id tituloId,o.token,v.token AS visualizacaoToken,rf.recebido_em AS recebidoFinanceiroEm,JSON_UNQUOTE(JSON_EXTRACT(p.cliente_json,'$.nome')) clienteNome FROM propostas_comerciais p LEFT JOIN rp_proposta_oficial o ON o.proposta_id=p.id LEFT JOIN rp_proposta_recebimento_financeiro rf ON rf.proposta_id=o.proposta_id AND rf.titulo_id=o.titulo_id LEFT JOIN rp_proposta_visualizacao v ON v.proposta_id=o.proposta_id WHERE 1=1"+sql+" ORDER BY p.atualizado_em DESC LIMIT 250",args);
 // Registros oficiais de versões anteriores recebem link estável ao serem consultados.
 const propostas=await Promise.all(rows.map(async({token,visualizacaoToken,...p})=>{
  const acesso=p.oficial?(visualizacaoToken||await obterToken(q,p.id)):null;
  return {...p,recebidoFinanceiro:!!p.recebidoFinanceiroEm,link:token?linkPagamento(token):null,linkAcesso:acesso?convite(acesso):null};
 }));
 res.json({propostas,permissoes:await moduleActions(req.usuario,"propostas")});
}));
router.get("/clientes",wrap(async(req,res)=>{
 const busca=str(req.query.busca,160);if(busca.length<2)return res.json({registros:[]});
 res.json(await listarClientes(q,{busca,pagina:1},false,false));
}));
router.get("/clientes/:id",wrap(async(req,res)=>res.json({cliente:await cadastro(idValido(req.params.id))})));
router.get("/:id",wrap(async(req,res)=>{
 await ready();const p=await consultar(req,idValido(req.params.id));
 const itens=lerJson(p.itens_json),cliente=lerJson(p.cliente_json)||{ativo:false};
 if(p.oficial&&!p.visualizacaoToken)p.visualizacaoToken=await obterToken(q,p.id);
 const meta=retorno(p),anexos=await metadadosAnexos(q,p.id);delete p.itens_json;delete p.cliente_json;delete p.token;delete p.visualizacaoToken;
 res.json({proposta:{...p,...meta,itens,cliente,anexos}});
}));
router.post("/",requireAction("propostas","criar"),receberAnexos,wrap(async(req,res)=>{
 await ready();const p=await validate(req.body||{}),novos=await prepararAnexos(req.files||[]);
 const result=await transaction(async run=>{
  const r=await run("INSERT INTO propostas_comerciais (usuario_id,numero,data_proposta,destinatario,titulo,introducao,itens_json,prazo,pagamento,garantia,status,cliente_json) VALUES (?,'',?,?,?,?,?,?,?,?,?,?)",[req.usuario.id,p.data,p.destinatario,p.titulo,p.introducao,JSON.stringify(p.itens),p.prazo,p.pagamento,p.garantia,p.status,JSON.stringify(p.cliente)]);
  const numero=numeroOficial(r.insertId);
  await run("UPDATE propostas_comerciais SET numero=? WHERE id=?",[numero,r.insertId]);
  await run("INSERT INTO rp_proposta_oficial(proposta_id,numero,cliente_id) VALUES(?,?,?)",[r.insertId,numero,p.clienteId]);
  const token=await obterToken(run,r.insertId),anexos=await sincronizarAnexos(run,r.insertId,req.body.manterAnexos,novos);
  await auditar(req.usuario.id,"proposta_criada",numero,req.ip,run);return {id:r.insertId,numero,oficial:true,cliente:p.cliente,linkAcesso:convite(token),anexos};
 });res.status(201).json({ok:true,...result});
}));
router.put("/:id",requireAction("propostas","editar"),receberAnexos,wrap(async(req,res)=>{
 await ready();const id=idValido(req.params.id),p=await validate(req.body||{}),novos=await prepararAnexos(req.files||[]);
 const result=await transaction(async run=>{
  const old=await consultar(req,id,run,true);if(old.tituloId)falha(409,"Proposta encaminhada ao financeiro não pode ser alterada.");
  const numero=old.oficial||numeroOficial(id);
  await run("UPDATE propostas_comerciais SET numero=?,data_proposta=?,destinatario=?,titulo=?,introducao=?,itens_json=?,prazo=?,pagamento=?,garantia=?,status=?,cliente_json=? WHERE id=?",[numero,p.data,p.destinatario,p.titulo,p.introducao,JSON.stringify(p.itens),p.prazo,p.pagamento,p.garantia,p.status,JSON.stringify(p.cliente),id]);
  await run("INSERT INTO rp_proposta_oficial(proposta_id,numero,cliente_id) VALUES(?,?,?) ON DUPLICATE KEY UPDATE cliente_id=VALUES(cliente_id)",[id,numero,p.clienteId]);
  const token=await obterToken(run,id,{rotacionar:!!old.oficial&&String(old.clienteId)!==String(p.clienteId)}),anexos=await sincronizarAnexos(run,id,req.body.manterAnexos,novos);
  await auditar(req.usuario.id,"proposta_atualizada",numero,req.ip,run);return {id,numero,oficial:true,cliente:p.cliente,linkAcesso:convite(token),anexos};
 });res.json({ok:true,...result});
}));
let pastaPublica;
async function documento(run,p){
 if(!p.oficial)falha(409,"Oficialize a proposta para gerar o PDF.");
 const anexos=await run("SELECT nome,mime,conteudo FROM rp_proposta_anexo WHERE proposta_id=? ORDER BY id",[p.id]);
 return {p,anexos};
}
async function responderPdf(res,d){
 const pdf=await renderPropostaPdf(d.p,d.anexos,pastaPublica);
 const filename="Proposta-"+String(d.p.oficial).replace(/[^a-zA-Z0-9_-]/g,"-")+".pdf";
 res.set({"Cache-Control":"private, no-store, max-age=0","Content-Disposition":'inline; filename="'+filename+'"',"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, noarchive, nofollow"}).type("application/pdf").send(pdf);
}
router.get("/:id/pdf",wrap(async(req,res)=>{
 await ready();const id=idValido(req.params.id);
 const d=await transaction(async run=>documento(run,await consultar(req,id,run)));
 await responderPdf(res,d);
}));
router.get("/:id/anexos/:anexoId",wrap(async(req,res)=>{
 await ready();const id=idValido(req.params.id),anexoId=idValido(req.params.anexoId);
 const a=await transaction(async run=>{
  await consultar(req,id,run);
  const [row]=await run("SELECT mime,conteudo FROM rp_proposta_anexo WHERE proposta_id=? AND id=?",[id,anexoId]);
  if(!row)falha(404,"Anexo não encontrado.");return row;
 });
 res.set({"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Content-Disposition":"inline"}).type(a.mime).send(a.conteudo);
}));
export function propostaVisualizacaoPublica(publicDir){
 pastaPublica=publicDir;
 const publico=express.Router();
 publico.use(rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false}));
 publico.get("/:token/proposta.pdf",wrap(async(req,res)=>{
  res.set({"Cache-Control":"private, no-store, max-age=0","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, noarchive, nofollow"});
  if(!tokenValido(req.params.token))falha(404,"Proposta não encontrada.");
  await ready();
  const d=await transaction(async run=>{
   const [p]=await run("SELECT p.*,o.numero AS oficial FROM rp_proposta_visualizacao v JOIN rp_proposta_oficial o ON o.proposta_id=v.proposta_id JOIN propostas_comerciais p ON p.id=o.proposta_id WHERE v.token=?",[req.params.token]);
   if(!p)falha(404,"Proposta não encontrada.");
   return documento(run,p);
  });
  await responderPdf(res,d);
 }));
 publico.use((e,_req,res,_next)=>res.status(e.status||500).type("text/plain").send(e.status?e.message:"Não foi possível visualizar a proposta."));
 return publico;
}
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
