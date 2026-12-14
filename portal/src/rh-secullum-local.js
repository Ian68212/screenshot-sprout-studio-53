import * as api from "./secullum-client.js";
import { conferir } from "./rh-secullum-conferencia.js";
import {relatorioOficial} from "./rh-ponto-relatorio.js";
import {q, pool, transaction} from "./db.js";

const intervalo = 300000;
const banco = () => String(process.env.SECULLUM_DATABASE_ID || "");
const json = value => typeof value === "string" ? JSON.parse(value) : value;
const dia = value => String(value ?? "").slice(0,10);
const tabelas = {
  manual:"rp_rh_ponto_ajustes", excluir:"rp_rh_ponto_ajustes", mover:"rp_rh_ponto_trocas",
  justificar:"rp_rh_ponto_justificativas", afastar:"rp_rh_ponto_afastamentos_audit", remover:"rp_rh_ponto_exclusoes"
};
const tipos = { equipe:api.listarFuncionariosSecullum, batidas:api.listarBatidasSecullum,
  calculo:api.calcularSecullum, fontes:api.fontesMarcacoes, afastamentos:api.listarAfastamentosSecullum,
  horarios:api.listarHorariosSecullum, justificativas:api.listarJustificativasSecullum };
let esquema;
let tentarDepois=0;
async function preparar(){
  if(!banco())throw new Error("Banco Secullum não configurado");
  esquema ??= (async()=>{
    await q(`CREATE TABLE IF NOT EXISTS rp_rh_secullum_cache (
      banco VARCHAR(64) NOT NULL, tipo VARCHAR(20) NOT NULL, alvo VARCHAR(96) NOT NULL,
      inicio CHAR(10) NOT NULL, fim CHAR(10) NOT NULL, em BIGINT NOT NULL, dados JSON NOT NULL,
      PRIMARY KEY(banco,tipo,alvo,inicio,fim)) ENGINE=InnoDB`);
    await q(`CREATE TABLE IF NOT EXISTS rp_rh_secullum_fila (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, banco VARCHAR(64) NOT NULL, chave CHAR(36) NOT NULL UNIQUE,
      sid BIGINT NOT NULL, tipo VARCHAR(20) NOT NULL, dados JSON NOT NULL, estado VARCHAR(20) NOT NULL,
      em BIGINT NOT NULL, INDEX(banco,estado,id), INDEX(banco,sid,id)) ENGINE=InnoDB`);
  })().catch(e=>{esquema=null;throw e;});
  await esquema;
}
const tarefas=new Map();
async function atualizar(tipo,alvo,inicio,fim,args){
  const chave=[banco(),tipo,alvo,inicio,fim];
  const id=JSON.stringify(chave);
  if(!tarefas.has(id))tarefas.set(id,(async()=>{
    if(Date.now()<tentarDepois)throw new Error("Sincronização temporariamente indisponível");
    const em=Date.now();
    let dados;
    try{dados=await tipos[tipo](...args);}catch(error){
      if(!error.upstreamStatus||error.upstreamStatus===429||error.upstreamStatus>=500)tentarDepois=Date.now()+30000;
      throw error;
    }
    if(tipo==="calculo")relatorioOficial(args[3]?{...dados,Linhas:[]}:dados);
    if(tipo==="equipe" && (!dados.length||dados.some(f=>!f.Id||!f.Nome)))throw new Error("Cadastro incompleto na Secullum");
    if(tipo==="equipe"){
      const campos=["Id","Nome","Cpf","NumeroPis","NumeroFolha","Admissao","Demissao","DepartamentoDescricao","HorarioId","HorarioNumero"];
      dados=dados.map(f=>Object.fromEntries(campos.filter(c=>f[c]!=null).map(c=>[c,f[c]])));
    }
    if(tipo==="batidas"){
      if(dados.some(r=>!r.FuncionarioId||!dia(r.Data)))throw new Error("Marcações incompletas na Secullum");
      if(!dados.length){
        const [anterior]=await q("SELECT 1 FROM rp_rh_secullum_cache WHERE banco=? AND tipo='batidas' AND inicio=? AND fim=? AND JSON_LENGTH(dados)>0 LIMIT 1",[banco(),inicio,fim]);
        if(anterior)throw new Error("A consulta retornou vazia para um período com marcações");
      }
    }
    await q(`INSERT INTO rp_rh_secullum_cache (banco,tipo,alvo,inicio,fim,em,dados) VALUES(?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE dados=IF(VALUES(em)>=em,VALUES(dados),dados),em=GREATEST(em,VALUES(em))`,[...chave,em,JSON.stringify(dados)]);
    return {dados,em,fim};
  })().finally(()=>tarefas.delete(id)));
  return tarefas.get(id);
}
async function ler(tipo,alvo="",inicio="",fim="",args=[],estrito=false){
  await preparar();
  const intervaloParcial=["batidas","fontes","afastamentos"].includes(tipo);
  const [r]=await q(`SELECT dados,em,inicio,fim FROM rp_rh_secullum_cache WHERE banco=? AND tipo=? AND alvo=?
    AND inicio${intervaloParcial?"<=":"="}? AND fim${intervaloParcial?">=":"="}? ORDER BY em DESC LIMIT 1`,[banco(),tipo,alvo,inicio,fim]);
  if(!r){
    try{return await atualizar(tipo,alvo,inicio,fim,args);}catch(error){
      if(estrito||tipo!=="batidas" && (tipo!=="calculo"||args[3]))throw error;
      const [prev]=await q("SELECT dados,em,fim FROM rp_rh_secullum_cache WHERE banco=? AND tipo=? AND alvo=? AND inicio=? AND fim<? ORDER BY fim DESC,em DESC LIMIT 1",[banco(),tipo,alvo,inicio,fim]);
      if(!prev)throw error;
      return {dados:json(prev.dados),em:Number(prev.em),fim:prev.fim};
    }
  }
  if(!estrito&&Date.now()-r.em>intervalo)atualizar(tipo,alvo,inicio,fim,args).catch(()=>{});
  let dados=json(r.dados);
  if(r.inicio!==inicio||r.fim!==fim)dados=dados.filter(x=>tipo==="afastamentos"?
    dia(x.Inicio??x.inicio)<=fim&&dia(x.Fim??x.fim)>=inicio:dia(x.Data)>=inicio&&dia(x.Data)<=fim);
  return {dados,em:Number(r.em),fim};
}
export const listarFuncionariosSecullum=async()=>(await ler("equipe")).dados;
export const listarHorariosSecullum=async()=>(await ler("horarios")).dados;
export const listarJustificativasSecullum=async()=>(await ler("justificativas")).dados;
export const fontesMarcacoes=async(f,i,z)=>(await ler("fontes",String(f.Id),i,z,[f,i,z])).dados;
export async function calcularSecullum(f,i,z,totais=false){
  const r=await ler("calculo",f.Id+(totais?"-totais":""),i,z,[f,i,z,totais]);
  return {...r.dados,consultadoEm:r.em,calculadoAte:r.fim};
}
async function operacoes(em,sid){
  return q(`SELECT sid,tipo,dados FROM rp_rh_secullum_fila WHERE banco=? AND
    (estado IN ('pendente','enviando') OR (estado='confirmado' AND em>=?))
    ${sid?"AND sid=?":""} ORDER BY id`,sid?[banco(),em,sid]:[banco(),em]);
}
export async function listarBatidasSecullum(i,z){
  const r=await ler("batidas","",i,z,[i,z]), rows=structuredClone(r.dados);
  for(const op of await operacoes(r.em)){
    const p=json(op.dados);
    const aplicar=(data,coluna,valor)=>{
      if(data<i||data>z)return;
      let row=rows.find(b=>Number(b.FuncionarioId)===Number(op.sid)&&dia(b.Data)===data);
      if(!row){row={FuncionarioId:op.sid,Data:data};rows.push(row);}
      row[coluna]=valor;
    };
    if(op.tipo==="manual"||op.tipo==="excluir")aplicar(p.data,p.coluna,p.hora??null);
    if(op.tipo==="mover"){aplicar(p.dia,p.coluna,null);aplicar(p.diaDestino,p.destino,p.origem);}
    if(op.tipo==="justificar")for(const k of ["Entrada","Saida"])aplicar(p.data,k+p.grupo,p.codigo);
  }
  // Reconciliation must use original Secullum data, never optimistic local overlays.
  Object.defineProperty(rows,"confirmadas",{value:r.dados,enumerable:false});
  rows.consultadoEm=r.em;
  rows.consultadoAte=r.fim;
  return rows;
}
export async function listarAfastamentosSecullum(f,i,z){
  const r=await ler("afastamentos",String(f.Id),i,z,[f,i,z]);
  let rows=r.dados;
  for(const op of await operacoes(r.em,f.Id)){
    if(!["afastar","remover"].includes(op.tipo))continue;
    const p=json(op.dados);
    if(p.inicio>z||p.fim<i)continue;
    rows=rows.filter(x=>dia(x.Inicio??x.inicio)!==p.inicio||dia(x.Fim??x.fim)!==p.fim);
    if(op.tipo==="afastar")rows.push({Inicio:p.inicio,Fim:p.fim,Motivo:p.motivo,JustificativaNome:p.codigo});
  }
  return rows;
}

