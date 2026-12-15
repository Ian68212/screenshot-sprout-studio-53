// O Bling foi desativado. A situação local é uma camada sobre o backup original.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export async function cancelarOSHistorica(db,order,b,usuario,{operacoes,registrarEvento}){
  if(order.arquivado||order.excluido_em)fail(409,"Restaure o pedido antes de cancelar.");
  const motivo=typeof b?.motivo==="string"?b.motivo.trim():"";
  if(!motivo||motivo.length>1000||b.confirmar!==true)fail(400,"Informe o motivo e confirme o cancelamento local.");
  const [link]=await db("SELECT bling_id,bling_numero FROM cp_ordens_servico WHERE pedido_id=? FOR UPDATE",[order.id]);
  if(!link?.bling_id)fail(409,"Não existe uma OS histórica confirmada neste pedido.");
  const id=String(link.bling_id);
  const [anterior]=await db("SELECT pedido FROM of_historico_cancelamento WHERE os_id=?",[id]);
  if(anterior){
    if(String(anterior.pedido)===String(order.id)&&order.status==="cancelado")return {ok:true,local:true};
    fail(409,"A OS histórica já possui outro registro de cancelamento. Confira o histórico.");
  }
  if(order.status!=="enviado_os")fail(409,"O pedido precisa estar encaminhado à OS para cancelar este vínculo.");
  const [historico]=await db("SELECT id,numero,lista,ficha FROM rp_hist_os WHERE id=? FOR UPDATE",[id]);
  if(!historico||!historico.ficha)fail(409,"A ficha completa da OS não está no histórico local. Não foi possível confirmar o cancelamento.");
  if(link.bling_numero!=null&&String(link.bling_numero)!==String(historico.numero))fail(409,"O número da OS diverge do histórico local.");
  const ficha=JSON.parse(historico.ficha);
  if(String(ficha.id)!==id||String(ficha.numero)!==String(historico.numero))fail(409,"A identificação da ficha histórica não confere.");
  const [oficina]=await db("SELECT id FROM of_os WHERE pedido=? OR origem_id=? LIMIT 1",[order.id,id]);
  if(oficina)fail(409,"Existe uma OS operacional vinculada. Revise-a na Oficina antes de cancelar a histórica.");
  if(await operacoes(db,id))fail(409,"Esta OS tem operações financeiras, fiscais ou de estoque registradas. Regularize-as antes de cancelar.");
  const situacao=String(ficha.situacao?.nome||"").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
  if(/faturad|entreg|concluid|finalizad/.test(situacao))fail(409,"A situação histórica indica serviço encerrado ou faturado. Confira os registros antes de cancelar.");
  await db("INSERT INTO of_historico_cancelamento(os_id,pedido,autor,motivo) VALUES(?,?,?,?)",[id,order.id,usuario.id,motivo]);
  await db("UPDATE cp_pedidos SET status='cancelado' WHERE id=?",[order.id]);
  await registrarEvento(db,order.id,usuario.id,"os_historica_cancelada",{numero:historico.numero,motivo,local:true,status:{de:order.status,para:"cancelado"}});
  return {ok:true,local:true};
}
