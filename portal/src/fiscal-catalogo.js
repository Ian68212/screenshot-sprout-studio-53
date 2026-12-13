import { baseLocal } from "./erp-local.js";
import { prepararCadastroEstoque, camposCadastro } from "./industrial/estoque-cadastro.js";
const norm=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();
const locate=(cols,names)=>cols.findIndex(c=>names.some(n=>norm(c)===norm(n)));
const stringAt=(line,index)=>index<0?"":String(line[index]??"").trim();
const extract=(alias,index)=>index<0?"''":"COALESCE(JSON_UNQUOTE(JSON_EXTRACT("+alias+".dados,'$["+index+"]')),'')";
const parse=x=>typeof x==="string"?JSON.parse(x):x;
export function projectProduct(row,cols,balances=[]){
 const line=parse(row.dados),extra=parse(row.ficha||"{}")||{};
 const value=(k)=>{const val=stringAt(line,locate(cols,camposCadastro[k]||[]));return val||String(extra[k]??"");};
 return {id:String(row.id),codigo:stringAt(line,locate(cols,["Código"])),nome:stringAt(line,locate(cols,["Descrição"])),unidade:stringAt(line,locate(cols,["Unidade"])),preco:value("precoVenda"),ncm:value("ncm"),cest:value("cest"),origem:value("origem"),situacao:value("situacao"),depositos:balances};
}
export async function catalogoFiscal(db,{busca="",pagina=1,limite=25}={}){
 const base=await baseLocal(),pc=base?.resumo?.produtos?.colunas,sc=base?.resumo?.saldos_estoque?.colunas;
 if(!Array.isArray(pc)||!Array.isArray(sc))throw Error("Cadastro oficial de produtos ou estoque indisponível.");
 const i=locate(pc,["ID"]),code=locate(pc,["Código"]),name=locate(pc,["Descrição"]),si=locate(sc,["ID Produto"]);
 if([i,code,name,si].some(x=>x<0))throw Error("Estrutura do cadastro oficial indisponível.");
 await prepararCadastroEstoque();
 const term=String(busca).trim().slice(0,160),size=Math.min(50,Math.max(1,Number(limite)||25)),page=Number(pagina);
 if(!Number.isSafeInteger(page)||page<1||page>100000||!Number.isInteger(size))throw Error("Paginação inválida.");
 const codeSql=extract("p",code),nameSql=extract("p",name),refSql=extract("p",i);
 const conditions="p.modulo='produtos'"+(term?" AND (LOCATE(? COLLATE utf8mb4_unicode_ci,CONVERT("+codeSql+" USING utf8mb4) COLLATE utf8mb4_unicode_ci)>0 OR LOCATE(? COLLATE utf8mb4_unicode_ci,CONVERT("+nameSql+" USING utf8mb4) COLLATE utf8mb4_unicode_ci)>0)":"");
 // Parameters are converted explicitly for compatibility with connection collations.
 const where=conditions.replaceAll("? COLLATE utf8mb4_unicode_ci","CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci");
 const args=term?[term,term]:[];
 const [count]=await db("SELECT COUNT(*) total FROM rp_erp_registro p WHERE "+where,args);
 const rows=await db("SELECT p.id,p.dados,f.dados ficha,"+refSql+" origem FROM rp_erp_registro p LEFT JOIN ind_produto_ficha f ON f.produto=p.id WHERE "+where+" ORDER BY CONVERT("+nameSql+" USING utf8mb4) COLLATE utf8mb4_unicode_ci,p.id LIMIT "+size+" OFFSET "+((page-1)*size),args);
 const refs=[...new Set(rows.map(x=>String(x.origem||"")).filter(Boolean))],map=new Map();
 if(refs.length){
  const dep=locate(sc,["Depósito*"]),saldo=locate(sc,["Movimentação de Estoque*"]),sku=locate(sc,["Código SKU*"]);
  const results=await db("SELECT "+extract("s",si)+" origem,"+extract("s",dep)+" deposito,"+extract("s",saldo)+" saldo,"+extract("s",sku)+" codigo FROM rp_erp_registro s WHERE s.modulo='saldos_estoque' AND "+extract("s",si)+" IN ("+refs.map(()=>"?").join(",")+") ORDER BY s.id",refs);
  for(const x of results){const k=String(x.origem);if(!map.has(k))map.set(k,[]);map.get(k).push({deposito:String(x.deposito||""),saldo:String(x.saldo??""),codigo:String(x.codigo||"")});}
 }
 return {pagina:page,limite:size,total:Number(count?.total||0),registros:rows.map(r=>{
  const product=projectProduct(r,pc),all=map.get(String(r.origem))||[];
  // Stock is not summed across deposits. Reject inconsistent SKU links.
  product.depositos=all.filter(x=>!x.codigo||x.codigo===product.codigo).map(({deposito,saldo})=>({deposito,saldo}));
  return product;
 })};
}
