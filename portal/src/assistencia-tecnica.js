import { miniatura, miniaturaLaudo } from "./assistencia/miniaturas.js";
import { chamadosAtrasados, filtrosPainel } from "./assistencia/painel-consulta.js";
import { podeEnviarLaudo, rotaEnviarLaudo } from "./assistencia/envio-laudo.js";
import {montarNotificacoes} from "./assistencia/notificacoes.js";
import {workbook} from "./planilha.js";
import {PDFDocument,StandardFonts} from "pdf-lib";
import {Router} from "express";
import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import multer from "multer";
import rateLimit from "express-rate-limit";
import {q,transaction,auditar} from "./db.js";
import {moduleActions,requireAction} from "./module-actions.js";
import {podeAcessarMenu,podeAcessarAtendimento} from "./menu-permissoes.js";
import {preparar,abrir,editar,buscar,historico,registrar,anexos,anexar,arquivo,filtros,evento,moverChamados} from "./assistencia/repositorio.js";
import {camposChamado,operacoes,etapas,prioridades,canais,motivos,categoriasFoto,itensRecebimento,json,uuid,texto,erro} from "./assistencia/modelo.js";
import {modeloLaudo,laudoIlustrado} from "./assistencia/laudo-ilustrado.js";
import {documento} from "./assistencia/pdf.js";
import {prazosChamado,padraoSla} from "./assistencia/sla.js";
import {montarCadastrosBling} from "./assistencia/cadastros-bling.js";
import {montarOperacional} from "./assistencia/operacional.js";
import {montarDigiSac,verificarAtendimento} from "./assistencia/digisac.js";
import {consultarFluxo,operarFluxo,validarConclusaoFluxo} from "./assistencia/fluxo.js";
import {consolidarAtendimento,fotosConsolidadas} from "./assistencia/relatorio-consolidado.js";
import {gerarLaudoUnico} from "./assistencia/laudo-unico-pdf.js";
const modulo="assistencia-tecnica",acao=k=>requireAction(modulo,k);
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
async function acoesAssistencia(usuario) {
 const acoes = await moduleActions(usuario, modulo);
 const participa = await podeAcessarAtendimento(usuario);
 const central = participa ? await moduleActions(usuario, "atendimento") : {};
 return {
  ...acoes,
  enviarLaudo:acoes.integrar && await podeEnviarLaudo(usuario),
  atenderConversa: participa && (acoes.integrar || central.editar === true),
  protocolarConversa: participa && ((acoes.criar && acoes.integrar) || (central.criar && central.editar))
 };
}
const exigirConversa = direito => wrap(async (req, res, next) => {
 const acoes = await acoesAssistencia(req.usuario);
 if (!acoes[direito]) return res.status(403).json({erro:"Atendimento não autorizado pelas permissões do portal."});
 next();
});
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:1,fields:3,fieldSize:2048}}).single("arquivo");
function prepararApi(router){
 router.use(wrap(async(_req,res,next)=>{res.set("Cache-Control","private, no-store");await preparar();next();}));
}
function terminar(router){
 router.use((e,_req,res,next)=>{
  if(e.operacional)return res.status(e.status).json({erro:e.message});
  if(e instanceof multer.MulterError)return res.status(400).json({erro:"Envie um arquivo por vez, com até 15 MB."});
  next(e);
 });
 return router;
}
const cols="c.id,c.protocolo,c.empresa,c.serie,c.modelo,c.status,c.prioridade,c.responsavel,c.prazo,c.criado_em,c.atualizado_em,c.versao,JSON_UNQUOTE(JSON_EXTRACT(c.dados,'$.problema')) problema";
const origemPortal="https://rodrinoxpro.com.br";
function assinaturaDocumento(chave,registro){
 return createHmac("sha256",Buffer.from(chave,"hex")).update("assistencia/documento/"+registro).digest("hex");
}
function urlDocumento(chave,registro){
 return "/colaborador/api/suporte-cliente/laudos/"+registro+"/"+assinaturaDocumento(chave,registro);
}
async function acessosAoDocumento(registro){
 return q(`SELECT token,chamado_id FROM (SELECT a.token,c.chamado_id,c.validade FROM at_acesso_documentos a
  JOIN at_acessos_cliente c ON c.token=a.token JOIN at_registros r ON r.id=a.registro_id AND r.chamado_id=c.chamado_id
  WHERE r.id=? AND c.validade>NOW() AND r.tipo IN ('recebimento','final','orcamento','garantia') UNION ALL SELECT l.token,r.chamado_id,l.validade FROM at_links_laudo l JOIN at_registros r ON r.id=l.registro_id
  WHERE l.registro_id=? AND l.validade>NOW()) acessos ORDER BY validade DESC`,[registro,registro]);
}
async function emitir(id,regId,res,baixar=false,chaveCliente=null,visual=false,foto=null,permitirLink=false){
 const [row]=await q("SELECT id,tipo,numero,dados,autor,criado_em FROM at_registros WHERE id=? AND chamado_id=?",[regId,id]);
 if(!row||!["recebimento","final","os","orcamento","garantia"].includes(row.tipo))throw erro(404,"Documento não encontrado.");
 row.dados=json(row.dados);
 const laudo=["recebimento","final"].includes(row.tipo);
 const chave=laudo ? chaveCliente||(permitirLink&&(await acessosAoDocumento(row.id))[0]?.token) : null;
 if(laudo && !row.dados.cabecalho.abertura){
  const [origem]=await q("SELECT criado_em FROM at_chamados WHERE id=?",[id]);row.dados.cabecalho.abertura=origem?.criado_em;
 }
 if(foto!==null){
  if(!laudo || typeof foto!=="string" || !(row.dados.fotos||[]).some(id=>String(id)===foto))throw erro(404,"Foto indisponível.");
  const anexo=await arquivo(id,foto);
  if(!["image/jpeg","image/png"].includes(anexo.mime))throw erro(404,"Foto indisponível.");
  return res.type(anexo.mime).send(anexo.buffer);
 }
 if(visual && laudo){
  const url=chaveCliente ? origemPortal+urlDocumento(chaveCliente,row.id) : origemPortal+"/colaborador/api/assistencia-tecnica/chamados/"+id+"/documentos/"+row.id;
  const html=await laudoIlustrado(id,row,res.app.locals.portalPublicDir,url,arquivo,true);
  res.set("Content-Security-Policy","default-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  return res.type("html").send(html);
 }
 const bytes=await documento(id,row,res.app.locals.portalPublicDir,chave?origemPortal+urlDocumento(chave,row.id):null);
 const nome=[row.tipo,row.dados.cabecalho?.protocolo,row.numero||row.id].filter(Boolean).join("-");
 res.set("Content-Disposition",(baixar?"attachment":"inline")+'; filename="'+nome+'.pdf"').type("application/pdf").send(bytes);
}
const digest=token=>createHash("sha256").update(token).digest("hex");
export function criarAssistencia({chamarDigiSac}){
 const r=Router();prepararApi(r);
 montarCadastrosBling(r,wrap);
 r.get("/modelos-laudo/:tipo",wrap(async(req,res)=>{
  const tipo=req.params.tipo;if(!["recebimento","final"].includes(tipo))throw erro(404,"Modelo indisponível.");
  res.set("Content-Disposition",'inline; filename="modelo-'+tipo+'.pdf"').type("application/pdf").send(await modeloLaudo(tipo,res.app.locals.portalPublicDir));
 }));
 r.get("/configuracao/recebimento",wrap(async(_req,res)=>{
  const [row]=await q("SELECT dados FROM at_config WHERE chave='recebimento_opcoes'");
  const padrao={embalagem:["Embalagem adequada e intacta","Embalagem danificada","Sem embalagem"],estado:["Bom estado aparente","Danificado","Desgaste aparente"],avarias:["Sem avarias aparentes","Amassados","Trincas","Riscos","Corrosão","Vazamento","Sinais de intervenção"],acessorios:["Completos","Incompletos","Sem acessórios","Cabos danificados","Conexões danificadas"],check:["Conforme","Não conforme","Não aplicável","Não verificado"]};
  res.json({...padrao,...(row?json(row.dados):{})});
 }));
 r.put("/configuracao/recebimento",acao("configurar"),wrap(async(req,res)=>{
  const dados={};
  for(const k of ["embalagem","estado","avarias","acessorios","check"]){
   const v=req.body[k];if(!Array.isArray(v)||!v.length||v.length>40||v.some(x=>typeof x!=="string"||!x.trim()||x.trim().length>140))throw erro(400,"Informe opções válidas para "+k+".");
   dados[k]=[...new Set(v.map(x=>x.trim()).filter(x=>x!=="Outros, descreva"))];if(!dados[k].length)throw erro(400,"Informe pelo menos uma opção.");
  }
  await transaction(async db=>{await db("INSERT INTO at_config(chave,dados) VALUES('recebimento_opcoes',?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[JSON.stringify(dados)]);await auditar(req.usuario.id,"at_config_recebimento","Opções do laudo de recebimento",req.ip,db);});res.json(dados);
 }));
 r.get("/catalogo",wrap(async(req,res)=>res.json({camposChamado,operacoes,etapas,prioridades,canais,motivos,categoriasFoto,itensRecebimento,acoes:await acoesAssistencia(req.usuario)})));
 r.get("/lixeira",acao("excluir"),wrap(async(req,res)=>{
  const pagina=Math.max(1,Math.min(100000,Number(req.query.pagina)||1));if(!Number.isInteger(pagina))throw erro(400,"Página inválida.");
  const lista=await q("SELECT c.id,c.protocolo,c.empresa,c.status,l.excluido_em,l.autor,l.motivo FROM at_lixeira l JOIN at_chamados c ON c.id=l.chamado_id ORDER BY l.excluido_em DESC,c.id DESC LIMIT 51 OFFSET "+((pagina-1)*50));
  res.json({lista:lista.slice(0,50),mais:lista.length>50});
 }));
 r.get("/lixeira/historico",acao("excluir"),wrap(async(req,res)=>{
  const pagina=Math.max(1,Math.min(100000,Number(req.query.pagina)||1));if(!Number.isInteger(pagina))throw erro(400,"Página inválida.");
  const lista=await q("SELECT h.*,c.protocolo,c.empresa FROM at_lixeira_historico h JOIN at_chamados c ON c.id=h.chamado_id ORDER BY h.id DESC LIMIT 51 OFFSET "+((pagina-1)*50));
  res.json({lista:lista.slice(0,50),mais:lista.length>50});
 }));
 for(const [rota,restaurar] of [["/lixeira/excluir",false],["/lixeira/restaurar",true]])r.post(rota,acao("excluir"),wrap(async(req,res)=>res.json(await moverChamados(req.body.ids,restaurar,req.body.motivo,req.usuario,req.ip))));
 r.get("/chamados",wrap(async(req,res)=>{
  const atrasados=await chamadosAtrasados();
  const {where,params}=await filtrosPainel(req.query,atrasados);
  const pagina=Number(req.query.pagina||1);if(!Number.isInteger(pagina)||pagina<1||pagina>100000)throw erro(400,"Página inválida.");
  const [list,[count]]=await Promise.all([q("SELECT "+cols+",(SELECT a.id FROM at_anexos a LEFT JOIN at_fotos f ON f.anexo_id=a.id WHERE a.chamado_id=c.id AND a.mime LIKE 'image/%' AND NOT EXISTS(SELECT 1 FROM at_fotos_retiradas x WHERE x.anexo_id=a.id) ORDER BY COALESCE(f.principal,0) DESC,a.id LIMIT 1) capa FROM at_chamados c"+where+" ORDER BY c.id DESC LIMIT 5 OFFSET "+((pagina-1)*5),params),q("SELECT COUNT(*) total FROM at_chamados c"+where,params)]);
  const late=new Set(atrasados);res.json({lista:list.map(c=>({...c,atrasado:late.has(c.id)})),total:Number(count.total),pagina,tamanhoPagina:5});
 }));
 r.get("/indicadores",wrap(async(_req,res)=>{
  const [counts]=await q("SELECT COUNT(*) total,COALESCE(SUM(status NOT IN ('Concluído','Cancelado')),0) abertos,(SELECT COUNT(DISTINCT chamado_id) FROM at_registros r WHERE tipo='recebimento' AND DATE(criado_em)=CURRENT_DATE AND NOT EXISTS(SELECT 1 FROM at_lixeira l WHERE l.chamado_id=r.chamado_id)) hoje FROM at_chamados c WHERE NOT EXISTS(SELECT 1 FROM at_lixeira l WHERE l.chamado_id=c.id)");
  res.json({...counts,atraso:(await chamadosAtrasados()).length,etapas:await q("SELECT status,COUNT(*) total FROM at_chamados c WHERE NOT EXISTS(SELECT 1 FROM at_lixeira l WHERE l.chamado_id=c.id) GROUP BY status")});
 }));
 r.get("/exportar",acao("exportar"),wrap(async(req,res)=>{
  const {where,params}=await filtrosPainel(req.query);
  const headers=["Protocolo","Empresa","Série","Modelo","Status","Prioridade","Responsável"];
  if(["xlsx","pdf"].includes(req.query.formato)){
   const rows=await q("SELECT c.protocolo,c.empresa,c.serie,c.modelo,c.status,c.prioridade,c.responsavel FROM at_chamados c"+where+" ORDER BY c.id DESC LIMIT 5001",params);
   if(rows.length>5000)throw erro(422,"Restrinja os filtros para exportar até 5.000 chamados por arquivo.");
   if(req.query.formato==="xlsx")return res.attachment("assistencia-tecnica.xlsx").type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(workbook([headers,...rows.map(x=>Object.values(x))],"Assistência Técnica"));
   const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
   const chars=new Set(font.getCharacterSet());const safe=s=>Array.from(String(s)).map(c=>chars.has(c.codePointAt(0))?c:" ").join("");
   let page,y=0;
   function folha(){page=pdf.addPage([842,595]);page.drawText("Rodrinox Pro  |  Assistência Técnica",{x:28,y:560,size:19,font:bold});page.drawText("Relação de chamados  ·  "+rows.length+" registros",{x:28,y:539,size:11,font});y=509;}
   folha();for(const row of rows){
    const vals=[row.protocolo+"  ·  "+row.empresa,[row.modelo,row.serie,row.status,row.prioridade,row.responsavel].filter(Boolean).join("  |  ")];
    for(const [n,value] of vals.entries()){
     let line="";const f=n?font:bold;for(const ch of safe(value)){if(f.widthOfTextAtSize(line+ch,10)>783){if(y<40)folha();page.drawText(line,{x:28,y,font:f,size:10});y-=13;line="";}line+=ch;}
     if(y<40)folha();page.drawText(line,{x:28,y,font:f,size:10});y-=14;
    }y-=5;
   }return res.attachment("chamados-assistencia.pdf").type("pdf").send(Buffer.from(await pdf.save()));
  }
  const format=v=>{let s=String(v??"");if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  res.attachment("assistencia-tecnica.csv").type("text/csv; charset=utf-8");res.write("\uFEFFProtocolo;Empresa;Série;Modelo;Status;Prioridade;Responsável\r\n");
  let last=0;for(;;){
   const rows=await q("SELECT "+cols+" FROM at_chamados c"+where+(where?" AND ":" WHERE ")+"c.id>? ORDER BY c.id LIMIT 250",[...params,last]);
   if(!rows.length)break;
   for(const c of rows)res.write([c.protocolo,c.empresa,c.serie,c.modelo,c.status,c.prioridade,c.responsavel].map(format).join(";")+"\r\n");
   last=rows.at(-1).id;
  }res.end();
 }));
 r.post("/chamados",(req,res,next)=>{
  if(!req.is("multipart/form-data"))return next();
  return multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:8,fields:45,fieldSize:20000,parts:53}}).array("midias",8)(req,res,next);
 },(req,res,next)=>(req.body?.ticket?exigirConversa("protocolarConversa"):acao("criar"))(req,res,next),wrap(async(req,res)=>{
  const ticket=req.body.ticket;
  if(req.is("multipart/form-data")&&!["sim","nao"].includes(req.body.clienteEnviouMidia))throw erro(400,"Informe se o cliente enviou foto ou vídeo.");
  const vinculo=ticket?{ticket,contato:await verificarAtendimento(req,ticket,chamarDigiSac)}:null;
  res.status(201).json(await abrir(req.body,req.usuario,req.ip,vinculo,req.files||[]));
 }));
 r.get("/chamados/:id/fluxo",wrap(async(req,res)=>res.json(await consultarFluxo(req.params.id))));
 r.post("/chamados/:id/fluxo",acao("editar"),wrap(async(req,res)=>res.json(await operarFluxo(req.params.id,req.body,req.usuario,req.ip))));
 r.get("/chamados/:id",wrap(async(req,res)=>{
  const c=await buscar(req.params.id);
  const [registros,files,conversas]=await Promise.all([historico(c.id),anexos(c.id),q("SELECT ticket,contato,sincronizado_em FROM at_conversas WHERE chamado_id=?",[c.id])]);
  const acoes=await moduleActions(req.usuario,modulo);
  if(acoes.integrar){
   const ativos=await q("SELECT r.id,l.token FROM at_links_laudo l JOIN at_registros r ON r.id=l.registro_id WHERE r.chamado_id=? AND l.validade>NOW()",[c.id]);
   const links=new Map(ativos.map(x=>[x.id,origemPortal+urlDocumento(x.token,x.id)]));
   for(const reg of registros)if(links.has(reg.id))reg.linkLaudo=links.get(reg.id);
  }
  const [cfg]=await q("SELECT dados FROM at_config WHERE chave='sla'");res.json({...c,atrasado:(await chamadosAtrasados()).includes(c.id),prazos:prazosChamado({...c,entrada_etapa:registros.find(x=>x.dados.transicao?.status===c.status)?.criado_em||c.criado_em},cfg?json(cfg.dados):padraoSla),registros,anexos:files,conversas});
 }));
 r.put("/chamados/:id",acao("editar"),wrap(async(req,res)=>{await editar(req.params.id,req.body,req.usuario,req.ip);res.json({ok:true});}));
 r.post("/chamados/:id/registros",(req,res,next)=>{
  const t=req.body?.tipo;if(t!=="etapa"&&!Object.hasOwn(operacoes,t))return res.status(400).json({erro:"Tipo de registro inválido."});
  acao(operacoes[t]?.acao||"editar")(req,res,next);
 },wrap(async(req,res)=>{
  if(req.body?.tipo==="final"||req.body?.tipo==="expedicao"||(req.body?.tipo==="etapa"&&req.body?.dados?.status==="Concluído"))
   await validarConclusaoFluxo(req.params.id);
  return res.status(201).json(await registrar(req.params.id,req.body,req.usuario,req.ip));
 }));
 r.post("/chamados/:id/previa",acao("laudos"),wrap(async(req,res)=>{
  if(!["recebimento","final"].includes(req.body.tipo))throw erro(400,"Tipo de laudo inválido.");
  const reg=await registrar(req.params.id,req.body,req.usuario,req.ip,true);
  res.type("application/pdf").send(await documento(req.params.id,reg,res.app.locals.portalPublicDir,null));
 }));
 r.delete("/chamados/:id/anexos/:anexo",acao("excluir"),wrap(async(req,res)=>{
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   const [foto]=await db("SELECT id,nome FROM at_anexos WHERE id=? AND chamado_id=? AND mime LIKE 'image/%'",[req.params.anexo,c.id]);
   if(!foto)throw erro(404,"Foto indisponível.");
   const result=await db("INSERT IGNORE INTO at_fotos_retiradas(anexo_id,usuario_id) VALUES(?,?)",[foto.id,req.usuario.id]);
   if(result.affectedRows){await evento(db,c.id,"foto_retirada",{nome:foto.nome},req.usuario);await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[c.id]);}
  });res.sendStatus(204);
 }));
 r.post("/chamados/:id/anexos",acao("editar"),upload,wrap(async(req,res)=>res.status(201).json(await anexar(req.params.id,req.file,req.body,req.usuario))));
 r.put("/chamados/:id/galeria",acao("editar"),wrap(async(req,res)=>{
  const {fotos,versao}=req.body;if(!Array.isArray(fotos)||fotos.length>250||new Set(fotos.map(f=>f.id)).size!==fotos.length||fotos.filter(f=>f.principal).length>1)throw erro(400,"Seleção inválida.");
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   if(c.versao!==versao)throw erro(409,"O protocolo foi atualizado. Reabra a galeria.");
   const ids=await db("SELECT id FROM at_anexos WHERE chamado_id=? AND mime LIKE 'image/%' AND NOT EXISTS(SELECT 1 FROM at_fotos_retiradas x WHERE x.anexo_id=at_anexos.id)",[c.id]);
   if(fotos.length!==ids.length||!fotos.every(f=>ids.some(i=>i.id===f.id)&&categoriasFoto.includes(f.categoria)))throw erro(400,"As fotos devem pertencer a este protocolo.");
   for(const [ordem,f] of fotos.entries())await db("INSERT INTO at_fotos(anexo_id,ordem,principal,categoria,legenda) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE ordem=VALUES(ordem),principal=VALUES(principal),categoria=VALUES(categoria),legenda=VALUES(legenda)",[f.id,ordem,f.principal?1:0,f.categoria,texto(f.legenda,400)]);
   await evento(db,c.id,"galeria",{ordem:fotos.map(f=>f.id)},req.usuario);await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[c.id]);
  });res.json({ok:true});
 }));
 r.get("/chamados/:id/anexos/:anexo",wrap(async(req,res)=>{
  if(req.query.miniatura==="1"){
   const bytes=await miniatura(req.params.id,req.params.anexo);
   if(!bytes)throw erro(404,"Miniatura indisponível.");
   return res.type("image/webp").send(bytes);
  }
  const f=await arquivo(req.params.id,req.params.anexo);
  const visual=req.query.visual==="1"&&(f.mime==="application/pdf"||f.mime.startsWith("video/")||f.mime.startsWith("audio/"));
  if(req.query.baixar==="1"||(!visual&&!f.mime.startsWith("image/")))res.attachment(f.nome);
  res.type(f.mime).set("X-Content-Type-Options","nosniff").send(f.buffer);
 }));
 r.get("/chamados/:id/documentos/:reg/capa.webp",wrap(async(req,res)=>{
  const [reg]=await q("SELECT id,numero,tipo,dados,criado_em,autor FROM at_registros WHERE id=? AND chamado_id=? AND tipo IN ('recebimento','final')",[req.params.reg,req.params.id]);
  if(!reg)throw erro(404,"Laudo indisponível.");
  reg.dados=json(reg.dados);
  const bytes=await miniaturaLaudo(req.params.id,reg,res.app.locals.portalPublicDir);
  res.type("image/webp").send(bytes);
 }));
 r.get("/chamados/:id/documentos/:reg",wrap(async(req,res)=>emitir(req.params.id,req.params.reg,res,req.query.baixar==="1",null,req.query.html==="1",req.query.foto??null,(await moduleActions(req.usuario,modulo)).integrar)));
 r.get("/agenda",wrap(async(req,res)=>{
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.mes||""))throw erro(400,"Selecione um mês.");
  const rows=await q("SELECT c.id chamado_id,c.empresa,c.protocolo,r.autor,r.dados FROM at_registros r JOIN at_chamados c ON c.id=r.chamado_id WHERE r.tipo='visita' AND JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.data')) LIKE ? ORDER BY JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.data')),JSON_UNQUOTE(JSON_EXTRACT(r.dados,'$.hora'))",[req.query.mes+"%"]);res.json(rows.map(x=>({...x,dados:json(x.dados)})));
 }));
 r.get("/artigos",wrap(async(req,res)=>{const termo="%"+texto(req.query.q,160)+"%";res.json(await q("SELECT * FROM at_artigos WHERE titulo LIKE ? OR modelo LIKE ? OR texto LIKE ? ORDER BY criado_em DESC LIMIT 100",[termo,termo,termo]));}));
 r.post("/artigos",acao("configurar"),wrap(async(req,res)=>{
  const {titulo,modelo,texto:conteudo}=req.body;
  await transaction(async db=>{await db("INSERT INTO at_artigos(titulo,modelo,texto,autor) VALUES(?,?,?,?)",[texto(titulo,180,true),texto(modelo,160),texto(conteudo,12000,true),req.usuario.nome]);await auditar(req.usuario.id,"at_publicou_artigo",titulo,req.ip,db);});
  res.status(201).json({ok:true});
 }));
 r.post("/chamados/:id/documentos/:reg/link",acao("integrar"),wrap(async(req,res)=>{
  const chave=randomBytes(32).toString("hex");
  const url=await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   const [doc]=await db("SELECT id FROM at_registros WHERE id=? AND chamado_id=? AND tipo IN ('recebimento','final')",[req.params.reg,c.id]);
   if(!doc)throw erro(404,"Laudo indisponível neste protocolo.");
   await db("INSERT INTO at_links_laudo(registro_id,token,validade) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 7 DAY)) ON DUPLICATE KEY UPDATE token=VALUES(token),validade=VALUES(validade)",[doc.id,chave]);
   await auditar(req.usuario.id,"at_link_laudo",c.protocolo+" / "+doc.id,req.ip,db);
   return urlDocumento(chave,doc.id);
  });
  res.json({url});
 }));
 r.delete("/chamados/:id/documentos/:reg/link",acao("integrar"),wrap(async(req,res)=>{
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   const [doc]=await db("SELECT id FROM at_registros WHERE id=? AND chamado_id=? AND tipo IN ('recebimento','final')",[req.params.reg,c.id]);
   if(!doc)throw erro(404,"Laudo indisponível.");
   await db("DELETE FROM at_links_laudo WHERE registro_id=?",[doc.id]);
   await auditar(req.usuario.id,"at_revogou_link_laudo",c.protocolo+" / "+doc.id,req.ip,db);
  });res.sendStatus(204);
 }));
 r.post("/chamados/:id/documentos/:reg/email",acao("integrar"),wrap(rotaEnviarLaudo(urlDocumento)));
 r.get("/chamados/:id/acesso-cliente",acao("integrar"),wrap(async(req,res)=>{
  const c=await buscar(req.params.id);
  const [row]=await q("SELECT token FROM at_acesso_unico WHERE chamado_id=? AND revogado_em IS NULL",[c.id]);
  if(!row)return res.json({ativo:false,documentos:[]});
  const docs=await q("SELECT registro_id FROM at_acesso_documentos WHERE token=?",[digest(row.token)]);
  res.json({ativo:true,url:"/colaborador/suporte#"+row.token,documentos:docs.map(x=>Number(x.registro_id))});
 }));
 r.post("/chamados/:id/acesso-cliente",acao("integrar"),wrap(async(req,res)=>{
  const url=await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   const docs=req.body?.documentos;
   if(docs!==undefined&&(!Array.isArray(docs)||docs.length>100||docs.some(x=>!Number.isSafeInteger(x)||x<=0)))throw erro(400,"Seleção de documentos inválida.");
   let [link]=await db("SELECT token,revogado_em FROM at_acesso_unico WHERE chamado_id=? FOR UPDATE",[c.id]);
   let token=link&&!link.revogado_em?link.token:null;
   if(!token){
    // Reutiliza a credencial do primeiro laudo, se ela já foi entregue ao cliente.
    const [first]=await db("SELECT l.token FROM at_links_laudo l JOIN at_registros r ON r.id=l.registro_id WHERE r.chamado_id=? ORDER BY r.id LIMIT 1",[c.id]);
    token=!link&&first?.token||randomBytes(32).toString("hex");
    if(link)await db("UPDATE at_acesso_unico SET token=?,revogado_em=NULL WHERE chamado_id=?",[token,c.id]);
    else await db("INSERT INTO at_acesso_unico(chamado_id,token) VALUES(?,?)",[c.id,token]);
   }
   await db("INSERT INTO at_acessos_cliente(token,chamado_id,validade) VALUES(?,?,DATE_ADD(NOW(), INTERVAL 10 YEAR)) ON DUPLICATE KEY UPDATE validade=VALUES(validade)",[digest(token),c.id]);
   // Mantém válido o primeiro link histórico do laudo, sem gerar uma nova credencial.
   await db("UPDATE at_links_laudo l JOIN at_registros r ON r.id=l.registro_id SET l.validade=DATE_ADD(NOW(), INTERVAL 10 YEAR) WHERE r.chamado_id=? AND l.token=?",[c.id,token]);
   if(docs!==undefined){
    const allowed=[...new Set(docs)];
    for(const id of allowed){
     const [doc]=await db("SELECT id FROM at_registros WHERE id=? AND chamado_id=? AND tipo IN ('orcamento','garantia')",[id,c.id]);
     if(!doc)throw erro(400,"Selecione documentos autorizados deste chamado.");
    }
    await db("DELETE FROM at_acesso_documentos WHERE token=?",[digest(token)]);
    for(const id of allowed)await db("INSERT INTO at_acesso_documentos(token,registro_id) VALUES(?,?)",[digest(token),id]);
   }
   await auditar(req.usuario.id,"at_link_unico",c.protocolo,req.ip,db);
   return "/colaborador/suporte#"+token;
  });
  res.json({ativo:true,url});
 }));
 r.delete("/chamados/:id/acesso-cliente",acao("integrar"),wrap(async(req,res)=>{
  await transaction(async db=>{
   const c=await buscar(req.params.id,db,true);
   const [row]=await db("SELECT token FROM at_acesso_unico WHERE chamado_id=? AND revogado_em IS NULL FOR UPDATE",[c.id]);
   if(!row)return;
   await db("UPDATE at_acesso_unico SET revogado_em=NOW() WHERE chamado_id=?",[c.id]);
   await db("DELETE FROM at_acessos_cliente WHERE token=?",[digest(row.token)]);
   await db("UPDATE at_links_laudo l JOIN at_registros r ON r.id=l.registro_id SET l.validade=NOW() WHERE r.chamado_id=? AND l.token=?",[c.id,row.token]);
   await auditar(req.usuario.id,"at_revogou_link_unico",c.protocolo,req.ip,db);
  });
  res.sendStatus(204);
 }));
 r.get("/integracoes",wrap(async(req,res)=>res.json({digisac:!!(process.env.DIGISAC_API_TOKEN&&process.env.DIGISAC_API_BASE_URL),atendimento:await podeAcessarMenu(req.usuario,"atendimento"),vinculos:(await q("SELECT COUNT(*) total,MAX(sincronizado_em) ultima FROM at_conversas"))[0]})));
 montarOperacional(r,{wrap,acao});
 montarNotificacoes(r,{wrap,acao});
 montarDigiSac(r,{chamarDigiSac,wrap,acao,atenderConversa:exigirConversa("atenderConversa")});
 return terminar(r);
}
export const clienteAssistencia=Router();
clienteAssistencia.use(rateLimit({windowMs:60000,limit:40,standardHeaders:true,legacyHeaders:false,message:{erro:"Aguarde um minuto e tente novamente."}}));
clienteAssistencia.get("/laudos/:reg/:assinatura",wrap(async(req,res)=>{
 res.set({"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"});
 if(!/^[1-9]\d{0,16}$/.test(req.params.reg)||!/^([a-f0-9]{64})$/.test(req.params.assinatura))throw erro(404,"Documento indisponível.");
 await preparar();
 const assinatura=Buffer.from(req.params.assinatura,"hex");
 const grant=(await acessosAoDocumento(req.params.reg)).find(a=>timingSafeEqual(assinatura,Buffer.from(assinaturaDocumento(a.token,req.params.reg),"hex")));
 if(!grant)throw erro(404,"Documento indisponível. Solicite um link vigente à assistência.");
 if(req.query.baixar!=="1"&&req.query.foto==null){
  const [unico]=await q("SELECT token FROM at_acesso_unico WHERE chamado_id=? AND revogado_em IS NULL",[grant.chamado_id]);
  if(unico?.token===grant.token)return res.redirect(302,"/colaborador/suporte#"+grant.token);
 }
 await emitir(grant.chamado_id,req.params.reg,res,req.query.baixar==="1",grant.token,req.query.baixar!=="1",req.query.foto??null);
}));
clienteAssistencia.use(wrap(async(req,res,next)=>{
 res.set("Cache-Control","private, no-store");
 const token=(req.get("Authorization")||"").replace(/^Bearer /,"");
 if(!/^[a-f0-9]{64}$/.test(token))throw erro(401,"Use o link de acesso enviado pela assistência.");
 await preparar();const [row]=await q("SELECT chamado_id FROM at_acessos_cliente WHERE token=? AND validade>NOW()",[digest(token)]);
 if(!row)throw erro(401,"O link de acesso expirou ou foi substituído.");req.chamadoCliente=row.chamado_id;req.chaveCliente=digest(token);next();
}));
async function relatorioCliente(id,tokenHash){
 const c=await buscar(id),events=await historico(c.id);
 const autorizados=new Set((await q("SELECT registro_id FROM at_acesso_documentos WHERE token=?",[tokenHash])).map(x=>Number(x.registro_id)));
 const budget=events.find(e=>e.tipo==="orcamento"&&autorizados.has(Number(e.id)));
 const os=await q("SELECT id,fase FROM of_os WHERE chamado=? AND excluida_em IS NULL ORDER BY id",[c.id]);
 const consolidado=consolidarAtendimento(c,events,os,{orcamento:!!budget});
 return {c,events,consolidado,budget};
}
clienteAssistencia.get("/",wrap(async(req,res)=>{
 const {c,events,consolidado,budget}=await relatorioCliente(req.chamadoCliente,req.chaveCliente);
 res.json({protocolo:c.protocolo,modelo:c.modelo,serie:c.serie,status:c.status,versao:c.versao,
  atualizadoEm:consolidado.atualizadoEm,relatorio:consolidado,
  laudo:{titulo:"Laudo consolidado",url:"/colaborador/api/suporte-cliente/laudo-unico"},
  documentos:budget?[{id:budget.id,tipo:"orcamento",numero:budget.numero,nome:"Orçamento autorizado"}]:[],
  avaliado:events.some(e=>e.tipo==="satisfacao")});
}));
clienteAssistencia.get("/laudo-unico",wrap(async(req,res)=>{
 const {consolidado}=await relatorioCliente(req.chamadoCliente,req.chaveCliente);
 const bytes=await gerarLaudoUnico(consolidado,id=>arquivo(req.chamadoCliente,id));
 res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Disposition":(req.query.baixar==="1"?"attachment":"inline")+'; filename="Laudo-'+consolidado.protocolo+'.pdf"'}).type("application/pdf").send(bytes);
}));
clienteAssistencia.get("/fotos/:id",wrap(async(req,res)=>{
 const {consolidado}=await relatorioCliente(req.chamadoCliente,req.chaveCliente);
 const id=Number(req.params.id);
 if(!consolidado.fotos.includes(id))throw erro(404,"Fotografia não liberada.");
 const foto=await arquivo(req.chamadoCliente,id);
 if(!["image/jpeg","image/png"].includes(foto.mime))throw erro(404,"Imagem indisponível.");
 res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}).type(foto.mime).send(foto.buffer);
}));
// O vídeo somente é acessível com o token do chamado e se estiver
// vinculado à avaliação vigente. Não cria URLs públicas permanentes.
clienteAssistencia.get("/videos/:id",wrap(async(req,res)=>{
 const {consolidado}=await relatorioCliente(req.chamadoCliente,req.chaveCliente);
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||!(consolidado.videos||[]).some(v=>v.id===id))
  throw erro(404,"Vídeo não liberado neste atendimento.");
 const video=await arquivo(req.chamadoCliente,id);
 if(!["video/mp4","video/webm"].includes(video.mime))throw erro(404,"Vídeo indisponível.");
 res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
  "Content-Disposition":"inline","Content-Security-Policy":"default-src 'none'",
  "Accept-Ranges":"none"}).type(video.mime).send(video.buffer);
}));
clienteAssistencia.get("/documentos/:reg",wrap(async(req,res)=>{
 const [doc]=await q("SELECT r.tipo FROM at_registros r JOIN at_acesso_documentos a ON a.registro_id=r.id WHERE r.id=? AND r.chamado_id=? AND a.token=?",[req.params.reg,req.chamadoCliente,req.chaveCliente]);
 if(!["orcamento","garantia"].includes(doc?.tipo))throw erro(404,"Documento indisponível.");
 await emitir(req.chamadoCliente,req.params.reg,res,req.query.baixar==="1",req.chaveCliente);
}));
clienteAssistencia.post("/chamados",wrap(async(req,res)=>{
 const origem=await buscar(req.chamadoCliente);
 const c=origem.dados;
 const h=digest(req.chaveCliente+":"+uuid(req.body.chave));const chave=[h.slice(0,8),h.slice(8,12),"4"+h.slice(13,16),"8"+h.slice(17,20),h.slice(20,32)].join("-");
 const payload={chave,empresa:c.empresa,documento:c.documento,solicitante:c.solicitante,telefone:c.telefone,email:c.email,local:c.local,serie:req.body.serie,modelo:req.body.modelo,problema:req.body.problema,origem:"Portal",motivo:"Defeito técnico",prioridade:"Normal"};
 const novo=await abrir(payload,{id:0,nome:"Portal do cliente"},req.ip);
 const copia=await buscar(novo.id);
 if(copia.dados.empresa!==c.empresa||copia.dados.documento!==c.documento||copia.dados.solicitante!==c.solicitante)throw erro(409,"Operação já utilizada. Reinicie o formulário.");
 const token=randomBytes(32).toString("hex");
 await transaction(async db=>{
  await db("INSERT INTO at_acesso_unico(chamado_id,token) VALUES(?,?)",[novo.id,token]);
  await db("INSERT INTO at_acessos_cliente(token,chamado_id,validade) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 10 YEAR))",[digest(token),novo.id]);
 });
 res.status(201).json({protocolo:novo.protocolo,url:"/colaborador/suporte#"+token});
}));
clienteAssistencia.post("/respostas",wrap(async(req,res)=>{
 const c=await buscar(req.chamadoCliente),autor={id:null,nome:"Cliente • "+c.dados.solicitante};
 if(req.body.tipo==="satisfacao"&&c.status!=="Concluído")throw erro(422,"O atendimento deve estar concluído para avaliação.");
 if(!["aprovacao","satisfacao","resposta"].includes(req.body.tipo))throw erro(400,"Operação inválida.");
 if(req.body.tipo==="resposta"){
  await transaction(async db=>{await buscar(c.id,db,true);await evento(db,c.id,"resposta",{texto:texto(req.body.texto,1800,true)},autor);await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[c.id]);});
 }else{
  if(req.body.tipo==="aprovacao"){
   const [doc]=await q("SELECT r.id FROM at_registros r JOIN at_acesso_documentos a ON a.registro_id=r.id WHERE a.token=? AND r.chamado_id=? AND r.numero=? AND r.tipo='orcamento'",[req.chaveCliente,c.id,req.body.dados?.orcamento||""]);
   if(!doc)throw erro(403,"Orçamento não liberado para este acesso.");
  }
  if(req.body.tipo==="aprovacao")req.body.dados={...req.body.dados,evidencia:"Decisão registrada pelo link privativo do protocolo."};
  await registrar(c.id,req.body,autor,req.ip);
 }
 res.json({ok:true});
}));
clienteAssistencia.post("/anexos",upload,wrap(async(req,res)=>{const c=await buscar(req.chamadoCliente);res.status(201).json(await anexar(c.id,req.file,{categoria:"Documento",legenda:req.body.legenda||""},{nome:"Cliente • "+c.dados.solicitante}));}));
terminar(clienteAssistencia);