/* Emissão documental: somente cache de cobertura integral ou consulta compartilhada.
   Não usa totais de outro período nem aplica alterações locais ainda não confirmadas. */
export async function dadosEmissaoFolhas(inicio,fim){
 const r=await ler("batidas","",inicio,fim,[inicio,fim],true);
 if(!Array.isArray(r.dados)||r.fim!==fim)throw Error("Marcações do período incompletas.");
 const equipe=(await ler("equipe","","","",[],true)).dados;
 return {equipe,batidas:r.dados,marcacoesEm:r.em};
}
export async function dadosEmissaoIndividual(f,inicio,fim,marcacoesEm){
 const c=await ler("calculo",String(f.Id),inicio,fim,[f,inicio,fim,false],true);
 const a=await ler("afastamentos",String(f.Id),inicio,fim,[f,inicio,fim],true);
 if(c.fim!==fim||a.fim!==fim||!Array.isArray(a.dados))throw Error("Dados do período incompletos.");
 relatorioOficial(c.dados);
 const limite=Math.min(marcacoesEm,c.em,a.em);
 const pend=await q("SELECT id FROM rp_rh_secullum_fila WHERE banco=? AND sid=? AND (estado IN ('pendente','enviando','conflito') OR (estado='confirmado' AND em>=?)) LIMIT 1",[banco(),f.Id,limite]);
 if(pend.length)throw Error("Há ajustes posteriores aos dados consultados. Sincronize antes de emitir.");
 return {calc:c.dados,afast:a.dados};
}

