import {moduleLevel} from "./module-access.js";
import {aprovar,anexar,baixar,receberPdf,garantirComprovantes} from "./alimentacao-financeiro.js";
import express from "express";
import crypto from "node:crypto";
import {promisify} from "node:util";
import {catalogoRestaurante,salvarSemana,disponibilidadeHoje,editarCatalogo,fotoCatalogo,receberFotoCatalogo} from "./alimentacao-cardapio.js";
const scrypt=promisify(crypto.scrypt);
import rateLimit from "express-rate-limit";
import {q,transaction,auditar} from "./db.js";
import {prepararErp} from "./alimentacao-erp.js";
import {centavos} from "./erp-baixas.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import {avancarPedido,criarFechamento,fecharPedidosDia,fechamentoLiberado,avisoFechamentoHorario,FECHAMENTO_RESTAURANTE_HORA} from "./alimentacao-service.js";
import {obterConfigFechamento} from "./alimentacao-operacao.js";
const router=express.Router();
const hash=t=>crypto.createHash("sha256").update(t).digest("hex");
function chaveRecuperacao(){
 const raw=(process.env.ALIMENTACAO_CREDENTIALS_KEY||process.env.EMAIL_CREDENTIALS_KEY||"").trim();
 const key=/^[0-9a-f]{64}$/i.test(raw)?Buffer.from(raw,"hex"):/^[A-Za-z0-9+/]{43}=$/.test(raw)?Buffer.from(raw,"base64"):/^[A-Za-z0-9_-]{43}$/.test(raw)?Buffer.from(raw,"base64url"):null;
 if(!key||key.length!==32)throw Object.assign(Error("Armazenamento seguro de credenciais não configurado no servidor. O acesso anterior continua válido."),{status:503,code:"ALIMENTACAO_KEY_INVALID"});
 return Buffer.from(crypto.hkdfSync("sha256",key,Buffer.from("rodrinox-alimentacao"),Buffer.from("recuperacao-link-v1"),32));
}
function proteger(token,id){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",chaveRecuperacao(),iv);
 cipher.setAAD(Buffer.from(String(id)));const cifrado=Buffer.concat([cipher.update(token,"utf8"),cipher.final()]);
 return [cifrado,iv,cipher.getAuthTag()];
}
function recuperar(row){
 const d=crypto.createDecipheriv("aes-256-gcm",chaveRecuperacao(),row.iv);d.setAAD(Buffer.from(String(row.restaurante_id)));d.setAuthTag(row.tag);
 const token=Buffer.concat([d.update(row.cifrado),d.final()]).toString("utf8");
 if(!/^[a-f0-9]{64}$/.test(token)||hash(token)!==row.token_hash)throw Object.assign(Error("Credencial recuperada não corresponde ao acesso atual."),{status:409});
 return token;
}
async function salvarRecuperacao(run,id,token){
 const [cifrado,iv,tag]=proteger(token,id);
 await run("INSERT INTO alimentacao_credenciais_recuperacao(restaurante_id,cifrado,iv,tag) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE cifrado=VALUES(cifrado),iv=VALUES(iv),tag=VALUES(tag)",[id,cifrado,iv,tag]);
}
const admin=async(req)=>Boolean(req.usuario&&!req.usuario.senha_provisoria&&await moduleLevel(req.usuario,"gestao-alimentacao")==="admin");

