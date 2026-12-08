import QRCode from "qrcode";
import {padraoSla,validarSla} from "./sla.js";
import {randomInt} from "node:crypto";
import {q,transaction,auditar} from "../db.js";
import {taskPolicy} from "../access-profiles.js";
import {ensureTaskBoard} from "../tasks-official.js";
import {canReadProject,findTaskInBoard} from "../task-board-privacy.js";
import {podeAcessarMenu} from "../menu-permissoes.js";
import {requireAction} from "../module-actions.js";
import {uploadDriveFile} from "../drive-storage.js";
import {buscar,evento,arquivo,filtros} from "./repositorio.js";
import {erro,json,texto,camposChamado} from "./modelo.js";

export function montarOperacional(r,{wrap,acao}){
 r.get("/equipamentos/:serie",wrap(async(req,res)=>{
  const serie=texto(req.params.serie,120,true).toUpperCase();
  const [item]=await q("SELECT c.dados,c.protocolo FROM at_chamados c WHERE c.serie=? ORDER BY id DESC LIMIT 1",[serie]);
  if(!item)throw erro(404,"Número de série ainda sem prontuário na assistência.");
  const dados=json(item.dados);
  const campos=["empresa","fantasia","documento","local","bling","modelo","produto","nota","pedido","compra","instalacao"];
  res.json({protocolo:item.protocolo,dados:Object.fromEntries(campos.map(k=>[k,dados[k]||""]))});
 }));
 r.get("/documentos",wrap(async(req,res)=>{
  const grupos={laudos:["recebimento","final","os","orcamento"],garantias:["garantia"]};
  if(!Object.hasOwn(grupos,req.query.grupo))throw erro(400,"Selecione o grupo de documentos.");
  const {where,params}=filtros({q:req.query.q});
  const tipos=grupos[req.query.grupo],limite=50,pagina=Number(req.query.pagina||1);
  if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw erro(400,"Página inválida.");
  const rows=await q("SELECT c.id,c.empresa,c.protocolo,c.serie,r.id registro,r.tipo,r.numero,r.criado_em,JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.resultado')) resultado FROM at_chamados c JOIN at_registros r ON r.chamado_id=c.id"+where+(where?" AND ":" WHERE ")+"r.tipo IN ("+tipos.map(()=>"?").join(",")+") ORDER BY r.id DESC LIMIT 51 OFFSET "+(pagina-1)*limite,[...params,...tipos]);
  res.json({lista:rows.slice(0,limite),mais:rows.length>limite});
 }));
 r.get("/configuracoes/sla",acao("configurar"),wrap(async(req,res)=>{const [row]=await q("SELECT dados FROM at_config WHERE chave='sla'");res.json(row?json(row.dados):padraoSla);}));
 r.put("/configuracoes/sla",acao("configurar"),wrap(async(req,res)=>{const cfg=validarSla(req.body);await transaction(async db=>{await db("INSERT INTO at_config(chave,dados) VALUES('sla',?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[JSON.stringify(cfg)]);await auditar(req.usuario.id,"at_configurou_sla",cfg.regras.length+" regras",req.ip,db);});res.json(cfg);}));
 r.get("/chamados/:id/etiqueta.png",wrap(async(req,res)=>{const c=await buscar(req.params.id);if(!c.serie)throw erro(409,"Cadastre o número de série para emitir a etiqueta.");const url="https://rodrinoxpro.com.br/colaborador/assistencia-tecnica?serie="+encodeURIComponent(c.serie);res.type("png").send(await QRCode.toBuffer(url,{width:350,margin:4}));}));
 r.get("/rascunho",acao("criar"),wrap(async(req,res)=>{const [row]=await q("SELECT dados FROM at_rascunhos WHERE usuario_id=?",[req.usuario.id]);res.json(row?json(row.dados):null);}));
 r.put("/rascunho",acao("criar"),wrap(async(req,res)=>{
  const draft={};for(const k of [...Object.keys(camposChamado),"origem","motivo","prioridade"])if(req.body[k]!=null)draft[k]=texto(req.body[k],camposChamado[k]?.[1]||80);
  await q("INSERT INTO at_rascunhos(usuario_id,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[req.usuario.id,JSON.stringify(draft)]);res.json({ok:true});
 }));
 r.delete("/rascunho",acao("criar"),wrap(async(req,res)=>{await q("DELETE FROM at_rascunhos WHERE usuario_id=?",[req.usuario.id]);res.json({ok:true});}));
 async function tarefa(req){
  const policy=await taskPolicy(req.usuario);
  if(!await podeAcessarMenu(req.usuario,"tarefas")||req.usuario.perfil!=="admin"&&!policy.grants["tasks.create"])throw erro(403,"Sem permissão para criar tarefas.");
  await ensureTaskBoard();return policy;
 }
 r.get("/projetos",acao("integrar"),wrap(async(req,res)=>{
  await tarefa(req);const [row]=await q("SELECT state_json FROM rp_task_board WHERE id=1");
  res.json(json(row.state_json).projects.filter(p=>!p.archivedAt&&canReadProject(p,req.usuario)).map(p=>({id:p.id,nome:p.name})));
 }));
 r.post("/chamados/:id/tarefa",acao("integrar"),wrap(async(req,res)=>{
  const policy=await tarefa(req),titulo=texto(req.body.titulo,160,true),projeto=Number(req.body.projeto);
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true),[row]=await db("SELECT state_json FROM rp_task_board WHERE id=1 FOR UPDATE");
   const state=json(row.state_json),project=state.projects.find(p=>Number(p.id)===projeto&&!p.archivedAt&&canReadProject(p,req.usuario));
   if(!project)throw erro(422,"Selecione um projeto acessível.");
   if(state.tasks.some(t=>t.atProtocolo===c.protocolo&&t.projectId===projeto&&t.title===titulo))return;
   let id;do{id=Date.now()*1000+randomInt(1000);}while(findTaskInBoard(state,id));
   const u=req.usuario;state.tasks.push({id,projectId:projeto,title:titulo,owner:u.nome,ownerId:u.id,ownerEmail:u.email||"",status:"a_fazer",due:(u.perfil==="admin"||policy.grants["tasks.due"])?c.dados.prazo||"":"",manager:u.nome,createdById:u.id,note:c.protocolo+" · /colaborador/assistencia-tecnica?chamado="+c.id,priority:"normal",checklist:[],comments:[],atProtocolo:c.protocolo});
   const payload=JSON.stringify(state);if(state.tasks.length>10000||payload.length>3000000)throw erro(409,"O quadro de tarefas atingiu seu limite.");
   await db("UPDATE rp_task_board SET state_json=?,revision=revision+1 WHERE id=1",[payload]);
   await evento(db,c.id,"tarefa",{tarefa:String(id),projeto:project.name,titulo},u);
   await auditar(u.id,"at_criou_tarefa",c.protocolo,req.ip,db);
  });res.json({ok:true});
 }));
 r.post("/chamados/:id/anexos/:anexo/drive",acao("integrar"),requireAction("link.drive","criar"),wrap(async(req,res)=>{
  if(!await podeAcessarMenu(req.usuario,"link.drive"))throw erro(403,"Google Drive não autorizado.");
  const c=await buscar(req.params.id),f=await arquivo(c.id,req.params.anexo);
  const id=await uploadDriveFile({category:"Assistência Técnica",name:c.protocolo+" - "+f.nome,mime:f.mime,buffer:f.buffer,ownerOnly:true});
  await evento(q,c.id,"drive",{arquivo:f.nome,driveId:id},req.usuario);res.json({ok:true});
 }));
 r.get("/setor/:setor",wrap(async(req,res)=>{
  const setor=req.params.setor;
  if(!["pcp","almoxarifado","qualidade"].includes(setor)||!await podeAcessarMenu(req.usuario,setor))throw erro(403,"Setor não autorizado.");
  if(setor==="qualidade")return res.json(await q("SELECT id,protocolo,modelo,status FROM at_chamados WHERE status='Em teste de qualidade' ORDER BY id DESC LIMIT 100"));
  const movimento=setor==="pcp"?"Solicitar fabricação":"Solicitar ao almoxarifado";
  const rows=await q("SELECT c.id,c.protocolo,c.modelo,r.dados FROM at_chamados c JOIN at_registros r ON c.id=r.chamado_id WHERE r.tipo='peca' AND JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.movimento'))=? AND c.status NOT IN ('Concluído','Cancelado') ORDER BY r.id DESC LIMIT 100",[movimento]);
  res.json(rows.map(x=>({...x,dados:json(x.dados)})));
 }));
 r.get("/gestao",wrap(async(req,res)=>{
  const {where,params}=filtros(req.query);
  const [porModelo,porTecnico,porCanal,decisoes,tempos]=await Promise.all([
   q("SELECT c.modelo nome,COUNT(*) total FROM at_chamados c"+where+" GROUP BY c.modelo ORDER BY total DESC",params),
   q("SELECT c.responsavel nome,COUNT(*) total FROM at_chamados c"+where+" GROUP BY c.responsavel ORDER BY total DESC",params),
   q("SELECT JSON_UNQUOTE(JSON_EXTRACT(c.dados,'$.origem')) nome,COUNT(*) total FROM at_chamados c"+where+" GROUP BY nome ORDER BY total DESC",params),
   q("SELECT JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.resultado')) nome,COUNT(*) total FROM at_registros r JOIN at_chamados c ON c.id=r.chamado_id"+where+(where?" AND ":" WHERE ")+"r.tipo='garantia' GROUP BY nome",params),
   q("SELECT AVG(TIMESTAMPDIFF(MINUTE,c.criado_em,f.fim)) media FROM at_chamados c JOIN (SELECT chamado_id,MAX(criado_em) fim FROM at_registros WHERE tipo='etapa' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.status'))='Concluído' GROUP BY chamado_id) f ON f.chamado_id=c.id"+where+(where?" AND ":" WHERE ")+"c.status='Concluído'",params)
  ]);res.json({porModelo,porTecnico,porCanal,decisoes,tempoResolucaoMinutos:tempos[0].media});
 }));
}