export async function enfileirar(exec,chave,sid,tipo,dados){
  await exec("INSERT INTO rp_rh_secullum_fila (banco,chave,sid,tipo,dados,estado,em) VALUES(?,?,?,?,?,'pendente',?)",
    [banco(),chave,sid,tipo,JSON.stringify(dados),Date.now()]);
}
const enviar={
  manual:(f,p)=>api.incluirBatidaManualSecullum(f,p.data,p.coluna,p.hora,p.motivo),
  excluir:(f,p)=>api.excluirBatidaManualSecullum(f,p.data,p.coluna,p.motivo),
  mover:(f,p)=>api.moverMarcacao(f,p.dia,p.coluna,p.diaDestino,p.destino),
  justificar:(f,p)=>api.incluirJustificativaSecullum(f,p.data,p.grupo,p.codigo),
  afastar:(f,p)=>api.salvarAfastamentoSecullum(f,p.inicio,p.fim,p.motivo,p.codigo),
  remover:(f,p)=>api.excluirAfastamentoSecullum(f,p.inicio,p.fim)
};
async function finalizar(op,estado){
  await transaction(async exec=>{
    await exec("UPDATE rp_rh_secullum_fila SET estado=?,em=? WHERE id=?",[estado,Date.now(),op.id]);
    const audit=estado==="conflito"?"verificar":["justificar","afastar"].includes(op.tipo)?"enviado":"confirmado";
    await exec("UPDATE "+tabelas[op.tipo]+" SET estado=? WHERE chave=?",[audit,op.chave]);
  });
}
let trabalhando=false;
export async function sincronizarFila(){
  if(trabalhando||!banco())return;
  trabalhando=true;
  let conn,lock;
  try{
    await preparar();
    conn=await pool.getConnection();
    const [[row]]=await conn.execute("SELECT GET_LOCK(?,0) adquirido",["rh-secullum-"+banco()]);
    if(!row.adquirido)return;
    lock=true;
    const fila=await q(`SELECT a.* FROM rp_rh_secullum_fila a WHERE a.banco=? AND a.estado IN ('pendente','enviando')
      AND NOT EXISTS(SELECT 1 FROM rp_rh_secullum_fila b WHERE b.banco=a.banco AND b.sid=a.sid AND b.id<a.id AND b.estado IN ('pendente','enviando','conflito')) ORDER BY a.id LIMIT 50`,[banco()]);
    if(!fila.length)return;
    const equipe=await api.listarFuncionariosSecullum();
    for(const op of fila){
      const f=equipe.find(x=>Number(x.Id)===Number(op.sid)),p=json(op.dados);
      if(!f)continue;
      try{
      let estado=await conferir(api,op.tipo,f,p);
      if(estado==="aplicar" && op.estado==="pendente"){
        await q("UPDATE rp_rh_secullum_fila SET estado='enviando',em=? WHERE id=?",[Date.now(),op.id]);
        await enviar[op.tipo](f,p);
        estado=await conferir(api,op.tipo,f,p);
      }
      if(estado==="pronto")await finalizar(op,"confirmado");
      else await finalizar(op,"conflito");
      }catch(error){if(error.upstreamStatus===429)break;}
    }
  }finally{
    try{if(lock)await conn.execute("SELECT RELEASE_LOCK(?)",["rh-secullum-"+banco()]);}finally{conn?.release();trabalhando=false;}
  }
}
let carregando=false;
async function ciclo(){
  if(carregando||!banco())return;
  carregando=true;
  try{
    await preparar();
    const fim=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()),inicio=fim.slice(0,7)+"-01";
    const {dados:equipe}=await atualizar("equipe","","","",[]);
    await atualizar("batidas","",inicio,fim,[inicio,fim]);
    for(const tipo of ["justificativas","horarios"])await atualizar(tipo,"","","",[]).catch(()=>{});
    for(const f of equipe.filter(f=>!f.Demissao||dia(f.Demissao)>=inicio)){
      for(const tipo of ["calculo","fontes","afastamentos"]){
        try{await atualizar(tipo,String(f.Id),inicio,fim,[f,inicio,fim]);}catch(e){if(e.upstreamStatus===429)return;}
      }
    }
  }finally{carregando=false;}
}
export async function estadoLocal(){
  await preparar();
  const [r]=await q("SELECT MAX(em) em FROM rp_rh_secullum_cache WHERE banco=? AND tipo='batidas'",[banco()]);
  const [s]=await q("SELECT COUNT(*) pendentes,COALESCE(SUM(estado='conflito'),0) conflitos FROM rp_rh_secullum_fila WHERE banco=? AND estado IN ('pendente','enviando','conflito')",[banco()]);
  const itens=await q("SELECT chave,sid,tipo,estado,dados FROM rp_rh_secullum_fila WHERE banco=? AND estado IN ('pendente','enviando','conflito') ORDER BY id LIMIT 200",[banco()]);
  return {itens:itens.map(row=>{const p=json(row.dados);return {chave:row.chave,sid:row.sid,tipo:row.tipo,estado:row.estado,dia:p.data??p.dia??p.inicio,coluna:p.coluna??"",valor:p.hora??p.codigo??p.origem??""};}),ultimaLeitura:Number(r.em)||null,pendentes:Number(s.pendentes),conflitos:Number(s.conflitos)};
}
if(banco()){
  const iniciar=()=>{ciclo().catch(()=>{});sincronizarFila().catch(()=>{});};
  setTimeout(iniciar,3000).unref();
  setInterval(iniciar,intervalo).unref();
}

