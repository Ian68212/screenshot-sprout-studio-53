import { randomUUID } from "node:crypto";
import { alterar, falhar } from "./base.js";
import { validarLoteArcos, correspondeEquipamentoArcos } from "./lote-arcos-validacao.js";

// Retira apenas uma associação local de PDF manual, mantendo o arquivo em histórico.
export async function desvincularRemessaArcos(db, linha, usuario) {
  const [{pedido,destino}]=validarLoteArcos([linha]);
  const candidatos=await db("SELECT o.id,o.dados,p.numero pedido_numero FROM of_os o LEFT JOIN cp_pedidos p ON p.id=o.pedido WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede' AND (p.numero=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.pedido.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.pedidoNumero'))=?) ORDER BY o.id FOR UPDATE",[pedido,pedido,pedido,pedido]);
  const exatos=candidatos.filter(o=>correspondeEquipamentoArcos(o,pedido,destino));
  if(exatos.length!==1)falhar(409,"Pedido e destino não identificam uma única OS.");
  const id=exatos[0].id;
  await alterar(db,id,{chave:randomUUID()},usuario,"desvincular_remessa_manual",async os=>{
    const docs=await db("SELECT * FROM of_documento WHERE os=? AND tipo='Remessa' AND estado<>'Cancelado' FOR UPDATE",[id]);
    if(docs.length!==1)falhar(409,"Confira a quantidade de remessas vinculadas.");
    const doc=docs[0],dados=JSON.parse(doc.dados);
    if(doc.estado!=="Registrado"||doc.chave_oficial||doc.protocolo||dados.remessaPdfManual!==true)
      falhar(409,"A remessa possui registro fiscal ou não é um PDF manual.");
    const [dependencias]=await db("SELECT (SELECT COUNT(*) FROM of_titulo WHERE doc=?)+(SELECT COUNT(*) FROM of_compra_os WHERE doc=?)+(SELECT COUNT(*) FROM of_documento WHERE os=? AND tipo='Retorno' AND estado<>'Cancelado' AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$.origem'))=?) AS n",[doc.id,doc.id,id,String(doc.id)]);
    if(Number(dependencias.n))falhar(409,"Há retorno ou vínculo financeiro associado à remessa.");
    const arquivo=await db("INSERT INTO of_documento_desvinculado(os,doc_original,dados,nome,mime,conteudo,sha,autor) SELECT d.os,d.id,?,a.nome,a.mime,a.conteudo,a.sha,? FROM of_documento d LEFT JOIN of_documento_arquivo a ON a.doc=d.id WHERE d.id=? AND d.os=?",[JSON.stringify({motivo:"Remessa manual vinculada por engano",documento:doc}),usuario.id,doc.id,id]);
    await db("DELETE FROM of_documento_arquivo WHERE doc=? AND os=?",[doc.id,id]);
    await db("DELETE FROM of_documento WHERE id=? AND os=?",[doc.id,id]);
    return {pedido,destino,documento:doc.id,arquivo:arquivo.insertId};
  });
  return {pedido,destino,os:id,situacao:"Remessa manual desvinculada e arquivada"};
}
