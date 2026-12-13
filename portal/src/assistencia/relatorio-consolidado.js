import {PDFDocument,StandardFonts,rgb} from "pdf-lib";

// A versão pública é sempre calculada a partir dos registros do chamado.
// Nunca expõe observações internas, conversas, dados de cobrança ou links de terceiros.
const campo=(rotulo,valor)=>[rotulo,String(valor??"").trim()].filter((v,i)=>i===0||v!=="");
const campos=(dados,def)=>def.map(([key,label])=>campo(label,dados?.[key])).filter(x=>x.length===2);
const ultimo=(historico,tipo)=>historico.find(r=>r.tipo===tipo);
const datas=v=>v?new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"—";
export function fotosConsolidadas(historico){
 const ids=[];
 for(const tipo of ["diagnostico","recebimento","final"]){
  const registro=ultimo(historico,tipo);
  for(const id of registro?.dados?.fotos||[])if(Number.isSafeInteger(Number(id))&&Number(id)>0&&!ids.includes(Number(id)))ids.push(Number(id));
 }
 return ids.slice(0,10);
}
export function consolidarAtendimento(chamado,historico,oss=[],{orcamento=false}={}){
 const d=chamado.dados||{},secoes=[];
 const add=(titulo,lista)=>{
  const linhas=lista.filter(row=>row.length===2&&row[1]!==""&&row[1]!==null&&row[1]!==undefined);
  if(linhas.length)secoes.push({titulo,linhas});
 };
 add("Abertura e identificação",[
  campo("Protocolo",chamado.protocolo),campo("Empresa",chamado.empresa),campo("Equipamento",chamado.modelo),
  campo("Número de série",chamado.serie),campo("Origem",d.origem),campo("Solicitante",d.solicitante),
  campo("Problema relatado",d.problema),campo("Sintomas",d.sintomas),campo("Data do chamado",datas(chamado.criado_em)),
 ]);
 const rec=ultimo(historico,"recebimento");
 if(rec){
  add("Recebimento do equipamento",[
   campo("Registrado em",datas(rec.criado_em)),
   ...campos(rec.dados,[["embalagem","Condição da embalagem"],["estado","Estado na chegada"],["avarias","Avarias e intervenções"],["acessorios","Acessórios"],["check","Conferência"],["observacoes","Observações"],["transportadora","Transportadora"]]),
   ...(rec.dados?.checklist||[]).map(x=>campo("Verificação: "+x.item,(x.resultado||"")+(x.obs?" — "+x.obs:""))),
  ]);
 }
 const diag=ultimo(historico,"diagnostico");
 if(diag)add("Avaliação e diagnóstico técnico",[
  campo("Avaliado em",datas(diag.criado_em)),
  ...campos(diag.dados,[["defeito","Defeito identificado"],["testes","Testes realizados"],["causa","Causa provável"],["componentes","Componentes comprometidos"],["parecer","Parecer técnico"],["solucao","Solução recomendada"],["prazo","Prazo previsto"]]),
 ]);
 const garantia=ultimo(historico,"garantia");
 if(garantia)add("Garantia",campos(garantia.dados,[["resultado","Situação"],["justificativa","Justificativa"],["cobertura","Cobertura"]]));
 const budget=orcamento?ultimo(historico,"orcamento"):null;
 if(budget)add("Orçamento autorizado para consulta",campos(budget.dados,[["servicos","Descrição"],["total","Valor total (R$)"],["condicoes","Condições"],["validade","Validade"]]));
 const fluxo=ultimo(historico,"fluxo_at");
 if(fluxo?.dados?.roteiro?.etapas?.length){
  add("Roteiro de testes e execução",fluxo.dados.roteiro.etapas.flatMap((e,i)=>[
   campo("Teste "+(i+1)+": "+e.nome,e.status+" · Responsável: "+(e.responsavel||"Não informado")+" · Previsto: "+(e.previstoMinutos||0)+" minutos"),
   ...(e.checklist||[]).map(p=>campo("Conferência", (p.feito?"Concluída: ":"Pendente: ")+p.nome))
  ]));
 }
 const qualidade=ultimo(historico,"qualidade");
 if(qualidade)add("Testes de qualidade",campos(qualidade.dados,[["inspecao","Inspeção visual"],["testes","Testes funcionais"],["resultado","Resultado"]]));
 if(oss.length)add("Serviços realizados na oficina",oss.map(o=>campo("OS RX-"+String(o.id).padStart(6,"0"),"Situação: "+o.fase)));
 const final=ultimo(historico,"final");
 if(final)add("Laudo técnico final",[
  campo("Emitido em",datas(final.criado_em)),
  ...campos(final.dados,[["diagnostico","Diagnóstico"],["servicos","Serviços executados"],["pecas","Peças substituídas"],["testes","Testes finais"],["parecer","Conclusão técnica"],["orientacoes","Orientações"]]),
 ]);
 const exp=ultimo(historico,"expedicao");
 if(exp)add("Expedição e entrega",campos(exp.dados,[["transportadora","Transportadora ou retirada"],["documento","Documento"],["rastreio","Rastreio"],["destinatario","Destinatário"],["observacoes","Observações"]]));
 return {protocolo:chamado.protocolo,cliente:chamado.empresa,status:chamado.status,
  atualizadoEm:chamado.atualizado_em||historico[0]?.criado_em||chamado.criado_em,
  secoes,
  fotos:fotosConsolidadas(historico),
  videos:[[rec,"Vídeo do recebimento"],[diag,"Vídeo da avaliação técnica"]].filter(([r])=>Number.isSafeInteger(Number(r?.dados?.video))&&Number(r?.dados?.video)>0).map(([r,titulo])=>({id:Number(r.dados.video),titulo})),
  versaoPublica:historico[0]?.id||0,
 };
}