export async function arquivarConflito(chave,usuario,ip,auditar){
  await preparar();
  return transaction(async exec=>{
    const [op]=await exec("SELECT * FROM rp_rh_secullum_fila WHERE banco=? AND chave=? AND estado='conflito' FOR UPDATE",[banco(),chave]);
    if(!op)return false;
    await exec("UPDATE rp_rh_secullum_fila SET estado='revisado' WHERE id=?",[op.id]);
    await exec("UPDATE "+tabelas[op.tipo]+" SET estado='revisado' WHERE chave=?",[chave]);
    await auditar(usuario,"rh_arquivou_conflito",chave,ip,exec);
    return true;
  });
}

export async function manuaisLocais(f,inicio,fim,rows){
  const ops=await q(`SELECT tipo,dados FROM rp_rh_secullum_fila WHERE banco=? AND sid=? AND estado IN ('pendente','enviando') ORDER BY id`,[banco(),f.Id]);
  const locais=new Map();
  for(const op of ops){
    const p=json(op.dados);
    if(op.tipo==="manual")locais.set(p.data+"/"+p.coluna,p.hora);
    if(op.tipo==="excluir")locais.delete(p.data+"/"+p.coluna);
    if(op.tipo==="mover"){locais.delete(p.dia+"/"+p.coluna);locais.delete(p.diaDestino+"/"+p.destino);}
    if(op.tipo==="justificar")for(const c of ["Entrada","Saida"])locais.delete(p.data+"/"+c+p.grupo);
  }
  return [...locais].filter(([key,hora])=>{
    const [d,c]=key.split("/");
    return d>=inicio&&d<=fim&&rows.some(r=>dia(r.Data)===d&&r[c]===hora);
  }).map(([key])=>key);
}
