import {q,transaction,auditar} from "./db.js";
import {ensureAlimentacaoSchema} from "./alimentacao-schema.js";
import multer from "multer";
import {prepararErp,criarTitulo,conciliarPagamento,estornarTitulo} from "./alimentacao-erp.js";
import crypto from "node:crypto";
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
let ready;
async function init(){return ready??=(async()=>{
 await ensureAlimentacaoSchema();
 await q("CREATE TABLE IF NOT EXISTS alimentacao_comprovantes (fechamento_id BIGINT NOT NULL, tipo ENUM('nf','pagamento') NOT NULL, arquivo MEDIUMBLOB NOT NULL, sha256 CHAR(64) NOT NULL, autor VARCHAR(100) NOT NULL, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(fechamento_id,tipo), FOREIGN KEY(fechamento_id) REFERENCES alimentacao_fechamentos(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
})().catch(e=>{ready=null;throw e;});}
export const garantirComprovantes=init;
export const receberPdf=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:3,fieldSize:256}}).single("arquivo");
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
 const [nf]=await run("SELECT fechamento_id FROM alimentacao_comprovantes WHERE fechamento_id=? AND tipo='nf' FOR UPDATE",[id]);
 const repararNf=tipo==="nf"&&f.status==="aguardando_pagamento"&&!nf;
 if(f.status!==expected&&!repararNf)fail("Etapa financeira inválida.",409);
 if(tipo==="nf"&&nf)fail("Nota fiscal já anexada.",409);
 if(tipo==="pagamento"&&!nf)fail("Anexe a nota fiscal do restaurante antes de registrar o pagamento.",409);
 if(tipo==="pagamento")await conciliarPagamento(run,f,base,info);
 await run("INSERT INTO alimentacao_comprovantes(fechamento_id,tipo,arquivo,sha256,autor) VALUES(?,?,?,?,?)",[id,tipo,file.buffer,crypto.createHash("sha256").update(file.buffer).digest("hex"),usuario?"usuario:"+usuario:"restaurante:"+restaurante]);
 await run("UPDATE alimentacao_fechamentos SET status=? WHERE id=?",[status,id]);
 await auditar(usuario,"alimentacao_"+tipo,String(id)+(restaurante?" restaurante:"+restaurante:""),ip,run);
 return {id,status};
 });
}
export async function estornar({id,usuario,motivo,notaRegularizada,ip}){
 validId(id);
 if(!usuario)fail("Operação não permitida.",403);
 if(typeof motivo!=="string"||!motivo.trim()||motivo.length>500)fail("Informe o motivo do estorno.");
 await init();
 // Prepare the ERP before entering the transaction, only when a title is expected.
 const [initial]=await q("SELECT status FROM alimentacao_fechamentos WHERE id=?",[id]);
 if(!initial)fail("Fechamento não encontrado.",404);
 if(!["revisao","aguardando_nf","aguardando_pagamento"].includes(initial.status))fail("Fechamento pago ou já estornado. Operação bloqueada.",409);
 const base=initial.status==="revisao"?null:await prepararErp();
 return transaction(async run=>{
  const [f]=await run("SELECT * FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[id]);
  if(!f||f.status!==initial.status)fail("Fechamento alterado. Atualize o painel e tente novamente.",409);
  const docs=await run("SELECT tipo FROM alimentacao_comprovantes WHERE fechamento_id=? FOR UPDATE",[id]);
  if(docs.some(d=>d.tipo==="pagamento"))fail("Existe comprovante de pagamento. Regularize antes de estornar.",409);
  if((f.status==="aguardando_pagamento"||docs.some(d=>d.tipo==="nf"))&&notaRegularizada!==true)fail("Confirme a regularização da nota fiscal com o fornecedor. O estorno interno não cancela a nota fiscal.",409);
  const pedidos=await run("SELECT id,usuario_id,preco FROM alimentacao_pedidos WHERE fechamento_id=? ORDER BY id FOR UPDATE",[id]);
  if(!pedidos.length)fail("Fechamento sem pedidos vinculados. Verifique a integridade do registro.",409);
  const tituloId=base?await estornarTitulo(run,f,base):null;
  await run("INSERT INTO alimentacao_fechamentos_estornos(fechamento_id,usuario_id,motivo,status_anterior,titulo_id,pedidos) VALUES(?,?,?,?,?,?)",[id,usuario,motivo.trim(),f.status,tituloId,JSON.stringify(pedidos)]);
  await run("UPDATE alimentacao_pedidos SET fechamento_id=NULL WHERE fechamento_id=?",[id]);
  await run("UPDATE alimentacao_fechamentos SET status='estornado' WHERE id=?",[id]);
  await auditar(usuario,"alimentacao_estornar_fechamento",JSON.stringify({id,tituloId,pedidos:pedidos.length,notaRegularizada:notaRegularizada===true,motivo:motivo.trim().slice(0,250)}),ip,run);
  return {id,status:"estornado",pedidosLiberados:pedidos.length};
 });
}
// Excluir da operação sem destruir o registro, título ou documento fiscal.
export async function arquivarFechamento({id,usuario,motivo,ip}){
 validId(id);
 if(!usuario)fail("Operação não permitida.",403);
 if(typeof motivo!=="string"||!motivo.trim()||motivo.length>500)fail("Informe o motivo da exclusão.");
 await init();
 return transaction(async run=>{
  const [f]=await run("SELECT id,status FROM alimentacao_fechamentos WHERE id=? FOR UPDATE",[id]);
  if(!f)fail("Fechamento não encontrado.",404);
  if(f.status!=="estornado")fail("Estorne primeiro o fechamento. Fechamentos pagos não podem ser excluídos.",409);
  const [estorno]=await run("SELECT fechamento_id FROM alimentacao_fechamentos_estornos WHERE fechamento_id=? FOR UPDATE",[id]);
  if(!estorno)fail("Estorno não localizado. Verifique a integridade financeira.",409);
  const [pedido]=await run("SELECT id FROM alimentacao_pedidos WHERE fechamento_id=? LIMIT 1 FOR UPDATE",[id]);
  if(pedido)fail("Ainda existem pedidos vinculados ao fechamento.",409);
  const [anterior]=await run("SELECT fechamento_id FROM alimentacao_fechamentos_excluidos WHERE fechamento_id=? FOR UPDATE",[id]);
  if(anterior)fail("Fechamento já excluído.",409);
  await run("INSERT INTO alimentacao_fechamentos_excluidos(fechamento_id,excluido_por,motivo) VALUES(?,?,?)",[id,usuario,motivo.trim()]);
  await auditar(usuario,"alimentacao_excluir_fechamento",JSON.stringify({id,motivo:motivo.trim().slice(0,250)}),ip,run);
  return {ok:true,id};
 });
}
export async function baixar({id,tipo,restaurante=null,privado=false},res){
 validId(id);if(!["nf","pagamento"].includes(tipo))fail("Documento inválido.");
 await init();
 const [d]=await q("SELECT a.arquivo FROM alimentacao_comprovantes a JOIN alimentacao_fechamentos f ON f.id=a.fechamento_id WHERE a.fechamento_id=? AND a.tipo=?"+(restaurante!==null?" AND f.restaurante_id=?":"")+(privado&&restaurante===null?" AND EXISTS":" AND NOT EXISTS")+"(SELECT 1 FROM alimentacao_fechamentos_excluidos x WHERE x.fechamento_id=f.id)",restaurante!==null?[id,tipo,restaurante]:[id,tipo]);
 if(!d)fail("Documento não encontrado.",404);
 res.set({"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=\""+tipo+"-"+id+".pdf\"","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}).send(d.arquivo);
}
