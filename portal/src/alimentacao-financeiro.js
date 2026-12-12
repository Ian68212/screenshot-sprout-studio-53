import {q,transaction,auditar} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import multer from "multer";
import {prepararErp,criarTitulo,conciliarPagamento} from "./alimentacao-erp.js";
import crypto from "node:crypto";
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
let ready;
async function init(){return ready??=(async()=>{
 await ensureAlimentacaoSchema();
 await q("CREATE TABLE IF NOT EXISTS alimentacao_comprovantes (fechamento_id BIGINT NOT NULL, tipo ENUM('nf','pagamento') NOT NULL, arquivo MEDIUMBLOB NOT NULL, sha256 CHAR(64) NOT NULL, autor VARCHAR(100) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(fechamento_id,tipo), FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{ready=null;throw e;});}
export const receberPdf=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:2,fieldSize:256}}).single("arquivo");
function validId(id){if(!/^[1-9][0-9]{0,18}$/.test(String(id)))fail("Identificador inválido.");}
export async function aprovar(id,usuario,ip,vencimento){
 validId(id);await init();const base=await prepararErp();
 return transaction(async run=>{
 const [f]=await run("SELECT * FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[id]);
 if(!f||f.status!=="revisao")fail("Fechamento indisponível para aprovação.",409);
 const registroId=await criarTitulo(run,f,vencimento,base.cols);
 const result=await run("UPDATE alimentacao_fechamentos SET status='aguardando_nf' WHERE id=? AND status='revisao'",[id]);
 if(!result.affectedRows)fail("Fechamento indisponível para aprovação.",409);
 await auditar(usuario,"alimentacao_aprovar_fechamento",id,ip,run);
 return {id,status:"aguardando_nf",registroId};
 });
}
export async function anexar({id,tipo,file,usuario=null,restaurante=null,ip,info}){
 validId(id);
 if(!["nf","pagamento"].includes(tipo)||(!usuario&&!restaurante)||(tipo==="pagamento"&&!usuario))fail("Operação não permitida.",403);
 if(!file?.buffer||file.buffer.length<8||file.buffer.subarray(0,5).toString()!=="%PDF-"||file.mimetype!=="application/pdf")fail("Envie um PDF válido de até 5 MB.");
 await init();const base=tipo==="pagamento"?await prepararErp():null;
 return transaction(async run=>{
 const [f]=await run("SELECT id,restaurante_id,status,total FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[id]);
 if(!f||(restaurante!==null&&String(restaurante)!==String(f.restaurante_id)))fail("Fechamento não encontrado.",404);
 const expected=tipo==="nf"?"aguardando_nf":"aguardando_pagamento";
 const status=tipo==="nf"?"aguardando_pagamento":"pago";
 if(f.status!==expected)fail("Etapa financeira inválida.",409);
 if(tipo==="pagamento")await conciliarPagamento(run,f,base,info);
 await run("INSERT INTO alimentacao_comprovantes(fechamento_id,tipo,arquivo,sha256,autor) VALUES(?,?,?,?,?)",[id,tipo,file.buffer,crypto.createHash("sha256").update(file.buffer).digest("hex"),usuario?"usuario:"+usuario:"restaurante:"+restaurante]);
 await run("UPDATE alimentacao_fechamentos SET status=? WHERE id=?",[status,id]);
 await auditar(usuario,"alimentacao_"+tipo,String(id)+(restaurante?" restaurante:"+restaurante:""),ip,run);
 return {id,status};
 });
}
export async function baixar({id,tipo,restaurante=null},res){
 validId(id);if(!["nf","pagamento"].includes(tipo))fail("Documento inválido.");
 await init();
 const [d]=await q("SELECT a.arquivo FROM alimentacao_comprovantes a JOIN alimentacao_fechamentos f ON f.id=a.fechamento_id WHERE a.fechamento_id=? AND a.tipo=?"+(restaurante!==null?" AND f.restaurante_id=?":""),restaurante!==null?[id,tipo,restaurante]:[id,tipo]);
 if(!d)fail("Documento não encontrado.",404);
 res.set({"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=\""+tipo+"-"+id+".pdf\"","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}).send(d.arquivo);
}
