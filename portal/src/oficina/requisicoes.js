import { falhar, natural, numero, decimal, texto } from "./base.js";
import { saldoMaterial, movimentar } from "./materiais.js";
import { avulso, operar } from "../industrial/producao.js";
import { carregar, salvar } from "../industrial/base.js";
import { aberto } from "../industrial/plano.js";
const exigir=(v,m)=>{if(!v)falhar(409,m);};
const ativa=o=>exigir(!["Rascunho","Concluída","Entregue"].includes(o.fase),"OS indisponível para requisição. Confira a fase.");
export async function listarRequisicoes(db,os){
 const filtro=os==null?"":" AND r.os=?";
 return db("SELECT r.*,i.etapa FROM of_requisicao_material r LEFT JOIN of_item i ON i.id=r.item JOIN of_os o ON o.id=r.os WHERE o.excluida_em IS NULL"+filtro+" ORDER BY CASE WHEN r.estado='Entregue' OR r.estado='Cancelada' THEN 1 ELSE 0 END,r.id DESC LIMIT 300",os==null?[]:[os]);
}
export async function solicitarMaterial(db,o,b,u){
 ativa(o);
 const item=natural(b.item), estoque=natural(b.estoque), quantidade=numero(b.quantidade,4);
 exigir(quantidade>0,"Informe quantidade positiva.");
 const [etapa]=await db("SELECT id,situacao FROM of_item WHERE id=? AND os=? FOR UPDATE",[item,o.id]);
 exigir(etapa&&!["Concluído","Dispensado"].includes(etapa.situacao),"Selecione uma etapa ativa.");
 const m=await saldoMaterial(db,estoque);
 exigir(["Previsto","Adicional"].includes(b.tipo),"Tipo de solicitação inválido.");
 const tipo=b.tipo,motivo=texto(b.motivo||"",1000);
 exigir(tipo!=="Adicional"||motivo,"Informe a justificativa do adicional.");
 exigir(m.unidade&&m.saldo!==null,"Material sem unidade ou saldo cadastrado.");
 const r=await db("INSERT INTO of_requisicao_material(os,item,estoque,material,deposito,unidade,quantidade,tipo,motivo,solicitante,nome_solicitante,estado) VALUES(?,?,?,?,?,?,?,?,?,?,?,'Aguardando')",[o.id,item,estoque,m.nome,m.deposito,m.unidade,quantidade,tipo,motivo,u.id,u.nome]);
 return {id:r.insertId,estado:"Aguardando"};
}
export async function atenderMaterial(db,o,b,u, deps = {}){
 const { carregarEstado=carregar, salvarEstado=salvar, operarEstado=operar, movimentarEstado=avulso }=deps;
 const [r]=await db("SELECT * FROM of_requisicao_material WHERE id=? AND os=? FOR UPDATE",[natural(b.id),o.id]);
 exigir(r,"Solicitação não encontrada.");
 const cmd=b.comando,n=Number(r.quantidade),quantidade=decimal(n,4),finalidade="RMP "+r.id+" · "+r.tipo;
 const movimento=(tipo,origem)=>movimentarEstado(db,o,{chave:b.chave,tipo,origem,estoque:r.estoque,item:r.item,quantidade,finalidade,retirada:r.nome_solicitante,executor:""},u,movimentar,{ adicionalRmp:r.tipo==="Adicional" });
 let estado=r.estado,reserva=r.reserva,entrega=r.entrega,planoId=r.plano;
 if(cmd==="separar"){
  ativa(o);exigir(estado==="Aguardando","Solicitação já atendida.");
  const s=await carregarEstado(db);
  const plano=Object.values(s.ordens).find(x=>Number(x.os)===Number(o.id)&&aberto(x)&&x.linhas.some(l=>Number(l.item)===Number(r.estoque)));
  if(plano)exigir(!plano.provisoria,"Aguarde aprovação do orçamento.");
  if(plano&&r.tipo!=="Adicional"){
   const linhas=plano.linhas.filter(l=>Number(l.item)===Number(r.estoque));
   const [pendentes]=await db("SELECT COALESCE(SUM(quantidade),0) n FROM of_requisicao_material WHERE os=? AND estoque=? AND estado IN ('Em separação','Pronto para retirada') AND plano=?",[o.id,r.estoque,plano.id]);
   exigir(linhas.reduce((a,l)=>a+Number(l.reserva),0)-Number(pendentes.n)>=n,"Reserva planejada insuficiente. Revise o planejamento antes de separar.");
   planoId=plano.id;
  }else reserva=(await movimento("Reserva")).id;
  estado="Em separação";
 }else if(cmd==="liberar"){
  ativa(o);exigir(estado==="Em separação","Inicie a separação antes de liberar.");estado="Pronto para retirada";
 }else if(cmd==="entregar"){
  ativa(o);exigir(estado==="Pronto para retirada","Material ainda não liberado ou já entregue.");
  if(reserva){entrega=(await movimento("Entrega",reserva)).id;}
  else{
   const s=await carregarEstado(db),plano=s.ordens[planoId];
   exigir(plano&&Number(plano.os)===Number(o.id)&&aberto(plano)&&!plano.provisoria,"Planejamento alterado. Confira a reserva.");
   let falta=n;const linhas=[];
   plano.linhas.forEach((l,i)=>{if(Number(l.item)!==Number(r.estoque)||!falta)return;let usar=Math.min(falta,Number(l.reserva));if(l.corte)usar=Math.floor(usar/l.corte)*l.corte;if(usar){linhas.push({linha:i+1,quantidade:decimal(usar,4)});falta-=usar;}});
   exigir(!falta,"Reserva insuficiente ou quantidade incompatível com os cortes.");
   await operarEstado(db,s,u,{chave:b.chave,acao:"retirar",id:plano.id,linhas,retirada:r.nome_solicitante});
   await salvarEstado(db,s,u,{chave:b.chave,acao:"retirar",id:plano.id});
   const saidas=linhas.map(l=>plano.linhas[l.linha-1].saidas.at(-1).origem);
   for(const id of saidas)await db("UPDATE of_movimento SET item=? WHERE id=? AND os=?",[r.item,id,o.id]);
   entrega=saidas[0];
  }
  estado="Entregue";
 }else if(cmd==="cancelar"){
  exigir(["Aguardando","Em separação","Pronto para retirada"].includes(estado),"Solicitação já encerrada.");
  if(reserva)await movimento("Liberar reserva",reserva);
  estado="Cancelada";
 }else falhar(422,"Comando inválido.");
 await db("UPDATE of_requisicao_material SET estado=?,reserva=?,plano=?,entrega=?,atendente=? WHERE id=?",[estado,reserva,planoId,entrega,u.nome,r.id]);
 return {id:r.id,estado,entrega};
}
