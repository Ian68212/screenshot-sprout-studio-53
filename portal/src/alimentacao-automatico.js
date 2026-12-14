import {q,transaction,auditar} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import {sincronizarDia} from "./alimentacao-cardapio.js";

const error=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export const clockAt=(when=new Date())=>{
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(when);
 const p=Object.fromEntries(parts.map(({type,value})=>[type,value]));
 const index=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(p.weekday);
 return {dia:p.year+"-"+p.month+"-"+p.day,hora:p.hour+":"+p.minute,semana:index,weekday:index};
};
const ident=v=>/^[1-9][0-9]{0,17}$/.test(String(v||""))?String(v):error("Colaborador ou refeição inválido.");
export const permitido=(mask,day)=>!!(Number(mask)&(1<<day));
export async function listarEscalas(){
 await ensureAlimentacaoSchema();
 const [colaboradores,padroes,opcoesSemana]=await Promise.all([
 q("SELECT u.id,u.nome,COALESCE(s.dias_mask,127) dias_mask,COALESCE(s.automatico,0) automatico,s.usuario_id IS NOT NULL configurado FROM usuarios u LEFT JOIN alimentacao_escala s ON s.usuario_id=u.id WHERE u.ativo=1 ORDER BY u.nome LIMIT 1000"),
 q("SELECT p.semana,p.refeicao_id,r.nome refeicao,r.restaurante_id FROM alimentacao_padrao_semana p JOIN alimentacao_refeicoes r ON r.id=p.refeicao_id ORDER BY p.semana"),
 q("SELECT s.semana,r.id refeicao_id,r.nome refeicao,r.restaurante_id,f.nome restaurante FROM alimentacao_cardapio_semanal s JOIN alimentacao_refeicoes r ON r.id=s.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id WHERE r.ativo=1 AND f.ativo=1 ORDER BY s.semana,f.nome,r.nome")
 ]);
 return {colaboradores,padroes,opcoesSemana,horario:"08:00"};
}
export async function salvarEscala({usuarioId,dias,automatico,autor,ip}){
 const id=ident(usuarioId);
 if(!Array.isArray(dias)||dias.length>7||dias.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(dias).size!==dias.length||typeof automatico!=="boolean")error("Informe os dias da escala e a opção automática.");
 const mask=dias.reduce((n,d)=>n|(1<<d),0);
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  if(automatico&&dias.length){
   const defaults=await run("SELECT semana FROM alimentacao_padrao_semana WHERE semana IN ("+dias.map(()=>"?").join(",")+")",dias);
   if(defaults.length!==dias.length)error("Defina a refeição padrão de todos os dias selecionados antes de ativar o pedido automático.",409);
  }
  const [user]=await run("SELECT id FROM usuarios WHERE id=? AND ativo=1 FOR UPDATE",[id]);
  if(!user)error("Colaborador inativo ou não encontrado.",404);
  await run("INSERT INTO alimentacao_escala(usuario_id,dias_mask,automatico) VALUES(?,?,?) ON DUPLICATE KEY UPDATE dias_mask=VALUES(dias_mask),automatico=VALUES(automatico)",[id,mask,automatico?1:0]);
  await auditar(autor,"alimentacao_escala",JSON.stringify({usuarioId:id,dias,automatico}),ip,run);
  return {usuarioId:id,dias_mask:mask,automatico};
 });
}
export async function salvarPadrao({semana,refeicaoId,autor,ip}){
 if(!Number.isInteger(semana)||semana<0||semana>6)error("Dia inválido.");
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
  if(refeicaoId===null){
   const [using]=await run("SELECT COUNT(*) total FROM alimentacao_escala WHERE automatico=1 AND (dias_mask & ?)<>0",[1<<semana]);
   if(Number(using?.total||0)>0)error("Desative o pedido automático dos colaboradores desse dia antes de remover o prato padrão.",409);
   await run("DELETE FROM alimentacao_padrao_semana WHERE semana=?",[semana]);
   await auditar(autor,"alimentacao_padrao_semana",semana+":removido",ip,run);
   return {semana,refeicaoId:null};
  }
  const id=ident(refeicaoId);
  const [meal]=await run("SELECT r.id FROM alimentacao_refeicoes r JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id JOIN alimentacao_cardapio_semanal s ON s.refeicao_id=r.id AND s.semana=? AND s.hora>='08:00:00' WHERE r.id=? AND r.ativo=1 AND f.ativo=1",[semana,id]);
  if(!meal)error("O prato padrão precisa estar ativo, no cardápio desse dia e com horário limite de pelo menos 08h00.",409);
  await run("INSERT INTO alimentacao_padrao_semana(semana,refeicao_id) VALUES(?,?) ON DUPLICATE KEY UPDATE refeicao_id=VALUES(refeicao_id)",[semana,id]);
  await auditar(autor,"alimentacao_padrao_semana",semana+":"+id,ip,run);
  return {semana,refeicaoId:id};
 });
}
export async function executarPedidosAutomaticos(now=new Date(),{forcar=false}={}){
 const c=clockAt(now);
 // A partir das 08h, registra a refeição padrão dos escalados que ainda não escolheram.
 if(c.hora<"08:00")return {dia:c.dia,executados:0,ignorado:true,motivo:"antes_do_horario"};
 // Evita criar pedidos muito tarde após a janela comercial do restaurante.
 if(!forcar&&c.hora>="09:00")return {dia:c.dia,executados:0,ignorado:true,motivo:"janela_encerrada"};
 await ensureAlimentacaoSchema();
 // A chave única (usuario_id,dia) e as transações garantem idempotência,
 // inclusive quando mais de uma instância do portal executa este worker.
 let feitos=0,semPadrao=0,jaExistentes=0,pendencias=[];
 {
  await transaction(run=>sincronizarDia(run,c.dia));
  const [padrao]=await q("SELECT refeicao_id FROM alimentacao_padrao_semana WHERE semana=?",[c.semana]);
  if(!padrao){
   const [total]=await q("SELECT COUNT(*) total FROM alimentacao_escala WHERE automatico=1 AND (dias_mask & ?)<>0",[1<<c.semana]);
   return {dia:c.dia,executados:0,semPadrao:Number(total?.total||0)};
  }
  const people=await q("SELECT s.usuario_id FROM alimentacao_escala s JOIN usuarios u ON u.id=s.usuario_id WHERE u.ativo=1 AND s.automatico=1 AND (s.dias_mask & ?)<>0 ORDER BY s.usuario_id",[1<<c.semana]);
  for(const person of people){
   try{
    const result=await transaction(async run=>{
     const [u]=await run("SELECT u.id FROM usuarios u JOIN alimentacao_escala s ON s.usuario_id=u.id WHERE u.id=? AND u.ativo=1 AND s.automatico=1 AND (s.dias_mask & ?)<>0 FOR UPDATE",[person.usuario_id,1<<c.semana]);
     if(!u)return "pulado";
     const [ausencia]=await run("SELECT usuario_id FROM alimentacao_ausencias WHERE usuario_id=? AND dia=?",[person.usuario_id,c.dia]);
     if(ausencia)return "ausente";
     const [old]=await run("SELECT id FROM alimentacao_pedidos WHERE usuario_id=? AND dia=? FOR UPDATE",[person.usuario_id,c.dia]);
     if(old)return "existente";
     const [menu]=await run("SELECT c.id,c.preco FROM alimentacao_cardapios c JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id LEFT JOIN alimentacao_indisponibilidades x ON x.refeicao_id=r.id AND x.dia=c.dia WHERE c.dia=? AND c.refeicao_id=? AND c.publicado=1 AND c.limite>=TIMESTAMP(c.dia,'08:00:00') AND r.ativo=1 AND f.ativo=1 AND x.refeicao_id IS NULL FOR UPDATE",[c.dia,padrao.refeicao_id]);
     if(!menu)return "sem_cardapio";
     const result=await run("INSERT INTO alimentacao_pedidos(usuario_id,cardapio_id,dia,preco) VALUES(?,?,?,?)",[person.usuario_id,menu.id,c.dia,menu.preco]);
     await run("INSERT INTO alimentacao_eventos(pedido_id,autor,status) VALUES(?,'sistema:automatico_0800','registrado')",[result.insertId]);
     await auditar(null,"alimentacao_pedido_automatico",JSON.stringify({pedidoId:result.insertId,usuarioId:person.usuario_id,refeicaoId:padrao.refeicao_id,dia:c.dia}),null,run);
     return "criado";
    });
    if(result==="criado")feitos++;else if(result==="existente")jaExistentes++;else if(result==="sem_cardapio")semPadrao++;
   }catch(e){if(e.code==="ER_DUP_ENTRY"){jaExistentes++;continue;}pendencias.push({usuarioId:person.usuario_id,motivo:e.code||e.message});}
  }
  return {dia:c.dia,executados:feitos,jaExistentes,semPadrao,pendencias};
 }
}
export function iniciarPedidosAutomaticos(){
 if(process.env.NODE_ENV==="test"||process.env.CI||!process.env.DB_NAME||!process.env.DB_USER)return;
 const executar=()=>executarPedidosAutomaticos().then(r=>{if(r.executados||r.semPadrao||r.pendencias?.length)console.info("[alimentacao-auto]",JSON.stringify(r));}).catch(e=>console.warn("[alimentacao-auto] Falha",e.code||e.message));
 setImmediate(executar);
 const timer=setInterval(executar,60_000);
 timer.unref?.();
}
