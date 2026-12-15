import { q, transaction, auditar } from "./db.js";
import { sincronizarDia } from "./alimentacao-cardapio.js";
import { ensureAlimentacaoSchema } from "./alimentacao-schema.js";
import {clockAt,permitido,executarPedidosAutomaticos} from "./alimentacao-automatico.js";
import {obterConfigFechamento,FECHAMENTO_PADRAO} from "./alimentacao-operacao.js";

const fail = (message, status=400) => { throw Object.assign(new Error(message), { status }); };
const date = () => new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo"}).format(new Date());
const localNow = () => new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date());
export async function cardapioHoje(usuarioId) {
  await ensureAlimentacaoSchema();
  const dia=date();
  await transaction(run=>sincronizarDia(run,dia));
  const clock=clockAt();
  const [escala]=await q("SELECT dias_mask,automatico FROM alimentacao_escala WHERE usuario_id=?",[usuarioId]);
  const habilitado=!escala||permitido(escala.dias_mask,clock.semana);
  const [cardapio,pedido,mimos,padrao]=await Promise.all([
    q("SELECT c.id,c.preco,c.limite,DATE_FORMAT(c.limite,'%H:%i') hora_limite,(c.limite>=?) disponivel,r.nome,r.descricao,r.id refeicao_id,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos foto WHERE foto.refeicao_id=r.id) tem_foto,f.nome restaurante FROM alimentacao_cardapios c JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id WHERE c.dia=? AND c.publicado=1 AND r.ativo=1 AND f.ativo=1 AND NOT EXISTS(SELECT 1 FROM alimentacao_indisponibilidades x WHERE x.refeicao_id=r.id AND x.dia=c.dia) ORDER BY c.id",[localNow(),dia]),
    q("SELECT p.id,p.cardapio_id,p.status,r.nome,r.id refeicao_id,EXISTS(SELECT 1 FROM alimentacao_eventos ev WHERE ev.pedido_id=p.id AND ev.autor IN ('sistema:automatico_0800','sistema:automatico_0900')) automatico FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE p.usuario_id=? AND p.dia=?",[usuarioId,dia]),
    q("SELECT m.id,m.nome,m.descricao,r.aceitou FROM alimentacao_mimos m LEFT JOIN alimentacao_mimo_respostas r ON r.mimo_id=m.id AND r.usuario_id=? WHERE m.dia=? AND m.ativo=1",[usuarioId,dia]),
    q("SELECT refeicao_id FROM alimentacao_padrao_semana WHERE semana=?",[clock.semana])
  ]);
  const escolhido=cardapio.find(m=>String(m.refeicao_id)===String(padrao[0]?.refeicao_id));
  return {dia,cardapio:habilitado?cardapio.map(m=>({...m,disponivel:Number(m.disponivel)&&clock.hora<"09:00"&&!(escala?.automatico&&clock.hora>="08:00")?1:0})):[],pedido:pedido[0]??null,mimos,
   padraoCardapioId:habilitado&&escolhido?escolhido.id:null,padraoNome:habilitado&&escolhido?escolhido.nome:null,
   escala:{habilitado,automatico:!!escala?.automatico,dias_mask:escala?.dias_mask??127,horario:"08:00"}};

}
export async function confirmarPedido(usuarioId,cardapioId,ip,administradorId=null) {
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const dia=date(),clock=clockAt();
    const [escala]=await run("SELECT dias_mask,automatico FROM alimentacao_escala WHERE usuario_id=?",[usuarioId]);
    if(escala&&!permitido(escala.dias_mask,clock.semana))fail("Você não tem marmita programada para este dia da semana.",403);
    const [menu]=await run("SELECT c.id,c.preco FROM alimentacao_cardapios c JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id WHERE c.id=? AND c.dia=? AND c.limite>=? AND c.publicado=1 AND r.ativo=1 AND f.ativo=1 AND NOT EXISTS(SELECT 1 FROM alimentacao_indisponibilidades x WHERE x.refeicao_id=r.id AND x.dia=c.dia) FOR UPDATE",[cardapioId,dia,localNow()]);
    if(!menu)fail("Cardápio indisponível ou prazo encerrado.",409);
    const [old]=await run("SELECT id,status,cardapio_id FROM alimentacao_pedidos WHERE usuario_id=? AND dia=? FOR UPDATE",[usuarioId,dia]);
    let id;
    if(old){
      if(administradorId)fail("Já existe um pedido para este colaborador hoje.",409);
      if(old.status!=="registrado")fail("Pedido já processado pelo restaurante.",409);
      if(String(old.cardapio_id)===String(menu.id))return {id:old.id,status:"registrado"};
      fail("Sua refeição de hoje já foi confirmada e não pode ser alterada.",409);
    }else{
      if(!administradorId&&escala?.automatico&&clock.hora>="08:00")fail("O pedido padrão foi efetivado às 8h. Consulte sua marmita do dia.",409);
      if(!administradorId&&clock.hora>="09:00")fail("O prazo para escolher a marmita terminou às 9h.",409);
      const result=await run("INSERT INTO alimentacao_pedidos(usuario_id,cardapio_id,dia,preco) VALUES(?,?,?,?)",[usuarioId,menu.id,dia,menu.preco]);id=result.insertId;
    }
    await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,?)",[id,"usuario:"+(administradorId||usuarioId),"registrado"]);
    await auditar(administradorId||usuarioId,"alimentacao_pedido",String(id)+(administradorId?" colaborador:"+usuarioId:""),ip,run);
    return {id,status:"registrado"};
  });
}
export async function responderMimo(usuarioId,mimoId,aceitou){
  if(typeof aceitou!=="boolean")fail("Resposta inválida.");
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const [m]=await run("SELECT id,quantidade FROM alimentacao_mimos WHERE id=? AND dia=? AND ativo=1 FOR UPDATE",[mimoId,date()]);
    if(!m)fail("Cortesia indisponível.",404);
    const [count]=await run("SELECT COUNT(*) total FROM alimentacao_mimo_respostas WHERE mimo_id=? AND aceitou=1 AND usuario_id<>?",[mimoId,usuarioId]);
    if(aceitou&&Number(count.total)>=m.quantidade)fail("Cortesias esgotadas.",409);
    await run("INSERT INTO alimentacao_mimo_respostas(mimo_id,usuario_id,aceitou) VALUES(?,?,?) ON DUPLICATE KEY UPDATE aceitou=VALUES(aceitou)",[mimoId,usuarioId,aceitou]);
    return {aceitou};
  });
}
const transitions={registrado:["visualizado","cancelado"],visualizado:["producao","cancelado"],producao:["pronto"],pronto:["transporte"],transporte:["entregue"]};
// Call only after authenticating the administrator or restaurant account.
// Restaurant identity must come from the authenticated session, never request body.
export async function avancarPedido({id,status,ator,restauranteId=null}){
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const [p]=await run("SELECT p.id,p.status,p.fechamento_id,r.restaurante_id FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE p.id=? FOR UPDATE",[id]);
    if(!p||(restauranteId!==null&&String(restauranteId)!==String(p.restaurante_id)))fail("Pedido não encontrado.",404);
    if(restauranteId!==null&&["entregue","cancelado"].includes(status))fail("Confirmação reservada à administração.",403);
    if(restauranteId!==null&&status==="transporte"){
      const config=await obterConfigFechamento(restauranteId,run);
      if(!fechamentoLiberado(new Date(),config.hora,config.ativo))fail(avisoFechamentoHorario(config.hora),409);
    }
    if(p.fechamento_id||!transitions[p.status]?.includes(status))fail("Transição inválida.",409);
    await run("UPDATE alimentacao_pedidos SET status=? WHERE id=?",[status,id]);
    await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,?)",[id,String(ator).slice(0,100),status]);
    return {id,status};
  });
}
// Arquiva pedido e eventos antes de removê-los, atomicamente.
function idsLote(ids){
 if(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(i=>!/^[1-9][0-9]{0,18}$/.test(String(i))))fail("Selecione de 1 a 500 pedidos.");
 const list=ids.map(String);if(new Set(list).size!==list.length)fail("Pedidos repetidos.");
 return list;
}
export const FECHAMENTO_RESTAURANTE_HORA=FECHAMENTO_PADRAO;
export const avisoFechamento="Você pode fechar os pedidos a partir das 9h da manhã. Estamos aguardando todos os colaboradores concluírem seus pedidos.";
export function avisoFechamentoHorario(hora="09:00"){return "O pedido pode ser fechado a partir das "+hora+". Ainda temos colaboradores que farão pedidos. Estamos aguardando todos concluírem suas escolhas.";}
export function fechamentoLiberado(now=new Date(),hora=FECHAMENTO_RESTAURANTE_HORA,ativo=true){return !ativo||clockAt(now).hora>=hora;}
export async function fecharPedidosDia({restauranteId,ids,ip}){
 await ensureAlimentacaoSchema();
 const close=await obterConfigFechamento(restauranteId);
 if(!fechamentoLiberado(new Date(),close.hora,close.ativo))fail(avisoFechamentoHorario(close.hora),409);
 // Se o agendador atrasou, regularize antes de confirmar o lote exibido.
 // O restaurante precisa atualizar a lista caso surjam novos pedidos.
 const automatica=await executarPedidosAutomaticos(new Date(),{forcar:true});
 if(automatica.executados)fail("Novos pedidos automáticos foram incluídos agora. Atualize a lista e confira o total antes de fechar.",409);
 if(automatica.semPadrao||automatica.pendencias?.length)fail("Existem pedidos automáticos pendentes de configuração. Solicite à Rodrinox que confira o cardápio antes de fechar.",409);
 const list=idsLote(ids);await ensureAlimentacaoSchema();
 return transaction(async run=>{
  const atual=await obterConfigFechamento(restauranteId,run);
  if(!fechamentoLiberado(new Date(),atual.hora,atual.ativo))fail(avisoFechamentoHorario(atual.hora),409);
  const rows=await run("SELECT p.id,p.status FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE r.restaurante_id=? AND p.dia=? AND p.fechamento_id IS NULL AND p.status IN ('registrado','visualizado','producao','pronto') AND p.id IN ("+list.map(()=>"?").join(",")+") ORDER BY p.id FOR UPDATE",[restauranteId,date(),...list]);
  if(rows.length!==list.length)fail("Os pedidos mudaram. Atualize e confira a quantidade.",409);
  for(const p of rows){await run("UPDATE alimentacao_pedidos SET status='transporte' WHERE id=?",[p.id]);await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,'transporte')",[p.id,"restaurante:"+restauranteId]);}
  await auditar(null,"alimentacao_fechar_pedidos_dia",JSON.stringify({restauranteId,quantidade:rows.length}),ip,run);
  return {quantidade:rows.length,status:"transporte"};
 });
}
export async function pedidosParaReceber(){
 await ensureAlimentacaoSchema();
 return q("SELECT p.id,DATE_FORMAT(p.dia,'%Y-%m-%d') dia,r.nome refeicao,r.restaurante_id,f.nome restaurante,COALESCE(u.nome,IF(p.avulso=1,'Marmita extra avulsa',NULL)) colaborador FROM alimentacao_pedidos p LEFT JOIN usuarios u ON u.id=p.usuario_id JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id WHERE p.status='transporte' AND p.fechamento_id IS NULL AND p.dia<=? ORDER BY p.dia,r.restaurante_id,p.id LIMIT 501",[date()]);
}
export async function historicoRecebimentos({limit=30}={}){
 await ensureAlimentacaoSchema();
 return q("SELECT x.id,x.restaurante_id,r.nome restaurante,x.entregador,x.quantidade,x.pedidos,DATE_FORMAT(x.recebido_em,'%d/%m/%Y %H:%i') recebidoEm,u.nome confirmadoPor FROM alimentacao_recebimentos x JOIN alimentacao_restaurantes r ON r.id=x.restaurante_id LEFT JOIN usuarios u ON u.id=x.usuario_id ORDER BY x.id DESC LIMIT ?",[Math.min(100,Math.max(1,Number(limit)||30))]);
}
export async function receberPedidos({restauranteId,ids,entregador,usuarioId,ip}){
 const list=idsLote(ids);
 if(!usuarioId||typeof entregador!=="string"||!entregador.trim()||entregador.length>180)fail("Informe o nome de quem entregou.");
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  const rows=await run("SELECT p.id FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE r.restaurante_id=? AND p.status='transporte' AND p.fechamento_id IS NULL AND p.dia<=? AND p.id IN ("+list.map(()=>"?").join(",")+") ORDER BY p.id FOR UPDATE",[restauranteId,date(),...list]);
  if(rows.length!==list.length)fail("Os pedidos mudaram. Atualize e confira a entrega.",409);
  const result=await run("INSERT INTO alimentacao_recebimentos(restaurante_id,usuario_id,entregador,pedidos,quantidade) VALUES(?,?,?,?,?)",[restauranteId,usuarioId,entregador.trim(),JSON.stringify(list),list.length]);
  for(const p of rows){await run("UPDATE alimentacao_pedidos SET status='entregue' WHERE id=?",[p.id]);await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,'entregue')",[p.id,"usuario:"+usuarioId]);}
  await auditar(usuarioId,"alimentacao_receber_pedidos",JSON.stringify({recebimento:result.insertId,restauranteId,quantidade:list.length,entregador:entregador.trim()}),ip,run);
  const [registro]=await run("SELECT DATE_FORMAT(recebido_em,'%d/%m/%Y %H:%i') recebidoEm FROM alimentacao_recebimentos WHERE id=?",[result.insertId]);
  return {id:result.insertId,quantidade:list.length,status:"entregue",entregador:entregador.trim(),recebidoEm:registro?.recebidoEm};

 });
}
async function arquivarPedido(run,pedido,usuarioId,motivo,ip){
    const id=pedido.id;
    const eventos=await run("SELECT * FROM alimentacao_eventos WHERE pedido_id=? ORDER BY id FOR UPDATE",[id]);
    await run("INSERT INTO alimentacao_pedidos_excluidos(pedido_id,usuario_id,excluido_por,motivo,registro,eventos) VALUES(?,?,?,?,?,?)",[id,pedido.usuario_id,usuarioId,motivo.trim(),JSON.stringify(pedido),JSON.stringify(eventos)]);
    await run("DELETE FROM alimentacao_eventos WHERE pedido_id=?",[id]);
    await run("DELETE FROM alimentacao_pedidos WHERE id=?",[id]);
    await auditar(usuarioId,"alimentacao_excluir_pedido",JSON.stringify({pedido_id:id,usuario_id:pedido.usuario_id,status:pedido.status,preco:pedido.preco,motivo:motivo.trim().slice(0,250)}),ip,run);

}
export async function excluirPedido({id,usuarioId,motivo,ip}){
  return excluirPedidosLote({ids:[id],usuarioId,motivo,ip}).then(()=>({ok:true,id}));
}
export async function excluirPedidosLote({ids,usuarioId,motivo,ip}){
  if(!usuarioId)fail("Acesso não autorizado.",403);
  if(typeof motivo!=="string"||!motivo.trim()||motivo.length>500)fail("Informe o motivo da exclusão (até 500 caracteres).");
  const list=idsLote(ids);
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const rows=await run("SELECT * FROM alimentacao_pedidos WHERE id IN ("+list.map(()=>"?").join(",")+") ORDER BY id FOR UPDATE",list);
    if(rows.length!==list.length)fail("Os pedidos mudaram. Atualize a lista.",409);
    if(rows.some(p=>p.fechamento_id!==null))fail("Há pedido vinculado a fechamento financeiro. Nenhum pedido foi excluído.",409);
    for(const p of rows)await arquivarPedido(run,p,usuarioId,motivo,ip);
    return {ok:true,quantidade:rows.length};
  });
}
export async function cancelarPedidosLote({ids,usuarioId}){
  if(!usuarioId)fail("Acesso não autorizado.",403);
  const list=idsLote(ids);
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const rows=await run("SELECT id,status,fechamento_id FROM alimentacao_pedidos WHERE id IN ("+list.map(()=>"?").join(",")+") ORDER BY id FOR UPDATE",list);
    if(rows.length!==list.length||rows.some(p=>p.fechamento_id!==null||!["registrado","visualizado"].includes(p.status)||!transitions[p.status]?.includes("cancelado")))fail("Há pedidos que não podem ser cancelados. Nenhum pedido foi alterado.",409);
    for(const p of rows){
      await run("UPDATE alimentacao_pedidos SET status='cancelado' WHERE id=?",[p.id]);
      await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,'cancelado')",[p.id,"usuario:"+usuarioId]);
    }
    return {ok:true,quantidade:rows.length};
  });
}
export async function criarFechamento({restauranteId,inicio,fim,usuarioId=null,ip,fornecedor=false}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(inicio)||!/^\d{4}-\d{2}-\d{2}$/.test(fim)||inicio>fim||fim>date())fail("Período inválido.");
  await ensureAlimentacaoSchema();
  return transaction(async run=>{
    const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? FOR UPDATE",[restauranteId]);
    if(!f)fail("Restaurante não encontrado.",404);
    if(fornecedor){const [p]=await run("SELECT fechar FROM alimentacao_permissoes_fornecedor WHERE restaurante_id=? FOR UPDATE",[restauranteId]);if(!p?.fechar)fail("Fechamento não autorizado.",403);}
    else if(!usuarioId)fail("Acesso não autorizado.",403);
    const pedidos=await run("SELECT p.id,p.preco FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id WHERE r.restaurante_id=? AND p.dia BETWEEN ? AND ? AND p.status='entregue' AND p.fechamento_id IS NULL FOR UPDATE",[restauranteId,inicio,fim]);
    if(!pedidos.length)fail("Nenhum pedido entregue disponível para fechamento.",409);
    const cents=pedidos.reduce((sum,p)=>sum+Math.round(Number(p.preco)*100),0);
    const total=(cents/100).toFixed(2);
    const result=await run("INSERT INTO alimentacao_fechamentos(restaurante_id,inicio,fim,total,criado_por) VALUES(?,?,?,?,?)",[restauranteId,inicio,fim,total,usuarioId]);
    for(const p of pedidos)await run("UPDATE alimentacao_pedidos SET fechamento_id=? WHERE id=?",[result.insertId,p.id]);
    await auditar(usuarioId,"alimentacao_fechamento",String(result.insertId)+(fornecedor?" restaurante:"+restauranteId:""),ip,run);
    return {id:result.insertId,total,quantidade:pedidos.length,status:"revisao"};
  });
}
