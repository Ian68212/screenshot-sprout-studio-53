import {q,transaction,auditar} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import {ensureProfilePhotoSchema} from "./profile-photo.js";
import {clockAt,permitido} from "./alimentacao-automatico.js";

const erro=(m,status=400)=>{throw Object.assign(new Error(m),{status});};
const ident=v=>/^[1-9][0-9]{0,17}$/.test(String(v||""))?String(v):erro("Identificador inválido.");
const hhmm=v=>typeof v==="string"&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
export const AUSENCIA_LIMITE="08:30";
export const FECHAMENTO_PADRAO="09:00";
export function horarioFechamentoPermitido(hora){return hhmm(hora)&&hora>=FECHAMENTO_PADRAO;}
export async function obterConfigFechamento(restauranteId,run=q){
 const [config]=await run("SELECT TIME_FORMAT(fechar_hora,'%H:%i') hora,fechar_horario_ativo ativo FROM alimentacao_config_restaurante WHERE restaurante_id=?",[ident(restauranteId)]);
 return {hora:config?.hora||FECHAMENTO_PADRAO,ativo:config?.ativo==null?true:Number(config.ativo)===1};
}
export async function obterHorarioFechamento(restauranteId,run=q){
 return (await obterConfigFechamento(restauranteId,run)).hora;
}
export async function configurarHorarioFechamento({restauranteId,hora,ativo,usuarioId,ip}){
 const id=ident(restauranteId);
 if(hora!==undefined&&!horarioFechamentoPermitido(hora))erro("Informe um horário válido entre 09h00 e 23h59.");
 if(ativo!==undefined&&typeof ativo!=="boolean")erro("Informe se a restrição de horário está habilitada.");
 if(hora===undefined&&ativo===undefined)erro("Informe o horário ou a situação da restrição.");
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  const [restaurant]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);
  if(!restaurant)erro("Restaurante não encontrado.",404);
  const atual=await obterConfigFechamento(id,run),novaHora=hora??atual.hora,novoAtivo=ativo??atual.ativo;
  await run("INSERT INTO alimentacao_config_restaurante(restaurante_id,fechar_hora,fechar_horario_ativo) VALUES(?,?,?) ON DUPLICATE KEY UPDATE fechar_hora=VALUES(fechar_hora),fechar_horario_ativo=VALUES(fechar_horario_ativo)",[id,novaHora+":00",novoAtivo?1:0]);
  await auditar(usuarioId,"alimentacao_horario_fechamento",JSON.stringify({restauranteId:id,hora:novaHora,ativo:novoAtivo}),ip,run);
  return {restauranteId:id,hora:novaHora,ativo:novoAtivo};
 });
}
export async function listarOperacaoDia(now=new Date()){
 const clock=clockAt(now),dia=clock.dia;
 await ensureAlimentacaoSchema();
 await ensureProfilePhotoSchema();
 const [pessoas,configuracoes]=await Promise.all([
  q("SELECT u.id,u.nome,u.foto_url,s.dias_mask,s.automatico,a.usuario_id IS NOT NULL ausente,a.motivo,p.id pedido_id,p.status pedido_status,p.avulso,EXISTS(SELECT 1 FROM alimentacao_eventos e WHERE e.pedido_id=p.id AND e.autor IN ('sistema:automatico_0800','sistema:automatico_0900')) automatico_pedido,m.nome refeicao FROM alimentacao_escala s JOIN usuarios u ON u.id=s.usuario_id AND u.ativo=1 LEFT JOIN alimentacao_ausencias a ON a.usuario_id=u.id AND a.dia=? LEFT JOIN alimentacao_pedidos p ON p.usuario_id=u.id AND p.dia=? LEFT JOIN alimentacao_cardapios c ON c.id=p.cardapio_id LEFT JOIN alimentacao_refeicoes m ON m.id=c.refeicao_id WHERE (s.dias_mask & ?)<>0 ORDER BY u.nome",[dia,dia,1<<clock.semana]),
  q("SELECT r.id,r.nome,COALESCE(TIME_FORMAT(x.fechar_hora,'%H:%i'),'09:00') fecharHora,COALESCE(x.fechar_horario_ativo,1) fecharHorarioAtivo FROM alimentacao_restaurantes r LEFT JOIN alimentacao_config_restaurante x ON x.restaurante_id=r.id WHERE r.ativo=1 ORDER BY r.nome")
 ]);
 return {dia,agora:clock.hora,ausenciaLimite:AUSENCIA_LIMITE,pessoas:pessoas.map(p=>({...p,situacao:p.ausente?"ausente":p.pedido_id?(p.automatico_pedido?"automatico":"escolhido"):"pendente"})),restaurantes:configuracoes};
}
export async function registrarAusencia({usuarioId,usuarioGestor,ip,ausente,now=new Date()}){
 if(typeof ausente!=="boolean")erro("Informe a situação de presença.");
 const clock=clockAt(now);
 if(clock.hora>AUSENCIA_LIMITE)erro("A ausência só pode ser informada até 08h30. Contate o restaurante para ajustes posteriores.",409);
 const id=ident(usuarioId);
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  const [u]=await run("SELECT u.id FROM usuarios u JOIN alimentacao_escala s ON s.usuario_id=u.id WHERE u.id=? AND u.ativo=1 AND (s.dias_mask & ?)<>0 FOR UPDATE",[id,1<<clock.semana]);
  if(!u)erro("Colaborador não escalado para hoje.",404);
  const [pedido]=await run("SELECT p.id,p.status,p.fechamento_id FROM alimentacao_pedidos p WHERE p.usuario_id=? AND p.dia=? FOR UPDATE",[id,clock.dia]);
  if(ausente){
   if(pedido&&(pedido.fechamento_id!=null||!["registrado","visualizado"].includes(pedido.status)))
    erro("O restaurante já iniciou ou fechou este pedido. Não é possível retirá-lo automaticamente.",409);
   await run("INSERT INTO alimentacao_ausencias(usuario_id,dia,motivo,registrado_por) VALUES(?,?,'Não compareceu à empresa',?) ON DUPLICATE KEY UPDATE motivo=VALUES(motivo),registrado_por=VALUES(registrado_por),registrado_em=NOW()",[id,clock.dia,usuarioGestor]);
   if(pedido){
    const eventos=await run("SELECT * FROM alimentacao_eventos WHERE pedido_id=? ORDER BY id FOR UPDATE",[pedido.id]);
    const [original]=await run("SELECT * FROM alimentacao_pedidos WHERE id=? FOR UPDATE",[pedido.id]);
    await run("INSERT INTO alimentacao_pedidos_excluidos(pedido_id,usuario_id,excluido_por,motivo,registro,eventos) VALUES(?,?,?,'Ausência registrada até 08h30',?,?)",[pedido.id,id,usuarioGestor,JSON.stringify(original),JSON.stringify(eventos)]);
    await run("DELETE FROM alimentacao_eventos WHERE pedido_id=?",[pedido.id]);
    await run("DELETE FROM alimentacao_pedidos WHERE id=?",[pedido.id]);
   }
  }else{
   await run("DELETE FROM alimentacao_ausencias WHERE usuario_id=? AND dia=?",[id,clock.dia]);
  }
  await auditar(usuarioGestor,ausente?"alimentacao_ausencia":"alimentacao_retirar_ausencia",JSON.stringify({usuarioId:id,dia:clock.dia,pedidoRemovido:ausente?pedido?.id:null}),ip,run);
  return {usuarioId:id,dia:clock.dia,ausente,pedidoRemovido:ausente?(pedido?.id||null):null};
 });
}
export async function criarPedidosAvulsos({cardapioId,quantidade,usuarioGestor,ip,now=new Date()}){
 const id=ident(cardapioId),n=Number(quantidade),clock=clockAt(now);
 if(!Number.isInteger(n)||n<1||n>30)erro("Informe entre 1 e 30 marmitas avulsas.");
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  const [menu]=await run("SELECT c.id,c.preco,r.restaurante_id FROM alimentacao_cardapios c JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id LEFT JOIN alimentacao_indisponibilidades x ON x.refeicao_id=r.id AND x.dia=c.dia WHERE c.id=? AND c.dia=? AND c.publicado=1 AND r.ativo=1 AND f.ativo=1 AND x.refeicao_id IS NULL FOR UPDATE",[id,clock.dia]);
  if(!menu)erro("Escolha uma refeição publicada e disponível para hoje.",409);
  const close=await obterConfigFechamento(menu.restaurante_id,run);
  if(close.ativo&&clock.hora>=close.hora)erro("O horário de fechamento do restaurante já começou. Consulte o gestor antes de adicionar pedidos.",409);
  const ids=[];
  for(let i=0;i<n;i++){
   const result=await run("INSERT INTO alimentacao_pedidos(usuario_id,avulso,cardapio_id,dia,preco) VALUES(NULL,1,?,?,?)",[id,clock.dia,menu.preco]);
   ids.push(result.insertId);
   await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,?,?)",[result.insertId,"gestao:avulso:"+usuarioGestor,"registrado"]);
  }
  await auditar(usuarioGestor,"alimentacao_marmita_avulsa",JSON.stringify({dia:clock.dia,cardapioId:id,quantidade:n,pedidos:ids}),ip,run);
  return {dia:clock.dia,quantidade:n,pedidos:ids};
 });
}
