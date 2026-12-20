import {signInvoice} from "./nfe-homologacao.js";
import {notaProducao} from "./nfe-producao.js";
import {validarNfeXsd} from "./nfe-validacao-xsd.js";
import {prepararBaixa} from "./erp-baixas.js";
import {ensureBankSchema,requireRegisteredBank} from "./contas-bancarias.js";
import {preparar} from "./industrial/base.js";
import {consumir} from "./industrial/producao.js";
import {randomUUID,createHash} from "node:crypto";
import {q,transaction,auditar,pool} from "./db.js";
import {listarClientes,clienteFiscalCompleto} from "./oficina/clientes.js";
import {buscarMaterial,saldoMaterial,reservaMaterial,gravarSaldoMaterial} from "./oficina/materiais.js";
import {schema,materialize} from "./oficina/contas-receber.js";
import {produtoFiscal} from "./nfe-venda-teste.js";
import {emitenteProducao} from "./emitente-producao.js";
import {bloquearSequencia,proximoManual,historicoParaReserva,operarProducao} from "./erp-producao-routes.js";
import {prepararNaturezasFiscais,naturezaPadraoParaTipo,aplicarNaturezaNaFicha} from "./fiscal-naturezas.js";
import {carregarEmitenteFiscal} from "./nfe-emitente-fiscal.js";
import {codigoNumericoPreparacao} from "./nfe-preparacao-routes.js";
import {gerarXmlPreparacao} from "./nfe-preparacao-xml.js";
import {lerConfiguracaoFiscal} from "./fiscal-configuracoes.js";
import {ibgePorCep,reservarRps} from "./oficina/nfse-lote.js";
import {loteRpsGiss} from "./oficina/rps-servico.js";
import {consultarServicoGiss,lerLote,endpointGiss} from "./oficina/servico-giss.js";
import {prepararAvulsa} from "./erp-nfse-avulsa.js";
import {credencialProducaoPersistida,certificadoProducaoDisponivel} from "./nfe-certificado-producao.js";
import {abrirA1} from "./nfe-a1.js";
import {vinculosSoap} from "./nfse-giss-homologacao.js";
import {chamarGiss} from "./nfse-giss-soap.js";
import {assinarXmlLote,resultadoMunicipal} from "./nfse-rps-teste.js";
import {pdfMunicipal} from "./oficina/nfse-oficial.js";

