import { Router } from "express";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { q, transaction } from "./db.js";
import { podeAcessarMenu } from "./menu-permissoes.js";
import { moduleActions } from "./module-actions.js";
import { baseLocal } from "./erp-local.js";
import { payableColumns } from "./oficina/contas-pagar.js";
import { centavos } from "./erp-baixas.js";
import { listarFornecedores, fornecedorPorId } from "./fornecedores.js";
const router=Router();
const formasPagamento=new Set(["Boleto","Pix","Cartão","Transferência","Dinheiro"]);
const defaults=["Manutenção e reformas","Tecnologia e informática","Segurança patrimonial","Marketing e publicidade","Eventos corporativos","Contratação de serviços","Máquinas e equipamentos","Projetos corporativos","Despesas administrativas"];
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const check=(yes,message,status=422)=>{if(!yes)err(status,message)};
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
const txt=(v,max=500,required=true)=>{const s=String(v??"").trim();check(s.length<=max&&(!required||s.length),"Confira os campos obrigatórios e seus limites.");return s};
const id=v=>{const n=Number(v);check(Number.isSafeInteger(n)&&n>0,"Identificador inválido.");return n};
const cents=v=>{const n=Number(v);check(Number.isSafeInteger(n)&&n>0&&n<=99999999999,"Informe um valor positivo válido.");return n};
const date=v=>{const s=String(v||"");check(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,"Data inválida.");return s};
const uuid=v=>{check(typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),"Operação inválida.");return v};
const asJSON=v=>typeof v==="string"?JSON.parse(v):v;
let ready;
function prepare(){return ready??=(async()=>{
 for(const sql of [
  "CREATE TABLE IF NOT EXISTS rp_corp_config (categoria VARCHAR(120) PRIMARY KEY,aprovador BIGINT NOT NULL,financeiro BIGINT NOT NULL,atualizado_por BIGINT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  "CREATE TABLE IF NOT EXISTS rp_corp_solicitacao (id BIGINT AUTO_INCREMENT PRIMARY KEY,chave CHAR(36) UNIQUE,solicitante BIGINT NOT NULL,aprovador BIGINT NOT NULL,financeiro BIGINT NOT NULL,titulo VARCHAR(180) NOT NULL,categoria VARCHAR(120) NOT NULL,prioridade VARCHAR(15) NOT NULL,justificativa TEXT NOT NULL,itens JSON NOT NULL,estimado BIGINT NOT NULL,aprovado BIGINT NOT NULL DEFAULT 0,liberado BIGINT NOT NULL DEFAULT 0,utilizado BIGINT NOT NULL DEFAULT 0,status VARCHAR(24) NOT NULL,versao INT NOT NULL DEFAULT 1,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,atualizado TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,INDEX(aprovador,status),INDEX(financeiro,status),INDEX(solicitante)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  "CREATE TABLE IF NOT EXISTS rp_corp_evento (id BIGINT AUTO_INCREMENT PRIMARY KEY,solicitacao BIGINT NOT NULL,chave CHAR(36) UNIQUE,autor BIGINT NOT NULL,acao VARCHAR(40) NOT NULL,nota TEXT NOT NULL,valor BIGINT NULL,criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(solicitacao)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  "CREATE TABLE IF NOT EXISTS rp_corp_anexo (id BIGINT AUTO_INCREMENT PRIMARY KEY,solicitacao BIGINT NOT NULL,evento BIGINT NOT NULL,nome VARCHAR(180) NOT NULL,mime VARCHAR(80) NOT NULL,corpo MEDIUMBLOB NOT NULL,INDEX(solicitacao)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  "CREATE TABLE IF NOT EXISTS rp_corp_despesa (id BIGINT AUTO_INCREMENT PRIMARY KEY,solicitacao BIGINT NOT NULL,evento BIGINT NOT NULL,registro_id BIGINT NOT NULL UNIQUE,fornecedor VARCHAR(240) NOT NULL,valor BIGINT NOT NULL,documento VARCHAR(120) NOT NULL,INDEX(solicitacao)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
 ])await q(sql);
})().catch(e=>{ready=null;throw e})}
const wrap=f=>(req,res,next)=>Promise.resolve(f(req,res,next)).catch(next);
router.use(wrap(async(req,res,next)=>{check(req.usuario?.ativo&&!req.usuario.senha_provisoria,"Acesso restrito.",403);res.set("Cache-Control","private, no-store");await prepare();next()}));
const isAdmin=u=>u.perfil==="admin";
const canCreate=async u=>isAdmin(u)||await podeAcessarMenu(u,"gestao-compras");
const canPay=async u=>isAdmin(u)||((await podeAcessarMenu(u,"contas-pagar"))&&(await moduleActions(u,"contas-pagar")).criar);
const canSee=(u,r)=>isAdmin(u)||[r.solicitante,r.aprovador,r.financeiro].some(v=>same(u.id,v));
const pending=(u,r)=>(same(u.id,r.aprovador)&&(!same(u.id,r.solicitante)||isAdmin(u))&&r.status==="analise")||(same(u.id,r.financeiro)&&["aprovada","liberada"].includes(r.status)&&Number(r.liberado)<Number(r.aprovado))||(same(u.id,r.solicitante)&&r.status==="revisao");
const listSql="SELECT s.*,u.nome solicitante_nome,a.nome aprovador_nome,f.nome financeiro_nome, CASE WHEN s.status=\'cancelada\' AND EXISTS (SELECT 1 FROM rp_corp_evento e WHERE e.solicitacao=s.id AND e.acao=\'excluir\') THEN 1 ELSE 0 END excluida_legado FROM rp_corp_solicitacao s LEFT JOIN usuarios u ON u.id=s.solicitante LEFT JOIN usuarios a ON a.id=s.aprovador LEFT JOIN usuarios f ON f.id=s.financeiro";
function registroVisivel(r){const {excluida_legado,...v}=r;return {...v,status:Number(excluida_legado)===1?"excluida":v.status};}
async function selectOne(run,u,i,lock=false){const [r]=await run("SELECT * FROM rp_corp_solicitacao WHERE id=?"+(lock?" FOR UPDATE":""),[i]);check(r&&canSee(u,r),"Solicitação não localizada.",404);return r}
const person=async(run,v)=>{let n=id(v);const [u]=await run("SELECT id,nome,perfil,ativo,senha_provisoria,email,setor_id,cargo_id FROM usuarios WHERE id=? AND ativo=1",[n]);check(u&&(!u.senha_provisoria||u.email),"Selecione um colaborador ativo e habilitado.");return u};
router.get("/avisos",wrap(async(req,res)=>{
 const u=req.usuario;
 const where="(aprovador=? AND status='analise' AND (solicitante<>? OR ?=1)) OR (financeiro=? AND status IN ('aprovada','liberada') AND liberado<aprovado) OR (solicitante=? AND status='revisao')";
 const params=[u.id,u.id,isAdmin(u)?1:0,u.id,u.id];
 const [r]=await q("SELECT COUNT(*) total FROM rp_corp_solicitacao WHERE "+where,params);
 const rows=await q("SELECT id,titulo,status,solicitante,aprovador,financeiro,aprovado,liberado FROM rp_corp_solicitacao WHERE "+where+" ORDER BY id DESC LIMIT 20",params);
 const [v]=await q("SELECT COUNT(*) total FROM rp_corp_solicitacao WHERE solicitante=? OR aprovador=? OR financeiro=?",[u.id,u.id,u.id]);
 res.json({count:Number(r.total),available:isAdmin(u)||Number(v.total)>0,pendencias:rows.filter(x=>pending(u,x)).map(x=>({id:x.id,titulo:x.titulo,acao:x.status==="analise"?"Aprovar solicitação":x.status==="revisao"?"Responder revisão":"Liberar verba"}))});
}));
router.get("/",wrap(async(req,res)=>{
 const u=req.usuario,admin=isAdmin(u),config=await q("SELECT c.*,a.nome aprovador_nome,f.nome financeiro_nome FROM rp_corp_config c LEFT JOIN usuarios a ON a.id=c.aprovador LEFT JOIN usuarios f ON f.id=c.financeiro ORDER BY c.categoria");
 const rows=await q(listSql+(admin?"":" WHERE s.solicitante=? OR s.aprovador=? OR s.financeiro=?")+" ORDER BY s.id DESC",admin?[]:[u.id,u.id,u.id]);
 res.json({usuario:{id:u.id,nome:u.nome},admin,criar:await canCreate(u),pagar:await canPay(u),categorias:[...new Set([...defaults,...config.map(c=>c.categoria).filter(c=>c!=="*")])],config:admin?config:[],rotas:config.map(c=>({categoria:c.categoria,aprovador:c.aprovador,aprovador_nome:c.aprovador_nome,financeiro_nome:c.financeiro_nome})),configurado:config.some(c=>c.categoria==="*"),registros:rows.map(r=>({...registroVisivel(r),itens:asJSON(r.itens),pendente:pending(u,r)})),equipe:admin?await q("SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 ORDER BY nome"):[]});
}));
router.post("/config",wrap(async(req,res)=>{
 const u=req.usuario;check(isAdmin(u),"Somente administradores configuram responsáveis.",403);
 const cat=txt(req.body.categoria,120),a=await person(q,req.body.aprovador),f=await person(q,req.body.financeiro);
 check(await canPay(f),"O responsável financeiro precisa da permissão Criar em Contas a Pagar.");
 await q("INSERT INTO rp_corp_config(categoria,aprovador,financeiro,atualizado_por) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE aprovador=VALUES(aprovador),financeiro=VALUES(financeiro),atualizado_por=VALUES(atualizado_por)",[cat,a.id,f.id,u.id]);
 res.json({ok:true});
}));
router.post("/config/excluir",wrap(async(req,res)=>{
 const u=req.usuario;check(isAdmin(u),"Somente administradores podem excluir regras.",403);
 const cat=txt(req.body?.categoria,120),a=id(req.body?.aprovador),f=id(req.body?.financeiro);
 const deleted=await q("DELETE FROM rp_corp_config WHERE categoria=? AND aprovador=? AND financeiro=?",[cat,a,f]);
 check(deleted.affectedRows===1,"A regra não existe mais ou foi alterada. Atualize a página.",409);
 res.json({ok:true});
}));
const upload=multer({storage:multer.memoryStorage(),limits:{files:5,fileSize:5*1024*1024,fields:1,fieldSize:50000}}).array("arquivo",5);
async function body(req){let b=req.body;if(req.is("multipart/form-data")){try{b=JSON.parse(b.dados)}catch{err(422,"Dados inválidos.")}}check(b&&typeof b==="object","Dados inválidos.");const arquivos=[];for(const f of req.files||[]){const mime=(await fileTypeFromBuffer(f.buffer))?.mime;check(["application/pdf","image/jpeg","image/png","image/webp"].includes(mime),"Use PDF, JPG, PNG ou WebP.");arquivos.push({nome:f.originalname.replace(/[^a-zA-Z0-9_.-]/g,"_").slice(-150),mime,corpo:f.buffer})}return {b,arquivos}}
async function event(run,u,i,key,acao,nota,valor,files){const ev=await run("INSERT INTO rp_corp_evento(solicitacao,chave,autor,acao,nota,valor) VALUES(?,?,?,?,?,?)",[i,key,u.id,acao,nota,valor]);for(const f of files)await run("INSERT INTO rp_corp_anexo(solicitacao,evento,nome,mime,corpo) VALUES(?,?,?,?,?)",[i,ev.insertId,f.nome,f.mime,f.corpo]);return ev.insertId}
function form(b){const titulo=txt(b.titulo,180),categoria=txt(b.categoria,120),justificativa=txt(b.justificativa,4000),prioridade=txt(b.prioridade,15);check(["Normal","Alta","Urgente"].includes(prioridade),"Prioridade inválida.");check(Array.isArray(b.itens)&&b.itens.length>0&&b.itens.length<=30,"Informe até 30 itens.");const itens=b.itens.map(x=>({descricao:txt(x.descricao,240),valor:cents(x.valor)}));return {titulo,categoria,justificativa,prioridade,itens,estimado:cents(itens.reduce((t,x)=>t+x.valor,0))}}
router.post("/",upload,wrap(async(req,res)=>{
 const u=req.usuario;check(await canCreate(u),"Sem acesso a Gestão de Compras.",403);const {b,arquivos}=await body(req),v=form(b),key=uuid(b.chave);
 const result=await transaction(async run=>{
  const [old]=await run("SELECT id,solicitante FROM rp_corp_solicitacao WHERE chave=?",[key]);if(old){check(same(u.id,old.solicitante),"Operação inválida.",403);return old.id}
  let cfg;
  if(b.aprovador!=null||b.financeiro!=null){
   check(isAdmin(u),"Somente administradores podem definir responsáveis diretamente na solicitação.",403);
   cfg={aprovador:id(b.aprovador),financeiro:id(b.financeiro)};
  }else{
   [cfg]=await run("SELECT * FROM rp_corp_config WHERE categoria IN (?, '*') ORDER BY categoria='*' ASC LIMIT 1",[v.categoria]);
   check(cfg,"Categoria sem responsáveis. Solicite ao administrador a configuração da regra.");
  }
  const aprovador=await person(run,cfg.aprovador),financeiro=await person(run,cfg.financeiro);
  check(!same(u.id,aprovador.id)||isAdmin(u),"Somente administradores podem aprovar a própria solicitação. Escolha outro aprovador.");
  check(await canPay(financeiro),"O responsável financeiro precisa da permissão Criar em Contas a Pagar.");
  cfg={aprovador:aprovador.id,financeiro:financeiro.id};
  const r=await run("INSERT INTO rp_corp_solicitacao(chave,solicitante,aprovador,financeiro,titulo,categoria,prioridade,justificativa,itens,estimado,status) VALUES(?,?,?,?,?,?,?,?,?,?,'analise')",[key,u.id,cfg.aprovador,cfg.financeiro,v.titulo,v.categoria,v.prioridade,v.justificativa,JSON.stringify(v.itens),v.estimado]);
  await event(run,u,r.insertId,key,"enviada",v.justificativa,v.estimado,arquivos);return r.insertId
 });res.json({id:result})
}));
router.get("/:id/fornecedores",wrap(async(req,res)=>{
 const u=req.usuario,r=await selectOne(q,u,id(req.params.id));
 check(same(u.id,r.financeiro)&&r.status==="liberada"&&await canPay(u),"Sem permissão para consultar fornecedores nesta solicitação.",403);
 const dados=await listarFornecedores(String(req.query.busca||""),Number(req.query.pagina||1));
 res.json({registros:dados.registros.map(f=>({id:f.id,nome:f.nome,fantasia:f.fantasia,documento:f.documento})),mais:dados.mais});
}));
async function despesasComPagamento(i){
 const rows=await q("SELECT d.*,r.dados conta_dados,r.versao conta_versao FROM rp_corp_despesa d LEFT JOIN rp_erp_registro r ON r.id=d.registro_id AND r.modulo='contas_pagar' WHERE d.solicitacao=? ORDER BY d.id",[i]);
 if(!rows.length)return [];
 const base=await baseLocal(),cols=base?.resumo?.contas_pagar?.colunas;
 const map=Array.isArray(cols)?payableColumns(cols):null;
 return rows.map(({conta_dados,...d})=>{
   const data=conta_dados&&map?asJSON(conta_dados):null;
   const pago=data?centavos(data[map.paidAmount]||"0"):null;
   const status=data?String(data[map.status]||""):null,cancelada=!!status&&/^cancelad|^estornado$/i.test(status);
   return {...d,pago,saldo:cancelada?0:pago==null?null:Number(d.valor)-pago,situacaoPagamento:status,cancelada};
 });
}
router.get("/:id",wrap(async(req,res)=>{const i=id(req.params.id);await selectOne(q,req.usuario,i);const [r]=await q(listSql+" WHERE s.id=?",[i]);res.json({registro:{...registroVisivel(r),itens:asJSON(r.itens)},eventos:await q("SELECT e.*,u.nome FROM rp_corp_evento e LEFT JOIN usuarios u ON u.id=e.autor WHERE solicitacao=? ORDER BY id",[i]),anexos:await q("SELECT id,evento,nome FROM rp_corp_anexo WHERE solicitacao=? ORDER BY id",[i]),despesas:await despesasComPagamento(i)})}));
router.get("/:id/anexo/:arquivo",wrap(async(req,res)=>{const i=id(req.params.id);await selectOne(q,req.usuario,i);const [f]=await q("SELECT nome,mime,corpo FROM rp_corp_anexo WHERE solicitacao=? AND id=?",[i,id(req.params.arquivo)]);check(f,"Anexo não localizado.",404);res.set({"X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'"}).attachment(f.nome).type(f.mime).send(f.corpo)}));
// A reversão de verba cancela somente títulos sem pagamento pendente de estorno.
 // Mantém o vínculo com as despesas, documentos e eventos para auditoria.
export async function regularizarDespesasCorporativas(run,i,cols,utilizado){
 const rows=await run("SELECT d.id,d.valor,d.registro_id,r.dados,r.versao,r.modulo FROM rp_corp_despesa d LEFT JOIN rp_erp_registro r ON r.id=d.registro_id WHERE d.solicitacao=? ORDER BY d.registro_id FOR UPDATE",[i]);
 if(!rows.length){check(utilizado===0,"Valor utilizado sem despesas vinculadas. Confira o financeiro.",409);return;}
 check(Array.isArray(cols),"Base de contas a pagar indisponível.",409);
 const m=payableColumns(cols),active=[];
 let total=0;
 for(const row of rows){
  check(row.modulo==="contas_pagar"&&row.dados!=null,"Conta vinculada não localizada. Confira o financeiro.",409);
  const data=asJSON(row.dados);check(Array.isArray(data)&&data.length===cols.length,"Dados da conta vinculada incompatíveis.",409);
  const situacao=String(data[m.status]||"").trim().toLowerCase(),pago=centavos(data[m.paidAmount]||"0"),amount=centavos(data[m.amount]);
  check(amount===Number(row.valor)&&pago!==null,"Valores da despesa e da conta divergentes.",409);
  check(pago===0,"Há pagamento registrado na conta #"+row.registro_id+". Estorne o pagamento nos detalhes da solicitação, após regularizar a movimentação real.",409);
  if(/^cancelad|^estornado$/.test(situacao))continue;
  check(["aberto","aberta","em aberto","atrasado","atrasada","em aberto/atrasada"].includes(situacao)&&!data[m.paidDate],"Situação da conta #"+row.registro_id+" incompatível com o cancelamento. Confira o financeiro.",409);
  total+=amount;active.push({row,data});
 }
 check(total===utilizado,"O valor utilizado não corresponde às despesas ativas. Confira a conciliação.",409);
 for(const {row,data} of active){data[m.status]="cancelado";const result=await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo='contas_pagar' AND versao=?",[JSON.stringify(data),row.registro_id,row.versao]);check(result.affectedRows===1,"A conta foi alterada. Atualize e tente novamente.",409);}
}
router.post("/:id/acao",upload,wrap(async(req,res)=>{
 const u=req.usuario,i=id(req.params.id),{b,arquivos}=await body(req),key=uuid(b.chave),acao=txt(b.acao,40),nota=txt(b.nota,4000,false);
 const cols=["estornar","cancelar","excluir"].includes(acao)&&isAdmin(u)?(await baseLocal())?.resumo?.contas_pagar?.colunas:null;
 const result=await transaction(async run=>{
  const r=await selectOne(run,u,i,true),[old]=await run("SELECT autor,solicitacao FROM rp_corp_evento WHERE chave=?",[key]);if(old){check(same(u.id,old.autor)&&same(i,old.solicitacao),"Operação inválida.",403);return {ok:true}}
  check(Number(b.versao)===Number(r.versao),"Registro atualizado por outra pessoa. Atualize a página.",409);
  let aprovador=r.aprovador,financeiro=r.financeiro;let status=r.status,aprovado=Number(r.aprovado),liberado=Number(r.liberado),utilizado=Number(r.utilizado),valor=null;
  const aprova=same(u.id,r.aprovador)&&(!same(u.id,r.solicitante)||isAdmin(u)),fin=same(u.id,r.financeiro),autor=same(u.id,r.solicitante);
  if(["reabrir","estornar","cancelar","excluir"].includes(acao)){
   check(isAdmin(u),"Somente administradores podem executar esta ação.",403);
   check(nota,"Informe o motivo.");
   if(acao==="reabrir"){
    check(status==="concluida","Apenas solicitações concluídas podem ser reabertas.",409);
    status="liberada";
   }else{
    if(acao==="estornar")check(["liberada","concluida"].includes(status),"Não há verba liberada para estornar.",409);
    if(acao==="cancelar")check(["analise","revisao","aprovada","liberada","recusada","concluida"].includes(status),"Solicitação já cancelada ou excluída.",409);
    if(acao==="excluir")check(status==="cancelada"||(["analise","revisao","aprovada","recusada"].includes(status)&&liberado===0&&utilizado===0),"Cancele a solicitação antes de excluir.",409);
    await regularizarDespesasCorporativas(run,i,cols,utilizado);
    valor=liberado;liberado=0;utilizado=0;
    if(acao==="estornar")status="aprovada";
    else{aprovado=0;status=acao==="excluir"?"excluida":"cancelada";}
   }
  }
  else if(["aprovar","recusar","revisar"].includes(acao)){check(aprova&&status==="analise","Somente o aprovador designado pode decidir uma solicitação pendente.",403);if(acao==="aprovar"){valor=cents(b.valor);check(valor<=Number(r.estimado),"Não exceda o orçamento solicitado.");aprovado=valor;status="aprovada"}else{check(nota,"Informe o motivo.");status=acao==="recusar"?"recusada":"revisao"}}
  else if(acao==="reatribuir"){check(isAdmin(u)&&["analise","revisao","aprovada","liberada"].includes(status),"Somente administradores podem reatribuir solicitações em andamento.",403);const a=await person(run,b.aprovador),f=await person(run,b.financeiro);check((!same(a.id,r.solicitante)||isAdmin(a))&&await canPay(f),"Confira os responsáveis e a permissão financeira. Somente administradores podem aprovar a própria solicitação.");check(nota,"Informe o motivo da reatribuição.");aprovador=a.id;financeiro=f.id;}
  else if(acao==="reenviar"){check(autor&&status==="revisao","Somente o solicitante pode reenviar.",403);check(nota,"Informe os esclarecimentos.");status="analise"}
  else if(acao==="liberar"){check(fin&&["aprovada","liberada"].includes(status),"Somente o financeiro designado pode liberar verba.",403);valor=cents(b.valor);check(liberado+valor<=aprovado,"A liberação ultrapassa o valor aprovado.");liberado+=valor;status="liberada"}
  else if(acao==="despesa"){check(fin&&status==="liberada"&&await canPay(u),"Somente o financeiro designado com permissão de criar contas pode registrar despesas.",403);valor=cents(b.valor);check(utilizado+valor<=liberado,"Despesa superior ao saldo liberado.");check(arquivos.length,"Anexe o documento da contratação ou compra.");const cadastro=await fornecedorPorId(b.fornecedorId,run),fornecedor=txt(cadastro.nome||cadastro.fantasia,240),documento=txt(b.documento,120),vencimento=date(b.vencimento),forma=txt(b.forma,120);check(formasPagamento.has(forma),"Selecione uma forma de pagamento válida.");const previous=await run("SELECT d.id,r.dados FROM rp_corp_despesa d LEFT JOIN rp_erp_registro r ON r.id=d.registro_id WHERE d.solicitacao=? AND d.fornecedor=? AND d.documento=?",[i,fornecedor,documento]);
   const base=await baseLocal(),cols=base?.resumo?.contas_pagar?.colunas;check(Array.isArray(cols),"Base de contas a pagar indisponível.",409);const m=payableColumns(cols);check(previous.every(x=>x.dados!=null&&/^cancelad|^estornado$/i.test(String(asJSON(x.dados)[m.status]||""))),"Este documento já foi lançado nesta solicitação.",409);const d=cols.map(()=>""),br=n=>(n/100).toFixed(2).replace(".",","),dt=v=>v.split("-").reverse().join("/");
   const fields={supplier:fornecedor,history:"Solicitação corporativa SCOR-"+i+" · "+r.titulo,method:forma,category:r.categoria,due:dt(vencimento),amount:br(valor),discount:"0,00",paidAmount:"0,00",status:"aberto",type:"Única",document:documento,notes:nota};
   for(const [k,v] of Object.entries(fields))if(m[k]>=0)d[m[k]]=v;
   const saved=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contas_pagar',?,?)",[JSON.stringify(d),key]);const ev=await event(run,u,i,key,acao,nota||fornecedor+" · "+documento,valor,arquivos);await run("INSERT INTO rp_corp_despesa(solicitacao,evento,registro_id,fornecedor,valor,documento) VALUES(?,?,?,?,?,?)",[i,ev,saved.insertId,fornecedor,valor,documento]);utilizado+=valor;
  }else if(acao==="concluir"){check(fin&&status==="liberada","Somente o financeiro designado pode concluir.",403);check(nota,"Registre a prestação de contas e o destino do saldo não utilizado.");status="concluida"}else err(422,"Ação inválida.");
  if(acao!=="despesa")await event(run,u,i,key,acao,nota,valor,arquivos);
  await run("UPDATE rp_corp_solicitacao SET status=?,aprovado=?,liberado=?,utilizado=?,aprovador=?,financeiro=?,versao=versao+1 WHERE id=?",[status,aprovado,liberado,utilizado,aprovador,financeiro,i]);return {ok:true}
 });res.json(result)
}));
router.use((e,req,res,next)=>{if(e instanceof multer.MulterError)return res.status(422).json({erro:"Até cinco anexos, de 5 MB cada."});if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message});console.error("[solicitacoes-corporativas]",e.code||e.name);res.status(500).json({erro:"Falha ao processar a solicitação. Atualize antes de tentar novamente."})});
export default router;
