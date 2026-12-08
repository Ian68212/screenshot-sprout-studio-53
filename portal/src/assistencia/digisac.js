import {enviarNotificacoes} from "./notificacoes.js";
import {identidadeDigiSac} from "../digisac-identidade.js";
import {createHash} from "node:crypto";
import {q,transaction,auditar} from "../db.js";
import {podeAcessarAtendimento} from "../menu-permissoes.js";
import {classificarChamadosCorporativos} from "../atendimento-rodrinox.js";
import {erro,json} from "./modelo.js";
import {buscar,abrir,anexar} from "./repositorio.js";

const idValido=v=>typeof v==="string"&&/^[\da-z-]{1,80}$/i.test(v);
const linhas=p=>Array.isArray(p)?p:[p?.data,p?.rows,p?.items,p?.results].find(Array.isArray)||[];
const consulta=(recurso,where,page=1,extra={})=>"/"+recurso+"?"+new URLSearchParams({page:String(page),perPage:"100",query:JSON.stringify({where,page,perPage:100,...extra})});
async function externa(api,url){
 try{return await api(url);}catch(e){throw erro(e.status===503?503:502,"Falha ao consultar o DigiSAC. Confira a conexão e tente novamente.");}
}
async function acesso(req){
 if(!await podeAcessarAtendimento(req.usuario))throw erro(403,"Acesso à Central de Atendimento necessário.");
}
async function atendente(req,api) {
 const identidade=identidadeDigiSac();
 if(!identidade.valida)throw erro(503,"Identidade de atendimento não configurada corretamente.");
 if(identidade.corporativa)return {corporativa:true,id:identidade.id};
 const email=String(req.usuario.email||"").trim().toLowerCase();
 if(!email)throw erro(403,"Cadastre o e-mail do atendente.");
 const users=linhas(await externa(api,consulta("users",{email})));
 const matches=users.filter(u=>String(u.email||"").trim().toLowerCase()===email);
 if(matches.length!==1||!idValido(matches[0].id))throw erro(403,"Confira o vínculo entre o e-mail do colaborador e seu usuário DigiSAC.");
 return {corporativa:false,id:matches[0].id};
}
export async function verificarAtendimento(req,id,api){
 await acesso(req);if(!idValido(id))throw erro(400,"Atendimento inválido.");
 const rows=linhas(await externa(api,consulta("tickets",{id})));
 const ticket=rows.find(t=>String(t.id)===id);
 const contato=ticket?.contactId||ticket?.contact?.id;
 if(!idValido(contato))throw erro(404,"A API não confirmou este atendimento.");
 if(req.usuario.perfil!=="admin"){
  const usuario=await atendente(req,api);
  if(usuario.corporativa){
   await classificarChamadosCorporativos([ticket],req.usuario.id);
   if(ticket.rodrinoxFila!=="meus")throw erro(403,"Assuma o atendimento na Central antes de vincular.");
  }else if(String(ticket.userId||ticket.user?.id||ticket.currentTicketTransfer?.userId)!==usuario.id)throw erro(403,"Assuma a conversa na Central antes de vincular.");
 }
 return contato;
}
export async function sincronizar(link,api){
 let novas=0,anterior="";
 for(let page=1;page<=100;page++){
  const opts={order:[["createdAt","DESC"]],include:[{model:"file"}]};
  const rows=linhas(await externa(api,consulta("messages",{contactId:link.contato,ticketId:link.ticket},page,opts)));
  const assinatura=rows.map(m=>m.id).join(",");
  if(rows.length&&assinatura===anterior)throw erro(502,"DigiSAC repetiu a página. Sincronização incompleta.");
  anterior=assinatura;
  const validas=rows.filter(m=>idValido(m.id)&&String(m.ticketId||m.ticket?.id)===link.ticket&&String(m.contactId||m.contact?.id||link.contato)===link.contato);
  if(rows.length&&!validas.length)throw erro(502,"DigiSAC não confirmou a vinculação das mensagens ao atendimento selecionado.");
  await transaction(async db=>{
   for(const m of validas){
    const original={texto:m.text||m.body||m.email?.body||"",origem:m.origin||"",direcao:m.isFromMe??m.fromMe??null,remetente:m.email?.from||m.from||null,destino:m.email?.to||m.to||null,copia:m.email?.cc||null,assunto:m.email?.subject||m.subject||null,arquivo:m.fileId||m.file?.id||null,nomeArquivo:m.file?.name||null,thread:m.email?.threadId||null,autor:m.user?.name||m.contact?.name||null};
    try {
     await db("INSERT INTO at_mensagens(ticket,externo,ocorrido,dados) VALUES(?,?,?,?)",[link.ticket,m.id,String(m.createdAt||"").slice(0,40),JSON.stringify(original)]);
     novas++;
    } catch (e) {
     if(e.code!=="ER_DUP_ENTRY")throw e;
    }
    if(idValido(original.arquivo))await db("INSERT INTO at_importacoes_anexos(ticket,externo,arquivo) VALUES(?,?,?) ON DUPLICATE KEY UPDATE arquivo=VALUES(arquivo)",[link.ticket,m.id,original.arquivo]);
   }
  });
  if(rows.length<100){await importarArquivos(link.ticket,api);await q("UPDATE at_conversas SET sincronizado_em=NOW() WHERE ticket=?",[link.ticket]);return novas;}
 }
 throw erro(502,"Limite de páginas alcançado. O histórico importado foi preservado.");
}
async function importarArquivos(ticket,api){
 const rows=await q(`SELECT a.*,v.chamado_id FROM at_importacoes_anexos a JOIN at_conversas v ON v.ticket=a.ticket
 WHERE a.ticket=? AND a.anexo_id IS NULL ORDER BY a.ultima LIMIT 10`,[ticket]);
 for(const row of rows){
  try{
   const raw=await externa(api,"/files/"+encodeURIComponent(row.arquivo));
   const f=raw.data||raw;
   const url=new URL(f.url||f.downloadUrl||f.publicUrl||f.fileUrl||f.uri||f.data?.url||f.data?.downloadUrl);
   if(url.protocol!=="https:"||!url.hostname.endsWith(".objectstorage.sa-vinhedo-1.oraclecloud.com")||url.username||url.password||url.port)throw erro(502,"Origem de anexo não reconhecida.");
   const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(18000)});
   if(!response.ok||!response.body)throw erro(502,"Arquivo indisponível no DigiSAC.");
   const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>15*1024*1024)throw erro(413,"Anexo acima de 15 MB.");chunks.push(chunk);}
   const originalname=String(f.name||f.fileName||"Anexo DigiSAC").slice(0,180);
   const file=await anexar(row.chamado_id,{buffer:Buffer.concat(chunks),size,originalname},{categoria:"Documento",legenda:"DigiSAC · "+originalname},{nome:"Integração DigiSAC"});
   await q("UPDATE at_importacoes_anexos SET anexo_id=?,erro=NULL,ultima=NOW(),tentativas=tentativas+1 WHERE ticket=? AND externo=? AND arquivo=?",[file.id,ticket,row.externo,row.arquivo]);
  }catch(e){await q("UPDATE at_importacoes_anexos SET ultima=NOW(),tentativas=tentativas+1,erro=? WHERE ticket=? AND externo=? AND arquivo=?",[e.operacional?e.message:"Falha ao recuperar o arquivo.",ticket,row.externo,row.arquivo]);}
 }
}
async function configuracao(){
 const [row]=await q("SELECT dados FROM at_config WHERE chave='digisac'");return row?json(row.dados):{automatico:false,departamento:""};
}
async function abrirDepartamento(api){
 const cfg=await configuracao();if(!cfg.automatico||!idValido(cfg.departamento))return;
 const tickets=linhas(await externa(api,consulta("tickets",{isOpen:true,departmentId:cfg.departamento})));
 for(const t of tickets){
  const dep=t.departmentId||t.department?.id||t.currentTicketTransfer?.departmentId;
  const contato=t.contactId||t.contact?.id;
  if(String(dep)!==cfg.departamento||!idValido(contato)||!idValido(t.id)||t.isOpen===false)continue;
  const [existe]=await q("SELECT chamado_id FROM at_conversas WHERE ticket=?",[t.id]);if(existe)continue;
  const pessoa=t.contact||{},nome=pessoa.name||t.name;
  if(!nome)continue;
  // The same upstream ticket always uses the same idempotency key across workers and retries.
  const h=createHash("sha256").update("assistencia-digisac:"+t.id).digest("hex");
  const chave=[h.slice(0,8),h.slice(8,12),"4"+h.slice(13,16),"8"+h.slice(17,20),h.slice(20,32)].join("-");
  const channel=String(t.service?.type||pessoa.service?.type||"");
  await abrir({chave,empresa:pessoa.companyName||nome,solicitante:nome,telefone:String(pessoa.number||""),problema:t.description||"Atendimento encaminhado ao departamento técnico no DigiSAC.",origem:/mail/i.test(channel)?"E-mail":/whatsapp/i.test(channel)?"WhatsApp":"Outros",motivo:"Outros",prioridade:"Normal"},{id:0,nome:"Integração DigiSAC"},null,{ticket:t.id,contato});
 }
}
export function montarDigiSac(r,{chamarDigiSac,wrap,acao,atenderConversa}){
 r.get("/integracoes/atendente",atenderConversa,wrap(async(req,res)=>{
  await acesso(req);const autor=await atendente(req,chamarDigiSac);res.json({id:autor.id});
 }));
 r.get("/caixa",wrap(async(req,res)=>{
  await acesso(req);const pagina=Number(req.query.pagina||1);
  if(!Number.isInteger(pagina)||pagina<1||pagina>100000)throw erro(400,"Página inválida.");
  const rows=await q(`SELECT v.ticket,v.sincronizado_em,c.id,c.protocolo,c.empresa,c.status,
   (SELECT MAX(m.ocorrido) FROM at_mensagens m WHERE m.ticket=v.ticket) ultima,
   (SELECT COUNT(*) FROM at_mensagens m WHERE m.ticket=v.ticket) mensagens
   FROM at_conversas v JOIN at_chamados c ON c.id=v.chamado_id
   ORDER BY ultima DESC,c.id DESC,v.ticket LIMIT 51 OFFSET `+(pagina-1)*50);
  res.json({lista:rows.slice(0,50),mais:rows.length>50});
 }));
 r.get("/integracoes/digisac",acao("configurar"),wrap(async(req,res)=>{
  const cfg=await configuracao(),[pendentes]=await q("SELECT COUNT(*) total FROM at_importacoes_anexos WHERE anexo_id IS NULL");
  res.json({...cfg,pendentes:pendentes.total});
 }));
 r.get("/integracoes/departamentos",acao("configurar"),wrap(async(req,res)=>{
  await acesso(req);res.json(linhas(await externa(chamarDigiSac,consulta("departments",{}))).filter(x=>idValido(x.id)).map(x=>({id:x.id,nome:x.name})));
 }));
 r.put("/integracoes/digisac",acao("configurar"),wrap(async(req,res)=>{
  await acesso(req);const {automatico,departamento}=req.body;
  if(typeof automatico!=="boolean")throw erro(400,"Selecione o modo de abertura.");
  if(automatico&&(!idValido(departamento)||!linhas(await externa(chamarDigiSac,consulta("departments",{}))).some(x=>x.id===departamento)))throw erro(400,"Departamento não confirmado pelo DigiSAC.");
  const cfg={automatico,departamento:automatico?departamento:""};
  await transaction(async db=>{await db("INSERT INTO at_config(chave,dados) VALUES('digisac',?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[JSON.stringify(cfg)]);await auditar(req.usuario.id,"at_configurou_digisac",JSON.stringify(cfg),req.ip,db);});res.json(cfg);
 }));
 r.get("/digisac/:ticket",wrap(async(req,res)=>{
  await verificarAtendimento(req,req.params.ticket,chamarDigiSac);
  const [row]=await q("SELECT c.id,c.protocolo FROM at_conversas v JOIN at_chamados c ON c.id=v.chamado_id WHERE v.ticket=?",[req.params.ticket]);
  res.json(row||null);
 }));
 r.post("/chamados/:id/conversas",atenderConversa,wrap(async(req,res)=>{
  const ticket=req.body.ticket,contato=await verificarAtendimento(req,ticket,chamarDigiSac);
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   await db("INSERT INTO at_conversas(ticket,contato,chamado_id) VALUES(?,?,?) ON DUPLICATE KEY UPDATE ticket=VALUES(ticket)",[ticket,contato,c.id]);
   const [link]=await db("SELECT chamado_id FROM at_conversas WHERE ticket=?",[ticket]);
   if(Number(link.chamado_id)!==Number(c.id))throw erro(409,"A conversa já está vinculada a outro protocolo.");
   await auditar(req.usuario.id,"at_vinculou_digisac",c.protocolo,req.ip,db);
  });
  const novas=await sincronizar({ticket,contato},chamarDigiSac);res.json({novas});
 }));
 r.get("/chamados/:id/mensagens",wrap(async(req,res)=>{
  await acesso(req);const rows=await q("SELECT m.ticket,m.externo,m.ocorrido,m.dados FROM at_mensagens m JOIN at_conversas v ON m.ticket=v.ticket WHERE v.chamado_id=? ORDER BY m.ocorrido,m.externo",[req.params.id]);res.json(rows.map(x=>({...x,dados:json(x.dados)})));
 }));
 r.post("/chamados/:id/sincronizar",atenderConversa,wrap(async(req,res)=>{
  await acesso(req);const links=await q("SELECT ticket,contato FROM at_conversas WHERE chamado_id=?",[req.params.id]);
  let novas=0;for(const link of links)novas+=await sincronizar(link,chamarDigiSac);res.json({novas});
 }));
}
export function iniciarSincronizacao(api){
 if(!process.env.DIGISAC_API_TOKEN||!process.env.DIGISAC_API_BASE_URL)return;
 let ativo=false;
 const timer=setInterval(async()=>{
  if(ativo)return;ativo=true;
  try{
   await enviarNotificacoes(api);
   await abrirDepartamento(api);
   const links=await q("SELECT v.ticket,v.contato FROM at_conversas v JOIN at_chamados c ON c.id=v.chamado_id WHERE c.status NOT IN ('Concluído','Cancelado') ORDER BY v.sincronizado_em LIMIT 12");
   for(const link of links){try{await sincronizar(link,api);}catch(e){console.warn("[assistencia] sincronização pendente",e.status||e.code||"erro");}}
  }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")console.warn("[assistencia] leitura de vínculos indisponível",e.code||"erro");}finally{ativo=false;}
 },120000);timer.unref();
}
