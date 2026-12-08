import { q, transaction, auditar } from "../db.js";
import { identidadeDigiSac } from "../digisac-identidade.js";
import { erro, json, texto } from "./modelo.js";

export const modelosPadrao = {
 abertura: ["Protocolo aberto", "Olá, [nome]. Seu chamado [protocolo] foi aberto na Assistência Técnica Rodrinox Pro."],
 recebido: ["Atendimento recebido", "Recebemos sua solicitação referente ao protocolo [protocolo]."],
 serie: ["Solicitação de série", "Para identificar a máquina do protocolo [protocolo], envie uma foto legível da placa com o número de série."],
 fotos: ["Solicitação de fotografias", "Envie fotos da máquina, da placa, do defeito e do painel para o protocolo [protocolo]."],
 recebimento: ["Equipamento recebido", "Recebemos o equipamento do protocolo [protocolo]. A equipe vai avaliar as condições de chegada."],
 diagnostico: ["Diagnóstico concluído", "O diagnóstico do protocolo [protocolo] está disponível. Nossa equipe dará continuidade ao atendimento."],
 garantiaSim: ["Garantia aprovada", "A equipe aprovou a garantia do protocolo [protocolo]."],
 garantiaNao: ["Garantia recusada", "A equipe concluiu a análise de garantia do protocolo [protocolo]. Entre em contato para consultar o parecer."],
 orcamento: ["Orçamento disponível", "O orçamento do protocolo [protocolo] está disponível para consulta."],
 aprovacao: ["Aguardando aprovação", "O protocolo [protocolo] aguarda sua decisão sobre o orçamento."],
 manutencao: ["Manutenção iniciada", "A equipe iniciou a manutenção do equipamento [modelo], protocolo [protocolo]."],
 pecas: ["Aguardando peças", "O protocolo [protocolo] aguarda os componentes necessários ao serviço."],
 final: ["Reparo concluído", "O laudo final do equipamento [modelo], protocolo [protocolo], foi emitido."],
 expedicao: ["Equipamento expedido", "A expedição do equipamento do protocolo [protocolo] foi registrada."],
 encerrado: ["Chamado encerrado", "A Assistência Técnica encerrou o protocolo [protocolo]."],
 satisfacao: ["Pesquisa de satisfação", "Como foi o atendimento do protocolo [protocolo]? Você pode avaliá-lo pelo link de acompanhamento enviado pela equipe."]
};
export function renderizarModelo(modelo, c) {
 const valores={nome:c.solicitante,protocolo:c.protocolo,modelo:c.modelo,serie:c.serie};
 return modelo.replace(/\[(nome|protocolo|modelo|serie)\]/g,(_,k)=>valores[k]||"—");
}
async function modelos(db) {
 const [row]=await db("SELECT dados FROM at_config WHERE chave='notificacoes'");
 const cfg=row?json(row.dados):{};
 return Object.fromEntries(Object.entries(modelosPadrao).map(([k,[nome,mensagem]])=>[k,{nome,ativo:cfg[k]?.ativo===true,mensagem:cfg[k]?.mensagem||mensagem}]));
}
export function avisosEvento(tipo,d) {
 if(tipo==="abertura")return ["abertura"];
 if(["recebimento","diagnostico","orcamento","final","expedicao"].includes(tipo))return [tipo];
 if(tipo==="atividade"&&d.estado==="Iniciar")return ["manutencao"];
 if(tipo==="garantia")return d.resultado==="Aprovada"?["garantiaSim"]:d.resultado==="Recusada"?["garantiaNao"]:[];
 if(tipo!=="etapa")return [];
 return ({"Chamado recebido":["recebido"],"Identificação pendente":["serie"],"Aguardando cliente":["fotos"],"Aguardando aprovação":["aprovacao"],"Aguardando peças":["pecas"],"Concluído":["encerrado","satisfacao"]})[d.status]||[];
}
export async function enfileirar(db,id,registro,tipo,d) {
 const eventos=avisosEvento(tipo,d);
 if(!eventos.length)return;
 const regras=await modelos(db);
 const ativas=eventos.filter(k=>regras[k].ativo);
 if(!ativas.length)return;
 // A case with multiple customer conversations needs an explicit destination selection.
 const links=await db("SELECT ticket,contato FROM at_conversas WHERE chamado_id=? LIMIT 2",[id]);
 if(links.length!==1)return;
 const [row]=await db("SELECT protocolo,dados FROM at_chamados WHERE id=?",[id]);
 for(const chave of ativas){
  const mensagem=renderizarModelo(regras[chave].mensagem,{...json(row.dados),protocolo:row.protocolo});
  await db("INSERT INTO at_notificacoes(registro_id,modelo,ticket,contato,mensagem) VALUES(?,?,?,?,?)",[registro,chave,links[0].ticket,links[0].contato,mensagem]);
 }
}
const entradas=p=>Array.isArray(p)?p:[p?.data,p?.rows,p?.items,p?.results].find(Array.isArray)||[];
export async function enviarNotificacoes(api,identidade=identidadeDigiSac()){
 if(!identidade.valida||!identidade.corporativa)return;
 const fila=await q("SELECT * FROM at_notificacoes WHERE estado='Pendente' ORDER BY id LIMIT 12");
 for(const item of fila){
  // A single worker claims the message. Ambiguous deliveries are never retried automatically.
  const lock=await q("UPDATE at_notificacoes SET estado='Conferir envio' WHERE id=? AND estado='Pendente'",[item.id]);
  if(!lock.affectedRows)continue;
  try{
   const cfg=await modelos(q);
   if(!cfg[item.modelo]?.ativo){await q("UPDATE at_notificacoes SET estado='Desativada' WHERE id=?",[item.id]);continue;}
   const tick=entradas(await api("/tickets?"+new URLSearchParams({query:JSON.stringify({where:{id:item.ticket},perPage:1})}))).find(t=>t.id===item.ticket);
   if(!tick||tick.isOpen!==true||String(tick.contactId||tick.contact?.id)!==item.contato){await q("UPDATE at_notificacoes SET estado='Conferir destinatário' WHERE id=?",[item.id]);continue;}
   const result=await api("/messages","POST",{text:item.mensagem,type:"chat",contactId:item.contato,userId:identidade.id,origin:"user"});
   const externo=result?.id||result?.data?.id;
   if(externo)await q("UPDATE at_notificacoes SET estado='Enviada',externo=? WHERE id=?",[String(externo).slice(0,100),item.id]);
  }catch{/* The manager can inspect the provider history before authorizing any further action. */}
 }
}
export function montarNotificacoes(r,{wrap,acao}){
 r.get("/notificacoes",acao("configurar"),wrap(async(_req,res)=>{
  const regras=await modelos(q),fila=await q("SELECT n.id,n.modelo,n.estado,n.criado_em,c.protocolo FROM at_notificacoes n JOIN at_registros r ON r.id=n.registro_id JOIN at_chamados c ON c.id=r.chamado_id ORDER BY n.id DESC LIMIT 60");
  res.json({regras,fila});
 }));
 r.put("/notificacoes/:modelo",acao("configurar"),wrap(async(req,res)=>{
  const k=req.params.modelo;
  if(!Object.hasOwn(modelosPadrao,k)||typeof req.body.ativo!=="boolean")throw erro(400,"Modelo inválido.");
  const mensagem=texto(req.body.mensagem,1200,true);
  if(/\[[^\]]*\]/.test(mensagem.replace(/\[(nome|protocolo|modelo|serie)\]/g,"")))throw erro(400,"Use apenas os campos nome, protocolo, modelo e serie entre colchetes.");
  await transaction(async db=>{
   await db("INSERT INTO at_config(chave,dados) VALUES('notificacoes','{}') ON DUPLICATE KEY UPDATE chave=VALUES(chave)");
   const [row]=await db("SELECT dados FROM at_config WHERE chave='notificacoes' FOR UPDATE");
   const cfg=json(row.dados);cfg[k]={ativo:req.body.ativo,mensagem};
   await db("UPDATE at_config SET dados=? WHERE chave='notificacoes'",[JSON.stringify(cfg)]);
   await auditar(req.usuario.id,"at_modelo_notificacao",k+" "+(req.body.ativo?"ativo":"inativo"),req.ip,db);
  });res.json({ok:true});
 }));
}
