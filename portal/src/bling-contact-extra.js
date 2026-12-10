import multer from "multer";
import crypto from "node:crypto";
import {q,transaction} from "./db.js";

const upload=multer({storage:multer.memoryStorage(),limits:{files:11,fileSize:5*1024*1024,fields:2,fieldSize:64000}})
 .fields([{name:"foto",maxCount:1},{name:"anexos",maxCount:10}]);
const allowed=new Set("clienteDesde informacoesContato fax operadora website skype proximaVisita estadoCivil profissao nomePai cpfPai nomeMae cpfMae naturezaOperacao usoConsumo modoCredito observacoes".split(" "));
let schema;
export function prepararComplementosContato(){
 if(!schema)schema=(async()=>{
 await q("CREATE TABLE IF NOT EXISTS rp_contato_ficha (contato VARCHAR(20) PRIMARY KEY, dados JSON NOT NULL)");
 await q("CREATE TABLE IF NOT EXISTS rp_contato_arquivo (id CHAR(36) PRIMARY KEY, contato VARCHAR(20) NOT NULL, tipo VARCHAR(8) NOT NULL, nome VARCHAR(255) NOT NULL, conteudo MEDIUMBLOB NOT NULL, INDEX(contato))");
 })().catch(e=>{schema=null;throw e});
 return schema;
}
export function parseContactForm(req,res,next){
 if(!req.is("multipart/form-data"))return next();
 if(req.get("origin")!=="https://rodrinoxpro.com.br")return res.sendStatus(403);
 upload(req,res,async err=>{
   if(err)return res.status(400).json({erro:"Envie até 10 anexos e uma foto de até 5 MB por arquivo."});
   try{
     const extra=JSON.parse(req.body.portal),record=JSON.parse(req.body.cadastro);
     if(!extra||Array.isArray(extra)||typeof extra!=="object"||Object.entries(extra).some(([k,v])=>!allowed.has(k)||typeof v!=="string"||v.length>5000))throw Error();
     const files=[...(req.files.foto||[]),...(req.files.anexos||[])];
     for(const f of files)if(!f.size||f.fieldname==="foto"&&!["image/png","image/jpeg","image/webp"].includes(f.mimetype))throw Error();
     req.contactExtra={extra,files};req.body=record;
   }catch{return res.status(400).json({erro:"Campos ou arquivos inválidos."})}
   try{await prepararComplementosContato();next()}catch(e){next(e)}
 });
}
export async function saveExtra(id,{extra,files}){
 await transaction(async run=>{
   await run("INSERT INTO rp_contato_ficha(contato,dados) VALUES(?,?) ON DUPLICATE KEY UPDATE dados=VALUES(dados)",[id,JSON.stringify(extra)]);
   for(const f of files){
     if(f.fieldname==="foto")await run("DELETE FROM rp_contato_arquivo WHERE contato=? AND tipo='foto'",[id]);
     await run("INSERT INTO rp_contato_arquivo(id,contato,tipo,nome,conteudo) VALUES(?,?,?,?,?)",[crypto.randomUUID(),id,f.fieldname,String(f.originalname).slice(0,255),f.buffer]);
   }
 });
}
export function mountContactExtras(router,guard,wrap){
 router.get("/contatos/:id/ficha",guard("bling.cadastros.ver"),wrap(async(req,res)=>{
   if(!/^\d{1,20}$/.test(req.params.id)) return res.sendStatus(404);
   await prepararComplementosContato();const [row]=await q("SELECT dados FROM rp_contato_ficha WHERE contato=?",[req.params.id]);
   const arquivos=await q("SELECT id,tipo,nome FROM rp_contato_arquivo WHERE contato=? ORDER BY nome",[req.params.id]);
   res.json({dados:typeof row?.dados==="string"?JSON.parse(row.dados):row?.dados||{},arquivos});
 }));
 router.get("/contatos/:id/ficha/:file",guard("bling.cadastros.ver"),wrap(async(req,res)=>{
   if(!/^\d{1,20}$/.test(req.params.id)) return res.sendStatus(404);
   await prepararComplementosContato();const [row]=await q("SELECT nome,conteudo FROM rp_contato_arquivo WHERE contato=? AND id=?",[req.params.id,req.params.file]);
   if(!row)return res.sendStatus(404);
   res.set("X-Content-Type-Options","nosniff").attachment(row.nome.replace(/[\r\n]/g," ")).type("application/octet-stream").send(row.conteudo);
 }));
}