let ready;
function init(){return ready??=(async()=>{
 await ensureAlimentacaoSchema();
 await q("CREATE TABLE IF NOT EXISTS alimentacao_credenciais (restaurante_id BIGINT PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE, expira_em DATETIME NOT NULL, FOREIGN KEY(restaurante_id) REFERENCES alimentacao_restaurantes(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{ready=null;throw e;});}
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(e=>{if((e.status>=400&&e.status<500)||e.code==="ALIMENTACAO_KEY_INVALID")return res.status(e.status).json({erro:e.message});next(e)});
router.use(rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false}));
router.use(wrap(async(req,res,next)=>{res.set("Cache-Control","private, no-store");await init();next();}));
router.post("/credencial/:id",wrap(async(req,res)=>{
 if(!req.usuario||req.usuario.senha_provisoria||await moduleLevel(req.usuario,"gestao-alimentacao")!=="admin")return res.sendStatus(403);
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 const token=crypto.randomBytes(32).toString("hex");
 const ok=await transaction(async run=>{
  const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[req.params.id]);if(!f)return false;
  await run("INSERT INTO alimentacao_credenciais(restaurante_id,token_hash,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 30 DAY)) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expira_em=VALUES(expira_em)",[f.id,hash(token)]);
  await salvarRecuperacao(run,f.id,token);
  await auditar(req.usuario.id,"alimentacao_credencial",String(f.id),req.ip,run);return true;
 });
 if(!ok)return res.sendStatus(404);
 res.json({token,validadeDias:30});
}));
router.get("/credencial/:id",wrap(async(req,res)=>{
 if(!await admin(req))return res.sendStatus(403);
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 const [row]=await q("SELECT c.restaurante_id,c.token_hash,c.expira_em,s.cifrado,s.iv,s.tag FROM alimentacao_credenciais c JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id LEFT JOIN alimentacao_credenciais_recuperacao s ON s.restaurante_id=c.restaurante_id WHERE c.restaurante_id=? AND c.expira_em>NOW() AND r.ativo=1",[req.params.id]);
 if(!row)return res.status(404).json({erro:"Nenhum link ativo para este restaurante."});
 if(!row.cifrado)return res.status(409).json({codigo:"LINK_ANTIGO",erro:"Este link foi gerado antes da recuperação segura. Cole o link original para registrá-lo sem invalidar o acesso."});
 let token;try{token=recuperar(row);}catch(e){if(e.code==="ALIMENTACAO_KEY_INVALID")throw e;return res.status(409).json({codigo:"LINK_ANTIGO",erro:"Não foi possível recuperar o link salvo. Cole o link original para registrá-lo novamente."});}
 await auditar(req.usuario.id,"alimentacao_consultar_link",req.params.id,req.ip);
 res.json({token,expiraEm:row.expira_em});
}));
router.post("/credencial/:id/recuperar",wrap(async(req,res)=>{
 if(!await admin(req))return res.sendStatus(403);
 const id=req.params.id,token=req.body?.token;
 if(!/^[1-9][0-9]{0,18}$/.test(id)||typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token))return res.sendStatus(400);
 const ok=await transaction(async run=>{
  const [r]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);if(!r)return false;
  const [c]=await run("SELECT token_hash FROM alimentacao_credenciais WHERE restaurante_id=? AND expira_em>NOW() FOR UPDATE",[id]);
  if(!c||hash(token)!==c.token_hash)return false;
  await salvarRecuperacao(run,id,token);await auditar(req.usuario.id,"alimentacao_recuperar_link",id,req.ip,run);return true;
 });
 if(!ok)return res.status(409).json({erro:"O link informado não corresponde ao acesso ativo deste restaurante."});
 res.json({ok:true});
}));
router.post("/revogar/:id",wrap(async(req,res)=>{
 if(!req.usuario||req.usuario.senha_provisoria||await moduleLevel(req.usuario,"gestao-alimentacao")!=="admin")return res.sendStatus(403);
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 await transaction(async run=>{await run("DELETE FROM alimentacao_credenciais WHERE restaurante_id=?",[req.params.id]);await auditar(req.usuario.id,"alimentacao_revogar_acesso",req.params.id,req.ip,run);});res.json({ok:true});
}));
// Conta externa independente do cadastro de colaboradores. Apenas hashes de senha e de sessão são persistidos.
const loginValido=v=>typeof v==="string"&&/^[a-z0-9][a-z0-9._@-]{2,99}$/.test(v);
const contaId=v=>/^[1-9][0-9]{0,17}$/.test(String(v));
router.get("/conta/:id",wrap(async(req,res)=>{
 if(!await admin(req))return res.sendStatus(403);
 if(!contaId(req.params.id))return res.sendStatus(400);
 const [c]=await q("SELECT login,ativo,pode_cardapio FROM alimentacao_contas_restaurante WHERE restaurante_id=?",[req.params.id]);res.json({conta:c||null});
}));
router.post("/conta/:id",wrap(async(req,res)=>{
 if(!await admin(req))return res.sendStatus(403);
 const id=req.params.id,b=req.body||{},login=typeof b.login==="string"?b.login.trim().toLowerCase():"";
 if(!contaId(id)||!loginValido(login)||typeof b.ativo!=="boolean"||typeof b.podeCardapio!=="boolean"||typeof b.senha!=="string"||(b.senha!==""&&!/^[0-9]{6}$/.test(b.senha)))return res.status(400).json({erro:"Informe um usuário válido e uma senha de exatamente seis dígitos numéricos."});
 const salt=crypto.randomBytes(16).toString("hex"),senhaHash=b.senha?Buffer.from(await scrypt(b.senha,salt,64)).toString("hex"):null;
 try{
 await transaction(async run=>{
 const [r]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);if(!r)throw Object.assign(Error("Restaurante indisponível."),{status:404});
 const [old]=await run("SELECT login,salt,senha_hash FROM alimentacao_contas_restaurante WHERE restaurante_id=? FOR UPDATE",[id]);
 if(!old&&!senhaHash)throw Object.assign(Error("Defina uma senha para criar a conta."),{status:400});
 if(old)await run("UPDATE alimentacao_contas_restaurante SET login=?,salt=?,senha_hash=?,ativo=?,pode_cardapio=? WHERE restaurante_id=?",[login,senhaHash?salt:old.salt,senhaHash||old.senha_hash,b.ativo,b.podeCardapio,id]);
 else await run("INSERT INTO alimentacao_contas_restaurante(restaurante_id,login,salt,senha_hash,ativo,pode_cardapio) VALUES(?,?,?,?,?,?)",[id,login,salt,senhaHash,b.ativo,b.podeCardapio]);
 await run("DELETE FROM alimentacao_sessoes_restaurante WHERE restaurante_id=?",[id]);
 await auditar(req.usuario.id,"alimentacao_conta_restaurante",id+":"+login,req.ip,run);
 });}catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Este usuário já está em uso."});throw e;}
 res.json({ok:true});
}));

