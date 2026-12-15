import { falhar, natural, texto } from "./base.js";
import { saldoMaterial, reservaOficina } from "./materiais.js";
const ler = v => typeof v === "string" ? JSON.parse(v) : v;
export const statusPrevisao = "previsao_os";
export async function catalogoPrevisoes(db) {
  const rows = await db("SELECT m.id,m.nome,s.dados FROM of_modelo m JOIN of_servico_config s ON s.modelo=m.id ORDER BY m.nome");
  return rows.filter(r=>ler(r.dados).ativo!==false).map(({id,nome})=>({id,nome}));
}
export async function salvarPrevisao(db, pedido, b, u) {
  pedido=natural(pedido);
  const [p]=await db("SELECT id,status,arquivado,responsavel_id FROM cp_pedidos WHERE id=? FOR UPDATE",[pedido]);
  if(!p||p.arquivado||["cancelado","concluido","enviado_os"].includes(p.status)) falhar(409,"Pedido indisponível para previsão.");
  const [os]=await db("SELECT id FROM of_os WHERE pedido=?",[pedido]);
  const [externa]=await db("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=?",[pedido]);
  if(os||externa)falhar(409,"Já existe encaminhamento para este pedido.");
  const [atual]=await db("SELECT dados FROM of_previsao WHERE pedido=? FOR UPDATE",[pedido]);
  let dados=atual?ler(atual.dados):{};
  if(Object.hasOwn(b,"modelo")){
    if(b.modelo){
      const [m]=await db("SELECT m.id,m.nome,m.materiais,s.dados FROM of_modelo m JOIN of_servico_config s ON s.modelo=m.id WHERE m.id=?",[natural(b.modelo)]);
      if(!m||ler(m.dados).ativo===false)falhar(422,"Selecione um serviço ativo.");
      const c=ler(m.dados);
      dados={...dados,modelo:m.id,nome:m.nome,materiais:ler(m.materiais),atividades:(c.atividades||[]).map(({atividade,funcao,minutos,pessoas})=>({atividade,funcao,minutos,pessoas})),minutos:c.minutos,custo:c.custo,preco:c.preco};
    }else{ for(const k of ["modelo","nome","materiais","atividades","minutos","custo","preco"]) delete dados[k]; }
  }
  for(const k of ["equipamento","ferramentas","observacoes"])if(Object.hasOwn(b,k))dados[k]=texto(b[k],1500);
  if(Object.hasOwn(b,"chegada")){
    if(b.chegada && (!/^\d{4}-\d{2}-\d{2}$/.test(b.chegada)||!Number.isFinite(Date.parse(b.chegada))||new Date(b.chegada).toISOString().slice(0,10)!==b.chegada))falhar(422,"Data de chegada inválida.");
    dados.chegada=b.chegada||"";
  }
  await db("INSERT INTO of_previsao(pedido,dados,autor) VALUES(?,?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[pedido,JSON.stringify(dados),u.id]);
  // O primeiro encaminhamento define o responsável; edições posteriores não o substituem.
  if(!atual) await db("UPDATE cp_pedidos SET status=?,responsavel_id=? WHERE id=?",[statusPrevisao,u.id,pedido]);
  else await db("UPDATE cp_pedidos SET status=? WHERE id=?",[statusPrevisao,pedido]);
  return {pedido,dados,criada:!atual,responsavelAnterior:p.responsavel_id,responsavel:atual?p.responsavel_id:u.id};
}
export async function listarPrevisoes(db, custos) {
  const rows=await db("SELECT f.pedido,f.dados,f.criado_em,f.convertida_em,f.os,p.numero,p.cliente,p.status,p.arquivado,v.restaurante,i.descricao,o.id rascunho FROM of_previsao f JOIN cp_pedidos p ON p.id=f.pedido JOIN cp_versoes v ON v.id=p.versao_id LEFT JOIN cp_itens i ON i.versao_id=v.id AND i.ordem=1 LEFT JOIN of_os o ON o.pedido=p.id AND o.excluida_em IS NULL ORDER BY f.convertida_em IS NOT NULL,f.criado_em DESC");
  const demanda=new Map();
  const previsoes=rows.map(({dados,...r})=>{
    const d=ler(dados);
    if(!r.convertida_em&&!r.arquivado&&r.status===statusPrevisao)for(const m of d.materiais||[]){
      const qtd=Number(String(m.quantidade).replace(",","."));if(!Number.isFinite(qtd))continue;
      const k=String(m.estoque), a=demanda.get(k)||{estoque:m.estoque,nome:m.nome,codigo:m.codigo,unidade:m.unidade,necessario:0};
      a.necessario+=qtd;demanda.set(k,a);
    }
    if(!custos){delete d.custo;delete d.preco;d.materiais=(d.materiais||[]).map(({custo,subtotal,...m})=>m);}
    return {...r,dados:d};
  });
  const materiais=await Promise.all([...demanda.values()].map(async m=>{
    try{
      const s=await saldoMaterial(db,m.estoque);
      const [r]=await db("SELECT quantidade FROM ind_reserva WHERE estoque=?",[m.estoque]).catch(e=>{if(e.code==="ER_NO_SUCH_TABLE")return [];throw e;});
      const disponivel=s.saldo==null?null:Math.max(0,(Number(s.saldo)-await reservaOficina(db,m.estoque,false)-Number(r?.quantidade||0))/10000);
      return {...m,deposito:s.deposito,disponivel,faltante:disponivel===null?null:Math.max(0,m.necessario-disponivel)};
    }catch{return {...m,disponivel:null,faltante:null};}
  }));
  return {previsoes,materiais};
}
