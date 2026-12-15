import { randomUUID } from "node:crypto";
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
  const oficinas=await db("SELECT id,pedido,origem_id,chamado,fase,dados,excluida_em FROM of_os WHERE pedido=? OR origem_id=? ORDER BY id FOR UPDATE",[order.id,id]);
  if(oficinas.length>1)fail(409,"Há mais de uma OS operacional vinculada. Confira os vínculos antes de cancelar.");
  const oficina=oficinas[0];
  if(oficina){
    if((oficina.pedido!=null&&String(oficina.pedido)!==String(order.id))||(oficina.origem_id!=null&&String(oficina.origem_id)!==id))fail(409,"A OS operacional possui outro vínculo. Confira na Oficina.");
    if(oficina.chamado)fail(409,"A OS também está vinculada à Assistência Técnica. Confira o chamado antes do cancelamento.");
    if(["Concluída","Entregue","Cancelada"].includes(oficina.fase))fail(409,"A OS operacional está encerrada. Confira a situação na Oficina.");
    const dados=JSON.parse(oficina.dados);
    if(dados.destino||dados.entrega||dados.finalizacao)fail(409,"A OS tem destino, finalização ou entrega registrados. Confira na Oficina.");
    const bloqueios=[
      ["SELECT id FROM of_documento WHERE os=? LIMIT 1","documentos fiscais ou de compra"],
      ["SELECT id FROM of_titulo WHERE os=? LIMIT 1","títulos financeiros"],
      ["SELECT doc FROM of_compra_os WHERE os=? LIMIT 1","compras vinculadas"],
      ["SELECT id FROM of_movimento WHERE os=? LIMIT 1","movimentações de estoque"],
      ["SELECT id FROM of_requisicao_material WHERE os=? LIMIT 1","requisições de materiais"],
      ["SELECT id FROM of_emprestimo WHERE os=? AND fim IS NULL LIMIT 1","ferramentas emprestadas"],
      ["SELECT t.item FROM of_tempo_item t JOIN of_item i ON i.id=t.item WHERE i.os=? AND t.retomado IS NOT NULL LIMIT 1","produção em andamento"]
    ];
    for(const [sql,descricao] of bloqueios){
      if((await db(sql,[oficina.id])).length)fail(409,"A OS operacional RX-"+oficina.id+" possui "+descricao+". Regularize antes de cancelar.");
    }
  }
  if(await operacoes(db,id))fail(409,"Esta OS tem operações financeiras, fiscais ou de estoque registradas. Regularize-as antes de cancelar.");
  const situacao=String(ficha.situacao?.nome||"").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
  if(/faturad|entreg|concluid|finalizad/.test(situacao))fail(409,"A situação histórica indica serviço encerrado ou faturado. Confira os registros antes de cancelar.");
  if(oficina){
    // Estado final distinto da exclusão. A mesma marca de inatividade protege
    // todas as filas existentes e impede novas mutações; a OS permanece na base.
    const dados={...JSON.parse(oficina.dados),cancelamento:{motivo,autor:usuario.id,em:new Date().toISOString(),faseAnterior:oficina.fase,pedido:order.id}};
    await db("UPDATE of_os SET fase='Cancelada',espera='',excluida_em=COALESCE(excluida_em,CURRENT_TIMESTAMP),dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(dados),oficina.id]);
    await db("UPDATE of_publicacao SET token=NULL WHERE os=?",[oficina.id]);
    await db("INSERT INTO of_evento(os,chave,tipo,dados,autor,nome) VALUES(?,?,?,?,?,?)",[oficina.id,randomUUID(),"cancelamento-pedido",JSON.stringify(dados.cancelamento),usuario.id,usuario.nome]);
  }
  await db("INSERT INTO of_historico_cancelamento(os_id,pedido,autor,motivo) VALUES(?,?,?,?)",[id,order.id,usuario.id,motivo]);
  await db("UPDATE cp_pedidos SET status='cancelado' WHERE id=?",[order.id]);
  await registrarEvento(db,order.id,usuario.id,"os_historica_cancelada",{numero:historico.numero,motivo,local:true,oficinaId:oficina?.id||null,status:{de:order.status,para:"cancelado"}});
  return {ok:true,local:true};
}
