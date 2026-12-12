import { q } from "../db.js";
import { baseLocal } from "../erp-local.js";
import { natural, numero, decimal, texto, falhar } from "../oficina/base.js";
import { saldoMaterial, gravarSaldoMaterial, reservaMaterial } from "../oficina/materiais.js";
import { cadastrar } from "./base.js";
import { ok, nome, disponivel, validar, Q } from "./plano.js";

// The original product record is the master, shared by every deposit.
// Additional fields not present in the imported schema are stored by master id.
export const camposCadastro = {
  formato:["Formato"],tipo:["Tipo"],situacao:["Situação"],precoVenda:["Preço","Preço de venda"],condicao:["Condição"],
  marca:["Marca"],producao:["Produção"],validade:["Data de validade","Validade"],freteGratis:["Frete grátis","Frete Grátis"],
  pesoLiquido:["Peso líquido"],pesoBruto:["Peso bruto"],largura:["Largura"],altura:["Altura"],profundidade:["Profundidade"],
  volumes:["Volumes"],itensCaixa:["Itens por caixa","Itens p/ caixa"],unidadeMedida:["Unidade de medida"],gtin:["GTIN/EAN","GTIN","EAN"],gtinTrib:["GTIN/EAN tributário","GTIN tributário"],
  dun:[],listasPreco:[],descricaoCurta:["Descrição curta"],descricaoComplementar:["Descrição complementar"],link:["Link externo"],video:["Vídeo"],observacoes:["Observações"],tags:["Tags"],imagens:[],fornecedores:[],
  maximo:["Estoque máximo","Máximo"],crossdocking:["Crossdocking"],controleLote:["Controle de lote"],
  origem:["Origem"],ncm:["NCM"],cest:["CEST"],atividadeSimples:["Atividade do Simples Nacional"],tipoItem:["Tipo do item"],tributos:["% Tributos"],grupo:["Grupo de produtos"],
  icmsBase:["Valor base ICMS ST - retenção"],icmsRetencao:["Valor ICMS ST para retenção"],icmsProprio:["Valor ICMS próprio do substituto"],
  tipi:["Código exceção da TIPI"],pis:["Valor PIS fixo"],cofins:["Valor COFINS fixo"],infoFiscal:["Informações adicionais"]
};
const norm=x=>String(x).normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const index=(cols,aliases)=>cols.findIndex(c=>aliases.some(a=>norm(a)===norm(c)));
let ready;
export function prepararCadastroEstoque(){
 return ready??=(q("CREATE TABLE IF NOT EXISTS ind_produto_ficha (produto BIGINT UNSIGNED PRIMARY KEY, dados LONGTEXT NOT NULL, atualizado TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").catch(e=>{ready=null;throw e;}));
}
async function master(db,id,lock=false){
 const base=ok(await baseLocal(),"Base local indisponível."),pc=base.resumo.produtos.colunas,sc=base.resumo.saldos_estoque.colunas;
 const raw=await saldoMaterial(db,id,lock), ref=raw.linha[sc.indexOf("ID Produto")];
 ok(ref&&pc.includes("ID"),"Saldo sem cadastro mestre identificado.");
 const rows=await db("SELECT id,dados,versao FROM rp_erp_registro WHERE modulo='produtos' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? LIMIT 2"+(lock?" FOR UPDATE":""),["$["+pc.indexOf("ID")+"]",String(ref)]);
 ok(rows.length===1,"Cadastro mestre não identificado de forma única.");
 const p=rows[0],line=JSON.parse(p.dados);
 const [supp]=await db("SELECT dados FROM ind_produto_ficha WHERE produto=?"+(lock?" FOR UPDATE":""),[p.id]);
 const ficha=supp?JSON.parse(supp.dados):{};
 for(const [k,aliases] of Object.entries(camposCadastro)){const i=index(pc,aliases);if(i>=0&&line[i]!=null&&String(line[i]).trim()!=="")ficha[k]=String(line[i]);}
 return {raw,ref,pc,sc,p,line,ficha};
}
export async function detalheCadastro(db,s,id){
 const d=await master(db,id),m=s.itens[id];
 return {id:Number(id),produto:Number(d.p.id),versaoProduto:Number(d.p.versao),versao:Number(s.versao),codigo:d.raw.codigo,nome:d.raw.nome,unidade:d.raw.unidade,deposito:d.raw.deposito,fisico:d.raw.saldo,custo:d.raw.custo,material:m?{...m,livre:disponivel(s)[id].livre}:null,ficha:d.ficha,categorias:s.categorias};
}
const numericos=new Set(["precoVenda","pesoLiquido","pesoBruto","largura","altura","profundidade","volumes","itensCaixa","maximo","crossdocking","tributos","icmsBase","icmsRetencao","icmsProprio","pis","cofins"]);
const extensos=new Set(["descricaoCurta","descricaoComplementar","observacoes","infoFiscal","dun","listasPreco","fornecedores","imagens","tags"]);
export function validarFicha(f){
 ok(f&&typeof f==="object"&&!Array.isArray(f),"Ficha inválida.");
 const result={};
 for(const [k,v] of Object.entries(f)){
  ok(Object.hasOwn(camposCadastro,k)&&typeof v==="string","Campo inválido.");
  const limit=extensos.has(k)?6000:500;
  ok(v.length<=limit,"Campo acima do limite: "+k);
  const x=v.trim();
  if(x&&numericos.has(k))ok(/^\d{1,9}([.,]\d{1,4})?$/.test(x),"Valor inválido: "+k);
  if(x&&k==="ncm")ok(/^\d{8}$/.test(x.replace(/\./g,"")),"NCM deve conter oito dígitos.");
  if(x&&k==="cest")ok(/^\d{7}$/.test(x.replace(/\./g,"")),"CEST deve conter sete dígitos.");
  if(x&&k==="origem")ok(/^[0-8](?:\s*[-–].*)?$/.test(x),"Origem fiscal inválida.");
  if(x&&k==="validade")ok(/^\d{4}-\d{2}-\d{2}$/.test(x)&&new Date(x+"T12:00:00Z").toJSON()?.slice(0,10)===x,"Data de validade inválida.");
  result[k]=x;
 }
 return result;
}
export async function salvarCadastroEstoque(db,s,b,anexo){
 const ficha=validarFicha(b.ficha||{});
 let id=b.id==null?null:natural(b.id),m=id?s.itens[id]:null;
 if(!id){
  id=await cadastrar(db,s,{codigo:b.codigo,nome:b.nome,unidade:b.unidade,deposito:b.deposito,custo:b.custo||"0",embalagem:b.embalagem||b.unidade,fator:b.fator||"1",minimo:b.minimo||"0",alvo:b.alvo||"0",categoria:b.categoria||0,subcategoria:b.subcategoria||0,local:b.local||"",fabricar:!!b.fabricar,inteiro:!!b.fabricar,barra:false});
  m=s.itens[id];if(m.fabricar)m.classe=Number(b.categoria)===2?"Componente":"Produto acabado";
 }
 const d=await master(db,id,true);
 if(b.id!=null)ok(Number(d.p.versao)===b.versaoProduto,"Cadastro alterado por outro usuário. Reabra a ficha.");
 const desc=nome(b.nome,180), oldName=d.raw.nome;
 // Preserve identifiers and technical unit of any existing product. Rename all deposits atomically.
 if(desc!==oldName){
  try{const [epi]=await db("SELECT produto FROM sst_epi_estoque_vinculos WHERE estoque=?",[id]);ok(!epi,"Altere o nome do EPI no catálogo SST para manter a identificação compartilhada.");}catch(e){if(e.code!=="ER_NO_SUCH_TABLE")throw e;}
  const rows=await db("SELECT id,dados FROM rp_erp_registro WHERE modulo='saldos_estoque' AND JSON_UNQUOTE(JSON_EXTRACT(dados,?))=? FOR UPDATE",["$["+d.sc.indexOf("ID Produto")+"]",String(d.ref)]);
  const j=d.sc.indexOf("Nome do Produto");ok(j>=0,"Coluna de descrição ausente.");
  for(const row of rows){
   const line=JSON.parse(row.dados);line[j]=desc;
   await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(line),row.id]);
   const item=s.itens[row.id];if(item){item.nome=desc;item.raw.nome=desc;item.raw.linha[j]=desc;}
  }
 }
 const k=d.pc.indexOf("Descrição");ok(k>=0,"Coluna de descrição ausente.");d.line[k]=desc;
 for(const [key,val] of Object.entries(ficha)){
  const i=index(d.pc,camposCadastro[key]);if(i>=0)d.line[i]=val;
 }
 await db("UPDATE rp_erp_registro SET dados=?,versao=versao+1 WHERE id=?",[JSON.stringify(d.line),d.p.id]);
 const fotos=Array.isArray(d.ficha.fotos)?d.ficha.fotos:[];
 if(b.foto===true){const f=ok(await anexo("produto_imagem",d.p.id),"Imagem não recebida.");fotos.push(f);ok(fotos.length<=20,"Limite de 20 imagens por produto.");}
 await db("INSERT INTO ind_produto_ficha(produto,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[d.p.id,JSON.stringify({...d.ficha,...ficha,fotos})]);
 if(!m&&b.configurar===true&&d.raw.unidade){
  ok(d.raw.unidade,"Cadastro de origem sem unidade; confira antes de movimentar.");
  const args={item:id,embalagem:b.embalagem||d.raw.unidade,fator:b.fator||"1",minimo:b.minimo||"0",alvo:b.alvo||"0",local:b.local||"",categoria:b.categoria||0,subcategoria:b.subcategoria||0,fabricar:!!b.fabricar,inteiro:!!b.fabricar};
  await cadastrar(db,s,args);m=s.itens[id];if(m.fabricar)m.classe=Number(b.categoria)===2?"Componente":"Produto acabado";
 }
 if(m){
  const minimo=numero(b.minimo||"0",4),alvo=numero(b.alvo||"0",4);
  ok(!alvo||alvo>=minimo,"Saldo-alvo inferior ao mínimo.");validar(m,minimo);validar(m,alvo);
  m.minimo=minimo;m.alvo=alvo;m.local=texto(b.local,120);
  if(b.categoria!=null){const {classificarMaterial}=await import("./categorias.js");classificarMaterial(s,m,{categoria:b.categoria,subcategoria:b.subcategoria||0,estadoFisico:b.estadoFisico||m.estadoFisico||"",finalidade:b.finalidade||m.finalidade||""});}
 }
 b.id=id;return id;
}
export async function materialMovimento(db,s,id){
 let m=s.itens[id];
 if(!m){const raw=await saldoMaterial(db,id,true);ok(raw.unidade,"Cadastro de origem sem unidade; confira antes de movimentar.");await cadastrar(db,s,{item:id,embalagem:raw.unidade,fator:1});m=s.itens[id];}
 return m;
}
export async function registrarEpiMovimento(db,m,delta,u,ref){
 const [epi]=await db("SELECT produto FROM sst_epi_estoque_vinculos WHERE estoque=? FOR UPDATE",[m.id]);
 if(!epi)return;
 ok(delta%Q===0,"EPIs exigem quantidade inteira.");
 await db("INSERT INTO sst_epi_estoque_movimentos(produto,estoque,registro,tipo,quantidade,saldo_apos,autor,autor_nome,observacao) VALUES(?,?,NULL,?,?,?,?,?,?)",[epi.produto,m.id,delta>0?"Entrada":"Baixa de estoque",delta/Q,m.fisico/Q,u.id,u.nome,String(ref).slice(0,300)]);
}

