import {randomUUID} from "node:crypto";
import {q,transaction,auditar} from "../db.js";
import {buscar,historico,evento} from "./repositorio.js";
import {erro,texto} from "./modelo.js";
export const etapasFluxo=["Chamado","Recebimento","Avaliação","Testes","Ordem de Serviço","Finalização"];
const finalOs=o=>["Concluída","Entregue"].includes(o.fase)&&!o.excluida_em;
const pronta=e=>e.status==="Concluída";
const estado=rs=>rs.find(r=>r.tipo==="fluxo_at"&&r.dados?.roteiro)?.dados?.roteiro || {versao:0,etapas:[],sequencial:true,iniciado:false};
const osVinculadas=(db,id)=>db("SELECT id,fase,espera,excluida_em FROM of_os WHERE chamado=? ORDER BY id",[id]);
const precondicoes=(rs)=>({recebido:rs.some(r=>r.tipo==="recebimento"),avaliado:rs.some(r=>r.tipo==="diagnostico")});
export async function consultarFluxo(id,db=q){
 const c=await buscar(id,db),rs=await historico(c.id,db),oss=await osVinculadas(db,c.id),roteiro=estado(rs),base=precondicoes(rs);
 const testes=roteiro.etapas.length>0&&roteiro.etapas.every(pronta),osOk=oss.every(finalOs),final=rs.some(r=>r.tipo==="final");
 const marcos=[true,base.recebido,base.avaliado,testes,osOk,final];
 return {protocolo:c.protocolo,status:c.status,versao:c.versao,roteiro:{...roteiro,progresso:roteiro.etapas.length?Math.round(100*roteiro.etapas.filter(pronta).length/roteiro.etapas.length):0},etapas:etapasFluxo.map((nome,i)=>({nome,concluida:marcos[i]})),recebido:base.recebido,avaliado:base.avaliado,testesConcluidos:testes,osConcluidas:osOk,podeFinalizar:marcos.every(Boolean),os:oss.map(o=>({id:o.id,fase:o.fase,concluida:finalOs(o),excluida:!!o.excluida_em}))};
}
function configurar(input,anterior){
 if(!Array.isArray(input.etapas)||input.etapas.length>40||typeof input.sequencial!=="boolean")throw erro(422,"Roteiro inválido.");
 const antigos=new Map(anterior.etapas.map(e=>[e.id,e])),ids=new Set(),nomes=new Set();
 const etapas=input.etapas.map(x=>{
  const antigo=x.id?antigos.get(x.id):null;
  if(x.id&&!antigo)throw erro(409,"Atualize o roteiro.");
  const nome=texto(x.nome,100,true),key=nome.toLocaleLowerCase("pt-BR"),id=antigo?.id||randomUUID();
  if(ids.has(id)||nomes.has(key))throw erro(422,"Etapas duplicadas.");ids.add(id);nomes.add(key);
  if(!Array.isArray(x.checklist)||x.checklist.length>60)throw erro(422,"Checklist inválido.");
  const checklist=x.checklist.map((p,i)=>{
   const old=antigo?.checklist?.[i];
   if(old?.feito&&(old.nome!==p.nome||old.obrigatorio!==(p.obrigatorio!==false)))throw erro(409,"Item realizado não pode ser modificado.");
   return {...old,nome:texto(p.nome,180,true),obrigatorio:p.obrigatorio!==false,feito:!!old?.feito};
  });
  if(antigo?.historico?.length&&(nome!==antigo.nome||JSON.stringify(checklist.map(c=>c.nome))!==JSON.stringify(antigo.checklist.map(c=>c.nome))))throw erro(409,"Preserve etapas iniciadas.");
  const minutos=Number(x.previstoMinutos||0);if(!Number.isFinite(minutos)||minutos<0||minutos>100000)throw erro(422,"Tempo inválido.");
  return {...antigo,id,nome,descricao:texto(x.descricao||"",1500),previstoMinutos:minutos,responsavel:texto(x.responsavel||"",140),fotoObrigatoria:x.fotoObrigatoria===true,checklist,status:antigo?.status||"Pendente",historico:antigo?.historico||[]};
 });
 if(anterior.etapas.some(e=>!ids.has(e.id)&&e.historico.length))throw erro(409,"Não remova etapas executadas.");
 if(input.sequencial&&etapas.some((e,i)=>["Em execução","Pausada"].includes(e.status)&&etapas.slice(0,i).some(p=>!pronta(p))))throw erro(409,"Finalize etapas anteriores.");
 return {...anterior,etapas,sequencial:input.sequencial,iniciado:true};
}
export async function operarFluxo(id,input,user,ip){
 if(!input||!["configurar","executar"].includes(input.acao)||!/^[0-9a-f-]{36}$/i.test(input.chave||""))throw erro(422,"Operação inválida.");
 return transaction(async db=>{
  const c=await buscar(id,db,true),rs=await historico(id,db);
  if(rs.some(r=>r.tipo==="fluxo_at"&&r.dados?.chave===input.chave))return {ok:true,repetido:true};
  if(["Concluído","Cancelado"].includes(c.status))throw erro(409,"Reabra o chamado.");
  if(Number(c.versao)!==Number(input.versao))throw erro(409,"O chamado mudou. Atualize.");
  const pre=precondicoes(rs);if(!pre.recebido||!pre.avaliado)throw erro(409,"Registre recebimento e diagnóstico antes de executar os testes.");
  const anterior=estado(rs),oss=await osVinculadas(db,id);let novo,acao;
  if(input.acao==="configurar"){
   if(oss.some(finalOs))throw erro(409,"Roteiro não pode mudar após OS concluída.");
   novo=configurar(input,anterior);acao="Configurar roteiro";
  }else{
   const e=anterior.etapas.find(e=>e.id===input.etapaId);
   if(!e)throw erro(404,"Teste não encontrado.");
   const permitidos={Pendente:["Iniciar"],"Em execução":["Pausar","Concluir"],Pausada:["Retomar"]};
   if(!permitidos[e.status]?.includes(input.comando))throw erro(409,"Transição inválida.");
   const i=anterior.etapas.indexOf(e);
   if(anterior.sequencial&&["Iniciar","Retomar","Concluir"].includes(input.comando)&&anterior.etapas.slice(0,i).some(x=>!pronta(x)))throw erro(409,"Conclua os testes anteriores.");
   if(input.checklist!==undefined){
    if(!Array.isArray(input.checklist)||input.checklist.length!==e.checklist.length||input.checklist.some(x=>typeof x!=="boolean"))throw erro(422,"Checklist inválido.");
    e.checklist.forEach((p,j)=>{if(p.feito!==input.checklist[j]){p.feito=input.checklist[j];p.autor=user.nome;p.em=new Date().toISOString();}});
   }
   const observacao=texto(input.observacao||"",1500,input.comando==="Pausar"),fotoId=input.fotoId?Number(input.fotoId):null;
   if(fotoId){const [f]=await db("SELECT id FROM at_anexos WHERE id=? AND chamado_id=? AND mime LIKE 'image/%'",[fotoId,id]);if(!f)throw erro(422,"Foto não pertence ao chamado.");}
   if(input.comando==="Concluir"&&e.checklist.some(x=>x.obrigatorio&&!x.feito))throw erro(409,"Complete o checklist.");
   if(input.comando==="Concluir"&&e.fotoObrigatoria&&!fotoId&&!e.historico.some(h=>h.fotoId))throw erro(409,"Anexe foto de evidência.");
   e.historico.push({acao:input.comando,em:new Date().toISOString(),autor:user.nome,observacao,fotoId});
   e.status={Iniciar:"Em execução",Retomar:"Em execução",Pausar:"Pausada",Concluir:"Concluída"}[input.comando];
   novo=anterior;acao=e.nome+": "+input.comando;
  }
  novo.versao=anterior.versao+1;
  await evento(db,id,"fluxo_at",{acao,roteiro:novo,chave:input.chave},user,input.chave);
  await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);
  await auditar(user.id||null,"at_fluxo",c.protocolo,ip,db);
  return {ok:true,versao:novo.versao};
 });
}
export async function validarConclusaoFluxo(id,db){
 const c=await consultarFluxo(id,db);
 if(!c.roteiro.iniciado)return; // chamados históricos permanecem compatíveis
 if(!c.recebido||!c.avaliado||!c.testesConcluidos||!c.osConcluidas)throw erro(409,"Conclua recebimento, diagnóstico, testes e as OS vinculadas antes da finalização.");
}
