import { montarNfseOficial } from "./oficina/nfse-oficial.js";
import { q, transaction, auditar } from "./db.js";
import { prepararOficina } from "./oficina/base.js";
import { parseXml } from "./nfe-homologacao.js";
import { emitenteProducao } from "./emitente-producao.js";
import { randomUUID } from "node:crypto";
import { historicoParaReserva, bloquearSequencia, proximoManual, prepararReservaManual } from "./erp-producao-routes.js";
import { ensurePedidosSchema } from "../migrations/20261201-central-pedidos.js";
import { lerDanfe } from "./nfe-danfe.js";
import { danfePadrao } from "./nfe-danfe-padrao.js";
import { montarInformacoesDanfe, lerInformacoesDanfe } from "./fiscal-danfe-empresa.js";
import { referenciaFiscal, produtoFiscal, gerarVendaTeste } from "./nfe-venda-teste.js";
import { catalogoFiscal } from "./fiscal-catalogo.js";
import { validarItensPreparacao } from "./fiscal-itens-validacao.js";
import { mountFiscalItemProdutos } from "./fiscal-item-produto.js";
import { mountConfiguracoesFiscais, lerConfiguracaoFiscal } from "./fiscal-configuracoes.js";
import {mountCertificadoDigital} from "./fiscal-certificado-vault.js";
import { mountConsultasFiscais } from "./fiscal-consultas.js";
import { mountNaturezasFiscais, prepararNaturezasFiscais, aplicarNaturezaNaFicha } from "./fiscal-naturezas.js";
import { contextoLoteNfse, emitirLoteNfseGiss, consultarLoteNfse, testarConfiguracaoLoteNfse, sugestoesConfiguracaoLoteNfse } from "./oficina/nfse-lote.js";
const ns="http://www.portalfiscal.inf.br/nfe";
// Marco operacional solicitado em 20/12/2026, 05:43 de São Paulo. Não altera a escrituração nem a numeração.
const corteOperacional="2026-12-20T08:43:00.000Z";
const field=(node,tag)=>Array.from(node?.childNodes||[]).find(e=>e.localName===tag&&e.namespaceURI===ns);
const value=(node,tag)=>field(node,tag)?.textContent||"";
let ready;
const prepare=()=>ready??=q("CREATE TABLE IF NOT EXISTS rp_fiscal_preparacao (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(36) UNIQUE, tipo VARCHAR(20) NOT NULL, ambiente VARCHAR(15) NOT NULL, dados MEDIUMTEXT NOT NULL, versao INT NOT NULL DEFAULT 1, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;});
const types=new Set(["Venda","Remessa","Retorno","Devolução","Complementar","Entrada","Serviço"]);
const envs=new Set(["homologacao","producao"]);
const fields=["natureza","serie","numero","emissao","saida","crt","finalidade","presenca","cliente","pessoa","documento","ie","cep","uf","municipio","bairro","endereco","numeroEndereco","complemento","fone","email","consumidorFinal","compraGov","itens","frete","seguro","desconto","outras","pagamento","vencimento","transportador","referencia","observacoes","os","tipoSaida","loja","unidadeNegocio","horaEmissao","horaSaida","vendedor","indicadorIE","im","codigoMunicipio","tipoReferencia","modalidadeFrete","nomeTransportadora","placa","ufVeiculo","rntc","documentoTransportadora","ieTransportadora","ufTransportadora","municipioTransportadora","enderecoTransportadora","volumeQuantidade","pesoBruto","pesoLiquido","volumeNumero","especie","marcaVolume","condicaoPagamento","categoriaFinanceira","parcelas","autorizadosXml","intermediador","cnpjIntermediador","idIntermediador","numeroLoja","origemLoja","origemCanal","obsNatureza","obsFisco","tributosInformados","retencoesInformadas","naturezaId","naturezaVersao","naturezaSnapshot","obsFiscoNatureza"];
function normalize(body){
 if(!body||!types.has(body.tipo)||!envs.has(body.ambiente)||!body.dados||typeof body.dados!=="object"||Array.isArray(body.dados))return null;
 const dados={};
 for(const [k,v] of Object.entries(body.dados)){
  if(!fields.includes(k)||typeof v!=="string"||(k==="itens"?!validarItensPreparacao(v):v.length>({naturezaSnapshot:120000,obsNatureza:5000,obsFisco:2000,obsFiscoNatureza:2000}[k]??(["parcelas","tributosInformados","retencoesInformadas"].includes(k)?16000:4000))))return null;
  dados[k]=v.trim();
 }
 if(!dados.natureza||!dados.cliente)return null;
 return {tipo:body.tipo,ambiente:body.ambiente,dados};
}
function archiveSummary(raw,company){
 try{
  const doc=parseXml(raw),root=doc.documentElement,inf=field(field(root,"NFe"),"infNFe"),ide=field(inf,"ide"),emit=field(inf,"emit"),dest=field(inf,"dest"),prot=field(field(root,"protNFe"),"infProt"),total=field(inf,"total");
  if(root.localName!=="nfeProc"||value(emit,"CNPJ")!==company||value(ide,"tpAmb")!=="1"||value(ide,"tpNF")!=="1"||value(ide,"mod")!=="55")return null;
  const chave=value(prot,"chNFe"),codigo=value(prot,"cStat");
  if(!/^\d{44}$/.test(chave)||inf.getAttribute("Id")!=="NFe"+chave||!["100","150"].includes(codigo))return null;
  return {chave,serie:Number(value(ide,"serie")),numero:Number(value(ide,"nNF")),data:value(ide,"dhEmi").slice(0,10),natureza:value(ide,"natOp"),destinatario:value(dest,"xNome"),documento:value(dest,"CNPJ")||value(dest,"CPF"),valor:value(total,"vNFTot")||value(field(total,"ICMSTot"),"vNF"),protocolo:value(prot,"nProt"),estado:"autorizada no XML importado",codigo};
 }catch{return null;}
}
export function mountFiscalCentral(router,wrap){
 const root="/fiscal/central";
 montarNfseOficial(router,wrap,root);
 mountFiscalItemProdutos(router,wrap);
 mountConfiguracoesFiscais(router,wrap);
 montarInformacoesDanfe(router,wrap);
 router.get(root+"/cep-ibge",wrap(async(req,res)=>{
  const cep=String(req.query.cep||"");
  res.set("Cache-Control","private, no-store");
  if(!/^\d{8}$/.test(cep))return res.status(422).json({erro:"Informe um CEP válido de 8 dígitos."});
  try{
   const response=await fetch("https://viacep.com.br/ws/"+cep+"/json/",{method:"GET",redirect:"error",signal:AbortSignal.timeout(6500),headers:{Accept:"application/json"}});
   if(!response.ok)return res.status(503).json({erro:"Consulta de CEP indisponível. Informe o código IBGE manualmente."});
   const body=await response.text();
   if(body.length>12000)throw Error("Resposta inesperada");
   const parsed=JSON.parse(body);
   if(parsed.erro)return res.status(404).json({erro:"CEP não encontrado. Confira o endereço do destinatário."});
   if(!/^\d{7}$/.test(String(parsed.ibge||""))||!/^\d{8}$/.test(cep)||!/^\w{2}$/.test(String(parsed.uf||""))||typeof parsed.localidade!=="string"||!parsed.localidade.trim()||parsed.localidade.length>100)
    return res.status(422).json({erro:"O CEP consultado não retornou dados IBGE válidos. Confira o município."});
   return res.json({cep,ibge:String(parsed.ibge),uf:parsed.uf,localidade:parsed.localidade});
  }catch{
   return res.status(503).json({erro:"Não foi possível consultar o CEP agora. Informe o código IBGE manualmente."});
  }
 }));

 mountCertificadoDigital(router,wrap);
 mountConsultasFiscais(router,wrap);
 mountNaturezasFiscais(router,wrap);
 router.post(root+"/nfse-lote/sugestoes",wrap(async(_req,res)=>{
  res.json(await sugestoesConfiguracaoLoteNfse());
 }));
 router.post(root+"/nfse-lote/contexto",wrap(async(req,res)=>{
  const ids=Array.isArray(req.body?.documentos)?req.body.documentos.map(Number).filter(Number.isSafeInteger):[];
  if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)return res.status(422).json({erro:"Selecione de 1 a 100 documentos NFS-e."});
  res.json(await contextoLoteNfse(ids));
 }));
 router.post(root+"/nfse-lote/testar",wrap(async(req,res)=>{
  if(!req.fiscalAccess?.emitir)return res.status(403).json({erro:"Teste fiscal não autorizado."});
  res.json(await testarConfiguracaoLoteNfse());
 }));
 router.post(root+"/nfse-lote/consultar",wrap(async(req,res)=>{
  if(!req.fiscalAccess?.emitir)return res.status(403).json({erro:"Consulta fiscal não autorizada."});
  const ids=Array.isArray(req.body?.documentos)?req.body.documentos.map(Number).filter(Number.isSafeInteger):[];
  if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)return res.status(422).json({erro:"Selecione de 1 a 100 documentos NFS-e."});
  res.json(await consultarLoteNfse(req,ids));
 }));
 router.post(root+"/nfse-lote/emitir",wrap(async(req,res)=>{
  if(!req.fiscalAccess?.emitir)return res.status(403).json({erro:"Emissão fiscal não autorizada."});
  if(req.body?.confirmar!==true)return res.status(422).json({erro:"Confirme a emissão real do lote."});
  const ids=Array.isArray(req.body?.documentos)?req.body.documentos.map(Number).filter(Number.isSafeInteger):[];
  if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)return res.status(422).json({erro:"Selecione de 1 a 100 documentos NFS-e."});
  res.json(await emitirLoteNfseGiss(req,ids));
 }));
 router.get(root+"/preparacoes",wrap(async(_req,res)=>{
  await prepare();await prepararReservaManual();const rows=await q("SELECT p.id,p.tipo,p.ambiente,p.dados,p.versao,p.criado_em,r.numero reservado FROM rp_fiscal_preparacao p LEFT JOIN rp_nfe_reserva_manual r ON r.preparacao=p.id WHERE r.chave_fiscal IS NULL ORDER BY p.id DESC LIMIT 200");
  res.json(rows.map(r=>({...r,dados:JSON.parse(r.dados)})));
 }));
 router.post(root+"/preparacoes",wrap(async(req,res)=>{
  const data=normalize(req.body);if(!data)return res.status(422).json({erro:"Confira os campos obrigatórios e os limites do pré-cadastro."});
  await prepare();const id=req.body.id,versao=req.body.versao,chave=req.body.chave;
  if(id!=null&&(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(versao)))return res.sendStatus(400);
  if(id==null&&(typeof chave!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(chave)))return res.sendStatus(400);
  const reserve=req.body.reservarNumero===true;
  const eligible=data.ambiente==="producao"&&data.tipo!=="Serviço"&&data.tipo!=="Entrada"&&["","Emissão própria","NF-e","Exportação"].includes(data.dados.tipoSaida||"")&&String(data.dados.serie)==="1";
  if(reserve&&!data.dados.itens)return res.status(422).json({erro:"Inclua ao menos um item antes de reservar o número."});
  if(reserve&&!eligible)return res.status(422).json({erro:"A reserva automática é exclusiva de NF-e de produção, série 1. Outros documentos precisam de revisão."});
  if(reserve&&!/^\d{11}$|^\d{14}$/.test(String(data.dados.documento||"").replace(/\D/g,"")))return res.status(422).json({erro:"Informe CPF ou CNPJ do destinatário antes de reservar a numeração."});
  await prepararReservaManual();
  const hasNature=!!(data.dados.naturezaId||data.dados.naturezaVersao||data.dados.naturezaSnapshot);
  if(hasNature)await prepararNaturezasFiscais();
  const cnpj=reserve||hasNature?await emitenteProducao():null,hist=reserve?await historicoParaReserva(cnpj):null;
  try{
   const saved=await transaction(async db=>{
    if(reserve)await bloquearSequencia(db,cnpj);
    let target=id,oldNature=null;
    if(id!=null){
     const [old]=await db("SELECT id,versao,ambiente,tipo,dados FROM rp_fiscal_preparacao WHERE id=? FOR UPDATE",[id]);
     if(!old||Number(old.versao)!==versao)return null;
     if(hasNature){try{oldNature=JSON.parse(old.dados);}catch{throw Object.assign(Error("A ficha anterior precisa ser revisada."),{status:409});}}
    }else{
     const [old]=await db("SELECT id FROM rp_fiscal_preparacao WHERE chave=?",[chave]);
     if(old){const [r]=await db("SELECT numero FROM rp_nfe_reserva_manual WHERE preparacao=?",[old.id]);return {id:old.id,numero:r?.numero??null};}
     const x=await db("INSERT INTO rp_fiscal_preparacao(chave,tipo,ambiente,dados,autor) VALUES(?,?,?,?,?)",[chave,data.tipo,data.ambiente,JSON.stringify(data.dados),req.usuario.id]);target=x.insertId;
    }
    if(hasNature){
     const sameVersion=oldNature&&String(oldNature.naturezaId||"")===String(data.dados.naturezaId||"")&&String(oldNature.naturezaVersao||"")===String(data.dados.naturezaVersao||"");
     data.dados=await aplicarNaturezaNaFicha(db,data.tipo,data.dados,{cnpj,exigirAtual:!sameVersion});
     if(reserve&&String(data.dados.serie)!=="1")throw Object.assign(Error("A natureza selecionada utiliza outra série. Este fluxo de reserva atende a série 1."),{status:422});
    }
    const [existing]=await db("SELECT cnpj,numero,chave_fiscal FROM rp_nfe_reserva_manual WHERE preparacao=? FOR UPDATE",[target]);
    if(existing){
     if(existing.chave_fiscal||!eligible||data.dados.serie!=="1"||String(existing.numero)!==String(Number(data.dados.numero)))throw Object.assign(Error("Não é permitido alterar a série, número ou ambiente reservado."),{status:409});
     data.dados.numero=String(existing.numero);
    }else if(reserve){
     const next=await proximoManual(db,cnpj,hist);
     if(Number(data.dados.numero)!==next)throw Object.assign(Error("A numeração mudou. Próximo número disponível: "+next+". Reabra o formulário."),{status:409});
     data.dados.numero=String(next);
     await db("INSERT INTO rp_nfe_reserva_manual(cnpj,numero,preparacao) VALUES(?,?,?)",[cnpj,next,target]);
    }
    await db("UPDATE rp_fiscal_preparacao SET tipo=?,ambiente=?,dados=?,versao=versao+1 WHERE id=?",[data.tipo,data.ambiente,JSON.stringify(data.dados),target]);
    await auditar(req.usuario.id,reserve?"fiscal_numero_reservado":"fiscal_preparacao",String(target),req.ip,db);
    return {id:target,numero:existing?.numero??(reserve?Number(data.dados.numero):null)};
   });
   if(saved==null)return res.status(409).json({erro:"Pré-cadastro alterado. Atualize a lista."});res.json(saved);
  }catch(e){if(e.status>=400&&e.status<500)return res.status(e.status).json({erro:e.message,codigo:e.codigo,pendencias:e.pendencias});if(e.code==="ER_DUP_ENTRY")return res.status(409).json({erro:"Numeração em uso. Atualize a lista."});throw e;}
 }));
 router.get(root+"/catalogo-produtos",wrap(async(req,res)=>{
  const pagina=Number(req.query.pagina||1),limite=Number(req.query.limite||25);if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000||!Number.isInteger(limite)||limite<1||limite>50)return res.sendStatus(400);
  try{res.json(await catalogoFiscal(q,{busca:String(req.query.busca||""),pagina,limite}));}catch(e){console.warn("[catalogo-fiscal]",e.code||e.name);res.status(422).json({erro:"Catálogo oficial indisponível. Confira a base do estoque."});}
 }));
 router.get(root+"/produto-fiscal",wrap(async(req,res)=>{
  const sku=String(req.query.sku||"").trim();if(!sku||sku.length>100)return res.sendStatus(400);
  try{const p=await produtoFiscal(q,sku);res.json({sku:p.sku,nome:p.nome,unidade:p.unidade,preco:p.ficha.precoVenda??"",ncm:p.ficha.ncm??"",cest:p.ficha.cest??"",origem:p.ficha.origem??""});}catch(e){res.status(422).json({erro:e.message||"Produto fiscal indisponível."});}
 }));
 router.get(root+"/arquivo",wrap(async(req,res)=>{
  const cursor=Number(req.query.cursor||Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(cursor)||cursor<1)return res.sendStatus(400);
  const company=await emitenteProducao();
  const rows=await q("SELECT d.id,d.arquivo,l.criado_em FROM rp_hist_documento d JOIN rp_hist_lote l ON l.hash=d.lote WHERE d.modulo='nfe' AND LOWER(d.nome) LIKE '%.xml' AND d.id<? ORDER BY d.id DESC LIMIT 100",[cursor]);
  const map=new Map();
  for(const row of rows){const d=archiveSummary(row.arquivo.toString("utf8"),company);if(d&&!map.has(d.chave))map.set(d.chave,{...d,arquivo:row.id,criado_em:row.criado_em});}
  res.json({notas:[...map.values()],proximo:rows.length===100?Number(rows.at(-1).id):null});
 }));
 router.get(root+"/arquivo/:id/xml",wrap(async(req,res)=>{
  if(!/^[1-9]\d{0,15}$/.test(req.params.id))return res.sendStatus(400);
  const [row]=await q("SELECT arquivo FROM rp_hist_documento WHERE id=? AND modulo='nfe' AND LOWER(nome) LIKE '%.xml'",[req.params.id]);
  const doc=row?.arquivo && archiveSummary(row.arquivo.toString("utf8"),await emitenteProducao());
  if(!doc)return res.sendStatus(404);
  res.set({"X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"});
  res.attachment(doc.chave+".xml").type("application/octet-stream").send(row.arquivo);
 }));
 const sourceFor=async b=>{
  if(typeof b.xml==="string"&&b.xml.length>0&&Buffer.byteLength(b.xml)<=75000)return b.xml;
  if(!/^\d{44}$/.test(b.chave||""))throw Error("Informe a chave da nota histórica ou carregue o XML original.");
  const rows=await q("SELECT arquivo FROM rp_hist_documento WHERE modulo='nfe' AND LOWER(nome) LIKE '%.xml' AND LOCATE(?,nome)>0 ORDER BY id DESC LIMIT 10",[b.chave]);
  const company=await emitenteProducao();
  const x=rows.find(x=>archiveSummary(x.arquivo.toString("utf8"),company)?.chave===b.chave);
  if(!x)throw Error("Nota original não localizada. Carregue o XML autorizado.");
  return x.arquivo.toString("utf8");
 };
 router.post(root+"/venda-teste/modelo",wrap(async(req,res)=>{
  try{const b=req.body||{},source=await sourceFor(b),company=await emitenteProducao(),ref=referenciaFiscal(source,company),produto=await produtoFiscal(q,ref.sku);res.json({ref,produto:{sku:produto.sku,nome:produto.nome,unidade:produto.unidade,ncm:produto.ficha.ncm||null,cest:produto.ficha.cest||null,preco:produto.ficha.precoVenda||null}});}
  catch(e){res.status(422).json({erro:e.message||"Modelo fiscal indisponível."});}
 }));
 router.post(root+"/venda-teste/gerar",wrap(async(req,res)=>{
  try{
   const b=req.body||{},source=await sourceFor(b),company=await emitenteProducao(),ref=referenciaFiscal(source,company);
   const produto=await produtoFiscal(q,ref.sku);
   await q("CREATE TABLE IF NOT EXISTS rp_nfe_teste_rascunho (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, xml MEDIUMTEXT NULL, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
   const result=await transaction(async db=>{
    const row=await db("INSERT INTO rp_nfe_teste_rascunho (autor) VALUES (?)",[req.usuario.id]);
    const d=gerarVendaTeste(source,company,produto,b,Number(row.insertId));
    await db("UPDATE rp_nfe_teste_rascunho SET xml=? WHERE id=?",[d.xml,row.insertId]);
    await auditar(req.usuario.id,"fiscal_venda_teste",d.key,req.ip,db);
    return {id:row.insertId,chave:d.key,valor:d.valor,tributos:d.tributos,sku:d.sku};
   });res.json(result);
  }catch(e){res.status(422).json({erro:e.message||"Não foi possível gerar a venda de teste."});}
 }));
 router.get(root+"/danfe/:origem/:id",wrap(async(req,res)=>{
  // Aceita o identificador legado archive apenas como alias seguro de arquivo.
  const origem=req.params.origem==="archive"?"arquivo":req.params.origem,id=req.params.id,company=await emitenteProducao();let xml,cancelada=false;
  if(origem==="arquivo"){
   if(!/^[1-9]\d{0,15}$/.test(id))return res.sendStatus(400);
   const [row]=await q("SELECT arquivo FROM rp_hist_documento WHERE id=? AND modulo='nfe' AND LOWER(nome) LIKE '%.xml'",[id]);
   xml=row?.arquivo?.toString("utf8");
   if(xml){try{const d=lerDanfe(xml,company);
    const pdfs=await q("SELECT arquivo FROM rp_hist_documento WHERE modulo='nfe' AND LOWER(nome) LIKE '%.pdf' AND LOCATE(?,nome)>0 ORDER BY id DESC LIMIT 2",[d.key]);
    if(pdfs.length===1&&pdfs[0].arquivo.subarray(0,5).toString()==="%PDF-"){res.set("X-DANFE-Origem","arquivo-original");return res.attachment("DANFE-"+d.key+".pdf").type("application/pdf").send(pdfs[0].arquivo);}
   }catch{return res.status(422).json({erro:"XML autorizado incompatível."});}}
  }else if(origem==="prod"||origem==="test"){
   if(!/^\d{44}$/.test(id)||id.slice(6,20)!==company)return res.sendStatus(400);
   const sql=origem==="prod"?"SELECT autorizada,estado FROM rp_nfe_producao WHERE chave=? AND cnpj=? AND protocolo IS NOT NULL":"SELECT autorizada FROM rp_nfe_teste WHERE chave=? AND protocolo IS NOT NULL";
   const [row]=await q(sql,origem==="prod"?[id,company]:[id]);xml=row?.autorizada?.toString("utf8");cancelada=row?.estado==="cancelada";
  }else return res.sendStatus(400);
  if(!xml)return res.status(404).json({erro:"XML autorizado não disponível. Nenhum DANFE foi criado."});
  try{const d=lerDanfe(xml,company),pdf=await danfePadrao(xml,company,{cancelada,informacoes:await lerInformacoesDanfe(true),...(await lerConfiguracaoFiscal()).dados.nfe.impressao});res.set("X-DANFE-Origem","padrao-empresa");res.set("Content-Disposition",(req.query.abrir==="1"?"inline":"attachment")+'; filename="DANFE-'+d.key+'.pdf"').type("application/pdf").send(pdf);}catch(e){res.status(422).json({erro:"Não foi possível gerar o modelo de DANFE a partir deste XML."});}
 }));
 async function filaReady(){await prepare();await ensurePedidosSchema();await prepararOficina();await q("CREATE TABLE IF NOT EXISTS rp_fiscal_pedido (pedido BIGINT UNSIGNED PRIMARY KEY, versao_pedido BIGINT UNSIGNED NOT NULL, preparacao BIGINT UNSIGNED NOT NULL UNIQUE, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB");}
 router.get(root+"/vendas",wrap(async(_req,res)=>{
  await filaReady();
  const rows=await q("SELECT p.id,p.numero,p.cnpj,p.versao_id,v.restaurante,DATE_FORMAT(v.emissao,'%Y-%m-%d') emissao,f.preparacao FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id LEFT JOIN rp_fiscal_pedido f ON f.pedido=p.id WHERE p.status='concluido' AND p.tipo='fabricacao' AND p.arquivado=0 AND NOT EXISTS(SELECT 1 FROM of_os o WHERE o.pedido=p.id AND o.excluida_em IS NULL) AND NOT EXISTS(SELECT 1 FROM cp_ordens_servico os WHERE os.pedido_id=p.id) ORDER BY p.id DESC LIMIT 200");
  res.json(rows);
 }));
 router.post(root+"/vendas/:id/preparar",wrap(async(req,res)=>{
  if(!/^[1-9]\d{0,15}$/.test(req.params.id)||req.body?.confirmar!==true)return res.status(422).json({erro:"Confirme que verificou o faturamento anterior deste pedido."});
  await filaReady();
  const result=await transaction(async db=>{
   const [p]=await db("SELECT p.id,p.numero,p.cnpj,p.versao_id,v.restaurante FROM cp_pedidos p JOIN cp_versoes v ON v.id=p.versao_id WHERE p.id=? AND p.status='concluido' AND p.tipo='fabricacao' AND p.arquivado=0 FOR UPDATE",[req.params.id]);
   if(!p)return null;
   const [of]=await db("SELECT id FROM of_os WHERE pedido=? AND excluida_em IS NULL",[p.id]);
   const [os]=await db("SELECT pedido_id FROM cp_ordens_servico WHERE pedido_id=?",[p.id]);if(of||os)return null;
   const [old]=await db("SELECT preparacao,versao_pedido FROM rp_fiscal_pedido WHERE pedido=?",[p.id]);
   if(old)return {id:old.preparacao,existente:true,versaoDivergente:String(old.versao_pedido)!==String(p.versao_id)};
   const itens=await db("SELECT codigo,quantidade,descricao,reais FROM cp_itens WHERE versao_id=? ORDER BY ordem",[p.versao_id]);
   if(!itens.length||itens.length>100)return null;
   const lines=itens.map(i=>[i.codigo,i.descricao||"",i.quantidade??"",i.reais==null?"":"Valor informado no pedido: "+i.reais].join("; ")).join("\n");
   if(lines.length>16000)return null;
   const dados={natureza:"Venda de mercadoria",cliente:p.restaurante,documento:p.cnpj,itens:lines,os:"Pedido "+p.numero,observacoes:"Origem: pedido concluído #"+p.id+". Conferir faturamento anterior, preços unitários, endereço fiscal e tributação antes de emitir."};
   const row=await db("INSERT INTO rp_fiscal_preparacao(chave,tipo,ambiente,dados,autor) VALUES(?,'Venda','producao',?,?)",[randomUUID(),JSON.stringify(dados),req.usuario.id]);
   await db("INSERT INTO rp_fiscal_pedido(pedido,versao_pedido,preparacao) VALUES(?,?,?)",[p.id,p.versao_id,row.insertId]);
   await auditar(req.usuario.id,"fiscal_pedido_preparado",String(p.id),req.ip,db);return {id:row.insertId};
  });
  if(!result)return res.status(409).json({erro:"Pedido não elegível para preparação de venda; confira a origem."});res.json(result);
 }));
 router.get(root+"/oficina",wrap(async(req,res)=>{
  await prepararOficina();
  const operacional=req.query.base==="arcos";
  // Os critérios reproduzem a projeção fiscal da Gestão Arcos Dourados.
  const arcos=" AND JSON_UNQUOTE(JSON_EXTRACT(o.dados,'$.canal'))='rede' AND ((d.tipo IN ('NF-e','NFS-e') AND d.estado='Autorizado' AND COALESCE(d.protocolo,'')<>'') OR (d.tipo='Remessa' AND d.estado='Registrado') OR (d.tipo='Retorno' AND (d.estado='Registrado' OR (d.estado='Autorizado' AND COALESCE(d.protocolo,'')<>''))))";
  const rows=await q("SELECT d.id,d.os,d.tipo,d.estado,d.dados,d.protocolo,d.chave_oficial,d.criado_em,o.fase FROM of_documento d JOIN of_os o ON o.id=d.os WHERE o.excluida_em IS NULL AND d.tipo IN ('NF-e','NFS-e','Remessa','Retorno')"+(operacional?arcos:"")+" ORDER BY d.id DESC LIMIT "+(operacional?"10001":"200"));
  if(operacional&&rows.length>10000)return res.status(422).json({erro:"Base Arcos acima do limite. Revise a paginação antes de consolidar."});
  const docs=rows.map(r=>{const d=JSON.parse(r.dados);return {id:r.id,os:r.os,tipo:r.tipo,estado:r.estado,protocolo:r.protocolo,chave:r.chave_oficial,criado:r.criado_em,fase:r.fase,numero:d.numero||d.giss?.numero||"",pessoa:d.pessoa||"",data:d.data||"",solicitacao:d.solicitacao||null,externa:d.externa===1,temGiss:Boolean(d.giss),giss:d.giss?{cancelamento:d.giss.cancelamento?{estado:d.giss.cancelamento.estado,mensagem:d.giss.cancelamento.mensagem||"",hora:d.giss.cancelamento.hora||""}:null,numero:d.giss.numero||"",serie:d.giss.serie||"",protocolo:d.giss.protocolo||"",mensagem:d.giss.mensagem||""}:null,rps:d.giss?.numero||"",serieRps:d.giss?.serie||"",numeroNfse:d.numero||"",destinatario:d.destinatario||"",forma:d.forma||"",parcelas:(d.parcelas||[]).map(p=>({data:p.data,valor:p.valor})),valor:(d.total??d.valor)==null?null:Number(d.total??d.valor)/100};});
  res.json(operacional?{rows:docs,corte:corteOperacional}:docs);
 }));
 router.post(root+"/oficina/:os/:doc/excluir",wrap(async(req,res)=>{
  if(req.usuario?.perfil!=="admin")return res.status(403).json({erro:"Somente administradores podem excluir rascunhos fiscais."});
  if(req.body?.confirmar!==true)return res.status(422).json({erro:"Confirme a exclusão do rascunho fiscal."});
  if(!/^[1-9]\d{0,15}$/.test(req.params.os)||!/^[1-9]\d{0,15}$/.test(req.params.doc))return res.sendStatus(400);
  await prepararOficina();
  const result=await transaction(async db=>{
   const [d]=await db("SELECT id,os,tipo,estado,protocolo,chave_oficial,dados FROM of_documento WHERE id=? AND os=? FOR UPDATE",[req.params.doc,req.params.os]);
   if(!d)return null;
   if(String(d.estado||"").toLowerCase()!=="rascunho"||d.protocolo||d.chave_oficial)
    throw Object.assign(Error("Este registro já iniciou um processo fiscal e não pode ser excluído como rascunho."),{status:409});
   const [vinculos]=await db(
    "SELECT "+
    "(SELECT COUNT(*) FROM of_documento_arquivo a WHERE a.doc=d.id) arquivos,"+
    "(SELECT COUNT(*) FROM of_nota_externa n WHERE n.doc=d.id) externa,"+
    "(SELECT COUNT(*) FROM of_titulo t WHERE t.doc=d.id) titulos "+
    "FROM of_documento d WHERE d.id=? AND d.os=?",
    [d.id,d.os]
   );
   if(Number(vinculos?.arquivos)||Number(vinculos?.externa)||Number(vinculos?.titulos))
    throw Object.assign(Error("Este rascunho possui arquivos ou lançamentos vinculados. Remova os vínculos antes de excluir."),{status:409});
   await db("DELETE FROM of_documento WHERE id=? AND os=?",[d.id,d.os]);
   await auditar(req.usuario.id,"fiscal_rascunho_os_excluido",JSON.stringify({documento:d.id,os:d.os,tipo:d.tipo}),req.ip,db);
   return {id:d.id,os:d.os};
  });
  if(!result)return res.status(404).json({erro:"Rascunho fiscal não encontrado."});
  res.json({ok:true,...result});
 }));

}