export async function movimentoEpiDireto(db,s,b,u){
 const id=natural(b.id);
 const [epi]=await db("SELECT produto FROM sst_epi_estoque_vinculos WHERE estoque=?",[id]);
 if(!epi)return false;
 const raw=await saldoMaterial(db,id,true),m=s.itens[id],ref=nome(b.referencia,140);
 ok(raw.saldo!=null&&raw.unidade,"Confira a unidade e o saldo do EPI.");
 ok(!m?.barra&&!m?.fabricar&&!m?.fontes,"EPI com rastreabilidade industrial especial: utilize o processo de origem.");
 ok(["Entrada","Baixa","Ajuste"].includes(b.tipo),"Movimento inválido.");
 const n=numero(b.quantidade,4),delta=b.tipo==="Ajuste"?n-raw.saldo:b.tipo==="Entrada"?n:-n;
 ok(delta!==0&&delta%Q===0,"Informe quantidade inteira e diferente de zero.");
 const livre=m?disponivel(s)[id].livre:raw.saldo-await reservaMaterial(db,id);
 ok(delta>0||livre>=-delta,"Saldo livre insuficiente.");
 const novo=raw.saldo+delta;ok(Number.isSafeInteger(novo)&&novo>=0&&novo<1e13,"Saldo fora do limite.");
 if(m)m.fisico=novo;else await gravarSaldoMaterial(db,raw,novo);
 await registrarEpiMovimento(db,{id,fisico:novo},delta,u,ref);
 b.delta=delta;b.saldoApos=novo;b.referencia=ref;
 return true;
}
