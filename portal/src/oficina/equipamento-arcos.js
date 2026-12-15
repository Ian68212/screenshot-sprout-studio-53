import { randomUUID } from "node:crypto";
import { alterar, falhar } from "./base.js";
import { registrarTipo } from "./catalogo.js";
import { validarLoteArcos, correspondeEquipamentoArcos } from "./lote-arcos-validacao.js";


export async function padronizarEquipamentoArcos(db,linha,usuario) {
  const [{pedido,destino}]=validarLoteArcos([linha]);
  const candidatos=await db(
    "SELECT o.id,o.versao,o.dados,p.numero AS pedido_numero FROM of_os o LEFT JOIN cp_pedidos p ON p.id=o.pedido WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede' AND (p.numero=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.pedido.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.pedidoNumero'))=?) ORDER BY o.id FOR UPDATE",
    [pedido,pedido,pedido,pedido]);
  const encontrados=candidatos.filter(o=>correspondeEquipamentoArcos(o,pedido,destino));
  if(encontrados.length!==1)falhar(409,encontrados.length?"Mais de uma OS corresponde ao pedido e destino.":"OS não encontrada para este pedido e destino.");
  const atual=encontrados[0];
  if((typeof atual.dados==="string"?JSON.parse(atual.dados):atual.dados).tipo==="Evaporador completo")
    return {pedido,destino,os:atual.id,situacao:"Já padronizado"};
  await alterar(db,atual.id,{chave:randomUUID()},usuario,"padronizacao_equipamento_arcos",async os=>{
    if(!correspondeEquipamentoArcos({dados:os.dados,pedido_numero:atual.pedido_numero},pedido,destino))
      falhar(409,"O vínculo da OS mudou. Confira o pedido.");
    const dados={...os.dados}, anterior={tipo:dados.tipo||"",tipoId:dados.tipoId||null,produto:dados.produto||null};
    const nome=v=>String(v||"").replace(/^\s*\*\s*/,"").trim().toLocaleLowerCase("pt-BR");
    const produtoId=dados.produto?.id && nome(dados.produto.nome)==="evaporador completo"?dados.produto.id:null;
    dados.tipo="Evaporador completo";
    await registrarTipo(db,dados,{tipo:dados.tipo,...(produtoId?{produtoId}:{})});
    if(dados.tipo!=="Evaporador completo")falhar(409,"O catálogo retornou um nome diferente do solicitado.");
    await db("UPDATE of_os SET dados=? WHERE id=?",[JSON.stringify(dados),os.id]);
    const [gravado]=await db("SELECT JSON_UNQUOTE(JSON_EXTRACT(dados,'$.tipo')) AS tipo FROM of_os WHERE id=?",[os.id]);
    if(gravado?.tipo!==dados.tipo)falhar(409,"Não foi possível confirmar o nome gravado.");
    return {pedido,destino,anterior,tipo:dados.tipo};
  });
  return {pedido,destino,os:atual.id,situacao:"Equipamento atualizado"};
}