const root="/fiscal/rapida";
const check=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{status:422})};
const local=()=>new Date().toLocaleString("sv-SE",{timeZone:"America/Sao_Paulo"});
const money=n=>(n/100).toFixed(2).replace(".",",");
const hash=x=>createHash("sha256").update(x).digest("hex");
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
let ready;
async function prepare(){
 await preparar();
 await q("CREATE TABLE IF NOT EXISTS rp_venda_rapida (id CHAR(36) PRIMARY KEY, autor BIGINT NOT NULL, pedido CHAR(64) NOT NULL, dados MEDIUMTEXT NOT NULL, tipo VARCHAR(12) NOT NULL, ref VARCHAR(48) NOT NULL, estado VARCHAR(24) NOT NULL, numero VARCHAR(24), criado TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY documento(tipo,ref)) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_venda_titulo (titulo BIGINT UNSIGNED PRIMARY KEY, venda CHAR(36) NOT NULL, INDEX(venda)) ENGINE=InnoDB");
 await q("CREATE TABLE IF NOT EXISTS rp_venda_reserva (venda CHAR(36), estoque BIGINT UNSIGNED, quantidade BIGINT NOT NULL, PRIMARY KEY(estoque,venda)) ENGINE=InnoDB");
}
export function dividir(total,n,dia){
 check(Number.isSafeInteger(total)&&total>0&&total<=99999999999&&Number.isInteger(n)&&n>=1&&n<=36&&n<=total,"Confira o valor e as parcelas.");
 check(/^\d{4}-\d{2}-\d{2}$/.test(dia)&&Number.isFinite(Date.parse(dia))&&new Date(dia).toISOString().slice(0,10)===dia,"Vencimento inválido.");
 return Array.from({length:n},(_,i)=>{
  const d=new Date(dia),day=d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth()+i+1,0);
  d.setUTCDate(Math.min(day,d.getUTCDate()));
  return {data:d.toISOString().slice(0,10),valor:Math.floor(total/n)+Number(i<total%n)};
 });
}
async function service(db,id){
 const [s]=await db("SELECT m.id,m.nome,c.dados FROM of_modelo m JOIN of_servico_config c ON c.modelo=m.id WHERE m.id=?",[id]);
 const f=s&&JSON.parse(s.dados);
 check(f&&f.ativo!==false,"Serviço indisponível.");
 return {id,nome:s.nome,preco:f.preco};
}
async function product(db,id){
 const m=await saldoMaterial(db,id),p=await produtoFiscal(db,m.codigo);
 const f=p.ficha,raw=String(f.precoVenda||"").trim();
 const preco=Math.round(Number(raw.includes(",")?raw.replaceAll(".","").replace(",","."):raw)*100);
 return {id,preco,nome:p.nome,codigo:p.sku,unidade:p.unidade,ncm:f.ncm||"",cest:f.cest||"",origem:String(f.origem??"").match(/^\d/)?.[0]||"",deposito:m.deposito};
}
export async function stock(db,v,post,{saldo=saldoMaterial,reserva=reservaMaterial,gravar=gravarSaldoMaterial}={}){
 await db("SELECT id FROM ind_controle WHERE id=1 FOR UPDATE");
 for(const x of v.itens){
  const [reg]=await db("SELECT dados FROM ind_registro WHERE grupo='itens' AND id=? FOR UPDATE",[x.id]);
  const item=reg&&JSON.parse(reg.dados);
  check(!item?.barra&&!item?.fontes?.some(f=>f.serie),"Itens com corte ou número de série exigem movimentação individual.");
  const m=await saldo(db,x.id,true),qty=x.qtd*10000;
  check(m.codigo===x.codigo&&m.unidade===x.unidade&&m.saldo!==null&&m.saldo-await reserva(db,x.id)>=qty,"Confira o saldo livre de "+x.nome);
  if(post){
   if(item?.fontes){
    x.lotes=consumir(item,qty);
    await db("UPDATE ind_registro SET dados=? WHERE grupo='itens' AND id=?",[JSON.stringify(item),x.id]);
   }
   await gravar(db,m,m.saldo-qty);
   await db("UPDATE ind_controle SET versao=versao+1 WHERE id=1");
   await db("INSERT INTO ind_evento(chave,usuario,nome,acao,dados) VALUES(?,?,?,?,?)",[randomUUID(),v.autor,v.operador,"venda",JSON.stringify({venda:v.id,item:x.id,quantidade:qty,saldo:m.saldo-qty})]);
  }
  else await db("INSERT INTO rp_venda_reserva VALUES(?,?,?)",[v.id,x.id,qty]);
 }
}
function titles(v,numero,sch){
 return v.parcelas.map(({data,valor},i)=>{
  const c=v.cliente,doc=(v.tipo==="produto"?"NF-e ":"NFS-e ")+numero;
  const line=materialize({cliente:c.nome,documento:c.documento,numero:doc+(v.parcelas.length>1?" "+(i+1)+"/"+v.parcelas.length:""),historico:("Venda rápida · "+doc+" · "+v.itens.map(x=>x.nome).join(", ")).slice(0,220),tipoPagamento:v.forma,formaPagamento:"",valor,vencimento:data,emissao:v.dia,observacoes:"Venda "+v.id},sch.cols,sch.map);
  if(!v.pago)return {dados:line};
  const receipt=Array.isArray(sch.caixa)&&prepararBaixa("contas_receber",sch.cols,line,money(valor),v.dia,v.conta,sch.caixa);
  check(receipt,"Confira os dados de recebimento e da conta financeira.");
  return receipt;
 });
}
async function validarAntesDeReservar(note,cnpj){
 const {pfx,senha}=await credencialProducaoPersistida();
 let identity;
 try{
  identity=abrirA1(pfx,senha);
  await validarNfeXsd(signInvoice(notaProducao(note.xml,cnpj),identity));
 }finally{identity?.key.fill(0);pfx.fill(0)}
}
export async function invoice(db,v,cnpj,hist,profile=carregarEmitenteFiscal,validate=validarAntesDeReservar){
 await bloquearSequencia(db,cnpj);
 const numero=await proximoManual(db,cnpj,hist),c=v.cliente;
 const n=v.natureza||await naturezaPadraoParaTipo(db,"Venda",cnpj);
 check(n,"Configure a natureza fiscal padrão de Venda em Emissão de Notas.");
 const itens=v.itens.map(x=>({codigo:x.codigo,descricao:x.nome,tipo:"Produto",unidade:x.unidade,quantidade:String(x.qtd),preco:money(x.preco),ncm:x.ncm,cest:x.cest,origem:x.origem,detalhes:{versao:1,dados:{faturado:true,gtin:"SEM GTIN"}}}));
 const dados=await aplicarNaturezaNaFicha(db,"Venda",{
  naturezaId:String(n.id),naturezaVersao:String(n.versao),serie:"1",numero:String(numero),emissao:v.dia,horaEmissao:v.hora,presenca:"1",finalidade:"1",intermediador:"Não",
  cliente:c.nome,documento:c.documento,indicadorIE:c.ie?(/isento/i.test(c.ie)?"2":"1"):"9",ie:/isento/i.test(c.ie)?"":c.ie,cep:c.cep,uf:c.uf,municipio:c.cidade,codigoMunicipio:c.codigoMunicipio,bairro:c.bairro,endereco:c.endereco,numeroEndereco:c.numero,complemento:c.complemento||"",
  itens:JSON.stringify(itens),desconto:money(v.desconto),frete:"0",seguro:"0",outras:"0",modalidadeFrete:"9",pagamento:v.forma,compraGov:"Não",tributosInformados:"{}",retencoesInformadas:"{}",parcelas:v.parcelas.length===1&&v.parcelas[0].data===v.dia?"[]":JSON.stringify(v.parcelas.map(p=>({...p,valor:money(p.valor),forma:v.forma})))
 },{cnpj,exigirAtual:true});
 check(n.dados?.faturada!==false,"A natureza padrão deve ser faturada.");
 check(dados.serie==="1","Configure a série 1 para venda direta.");
 const issuer=await profile(db,cnpj);
 const note=gerarXmlPreparacao({preparacao:{id:v.id,tipo:"Venda",ambiente:"producao",dados},emitenteXml:issuer.xml,cnpj,ambiente:"1",codigoNumerico:codigoNumericoPreparacao(cnpj,v.id)});
 check(Math.round(Number(note.resumo.valorTotal)*100)===v.total,"Total fiscal diferente do pagamento. Revise a natureza fiscal.");
 await validate(note,cnpj);
 await db("INSERT INTO rp_nfe_producao(chave,cnpj,serie,numero,hash,xml,destinatario,valor,autor,estado) VALUES(?,?,?,?,?,?,?,?,?,'rascunho')",[note.chave,cnpj,note.serie,note.numero,note.hash,note.xml,note.destinatario,note.valor,v.autor]);
 v.hash=note.hash;
 return note.chave;
}
async function rps(v,cnpj){
 const cfg=(await lerConfiguracaoFiscal()).dados.nfse;
 check(cfg.provedor==="giss"&&cfg.ambiente==="producao"&&!["simples","mei"].includes(cfg.regime)&&cfg.inscricaoMunicipal&&cfg.serieRps,"Confira a configuração municipal de produção.");
 await prepararAvulsa();
 const build=(numero,incluirRtc=true)=>loteRpsGiss({incluirRtc,numero:String(numero),serie:cfg.serieRps,emissao:v.dia,competencia:v.dia,tomador:v.cliente,descricao:v.itens.map(x=>x.qtd+" x "+x.nome).join(" / ")+(v.desconto?" · Desconto R$ "+money(v.desconto):""),valor:(v.total/100).toFixed(2),prestador:{cnpj,im:cfg.inscricaoMunicipal},config:cfg});
 lerLote(build(1));
 const numero=await reservarRps(cnpj,cfg);
 v.compatibilidade=build(numero,false);
 return build(numero);
}
async function options(){
 await prepararNaturezasFiscais();
 const cnpj=await emitenteProducao(),padrao=await naturezaPadraoParaTipo(q,"Venda",cnpj);
 const rows=await q("SELECT id,versao,descricao,dados FROM rp_fiscal_natureza WHERE ativa=1 AND cnpj=? ORDER BY descricao",[cnpj]);
 return rows.filter(x=>{
  const d=JSON.parse(x.dados);
  return d.tipo==="saida"&&!d.devolucao&&d.faturada&&String(d.serie)==="1"&&(Number(x.id)===padrao?.id||/venda/i.test(x.descricao));
 }).map(x=>({id:Number(x.id),versao:Number(x.versao),nome:x.descricao,padrao:Number(x.id)===padrao?.id}));
}
async function create(req,b,id,pedido){
 const {tipo,forma,itens,pago,desconto}=b;
 check(Number.isSafeInteger(Number(b.cliente))&&Number(b.cliente)>0,"Cliente inválido.");
 check(["produto","servico"].includes(tipo)&&["Pix","Boleto","Transferência","Dinheiro","Cartão de crédito","Cartão de débito"].includes(forma)&&typeof pago==="boolean","Confira o tipo e o pagamento.");
 check(Array.isArray(itens)&&itens.length&&itens.length<=40&&new Set(itens.map(x=>x.id)).size===itens.length,"Selecione itens distintos.");
 const [dia,hora]=local().split(" ");
 check(b.vencimento>=dia&&(!pago||(b.vencimento===dia&&b.parcelas===1)),"Para venda recebida, use uma parcela com vencimento hoje.");
 check(Number.isSafeInteger(desconto)&&desconto>=0,"Desconto inválido.");
 const cliente=await clienteFiscalCompleto(q,{},b.cliente);
 check(cliente,"Selecione um cliente ativo.");
 cliente.codigoMunicipio=await ibgePorCep(cliente.cep,new Map());
 check(cliente.codigoMunicipio,"Confira o CEP do cliente. Não foi possível validar o município.");
 const v={id,tipo,forma,cliente,pago,desconto,dia,hora,autor:req.usuario.id,operador:req.usuario.nome,itens:[],total:-desconto};
 for(const i of itens){
  check(Number.isSafeInteger(i.id)&&i.id>0&&Number.isInteger(i.qtd)&&i.qtd>=1&&i.qtd<=99999,"Quantidade inválida.");
  const x=await (tipo==="produto"?product:service)(q,i.id);
  check(x.preco===i.preco&&Number.isSafeInteger(x.preco)&&x.preco>0,"Confira o preço atualizado de "+x.nome);
  v.itens.push({...x,qtd:i.qtd});
  v.total+=x.preco*i.qtd;
 }
 check(v.total===b.total,"O total mudou. Confira a venda.");
 v.parcelas=dividir(v.total,b.parcelas,b.vencimento);
 if(pago){
  await ensureBankSchema();
  v.conta=b.conta;
  await requireRegisteredBank(q,v.conta,dia);
 }
 titles(v,"1",await schema());
 check(await certificadoProducaoDisponivel(),"Configure o certificado A1.");
 const cnpj=await emitenteProducao();
 let hist,xml;
 if(tipo==="produto"){
  v.natureza=(await options()).find(n=>n.id===b.natureza?.id&&n.versao===b.natureza?.versao);
  check(v.natureza,"Confira a natureza fiscal ativa para Venda na série 1 e atualize a página.");
  hist=await historicoParaReserva(cnpj);
 }
 else xml=await rps(v,cnpj);
 await transaction(async db=>{
  let ref;
  if(tipo==="produto"){
   await stock(db,v,false);
   ref=await invoice(db,v,cnpj,hist);
  }else{
   const {r}=lerLote(xml);
   const ins=await db("INSERT INTO rp_nfse_avulsa(ambiente,cnpj,im,serie,numero,lote,dados,hash,xml,estado,autor) VALUES('1',?,?,?,?,?,?,?,?,'Rascunho',?)",[cnpj,r.im,r.serie,r.numero,r.lote,JSON.stringify(r),hash(xml),xml,v.autor]);
   ref=String(ins.insertId);
  }
  await db("INSERT INTO rp_venda_rapida(id,autor,pedido,dados,tipo,ref,estado) VALUES(?,?,?,?,?,?,'pendente')",[id,v.autor,pedido,JSON.stringify(v),tipo,ref]);
  await auditar(v.autor,"venda_rapida",id,req.ip,db);
 });
}
async function municipal(ref,compatibilidade){
 const [a]=await q("SELECT * FROM rp_nfse_avulsa WHERE id=? AND ambiente='1' AND cnpj=?",[ref,await emitenteProducao()]);
 check(a,"RPS não localizado.");
 if(["Autorizado","Recusado"].includes(a.estado))return;
 const {pfx,senha}=await credencialProducaoPersistida();
 let identity;
 try{
  identity=abrirA1(pfx,senha);
  const actions=await vinculosSoap(identity,undefined,new URL(endpointGiss+"?wsdl"));
  const call=(op,xml)=>chamarGiss(op,xml,identity,actions,endpointGiss);
  const {r,ids}=lerLote(a.xml);
  let result;
  if(a.estado==="Rascunho"){
   const signed=assinarXmlLote(a.xml,ids,identity);
   const claim=await q("UPDATE rp_nfse_avulsa SET assinada=?,estado='Em processamento' WHERE id=? AND estado='Rascunho'",[signed,ref]);
   check(claim.affectedRows===1,"Consulte o envio em andamento.");
   const op="RecepcionarLoteRps";
   result=resultadoMunicipal(op,await call(op,signed),{...r,estado:"Em processamento"});
   if(result.estado==="Recusado"&&/\bE160\b/i.test(result.mensagem||"")&&compatibilidade){
    const alt=lerLote(compatibilidade);
    check(JSON.stringify(alt.r)===JSON.stringify(r),"RPS de compatibilidade divergente.");
    const signedAlt=assinarXmlLote(compatibilidade,alt.ids,identity);
    await q("UPDATE rp_nfse_avulsa SET xml=?,assinada=?,hash=? WHERE id=?",[compatibilidade,signedAlt,hash(compatibilidade),ref]);
    result=resultadoMunicipal(op,await call(op,signedAlt),{...r,estado:"Em processamento"});
   }
  }else result=await consultarServicoGiss({...r,protocolo:a.protocolo},call,identity);
  await q("UPDATE rp_nfse_avulsa SET estado=?,protocolo=COALESCE(?,protocolo),nota=?,verificacao=?,mensagem=?,autorizada=? WHERE id=?",[result.estado,result.protocolo||null,result.nota||null,result.verificacao||null,result.mensagem||null,result.xml||null,ref]);
 }finally{identity?.key.fill(0);pfx.fill(0)}
}
export async function concluir(db,row,sch,req){
 const [saved]=await db("SELECT * FROM rp_venda_rapida WHERE id=? FOR UPDATE",[row.id]);
 const v=JSON.parse(saved.dados),produto=v.tipo==="produto";
 const [doc]=await db(produto?"SELECT estado,numero,protocolo,autorizada IS NOT NULL temXml,codigo,motivo mensagem FROM rp_nfe_producao WHERE chave=? AND hash=? FOR UPDATE":"SELECT estado,nota numero,verificacao protocolo,autorizada IS NOT NULL temXml,mensagem FROM rp_nfse_avulsa WHERE id=? AND ambiente='1' FOR UPDATE",produto?[saved.ref,v.hash]:[saved.ref]);
 check(doc,"Documento fiscal alterado. Confira em Emissão de Notas.");
 if(saved.estado!=="pendente")return;
 const ok=doc.estado===(produto?"autorizada":"Autorizado")&&doc.numero&&doc.protocolo&&doc.temXml;
 const rejected=["rejeitada","Recusado","cancelada"].includes(doc.estado);
 if(!ok&&!rejected)return;
 await db("DELETE FROM rp_venda_reserva WHERE venda=?",[v.id]);
 if(ok){
  if(produto)await stock(db,v,true);
  v.titulos=[];
  if(v.pago)await requireRegisteredBank(db,v.conta,v.dia);
  for(const {dados:line,caixa} of titles(v,doc.numero,sch)){
   if(caixa)await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('caixa_bancos',?,?)",[JSON.stringify(caixa),randomUUID()]);
   const ins=await db("INSERT INTO rp_erp_registro(modulo,dados,operacao) VALUES('contas_receber',?,?)",[JSON.stringify(line),randomUUID()]);
   await db("INSERT INTO rp_venda_titulo(titulo,venda) VALUES(?,?)",[ins.insertId,v.id]);
   v.titulos.push(ins.insertId);
  }
 }
 v.mensagem=[doc.codigo,doc.mensagem].filter(Boolean).join(" · ");
 v.protocolo=doc.protocolo||"";
 await db("UPDATE rp_venda_rapida SET estado=?,numero=?,dados=? WHERE id=?",[ok?"concluída":"rejeitada",doc.numero||null,JSON.stringify(v),v.id]);
 await auditar(req.usuario.id,ok?"venda_rapida_concluida":"venda_rapida_rejeitada",v.id,req.ip,db);
}
async function processSale(req){
 const b=req.body,id=b.id;
 check(uuid.test(id)&&b.confirmar===true,"Confirme a emissão em produção.");
 const conn=await pool.getConnection(),key="vr:"+id;
 try{
  const [[lock]]=await conn.execute("SELECT GET_LOCK(?,0) ok",[key]);
  check(lock.ok==1,"Venda em processamento. Consulte novamente.");
  const read=async()=> (await q("SELECT * FROM rp_venda_rapida WHERE id=?",[id]))[0];
  let row=await read();
  if(!row){
   check(!b.retomar,"Venda não encontrada.");
   await create(req,b,id,hash(JSON.stringify(b)));
   row=await read();
  }
  check(b.retomar||row.pedido===hash(JSON.stringify(b)),"Venda já salva com outros dados. Consulte o histórico.");
  if(row.estado==="pendente"){
   if(row.tipo==="produto"){
    const data=JSON.parse(row.dados);
    const [state]=await q("SELECT estado FROM rp_nfe_producao WHERE chave=? AND hash=?",[row.ref,data.hash]);
    check(state,"Documento fiscal alterado. Consulte Emissão de Notas.");
    const reply={status(n){this.code=n;return this},sendStatus(n){check(false,"Falha fiscal "+n)},json(x){check(!this.code,x.erro||"Falha de transmissão.")}};
    if(!["autorizada","cancelada","rejeitada"].includes(state.estado))await operarProducao({usuario:req.usuario,ip:req.ip,body:{chave:row.ref,hash:data.hash,confirmar:"1"}},reply,"autorizar",true);
   }else await municipal(row.ref,JSON.parse(row.dados).compatibilidade);
   const sch=await schema();
   await transaction(db=>concluir(db,row,sch,req));
   row=await read();
  }
  return summary(row);
 }finally{try{await conn.execute("SELECT RELEASE_LOCK(?)",[key]);conn.release()}catch{conn.destroy()}}
}
function summary(row){
 const {id,estado,numero,tipo,ref}=row,v=JSON.parse(row.dados);
 return {id,estado,numero,tipo,ref,cliente:v.cliente.nome,telefone:v.cliente.telefone,total:v.total,dia:v.dia,mensagem:v.mensagem,protocolo:v.protocolo,titulos:v.titulos};
}
export function montarVendaRapida(router,wrap){
 router.use(root,wrap(async(req,res,next)=>{
  if(!req.fiscalAccess?.administrar)return res.sendStatus(403);
  await (ready??=prepare().catch(e=>{ready=null;throw e}));next();
 }));
 router.get(root,wrap(async(req,res)=>{
  const t=String(req.query.q||"").trim().slice(0,80);
  switch(req.query.tipo){
   case "naturezas":return res.json(await options());
   case "cliente":return res.json((await listarClientes(q,{busca:t})).registros);
   case "produto":return res.json(await buscarMaterial(q,t));
   case "servico":return res.json(await q("SELECT m.id,m.nome FROM of_modelo m JOIN of_servico_config c ON c.modelo=m.id WHERE m.nome LIKE ? AND JSON_EXTRACT(c.dados,'$.ativo')<>false ORDER BY m.nome LIMIT 50",["%"+t+"%"]));
   case "item":return res.json(await (req.query.produto==="1"?product:service)(q,Number(req.query.id)));
   default:return res.json((await q("SELECT * FROM rp_venda_rapida ORDER BY criado DESC LIMIT 50")).map(summary));
  }
 }));
 router.get(root+"/:id/pdf",wrap(async(req,res)=>{
  const [row]=await q("SELECT * FROM rp_venda_rapida WHERE id=? AND tipo='servico' AND estado='concluída'",[req.params.id]);
  if(!row)return res.sendStatus(404);
  const v=JSON.parse(row.dados);
  const bytes=await pdfMunicipal({numero:String(row.numero),codigo:v.protocolo,cnpj:await emitenteProducao(),valor:v.total/100});
  res.set("Content-Disposition","inline").type("pdf").send(bytes);
 }));
 router.post(root,wrap(async(req,res)=>{
  try{res.json(await processSale(req))}
  catch(e){
   const saved=uuid.test(req.body?.id)&&(await q("SELECT id FROM rp_venda_rapida WHERE id=?",[req.body.id])).length>0;
   res.status(422).json({salva:saved,erro:e.sql||(!e.status&&!e.oficina&&!e.pendencias&&!e.codigo)?"Não foi possível concluir. Confira a configuração fiscal e consulte o histórico.":e.pendencias?.[0]?.mensagem||e.message});
  }
 }));
}
