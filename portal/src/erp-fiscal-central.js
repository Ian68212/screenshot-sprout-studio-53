import { q, transaction, auditar } from "./db.js";
import { prepararOficina } from "./oficina/base.js";
import { parseXml } from "./nfe-homologacao.js";
import { emitenteProducao } from "./emitente-producao.js";
import { randomUUID } from "node:crypto";
import { danfeConferencia, lerDanfe } from "./nfe-danfe.js";
import { referenciaFiscal, produtoFiscal, gerarVendaTeste } from "./nfe-venda-teste.js";
const ns="http://www.portalfiscal.inf.br/nfe";
const field=(node,tag)=>Array.from(node?.childNodes||[]).find(e=>e.localName===tag&&e.namespaceURI===ns);
const value=(node,tag)=>field(node,tag)?.textContent||"";
let ready;
const prepare=()=>ready??=q("CREATE TABLE IF NOT EXISTS rp_fiscal_preparacao (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, chave CHAR(36) UNIQUE, tipo VARCHAR(20) NOT NULL, ambiente VARCHAR(15) NOT NULL, dados MEDIUMTEXT NOT NULL, versao INT NOT NULL DEFAULT 1, autor BIGINT UNSIGNED NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;});
const types=new Set(["Venda","Remessa","Retorno","Devolução","Complementar","Serviço"]);
const envs=new Set(["homologacao","producao"]);
const fields=["natureza","serie","numero","emissao","saida","crt","finalidade","presenca","cliente","pessoa","documento","ie","cep","uf","municipio","bairro","endereco","numeroEndereco","complemento","fone","email","consumidorFinal","compraGov","itens","frete","seguro","desconto","outras","pagamento","vencimento","transportador","referencia","observacoes","os"];
function normalize(body){
 if(!body||!types.has(body.tipo)||!envs.has(body.ambiente)||!body.dados||typeof body.dados!=="object"||Array.isArray(body.dados))return null;
 const dados={};
 for(const [k,v] of Object.entries(body.dados)){
  if(!fields.includes(k)||typeof v!=="string"||v.length>(k==="itens"?16000:4000))return null;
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
 router.get(root+"/preparacoes",wrap(async(_req,res)=>{
  await prepare();const rows=await q("SELECT id,tipo,ambiente,dados,versao,criado_em FROM rp_fiscal_preparacao ORDER BY id DESC LIMIT 200");
  res.json(rows.map(r=>({...r,dados:JSON.parse(r.dados)})));
 }));
 router.post(root+"/preparacoes",wrap(async(req,res)=>{
  const data=normalize(req.body);if(!data)return res.status(422).json({erro:"Confira os campos obrigatórios e os limites do pré-cadastro."});
  await prepare();const id=req.body.id,versao=req.body.versao,chave=req.body.chave;
  if(id!=null&&(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(versao)))return res.sendStatus(400);
  if(id==null&&(typeof chave!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(chave)))return res.sendStatus(400);
  const saved=await transaction(async db=>{
   if(id!=null){const x=await db("UPDATE rp_fiscal_preparacao SET tipo=?,ambiente=?,dados=?,versao=versao+1 WHERE id=? AND versao=?",[data.tipo,data.ambiente,JSON.stringify(data.dados),id,versao]);if(!x.affectedRows)return null;await auditar(req.usuario.id,"fiscal_preparacao_editar",String(id),req.ip,db);return id;}
   const x=await db("INSERT INTO rp_fiscal_preparacao(chave,tipo,ambiente,dados,autor) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)",[chave,data.tipo,data.ambiente,JSON.stringify(data.dados),req.usuario.id]);await auditar(req.usuario.id,"fiscal_preparacao",String(x.insertId),req.ip,db);return x.insertId;
  });
  if(saved==null)return res.status(409).json({erro:"Pré-cadastro alterado. Atualize a lista."});res.json({id:saved});
 }));
 router.get(root+"/arquivo",wrap(async(req,res)=>{
  const cursor=Number(req.query.cursor||Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(cursor)||cursor<1)return res.sendStatus(400);
  const company=await emitenteProducao();
  const rows=await q("SELECT id,arquivo FROM rp_hist_documento WHERE modulo='nfe' AND LOWER(nome) LIKE '%.xml' AND id<? ORDER BY id DESC LIMIT 100",[cursor]);
  const map=new Map();
  for(const row of rows){const d=archiveSummary(row.arquivo.toString("utf8"),company);if(d&&!map.has(d.chave))map.set(d.chave,{...d,arquivo:row.id});}
  res.json({notas:[...map.values()],proximo:rows.length===100?Number(rows.at(-1).id):null});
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
  const origem=req.params.origem,id=req.params.id,company=await emitenteProducao();let xml,cancelada=false;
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
  try{const d=lerDanfe(xml,company),pdf=await danfeConferencia(xml,company,{cancelada});res.set("X-DANFE-Origem","modelo-conferencia");res.attachment("DANFE-conferencia-"+d.key+".pdf").type("application/pdf").send(pdf);}catch(e){res.status(422).json({erro:"Não foi possível gerar o modelo de DANFE a partir deste XML."});}
 }));
 router.get(root+"/oficina",wrap(async(_req,res)=>{
  await prepararOficina();
  const rows=await q("SELECT d.id,d.os,d.tipo,d.estado,d.dados,d.protocolo,d.chave_oficial,d.criado_em,o.fase FROM of_documento d JOIN of_os o ON o.id=d.os WHERE o.excluida_em IS NULL AND d.tipo IN ('NF-e','NFS-e','Remessa','Retorno') ORDER BY d.id DESC LIMIT 200");
  res.json(rows.map(r=>{const d=JSON.parse(r.dados);return {id:r.id,os:r.os,tipo:r.tipo,estado:r.estado,protocolo:r.protocolo,chave:r.chave_oficial,criado:r.criado_em,fase:r.fase,numero:d.numero||d.giss?.numero||"",pessoa:d.pessoa||"",data:d.data||"",valor:(d.total??d.valor)==null?null:Number(d.total??d.valor)/100};}));
 }));
}
