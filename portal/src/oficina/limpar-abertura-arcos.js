import { randomUUID } from "node:crypto";
import { alterar, falhar } from "./base.js";
import { validarLoteArcos, correspondeEquipamentoArcos } from "./lote-arcos-validacao.js";

// Retorna a abertura ao rascunho. Documentos fiscais e títulos permanecem registrados.
export async function limparAberturaArcos(db, linha, usuario) {
  const [{pedido,destino}]=validarLoteArcos([linha]);
  const candidatos=await db("SELECT o.id,o.dados,p.numero pedido_numero FROM of_os o LEFT JOIN cp_pedidos p ON p.id=o.pedido WHERE o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede' AND (p.numero=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destino.pedido.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.destinoPreparado.numero'))=? OR JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.pedidoNumero'))=?) ORDER BY o.id FOR UPDATE",[pedido,pedido,pedido,pedido]);
  const exatos=candidatos.filter(o=>correspondeEquipamentoArcos(o,pedido,destino));
  if(exatos.length!==1)falhar(409,"A combinação de pedido e destino não identifica uma única OS.");
  const id=exatos[0].id;
  await alterar(db,id,{chave:randomUUID()},usuario,"limpeza_abertura_arcos",async os=>{
    if(os.fase==="Rascunho" && !os.entrada && !os.sigla){
      if(!os.dados.aberturaLimpa)await db("UPDATE of_os SET dados=? WHERE id=?",[JSON.stringify({...os.dados,aberturaLimpa:true}),id]);
      return {pedido,destino,aberturaJaLimpa:true};
    }
    for(const tabela of ["of_movimento","of_requisicao_material","of_emprestimo"]){
      const [n]=await db("SELECT COUNT(*) n FROM "+tabela+" WHERE os=?",[id]);
      if(Number(n.n))falhar(409,"Há movimentação ou requisição vinculada. Confira antes de limpar.");
    }
    const itens=await db("SELECT * FROM of_item WHERE os=? ORDER BY id",[id]);
    const tempos=await db("SELECT t.* FROM of_tempo_item t JOIN of_item i ON i.id=t.item WHERE i.os=?",[id]);
    const processos=await db("SELECT t.* FROM of_item_processo t JOIN of_item i ON i.id=t.item WHERE i.os=?",[id]);
    const fotos=await db("SELECT id,chave,mime,legenda,categoria,item,hash,autor,criado_em FROM of_foto WHERE os=? ORDER BY id",[id]);
    const arquivo=await db("INSERT INTO of_abertura_arquivo(os,dados,autor) VALUES(?,?,?)",[id,JSON.stringify({pedido,destino,os,itens,tempos,processos,fotos}),usuario.id]);
    await db("INSERT INTO of_abertura_foto_arquivo(arquivo_id,foto_id,dados,conteudo) SELECT ?,id,JSON_OBJECT('mime',mime,'legenda',legenda,'categoria',categoria,'item',item,'hash',hash,'autor',autor,'criado_em',criado_em),arquivo FROM of_foto WHERE os=?",[arquivo.insertId,id]);
    await db("DELETE FROM of_foto WHERE os=?",[id]);
    await db("DELETE t FROM of_tempo_item t JOIN of_item i ON i.id=t.item WHERE i.os=?",[id]);
    await db("DELETE FROM of_item WHERE os=?",[id]);
    await db("UPDATE of_publicacao SET token=NULL WHERE os=?",[id]);
    const maquina=await db("INSERT INTO of_maquina () VALUES ()");
    const anterior=os.dados, dados={canal:"rede",tipo:anterior.tipo||"",pedidoNumero:pedido,aberturaLimpa:true};
    for(const k of ["tipoId","produto"])if(anterior[k])dados[k]=anterior[k];
    const dest=anterior.destino||anterior.destinoPreparado;
    if(dest)dados.destinoPreparado=dest;
    await db("UPDATE of_os SET maquina=?,unidade_id=NULL,sigla='',fase='Rascunho',espera='',entrada=NULL,dados=?,chamado=NULL,origem_id=NULL,responsavel='' WHERE id=?",[maquina.insertId,JSON.stringify(dados),id]);
    return {pedido,destino,arquivo:arquivo.insertId};
  });
  return {pedido,destino,os:id,situacao:"Abertura limpa; financeiro e documentos preservados"};
}
