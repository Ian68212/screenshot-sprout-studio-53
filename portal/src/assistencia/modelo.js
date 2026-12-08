export const etapas = ["Chamado recebido","Identificação pendente","Triagem","Em análise técnica","Aguardando cliente","Aguardando equipamento","Equipamento recebido","Em diagnóstico","Em análise de garantia","Aguardando orçamento","Aguardando aprovação","Aguardando peças","Manutenção programada","Em manutenção","Em teste de qualidade","Aguardando expedição","Equipamento expedido","Concluído","Cancelado","Reaberto"];
export const prioridades=["Baixa","Normal","Alta","Crítica"];
export const canais=["Portal","WhatsApp","E-mail","Telefone","Presencial","Visita técnica","Representante comercial","Outros"];
export const motivos=["Defeito técnico","Garantia","Reclamação","Manutenção corretiva","Manutenção preventiva","Instalação","Treinamento","Dúvida operacional","Solicitação de peças","Problema de transporte","Avaria","Problema de qualidade","Outros"];
export const itensRecebimento=["Embalagem","Estado físico","Amassados e riscos","Oxidação","Componentes ausentes","Acessórios","Cabos e conexões","Intervenção anterior","Condições de segurança"];
export const categoriasFoto=["Vista frontal","Vista traseira","Lateral direita","Lateral esquerda","Vista superior","Placa de identificação","Número de série","Embalagem","Avarias","Local do defeito","Componentes internos","Painel elétrico","Código de erro","Antes do reparo","Durante o reparo","Depois do reparo","Teste final","Expedição","Documento"];
export function erro(status,message){return Object.assign(new Error(message),{status,operacional:true});}
export function texto(value,max=2000,required=false){
 if(value==null)value="";
 if(typeof value!=="string"||value.length>max||required&&!value.trim())throw erro(400,"Confira os campos obrigatórios e o tamanho dos textos.");
 return value.trim();
}
export function escolha(value,options){
 if(!options.includes(value))throw erro(400,"Opção inválida.");
 return value;
}
export const uuid=value=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw erro(400,"Identificador de operação inválido.");return value;};
export const json=value=>typeof value==="string"?JSON.parse(value):value;
export function data(value){
 if(!value)return null;
 const d=new Date(value+"T12:00:00Z");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)throw erro(400,"Data inválida.");
 return value;
}
export const camposChamado={
 empresa:["Razão social",180,true],fantasia:["Nome fantasia",180],documento:["CNPJ ou CPF",22],solicitante:["Solicitante",160,true],
 cargo:["Cargo / função",120],departamento:["Departamento de atendimento",100],telefone:["Telefone / WhatsApp",40],email:["E-mail",180],local:["Unidade / local de instalação",220],
 serie:["Número de série",120],fabricante:["Fabricante registrado",160],modelo:["Modelo",160],produto:["Código do produto",80],nota:["Nota fiscal",100],pedido:["Número do pedido",100],
 compra:["Data de compra",10],instalacao:["Data de instalação",10],bling:["Código do cliente no Bling",50],
 problema:["Relato do cliente",4000,true],codigo:["Código de erro",120],sintomas:["Sintomas e condições de operação",2000],
 responsavel:["Técnico responsável",140],prazo:["Prazo interno",10],risco:["Risco / orientação registrada",800]
};
export function chamado(input){
 const c={};
 for(const [key,[,max,required]] of Object.entries(camposChamado))c[key]=texto(input[key],max,required);
 c.documento=c.documento.replace(/[.\s/-]/g,"").toUpperCase();
 if(c.documento&&!/^(\d{11}|[A-Z0-9]{12}\d{2})$/.test(c.documento))throw erro(400,"Informe um CPF ou CNPJ com o formato correto.");
 if(c.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))throw erro(400,"E-mail inválido.");
 for(const k of ["compra","instalacao","prazo"])c[k]=data(c[k]);
 c.serie=c.serie.toUpperCase();
 c.origem=escolha(input.origem,canais);c.motivo=escolha(input.motivo,motivos);c.prioridade=escolha(input.prioridade,prioridades);
 return c;
}
// Schema shared by the server validator, the internal form and the PDF renderer.
export const operacoes={
 nota:{nome:"Observação interna",campos:{texto:"Observação*"}},
 recebimento:{nome:"Laudo de recebimento",sigla:"LT",acao:"laudos",campos:{embalagem:"Condição da embalagem*",estado:"Estado físico na chegada*",avarias:"Avarias e sinais de intervenção",acessorios:"Acessórios, cabos e conexões",transportadora:"Transportadora",entregador:"Responsável pela entrega",check:"Conferência*",observacoes:"Observações"},opcoes:{check:["Conforme","Não conforme","Não aplicável","Não verificado"]}},
 diagnostico:{nome:"Diagnóstico técnico",campos:{defeito:"Defeito identificado*",testes:"Testes e resultados*",causa:"Causa provável / raiz*",componentes:"Componentes comprometidos",parecer:"Parecer técnico*",solucao:"Solução recomendada*",prazo:"Estimativa de prazo"}},
 garantia:{nome:"Decisão de garantia",acao:"garantia",campos:{resultado:"Situação*",justificativa:"Fundamentação e evidências*",cobertura:"Condições de cobertura",validade:"Vencimento contratual"},opcoes:{resultado:["Em análise","Aguardando documentação","Aprovada","Parcialmente aprovada","Recusada"]}},
 os:{nome:"Ordem de serviço",sigla:"OS",campos:{tecnico:"Técnico(s) responsável(is)*",manutencao:"Tipo de manutenção*",servicos:"Serviços previstos*",diagnostico:"Diagnóstico",autorizacao:"Condição comercial*"},opcoes:{autorizacao:["Sem orçamento aplicável","Exige orçamento aprovado"]}},
 atividade:{nome:"Atividade da OS",campos:{os:"Ordem de serviço*",estado:"Ação*",descricao:"Serviço / motivo*",pecas:"Peças utilizadas",horas:"Horas trabalhadas",custo:"Custos e deslocamento"},opcoes:{estado:["Iniciar","Pausar","Retomar","Finalizar"]}},
 orcamento:{nome:"Orçamento",sigla:"OR",acao:"orcamentos",campos:{os:"Ordem de serviço",servicos:"Descrição do orçamento*",total:"Valor total (R$)*",condicoes:"Condições de pagamento*",validade:"Válido até*",detalhes:"Deslocamento, descontos e tributos"}},
 aprovacao:{nome:"Decisão sobre orçamento",acao:"orcamentos",campos:{orcamento:"Número do orçamento*",resultado:"Decisão*",evidencia:"Responsável e evidência da decisão*"},opcoes:{resultado:["Aprovado","Recusado","Revisão solicitada"]}},
 visita:{nome:"Agendar visita",campos:{data:"Data da visita*",hora:"Horário*",endereco:"Endereço*",tecnico:"Técnico responsável*",objetivo:"Objetivo*",observacoes:"Materiais, deslocamento e despesas"}},
 peca:{nome:"Solicitação de componente",campos:{os:"Ordem de serviço*",produto:"Código / peça*",quantidade:"Quantidade*",movimento:"Solicitação*",detalhes:"Lote, fornecedor e justificativa"},opcoes:{movimento:["Solicitar ao almoxarifado","Solicitar compra","Solicitar fabricação","Registrar devolução solicitada"]}},
 qualidade:{nome:"Teste de qualidade",campos:{os:"Ordem de serviço",inspecao:"Inspeção visual e segurança*",testes:"Testes funcionais e evidências*",resultado:"Resultado*"},opcoes:{resultado:["Aprovado","Reprovado"]}},
 final:{nome:"Laudo técnico final",sigla:"LT",acao:"laudos",campos:{os:"Ordem de serviço",diagnostico:"Diagnóstico e causa*",servicos:"Serviços executados*",pecas:"Peças substituídas",testes:"Testes e resultados*",parecer:"Conclusão técnica*",orientacoes:"Orientações e garantia"}},
 expedicao:{nome:"Expedição",campos:{transportadora:"Transportadora / retirada*",documento:"Documento de transporte",rastreio:"Rastreamento",destinatario:"Destinatário*",endereco:"Endereço*",observacoes:"Embalagem e comprovante"}},
 satisfacao:{nome:"Avaliação do cliente",campos:{nota:"Nota*",comentario:"Comentário"},opcoes:{nota:["1","2","3","4","5"]}}
};
export function camposRegistro(tipo,input){
 const def=operacoes[tipo];
 if(!Object.hasOwn(operacoes,tipo))throw erro(400,"Tipo de registro inválido.");
 const out={};
 for(const [k,label] of Object.entries(def.campos)){
  out[k]=texto(input[k],1500,label.endsWith("*"));
  if(def.opcoes?.[k])escolha(out[k],def.opcoes[k]);
 }
 if(tipo==="orcamento"){
  if(!/^\d{1,9}([,.]\d{1,2})?$/.test(out.total))throw erro(400,"Valor de orçamento inválido.");
  data(out.validade);
 }
 if(tipo==="visita"){data(out.data);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(out.hora))throw erro(400,"Horário inválido.");}
 if(tipo==="peca"&&!/^[1-9]\d{0,5}$/.test(out.quantidade))throw erro(400,"Informe uma quantidade inteira positiva.");
 return out;
}
export function validarFluxo(tipo,dados,events){
 const ult=(k,p=()=>true)=>events.find(e=>e.tipo===k&&p(e));
 const ref=(k,n)=>ult(k,e=>e.numero===n);
 const os=dados.os&&ref("os",dados.os);
 if(dados.os&&!os)throw erro(422,"Selecione uma OS deste protocolo.");
 if(tipo==="aprovacao"){
  const or=ref("orcamento",dados.orcamento);if(!or)throw erro(422,"Orçamento não encontrado neste protocolo.");
  if(ult("orcamento",e=>e.dados.os===or.dados.os).numero!==or.numero)throw erro(422,"Este orçamento já tem uma versão mais recente.");
  if(ult("aprovacao",e=>e.dados.orcamento===or.numero))throw erro(422,"Já existe uma decisão registrada. Emita uma nova versão para revisão.");
 }
 if(tipo==="satisfacao"&&ult("satisfacao"))throw erro(409,"A avaliação deste protocolo já foi registrada.");
 if(tipo==="atividade"){
  const estado=ult("atividade",e=>e.dados.os===dados.os)?.dados.estado;
  const proximas={Iniciar:["Pausar","Finalizar"],Pausar:["Retomar"],Retomar:["Pausar","Finalizar"],Finalizar:[]};
  if(!(estado?proximas[estado]:["Iniciar"]).includes(dados.estado))throw erro(422,"Esta ação não corresponde ao estado atual da OS.");
  if(["Iniciar","Retomar"].includes(dados.estado)&&os.dados.autorizacao==="Exige orçamento aprovado"){
   const or=ult("orcamento",e=>e.dados.os===dados.os);
   if(!or||ult("aprovacao",e=>e.dados.orcamento===or.numero)?.dados.resultado!=="Aprovado")throw erro(422,"A OS exige aprovação do orçamento vigente.");
  }
 }
 if(["final","expedicao"].includes(tipo)&&events.some(e=>e.tipo==="os")){
  if(ult("qualidade")?.dados.resultado!=="Aprovado")throw erro(422,"Registre a aprovação no teste de qualidade.");
  for(const ordem of events.filter(e=>e.tipo==="os"))if(ult("atividade",e=>e.dados.os===ordem.numero)?.dados.estado!=="Finalizar")throw erro(422,"Finalize todas as ordens de serviço.");
 }
 if(tipo==="expedicao"&&!ult("final"))throw erro(422,"Emita o laudo final antes da expedição.");
}
