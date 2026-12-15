import { falhar, natural, numero, texto, decimal } from "./base.js";
import { composicao } from "./materiais.js";
import { calcularServico, entradaServico } from "./servicos.js";

// Consolidate the budget in integer cents and stock units of 1/10000.
export function consolidarServicos(lista) {
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > 30) falhar(422,"Adicione de 1 a 30 serviços.");
  let total=0;
  const saldos=new Map();
  const servicos=lista.map(item=>{
    const nome=texto(item?.nome,180);
    if(!nome)falhar(422,"Identifique todos os serviços.");
    const modelo=item.modelo?natural(item.modelo):null, preco=numero(item.preco);
    total+=preco;
    if(!Array.isArray(item.materiais)||item.materiais.length>100)falhar(422,"Confira os materiais de cada serviço.");
    const usados=new Set();
    const materiais=item.materiais.map(m=>{
      const estoque=natural(m.estoque),qtd=numero(m.quantidade,4);
      if(!qtd||usados.has(estoque))falhar(422,"Confira a quantidade e não repita o saldo no mesmo serviço.");
      usados.add(estoque);
      saldos.set(estoque,(saldos.get(estoque)||0)+qtd);
      return {estoque,quantidade:decimal(qtd,4)};
    });
    return {nome,modelo,preco,materiais};
  });
  if(total>99999999999||saldos.size>100||[...saldos.values()].some(q=>q>9999999999999))falhar(422,"O total ou a quantidade de materiais excede o limite do orçamento.");
  return {servicos,total,materiais:[...saldos].map(([estoque,q])=>({estoque,quantidade:decimal(q,4)}))};
}

export async function prepararServicosOrcamento(db, lista) {
  const p=consolidarServicos(lista);
  const servicos=[];
  for(const s of p.servicos){
    let config=null;
    if(s.modelo){
      const [m]=await db("SELECT m.id,c.dados FROM of_modelo m LEFT JOIN of_servico_config c ON c.modelo=m.id WHERE m.id=?",[s.modelo]);
      if(!m)falhar(422,"Composição não encontrada.");
      if(m.dados){config=JSON.parse(m.dados);if(!config.ativo)falhar(422,"Serviço inativo.");}
    }
    const {materiais,previsto}=await composicao(db,s.materiais);
    servicos.push({...s,materiais,previsto,...(config?{config:calcularServico(entradaServico(config),previsto,s.preco)}:{})});
  }
  const todos=servicos.every(s=>s.config);
  let config=null;
  if(todos){
    if(servicos.length===1)config=servicos[0].config;
    else{
      const cs=servicos.map(s=>s.config), soma=k=>cs.some(c=>c[k]==null)?null:cs.reduce((n,c)=>n+c[k],0);
      const lucro=soma("lucro");
      config={categoria:"Serviços",ativo:true,preco:p.total,atividades:cs.flatMap(c=>c.atividades),minutos:soma("minutos"),maoObra:soma("maoObra"),operacional:soma("operacional"),terceiros:soma("terceiros"),materiais:soma("materiais"),custo:soma("custo"),tributos:soma("tributos"),lucro,margem:lucro===null||!p.total?null:lucro/p.total*100,precoSugerido:soma("precoSugerido")};
    }
  }
  return {...p,servicos,config,nome:servicos.length===1?servicos[0].nome:(servicos[0].nome.slice(0,145)+" + "+(servicos.length-1)+" serviço(s)"),modelo:servicos.length===1?servicos[0].modelo:null,preco:decimal(p.total)};
}
