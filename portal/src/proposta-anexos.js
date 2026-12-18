import { randomBytes } from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import { fileTypeFromBuffer } from "file-type";
import { PDFDocument } from "pdf-lib";
import { falha,idValido } from "./proposta-regras.js";

export const MAX_ANEXOS=8,MAX_ARQUIVO=6*1024*1024,MAX_TOTAL=20*1024*1024,MAX_PAGINAS=30;
export const convite=token=>"/colaborador/api/public/proposta-comercial/"+token+"/proposta.pdf";
export const tokenValido=token=>typeof token==="string"&&/^[a-f0-9]{64}$/.test(token);
export async function ensureAnexos(q){
 await q(`CREATE TABLE IF NOT EXISTS rp_proposta_visualizacao (
 proposta_id BIGINT UNSIGNED PRIMARY KEY,
 token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_proposta_anexo (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 proposta_id BIGINT UNSIGNED NOT NULL, nome VARCHAR(180) NOT NULL,
 mime VARCHAR(40) NOT NULL, tamanho INT UNSIGNED NOT NULL, paginas SMALLINT UNSIGNED NOT NULL,
 conteudo MEDIUMBLOB NOT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_proposta_anexo(proposta_id,id)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export async function obterToken(run,id,{rotacionar=false}={}){
 const token=randomBytes(32).toString("hex");
 if(rotacionar)await run("INSERT INTO rp_proposta_visualizacao(proposta_id,token) VALUES(?,?) ON DUPLICATE KEY UPDATE token=VALUES(token)",[id,token]);
 else await run("INSERT IGNORE INTO rp_proposta_visualizacao(proposta_id,token) VALUES(?,?)",[id,token]);
 const [row]=await run("SELECT token FROM rp_proposta_visualizacao WHERE proposta_id=?",[id]);
 return row.token;
}

const upload=multer({storage:multer.memoryStorage(),limits:{files:MAX_ANEXOS,fileSize:MAX_ARQUIVO,fields:1,fieldSize:128*1024,parts:MAX_ANEXOS+2}}).array("anexos",MAX_ANEXOS);
export function receberAnexos(req,res,next){
 if(!req.is("multipart/form-data"))return next();
 upload(req,res,e=>{
  if(e)return res.status(422).json({erro:"Limite de anexos: 8 arquivos de até 6 MB cada."});
  try{req.body=JSON.parse(req.body?.payload||"");if(!req.body||Array.isArray(req.body)||typeof req.body!=="object")throw Error();}catch{return res.status(422).json({erro:"Dados da proposta inválidos."})}
  next();
 });
}
export async function prepararAnexos(files=[]){
 if(files.length>MAX_ANEXOS||files.reduce((n,f)=>n+f.size,0)>MAX_TOTAL)falha(422,"Anexe até 8 arquivos, com total de até 20 MB.");
 const result=[];
 for(const f of files){
  const nome=String(f.originalname||"Anexo").normalize("NFC").replace(/[\u0000-\u001f\u007f/\\]/g," ").trim().slice(0,180)||"Anexo";
  const {mime}=await fileTypeFromBuffer(f.buffer).catch(()=>null)||{};
  let conteudo,paginas=1,tipo=mime;
  if(mime==="application/pdf"){
   try{const pdf=await PDFDocument.load(f.buffer,{updateMetadata:false});paginas=pdf.getPageCount();if(!paginas||paginas>MAX_PAGINAS)throw Error();for(const p of pdf.getPages()){const {width,height}=p.getSize();if(!(width>1&&height>1&&width<15000&&height<15000))throw Error()}}
   catch{falha(422,"PDF inválido, protegido por senha ou com mais de 30 páginas: "+nome);}
   conteudo=f.buffer;
  }else if(["image/jpeg","image/png","image/webp"].includes(mime)){
   try{conteudo=await sharp(f.buffer,{limitInputPixels:30_000_000}).rotate().flatten({background:"#ffffff"}).resize({width:2000,height:2000,fit:"inside",withoutEnlargement:true}).jpeg({quality:88}).toBuffer();tipo="image/jpeg"}
   catch{falha(422,"Foto inválida ou muito grande: "+nome)}
  }else falha(422,"Formato não suportado: "+nome+". Utilize fotos JPG/PNG/WebP ou documentos PDF.");
  result.push({nome,mime:tipo,paginas,conteudo,tamanho:conteudo.length});
 }
 return result;
}
export async function metadadosAnexos(run,id){
 return run("SELECT id,nome,mime,tamanho,paginas FROM rp_proposta_anexo WHERE proposta_id=? ORDER BY id",[id]);
}
export async function sincronizarAnexos(run,id,manter,novos){
 const existentes=await metadadosAnexos(run,id);
 const permitidos=new Set(existentes.map(a=>String(a.id)));
 const ids=manter===undefined?existentes.map(a=>String(a.id)):Array.isArray(manter)?manter.map(v=>String(idValido(v))):null;
 if(!ids||new Set(ids).size!==ids.length||ids.some(i=>!permitidos.has(i)))falha(422,"Seleção de anexos inválida. Atualize a proposta.");
 const selecionados=existentes.filter(a=>ids.includes(String(a.id)));
 const todos=[...selecionados,...novos];
 if(todos.length>MAX_ANEXOS||todos.reduce((n,a)=>n+Number(a.tamanho),0)>MAX_TOTAL||todos.reduce((n,a)=>n+Number(a.paginas),0)>MAX_PAGINAS)falha(422,"Limite por proposta: 8 arquivos, 20 MB e 30 páginas de anexos.");
 for(const a of existentes)if(!ids.includes(String(a.id)))await run("DELETE FROM rp_proposta_anexo WHERE proposta_id=? AND id=?",[id,a.id]);
 for(const a of novos)await run("INSERT INTO rp_proposta_anexo(proposta_id,nome,mime,tamanho,paginas,conteudo) VALUES(?,?,?,?,?,?)",[id,a.nome,a.mime,a.tamanho,a.paginas,a.conteudo]);
 return metadadosAnexos(run,id);
}