router.post("/conta/:id/testar",rateLimit({windowMs:15*60000,limit:10,standardHeaders:true,legacyHeaders:false}),wrap(async(req,res)=>{
 if(!await admin(req))return res.sendStatus(403);
 const id=req.params.id,login=typeof req.body?.login==="string"?req.body.login.trim().toLowerCase():"",senha=req.body?.senha;
 if(!contaId(id)||!loginValido(login)||typeof senha!=="string"||!/^[0-9]{6}$/.test(senha))return res.status(400).json({erro:"Informe usuário e senha de seis números para testar a credencial cadastrada."});
 const [c]=await q("SELECT c.login,c.salt,c.senha_hash,c.ativo,r.ativo restaurante_ativo FROM alimentacao_contas_restaurante c JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id WHERE c.restaurante_id=?",[id]);
 const computed=Buffer.from(await scrypt(senha,c?.salt||"00000000000000000000000000000000",64));
 const stored=Buffer.from(c?.senha_hash||"0".repeat(128),"hex");
 const valido=Boolean(c&&c.login===login&&Number(c.ativo)===1&&Number(c.restaurante_ativo)===1&&stored.length===computed.length&&crypto.timingSafeEqual(stored,computed));
 const motivo=!c?"Não existe conta salva para este restaurante.":c.login!==login?"O usuário é diferente do usuário salvo.":!Number(c.ativo)||!Number(c.restaurante_ativo)?"Conta ou restaurante desativado.":!valido?"A senha não corresponde à cadastrada.":"Usuário, senha e conta ativa conferidos.";
 await auditar(req.usuario.id,"alimentacao_verificar_conta_restaurante",id+":"+(valido?"valido":"invalido"),req.ip);
 res.json({valido,motivo,usuario:c?.login||null});
}));
router.post("/login",rateLimit({windowMs:15*60000,limit:10,standardHeaders:true,legacyHeaders:false}),rateLimit({windowMs:15*60000,limit:5,skipSuccessfulRequests:true,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>"restaurante:"+(typeof req.body?.login==="string"?req.body.login.trim().toLowerCase().slice(0,100):"invalido"),message:{erro:"Muitas tentativas de login. Tente novamente em 15 minutos."}}),wrap(async(req,res)=>{
 const b=req.body||{},login=typeof b.login==="string"?b.login.trim().toLowerCase():"";
 if(!loginValido(login)||typeof b.senha!=="string"||b.senha.length<1||b.senha.length>128)return res.status(401).json({erro:"Usuário ou senha inválidos."});
 const [c]=await q("SELECT c.* FROM alimentacao_contas_restaurante c JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id WHERE c.login=? AND c.ativo=1 AND r.ativo=1",[login]);
 const computed=Buffer.from(await scrypt(b.senha,c?.salt||"00000000000000000000000000000000",64));
 if(!c||!crypto.timingSafeEqual(computed,Buffer.from(c.senha_hash,"hex")))return res.status(401).json({erro:"Usuário ou senha inválidos."});
 const token=crypto.randomBytes(32).toString("hex");
 const ok=await transaction(async run=>{
 const [current]=await run("SELECT senha_hash,ativo FROM alimentacao_contas_restaurante WHERE restaurante_id=? FOR UPDATE",[c.restaurante_id]);
 if(!current?.ativo||current.senha_hash!==c.senha_hash)return false;
 await run("DELETE FROM alimentacao_sessoes_restaurante WHERE restaurante_id=? AND expira_em<=NOW()",[c.restaurante_id]);
 await run("INSERT INTO alimentacao_sessoes_restaurante(token_hash,restaurante_id,expira_em) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 12 HOUR))",[hash(token),c.restaurante_id]);return true;
 });
 if(!ok)return res.sendStatus(401);res.json({token});
}));
router.use(wrap(async(req,res,next)=>{
 const token=req.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token)return res.sendStatus(401);
 let [f]=await q("SELECT r.id,r.nome,COALESCE(v.pedidos,1) pode_pedidos,COALESCE(v.financeiro,1) pode_financeiro,c.pode_cardapio,1 sessao_conta FROM alimentacao_sessoes_restaurante s JOIN alimentacao_contas_restaurante c ON c.restaurante_id=s.restaurante_id JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id LEFT JOIN alimentacao_visibilidade_fornecedor v ON v.restaurante_id=r.id WHERE s.token_hash=? AND s.expira_em>NOW() AND c.ativo=1 AND r.ativo=1",[hash(token)]);
 if(!f)[f]=await q("SELECT r.id,r.nome,COALESCE(v.pedidos,1) pode_pedidos,COALESCE(v.financeiro,1) pode_financeiro,0 pode_cardapio,0 sessao_conta FROM alimentacao_credenciais c JOIN alimentacao_restaurantes r ON r.id=c.restaurante_id LEFT JOIN alimentacao_visibilidade_fornecedor v ON v.restaurante_id=r.id WHERE c.token_hash=? AND c.expira_em>NOW() AND r.ativo=1",[hash(token)]);
 if(!f)return res.sendStatus(401);req.restaurante=f;next();
}));
router.post("/logout",wrap(async(req,res)=>{if(req.restaurante.sessao_conta){const token=req.get("Authorization").slice(7);await q("DELETE FROM alimentacao_sessoes_restaurante WHERE token_hash=?",[hash(token)]);}res.json({ok:true});}));
router.use("/catalogo",(req,res,next)=>Number(req.restaurante.pode_cardapio)===1?next():res.sendStatus(403));
router.get("/catalogo",wrap(async(req,res)=>res.json(await catalogoRestaurante(req.restaurante.id))));
router.post("/catalogo/semana",wrap(async(req,res)=>res.json(await salvarSemana({restauranteId:req.restaurante.id,semana:req.body?.semana,opcoes:req.body?.opcoes,ip:req.ip}))));
router.post("/catalogo/disponibilidade",wrap(async(req,res)=>res.json(await disponibilidadeHoje({restauranteId:req.restaurante.id,refeicaoId:req.body?.refeicaoId,disponivel:req.body?.disponivel,ip:req.ip}))));
router.post("/catalogo/refeicoes",receberFotoCatalogo,wrap(async(req,res)=>res.json(await editarCatalogo({restauranteId:req.restaurante.id,body:req.body,file:req.file,ip:req.ip}))));
router.post("/catalogo/refeicoes/:id/editar",receberFotoCatalogo,wrap(async(req,res)=>res.json(await editarCatalogo({restauranteId:req.restaurante.id,refeicaoId:req.params.id,body:req.body,file:req.file,ip:req.ip}))));
router.post("/catalogo/refeicoes/:id/excluir",wrap(async(req,res)=>res.json(await editarCatalogo({restauranteId:req.restaurante.id,refeicaoId:req.params.id,excluir:true,ip:req.ip}))));
router.get("/catalogo/refeicoes/:id/foto",wrap(async(req,res)=>fotoCatalogo(req.restaurante.id,req.params.id,res)));
export async function painelFornecedor(restaurante){
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const pedidos=restaurante.pode_pedidos?await q("SELECT p.id,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador,r.nome refeicao,p.status,p.preco,p.criado_em,r.id refeicao_id,EXISTS(SELECT 1 FROM alimentacao_eventos ev WHERE ev.pedido_id=p.id AND ev.autor IN ('sistema:automatico_0800','sistema:automatico_0900')) automatico,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos f WHERE f.refeicao_id=r.id) tem_foto,DATE_FORMAT(p.dia,'%Y-%m-%d') dia FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id WHERE r.restaurante_id=? AND p.dia=? AND p.status<>'cancelado' ORDER BY p.id",[restaurante.id,dia]):[];
 if(!restaurante.pode_financeiro)for(const pedido of pedidos)delete pedido.preco;
 if(restaurante.pode_financeiro)await garantirComprovantes();
 const fechamentos=restaurante.pode_financeiro?await q("SELECT f.id,f.inicio,f.fim,f.total,f.status,e.status_anterior,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='nf') tem_nf,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='boleto') tem_boleto,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='pagamento') tem_comprovante,(SELECT COUNT(*) FROM alimentacao_pedidos p WHERE p.fechamento_id=f.id) quantidade FROM alimentacao_fechamentos f LEFT JOIN alimentacao_fechamentos_estornos e ON e.fechamento_id=f.id WHERE f.restaurante_id=? AND NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id) ORDER BY f.id DESC LIMIT 100",[restaurante.id]):[];
 const [p]=await q("SELECT fechar FROM alimentacao_permissoes_fornecedor WHERE restaurante_id=?",[restaurante.id]);
 const configFechamento=await obterConfigFechamento(restaurante.id);
 const eventos=restaurante.pode_pedidos?await q("SELECT e.id,e.pedido_id,e.status,e.criado_em FROM alimentacao_eventos e JOIN alimentacao_pedidos p ON p.id=e.pedido_id JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE r.restaurante_id=? AND p.dia=? AND p.status<>'cancelado' ORDER BY e.id DESC",[restaurante.id,dia]):[];
 return {restaurante:restaurante.nome,dia,pedidos,fechamentos,eventos,podeFechar:Boolean(p?.fechar&&restaurante.pode_financeiro),podePedidos:Boolean(restaurante.pode_pedidos),podeFinanceiro:Boolean(restaurante.pode_financeiro),podeCardapio:Number(restaurante.pode_cardapio)===1,sessaoConta:Number(restaurante.sessao_conta)===1,fechamentoLiberado:fechamentoLiberado(new Date(),configFechamento.hora,configFechamento.ativo),fechamentoHorario:configFechamento.hora,fechamentoHorarioAtivo:configFechamento.ativo,avisoFechamento:configFechamento.ativo?avisoFechamentoHorario(configFechamento.hora):"Fechamento liberado a qualquer horário."};
}
router.get("/",wrap(async(req,res)=>res.json(await painelFornecedor(req.restaurante))));

