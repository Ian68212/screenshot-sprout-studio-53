import { evento as eventoPedido } from "../central-pedidos-import.js";
import { randomUUID, createHash } from "node:crypto";
import { abrir, moverLixeira } from "./ordens.js";
import { obter, evento, falhar } from "./base.js";
import { consultarPedidoDestino } from "./destino.js";
import { orcar } from "./materiais.js";
import { prepararServicosOrcamento } from "./orcamento-itens.js";
import { validarLoteArcos, correspondeArcos } from "./lote-arcos-validacao.js";
import { clienteArcos } from "../central-pedidos-config.js";

const dadosJson=v=>typeof v==="string"?JSON.parse(v):v||{};
// Reconciliação explícita de registros históricos. Não altera versões ou notas da Central.
export async function reconciliarArcos(db,linha,usuario) {
  const [{pedido,destino}]=validarLoteArcos([linha]);
  const origem="arcos-lote:"+pedido, hash=createHash("sha256").update(destino).digest("hex");
  await db("INSERT INTO of_importacao(origem,hash,resumo) VALUES(?,?,?) ON DUPLICATE KEY UPDATE origem=VALUES(origem)",[origem,hash,"Em conferência"]);
  const [marca]=await db("SELECT hash FROM of_importacao WHERE origem=? FOR UPDATE",[origem]);
  if(marca.hash!==hash)falhar(409,"Destino diferente de uma importação anterior.");
  const unidades=await db("SELECT id,sigla,unidade,cliente,cnpj FROM of_unidade WHERE UPPER(sigla)=? LIMIT 2",[destino]);
  if(unidades.length!==1)falhar(409,"Sigla ausente ou ambígua.");
  const unidade=unidades[0];
  let central=null, divergente=false;
  try { ({pedido:central}=await consultarPedidoDestino(db,{dados:{}},{tipoDestino:"rede",unidadeId:unidade.id,numero:pedido})); }
  catch(e){if(!e.oficina||e.status!==409)throw e;divergente=true;}
  const outros=await db("SELECT id FROM cp_pedidos WHERE cliente=? AND numero=? FOR UPDATE",[clienteArcos,pedido]);
  if(!central&&outros.length)divergente=true;
  const candidatas=await db(
    "SELECT id,versao,fase,excluida_em,pedido,dados FROM of_os WHERE pedido=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destino.pedido.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.pedidoNumero'))=? ORDER BY id FOR UPDATE",
    [central?.id||0,pedido,pedido,pedido]);
  const exatas=candidatas.filter(o=>correspondeArcos(o.dados,pedido,destino));
  const atuais=exatas.filter(o=>o.fase!=="Cancelada");
  if(atuais.length>1)falhar(409,"Mais de uma OS corresponde ao pedido e destino. Confira o histórico.");
  const existente=atuais[0];
  if(existente?.excluida_em)
    await moverLixeira(db,existente.id,{chave:randomUUID(),versao:existente.versao},usuario,false);
  let reativado=false;
  if(central && !divergente && central.status==="cancelado" && !central.arquivado && !central.excluido_em &&
     !candidatas.some(o=>!o.excluida_em && o.fase!=="Cancelada" && !correspondeArcos(o.dados,pedido,destino))){
    const [legado]=await db("SELECT t.bling_id,c.os_id cancelada FROM cp_ordens_servico t LEFT JOIN of_historico_cancelamento c ON c.os_id=t.bling_id AND c.pedido=t.pedido_id WHERE t.pedido_id=?",[central.id]);
    const [ativa]=legado?.bling_id?await db("SELECT id FROM of_os WHERE origem_id=? AND excluida_em IS NULL LIMIT 1",[legado.bling_id]):[];
    const [previsao]=await db("SELECT pedido FROM of_previsao WHERE pedido=? AND convertida_em IS NULL LIMIT 1",[central.id]);
    if((!legado || (legado.bling_id && legado.cancelada)) && !ativa && !previsao){
      await db("UPDATE cp_pedidos SET status='novo' WHERE id=?",[central.id]);
      await eventoPedido(db,central.id,usuario.id,"pedido_reativado_na_reconciliacao",{destino,status:{de:"cancelado",para:"novo"}});
      central={...central,status:"novo"};reativado=true;
    }
  }
  const modelos=await db("SELECT m.id,m.nome,c.dados FROM of_modelo m JOIN of_servico_config c ON c.modelo=m.id WHERE m.nome=? LIMIT 2",["RECUPERAÇÃO TÉCNICA DO CILINDRO N3"]);
  if(modelos.length!==1)falhar(409,"Serviço N3 não encontrado.");
  const modelo=modelos[0], config=dadosJson(modelo.dados);
  if(!config.ativo||!Number.isSafeInteger(config.preco)||config.preco<=0)falhar(409,"Serviço N3 sem preço ativo válido.");
  const id=existente?.id||(await abrir(db,{chave:randomUUID()},usuario)).id;
  let os=await obter(db,id,true);
  const [anterior]=await db("SELECT id,modelo,preco,situacao FROM of_orcamento WHERE os=? ORDER BY id DESC LIMIT 1",[id]);
  if(anterior&&(Number(anterior.modelo)!==Number(modelo.id)||Number(anterior.preco)!==config.preco||anterior.situacao!=="Aprovado"))
    falhar(409,"O orçamento existente difere do serviço aprovado. Confira antes de alterar.");
  if(!anterior){
    const itens=await prepararServicosOrcamento(db,[{nome:modelo.nome,modelo:modelo.id,preco:(config.preco/100).toFixed(2),materiais:[]}]);
    const b=await orcar(db,os,{nome:itens.nome,modelo:itens.modelo,preco:(config.preco/100).toFixed(2),materiais:[],situacao:"Aprovado"});
    await db("INSERT INTO of_orcamento_servicos(orcamento,dados) VALUES(?,?)",[b.id,JSON.stringify(itens.servicos)]);
    if(itens.config)await db("INSERT INTO of_orcamento_config(orcamento,dados) VALUES(?,?)",[b.id,JSON.stringify(itens.config)]);
    await db("INSERT INTO of_orcamento_versao(orcamento,autor,nome_autor,motivo,modo) VALUES(?,?,?,?,?)",
      [b.id,usuario.id,usuario.nome,"Reconciliação autorizada de pedidos Arcos Dourados","nenhum"]);
    await evento(db,id,"orcamento",randomUUID(),{id:b.id,situacao:"Aprovado",origem},usuario);
  }
  const aviso=divergente?"Destino divergente na Central":central&&["cancelado","concluido"].includes(central.status)?"Histórico da Central preservado":!central?"Pedido ausente na Central":"";
  const preparado={tipoDestino:"rede",unidadeId:unidade.id,sigla:unidade.sigla,unidade:unidade.unidade,
    clienteId:null,cliente:unidade.cliente||unidade.unidade,documento:unidade.cnpj,
    pedido:central&&!divergente&&!central.arquivado&&!central.excluido_em&&!["cancelado","concluido"].includes(central.status)
      ?{id:central.id,numero:pedido,baixado:false}:null,
    numero:pedido,emissao:null,preparadoEm:new Date().toISOString()};
  const d={...os.dados,canal:"rede",pedidoNumero:pedido,reconciliacaoArcos:{aviso,em:new Date().toISOString()}};
  if(!existente)d.destinoPreparado=preparado;
  await db("UPDATE of_os SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(d),id]);
  await evento(db,id,"reconciliacao_arcos",randomUUID(),{pedido,destino,preco:config.preco,reativado,restaurada:!!existente?.excluida_em,aviso},usuario);
  await db("UPDATE of_importacao SET resumo=? WHERE origem=?",[JSON.stringify({os:id,situacao:"reconciliada",aviso}),origem]);
  return {pedido,destino,os:id,valor:config.preco,situacao:existente?"OS existente reconciliada":"OS preparada",aviso,reativado};
}
