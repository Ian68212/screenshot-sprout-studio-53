import { randomUUID, createHash } from "node:crypto";
import { abrir } from "./ordens.js";
import { obter, evento, falhar } from "./base.js";
import { confirmarDestino, consultarPedidoDestino } from "./destino.js";
import { orcar } from "./materiais.js";
import { prepararServicosOrcamento } from "./orcamento-itens.js";
import { clienteArcos } from "../central-pedidos-config.js";

export { validarLoteArcos } from "./lote-arcos-validacao.js";
import { validarLoteArcos } from "./lote-arcos-validacao.js";

export async function importarArcos(db, linha, usuario) {
  const [{ pedido, destino }] = validarLoteArcos([linha]);
  const origem = "arcos-lote:" + pedido;
  const hash = createHash("sha256").update(destino).digest("hex");
  // Serializa repetições do mesmo pedido, inclusive em requisições simultâneas.
  await db("INSERT INTO of_importacao(origem,hash,resumo) VALUES(?,?,?) ON DUPLICATE KEY UPDATE origem=VALUES(origem)", [origem,hash,"Em conferência"]);
  const [marca] = await db("SELECT hash,resumo FROM of_importacao WHERE origem=? FOR UPDATE",[origem]);
  if (marca.hash !== hash) falhar(409,"O destino deste pedido difere da importação anterior.");
  const [unidades] = [await db("SELECT id,sigla,unidade,cliente,cnpj FROM of_unidade WHERE UPPER(sigla)=? LIMIT 2",[destino])];
  if (unidades.length !== 1) falhar(409,"Sigla ausente ou ambígua no cadastro.");
  const unidade = unidades[0];
  const { pedido: central } = await consultarPedidoDestino(db, {dados:{}}, {tipoDestino:"rede",unidadeId:unidade.id,numero:pedido});
  const outros = await db("SELECT id FROM cp_pedidos WHERE numero=? AND cliente=? LIMIT 2",[pedido,clienteArcos]);
  if (!central && outros.length) falhar(409,"Pedido cadastrado para outro destino. Confira na Central.");
  if (central && (central.arquivado || central.excluido_em || ["cancelado","concluido"].includes(central.status)))
    falhar(409,"Pedido cancelado, arquivado ou concluído. Confira a OS histórica antes de reativar.");
  const existentes = await db(
    "SELECT id,excluida_em FROM of_os WHERE (pedido IS NOT NULL AND pedido=?) OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.destino.pedido.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(dados,'$.pedidoNumero'))=? ORDER BY id FOR UPDATE",
    [central?.id || 0,pedido,pedido,pedido]);
  if (existentes.length > 1 || existentes[0]?.excluida_em) falhar(409,"Há mais de uma OS ou registro na lixeira para este pedido.");
  const modelos = await db("SELECT m.id,m.nome,c.dados FROM of_modelo m JOIN of_servico_config c ON c.modelo=m.id WHERE m.nome=? LIMIT 2",["RECUPERAÇÃO TÉCNICA DO CILINDRO N3"]);
  if (modelos.length !== 1) falhar(409,"Serviço N3 não encontrado no catálogo.");
  const modelo = modelos[0], config = JSON.parse(modelo.dados);
  if (!config.ativo || !Number.isSafeInteger(config.preco) || config.preco <= 0) falhar(409,"Serviço N3 sem preço ativo válido.");
  const criada = !existentes.length;
  const id = existentes[0]?.id || (await abrir(db,{chave:randomUUID()},usuario)).id;
  let os = await obter(db,id,true);
  if (os.dados.canal && os.dados.canal !== "rede") falhar(409,"A OS existente pertence a outro canal.");
  if (["Concluída","Entregue"].includes(os.fase)) {
    await db("UPDATE of_importacao SET resumo=? WHERE origem=?",[JSON.stringify({os:id,situacao:"existente"}),origem]);
    return {pedido,destino,os:id,situacao:"OS concluída preservada"};
  }
  const [anterior] = await db("SELECT id,modelo,preco FROM of_orcamento WHERE os=? ORDER BY id DESC LIMIT 1",[id]);
  if (anterior && (Number(anterior.modelo)!==Number(modelo.id) || Number(anterior.preco)!==config.preco))
    falhar(409,"A OS já possui orçamento diferente. Confira antes de alterar.");
  if (!anterior) {
    const itens = await prepararServicosOrcamento(db,[{nome:modelo.nome,modelo:modelo.id,preco:(config.preco/100).toFixed(2),materiais:[]}]);
    const b = await orcar(db,os,{nome:itens.nome,modelo:itens.modelo,preco:(config.preco/100).toFixed(2),materiais:[],situacao:"Aprovado"});
    await db("INSERT INTO of_orcamento_servicos(orcamento,dados) VALUES(?,?)",[b.id,JSON.stringify(itens.servicos)]);
    if (itens.config) await db("INSERT INTO of_orcamento_config(orcamento,dados) VALUES(?,?)",[b.id,JSON.stringify(itens.config)]);
    await db("INSERT INTO of_orcamento_versao(orcamento,autor,nome_autor,motivo,modo) VALUES(?,?,?,?,?)",
      [b.id,usuario.id,usuario.nome,"Importação de pedidos Arcos Dourados","nenhum"]);
    await evento(db,id,"orcamento",randomUUID(),{id:b.id,situacao:"Aprovado",origem},usuario);
  }
  // Mantém a identificação de chegada e a origem pendentes. A preparação não dá baixa na Central.
  const preparado = await confirmarDestino(db,os,{preparar:true,versao:os.versao,tipoDestino:"rede",
    unidadeId:unidade.id,numero:pedido,pedidoId:central?.id},usuario);
  os = await obter(db,id,true);
  await db("UPDATE of_os SET dados=?,versao=versao+1 WHERE id=?",
    [JSON.stringify({...os.dados,canal:"rede",pedidoNumero:pedido}),id]);
  await evento(db,id,"lote_arcos",randomUUID(),{pedido,destino,servico:modelo.id,preco:config.preco},usuario);
  await db("UPDATE of_importacao SET resumo=? WHERE origem=?",[JSON.stringify({os:id,situacao:"preparada"}),origem]);
  return {pedido,destino,os:id,valor:config.preco,situacao:criada?"OS criada":"OS existente atualizada",vinculoCentral:!!preparado.destinoPreparado.pedido};
}