router.use("/pedidos",(req,res,next)=>req.restaurante.pode_pedidos?next():res.sendStatus(403));
router.use("/fechamentos",(req,res,next)=>req.restaurante.pode_financeiro?next():res.sendStatus(403));
router.post("/pedidos/fechar-dia",wrap(async(req,res)=>res.json(await fecharPedidosDia({restauranteId:req.restaurante.id,ids:req.body?.ids,ip:req.ip}))));
// O período refere-se à data do pedido, não à data do pagamento.
router.get("/resumo",wrap(async(req,res)=>{
 const f=req.restaurante,hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const inicio=req.query.inicio||hoje.slice(0,7)+"-01",fim=req.query.fim||hoje,pagina=Number(req.query.pagina||1);
 const valid=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!valid(inicio)||!valid(fim)||inicio>fim||fim>hoje||!Number.isSafeInteger(pagina)||pagina<1||pagina>10000)return res.status(400).json({erro:"Período inválido."});
 const result={inicio,fim,pagina};
 const cents=v=>Math.round(Number(v)*100);
 if(f.pode_pedidos){
  const [r]=await q("SELECT COUNT(*) quantidade FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id WHERE m.restaurante_id=? AND p.dia BETWEEN ? AND ? AND p.status<>'cancelado'",[f.id,inicio,fim]);result.quantidade=Number(r.quantidade);
 }
 if(f.pode_financeiro){
  const fs=await q("SELECT f.id,f.total,f.status,(SELECT COUNT(*) FROM alimentacao_pedidos p WHERE p.fechamento_id=f.id) quantidade FROM alimentacao_fechamentos f WHERE f.restaurante_id=? AND f.status<>'estornado' AND NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id)",[f.id]);
  const base=fs.some(x=>x.status!=="revisao")?await prepararErp():null;
  const titulos=base?await q("SELECT v.fechamento_id,r.dados FROM alimentacao_erp_vinculos v JOIN rp_erp_registro r ON r.id=v.registro_id JOIN alimentacao_fechamentos f ON f.id=v.fechamento_id WHERE f.restaurante_id=? AND r.modulo IN ('contas_pagar','contas_pagar_pendente')",[f.id]):[];
  const byId=new Map(titulos.map(t=>[String(t.fechamento_id),t])),saldos=new Map(),pagamentos={};
  const fechamentoTotais={pagos:0,abertos:0};
  for(const c of fs){
   const total=cents(c.total);let valor=0,data=null,vencimento=null;
   if(c.status!=="revisao"){
    const row=byId.get(String(c.id));if(!row)throw Object.assign(Error("Título financeiro indisponível para conferência."),{status:409});
    const d=JSON.parse(row.dados),get=k=>d[base.cols.indexOf(k)];valor=centavos(get("Valor pago")||"0");data=get("Data liquidação")||null;vencimento=get("Data vencimento")||null;
    if(valor===null||valor>total||centavos(get("Valor documento"))!==total||(c.status==="pago"&&valor!==total))throw Object.assign(Error("Valores financeiros divergentes."),{status:409});
   }
   const quitado=valor===total&&total>0;
   saldos.set(String(c.id),{total,valor,quitado});
   pagamentos[c.id]={valor:valor/100,aberto:(total-valor)/100,data,vencimento,quantidade:Number(c.quantidade),quitado};
   fechamentoTotais[c.status==="pago"?"pagos":"abertos"]++;
  }
  const rows=await q("SELECT p.fechamento_id,COUNT(*) quantidade,COALESCE(SUM(p.preco),0) total,COALESCE(SUM(CASE WHEN p.dia BETWEEN ? AND ? THEN p.preco ELSE 0 END),0) periodo_valor,SUM(p.dia BETWEEN ? AND ?) periodo_qtd,COALESCE(SUM(CASE WHEN p.dia=? THEN p.preco ELSE 0 END),0) hoje_valor,SUM(p.dia=?) hoje_qtd FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id WHERE m.restaurante_id=? AND p.status='entregue' GROUP BY p.fechamento_id",[inicio,fim,inicio,fim,hoje,hoje,f.id]);
  const blank=()=>({pagos:0,abertos:0,valorPago:0,valorAberto:0,rateio:false});
  const geral=blank(),periodo=blank(),dia=blank();
  function add(dest,amount,n,saldo){
   if(!n)return;
   const pago=saldo?.total?Math.round(amount*saldo.valor/saldo.total):0;
   dest.valorPago+=pago;dest.valorAberto+=amount-pago;
   if(saldo?.quitado)dest.pagos+=n;else dest.abertos+=n;
   if(saldo&&saldo.valor>0&&!saldo.quitado&&amount!==saldo.total)dest.rateio=true;
  }
  for(const row of rows){
   const saldo=row.fechamento_id==null?null:saldos.get(String(row.fechamento_id));
   if(row.fechamento_id!=null&&!saldo)throw Object.assign(Error("Vínculo financeiro inconsistente."),{status:409});
   if(saldo&&cents(row.total)!==saldo.total)throw Object.assign(Error("Pedidos e fechamento possuem valores divergentes."),{status:409});
   add(geral,cents(row.total),Number(row.quantidade),saldo);
   add(periodo,cents(row.periodo_valor),Number(row.periodo_qtd),saldo);
   add(dia,cents(row.hoje_valor),Number(row.hoje_qtd),saldo);
  }
  for(const d of [geral,periodo,dia]){d.valorPago/=100;d.valorAberto/=100;}
  result.financeiro={aberto:geral.valorAberto,pago:geral.valorPago,pagamentos,periodo,hoje:dia,fechamentoTotais};
  if(f.pode_pedidos){
   const list=await q("SELECT p.id,p.fechamento_id,DATE_FORMAT(p.dia,'%Y-%m-%d') dia,p.preco,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador,m.nome refeicao FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id WHERE m.restaurante_id=? AND p.status='entregue' AND p.dia BETWEEN ? AND ? ORDER BY p.dia DESC,p.id DESC LIMIT 101 OFFSET "+((pagina-1)*100),[f.id,inicio,fim]);
   result.financeiro.pedidos=list.slice(0,100).map(p=>{const saldo=saldos.get(String(p.fechamento_id));return {...p,situacao:saldo?.quitado?"pago":saldo?.valor>0?"parcial":"aberto"};});result.financeiro.mais=list.length>100;
  }
 }
 res.json(result);
}));
router.get("/pedidos/foto/:id",wrap(async(req,res)=>{
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id))return res.sendStatus(400);
 const dia=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 const [f]=await q("SELECT f.imagem FROM alimentacao_refeicao_fotos f JOIN alimentacao_refeicoes r ON r.id=f.refeicao_id WHERE r.id=? AND r.restaurante_id=? AND EXISTS(SELECT 1 FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id WHERE c.refeicao_id=r.id AND p.dia=? AND p.status<>'cancelado')",[req.params.id,req.restaurante.id,dia]);
 if(!f)return res.sendStatus(404);res.set("X-Content-Type-Options","nosniff").type("image/jpeg").send(f.imagem);
}));
router.post("/fechamentos/previa",wrap(async(req,res)=>{
 const {inicio,fim}=req.body||{},valid=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
 if(!valid(inicio)||!valid(fim)||inicio>fim||fim>hoje)return res.status(400).json({erro:"Período inválido."});
 const [p]=await q("SELECT fechar FROM alimentacao_permissoes_fornecedor WHERE restaurante_id=?",[req.restaurante.id]);if(!p?.fechar)return res.sendStatus(403);
 const [r]=await q("SELECT COUNT(*) quantidade,COALESCE(SUM(p.preco),0) total FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE r.restaurante_id=? AND p.dia BETWEEN ? AND ? AND p.status='entregue' AND p.fechamento_id IS NULL",[req.restaurante.id,inicio,fim]);
 res.json(r);
}));
router.post("/pedidos/:id/status",wrap(async(req,res)=>{
 if(!/^[1-9][0-9]{0,18}$/.test(req.params.id)||!["visualizado","producao","pronto","transporte"].includes(req.body?.status))return res.sendStatus(400);
 res.json(await avancarPedido({id:req.params.id,status:req.body.status,ator:"restaurante:"+req.restaurante.id,restauranteId:req.restaurante.id}));
}));
router.post("/fechamentos/:id/boleto",receberPdf,wrap(async(req,res)=>res.json(await anexar({id:req.params.id,tipo:"boleto",file:req.file,restaurante:req.restaurante.id,ip:req.ip}))));
router.post("/fechamentos/:id/nf",receberPdf,wrap(async(req,res)=>res.json(await anexar({id:req.params.id,tipo:"nf",file:req.file,restaurante:req.restaurante.id,ip:req.ip}))));
// A relação usa o vínculo financeiro exato, e não todos os pedidos da mesma data.
router.get("/fechamentos/:id/detalhes",wrap(async(req,res)=>{
 if(!req.restaurante.pode_pedidos)return res.sendStatus(403);
 const id=req.params.id,pagina=Number(req.query.pagina||1);
 if(!/^[1-9][0-9]{0,18}$/.test(id)||!Number.isSafeInteger(pagina)||pagina<1||pagina>10000)return res.sendStatus(400);
 await garantirComprovantes();
 const data=await transaction(async run=>{
  const [f]=await run("SELECT f.id,DATE_FORMAT(f.inicio,'%Y-%m-%d') inicio,DATE_FORMAT(f.fim,'%Y-%m-%d') fim,f.total,f.status,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='nf') tem_nf,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='boleto') tem_boleto,EXISTS(SELECT 1 FROM alimentacao_comprovantes a WHERE a.fechamento_id=f.id AND a.tipo='pagamento') tem_comprovante FROM alimentacao_fechamentos f WHERE f.id=? AND f.restaurante_id=? AND NOT EXISTS(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id)",[id,req.restaurante.id]);
  if(!f)return null;
  if(f.status==="estornado")return {fechamento:f,quantidade:0,pedidos:[],mais:false,pagina};
  const [totais]=await run("SELECT COUNT(*) quantidade,COALESCE(SUM(p.preco),0) valor FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id WHERE p.fechamento_id=? AND m.restaurante_id=? AND p.status='entregue'",[id,req.restaurante.id]);
  const pedidos=await run("SELECT p.id,DATE_FORMAT(p.dia,'%Y-%m-%d') dia,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador,m.nome refeicao,p.preco FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id LEFT JOIN usuarios u ON u.id=p.usuario_id WHERE p.fechamento_id=? AND m.restaurante_id=? AND p.status='entregue' ORDER BY p.dia,p.id LIMIT 101 OFFSET "+((pagina-1)*100),[id,req.restaurante.id]);
  return {fechamento:f,quantidade:Number(totais.quantidade),valorPedidos:totais.valor,pedidos:pedidos.slice(0,100),mais:pedidos.length>100,pagina};
 });
 if(!data)return res.sendStatus(404);
 res.json(data);
}));
router.get("/fechamentos/:id/:tipo",wrap(async(req,res)=>baixar({id:req.params.id,tipo:req.params.tipo,restaurante:req.restaurante.id},res)));
router.post("/fechamentos",wrap(async(req,res)=>{
 const {inicio,fim}=req.body||{};
 const valid=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!valid(inicio)||!valid(fim))return res.status(400).json({erro:"Período inválido."});
 res.status(201).json(await criarFechamento({restauranteId:req.restaurante.id,inicio,fim,fornecedor:true,ip:req.ip}));
}));
export default router;
