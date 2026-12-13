import {enfileirar} from "./notificacoes.js";
import { assistenciaSchema } from "../../migrations/20261208-assistencia.js";
import { createHash,randomUUID,randomBytes } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { q,transaction,auditar } from "../db.js";
import { chamado,erro,json,uuid,escolha,categoriasFoto,itensRecebimento,texto,operacoes,camposRegistro,validarFluxo,etapas } from "./modelo.js";

let preparando;
export function preparar(){
 return preparando??=(async()=>{
  for(const statement of assistenciaSchema.split(";").map(s=>s.trim()).filter(Boolean))await q(statement);
  await q("CREATE TABLE IF NOT EXISTS at_lixeira (chamado_id BIGINT PRIMARY KEY, excluido_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, autor_id BIGINT, autor VARCHAR(200) NOT NULL, motivo VARCHAR(1500) NOT NULL) ENGINE=InnoDB");
  await q("CREATE TABLE IF NOT EXISTS at_lixeira_historico (id BIGINT AUTO_INCREMENT PRIMARY KEY, chamado_id BIGINT NOT NULL, acao VARCHAR(20) NOT NULL, autor VARCHAR(200) NOT NULL, motivo VARCHAR(1500) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(chamado_id)) ENGINE=InnoDB");
  await transaction(async db=>{
   const marker=await db("INSERT IGNORE INTO at_config(chave,dados) VALUES('v2_links_recebimento', '{}')");
   if(!marker.affectedRows)return;
   const rows=await db(`SELECT primeiros.id FROM (SELECT MIN(id) id FROM at_registros WHERE tipo='recebimento' GROUP BY chamado_id) primeiros
     LEFT JOIN at_links_laudo l ON l.registro_id=primeiros.id WHERE l.registro_id IS NULL`);
   for(const row of rows)await db("INSERT IGNORE INTO at_links_laudo(registro_id,token,validade) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 7 DAY))",[row.id,randomBytes(32).toString("hex")]);
  });
 })().catch(e=>{preparando=null;throw e;});
}
export async function numero(db,tipo){
 const ano=new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(Date.now());
 await db("INSERT INTO at_sequencias(tipo,ano,ultimo) VALUES(?,?,1) ON DUPLICATE KEY UPDATE ultimo=ultimo+1",[tipo,ano]);
 const [row]=await db("SELECT ultimo FROM at_sequencias WHERE tipo=? AND ano=?",[tipo,ano]);
 return tipo+"-"+ano+"-"+String(row.ultimo).padStart(6,"0");
}
async function equipamento(db,c){
 if(!c.serie)return null;
 await db("INSERT INTO at_equipamentos(serie,modelo) VALUES(?,?) ON DUPLICATE KEY UPDATE modelo=IF(VALUES(modelo)='',modelo,VALUES(modelo))",[c.serie,c.modelo]);
 const [item]=await db("SELECT id FROM at_equipamentos WHERE serie=?",[c.serie]);return item.id;
}
export async function abrir(input,autor,ip,vinculo=null,midias=[]){
 const c=chamado(input),chave=uuid(input.chave);
 if(input.clienteEnviouMidia!==undefined){
  if(!["sim","nao"].includes(input.clienteEnviouMidia))throw erro(400,"Informe se o cliente enviou foto ou vídeo.");
  if(input.clienteEnviouMidia==="sim"&&!midias.length)throw erro(400,"Anexe pelo menos uma foto ou vídeo do cliente.");
  if(input.clienteEnviouMidia==="nao"&&midias.length)throw erro(400,"Selecione Sim para anexar fotos ou vídeos.");
  c.clienteEnviouMidia=input.clienteEnviouMidia;
 }
 for(const f of midias){const t=await fileTypeFromBuffer(f.buffer).catch(()=>null);if(!t||!mimes.includes(t.mime)||! /^(image|video)\//.test(t.mime))throw erro(415,"Anexe apenas fotos ou vídeos em formato aceito.");}
 async function existente(){
  if(vinculo){
   const [link]=await q("SELECT c.id,c.protocolo FROM at_chamados c JOIN at_conversas v ON v.chamado_id=c.id WHERE v.ticket=? AND v.contato=?",[vinculo.ticket,vinculo.contato]);
   if(link)return link;
  }
  const [item]=await q("SELECT id,protocolo FROM at_chamados WHERE chave=? AND autor=?",[chave,autor.id]);
  if(item&&vinculo)throw erro(409,"A operação já foi usada. Abra um novo formulário para vincular esta conversa.");
  return item;
 }
 const prev=await existente();if(prev)return prev;
 try{return await transaction(async db=>{
  const protocolo=await numero(db,"AT"),eq=await equipamento(db,c);
  const result=await db(`INSERT INTO at_chamados(protocolo,chave,autor,equipamento_id,empresa,documento,serie,modelo,status,prioridade,responsavel,prazo,dados)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,[protocolo,chave,autor.id,eq,c.empresa,c.documento,c.serie,c.modelo,c.serie?"Chamado recebido":"Identificação pendente",c.prioridade,c.responsavel,c.prazo,JSON.stringify(c)]);
  if(vinculo)await db("INSERT INTO at_conversas(ticket,contato,chamado_id) VALUES(?,?,?)",[vinculo.ticket,vinculo.contato,result.insertId]);
  const registro=await evento(db,result.insertId,"abertura",{origem:c.origem},autor);
  for(const f of midias)await anexar(result.insertId,f,{categoria:"Documento",legenda:"Enviado pelo cliente na abertura"},autor,db);
  await enfileirar(db,result.insertId,registro.insertId,"abertura",{});
  await auditar(autor.id||null,"at_abertura",protocolo,ip,db);return {id:result.insertId,protocolo};
 });}catch(e){if(e.code==="ER_DUP_ENTRY"){const item=await existente();if(item)return item;}throw e;}
}
export async function buscar(id,db=q,lock=false){
 if(!/^\d{1,16}$/.test(String(id)))throw erro(404,"Chamado não encontrado.");
 const [row]=await db("SELECT * FROM at_chamados WHERE id=?"+(lock?" FOR UPDATE":""),[id]);
 if(!row)throw erro(404,"Chamado não encontrado.");
 delete row.chave;row.dados=json(row.dados);return row;
}
export async function historico(id,db=q){
 const rows=await db("SELECT id,tipo,numero,dados,autor,criado_em FROM at_registros WHERE chamado_id=? ORDER BY id DESC",[id]);
 return rows.map(r=>({...r,dados:json(r.dados)}));
}
export async function evento(db,id,tipo,dados,autor,chave=randomUUID(),numero=null){
 return db("INSERT INTO at_registros(chamado_id,tipo,numero,chave,dados,autor,usuario_id) VALUES(?,?,?,?,?,?,?)",[id,tipo,numero,chave,JSON.stringify(dados),autor.nome,autor.id||null]);
}
function conferir(row,versao){
 if(!Number.isInteger(versao)||versao!==row.versao)throw erro(409,"O chamado mudou. Atualize e confira os dados antes de salvar.");
}
export async function editar(id,input,autor,ip){
 const c=chamado(input);
 return transaction(async db=>{
  const row=await buscar(id,db,true);conferir(row,input.versao);
  const eq=await equipamento(db,c);
  await db("UPDATE at_chamados SET equipamento_id=?,empresa=?,documento=?,serie=?,modelo=?,prioridade=?,responsavel=?,prazo=?,dados=?,versao=versao+1 WHERE id=?",[eq,c.empresa,c.documento,c.serie,c.modelo,c.prioridade,c.responsavel,c.prazo,JSON.stringify(c),id]);
  await evento(db,id,"edicao",{anterior:row.dados,atual:c},autor);
  await auditar(autor.id,"at_edicao",row.protocolo,ip,db);
 });
}
export async function registrar(id,input,autor,ip,previa=false){
 const {tipo}=input,chave=uuid(input.chave);
 return transaction(async db=>{
  const row=await buscar(id,db,true);
  const [old]=await db("SELECT id,numero FROM at_registros WHERE chave=? AND chamado_id=? AND tipo=? AND autor=?",[chave,id,tipo,autor.nome]);if(old&&!previa)return old;
  conferir(row,input.versao);
  const events=await historico(id,db);
  const recebimentoAnterior=tipo==="recebimento"?events.find(e=>e.tipo==="recebimento"):null;
  const avaliacaoAnterior=tipo==="diagnostico"?events.find(e=>e.tipo==="diagnostico"):null;
  const aprovacaoAnterior=tipo==="aprovacao"?events.find(e=>e.tipo==="aprovacao"&&e.dados.orcamento===input.dados?.orcamento):null;
  const anterior=recebimentoAnterior||avaliacaoAnterior||aprovacaoAnterior;
  if(aprovacaoAnterior&&input.revisaoDe==null)throw erro(409,"Abra a aprovação existente para atualizar.");
  if(input.revisaoDe!=null&&(!anterior||String(anterior.id)!==String(input.revisaoDe)))throw erro(409,"O registro foi atualizado. Reabra a etapa antes de salvar.");
  if(avaliacaoAnterior&&input.revisaoDe==null)throw erro(409,"Abra a avaliação existente para atualizar.");
  const fechado=["Cancelado","Concluído"].includes(row.status);
  let status=row.status,dados,numeroDoc=null;
  if(tipo==="etapa"){
   status=escolha(input.dados?.status,etapas);
   if(fechado&&status!=="Reaberto"||!fechado&&status==="Reaberto"||status===row.status)throw erro(422,"Mudança de etapa inválida.");
   dados={anterior:row.status,status,justificativa:texto(input.dados?.justificativa,1500,true)};
   if(status==="Concluído"&&events.some(e=>["os","recebimento"].includes(e.tipo))){
    if(!events.some(e=>e.tipo==="final"))throw erro(422,"Emita o laudo final antes de encerrar.");
    validarFluxo("final",{},events);
   }
   const requisitos={"Equipamento recebido":"recebimento","Equipamento expedido":"expedicao"};
   if(requisitos[status]&&!events.some(e=>e.tipo===requisitos[status]))throw erro(422,"Registre o documento da etapa primeiro.");
  }else{
   if(fechado&&tipo!=="satisfacao")throw erro(422,"Reabra o protocolo antes de registrar esta operação.");
   dados=camposRegistro(tipo,input.dados||{});validarFluxo(tipo,dados,aprovacaoAnterior?events.filter(e=>e.id!==aprovacaoAnterior.id):events);
   if(tipo==="recebimento"&&input.checklist!=null){
    if(!Array.isArray(input.checklist)||input.checklist.length>itensRecebimento.length)throw erro(400,"Checklist inválido.");
    const keys=new Set();dados.checklist=[];
    for(const v of input.checklist){
     const item=escolha(v.item,itensRecebimento);if(keys.has(item))throw erro(400,"Item repetido.");keys.add(item);
     const resultado=escolha(v.resultado,["Conforme","Não conforme","Não aplicável","Não verificado"]),obs=texto(v.obs,400),foto=v.foto?Number(v.foto):null;
     if(foto){const [f]=await db("SELECT id FROM at_anexos WHERE id=? AND chamado_id=? AND mime LIKE 'image/%'",[foto,id]);if(!f)throw erro(400,"Foto do checklist inválida.");}
     dados.checklist.push({item,resultado,obs,foto});
    }
   }
   if(tipo==="orcamento"&&input.itens!=null){
    if(!Array.isArray(input.itens)||!input.itens.length||input.itens.length>80)throw erro(400,"Informe entre 1 e 80 itens.");
    let total=0;const inteiro=(v,max)=>{if(!Number.isSafeInteger(v)||v<0||v>max)throw erro(400,"Quantidade ou valor inválido.");return v;};
    dados.itens=input.itens.map(item=>{
     const nome=texto(item.nome,180,true),quantidade=inteiro(item.quantidade,100000),unitario=inteiro(item.unitario,999999999);
     if(!quantidade)throw erro(400,"A quantidade deve ser positiva.");total+=quantidade*unitario;return {nome,quantidade,unitario};
    });
    dados.deslocamento=inteiro(input.deslocamento||0,999999999);dados.desconto=inteiro(input.desconto||0,999999999);dados.tributos=inteiro(input.tributos||0,999999999);
    total+=dados.deslocamento+dados.tributos-dados.desconto;if(total<0||total>99999999999)throw erro(400,"Total do orçamento fora do limite.");
    dados.total=(total/100).toFixed(2).replace(".",",");
   }
   // O chamado pode ser aberto sem fotos. Cada avaliação técnica nova exige quatro
   // fotografias reais do próprio protocolo, não retiradas da galeria.
   const fotos=input.fotos??[];
   if(["diagnostico","recebimento"].includes(tipo)&&(!Array.isArray(fotos)||fotos.length!==4))
     throw erro(422,"O recebimento e a avaliação técnica exigem exatamente quatro fotos de evidência.");
   if(!Array.isArray(fotos)||fotos.length>4||new Set(fotos).size!==fotos.length||fotos.some(x=>!Number.isSafeInteger(x)||x<=0))throw erro(400,"Selecione até quatro fotos diferentes.");
   const fotosComplementares=tipo==="recebimento"?(input.fotosComplementares??[]):[];
   if(!Array.isArray(fotosComplementares)||fotosComplementares.length>20||fotosComplementares.some(x=>!Number.isSafeInteger(x)||x<=0)||new Set([...fotos,...fotosComplementares]).size!==fotos.length+fotosComplementares.length)throw erro(400,"Selecione até 20 fotos complementares diferentes das quatro principais.");
   const todasFotos=[...fotos,...fotosComplementares];
   if(todasFotos.length){
    const rows=await db("SELECT id FROM at_anexos WHERE chamado_id=? AND mime IN ('image/jpeg','image/png') AND NOT EXISTS(SELECT 1 FROM at_fotos_retiradas x WHERE x.anexo_id=at_anexos.id) AND id IN ("+todasFotos.map(()=>"?").join(",")+")",[id,...todasFotos]);
    if(rows.length!==todasFotos.length)throw erro(400,"As fotografias devem pertencer a este chamado.");
   }
   let video=null;
   if(["recebimento","diagnostico"].includes(tipo)&&input.video!=null&&input.video!==""){
    const videoId=Number(input.video);
    if(!Number.isSafeInteger(videoId)||videoId<=0)throw erro(422,"Vídeo inválido.");
    const [item]=await db("SELECT id FROM at_anexos WHERE id=? AND chamado_id=? AND mime IN ('video/mp4','video/webm')",[videoId,id]);
    if(!item)throw erro(422,"O vídeo deve ser armazenado neste chamado.");
    video=item.id;
   }
   if(!previa&&operacoes[tipo].sigla)numeroDoc=await numero(db,operacoes[tipo].sigla);
   dados={...dados,fotos,...(tipo==="recebimento"?{fotosComplementares}:{}),...(["recebimento","diagnostico"].includes(tipo)?{video}:{} )};
   if(fotos.length){const meta=await db("SELECT a.id,COALESCE(f.legenda,a.legenda) legenda,COALESCE(f.categoria,a.categoria) categoria FROM at_anexos a LEFT JOIN at_fotos f ON f.anexo_id=a.id WHERE a.chamado_id=? AND a.id IN ("+fotos.map(()=>"?").join(",")+")",[id,...fotos]);dados.fotoCategorias=Object.fromEntries(meta.map(x=>[x.id,x.categoria]));dados.fotoLegendas=Object.fromEntries(meta.map(x=>[x.id,x.legenda||x.categoria]));}
   if(["recebimento","final","garantia","os","orcamento"].includes(tipo)){
    const garantia=events.find(e=>e.tipo==="garantia")?.dados;
    dados.cabecalho={...row.dados,protocolo:row.protocolo,abertura:row.criado_em,etapaEmissao:row.status,garantia:garantia?[garantia.resultado,garantia.cobertura,garantia.validade].filter(Boolean).join(" · "):""};dados.revisao=["recebimento","final"].includes(tipo)?events.filter(e=>e.tipo===tipo).length+1:1;
   }
   const posterior={recebimento:"Equipamento recebido",diagnostico:"Em diagnóstico",garantia:"Em análise de garantia",orcamento:"Aguardando aprovação",expedicao:"Equipamento expedido"};
   if(tipo==="qualidade")status=dados.resultado==="Reprovado"?"Em manutenção":"Aguardando expedição";
   else if(tipo==="atividade"&&["Iniciar","Retomar"].includes(dados.estado))status="Em manutenção";
   else if(posterior[tipo]&&!anterior)status=posterior[tipo];
  }
  if(status!==row.status)dados.transicao={anterior:row.status,status};
  if(previa)return {tipo,numero:"PRÉVIA",autor:autor.nome,criado_em:new Date(),dados};
  if(aprovacaoAnterior){
   await evento(db,id,"aprovacao_atualizada",{registro:aprovacaoAnterior.id,anterior:aprovacaoAnterior.dados,atual:dados},autor,chave);
   await db("UPDATE at_registros SET dados=? WHERE id=? AND chamado_id=? AND tipo='aprovacao'",[JSON.stringify({...dados,transicao:aprovacaoAnterior.dados.transicao,atualizadoEm:new Date().toISOString(),atualizadoPor:autor.nome}),aprovacaoAnterior.id,id]);
   await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);
   await auditar(autor.id||null,"at_atualizar_aprovacao",row.protocolo,ip,db);return {id:aprovacaoAnterior.id,numero:aprovacaoAnterior.numero};
  }
  if(avaliacaoAnterior){
   await evento(db,id,"avaliacao_atualizada",{registro:avaliacaoAnterior.id,anterior:avaliacaoAnterior.dados,atual:dados},autor,chave);
   await db("UPDATE at_registros SET dados=? WHERE id=? AND chamado_id=? AND tipo='diagnostico'",[JSON.stringify({...dados,transicao:avaliacaoAnterior.dados.transicao,atualizadoEm:new Date().toISOString(),atualizadoPor:autor.nome}),avaliacaoAnterior.id,id]);
   await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);
   await auditar(autor.id||null,"at_atualizar_diagnostico",row.protocolo,ip,db);return {id:avaliacaoAnterior.id,numero:avaliacaoAnterior.numero};
  }
  const result=await evento(db,id,tipo,dados,autor,chave,numeroDoc);
  if(tipo==="recebimento" || tipo==="final"){
   await db("INSERT INTO at_links_laudo(registro_id,token,validade) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 7 DAY))",[result.insertId,randomBytes(32).toString("hex")]);
  }
  await enfileirar(db,id,result.insertId,tipo,dados);
  await db("UPDATE at_chamados SET status=?,versao=versao+1 WHERE id=?",[status,id]);
  await auditar(autor.id||null,"at_"+tipo,row.protocolo,ip,db);return {id:result.insertId,numero:numeroDoc};
 });
}
export async function anexos(id){return q("SELECT a.id,a.nome,a.mime,COALESCE(f.categoria,a.categoria) categoria,COALESCE(f.legenda,a.legenda) legenda,a.tamanho,a.autor,a.criado_em,f.original_id,f.principal FROM at_anexos a LEFT JOIN at_fotos f ON f.anexo_id=a.id WHERE a.chamado_id=? AND NOT EXISTS(SELECT 1 FROM at_fotos_retiradas x WHERE x.anexo_id=a.id) ORDER BY COALESCE(f.ordem,2147483647),a.id",[id]);}
const mimes=["image/jpeg","image/png","image/webp","application/pdf","video/mp4","video/webm","audio/mpeg","audio/ogg","audio/mp4","audio/wav"];
export async function anexar(id,file,input,autor,transacaoExistente=null){
 if(!file?.size)throw erro(400,"Selecione um arquivo.");
 const type=await fileTypeFromBuffer(file.buffer).catch(()=>null);
 if(!type||!mimes.includes(type.mime))throw erro(415,"Formato de arquivo não aceito.");
 const categoria=escolha(input.categoria,categoriasFoto),legenda=texto(input.legenda,400);
 const hash=createHash("sha256").update(file.buffer).digest("hex");
 const gravar=async db=>{
  const row=await buscar(id,db,true);
  const [old]=await db("SELECT id FROM at_anexos WHERE chamado_id=? AND hash=?",[id,hash]);
  if(old){
   const result=await db("DELETE FROM at_fotos_retiradas WHERE anexo_id=?",[old.id]);
   if(result.affectedRows){await evento(db,id,"foto_reincluida",{nome:file.originalname},autor);await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);}
   return old;
  }
  if(["Concluído","Cancelado"].includes(row.status))throw erro(422,"Reabra o chamado para incluir anexos.");
  let original=null;
  if(input.original){const [src]=await db("SELECT id FROM at_anexos WHERE id=? AND chamado_id=? AND mime LIKE 'image/%'",[input.original,id]);if(!src)throw erro(400,"Fotografia original indisponível.");original=src.id;}
  const nome=file.originalname.replace(/[\r\n/\\]/g,"_").slice(0,180);
  const r=await db("INSERT INTO at_anexos(chamado_id,nome,mime,categoria,legenda,tamanho,hash,autor) VALUES(?,?,?,?,?,?,?,?)",[id,nome,type.mime,categoria,legenda,file.size,hash,autor.nome]);
  if(original)await db("INSERT INTO at_fotos(anexo_id,original_id) VALUES(?,?)",[r.insertId,original]);
  const chunk=512*1024;
  for(let n=0;n*chunk<file.size;n++)await db("INSERT INTO at_anexo_blocos(anexo_id,posicao,conteudo) VALUES(?,?,?)",[r.insertId,n,file.buffer.subarray(n*chunk,(n+1)*chunk)]);
  await evento(db,id,"anexo",{id:r.insertId,nome,categoria},autor);
  await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);return {id:r.insertId};
 };
 return transacaoExistente?gravar(transacaoExistente):transaction(gravar);
}
export async function arquivo(id,anexo){
 const [meta]=await q("SELECT id,nome,mime,legenda,categoria FROM at_anexos WHERE id=? AND chamado_id=?",[anexo,id]);if(!meta)throw erro(404,"Anexo não encontrado.");
 const partes=await q("SELECT conteudo FROM at_anexo_blocos WHERE anexo_id=? ORDER BY posicao",[meta.id]);
 return {...meta,buffer:Buffer.concat(partes.map(p=>p.conteudo))};
}
export function filtros(query){
 const cond=["NOT EXISTS(SELECT 1 FROM at_lixeira l WHERE l.chamado_id=c.id)"],params=[];
 const termo=texto(query.q,180);
 if(termo){
  const pattern="%"+termo.replace(/[!%_]/g,"!$&")+"%";
  const campos=["c.empresa","c.serie","c.modelo","c.protocolo","c.dados","c.responsavel"];
  const parts=campos.map(k=>k+" LIKE ? ESCAPE '!'");params.push(...campos.map(()=>pattern));
  parts.push("EXISTS(SELECT 1 FROM at_registros r WHERE r.chamado_id=c.id AND r.numero LIKE ? ESCAPE '!')");params.push(pattern);
  const digits=termo.replace(/\D/g,"");if(digits){parts.push("c.documento LIKE ?");params.push("%"+digits+"%");}
  cond.push("("+parts.join(" OR ")+")");
 }
 for(const col of ["status","prioridade","serie","responsavel"])if(query[col]){cond.push("c."+col+"=?");params.push(texto(query[col],160));}
 if(query.atraso==="1")cond.push("c.prazo<CURRENT_DATE AND c.status NOT IN ('Cancelado','Concluído')");
 if(query.hoje==="1")cond.push("EXISTS(SELECT 1 FROM at_registros h WHERE h.chamado_id=c.id AND h.tipo='recebimento' AND DATE(h.criado_em)=CURRENT_DATE)");
 if(query.abertos==="1")cond.push("c.status NOT IN ('Cancelado','Concluído')");
 return {where:cond.length?" WHERE "+cond.join(" AND "):"",params};
}

export async function moverChamados(ids,restaurar,motivo,autor,ip){
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>!(/^[1-9]\d{0,14}$/).test(String(id))))throw erro(400,"Selecione de 1 a 100 chamados.");
 const unicos=[...new Set(ids.map(Number))].sort((a,b)=>a-b);
 motivo=texto(motivo,1500,true);
 return transaction(async db=>{
  for(const id of unicos){
   const c=await buscar(id,db,true);
   const [l]=await db("SELECT chamado_id FROM at_lixeira WHERE chamado_id=? FOR UPDATE",[id]);
   if(Boolean(l)!==restaurar)throw erro(409,"A seleção mudou. Atualize a lista.");
   if(!restaurar){
    const [tabela]=await db("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='of_os'");
    if(tabela){
     const [os]=await db("SELECT id FROM of_os WHERE chamado=? AND excluida_em IS NULL FOR UPDATE",[id]);
     if(os)throw erro(409,"O chamado "+c.protocolo+" possui a OS RX-"+String(os.id).padStart(6,"0")+" vinculada. Exclua primeiro a ordem de serviço e depois o chamado. Nenhum chamado da seleção foi excluído.");
    }
   }
   if(restaurar)await db("DELETE FROM at_lixeira WHERE chamado_id=?",[id]);
   else await db("INSERT INTO at_lixeira(chamado_id,autor_id,autor,motivo) VALUES(?,?,?,?)",[id,autor.id,autor.nome,motivo]);
   await db("INSERT INTO at_lixeira_historico(chamado_id,acao,autor,motivo) VALUES(?,?,?,?)",[id,restaurar?"Restaurado":"Excluído",autor.nome,motivo]);
   await db("UPDATE at_chamados SET versao=versao+1 WHERE id=?",[id]);
   await auditar(autor.id,restaurar?"at_restaurar":"at_lixeira",c.protocolo,ip,db);
  }
  return {total:unicos.length};
 });
}
