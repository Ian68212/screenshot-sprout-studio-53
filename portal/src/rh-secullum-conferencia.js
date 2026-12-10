const dia = value => String(value ?? "").slice(0,10);
const normal=v=>String(v??"").trim();
const par=(r,c)=>normal(r[c.startsWith("Entrada")?"Saida"+c.slice(-1):"Entrada"+c.slice(-1)]);
export async function conferir(api,op,f,p){
  if(op==="afastar"||op==="remover"){
    const rows=await api.listarAfastamentosSecullum(f,p.inicio,p.inicio);
    const iguais=rows.filter(x=>dia(x.Inicio??x.inicio)===p.inicio&&dia(x.Fim??x.fim)===p.fim);
    if(!iguais.length)return op==="afastar"?"aplicar":"pronto";
    const x=iguais[0],motivo=x.Motivo??x.motivo,codigo=x.JustificativaNome??x.justificativaNome;
    if(iguais.length!==1)return "conflito";
    if(op==="afastar")return motivo===p.motivo&&codigo===p.codigo?"pronto":"conflito";
    return motivo===p.anterior.motivo&&codigo===p.anterior.justificativaNome?"aplicar":"conflito";
  }
  const datas=[p.data??p.dia,p.data??p.diaDestino].sort();
  const rows=(await api.listarBatidasSecullum(...datas)).filter(x=>Number(x.FuncionarioId)===Number(f.Id));
  const doDia=d=>rows.filter(x=>dia(x.Data)===d);
  if(datas.some(d=>doDia(d).length>1))return "conflito";
  const r=doDia(p.data??p.dia)[0]??{};
  if(op==="justificar"){
    const a=r["Entrada"+p.grupo],b=r["Saida"+p.grupo];
    if(a===p.codigo&&b===p.codigo)return "pronto";
    const antes=JSON.parse(p.anterior)[0]??[];
    return normal(a)===normal(antes[0])&&normal(b)===normal(antes[1])?"aplicar":"conflito";
  }
  const atual=normal(r[p.coluna]);
  if(op==="mover"){
    const alvo=doDia(p.diaDestino)[0]??{}, destino=normal(alvo[p.destino]);
    if(!atual&&destino===p.origem)return "pronto";
    if(p.dia!==p.diaDestino&&Object.entries(alvo).some(([k,v])=>/^(Entrada|Saida)[1-5]$/.test(k)&&normal(v)===p.origem))return "conflito";
    return atual===p.origem&&!destino?"aplicar":"conflito";
  }
  if(atual===normal(p.hora))return "pronto";
  if(atual!==normal(p.anterior)|| (par(r,p.coluna)&&!/^\d\d:\d\d(:\d\d)?$/.test(par(r,p.coluna))))return "conflito";
  if(atual){
    const fontes=await api.fontesMarcacoes(f,p.data,p.data);
    const matches=fontes.filter(x=>Number(x.FuncionarioId)===Number(f.Id)&&dia(x.Data)===p.data&&normal(x.Hora).slice(0,5)===atual.slice(0,5));
    if(matches.length!==1||String(matches[0].Tipo)!=="1"||Object.entries(r).filter(([k,v])=>/^(Entrada|Saida)[1-5]$/.test(k)&&normal(v)===atual).length!==1)return "conflito";
  }
  return "aplicar";
}
