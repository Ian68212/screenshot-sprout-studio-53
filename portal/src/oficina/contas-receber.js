import { mountPropostaFinanceiro } from "../proposta-financeiro.js";
import { randomUUID } from "node:crypto";
import { mountC6 } from "./c6-cobrancas.js";
import { q, transaction, auditar } from "../db.js";
import { ensureBankSchema, requireRegisteredBank } from "../contas-bancarias.js";
import { baseLocal } from "../erp-local.js";
import { centavos, prepararBaixa } from "../erp-baixas.js";
import { obter, evento } from "./base.js";
import { documento, enviarContasReceber } from "./financeiro.js";
import { podeAcessarMenu } from "../menu-permissoes.js";
import { clienteDoFinanceiro, gravarCliente, codigoDocumento } from "./clientes.js";

const MOD="contas_receber",MAX=999999999999;
const ALIASES={
 cliente:["Cliente"],fantasia:["Fantasia","Nome fantasia"],documento:["CPF/CNPJ","CNPJ/CPF","CPF / CNPJ","CNPJ / CPF","CNPJ","CPF"],
 numero:["Número documento","Número do documento","Nº documento"],historico:["Histórico","Historico"],categoria:["Categoria"],vendedor:["Vendedor"],
 tipoPagamento:["Forma pagamento","Forma de pagamento"],formaPagamento:["Conta financeira"],vencimento:["Data vencimento","Vencimento"],emissao:["Data emissão","Data de emissão"],
 valor:["Valor documento"],recebido:["Valor recebido"],dataRecebimento:["Data liquidação"],situacao:["Situação"],remessa:["Em remessa","Remessa"],email:["E-mail","Email"],telefone:["Telefone","Fone"],observacoes:["Observações","Observação"]
};
const REQUIRED=["cliente","valor","recebido","vencimento","situacao","dataRecebimento","formaPagamento"];
const MUTABLE=["cliente","fantasia","documento","numero","historico","categoria","vendedor","tipoPagamento","formaPagamento","vencimento","emissao","valor","remessa","email","telefone","observacoes"];
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
function fail(status,message){throw Object.assign(new Error(message),{status,oficina:true})}
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
function integer(v,label){const s=String(v??"");if(!/^[1-9]\d{0,15}$/.test(s)||!Number.isSafeInteger(Number(s)))fail(422,label+" inválido.");return Number(s)}
function date(s){return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s+"T12:00:00Z").toJSON()?.slice(0,10)===s?s:null}
const iso=s=>{const v=String(s??"").trim();return date(/^\d{2}\/\d{2}\/\d{4}$/.test(v)?v.split("/").reverse().join("-"):v)};
const br=s=>s?s.split("-").reverse().join("/"):"";
const dec=n=>Math.floor(n/100)+","+String(n%100).padStart(2,"0");
function amount(v,blank=false){const s=String(v??"").trim();const n=!s&&blank?0:centavos(s);return Number.isSafeInteger(n)&&n>=0&&n<=MAX?n:null}
function inputAmount(v){if(!Number.isSafeInteger(v)||v<1||v>MAX)fail(422,"Informe um valor positivo em centavos.");return v}
function key(v){if(typeof v!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v))fail(422,"Identificador de operação inválido.");return v.toLowerCase()}
function string(v,max,label){if(typeof v!=="string"||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))fail(422,"Confira o campo "+label+".");return v.trim()}
export function mapping(cols){if(!Array.isArray(cols))fail(409,"A base de Contas a Receber está indisponível.");const normalized=cols.map(norm);const m=Object.fromEntries(Object.entries(ALIASES).map(([k,a])=>[k,normalized.findIndex(x=>a.some(v=>norm(v)===x))]));if(REQUIRED.some(k=>m[k]<0))fail(409,"Colunas obrigatórias de Contas a Receber ausentes na base operacional.");return m}
export async function schema(){const base=await baseLocal(),cols=base?.resumo?.[MOD]?.colunas,caixa=base?.resumo?.caixa_bancos?.colunas;return {cols,map:mapping(cols),caixa}}
function rowData(r,cols){let d;try{d=typeof r.dados==="string"?JSON.parse(r.dados):r.dados}catch{fail(409,"Dados inválidos no título #"+r.id+".")}if(!Array.isArray(d)||d.length!==cols.length||d.some(x=>typeof x!=="string"))fail(409,"Colunas incompatíveis no título #"+r.id+".");return d}
function permissions(req){const u=req.usuario;if(!u?.ativo)fail(401,"Entre no portal.");if(u.senha_provisoria||!req.of?.["contas-receber"])fail(403,"Acesso a Contas a Receber não autorizado.");return {c6:u.perfil==="admin",c6Gestao:u.perfil==="admin"||Boolean(req.of.receberValor),confirmarProposta:u.perfil==="admin"||Boolean(req.of.receberValor),criar:u.perfil==="admin",editar:u.perfil==="admin",baixar:Boolean(req.of.receberValor),abrirOS:Boolean(req.of["ordem-servico"]),editarCadastro:Boolean(req.of.editarCliente),solicitarNfse:Boolean(req.of.emitir&&req.of.emissorAdministrativo&&req.of["emissao-notas"]&&req.of["ordem-servico"])}}
function requirePermission(req,action){const p=permissions(req);if(!p[action])fail(403,"Você não tem permissão para esta operação em Contas a Receber.");return p}
async function optional(run,sql,args){try{return await run(sql,args)}catch(e){if(e.code==="ER_NO_SUCH_TABLE")return [];throw e}}
async function statusFiscalOs(run,osIds){
 const ids=[...new Set(osIds.map(Number).filter(Number.isSafeInteger))];
 const out=new Map();if(!ids.length)return out;
 const ph=ids.map(()=>"?").join(",");
 const rows=await optional(run,
  "SELECT id,os,estado,protocolo,dados FROM of_documento WHERE tipo='NFS-e' AND os IN ("+ph+") ORDER BY os,id DESC",
  ids
 );
 for(const r of rows){
  const key=Number(r.os),atual=out.get(key);if(atual?.emitida)continue;
  let d={};try{d=JSON.parse(r.dados||"{}")}catch{}
  const emitida=r.estado==="Autorizado"&&!!r.protocolo;
  const item={estado:r.estado,emitida,numero:emitida?String(d.numero||""):"",protocolo:emitida?String(r.protocolo||""):"",documentoId:Number(r.id)};
  if(emitida||!atual||(atual.estado==="Cancelado"&&r.estado!=="Cancelado"))out.set(key,item);
 }
 return out;
}
async function origins(run,ids,lock=false){
 const result=new Map(ids.map(id=>[String(id),{type:"manual",label:"ERP local"}]));if(!ids.length)return result;
 const ph=ids.map(()=>"?").join(","),suffix=lock?" FOR UPDATE":"";
 function add(id,origin){const k=String(id),old=result.get(k);if(!old)return;result.set(k,old.type==="manual"?origin:{type:"multiple",label:"Vínculos múltiplos · conferir"})}
 const vendas=await optional(run,"SELECT titulo FROM rp_venda_titulo WHERE titulo IN ("+ph+")"+suffix,ids);
 for(const v of vendas)add(v.titulo,{type:"venda",label:"Venda rápida"});
 const os=await optional(run,"SELECT t.registro,t.os,t.tipo,o.id AS osAtiva FROM of_titulo t LEFT JOIN of_os o ON o.id=t.os AND o.excluida_em IS NULL WHERE t.registro IN ("+ph+")"+suffix,ids);
 for(const r of os)add(r.registro,r.tipo===MOD&&r.osAtiva?{type:"os",label:"OS RX-"+r.os,os:Number(r.os)}:{type:"multiple",label:"Vínculo incompatível"});
 const ind=await optional(run,"SELECT id,dados FROM ind_registro WHERE grupo='titulos' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(dados,'$.registro')) AS UNSIGNED) IN ("+ph+")"+suffix,ids);
 for(const r of ind){let d;try{d=JSON.parse(r.dados)}catch{fail(409,"Vínculo industrial inválido.")}add(d.registro,d.tipo===MOD?{type:"industrial",label:"Financeiro de produção"}:{type:"multiple",label:"Vínculo incompatível"})}
 const propostas=await optional(run,"SELECT proposta_id,numero,titulo_id, EXISTS(SELECT 1 FROM rp_proposta_pagamento_arquivo a WHERE a.proposta_id=rp_proposta_oficial.proposta_id AND a.tipo='comprovante') comprovante FROM rp_proposta_oficial WHERE titulo_id IN ("+ph+")"+suffix,ids);
 // Separado para preservar a origem dos títulos anteriores mesmo antes da criação da nova tabela.
 const recibos=propostas.length?await optional(run,"SELECT proposta_id,titulo_id,recebido_em FROM rp_proposta_recebimento_financeiro WHERE titulo_id IN ("+propostas.map(()=>"?").join(",")+")"+suffix,propostas.map(r=>r.titulo_id)):[];
 const recibosPorTitulo=new Map(recibos.map(r=>[String(r.titulo_id),r]));
 for(const r of propostas){
  const rf=recibosPorTitulo.get(String(r.titulo_id));
  add(r.titulo_id,{type:"proposta",label:"Proposta "+r.numero,propostaId:String(r.proposta_id),comprovante:!!r.comprovante,recebidoFinanceiroEm:rf&&String(rf.proposta_id)===String(r.proposta_id)?rf.recebido_em:null});
 }
 return result
}
export function project(r,cols,map,p,origin={type:"manual",label:"ERP local"},now=today()){
 const d=rowData(r,cols),get=k=>map[k]>=0?d[map[k]].trim():"",valor=amount(get("valor")),recebido=amount(get("recebido"),true),due=iso(get("vencimento")),raw=get("situacao"),status=norm(raw);
 const state=["aberto","aberta","em aberto","atrasada","atrasado","em aberto/atrasada"].includes(status)?"open":["parcial","parcialmente pago","parcialmente recebido","pago parcialmente"].includes(status)?"partial":["pago","paga","recebida","recebido","quitado","quitada"].includes(status)?"paid":status.startsWith("cancelad")||status==="estornado"?"canceled":"unknown";
 let revisar="";
 if(valor===null||recebido===null||recebido>valor)revisar="Valores do documento ou recebido inconsistentes.";
 else if(!due)revisar="Vencimento inválido.";
 else if(state==="unknown")revisar="Situação de origem não reconhecida: "+raw.slice(0,70);
 else if((state==="open"&&recebido!==0)||(state==="paid"&&recebido!==valor)||(state==="partial"&&!(recebido>0&&recebido<valor)))revisar="Situação e valor recebido divergentes.";
 else if(origin.type==="multiple")revisar="Vínculos do título precisam ser conferidos.";
 else if(state==="canceled"&&recebido>0)revisar="Título cancelado com recebimento a conciliar.";
 const open=!revisar&&["open","partial"].includes(state),late=open&&due<now,saldo=revisar?null:state==="canceled"?0:valor-recebido;
 const situacao=revisar?"Conferir":state==="canceled"?"Cancelada":state==="paid"?"Recebida":state==="partial"?"Parcial":late?"Atrasada":"Em aberto";
 const x=Object.fromEntries(MUTABLE.filter(k=>!["valor","emissao","vencimento"].includes(k)).map(k=>[k,get(k)]));
 return {...x,id:String(integer(r.id,"Registro")),versao:integer(r.versao,"Versão"),valor,recebido,saldo,vencimento:due||"",emissao:iso(get("emissao"))||"",dataRecebimento:iso(get("dataRecebimento"))||"",situacao,situacaoOrigem:raw,aberta:open,atrasada:late,revisar,origem:origin.type,origemLabel:origin.label,propostaId:origin.type==="proposta"?origin.propostaId:null,comprovanteProposta:origin.type==="proposta"&&!!origin.comprovante,propostaRecebida:origin.type==="proposta"&&!!origin.recebidoFinanceiroEm,recebidoFinanceiroEm:origin.type==="proposta"?origin.recebidoFinanceiroEm||null:null,podeConfirmarProposta:Boolean(p.confirmarProposta&&origin.type==="proposta"&&!origin.recebidoFinanceiroEm),osVinculada:origin.type==="os"&&p.abrirOS?origin.os:null,podeEditarIntegrado:Boolean(p.editar&&p.abrirOS&&!revisar&&origin.type==="os"&&open&&saldo>0&&["aberto","parcial"].includes(raw)),podeAlterarVencimento:Boolean(p.editar&&!revisar&&origin.type==="os"&&open&&saldo>0&&["aberto","parcial"].includes(raw)),podeEditar:Boolean(p.editar&&!revisar&&origin.type==="manual"&&raw==="aberto"&&recebido===0&&!get("dataRecebimento")),podeBaixar:Boolean(p.baixar&&open&&saldo>0&&["aberto","parcial"].includes(raw)&&["manual","os","proposta","venda"].includes(origin.type))};
}
function fields(map){return MUTABLE.filter(k=>map[k]>=0)}
export function materialize(b,cols,map,original=null){
 const d=original?original.slice():cols.map(()=>"");
 for(const k of fields(map)){if(!Object.hasOwn(b,k))continue;let v=b[k];if(k==="valor")v=dec(inputAmount(v));else if(k==="vencimento"||k==="emissao"){if(k==="emissao"&&v==="")v="";else{if(!date(v))fail(422,"Informe uma data válida em "+k+".");v=br(v)}}else v=string(v,k==="observacoes"?1000:k==="cliente"?350:k==="historico"?220:150,k);d[map[k]]=v}
 if(!d[map.cliente].trim()||!iso(d[map.vencimento])||!(amount(d[map.valor])>0))fail(422,"Informe cliente, vencimento e valor positivo.");
 if(!original){d[map.situacao]="aberto";d[map.recebido]="0,00";d[map.dataRecebimento]=""}
 return d
}
async function lockRows(run,ids,sch,p){
 const ph=ids.map(()=>"?").join(",");
 const rows=await run("SELECT id,versao,dados,operacao FROM rp_erp_registro WHERE modulo=? AND id IN ("+ph+") ORDER BY id FOR UPDATE",[MOD,...ids]);
 if(rows.length!==ids.length)fail(409,"Um ou mais títulos não estão disponíveis. Atualize a consulta.");
 const links=await origins(run,ids,true);
 return new Map(rows.map(r=>[String(r.id),{r,x:project(r,sch.cols,sch.map,p,links.get(String(r.id)))}]))
}
function items(b,max=100){
 if(!Array.isArray(b)||!b.length||b.length>max)fail(422,"Selecione de 1 a "+max+" títulos.");
 const list=b.map(x=>({id:integer(x?.id,"Registro"),versao:integer(x?.versao,"Versão"),...(Object.hasOwn(x??{},"valor")?{valor:inputAmount(x.valor)}:{})})).sort((a,b)=>a.id-b.id);
 if(new Set(list.map(x=>x.id)).size!==list.length)fail(422,"Há títulos repetidos na seleção.");return list
}
function verifyVersion(x,v){if(x.versao!==v)fail(409,"O título #"+x.id+" foi alterado. Atualize a consulta.")}
async function createMany(req,rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>100)fail(422,"Informe de 1 a 100 títulos.");
 const sch=await schema();const prepared=rows.map(b=>({operacao:key(b?.operacao),dados:materialize(b,sch.cols,sch.map)}));
 if(new Set(prepared.map(x=>x.operacao)).size!==prepared.length)fail(422,"Operações repetidas.");
 return transaction(async run=>{
  await run("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
  const out=[];
  for(const x of prepared){
   const json=JSON.stringify(x.dados),[prior]=await run("SELECT id,modulo,dados FROM rp_erp_registro WHERE operacao=? FOR UPDATE",[x.operacao]);
   if(prior){if(prior.modulo!==MOD||prior.dados!==json)fail(409,"Operação já utilizada com outros dados.");out.push(prior.id);continue}
   const m=sch.map;const [dup]=await run("SELECT id FROM rp_erp_registro WHERE modulo=? AND LOWER(TRIM(JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+m.cliente+"]'))))=LOWER(TRIM(?)) AND JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+m.vencimento+"]'))=? AND REPLACE(REPLACE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+m.valor+"]')),'.',''),',','.')=REPLACE(?,',','.') "+(m.numero>=0?"AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+m.numero+"]')),'')=? ":"")+"AND LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(dados,'$["+m.situacao+"]')),'')) NOT LIKE 'cancelad%' LIMIT 1",[MOD,x.dados[m.cliente],x.dados[m.vencimento],x.dados[m.valor],...(m.numero>=0?[x.dados[m.numero]]:[])]);
   if(dup)fail(409,"Título semelhante já existente (#"+dup.id+"). Confira antes de incluir ou importar.");
   const ins=await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES(?,?,?)",[MOD,json,x.operacao]);await auditar(req.usuario.id,"contas_receber_criar",String(ins.insertId),req.ip,run);out.push(ins.insertId)
  }
  return {ids:out}
 })
}
const CAMPOS_OS=["historico","categoria","vendedor","tipoPagamento","formaPagamento","vencimento","observacoes"];
const CAMPOS_CLIENTE=["cliente","fantasia","email","telefone"];
const dadosFiscal=os=>os.dados.destinatarioFiscal||os.dados.destino||{cliente:os.dados.cliente,documento:os.dados.cnpj,clienteId:os.dados.clienteId};
async function contextoEdicao(run,os,x,sch,p){
  if(!x.podeEditarIntegrado||x.osVinculada!==Number(os.id)||os.fase==="Cancelada")fail(409,"Esta conta não permite edição integrada.");
  const documentos=await run("SELECT id FROM of_documento WHERE os=? AND tipo IN ('NFS-e','NF-e') AND estado<>'Cancelado' LIMIT 1",[os.id]);
  const destino=dadosFiscal(os),doc=codigoDocumento(destino.documento),docOrigem=codigoDocumento(os.dados.cnpj);
  const idConhecido=destino.clienteId||(doc&&doc===docOrigem?os.dados.clienteId:null);
  const contato=p.editarCadastro?await clienteDoFinanceiro(run,destino,idConhecido):null;
  const documentoCoerente=!x.documento||codigoDocumento(x.documento)===codigoDocumento(contato?.documento||destino.documento);
  const clienteOk=contato&&documentoCoerente;
  const editaveis=CAMPOS_OS.filter(k=>sch.map[k]>=0&&(x.recebido===0||!["formaPagamento","tipoPagamento"].includes(k)));
  if(clienteOk)editaveis.push(...CAMPOS_CLIENTE.filter(k=>k!=="cliente"||!documentos.length));
  if(!documentos.length&&x.recebido===0)editaveis.push("valor");
  const valores=clienteOk?{documento:contato.documento,cliente:x.cliente||contato.nome,fantasia:contato.fantasia||"",email:contato.email||"",telefone:contato.telefone||""}:{documento:x.documento||destino.documento||""};
  return {editaveis,valores,clienteId:clienteOk?String(contato.id):null,clienteVersao:clienteOk?Number(contato.versao):null,osVersao:Number(os.versao),contato:clienteOk?contato:null,documentos:documentos.length>0};
}
export function validarEdicaoIntegrada(b,x,ctx){
 const patch={};
 for(const [k,v] of Object.entries(b.alteracoes||{})){
  if(!ctx.editaveis.includes(k))fail(422,"Campo protegido ou indisponível: "+k+".");
  if(v!==(CAMPOS_CLIENTE.includes(k)?ctx.valores[k]:x[k]))patch[k]=v;
 }
 if(Object.hasOwn(patch,"cliente")&&(!String(patch.cliente).trim()))fail(422,"Informe o nome do cliente.");
 if(Object.hasOwn(patch,"email")&&patch.email!==""&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email))fail(422,"Informe um e-mail válido.");
 if(Object.hasOwn(patch,"tipoPagamento")&&!String(patch.tipoPagamento).trim())fail(422,"Informe a forma de pagamento.");
 return patch;
}
export function mountContasReceber(router){
 const root="/contas-receber-dashboard",wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
 mountPropostaFinanceiro(router,root);
 mountC6(router,root+"/c6",{loadTitles:async(req,ids)=>{
  const out=new Map();if(!ids.length)return out;
  const sch=await schema(),p=permissions(req),links=await origins(q,ids);
  const rows=await q("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo=? AND id IN ("+ids.map(()=>"?").join(",")+")",[MOD,...ids]);
  for(const r of rows){try{out.set(String(r.id),project(r,sch.cols,sch.map,p,links.get(String(r.id))))}catch(e){if(!e.oficina)throw e}}
  return out;
 },loadTitle:async(req,id,run,lock)=>{
  const sch=await schema(),p=permissions(req);
  if(lock)return (await lockRows(run,[id],sch,p)).get(String(id)).x;
  const [r]=await run("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo=? AND id=?",[MOD,id]);if(!r)fail(404,"Título não localizado.");
  return project(r,sch.cols,sch.map,p,(await origins(run,[id])).get(String(id)));
 }});
 router.get(root,wrap(async(req,res)=>{
  const p=permissions(req),sch=await schema(),cursor=req.query.cursor==null||req.query.cursor==="0"?0:integer(req.query.cursor,"Cursor");
  const raw=await q("SELECT id,versao,dados FROM rp_erp_registro WHERE modulo=? AND id>? ORDER BY id LIMIT 201",[MOD,cursor]),page=raw.slice(0,200),links=await origins(q,page.map(r=>r.id));
  const osIds=[...links.values()].filter(x=>x?.type==="os").map(x=>x.os),fiscais=await statusFiscalOs(q,osIds);
  const diretas=new Map();
  if(page.length)try{
   const rows=await q("SELECT t.titulo,v.tipo,v.numero,n.estado FROM rp_venda_titulo t JOIN rp_venda_rapida v ON v.id=t.venda LEFT JOIN rp_nfe_producao n ON v.tipo='produto' AND n.chave=CONVERT(v.ref USING ascii) WHERE t.titulo IN ("+page.map(()=>"?").join(",")+")",page.map(r=>r.id));
   for(const row of rows)diretas.set(String(row.titulo),row);
  }catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e}
  const registros=page.map(r=>{
   const origin=links.get(String(r.id)),x=project(r,sch.cols,sch.map,p,origin),f=origin?.type==="os"?fiscais.get(Number(origin.os)):null;
   const direta=diretas.get(String(r.id));
   if(direta)return {...x,origemLabel:"Venda rápida",situacaoFiscal:direta.estado==="cancelada"?"cancelada":"emitida",nfseEmitida:direta.tipo==="servico",nfseNumero:direta.tipo==="servico"?direta.numero:"",podeEditar:false};
   return {...x,situacaoFiscal:origin?.type!=="os"?"sem_vinculo":f?.emitida?"emitida":f?.estado==="Cancelado"?"cancelada":"nao_emitida",nfseEstado:f?.estado||"",nfseEmitida:f?.emitida===true,nfseNumero:f?.numero||"",nfseProtocolo:f?.protocolo||"",nfseDocumentoId:f?.documentoId||null};
  });
  res.json({registros,campos:fields(sch.map),permissoes:p,proximo:raw.length>200?String(page.at(-1).id):null})
 }));
 router.post(root+"/criar",wrap(async(req,res)=>{requirePermission(req,"criar");res.json(await createMany(req,[req.body]))}));
 router.post(root+"/importar",wrap(async(req,res)=>{requirePermission(req,"criar");res.json(await createMany(req,req.body?.itens))}));
 router.post(root+"/editar",wrap(async(req,res)=>{
  const p=requirePermission(req,"editar"),b=req.body||{},[item]=items([b]),sch=await schema();
  await transaction(async run=>{const rows=await lockRows(run,[item.id],sch,p),{r,x}=rows.get(String(item.id));verifyVersion(x,item.versao);if(!x.podeEditar)fail(409,"Título vinculado, liquidado ou indisponível para edição.");const d=materialize(b,sch.cols,sch.map,rowData(r,sch.cols));await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo=?",[JSON.stringify(d),item.id,MOD]);await auditar(req.usuario.id,"contas_receber_editar",String(item.id),req.ip,run)});
  res.json({ok:true})
 }));
 router.get(root+"/edicao-integrada/:id",wrap(async(req,res)=>{
  const p=requirePermission(req,"editar"),id=integer(req.params.id,"Registro"),sch=await schema();
  const origin=(await origins(q,[id])).get(String(id));
  if(origin?.type!=="os")fail(409,"Título sem vínculo exclusivo com OS.");
  const os=await obter(q,origin.os),[r]=await q("SELECT id,versao,dados FROM rp_erp_registro WHERE id=? AND modulo=?",[id,MOD]);
  if(!r)fail(404,"Título não localizado.");
  const x=project(r,sch.cols,sch.map,p,origin),ctx=await contextoEdicao(q,os,x,sch,p);
  const {contato, ...publico}=ctx;
  res.json({...publico,versao:x.versao});
 }));
 router.post(root+"/editar-integrado",wrap(async(req,res)=>{
  const p=requirePermission(req,"editar"),b=req.body||{},[item]=items([b]),sch=await schema();
  const origin=(await origins(q,[item.id])).get(String(item.id));
  if(origin?.type!=="os")fail(409,"Título sem vínculo exclusivo com OS.");
  if(!b.alteracoes||typeof b.alteracoes!=="object"||Array.isArray(b.alteracoes))fail(422,"Informe as alterações.");
  if(typeof b.alteracoes.formaPagamento==="string"&&b.alteracoes.formaPagamento.trim())await ensureBankSchema();
  await transaction(async run=>{
   await run("SELECT id FROM rp_erp_base WHERE id=1 FOR UPDATE");
   const os=await obter(run,origin.os,true);
   const links=await run("SELECT registro,doc FROM of_titulo WHERE os=? AND tipo=? ORDER BY registro",[os.id,MOD]);
   const ids=[...new Set(links.map(t=>Number(t.registro)))];
   if(!ids.includes(item.id)||ids.length>120)fail(409,"Confira os vínculos financeiros da OS.");
   const rows=await lockRows(run,ids,sch,p),{r,x}=rows.get(String(item.id));
   verifyVersion(x,item.versao);
   const ctx=await contextoEdicao(run,os,x,sch,p);
   if(ctx.osVersao!==b.osVersao||ctx.clienteId!==b.clienteId||ctx.clienteVersao!==b.clienteVersao)fail(409,"A OS ou cadastro do cliente mudou. Atualize a consulta.");
   const patch=validarEdicaoIntegrada(b,x,ctx);
   if(!Object.keys(patch).length)return;
   if(typeof patch.formaPagamento==="string"&&patch.formaPagamento.trim())await requireRegisteredBank(run,patch.formaPagamento.trim(),today());
   if(Object.hasOwn(patch,"valor")){
    const valor=inputAmount(patch.valor),[orc]=await run("SELECT o.preco,o.situacao,v.orcamento AS versionado FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC LIMIT 1",[os.id]);
    const total=orc?.versionado?Number(orc.preco):Number(os.dados.precoFinal)>0?Number(os.dados.precoFinal):Number(orc?.preco);
    const outros=[...rows.values()].map(v=>v.x).filter(v=>v.id!==x.id&&v.situacao!=="Cancelada");
    if(ctx.documentos||links.some(t=>t.doc)||!orc||["Recusado","Reprovado","Cancelado"].includes(orc.situacao)||outros.some(v=>v.revisar||v.origem!=="os")||!Number.isSafeInteger(total)||valor+outros.reduce((n,v)=>n+v.valor,0)!==total)
     fail(409,"O valor deverá fechar com o orçamento vigente e as demais parcelas. Atualize primeiro o orçamento da OS; notas emitidas e baixas não podem ser alteradas.");
    await run("UPDATE of_titulo SET rateio=? WHERE os=? AND registro=? AND tipo=?",[valor,os.id,item.id,MOD]);
   }
   const clientePatch={};
   for(const k of CAMPOS_CLIENTE)if(Object.hasOwn(patch,k))clientePatch[k==="cliente"?"nome":k]=patch[k];
   if(Object.keys(clientePatch).length){
    if(!ctx.contato||!p.editarCadastro)fail(403,"Cadastro do cliente sem vínculo confirmado ou sem permissão.");
    await gravarCliente(run,ctx.clienteId,{...clientePatch,versao:ctx.clienteVersao},req.usuario,req.ip);
    }
   if(sch.map.documento>=0&&ctx.contato?.documento&&!x.documento)patch.documento=ctx.contato.documento;
   const original=rowData(r,sch.cols),d=materialize(patch,sch.cols,sch.map,original);
   const antes={},depois={};
   for(const k of Object.keys(patch)){antes[k]=x[k];depois[k]=patch[k];}
   await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo=?",[JSON.stringify(d),item.id,MOD]);
   if(Object.keys(clientePatch).length){
    const destino=dadosFiscal(os);
    const cadastro={...destino,cliente:clientePatch.nome??destino.cliente,documento:ctx.contato.documento||destino.documento,clienteId:Number(ctx.clienteId),fantasia:clientePatch.fantasia??ctx.contato.fantasia,email:clientePatch.email??ctx.contato.email,telefone:clientePatch.telefone??ctx.contato.telefone};
    await run("UPDATE of_os SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify({...os.dados,destinatarioFiscal:cadastro}),os.id]);
   }else await run("UPDATE of_os SET versao=versao+1 WHERE id=?",[os.id]);
   await evento(run,os.id,"conta-receber-editada",randomUUID(),{titulo:item.id,antes,depois,cliente:ctx.clienteId,cadastroAntes:Object.fromEntries(Object.keys(clientePatch).map(k=>[k,ctx.contato?.[k]??""])),cadastroDepois:clientePatch},req.usuario);
   await auditar(req.usuario.id,"contas_receber_editar_integrado",JSON.stringify({titulo:item.id,os:os.id,campos:Object.keys(patch)}),req.ip,run);
  });
  res.json({ok:true});
 }));
 router.post(root+"/vencimento",wrap(async(req,res)=>{
  const p=requirePermission(req,"editar"),b=req.body||{},[item]=items([b]),sch=await schema();
  if(!date(b.vencimento))fail(422,"Informe um vencimento válido.");
  await transaction(async run=>{
   const rows=await lockRows(run,[item.id],sch,p),{r,x}=rows.get(String(item.id));verifyVersion(x,item.versao);
   if(!x.podeAlterarVencimento)fail(409,"Somente títulos ativos da OS com saldo podem ter o vencimento ajustado.");
   if(x.vencimento===b.vencimento)return;
   const d=rowData(r,sch.cols).slice();d[sch.map.vencimento]=br(b.vencimento);
   await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo=?",[JSON.stringify(d),item.id,MOD]);
   await auditar(req.usuario.id,"contas_receber_vencimento",String(item.id)+" · "+x.vencimento+" → "+b.vencimento,req.ip,run);
  });res.json({ok:true});
 }));
 router.post(root+"/categorias",wrap(async(req,res)=>{
  const p=requirePermission(req,"editar"),b=req.body||{},list=items(b.itens),sch=await schema(),categoria=string(b.categoria,120,"categoria");
  if(!categoria||sch.map.categoria<0)fail(422,"Categoria indisponível na base.");
  await transaction(async run=>{const rows=await lockRows(run,list.map(x=>x.id),sch,p);for(const item of list){const {r,x}=rows.get(String(item.id));verifyVersion(x,item.versao);if(!x.podeEditar)fail(409,"Título não permite alteração de categoria.");const d=rowData(r,sch.cols).slice();d[sch.map.categoria]=categoria;await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo=?",[JSON.stringify(d),item.id,MOD]);await auditar(req.usuario.id,"contas_receber_categoria",String(item.id),req.ip,run)}});
  res.json({ok:true})
 }));
 async function solicitarNfseItem(run,req,item,sch,p,lote=null){
   const origin=(await origins(run,[item.id],true)).get(String(item.id));
   if(origin?.type!=="os")fail(409,"Selecione um título com vínculo único a uma OS ativa.");
   const os=await obter(run,origin.os,true);
   const links=await run("SELECT registro FROM of_titulo WHERE os=? AND tipo=? ORDER BY registro",[os.id,MOD]);
   const ids=[...new Set(links.map(t=>Number(t.registro)))];
   if(!ids.includes(item.id)||ids.length>120)fail(409,"Confira os títulos vinculados à OS.");
   const rows=await lockRows(run,ids,sch,p),x=rows.get(String(item.id)).x;
   verifyVersion(x,item.versao);
   if(x.origem!=="os"||x.osVinculada!==origin.os||x.revisar||x.situacao==="Cancelada")fail(409,"Título indisponível para faturamento.");
   const existentes=await run("SELECT id,tipo,estado,dados FROM of_documento WHERE os=? AND tipo IN ('NFS-e','NF-e') AND estado<>'Cancelado' ORDER BY id DESC FOR UPDATE",[os.id]);
   const servico=existentes.filter(d=>d.tipo==="NFS-e");
   if(servico.length>1)fail(409,"Há mais de uma NFS-e vinculada. Confira a central fiscal.");
   if(servico.length===1){
     if(lote&&servico[0].estado==="Rascunho"){
       let dados={};try{dados=JSON.parse(servico[0].dados||"{}")}catch{}
       if(dados.solicitacao?.origem==="contas-receber"){
         dados.solicitacao={...dados.solicitacao,lote};
         await run("UPDATE of_documento SET dados=? WHERE id=?",[JSON.stringify(dados),servico[0].id]);
       }
     }
     return {os:os.id,doc:servico[0].id,estado:servico[0].estado,existente:true};
   }
   if(existentes.length)fail(409,"Já existe uma NF-e principal. Confira o faturamento da OS antes de solicitar outra nota.");
   const [orc]=await run("SELECT o.*,v.orcamento AS versionado,s.dados AS servicos FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id LEFT JOIN of_orcamento_servicos s ON s.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC LIMIT 1",[os.id]);
   const nomes=(orc?.servicos?JSON.parse(orc.servicos):[orc]).map(v=>String(v?.nome||"").trim()).filter(Boolean);
   if(!nomes.length||["Recusado","Reprovado","Cancelado"].includes(orc?.situacao))fail(422,"Cadastre um serviço válido no orçamento vigente da OS.");
   const total=orc.versionado?Number(orc.preco):Number(os.dados.precoFinal)>0?Number(os.dados.precoFinal):Number(orc.preco);
   const ativos=[...rows.values()].map(v=>v.x).filter(v=>v.situacao!=="Cancelada");
   if(!Number.isSafeInteger(total)||total<=0||ativos.some(v=>v.revisar||v.origem!=="os"||v.osVinculada!==origin.os||!v.valor||!v.tipoPagamento)||ativos.reduce((n,v)=>n+v.valor,0)!==total)
    fail(409,"O valor ou as condições dos títulos não coincidem com o orçamento vigente. Confira a OS e o financeiro.");
   const forma=[...new Set(ativos.map(v=>v.tipoPagamento))].join(" / ");
   const d=await documento(run,os,{tipo:"NFS-e",numero:"",data:today(),valor:dec(total),forma,parcelas:ativos.map(v=>({data:v.vencimento,valor:dec(v.valor)}))});
   const solicitacao={origem:"contas-receber",titulo:item.id,servicos:nomes,prazos:ativos.map(t=>t.emissao?Math.round((Date.parse(t.vencimento+"T00:00:00Z")-Date.parse(t.emissao+"T00:00:00Z"))/86400000):null),orcamento:orc.id,autor:req.usuario.id,responsavel:req.usuario.nome,data:new Date().toISOString(),...(lote?{lote}:{})};
   await run("UPDATE of_documento SET dados=JSON_SET(dados,'$.solicitacao',JSON_EXTRACT(?,'$')) WHERE id=?",[JSON.stringify(solicitacao),d.id]);
   await evento(run,os.id,"solicitacao-nfse",randomUUID(),{doc:d.id,...solicitacao},req.usuario);
   await auditar(req.usuario.id,"contas_receber_solicitar_nfse",String(item.id),req.ip,run);
   return {os:os.id,doc:d.id,estado:"Rascunho",existente:false};
 }
 router.post("/gestao-arcos-dourados/faturar-lote",wrap(async(req,res)=>{
  const p=permissions(req),b=req.body||{};
  if(req.usuario.perfil!=="admin"||!req.of.enviarReceber||!p.abrirOS||!await podeAcessarMenu(req.usuario,"gestao-arcos-dourados"))fail(403,"Faturamento em lote reservado à administração autorizada.");
  if(!["financeiro","nfse"].includes(b.modo)||b.confirmar!==true)fail(422,"Confirme a operação.");
  if(b.modo==="nfse"&&!p.solicitarNfse)fail(403,"Sem autorização para preparar NFS-e.");
  if(!Array.isArray(b.ordens)||!b.ordens.length||b.ordens.length>100)fail(422,"Selecione de 1 a 100 OS por lote.");
  const list=b.ordens.map(v=>({id:integer(v.id,"OS"),valor:inputAmount(v.valor),vencimento:date(v.vencimento),forma:string(v.forma,100,"forma de pagamento")}));
  if(new Set(list.map(v=>v.id)).size!==list.length||list.some(v=>!v.vencimento||!v.forma))fail(422,"Confira as datas, formas de pagamento e seleção.");
  const sch=await schema(),lote=randomUUID(),resultados=[];
  for(const item of list){
    try{
      const result=await transaction(async run=>{
        const os=await obter(run,item.id,true);
        if(os.dados.canal!=="rede"||!["Concluída","Entregue"].includes(os.fase))fail(409,"A OS precisa pertencer à rede e estar concluída ou entregue.");
        const [orc]=await run("SELECT o.preco,o.situacao,v.orcamento AS versionado FROM of_orcamento o LEFT JOIN of_orcamento_versao v ON v.orcamento=o.id WHERE o.os=? ORDER BY o.id DESC LIMIT 1",[os.id]);
        const total=orc?.versionado?Number(orc.preco):Number(os.dados.precoFinal)>0?Number(os.dados.precoFinal):Number(orc?.preco||0);
        if(["Recusado","Reprovado","Cancelado"].includes(orc?.situacao)||total!==item.valor)fail(409,"Valor do orçamento alterado ou inválido. Atualize a consulta.");
        const ids=async()=>[...new Set((await run("SELECT registro FROM of_titulo WHERE os=? AND tipo=? ORDER BY registro",[os.id,MOD])).map(t=>Number(t.registro)))];
        const before=await ids();
        if(before.length){
          const current=await lockRows(run,before,sch,p);
          const active=[...current.values()].map(v=>v.x).filter(x=>x.situacao!=="Cancelada");
          if(active.some(x=>x.revisar||x.origem!=="os")||active.reduce((a,x)=>a+x.valor,0)>total)fail(409,"Confira os títulos existentes.");
        }
        const enviado=await enviarContasReceber(run,os,{forma:item.forma,vencimento:item.vencimento});
        const after=await ids(),current=await lockRows(run,after,sch,p);
        const active=[...current.values()].map(v=>v.x).filter(x=>x.situacao!=="Cancelada");
        if(!active.length||active.some(x=>x.revisar||x.origem!=="os")||active.reduce((a,x)=>a+x.valor,0)!==total)fail(409,"Títulos não coincidem com o orçamento.");
        let fiscal=null;
        if(b.modo==="nfse"){
          const x=active[0];
          fiscal=await solicitarNfseItem(run,req,{id:Number(x.id),versao:x.versao},sch,p,lote);
          if(fiscal.estado==="Rascunho"){
            const [doc]=await run("SELECT dados FROM of_documento WHERE id=?",[fiscal.doc]);
            const d=typeof doc.dados==="string"?JSON.parse(doc.dados):doc.dados;
            if(d.solicitacao?.lote!==lote)fail(409,"Rascunho existente fora do fluxo de faturamento. Confira no emissor.");
          }
        }
        await evento(run,os.id,"faturamento-lote-arcos",randomUUID(),{lote,modo:b.modo,titulos:active.map(x=>x.id),doc:fiscal?.doc||null},req.usuario);
        await auditar(req.usuario.id,"arcos_faturamento_lote",JSON.stringify({os:os.id,lote,modo:b.modo}),req.ip,run);
        return {titulos:active.length,novoTitulo:!!enviado.id,doc:fiscal?.doc||null,estado:fiscal?.estado||null};
      });
      resultados.push({id:item.id,ok:true,...result});
    }catch(e){resultados.push({id:item.id,ok:false,erro:e.oficina?e.message:"Não foi possível processar esta OS."});}
  }
  res.json({lote,total:list.length,resultados,preparadas:resultados.filter(x=>x.ok&&x.estado==="Rascunho").length});
 }));
 router.post(root+"/solicitar-nfse",wrap(async(req,res)=>{
  const p=requirePermission(req,"solicitarNfse"),[item]=items([req.body||{}]),sch=await schema();
  const result=await transaction(run=>solicitarNfseItem(run,req,item,sch,p));
  res.json(result);
 }));
 router.post(root+"/solicitar-nfse-lote",wrap(async(req,res)=>{
  const p=requirePermission(req,"solicitarNfse"),list=items(req.body?.itens),sch=await schema(),lote=randomUUID(),resultados=[];
  for(const item of list){
    try{
      const r=await transaction(run=>solicitarNfseItem(run,req,item,sch,p,lote));
      resultados.push({id:item.id,ok:true,...r});
    }catch(e){
      resultados.push({id:item.id,ok:false,erro:e.oficina?e.message:"Não foi possível preparar a NFS-e desta OS."});
    }
  }
  res.json({lote,total:resultados.length,preparadas:resultados.filter(x=>x.ok).length,falhas:resultados.filter(x=>!x.ok).length,resultados});
 }));
 router.post(root+"/baixar",wrap(async(req,res)=>{
  const p=requirePermission(req,"baixar"),b=req.body||{},list=items(b.itens),sch=await schema(),conta=string(b.conta,120,"conta financeira"),operacao=key(b.operacao);
  if(!date(b.data)||b.data>today()||!conta||!Array.isArray(sch.caixa)||list.some(x=>!x.valor))fail(422,"Confira data efetiva, conta financeira e valores.");
  await ensureBankSchema();
  await transaction(async run=>{
   const rows=await lockRows(run,list.map(x=>x.id),sch,p);
   await requireRegisteredBank(run,conta,b.data);
   for(const [i,item] of list.entries()){
    const {r,x}=rows.get(String(item.id));verifyVersion(x,item.versao);if(!x.podeBaixar||item.valor>x.saldo||list.length>1&&item.valor!==x.saldo)fail(409,"Saldo, vínculo ou situação do título #"+x.id+" não permite esta baixa.");
    const result=prepararBaixa(MOD,sch.cols,rowData(r,sch.cols),dec(item.valor),b.data,conta,sch.caixa);if(!result)fail(409,"Não foi possível conciliar o título #"+x.id+". Confira os dados de origem.");
    await run("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)",[JSON.stringify(result.caixa),i===0?operacao:randomUUID()]);
    await run("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=? AND modulo=?",[JSON.stringify(result.dados),item.id,MOD]);await auditar(req.usuario.id,"contas_receber_baixar",String(item.id),req.ip,run)
   }
  });res.json({ok:true,quantidade:list.length})
 }))
}
