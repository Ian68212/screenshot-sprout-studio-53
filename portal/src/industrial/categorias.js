import { ok, nome } from "./plano.js";

const padrao = [
  ["Produtos acabados",["Equipamentos","Produtos para revenda","Kits"]],
  ["Componentes e peças",["Componentes fabricados","Peças compradas","Componentes elétricos","Componentes mecânicos"]],
  ["Matérias-primas",["Chapas","Barras e tubos","Perfis","Metais"]],
  ["Consumíveis industriais",["Gases industriais","Produtos químicos","Lubrificantes","Soldagem","Abrasivos","Selantes e adesivos"]],
  ["Equipamentos de proteção — EPI",["Proteção das mãos","Proteção respiratória","Proteção auditiva","Proteção ocular","Proteção da cabeça","Proteção corporal","Proteção dos pés"]],
  ["Ferramentas e acessórios",["Ferramentas manuais","Ferramentas de corte","Instrumentos de medição"]],
  ["Uso e consumo geral",["Limpeza","Higiene","Administrativo"]],
  ["Embalagens e expedição",["Caixas","Proteção","Pallets"]]
];
export function categoriasPadrao() {
  return Object.fromEntries(padrao.map(([nome, subs],i)=>[i+1,{id:i+1,nome,ativo:true,subs:subs.map((nome,j)=>({id:j+1,nome,ativo:true}))}]));
}
const estados=["Sólido","Líquido","Gasoso","Pastoso","Não se aplica"];
const fins=["Fabricação","Manutenção","Fabricação e manutenção","Venda","Venda e uso interno","Proteção individual","Uso interno","Expedição"];
export function classificarMaterial(s,m,b) {
  if (!Object.hasOwn(b,"categoria")) return;
  const cats=s.categorias||categoriasPadrao();
  const categoria=Number(b.categoria||0), subcategoria=Number(b.subcategoria||0);
  ok(Number.isSafeInteger(categoria)&&categoria>=0&&Number.isSafeInteger(subcategoria)&&subcategoria>=0,"Classificação inválida.");
  const c=cats[categoria], sub=c?.subs.find(x=>x.id===subcategoria);
  ok(!categoria||c&&(c.ativo||Number(m.categoria)===categoria),"Categoria não disponível.");
  ok(!subcategoria||categoria&&sub&&(sub.ativo||Number(m.categoria)===categoria&&Number(m.subcategoria)===subcategoria),"Subcategoria não pertence à categoria ou está inativa.");
  const estado=b.estadoFisico||"", finalidade=b.finalidade||"";
  ok(!estado||estados.includes(estado),"Estado físico inválido.");
  ok(!finalidade||fins.includes(finalidade),"Finalidade inválida.");
  Object.assign(m,{categoria,subcategoria,estadoFisico:estado,finalidade});
}
export function sugerirClassificacao(m) {
  if(Object.hasOwn(m,"categoria")) return;
  const codigo=String(m.codigo||"");
  const mapa={"001":[1,1],"002":[2,1],"003":[2,1],"004":[4,6],"005":[3,2],"006":[3,2],"007":[4,4],"008":[4,1],"009":[4,6],"010":[4,4],"011":[4,6],"012":[4,4],"013":[4,2],"014":[3,1],"015":[2,2],"016":[2,2],"017":[2,2],"018":[2,2],"019":[4,6],"020":[3,4],"021":[2,2],"022":[2,2],"023":[4,5],"024":[4,5],"025":[4,2],"026":[7,1],"027":[8,2],"028":[8,2]};
  const p=codigo.startsWith("PIL-EV-")?mapa[codigo.slice(7)]:null;
  if(p){m.categoria=p[0];m.subcategoria=p[1];m.estadoFisico=codigo==="PIL-EV-008"?"Gasoso":codigo==="PIL-EV-025"?"Líquido":"";m.finalidade=codigo==="PIL-EV-001"?"Venda":"Fabricação e manutenção";}
  else if(m.fabricar&&m.classe==="Produto acabado"){m.categoria=1;m.subcategoria=0;}
  else if(m.fabricar&&m.classe==="Componente"){m.categoria=2;m.subcategoria=1;}
}
export function gerenciarCategoria(s,b) {
  const cats=s.categorias??=categoriasPadrao(), id=Number(b.id||0), subId=Number(b.subId||0);
  ok(Number.isSafeInteger(id)&&id>=0&&Number.isSafeInteger(subId)&&subId>=0,"Identificador inválido.");
  const c=cats[id];
  const norm=v=>v.normalize("NFKC").trim().toLocaleLowerCase("pt-BR");
  const unico=(lista,n,id)=>ok(!lista.some(x=>x.id!==id&&norm(x.nome)===norm(n)),"Nome já cadastrado.");
  if(b.operacao==="categoria"){
    const n=nome(b.nome,80);
    unico(Object.values(cats),n,id);
    if(id){ok(c,"Categoria não localizada.");c.nome=n;}
    else {ok(Object.keys(cats).length<100,"Limite de categorias.");const k=Math.max(0,...Object.keys(cats).map(Number))+1;cats[k]={id:k,nome:n,ativo:true,subs:[]};}
  }else if(b.operacao==="subcategoria"){
    ok(c&&c.ativo,"Categoria não disponível.");
    const n=nome(b.nome,80);unico(c.subs,n,subId);
    if(subId){const sub=ok(c.subs.find(x=>x.id===subId),"Subcategoria não localizada.");sub.nome=n;}
    else {ok(c.subs.length<100,"Limite de subcategorias.");const k=Math.max(0,...c.subs.map(x=>x.id))+1;c.subs.push({id:k,nome:n,ativo:true});}
  }else if(b.operacao==="ativar"){
    ok(c,"Categoria não localizada.");const x=subId?ok(c.subs.find(x=>x.id===subId),"Subcategoria não localizada."):c;
    ok(typeof b.ativo==="boolean","Situação inválida.");x.ativo=b.ativo;
  }else ok(false,"Operação de categoria inválida.");
}
