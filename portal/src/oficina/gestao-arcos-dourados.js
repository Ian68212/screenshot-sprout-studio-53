import { projetarRecebimento } from "./previsao-arcos.js";
import { controleDaOrdem, dataISO, maisDias } from "./controle-arcos.js";
import { mapping, project } from "./contas-receber.js";
import { baseLocal } from "../erp-local.js";
import { urlPublicada } from "./relatorio.js";
import { falhar, rotuloMaquina } from "./base.js";
const json = v => typeof v === "string" ? JSON.parse(v) : v || {};
// Espelha as obrigações fiscais da ficha da OS, sem alterar os documentos.
export function projetarNotasFiscais(dados={}, documentos=[], eventos=[]){
  const dispensas=new Map();
  let dispensaGlobal=false;
  for(const evento of eventos){
    try{
      const d=json(evento.dados);
      if(evento.tipo==="ignorar-etapa-fiscal")dispensaGlobal=true;
      else if(evento.tipo==="dispensa-fiscal-item"&&["nfe","nfse","remessa","retorno"].includes(d.item))dispensas.set(d.item,d.dispensado===true);
    }catch{}
  }
  const definicoes=[
    ["nfse","NFS-e",n=>n.estado==="Autorizado"&&!!n.protocolo],
    ["nfe","NF-e",n=>n.estado==="Autorizado"&&!!n.protocolo],
    ["remessa","Remessa",n=>n.estado==="Registrado"],
    ["retorno","Retorno",n=>n.estado==="Registrado"||(n.estado==="Autorizado"&&!!n.protocolo)]
  ];
  return Object.fromEntries(definicoes.map(([chave,tipo,validar])=>{
    const notas=documentos.filter(n=>n.tipo===tipo&&validar(n));
    const dispensada=dispensaGlobal||dispensas.get(chave)===true||(chave==="nfe"&&!dispensas.has(chave)&&dados.notaProdutoNaoNecessaria===true);
    return [chave,{
      status:notas.length?"emitida":dispensada?"nao_necessaria":"pendente",
      numeros:[...new Set(notas.map(n=>String(json(n.dados).numero||"")).filter(Boolean))].join(", "),
      externa:notas.some(n=>json(n.dados).externa===1)
    }];
  }));
}
const eligible = "o.excluida_em IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede'";
export function financeiro(rows, cols, map) {
  let value=0,paid=0,saldo=0,ativos=0,conferir=false;
  for(const r of rows){
    if(!r.id || Number(r.vinculos)!==1 || r.modulo!=="contas_receber"){conferir=true;continue;}
    try {
      const t=project(r,cols,map,{}, {type:"os",label:"OS"});
      if(t.revisar){conferir=true;continue;}
      if(t.situacao==="Cancelada")continue;
      ativos++;value+=t.valor;paid+=t.recebido;saldo+=t.saldo;
    }catch{conferir=true;}
  }
  return {value,paid,saldo,ativos,conferir,situacaoFinanceira:conferir?"Conferir":!ativos?"Sem lançamento":saldo>0?(paid>0?"Parcial":"A receber"):paid>0?"Pago":"Conferir"};
}
function titulosProjetados(rows,cols,map){
  return rows.map(r=>{
    if(!r.id||Number(r.vinculos)!==1||r.modulo!=="contas_receber")return {revisar:true};
    try{return project(r,cols,map,{}, {type:"os",label:"OS"});}catch{return {revisar:true};}
  });
}
const datasValidas=xs=>[...new Set(xs.map(dataISO).filter(Boolean))].sort();
export function titulosEfetivosPorFase(fase,titulos=[]){
  const normalizada=String(fase??"").trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  return ["concluida","entregue"].includes(normalizada)?titulos:[];
}
function resumoParcelas(parcelas,conferir,hoje){
  const ativos=parcelas.length,value=parcelas.reduce((s,t)=>s+t.valor,0),paid=parcelas.reduce((s,t)=>s+t.recebido,0),saldo=parcelas.reduce((s,t)=>s+t.saldo,0);
  const abertos=parcelas.filter(t=>t.saldo>0),vencimentos=datasValidas(parcelas.map(t=>t.vencimento)),abertosDatas=datasValidas(abertos.map(t=>t.vencimento));
  const situacaoFinanceira=conferir?"Conferir":!ativos?"Sem previsão":!saldo&&paid?"Recebida":abertosDatas.some(d=>d<hoje)?"Vencida":abertosDatas.includes(hoje)?"Vence hoje":paid>0?"Parcialmente recebida":saldo>0?"A vencer":"Conferir";
  return {value,paid,saldo,ativos,conferir,situacaoFinanceira,vencimentos,vencimento:abertosDatas[0]||vencimentos[0]||"",pagamentos:datasValidas(parcelas.filter(t=>t.recebido>0).map(t=>t.dataRecebimento))};
}
function prazoDasParcelas(parcelas,emissoes){
  if(emissoes.length!==1)return [];
  return [...new Set(parcelas.map(t=>(Date.parse(t.vencimento+"T00:00:00Z")-Date.parse(emissoes[0]+"T00:00:00Z"))/86400000).filter(n=>Number.isSafeInteger(n)&&n>=0))].sort((a,b)=>a-b);
}
export async function gestaoArcos(db, query={}, {controleNotas=false,financeiroPermitido=true}={}) {
  const base=financeiroPermitido?await baseLocal():null,
    cols=base?.resumo?.contas_receber?.colunas,
    map=financeiroPermitido?mapping(cols):{};
  const os=await db("SELECT o.id,o.fase,o.sigla,o.dados,o.entrada,o.maquina,o.pedido,DATE_FORMAT(o.criado_em,'%Y-%m-%d') AS criado_data,p.token FROM of_os o LEFT JOIN of_publicacao p ON p.os=o.id WHERE "+eligible+" ORDER BY o.id DESC LIMIT 10001");
  if(os.length>10000)falhar(422,"Volume acima do limite de consulta. Solicite revisão da paginação.");
  const tit=financeiroPermitido
    ?await db("SELECT t.os,r.id,r.versao,r.modulo,r.dados,(SELECT COUNT(*) FROM of_titulo x WHERE x.registro=t.registro) AS vinculos FROM of_titulo t JOIN of_os o ON o.id=t.os LEFT JOIN rp_erp_registro r ON r.id=t.registro WHERE t.tipo='contas_receber' AND "+eligible)
    :[];
  const docs=await db("SELECT d.os,d.tipo,d.estado,d.dados,d.protocolo FROM of_documento d JOIN of_os o ON o.id=d.os WHERE "+eligible);
  const eventosFiscais=await db("SELECT e.os,e.tipo,e.dados FROM of_evento e JOIN of_os o ON o.id=e.os WHERE "+eligible+" AND e.tipo IN ('ignorar-etapa-fiscal','dispensa-fiscal-item') ORDER BY e.id");
  const orcs=financeiroPermitido?await db("SELECT b.os,b.preco,b.situacao FROM of_orcamento b JOIN of_os o ON o.id=b.os WHERE "+eligible+" AND b.id=(SELECT MAX(x.id) FROM of_orcamento x WHERE x.os=b.os)"):[];
  const pedidos=await db("SELECT o.id,p.numero FROM of_os o JOIN cp_pedidos p ON p.id=o.pedido WHERE "+eligible);
  const by=(rows,key)=>{const m=new Map();for(const r of rows){const k=String(r[key]);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;};
  const ts=by(tit,"os"),ds=by(docs,"os"),ps=by(pedidos,"id"),bs=by(orcs,"os"),es=by(eventosFiscais,"os");
  const hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const ordens=os.map(o=>{
    const d=json(o.dados),e=json(o.entrada),dest=d.destino||d.destinoPreparado||{},
      titulosProjetadosOs=financeiroPermitido?titulosProjetados(ts.get(String(o.id))||[],cols,map):[],
      titulos=titulosEfetivosPorFase(o.fase,titulosProjetadosOs),
      parcelas=financeiroPermitido
        ?titulos.filter(t=>!t.revisar&&t.situacao!=="Cancelada").map(t=>({vencimento:t.vencimento,dataRecebimento:t.dataRecebimento,valor:t.valor,recebido:t.recebido,saldo:t.saldo}))
        :[],
      f=financeiroPermitido
        ?resumoParcelas(parcelas,titulos.some(t=>t.revisar),hoje)
        :{value:0,paid:0,saldo:0,ativos:0,conferir:false,situacaoFinanceira:"Restrito",vencimentos:[],vencimento:"",pagamentos:[]};
    const notasAutorizadas=(ds.get(String(o.id))||[]).filter(n=>["NF-e","NFS-e"].includes(n.tipo)&&n.estado==="Autorizado");
    const emissoes=datasValidas(notasAutorizadas.map(n=>json(n.dados).data));
    const notas=(types,states)=>[...new Set((ds.get(String(o.id))||[]).filter(n=>types.includes(n.tipo)&&states.includes(n.estado)).map(n=>String(json(n.dados).numero||"")).filter(Boolean))].join(", ");
    const orcamento=bs.get(String(o.id))?.[0];
    const {previsaoServico,saldoProjetado,valorProjetado}=projetarRecebimento({financeiroPermitido,titulos,financeiro:f,orcamento,fase:o.fase});
    const ordem={id:o.id,os:"OS RX-"+String(o.id).padStart(6,"0"),date:String(e.horario||((d.destinoPreparado&&o.criado_data)||"")).slice(0,10),dataCadastro:!e.horario&&!!d.destinoPreparado,valorServico:financeiroPermitido?Number(bs.get(String(o.id))?.[0]?.preco||0):0,origin:o.sigla||"",dest:dest.sigla||dest.unidade||"",equipment:d.tipo||d.modelo||"",order:dest.pedido?.numero||ps.get(String(o.id))?.[0]?.numero||dest.numero||d.pedidoNumero||"",status:o.fase==="Concluída"?"Aguardando coleta":o.fase,nf:notas(["NF-e","NFS-e"],["Autorizado"]),remessa:notas(["Remessa"],["Registrado","Autorizado"]),retorno:notas(["Retorno"],["Autorizado","Registrado"]),plaqueta:rotuloMaquina(o.maquina),serie:d.serieFabricante||"",romaneio:d.romaneio||"",link:o.token?urlPublicada(o.id,o.token):"",...f,previsaoServico,saldoProjetado,valorProjetado,situacaoFinanceira:previsaoServico?"Previsão sem título":f.situacaoFinanceira,temProduto:notasAutorizadas.some(n=>n.tipo==="NF-e"),nfEmitida:notasAutorizadas.length>0,nfExterna:notasAutorizadas.some(n=>json(n.dados).externa===1),parcelas,emissoes,emissao:emissoes[0]||"",prazos:prazoDasParcelas(parcelas,emissoes)};
    ordem.notasFiscais=projetarNotasFiscais(d,ds.get(String(o.id))||[],es.get(String(o.id))||[]);
    if(controleNotas){
      ordem.controle=controleDaOrdem({dados:d,ordem,documentos:ds.get(String(o.id))||[],titulos,ultimoOrcamento:bs.get(String(o.id))?.[0]});
    }
    return ordem;
  });
  const consulta=financeiroPermitido
    ?query
    :{...query,finStatus:"",dateMode:["recebimento","emissao"].includes(query.dateMode)?query.dateMode:"recebimento",category:[1,2].includes(Number(query.category))?0:query.category,sort:["value","paid","saldo","vencimento","situacaoFinanceira"].includes(query.sort)?"os":query.sort};
  const painel=filtrarArcos(ordens,consulta,hoje);
  if(!financeiroPermitido)delete painel.basesImposto;
  return {...painel,financeiroPermitido};
}
export function filtrarArcos(ordens,query={},hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date())){
  const keys=["origin","dest","equipment","status"],sorts=["os","date",...keys,"order","nf","remessa","retorno","value","paid","saldo","emissao","vencimento","situacaoFinanceira"];
  const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const modo=["recebimento","emissao","vencimento","pagamento"].includes(query.dateMode)?query.dateMode:"recebimento";
  const period=String(query.period??"0"),dias=[30,60,90].includes(Number(period))?Number(period):90;
  let de="",ate="";
  if(period==="custom"){
    de=dataISO(query.from);ate=dataISO(query.to);
    if(!de||!ate||de>ate)falhar(422,"Informe o período inicial e final válido.");
  }else if(period!=="0"){
    if(modo==="vencimento"&&period.startsWith("next")){
      const n=Number(period.slice(4));de=hoje;ate=maisDias(hoje,[30,60,90].includes(n)?n:90);
    }else{de=maisDias(hoje,-dias);ate=hoje;}
  }
  const temPeriodo=!!de, dentro=d=>!!d&&(!temPeriodo||d>=de&&d<=ate);
  const busca=norm(query.search).slice(0,200);
  const base=ordens.flatMap(d=>{
    if(!keys.every(k=>!query[k]||String(d[k])===String(query[k]))||busca&&!norm([d.os,d.order,d.plaqueta,d.serie,d.equipment,d.origin,d.dest,d.romaneio,d.nf].join(" ")).includes(busca))return [];
    if(modo==="vencimento"||modo==="pagamento"){
      const parcelas=(d.parcelas||[]).filter(t=>modo==="vencimento"?dentro(t.vencimento):t.recebido>0&&dentro(t.dataRecebimento));
      if(!parcelas.length)return [];
      const r={...d,...resumoParcelas(parcelas,d.conferir,hoje),previsaoServico:0,parcelas,prazos:prazoDasParcelas(parcelas,d.emissoes||[])};
      r.saldoProjetado=r.saldo;r.valorProjetado=r.value;
      // Exportação de controle fiscal mantém o valor da NF; vencimentos são os títulos filtrados.
      if(r.controle)r.controle={...r.controle,vencimentos:r.vencimentos};
      return [r];
    }
    if(temPeriodo&&!(modo==="emissao"?(d.emissoes||[]).some(dentro):dentro(d.date)))return [];
    if(modo==="emissao"&&!temPeriodo&&!(d.emissoes||[]).length)return [];
    return [d];
  }).filter(d=>!query.finStatus||d.situacaoFinanceira===query.finStatus);
  const match=(d,i)=>[true,(d.saldoProjetado??d.saldo)>0,d.ativos>0&&d.saldo===0&&d.paid>0&&!d.conferir,!(d.nfEmitida??!!d.nf),!!(d.nfEmitida??d.nf),!!d.remessa,!!d.retorno][i];
  const sum=(rows,k)=>rows.reduce((s,d)=>s+Number(d[k]??(k==="saldoProjetado"?d.saldo:k==="valorProjetado"?d.value:0)??0),0);
  const indicadores=Array.from({length:7},(_,i)=>{const rows=base.filter(d=>match(d,i));return {quantidade:rows.length,valor:sum(rows,i===1?"saldoProjetado":i===2?"paid":"valorProjetado")};});
  const resumo={valor:sum(base,"valorProjetado"),recebido:sum(base,"paid"),saldo:sum(base,"saldoProjetado"),saldoLancado:sum(base,"saldo"),previsaoServico:sum(base,"previsaoServico"),pendenteNF:sum(base.filter(d=>!(d.nfEmitida??!!d.nf)),"saldoProjetado"),conferir:base.filter(d=>d.conferir).length};
  const categoria=Number(query.category)||0,sort=sorts.includes(query.sort)?query.sort:"os",dir=query.dir==="desc"?-1:1;
  const rows=base.filter(d=>match(d,categoria)).sort((a,b)=>(typeof a[sort]==="number"?(sort==="saldo"?(a.saldoProjetado??a.saldo)-(b.saldoProjetado??b.saldo):sort==="value"?(a.valorProjetado??a.value)-(b.valorProjetado??b.value):a[sort]-b[sort]):String(a[sort]).localeCompare(String(b[sort]),"pt-BR",{numeric:true}))*dir);
  // Uma linha por OS do filtro ativo, antes de paginar. Remessa e retorno não são faturamento.
  // A referência trimestral inclui as OS de serviço fora da seleção e da página.
  const trimestre=d=>{
    if(!d.nfEmitida||d.temProduto||d.conferir)return null;
    const periodos=new Set((d.emissoes||[]).map(data=>data.slice(0,4)+"T"+Math.ceil(Number(data.slice(5,7))/3)));
    return periodos.size===1?[...periodos][0]:null;
  };
  const totais=new Map();
  for(const d of ordens){
    const chave=trimestre(d),valor=d.valorProjetado??d.value;
    if(chave&&Number.isSafeInteger(valor)&&valor>0)totais.set(chave,(totais.get(chave)||0)+valor);
  }
  const basesImposto=rows.map(d=>({produto:!!d.temProduto,trimestre:trimestre(d),receitaTrimestre:totais.get(trimestre(d))||0,id:String(d.id),saldo:d.saldoProjetado??d.saldo,valor:d.valorProjetado??d.value,
    emitida:d.nfEmitida??!!d.nf,previsao:d.previsaoServico||0,conferir:!!d.conferir}));
  const solicitado=Math.trunc(Number(query.pageSize)||20),pageSize=Math.min(1000,Math.max(1,solicitado));
  const paginas=Math.max(1,Math.ceil(rows.length/pageSize)),pagina=Math.min(paginas,Math.max(1,Math.trunc(Number(query.page)||1)));
  const opcoesFiltros=Object.fromEntries(keys.map(k=>[k,[...new Set(ordens.map(d=>d[k]).filter(Boolean))].sort()]));
  return {basesImposto,ordens:query.export==="1"?rows:rows.slice((pagina-1)*pageSize,pagina*pageSize),unidade:"centavos",dateMode:modo,periodo:{de,ate},total:rows.length,pagina,paginas,pageSize,indicadores,resumo,opcoesFiltros};
}


