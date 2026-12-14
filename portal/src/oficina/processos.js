import { falhar, natural, texto } from "./base.js";


// Metadados de planejamento: não modificam estoque nem custos reais.
function validarPlanejamento(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) falhar(422,"Planejamento inválido.");
  const num=(x,max=1000000)=>{const n=Number(x??0);if(!Number.isFinite(n)||n<0||n>max)falhar(422,"Valor de planejamento inválido.");return n;};
  const str=(x,max=200)=>texto(String(x??""),max);
  const arr=(x,fn)=>{if(x==null)return [];if(!Array.isArray(x)||x.length>80)falhar(422,"Lista de planejamento inválida.");return x.map(fn);};
  return {
    materiais:arr(v.materiais,m=>({id:m.id==null?null:natural(m.id),nome:str(m.nome),unidade:str(m.unidade,30),previsto:num(m.previsto),custo:num(m.custo),adicional:num(m.adicional),justificativa:str(m.justificativa,500)})),
    retirados:arr(v.retirados,m=>({nome:str(m.nome),quantidade:num(m.quantidade),destino:str(m.destino,100)})),
    ferramentas:arr(v.ferramentas,m=>({nome:str(m.nome),id:m.id==null?null:natural(m.id)})),
    minutos:num(v.minutos,100000),minutosMedios:num(v.minutosMedios,100000),hora:num(v.hora),
    fotos:Math.floor(num(v.fotos,30)),observacoes:str(v.observacoes,4000),
    permitirAdicional:v.permitirAdicional!==false
  };
}

export function validarModelo(etapas) {
  if (!Array.isArray(etapas) || etapas.length > 80) falhar(422,"Confira as etapas.");
  const nomes = new Set();
  return etapas.map(e => {
    const nome = texto(e.nome,90);
    if (!nome || nomes.has(nome.toLocaleLowerCase("pt-BR"))) falhar(422,"Informe nomes diferentes para cada etapa.");
    nomes.add(nome.toLocaleLowerCase("pt-BR"));
    if (!Array.isArray(e.passos) || e.passos.length > 80) falhar(422,"Confira os passos do checklist.");
    const passos = e.passos.map(p => texto(p,200));
    if (new Set(passos).size !== passos.length) falhar(422,"Use um nome diferente para cada passo.");
    if (passos.some(p => !p)) falhar(422,"Informe o texto dos passos.");
    return {nome,passos,...(e.planejamento == null ? {} : {planejamento:validarPlanejamento(e.planejamento)})};
  });
}

export async function modeloExecucao(db) {
  const [row] = await db("SELECT revisao,etapas FROM of_modelo_execucao WHERE id=1");
  return row ? {revisao:row.revisao, etapas:JSON.parse(row.etapas)} : {revisao:0, etapas:[]};
}
export async function salvarModelo(db,b) {
  const etapas=validarModelo(b.etapas);
  await db("INSERT IGNORE INTO of_modelo_execucao(id,revisao,etapas) VALUES(1,0,'[]')");
  const r=await db("UPDATE of_modelo_execucao SET etapas=?,revisao=revisao+1 WHERE id=1 AND revisao=?",[JSON.stringify(etapas),b.revisao]);
  if (!r.affectedRows) falhar(409,"O roteiro mudou. Abra a configuração novamente.");
  return {salvo:true};
}
export async function aplicarModelo(db,os) {
  const {etapas}=await modeloExecucao(db);
  for (const {nome,passos,planejamento} of etapas) {
    const r=await db("INSERT INTO of_item(os,etapa,descricao,executor,situacao,obs) VALUES(?,?,?,'','Pendente','')",[os,nome,nome]);
    await gravarProcesso(db,r.insertId,{passos:passos.map(nome=>({nome,feito:false})),responsaveis:[],...(planejamento ? {planejamento} : {})});
  }
}
export async function gravarProcesso(db,id,processo) {
  await db("INSERT INTO of_item_processo(item,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[id,JSON.stringify(processo)]);
}
export async function prepararProcesso(db,b,usuario) {
  const [row]=b.id ? await db("SELECT dados FROM of_item_processo WHERE item=?",[natural(b.id)]) : [];
  const novo=!b.id && b.passos;
  const passos=novo ? validarModelo([{nome:b.etapa,passos:b.passos}])[0].passos.map(nome=>({nome,feito:false})) : [];
  const processo=row ? JSON.parse(row.dados) : {passos,responsaveis:[]};
  if (b.feitos !== undefined) {
    if (!Array.isArray(b.feitos) || b.feitos.length!==processo.passos.length || b.feitos.some(v=>typeof v!=="boolean")) falhar(422,"Checklist inválido.");
    processo.passos.forEach((p,i) => {
      if (p.feito === b.feitos[i]) return;
      p.feito = b.feitos[i];
      if (p.feito) p.autor = {id:usuario.id, nome:usuario.nome};
      else delete p.autor;
    });
  }
  if (["Concluído","Dispensado"].includes(b.situacao) && processo.passos.some(p=>!p.feito)) falhar(409,"Complete todos os passos antes de finalizar a etapa.");
  if (b.responsaveis !== undefined) {
    if (!Array.isArray(b.responsaveis) || b.responsaveis.length>100) falhar(422,"Selecione colaboradores válidos.");
    const ids=[...new Set(b.responsaveis.map(natural))];
    const atuais=new Map(processo.responsaveis.map(p=>[Number(p.id),p]));
    const ativos=ids.length ? await db("SELECT id,nome,foto_url FROM usuarios WHERE ativo=1 AND id IN ("+ids.map(()=>"?").join(",")+")",ids) : [];
    for (const p of ativos) atuais.set(Number(p.id),p);
    if (ids.some(id=>!atuais.has(id))) falhar(422,"Um responsável está indisponível.");
    processo.responsaveis=ids.map(id=>atuais.get(id));
    b.executor=processo.responsaveis.map(p=>p.nome).join(", ").slice(0,180);
  }
  return processo;
}
