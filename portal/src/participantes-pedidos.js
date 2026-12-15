// Projeção de responsáveis e autores das alterações. Não altera o responsável designado.
const papeisEvento={
  pedido_excluido:"Excluiu",pedido_restaurado:"Restaurou",os_historica_cancelada:"Cancelou",
  pedido_cancelado_na_coleta:"Cancelou",pedido_reativado_na_coleta:"Reativou",
  ordem_servico_local:"Abriu OS",ordem_servico_enviada:"Enviou para OS",
  previsao_os_enviada:"Enviou para previsão",previsao_os_convertida:"Converteu previsão",
  pedido_cadastrado_na_coleta:"Cadastrou",destino_os_confirmado:"Vinculou à OS",
  destino_os_desvinculado:"Desvinculou da OS",pedido_baixado_na_coleta:"Concluiu",
  baixa_coleta_desfeita:"Desfez baixa",encaminhado_pcp:"Encaminhou ao PCP",op_vinculada:"Vinculou OP",
  tarefa_criada:"Criou tarefa",anexo_adicionado:"Anexou documento",pedido_alterado:"Alterou pedido"
};
const normalId=id=>/^\d+$/.test(String(id??""))&&String(id)!=="0"?String(id):null;
const detalhe=value=>{try{return typeof value==="string"?JSON.parse(value):value||{};}catch{return {};}};
function papeisAlteracao(d){
  const roles=[];
  if(d.status?.para==="cancelado")roles.push("Cancelou");
  else if(d.status?.de==="cancelado"&&d.status?.para)roles.push("Reativou");
  else if(d.status)roles.push("Alterou status");
  if(d.responsavel_id)roles.push("Alterou responsável");
  if(d.arquivado)roles.push(Number(d.arquivado.para)?"Arquivou":"Desarquivou");
  if(d.tipo||d.prazo)roles.push("Alterou pedido");
  return roles.length?roles:["Alterou pedido"];
}
export async function participantesPedidos(db,rows){
  if(!rows.length)return rows;
  const ids=rows.map(r=>r.id),marks=ids.map(()=>"?").join(",");
  const acoes=Object.keys(papeisEvento),actions=acoes.map(()=>"?").join(",");
  const events=await db("SELECT pedido_id,usuario_id,acao,detalhe FROM cp_eventos WHERE pedido_id IN ("+marks+") AND acao IN ("+actions+") ORDER BY id DESC",[...ids,...acoes]);
  const people=new Map(ids.map(id=>[String(id),new Map()]));
  const osRefs=new Map();
  function add(pedido,uid,role){
    const id=normalId(uid), map=people.get(String(pedido));
    if(!id||!map||!role)return;
    if(!map.has(id))map.set(id,new Set());
    map.get(id).add(role);
  }
  function ref(pedido,os){
    const id=normalId(os);if(!id)return;
    if(!osRefs.has(id))osRefs.set(id,new Set());
    osRefs.get(id).add(String(pedido));
  }
  for(const row of rows){
    add(row.id,row.responsavel_id,"Responsável atual");
    add(row.id,row.excluido_por,"Excluiu");
  }
  for(const e of events){
    const d=detalhe(e.detalhe);
    for(const role of e.acao==="pedido_alterado"?papeisAlteracao(d):[papeisEvento[e.acao]])add(e.pedido_id,e.usuario_id,role);
    if(e.acao==="pedido_alterado"&&d.responsavel_id){
      for(const id of [d.responsavel_id.de,d.responsavel_id.para])if(String(id)!==String(rows.find(r=>String(r.id)===String(e.pedido_id))?.responsavel_id))add(e.pedido_id,id,"Responsável anterior");
    }
    if(e.acao==="previsao_os_enviada")add(e.pedido_id,d.responsavel_anterior,"Responsável anterior");
    if(["ordem_servico_local","previsao_os_convertida","destino_os_confirmado","pedido_reativado_na_coleta","pedido_baixado_na_coleta"].includes(e.acao))ref(e.pedido_id,d.os);
    if(e.acao==="os_historica_cancelada")ref(e.pedido_id,d.oficinaId);
  }
  // Abertura operacional, inclusive para OS importada, cuja autoria pode não constar na Central.
  const ordens=await db("SELECT o.pedido pedido_id,o.autor FROM of_os o WHERE o.pedido IN ("+marks+") UNION ALL SELECT t.pedido_id,o.autor FROM cp_ordens_servico t JOIN of_os o ON o.origem_id=t.bling_id WHERE t.pedido_id IN ("+marks+")",[...ids,...ids]);
  for(const o of ordens)add(o.pedido_id,o.autor,"Abriu OS");
  if(osRefs.size){
    const refs=[...osRefs.keys()];
    const linked=await db("SELECT id,autor FROM of_os WHERE id IN ("+refs.map(()=>"?").join(",")+")",refs);
    for(const o of linked)for(const pid of osRefs.get(String(o.id))||[])add(pid,o.autor,"Abriu OS");
  }
  const userIds=[...new Set([...people.values()].flatMap(m=>[...m.keys()]))];
  const users=userIds.length?await db("SELECT id,nome,foto_url FROM usuarios WHERE id IN ("+userIds.map(()=>"?").join(",")+")",userIds):[];
  const directory=new Map(users.map(u=>[String(u.id),u]));
  for(const row of rows){
    row.participantes=[...people.get(String(row.id))].map(([id,roles])=>{
      const u=directory.get(id);
      const labels=[...roles];
      if(labels.includes("Responsável atual"))labels.splice(labels.indexOf("Responsável atual"),1),labels.unshift("Responsável atual");
      return {id,nome:u?.nome||"Colaborador #"+id,foto_url:u?.foto_url||null,papeis:labels};
    });
  }
  return rows;
}
