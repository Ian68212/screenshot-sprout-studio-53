import {data,erro,prioridades,etapas,motivos,texto} from "./modelo.js";
const clock=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const minutos=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
export const padraoSla={inicio:"08:00",fim:"18:00",dias:[1,2,3,4,5],feriados:[],regras:[]};
export function validarSla(cfg){
 if(!clock(cfg.inicio)||!clock(cfg.fim)||cfg.inicio>=cfg.fim)throw erro(400,"Confira o início e o fim do expediente.");
 if(!Array.isArray(cfg.dias)||!cfg.dias.length||cfg.dias.some(d=>!Number.isInteger(d)||d<0||d>6))throw erro(400,"Selecione os dias úteis.");
 if(!Array.isArray(cfg.feriados)||cfg.feriados.length>150||cfg.feriados.some(v=>!data(v)))throw erro(400,"Confira as datas de feriados.");
 if(!Array.isArray(cfg.regras)||cfg.regras.length>150)throw erro(400,"Limite de 150 regras.");
 const regras=cfg.regras.map(r=>{
  for(const [k,opts] of [["prioridade",prioridades],["motivo",motivos],["etapa",etapas]])if(r[k]&&!opts.includes(r[k]))throw erro(400,"Filtro de regra inválido.");
  if(!["Primeira resposta","Diagnóstico","Resolução"].includes(r.alvo)||!Number.isInteger(r.horas)||r.horas<1||r.horas>720)throw erro(400,"Informe um prazo interno entre 1 e 720 horas úteis.");
  return {alvo:r.alvo,horas:r.horas,prioridade:r.prioridade||"",motivo:r.motivo||"",etapa:r.etapa||"",departamento:texto(r.departamento,100)};
 });
 return {inicio:cfg.inicio,fim:cfg.fim,dias:[...new Set(cfg.dias)],feriados:[...new Set(cfg.feriados)],regras};
}
export function limiteUtil(inicio,horas,cfg){
 // Business calendars are evaluated with local São Paulo dates and times.
 const parts=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(inicio));
 const p=Object.fromEntries(parts.map(i=>[i.type,i.value]));
 let dia=new Date(Date.UTC(+p.year,+p.month-1,+p.day)),at=+p.hour*60+Number(p.minute),resto=horas*60;
 const ini=minutos(cfg.inicio),fim=minutos(cfg.fim);
 while(resto>0){
  const date=dia.toISOString().slice(0,10);
  if(cfg.dias.includes(dia.getUTCDay())&&!cfg.feriados.includes(date)){
   at=Math.max(at,ini);
   const disponivel=Math.max(0,fim-at);
   if(resto<=disponivel){const t=at+resto;return date+" "+String(Math.floor(t/60)).padStart(2,"0")+":"+String(t%60).padStart(2,"0");}
   resto-=disponivel;
  }
  dia.setUTCDate(dia.getUTCDate()+1);at=ini;
 }
}
export function prazosChamado(c,cfg){
 const resultados={};
 const matching=cfg.regras.filter(r=>(!r.prioridade||c.prioridade===r.prioridade)&&(!r.motivo||c.dados.motivo===r.motivo)&&(!r.etapa||c.status===r.etapa)&&(!r.departamento||c.dados.departamento===r.departamento));
 for(const r of matching){const prazo=limiteUtil(r.etapa?c.entrada_etapa:c.criado_em,r.horas,cfg);if(!resultados[r.alvo]||prazo<resultados[r.alvo])resultados[r.alvo]=prazo;}
 return resultados;
}
