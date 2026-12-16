// Leitura conservadora de DANFE: não inventa itens nem confirma autorização SEFAZ.
const digitos = s => String(s || "").replace(/\D/g, "");
export function chaveDanfeRemessa(texto) {
  const candidatos = [...new Set((String(texto).match(/(?:\b\d{4}\s+){10}\d{4}\b|\b\d{44}\b/g) || []).map(digitos))];
  const validas = candidatos.filter(k => {
    if (k.length !== 44 || k.slice(20,22) !== "55") return false;
    let soma=0;
    for(let i=42;i>=0;i--) soma+=Number(k[i])*(2+(42-i)%8);
    const resto=soma%11;
    return Number(k[43])===(resto<2?0:11-resto);
  });
  return validas.length===1?validas[0]:"";
}
export function extrairDadosRemessaPdf(texto, cnpj, textoPosicional=texto) {
  cnpj=digitos(cnpj);
  const bruto=String(texto || "").replace(/\s+/g," ").trim();
  const chave=chaveDanfeRemessa(bruto);
  if (!chave) throw Error("Chave de acesso não identificada com segurança.");
  if (chave.slice(6,20)===cnpj) throw Error("O emitente não pode ser a própria Rodrinoxpro.");
  if (!/REMESSA\s+(?:PARA\s+)?(?:CONSERTO|REPARO|MANUTEN[ÇC][ÃA]O)/i.test(bruto))
    throw Error("Natureza de remessa para conserto não identificada.");
  const destinatario=bruto.match(/DESTINAT[ÁA]RIO\s*\/\s*REMETENTE(.*?)(?:FATURA|C[ÁA]LCULO\s+DO\s+IMPOSTO|TRANSPORTADOR)/i)?.[1]||"";
  if (!cnpj || !(destinatario.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g)||[]).some(x=>digitos(x)===cnpj))
    throw Error("Destinatário Rodrinoxpro não identificado no DANFE.");
  const pessoa=bruto.match(/RECEBEMOS\s+DE\s+\(?(.+?)\)?\s+OS\s+PRODUTOS/i)?.[1]?.trim();
  const data=bruto.match(/Emiss[ãa]o\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  if (!pessoa || pessoa.length>200 || !data) throw Error("Remetente ou data não identificados.");
  const iso=data[3]+"-"+data[2]+"-"+data[1], dia=new Date(iso+"T00:00:00Z");
  if(!Number.isFinite(dia.getTime())||dia.toISOString().slice(0,10)!==iso||chave.slice(2,6)!==data[3].slice(2)+data[2])
    throw Error("Data de emissão inconsistente.");
  const itens=new Map();
  const tabela=String(textoPosicional||texto).replace(/\s+/g," ");
  const secoes=[...tabela.matchAll(/DADOS\s+DOS\s+PRODUTOS\s*\/\s*SERVI[ÇC]OS(.*?)(?=C[ÁA]LCULO\s+DO\s+ISSQN|DADOS\s+ADICIONAIS|$)/gi)];
  if(!secoes.length)throw Error("Tabela de itens não identificada.");
  for(const [,secao] of secoes){
    // PDF.js pode extrair os rótulos das alíquotas em ordem diferente.
    // Só aceita o início de uma linha completa após os campos de identificação.
    const cabecalho=secao.match(/(?:ICMS\s+IPI|AL[IÍ]Q\.?\s+IPI)\s+(.+)$/i)?.[1];
    let corpo=cabecalho;
    if(!corpo && /NCM/i.test(secao) && /CFOP/i.test(secao) && /QTDE|QUANTIDADE/i.test(secao)){
      const limite=secao.search(/\b(?:QTDE|QUANTIDADE)\b/i);
      const trecho=secao.slice(limite);
      // O código numérico do produto deve preceder a descrição e o NCM.
      const primeira=trecho.match(/(?:^|\s)(\d{4,80}\s+[^\s].*?\s+\d{8}\s+\d{2,3}\s+[56]\.?915\s+[A-Z0-9]{1,8}\s+\d+(?:\.\d{3})*,\d{2,4})/i);
      if(primeira) corpo=trecho.slice(primeira.index+primeira[0].indexOf(primeira[1]));
    }
    if(!corpo)throw Error("Cabeçalho da tabela de itens não identificado.");
    const linha=/^([A-Z0-9_.\/-]{1,80})\s+(.+?)\s+(\d{8})\s+(\d{2,3})\s+([56]\.?915)\s+([A-Z0-9]{1,8})\s+(\d+(?:\.\d{3})*,\d{2,4})\s+(?:(?:\d+(?:\.\d{3})*,\d{2,4})\s+){7}\d+(?:\.\d{3})*,\d{2,4}(?:\s+|$)/i;
    let resto=corpo.trim();
    while(resto){
      const m=resto.match(linha);
      if(!m||/\b\d{8}\s+\d{2,3}\s+[56]\.?\d{3}\b/.test(m[2]))throw Error("Não foi possível separar todos os itens e quantidades.");
      const qtd=Number(m[7].replace(/\./g,"").replace(",","."));
      if(!Number.isFinite(qtd)||qtd<=0||qtd>1e8)throw Error("Quantidade inválida.");
      const unidades=Math.round(qtd*10000);
      itens.set(m[1],(itens.get(m[1])||0)+unidades);
      resto=resto.slice(m[0].length).trim();
      if(itens.size>200)throw Error("Quantidade de itens acima do limite.");
    }
  }
  if(!itens.size)throw Error("Nenhum item identificado.");
  const numero=String(Number(chave.slice(25,34)));
  if(numero==="0")throw Error("Número da nota inválido.");
  return {chaveEntrada:chave,numero,pessoa,data:iso,itensRemessa:[...itens].map(([codigo,qtd])=>codigo+";"+(qtd/10000).toFixed(4)).join("\n")};
}
