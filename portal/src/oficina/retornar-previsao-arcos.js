import { randomUUID } from "node:crypto";
import { obter, evento, falhar } from "./base.js";
import { correspondeEquipamentoArcos, validarLoteArcos } from "./lote-arcos-validacao.js";
import { baseLocal } from "../erp-local.js";
import { mapping, project } from "./contas-receber.js";

export async function retornarPrevisaoArcos(db,linha,usuario) {
  const [{pedido,destino}]=validarLoteArcos([linha]);
  const rows=await db("SELECT o.id,o.dados,o.fase,p.numero pedido_numero FROM of_os o LEFT JOIN cp_pedidos p ON p.id=o.pedido WHERE o.excluida_em IS NULL AND (p.numero=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.pedidoNumero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.pedido.numero'))=?) FOR UPDATE",[pedido,pedido,pedido,pedido]);
  const iguais=rows.filter(o=>correspondeEquipamentoArcos(o,pedido,destino));
  if(iguais.length!==1)falhar(409,"Pedido e destino precisam identificar uma única OS.");
  const os=await obter(db,iguais[0].id,true);
  if(!["Concluída","Entregue"].includes(os.fase))falhar(409,"Confira a fase operacional da OS.");
  const [orc]=await db("SELECT preco,situacao FROM of_orcamento WHERE os=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[os.id]);
  if(!orc||orc.situacao!=="Aprovado"||Number(orc.preco)<=0)falhar(409,"Orçamento aprovado não encontrado.");
  const ts=await db("SELECT t.id,t.doc,t.registro,r.id registro_id,r.versao,r.modulo,r.dados,(SELECT COUNT(*) FROM of_titulo x WHERE x.registro=t.registro) vinculos FROM of_titulo t LEFT JOIN rp_erp_registro r ON r.id=t.registro WHERE t.os=? AND t.tipo='contas_receber' FOR UPDATE",[os.id]);
  const cols=(await baseLocal()).resumo.contas_receber.colunas, map=mapping(cols);
  const ativos=[];
  for(const t of ts){
    if(!t.registro_id||t.modulo!=="contas_receber"||Number(t.vinculos)!==1)falhar(409,"Título com vínculo financeiro divergente.");
    const p=project({id:t.registro_id,versao:t.versao,dados:t.dados},cols,map,{}, {type:"os",label:"OS"});
    if(p.revisar)falhar(409,"Título financeiro precisa de conferência.");
    if(p.situacao!=="Cancelada")ativos.push({t,p});
  }
  if(!ativos.length)return {pedido,destino,os:os.id,situacao:"Previsão sem título"};
  if(ativos.length!==1)falhar(409,"Há mais de um título ativo. Confira o financeiro.");
  const {t,p}=ativos[0];
  if(t.doc||p.recebido!==0||p.situacao!=="Em aberto"&&p.situacao!=="Atrasada"||p.dataRecebimento||!["aberto",""].includes(p.situacaoOrigem)||Number(p.valor)!==Number(orc.preco))
    falhar(409,"Título faturado, recebido ou divergente do orçamento.");
  const d=JSON.parse(t.dados);
  if(map.remessa>=0&&!["","0","nao","não","false"].includes(String(d[map.remessa]||"").trim().toLowerCase()))
    falhar(409,"Título em remessa bancária. Confira antes de cancelar.");
  const docs=await db("SELECT id FROM of_documento WHERE os=? AND estado NOT IN ('Cancelado','Rejeitado','Rascunho') AND tipo IN ('NF-e','NFS-e') LIMIT 1 FOR UPDATE",[os.id]);
  if(docs.length)falhar(409,"Existe documento fiscal vinculado. Confira antes de cancelar.");
  d[map.situacao]="cancelado";
  await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(d),t.registro_id]);
  await evento(db,os.id,"titulo_revertido_previsao",randomUUID(),{pedido,destino,registro:t.registro_id,valor:p.valor,motivo:"Cancelamento administrativo autorizado de título sem recebimento para retornar à previsão de serviço."},usuario);
  await db("UPDATE of_os SET versao=versao+1 WHERE id=?",[os.id]);
  return {pedido,destino,os:os.id,situacao:"Previsão sem título"};
}
